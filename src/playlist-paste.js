import { LIST_TEXT_LIMIT, PLAYLIST_LIMIT, parseTrackList, trackURL } from './playlist-input.js';

// В буфере обмена одна песня часто занимает несколько строк. Границы
// определяются номером или длительностью. Без них в авторежиме сохраняем
// обычный TXT, чтобы два названия не превратились в одну песню.
const duration = /^(\d{1,3}(?::[0-5]\d){1,2})$/;
const leading = /^(\d{1,3}(?::[0-5]\d){1,2})\s+/;
const trailing = /\s+[(\[]?(\d{1,3}(?::[0-5]\d){1,2})[)\]]?$/;

const pair = /\s[-–—|]\s|[–—;]/;
const header = /^(?:title|name|track|song|artist|artist name|album|duration|time|date added|название|трек|песня|исполнитель|артист|альбом|время|длительность|дата добавления)$/i;
const noise = /^(?:[•·⋅…#▶▷♥♡⋮♫♪]+|слушать(?: всё)?|перемешать|добавить (?:в (?:плейлист|медиатеку|очередь)|к себе)|скачать|поделиться|нравится|ещё|play(?: all)?|shuffle|like|share|add to (?:playlist|library|queue)|more options|explicit|more actions|показать ещё|похожие плейлисты|recommended songs|similar playlists)$/i;
const listName = /^(?:плейлист|playlist|публичный плейлист|public playlist)$/i;
const stats = /(?:^|[•·]\s*)\d[\d\s.,]{0,20}(?:трек(?:а|ов)?|пес(?:ня|ни|ен)|songs?|tracks?|views?|просмотр(?:а|ов)?|прослушивани[яйе])(?:$|[\s,•·])/i;
const date = /^(?:\d{1,2}[./]\d{1,2}[./]\d{2,4}|\d{4}-\d{2}-\d{2}|\d+\s+(?:\S+\s+)?(?:назад|ago)|today|yesterday|сегодня|вчера)$/i;
const isAddress = s => /^(?:[a-z][\w+.-]*:(?!\s)|www\.|[\\/])/i.test(s);
const field = s => s.replace(/\s+/g,' ').trim().slice(0,320);
const tooMany = () => { throw new RangeError('Слишком много строк. Раздели список на части до 5000 песен.'); };

function describe(raw) {
  let s=raw.trim(), number, time='', url='';
  const id=s.match(/^(?:#\s*)?(\d{1,4})(?:[.)]\s+|\t+|$)/);
  if (id) { number=Number(id[1]); s=s.slice(id[0].length).trim(); }
  const link=s.match(/(?:^|\s)(https?:\/\/\S+|spotify:track:\w+)$/i);
  if (link) { url=trackURL(link[1]); s=s.slice(0,link.index).trim(); }
  const end=s.match(duration)||s.match(trailing);
  const start=!end && s.match(leading);
  if (end) { time=end[1];s=s.slice(0,end.index).trim(); }
  if (start) { time=start[1];s=s.slice(start[0].length).trim(); }
  const seconds=time ? time.split(':').reduce((prev,v)=>prev*60+Number(v),0) : 0;
  // Сохраняем границу между названием и артистом, убираем разделители альбома.
  const cells=s.replace(/\s+[•·⋅]$/,'').split(/\t+|\s+[•·⋅]\s+/).map(field).filter(x=>x && !noise.test(x) && !isAddress(x));
  return {raw,number,url,leading:!!start,seconds:seconds>0 && seconds<86400 ? seconds : 0,cells};
}

function rowTrack(rows,platform,layout) {
  const values=rows.flatMap(r=>r.cells), url=rows.find(r=>r.url)?.url;
  const seconds=rows.find(r=>r.seconds)?.seconds;
  if (!values.length) {
    if (!url) return;
    return parseTrackList(url,platform).tracks[0];
  }
  // Значок E и дата добавления встречаются в скопированных строках Spotify.
  if (values.length>=3 && values[1]==='E') values.splice(1,1);
  while (values.length>2 && date.test(values.at(-1))) values.pop();
  let first=values[0], second=values[1], inline=false;
  if (!second) {
    const split=pair.exec(first);
    if (split) {
      second=first.slice(split.index+split[0].length).trim();
      first=first.slice(0,split.index).trim();
      inline=true;
    }
  } else {
    // Несколько исполнителей иногда копируются как отдельные ссылки.
    for (let i=2;i<values.length && (/[,，&]$/.test(second) || /^[,，&]/.test(values[i]));i++)
      second=field(second+(/^[,，]/.test(values[i])?'':' ')+values[i]);
  }
  const artistFirst=layout==='artist-title' || (layout==='auto' && (inline || platform==='soundcloud'));
  const [title,artist]=second && artistFirst ? [second,first] : [first,second || ''];
  if (!title || isAddress(title) || isAddress(artist)) return;
  return {title,artist,...(seconds && {duration:seconds}),...(url && {url})};
}

export function parsePastedList(text,platform='',layout='auto') {
  const standard=()=>parseTrackList(text,platform);
  if (typeof text!=='string' || text.length>LIST_TEXT_LIMIT ||
      new TextEncoder().encode(text).length>LIST_TEXT_LIMIT) return standard();
  const raw=text.trim().replace(/\r\n?/g,'\n');
  if (!raw || raw.includes('\0') || /^(?:[<{\[]|sep=[;,\t]|#(?:EXTM3U|EXTINF:|PLAYLIST:))/i.test(raw)) return standard();
  const first=raw.split('\n',1)[0];
  if (first.length>4096) return standard();
  if (/^#\t/.test(first) && first.split('\t').some(s=>/^(?:artist|артист|исполнитель|duration|длительность|время)$/i.test(s)))
    return parseTrackList('Index'+raw.slice(1),platform);
  // Приоритет у экспорта с заголовками, CSV в кавычках и обычного CSV.
  if (/^"/.test(first) || first.includes(';') ||
      (first.includes(',') && !first.includes('\t') && !pair.test(first) && !trailing.test(first) && !/\n\d{1,3}:[0-5]\d/.test(raw)) ||
      (first.includes('\t') && first.split('\t').filter(s=>header.test(s.trim())).length>=2 && !trailing.test(first))) return standard();
  const lines=[];
  for (const [line] of raw.matchAll(/[^\n]+/g)) {
    const value=line.replace(/[\u200b\u200e\u200f\ufeff]/g,'').trim();
    if (value.length>4096) throw new RangeError('Строка длиннее 4096 символов. Помести каждый трек на отдельную строку.');
    if (value) lines.push(value);
    if (lines.length>PLAYLIST_LIMIT*16) tooMany();
  }
  const rows=[], result={title:'',tracks:[]};
  let removed=false;
  for (let i=0;i<lines.length;i++) {
    const line=lines[i];
    if (!rows.length && listName.test(line) && stats.test(lines[i+2])) {
      result.title=field(lines[i+1]);removed=true;i+=2;continue;
    }
    const label=line.match(/^(?:плейлист|playlist)\s*:\s*(.+)$/i);
    if (label) { result.title=field(label[1]);removed=true;continue; }
    if (noise.test(line) || stats.test(line) || listName.test(line)) {
      removed=true;continue;
    }
    if (line.includes('\t') && line.split('\t').filter(s=>header.test(s.trim())).length>=2 && !trailing.test(line)) {
      removed=true;continue;
    }
    const row=describe(line);
    if (row.number==null && !row.seconds && !row.cells.length && !row.url) continue;
    rows.push(row);
  }
  if (!rows.length) return result;
  const timed=rows.some(r=>r.seconds);
  if (layout==='auto' && !removed && rows.every(r=>pair.test(r.raw) && r.cells.length===1 && !r.leading)) return standard();
  if (layout==='auto' && !platform && rows.every(r=>r.number==null && r.raw.includes('\t'))) return standard();
  const indexes=[];
  for (let i=0;i<rows.length;i++) if (rows[i].number!=null) indexes.push(i);
  // Отличаем номера строк от числовых названий. Два последовательных
  // номера задают границы, один номер допустим рядом с длительностью.
  const positions=new Set(indexes.map(i=>rows[i].number));
  const ranked=rows.some(r=>r.cells.length || r.url) && indexes.some(i=>positions.has(rows[i].number+1));
  for (const i of indexes) {
    const row=rows[i];
    if (row.cells.length || ranked && (positions.has(row.number-1) || positions.has(row.number+1)) ||
        timed && row.number===1 && i===0) continue;
    row.cells=[row.raw];row.number=undefined;
  }
  const tabbed=rows.some(r=>r.raw.includes('\t'));
  const hasPairs=rows.some(r=>pair.test(r.raw));
  if (ranked) {
    rows.splice(0,rows.findIndex(r=>r.number!=null));
  } else if (timed || tabbed || layout!=='auto') {
    let count=0;
    while (count<rows.length && header.test(rows[count].raw)) count++;
    if (count>=2 && rows.length-count>=2) rows.splice(0,count);
  }
  if (!ranked && layout==='auto') {
    // TXT без явных границ между записями оставляем по одной песне на строку.
    const simple=rows.every(r=>!r.seconds || r.cells.length===1 && !r.leading && !/[•·⋅]/.test(r.raw));
    const table=platform && tabbed && rows.every(r=>r.cells.length>=2);
    const alternating=platform && timed && rows.length>=4 && rows.every((r,i)=>!!r.seconds===!!(i%2));
    if (!timed && !table || simple && !alternating && !removed && !tabbed && !rows.some(r=>r.number!=null)) {
      if (!removed) return standard();
      const cleaned=parseTrackList(rows.map(r=>r.raw).join('\n'),platform);
      cleaned.title ||= result.title;
      return cleaned;
    }
  }
  const leadTime=timed && !ranked && rows[0]?.seconds && (rows[0].leading || !rows[0].cells.length) && !rows.at(-1)?.seconds;
  let group=[];
  function flush() {
    if (!group.length) return;
    const t=rowTrack(group,platform,layout);
    if (t) {
      if (result.tracks.length>=PLAYLIST_LIMIT) tooMany();
      result.tracks.push(t);
    } else result.partial=true;
    group=[];
  }
  for (const row of rows) {
    if (ranked && row.number!=null && group.length) flush();
    if (leadTime && row.seconds) flush();
    if (!ranked && group.length && pair.test(row.raw) && group.some(r=>pair.test(r.raw))) flush();
    group.push(row);
    if (row.seconds && !leadTime || !timed && !ranked &&
        (row.cells.length>=2 || pair.test(row.raw) || group.length>=2 || layout==='auto')) flush();
  }
  if (group.length && timed && !leadTime && !ranked && !hasPairs) result.partial=true;
  flush();
  return result;
}
