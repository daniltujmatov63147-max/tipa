import { artwork } from './catalog-tools.js';
import { embedFromLink } from './playlist-model.js';

const VIDEO=/^[\w-]{11}$/;
const LIMIT=12;
const clean=s=>typeof s==='string' ? s.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,320) : '';

// Заголовки search.list иногда экранированы. Возвращаем обычный текст,
// сохраняя исходное название, включая пометки версии и имена участников.
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
function label(s) {
  if (typeof s!=='string') return '';
  return clean(s.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi,(original,entity)=>{
    if (entity[0]!=='#') return entities[entity.toLowerCase()];
    const n=Number(entity.slice(1).replace(/^x/i,'0x'));
    if (n<32 || n>0x10ffff || (n>=0xd800 && n<=0xdfff)) return original;
    return String.fromCodePoint(n);
  }));
}

function key() {
  try {
    const saved=JSON.parse(localStorage.getItem('hollow.transfer.settings.v1'));
    const token=typeof saved?.youtubeKey==='string' ? saved.youtubeKey.trim() : '';
    if (/^[A-Za-z0-9_-]{20,128}$/.test(token)) return token;
  } catch { /* Хранилище браузера отключено. */ }
  return '';
}

export function youtubeConfig() {
  if (key()) return 'browser';
  const site=globalThis.location;
  return site?.protocol==='http:' && ['127.0.0.1','localhost'].includes(site.hostname) &&
    globalThis.document?.querySelector?.('meta[name="hollow-youtube-api"]') ? 'server' : '';
}

export function youtubeLink(value) {
  if (typeof value!=='string' || value.length>4096) return null;
  const song=embedFromLink({url:value,title:'',artist:''});
  if (song?.source!=='youtube') return null;
  try {
    const input=new URL(/^https:\/\//i.test(value.trim()) ? value : 'https://'+value.trim());
    if (input.searchParams.getAll('v').length>1) return null;
  } catch { return null; }
  return {...song,title:'YouTube · '+song.id.slice(8)};
}

export function youtubeArtwork(url, id) {
  const safe=artwork(url);
  if (!safe) return '';
  const u=new URL(safe);
  return u.hostname==='i.ytimg.com' && /^\/vi(?:_webp)?\/[\w-]{11}\/[\w-]+\.(?:jpg|webp)$/.test(u.pathname) &&
    u.pathname.split('/')[2]===id ? safe : '';
}

function describe(song,title,channel,images) {
  if (!title) return null;
  const artist=channel.replace(/\s+-\s+Topic$/i,'');
  const id=song.id.slice(8);
  const art=images.map(url=>youtubeArtwork(url,id)).find(Boolean) || '';
  return {...song,title,artist,art,...(artist!==channel && {channel})};
}

// Уточнение по прямой ссылке не расходует ключ поиска. Даже при недоступном
// oEmbed сама ссылка и официальный встроенный плеер остаются в интерфейсе.
export async function describeYouTube(track,signal) {
  const song=youtubeLink(track?.page);
  if (!song || song.id!==track?.id) return null;
  signal?.throwIfAborted();
  const url=new URL('https://www.youtube.com/oembed');
  url.search=new URLSearchParams({url:'https://www.youtube.com/watch?v='+song.id.slice(8),format:'json'});
  const task=new AbortController();
  const cancel=()=>task.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,7000);
  try {
    const res=await fetch(url,{signal:task.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    if (!res.ok) return null;
    const data=await res.json();
    signal?.throwIfAborted();
    if (task.signal.aborted || data?.type!=='video') return null;
    return describe(song,clean(data.title),clean(data.author_name),[data.thumbnail_url]);
  } catch {
    signal?.throwIfAborted();
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
}

// https://developers.google.com/youtube/v3/docs/search/list
// Общие параметры для прямого запроса и встроенного сервера. Ключ в URL не попадает.
export function youtubeSearchURL(query) {
  const url=new URL('https://youtube.googleapis.com/youtube/v3/search');
  url.search=new URLSearchParams({
    q:clean(query).slice(0,160),part:'snippet',type:'video',videoCategoryId:'10',
    videoEmbeddable:'true',videoSyndicated:'true',maxResults:LIMIT,
    fields:'items(id/videoId,snippet(title,channelTitle,channelId,thumbnails,publishedAt,liveBroadcastContent))',
  });
  return url;
}

export function youtubeFailure(status,body) {
  const code=body?.error?.code || body?.code;
  const reason=[body?.error?.errors?.[0]?.reason,body?.error?.details?.[0]?.reason,body?.error?.status].join(' ');
  if (code==='quota' || status===429 || /quota|limit|resource_exhausted/i.test(reason))
    return Object.assign(Error('Лимит поиска YouTube исчерпан. Попробуй позже.'),{code:'quota'});
  if (code==='key' || [400,401,403].includes(status))
    return Object.assign(Error('Проверь ключ YouTube Data API и его ограничения.'),{code:'key'});
  return Object.assign(Error('YouTube временно недоступен.'),{code:'unavailable'});
}

export async function searchYouTube(query,signal) {
  signal?.throwIfAborted();
  const q=clean(query).slice(0,160), mode=youtubeConfig();
  if (!mode || !q) return [];
  const local=mode==='server';
  const url=local ? new URL('/api/youtube?'+new URLSearchParams({q}),location.origin) : youtubeSearchURL(q);
  const headers=local ? {'X-Hollow-Search':'1'} : {'X-Goog-Api-Key':key()};
  let res,data;
  try {
    res=await fetch(url,{signal,headers,credentials:'omit',redirect:'error',referrerPolicy:'strict-origin',cache:'no-store'});
    data=await res.json();
  } catch (e) {
    signal?.throwIfAborted();
    if (e?.name==='AbortError') throw e;
    throw youtubeFailure(res?.status);
  }
  signal?.throwIfAborted();
  if (!res.ok || data?.error || !Array.isArray(data?.items)) throw youtubeFailure(res.status,data);
  const songs=new Map();
  for (const item of data.items) {
    const id=item?.id?.videoId, s=item?.snippet;
    if (typeof id!=='string' || !VIDEO.test(id) || !s || songs.has(id)) continue;
    const t=youtubeLink('https://music.youtube.com/watch?v='+id);
    const images=['medium','high','default'].map(k=>s.thumbnails?.[k]?.url);
    const track=describe(t,label(s.title),label(s.channelTitle),images);
    if (track) songs.set(id,track);
    if (songs.size>=LIMIT) break;
  }
  return [...songs.values()];
}
