// Правила, по которым две медиатеки становятся одной. Здесь нет ни сети, ни хранилища.
import { norm } from './text.js';

export const fileKey = (t) => `${t.size}|${norm(t.fileName)}`;
const TEXT = ['title', 'artist', 'album', 'liked', 'feel', 'song', 'eq', 'at'];
const COUNT = ['plays', 'skips', 'lastPlayed'];

// Один и тот же файл мог быть загружен на оба устройства отдельно: тогда номера разные, а трек один.
export function twins(local, remote) {
  const byFile = new Map([...local.values()].map((t) => [fileKey(t), t.id]));
  const map = new Map();
  for (const t of remote) if (!local.has(t.id) && byFile.has(fileKey(t))) map.set(t.id, byFile.get(fileKey(t)));
  return map;
}

// gone: что удалили на этом устройстве. Обратно само не приезжает.
export function missing(local, remote, gone, same) {
  return remote.filter((t) => !local.has(t.id) && !same.has(t.id) && !gone.has(fileKey(t)));
}

// Что поменять у своего трека, чтобы он совпал с чужим. null, если ничего.
export function mergeTrack(mine, theirs) {
  const patch = {};
  const a = mine.at || 0, b = theirs.at || 0;
  if (b > a) for (const k of TEXT) if (theirs[k] !== mine[k]) patch[k] = theirs[k];
  if (!a && !b && theirs.liked && !mine.liked) patch.liked = true;
  for (const k of COUNT) if ((theirs[k] || 0) > (mine[k] || 0)) patch[k] = theirs[k];
  if ((theirs.mood?.v || 0) > (mine.mood?.v || 0)) patch.mood = theirs.mood;
  return Object.keys(patch).length ? patch : null;
}

export const albumAt = (a) => a.at || a.created || 0;
// Побеждает альбом, который меняли позже. Обложка приезжает отдельно, поэтому пока остаётся своя.
export function mergeAlbum(mine, theirs, same) {
  if (mine && albumAt(mine) >= albumAt(theirs)) return null;
  return { ...theirs, at: albumAt(theirs), ids: [...new Set(theirs.ids.map((id) => same.get(id) || id))], cover: mine?.cover || 0 };
}

// Плейлисты и ссылки из «Онлайн»: приезжают новые, у общих побеждает поздняя правка, удалённое здесь не возвращается.
export function mergeLists(mine, theirs, gone, at = (x) => x.updated || x.added || 0) {
  if (!Array.isArray(theirs)) return null;
  const next = new Map(mine.map((x) => [x.id, x]));
  let changed = false;
  for (const x of theirs) {
    if (typeof x?.id !== 'string' || gone.has(x.id)) continue;
    const own = next.get(x.id);
    if (own && at(own) >= at(x)) continue;
    next.set(x.id, x);
    changed = true;
  }
  return changed ? [...next.values()].sort((a, b) => (b.added || 0) - (a.added || 0)) : null;
}

export function mergeNews(mine, theirs) {
  return (theirs?.at || 0) > (mine.at || 0) ? { ...mine, follow: theirs.follow, muted: theirs.muted, at: theirs.at } : null;
}

// Девять цифр: их легко набрать на телефоне.
export function newCode() {
  const max = 1e9, limit = Math.floor(2 ** 32 / max) * max, n = new Uint32Array(1);
  do crypto.getRandomValues(n); while (n[0] >= limit);
  return String(n[0] % max).padStart(9, '0');
}
export const cleanCode = (s) => String(s).replace(/\D/g, '').slice(0, 9);
export const showCode = (s) => cleanCode(s).replace(/(\d{3})(?=\d)/g, '$1 ');
