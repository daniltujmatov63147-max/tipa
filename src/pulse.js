import * as db from './db.js';
import { S, current } from './store.js';
import { inTurn } from './eq.js';
import { audio } from './player.js';

/*
 * Бас считается заранее по файлу, а не на лету: живой AudioContext iOS глушит при блокировке экрана.
 * Для каждого трека хранится огибающая низких частот, а анимация берёт из неё значение по времени трека.
 */
const FPS = 30, RATE = 8000, MAX_SECONDS = 20 * 60;

export function envelope(samples, rate = RATE) {
  const at = (i) => Math.floor((i * rate) / FPS); // без округления шага, иначе к концу трека свечение отстанет
  const n = Math.floor((samples.length * FPS) / rate);
  const level = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = at(i); j < at(i + 1); j++) sum += samples[j] * samples[j];
    level[i] = Math.sqrt((sum * FPS) / rate);
  }
  const sorted = Float32Array.from(level).sort();
  const lo = sorted[Math.floor(n * 0.15)] || 0, hi = sorted[Math.floor(n * 0.97)] || 0;
  const out = new Uint8Array(n);
  if (hi < 1e-4) return out;
  let slow = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, Math.max(0, (level[i] - lo) / Math.max(hi - lo, hi * 0.2)));
    // Удар важнее ровного гула: сравниваем с недавним средним.
    const hit = Math.min(1, Math.max(0, v - slow) * 1.8);
    slow += (v - slow) * 0.12;
    out[i] = Math.round(255 * Math.min(1, 0.4 * v * v + 0.75 * hit));
  }
  return out;
}

async function analyse(id) {
  const saved = await db.get('kv', `bass:${id}`);
  if (saved) return saved;
  const blob = await db.get('files', id);
  if (!blob) return null;
  const env = await inTurn(async () => {
    const source = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
    const ctx = new OfflineAudioContext(1, source.length, RATE);
    const node = ctx.createBufferSource(), low = ctx.createBiquadFilter();
    node.buffer = source;
    low.type = 'lowpass';
    low.frequency.value = 130;
    node.connect(low).connect(ctx.destination);
    node.start();
    return envelope((await ctx.startRendering()).getChannelData(0));
  });
  db.put('kv', `bass:${id}`, env).catch(() => {});
  return env;
}

let forId = '', env = null, beat = 0, energy = 0, frame = 0, last = 0;
const subs = new Set();

function tick(now) {
  frame = 0;
  if (!subs.size || document.hidden) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = current();
  if (S.playing && t && t.id !== forId) {
    forId = t.id;
    env = null;
    if (t.duration <= MAX_SECONDS) analyse(t.id).then((e) => { if (forId === t.id) env = e; }).catch(() => {});
  }
  const on = S.playing && t?.id === forId;
  const target = on && env ? (env[Math.floor(audio.currentTime * FPS)] || 0) / 255 : 0;
  beat = target > beat ? beat + (target - beat) * Math.min(1, dt * 40) : beat + (target - beat) * Math.min(1, dt * 7);
  energy += ((on ? 1 : 0) - energy) * Math.min(1, dt * 4);
  subs.forEach((f) => f(beat, energy, now / 1000));
  frame = requestAnimationFrame(tick);
}
const wake = () => { if (!frame && subs.size && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(tick); } };
document.addEventListener('visibilitychange', wake);

export function onPulse(f) {
  subs.add(f);
  wake();
  return () => subs.delete(f);
}
