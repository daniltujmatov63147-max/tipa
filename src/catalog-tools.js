import { norm, mainArtist, plural } from './text.js';

const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
export const byName = (a,b) => collator.compare(a.title, b.title);
export const artistId = t => norm(mainArtist(t.artist));
export const sameArtist = (a,b) => !!artistId(a) && artistId(a) === artistId(b);
export const countText = n => plural(n, 'прослушивание', 'прослушивания', 'прослушиваний');
export const playsOf = (t, stats = {}) => t.source ? stats[t.id]?.plays || 0 : t.plays || 0;
const lastOf = (t, stats) => t.source ? stats[t.id]?.lastPlayed || 0 : t.lastPlayed || 0;
const number = (v, fallback) => Number.isFinite(v) ? v : fallback;
const year = t => number(t.born && t.year ? Math.min(t.born, t.year) : t.born || t.year, 0);
export const sortLabels = {
  rank: 'По совпадению', added: 'Сначала новые', popular: 'По популярности', plays: 'Чаще слушаю',
  recent: 'Недавно слушал', liked: 'Сначала любимые', title:'По названию', artist:'По артисту',
  duration: 'Сначала короткие', long: 'Сначала длинные', year: 'По году выпуска',
};
export function sortTracks(items, order, stats = {}) {
  const keys = {
    added: (a,b) => (b.added || 0) - (a.added || 0),
    popular: (a,b) => number(b.platformPlays,-1) - number(a.platformPlays,-1),
    plays: (a,b) => playsOf(b,stats) - playsOf(a,stats) || lastOf(b,stats) - lastOf(a,stats),
    recent: (a,b) => lastOf(b,stats) - lastOf(a,stats),
    liked: (a,b) => Number(!!b.liked) - Number(!!a.liked),
    title: byName,
    artist: (a,b) => collator.compare(a.artist || '\uffff', b.artist || '\uffff') || byName(a,b),
    duration: (a,b) => (a.duration || Infinity) - (b.duration || Infinity),
    long: (a,b) => (b.duration || 0) - (a.duration || 0),
    year: (a,b) => year(b) - year(a),
  };
  return Object.hasOwn(keys, order) ? [...items].sort(keys[order]) : items;
}

// Для своей медиатеки: песня из списка и её файл это одно и то же, даже если в названии есть «Remastered».
export const plainTitle = s => s.replace(/\s*[(\[][^)\]]*(?:feat\.?|ft\.?|remaster|official|lyrics|audio|video|клип|текст песни)[^)\]]*[)\]]/gi,' ')
  .replace(/\s+(?:feat\.|ft\.)\s+.+$/i,'').replace(/\s+[-–—]\s+(?:\d{4}\s*)?(?:remaster|official|lyrics|audio|video).*$/i,'')
  .replace(/\s+/g,' ').trim();

// Концертную версию, ремикс и оригинал не объявляем одной записью.
// Удаляем только целые служебные пометки. «Live Video», «Remix» и
// «Remastered» относятся к версии и должны остаться в названии.
const annotation = /^(?:(?:official\s+)?(?:(?:music|lyrics?|audio)\s+)?(?:video|audio|lyrics?)|официальн(?:ый|ое)\s+(?:клип|видео|аудио)|официальная премьера (?:трека|песни|клипа)|текст песни|клип)(?:\s+(?:hd|4k))?$/i;
const version = /(?:^|[^\p{L}\d])(?:live|remix|cover|acoustic|remaster(?:ed)?|radio edit|instrumental|slowed|sped[ -]up|reverb|кавер|ремикс|концерт|инструментал|акустика|акустическая|ускоренная|замедленная|лайв)(?=$|[^\p{L}\d])/iu;
const topic = /\s*[-–—]\s*Topic$/i;
function clean(s) {
  const title=s.replace(/\s*[(\[]([^()\[\]]+)[)\]]/g,(all,inside)=>annotation.test(inside.trim())?' ':all)
    .replace(/\s+[-–—|]\s+([^–—|()-]+)$/,(all,end)=>annotation.test(end.trim())?'':all)
    .replace(/\s+(?:official (?:music |lyric )?(?:video|audio|lyrics?)|официальн(?:ый|ое) (?:клип|видео|аудио)|официальная премьера (?:трека|песни|клипа))(?:\s+(?:hd|4k))?$/i,'')
    .replace(/\s+/g,' ').trim();
  return title || s.trim();
}

// Слитный дефис часто входит в имя («Би-2») или одно слово. Сначала
// проверяем известное имя целиком. Без подтверждения берём только явный
// переход к многословному заголовку с заглавной буквы.
function compactPair(title,artist,infer) {
  if (!title.includes('-')) return;
  const chunks=title.split('-');
  const n=artist.split('-').length;
  if (artist && chunks.length>n && norm(chunks.slice(0,n).join('-'))===norm(artist)) {
    const right=chunks.slice(n).join('-').trim();
    if (right && !version.test(right.split(/\s+[(\[]/)[0])) return [title,artist,right];
    return;
  }
  if (!infer || chunks.length!==2) return;
  const [left,right]=chunks.map(s=>s.trim());
  if (!/^[\p{L}\d][\p{L}\d .'’_]{2,}$/u.test(left) || /^(санкт|нью|сан|лос|рок|хип|поп)$/iu.test(left)) return;
  if (/^[«“"]?\p{Lu}[\p{L}\d]*\s+[\p{L}\d]/u.test(right)) return [title,left,right];
}

// Для поиска используются только поля песни. Ссылка, плеер и ключи
// исходной площадки в другие каталоги не передаются.
export function fileTarget(t) {
  let title=clean(t.title || ''), artist=(t.artist || '').replace(topic,'').trim();
  const video=t.source==='youtube' || /^https:\/\/(?:(?:www|music|m)\.)?(?:youtube\.com|youtu\.be)\//i.test(t.url || '');
  const fromTopic=topic.test(t.channel || '') || topic.test(t.artist || '');
  const infer=!fromTopic && (video || (!artist && !t.url && !t.source));
  const parts=title.match(/^(.+?)(?:\s+[-|]\s+|\s*[–—]\s*)(.+)$/) || compactPair(title,artist,infer);
  if (parts) {
    const [,left,right]=parts;
    // «Песня — Live» описывает версию, даже когда имя канала не совпадает с артистом.
    if (norm(left)===norm(artist) && artist) title=right;
    else if (video && artist && norm(right)===norm(artist)) title=left;
    else if (infer && !version.test(right.split(/\s+[-–—|]\s+/)[0].split(/\s+[(\[]/)[0])) {
      artist=left;
      title=right;
    }
  }
  return {artist:artist.trim(),title:clean(title),duration:t.duration || 0};
}

const latin = 'a b v g d e zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya'.split(' ');
export function translit(q) {
  return norm(q).replace(/[а-я]/g, c => latin[c.charCodeAt(0)-1072].replace('_',''));
}
export function otherQueries(input, title = '') {
  const raw = input.trim(), split = raw.split(/\s+[—–-]\s+/);
  const simpler = clean(title || split.slice(1).join(' ') || raw);
  const options = [clean(raw), title, simpler, translit(simpler), translit(raw)];
  const seen = new Set([norm(raw)]), out = [];
  for (const q of options) {
    const key = norm(q);
    if (!key || seen.has(key) || key.length < 2 || q.length > 160) continue;
    seen.add(key);
    out.push(q);
  }
  return out.slice(0, 3);
}
export function matchQuality(t, wanted) {
  if (!wanted) return 0;
  let points = 0;
  const eq = (a,b) => !!norm(a) && (norm(a) === norm(b) || !!translit(a) && translit(a) === translit(b));
  if (eq(t.title,wanted.title)) points += 6;
  else if (eq(clean(t.title),clean(wanted.title))) points += 4;
  if (eq(mainArtist(t.artist),mainArtist(wanted.artist))) points += 3;
  if (t.duration && wanted.duration) {
    const d = Math.abs(t.duration-wanted.duration);
    points += d <= 3 ? 1 : d > 30 ? -2 : 0;
  }
  return points;
}

// Название и исполнитель сравниваются раздельно. Если приглашённые
// артисты указаны с обеих сторон, они тоже должны совпасть.
const guest=/^(?:feat(?:uring)?|ft|при\s+участии|при\s+уч)\.?\s+(.+)$/iu;
const guestTail=/^(.+?)\s+(?:feat(?:uring)?|ft|при\s+участии|при\s+уч)\.?\s+(.+)$/iu;
const joint=/\s+(?:&|x|×|\+|\/)\s+/iu;
const artistList=/\s*;\s*|,(?!\s*the\b)\s*/iu;

export function recordingParts(t) {
  const target=fileTarget(t);
  const guests=[];
  function unpack(s) {
    const text=s.replace(/\s*[(\[]([^()\[\]]+)[)\]]/g,(all,inside)=>{
      const m=guest.exec(inside.trim());
      if (!m || version.test(m[1])) return all;
      guests.push(m[1]);
      return ' ';
    }).trim();
    const m=guestTail.exec(text);
    if (!m || version.test(m[2])) return text;
    guests.push(m[2]);
    return m[1];
  }
  const artist=unpack(target.artist), title=unpack(target.title);
  const [lead,...others]=artist.split(artistList).flatMap(name=>name.split(joint));
  const names=[...others,...guests.flatMap(s=>s.split(artistList).flatMap(name=>name.split(joint)))];
  return {artist:lead.trim(),title,guests:names.map(norm).filter(Boolean),joint:joint.test(artist)};
}

// Снимаем диакритику только с латинских букв, сохраняя различие «й» и «и».
// Сравниваем целые слова, без нечёткого поиска по частям имени или названия.
function fold(value) {
  return norm((value || '').normalize('NFC').replace(/\p{Script=Latin}/gu,
    c=>c.normalize('NFD').replace(/\p{M}/gu,'')).replace(/['’ʼ]/g,''));
}
const aliases=new Map([['киш','король и шут'],['korol i shut','король и шут'],
  ['the fat rat','thefatrat'],['зе фэт рэт','thefatrat'],['зэ фэт рэт','thefatrat'],
  ['dj groove','dj грув'],['диджей грув','dj грув'],['девятый район','9 район'],
  ['9 й район','9 район'],['роар','roar']]);
export function spellings(text,artist=false) {
  const raw=fold(text), key=artist && aliases.get(raw) || raw;
  const forms=new Set([key]);
  if (/[а-я]/.test(key)) {
    const ru=text.toLowerCase();
    forms.add(translit(key));
    forms.add(translit(key.replace(/х/g,'h').replace(/й/g,'i').replace(/щ/g,'sch')));
    forms.add(translit(key.replace(/й/g,'i')));
    forms.add(translit(key.replace(/х/g,'h')));
    forms.add(translit(key.replace(/й/g,'j').replace(/я/g,'ja').replace(/ю/g,'ju')));
    if (ru.includes('ё')) forms.add(translit(fold(ru.replace(/ё/g,'yo'))));
  }
  return [...forms].filter(Boolean);
}
function equalText(a,b,artist=false) {
  const x=spellings(a,artist), y=spellings(b,artist);
  if (!x.length || !y.length) return false;
  if (x[0]===y[0]) return true;
  // Например, «угол» и «уголь» не совпадают лишь из-за общего translit.
  if (/[а-я]/.test(x[0]) && /[а-я]/.test(y[0])) return false;
  return x.some(k=>y.includes(k));
}

export function sameRecording(a,b) {
  if (a.duration && b.duration && Math.abs(a.duration-b.duration)>Math.max(4,b.duration*.03)) return false;
  const x=recordingParts(a), y=recordingParts(b);
  if (!equalText(x.artist,y.artist,true) || !equalText(x.title,y.title)) return false;
  if (!x.guests.length || !y.guests.length) return !x.joint && !y.joint && ![...x.guests,...y.guests].some(n=>version.test(n));
  if (x.guests.length!==y.guests.length) return false;
  const remaining=[...y.guests];
  for (const n of x.guests) {
    const pos=remaining.findIndex(m=>equalText(n,m,true));
    if (pos<0) return false;
    remaining.splice(pos,1);
  }
  return true;
}

export function wantedFromQuery(items, query) {
  const q = norm(query);
  if (!q) return null;
  return items.find(t => t.artist && [t.artist+' '+t.title, t.title+' '+t.artist].some(s => norm(s) === q)) || null;
}

// Собственная офлайн-копия может уже быть среди импортированных файлов.
export function localMatches(items, query, wanted) {
  const tokens = norm(query).split(' ').filter(Boolean);
  if (!tokens.length) return [];
  return items.filter(t => {
    if (t.source) return false;
    if (wanted) return sameRecording(t,wanted);
    const hay = norm([t.artist,t.title].join(' '));
    return tokens.every(word => hay.includes(word));
  }).slice(0,5);
}

export function artistGroups(items, query = '') {
  const groups = new Map(), seen = new Set();
  for (const t of items) {
    const id = artistId(t);
    if (!id || ['wikimedia commons','various artists','national jukebox'].includes(id) || seen.has(t.id)) continue;
    seen.add(t.id);
    let g = groups.get(id);
    if (!g) {
      g = { id, name:mainArtist(t.artist), tracks:[], albums:new Set(), plays:0, cover:null, portrait:'', art:'' };
      groups.set(id,g);
    }
    g.tracks.push(t);
    if (t.album) g.albums.add(t.album);
    if (t.cover && !t.source && !g.cover) g.cover = t;
    if (!g.art && t.art && t.source !== 'apple') g.art=t.art;
    if (t.portrait && !g.portrait) g.portrait=t.portrait;
    if (!t.source) g.plays += t.plays || 0;
  }
  const q = norm(query);
  return [...groups.values()].sort((a,b) => Number(b.id===q)-Number(a.id===q) || b.tracks.length-a.tracks.length || collator.compare(a.name,b.name));
}

export function artwork(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
    if (['blocsonic.com','enoughrecords.scene.org','www.zenapolae.com'].includes(u.hostname) &&
        /\.(?:png|webp|jpe?g)$/i.test(u.pathname)) return u.href;
    if (!u.search && !u.hash && (
        u.hostname==='static.wixstatic.com' && /^\/media\/[a-f0-9]{6}_[a-f0-9]{32}(?:~mv2)?\.(?:jpg|png)$/.test(u.pathname) ||
        u.hostname==='www.quoteunquoterecords.com' && /^\/qur\d{3}\/(?:cover\.(?:jpg|png)|front\.jpg)$/.test(u.pathname)
    )) return u.href;
    if (u.hostname==='i.ytimg.com' && /^\/vi(?:_webp)?\/[\w-]{11}\/[\w-]+\.(?:jpg|webp)$/.test(u.pathname)) return u.href;
    return /(^|\.)(mzstatic\.com|audius\.co|audius\.org|audius\.music|audius\.network|audius\.io|archive\.org|loc\.gov|jamendo\.com|wikimedia\.org|openverse\.org|dzcdn\.net|audiuscdn\.com)$/i.test(u.hostname) ? u.href : '';
  } catch { return ''; }
}
export function yearNumber(date) {
  const raw = String(date || '').match(/(?:^|\D)((?:18|19|20)\d{2})(?:\D|$)/);
  return raw ? Number(raw[1]) : 0;
}
