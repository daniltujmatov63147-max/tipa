/*
 * Настроение трека. Приложение само слушает по 45 секунд из середины каждого файла и запоминает замеры в самом треке,
 * поэтому второе устройство получает их готовыми. Интернет не нужен.
 */
import * as db from './db.js';
import { S, emit, library, updateTrack } from './store.js';
import { inTurn } from './eq.js';
import { RATE } from './features.js';
import { score, cuts, moodBy, closeness } from './feel.js';

const V = 1, SECONDS = 45, IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
export const MOODS = { up: 'Качовый', mid: 'Спокойный', low: 'Грустный' };

let cache = { from: null, cuts: null };
export function moodOf(t) {
  if (t?.feel) return t.feel;
  if (cache.from !== S.tracks) cache = { from: S.tracks, n: 0, cuts: null };
  if (!cache.cuts || Math.abs(cache.n - known) > 20) cache = { ...cache, n: known, cuts: cuts(library().map((x) => score(x.mood)).filter((x) => x !== null)) };
  return moodBy(score(t?.mood), cache.cuts);
}
// Место трека в медиатеке по напору: 0 самый тихий, 1 самый качовый. Настроение, поставленное вручную, важнее замера.
let ranks = { from: null, all: [] };
export function energyOf(t) {
  if (t?.feel) return { up: 0.9, mid: 0.5, low: 0.12 }[t.feel];
  const s = score(t?.mood);
  if (s === null) return null;
  if (ranks.from !== S.tracks || ranks.n !== known) ranks = { from: S.tracks, n: known, all: library().map((x) => score(x.mood)).filter((x) => x !== null).sort((a, b) => a - b) };
  const below = ranks.all.findIndex((x) => x >= s);
  return ranks.all.length > 1 ? (below < 0 ? ranks.all.length : below) / (ranks.all.length - 1) : 0.5;
}
export const near = (a, b) => closeness(a.mood, b.mood);

/* ---------- Разбор ---------- */

let worker, known = 0;
const count = (samples) => new Promise((resolve, reject) => {
  worker ??= new Worker('mood-worker.js');
  worker.onmessage = (e) => resolve(e.data);
  worker.onerror = (e) => { worker = null; reject(e); };
  worker.postMessage(samples, [samples.buffer]);
});

// Из MP3 можно вырезать середину и не разбирать весь файл: кадры независимы, нужно только попасть на начало кадра.
async function middle(blob, t) {
  const bytes = Math.round((blob.size / t.duration) * (SECONDS + 2));
  if (!/mpeg|mp3/.test(blob.type) || !(t.duration > 80) || bytes < 2e5) return null;
  const buf = await blob.slice(Math.round((blob.size - bytes) * 0.45), Math.round((blob.size - bytes) * 0.45) + bytes).arrayBuffer();
  const b = new Uint8Array(buf);
  for (let i = 0; i < 4000; i++) if (b[i] === 0xff && (b[i + 1] & 0xe6) === 0xe2 && (b[i + 2] & 0xf0) !== 0xf0 && (b[i + 2] & 0x0c) !== 0x0c) return buf.slice(i);
  return null;
}
async function listen(t) {
  const blob = await db.get('files', t.id);
  if (!blob) return null;
  const open = (buf) => new OfflineAudioContext(1, 1, RATE).decodeAudioData(buf);
  const part = await middle(blob, t);
  let audio = part && await open(part).catch(() => null);
  if (!audio || audio.duration < 20) audio = await open(await blob.arrayBuffer());
  const x = audio.getChannelData(0), n = Math.min(x.length, SECONDS * RATE), from = Math.floor((x.length - n) * 0.45);
  return count(x.slice(from, from + n));
}

let running = false, onReady = () => {};
export const whenMoods = (f) => { onReady = f; };
const todo = () => library().filter((t) => t.mood?.v !== V && t.duration <= 20 * 60);

export async function learnMoods() {
  if (running || !S.ready) return;
  running = true;
  const failed = new Set();
  let fresh = 0, list;
  while ((list = todo().filter((t) => !failed.has(t.id))).length) {
    // На iPhone в фоне не считаем: это сажает батарею и мешает музыке. Во время переноса и загрузки тоже ждём.
    if ((IOS && document.hidden) || S.importing || S.eqBusy) { await new Promise((r) => setTimeout(r, 3000)); continue; }
    const t = list[0];
    S.listening = { done: S.tracks.size - list.length, total: S.tracks.size };
    try {
      const f = await inTurn(() => listen(t));
      if (S.tracks.has(t.id)) updateTrack(t.id, { mood: { v: V, ...(f || {}) } });
      known++;
      // Первые замеры уже помогают шаффлу, дальше уточняем не слишком часто.
      if (++fresh === 25 || fresh % 150 === 0) onReady();
    } catch { failed.add(t.id); }
    await new Promise((r) => setTimeout(r, S.playing ? 250 : 40));
  }
  running = false;
  S.listening = null;
  worker?.terminate();
  worker = null;
  emit();
  if (fresh) onReady();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) learnMoods(); });
