import { artwork, yearNumber } from './catalog-tools.js';

// В медиатеке сохраняется ссылка на плеер площадки. Прямых адресов аудио здесь нет.
function catalogUrl(value, hosts) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password && hosts.includes(url.hostname)) return url;
  } catch { /* Обычный поисковый запрос. */ }
  return null;
}

function embedded(source, id, label, page, stream) {
  return {
    id: source + ':' + id, source, title: 'Трек ' + label + ' №' + id, artist: '', album: '', art: '',
    page, stream, duration: 0, license: '', download: false, kind: 'embed',
  };
}

export function deezerLink(query) {
  const u = catalogUrl(query, ['deezer.com', 'www.deezer.com']);
  const id = u?.pathname.match(/^\/(?:[a-z]{2}\/)?track\/([1-9]\d{0,14})\/?$/i)?.[1];
  if (!id) return null;
  return embedded('deezer', id, 'Deezer', 'https://www.deezer.com/track/' + id, 'https://widget.deezer.com/widget/dark/track/' + id);
}

export function appleLink(query) {
  const u = catalogUrl(query, ['music.apple.com', 'itunes.apple.com', 'geo.music.apple.com']);
  const m = u?.pathname.match(/^\/[a-z]{2}\/(song|album)\/(?:[^/]+\/)?([1-9]\d{0,14})\/?$/);
  if (!m) return null;
  const id = m[1] === 'song' ? m[2] : u.searchParams.get('i');
  if (!/^[1-9]\d{0,14}$/.test(id)) return null;
  const path = u.pathname + (m[1] === 'album' ? '?i=' + id : '');
  return embedded('apple', id, 'Apple Music', 'https://music.apple.com' + path, 'https://embed.music.apple.com' + path);
}

const clean = (s) => typeof s === 'string' ? s.trim().slice(0, 300) : '';

function songs(rows) {
  const found = new Map();
  for (const row of rows) {
    if (row?.kind !== 'song') continue;
    const t = appleLink(row.trackViewUrl), title = clean(row.trackName), artist = clean(row.artistName);
    if (!t || !title || !artist || t.id !== 'apple:' + row.trackId || found.has(t.id)) continue;
    const ms = row.trackTimeMillis, year = yearNumber(row.releaseDate);
    const art = artwork(row.artworkUrl100) || artwork(row.artworkUrl60);
    found.set(t.id, {
      ...t, title, artist, art, album: clean(row.collectionName), ...(year && { year }),
      duration: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0,
    });
    if (found.size === 16) break;
  }
  return [...found.values()];
}

// JSONP исполняется в одноразовом изолированном фрейме без доступа к странице и её IndexedDB.
export async function searchApple(query, signal) {
  if (signal?.aborted) throw new DOMException('Поиск отменён', 'AbortError');
  const term = clean(query);
  if (!term) return [];
  const country = navigator.language?.match(/-([a-z]{2})$/i)?.[1].toUpperCase() || 'US';
  const params = new URLSearchParams({ term, country, media: 'music', entity: 'song', limit: '20', callback: 'hollowSongs' });
  return appleRows('search',params,signal);
}

export async function lookupApple(track,signal) {
  const song=appleLink(track?.page);
  if (!song || song.id!==track.id) return null;
  const country=new URL(song.page).pathname.split('/')[1].toUpperCase();
  const params=new URLSearchParams({country,id:song.id.slice(6),entity:'song',callback:'hollowSongs'});
  return (await appleRows('lookup',params,signal)).find(x=>x.id===song.id) || null;
}

async function appleRows(path,params,signal) {
  if (signal?.aborted) throw new DOMException('Поиск отменён','AbortError');
  const rows = await new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.setAttribute('sandbox', 'allow-scripts');
    const finish = (error, value) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      window.removeEventListener('message', receive);
      frame.remove();
      if (error) reject(error);
      else resolve(value);
    };
    const abort = () => finish(new DOMException('Поиск отменён', 'AbortError'));
    const receive = (e) => {
      if (e.origin !== 'null' || e.source !== frame.contentWindow || e.data?.catalog !== 'apple') return;
      if (Array.isArray(e.data.rows)) finish(null, e.data.rows);
      else finish(new Error('Apple Music'));
    };
    const timer = setTimeout(() => finish(new Error('Apple Music timeout')), 10000);
    signal?.addEventListener('abort', abort, { once: true });
    window.addEventListener('message', receive);
    frame.srcdoc = '<script>function hollowSongs(data){parent.postMessage({catalog:"apple",rows:data?.results},"*")}' +
      'const s=document.createElement("script");s.onerror=()=>hollowSongs(null);s.referrerPolicy="no-referrer";' +
      's.src="https://itunes.apple.com/' + path + '?' + params + '";document.head.append(s);<\/script>';
    document.body.append(frame);
  });
  return songs(rows);
}
