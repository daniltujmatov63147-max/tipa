import { useState, useEffect, useMemo } from 'preact/hooks';
import { S, emit, toast, library } from './store.js';
import * as db from './db.js';
import { genres, genreFor, trendGenre } from './genre.js';
import { playlistEntry } from './online-plan.js';
import { genreSeed, genreTracks, genreStreams, refreshGenre } from './genre-selection.js';
import { playOnline } from './web-player.js';
import { ordered, SortMenu } from './catalog-ui.jsx';
import { tracksWord } from './actions.js';
import { norm, time } from './text.js';
import * as I from './icons.jsx';

const record = id => S.genrePlaylists.find(item=>item.id===id);
// Сначала популярные песни с файлом, который разрешено скачать, потом то, что можно слушать онлайн.
const popular=entry=>genreTracks(entry?.id,entry?.tracks);
const streams=entry=>genreStreams(entry?.id,entry?.tracks);
const own=genre=>library().filter(t=>t.genre && genreFor(t.genre)===genre).slice(0,200);
const identity=t=>norm(t.artist)+'\n'+norm(t.title);
const sessionCache=new Map();

// Жанровые списки живут отдельно от обычного поиска. Профиль исполнителя
// должен показывать выбранную песню и до отправки обычного запроса.
export const savedGenreTracks=()=>S.genrePlaylists.flatMap(popular);
export const genreProfileTracks=()=>[...sessionCache.values()].flatMap(x=>[...x.tracks,...x.more])
  .concat(S.genrePlaylists.flatMap(x=>[...popular(x),...streams(x)]));

export function GenreChoices({select}) {
  const [more,setMore]=useState(false);
  return <section class="genre-choices">
    <div class="head small"><h2>Плейлисты по жанрам</h2>
      <button class="link" aria-expanded={more} onClick={()=>setMore(!more)}>{more?'Свернуть':'Все '+genres.length}</button>
    </div>
    <div class="genre-grid">
      {genres.slice(0,more ? genres.length : 6).map(g=>
        <button key={g.id} aria-label={g.label} style={{'--turn':g.turn}} onClick={()=>select(g.label)}>{g.id==='electronic'?'Электро':g.id==='alternative'?'Alternative':g.id==='dnb'?'D&B':g.label}</button>)}
    </div>
  </section>;
}

let writing=false;
async function save(genre,tracks,local,remove=false) {
  if (writing) return;
  writing=true;
  const lists=S.genrePlaylists.filter(x=>x.id!==genre.id);
  if (!remove) lists.unshift({id:genre.id,tracks,device:local.map(t=>t.id)});
  try {
    await db.put('kv','genrePlaylists',lists);
    S.genrePlaylists=lists;
    emit();
    toast(remove?'Подборка удалена из «Онлайн»':'«'+genre.label+'» в медиатеке → Онлайн');
  } catch {toast('Не удалось сохранить изменения. Проверь свободное место.');}
  finally {writing=false;}
}

// Копия этой же записи играет на своём месте в очереди.
export function playGenre(t,rows,title) {
  const local=new Map(library().filter(x=>x.onlineId).map(x=>[x.onlineId,x.id]));
  const queue=rows.flatMap(row=>{
    if (row.deviceId) return [row];
    const deviceId=local.get(row.id);
    return deviceId ? [{...row,deviceId}] : navigator.onLine ? [row] : [];
  });
  const start=t ? queue.find(x=>x.id===t.id) : queue[0];
  if (!start) return toast('Для этой записи нужен интернет');
  playOnline(start,queue,title,true);
}

export function GenrePlaylist({genre:g,shelf=false,Catalog,onFiles,onArtist}) {
  const stored=record(g.id);
  const [expanded,expand]=useState(!shelf);
  const [more,showAll]=useState(false);
  const [turn,retry]=useState(0);
  const [state,set]=useState(()=>{
    const stored=record(g.id);
    return sessionCache.get(g.id) || {tracks:shelf ? [] : genreSeed(g),more:streams(stored),pending:!shelf};
  });
  useEffect(()=>{
    if (shelf) return;
    const ctrl=new AbortController();
    let timeout;
    const timer=setTimeout(async()=>{
      if (!navigator.onLine) return set(prev=>({...prev,pending:false}));
      timeout=setTimeout(()=>ctrl.abort('timeout'),12000);
      const [files,live]=await Promise.allSettled([refreshGenre(g,ctrl.signal),trendGenre(g,ctrl.signal)]);
      clearTimeout(timeout);
      if (ctrl.signal.aborted && ctrl.signal.reason!=='timeout') return;
      const failed=files.status==='rejected' || live.status==='rejected';
      set(prev=>{
        const next={tracks:files.value || prev.tracks,more:live.value?.length ? live.value : prev.more,pending:false};
        if (!failed) sessionCache.set(g.id,next);
        return {...next,failed};
      });
    },260);
    return ()=>{clearTimeout(timer);clearTimeout(timeout);ctrl.abort();};
  },[g,turn,shelf]);
  const saved=useMemo(()=>shelf ? {tracks:popular(stored),more:streams(stored)} : null,[shelf,stored]);
  const {tracks:files,more:live=[]}=saved || state;
  const local=useMemo(()=>shelf ? (stored?.device||[]).map(id=>S.tracks.get(id)).filter(Boolean) : own(g),
    [g,shelf,stored,S.tracks.size]);
  // Скачанная копия показана на своём месте среди файлов, второй раз её не выводим.
  const listed=new Set(files.map(t=>t.id)), copies=new Set([...files,...local].map(identity));
  const devices=local.filter(t=>!listed.has(t.onlineId)).map(t=>playlistEntry({key:'device:'+t.id},null,t));
  const online=live.filter(t=>!copies.has(identity(t)));
  const queue=[...ordered(files,'genre'),...ordered(online,'genre'),...devices];
  const count=queue.length;
  const sign=(tracks,ids)=>JSON.stringify([...tracks.map(t=>t.id),...ids]);
  // Пока подборка с площадок не пришла, «Обновить» не предлагаем: сохранённый список стал бы короче.
  const changed=stored && !state.pending && !state.failed && sign([...popular(stored),...streams(stored)],stored.device||[])!==sign([...files,...live],local.map(t=>t.id));
  const remove=()=>{if (confirm('Убрать плейлист «'+g.label+'» из «Онлайн»?')) save(g,[],[],true);};
  return <section class="genre-card" style={{'--turn':g.turn}} aria-label={'Жанровый плейлист «'+g.label+'»'}>
    <div class="genre-face">
      <button class="genre-title" onClick={()=>expand(!expanded)} aria-expanded={expanded} disabled={!count}>
        <span class="genre-art" aria-hidden="true"><i/></span>
        <span><small>Плейлист по жанру</small><b>{g.label}{count>0 && <I.Down size={15}/>}</b>
          <span role="status">{count ? tracksWord(count) : state.pending ? 'Собираю треки…' : 'Нет доступных треков'}</span>
        </span>
      </button>
      {count>0 && <button class="genre-play" aria-label={'Слушать плейлист «'+g.label+'»'} onClick={()=>playGenre(null,queue,g.label)}><I.Play size={21}/></button>}
    </div>
    {count>0 && <div class="genre-actions">
      {expanded ? <SortMenu scope="genre"/> :
        <button class="link" aria-expanded={false} onClick={()=>expand(true)}>Треки <I.Down size={15}/></button>}
      {shelf ? <button class="link" onClick={remove}>Убрать</button> :
        <button class="link" disabled={!!stored && !changed || state.pending} onClick={()=>save(g,[...files,...live],local)}>
          {stored ? <I.Check size={16}/> : <I.Plus size={16}/>}{stored ? changed ? 'Обновить' : 'В медиатеке' : 'Сохранить'}
        </button>}
    </div>}
    {!count && shelf && <button class="link" onClick={remove}>Убрать из медиатеки</button>}
    {!!state.failed && navigator.onLine && <p class="fine genre-error">Не удалось обновить подборку. <button class="link" onClick={()=>{set({...state,pending:true,failed:false});retry(turn+1);}}>Повторить</button></p>}
    {expanded && count>0 && <>
      {!!files.length && <><div class="head small"><span>Можно скачать</span></div>
        <Catalog list={files} onArtist={onArtist} scope="genre" queue={queue} queueTitle={g.label} limit={more ? undefined : 4}/></>}
      {files.length>4 && <button class="link genre-more" aria-expanded={more}
        onClick={()=>showAll(!more)}>{more ? 'Свернуть список' : 'Все, что можно скачать · '+files.length}<I.Down size={16}/></button>}
      {!!online.length && <><div class="head small"><span>Слушать онлайн</span></div>
        <Catalog list={online} onFiles={onFiles} onArtist={onArtist} scope="genre" queue={queue} queueTitle={g.label}/></>}
      {!!devices.length && <><div class="head small"><span>На устройстве</span></div>{devices.map(t=>
        <button key={t.id} class="genre-device" onClick={()=>playGenre(t,queue,g.label)}><I.Play size={16}/><span class="row-text"><b>{t.title}</b><span>{t.artist}</span></span>{time(t.duration)}</button>)}</>}
    </>}
  </section>;
}

export function GenreLibrary({query,...props}) {
  const q=norm(query);
  const matches=S.genrePlaylists.map(x=>genres.find(g=>g.id===x.id)).filter(g=>g && (!q || genreFor(query)===g ||
    norm(g.label).includes(q) || [...popular(record(g.id)),...streams(record(g.id))].some(t=>identity(t).includes(q))));
  if (!matches.length) return null;
  return <section><h2>Плейлисты по жанрам</h2>
    {matches.map(g=><GenrePlaylist key={g.id} shelf genre={g} {...props}/>)}</section>;
}
