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
async function deezer(path) {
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
const KIND = { single: 'Сингл', ep: 'EP', album: 'Альбом', compile: 'Сборник' };

async function fromDeezer(name) {
  const found = await deezer(`search/artist?limit=15&q=${encodeURIComponent(name)}`);
  const artist = (found.data || []).filter((a) => norm(a.name) === norm(name)).sort((a, b) => b.nb_fan - a.nb_fan)[0];
  if (!artist) return [];
  const { data = [] } = await deezer(`artist/${Number(artist.id)}/albums?limit=200`);
  return data.map((a) => ({
    id: `d${a.id}`, artist: String(artist.name), title: String(a.title), date: String(a.release_date || ''),
    kind: KIND[a.record_type] || 'Релиз', cover: https(a.cover_medium), link: https(a.link),
  }));
}

async function fromMusicBrainz(name, since) {
  const q = `artist:"${name.replace(/["\\]/g, ' ')}" AND firstreleasedate:[${since} TO *]`;
  const r = await fetch(`${MB}release-group?fmt=json&limit=25&query=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('musicbrainz');
  const types = { Single: 'Сингл', EP: 'EP', Album: 'Альбом' };
  return ((await r.json())['release-groups'] || [])
    .filter((g) => g['artist-credit']?.some((c) => norm(c.name) === norm(name)))
    .map((g) => ({
      id: `m${g.id}`, artist: name, title: g.title, date: g['first-release-date'] || '',
      kind: types[g['primary-type']] || 'Релиз', cover: '', link: `https://musicbrainz.org/release-group/${g.id}`,
    }));
}

// Исполнители для новостей: сначала добавленные вручную, потом те, кого в медиатеке больше.
export function followed(tracks, manual, muted) {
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
  return [...score].filter(([k]) => !off.has(k)).map(([, v]) => v).sort((a, b) => b.n - a.n).slice(0, 60);
}

export async function fetchNews(artists, onProgress = () => {}) {
  const since = new Date(Date.now() - FRESH_DAYS * 864e5).toISOString().slice(0, 10);
  const items = new Map();
  let useMB = false, ok = 0;
  for (const [i, { name }] of artists.entries()) {
    onProgress(i, artists.length);
    let list = null;
    if (!useMB) {
      try { list = await fromDeezer(name); } catch { if (!ok) useMB = true; }
      await wait(150);
    }
    if (useMB) {
      try { list = await fromMusicBrainz(name, since); } catch { /* этот исполнитель пропущен */ }
      await wait(1100);
    }
    if (!list) { if (i >= 2 && !ok) break; continue; }
    ok++;
    for (const r of list) if (r.date >= since) items.set(r.id, r);
  }
  if (artists.length && !ok) throw new Error('offline');
  return [...items.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 150);
}
