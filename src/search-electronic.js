import { theFatRat } from './electronic-index.js';
import { norm } from './text.js';

// Автор публикует отдельную кнопку MP3 рядом с обложкой релиза. Встроенный
// проигрыватель на странице содержит короткий фрагмент и здесь не используется.
// Право на личную загрузку не переносится на перепубликацию или продажу.
const source = 'thefatrat';
const label = 'TheFatRat';
const site = 'https://www.thefatrat.com/';
const files = 'https://static.wixstatic.com/';
const rows = new Map();
const urls = new Set();

function key(text) {
  return norm(text.replace(/['’]/g,''))
    .replace(/\bthe fat rat\b/g, source)
    .replace(/(^| )(?:зе |зэ )?ф[эе]т ?р[эе]т(?= |$)/gu, '$1'+source)
    .replace(/\b(?:featuring|feat|ft|with)\b/g,' ').replace(/\s+/g,' ').trim();
}

for (const [slug,title,guests,year,duration,file,cover] of theFatRat) {
  const artist = guests ? label + ' feat. ' + guests : label;
  const stream = files + 'mp3/' + file + '.mp3';
  const track = {
    id:source+':'+slug, source, title, artist, year, duration, album:'',
    page:site+'release/'+slug, stream, art:cover ? files+'media/'+cover : '',
    filename:artist+' - '+title+'.mp3', mime:'audio/mpeg', kind:'full', download:true,
    license:'Загрузка с сайта TheFatRat', licenseUrl:site+'terms-and-conditions',
  };
  rows.set(track.id,{track, title:key(title), words:' '+key(artist+' '+title)+' '});
  urls.add(stream);
}

function valid(t) {
  const expected=rows.get(t?.id)?.track;
  return !!expected && Object.keys(expected).every(k=>expected[k]===t[k])
    && t.platformDownloads===undefined && t.platformPlays===undefined;
}
function url(value,redirect,track) {
  return urls.has(value) && (!track || (valid(track) && value===track.stream));
}
async function search(query,signal) {
  signal?.throwIfAborted();
  if (typeof query!=='string' || query.length>160) return [];
  const q=key(query);
  if (!q) return [];
  const terms=q.split(' ').map(s=>' '+s+(s.length<3?' ':''));
  const matches=[];
  for (const {track,title,words} of rows.values()) {
    if (!terms.every(word=>words.includes(word))) continue;
    const exact=q===title || q===source+' '+title || q===title+' '+source;
    matches.push({track,exact});
  }
  return matches.sort((a,b)=>b.exact-a.exact).slice(0,20).map(({track})=>({...track}));
}

export const electronicSources = {
  [source]:{label,search,valid,url, entries:()=>[...rows.values()].map(({track})=>({...track}))},
};
