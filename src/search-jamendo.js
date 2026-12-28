// https://developer.jamendo.com/v3.0/tracks
// Используем только явно разрешённую автором загрузку. Поле audio для
// стриминга не читаем, чтобы обе операции работали с одним и тем же MP3.
export function jamendoId() {
  try {
    const id = (localStorage.getItem('hollow.jamendo.id') || '').trim();
    return /^[A-Za-z0-9_-]{4,64}$/.test(id) ? id : '';
  } catch { return ''; }
}

function mediaId(value) {
  if (typeof value !== 'string') return '';
  return value.match(/^https:\/\/(?:[a-z0-9-]+\.)?storage\.jamendo\.com\/download\/track\/([1-9]\d{0,14})\/mp32\/?$/)?.[1] || '';
}

export function jamendoURL(url, redirect = false) {
  if (mediaId(url)) return true;
  if (!redirect || typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && !u.hash &&
      /^(?:[a-z0-9-]+\.)?storage\.jamendo\.com$/.test(u.hostname) &&
      (/\.mp3$/i.test(u.pathname) || !!mediaId(u.origin + u.pathname));
  } catch { return false; }
}

function jamendoLicense(url) {
  if (typeof url !== 'string') return;
  const m = url.match(/^https?:\/\/creativecommons\.org\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)(?:\/([a-z]{2}(?:-[a-z]+)?))?\/?$/i);
  if (m) {
    const region = m[3] || '';
    return {
      license: ('CC ' + m[1] + ' ' + m[2] + (region ? ' ' + region : '')).toUpperCase(),
      licenseUrl: 'https://creativecommons.org/licenses/' + m[1].toLowerCase() + '/' + m[2] + '/' + (region ? region.toLowerCase() + '/' : ''),
    };
  }
  if (/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?$/i.test(url)) {
    return { license: 'CC0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' };
  }
}

const trimLabel = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 250) : '';
const jamendoPage = id => 'https://www.jamendo.com/track/' + id;

export function validJamendo(t) {
  const id = mediaId(t?.stream), cc = jamendoLicense(t?.licenseUrl);
  return !!id && !!cc && t.source === 'jamendo' && t.id === 'jamendo:' + id &&
    t.download === true && t.kind === 'full' && t.mime === 'audio/mpeg' && t.filename === 'jamendo-' + id + '.mp3' &&
    t.page === jamendoPage(id) && t.licenseUrl === cc.licenseUrl && t.license === cc.license &&
    !!trimLabel(t.artist) && !!trimLabel(t.title);
}

function jamendoTrack(row) {
  if (row?.audiodownload_allowed !== true) return;
  const id = mediaId(row.audiodownload);
  if (!id || id !== String(row.id)) return;
  const cc = jamendoLicense(row.license_ccurl);
  const title = trimLabel(row.name), artist = trimLabel(row.artist_name);
  if (!cc || !title || !artist) return;
  const duration = Number(row.duration);
  const year = Number(trimLabel(row.releasedate).match(/^(\d{4})(?:-|$)/)?.[1]) || 0;
  const art = [row.image, row.album_image].find(url => typeof url === 'string' &&
    /^https:\/\/usercontent\.jamendo\.com(?:\/|\?)/.test(url)) || '';
  const plays = row.stats?.rate_listened_total ?? row.stats?.listens_total;
  const track = {
    id: 'jamendo:' + id, source: 'jamendo', title, artist, album: trimLabel(row.album_name),
    art, year, page: jamendoPage(id), stream: row.audiodownload,
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
    ...cc, download: true, kind: 'full', filename: 'jamendo-' + id + '.mp3', mime: 'audio/mpeg',
  };
  if (/^\d+$/.test(String(plays)) && Number.isSafeInteger(Number(plays))) track.platformPlays = Number(plays);
  return track;
}

async function jamendoList(filters, signal) {
  if (signal?.aborted) throw signal.reason;
  const id = jamendoId();
  if (!id) return [];
  const params = new URLSearchParams({
    client_id: id, format: 'json', ...filters, type: 'single albumtrack', include: 'stats',
    audioformat: 'mp32', audiodlformat: 'mp32', imagesize: '300', limit: '40',
  });
  const res = await fetch('https://api.jamendo.com/v3.0/tracks/?' + params,
    { signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  if (!res.ok) throw new Error('Jamendo: ' + res.status);
  const data = await res.json();
  signal?.throwIfAborted();
  if (data?.headers?.status !== 'success' || !Array.isArray(data.results)) throw new Error('Jamendo');
  const tracks = new Map();
  for (const row of data.results) {
    const t = jamendoTrack(row);
    if (!t || tracks.has(t.id)) continue;
    if (filters.tags && (!t.duration || row.is_preview || row.preview_only ||
        preview.test(t.title) || !validJamendo(t))) continue;
    tracks.set(t.id, t);
    if (tracks.size === (filters.tags ? 40 : 16)) break;
  }
  return [...tracks.values()];
}

const preview = /(?:^|[^\p{L}])(?:preview|snippet|excerpt|teaser|отрывок|превью|фрагмент|тизер)(?:$|[^\p{L}])/iu;

export async function searchJamendo(query, signal) {
  signal?.throwIfAborted();
  const search = trimLabel(query).slice(0, 160);
  return search ? jamendoList({ search, order: 'relevance' }, signal) : [];
}

export async function searchJamendoGenre(tag, signal) {
  const tags = trimLabel(tag).toLowerCase();
  return /^[a-z0-9]{2,40}$/.test(tags) ? jamendoList({ tags, order: 'popularity_total' }, signal) : [];
}
