import { youtubeLink, searchYouTube, youtubeConfig } from './search-youtube.js';
import { embedFromLink } from './playlist-model.js';
import { searchApple, appleLink, deezerLink } from './search-catalog.js';
import { searchCommons, validCommonsCC } from './search-commons.js';
import { searchArchive, archiveCollections } from './search-archive.js';
import { composerSources } from './search-composers.js';
import { openAlbums } from './search-openalbums.js';
import { featuredSources } from './search-featured.js';
import { searchAudius, validAudiusStream } from './search-audius.js';

import { audiusFiles } from './search-audius-files.js';
import { electronicSources } from './search-electronic.js';
import { vocalSources } from './search-vocal.js';
import { promoSources } from './search-promodj.js';
import { additionalSources } from './search-additions.js';
import { searchLoc, locURL, validLoc } from './search-loc.js';
import { searchFreePD, freePDURL, validFreePD } from './search-freepd.js';
import { searchOpenverse, openverseURL, validOpenverse } from './search-openverse.js';
import { searchJamendo, jamendoURL, validJamendo, jamendoId } from './search-jamendo.js';

import { searchIncompetech, validIncompetech, incompetechURL } from './search-incompetech.js';
import { searchCCMixter, validCCMixter, ccMixterURL } from './search-ccmixter.js';
import { searchAmfas, validAmfas, amfasURL } from './search-amfas.js';

export const artistSources = {...electronicSources, ...vocalSources, ...promoSources};
export const indexedCollections = {...artistSources, openalbums:openAlbums, ...featuredSources, ...composerSources, ...additionalSources};
const collections = Object.entries({...archiveCollections, ...indexedCollections});
const licensed = new Map([
  ['incompetech', {valid:validIncompetech, url:incompetechURL}],
  ['ccmixter', {valid:validCCMixter, url:ccMixterURL}],
  ['amfas', {valid:validAmfas, url:amfasURL}],
  ...collections,
  ['audiusfiles',audiusFiles],
  ['jamendo', {valid:validJamendo, url:jamendoURL}],
]);

// ccMixter и PromoDJ не отдают музыку чужим страницам: на сайте её не включить и не скачать.
// Для PromoDJ показываем ссылку на страницу артиста (release-pages.js).
export const available = key => ['ccmixter','promodj'].includes(key) ? false : key === 'youtube' ? !!youtubeConfig() : key !== 'jamendo' || !!jamendoId();
export const LABELS = {
  audiusfiles:audiusFiles.label, ccmixter:'ccMixter', amfas:'AMFAS', incompetech:'Incompetech',
  ...Object.fromEntries(collections.map(([id,c])=>[id,c.label])),
  spotify:'Spotify', youtube:'YouTube Music', soundcloud:'SoundCloud', local: 'Мой файл', freepd: 'FreePD', loc: 'National Jukebox', openverse: 'Openverse', jamendo: 'Jamendo', apple: 'Apple Music', audius: 'Audius', archive: 'Internet Archive', commons: 'Wikimedia Commons', deezer: 'Deezer' };
const providers = { youtube: searchYouTube, audius: searchAudius, apple: searchApple, jamendo: searchJamendo,
  ...Object.fromEntries(collections.map(([id,c])=>[id,c.search])),
  ccmixter:searchCCMixter, incompetech:searchIncompetech, amfas:searchAmfas,
  archive: searchArchive, commons: searchCommons, openverse: searchOpenverse, freepd: searchFreePD, loc: searchLoc };
export const SOURCES = Object.keys(providers);
export const FILES = SOURCES.filter(k => !['youtube', 'apple', 'audius'].includes(k));
export const TRANSFER_FILES = [...FILES,'audiusfiles'];
const transferProviders = {...providers, audiusfiles:audiusFiles.search};
export const createTransferSearch = (timeout) => createSearch(transferProviders,timeout);
const MAX = 100 * 1024 * 1024;
const LICENSES = new Set(['CC0', 'Public domain']);

function validURL(url, pattern, path) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && pattern.test(u.hostname) && path.test(u.pathname);
  } catch { return false; }
}

const mediaURL = (source, url, redirect = false, track) =>
  licensed.has(source) ? licensed.get(source).url(url, redirect, track) :
  source === 'freepd' ? freePDURL(url) :
  source === 'loc' ? locURL(url) :
  source === 'openverse' ? openverseURL(url) :
  source === 'commons'
  ? validURL(url, /^upload\.wikimedia\.org$/, /^\/wikipedia\/commons\//)
  : source === 'archive' && validURL(url, redirect ? /^(?:[a-z0-9-]+\.)*archive\.org$/ : /^archive\.org$/, redirect ? /^\// : /^\/download\//);

export function downloadable(t) {
  if (licensed.has(t?.source)) return licensed.get(t.source).valid(t);
  if (t?.source==='commons' && (t.licenseUrl || !LICENSES.has(t.license))) return validCommonsCC(t);
  return t?.kind === 'full' && t.download === true && LICENSES.has(t.license)
    && mediaURL(t.source, t.stream) && /^audio\/[a-z0-9.+-]+$/i.test(t.mime)
    && /\.(mp3|m4a|flac|wav|oga|ogg|opus|aac)$/i.test(t.filename);
}

// Эти сайты дают слушать запись, но не дают странице забрать файл.
const LISTEN_ONLY = new Set(['incompetech', 'zenapolae', 'soundhelix', 'wiredcc', 'ccmixter', 'quoteunquote', 'promodj']);
export const givesFiles = key => TRANSFER_FILES.includes(key) && !LISTEN_ONLY.has(key) && available(key);
export const savable = t => !LISTEN_ONLY.has(t?.source) && downloadable(t);

export function validTrack(t) {
  if (!t || !Object.hasOwn(LABELS, t.source) || typeof t.title !== 'string' || typeof t.artist !== 'string'
      || !t.title.trim() || typeof t.id !== 'string' || !t.id.startsWith(t.source + ':')) return false;
  if (licensed.has(t.source)) return downloadable(t);
  switch (t.source) {
    case 'freepd': return validFreePD(t) && downloadable(t);
    case 'openverse': return validOpenverse(t) && downloadable(t);
    case 'loc': return validLoc(t) && downloadable(t);
    case 'commons': return validURL(t.page, /^commons\.wikimedia\.org$/, /^\/wiki\/File:/) && downloadable(t);
    case 'archive': return validURL(t.page, /^archive\.org$/, /^\/details\//) && downloadable(t);
    case 'spotify':
    case 'youtube':
    case 'soundcloud': {
      const expected = embedFromLink({...t,url:t.page});
      return t.kind === 'embed' && !t.download && expected?.id === t.id && expected.stream === t.stream;
    }
    case 'apple':
    case 'deezer': {
      const item = (t.source === 'apple' ? appleLink : deezerLink)(t.page);
      return t.kind === 'embed' && !t.download && item?.id === t.id && item.stream === t.stream;
    }
    case 'audius': return validAudiusStream(t) || t.kind === 'embed' && !t.download &&
      validURL(t.page, /^audius\.co$/, /^\//) && validURL(t.stream, /^audius\.co$/, /^\/embed\/track\/[\w-]+\/?$/);
    default: return false;
  }
}

// Строка с адресом никогда не уходит во все поисковые системы.
export function pasted(query) {
  const video=youtubeLink(query);
  if (video) return [video];
  return /^([a-z][a-z0-9.+-]*:\/{1,2}|www\.)/i.test(query)
    ? [appleLink(query) || deezerLink(query)].filter(Boolean) : null;
}

// Неполадки одного каталога не задерживают остальные. Закрываем предыдущий
// запрос, чтобы при медленной сети его результаты не затёрли новый поиск.
export function createSearch(catalogs = providers, timeout = 18000) {
  let active;
  return (q, keys, onResult, signal, target) => {
    active?.abort();
    const search = active = new AbortController();
    if (signal?.aborted) return Promise.resolve([]);
    const stop = () => search.abort();
    signal?.addEventListener('abort',stop,{once:true});
    return Promise.all(keys.map(async (source) => {
      const controller = new AbortController();
      const abort = () => controller.abort();
      search.signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, timeout);
      let tracks = [], error = false, reason = '';
      try {
        const rows = await catalogs[source](q, controller.signal, target);
        tracks = rows.filter(t => t.source === source && validTrack(t));
        if (controller.signal.aborted) error = true;
      } catch (e) {
        error = true;
        if (source==='youtube') reason=['quota','key'].includes(e?.code) ? e.code : 'unavailable';
      }
      finally { clearTimeout(timer); search.signal.removeEventListener('abort', abort); }
      if (!search.signal.aborted) onResult(source, { tracks, error, ...(reason && {reason}) });
    })).finally(()=>signal?.removeEventListener('abort',stop));
  };
}

export function interleave(groups) {
  const out = [], ids = new Set(), streams = new Set();
  for (let i = 0; i < Math.max(0, ...groups.map(g => g.length)); i++) {
    for (const list of groups) if (list[i] && !ids.has(list[i].id)) {
      if (list[i].download && list[i].stream) {
        if (streams.has(list[i].stream)) continue;
        streams.add(list[i].stream);
      }
      ids.add(list[i].id);
      out.push(list[i]);
    }
  }
  return out;
}

// Проверяем реально проигранные интервалы. Перемотка, загрузка метаданных или
// прослушивание другой версии той же песни не разблокируют сохранение.
export function heardSeconds(audio, track) {
  if (!audio || audio.error || audio.muted || audio.volume === 0 || audio.seeking ||
      audio.currentSrc !== track.stream) return 0;
  let secs = 0;
  for (let i = 0; i < audio.played.length; i++) secs += audio.played.end(i) - audio.played.start(i);
  return secs;
}
export function listened(audio, track) {
  if (!downloadable(track)) return false;
  const secs = heardSeconds(audio, track);
  return secs >= 1 || (audio?.ended === true && secs > 0 && secs >= audio.duration * 0.9);
}

export function fingerprint(t) {
  return JSON.stringify([t.id, t.stream, t.license]);
}

// Короткий идентификатор не даёт потерять файлы одинакового размера с одинаковым
// названием при старой проверке дублей на другом устройстве.
async function localName(t) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t.id)));
  const suffix = [...hash.slice(0, 8)].map(n => n.toString(16).padStart(2, '0')).join('');
  return t.source + '-' + suffix + '.' + t.filename.split('.').pop().toLowerCase();
}

export async function fetchRecording(t, heard, signal, progress = () => {}) {
  if (!validTrack(t) || !downloadable(t) || heard !== fingerprint(t)) throw new Error('preview');
  const response = await fetch(t.stream, { ...(t.source==='audiusfiles' && {redirect:'error',cache:'no-store'}), mode: 'cors', credentials: 'omit', signal, referrerPolicy: 'no-referrer' });
  if (response.status !== 200 || (response.url && !mediaURL(t.source, response.url, true, t))) throw new Error('unavailable');
  const type = (response.headers.get('content-type') || '').split(';')[0].trim();
  if (type && !/^(?:audio\/[\w.+-]+|application\/(?:ogg|octet-stream|x-flac))$/i.test(type)) throw new Error('invalid');
  const total = Number(response.headers.get('content-length')) || 0;
  if (total > MAX) { await response.body?.cancel(); throw new Error('size'); }
  if (!response.body?.getReader) throw new Error('unavailable');
  const reader = response.body.getReader(), chunks = [];
  let size = 0, last = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX) { await reader.cancel(); throw new Error('size'); }
      chunks.push(value);
      if (size - last >= 128 * 1024 || size === total) { progress(size, total); last = size; }
    }
  } finally { reader.releaseLock(); }
  if (size === 0 || (total && total !== size && !response.headers.get('content-encoding'))) throw new Error('incomplete');
  return new File(chunks, await localName(t), { type: t.mime });
}
