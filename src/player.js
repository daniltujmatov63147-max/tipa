import * as db from './db.js';
import { S, emit, toast, current, library, updateTrack, saveSession } from './store.js';
import { plan, artistKey, DJ_MOODS } from './shuffle.js';
import { energyOf, moodOf, near, whenMoods } from './mood.js';
import { loudness, mp3Gain, steps } from './gain.js';
import { eqActive, eqKey, inTurn, renderEq, MAX_SECONDS } from './eq.js';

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
let skipsInRow = 0;      // диджей меняет настроение после двух пропусков подряд
const newKey = () => Math.random().toString(36).slice(2);

/* ---------- Подготовка звука ---------- */

// На iPhone audio.volume не действует. С iOS 15 Safari сначала показывает записанное число и только потом
// возвращает 1, поэтому проверять записью нельзя. Там громкость меняем в самом файле.
const probe = document.createElement('audio');
probe.volume = 0.5;
export const LIVE_VOLUME = !IOS && probe.volume === 0.5;
function sigOf(id) {
  const t = S.tracks.get(id);
  const eq = t && t.duration <= MAX_SECONDS ? eqKey(S.eq) : '';
  const quiet = LIVE_VOLUME ? 0 : steps(S.volume);
  return quiet ? `${eq}|${quiet}` : eq;
}
async function quieter(blob, t, live) {
  if (/mpeg|mp3/.test(blob.type) || /\.mp3$/i.test(t.fileName)) {
    const out = mp3Gain(await blob.arrayBuffer(), steps(S.volume));
    if (out) return new Blob([out], { type: 'audio/mpeg' });
  }
  return t.duration <= MAX_SECONDS ? inTurn(() => (live() ? renderEq(blob, [0, 0, 0, 0, 0, 0, 0], live, loudness(S.volume)) : blob)) : blob;
}

const prepared = new Map(); // id -> { sig, promise, url }

function prepare(id) {
  const t = S.tracks.get(id), sig = sigOf(id);
  const had = prepared.get(id);
  if (had?.sig === sig) return had.promise;
  if (had) release(id);
  const entry = { sig, dead: false, url: '' };
  entry.promise = (async () => {
    let blob = await db.get('files', id);
    if (!blob) throw new Error('missing');
    const live = () => !entry.dead;
    if (t && t.duration <= MAX_SECONDS && eqActive(S.eq)) {
      const gains = S.eq.gains, volume = LIVE_VOLUME ? 1 : loudness(S.volume);
      blob = await inTurn(() => (entry.dead ? blob : renderEq(blob, gains, live, volume))).catch(() => {
        toast('К этому треку эквалайзер не применился');
        return blob;
      });
    } else if (sig) blob = await quieter(blob, t, live).catch(() => blob);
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
let swapping = false; // пауза ради смены файла, а не от пользователя
function load(url, position) {
  resumeAt = position;
  swapping = true;
  audio.pause(); // пауза не закрывает аудиосессию iOS, в отличие от конца трека
  audio.src = url;
  mark(position);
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
  let url = prepared.get(item.id)?.sig === sigOf(item.id) ? prepared.get(item.id).url : '';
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
  audio.loop = IOS;
  load(url, position);
  S.loading = false;
  if (wanted) audio.play().catch((e) => { if (e.name === 'NotAllowedError') { wanted = false; S.playing = false; emit(); } });
  emit();
  saveSession();
  prepareNext();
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
const recent = () => S.queue.slice(Math.max(0, S.qi - 5), S.qi + 1).map((q) => S.tracks.get(q.id)).filter(Boolean);

function smart(ids, more = {}) {
  return plan(tracksOf(ids), { library: library(), recent: recent(), sessionSkips, moodOf, near, dj: S.dj, hold: S.djMood, energy: energyOf, ...(S.dj ? { limit: S.djMood ? 25 : 40 } : {}), ...more }).map(entry);
}

export function play(ids, { startId, title = 'Медиатека', shuffle = S.shuffle, dj = false } = {}) {
  S.onlinePlayer?.close();
  if (!ids.length) return;
  noteSkip(false);
  sessionSkips = {};
  skipsInRow = 0;
  S.dj = dj;
  S.shuffle = shuffle;
  S.ctx = { ids: [...ids], title };
  if (shuffle) {
    S.queue = startId ? [entry({ id: startId, reason: '' })] : [];
    S.qi = S.queue.length - 1;
    S.queue.push(...smart(ids.filter((id) => id !== startId), startId ? {} : { recent: [] }));
    S.qi = 0;
  } else {
    S.queue = ids.map((id) => entry({ id, reason: '' }));
    S.qi = Math.max(0, ids.indexOf(startId));
  }
  start();
}

// Перестраивает всё, что ещё не сыграно; добавленное вручную остаётся первым.
function replan(more) {
  const head = S.queue.slice(0, S.qi + 1);
  const manual = S.queue.slice(S.qi + 1).filter((q) => q.manual);
  const ctx = S.ctx?.ids || [];
  let rest;
  if (S.shuffle) {
    const used = new Set([...head, ...manual].map((q) => q.id));
    rest = smart(ctx.filter((id) => !used.has(id)), more);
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
    const played = new Set(S.queue.map((q) => q.id)), rest = [...S.tracks.keys()].filter((id) => !played.has(id));
    // Выбранное настроение держим: недавние треки отдыхают, но ради новых в совсем другое настроение не уходим.
    const lately = new Set(S.queue.slice(-Math.min(12, S.tracks.size / 2)).map((q) => q.id));
    const ids = S.dj && S.djMood ? [...S.tracks.keys()].filter((id) => !lately.has(id)) : rest.length >= 10 ? rest : [...S.tracks.keys()].filter((id) => id !== last);
    S.queue.push(...smart(ids, { limit: S.dj ? 40 : 50 }));
  }
}

// Диджей сам выбирает из всей музыки, что поставить и когда сменить настроение.
export function startDj() {
  play([...S.tracks.keys()], { title: 'Диджей', shuffle: true, dj: true });
}
// Выбрать настроение самому; '' возвращает выбор диджею. Нынешний трек доигрывает, меняется то, что после него.
export function setDjMood(mood) {
  S.djMood = mood;
  skipsInRow = 0;
  if (!S.dj || !current()) { startDj(); return; }
  replan();
  prepareNext();
  toast(mood ? `${DJ_MOODS[mood].say} со следующего трека` : 'Дальше настроение выбирает диджей');
  saveSession();
}
export function djLine() {
  if (!S.dj) return '';
  if (S.djMood) return DJ_MOODS[S.djMood].say;
  for (let i = S.qi; i >= 0; i--) if (S.queue[i].say) return S.queue[i].say;
  return '';
}
// Приложение узнало настроение новых треков: пересобираем очередь после следующего, он уже готов к запуску.
whenMoods(() => { if (S.shuffle && S.queue.length) { keepNext(); prepareNext(); emit(); } });

export function toggleShuffle() {
  if (S.dj) { S.dj = false; replan(); prepareNext(); toast('Диджей отдыхает, играет умный шаффл'); saveSession(); return; }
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

// Смена источника должна отменять и отложенный старт после подготовки звука.
export function pauseForOnline() {
  wanted = false;
  audio.pause();
  S.playing = false;
  saveSession();
  emit();
}

export function toggle() {
  if (!current()) return;
  S.onlinePlayer?.close();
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
  if (loadedKey === S.queue[S.qi]?.key) { audio.currentTime = S.position; mark(S.position); }
  emit();
  positionState();
}

/* ---------- Игры с дьяволёнком ---------- */

// Граммофон разогнали: музыка быстрее и выше, как у настоящей пластинки.
export function spin(rate) {
  const r = Math.round(rate * 50) / 50;
  if (audio.playbackRate === r) return;
  audio.preservesPitch = audio.webkitPreservesPitch = false;
  audio.playbackRate = r;
  mark(audio.currentTime);
}
// Кассету отматывают карандашом: звук молчит, место бежит назад, потом трек играет с нового места.
let reel = null;
export function reelStart() {
  if (!live() || S.loading || swapping) return false;
  reel = { key: loadedKey, pos: audio.currentTime, at: 0 };
  swapping = true; // это не пауза пользователя
  audio.pause();
  return true;
}
export function reelBy(sec) {
  if (!reel || reel.key !== loadedKey) return;
  reel.pos = Math.max(0, reel.pos - sec);
  S.position = reel.pos;
  if (performance.now() - reel.at < 90) return;
  reel.at = performance.now();
  audio.currentTime = reel.pos;
  tick();
}
export function reelEnd() {
  const r = reel;
  reel = null;
  if (!r || r.key !== loadedKey) return;
  swapping = false;
  seek(r.pos);
  tick();
  if (wanted) audio.play().catch(() => { wanted = false; S.playing = false; emit(); });
}

// Меняем эквалайзер прямо во время трека: готовим новую версию и продолжаем с того же места.
let eqToken = 0;
export const eqChanged = () => refile(eqActive(S.eq));

// Громкость: на компьютере сразу, на iPhone когда ползунок отпустили.
export function applyVolume() {
  audio.muted = S.volume <= 0;
  if (LIVE_VOLUME) audio.volume = loudness(S.volume);
  else refile(false);
}

async function refile(busy) {
  const item = S.queue[S.qi];
  if (!item || loadedKey !== item.key) return;
  const my = token, mine = ++eqToken;
  S.eqBusy = busy;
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
  skipsInRow = 0;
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
    if (S.dj && !S.djMood && ++skipsInRow >= 2) { skipsInRow = 0; replan({ avoid: moodOf(t) }); toast('Понял, меняю настроение'); } else keepNext();
  }
}

// Следующий трек уже подготовлен, меняем только то, что после него.
function keepNext() {
  const following = S.queue[S.qi + 1];
  if (!following || following.manual) return replan();
  replan({ recent: [...recent(), S.tracks.get(following.id)].filter(Boolean) });
  const rest = S.queue.slice(S.qi + 1).filter((q) => q.id !== following.id);
  S.queue = [...S.queue.slice(0, S.qi + 1), following, ...rest];
}

/* ---------- События <audio> ---------- */

let lastSave = 0;
const live = () => loadedKey && loadedKey === S.queue[S.qi]?.key;

function finished() {
  notePlay();
  failures = 0;
  if (S.repeat === 'one') { counted = false; S.position = 0; audio.currentTime = 0; mark(0); audio.play().catch(() => {}); return; }
  advance();
}

audio.addEventListener('ended', () => { if (live()) finished(); });
audio.addEventListener('timeupdate', () => {
  if (!live() || S.loading || wrapped()) return;
  S.position = audio.currentTime;
  mark(S.position);
  if (audio.loop && document.hidden && S.duration > 3 && S.duration - S.position < 0.35) return finished();
  if (S.duration && S.position > Math.min(S.duration * 0.5, 240)) notePlay();
  tick();
  if (Date.now() - lastSave > 10000) { lastSave = Date.now(); saveSession(); }
});
audio.addEventListener('loadedmetadata', () => {
  if (resumeAt && Math.abs(audio.currentTime - resumeAt) > 1) audio.currentTime = resumeAt;
  resumeAt = 0;
  swapping = false;
  if (live() && Number.isFinite(audio.duration)) { S.duration = audio.duration; positionState(); emit(); }
});
audio.addEventListener('playing', () => { if (live() && !wrapped()) { swapping = false; mark(audio.currentTime); lockButtons(); failures = 0; S.playing = true; positionState(); emit(); } });
audio.addEventListener('pause', () => {
  if (!live() || audio.ended || S.loading || swapping) return;
  mark(audio.currentTime);
  // Пауза снаружи: звонок, наушники, другой плеер.
  S.playing = false;
  if (audio.readyState > 2) wanted = false;
  emit(); saveSession();
});
audio.addEventListener('error', () => { if (live()) fail(); });

/*
 * Когда трек заканчивается сам, iOS закрывает аудиосессию, и при заблокированном экране следующий уже не начнётся.
 * Поэтому на iPhone трек зациклен и до конца не доходит, а возврат к началу мы замечаем и ставим следующий.
 * Событиям одним верить нельзя, в фоне они теряются и запаздывают: сверяем место с тем, где трек должен быть по часам.
 */
const last = { t: 0, at: 0, moving: false };
function mark(t) { last.t = t; last.at = performance.now(); last.moving = !audio.paused; }
function wrapped() {
  if (!audio.loop || !live() || S.loading || swapping) return false;
  const t = audio.currentTime, d = audio.duration;
  const expected = last.t + (last.moving ? (performance.now() - last.at) / 1000 : 0);
  if (!(d > 3) || t > last.t - 1 || expected < d - 1.5) return false;
  finished();
  return true;
}
for (const e of ['seeking', 'seeked']) audio.addEventListener(e, wrapped);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveSession(); else wrapped(); });

const tickers = new Set();
export const onTick = (f) => { tickers.add(f); return () => tickers.delete(f); };
const tick = () => tickers.forEach((f) => f());

/* ---------- Экран блокировки ---------- */

const ms = navigator.mediaSession;
async function setMetadata() {
  if (!ms || S.onlinePlayer) return;
  const t = current();
  if (!t) { ms.metadata = null; return; }
  const base = { title: t.title, artist: t.artist || 'Неизвестный исполнитель', album: t.album };
  const fallback = [{ src: new URL('hollow-512.png', location.href).href, sizes: '512x512', type: 'image/png' }];
  ms.metadata = new MediaMetadata({ ...base, artwork: fallback });
  if (!t.cover) return;
  const blob = await db.get('covers', t.id).catch(() => null);
  if (!blob) return;
  const r = new FileReader();
  r.onload = () => {
    if (!S.onlinePlayer && current()?.id === t.id) ms.metadata = new MediaMetadata({ ...base, artwork: [{ src: r.result, sizes: '600x600', type: 'image/jpeg' }] });
  };
  r.readAsDataURL(blob);
}
function positionState() {
  if (S.onlinePlayer) return;
  try {
    if (S.duration) ms?.setPositionState({ duration: S.duration, position: Math.min(S.position, S.duration), playbackRate: 1 });
  } catch { /* не поддерживается */ }
}
// iOS забывает обработчики, заданные до начала звука, и рисует вместо них ±10 секунд. Поэтому задаём их при каждом старте.
export function lockButtons() {
  if (!ms) return;
  const on = (a, f) => { try { ms.setActionHandler(a, f); } catch { /* не поддерживается */ } };
  on('seekbackward', null);
  on('seekforward', null);
  const route=fn=>event=>{
    const p=S.onlinePlayer;
    if (p) { if (p.native) fn(p,event);return; }
    fn(null,event);
  };
  on('play', route(p=>{
    if (p) { if (!p.playing && !p.loading) p.toggle();return; }
    if (!wanted || audio.paused) { wanted=false;S.playing=false;toggle(); }
  }));
  on('pause',route(p=>{ if (p ? p.playing : wanted || S.playing) p ? p.toggle() : toggle(); }));
  on('nexttrack',route(p=>p ? p.next() : next()));
  on('previoustrack',route(p=>p ? p.prev() : prev()));
  on('seekto',route((p,e)=>p ? p.seek(e.seekTime) : seek(e.seekTime)));
}
lockButtons();
export { setMetadata as refreshMetadata };
