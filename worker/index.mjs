// Optional metadata service. It never follows track links or returns audio URLs.
import { parsePlaylist, trackURL } from '../src/playlist-input.js';
import { parsePlaylistHtml } from '../src/playlist-html.js';

const MAX = 2000;
const TIMEOUT = 17000;
const PROJECT = 'https://daniltujmatov63147-max.github.io';
const NO_LIST = 'Площадка не показала список песен. Загрузи экспорт плейлиста или вставь список вручную.';
const LIMIT = 'Слишком большой ответ. Попробуй загрузить экспорт плейлиста.';
const clean = v => typeof v === 'string' ? v.replace(/\s+/g,' ').trim().slice(0,320) : '';

class Problem extends Error {
  constructor(message,status=422) { super(message); this.status=status; }
}
const reject = (message,status)=>{ throw new Problem(message,status); };

function allowed(origin,configured) {
  if (typeof origin!=='string' || origin==='null') return false;
  try {
    const u=new URL(origin);
    if (u.origin!==origin) return false;
    const local=['127.0.0.1','localhost','[::1]'].includes(u.hostname) && ['https:','http:'].includes(u.protocol);
    if (configured) return (local || u.protocol==='https:') && origin===configured;
    return local || origin===PROJECT;
  } catch { return false; }
}

async function bodyOf(response,max) {
  if (!response.body) return '';
  if (Number(response.headers.get('content-length'))>max) {
    await response.body.cancel(); reject(LIMIT,413);
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let length=0, content='';
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) return content+decoder.decode();
      length+=value.byteLength;
      if (length>max) { await reader.cancel(); reject(LIMIT,413); }
      content+=decoder.decode(value,{stream:true});
    }
  } finally { reader.releaseLock(); }
}

// All service URLs below are fixed or produced by parsePlaylist. Redirects,
// cookies, and any pass-through of incoming request headers are disabled.
async function get(url,signal,headers={},html=false) {
  const res=await fetch(url,{
    credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,
    headers:{Accept:html?'text/html':'application/json',...headers},
  });
  const type=(res.headers.get('content-type')||'').split(';')[0].trim();
  if (!res.ok || (html ? type!=='text/html' : !/^(?:application\/json|application\/[\w.-]+\+json)$/i.test(type))) {
    await res.body?.cancel();
    if (res.status===429) reject('Лимит запросов площадки исчерпан. Попробуй позже.',429);
    if ([401,403,404].includes(res.status)) reject('Нет доступа к этому плейлисту. Проверь ссылку, доступ и настройки сервиса.');
    reject('Не удалось получить описание плейлиста.',502);
  }
  const data=await bodyOf(res,html?4*1024*1024:6*1024*1024);
  return html?data:JSON.parse(data);
}

function output(title,rows,partial=false,total=0) {
  const tracks=[];
  if (!Array.isArray(rows)) reject(NO_LIST);
  for (const row of rows.slice(0,MAX)) {
    const title=clean(row?.title);
    if (!title) continue;
    const t={title,artist:clean(row.artist)};
    const url=trackURL(row.url);
    if (url) t.url=url;
    if (Number.isFinite(row.duration) && row.duration>0 && row.duration<=86400) t.duration=row.duration;
    tracks.push(t);
  }
  if (!tracks.length) reject(NO_LIST);
  return {title:clean(title) || 'Плейлист',tracks,partial:!!partial || tracks.length<rows.length || tracks.length<Number(total)};
}

// Short-link hosts and final playlist hosts are checked independently.
// One hop only. Never fetch the URL from a Location header verbatim.
async function expand(p,signal) {
  const res=await fetch(p.url,{method:'HEAD',redirect:'manual',credentials:'omit',signal,referrerPolicy:'no-referrer'});
  const target=res.headers.get('location');
  const next=target && parsePlaylist(target);
  if (![301,302,303,307,308].includes(res.status) || !next || next.short || p.platform!==next.platform)
    reject('Открой короткую ссылку в браузере и скопируй полный адрес плейлиста.');
  return next;
}

async function apple(p,env,signal) {
  if (!env.APPLE_MUSIC_TOKEN) reject('Для Apple Music нужен токен разработчика на сервере. Можно импортировать файл со списком песен.');
  const host='https://api.music.apple.com';
  const base='/v1/catalog/'+p.country+'/playlists/'+p.id;
  const auth={Authorization:'Bearer '+env.APPLE_MUSIC_TOKEN};
  const page=await get(host+base+'?include=tracks',signal,auth);
  const album=page.data?.[0];
  if (!album || album.id!==p.id) reject(NO_LIST);
  let group=album.relationships?.tracks;
  if (!group) group=await get(host+base+'/tracks',signal,auth);
  const rows=[],seen=new Set();
  for (let n=0; n<21; n++) {
    if (!Array.isArray(group?.data)) break;
    for (const item of group.data) {
      const a=item?.attributes;
      rows.push(item?.type==='songs' && a ? {title:a.name,artist:a.artistName,url:a.url,duration:a.durationInMillis/1000} : null);
      if (rows.length>=MAX) return output(album.attributes?.name,rows,!!group.next || item!==group.data.at(-1),album.attributes?.trackCount);
    }
    if (!group.next) return output(album.attributes?.name,rows,false,album.attributes?.trackCount);
    try {
      const u=new URL(group.next,host);
      const offset=u.searchParams.get('offset');
      if (u.origin!==host || u.pathname!==base+'/tracks' || !/^\d{1,7}$/.test(offset) || seen.has(offset) || n===20) break;
      seen.add(offset);
      group=await get(host+base+'/tracks?offset='+offset,signal,auth);
    } catch { break; }
  }
  return output(album.attributes?.name,rows,true);
}

async function youtube(p,env,signal) {
  if (!env.YOUTUBE_API_KEY) reject('Для YouTube Music нужен ключ YouTube Data API или экспорт плейлиста.');
  const base='https://youtube.googleapis.com/youtube/v3/';
  const auth={'X-Goog-Api-Key':env.YOUTUBE_API_KEY};
  const rows=[],seen=new Set();
  let title='YouTube Music',token='',total=0;
  try {
    const data=await get(base+'playlists?'+new URLSearchParams({part:'snippet',id:p.id,fields:'items/snippet/title'}),signal,auth);
    title=data.items?.[0]?.snippet?.title || title;
  } catch { /* The track list is still useful if its title is unavailable. */ }
  for (let n=0;n<40;n++) {
    const params=new URLSearchParams({part:'snippet,status',playlistId:p.id,maxResults:50,
      fields:'nextPageToken,pageInfo/totalResults,items(status/privacyStatus,snippet(title,videoOwnerChannelTitle,resourceId/videoId))'});
    if (token) params.set('pageToken',token);
    let data;
    try { data=await get(base+'playlistItems?'+params,signal,auth); }
    catch (e) { if (!rows.length) throw e; break; }
    total=data.pageInfo?.totalResults || total;
    if (!Array.isArray(data.items)) break;
    for (const item of data.items) {
      const s=item?.snippet, id=s?.resourceId?.videoId;
      if (!/^[\w-]{11}$/.test(id) || item?.status?.privacyStatus==='private' || /^(?:private|deleted) video$/i.test(s?.title)) {
        rows.push(null); continue;
      }
      const artist=clean(s?.videoOwnerChannelTitle).replace(/\s+-\s+Topic$/i,'');
      rows.push({title:s?.title,artist,url:'https://music.youtube.com/watch?v='+id});
    }
    token=data.nextPageToken;
    if (!token) return output(title,rows,false,total);
    if (typeof token!=='string' || token.length>1024 || seen.has(token)) break;
    seen.add(token);
  }
  return output(title,rows,true,total);
}

async function soundcloud(p,env,signal) {
  if (!env.SOUNDCLOUD_ACCESS_TOKEN) reject('Открой SoundCloud через встроенный виджет или загрузи экспорт плейлиста.');
  const base='https://api.soundcloud.com/';
  const path=/^\d+$/.test(p.id) ? 'playlists/'+p.id : 'resolve?'+new URLSearchParams({url:p.url});
  const data=await get(base+path,signal,{Authorization:'OAuth '+env.SOUNDCLOUD_ACCESS_TOKEN});
  if (data.kind!=='playlist' || data.sharing!=='public' || !Array.isArray(data.tracks)) reject(NO_LIST);
  return output(data.title,data.tracks.map(t => t && t.sharing!=='private' ? {
    title:t.title, artist:t.publisher_metadata?.artist || t.user?.username, url:t.permalink_url,
    duration:t.duration/1000,
  } : null), false,data.track_count);
}

async function sharedPage(p,env,signal) {
  if (p.platform==='vk' && (env.VK_PUBLIC_METADATA!=='approved' || p.accessKey))
    reject('Для этого плейлиста VK Музыки выбери сохранённую страницу HTML или вставь список песен.');
  const html=await get(p.url,signal,{},true);
  const data=parsePlaylistHtml(html,p.platform);
  if (!data.tracks.length) reject(NO_LIST);
  return output(data.title,data.tracks,data.partial);
}

// An operator may supply an explicitly public export from an approved partner
// integration. It is addressed only by the canonical URL of the submitted list.
async function resolve(input,env,signal) {
  let p=parsePlaylist(input);
  if (!p) reject('Нужна ссылка на плейлист поддерживаемой площадки.',400);
  if (p.platform==='spotify') reject('Для переноса своих плейлистов войди в Spotify в разделе «Перенос».');
  if (p.short) p=await expand(p,signal);
  if (env.PLAYLISTS && typeof env.PLAYLISTS.get==='function') {
    const record=await env.PLAYLISTS.get(p.url,'json');
    if (record?.public===true) return output(record.title,record.tracks,record.partial);
  }
  switch(p.platform) {
    case 'apple': return apple(p,env,signal);
    case 'youtube': return youtube(p,env,signal);
    case 'soundcloud': return soundcloud(p,env,signal);
    case 'vk':
    case 'yandex': return sharedPage(p,env,signal);
    default: reject(NO_LIST);
  }
}

export default {
  async fetch(request,env={}) {
    const origin=request.headers.get('origin');
    const headers={'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
    const reply=(status,message)=>Response.json({error:message},{status,headers});
    if (!allowed(origin,env.ALLOWED_ORIGIN)) return reply(403,'Этот адрес сайта не разрешён.');
    Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS',
      'Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'});
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
    if (request.method!=='POST') return reply(405,'Используй POST.');
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''))
      return reply(415,'Нужен JSON.');
    const ac=new AbortController();
    const timeout=setTimeout(()=>ac.abort(),TIMEOUT);
    const cancel=()=>ac.abort();
    request.signal?.addEventListener('abort',cancel,{once:true});
    try {
      const text=await bodyOf(request,8192);
      let body;
      try { body=JSON.parse(text); } catch { return reply(400,'Не удалось прочитать запрос.'); }
      const data=await resolve(body?.url,env,ac.signal);
      return Response.json(data,{headers});
    } catch (e) {
      if (e instanceof Problem) return reply(e.status,e.message);
      if (ac.signal.aborted) return reply(504,'Площадка не ответила вовремя.');
      return reply(502,'Площадка не вернула список. Попробуй импорт из файла.');
    } finally {
      clearTimeout(timeout);
      request.signal?.removeEventListener('abort',cancel);
    }
  },
};
