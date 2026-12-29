import { norm } from './text.js';
import { releases } from './vocal-index.js';

const covers=['','/cover.jpg','/cover.png','/front.jpg'];
const site='https://www.quoteunquoterecords.com/';
const label='Quote Unquote Records';
const aliases=new Map([
  ['Roar','роар'],
  ['Jeff Rosenstock','джефф розенсток'],
  ['Bomb The Music Industry!','btmi'],
]);
const fold=s=>norm(s.normalize('NFD').replace(/\p{M}/gu,'').replace(/['’ʼ]/g,''));
let index;

// В локальном индексе только ссылки из карточек лейбла. Номер пропущенного
// файла нельзя угадать или подставить из данных импортированного плейлиста.
function catalog() {
  if (index) return index;
  const ids=new Map(), urls=new Set();
  for (const [issue,artist,album,year,cover,tracks,legacy] of releases) {
    const base=site+'qur'+issue;
    for (const [number,title] of tracks) {
      const filename=number+'.mp3';
      const row={
        source:'quoteunquote',id:'quoteunquote:'+issue+':'+number,
        artist,title,album,year,art:cover?base+covers[cover]:'',page:base+'.htm',
        kind:'full',download:true,mime:'audio/mpeg',duration:0,filename,stream:base+'/'+filename,
        license:legacy?'CC BY-NC-SA 2.5':'CC BY-NC-SA 3.0 US',
        licenseUrl:'https://creativecommons.org/licenses/by-nc-sa/'+(legacy?'2.5/':'3.0/us/'),
      };
      const words=' '+fold([artist,title,album,aliases.get(artist),label].join(' '))+' ';
      ids.set(row.id,{row,words,by:fold(artist),name:fold(title)});
      urls.add(row.stream);
    }
  }
  return index={ids,urls};
}

async function search(query,signal) {
  signal?.throwIfAborted();
  if (typeof query!=='string' || query.length>160) return [];
  const q=fold(query);
  if (!q) return [];
  const terms=q.split(' ').map(s=>' '+s+(s.length<=2?' ':''));
  const results=[];
  for (const {row,words,by,name} of catalog().ids.values()) {
    if (!terms.every(term=>words.includes(term))) continue;
    const score = q===by+' '+name || q===name+' '+by ? 3 : name===q ? 2 : by===q ? 1 : 0;
    results.push({row,score});
  }
  return results.sort((a,b)=>b.score-a.score).slice(0,20).map(({row})=>({...row}));
}

function valid(t) {
  const expected=catalog().ids.get(t?.id)?.row;
  return !!expected && Object.keys(expected).every(key=>expected[key]===t[key]) &&
    t.platformDownloads===undefined && t.platformPlays===undefined;
}
function url(value,redirect=false,track) {
  if (typeof value!=='string') return false;
  const direct=redirect ? value.replace(/^https:\/\/quoteunquoterecords\.com\//,site) : value;
  return catalog().urls.has(direct) && (!track || valid(track) && track.stream===direct);
}

export const vocalSources={quoteunquote:{label,search,valid,url,
  entries:()=>[...catalog().ids.values()].map(({row})=>({...row}))}};
