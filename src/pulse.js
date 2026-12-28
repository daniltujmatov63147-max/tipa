import * as db from './db.js';
import { S, current } from './store.js';
import { inParts, inTurn } from './eq.js';
import { audio } from './player.js';
import { BARS, BAR_FPS, bars } from './spectrum.js';

/*
 * Звук разбирается заранее по файлу, а не на лету: живой AudioContext iOS глушит при блокировке экрана.
 * Для каждого трека хранится 60 замеров в секунду: удар бочки, бас, середина (голос, гитары), верха (тарелки).
 * Анимация берёт замеры по времени трека, поэтому совпадает со звуком и после перемотки.
 */
export const FPS = 60, KICK = 0, BASS = 1, MID = 2, HIGH = 3;
const LEAD = 0.045; // фильтр и сглаживание находят удар чуть позже, чем он слышен
const N = 4, MAX_SECONDS = 20 * 60;
const RATES = [16000, 44100]; // старые версии iOS не принимают низкую частоту

const clamp = (x) => Math.min(1, Math.max(0, x));
const at = (sorted, p) => sorted[Math.floor((sorted.length - 1) * p)] || 0;

async function levels(samples, rate, n) {
  const edge = (i) => Math.floor((i * rate) / FPS); // без округления шага, иначе к концу трека анимация отстанет
  const power = new Float32Array(n + 2);
  await inParts(edge(n), (from, to) => {
    for (let j = from, i = Math.floor((from * FPS) / rate); j < to; j++) {
      while (j >= edge(i + 1)) i++;
      power[i + 1] += (samples[j] * samples[j] * FPS) / rate;
    }
  });
  // Соседние замеры сглаживают рябь: период баса длиннее одного замера.
  const level = new Float32Array(n);
  for (let i = 0; i < n; i++) level[i] = Math.sqrt((power[i] + 2 * power[i + 1] + power[i + 2]) / 4);
  const sorted = Float32Array.from(level).sort();
  const lo = at(sorted, 0.1), hi = at(sorted, 0.97);
  if (hi < 1e-4) return level.fill(0);
  const span = Math.max(hi - lo, hi * 0.25);
  return level.map((v) => clamp((v - lo) / span));
}

// Насколько звук громче, чем был только что: так удар отличается от ровного гула.
function hits(level) {
  let slow = 0;
  const raw = level.map((v) => { const h = Math.max(0, v - slow); slow += (v - slow) * 0.1; return h; });
  const loud = at(Float32Array.from(raw).sort(), 0.98);
  const k = loud ? Math.min(3, 1 / loud) : 0;
  // Удар гаснет плавно, иначе вспышка в два кадра выглядит как дрожь.
  let tail = 0;
  return raw.map((h) => (tail = Math.max(clamp(h * k), tail * 0.86)));
}

export async function features(low, mid, high, rate) {
  const n = Math.floor((low.length * FPS) / rate);
  const b = await levels(low, rate, n), m = await levels(mid, rate, n), h = await levels(high, rate, n);
  const kick = hits(b), snap = hits(h);
  const out = new Uint8Array(n * N);
  for (let i = 0; i < n; i++) {
    out[i * N + KICK] = 255 * kick[i];
    out[i * N + BASS] = 255 * b[i];
    out[i * N + MID] = 255 * m[i];
    out[i * N + HIGH] = 255 * (0.35 * h[i] + 0.65 * snap[i]);
  }
  return out;
}

async function decode(blob) {
  for (const rate of RATES) {
    try { return await new OfflineAudioContext(1, 1, rate).decodeAudioData(await blob.arrayBuffer()); } catch (e) { if (rate === RATES.at(-1)) throw e; }
  }
}

export async function measure(blob) {
  const source = await decode(blob);
  const ctx = new OfflineAudioContext(3, source.length, source.sampleRate);
  const node = ctx.createBufferSource(), merge = ctx.createChannelMerger(3);
  node.buffer = source;
  const filter = (type, frequency, Q, from) => {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = frequency; f.Q.value = Q;
    return from.connect(f);
  };
  filter('lowpass', 130, 0.7, filter('lowpass', 130, 0.7, node)).connect(merge, 0, 0);
  filter('lowpass', 2200, 0.7, filter('highpass', 280, 0.7, node)).connect(merge, 0, 1);
  filter('highpass', 4500, 0.7, node).connect(merge, 0, 2);
  merge.connect(ctx.destination);
  node.start();
  const out = await ctx.startRendering();
  return features(out.getChannelData(0), out.getChannelData(1), out.getChannelData(2), out.sampleRate);
}

async function analyse(t) {
  if (!t || t.duration > MAX_SECONDS) return null;
  const key = `wave:${t.id}`;
  const saved = await db.get('kv', key);
  if (saved) return saved;
  const blob = await db.get('files', t.id);
  if (!blob) return null;
  const env = await inTurn(() => measure(blob));
  db.put('kv', key, env).catch(() => {});
  return env;
}

export async function measureBars(blob) {
  const a = await decode(blob), x = a.getChannelData(0).slice();
  for (let c = 1; c < a.numberOfChannels; c++) { const y = a.getChannelData(c); await inParts(x.length, (i, to) => { for (; i < to; i++) x[i] += y[i]; }); }
  return bars(x, a.sampleRate, inParts);
}

// Столбики считаем, только если пиксельный экран открыт: большинству треков они не нужны.
async function barsOf(t) {
  if (!t || t.duration > MAX_SECONDS) return null;
  const key = `bars:${t.id}`, saved = await db.get('kv', key);
  if (saved) return saved;
  const blob = await db.get('files', t.id);
  if (!blob) return null;
  const out = await inTurn(() => measureBars(blob));
  db.put('kv', key, out).catch(() => {});
  return out;
}
let barsFor = '', spec = null;
function band(i) {
  if (!spec) return 0;
  const p = Math.max(0, clock.pos + LEAD) * BAR_FPS, k = Math.floor(p), f = p - k, a = spec[k * BARS + i] || 0, b = spec[(k + 1) * BARS + i] || 0;
  return ((a + (b - a) * f) / 255) * energy;
}

let forId = '', env = null, energy = 0, frame = 0, last = 0;
const subs = new Map(); // кто рисует и нужны ли ему столбики

// currentTime на iPhone обновляется рывками, поэтому между обновлениями время идёт по своим часам.
const clock = { raw: -1, since: 0, pos: 0 };
function position(now, dt) {
  const raw = audio.currentTime;
  if (raw !== clock.raw) { clock.raw = raw; clock.since = now; }
  const want = S.playing ? raw + Math.min(0.5, (now - clock.since) / 1000) * audio.playbackRate : raw;
  clock.pos += S.playing ? dt * audio.playbackRate : 0;
  const off = want - clock.pos;
  clock.pos = Math.abs(off) > 0.12 ? want : clock.pos + off * 0.15;
  return clock.pos;
}

export const songTime = () => clock.pos;

// Замер канала в момент «ago» секунд назад, от 0 до 1.
function level(channel, ago = 0) {
  if (!env) return 0;
  const p = (clock.pos + LEAD - ago) * FPS, i = Math.floor(p), f = p - i;
  if (p < 0) return 0;
  const a = env[i * N + channel] || 0, b = env[(i + 1) * N + channel] || 0;
  return ((a + (b - a) * f) / 255) * energy;
}

function tick(now) {
  frame = 0;
  if (!subs.size || document.hidden) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = current();
  if (S.playing && t && t.id !== forId && !S.still) {
    forId = t.id;
    env = null;
    db.del('kv', `bass:${t.id}`).catch(() => {}); // замеры прошлой версии
    analyse(t).then((e) => {
      if (forId !== t.id) return;
      env = e;
      // Следующий трек готовим заранее, чтобы волна пошла с первой секунды.
      return analyse(S.tracks.get(S.queue[S.qi + 1]?.id));
    }).catch(() => {});
  }
  if (S.playing && t && t.id !== barsFor && !S.still && [...subs.values()].some(Boolean)) {
    barsFor = t.id;
    spec = null;
    barsOf(t).then((e) => { if (barsFor === t.id) spec = e; }).catch(() => {});
  }
  position(now, dt);
  const on = S.playing && t?.id === forId && env;
  energy += ((on ? 1 : 0) - energy) * Math.min(1, dt * 6);
  subs.forEach((_, f) => f(level, dt, band));
  frame = requestAnimationFrame(tick);
}
const wake = () => { if (!frame && subs.size && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); } };
document.addEventListener('visibilitychange', wake);

const silent = () => 0;

// Когда браузер не отдаёт спектр, оставляем плавное движение рисунка.
// У прямой записи время останавливается вместе с плеером. У виджетов часов нет.
export function ambientFrame(p, seconds) {
  const { audio, track } = p;
  const widget = track.kind === 'embed' && !p.native;
  if (S.still || p.problem || (!widget &&
    (!audio || audio.paused || audio.ended || audio.seeking || audio.readyState < 2))) return null;
  const t = widget ? seconds : audio.currentTime;
  const lift = (x, phase) => 0.5 + 0.5 * Math.sin(x * 2.45 + phase + 0.75 * Math.cos(x * 1.53 + phase));
  const strength = [0.27,0.5,0.45,0.32];
  return {
    level: (ch, ago=0) => strength[ch] * (0.25 + 0.75 * lift(t - ago, ch * 1.23)),
    band: i => 0.11 + 0.46 * lift(t, i * 0.51) * (0.58 + 0.42 * Math.cos(i * 0.21 - t * 1.33)),
  };
}
export function onPulse(f, needBars = false, online = null) {
  // Общий такт рисования, но у онлайн-записи свои часы и уровни звука.
  if (online) return onPulse((_, dt) => {
    const data = online.motion?.frame(needBars) || ambientFrame(online,performance.now()/1000);
    f(data?.level || silent, dt, data?.band || silent);
  });
  subs.set(f, needBars);
  wake();
  return () => subs.delete(f);
}
