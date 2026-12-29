import { audiusTrack } from './search-audius.js';

// Только для очереди переноса. Ссылка на оригинал приходит в download.url
// вместе с разрешением на скачивание. Она не сохраняется в медиатеке.
const approved = new WeakMap();
const mime = { mp3:'audio/mpeg', m4a:'audio/mp4', flac:'audio/flac', wav:'audio/wav', ogg:'audio/ogg', opus:'audio/opus', aac:'audio/aac' };
const nodes = /^(?:creatornode(?:\d+)?\.audius\.co|audius-content-\d+\.figment\.io|val\d+\.open-audio-validator\.com|v\.monophonic\.digital|audius-creator-\d+\.theblueprint\.xyz|cn\d+\.mainnet\.audiusindex\.org)$/;

function original(row) {
  const track = audiusTrack(row);
  if (!track || !track.duration || row.is_downloadable !== true || row.access?.download !== true ||
      row.is_download_gated !== false || row.download_conditions != null || row.is_original_available !== true ||
      row.is_available !== true || row.stem_of || row.is_download_premium || row.is_premium ||
      !/^[a-zA-Z0-9]{46,100}$/.test(row.orig_file_cid) || typeof row.download?.url !== 'string' ||
      row.download.url === row.stream?.url) return;
  const ext = row.orig_filename?.match?.(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if (!Object.hasOwn(mime, ext)) return;
  let url;
  try { url = new URL(row.download.url); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
      !nodes.test(url.hostname) || url.pathname !== '/tracks/cidstream/' + row.orig_file_cid ||
      !url.searchParams.get('signature') || [...url.searchParams].length !== 1) return;
  const item = Object.freeze({...track, id:'audiusfiles:'+row.id, source:'audiusfiles', kind:'full',
    stream:url.href, download:true, filename:row.id+'.'+ext, mime:mime[ext], license:'Скачивание разрешено на Audius'});
  approved.set(item, url.href);
  return item;
}

async function search(query, signal) {
  const q = query.trim().slice(0,160);
  if (!q) return [];
  const params = new URLSearchParams({query:q,limit:60,app_name:'HollowMusic'});
  const response = await fetch('https://api.audius.co/v1/tracks/search?'+params,
    {signal, mode:'cors', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store'});
  if (!response.ok) throw Error('Audius');
  const data = await response.json();
  signal?.throwIfAborted();
  if (data?.error || !Array.isArray(data?.data)) throw Error('Audius');
  return data.data.map(original).filter(Boolean);
}

export const audiusFiles = {
  label:'Audius · оригиналы', search,
  valid:t=>approved.has(t) && approved.get(t)===t.stream,
  url:(url,redirect,t)=>approved.has(t) && approved.get(t)===url,
};
