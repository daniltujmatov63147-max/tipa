import { genres, loadGenre, popularJamendo } from './genre.js';
import { genreCCMixter } from './search-ccmixter.js';
import { incompetechByTitle } from './search-incompetech.js';
import { openAlbums } from './search-openalbums.js';
import { featuredSources } from './search-featured.js';
import { validTrack, downloadable } from './search-core.js';
import { listeners } from './genre-listeners.js';
import { popularIncompetech } from './genre-incompetech.js';
import { norm } from './text.js';

const recordingKey=t=>norm(t.artist)+'\n'+norm(t.title);
const audience=new Map(listeners.map(([artist,title,count])=>[recordingKey({artist,title}),count]));
const builtIn=new Map();

function uniqueFiles(rows) {
  const songs=new Set(), files=new Set(), selected=[];
  for (const t of rows) {
    if (!validTrack(t) || !downloadable(t) || !t.licenseUrl || !t.stream) continue;
    const key=recordingKey(t);
    if (songs.has(key) || files.has(t.stream)) continue;
    songs.add(key);
    files.add(t.stream);
    selected.push(t);
  }
  return selected;
}

// У популярных песен сохраняем порядок внутри каждого артиста и
// чередуем артистов, чтобы первые строки не занимал один и тот же альбом.
function byArtist(tracks) {
  const groups=new Map();
  for (const t of tracks.sort((a,b)=>b.listeners-a.listeners)) {
    if (!groups.has(t.artist)) groups.set(t.artist,[]);
    groups.get(t.artist).push(t);
  }
  const out=[];
  for (let i=0;out.length<tracks.length;i++)
    for (const rows of groups.values()) if (rows[i]) out.push(rows[i]);
  return out;
}

// Сравниваем только однотипные показатели в пределах каждого каталога.
// Популярность целого релиза ничего не говорит об отдельной песне.
function catalog(g) {
  if (builtIn.has(g.id)) return builtIn.get(g.id);
  const known=openAlbums.genre(g.id,undefined,Infinity).map(t=>({...t,listeners:audience.get(recordingKey(t))}));
  for (const [genre,title,count] of popularIncompetech) {
    if (genre!==g.id) continue;
    const track=incompetechByTitle(title);
    if (track) known.push({...track,listeners:count});
  }
  const popular=byArtist(known.filter(t=>t.listeners>=50000));
  // Только тройка лидеров жанра по рекомендациям из рейтинга ccMixter
  // и треки из опубликованной десятки Zenapolæ. Нижние границы обязательны.
  const leaders=genreCCMixter(g.id).filter(t=>t.recommendationCount>=30).slice(0,3);
  const top=featuredSources.zenapolae.genre(g.id).filter(t=>t.platformDownloads>=2000);
  const list=uniqueFiles([...popular,...leaders,...top]).map(t=>({...t,genre:g.label}));
  const index=new Map(list.map(t=>[t.id,t]));
  builtIn.set(g.id,index);
  return index;
}

export function genreSeed(genre) {
  const g=genres.find(x=>x.id===genre?.id);
  return g ? Array.from(catalog(g).values(),t=>({...t})) : [];
}

// Сохранённые в старых версиях подборки могли содержать виджеты, локальные
// песни с тем же тегом и файлы без статистики. При чтении заново сверяем
// источник и отбор. Исходная медиатека и файлы на устройстве не изменяются.
export function genreTracks(id,tracks) {
  const g=genres.find(x=>x.id===id);
  if (!g || !Array.isArray(tracks)) return [];
  const index=catalog(g);
  return uniqueFiles(tracks.flatMap(t=>{
    if (!t || t.genre!==g.label) return [];
    if (popularJamendo(t)) return [{...t}];
    const row=index.get(t.id);
    return row && t.stream===row.stream && t.licenseUrl===row.licenseUrl && downloadable(t) ? [{...row}] : [];
  }));
}

export async function refreshGenre(g,signal) {
  const live=await loadGenre(g,signal);
  signal.throwIfAborted();
  const seed=genreSeed(g);
  const start=seed.filter(t=>t.listeners);
  return genreTracks(g.id,[...start,...live,...seed.filter(t=>!t.listeners)]);
}

// Всё остальное из сохранённой подборки, что играет целиком: старые списки не должны стать короче.
export function genreStreams(id,tracks) {
  if (!genres.some(x=>x.id===id) || !Array.isArray(tracks)) return [];
  const files=new Set(genreTracks(id,tracks).map(t=>t.id)), seen=new Set();
  return tracks.filter(t=>{
    if (!t || !['audius','jamendo'].includes(t.source) || files.has(t.id) || seen.has(t.id) || !validTrack(t)) return false;
    seen.add(t.id);
    return true;
  });
}
