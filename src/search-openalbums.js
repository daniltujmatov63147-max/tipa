import { albums } from './openalbums-index.js';
import { netlabelURL } from './search-archive.js';
import { norm } from './text.js';

const root = 'https://archive.org';
const aliases = {
  'Nine Inch Nails': 'nin найн инч нейлс',
  'Jonathan Coulton': 'joco джонатан колтон коултон',
  'Kimiko Ishizaka': 'j s johann sebastian bach иоганн себастьян бах баха кимико исидзака ишизака',
  'Broke For Free': 'bff',
};
// Редакторский выбор внутри альбомов. Скачивания всего релиза не являются
// счётчиком прослушиваний отдельного трека.
const picks = [
  'Discipline', '1,000,000', '34 Ghosts IV', 'Code Monkey', 'Aria', 'Prelude No. 1 in C major, BWV 846',
  'Making Me Nervous', 'As Colourful As Ever', 'Re Your Brains', '1 Ghosts I', 'Echoplex',
  'Dropping Out of School', 'Knock Knock', 'Skullcrusher Mountain', '13 Ghosts II', 'Shop Vac',
  'Variatio 1 a 1 Clav.', 'In Your Face', 'Spellbound',
];

function normalized(value) {
  return norm(value.replace(/(\d),(?=\d)/g, '$1').replace(/['’]/g, ''));
}
const translated = new Map([
  ['ария', 'aria'], ['прелюдия', 'prelude'], ['прелюдии', 'prelude'], ['фуга', 'fugue'],
]);
const rows = new Map(), urls = new Set();
for (const {id, genres, songs, year, ...release} of albums) {
  for (const [title, duration, filename] of songs) {
    const path = id + '/' + encodeURIComponent(filename);
    const track = {
      ...release, ...(year && {year}), id: 'openalbums:' + path, source: 'openalbums',
      title, duration, filename, art: root + '/services/img/' + id,
      page: root + '/details/' + id, stream: root + '/download/' + path,
      kind: 'full', download: true, mime: 'audio/mpeg',
    };
    const alt = id === 'OpenGoldbergVariations' ? 'bwv 988 гольдберг вариации' : '';
    const words = normalized([track.artist, aliases[track.artist], title, alt].join(' ')).split(' ');
    const context = words.concat(normalized(track.album).split(' '));
    const choice = picks.indexOf(title);
    const key = normalized(track.artist + ' ' + title);
    rows.set(track.id, {track, genres, words, context, key, pick: choice < 0 ? picks.length : choice});
    urls.add(track.stream);
  }
}

function valid(t) {
  const known = rows.get(t?.id)?.track;
  return !!known && ['source','title','artist','album','duration','filename','mime','page','stream',
    'kind','download','license','licenseUrl'].every(k => t[k] === known[k]);
}

function url(value, redirect = false) {
  if (!netlabelURL(value, redirect)) return false;
  if (!redirect) return urls.has(value);
  // Archive может перенаправить на /N/items/<id>/<файл> на сервере хранения.
  const path = new URL(value).pathname.replace(/^\/(?:\d+\/items|download)\//, '');
  return urls.has(root + '/download/' + path.split('/').map(s => encodeURIComponent(decodeURIComponent(s))).join('/'));
}

function select(matches, limit) {
  const songs = new Set(), artists = new Map(), out = [];
  matches.sort((a,b) => a.pick - b.pick || b.track.collectionDownloads - a.track.collectionDownloads);
  for (const {track, key} of matches) {
    const count = artists.get(track.artist) || 0;
    if (songs.has(key) || count >= limit) continue;
    songs.add(key);
    artists.set(track.artist, count + 1);
    out.push({...track});
  }
  return out;
}

function genre(id, signal, perArtist=3) {
  signal?.throwIfAborted();
  return select([...rows.values()].filter(row => row.genres.includes(id)), perArtist);
}

async function search(query, signal) {
  signal?.throwIfAborted();
  if (typeof query !== 'string' || query.length > 160) return [];
  const input = normalized(query);
  if (!input) return [];
  const tokens = input.split(' ').map(word => translated.get(word) || word);
  const match = words => tokens.every(t => words.some(w =>
    t === w || (t.length >= 3 && !/^\d+$/.test(t) && w.startsWith(t))));
  const hits = [...rows.values()].filter(row => match(row.context));
  const album = hits.filter(({track}) => normalized(track.album) === input);
  if (album.length) return select(album, Infinity);
  const exact = hits.filter(({track}) => normalized(track.title) === tokens.join(' '));
  if (exact.length) return select(exact, Infinity);
  const direct = hits.filter(row => match(row.words));
  return select(direct.length ? direct : hits, Infinity);
}

export const openAlbums = {label: 'Открытые альбомы', search, genre, valid, url};
