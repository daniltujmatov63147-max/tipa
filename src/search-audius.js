import { artwork, yearNumber } from './catalog-tools.js';

// Поиск и обновление читают только карточки. Сам поток запрашивает плеер
// по команде слушателя. Доступ и учёт прослушиваний остаются у Audius.
const AUDIUS = 'https://audius.co';
const TRACKS = 'https://api.audius.co/v1/tracks/';
const trackId = /^[a-zA-Z0-9]{1,48}$/;
const streamURL = id => TRACKS + id + '/stream?app_name=HollowMusic';
const widgetURL = id => AUDIUS + '/embed/track/' + id + '?flavor=compact';
const audiusText = (s) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 250) : '';
const preview = /(?:^|[^\p{L}])(?:preview|snippet|excerpt|teaser|отрывок|превью|фрагмент|тизер)(?:$|[^\p{L}])/iu;

function audiusPage(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, AUDIUS);
    if (url.origin !== AUDIUS || url.username || url.password || !/^\/[^/]+\/[^/]+\/?$/.test(url.pathname)) return '';
    return AUDIUS + url.pathname;
  } catch { return ''; }
}

export function audiusTrack(t) {
  if (typeof t?.id !== 'string' || !trackId.test(t.id)) return;
  if (t.is_streamable === false || t.is_available === false || t.access?.stream === false ||
      t.is_stream_gated || t.is_private || t.is_unlisted || t.is_delete || t.is_deleted ||
      t.is_premium || t.is_purchaseable || t.is_purchasable || t.allowed_api_keys?.length ||
      t.is_preview || t.preview_only || t.is_preview_only || t.is_scheduled_release ||
      (t.stream_conditions && Object.values(t.stream_conditions).some(Boolean))) return;
  const title = audiusText(t.title);
  const artist = audiusText(t.user?.name) || audiusText(t.user?.handle);
  const page = audiusPage(t.permalink);
  if (!title || !artist || !page || preview.test(title)) return;
  const art = artwork(t.artwork?.['480x480']) || artwork(t.artwork?.['150x150']) || artwork(t.artwork?.['1000x1000']);
  const portrait = artwork(t.user?.profile_picture?.['150x150']);
  const year = yearNumber(t.release_date);
  const duration = Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0;
  const canPlay = duration > 0 && (t.is_streamable === true || t.access?.stream === true);
  return {
    id: 'audius:' + t.id, source: 'audius', title, artist, art, page,
    ...(portrait && { portrait }), ...(year && { year }),
    ...(Number.isSafeInteger(t.play_count) && t.play_count >= 0 && { platformPlays: t.play_count }),
    stream: canPlay ? streamURL(t.id) : widgetURL(t.id),
    duration, license: '', download: false, kind: canPlay ? 'stream' : 'embed', album: '',
  };
}

function storedId(t) {
  if (t?.source !== 'audius' || typeof t.id !== 'string' || !t.id.startsWith('audius:')) return '';
  const id = t.id.slice(7);
  return trackId.test(id) && t.page && audiusPage(t.page) === t.page ? id : '';
}

export function validAudiusStream(t) {
  const id = storedId(t);
  return !!id && t.kind === 'stream' && t.download === false && t.stream === streamURL(id) &&
    !!audiusText(t.title) && !!audiusText(t.artist) && !preview.test(t.title) &&
    Number.isFinite(t.duration) && t.duration > 0;
}

// Сохранённые в ранних версиях карточки содержат только URL виджета.
// Проверяем актуальный доступ по ID, не загружаем URL из сохранённой записи.
export async function refreshAudius(t, signal) {
  const id = storedId(t);
  if (!id || t.download !== false || !(t.kind === 'embed' && t.stream === widgetURL(id) || validAudiusStream(t))) return null;
  signal?.throwIfAborted();
  try {
    const response = await fetch(TRACKS + id + '?app_name=HollowMusic', {
      signal, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    if (!response.ok) return null;
    const result = await response.json();
    signal?.throwIfAborted();
    if (result?.error || result?.data?.id !== id) return null;
    const track = audiusTrack(result.data);
    return validAudiusStream(track) ? track : null;
  } catch (e) {
    signal?.throwIfAborted();
    if (e?.name === 'AbortError') throw e;
    return null;
  }
}

async function audiusList(endpoint, filters, signal, accept) {
  signal?.throwIfAborted();
  const limit = accept ? 40 : 16;
  const params = new URLSearchParams({ ...filters, limit, app_name: 'HollowMusic' });
  const response = await fetch(TRACKS + endpoint + '?' + params, { signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Audius: ' + response.status);
  const result = await response.json();
  signal?.throwIfAborted();
  if (result?.error || !Array.isArray(result?.data)) throw new Error('Audius');
  const tracks = new Map();
  for (const row of result.data) {
    const track = audiusTrack(row);
    if (track && !tracks.has(track.id) && (!accept || accept(track, row))) tracks.set(track.id, track);
    if (tracks.size === limit) break;
  }
  return [...tracks.values()];
}

export async function searchAudius(query, signal) {
  const text = audiusText(query);
  return text ? audiusList('search', { query: text }, signal) : [];
}

// Сервис иногда возвращает общий чарт. Даже при заданном фильтре
// сверяем жанр каждой карточки и исключаем треки, доступные лишь в виджете.
export async function searchAudiusGenre(genre, signal) {
  const name = audiusText(genre);
  if (!name) return [];
  const key = s => audiusText(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const wanted = key(name);
  if (!wanted) return [];
  const accept = (track, row) => key(row.genre) === wanted && validAudiusStream(track);
  const top = await audiusList('trending', { genre: name, time: 'week' }, signal, accept);
  if (top.length) return top;
  return audiusList('search', { query: name, genre: name }, signal, accept);
}
