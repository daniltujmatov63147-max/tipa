import { norm } from './text.js';
import { netlabelURL } from './search-archive.js';
import { dustedWax, wired } from './additions-index.js';

const fold = s => norm(s.normalize('NFD').replace(/\p{M}/gu, ''));
const cc = 'https://creativecommons.org/licenses/';
const ia = 'https://archive.org/download/';
const dwk = 'https://dustedwax.org/';
const mp3 = { kind: 'full', download: true, mime: 'audio/mpeg', duration: 0 };

function* wiredTracks() {
  const base = 'https://mirrors.creativecommons.org/ccmixter/contrib/Wired/';
  for (const [artist, title, filename, nc] of wired) {
    yield {
      ...mp3, id: 'wiredcc:' + filename, source: 'wiredcc', title, artist,
      album: 'The WIRED CD', year: 2004, art: '', page: 'https://creativecommons.org/extras/wired/',
      filename, stream: base + encodeURIComponent(filename).replaceAll('%2C', ','),
      license: nc ? 'CC NonCommercial Sampling Plus 1.0' : 'CC Sampling Plus 1.0',
      licenseUrl: cc + (nc ? 'nc-sampling+' : 'sampling+') + '/1.0/',
    };
  }
}

function* dustedTracks() {
  for (const [code, folder, albumArtist, album, year, genre, tracks] of dustedWax) {
    if (!/^dwk\d{3}$/.test(code) || folder.split('_')[0].toLowerCase() !== code) continue;
    for (const [title, filename, artist = albumArtist] of tracks) {
      const stream = ia + folder + '/' + encodeURIComponent(filename);
      if (!netlabelURL(stream)) continue;
      yield {
        ...mp3, id: 'dustedwax:' + code + ':' + filename, source: 'dustedwax',
        title, artist, album, year, genre, filename, stream,
        art: dwk + 'images/' + code + '.jpg', page: dwk + code + '.html',
        license: 'CC BY-NC-ND 3.0', licenseUrl: cc + 'by-nc-nd/3.0/',
      };
    }
  }
}

// У лейбла файлы лежат на серверах Internet Archive. При переадресации
// проверяем и сервер хранилища, и точный путь к опубликованному файлу.
function originalURL(value) {
  if (!netlabelURL(value, true)) return '';
  const path = value.split(/\/(?:items|download)\//).pop();
  return ia + path.replace(/%(?:21|27|28|29|2a)/gi, code => decodeURIComponent(code));
}

function catalog(label, tracks, redirectURL) {
  let index;
  function rows() {
    if (index) return index;
    const ids = new Map(), urls = new Set();
    for (const track of tracks()) {
      const title = fold(track.title), artist = fold(track.artist);
      const words = ' ' + fold([title, artist, track.album, track.genre, label].join(' ')) + ' ';
      ids.set(track.id, { track, title, artist, words });
      urls.add(track.stream);
    }
    return index = { ids, urls };
  }
  return {
    label,
    valid(t) {
      const expected = rows().ids.get(t?.id)?.track;
      return !!expected && Object.keys(expected).every(key => t[key] === expected[key])
        && t.platformDownloads === undefined && t.platformPlays === undefined;
    },
    url(value, redirect = false) {
      if (typeof value !== 'string') return false;
      const { urls } = rows();
      return urls.has(value) || !!(redirect && redirectURL && urls.has(redirectURL(value)));
    },
    async search(query, signal) {
      signal?.throwIfAborted();
      if (typeof query !== 'string' || query.length > 160) return [];
      const q = fold(query);
      if (!q) return [];
      const terms = q.split(' ').map(word => ' ' + word + (word.length <= 2 ? ' ' : ''));
      const matches = [];
      for (const { track, title, artist, words } of rows().ids.values()) {
        if (!terms.every(term => words.includes(term))) continue;
        const exact = q === title || q === artist + ' ' + title || q === title + ' ' + artist;
        matches.push({ track, exact });
      }
      return matches.sort((a, b) => b.exact - a.exact).slice(0, 20).map(({ track }) => ({ ...track }));
    },
  };
}

export const additionalSources = {
  wiredcc: catalog('The WIRED CD', wiredTracks),
  dustedwax: catalog('Dusted Wax Kingdom', dustedTracks, originalURL),
};
