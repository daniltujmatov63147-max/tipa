// Каталог самого автора и схема его публичных ссылок на оригиналы.
// https://github.com/clickysteve/amfas-music-library
import { norm } from './text.js';

const endpoint='https://amfas-tracks.allmyfas.workers.dev';
const home='https://musiclibrary.allmyfriendsaresynths.com/';
const artist='Stephen McLeod aka allmyfriendsaresynths';
const album='AMFAS Music Library';
const license='CC BY-NC-SA 4.0';
const licenseUrl='https://creativecommons.org/licenses/by-nc-sa/4.0/';
const formats={mp3:'audio/mpeg',wav:'audio/wav'};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
// Открытые адреса из поля AUDIO в каталоге автора. Произвольные параметры,
// каталоги, протоколы, фрагменты и закодированные разделители не принимаем.
const share=/^https:\/\/www\.dropbox\.com(\/scl\/fi\/[a-z0-9]{21}\/[\w-][\w.-]{0,149}\.(?:wav|mp3)\?rlkey=[a-z0-9]{25}(?:&e=1)?)&dl=0$/i;
const direct=/^https:\/\/dl\.dropboxusercontent\.com\/scl\/fi\/([a-z0-9]{21})\/([\w-][\w.-]{0,149}\.(wav|mp3))\?rlkey=[a-z0-9]{25}(?:&e=1)?$/i;
const preview=/(?:^|[\s_().\/-])(?:snippet|preview|teaser|excerpt|превью|отрывок|фрагмент)(?:[\s_().\/-]|$)/iu;
let cache;

function media(value) {
  if (typeof value!=='string' || value.includes('..') || preview.test(value)) return null;
  return direct.exec(value);
}

export function amfasURL(value,redirect=false) {
  if (media(value)) return true;
  // URL ответа CDN бывает временным. Его нельзя подставить в карточку.
  return redirect && typeof value==='string' && !value.includes('..') &&
    /^https:\/\/(?:[a-z0-9-]+\.)?dl\.dropboxusercontent\.com\/cd\/0\/get\/[\w-]{12,2048}(?:\/[\w-]+)*\/?$/.test(value);
}

const clean=s=>typeof s==='string' ? s.replace(/[\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,200) : '';
function page(id,title) {
  const slug=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);
  return home+'#amfas-'+id.slice(0,8)+'-'+slug;
}

export function validAmfas(t) {
  const parts=typeof t?.id==='string' ? t.id.split(':') : [];
  const link=media(t?.stream);
  return !!link && parts.length===3 && parts[0]==='amfas' && uuid.test(parts[1]) && parts[2]===link[1] &&
    t.source==='amfas' && t.kind==='full' && t.download===true && t.artist===artist && t.album===album &&
    t.license===license && t.licenseUrl===licenseUrl && !!t.title && t.title===clean(t.title) && !preview.test(t.title) &&
    t.page===page(parts[1],t.title) && t.filename===link[2] && t.mime===formats[link[3].toLowerCase()];
}

const tags={
  electronic:'электроника электро электронная',ambient:'эмбиент амбиент',instrumental:'инструментал инструментальная',
  lofi:'lo fi лоу фай лофай лоуфай', 'hip-hop':'хип хоп хипхоп рэп реп rap',dancey:'танцевальная',
  chilled:'спокойная чилл',jungle:'джангл',breakbeat:'брейкбит',dark:'тёмная мрачная',dreamy:'мечтательная',
  bassy:'бас',spacey:'космическая',upbeat:'бодрая',psychedelic:'психоделика',
};

function index(rows) {
  const tracks=[];
  for (const row of rows) {
    if (typeof row?.id!=='string' || !uuid.test(row.id) || typeof row.audio!=='string' ||
        row.downloadable===false || row.is_private || row.is_preview || row.is_deleted) continue;
    const link=share.exec(row.audio);
    if (!link) continue;
    const stream='https://dl.dropboxusercontent.com'+link[1];
    const file=media(stream);
    const title=clean(row.finalName) || clean(row.title);
    if (!file || !title || preview.test(title)) continue;
    const track={
      source:'amfas', id:'amfas:'+row.id+':'+file[1], title, artist, album, art:'',
      page:page(row.id,title), stream, kind:'full', download:true, duration:0,
      filename:file[2], mime:formats[file[3].toLowerCase()], license, licenseUrl,
    };
    const feel=Array.isArray(row.feel) ? row.feel.map(clean) : [];
    const words=norm([title,clean(row.title),artist,album,'all my friends are synths',
      ...feel,...feel.map(tag=>Object.hasOwn(tags,tag) ? tags[tag] : '')].join(' '));
    tracks.push({words,track});
  }
  return tracks;
}

// На сервер уходит один запрос общего списка, слова поиска остаются на устройстве.
export async function searchAmfas(query,signal) {
  signal?.throwIfAborted();
  const term=norm(clean(query));
  if (!term) return [];
  if (!cache || Date.now()-cache.at>=15*60*1000) {
    const response=await fetch(endpoint,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',headers:{Accept:'application/json'}});
    if (!response.ok || Number(response.headers?.get('content-length'))>2*1024*1024) throw Error('AMFAS');
    const data=await response.json();
    signal?.throwIfAborted();
    if (data?.error || !Array.isArray(data?.tracks)) throw Error('AMFAS');
    const entries=index(data.tracks);
    if (data.tracks.some(row=>row?.audio) && !entries.length) throw Error('AMFAS');
    cache={at:Date.now(),entries};
  }
  const tokens=term.split(' '), seen=new Set(), hits=[];
  const ranked=cache.entries.filter(({words})=>tokens.every(token=>(' '+words).includes(' '+token)))
    .sort((a,b)=>Number(norm(b.track.title)===term)-Number(norm(a.track.title)===term));
  for (const {track} of ranked) {
    if (seen.has(track.stream) || seen.has(track.id)) continue;
    seen.add(track.stream);
    seen.add(track.id);
    hits.push({...track});
    if (hits.length===20) break;
  }
  return hits;
}
