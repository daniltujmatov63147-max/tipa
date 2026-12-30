import * as db from './db.js';
import { DJ_MOODS } from './shuffle.js';

export const S = {
  ready: false,
  tracks: new Map(),
  onlineTracks: [],  // Ссылки хранятся отдельно, чтобы не смешать их с локальной очередью.
  playlists: [], // перенесённые списки песен: src/transfer-state.js
  genrePlaylists: [], // сохранённые подборки по жанрам: src/genre-ui.jsx
  checked: {}, // по спискам: каким песням не нашлось файла, который разрешено скачать
  onlineStats: {}, sortOrders: {},
  albums: [],
  eq: { on: false, gains: [0, 0, 0, 0, 0, 0, 0] },
  theme: 'system',
  tint: 'cover', // цвет приложения: 'cover' по обложке трека, 'own' всегда свой
  still: false, // без анимаций
  look: 'auto', // анимация музыки: gramophone, cassette, pixels, wave или auto (по году трека)
  room: '', // комната вокруг плеера: src/room-list.js
  shelf: [], // альбомы на полке: src/shelf.js
  tabs: ['listen', 'library', 'news', 'settings'], // порядок вкладок, диджей всегда посередине
  volume: 1,
  fade: 0, // плавный переход, секунд; 0 выключен
  level: true, // выравнивать громкость разных песен
  mix: { pure: false, apart: false }, // настоящее случайное; один исполнитель не подряд
  rounds: {}, // что уже звучало в каждом списке: src/player.js
  sleep: null, // таймер сна
  peek: null, // песня, которую слушают, пока держат палец
  sound: { now: '', sets: {} }, // свои настройки для наушников, машины и колонок: src/devices.js
  news: { follow: [], muted: [], unseen: [] }, // на кого подписан и что ещё не видел
  feed: { stories: [], storiesAt: 0, artists: {}, own: {}, recs: [], asked: [] },
  feedBusy: false, feedError: false,
  // Очередь и плеер
  queue: [], qi: -1, ctx: null, shuffle: true, dj: false, djMood: '', mood: '', repeat: 'off',
  playing: false, loading: false, eqBusy: false, position: 0, duration: 0,
  lyrics: null, // текст текущего трека
  importing: null, toast: null,
  // Связь телефона и компьютера: src/link.js
  link: null, // { secret, name }
  gone: [], // что удалено здесь и не должно вернуться со второго устройства
  sync: { state: 'off', get: null, give: null, error: '' },
  pair: null,
  listening: null, // сколько треков уже прослушано ради настроения
  side: { pinned: false, width: 208 }, // разделы слева на компьютере: src/rail.jsx
  hue: 302, // цвет моего призрака у друзей: src/party.js
  letters: [], // отправленные и полученные кассеты: src/letter-page.jsx
  away: null, // музыка на втором устройстве: src/handoff.js
  jam: null, taping: false, tapeSongs: null, // комната и кассета, которую сейчас собирают
  hintOff: false, // подсказку про компьютер закрыли
};

const subs = new Set();
let scheduled = false;
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export function emit() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; subs.forEach((f) => f()); });
}

// Медиатека поменялась: об этом узнаёт второе устройство.
const watchers = new Set();
export const onChange = (fn) => { watchers.add(fn); };
export const changed = () => watchers.forEach((f) => f());

let toastTimer;
export function toast(text, action) {
  S.toast = { text, action };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { S.toast = null; emit(); }, action ? 6000 : 3500);
  emit();
}

export const library = () => [...S.tracks.values()];
export const current = () => S.tracks.get(S.queue[S.qi]?.id);

export async function load() {
  const [tracks, albums, eq, theme, tint, still, news, feed, session, link, gone, hintOff, volume, tabs, look, online, onlineStats, sortOrders, side, playlists, checked, genrePlaylists, room, shelf, hue, letters, fade, level, mix, rounds, sound] = await Promise.all([
    db.all('tracks'), db.all('albums'), ...['eq', 'theme', 'tint', 'still', 'news', 'feed', 'session', 'link', 'gone', 'hintOff', 'volume', 'tabs', 'look', 'onlineTracks', 'onlineStats', 'sortOrders', 'side', 'playlists', 'checked', 'genrePlaylists', 'room', 'shelf', 'hue', 'letters', 'fade', 'level', 'mix', 'rounds', 'sound'].map((k) => db.get('kv', k)),
  ]);
  if (typeof room === 'string') S.room = room;
  if (Array.isArray(shelf)) S.shelf = shelf.filter((x) => x?.id && x.kind);
  if (onlineStats && typeof onlineStats === 'object') S.onlineStats = onlineStats;
  if (sortOrders && typeof sortOrders === 'object') S.sortOrders = sortOrders;
  if (Array.isArray(genrePlaylists)) S.genrePlaylists=genrePlaylists.filter(x=>x?.id && Array.isArray(x.tracks) && Array.isArray(x.device)).slice(0,32);
  if (Array.isArray(playlists)) S.playlists = playlists.filter(x=>x?.id && Array.isArray(x.tracks));
  if (checked && typeof checked === 'object') S.checked = checked;
  if (Array.isArray(online)) S.onlineTracks = online;
  S.tracks = new Map(tracks.sort((a, b) => b.added - a.added).map((t) => [t.id, t]));
  S.albums = albums.sort((a, b) => b.created - a.created);
  if (eq) S.eq = eq;
  if (theme) S.theme = theme;
  if (tint) S.tint = tint;
  if (link) S.link = link;
  if (gone) S.gone = gone;
  if (side?.width >= 170 && side.width <= 380) S.side = { pinned: !!side.pinned, width: side.width };
  if (Number(hue)) S.hue = Number(hue);
  if (Array.isArray(letters)) S.letters = letters.filter((x) => x?.link && x.letter);
  S.hintOff = !!hintOff;
  if (fade >= 0 && fade <= 12) S.fade = fade;
  if (level === false) S.level = false;
  if (mix) S.mix = { pure: !!mix.pure, apart: !!mix.apart };
  if (rounds && typeof rounds === 'object') S.rounds = rounds;
  if (sound?.sets) S.sound = sound;
  if (volume >= 0) S.volume = volume;
  if (['wave', 'pixels', 'cassette', 'gramophone', 'retro', 'auto'].includes(look)) S.look = look;
  if (tabs?.length === 4 && S.tabs.every((x) => tabs.includes(x))) S.tabs = tabs;
  // Системную «уменьшить движение» не слушаем: Данила просил анимации и там, где она включена. Выключатель в настройках.
  S.still = still ?? false;
  if (news) S.news = { follow: news.follow, muted: news.muted, unseen: news.unseen || [], at: news.at || 0 };
  if (feed) S.feed = { ...S.feed, ...feed };
  if (session) {
    const queue = session.queue.filter((q) => S.tracks.has(q.id) || q.online);
    const at = queue.findIndex((q) => q.key === session.queue[session.qi]?.key);
    Object.assign(S, { shuffle: session.shuffle, dj: !!session.dj, djMood: DJ_MOODS[session.djMood] ? session.djMood : '', mood: DJ_MOODS[session.mood] ? session.mood : '', repeat: session.repeat, ctx: session.ctx });
    if (at >= 0) Object.assign(S, { queue, qi: at, position: session.position, duration: S.tracks.get(queue[at].id)?.duration || 0 });
  }
  S.ready = true;
  emit();
}

// Другая вкладка что-то сохранила: берём медиатеку из хранилища заново, иначе эта показывала бы старое и затёрла новое.
let rereadTimer;
export const followTabs = () => db.onOtherTab(() => {
  clearTimeout(rereadTimer);
  rereadTimer = setTimeout(async () => {
    if (!S.ready) return;
    try {
      const [tracks, albums, playlists, online, genre, gone, link] = await Promise.all([db.all('tracks'), db.all('albums'), ...['playlists', 'onlineTracks', 'genrePlaylists', 'gone', 'link'].map((k) => db.get('kv', k))]);
      S.tracks = new Map(tracks.sort((a, b) => b.added - a.added).map((t) => [t.id, t]));
      S.albums = albums.sort((a, b) => b.created - a.created);
      S.playlists = playlists || [];
      S.onlineTracks = online || [];
      S.genrePlaylists = genre || [];
      S.gone = gone || [];
      S.link = link || null;
      changed();
      emit();
    } catch { /* прочитаем при следующем изменении */ }
  }, 400);
});

export const saveKv = (k) => db.put('kv', k, S[k]).catch(() => {});
export function saveSession() {
  const { queue, qi, ctx, shuffle, dj, djMood, mood, repeat, position } = S;
  return db.put('kv', 'session', { queue, qi, ctx, shuffle, dj, djMood, mood, repeat, position }).catch(() => {});
}
export function updateTrack(id, patch) {
  const t = S.tracks.get(id);
  if (!t) return;
  const next = { ...t, ...patch };
  S.tracks.set(id, next);
  changed();
  emit();
  return db.put('tracks', id, next).catch(() => {});
}
// quiet: альбом пришёл со второго устройства или поменялся только здесь, время правки не трогаем.
export function saveAlbum(album, quiet) {
  if (!quiet) album = { ...album, at: Date.now() };
  const i = S.albums.findIndex((a) => a.id === album.id);
  S.albums = i < 0 ? [album, ...S.albums] : S.albums.with(i, album);
  changed();
  emit();
  return db.put('albums', album.id, album).catch(() => toast('Не удалось сохранить альбом'));
}
export function forgetHere(key) {
  S.gone = [...new Set([...S.gone, key])];
  saveKv('gone');
}
export function deleteAlbum(id) {
  forgetHere(id);
  S.albums = S.albums.filter((a) => a.id !== id);
  emit();
  return Promise.all([db.del('albums', id), db.del('covers', id)]);
}

// Обложки: одна ссылка на картинку на всё время работы.
const covers = new Map();
export function coverUrl(id) {
  if (!covers.has(id)) {
    covers.set(id, db.get('covers', id).then((b) => (b ? URL.createObjectURL(b) : '')).catch(() => ''));
  }
  return covers.get(id);
}
export function dropCover(id) {
  covers.get(id)?.then((u) => u && URL.revokeObjectURL(u));
  covers.delete(id);
}
