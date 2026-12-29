import { norm } from './text.js';
import { soundHelixSongs, zenReleases } from './featured-catalog.js';

const labels = new Map([
  ['by-sa/3.0', 'CC BY-SA 3.0'],
  ['by-nc-sa/4.0', 'CC BY-NC-SA 4.0'],
]);
const zenBase = 'https://www.zenapolae.com/';
const helixBase = 'https://www.soundhelix.com/';
const helixPage = helixBase + 'audio-examples';
const fold = value => norm(value.normalize('NFD').replace(/\p{M}/gu, '')).replace(/æ/g, 'ae');
const popular = (a, b) => (b.platformDownloads || 0) - (a.platformDownloads || 0);
const mp3 = { kind: 'full', download: true, mime: 'audio/mpeg' };

function zenTracks() {
  const tracks = [];
  for (const [code, terms, ambient, songs] of zenReleases) {
    if (!labels.has(terms) || !/^zen\d{3}$/.test(code)) continue;
    const directory = zenBase + 'releases/' + code + '/';
    for (const [filename, title, artist, album, duration, count] of songs) {
      if (!/^[\w .()-]+\.mp3$/.test(filename) || filename.includes('..')) continue;
      tracks.push({
        ...mp3, id: 'zenapolae:' + code + ':' + filename, source: 'zenapolae',
        title, artist, album, duration, genre: ambient ? 'Эмбиент' : '',
        art: directory + code + '.jpg', page: zenBase + code,
        filename, stream: directory + encodeURIComponent(filename),
        license: labels.get(terms), licenseUrl: 'https://creativecommons.org/licenses/' + terms + '/',
        ...(count ? { platformDownloads: count } : {}),
      });
    }
  }
  return tracks.sort(popular);
}

function helixTrack(n) {
  const filename = 'SoundHelix-Song-' + n + '.mp3';
  return {
    ...mp3, id: 'soundhelix:' + n, source: 'soundhelix', title: 'SoundHelix Song ' + n,
    artist: 'T. Schürger · SoundHelix', album: 'SoundHelix', duration: 0, art: '',
    filename, stream: helixBase + 'examples/mp3/' + filename, page: helixPage,
    license: 'С указанием авторства', licenseUrl: helixPage,
  };
}

function indexed(label, tracks) {
  const urls = new Set(tracks.map(track => track.stream));
  const byID = new Map(tracks.map(track => [track.id, track]));
  const rows = tracks.map(track => {
    const aliases = track.genre === 'Эмбиент' ? 'эмбиент ambient' : '';
    const words = fold([label, track.title, track.artist, track.album, aliases].join(' ')).split(' ');
    return { track, words, title: fold(track.title) };
  });
  return {
    label,
    // Включая переходы, принимаем лишь прямые ссылки из опубликованного списка.
    url: url => urls.has(url),
    valid(track) {
      const expected = byID.get(track?.id);
      return !!expected && Object.keys(expected).every(key => expected[key] === track[key])
        && track.platformDownloads === expected.platformDownloads;
    },
    async search(query, signal) {
      signal?.throwIfAborted();
      if (typeof query !== 'string' || query.length > 160) return [];
      const input = fold(query);
      if (!input) return [];
      const terms = input.split(' ');
      return rows
        .filter(({ words }) => terms.every(t => words.some(w => w === t || t.length > 2 && w.startsWith(t))))
        .sort((a, b) => Number(b.title === input) - Number(a.title === input))
        .slice(0, 20).map(({ track }) => ({ ...track }));
    },
  };
}

const zen = zenTracks();
export const featuredSources = {
  zenapolae: {
    ...indexed('Zenapolæ', zen),
    genre(id, signal) {
      signal?.throwIfAborted();
      if (id !== 'ambient') return [];
      return zen.filter(t => t.genre === 'Эмбиент' && t.platformDownloads > 0).map(t => ({ ...t }));
    },
  },
  soundhelix: indexed('SoundHelix', soundHelixSongs.map(helixTrack)),
};
