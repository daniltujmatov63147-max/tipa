import { useLayoutEffect, useRef } from 'preact/hooks';
import { S, emit } from './store.js';
import { norm, time } from './text.js';
import * as I from './icons.jsx';
import { view, filterBy, search, listen, savedOnline, savedHere, results, download, toggleSave } from './discovery.js';
import { LABELS, SOURCES, FILES, pasted, downloadable } from './search-core.js';

const filters = [['all', 'Все'], ['files', 'Для скачивания'], ...SOURCES.map(s => [s, s === 'commons' ? 'Wikimedia' : LABELS[s]])];
const label = t => t.artist ? t.artist + ' — ' + t.title : t.title;
const isSaved = t => S.onlineTracks.some(x => x.id === t.id);

function Badge({ t }) {
  const hue = Array.from(t.id).reduce((a,c) => (a * 31 + c.codePointAt(0)) % 360, 0);
  return <span aria-hidden="true" class="catalog-cover" style={{ '--art-hue': hue }}>
    <i /><span>{(t.artist || t.title).slice(0, 1).toUpperCase()}</span></span>;
}

function Bookmark({ t }) {
  const saved = isSaved(t);
  const title = (saved ? 'Убрать из онлайн-медиатеки' : 'Добавить в онлайн-медиатеку') + ' — ' + label(t);
  return <button class={'icon pin-track' + (saved ? ' selected' : '')} title={title} aria-label={title} aria-pressed={saved}
    disabled={view.writing} onClick={() => toggleSave(t)}>{saved ? <I.Check size={21} /> : <I.Plus size={21} />}</button>;
}

const Provider = ({ t }) => <a href={t.page} target="_blank" rel="noopener noreferrer" class="catalog-source">
  {LABELS[t.source]}<I.External size={14} /></a>;

function Track({ t, onFiles }) {
  const full = downloadable(t);
  const active = S.onlinePlayer?.track.id === t.id;
  const playing = active && S.onlinePlayer.playing;
  const exists = !!savedHere(t);
  const info = [t.artist, t.album && t.title !== t.album && t.album, t.duration > 0 && time(t.duration)].filter(Boolean);
  return <li class={'catalog-row' + (active ? ' active' : '')}>
    <div class="row">
      <button class="row-main" onClick={() => listen(t)} aria-label={(playing ? 'Пауза' : 'Слушать') + ' — ' + label(t)}>
        <Badge t={t} />
        <span class="row-text"><b title={t.title}>{t.title}</b><span>{info.join(' · ') || LABELS[t.source]}</span></span>
      </button>
      <button class="icon catalog-play" aria-label={(playing ? 'Пауза' : full ? 'Прослушать запись' : 'Открыть плеер') + ' — ' + label(t)}
        onClick={() => listen(t)}>{playing ? <I.Pause size={18} /> : <I.Play size={18} />}</button>
      <Bookmark t={t} />
    </div>
    <div class="catalog-footer">
      <Provider t={t} />
      {full ? <button class="file-offer" onClick={() => listen(t)} aria-label={"Послушать запись — " + label(t)}><I.Download size={15} />
        {exists ? 'Скачано' : t.filename.split('.').pop().toUpperCase() + ' · ' + (t.license === 'CC0' ? 'CC0' : 'PD')}</button>
        : (t.artist && <button class="file-offer" onClick={() => onFiles(t)}><I.Search size={15} />Найти файл</button>)}
    </div>
  </li>;
}

function Tracks({ list, onFiles }) {
  return <ul class="catalog-list">{list.map(t => <Track t={t} onFiles={onFiles} key={t.id} />)}</ul>;
}

export function OnlineLibrary({ query, onFind, onFiles }) {
  const q = norm(query), saved = savedOnline();
  const list = saved.filter(t => !q || norm([t.title, t.artist, t.album, LABELS[t.source]].join(' ')).includes(q));
  return <>
    <div class="head small"><span>Онлайн · {list.length}</span>
      <button class="link" onClick={() => onFind(query)}>Искать музыку</button></div>
    {!saved.length ? <p class="none">Нажми «+» у результата поиска, чтобы слушать его здесь. Скачанные файлы попадают в «Треки».</p>
      : !list.length ? <p class="none">Совпадений нет.</p> : <Tracks list={list} onFiles={onFiles} />}
  </>;
}

export function SearchTab({ onSaved, onFiles }) {
  const box = useRef();
  const { query, text, pending, groups, filter, problem, recent } = view;
  const list = results(), link = pasted(query);
  const failed = view.sources.filter(k => groups[k]?.error);
  const visible = k => filter === 'all' || (filter === 'files' && FILES.includes(k)) || filter === k;
  const waiting = pending.filter(visible);
  const retry = () => search(text || query, filter);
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
    {(!link || text.trim() !== query) && <div class="catalog-filters chips" role="group" aria-label="Площадки и доступность">
      {filters.map(([k, title]) => <button key={k} aria-pressed={filter === k} onClick={() => filterBy(k)}>
        {k === 'files' && <I.Download size={16} />}{title}</button>)}
    </div>}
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
    {problem && <p class="notice" role="alert">{problem}</p>}
    {query && !problem && <>
      <div class="head small catalog-count" role="status" aria-live="polite">
        <span>{list.length ? 'Найдено · ' + list.length : waiting.length ? 'Ищу музыку…' : 'Нет совпадений'}</span>
        {waiting.length > 0 && <span class="busy">{waiting.map(k => LABELS[k]).join(' · ')}</span>}
      </div>
      {filter === 'files' && <p class="fine catalog-note">Сравни исполнителя и звучание. В архивах могут быть другие версии. PD — общественное достояние.</p>}
      {failed.some(visible) && <div class="catalog-fail">
        <span>Нет ответа · {failed.filter(visible).map(k => LABELS[k]).join(', ')}</span>
        <button class="link" onClick={retry}>Повторить</button></div>}
      {!waiting.length && !list.length && !failed.some(visible) && <p class="none">
        {filter === 'files' ? 'Свободной записи с таким названием не нашлось. Попробуй убрать имя исполнителя или указать оригинальное название.'
          : 'Проверь написание или попробуй другой запрос.'}</p>}
      {!waiting.length && filter === 'files' && view.shorter && query !== view.shorter &&
        <button class="link search-elsewhere" onClick={() => search(view.shorter, 'files')}><I.Search size={16} />Искать только по названию</button>}
      {list.length > 0 && <Tracks list={list} onFiles={onFiles} />}
    </>}
  </>;
}

function Stream({ p }) {
  const box = useRef();
  useLayoutEffect(() => {
    const node = box.current;
    node.append(p.audio);
    return () => { if (p.audio.parentNode === node) p.audio.remove(); };
  }, [p]);
  const t = p.track, saved = !!savedHere(t), waiting = !!S.transfer;
  return <>
    <div class="listen-controls" ref={box} />
    <div class="file-line">
      <span>{saved ? 'В медиатеке · Треки' : p.heard ? 'Сохранить эту запись?' : 'Сначала послушай запись'}</span>
      <button class="btn main" disabled={saved || !p.heard || waiting || !!p.problem || !!S.importing}
        onClick={() => download(p)}>{saved ? <I.Check size={17} /> : <I.Download size={17} />}
        {saved ? 'Скачано' : S.transfer?.track.id === t.id ? 'Загрузка…' : 'Скачать'}</button>
    </div>
    {(p.problem || p.saveError) && <p class="catalog-error" role="alert">{p.problem || p.saveError}</p>}
  </>;
}

export function OnlinePlayer() {
  const p = S.onlinePlayer;
  if (!p) return null;
  const t = p.track;
  return <section class="online-player glass" aria-label="Онлайн-плеер">
    <div class="row">
      <div class="row-text"><b title={label(t)}>{label(t)}</b><Provider t={t} /></div>
      <Bookmark t={t} />
      <button class="icon" aria-label="Закрыть онлайн-плеер" onClick={p.close}><I.Close size={21} /></button>
    </div>
    {t.kind === 'embed' ? <>
      <iframe key={t.stream} src={t.stream} title={'Плеер ' + LABELS[t.source] + ' — ' + label(t)}
        height={t.source === 'apple' ? 175 : t.source === 'audius' ? 120 : 150}
        allow="encrypted-media *; fullscreen *; clipboard-write *" referrerpolicy="strict-origin-when-cross-origin" />
      {t.source === 'apple' && <p class="fine">Без подписки Apple Music доступен отрывок.</p>}
    </> : <Stream key={t.stream} p={p} />}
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
