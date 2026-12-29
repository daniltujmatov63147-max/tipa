import { norm } from './text.js';
import { genres, pieces } from './incompetech-catalog.js';

// Веб-сайт автора не возвращает заголовки CORS для pieces.json.
// Поэтому в приложение входит только компактная таблица метаданных CC BY 4.0.
// Обновление выполняется командой python3 scripts/update-incompetech.py.
const root='https://incompetech.com/music/royalty-free/';
const author='Kevin MacLeod';
const credit='https://creativecommons.org/licenses/by/4.0/';
const aliases={
  2:'африканская',3:'блюз',4:'классика классическая',5:'современная',6:'диско',
  7:'электронная электроника electronic',8:'фанк',9:'праздничная',10:'ужасы хоррор',
  11:'джаз',12:'латина латино',13:'модерн',14:'мюзикл',15:'полька',16:'поп',
  18:'регги рэгги',19:'рок',20:'немое кино',21:'ска',22:'саундтрек кино',
  23:'заставки',25:'этническая этно',26:'урбан',
};
const escapeFile=s=>encodeURIComponent(s).replace(/['()]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
let catalog;

function index() {
  if (catalog) return catalog;
  const byID=new Map(), urls=new Set();
  for (const [isrc,title,duration,genreID,filename=title+'.mp3'] of pieces) {
    const genre=genres[genreID];
    const label=norm(title);
    const stream=root+'mp3-royaltyfree/'+escapeFile(filename);
    const track={
      id:'incompetech:'+isrc,source:'incompetech',title,artist:author,duration,
      genre,album:'Incompetech · '+genre,art:'',page:root+'index.html?isrc='+isrc,
      kind:'full',download:true,stream,filename,mime:'audio/mpeg',
      license:'CC BY 4.0',licenseUrl:credit,
    };
    byID.set(track.id,{track,label,words:norm([title,filename.slice(0,-4),genre,aliases[genreID],isrc].join(' ')).split(' ')});
    urls.add(stream);
  }
  catalog={byID,urls};
  return catalog;
}

// Разрешены только полные адреса MP3, перечисленные в каталоге автором.
// Не принимаем соседние пути, сторонние домены и дополнительные параметры.
export function incompetechURL(url,redirect=false) {
  return typeof url==='string' && url.startsWith(root) && index().urls.has(url);
}

export function validIncompetech(t) {
  if (t?.source!=='incompetech' || typeof t.id!=='string') return false;
  const known=index().byID.get(t.id)?.track;
  return !!known && ['title','artist','duration','page','kind','download','stream','filename','mime','license','licenseUrl']
    .every(field=>t[field]===known[field]);
}

// Сопоставление с известным названием по полному совпадению.
export function incompetechByTitle(title) {
  for (const {track} of index().byID.values()) if (track.title===title) return {...track};
  return null;
}

const authorWords=new Set(norm('Kevin MacLeod Кевин Кэвин Маклауд Маклеод Incompetech').split(' '));
export async function searchIncompetech(query,signal) {
  signal?.throwIfAborted();
  if (typeof query!=='string' || query.length>160) return [];
  const input=norm(query);
  if (!input) return [];
  const tokens=input.split(' ').filter(token=>!authorWords.has(token));
  const title=tokens.join(' ');
  const hits=[];
  for (const row of index().byID.values()) {
    const exact=row.label===title || row.label===input;
    if (!exact && !tokens.every(token=>row.words.some(word=>word===token || token.length>2 && word.startsWith(token)))) continue;
    const score=exact ? 3 : title && row.label.startsWith(title) ? 2 : title && row.label.includes(title) ? 1 : 0;
    hits.push({score,track:row.track});
  }
  return hits.sort((a,b)=>b.score-a.score).slice(0,20).map(({track})=>({...track}));
}
