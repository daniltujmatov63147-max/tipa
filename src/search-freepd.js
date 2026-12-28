// Каталог FreePD распространяется под CC0. Загружаем только список файлов,
// а не саму коллекцию. Ссылка закреплена за той же ревизией, что и каталог.
import { norm, fromFileName } from './text.js';
const api = 'https://api.github.com/repos/0lhi/FreePD/';
const formats = {mp3:'audio/mpeg', ogg:'audio/ogg', wav:'audio/wav', m4a:'audio/mp4', flac:'audio/flac'};
const genres = {epic:'эпическая эпик', electronic:'электроника электронная', comedy:'комедия', horror:'ужасы', romance:'романтика', upbeat:'бодрая', world:'этно', scoring:'кино саундтрек', zoned:'эмбиент ambient'};
let cache;

export function freePDURL(value) {
  try {
    const url = new URL(value);
    return url.origin === 'https://raw.githubusercontent.com' && !url.search && !url.hash && !url.username && !url.password &&
      /^\/0lhi\/FreePD\/[a-f0-9]{40}\/[^/]+\/.+\.(mp3|wav|flac|m4a|ogg)$/i.test(url.pathname);
  } catch { return false; }
}

export function validFreePD(t) {
  return t.license === 'CC0' && freePDURL(t.stream) &&
    t.page === t.stream.replace('raw.githubusercontent.com/0lhi/FreePD/', 'github.com/0lhi/FreePD/blob/');
}

function parseTree(tree) {
  if (!Array.isArray(tree.tree) || !/^[a-f0-9]{40}$/.test(tree.sha)) throw Error('FreePD');
  const files = [];
  for (const f of tree.tree) {
    if (f.type !== 'blob' || !f.path || f.size < 4096 || f.size > 104857600 || !/^[a-f0-9]{40}$/.test(f.sha)) continue;
    const parts = f.path.split('/'), filename = parts.at(-1), mime = formats[filename.split('.').pop().toLowerCase()];
    if (typeof mime !== 'string' || parts.length < 2 || parts.some(p => !p || p === '.' || p === '..' || /[\\\0-\x1f]/.test(p))) continue;
    const path = tree.sha + '/' + parts.map(encodeURIComponent).join('/');
    const guess = fromFileName(filename);
    const artist = guess.artist || (parts.length > 2 ? parts.at(-2) : '');
    const album = 'FreePD · ' + parts[0];
    const terms = norm([guess.title, artist, album, genres[parts[0].toLowerCase()]].join(' '));
    files.push({ terms, track: {
      id: 'freepd:' + f.sha, source: 'freepd', title: guess.title, artist, album, art: '',
      page: 'https://github.com/0lhi/FreePD/blob/' + path,
      stream: 'https://raw.githubusercontent.com/0lhi/FreePD/' + path,
      kind: 'full', download: true, filename, mime, license: 'CC0', duration: 0,
    }});
  }
  if (!files.length) throw Error('FreePD');
  return files;
}

export async function searchFreePD(q, signal) {
  if (signal?.aborted) throw signal.reason;
  const tokens = norm(q).split(' ').filter(Boolean);
  if (!tokens.length) return [];
  if (!cache || Date.now() - cache.at > 3600000) {
    const get = async path => {
      const r = await fetch(api + path, {signal, credentials:'omit', referrerPolicy:'no-referrer'});
      if (!r.ok) throw Error('FreePD');
      return r.json();
    };
    const {sha} = await get('commits/stream');
    if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('FreePD');
    const tree = await get('git/trees/' + sha + '?recursive=1');
    const files = parseTree({...tree, sha});
    if (signal?.aborted) throw signal.reason;
    cache = {at:Date.now(),files};
  }
  return cache.files.filter(f => tokens.every(t => f.terms.includes(t)))
    .map(f => f.track).sort((a,b) => Number(norm(b.title) === norm(q)) - Number(norm(a.title) === norm(q))).slice(0,20);
}
