// National Jukebox, Library of Congress. Берём записи до 1923 года
// только при разрешённой загрузке. Статус Public domain относится к США.
// https://www.loc.gov/collections/national-jukebox/about-this-collection/rights-and-access/
const LOC = 'https://www.loc.gov';
const TILE = 'https://tile.loc.gov';
const list = x => Array.isArray(x) ? x : x == null ? [] : [x];
const clean = s => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 250) : '';
const pageID = s => typeof s === 'string' && s.match(/^https?:\/\/www\.loc\.gov\/item\/(jukebox-\d{1,10})\/?(?:\?[^#]*)?$/)?.[1];
const early = y => Number.isInteger(y) && y >= 1880 && y < 1923;
const yes = x => x === true || x === 1 || x === 'true';
const no = x => x === false || x === 0 || x === 'false';
const blocked = o => yes(o?.access_restricted) || yes(o?.download_restricted) || no(o?.canDownload);

function tilePath(url) {
  if (typeof url !== 'string' || !url.startsWith(TILE + '/') || url.length > 1024) return '';
  try {
    const u = new URL(url);
    if (u.origin !== TILE || u.search || u.hash || u.href !== url) return '';
    return u.pathname.replace(/%3a/ig, ':');
  } catch { return ''; }
}

// Разрешены только полные MP3 коллекции. Временные фрагменты IIIF отсекаются.
export function locURL(url) {
  const path = tilePath(url);
  return /^\/streaming-services\/iiif\/service:mbrsrs:mbrsjukebox:[\w.:-]+\/full\/full\/0\/full\/default\.mp3$/i.test(path)
    || /^\/storage-services\/service\/mbrsrs\/mbrsjukebox\/(?:[\w.-]+\/)+[\w.-]+\.mp3$/i.test(path);
}

export function validLoc(t) {
  const id = pageID(t?.page);
  return !!id && t.source === 'loc' && t.id === 'loc:' + id && t.page === LOC + '/item/' + id + '/'
    && early(t.year) && t.license === 'Public domain' && t.download === true && t.kind === 'full'
    && t.mime === 'audio/mpeg' && t.filename === id + '.mp3' && locURL(t.stream);
}

function playable(resources, id) {
  for (const resource of list(resources)) {
    if (!resource || blocked(resource)) continue;
    for (const f of list(resource.files).flat(2)) {
      if (!f || blocked(f) || (f.detailUrl && pageID(f.detailUrl) !== id)) continue;
      if (f.mimetype && !/^audio\/(mpeg|mp3)$/i.test(f.mimetype)) continue;
      // canDownload и download указывают на публичное представление записи.
      // У других, включая студийный оригинал, доступ может быть ограничен.
      const offered = locURL(f.download) && (yes(f.canDownload) || !yes(f.rights_restricted));
      if (offered) return { url: f.download, duration: f.duration, art: f.thumbnail_url };
      if (!yes(f.rights_restricted) && yes(f.canDownload) && locURL(f.url)) {
        return { url: f.url, duration: f.duration, art: f.thumbnail_url };
      }
    }
    if (no(resource.download_restricted) && !yes(resource.rights_restricted) && locURL(resource.audio)) {
      return { url: resource.audio, duration: resource.duration, art: resource.image };
    }
  }
}

function toTrack(row, detail) {
  const id = pageID(row.id) || pageID(row.url);
  const year = Number(String(row.date).match(/^(\d{4})(?:-|$)/)?.[1]);
  const title = clean(row.title);
  if (!id || !title || !early(year) || blocked(row) || blocked(detail?.item)) return;
  const itemID = detail?.item?.id;
  if (itemID && pageID(itemID) !== id) return;
  if (detail?.item?.date && Number(String(detail.item.date).slice(0, 4)) !== year) return;
  const media = playable(detail?.resources || row.resources, id);
  if (!media) return;
  const covers = [...list(row.image_url), media.art, ...list(detail?.item?.image_url)];
  const art = covers.find(url => /^\/image-services\/iiif\/[\w.:-]+\/[\w.,!/-]+\.jpg$/i.test(tilePath(url))) || '';
  const names = list(row.contributor || detail?.item?.contributor_names).map(clean).filter(Boolean);
  const duration = Number(media.duration);
  return {
    id: 'loc:' + id, source: 'loc', title, artist: names.slice(0, 3).join(' · ') || 'National Jukebox',
    page: LOC + '/item/' + id + '/', stream: media.url, art, year,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    license: 'Public domain', download: true, kind: 'full', filename: id + '.mp3', mime: 'audio/mpeg',
  };
}

// У JSON API лимит 20 запросов за минуту. Часть выдач содержит только
// краткую карточку. Для таких записей загружаем до четырёх описаний.
const calls = [], details = new Map();
let blockedUntil = 0;
const allowed = () => {
  const now = Date.now();
  while (calls.length && now - calls[0] >= 60000) calls.shift();
  return now >= blockedUntil && calls.length < 19;
};
async function json(url, signal) {
  if (signal?.aborted) throw signal.reason;
  if (!allowed()) throw new Error('National Jukebox: 429');
  calls.push(Date.now());
  const res = await fetch(url, { signal, mode: 'cors', credentials: 'omit' });
  if (res.status === 429) blockedUntil = Date.now() + 3600000;
  if (!res.ok) throw new Error('National Jukebox: ' + res.status);
  return res.json();
}

export async function searchLoc(query, signal) {
  const q = clean(query).slice(0, 160);
  if (!q) return [];
  const params = new URLSearchParams({ q, fo: 'json', at: 'results', dates: '1880/1922', fa: 'online-format:audio', c: 16 });
  const data = await json(LOC + '/collections/national-jukebox/?' + params, signal);
  if (!Array.isArray(data?.results)) throw new Error('National Jukebox');
  const tracks = new Map(), pending = new Map();
  for (const row of data.results) {
    const id = pageID(row?.id) || pageID(row?.url);
    if (!id || blocked(row) || !early(Number(String(row.date).slice(0, 4)))) continue;
    const track = toTrack(row, details.get(id));
    if (track) tracks.set(id, track);
    else if (!details.has(id) && !tracks.has(id) && pending.size < 4) pending.set(id, row);
  }
  let failure;
  for (const [id, row] of pending) {
    if (tracks.size >= 4 || !allowed()) break;
    try {
      const detail = await json(LOC + '/item/' + id + '/?fo=json&at=item,resources', signal);
      if (details.size >= 48) details.delete(details.keys().next().value);
      details.set(id, detail);
      const track = toTrack(row, detail);
      if (track) tracks.set(id, track);
    } catch (e) {
      if (signal?.aborted) throw signal.reason;
      failure = e;
      if (!allowed() || e instanceof SyntaxError) break;
    }
  }
  if (signal?.aborted) throw signal.reason;
  if (!tracks.size && failure) throw failure;
  return [...tracks.values()].slice(0, 16);
}
