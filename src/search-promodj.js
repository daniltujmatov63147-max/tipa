import { promoTracks } from './promodj-index.js';
import { norm } from './text.js';
import { translit } from './catalog-tools.js';

const source='promodj';
const index=new Map();
const urls=new Set();
const fold=s=>norm(s).replace(/\bdj\s*groove\b/g,'dj грув')
  .replace(/(?:^| )диджей грув(?= |$)/g,' dj грув').trim();

for (const [id,artist,title,platformPlays,platformDownloads,duration,page,stream] of promoTracks) {
  const owner=page.split('/')[3];
  if (!['djgroove','djsmash'].includes(owner) || !page.startsWith('https://promodj.com/'+owner+'/tracks/'+id+'/') ||
      !stream.startsWith('https://promodj.com/download/'+id+'/') || !stream.endsWith('.mp3') ||
      duration<90 || platformPlays<10000 || platformDownloads<1000) continue;
  const track=Object.freeze({id:source+':'+id,source,artist,title,album:'',duration,page,stream,art:'',
    platformPlays,platformDownloads,kind:'full',download:true,filename:artist+' - '+title+'.mp3',
    mime:'audio/mpeg',license:'Скачивание со страницы артиста на PromoDJ'});
  const key=fold(artist+' '+title);
  index.set(track.id,{track,key,title:fold(title),words:' '+key+' '+translit(key)+' '});
  urls.add(stream);
}

function valid(t) {
  const track=index.get(t?.id)?.track;
  return !!track && Object.keys(track).every(k=>track[k]===t[k]) && !t.licenseUrl;
}

function url(value,redirect,track) {
  // Строго адрес кнопки Download той же композиции. Плеер и исходники не используются.
  return urls.has(value) && (!track || valid(track) && track.stream===value);
}

async function search(query,signal) {
  signal?.throwIfAborted();
  if (typeof query!=='string' || query.length>160) return [];
  const q=fold(query);
  if (!q) return [];
  const terms=q.split(' ').map(s=>' '+s+(s.length<=2?' ':''));
  const results=[];
  for (const {track,title,key,words} of index.values()) {
    if (!terms.every(s=>words.includes(s))) continue;
    results.push({track,exact:q===title || q===key});
  }
  return results.sort((a,b)=>b.exact-a.exact || b.track.platformPlays-a.track.platformPlays)
    .map(({track})=>({...track}));
}

export const promoSources={promodj:{label:'PromoDJ · Грув и Smash',valid,url,search,
  entries:()=>[...index.values()].map(({track})=>({...track}))}};
