// Музыкальная ДНК: из чего складывается отпечаток вкуса, как он помещается в ссылку и как два вкуса сравниваются.
import { genreFor, genres } from './genre.js';
import { mainArtist, norm } from './text.js';

export const GENRES = genres.map((g) => g.id);
export const genreName = (id) => genres.find((g) => g.id === id)?.label || '';
// Цвет жанра, оттенок OKLCH.
export const HUES = { rap: 55, rock: 25, pop: 350, electronic: 235, jazz: 75, lofi: 165, rnb: 325, house: 195, techno: 262, classical: 95, ambient: 180, metal: 12, trap: 300, dnb: 140, funk: 40, alternative: 115 };

const LOOKS = [[/drum\s*(?:n|and|&|'n')\s*bass|\bdnb\b|jungle|драм/i, 'dnb'], [/\btrap\b|трэп|phonk|фонк/i, 'trap'], [/lo-?fi/i, 'lofi'], [/hip|rap|рэп|реп|хип/i, 'rap'], [/metal|метал/i, 'metal'],
  [/altern|indie|инди|альтерн|grunge|emo\b/i, 'alternative'], [/house|хаус/i, 'house'], [/techno|техно/i, 'techno'], [/funk|disco|фанк|диско/i, 'funk'], [/r&b|rnb|soul|соул/i, 'rnb'], [/jazz|blues|джаз|блюз/i, 'jazz'],
  [/classic(?!.*rock)|классик|soundtrack|score/i, 'classical'], [/ambient|эмбиент|new age/i, 'ambient'], [/electr|электр|edm|dance|trance|dubstep|synth/i, 'electronic'], [/rock|punk|рок\b|панк/i, 'rock'], [/pop|поп|эстрада|шансон|chanson/i, 'pop']];
export function genreId(tag) {
  if (!tag) return '';
  return genreFor(tag)?.id || LOOKS.find(([re]) => re.test(tag))?.[1] || '';
}
// Номера жанров Deezer: по ним узнаём жанр исполнителя, когда в самом файле он не записан.
export const DEEZER = { 132: 'pop', 116: 'rap', 152: 'rock', 113: 'electronic', 165: 'rnb', 85: 'alternative', 106: 'electronic', 129: 'jazz', 98: 'classical', 173: 'classical', 464: 'metal', 169: 'funk', 153: 'jazz' };
export function genreOfAlbums(albums) {
  const n = {};
  for (const a of albums) { const g = DEEZER[a.genre_id]; if (g) n[g] = (n[g] || 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

export function hash(s) { // FNV-1a, 24 бита
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(s)) h = Math.imul(h ^ c, 0x01000193) >>> 0;
  return ((h >>> 24) ^ h) & 0xffffff;
}
export const artistHash = (name) => hash(norm(mainArtist(name)));

const TOP = 60;
const share = (map) => { const all = [...map.values()].reduce((a, b) => a + b, 0) || 1; return [...map].map(([k, v]) => [k, v / all]).sort((a, b) => b[1] - a[1]); };
/* songs: [{ artist, w, genre, energy, bpm }], где w показывает, сколько раз песню слушали.
   Пока ничего не слушали, все песни медиатеки равны: отпечаток есть с первого дня. */
export function profile(songs, hours = [], name = '') {
  const heard = songs.some((s) => s.w > 0), people = new Map(), names = new Map(), kinds = new Map();
  let e = 0, en = 0, b = 0, bn = 0;
  for (const s of songs) {
    const w = heard ? s.w : 1;
    if (!(w > 0)) continue;
    const main = mainArtist(s.artist), k = norm(main);
    if (k) { const h = artistHash(main); people.set(h, (people.get(h) || 0) + w); if (!names.has(h)) names.set(h, main); }
    if (s.genre) kinds.set(s.genre, (kinds.get(s.genre) || 0) + w);
    if (Number.isFinite(s.energy)) { e += s.energy * w; en += w; }
    if (s.bpm > 0) { b += s.bpm * w; bn += w; }
  }
  const clock = Array.from({ length: 24 }, (_, i) => hours[i] || 0), most = Math.max(...clock);
  return {
    name: name.trim().slice(0, 24), artists: share(people).slice(0, TOP).map(([h, w]) => ({ h, w })), names, count: people.size,
    genres: share(kinds).filter(([id]) => GENRES.includes(id)).map(([id, w]) => ({ id, w })),
    energy: en ? e / en : null, bpm: bn ? b / bn : null, hours: most ? clock.map((x) => x / most) : null,
  };
}

/* ---------- Ссылка ---------- */

// Имена исполнителей в ссылку не попадают, только короткие отпечатки: друг увидит лишь тех, кого слушает сам.
const VERSION = 1, byte = (x) => Math.max(0, Math.min(255, Math.round(x)));
const check = (a) => a.reduce((s, x) => (s * 31 + x + 7) & 0xff, 1);
export function encode(p) {
  const top = p.artists[0]?.w || 1, name = [...new TextEncoder().encode(p.name)].slice(0, 60);
  const out = [VERSION, p.energy === null ? 255 : byte(p.energy * 250), p.bpm === null ? 0 : byte(p.bpm)];
  for (let i = 0; i < 24; i += 2) out.push(((p.hours ? Math.round(p.hours[i] * 15) : 0) << 4) | (p.hours ? Math.round(p.hours[i + 1] * 15) : 0));
  for (const id of GENRES) out.push(byte((p.genres.find((g) => g.id === id)?.w || 0) * 255));
  // Доля первого исполнителя и остальные относительно него.
  out.push(byte(top * 255), p.artists.length);
  for (const { h, w } of p.artists) out.push(h >> 16, (h >> 8) & 255, h & 255, Math.max(1, byte((w / top) * 255)));
  out.push(name.length, ...name);
  out.push(check(out));
  return btoa(String.fromCharCode(...out)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function decode(code) {
  let b;
  try { b = Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)); } catch { return null; }
  const at = 15 + GENRES.length, n = b[at + 1], end = at + 2 + n * 4;
  if (b[0] !== VERSION || !(n <= TOP) || b.length !== end + 1 + b[end] + 1 || check([...b.slice(0, -1)]) !== b.at(-1)) return null;
  const hours = Array.from({ length: 24 }, (_, i) => ((b[3 + (i >> 1)] >> (i % 2 ? 0 : 4)) & 15) / 15);
  const top = b[at] / 255, artists = Array.from({ length: n }, (_, i) => { const k = at + 2 + i * 4; return { h: (b[k] << 16) | (b[k + 1] << 8) | b[k + 2], w: (b[k + 3] / 255) * top }; });
  const kinds = GENRES.map((id, i) => ({ id, w: b[15 + i] / 255 })).filter((g) => g.w > 0).sort((x, y) => y.w - x.w);
  return { name: new TextDecoder().decode(b.slice(end + 1, -1)).replace(/[\u0000-\u001f\ufffd]/g, '').slice(0, 24), artists, genres: kinds, energy: b[1] === 255 ? null : b[1] / 250, bpm: b[2] || null, hours: hours.some(Boolean) ? hours : null };
}
export const codeFrom = (s) => String(s || '').match(/(?:#|[?&])dna=([\w-]{40,800})/)?.[1] || String(s || '').trim().match(/^[\w-]{40,800}$/)?.[0] || '';

/* ---------- Совместимость ---------- */

const cosine = (a, b) => { let xy = 0, xx = 0, yy = 0; a.forEach((x, i) => { xy += x * b[i]; xx += x * x; yy += b[i] * b[i]; }); return xx && yy ? xy / Math.sqrt(xx * yy) : 0; };
const smooth = (h) => h.map((x, i) => x * 0.5 + (h[(i + 1) % 24] + h[(i + 23) % 24]) * 0.25);
// Оба профиля берём из ссылок, поэтому у двух друзей процент получается одинаковый.
export function compare(a, b) {
  const parts = [], add = (id, weight, value) => parts.push({ id, weight, value: Math.max(0, Math.min(1, value)) });
  const theirs = new Map(b.artists.map((x) => [x.h, x.w])), sumA = a.artists.reduce((s, x) => s + x.w, 0) || 1, sumB = b.artists.reduce((s, x) => s + x.w, 0) || 1;
  const both = a.artists.filter((x) => theirs.has(x.h));
  if (a.artists.length && b.artists.length) add('artists', 45, Math.sqrt(both.reduce((s, x) => s + Math.min(x.w / sumA, theirs.get(x.h) / sumB), 0)));
  const kinds = (p) => GENRES.map((id) => p.genres.find((g) => g.id === id)?.w || 0);
  if (a.genres.length && b.genres.length) add('genres', 30, cosine(kinds(a), kinds(b)));
  if (a.energy !== null && b.energy !== null) add('mood', 15, Math.exp(-3 * Math.abs(a.energy - b.energy)) * (a.bpm && b.bpm ? Math.exp(-2 * Math.abs(Math.log2(a.bpm / b.bpm))) : 1));
  if (a.hours && b.hours) add('hours', 10, cosine(smooth(a.hours), smooth(b.hours)));
  const all = parts.reduce((s, p) => s + p.weight, 0);
  return { score: all ? Math.round((parts.reduce((s, p) => s + p.weight * p.value, 0) / all) * 100) : null, parts, common: both.sort((x, y) => y.w * theirs.get(y.h) - x.w * theirs.get(x.h)).map((x) => x.h) };
}
