import * as db from './db.js';
import { S, emit, toast, current, library, updateTrack, saveSession } from './store.js';
import { plan, artistKey } from './shuffle.js';
import { eqActive, eqKey, renderEq, MAX_SECONDS } from './eq.js';

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const audio = document.createElement('audio');
audio.setAttribute('playsinline', '');
audio.preload = 'auto';
document.body.append(audio);
try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* старый iOS */ }

let loadedKey = '';      // какая запись очереди сейчас в <audio>
let token = 0;           // отменяет устаревшие загрузки
let wanted = false;      // пользователь хочет, чтобы играло
let counted = false;     // прослушивание уже засчитано
let failures = 0;
let sessionSkips = {};
const newKey = () => Math.random().toString(36).slice(2);

/* ---------- Подготовка звука ---------- */

const prepared = new Map(); // id -> { sig, promise, url }

// Обработка целого трека занимает сотни мегабайт, поэтому строго по одному.
let turn = Promise.resolve();
const inTurn = (fn) => (turn = turn.catch(() => {}).then(fn));

function prepare(id) {
  const t = S.tracks.get(id);
  const sig = t && t.duration <= MAX_SECONDS ? eqKey(S.eq) : '';
  const had = prepared.get(id);
  if (had?.sig === sig) return had.promise;
  if (had) release(id);
  const entry = { sig, dead: false, url: '' };
  entry.promise = (async () => {
    let blob = await db.get('files', id);
    if (!blob) throw new Error('missing');
    if (sig) {
      const gains = S.eq.gains;
      blob = await inTurn(() => (entry.dead ? blob : renderEq(blob, gains))).catch(() => {
        toast('К этому треку эквалайзер не применился');
        return blob;
      });
    }
    if (entry.dead) throw new Error('stale');
    return (entry.url = URL.createObjectURL(blob));
  })();
  entry.promise.catch(() => {});
  prepared.set(id, entry);
  return entry.promise;
}

function release(id) {
  const e = prepared.get(id);
  if (!e) return;
  e.dead = true;
  prepared.delete(id);
  // Старая ссылка может ещё играть: освобождаем её чуть позже.
  if (e.url) setTimeout(() => URL.revokeObjectURL(e.url), 5000);
}

function prepareNext() {
  ensureTail();
  const now = S.queue[S.qi]?.id, next = S.queue[S.qi + 1]?.id;
  for (const id of [...prepared.keys()]) if (id !== now && id !== next) release(id);
  if (next && next !== now) prepare(next);
}

// Safari разрешает звук только после касания: первое касание «открывает» элемент беззвучным файлом.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
addEventListener('click', () => {
  if (!audio.src) { audio.src = SILENCE; audio.play().catch(() => {}); }
}, { capture: true, once: true });

let resumeAt = 0;
function load(url, position) {
  resumeAt = position;
  audio.src = url;
  if (position) audio.currentTime = position;
}

async function start(position = 0, autoplay = true) {
  const item = S.queue[S.qi];
  if (!item) return;
  const my = ++token;
  wanted = autoplay;
  counted = false;
  S.position = position;
  S.duration = S.tracks.get(item.id)?.duration || 0;
  setMetadata();
  let url = prepared.get(item.id)?.sig === eqKey(S.eq) ? prepared.get(item.id).url : '';
  if (!url) {
    // Без await выше: готовый трек должен стартовать в том же событии, иначе iOS усыпит плеер.
    S.loading = true;
    emit();
    audio.pause();
    try { url = await prepare(item.id); } catch {
      if (my === token) { S.loading = false; fail(); }
      return;
    }
    if (my !== token) return;
  }
  loadedKey = item.key;
  audio.loop = false;
  load(url, position);
  S.loading = false;
  if (wanted) audio.play().catch((e) => { if (e.name === 'NotAllowedError') { wanted = false; S.playing = false; emit(); } });
  emit();
  saveSession();
  prepareNext();
  guardLock();
}

function fail() {
  const t = current();
  loadedKey = '';
  if (++failures > 3 || S.qi + 1 >= S.queue.length) {
    failures = 0; wanted = false; S.playing = false;
    toast(`Не получилось открыть «${t?.title || 'трек'}»`);
    return;
  }
  toast(`«${t?.title || 'Трек'}» не открылся, играю дальше`);
  S.qi++;
  start(0, wanted);
}

/* ---------- Очередь ---------- */

const tracksOf = (ids) => ids.map((id) => S.tracks.get(id)).filter(Boolean);
const entry = (x) => ({ key: newKey(), ...x });
const recent = () => S.queue.slice(Math.max(0, S.qi - 3), S.qi + 1).map((q) => S.tracks.get(q.id)).filter(Boolean);

function smart(ids, more = {}) {
  return plan(tracksOf(ids), { library: library(), recent: recent(), sessionSkips, ...more }).map(entry);
}

export function play(ids, { startId, title = 'Медиатека', shuffle = S.shuffle } = {}) {
  if (!ids.length) return;
  noteSkip(false);
  sessionSkips = {};
  S.shuffle = shuffle;
  S.ctx = { ids: [...ids], title };
  if (shuffle) {
    S.queue = startId ? [entry({ id: startId, reason: '' })] : [];
    S.qi = S.queue.length - 1;
    S.queue.push(...smart(ids.filter((id) => id !== startId)));
    S.qi = 0;
  } else {
    S.queue = ids.map((id) => entry({ id, reason: '' }));
    S.qi = Math.max(0, ids.indexOf(startId));
  }
  start();
}

// Перестраивает всё, что ещё не сыграно; добавленное вручную остаётся первым.
function replan() {
  const head = S.queue.slice(0, S.qi + 1);
  const manual = S.queue.slice(S.qi + 1).filter((q) => q.manual);
  const ctx = S.ctx?.ids || [];
  let rest;
  if (S.shuffle) {
    const used = new Set([...head, ...manual].map((q) => q.id));
    rest = smart(ctx.filter((id) => !used.has(id)));
  } else {
    rest = ctx.slice(ctx.indexOf(S.queue[S.qi]?.id) + 1).filter((id) => S.tracks.has(id)).map((id) => entry({ id, reason: '' }));
  }
  S.queue = [...head, ...manual, ...rest];
}

// Очередь не должна кончаться: повтор альбома или продолжение из медиатеки.
function ensureTail() {
  if (S.qi + 1 < S.queue.length || !S.queue.length) return;
  if (S.queue.length > 500) { S.queue = S.queue.slice(-100); S.qi = S.queue.length - 1; }
  const last = S.queue[S.qi].id;
  if (S.repeat === 'all') {
    const ids = S.ctx?.ids.filter((id) => S.tracks.has(id)) || [];
    if (S.shuffle && ids.length > 1) S.queue.push(...smart(ids.filter((id) => id !== last)));
    else S.queue.push(...ids.map((id) => entry({ id, reason: '' })));
  } else if (S.shuffle) {
    const ids = [...S.tracks.keys()].filter((id) => id !== last);
    S.queue.push(...smart(ids, { limit: 50 }));
  }
}

export function toggleShuffle() {
  S.shuffle = !S.shuffle;
  if (S.queue.length) { replan(); prepareNext(); }
  toast(S.shuffle ? 'Умный шаффл включён' : 'Играю по порядку');
  saveSession();
}

export function cycleRepeat() {
  S.repeat = { off: 'all', all: 'one', one: 'off' }[S.repeat];
  prepareNext();
  emit();
  saveSession();
}

export function enqueue(id, nextUp) {
  if (!S.queue.length) return play([id], { startId: id, title: 'Очередь' });
  const item = entry({ id, reason: 'Добавлено тобой', manual: true });
  let at = S.qi + 1;
  if (!nextUp) while (S.queue[at]?.manual) at++;
  S.queue.splice(at, 0, item);
  prepareNext();
  saveSession();
  toast(nextUp ? 'Сыграет следующим' : 'Добавлено в очередь');
}

export function removeFromQueue(key) {
  const i = S.queue.findIndex((q) => q.key === key);
  if (i <= S.qi) return;
  S.queue.splice(i, 1);
  prepareNext();
  emit();
}

export function jumpTo(key) {
  const i = S.queue.findIndex((q) => q.key === key);
  if (i < 0) return;
  noteSkip(false);
  S.qi = i;
  start();
}

// Трек удалён из медиатеки.
export function forget(id) {
  const was = S.queue[S.qi];
  const keep = S.queue.filter((q) => q.id !== id);
  release(id);
  if (was?.id === id) {
    const before = S.queue.slice(0, S.qi).filter((q) => q.id !== id).length;
    S.queue = keep;
    S.qi = Math.min(before, keep.length - 1);
    loadedKey = '';
    if (keep.length) start(0, wanted);
    else { wanted = false; token++; audio.pause(); S.playing = false; S.position = 0; setMetadata(); }
  } else {
    S.queue = keep;
    S.qi = keep.findIndex((q) => q.key === was?.key);
    if (S.qi >= 0) prepareNext();
  }
  emit();
  saveSession();
}

/* ---------- Управление ---------- */

export function toggle() {
  if (!current()) return;
  if (wanted || S.playing) { wanted = false; audio.pause(); S.playing = false; emit(); saveSession(); return; }
  if (loadedKey !== S.queue[S.qi].key) { start(S.position); return; }
  wanted = true;
  audio.play().catch(() => start(S.position));
}

export function next() {
  noteSkip();
  advance();
}

function advance() {
  ensureTail();
  if (S.qi + 1 >= S.queue.length) {
    wanted = false; token++; audio.pause(); audio.loop = false;
    S.playing = false; S.loading = false; S.position = 0; loadedKey = '';
    emit(); saveSession();
    return;
  }
  S.qi++;
  start();
}

export function prev() {
  if (S.position > 4 || S.qi <= 0) return seek(0);
  S.qi--;
  start();
}

export function seek(sec) {
  S.position = Math.max(0, Math.min(sec, S.duration || sec));
  if (loadedKey === S.queue[S.qi]?.key) { ownSeek = true; audio.currentTime = S.position; }
  emit();
  positionState();
}

// Меняем эквалайзер прямо во время трека: готовим новую версию и продолжаем с того же места.
let eqToken = 0;
export async function eqChanged() {
  const item = S.queue[S.qi];
  if (!item || loadedKey !== item.key) return;
  const my = token, mine = ++eqToken;
  S.eqBusy = eqActive(S.eq);
  emit();
  const url = await prepare(item.id).catch(() => '');
  if (mine !== eqToken) return;
  S.eqBusy = false;
  if (url && my === token && audio.src !== url) {
    load(url, audio.currentTime);
    if (wanted) audio.play().catch(() => {});
  }
  emit();
  prepareNext();
}

/* ---------- Статистика для шаффла ---------- */

function notePlay() {
  const t = current();
  if (counted || !t) return;
  counted = true;
  updateTrack(t.id, { plays: (t.plays || 0) + 1, lastPlayed: Date.now() });
}

function noteSkip(rebuild = true) {
  const t = current();
  if (!t || counted || loadedKey !== S.queue[S.qi]?.key || S.position < 1 || S.position > 45) return;
  counted = true;
  updateTrack(t.id, { skips: (t.skips || 0) + 1, lastPlayed: Date.now() });
  const a = artistKey(t);
  if (a) sessionSkips[a] = (sessionSkips[a] || 0) + 1;
  if (rebuild && S.shuffle && S.queue.length) {
    // Следующий трек уже подготовлен, меняем только то, что после него.
    const following = S.queue[S.qi + 1];
    replan();
    if (following && !following.manual) {
      const rest = S.queue.slice(S.qi + 1).filter((q) => q.id !== following.id);
      S.queue = [...S.queue.slice(0, S.qi + 1), following, ...rest];
    }
  }
}

/* ---------- События <audio> ---------- */

let ownSeek = false;
let lastSave = 0;
const live = () => loadedKey && loadedKey === S.queue[S.qi]?.key;

function finished() {
  notePlay();
  failures = 0;
  if (S.repeat === 'one') { counted = false; S.position = 0; audio.currentTime = 0; audio.play().catch(() => {}); return; }
  advance();
}

audio.addEventListener('ended', () => { if (live()) finished(); });
audio.addEventListener('timeupdate', () => {
  if (!live() || S.loading) return;
  S.position = audio.currentTime;
  if (S.duration && S.position > Math.min(S.duration * 0.5, 240)) notePlay();
  tick();
  if (Date.now() - lastSave > 10000) { lastSave = Date.now(); saveSession(); }
});
audio.addEventListener('loadedmetadata', () => {
  if (resumeAt && Math.abs(audio.currentTime - resumeAt) > 1) audio.currentTime = resumeAt;
  resumeAt = 0;
  if (live() && Number.isFinite(audio.duration)) { S.duration = audio.duration; positionState(); emit(); }
});
audio.addEventListener('playing', () => { if (live()) { failures = 0; S.playing = true; positionState(); emit(); } });
audio.addEventListener('pause', () => {
  if (!live() || audio.ended || S.loading) return;
  // Пауза снаружи: звонок, наушники, другой плеер.
  S.playing = false;
  if (audio.readyState > 2) wanted = false;
  emit(); saveSession();
});
audio.addEventListener('error', () => { if (live()) fail(); });

/*
 * При заблокированном экране iOS на событии ended отпускает аудиосессию, и следующий трек
 * может не начаться. Поэтому в фоне трек зациклен: на перемотке к началу успеваем подставить следующий.
 */
function guardLock() { audio.loop = IOS && document.hidden && !!live(); }
document.addEventListener('visibilitychange', () => { guardLock(); if (document.hidden) saveSession(); });
audio.addEventListener('seeking', () => {
  if (ownSeek) { ownSeek = false; return; }
  if (audio.loop && live() && audio.currentTime < 0.5 && S.duration - S.position < 3) finished();
});

const tickers = new Set();
export const onTick = (f) => { tickers.add(f); return () => tickers.delete(f); };
const tick = () => tickers.forEach((f) => f());

/* ---------- Экран блокировки ---------- */

const ms = navigator.mediaSession;
async function setMetadata() {
  if (!ms) return;
  const t = current();
  if (!t) { ms.metadata = null; return; }
  const base = { title: t.title, artist: t.artist || 'Неизвестный исполнитель', album: t.album };
  const fallback = [{ src: new URL('icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }];
  ms.metadata = new MediaMetadata({ ...base, artwork: fallback });
  if (!t.cover) return;
  const blob = await db.get('covers', t.id).catch(() => null);
  if (!blob) return;
  const r = new FileReader();
  r.onload = () => {
    if (current()?.id === t.id) ms.metadata = new MediaMetadata({ ...base, artwork: [{ src: r.result, sizes: '600x600', type: 'image/jpeg' }] });
  };
  r.readAsDataURL(blob);
}
function positionState() {
  try {
    if (S.duration) ms?.setPositionState({ duration: S.duration, position: Math.min(S.position, S.duration), playbackRate: 1 });
  } catch { /* не поддерживается */ }
}
if (ms) {
  const on = (a, f) => { try { ms.setActionHandler(a, f); } catch { /* не поддерживается */ } };
  on('play', () => { if (!wanted || audio.paused) { wanted = false; S.playing = false; toggle(); } });
  on('pause', () => { if (wanted || S.playing) toggle(); });
  on('nexttrack', next);
  on('previoustrack', prev);
  on('seekto', (e) => seek(e.seekTime));
}
export { setMetadata as refreshMetadata };
