import { useState, useEffect, useMemo } from 'preact/hooks';
import { S, emit, toast, library } from './store.js';
import * as db from './db.js';
import { genres, genreFor, loadGenre } from './genre.js';
import { playOnline, playable } from './web-player.js';
import { playlistEntry } from './online-plan.js';
import { ordered, SortMenu } from './catalog-ui.jsx';
import { tracksWord } from './actions.js';
import { norm, time } from './text.js';
import * as I from './icons.jsx';

const record = id => S.genrePlaylists.find(item=>item.id===id);
const current = entry=>entry?.tracks?.filter(t=>t && ['audius','jamendo'].includes(t.source) && playable(t)) || [];
const own = genre=>library().filter(t=>t.genre && genreFor(t.genre)===genre).slice(0,200);
const identity=t=>norm(t.artist)+'\n'+norm(t.title);
const sessionCache=new Map();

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
  if (!remove) lists.unshift({id:genre.id,tracks,device:local.map(x=>x.id)});
  try {
    await db.put('kv','genrePlaylists',lists);
    S.genrePlaylists=lists;
    emit();
    toast(remove?'Подборка удалена из «Онлайн»':'«'+genre.label+'» в медиатеке → Онлайн');
  } catch {toast('Не удалось сохранить изменения. Проверь свободное место.');}
  finally {writing=false;}
}

export function GenrePlaylist({genre:g,shelf=false,Catalog,onFiles,onArtist}) {
  const stored=record(g.id);
  const [expanded,expand]=useState(false);
  const [turn,retry]=useState(0);
  const [state,set]=useState(()=>({tracks:sessionCache.get(g.id) || current(stored),pending:!shelf}));
  useEffect(()=>{
    if (shelf) return;
    const ctrl=new AbortController();
    const update=(tracks,failed)=>set(prev=>({tracks:tracks.length ? tracks : prev.tracks,pending:false,failed}));
    let timeout;
    const timer=setTimeout(async()=>{
      if (!navigator.onLine) {update([],true); return;}
      timeout=setTimeout(()=>ctrl.abort('timeout'),12000);
      try {
        const list=(await loadGenre(g,ctrl.signal)).filter(playable);
        if (ctrl.signal.aborted) return;
        if (list.length) sessionCache.set(g.id,list);
        update(list,!list.length);
      } catch {
        if (!ctrl.signal.aborted || ctrl.signal.reason==='timeout') update([],true);
      } finally {clearTimeout(timeout);}
    },260);
    return ()=>{clearTimeout(timer);clearTimeout(timeout);ctrl.abort();};
  },[g,turn,shelf]);
  const local=useMemo(()=>shelf ? (stored?.device||[]).map(id=>S.tracks.get(id)).filter(Boolean) : own(g),
    [g,shelf,stored,S.tracks.size,turn]);
  const rows=shelf ? current(stored) : state.tracks;
  const copies=new Set(local.map(identity));
  const remote=rows.filter(t=>!copies.has(identity(t)));
  const devices=local.map(t=>playlistEntry({key:'device:'+t.id},null,t));
  const queue=[...ordered(remote,'genre'),...devices];
  const count=queue.length;
  const start=t=>{
    const ready=!navigator.onLine && devices.length ? devices : queue;
    if (t || ready.length) playOnline(t || ready[0],ready,g.label,true);
  };
  const rerun=()=>{set({...state,pending:true,failed:false});retry(turn+1);};
  const changed=stored && (JSON.stringify([...current(stored).map(x=>x.id),...stored.device]) !== JSON.stringify([...rows.map(x=>x.id),...local.map(x=>x.id)]));
  const remove=()=>{if (confirm('Убрать плейлист «'+g.label+'» из «Онлайн»?')) save(g,[],[],true);};
  return <section class="genre-card" style={{'--turn':g.turn}} aria-label={'Жанровый плейлист «'+g.label+'»'}>
    <div class="genre-face">
      <button class="genre-title" onClick={()=>expand(!expanded)} aria-expanded={expanded} disabled={!count}>
        <span class="genre-art" aria-hidden="true"><i/></span>
        <span><small>Плейлист по жанру</small><b>{g.label}</b>
          <span role="status">{count ? tracksWord(count)+(local.length ? ' · свои '+local.length : '') :
            state.pending ? 'Собираю треки…' : shelf ? 'Записи недоступны' : 'Нет доступных треков'}</span>
        </span>
      </button>
      {count>0 && <button class="genre-play" aria-label={'Слушать плейлист «'+g.label+'»'} onClick={()=>start()}><I.Play size={21}/></button>}
    </div>
    {count>0 && <div class="genre-actions">
      <button class="link" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'Скрыть':'Треки'} <I.Down size={15}/></button>
      {shelf ? <button class="link" onClick={remove}>Убрать</button> :
        <button class="link" disabled={!!stored && !changed || state.pending} onClick={()=>save(g,rows,local)}>
          {stored ? <I.Check size={16}/> : <I.Plus size={16}/>}{stored ? changed ? 'Обновить' : 'В медиатеке' : 'Сохранить'}
        </button>}
    </div>}
    {!count && shelf && <button class="link" onClick={remove}>Убрать из медиатеки</button>}
    {!!state.failed && navigator.onLine && <p class="fine genre-error">Не удалось обновить подборку. <button class="link" onClick={rerun}>Повторить</button></p>}
    {expanded && count>0 && <>
      {!!remote.length && <><div class="head small"><span>Онлайн</span><SortMenu scope="genre"/></div>
        <Catalog list={remote} onFiles={onFiles} onArtist={onArtist} scope="genre" queue={queue} queueTitle={g.label}/></>}
      {!!devices.length && <><h2>На устройстве</h2>{devices.map(t=>
        <button key={t.id} class="genre-device" onClick={()=>start(t)}><I.Play size={16}/><span class="row-text"><b>{t.title}</b><span>{t.artist}</span></span>{time(t.duration)}</button>)}</>}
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
