import { useState, useEffect, useMemo } from 'preact/hooks';
import { S, emit, toast, library } from './store.js';
import * as db from './db.js';
import { genres, genreFor } from './genre.js';
import { genreSeed, genreTracks, refreshGenre } from './genre-selection.js';
import { jamendoId } from './search-jamendo.js';
import { playOnline } from './web-player.js';
import { ordered, SortMenu } from './catalog-ui.jsx';
import { tracksWord } from './actions.js';
import { norm } from './text.js';
import * as I from './icons.jsx';

const record = id => S.genrePlaylists.find(item=>item.id===id);
const current=entry=>genreTracks(entry?.id,entry?.tracks);
const identity=t=>norm(t.artist)+'\n'+norm(t.title);
const sessionCache=new Map();

// Жанровые списки живут отдельно от обычного поиска. Профиль исполнителя
// должен показывать выбранную песню и до отправки обычного запроса.
export const savedGenreTracks=()=>S.genrePlaylists.flatMap(current);
export const genreProfileTracks=()=>[...sessionCache.values()].flat().concat(savedGenreTracks());

export function GenreChoices({select}) {
  const [more,setMore]=useState(false);
  return <section class="genre-choices">
    <div class="head small"><h2>Плейлисты по жанрам</h2>
      <button class="link" aria-expanded={more} onClick={()=>setMore(!more)}>{more?'Свернуть':'Все '+genres.length}</button>
    </div>
    <div class="genre-grid">
      {genres.slice(0,more ? genres.length : 6).map(g=>
        <button key={g.id} aria-label={g.label} style={{'--tone':g.hue}} onClick={()=>select(g.label)}>{g.id==='electronic'?'Электро':g.id==='alternative'?'Alternative':g.id==='dnb'?'D&B':g.label}</button>)}
    </div>
  </section>;
}

let writing=false;
async function save(genre,tracks,remove=false) {
  if (writing) return;
  writing=true;
  const lists=S.genrePlaylists.filter(x=>x.id!==genre.id);
  if (!remove) lists.unshift({id:genre.id,tracks:genreTracks(genre.id,tracks),device:[]});
  try {
    await db.put('kv','genrePlaylists',lists);
    S.genrePlaylists=lists;
    emit();
    toast(remove?'Подборка удалена из «Онлайн»':'«'+genre.label+'» в медиатеке → Онлайн');
  } catch {toast('Не удалось сохранить изменения. Проверь свободное место.');}
  finally {writing=false;}
}

// Копия этой же записи играет на своём месте в очереди. Другие файлы
// устройства не добавляются только из-за совпадения тега жанра.
export function playGenre(t,rows,title) {
  const local=new Map(library().filter(x=>x.onlineId).map(x=>[x.onlineId,x.id]));
  const queue=rows.flatMap(row=>{
    const deviceId=local.get(row.id);
    return deviceId ? [{...row,deviceId}] : navigator.onLine ? [row] : [];
  });
  const start=t ? queue.find(x=>x.id===t.id) : queue[0];
  if (!start) return toast('Для этой записи нужен интернет');
  playOnline(start,queue,title,true);
}

export function GenrePlaylist({genre:g,shelf=false,Catalog,onArtist}) {
  const stored=record(g.id);
  const [expanded,expand]=useState(!shelf);
  const [more,showAll]=useState(false);
  const [turn,retry]=useState(0);
  const [state,set]=useState(()=>({tracks:shelf ? [] : sessionCache.get(g.id) || genreSeed(g)}));
  useEffect(()=>{
    if (shelf) return;
    if (!sessionCache.has(g.id)) sessionCache.set(g.id,state.tracks);
    if (!navigator.onLine || !jamendoId()) return;
    const ctrl=new AbortController();
    let timeout;
    const timer=setTimeout(async()=>{
      timeout=setTimeout(()=>ctrl.abort('timeout'),12000);
      try {
        const tracks=await refreshGenre(g,ctrl.signal);
        if (ctrl.signal.aborted) return;
        sessionCache.set(g.id,tracks);
        set({tracks});
      } catch {
        if (!ctrl.signal.aborted || ctrl.signal.reason==='timeout') set(prev=>({...prev,failed:true}));
      } finally {clearTimeout(timeout);}
    },260);
    return ()=>{clearTimeout(timer);clearTimeout(timeout);ctrl.abort();};
  },[g,turn,shelf]);
  const rows=useMemo(()=>shelf ? current(stored) : state.tracks,[shelf,stored,state.tracks]);
  const queue=ordered(rows,'genre');
  const count=rows.length;
  const changed=stored && (stored.tracks.length!==count || rows.some((t,i)=>stored.tracks[i]?.id!==t.id));
  const remove=()=>{if (confirm('Убрать плейлист «'+g.label+'» из «Онлайн»?')) save(g,[],true);};
  return <section class="genre-card" style={{'--tone':g.hue}} aria-label={'Жанровый плейлист «'+g.label+'»'}>
    <div class="genre-face">
      <button class="genre-title" onClick={()=>expand(!expanded)} aria-expanded={expanded} disabled={!count}>
        <span class="genre-art" aria-hidden="true"><i/></span>
        <span><small>Плейлист по жанру</small><b>{g.label}{count>0 && <I.Down size={15}/>}</b>
          <span role="status">{count ? tracksWord(count) : 'Пока нет популярных треков с файлом для скачивания'}</span>
        </span>
      </button>
      {count>0 && <button class="genre-play" aria-label={'Слушать плейлист «'+g.label+'»'} onClick={()=>playGenre(null,queue,g.label)}><I.Play size={21}/></button>}
    </div>
    {count>0 && <div class="genre-actions">
      {expanded ? <SortMenu scope="genre"/> :
        <button class="link" aria-expanded={false} onClick={()=>expand(true)}>Треки <I.Down size={15}/></button>}
      {shelf ? <button class="link" onClick={remove}>Убрать</button> :
        <button class="link" disabled={!!stored && !changed} onClick={()=>save(g,rows)}>
          {stored ? <I.Check size={16}/> : <I.Plus size={16}/>}{stored ? changed ? 'Обновить' : 'В медиатеке' : 'Сохранить'}
        </button>}
    </div>}
    {!count && shelf && <button class="link" onClick={remove}>Убрать из медиатеки</button>}
    {!!state.failed && navigator.onLine && <p class="fine genre-error">Не удалось обновить Jamendo. <button class="link" onClick={()=>retry(turn+1)}>Повторить</button></p>}
    {expanded && count>0 && <>
      <Catalog list={rows} onArtist={onArtist} scope="genre" queue={queue} queueTitle={g.label} limit={more ? undefined : 4}/>
      {count>4 && <button class="link genre-more" aria-expanded={more}
        onClick={()=>showAll(!more)}>{more ? 'Свернуть список' : 'Все треки · '+count}<I.Down size={16}/></button>}
    </>}
  </section>;
}

export function GenreLibrary({query,...props}) {
  const q=norm(query);
  const matches=S.genrePlaylists.map(x=>genres.find(g=>g.id===x.id)).filter(g=>g && (!q || genreFor(query)===g ||
    norm(g.label).includes(q) || current(record(g.id)).some(t=>identity(t).includes(q))));
  if (!matches.length) return null;
  return <section><h2>Плейлисты по жанрам</h2>
    {matches.map(g=><GenrePlaylist key={g.id} shelf genre={g} {...props}/>)}</section>;
}
