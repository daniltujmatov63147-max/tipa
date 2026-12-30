import { S, library, saveKv, emit, toast } from './store.js';
import { norm, mainArtist } from './text.js';

/* Полка с носителями. В S.shelf лежит только, какой альбом и на чём: { id: 'mine:…' | 'album:…' | 'liked', kind }. */
export const KINDS = [['vinyl', 'Пластинка'], ['cassette', 'Кассета'], ['cd', 'Диск'], ['usb', 'Флешка']];
export const kindName = (kind) => KINDS.find(([k]) => k === kind)?.[1] || '';

// На чём такую музыку слушали, когда она вышла.
export const kindFor = (year) => (!year || year === Infinity ? 'cd' : year < 1983 ? 'vinyl' : year < 1996 ? 'cassette' : year < 2008 ? 'cd' : 'usb');

const inOrder = (a, b) => (a.disc || 0) - (b.disc || 0) || (a.no || 0) - (b.no || 0) || a.title.localeCompare(b.title, 'ru');
const yearOf = (tracks) => Math.min(...tracks.map((t) => Math.min(t.born || Infinity, t.year || Infinity)), Infinity);

// Всё, что можно поставить на полку: свои альбомы, любимое и альбомы из файлов. Пустые не показываем.
export function albums() {
  const out = [], all = library(), tagged = new Map();
  for (const a of S.albums) out.push({ id: `mine:${a.id}`, title: a.name, sub: 'Свой альбом', own: a, tracks: a.ids.map((id) => S.tracks.get(id)).filter(Boolean) });
  out.push({ id: 'liked', title: 'Любимое', sub: '', tracks: all.filter((t) => t.liked) });
  for (const t of all) { const k = norm(t.album); if (k) tagged.has(k) ? tagged.get(k).push(t) : tagged.set(k, [t]); }
  for (const [k, ts] of tagged) out.push({ id: `album:${k}`, title: ts[0].album, sub: mainArtist(ts[0].artist || ''), tracks: ts.sort(inOrder) });
  return out.filter((x) => x.tracks.length).map((x) => ({ ...x, kind: kindFor(yearOf(x.tracks)) }));
}

export function onShelf() {
  const have = new Map(albums().map((x) => [x.id, x]));
  return S.shelf.map((s) => have.has(s.id) && { ...have.get(s.id), kind: s.kind }).filter(Boolean);
}
export const isOnShelf = (id) => S.shelf.some((s) => s.id === id);

function save(list) { S.shelf = list; saveKv('shelf'); emit(); }
export function putOnShelf(x, quiet) {
  if (isOnShelf(x.id)) return;
  save([...S.shelf, { id: x.id, kind: x.kind }]);
  if (!quiet) toast(`«${x.title}» теперь на полке`);
}
export const takeOff = (id) => save(S.shelf.filter((s) => s.id !== id));
export const setKind = (id, kind) => save(S.shelf.map((s) => (s.id === id ? { ...s, kind } : s)));
export function move(id, d) {
  // Меняем местами с соседом, которого видно: у пропавших альбомов место на полке остаётся.
  const seen = onShelf().map((x) => x.id), other = seen[seen.indexOf(id) + d];
  if (!other) return;
  const list = [...S.shelf], i = list.findIndex((s) => s.id === id), j = list.findIndex((s) => s.id === other);
  [list[i], list[j]] = [list[j], list[i]];
  save(list);
}
export const fillShelf = () => save([...S.shelf, ...albums().filter((x) => !isOnShelf(x.id)).slice(0, 12).map(({ id, kind }) => ({ id, kind }))]);
