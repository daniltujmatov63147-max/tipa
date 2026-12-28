import * as db from './db.js';

export const S = {
  ready: false,
  tracks: new Map(),
  albums: [],
  eq: { on: false, gains: [0, 0, 0, 0, 0, 0, 0] },
  theme: 'system',
  tint: 'cover', // цвет приложения: 'cover' по обложке трека, 'own' всегда свой
  still: false, // без анимаций
  news: { follow: [], muted: [], unseen: [] }, // на кого подписан и что ещё не видел
  feed: { stories: [], storiesAt: 0, artists: {}, own: {}, recs: [], asked: [] },
  feedBusy: false, feedError: false,
  // Очередь и плеер
  queue: [], qi: -1, ctx: null, shuffle: true, repeat: 'off',
  playing: false, loading: false, eqBusy: false, position: 0, duration: 0,
  lyrics: null, // текст текущего трека
  importing: null, toast: null,
};

const subs = new Set();
let scheduled = false;
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
export function emit() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => { scheduled = false; subs.forEach((f) => f()); });
}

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
  const [tracks, albums, eq, theme, tint, still, news, feed, session] = await Promise.all([
    db.all('tracks'), db.all('albums'), ...['eq', 'theme', 'tint', 'still', 'news', 'feed', 'session'].map((k) => db.get('kv', k)),
  ]);
  S.tracks = new Map(tracks.sort((a, b) => b.added - a.added).map((t) => [t.id, t]));
  S.albums = albums.sort((a, b) => b.created - a.created);
  if (eq) S.eq = eq;
  if (theme) S.theme = theme;
  if (tint) S.tint = tint;
  S.still = still ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (news) S.news = { follow: news.follow, muted: news.muted, unseen: news.unseen || [] };
  if (feed) S.feed = { ...S.feed, ...feed };
  if (session) {
    const queue = session.queue.filter((q) => S.tracks.has(q.id));
    const at = queue.findIndex((q) => q.key === session.queue[session.qi]?.key);
    Object.assign(S, { shuffle: session.shuffle, repeat: session.repeat, ctx: session.ctx });
    if (at >= 0) Object.assign(S, { queue, qi: at, position: session.position, duration: S.tracks.get(queue[at].id).duration });
  }
  S.ready = true;
  emit();
}

export const saveKv = (k) => db.put('kv', k, S[k]).catch(() => {});
export function saveSession() {
  const { queue, qi, ctx, shuffle, repeat, position } = S;
  return db.put('kv', 'session', { queue, qi, ctx, shuffle, repeat, position }).catch(() => {});
}
export function updateTrack(id, patch) {
  const t = S.tracks.get(id);
  if (!t) return;
  const next = { ...t, ...patch };
  S.tracks.set(id, next);
  emit();
  return db.put('tracks', id, next).catch(() => {});
}
export function saveAlbum(album) {
  const i = S.albums.findIndex((a) => a.id === album.id);
  S.albums = i < 0 ? [album, ...S.albums] : S.albums.with(i, album);
  emit();
  return db.put('albums', album.id, album).catch(() => toast('Не удалось сохранить альбом'));
}
export function deleteAlbum(id) {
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
