import { mainArtist, norm } from './text.js';

const DEEZER = 'https://api.deezer.com/';
const MB = 'https://musicbrainz.org/ws/2/';
const FRESH_DAYS = 180;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Deezer отвечает браузеру только скриптом (JSONP). Чужой скрипт выполняется
 * в изолированном фрейме, поэтому до музыки и данных приложения не дотянется.
 */
let frame;
function sandbox() {
  frame ??= new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.hidden = true;
    f.srcdoc = `<script>
      onmessage = (e) => {
        const { id, url } = e.data, cb = 'cb' + id, s = document.createElement('script');
        const send = (m) => { parent.postMessage({ tipa: id, ...m }, '*'); delete window[cb]; s.remove(); };
        window[cb] = (data) => send({ data });
        s.onerror = () => send({ error: true });
        s.src = url + '&output=jsonp&callback=' + cb;
        document.head.append(s);
      };
    <\/script>`;
    f.onload = () => resolve(f);
    document.body.append(f);
  });
  return frame;
}

let seq = 0;
export async function deezer(path) {
  const f = await sandbox(), id = ++seq;
  return new Promise((resolve, reject) => {
    const finish = (fn, v) => { clearTimeout(timer); removeEventListener('message', on); fn(v); };
    const timer = setTimeout(() => finish(reject, new Error('timeout')), 9000);
    const on = (e) => {
      if (e.source !== f.contentWindow || e.data?.tipa !== id) return;
      if (e.data.error || e.data.data?.error) finish(reject, new Error('deezer'));
      else finish(resolve, e.data.data);
    };
    addEventListener('message', on);
    f.contentWindow.postMessage({ id, url: DEEZER + path }, '*');
  });
}

const https = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : '');
const KIND = { single: 'сингл', ep: 'EP', album: 'альбом', compile: 'сборник' };
const since = () => new Date(Date.now() - FRESH_DAYS * 864e5).toISOString().slice(0, 10);
const face = (a) => ({ id: Number(a.id), name: String(a.name), photo: https(a.picture_big) });

export async function releasesOf(artist) {
  const { data = [] } = await deezer(`artist/${artist.id}/albums?limit=200`);
  return data.filter((a) => a.release_date >= since()).map((a) => ({
    id: `d${a.id}`, album: Number(a.id), artist: artist.name, title: String(a.title), date: String(a.release_date),
    kind: KIND[a.record_type] || 'релиз', cover: https(a.cover_big),
  }));
}

// Карточка исполнителя: фото и свежие релизы. Если Deezer недоступен, релизы без картинок даёт MusicBrainz.
export async function lookUp(name) {
  try {
    const found = await deezer(`search/artist?limit=15&q=${encodeURIComponent(name)}`);
    const a = (found.data || []).filter((x) => norm(x.name) === norm(name)).sort((x, y) => y.nb_fan - x.nb_fan)[0];
    if (!a) return { name, releases: [] };
    const artist = { ...face(a), name };
    return { ...artist, releases: await releasesOf(artist) };
  } catch {
    const releases = await fromMusicBrainz(name, since());
    await wait(1100);
    return { name, releases };
  }
}

export const similar = async (id) => ((await deezer(`artist/${Number(id)}/related?limit=20`)).data || []).map(face);

// Отрывок в 30 секунд, который Deezer отдаёт без подписки. Ссылка живёт недолго, поэтому берём её в момент нажатия.
export async function previewOf({ album, artist, song }) {
  if (song) {
    const { data = [] } = await deezer(`search?limit=10&q=${encodeURIComponent(`${mainArtist(song.artist)} ${song.title}`)}`);
    const t = data.find((x) => https(x.preview) && norm(x.artist?.name) === norm(mainArtist(song.artist)) && (norm(x.title).startsWith(norm(song.title)) || norm(song.title).startsWith(norm(x.title_short || x.title))));
    return t ? { url: t.preview, title: String(t.title) } : null;
  }
  for (const path of [album && `album/${Number(album)}/tracks?limit=20`, artist && `artist/${Number(artist)}/top?limit=10`].filter(Boolean)) {
    const t = ((await deezer(path)).data || []).find((x) => https(x.preview));
    if (t) return { url: t.preview, title: String(t.title) };
  }
  return null;
}

async function fromMusicBrainz(name, since) {
  const q = `artist:"${name.replace(/["\\]/g, ' ')}" AND firstreleasedate:[${since} TO *]`;
  const r = await fetch(`${MB}release-group?fmt=json&limit=25&query=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('musicbrainz');
  const types = { Single: 'сингл', EP: 'EP', Album: 'альбом' };
  return ((await r.json())['release-groups'] || [])
    .filter((g) => g['artist-credit']?.some((c) => norm(c.name) === norm(name)))
    .map((g) => ({
      id: `m${g.id}`, artist: name, title: g.title, date: g['first-release-date'] || '',
      kind: types[g['primary-type']] || 'релиз', cover: '',
    }));
}

// Исполнители для новостей: сначала добавленные вручную, потом те, кого в медиатеке больше.
export function followed(tracks, manual, muted, limit = 60) {
  const score = new Map();
  for (const t of tracks) {
    const name = mainArtist(t.artist), k = norm(name);
    if (!k) continue;
    const s = score.get(k) || { name, n: 0 };
    s.n += 1 + (t.liked ? 2 : 0) + Math.min(5, t.plays || 0) / 5;
    score.set(k, s);
  }
  for (const name of manual) score.set(norm(name), { name, n: Infinity, manual: true });
  const off = new Set(muted.map(norm));
  return [...score].filter(([k]) => !off.has(k)).map(([, v]) => v).sort((a, b) => b.n - a.n).slice(0, limit);
}
