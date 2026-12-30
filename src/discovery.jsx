import { ACCEPT } from './audio-file.js';
import { peek } from './peek.js';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { S, emit, library, toast } from './store.js';
import { norm, time, mainArtist } from './text.js';
import * as I from './icons.jsx';
import { view, search, hasSearch, resetSearch, previewOwn, savedOnline, savedHere, results, download, toggleSave } from './discovery.js';
import { playOnline, playable, activeTrack, web } from './web-player.js';
import { genreFor } from './genre.js';
import { GenreChoices, GenrePlaylist, GenreLibrary, playGenre } from './genre-ui.jsx';
import { FileLookup, YouTubeSearch, YouTubeAccess } from './youtube-ui.jsx';
import { youtubeConfig, youtubeLink } from './search-youtube.js';
import { sharedPlaylist } from './playlist-input.js';
import { SavedPlaylists } from './transfer-ui.jsx';
import { skipBatch, stopBatch } from './transfer-queue.js';
import { searchReleases } from './release-pages.js';
import { LABELS, FILES, pasted, savable, artistSources } from './search-core.js';

import { ArtistCards, Artwork, hueFor, SortMenu, orderFor, ordered } from './catalog-ui.jsx';
import { OnlineVisual } from './online-visual.jsx';
import { sameRecording, localMatches, countText, playsOf } from './catalog-tools.js';

const label = t => t.artist ? t.artist + ' — ' + t.title : t.title;
const isSaved = t => S.onlineTracks.some(x => x.id === t.id);

function Badge({ t }) {
  const hue = hueFor(t.id);
  return <span aria-hidden="true" class="catalog-cover" style={{ '--art-hue': hue }}>
    <i /><span>{(t.artist || t.title).slice(0, 1).toUpperCase()}</span><Artwork value={t.art} /></span>;
}

function Bookmark({ t }) {
  const saved = isSaved(t);
  const title = (saved ? 'Убрать из онлайн-медиатеки' : 'Добавить в онлайн-медиатеку') + ' — ' + label(t);
  return <button class={'icon pin-track' + (saved ? ' selected' : '')} title={title} aria-label={title} aria-pressed={saved}
    disabled={view.writing} onClick={() => toggleSave(t)}>{saved ? <I.Check size={21} /> : <I.Plus size={21} />}</button>;
}

function Provider({ t }) {
  if (t.source === 'local') return <span>Мой файл</span>;
  return <a href={t.page} target="_blank" rel="noopener noreferrer" class="catalog-source">
    {t.source === 'apple' && t.art ? <img alt="Apple Music" height="27" loading="lazy"
      src="https://tools.applemediaservices.com/api/badges/listen-on-apple-music/badge/en-US?size=250x83" referrerpolicy="no-referrer" /> : LABELS[t.source]}
    <I.External size={14} /></a>;
}

function OwnFile() {
  return <label class="link own-file"><I.Plus size={17} />Выбрать свой файл
    <input class="hidden-input" type="file" accept={ACCEPT}
      onChange={e => { previewOwn(e.currentTarget.files?.[0]); e.currentTarget.value=''; }} /></label>;
}

function FileButton({t, onFiles}) {
  const full=savable(t), copy=!!savedHere(t);
  const p=S.onlinePlayer;
  const canSave=full && p?.track.id===t.id && p.track.stream===t.stream && !!p.heard && !p.problem;
  const title=copy?'Уже скачано':canSave?'Скачать':full?'Скачать после предпрослушивания':'Скачать · подобрать запись';
  const click=()=>{
    if (!full) return onFiles(t);
    if (canSave) return download(p);
    playOnline(t,[t],'Перед скачиванием');
  };
  return <button class={'icon result-save'+(copy?' stored':'')} title={title} aria-label={title+' — '+label(t)}
    disabled={copy || !!S.playlistBusy || S.transfer?.track.id===t.id} onClick={click}>
    {copy?<I.Check size={18}/>:<I.Download size={18}/>}
  </button>;
}

let songMenu=()=>{};
export const onSongMenu=f=>{songMenu=f;};
function Track({ t, onFiles, onArtist, scope, rows, queueTitle }) {
  const full = savable(t);
  const native=playable(t);
  const genreFile=scope==='genre' && full;
  const local=genreFile && !!savedHere(t);
  const active = activeTrack(t) || S.onlinePlayer?.track.id === t.id;
  const open=()=>genreFile ? playGenre(t,rows,queueTitle) : playOnline(t,rows,queueTitle || (scope==='saved'?'Онлайн':scope==='profile'?t.artist || 'Артист':'Из поиска'),!!queueTitle);
  const toggle=()=>activeTrack(t) ? web().toggle() : open();
  const playing = active && S.onlinePlayer.playing;
  const sort = orderFor(scope);
  const mine = playsOf(t,S.onlineStats);
  const stat = sort === 'plays' && native ? 'У меня · ' + countText(mine)
    : Number.isSafeInteger(t.platformPlays) ? countText(t.platformPlays) + ' · ' + LABELS[t.source]
    : genreFile && t.listeners ? t.listeners.toLocaleString('ru-RU')+' слушателей'
    : genreFile && t.recommendationCount ? 'Рекомендаций · '+t.recommendationCount.toLocaleString('ru-RU')
    : genreFile && t.platformDownloads ? 'Скачиваний · '+t.platformDownloads.toLocaleString('ru-RU') : '';
  const info = [t.year, t.album && t.title !== t.album && t.album, t.duration > 0 && time(t.duration)].filter(Boolean);
  const details=[stat, info.join(' · ')].filter(Boolean).join(' · ');
  const caption=genreFile ? local ? 'На устройстве' : 'Можно скачать'
    : t.source==='youtube' ? 'Плеер YouTube'
    : scope==='search' && view.wanted && full && sameRecording(t,view.wanted) ? 'Совпадение'
    : full && Object.hasOwn(artistSources,t.source) ? 'Скачать бесплатно'
    : native ? 'Целиком' : t.source==='apple' ? 'Нужна подписка' : 'Поиск полной версии';
  return <li class={'catalog-row' + (active ? ' active' : '')}>
    <div class="row">
      <div class="row-main catalog-main" {...peek(t)}>
        <button class="catalog-image" onClick={open} aria-label={'Слушать — ' + label(t)}><Badge t={t} /></button>
        <span class="row-text">
          <button class="result-name" title={t.title} onClick={open}>{t.title}</button>
          {t.artist && !['Wikimedia Commons','National Jukebox','Various Artists'].includes(t.artist) && onArtist ? <button class="result-artist" onClick={()=>onArtist(t.artist)}>{t.artist}</button> :
             t.artist && <span>{t.artist}</span>}
          {!!details && <small title={genreFile ? details : undefined}>{genreFile && stat ? stat : details}</small>}
        </span>
      </div>
      <button class="icon catalog-play" aria-label={(playing ? 'Пауза' : t.source==='youtube' ? 'Играть в YouTube' : native ? 'Играть целиком' : 'Найти полную запись') + ' — ' + label(t)}
        onClick={toggle}>{playing ? <I.Pause size={18} /> : <I.Play size={18} />}</button>
      {t.source==='youtube' ? <FileLookup t={t} onFiles={onFiles}/> : <FileButton t={t} onFiles={onFiles}/>}
      <Bookmark t={t} />
    </div>
    <div class="catalog-footer">
      <Provider t={t} />
      {full && t.licenseUrl && /^https:\/\/creativecommons\.org\//.test(t.licenseUrl) &&
        <a class="catalog-source" href={t.licenseUrl} target="_blank" rel="noopener noreferrer">{t.license}</a>}
      <span class={'file-caption'+(native?' full-label':'')}>{caption}{full && !genreFile && ' · '+t.filename.split('.').pop().toUpperCase()}</span>
      <button class="catalog-queue" aria-label={'В очередь — '+label(t)} onClick={()=>songMenu(t)}><I.Queue size={15}/>В очередь</button>
    </div>
  </li>;
}

export function CatalogTracks({ list, onFiles, onArtist, scope = 'profile', queue, queueTitle, limit }) {
  const sort = orderFor(scope);
  const sorted = ordered(list,scope);
  const ready=sorted.filter(playable);
  const rows=sort==='rank' ? [...ready,...sorted.filter(t=>!playable(t))] : sorted;
  return <>
    {sort === 'popular' && <p class="fine catalog-note">Сначала треки с большим числом прослушиваний на площадке. Если счётчик недоступен, трек попадёт в конец списка.</p>}
    {['plays','recent'].includes(sort) && <p class="fine catalog-note">Учитываются прослушивания в плеере Hollow. Внешние виджеты не передают статистику.</p>}
    {!queue && !!ready.length && <div class="web-listen">
      <button class="btn main" onClick={()=>playOnline(ready[0],ready,scope==='saved'?'Онлайн':'По порядку')}>
        <I.Play size={16}/>Слушать подряд · {ready.length}
      </button>
      {ready.length<rows.length && <small>Только доступные записи</small>}
    </div>}
    <ul class="catalog-list">{rows.slice(0,limit).map(t => <Track t={t} rows={queue||rows} queueTitle={queueTitle} onFiles={onFiles} key={t.id} onArtist={onArtist} scope={scope} />)}</ul>
  </>;
}

export function OnlineLibrary({ query, onFind, onFiles, onArtist, onList }) {
  const q = norm(query), saved = savedOnline();
  const list = saved.filter(t => !q || norm([t.title, t.artist, t.album, LABELS[t.source]].join(' ')).includes(q));
  return <>
    <GenreLibrary query={query} Catalog={CatalogTracks} onFiles={onFiles} onArtist={onArtist}/>
    <SavedPlaylists onList={onList} query={query}/>
    <div class="head small"><span>Онлайн · {list.length}</span>
      <button class="link" onClick={() => onFind(query)}>Искать музыку</button></div>
    {!saved.length ? S.playlists.length+S.genrePlaylists.length ? null : <p class="none">Нажми «+» у результата поиска, чтобы слушать его здесь. Скачанные файлы попадают в «Треки».</p>
      : !list.length ? <p class="none">Совпадений нет.</p> : <>
        <div class="head small"><span>Сохранённые</span><SortMenu scope="saved"/></div>
        <CatalogTracks list={list} onFiles={onFiles} onArtist={onArtist} scope="saved" /></>}
  </>;
}

function ArtistReleases({items}) {
  const links=items.map(t=><a key={t.page} class="artist-release" href={t.page} target="_blank" rel="noopener noreferrer">
    <span><b>{mainArtist(t.artist)}</b> · {t.album || t.title}</span>
    <span>Скачать у исполнителя <I.External size={14}/></span>
  </a>);
  return items.length>1 ? <details class="artist-releases"><summary>Бесплатно у исполнителя · {items.length}</summary>{links}</details> : links;
}

function CatalogStatus() {
  const sources=view.sources.filter(k=>FILES.includes(k));
  if (!sources.length) return null;
  const waiting=k=>view.pending.includes(k);
  const completed=sources.filter(k=>!waiting(k) && !view.groups[k]?.error);
  return <details class="file-catalogs">
    <summary>Источники · ответили {completed.length} из {sources.length}</summary>
    <ul>{sources.map(k=>{
      const g=view.groups[k];
      return <li key={k}><span>{LABELS[k]}</span>
        <span>{waiting(k)?'Ищу…':g?.error?'Нет ответа':g?.tracks.length || 'Нет совпадений'}</span>
      </li>;
    })}</ul>
  </details>;
}

export function SearchTab({ onSaved, onFiles, onArtist, localList, onTransfer }) {
  const box = useRef();
  const home=()=>{
    box.current?.blur();
    box.current?.closest('.scroll')?.scrollTo(0,0);
    resetSearch();
  };
  useLayoutEffect(()=>{
    const escape=e=>{
      if (e.key!=='Escape' || e.defaultPrevented || e.isComposing || !hasSearch()) return;
      if (!box.current?.closest('.scroll[data-on]') || document.querySelector('.sheet-wrap.shown')) return;
      if (e.target!==box.current && e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      home();
    };
    addEventListener('keydown',escape);
    return ()=>removeEventListener('keydown',escape);
  },[]);
  const openGenre=value=>{
    resetSearch();
    view.text=value;
    emit();
  };
  const change=e=>{
    const value=e.currentTarget.value;
    if (!value.trim() && !e.isComposing) {
      e.currentTarget.closest('.scroll')?.scrollTo(0,0);
      resetSearch();
      return;
    }
    view.text=value;
    emit();
  };
  const { query, text, pending, groups, filter, problem, recent } = view;
  const combined=results(), link=pasted(query);
  const list=combined.filter(t=>t.source!=='youtube');
  const youtube=filter==='all' || filter==='youtube';
  const showVideos=youtube && (!link || link[0]?.source==='youtube');
  const failed = view.sources.filter(k => k!=='youtube' && groups[k]?.error);
  const visible = k => filter === 'all' || (filter === 'files' && FILES.includes(k)) || filter === k;
  const waiting = pending.filter(k=>k!=='youtube' && visible(k));
  const files = filter === 'files' || FILES.includes(filter);
  const genre=!files && genreFor(text);
  const own = files && !link ? localMatches(library(),query,view.wanted) : [];
  const releases=!link && query && !genre && !problem ? searchReleases(query,view.wanted) : [];
  const focus=(!files && !genre && !link && orderFor('search')==='rank') ?
    list.filter(t=>{
      if (!Object.hasOwn(artistSources,t.source)) return false;
      const by=mainArtist(t.artist).replace(/\s+feat\..+$/i,''), name=norm(t.title);
      return [name,norm(by)+' '+name,name+' '+norm(by),norm(t.artist)+' '+name].includes(norm(query));
    }) : [];
  const leading=focus.length>0 && focus.length<=3;
  const more=leading ? list.filter(t=>!focus.includes(t)) : list;
  const noExact = view.wanted && !list.some(t => sameRecording(t,view.wanted));
  const retry = () => text.trim() === query ? search(query, filter,view.shorter,view.wanted) : search(text,filter);
  const send=q=>{
    box.current?.blur();
    if (genreFor(q)) openGenre(q);
    else if (!youtubeLink(q) && sharedPlaylist(q)) onTransfer(q);
    else search(q);
  };
  const submit=e=>{e.preventDefault();send(box.current?.value ?? view.text);};
  const pasteVideo=async()=>{
    // Читаем буфер только по явной команде. Посторонний текст не подставляем в поиск.
    let link;
    try {link=(await navigator.clipboard?.readText())?.trim();} catch {}
    if (!box.current || view.text!==text) return;
    if (link && (youtubeLink(link) || sharedPlaylist(link)?.platform==='youtube')) return send(link);
    box.current.focus();
    box.current.select();
    toast('Вставь ссылку YouTube в поле поиска.');
  };
  return <>
    <div class="head top"><h1>Поиск</h1>
      <button class="link saved-jump" onClick={onSaved}><I.Library size={18} />Онлайн · {savedOnline().length+S.playlists.length+S.genrePlaylists.length}</button></div>
    <form class="catalog-search" onSubmit={submit} role="search">
      <div class="search"><I.Search size={20} /><input type="search" ref={box} placeholder="Песня, артист или жанр"
        aria-label="Поиск музыки" value={text} onInput={change} onCompositionEnd={change}
        enterkeyhint="search" autocomplete="off" maxlength={1024} />
        {!!text && <button class="icon search-clear" type="button" aria-label="Очистить поиск" onClick={home}><I.Close size={18}/></button>}
      </div>
      <button type="submit" class="btn main" disabled={!text.trim()}>Найти</button>
    </form>
    {!!(query || problem || genre || files) && <div class="pl-search-mode search-tools">
      <button class="link search-home" onClick={home}><I.Back size={17}/>К жанрам</button>
      {files && query && <button class="link" onClick={()=>search(query)}>Весь поиск</button>}
    </div>}
    {files && query && <p class="fine cut search-versions">Версии для «{view.wanted?.title || query}»</p>}
    {genre && <GenrePlaylist key={genre.id} genre={genre} Catalog={CatalogTracks} onFiles={onFiles} onArtist={onArtist}/>}
    {!query && !problem && !genre && <>
      <GenreChoices select={openGenre}/>
      <div class="yt-info-box">
        <b>YouTube Music</b>
        <p class="fine">{youtubeConfig()?'Сначала покажем музыкальные видео YouTube. Можно вставить ссылку прямо в поиск.':'Вставь ссылку YouTube Music или ищи по своим плейлистам. Для поиска по всему YouTube подключи ключ.'}</p>
        {!youtubeConfig() && <YouTubeAccess inline/>}
      </div>
      <section class="catalog-intro">
        <div class="catalog-guide">
          <h2>Слушай онлайн</h2>
          <p>Треки с пометкой «Целиком» играют в Hollow. Нажми «+», чтобы сохранить песню в медиатеке.</p>
        </div>
        <img src="ghost.webp" alt="" draggable={false} />
      </section>
      <h2>{recent.length ? 'Недавние запросы' : 'Попробуй найти'}</h2>
      <div class="chips search-suggestions">{(recent.length ? recent : ['Chopin', 'Джаз', 'Bach', 'Ambient']).map(s =>
        <button key={s} onClick={() => send(s)}><I.Search size={16} /><span class="cut">{s}</span></button>)}</div>
      <p class="fine catalog-tip">В поиск можно вставить ссылку на трек или плейлист. Ссылка на видео с параметром списка откроет саму запись.</p>
    </>}
    {own.length > 0 && <>
      <h2>Уже на устройстве</h2>
      <p class="fine catalog-note">Нажми «…» у записи и выбери «Сохранить копию в файлы».</p>
      {localList(own)}
    </>}
    {problem && <p class="notice" role="alert">{problem}</p>}
    {problem && !genre && <OwnFile/>}
    {query && !problem && (!genre || genreFor(query)===genre) && <>
      {releases.length>0 && <ArtistReleases items={releases}/>}
      {leading && <CatalogTracks list={focus} queue={list} onFiles={onFiles} onArtist={onArtist} scope="search" />}
      {showVideos && <YouTubeSearch paste={pasteVideo} onFiles={onFiles}/>}
      {view.tried?.length > 0 && <p class="fine catalog-note">Другие запросы · {view.tried.map(q => '«' + q + '»').join(', ')}</p>}
      {list.length > 0 && !files && !link && <ArtistCards items={list} query={query} onArtist={onArtist} />}
      {(!!more.length || !!waiting.length || !showVideos) && <div class="head small catalog-count" role="status" aria-live="polite">
        <span>{genre || showVideos ? more.length ? 'Другие результаты · '+more.length : waiting.length ? 'Ищу по названию…' : '' : list.length ? 'Найдено · ' + list.length : waiting.length ? 'Ищу музыку…' : releases.length ? 'Прямых файлов нет' : 'Нет совпадений'}</span>
        {list.length > 0 && <SortMenu scope="search" />}
      </div>}
      {files && <CatalogStatus/>}
      {!files && waiting.length > 0 && <p class="fine catalog-note busy">Ищу · {waiting.map(k => LABELS[k]).join(', ')}</p>}
      {files && (list.length > 0 || !waiting.length) && <div class="file-options">
        <p>{!waiting.length && (!list.length || noExact)
          ? (releases.length ? 'Скачай MP3 на сайте группы и выбери файл здесь.' : list.length ? 'Нашлись другие версии. Проверь исполнителя и звучание.' : own.length ? 'Других файлов в сети не нашлось.' : 'В доступных каталогах файл не найден. Можно выбрать свою копию с устройства или из облака.')
          : 'Сначала послушай запись. Если версия подходит, нажми «Скачать».'}</p>
        <OwnFile />
      </div>}
      {failed.some(visible) && <div class="catalog-fail">
        <span>Нет ответа · {failed.filter(visible).map(k => LABELS[k]).join(', ')}</span>
        <button class="link" onClick={retry}>Повторить</button></div>}
      {!waiting.length && !combined.length && !releases.length && !pending.includes('youtube') && !files && !genre && !showVideos && <div class="file-options">
        <p>Совпадений нет. Проверь написание или выбери свою копию.</p>
        <OwnFile />
      </div>}
      {!waiting.length && files && view.shorter && query !== view.shorter && !view.tried?.includes(view.shorter) &&
        <button class="link search-elsewhere" onClick={() => search(view.shorter, 'files')}><I.Search size={16} />Искать только по названию</button>}
      {more.length > 0 && <CatalogTracks list={more} onFiles={onFiles} onArtist={onArtist} scope="search" />}
    </>}
  </>;
}

function Stream({ p, onFiles }) {
  const box = useRef();
  useLayoutEffect(() => {
    const node = box.current;
    node.append(p.audio);
    return () => { if (p.audio.parentNode === node) p.audio.remove(); };
  }, [p]);
  const t = p.track, saved = p.saved || !!savedHere(t), waiting = !!S.transfer;
  return <>
    <div class="listen-controls" ref={box} />
    {p.batch ? <div class="pl-preview">
      <span>{p.batch.stage==='write'?'Сохранение…':!p.playing?'Нажми ▶ для продолжения':'До загрузки · '+p.batch.left+' с'}</span>
      <button class="link" disabled={p.batch.stage==='write'} onClick={skipBatch}>Пропустить</button>
      <button class="link" onClick={stopBatch}>Стоп</button>
    </div> : <div class="file-line">
      <span>{saved ? 'В медиатеке · Треки' : p.heard ? 'Сохранить эту запись?' : 'Сначала послушай запись'}</span>
      <button class="btn main" disabled={saved || !p.heard || waiting || !!p.problem || !!S.importing}
        onClick={() => download(p)}>{saved ? <I.Check size={17} /> : <I.Download size={17} />}
        {saved ? 'Скачано' : S.transfer?.track.id === t.id ? 'Загрузка…' : p.file ? 'Сохранить' : 'Скачать'}</button>
    </div>}
    {t.licenseUrl && /^https:\/\/creativecommons\.org\//.test(t.licenseUrl) && <a class="source-license" href={t.licenseUrl} target="_blank" rel="noopener noreferrer">{t.license}</a>}
    {!p.batch && (p.problem || p.saveError) && <>
      <p class="catalog-error" role="alert">{p.problem || p.saveError}</p>
      <div class="catalog-recovery">
        {!p.file && <button class="link" onClick={()=>{p.close(); onFiles(t);}}>Искать ещё</button>}
        {!p.file && p.heard && p.saveError && <a class="link" href={t.stream} target="_blank" rel="noopener noreferrer" download={t.filename}>Открыть файл</a>}
        <OwnFile/>
      </div>
    </>}
  </>;
}

export function OnlinePlayer({ onFiles }) {
  const p = S.onlinePlayer;
  if (!p || p.native) return null;
  const t = p.track;
  return <section class="online-player glass" aria-label="Онлайн-плеер">
    <div class="row">
      <Badge t={t}/>
      <div class="row-text"><b title={label(t)}>{label(t)}</b><Provider t={t} /></div>
      {!p.file && <Bookmark t={t} />}
      <button class="icon" aria-label="Закрыть онлайн-плеер" onClick={p.batch?stopBatch:p.close}><I.Close size={21} /></button>
    </div>
    <OnlineVisual p={p} compact />
    {t.kind === 'embed' ? <>
      <iframe key={t.stream} src={t.stream} title={'Плеер ' + LABELS[t.source] + ' — ' + label(t)}
        height={t.source === 'youtube' ? 210 : t.source === 'apple' ? 175 : t.source === 'audius' ? 120 : t.source==='spotify' ? 84 : 150}
        allow="encrypted-media *; fullscreen *; clipboard-write *" referrerpolicy="strict-origin-when-cross-origin" />
      {t.source === 'apple' && <p class="fine">Без подписки Apple Music доступен отрывок.</p>}
    </> : <Stream key={t.stream} p={p} onFiles={onFiles} />}
  </section>;
}

export function Transfer() {
  const job = S.transfer;
  if (!job?.cancel) return null;
  const mb = n => (n / 1048576).toFixed(1).replace('.', ',');
  return <div class="importing glass web-progress">
    <div><b class="cut">{job.track.title}</b><small>{mb(job.size)}{job.total > 0 ? ' из ' + mb(job.total) : ''} МБ</small></div>
    <button class="icon" aria-label="Отменить загрузку" onClick={job.cancel}><I.Close size={19} /></button>
    {job.total > 0 && <i style={{transform:'scaleX(' + Math.min(job.size / job.total, 1) + ')'}} />}
  </div>;
}
