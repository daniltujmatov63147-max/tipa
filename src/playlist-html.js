// Загруженный HTML разбирается как текст. Здесь нет DOM, вызовов сети,
// обработки значений аудио или исполнения скриптов из сохранённой страницы.
import { parsePlaylist, trackURL } from './playlist-input.js';

const LIMIT = 2000;
const bases = { yandex:'https://music.yandex.ru/', vk:'https://vk.com/' };
const clean = s => typeof s === 'string' ? s.replace(/\s+/g,' ').trim().slice(0,320) : '';
const list = x => Array.isArray(x) ? x : x ? [x] : [];
const entities = {amp:'&',lt:'<',gt:'>',nbsp:' ',quot:'"',apos:"'",ndash:'–',mdash:'—',hellip:'…'};
function decode(text) {
  return text.replace(/&(#x[a-f0-9]{1,6}|#\d{1,7}|[a-z]{2,6});/gi,(raw,code)=>{
    if (code[0]!=='#') return entities[code.toLowerCase()] || raw;
    const n = code[1].toLowerCase()==='x' ? parseInt(code.slice(2),16) : Number(code.slice(1));
    return n>0 && n<=0x10ffff && !(n>=0xd800 && n<=0xdfff) ? String.fromCodePoint(n) : '';
  });
}
function timeOf(text) {
  const match=String(text || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (match) return (+match[1]||0)*3600+(+match[2]||0)*60+(+match[3]||0);
  return /^(?:\d{1,3}:){1,2}\d{2}$/.test(text) ? text.split(':').reduce((n,x)=>n*60+Number(x),0) : 0;
}
function makeTrack(title,artist,link,duration,platform) {
  const t={title:clean(title),artist:clean(artist)};
  if (!t.title) return null;
  try {
    const url=link && trackURL(new URL(link,bases[platform]).href);
    if (url) t.url=url;
  } catch { /* Отсутствие ссылки не мешает переносу названия. */ }
  const secs=timeOf(duration);
  if (secs>0 && secs<=86400) t.duration=secs;
  return t;
}

function readSchema(data,platform) {
  const roots=list(data).flatMap(x=>[x,...list(x?.['@graph'])]).slice(0,10000);
  const ids=new Map(roots.filter(x=>x?.['@id']).map(x=>[x['@id'],x]));
  const ref=x=>ids.get(x?.['@id']) || x;
  const type=(x,re)=>list(x?.['@type']).some(t=>typeof t==='string' && re.test(t));
  let best=null,budget=LIMIT*5;
  for (const root of roots) {
    if (budget<=0) break;
    const p=ref(root?.mainEntity) || root;
    if (!type(p,/(?:^|\/)(?:MusicPlaylist|ItemList)$/)) continue;
    const group=ref(p.track || p.tracks) || p;
    const entries=list(group.itemListElement || (group===p ? null : group));
    const tracks=[];
    for (const entry of entries.slice(0,LIMIT)) {
      if (--budget<0) break;
      const t=ref(entry?.item || entry);
      if (!t || (t['@type'] && !type(t,/(?:^|\/)(?:MusicRecording|MusicComposition|Song|ListItem)$/))) continue;
      const artists=list(t.byArtist || t.artist || t.author).slice(0,20).map(ref).map(x=>clean(x?.name || x)).filter(Boolean);
      if (!artists.length && !type(t,/MusicRecording|Song$/)) continue;
      const row=makeTrack(t.name || t.title, artists.join(', '), t.url || t['@id'],t.duration,platform);
      if (row) tracks.push(row);
    }
    const total=Number(p.numTracks || group.numberOfItems || entries.length);
    if (tracks.length>(best?.tracks.length || 0))
      best={title:clean(p.name),tracks,partial:tracks.length<entries.length || tracks.length<total};
  }
  return best;
}

function attributes(input) {
  const attrs=Object.create(null);
  for (const m of input.matchAll(/(?:^|\s)([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gi))
    attrs[m[1].toLowerCase()]=decode(m[2] ?? m[3] ?? m[4]);
  return attrs;
}

// Если список виртуализирован, сохранённый HTML может содержать только
// видимые строки. Такой результат всегда отмечаем как возможно неполный.
export function parsePlaylistHtml(text,platform='') {
  const empty={title:'',tracks:[],partial:true};
  if (typeof text!=='string' || text.length>8*1024*1024) return empty;
  const tags=/<(\/?)([a-z][\w:-]*)\b([^<>]{0,4096})>|<!--[\s\S]*?(?:-->|$)/gi;
  const close=/<\/(script|style|template|noscript)\s*>/gi;
  let m, last=0, capture, schema, title='', heading='', row={};
  const rows=[];
  const flush=()=>{
    if (row.title && rows.length<LIMIT) {
      const t=makeTrack(row.title,row.artist,row.url,row.time,platform);
      if (t) rows.push(t);
    }
    row={};
  };
  const consume=()=>{
    if (!capture) return;
    const {key,url}=capture;
    const value=clean(decode(capture.text));
    capture=null;
    if (!value) return;
    if (key==='title') {
      if (row.title) flush();
      row.title=value;
      row.url=url;
    } else if (key==='artist') {
      row.artist=clean(row.artist ? row.artist+', '+value : value);
    } else if (key==='time') row.time=value;
    else if (key==='heading') heading ||= value;
    else if (key==='page') title ||= value;
  };
  while ((m=tags.exec(text))) {
    if (capture && capture.text.length<640) capture.text+=text.slice(last,Math.min(m.index,last+640));
    last=tags.lastIndex;
    if (!m[2]) continue;
    const tag=m[2].toLowerCase();
    if (m[1]) {
      if (capture?.tag===tag && --capture.depth===0) consume();
      continue;
    }
    const attrs=attributes(m[3]);
    if (['script','style','template','noscript'].includes(tag)) {
      close.lastIndex=last;
      let end;
      while ((end=close.exec(text)) && end[1].toLowerCase()!==tag) {}
      if (!end) break;
      if (tag==='script' && attrs.type?.toLowerCase()==='application/ld+json' && end.index-last<=4*1024*1024) {
        try {
          const candidate=readSchema(JSON.parse(text.slice(last,end.index)),platform);
          if (candidate && candidate.tracks.length>(schema?.tracks.length || 0)) schema=candidate;
        } catch { /* Один некорректный блок не мешает прочитать остальные. */ }
      }
      last=tags.lastIndex=close.lastIndex;
      continue;
    }
    if (tag==='meta' && attrs.property==='og:title') title=clean(attrs.content);
    if (!platform && ((tag==='meta' && attrs.property==='og:url') || (tag==='link' && attrs.rel==='canonical')))
      platform=parsePlaylist(attrs.content || attrs.href)?.platform || '';
    const cls=attrs.class || '';
    if (!platform && /(?:^|\s)audio_row(?:$|\s|__)/i.test(cls)) platform='vk';
    if (!platform && (/(?:^|\s)d-track(?:$|\s|__)/i.test(cls) || /^\/album\/\d+\/track\/\d+/.test(attrs.href))) platform='yandex';
    if (/(?:^|\s)(?:audio_row|d-track|Track_root__[\w-]+|PlaylistTrack_root__[\w-]+)(?:$|\s)/i.test(cls)) {
      consume(); flush();
    }
    if (capture) {
      if (capture.tag===tag) capture.depth++;
      if (capture.key==='title' && !capture.url && attrs.href) capture.url=attrs.href;
      continue;
    }
    let key;
    const href=attrs.href || '';
    if (tag==='h1') key='heading';
    else if (tag==='title') key='page';
    else if (/audio_row__title(?:_inner)?\b|d-track__title\b|Meta_(?:albumTitle|title)__|Track_(?:trackTitle|title)__/i.test(cls) ||
       (platform==='yandex' && tag==='a' && /\/track\/\d+(?:[?#/]|$)/.test(href))) key='title';
    else if (/audio_row__performers?\b|d-track__artists?\b|Meta_(?:albumArtist|artists?)__|Track_artists?__/i.test(cls) ||
      (platform==='yandex' && row.title && tag==='a' && /\/artist\/\d+(?:[?#/]|$)/.test(href))) key='artist';
    else if (/audio_row__duration\b|d-track__duration\b|Track_duration__/i.test(cls)) key='time';
    if (key) capture={tag,key,text:'',url:href,depth:1};
  }
  consume(); flush();
  const name=heading || title;
  if (schema && (!schema.partial || schema.tracks.length>=rows.length)) return {...schema,title:schema.title || name};
  return {title:name,tracks:rows,partial:true};
}
