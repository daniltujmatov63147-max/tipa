import { useState } from 'preact/hooks';
import { S } from './store.js';
import { setYouTubeKey } from './transfer-state.js';
import { youtubeConfig } from './search-youtube.js';
import { videos, view, toggleSave, search } from './discovery.js';
import { activeTrack, playOnline, web } from './web-player.js';
import { Artwork } from './catalog-ui.jsx';
import * as I from './icons.jsx';

const musicQuery=q=>'https://music.youtube.com/search?'+new URLSearchParams({q});
const message={
  quota:'Лимит поиска YouTube на сегодня исчерпан. Прямые ссылки по-прежнему работают.',
  key:'YouTube отклонил ключ. Проверь ограничения ключа и включён ли YouTube Data API v3.',
  unavailable:'YouTube не ответил. Можно повторить запрос или вставить ссылку на песню.',
};

export function YouTubeAccess({inline=false,refresh}) {
  const mode=youtubeConfig();
  const [value,setValue]=useState(''), [error,setError]=useState(''), [edit,setEdit]=useState(false);
  const save=key=>{
    try {
      setYouTubeKey(key);
      setValue('');setError('');setEdit(false);
      refresh?.();
    } catch (e) {setError(e.message || 'Не удалось сохранить ключ.');}
  };
  if (mode==='server' && inline) return null;
  return <section class={inline?'yt-setup':'yt-setup music-access'}>
    {!inline && <><h2>YouTube</h2>
      <p class="plain dim">{mode==='server'?'Поиск работает через локальный сервер.':mode ?
        'Музыкальные видео из YouTube появляются первыми. Поиск и перенос плейлистов используют один ключ.':
        'Поиск по сохранённым плейлистам и ссылки YouTube Music уже работают. Для поиска по всему YouTube подключи ключ.'}</p></>}
    {mode!=='server' && <button class="link" aria-expanded={edit} onClick={()=>setEdit(!edit)}>
      <I.Sliders size={15}/>{edit?'Свернуть':mode?'Изменить ключ YouTube':'Подключить поиск YouTube'}
    </button>}
    {edit && <form onSubmit={e=>{e.preventDefault();save(value);}} data-nodrag>
      <p class="fine">Включи YouTube Data API v3 в <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener noreferrer">Google Cloud</a>.
        {' '}Создай <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">ключ API</a> и ограничь его этим API и сайтом <code>{location.origin}/*</code>. Ключ сохранится в этом браузере.</p>
      <label class="search"><input aria-label="Ключ поиска YouTube" placeholder="Ключ YouTube Data API v3" type="password" autoComplete="off" autoCapitalize="off" maxLength={128}
        value={value} onInput={e=>{setValue(e.currentTarget.value);setError('');}}/></label>
      <div class="yt-tools">
        <button class="btn main" type="submit" disabled={!value.trim()}>Сохранить</button>
        {mode==='browser' && <button class="link" type="button" onClick={()=>save('')}>Удалить ключ</button>}
      </div>
      {error && <p class="fine" role="alert">{error}</p>}
    </form>}
  </section>;
}

export function FileLookup({t,onFiles}) {
  if (!onFiles || !t.title || t.title==='YouTube · '+t.id.slice(8)) return null;
  const title='Найти файл в открытых каталогах';
  return <button class="icon result-save file-lookup" title={title} aria-label={title+' · '+t.title}
    disabled={!!S.playlistBusy} onClick={()=>onFiles(t)}><I.Search size={18}/></button>;
}

export function YouTubeRows({items,heading,onFiles}) {
  if (!items.length) return null;
  const play=t=>playOnline(t,items,heading);
  return <section class="yt-results">
    <div class="head"><h2>{heading}</h2><span>{items.length}</span></div>
    {items.length>1 && <button class="link yt-all" onClick={()=>play(items[0])}><I.Play size={14}/>Слушать подряд</button>}
    <ul>{items.map(t=>{
      const saved=S.onlineTracks.some(row=>row.id===t.id);
      const playing=activeTrack(t) && web().playing;
      return <li key={t.id} class={'yt-row'+(activeTrack(t)?' active':'')}>
        <button class="yt-open" onClick={()=>play(t)} aria-label={'Слушать в Hollow · '+t.title}>
          <span class="yt-art">{t.art ? <Artwork value={t.art}/> : <I.Play size={18}/>}</span>
          <span class="yt-info"><b title={t.title}>{t.title}</b><span>{t.channel || t.artist || 'YouTube'}</span></span>
        </button>
        <button class="icon catalog-play" aria-label={(playing?'Пауза':'Играть')+' · '+t.title}
          onClick={()=>activeTrack(t)?web().toggle():play(t)}>{playing?<I.Pause size={16}/>:<I.Play size={16}/>}</button>
        <FileLookup t={t} onFiles={onFiles}/>
        <button class={'icon pin-track'+(saved?' selected':'')} disabled={view.writing} aria-pressed={saved}
          aria-label={(saved?'Убрать из онлайн-медиатеки':'Добавить в онлайн-медиатеку')+' · '+t.title}
          onClick={()=>toggleSave(t)}>{saved?<I.Check size={21}/>:<I.Plus size={21}/>}</button>
      </li>;
    })}</ul>
  </section>;
}

export function YouTubeSearch({paste,onFiles}) {
  const {query,direct,pending,groups}=view;
  const {remote,local}=videos();
  const configured=youtubeConfig();
  const failure=groups.youtube?.error;
  const waiting=pending.includes('youtube');
  const rerun=()=>search(query);
  if (direct) return <YouTubeRows onFiles={onFiles} items={remote} heading="YouTube"/>;
  return <>
    {waiting && <p class="yt-status fine busy" role="status">Ищу на YouTube…</p>}
    <YouTubeRows onFiles={onFiles} items={remote} heading="YouTube · Музыка"/>
    <YouTubeRows onFiles={onFiles} items={local} heading="YouTube из медиатеки"/>
    {!waiting && !remote.length && <div class="yt-info-box">
      <p class="fine" role="status">{failure ? message[groups.youtube.reason] || message.unavailable :
        configured?'По этому запросу YouTube не нашёл доступных видео.':
        'Без ключа Hollow ищет по твоим плейлистам YouTube. Также можно вставить ссылку на песню.'}</p>
      <div class="yt-tools">
        <a class="link" href={musicQuery(query)} target="_blank" rel="noopener noreferrer">Искать в YouTube Music <I.External size={14}/></a>
        <button class="link" onClick={paste}>Вставить ссылку</button>
        {failure && <button class="link" onClick={rerun}>Повторить</button>}
      </div>
      {(!configured || groups.youtube?.reason==='key') && <YouTubeAccess inline refresh={rerun}/>}
    </div>}
  </>;
}
