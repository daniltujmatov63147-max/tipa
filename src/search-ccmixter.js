import { genreMixes, mixIDs } from './ccmixter-genres.js';
import { ccMixterIndex } from './ccmixter-index.js';
import { localCatalog, catalogJSON } from './catalog-json.js';
import { norm } from './text.js';

// https://ccmixter.org/query-api
// Параметр tags=remix выбирает законченные композиции. К загрузке допускаем
// основной MP3 или полный микс FLAC с явной лицензией и download_url.
const label=v=>typeof v==='string' ? v.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,250) : '';
const user=/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const path=/^https:\/\/ccmixter\.org\/content\/([A-Za-z0-9_-][A-Za-z0-9_.-]{0,99})\/([A-Za-z0-9_()'!@,+.-]{1,250}\.(?:[mM][pP]3|[fF][lL][aA][cC]))$/;
const sample=/(?:^|[^\p{L}])(?:preview|excerpt|teaser|snippet|sample|stems?|превью|отрывок|фрагмент)(?:$|[^\p{L}])/iu;
const minDuration=30;

export function ccMixterQueryURL(query) {
  const url=new URL('https://ccmixter.org/api/query');
  url.search=new URLSearchParams({f:'json',search:label(query).slice(0,160),search_type:'all',tags:'remix',limit:'36'});
  return url;
}

function media(value) {
  if (typeof value!=='string' || value.length>400 || value.includes('..')) return null;
  const m=path.exec(value);
  return m && m[2].startsWith(m[1]+'_-_') && !sample.test(m[2].slice(m[1].length+3)) ? m : null;
}

export function ccMixterURL(value) {
  // При редиректе правила остаются прежними.
  return !!media(value);
}

function license(value) {
  if (typeof value!=='string') return;
  const m=value.match(/^https?:\/\/creativecommons\.org\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)\/?$/);
  if (!m) return;
  return {license:'CC '+m[1].toUpperCase()+' '+m[2],
    licenseUrl:'https://creativecommons.org/licenses/'+m[1]+'/'+m[2]+'/'};
}

export function validCCMixter(t) {
  const file=media(t?.stream), cc=license(t?.licenseUrl);
  const flac=!!file && /\.flac$/i.test(file[2]);
  const id=typeof t?.id==='string' && t.id.match(/^ccmixter:([1-9]\d{0,14})$/)?.[1];
  return !!id && !!file && !!cc && t.source==='ccmixter' && t.kind==='full' && t.download===true &&
    t.page==='https://ccmixter.org/files/'+file[1]+'/'+id && t.mime===(flac?'audio/flac':'audio/mpeg') &&
    t.license===cc.license && t.licenseUrl===cc.licenseUrl && t.filename==='ccmixter-'+id+(flac?'.flac':'.mp3') &&
    Number.isInteger(t.duration) && t.duration>=minDuration && t.duration<86400 &&
    !!label(t.artist) && !!label(t.title) && !sample.test(t.title);
}

function parse(row,terms) {
  const id=String(row?.upload_id || ''), name=row?.user_name;
  if (!/^[1-9]\d{0,14}$/.test(id) || typeof name!=='string' || !user.test(name)) return;
  const title=label(row.upload_name), artist=label(row.user_real_name) || name;
  const page='https://ccmixter.org/files/'+name+'/'+id;
  const cc=license(row.license_url), tags=label(row.upload_tags).split(',');
  if (!title || /\uFFFD/.test(title+artist) || sample.test(title) || row.file_page_url!==page || !cc || !tags.includes('remix') ||
      row.is_private || row.is_preview || row.download_allowed===false || !Array.isArray(row.files)) return;
  // API ищет ещё и по описанию, в нём нередко перечислены посторонние песни.
  const text=norm([title,artist,name,...tags].join(' '));
  if (terms.some(term=>!text.includes(term))) return;
  let lossless;
  for (const f of row.files) {
    const info=f?.file_format_info, stream=f?.download_url, m=media(stream);
    if (!m || m[1]!==name || m[2]!==f.file_name || String(f.file_upload)!==id ||
        String(f.file_is_remote)!=='0' || f.is_preview || f.download_allowed===false ||
        info?.['media-type']!=='audio' ||
        !(Number(f.file_rawsize)>0 && Number(f.file_rawsize)<=100*1024*1024)) continue;
    const codec=label(f.file_nicname).toLowerCase();
    const mp3=String(f.file_order)==='0' && codec==='mp3' && /\.mp3$/i.test(m[2]) && info.mime_type==='audio/mpeg';
    // Не выбираем дорожки инструментов и сэмплы из многодорожечных проектов.
    const flac=/^[01]$/.test(String(f.file_order)) && /\.flac$/i.test(m[2]) && /^audio\/(?:x-)?flac$/.test(info.mime_type) &&
      /^(?:(?:\d{2}(?:\.\d)?k )?flac(?: mix)?|lossless mix|(?:00 )?main mix)$/.test(codec);
    if (!mp3 && !flac) continue;
    const time=typeof info.ps==='string' && info.ps.match(/^(?:[0-9]{1,2}:[0-5][0-9]|[0-9]{1,3}):[0-5]\d$/);
    if (!time) continue;
    const duration=time[0].split(':').reduce((n,x)=>n*60+Number(x),0);
    const track={id:'ccmixter:'+id, source:'ccmixter', title, artist, duration, album:'', art:'',
      page, stream, ...cc, kind:'full', download:true, mime:mp3?'audio/mpeg':'audio/flac',
      filename:'ccmixter-'+id+(mp3?'.mp3':'.flac')};
    if (!validCCMixter(track)) continue;
    if (mp3) return track;
    lossless=track;
  }
  return lossless;
}

export function ccMixterRows(data,query='') {
  if (!Array.isArray(data)) throw Error('ccMixter');
  const terms=norm(label(query)).split(' ').filter(Boolean);
  const unique=new Map();
  for (const row of data.slice(0,36)) {
    const track=parse(row,terms);
    if (track && !unique.has(track.id)) unique.set(track.id,track);
  }
  return [...unique.values()].slice(0,16);
}

// Для статического сайта храним только карточки с каноническими адресами.
let ranked;
function mixTable() {
  if (ranked) return ranked;
  ranked=new Map();
  for (const [id,owner,artist,title,file,duration,licensePath,recommendationCount] of genreMixes) {
    const flac=/\.flac$/i.test(file);
    const track={id:'ccmixter:'+id, source:'ccmixter', title, artist, duration, album:'', art:'',
      page:'https://ccmixter.org/files/'+owner+'/'+id,
      stream:'https://ccmixter.org/content/'+owner+'/'+file,
      ...license('https://creativecommons.org/licenses/'+licensePath), recommendationCount,
      kind:'full', download:true, mime:flac?'audio/flac':'audio/mpeg', filename:'ccmixter-'+id+(flac?'.flac':'.mp3')};
    if (validCCMixter(track)) ranked.set(id,track);
  }
  return ranked;
}

export function genreCCMixter(id) {
  if (!Object.hasOwn(mixIDs,id)) return [];
  const table=mixTable();
  return mixIDs[id].flatMap(k=>table.has(k) ? [{...table.get(k)}] : []);
}

const aliases=new Map([
  ['рэп','hip hop'],['реп','hip hop'],['rap','hip hop'],['хип хоп','hip hop'],['hiphop','hip hop'],
  ['электроника','electronic'],['инструментальная','instrumental'],['джаз','jazz'],['рок','rock'],
  ['альтернатива','alternative'],['эмбиент','ambient'],['блюз','blues'],
]);

function fromIndex(query) {
  const q=aliases.get(norm(query)) || norm(query), terms=q.split(' ');
  const matches=[];
  for (const [id,owner,author,title,slug,duration,version,tags] of ccMixterIndex) {
    const artist=author || owner;
    const text=norm([artist,owner,title,tags].join(' '));
    if (terms.some(term=>!text.includes(term))) continue;
    const track={
      id:'ccmixter:'+id, source:'ccmixter', title, artist, duration, album:'', art:'',
      page:'https://ccmixter.org/files/'+owner+'/'+id,
      stream:'https://ccmixter.org/content/'+owner+'/'+owner+'_-_'+slug+'.mp3',
      ...license('https://creativecommons.org/licenses/by/'+version+'/'),
      kind:'full', download:true, mime:'audio/mpeg', filename:'ccmixter-'+id+'.mp3',
    };
    if (validCCMixter(track)) {
      const by=norm(artist), name=norm(title);
      const score=q===name || q===by+' '+name || q===name+' '+by ? 3 :
        q===by || q===norm(owner) ? 2 : name.includes(q) ? 1 : 0;
      matches.push({track,score});
    }
  }
  for (const t of mixTable().values()) {
    const by=norm(t.artist), name=norm(t.title), text=by+' '+name;
    if (terms.some(term=>!text.includes(term))) continue;
    const score=q===name || q===text || q===name+' '+by ? 3 : q===by ? 2 : name.includes(q) ? 1 : 0;
    matches.push({track:{...t},score});
  }
  const unique=new Map();
  for (const {track} of matches.sort((a,b)=>b.score-a.score || (b.track.recommendationCount||0)-(a.track.recommendationCount||0))) {
    if (!unique.has(track.id)) unique.set(track.id,track);
    if (unique.size===16) break;
  }
  return [...unique.values()];
}

export async function searchCCMixter(query,signal) {
  signal?.throwIfAborted();
  const q=label(query).slice(0,160);
  if (!norm(q)) return [];
  const browser=typeof window!=='undefined';
  const fallback=browser ? fromIndex(q) : [];
  if (browser && !localCatalog()) return fallback;
  try {
    const data=await catalogJSON('ccmixter',q,ccMixterQueryURL(q),signal);
    signal?.throwIfAborted();
    const live=ccMixterRows(data,q);
    // В выдаче API могут быть только совпадения по тегу. Сохраняем также
    // подходящие локальные карточки, которые сервер не вернул в первой порции.
    const ids=new Set(live.map(t=>t.id));
    return [...live,...fallback.filter(t=>!ids.has(t.id))];
  } catch (error) {
    if (signal?.aborted || !fallback.length) throw error;
    return fallback;
  }
}
