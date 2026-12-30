import * as db from './db.js';
import { S, emit, toast, current, library, updateTrack, saveKv, saveSession } from './store.js';
import { plan, heldLimit, matching, artistKey, DJ_MOODS } from './shuffle.js';
import { apart, mixed, albumEnd, placeFor } from './queue.js';
import { factor, fadeFor, fall, levelDb, rise, shapeKey, shapeSteps, wavFadeIn, SLEEP_FADE, STEP_DB } from './sound.js';
import { energyOf, moodOf, near, whenMoods } from './mood.js';
import { notePlayed } from './journal.js';
import { loudness, mp3Gain, steps } from './gain.js';
import { eqActive, eqKey, inTurn, renderEq, MAX_SECONDS } from './eq.js';

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Проигрывателей два: в плавном переходе одна песня ещё затихает, а другая уже звучит. audio это тот, что сейчас главный.
const decks = [0, 1].map(() => {
  const a = document.createElement('audio');
  a.setAttribute('playsinline', '');
  a.preload = 'auto';
  document.body.append(a);
  return a;
});
export let audio = decks[0];
const spare = () => decks[audio === decks[0] ? 1 : 0];
export const onDeck = (event, f) => decks.forEach((a) => a.addEventListener(event, (e) => { if (a === audio) f(e); }));
// Что умеет только онлайн-плеер и экран: их подключают web-player.js и app.jsx.
export const hooks = { guest() {}, show() {} };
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
// Своя настройка песни важнее общей.
export const eqOf = (t) => (t?.eq ? { on: true, gains: t.eq } : S.eq);
const levelOf = (t) => levelDb(t?.mood, S.level);
// На iPhone громкость, выравнивание и затухание записаны в самом файле, на компьютере их ведёт проигрыватель.
const quiet = (t) => (LIVE_VOLUME ? 0 : Math.max(-60, steps(S.volume) + Math.round(levelOf(t) / STEP_DB)));
let sleepFade = null; // { id, sleep: [с, по] }: на iPhone затухание таймера тоже записывается в файл
function shapeOf(t) {
  if (LIVE_VOLUME || !t) return null;
  const x = fadeFor(S.fade, t.duration), shape = {};
  if (x) shape.out = [t.duration - x, t.duration];
  if (sleepFade?.id === t.id) shape.sleep = sleepFade.sleep;
  return shape.out || shape.sleep ? shape : null;
}
function sigOf(id) {
  const t = S.tracks.get(id), q = quiet(t), shape = shapeKey(shapeOf(t));
  const eq = t && t.duration <= MAX_SECONDS ? eqKey(eqOf(t)) : '';
  return q || shape ? `${eq}|${q}|${shape}` : eq;
}
async function shaped(blob, t, live, gain, shape) {
  if (/mpeg|mp3/.test(blob.type) || /\.mp3$/i.test(t.fileName)) {
    const out = mp3Gain(await blob.arrayBuffer(), gain, shape && ((at) => shapeSteps(shape, at)));
    if (out) return new Blob([out], { type: 'audio/mpeg' });
  }
  return t.duration <= MAX_SECONDS ? inTurn(() => (live() ? renderEq(blob, [0, 0, 0, 0, 0, 0, 0], live, factor(gain * STEP_DB), shape) : blob)) : blob;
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
    const live = () => !entry.dead, eq = eqOf(t), gain = quiet(t), shape = shapeOf(t);
    if (t && t.duration <= MAX_SECONDS && eqActive(eq)) {
      blob = await inTurn(() => (entry.dead ? blob : renderEq(blob, eq.gains, live, factor(gain * STEP_DB), shape))).catch(() => {
        toast('К этому треку эквалайзер не применился');
        return blob;
      });
    } else if (sig) blob = await shaped(blob, t, live, gain, shape).catch(() => blob);
    if (entry.dead) throw new Error('stale');
    entry.blob = blob;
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
  if (e.url) setTimeout(() => URL.revokeObjectURL(e.url), 25000);
}

function prepareNext() {
  ensureTail();
  const now = S.queue[S.qi]?.id, next = S.queue[S.qi + 1]?.id;
  for (const id of [...prepared.keys()]) if (id !== now && id !== next) release(id);
  if (next && next !== now && S.tracks.has(next)) prepare(next);
}

// Safari разрешает звук только после касания: первое касание «открывает» элемент беззвучным файлом.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
addEventListener('click', () => {
  // Запасные сразу останавливаем: доигрывая тишину, они отбирали бы звук у песни.
  for (const a of [...decks, ...extra]) if (!a.src) { a.src = SILENCE; a.play().catch(() => {}); if (a !== audio) a.pause(); }
}, { capture: true, once: true });
const extra = [];
export const openWithTap = (a) => { extra.push(a); };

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
  endBlend();
  wanted = autoplay;
  counted = false;
  heard(item);
  if (sleepFade?.id !== item.id) sleepFade = null;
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
  setLevels();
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

// Настроение, которое выбрал слушатель: у диджея и у шаффла оно своё.
const holdOf = () => (S.dj ? S.djMood : S.shuffle ? S.mood : '');

const artistOf = (id) => artistKey(S.tracks.get(id) || {});
function smart(ids, more = {}) {
  const pool = tracksOf(ids);
  let list;
  if (S.mix.pure && !S.dj) list = mixed(pool).map((t) => ({ id: t.id, reason: '' }));
  else {
    const hold = holdOf(), limit = hold ? heldLimit(pool, hold, energyOf) : S.dj ? 40 : more.limit;
    list = plan(pool, { library: library(), recent: recent(), sessionSkips, moodOf, near, dj: S.dj, hold, energy: energyOf, ...more, ...(limit ? { limit } : {}) });
  }
  if (S.mix.apart) list = apart(list, (x) => artistOf(x.id), (more.recent || recent()).map(artistKey).at(-1) || '');
  return list.map(entry);
}

/*
 * Круг: какие песни списка уже звучали. Пока не прозвучат все, ни одна не повторяется, даже если шаффл включить заново.
 * У диджея кругов нет, он сам решает, что вернуть.
 */
const roundOf = () => (S.dj || !S.ctx ? [] : (S.rounds[S.ctx.title] ||= []));
function heard(item) {
  if (!S.ctx || S.dj || !item?.id) return;
  const r = roundOf();
  if (!r.includes(item.id)) r.push(item.id);
  const names = Object.keys(S.rounds);
  if (names.length > 12) delete S.rounds[names.find((n) => n !== S.ctx.title)];
  saveKv('rounds');
}
function fresh(ids) {
  const r = new Set(roundOf()), out = ids.filter((id) => S.tracks.has(id) && !r.has(id));
  return out;
}
const newRound = () => { if (S.ctx) S.rounds[S.ctx.title] = []; };

export function play(ids, { startId, title = 'Медиатека', shuffle = S.shuffle, dj = false } = {}) {
  S.onlinePlayer?.close();
  if (!ids.length) return;
  noteSkip(false);
  sessionSkips = {};
  skipsInRow = 0;
  S.dj = dj;
  S.shuffle = shuffle;
  S.ctx = { ids: [...ids], title };
  // В маленьком альбоме держать настроение не из чего: он играет весь.
  if (ids.length < Math.min(30, S.tracks.size)) S.mood = '';
  if (shuffle) {
    S.queue = startId ? [entry({ id: startId, reason: '' })] : [];
    S.qi = S.queue.length - 1;
    let left = dj ? ids : fresh(ids);
    if (!left.some((id) => id !== startId)) { newRound(); left = ids; }
    S.queue.push(...smart(left.filter((id) => id !== startId), startId ? {} : { recent: [] }));
    S.qi = 0;
  } else {
    S.queue = ids.map((id) => entry({ id, reason: '' }));
    S.qi = Math.max(0, ids.indexOf(startId));
  }
  start();
}

// Музыка переехала сюда с другого устройства: та же очередь, та же песня, та же секунда (src/handoff.js).
export function adopt({ queue, qi, position, ctx, shuffle, repeat, dj, djMood, mood }) {
  S.onlinePlayer?.close();
  sessionSkips = {}; skipsInRow = 0;
  Object.assign(S, { ctx, shuffle, repeat, dj, djMood: DJ_MOODS[djMood] ? djMood : '', mood: DJ_MOODS[mood] ? mood : '', queue: queue.map(entry), qi });
  if (shuffle && !dj) for (const q of S.queue.slice(0, qi)) heard(q);
  if (!S.queue[qi].online) { start(position); return; }
  S.qi--;
  advance();
  const p = S.onlinePlayer;
  if (p) p.resumeAt = position;
}

// Перестраивает всё, что ещё не сыграно; добавленное вручную остаётся первым.
function replan(more) {
  const head = S.queue.slice(0, S.qi + 1);
  const mine = S.queue.slice(S.qi + 1).filter((q) => q.manual), manual = mine.filter((q) => q.manual === true);
  const ctx = S.ctx?.ids || [];
  let rest;
  if (S.shuffle) {
    const used = new Set([...(S.dj ? head : head.slice(-1)), ...mine].map((q) => q.id));
    rest = smart((S.dj ? ctx : fresh(ctx)).filter((id) => !used.has(id)), more);
  } else {
    rest = ctx.slice(ctx.indexOf(S.queue[S.qi]?.id) + 1).filter((id) => S.tracks.has(id)).map((id) => entry({ id, reason: '' }));
  }
  S.queue = [...head, ...manual, ...rest];
  // «После альбома» и «в конец» сохраняют своё место и в новой очереди.
  for (const q of mine.filter((x) => x.manual === 'album')) S.queue.splice(afterAlbum(), 0, q);
  S.queue.push(...mine.filter((q) => q.manual === 'end'));
}

// Очередь не должна кончаться: повтор альбома или продолжение из медиатеки.
function ensureTail() {
  if (S.qi + 1 < S.queue.length || !S.queue.length) return;
  if (S.queue.length > 500) { S.queue = S.queue.slice(-100); S.qi = S.queue.length - 1; }
  const last = S.queue[S.qi].id;
  // Таймер «после плейлиста»: дальше списка не идём.
  const listOnly = S.sleep?.mode === 'list', own = (S.ctx?.ids || []).filter((id) => S.tracks.has(id));
  if (S.shuffle && !S.dj) {
    // Сначала всё, что в этом списке ещё не звучало.
    const left = fresh(own).filter((id) => id !== last), hold = holdOf();
    if (left.length && (!hold || matching(tracksOf(left), hold, energyOf) >= 5)) { S.queue.push(...smart(left)); return; }
    if (listOnly) return;
    // Выбранное настроение держим: подходящие песни кончились, поэтому возвращаем их, а недавние отдыхают.
    if (hold && own.length >= Math.min(30, S.tracks.size)) {
      const lately = new Set(S.queue.slice(-Math.min(12, S.tracks.size / 2)).map((q) => q.id));
      S.queue.push(...smart(own.filter((id) => !lately.has(id))));
      return;
    }
    if (own.length > 1 && (S.repeat === 'all' || S.mix.pure || own.length >= S.tracks.size)) { newRound(); S.queue.push(...smart(own.filter((id) => id !== last))); return; }
    if (S.repeat !== 'all') {
      const played = new Set([...S.queue.map((q) => q.id), ...roundOf()]), rest = [...S.tracks.keys()].filter((id) => !played.has(id));
      S.queue.push(...smart(rest.length >= 10 ? rest : [...S.tracks.keys()].filter((id) => id !== last), { limit: 50 }));
      return;
    }
  }
  if (listOnly) return;
  if (S.repeat === 'all') S.queue.push(...own.map((id) => entry({ id, reason: '' })));
  else if (S.dj) {
    const played = new Set(S.queue.map((q) => q.id)), all = [...S.tracks.keys()], rest = all.filter((id) => !played.has(id));
    const lately = new Set(S.queue.slice(-Math.min(12, S.tracks.size / 2)).map((q) => q.id));
    S.queue.push(...smart(holdOf() ? all.filter((id) => !lately.has(id)) : rest.length >= 10 ? rest : all.filter((id) => id !== last), { limit: 40 }));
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
// То же для умного шаффла: он остаётся в альбоме или списке, который играет.
export function setMood(mood) {
  if (S.dj) { setDjMood(mood); return; }
  S.mood = mood;
  if (S.mix.pure) { S.mix = { ...S.mix, pure: false }; saveKv('mix'); }
  S.shuffle = true;
  replan();
  ensureTail();
  prepareNext();
  toast(mood ? `${DJ_MOODS[mood].say} со следующего трека` : 'Дальше чередую настроения');
  saveSession();
}
// Настоящее случайное: без подбора по настроению. apart: один исполнитель не идёт подряд.
export function setMix(patch) {
  S.mix = { ...S.mix, ...patch };
  saveKv('mix');
  if (patch.pure) { S.mood = ''; S.shuffle = true; }
  if (S.queue.length && S.shuffle) { patch.pure ? replan() : keepNext(); ensureTail(); prepareNext(); }
  emit();
  saveSession();
}
export function djLine() {
  if (!S.dj && S.mix.pure) return 'Настоящее случайное';
  if (!S.dj) return S.mood ? DJ_MOODS[S.mood].say : 'Любое настроение';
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

const inList = (id) => !!S.ctx?.ids.includes(id);
// Играет альбом: все песни из него или это свой альбом.
function wholeAlbum() {
  const ids = S.ctx?.ids || [], name = S.tracks.get(ids[0])?.album;
  return ids.length > 1 && (S.albums.some((a) => a.name === S.ctx.title && a.ids.length >= ids.length) || (!!name && ids.every((id) => S.tracks.get(id)?.album === name)));
}
const afterAlbum = () => albumEnd(S.queue, S.qi, (id) => S.tracks.get(id), inList, wholeAlbum());

const ADDED = { next: 'Сыграет следующим', end: 'Добавлено в конец очереди', album: 'Сыграет после этого альбома' };
/** what: { id } песня с устройства или { online } онлайн-запись. how: now, next, end, album, replace. */
export function enqueue(what, how) {
  if (what.id && (how === 'replace' || !S.queue.length)) return play([what.id], { startId: what.id, title: S.tracks.get(what.id)?.title || 'Очередь', shuffle: false });
  const item = entry({ ...what, reason: 'Добавлено тобой', manual: ['end', 'album'].includes(how) ? how : true });
  const at = placeFor(how, S.queue, S.qi, (id) => S.tracks.get(id), inList, wholeAlbum());
  S.queue.splice(at, 0, item);
  if (how === 'now') { noteSkip(false); advance(); return; }
  prepareNext();
  saveSession();
  toast(ADDED[how]);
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
  endBlend();
  audio.pause();
  S.playing = false;
  saveSession();
  emit();
}

export function toggle() {
  if (!current()) return;
  S.onlinePlayer?.close();
  if (wanted || S.playing) { wanted = false; endBlend(); audio.pause(); S.playing = false; emit(); saveSession(); return; }
  if (loadedKey !== S.queue[S.qi].key) { start(S.position); return; }
  wanted = true;
  audio.play().catch(() => start(S.position));
}

export const hasNext = () => S.qi + 1 < S.queue.length || S.shuffle || S.repeat === 'all';
export function next() {
  noteSkip();
  advance();
}

function advance() {
  ensureTail();
  if (S.sleep?.mode === 'count' && S.sleep.left > 1) S.sleep = { ...S.sleep, left: S.sleep.left - 1 };
  // Онлайн-запись в очереди играет онлайн-плеер, потом музыка возвращается сюда.
  const online = S.queue[S.qi + 1]?.online;
  if (online) {
    S.queue.splice(S.qi + 1, 1);
    loadedKey = ''; S.position = 0; token++;
    pauseForOnline();
    hooks.guest(online, advance);
    return;
  }
  if (S.qi + 1 >= S.queue.length) {
    wanted = false; token++; audio.pause(); audio.loop = false;
    S.playing = false; S.loading = false; S.position = 0; loadedKey = '';
    endBlend();
    S.sleep = null;
    emit(); saveSession();
    return;
  }
  S.qi++;
  start();
}

// force: всегда предыдущая песня. Без него кнопка сначала возвращает к началу нынешней.
export function prev(force) {
  if ((S.position > 4 && force !== true) || S.qi <= 0) return seek(0);
  S.qi--;
  start();
}

export function seek(sec) {
  endBlend();
  S.position = Math.max(0, Math.min(sec, S.duration || sec));
  if (loadedKey === S.queue[S.qi]?.key) { audio.currentTime = S.position; mark(S.position); }
  emit();
  positionState();
}

// Меняем эквалайзер прямо во время трека: готовим новую версию и продолжаем с того же места.
let eqToken = 0;
export const eqChanged = () => refile(eqActive(eqOf(current())));

// Громкость: на компьютере сразу, на iPhone когда ползунок отпустили.
export function applyVolume() {
  setLevels();
  if (!LIVE_VOLUME) refile(false);
}
// Поменялись переходы, выравнивание или устройство.
export function soundChanged() {
  shown.key = '';
  setLevels();
  refile(!LIVE_VOLUME && eqActive(eqOf(current())));
}

/* ---------- Громкость двух проигрывателей ---------- */

let blend = null; // { old, key, from, seconds, level }: старая песня затихает
let levelTimer = 0;
const shown = { key: '', level: 1 }; // выравнивание не меняем посреди песни, даже если её только что замерили
function setLevels() {
  for (const a of decks) a.muted = S.volume <= 0;
  const key = S.queue[S.qi]?.key || '';
  if (shown.key !== key) { shown.key = key; shown.level = factor(levelOf(current())); }
  if (!LIVE_VOLUME) return;
  const base = loudness(S.volume), k = blend ? (performance.now() - blend.from) / 1000 / blend.seconds : 1;
  audio.volume = Math.max(0, Math.min(1, base * shown.level * rise(k) * sleepLevel()));
  if (blend) blend.old.volume = Math.max(0, Math.min(1, base * blend.level * fall(k)));
}
function moveLevels() {
  clearInterval(levelTimer);
  levelTimer = setInterval(() => {
    if (blend && performance.now() - blend.from > blend.seconds * 1000 + 200) endBlend();
    setLevels();
    if (!blend && sleepLevel() === 1) clearInterval(levelTimer);
  }, 40);
}
function endBlend() {
  blending = 0;
  if (!blend) return;
  const { old } = blend;
  blend = null;
  old.loop = false;
  old.pause();
  setLevels();
}

/* ---------- Плавный переход ---------- */

let blending = 0, refused = false;
let joined = null; // на iPhone: копия следующей песни с плавным началом
const lastNow = () => S.sleep?.mode === 'track' || (S.sleep?.mode === 'count' && S.sleep.left <= 1);
function fadeNow() {
  const next = S.queue[S.qi + 1], t = S.tracks.get(next?.id);
  if (!S.fade || refused || !t || blend || S.repeat === 'one' || lastNow() || next.id === S.queue[S.qi].id) return 0;
  return Math.min(fadeFor(S.fade, S.duration), fadeFor(S.fade, t.duration));
}
async function join(id, seconds) {
  const sig = `${sigOf(id)}|${seconds.toFixed(1)}`;
  if (joined?.id === id && joined.sig === sig) return;
  if (joined?.url) { const u = joined.url; setTimeout(() => URL.revokeObjectURL(u), 25000); }
  const mine = joined = { id, sig, url: '' };
  try {
    await prepare(id);
    const blob = prepared.get(id)?.blob;
    let out = null;
    if (/wav/.test(blob.type)) out = await wavFadeIn(blob, seconds);
    else {
      const buf = mp3Gain(await blob.arrayBuffer(), 0, (at) => shapeSteps({ in: [0, seconds] }, at));
      if (buf) out = new Blob([buf], { type: 'audio/mpeg' });
    }
    if (joined === mine) mine.url = URL.createObjectURL(out || blob);
  } catch { /* перейдём без плавного начала */ }
}
function maybeBlend() {
  const seconds = fadeNow(), left = S.duration - S.position;
  if (!seconds || !wanted || audio.paused || blending) return;
  const id = S.queue[S.qi + 1].id;
  if (!LIVE_VOLUME && left < seconds + 25) join(id, seconds);
  if (left > seconds || left < 0.6) return;
  const url = LIVE_VOLUME ? (prepared.get(id)?.sig === sigOf(id) && prepared.get(id).url) : joined?.id === id && joined.url;
  if (!url) return;
  const next = spare(), key = S.queue[S.qi + 1].key, my = token, turn = blending = performance.now();
  next.loop = IOS;
  next.src = url;
  next.muted = audio.muted;
  if (LIVE_VOLUME) next.volume = 0;
  // Песню меняем, только когда вторая уже зазвучала: если телефон откажет, первая спокойно доиграет.
  next.play().then(() => {
    if (blending !== turn || my !== token || S.queue[S.qi + 1]?.key !== key || !wanted) { next.pause(); if (blending === turn) blending = 0; return; }
    notePlay();
    if (S.sleep?.mode === 'count') S.sleep = { ...S.sleep, left: S.sleep.left - 1 };
    blend = { old: audio, from: performance.now(), seconds: Math.max(0.5, Math.min(seconds, S.duration - audio.currentTime)), level: shown.level };
    blending = 0;
    audio = next;
    blend.old.loop = false;
    token++;
    S.qi++;
    counted = false; failures = 0; resumeAt = 0; swapping = false;
    loadedKey = key;
    heard(S.queue[S.qi]);
    S.position = audio.currentTime;
    S.duration = Number.isFinite(audio.duration) ? audio.duration : S.tracks.get(id).duration;
    mark(S.position);
    setLevels(); moveLevels();
    setMetadata(); lockButtons(); positionState();
    emit(); saveSession(); prepareNext();
  }, () => { if (blending === turn) { blending = 0; refused = true; } });
}

/* ---------- Таймер сна ---------- */

/** mode: time (value минут), track, list, count (value песен). fade: последние полминуты всё тише. */
export function setSleep(mode, value, fade = true) {
  sleepFade = null;
  clearTimeout(sleepTimer);
  S.sleep = mode ? { mode, value, fade, until: mode === 'time' ? Date.now() + value * 60e3 : 0, left: mode === 'count' ? value : 0 } : null;
  if (S.sleep?.mode === 'list' && S.queue.length && !S.onlinePlayer) { replan(); ensureTail(); }
  if (S.sleep?.mode === 'time') sleepTimer = setTimeout(sleepTick, value * 60e3 + 50);
  setLevels();
  if (S.queue.length) { refile(false); prepareNext(); }
  emit();
}
let sleepTimer = 0;
// Сколько секунд осталось играть. У онлайн-плеера p своё время и своя очередь.
function sleepLeft(p = S.onlinePlayer) {
  const s = S.sleep;
  if (!s) return Infinity;
  if (s.mode === 'time') return (s.until - Date.now()) / 1000;
  const end = p ? (p.audio?.duration || p.duration) - (p.audio?.currentTime || 0) : S.duration - S.position;
  const last = lastNow() || (s.mode === 'list' && (p ? !p.more?.() : S.qi + 1 >= S.queue.length));
  return last && end > 0 ? end : Infinity;
}
export function sleepLevel(p) {
  if (!S.sleep?.fade) return 1;
  const k = Math.max(0, Math.min(1, sleepLeft(p) / SLEEP_FADE));
  return k * k;
}
// Песня кончилась сама: пора ли замолчать. Заодно считает песни.
export function sleepEnds(p) {
  if (!S.sleep) return false;
  if (lastNow() || (S.sleep.mode === 'list' && (p ? !p.more?.() : S.qi + 1 >= S.queue.length))) return true;
  if (p && S.sleep.mode === 'count') S.sleep = { ...S.sleep, left: S.sleep.left - 1 };
  return false;
}
export function sleepTick() {
  if (!S.sleep) return;
  const left = sleepLeft();
  if (S.sleep.mode === 'time' && left <= 0) { sleepNow(); return; }
  if (!S.sleep.fade || left > SLEEP_FADE || S.onlinePlayer) return;
  if (LIVE_VOLUME) moveLevels();
  else if (!sleepFade && S.playing && current()) {
    sleepFade = { id: current().id, sleep: [S.position + 0.5, S.position + 0.5 + Math.max(3, left - 1)] };
    refile(false);
  }
}
// ended: песня доиграла, в следующий раз начнём со следующей.
function sleepNow(ended) {
  clearTimeout(sleepTimer);
  const p = S.onlinePlayer;
  S.sleep = null; sleepFade = null;
  // В общей комнате засыпаю только я: пауза остановила бы музыку всем.
  if (p?.session?.guide) p.close();
  else if (p) { if (p.playing) p.toggle?.(); p.volume?.(); } else {
    wanted = false; endBlend(); audio.pause(); S.playing = false;
    if (ended) { if (S.qi + 1 < S.queue.length) S.qi++; S.position = 0; S.duration = current()?.duration || 0; setMetadata(); }
    // Затухание записано в файле: при следующем запуске берём обычный.
    if (ended || !LIVE_VOLUME) { loadedKey = ''; token++; }
    setLevels();
    saveSession();
  }
  toast('Таймер сна остановил музыку');
  emit();
}
export { sleepNow };

/* ---------- Прослушивание по зажатию ---------- */

// Музыка замирает и потом продолжается с того же места. Ответ говорит, играла ли она.
let hushed = false;
export function hush() {
  hushed = wanted && !audio.paused;
  if (hushed) { endBlend(); audio.pause(); }
  return hushed;
}
export function unhush() {
  if (!hushed) return;
  hushed = false;
  if (wanted) audio.play().catch(() => { wanted = false; S.playing = false; emit(); });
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
  notePlayed(t);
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
  if (blending) blending = 0;
  notePlay();
  failures = 0;
  if (sleepEnds()) { sleepNow(true); return; }
  if (S.repeat === 'one') { counted = false; S.position = 0; audio.currentTime = 0; mark(0); audio.play().catch(() => {}); return; }
  advance();
}

onDeck('ended', () => { if (live()) finished(); });
onDeck('timeupdate', () => {
  if (!live() || S.loading || wrapped()) return;
  S.position = audio.currentTime;
  mark(S.position);
  if (audio.loop && document.hidden && S.duration > 3 && S.duration - S.position < 0.35) return finished();
  sleepTick();
  maybeBlend();
  if (S.duration && S.position > Math.min(S.duration * 0.5, 240)) notePlay();
  tick();
  if (Date.now() - lastSave > 10000) { lastSave = Date.now(); saveSession(); }
});
onDeck('loadedmetadata', () => {
  if (resumeAt && Math.abs(audio.currentTime - resumeAt) > 1) audio.currentTime = resumeAt;
  resumeAt = 0;
  swapping = false;
  if (live() && Number.isFinite(audio.duration)) { S.duration = audio.duration; positionState(); emit(); }
});
onDeck('playing', () => { if (live() && !wrapped()) { swapping = false; mark(audio.currentTime); lockButtons(); failures = 0; S.playing = true; positionState(); emit(); } });
onDeck('pause', () => {
  if (!live() || audio.ended || S.loading || swapping || hushed) return;
  mark(audio.currentTime);
  // Пауза снаружи: звонок, наушники, другой плеер.
  S.playing = false;
  if (audio.readyState > 2) wanted = false;
  emit(); saveSession();
});
onDeck('error', () => { if (live()) fail(); });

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
for (const e of ['seeking', 'seeked']) onDeck(e, wrapped);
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
