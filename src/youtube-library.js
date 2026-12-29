import { norm } from './text.js';
import { cleanTrack } from './playlist-model.js';
import { youtubeArtwork, youtubeLink } from './search-youtube.js';

const limit=24;

// Сначала полное название, исполнитель и фразы, затем отдельные слова.
// При одинаковом совпадении сохраняем порядок в медиатеке и плейлистах.
function rank(track, query, terms) {
  const title=norm(track.title), artist=norm(track.artist);
  if (title===query || artist===query) return 4;
  const text=(artist+' '+title).trim();
  if (text===query || title+' '+artist===query) return 4;
  if ((' '+text+' ').includes(' '+query+' ')) return 3;
  const words=text.split(' ');
  if (terms.every(term=>words.includes(term))) return 2;
  return terms.every(term=>words.some(word=>word.startsWith(term))) ? 1 : 0;
}

export function localYouTube(query, playlists=[], onlineTracks=[]) {
  if (typeof query!=='string' || query.length>160) return [];
  const q=norm(query);
  if (!q) return [];
  const terms=q.split(' '), seen=new Set(), groups=[[],[],[],[],[]];
  function add(row,saved) {
    const url=saved ? row?.page : row?.url;
    if (typeof url!=='string' || !url || (row.source && row.source!=='youtube')) return;
    if (saved && (row.source!=='youtube' || row.kind!=='embed' || row.download!==false)) return;
    const details=cleanTrack({title:row.title,artist:row.artist,duration:row.duration});
    if (!details) return;
    const score=rank(details,q,terms);
    if (!score) return;
    // Собираем карточку заново из проверенной ссылки. Не переносим произвольные
    // адреса, параметры приватного плейлиста и дополнительные поля хранилища.
    const track=youtubeLink(url);
    if (!track || seen.has(track.id)) return;
    if (saved && (track.id!==row.id || track.stream!==row.stream)) return;
    seen.add(track.id);
    if (groups[score].length===limit) return;
    if (typeof row.art==='string') track.art=youtubeArtwork(row.art,track.id.slice(8));
    groups[score].push({...track,...details});
  }
  if (Array.isArray(onlineTracks)) for (const row of onlineTracks) {
    add(row,true);
    if (groups[4].length===limit) return groups[4];
  }
  if (Array.isArray(playlists)) for (const list of playlists) {
    if (!Array.isArray(list?.tracks)) continue;
    for (const row of list.tracks) {
      add(row,false);
      if (groups[4].length===limit) return groups[4];
    }
  }
  return groups.reverse().flat().slice(0,limit);
}
