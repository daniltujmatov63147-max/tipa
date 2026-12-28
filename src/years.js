import { S, current, subscribe, updateTrack } from './store.js';
import { mainArtist } from './text.js';
import { cleanTitle, names, titleKey, version } from './lyrics.js';

/* Год песни для выбора анимации. В теге переиздания или сборника стоит год диска, а не песни, поэтому
   для всего, что не старше граммофона, спрашиваем первый год выхода у открытой базы MusicBrainz. Ответ хранится в треке (born). */
// Последний год эпохи и её анимация. Новее и без года: волна.
export const ERAS = [[1979, 'gramophone'], [1989, 'cassette'], [2009, 'pixels']];
const API = 'https://musicbrainz.org/ws/2/recording?fmt=json&limit=100&query=';

export const yearOf = (t) => Math.min(t?.born || Infinity, t?.year || Infinity);
export const lookOf = (t) => (S.look === 'auto' ? ERAS.find(([last]) => yearOf(t) <= last)?.[1] || 'wave' : S.look);

export function firstYear(list, { title, artist }) {
  const mine = names(artist), years = list
    .filter((x) => titleKey(x.title || '') === titleKey(title) && !version(x.title || '')
      && (x['artist-credit'] || []).some((c) => [c.name, c.artist?.name, ...(c.artist?.aliases || []).map((a) => a.name)].some((n) => n && names(n).some((k) => mine.includes(k)))))
    .map((x) => Number((x['first-release-date'] || '').slice(0, 4))).filter((y) => y >= 1900).sort((a, b) => a - b);
  return years[0] || 0;
}

const TRIES = 6; // база часто отвечает «занято»
const needs = (t) => t && t.born === undefined && !(t.year && t.year <= ERAS[0][0]) && t.artist && t.title && !version(t.title);
let busy = false;
const failed = new Map(), tired = (t) => (failed.get(t.id) || 0) >= TRIES;
async function learn(t) {
  if (!needs(t) || busy || !navigator.onLine || tired(t)) return;
  busy = true;
  let wait = 1500;
  try {
    const q = (s) => s.replace(/["\\]/g, ' ').trim();
    const r = await fetch(API + encodeURIComponent(`recording:"${q(cleanTitle(t.title))}" AND artist:"${q(mainArtist(t.artist))}"`));
    if (!r.ok) throw new Error(`musicbrainz ${r.status}`);
    const born = firstYear((await r.json()).recordings || [], { title: t.title, artist: mainArtist(t.artist) });
    if (S.tracks.has(t.id)) updateTrack(t.id, { born });
  } catch { failed.set(t.id, (failed.get(t.id) || 0) + 1); wait = 5000; }
  // База просит не чаще одного запроса в секунду.
  setTimeout(() => { busy = false; look(); }, wait);
}
function look() {
  if (S.look !== 'auto' || !S.playing || document.hidden) return;
  const t = current(), next = S.tracks.get(S.queue[S.qi + 1]?.id);
  if (needs(t) && !tired(t)) learn(t); else if (needs(next)) learn(next);
}
subscribe(look);
