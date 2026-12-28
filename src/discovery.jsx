import { useLayoutEffect, useRef } from 'preact/hooks';
import { S, emit, library } from './store.js';
import { norm, time } from './text.js';
import * as I from './icons.jsx';
import { view, filterBy, search, listen, previewOwn, savedOnline, savedHere, results, download, toggleSave } from './discovery.js';
import { LABELS, SOURCES, FILES, available, pasted, downloadable } from './search-core.js';

import { ArtistCards, Artwork, hueFor, SortMenu, orderFor, ordered } from './catalog-ui.jsx';
import { OnlineVisual } from './online-visual.jsx';
import { matchQuality, localMatches, countText, playsOf } from './catalog-tools.js';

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
    <input class="hidden-input" type="file" accept="audio/*,.mp3,.m4a,.flac,.wav,.ogg,.opus,.aiff,.aac"
      onChange={e => { previewOwn(e.currentTarget.files?.[0]); e.currentTarget.value=''; }} /></label>;
}

function Filters({filter}) {
  const one = SOURCES.includes(filter);
  return <div class="catalog-filters chips" role="group" aria-label="Площадки и доступность">
    <button aria-pressed={filter==='all'} onClick={()=>filterBy('all')}>Все</button>
    <button aria-pressed={filter==='files'} onClick={()=>filterBy('files')}><I.Download size={16}/>Для скачивания</button>
    <label class={'source-select' + (one ? ' chosen' : '')}>
      <span class="cut">{one ? LABELS[filter] : 'Площадки'}</span><I.Down size={14}/>
      <select aria-label="Выбрать площадку" value={one ? filter : ''} onChange={e=>filterBy(e.currentTarget.value || 'all')}>
        <option value="">Все площадки</option>
        {SOURCES.filter(available).map(key=><option key={key} value={key}>{LABELS[key]}</option>)}
      </select>
    </label>
  </div>;
}

function Track({ t, onFiles, onArtist, scope }) {
  const full = downloadable(t);
  const active = S.onlinePlayer?.track.id === t.id;
  const playing = active && S.onlinePlayer.playing;
  const exists = !!savedHere(t);
  const sort = orderFor(scope);
  const mine = playsOf(t,S.onlineStats);
  const stat = sort === 'plays' && full ? 'У меня · ' + countText(mine)
    : Number.isSafeInteger(t.platformPlays) ? countText(t.platformPlays) + ' · ' + LABELS[t.source] : '';
  const info = [t.year, t.album && t.title !== t.album && t.album, t.duration > 0 && time(t.duration)].filter(Boolean);
  return <li class={'catalog-row' + (active ? ' active' : '')}>
    <div class="row">
      <div class="row-main catalog-main">
        <button class="catalog-image" onClick={()=>listen(t)} aria-label={'Слушать — ' + label(t)}><Badge t={t} /></button>
        <span class="row-text">
          <button class="result-name" title={t.title} onClick={()=>listen(t)}>{t.title}</button>
          {t.artist && !['Wikimedia Commons','National Jukebox','Various Artists'].includes(t.artist) && onArtist ? <button class="result-artist" onClick={()=>onArtist(t.artist)}>{t.artist}</button> :
             t.artist && <span>{t.artist}</span>}
          {!!(stat || info.length) && <small>{[stat, info.join(' · ')].filter(Boolean).join(' · ')}</small>}
        </span>
      </div>
      <button class="icon catalog-play" aria-label={(playing ? 'Пауза' : full ? 'Прослушать запись' : 'Открыть плеер') + ' — ' + label(t)}
        onClick={() => listen(t)}>{playing ? <I.Pause size={18} /> : <I.Play size={18} />}</button>
      <Bookmark t={t} />
    </div>
    <div class="catalog-footer">
      <Provider t={t} />
      {full ? <button class="file-offer" onClick={() => listen(t)} aria-label={"Послушать запись — " + label(t)}><I.Download size={15} />
        {exists ? 'Скачано' : t.filename.split('.').pop().toUpperCase() + ' · ' + (t.license === 'Public domain' ? t.source === 'loc' ? 'PD США' : 'PD' : t.license)}</button>
        : (t.artist && <button class="file-offer" onClick={() => onFiles(t)}><I.Search size={15} />Найти файл</button>)}
    </div>
  </li>;
}

export function CatalogTracks({ list, onFiles, onArtist, scope = 'profile' }) {
  const sorted = ordered(list,scope);
  const sort = orderFor(scope);
  return <>
    {sort === 'popular' && <p class="fine catalog-note">Сначала треки с большим числом прослушиваний на площадке. Если счётчик недоступен, трек попадёт в конец списка.</p>}
    {['plays','recent'].includes(sort) && <p class="fine catalog-note">Учитываются прослушивания в плеере Hollow. Внешние виджеты не передают статистику.</p>}
    <ul class="catalog-list">{sorted.map(t => <Track t={t} onFiles={onFiles} key={t.id} onArtist={onArtist} scope={scope} />)}</ul>
  </>;
}

export function OnlineLibrary({ query, onFind, onFiles, onArtist }) {
  const q = norm(query), saved = savedOnline();
  const list = saved.filter(t => !q || norm([t.title, t.artist, t.album, LABELS[t.source]].join(' ')).includes(q));
  return <>
    <div class="head small"><span>Онлайн · {list.length}</span>
      <button class="link" onClick={() => onFind(query)}>Искать музыку</button></div>
    {!saved.length ? <p class="none">Нажми «+» у результата поиска, чтобы слушать его здесь. Скачанные файлы попадают в «Треки».</p>
      : !list.length ? <p class="none">Совпадений нет.</p> : <>
        <div class="head small"><span>Сохранённые</span><SortMenu scope="saved"/></div>
        <CatalogTracks list={list} onFiles={onFiles} onArtist={onArtist} scope="saved" /></>}
  </>;
}

export function SearchTab({ onSaved, onFiles, onArtist, localList }) {
  const box = useRef();
  const { query, text, pending, groups, filter, problem, recent } = view;
  const list = results(), link = pasted(query);
  const failed = view.sources.filter(k => groups[k]?.error);
  const visible = k => filter === 'all' || (filter === 'files' && FILES.includes(k)) || filter === k;
  const waiting = pending.filter(visible);
  const files = filter === 'files' || FILES.includes(filter);
  const own = files && !link ? localMatches(library(),query,view.wanted) : [];
  const noExact = view.wanted && !list.some(t => matchQuality(t,view.wanted) >= 9);
  const retry = () => text.trim() === query ? search(query, filter,view.shorter,view.wanted) : search(text,filter);
  const submit = e => { e.preventDefault(); const q = box.current?.value ?? view.text; box.current?.blur(); search(q, view.filter); };
  return <>
    <div class="head top"><h1>Поиск</h1>
      <button class="link saved-jump" onClick={onSaved}><I.Library size={18} />Онлайн · {savedOnline().length}</button></div>
    <form class="catalog-search" onSubmit={submit} role="search">
      <label class="search"><I.Search size={20} /><input type="search" ref={box} placeholder="Песня или артист"
        aria-label="Поиск музыки" value={text} onInput={e => { view.text = e.currentTarget.value; emit(); }}
        enterkeyhint="search" autocomplete="off" maxlength={1024} /></label>
      <button type="submit" class="btn main" disabled={!text.trim()}>Найти</button>
    </form>
    {(!link || text.trim() !== query) && <Filters filter={filter} />}
    {!query && !problem && <>
      <section class="catalog-intro">
        <div class="catalog-guide">
          <h2>{filter === 'files' || FILES.includes(filter) ? 'Выбери запись' : 'Слушай онлайн'}</h2>
          <p>{filter === 'files' || FILES.includes(filter) ? 'Сначала послушай найденный файл. Если это нужная версия, нажми «Скачать».' : 'Нажми «+» у трека, чтобы сохранить его в медиатеке.'}</p>
        </div>
        <img src="ghost.webp" alt="" draggable={false} />
      </section>
      <h2>{recent.length ? 'Недавние запросы' : 'Попробуй найти'}</h2>
      <div class="chips search-suggestions">{(recent.length ? recent : ['Chopin', 'Джаз', 'Bach', 'Ambient']).map(s =>
        <button key={s} onClick={() => search(s, filter)}><I.Search size={16} /><span class="cut">{s}</span></button>)}</div>
      <p class="fine catalog-tip">Можно вставить ссылку на трек из Apple Music или Deezer. Для офлайна выбери «Для скачивания» и послушай найденную версию.</p>
    </>}
    {own.length > 0 && <>
      <h2>Уже на устройстве</h2>
      <p class="fine catalog-note">Нажми «…» у записи и выбери «Сохранить копию в файлы».</p>
      {localList(own)}
    </>}
    {problem && <p class="notice" role="alert">{problem}</p>}
    {problem && <OwnFile/>}
    {query && !problem && <>
      {view.tried?.length > 0 && <p class="fine catalog-note">Другие запросы · {view.tried.map(q => '«' + q + '»').join(', ')}</p>}
      {list.length > 0 && !files && !link && <ArtistCards items={list} query={query} onArtist={onArtist} />}
      <div class="head small catalog-count" role="status" aria-live="polite">
        <span>{list.length ? 'Найдено · ' + list.length : waiting.length ? 'Ищу музыку…' : 'Нет совпадений'}</span>
        {list.length > 0 && <SortMenu scope="search" />}
      </div>
      {waiting.length > 0 && <p class="fine catalog-note busy">Ищу · {waiting.map(k => LABELS[k]).join(', ')}</p>}
      {files && (list.length > 0 || !waiting.length) && <div class="file-options">
        <p>{!waiting.length && (!list.length || noExact)
          ? (list.length ? 'Нашлись другие версии. Проверь исполнителя и звучание.' : own.length ? 'Других файлов в сети не нашлось.' : 'Файл для скачивания не найден. Можно выбрать свою копию с устройства или из облака.')
          : 'Сначала послушай запись. Если версия подходит, нажми «Скачать».'}</p>
        <OwnFile />
      </div>}
      {failed.some(visible) && <div class="catalog-fail">
        <span>Нет ответа · {failed.filter(visible).map(k => LABELS[k]).join(', ')}</span>
        <button class="link" onClick={retry}>Повторить</button></div>}
      {!waiting.length && !list.length && !files && <div class="file-options">
        <p>Совпадений нет. Проверь написание или выбери свою копию.</p>
        <OwnFile />
      </div>}
      {!waiting.length && files && view.shorter && query !== view.shorter && !view.tried?.includes(view.shorter) &&
        <button class="link search-elsewhere" onClick={() => search(view.shorter, 'files')}><I.Search size={16} />Искать только по названию</button>}
      {list.length > 0 && <CatalogTracks list={list} onFiles={onFiles} onArtist={onArtist} scope="search" />}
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
    <div class="file-line">
      <span>{saved ? 'В медиатеке · Треки' : p.heard ? 'Сохранить эту запись?' : 'Сначала послушай запись'}</span>
      <button class="btn main" disabled={saved || !p.heard || waiting || !!p.problem || !!S.importing}
        onClick={() => download(p)}>{saved ? <I.Check size={17} /> : <I.Download size={17} />}
        {saved ? 'Скачано' : S.transfer?.track.id === t.id ? 'Загрузка…' : p.file ? 'Сохранить' : 'Скачать'}</button>
    </div>
    {t.licenseUrl && /^https:\/\/creativecommons\.org\//.test(t.licenseUrl) && <a class="source-license" href={t.licenseUrl} target="_blank" rel="noopener noreferrer">{t.license}</a>}
    {(p.problem || p.saveError) && <>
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
  if (!p) return null;
  const t = p.track;
  return <section class="online-player glass" aria-label="Онлайн-плеер">
    <div class="row">
      <Badge t={t}/>
      <div class="row-text"><b title={label(t)}>{label(t)}</b><Provider t={t} /></div>
      {!p.file && <Bookmark t={t} />}
      <button class="icon" aria-label="Закрыть онлайн-плеер" onClick={p.close}><I.Close size={21} /></button>
    </div>
    <OnlineVisual p={p} compact />
    {t.kind === 'embed' ? <>
      <iframe key={t.stream} src={t.stream} title={'Плеер ' + LABELS[t.source] + ' — ' + label(t)}
        height={t.source === 'apple' ? 175 : t.source === 'audius' ? 120 : 150}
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
