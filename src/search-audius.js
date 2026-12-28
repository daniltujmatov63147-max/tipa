import { artwork, yearNumber } from './catalog-tools.js';

// Из API нужны только карточки. За доступ к записи и воспроизведение отвечает виджет Audius.
const AUDIUS = 'https://audius.co';
const audiusText = (s) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 250) : '';

function audiusPage(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, AUDIUS);
    if (url.origin !== AUDIUS || url.username || url.password || !/^\/[^/]+\/[^/]+\/?$/.test(url.pathname)) return '';
    return AUDIUS + url.pathname;
  } catch { return ''; }
}

function audiusTrack(t) {
  if (typeof t?.id !== 'string' || !/^[a-zA-Z0-9]{1,48}$/.test(t.id)) return;
  if (t.is_streamable === false || t.is_available === false || t.access?.stream === false ||
      t.is_stream_gated || t.is_private || t.is_unlisted || t.is_delete || t.is_deleted ||
      t.is_premium || t.is_purchaseable || t.allowed_api_keys?.length ||
      (t.stream_conditions && Object.values(t.stream_conditions).some(Boolean))) return;
  const title = audiusText(t.title);
  const artist = audiusText(t.user?.name) || audiusText(t.user?.handle);
  const page = audiusPage(t.permalink);
  if (!title || !artist || !page) return;
  const art = artwork(t.artwork?.['480x480']) || artwork(t.artwork?.['150x150']) || artwork(t.artwork?.['1000x1000']);
  const portrait = artwork(t.user?.profile_picture?.['150x150']);
  const year = yearNumber(t.release_date);
  return {
    id: 'audius:' + t.id, source: 'audius', title, artist, art, page,
    ...(portrait && { portrait }), ...(year && { year }),
    ...(Number.isSafeInteger(t.play_count) && t.play_count >= 0 && { platformPlays: t.play_count }),
    stream: AUDIUS + '/embed/track/' + t.id + '?flavor=compact',
    duration: Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0,
    license: '', download: false, kind: 'embed', album: '',
  };
}

export async function searchAudius(query, signal) {
  const text = audiusText(query);
  if (!text) return [];
  const params = new URLSearchParams({ query: text, limit: 16, app_name: 'HollowMusic' });
  const response = await fetch('https://api.audius.co/v1/tracks/search?' + params, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Audius: ' + response.status);
  const result = await response.json();
  if (result?.error || !Array.isArray(result?.data)) throw new Error('Audius');
  const tracks = new Map();
  for (const row of result.data) {
    const track = audiusTrack(row);
    if (track && !tracks.has(track.id)) tracks.set(track.id, track);
    if (tracks.size === 16) break;
  }
  return [...tracks.values()];
}
