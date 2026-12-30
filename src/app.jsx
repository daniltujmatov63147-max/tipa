import { render } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import * as db from './db.js';
import { S, emit, load, library, current, toast, saveKv, updateTrack, saveAlbum, deleteAlbum, dropCover, followTabs } from './store.js';
import * as player from './player.js';
import { ACCEPT, droppedFiles } from './audio-file.js';
import * as A from './actions.js';
import { squareImage } from './import.js';
import { NewsTab } from './news.jsx';
import { refreshFeed } from './feed.js';
import { norm, time } from './text.js';
import { followed } from './news.js';
import { downloadable } from './search-core.js';
import { genreProfileTracks, savedGenreTracks } from './genre-ui.jsx';
import { fileTarget, artistId, artistGroups, countText, playsOf } from './catalog-tools.js';
import { ArtistFace, ArtistCards, SortMenu, orderFor, ordered, JamendoAccess } from './catalog-ui.jsx';
import { web, onWidget, canNext } from './web-player.js';
import { Sound } from './sound-ui.jsx';
import { SleepSheet, sleepText } from './sleep.jsx';
import { Car } from './car.jsx';
import { peek } from './peek.js';
import { PeekCard } from './peek-card.jsx';
import { useGestures, heartAt } from './gestures.js';
import { watchDevices } from './devices.js';
import { YouTubeAccess } from './youtube-ui.jsx';
import { onlineSongs, playSong, queueSong } from './songs.js';
import { songId } from './playlist-model.js';
import { WebCover, WebNow, WebQueue, YouTubeNow, AppleAccess } from './web-ui.jsx';
import { OnlineVisual } from './online-visual.jsx';
import { mainArtist } from './text.js';
import { useStore, Cover, TrackCover, Lazy, Sheet, Ghost, Wave } from './ui.jsx';
import { Backdrop } from './backdrop.jsx';
import { applyUpdate, built, checkUpdate, resumeAfterUpdate, watchUpdates } from './update.js';
import { Lyrics } from './lyrics.jsx';
import { forgetLyrics, loadLyrics } from './lyrics.js';
import { DJ_MOODS } from './shuffle.js';
import { MOODS, energyOf, learnMoods, moodOf } from './mood.js';
import { ComputerHint, LinkBar, LinkSettings, Pair } from './link.jsx';
import { start as startLink } from './link.js';
import { refract } from './glass.js';
import { Segments, TabOrder, useDrop } from './liquid.jsx';
import { lookOf, yearOf } from './years.js';
import { RailTools, useRail } from './rail.jsx';
import { usePager } from './pager.js';
import { createSpring, tracker } from './motion.js';
import { hand } from './morph.js';
import { AwardSheet, AwardsPage, DnaPage, MatchPage, MemoForm, MemoriesPage, Party, YouHome } from './you.jsx';
import { addFriend, loadYou } from './you.js';
import * as I from './icons.jsx';
import { onSongMenu, SearchTab, OnlineLibrary, OnlinePlayer, Transfer, CatalogTracks } from './discovery.jsx';
import { RoomPicker, RoomScene } from './rooms.jsx';
import { roomNow } from './room-list.js';
import { ShelfButton, ShelfOver, ShelfView, shelfSheet } from './shelf.jsx';
import { TransferTab } from './transfer-ui.jsx';
import { T, showSaved, reset, openLink, resumeSpotify, listenToHelper } from './transfer-state.js';
import { Friends } from './friends.jsx';
import { LetterPage, TapeMaker } from './letter-page.jsx';
import { PartyPage, peopleWord } from './party-page.jsx';
import { addSongs } from './party.js';
import { rereadTags } from './tags.js';
import { hideAway, startHandoff, takeAway } from './handoff.js';
import { readLink } from './letter.js';
import { songOf } from './share-songs.js';
import { nameFor, search, results, savedOnline, listen, resetSearch, hasSearch } from './discovery.js';

const { tracksWord } = A;
onWidget(listen);
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const STANDALONE = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
if (IOS && STANDALONE) document.documentElement.dataset.app = 'ios';
const WIDE = matchMedia('(min-width: 900px)');
const PHONE = IOS || /Android/.test(navigator.userAgent);
const byTitle = (a, b) => a.title.localeCompare(b.title, 'ru');
const ids = (ts) => ts.map((t) => t.id);

/* ---------- Навигация: страницы лежат в истории, поэтому работает свайп назад ---------- */

const route = () => history.state?.route || { tab: 'listen' };
const keyOf = (r) => (r.page ? `${r.page.type}:${r.page.id || ''}` : r.tab);
const pageBox = () => document.querySelector('.scroll[data-on]');
const tops = new Map(); // где остановились на каждой странице
// Вкладки меняются на месте, а страницы альбомов и исполнителей ложатся в историю: «назад» закрывает их.
const go = (r, replace) => {
  if (r.page) tops.delete(keyOf(r));
  history[replace ? 'replaceState' : 'pushState']({ route: r }, '');
  emit();
};
addEventListener('popstate', () => emit());

// Одна прокручиваемая страница. Помнит своё место; длинный список дорисовывается порциями, поэтому пробуем несколько кадров.
function Panel({ id, on, tab, children }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const box = ref.current, y = tops.get(id) || 0;
    if (!y) return;
    let tries = 30, raf = 0;
    const stop = () => { tries = 0; };
    box.addEventListener('touchstart', stop, { passive: true });
    box.addEventListener('wheel', stop, { passive: true });
    const place = () => { if (tries-- <= 0) return; box.scrollTop = y; if (Math.abs(box.scrollTop - y) > 1) raf = requestAnimationFrame(place); };
    place();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div class="scroll" data-scroll data-page={id} data-on={on ? '' : undefined} inert={!on} ref={ref} onScroll={(e) => { if (e.target === ref.current) tops.set(id, ref.current.scrollTop); }}>
      <main class={S.onlinePlayer && !web() ? 'with-online' : web() || current() ? 'with-mini' : ''} data-tab={tab} data-transfer={S.transfer ? 'yes' : undefined}>{children}</main>
    </div>
  );
}
// Ссылка от друга: кассета или приглашение в комнату. Гостю на iPhone не показываем просьбу сначала поставить приложение.
let guest = false;
const followLink = (l) => openPage(l.kind === 'party' ? { type: 'party', id: l.key } : { type: 'letter', id: (l.key || l.data).slice(0, 40), link: l });
function takeLink() {
  const l = readLink(location.hash);
  if (!l) return;
  guest = true;
  history.replaceState(history.state, '', location.pathname + location.search);
  followLink(l);
}
addEventListener('hashchange', takeLink);
const openTape = (tracks, title) => { if (tracks) S.tapeSongs = { songs: tracks.slice(0, 60).map((t) => ({ id: t.id, song: songOf(t) })).filter((x) => x.song), title }; openPage({ type: 'tape' }); };
const openPage = (page) => go({ tab: route().tab, page });
const goBack = () => (history.length > 1 ? history.back() : go({ tab: 'library' }, true));

let ui = { now: false, words: false, queue: false, sleep: false, car: false, eq: false, menu: null, pick: null, edit: null, name: null, song: null, mood: false, memo: null };
const show = (patch) => { ui = { ...ui, ...patch }; emit(); };
player.hooks.show = (value) => show({ now: value });
onSongMenu((t) => show({ song: t }));
const expand = value => {
  const p=web();
  if (p) {p.expanded=value;emit();}
  else show({now:value});
};
// t: песня или прежняя запись о ней, id: какую запись меняем.
const openMemo = (t, id) => show({ memo: { t, id } });
function openMusicSettings() {
  tops.delete('settings');
  go({tab:'settings'});
  requestAnimationFrame(()=>document.getElementById('music-access')?.scrollIntoView?.({block:'center'}));
}

/* ---------- Общие части ---------- */

function FileButton({ class: cls, children, albumId }) {
  return (
    <label class={cls}>
      {children}
      <input type="file" multiple accept={ACCEPT} class="hidden-input"
        onChange={(e) => { A.addFiles(e.currentTarget.files, albumId); e.currentTarget.value = ''; }} />
    </label>
  );
}

function Row({ t, onPlay, menu, note }) {
  const on = current()?.id === t.id;
  return (
    <li class={`row ${on ? 'on' : ''}`}>
      <button class="row-main" onClick={onPlay} {...peek(t)}>
        <TrackCover t={t} />
        <span class="row-text">
          <b>{t.title}</b>
          <span>{t.artist || 'Неизвестный исполнитель'}</span>
          {note && <small class="library-note">{note}</small>}
        </span>
        {on && <Bars live={S.playing} />}
      </button>
      <button class="icon" aria-label={`Действия: ${t.title}`} onClick={() => show({ menu: { id: t.id, ...menu } })}><I.More size={20} /></button>
    </li>
  );
}
const Bars = ({ live }) => <span class={`bars ${live ? 'live' : ''}`} aria-hidden="true"><i /><i /><i /></span>;

const trackNote = (t, order) => ({
  plays: countText(t.plays || 0),
  recent: t.lastPlayed ? new Date(t.lastPlayed).toLocaleDateString('ru') : 'Ещё не слушал',
  duration: time(t.duration), long: time(t.duration), year: t.born || t.year || '',
})[order];
function TrackList({ tracks, title, menu, order }) {
  const all = ids(tracks);
  return (
    <ul class="rows">
      <Lazy items={tracks} render={(t) => (
        <Row key={t.id} t={t} menu={menu} note={order && trackNote(t, order)} onPlay={() => player.play(all, { startId: t.id, title })} />
      )} />
    </ul>
  );
}

function PlayBar({ tracks, title }) {
  if (!tracks.length) return null;
  return (
    <div class="playbar">
      <button class="btn main" onClick={() => player.play(ids(tracks), { title, shuffle: true })}><I.Shuffle size={20} />Умный шаффл</button>
      <button class="btn" onClick={() => player.play(ids(tracks), { title, shuffle: false })}><I.Play size={18} />По порядку</button>
    </div>
  );
}

/* ---------- Слушать ---------- */

// Прозрачная кнопка поверх дьяволёнка: пауза и пуск. Если ничего не выбрано, включает всю музыку.
function Poke({ later }) {
  const p = web(), playing = p ? p.playing : S.playing;
  const tap = () => { if (p) p.toggle(); else if (current()) player.toggle(); else player.play(library().map((t) => t.id), { title: 'Вся музыка', shuffle: true }); };
  return <button class={`poke at-${S.still ? 'wave' : lookOf(current())}`} aria-label={playing ? 'Дьяволёнок: пауза' : 'Дьяволёнок: играть'} onClick={(e) => { if (!later || !e.detail) tap(); }} />;
}

function Listen() {
  const all = library();
  const online = S.onlinePlayer || (S.preview?.state === 'on' && S.preview);
  if (!all.length && !online) return <Empty />;
  const old = all.filter((t) => t.lastPlayed && Date.now() - t.lastPlayed > 21 * 864e5).sort((a, b) => a.lastPlayed - b.lastPlayed);
  const fresh = all.filter((t) => !t.plays && !t.skips);
  const liked = all.filter((t) => t.liked);
  const often = all.filter((t) => t.plays > 1).sort((a, b) => b.plays - a.plays);
  const room = roomNow();
  return (
    <>
      <h1 class="sr">Слушать</h1>
      {!room && <Backdrop online={online?.track} />}
      <section class="hero">
        {room ? <div class="stage room-stage"><RoomScene room={room.id} online={online || null} idle={ui.now || web()?.expanded}><Poke /></RoomScene></div>
          : online ? <div class="now-scene"><OnlineVisual p={online} idle={ui.now || web()?.expanded} />{web() && <Poke />}</div> : <div class="stage"><Wave idle={ui.now} ghost />{(S.still || lookOf(current()) === 'wave') && <Ghost />}<Poke /></div>}
        {online ? <><h2>{online.track.title}</h2><p class="dim">{online.track.artist || 'Сейчас в плеере'}</p></>
          : <><h2>Вся музыка</h2><p class="dim">{onlineSongs().length ? `${all.length} на устройстве, ещё ${onlineSongs().length} онлайн` : tracksWord(all.length)}</p></>}
        {web() ? <button class="btn main open-now" onClick={()=>expand(true)}><I.Disc size={20}/>Открыть плеер</button> : <PlayBar tracks={all} title="Вся музыка" />}
        <button class="search find" onClick={() => openPage({ type: 'room' })}><I.Room size={20} />Комната и полка</button>
        <button class="search find" onClick={() => findMusic()}><I.Search size={20} />Найти музыку в сети</button>
        <button class="search find" onClick={() => openTransfer()}><I.Migrate size={20} />Перенести плейлист</button>
        <FileButton class="search find"><I.Plus size={20} />Добавить файлы с устройства</FileButton>
        {all.length > 5 && <button class={`btn dj ${S.dj ? 'lit' : ''}`} onClick={() => (S.dj ? show({ mood: true }) : player.startDj())}><I.Disc size={26} /><span><b>Диджей</b><small>{S.dj && player.djLine() ? player.djLine() : 'Сам выбирает музыку и меняет настроение'}</small></span></button>}
        {S.listening && <p class="dim fine" role="status">Узнаю настроение треков: {S.listening.done} из {S.listening.total}</p>}
      </section>
      <Friends onTape={() => openTape()} onParty={() => openPage({ type: 'party' })} onLink={followLink} />
      <ComputerHint onPair={() => show({ pair: true })} />
      <YouHome openPage={openPage} onMemo={openMemo} />
      <Shelf title="Любимое" tracks={liked} />
      <Shelf title="Часто слушаешь" tracks={often} />
      <Shelf title="Давно не включал" tracks={old} />
      <Shelf title="Ещё не слушал" tracks={fresh} />
    </>
  );
}

function Shelf({ title, tracks }) {
  if (!tracks.length) return null;
  return (
    <section>
      <div class="head"><h2>{title}</h2>
        <button class="link" onClick={() => player.play(ids(tracks), { title, shuffle: true })}>Включить</button></div>
      <ul class="shelf">
        {tracks.slice(0, 20).map((t) => (
          <li key={t.id}><button onClick={() => player.play(ids(tracks), { startId: t.id, title })}>
            <TrackCover t={t} /><b>{t.title}</b><span>{t.artist || 'Неизвестный'}</span>
          </button></li>
        ))}
      </ul>
    </section>
  );
}

function Empty() {
  return (
    <div class="empty">
      <Mark />
      <h1>Загрузи свою музыку</h1>
      {PHONE ? <p>Выбери аудиофайлы на телефоне, в iCloud Drive или на другом подключённом диске. Они сохранятся внутри приложения и будут играть без интернета.</p>
        : <p>{S.link ? 'Открой Hollow Music на iPhone, и треки начнут появляться здесь.' : 'Если она уже есть в Hollow Music на iPhone, её можно перенести сюда целиком. Или выбери файлы на компьютере.'}</p>}
      <div class="playbar">
        {!PHONE && !S.link && <button class="btn main" onClick={() => show({ pair: true })}>Взять музыку с iPhone</button>}
        <FileButton class={PHONE ? 'btn main' : 'btn'}><I.Plus size={20} />Выбрать файлы</FileButton>
      </div>
      <button class="btn" onClick={() => findMusic()}><I.Search size={20} />Найти музыку онлайн</button>
      <button class="link" onClick={() => openTransfer()}>Перенести плейлист</button>
      {!!(S.onlineTracks.length || S.playlists.length || S.genrePlaylists.length) && <button class="link" onClick={openOnline}>Мои онлайн-треки</button>}
      <Friends onTape={() => openTape()} onParty={() => openPage({ type: 'party' })} onLink={followLink} />
      <p class="fine">Подходят MP3, M4A, FLAC, WAV и AAC. Можно отметить сразу много файлов.{PHONE && ' Потом эту же музыку можно слушать и на компьютере: он подключается в «Настройках».'}</p>
    </div>
  );
}
const Mark = () => <img class="mark" src="hollow-192.png" alt="" />;

/* ---------- Медиатека ---------- */

function groupBy(tracks, key) {
  const m = new Map();
  for (const t of tracks) { const k = key(t); if (k) m.has(k) ? m.get(k).push(t) : m.set(k, [t]); }
  return m;
}
const albumKey = (t) => norm(t.album);
const inAlbumOrder = (a, b) => a.disc - b.disc || a.no - b.no || byTitle(a, b);

const libView = { seg: 'tracks', q: '', where: 'all' };
const setLib = (p) => { Object.assign(libView, p); emit(); };

function openTransfer(list, link) {
  if (!T.busy) {
    if (list) showSaved(list);
    else if (link) { reset();openLink(link); }
    tops.delete('transfer:');
  }
  if (!onTransfer()) openPage({ type: 'transfer' });
  pageBox()?.scrollTo(0, 0);
}
const onTransfer = () => route().page?.type === 'transfer';

// Поиск и перенос это страницы поверх вкладки: внизу остаются четыре вкладки и диджей ровно посередине.
const onSearch = () => route().page?.type === 'search';
function findMusic(query, filter, shorter, wanted) {
  if (!onSearch()) openPage({ type: 'search' });
  if (query?.trim()) search(query, filter, shorter, wanted);
  else resetSearch();
  pageBox()?.scrollTo(0, 0);
}
const findFile = track => {
  const t=fileTarget(track);
  if (downloadable(track)) t.exclude=track.stream;
  findMusic(nameFor(t), 'files', t.title, t);
};
const openArtist = name => openPage({type:'profile', id:norm(mainArtist(name)), name:mainArtist(name)});
function openOnline() {
  setLib({ seg: 'online', q: '' });
  go({ tab: 'library' });
}

function LibraryTab() {
  const { seg, q } = libView;
  const all = library();
  if (!all.length && !S.albums.length && !S.onlineTracks.length && !S.playlists.length && !S.genrePlaylists.length && seg !== 'online') return <Empty />;
  const nq = norm(q);
  const hit = (...s) => !nq || norm(s.join(' ')).includes(nq);
  return (
    <>
      <div class="head top"><h1>Медиатека</h1><span class="top-acts">
        <button class="icon" aria-label="Найти музыку в сети" onClick={() => findMusic()}><I.Search /></button>
        <FileButton class="icon solid"><I.Plus /><span class="sr">Добавить файлы</span></FileButton></span></div>
      <label class="search"><I.Search size={20} />
        <input type="search" placeholder="Трек, исполнитель, альбом" value={q} onInput={(e) => setLib({ q: e.currentTarget.value })} enterkeyhint="search" /></label>
      <Segments value={seg} onChange={(v) => setLib({ seg: v })} options={[['tracks', 'Треки'], ['albums', 'Альбомы'], ['artists', 'Артисты'], ['online', 'Онлайн']]} />
      {seg === 'online' && <OnlineLibrary onList={openTransfer} query={q} onFind={findMusic} onArtist={openArtist} onFiles={findFile} />}
      {seg !== 'online' && !!q.trim() && <button class="link search-elsewhere" onClick={() => findMusic(q)}><I.Search size={17} />Искать на площадках</button>}
      {seg === 'tracks' && <Tracks all={all} hit={hit} />}
      {seg === 'albums' && <Albums all={all} hit={hit} />}
      {seg === 'artists' && <Artists all={all} hit={hit} />}
    </>
  );
}


const WHERE = [['all', 'Все'], ['device', 'На устройстве'], ['online', 'Онлайн']];
function Tracks({ all, hit }) {
  const songs = onlineSongs(), where = songs.length ? libView.where : 'all';
  const pool = where === 'device' ? all : where === 'online' ? songs : [...all, ...songs];
  const list = ordered(pool.filter(t => hit(t.title, t.artist, t.album)), 'library');
  const order = orderFor('library');
  return (
    <>
      {songs.length > 0 && <div class="chips where" role="group" aria-label="Где лежит песня">{WHERE.map(([id, name]) => (
        <button key={id} aria-pressed={where === id} onClick={() => setLib({ where: id })}>{name}</button>))}</div>}
      <div class="head small"><span>{tracksWord(list.length)}</span>
        <SortMenu scope="library" /></div>
      {songs.length > 0 && <p class="fine where-count">{all.length} на устройстве, ещё {songs.length} онлайн</p>}
      {!list.length ? <p class="none">Ничего не нашлось</p> : !songs.length ? <TrackList tracks={list} title="Медиатека" order={order} />
        : <SongList list={list} title="Медиатека" order={order} />}
    </>
  );
}

// Файлы и онлайн-песни вместе: у каждой видно, где она.
function SongList({ list, title, order }) {
  return (
    <ul class="rows">
      <Lazy key={title + libView.where} items={list} render={(t) => {
        const extra = trackNote(t, order), play = () => playSong(t, list, title);
        if (!t.online) return <Row key={t.id} t={t} note={['На устройстве', extra].filter(Boolean).join(' · ')} onPlay={play} />;
        const p = web(), on = p?.requested.key === t.id;
        return (
          <li key={t.id} class={`row ${on ? 'on' : ''}`}>
            <button class="row-main" onClick={play} {...peek(t)}>
              <Cover />
              <span class="row-text"><b>{t.title}</b><span>{t.artist || 'Неизвестный исполнитель'}</span>
                <small class="library-note">{['Онлайн', t.duration > 0 && time(t.duration)].filter(Boolean).join(' · ')}</small></span>
              {on && <Bars live={p.playing} />}
            </button>
            <button class="icon" aria-label={`Действия: ${t.title}`} onClick={() => show({ song: t })}><I.More size={20} /></button>
          </li>
        );
      }} />
    </ul>
  );
}

// Свой файл для песни из комнаты. Теги могут не совпасть с названием, поэтому связываем напрямую.
async function ownFile(files, t) {
  const r = await A.addFiles(files.slice(0, 1));
  if (r.ids?.[0]) updateTrack(r.ids[0], { song: songId(t), at: Date.now() });
}

// Пять действий с очередью, одинаковые для файлов и онлайн-песен.
const QUEUE_ACTS = [['now', 'Включить сейчас', I.Play], ['next', 'Включить следующей', I.Next], ['album', 'После текущего альбома', I.Disc], ['end', 'В конец очереди', I.Queue], ['replace', 'Заменить очередь', I.Repeat]];
function QueueActs({ t, close }) {
  return <div class="queue-acts">{QUEUE_ACTS.map(([how, label, Icon]) => <button key={how} onClick={() => { close(); queueSong(t, how); }}><Icon size={20} />{label}</button>)}</div>;
}

function SongMenu({ t }) {
  if (!t) return null;
  const act = (f) => () => { show({ song: null }); f(); };
  const own = async (e) => {
    const files = [...e.currentTarget.files];
    e.currentTarget.value = '';
    show({ song: null });
    const r = await A.addFiles(files.slice(0, 1));
    // Теги файла могут не совпасть с названием в списке, поэтому связываем напрямую.
    if (r.ids?.[0]) updateTrack(r.ids[0], { song: songId(t), at: Date.now() });
  };
  const source = t.url || t.page;
  return (
    <>
      <div class="menu-head"><Cover /><span class="row-text"><b>{t.title}</b><span>{t.artist || 'Неизвестный исполнитель'}</span></span></div>
      <div class="menu">
        {S.jam && <button onClick={act(() => addSongs([t]))}>Добавить в общую комнату</button>}
        <QueueActs t={t} close={() => show({ song: null })} />
        <label>Загрузить свой файл<input type="file" accept={ACCEPT} class="hidden-input" onChange={own} /></label>
        <button onClick={act(() => openMemo(t))}>Записать воспоминание</button>
        <button onClick={act(() => findFile(t))}>Искать файл, который разрешено скачать</button>
        {t.artist && <button onClick={act(() => openArtist(t.artist))}>Карточка артиста</button>}
        {source && <a class="source-credit" href={source} target="_blank" rel="noopener noreferrer">Открыть оригинал<I.External size={16} /></a>}
      </div>
    </>
  );
}

function Albums({ all, hit }) {
  const liked = all.filter((t) => t.liked);
  const mine = S.albums.filter((a) => hit(a.name));
  const tagged = [...groupBy(all, albumKey)].filter(([, ts]) => hit(ts[0].album, ts[0].artist)).sort((a, b) => a[1][0].album.localeCompare(b[1][0].album, 'ru'));
  return (
    <>
      <h2>Мои альбомы</h2>
      <ul class="grid">
        <li><button onClick={() => show({ name: { title: 'Новый альбом', value: '', save: (v) => openPage({ type: 'mine', id: A.newAlbum(v).id }) } })}>
          <span class="cover new"><I.Plus size={34} /></span><b>Новый альбом</b><span>Собери свой</span></button></li>
        {hit('любимое') && <li><button onClick={() => openPage({ type: 'liked' })}>
          <span class="cover liked"><I.HeartOn size={40} /></span><b>Любимое</b><span>{tracksWord(liked.length)}</span></button></li>}
        {mine.map((a) => (
          <li key={a.id}><button onClick={() => openPage({ type: 'mine', id: a.id })}>
            <AlbumCover a={a} /><b>{a.name}</b><span>{tracksWord(a.ids.filter((id) => S.tracks.has(id)).length)}</span></button></li>
        ))}
      </ul>
      {tagged.length > 0 && <><h2>Из файлов</h2>
        <ul class="grid"><Lazy items={tagged} step={40} render={([k, ts]) => (
          <li key={k}><button onClick={() => openPage({ type: 'album', id: k })}>
            <TrackCover t={ts.find((t) => t.cover) || ts[0]} /><b>{ts[0].album}</b><span>{mainArtist(ts[0].artist)}</span></button></li>
        )} /></ul></>}
    </>
  );
}
function AlbumCover({ a, class: cls }) {
  const first = a.ids.map((id) => S.tracks.get(id)).find((t) => t?.cover);
  if (a.cover) return <Cover key={a.cover} id={a.id} has class={cls} />;
  return first ? <TrackCover t={first} class={cls} /> : <Cover class={cls} />;
}

function Artists({ all, hit }) {
  const items = [...all, ...onlineSongs(), ...savedGenreTracks()].filter(t => hit(t.artist));
  return <ArtistCards items={items} grid onArtist={openArtist}/>;
}

function Profile({ page }) {
  const all = library();
  const songs = ordered(onlineSongs().filter(t => !t.entry && artistId(t) === page.id), 'artist');
  const genreTracks=useMemo(genreProfileTracks,[page.id,S.genrePlaylists]);
  const items = [...all, ...results(), ...savedOnline(), ...genreTracks].filter(t => artistId(t) === page.id);
  const group = artistGroups(items)[0] || { name:page.name, id:page.id, tracks:[], albums:new Set() };
  const tracks = ordered(group.tracks.filter(t=>!t.source), 'artist');
  const online = group.tracks.filter(t=>t.source);
  const follows = followed(all, S.news.follow, S.news.muted).some(a => norm(a.name) === page.id);
  const plays = group.tracks.reduce((n,t)=>n+playsOf(t,S.onlineStats),0);
  const name = group.name;
  return <>
    <BackBar />
    <header class="page-head artist-profile">
      <ArtistFace group={group}/>
      <h1>{name}</h1>
      <p>{[tracksWord(group.tracks.length + songs.length),group.albums.size > 0 && 'Альбомов · ' + group.albums.size,plays > 0 && countText(plays)].filter(Boolean).join('  ·  ')}</p>
      <div class="playbar">
        <button class="btn main" onClick={()=>findMusic(name)}><I.Search size={17}/>Найти треки</button>
        <button class="btn" aria-pressed={follows} onClick={()=>follows ? A.unfollow(name) : A.follow(name)}>{follows ? 'Отписаться' : 'Подписаться'}</button>
      </div>
    </header>
    {tracks.length > 0 && <>
      <div class="head small"><span>На устройстве · {tracks.length}</span><SortMenu scope="artist"/></div>
      <PlayBar tracks={tracks} title={name} />
      <TrackList tracks={tracks} title={name} order={orderFor('artist')} />
    </>}
    {songs.length > 0 && <>
      <div class="head small"><span>Из плейлистов · {songs.length}</span></div>
      <SongList list={songs} title={name} />
    </>}
    {online.length > 0 && <>
      <div class="head small"><span>Онлайн · {online.length}</span><SortMenu scope="profile"/></div>
      <CatalogTracks list={online} onFiles={findFile}/>
    </>}
  </>;
}

function Page({ page }) {
  const all = library();
  if (page.type === 'dna') return <><BackBar /><DnaPage openPage={openPage} /></>;
  if (page.type === 'match') return <><BackBar /><MatchPage id={page.id} goBack={goBack} /></>;
  if (page.type === 'memories') return <><BackBar /><MemoriesPage onMemo={openMemo} /></>;
  if (page.type === 'awards') return <><BackBar /><AwardsPage openPage={openPage} /></>;
  if (page.type === 'tape') return <><BackBar /><TapeMaker onOpen={followLink} /></>;
  if (page.type === 'letter') return <><BackBar back={guest ? () => go({ tab: 'listen' }) : goBack} /><LetterPage link={page.link} onOwn={() => openTape()} onInstall={IOS && !STANDALONE ? () => { guest = false; emit(); } : null} onFind={(t) => findMusic(nameFor(t))} /></>;
  if (page.type === 'party') return <><BackBar back={guest ? () => go({ tab: 'listen' }) : goBack} /><PartyPage link={page.id} onLeave={() => go({ tab: 'listen' })} onFind={(t) => findMusic(nameFor(t))} onFiles={ownFile} /></>;
  if (page.type === 'profile') return <Profile page={page} />;
  if (page.type === 'room') return <><BackBar /><Rooms /></>;
  if (page.type === 'transfer') return <><BackBar /><TransferTab onList={openTransfer} onFiles={findFile} onSaved={openOnline} /></>;
  if (page.type === 'search') return <><BackBar back={hasSearch() ? ()=>findMusic() : goBack} /><SearchTab onTransfer={link=>openTransfer(null,link)} localList={list => <TrackList tracks={list} title="На устройстве" />} onArtist={openArtist} onFiles={findFile} onSaved={openOnline} /></>;
  let title, tracks, cover, sub, menu, mine;
  if (page.type === 'mine') {
    mine = S.albums.find((a) => a.id === page.id);
    if (!mine) return <><BackBar /><p class="none">Этого альбома больше нет</p></>;
    title = mine.name; tracks = mine.ids.map((id) => S.tracks.get(id)).filter(Boolean);
    cover = <AlbumCover a={mine} class="big" />; menu = { album: mine.id };
  } else if (page.type === 'liked') {
    title = 'Любимое'; tracks = all.filter((t) => t.liked);
    cover = <span class="cover liked big"><I.HeartOn size={72} /></span>;
  } else {
    tracks = all.filter((t) => albumKey(t) === page.id).sort(inAlbumOrder);
    title = tracks[0]?.album; sub = [tracks[0]?.artist, tracks[0]?.year].filter(Boolean).join(', ');
  }
  if (!cover && tracks.length) cover = <TrackCover t={tracks.find((t) => t.cover) || tracks[0]} class="big" />;
  return (
    <>
      <BackBar>{mine && <button class="icon" aria-label="Действия с альбомом" onClick={() => show({ albumMenu: mine.id })}><I.More /></button>}</BackBar>
      <header class="page-head">{cover}<h1>{title || 'Пусто'}</h1><p>{sub ? `${sub}. ` : ''}{tracksWord(tracks.length)}{tracks.length > 0 && `, ${time(tracks.reduce((s, t) => s + t.duration, 0))}`}</p></header>
      <PlayBar tracks={tracks} title={title} />
      {mine && <div class="playbar"><button class="btn" onClick={() => show({ fill: mine.id })}><I.Plus size={20} />Из медиатеки</button>
        <FileButton class="btn" albumId={mine.id}><I.Plus size={20} />Из файлов</FileButton></div>}
      <ShelfButton id={page.type === 'liked' ? 'liked' : `${page.type}:${page.id}`} />
      {tracks.length > 0 && <div class="playbar"><button class="btn" onClick={() => openTape(tracks, title)}><I.Cassette size={20} />Отправить кассетой</button>{S.jam && <button class="btn" onClick={() => addSongs(tracks)}><I.Friends size={20} />В комнату</button>}</div>}
      {page.type === 'liked' && !tracks.length && <p class="none">Нажми на сердечко у трека, и он появится здесь. Умный шаффл будет ставить такие треки чаще.</p>}
      <TrackList tracks={tracks} title={title} menu={menu} />
    </>
  );
}
// Комната вокруг плеера и полка в ней.
function Rooms() {
  const room = roomNow(), online = web() || (S.preview?.state === 'on' && S.preview) || null;
  return (
    <div class="room-page">
      {room && <div class="stage room-stage"><RoomScene room={room.id} online={online} idle={ui.now || web()?.expanded}><Poke /></RoomScene></div>}
      <h1>{room ? room.name : 'Комната'}</h1>
      <p class="plain dim">{room ? 'Эта комната будет на главной и в плеере. Всё в ней движется под музыку.' : 'Выбери, где слушать музыку. Комната появится на главной и в плеере, и всё в ней будет двигаться под музыку.'}</p>
      <RoomPicker />
      <ShelfView />
    </div>
  );
}
const BackBar = ({ children, back=goBack }) => <div class="backbar"><button class="icon" aria-label="Назад" onClick={back}><I.Back /></button>{children}</div>;

/* ---------- Настройки ---------- */

function Settings() {
  const [space, setSpace] = useState(null);
  const now = current();
  useEffect(() => { navigator.storage?.estimate?.().then(setSpace).catch(() => {}); }, [S.tracks.size]);
  const used = library().reduce((s, t) => s + t.size, 0);
  const gb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} ГБ` : `${Math.round(b / 1e6)} МБ`);
  return (
    <>
      <h1>Настройки</h1>
      <div class="version"><p class="plain">Версия от {new Date(built).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
        <button class="btn" onClick={checkUpdate}>Обновить</button></div>
      <LinkSettings onPair={() => show({ pair: true })} />
      <h2>Тема</h2>
      <Segments label="Тема" value={S.theme} onChange={A.setTheme} options={[['light', 'Светлая'], ['dark', 'Тёмная'], ['system', IOS ? 'Как в iPhone' : 'Как в системе']]} />
      <h2>Цвет приложения</h2>
      <Segments label="Цвет приложения" value={S.tint} onChange={A.setTint} options={[['cover', 'По обложке'], ['own', 'Hollow'], ...(S.awards.moon ? [['moon', 'Луна']] : [])]} />
      <h2>{WIDE.matches ? 'Порядок кнопок слева' : 'Порядок кнопок внизу'}</h2>
      <TabOrder tabs={S.tabs} names={TABS} onChange={A.setTabs} />
      <p class="plain dim">{WIDE.matches ? 'Перетащи кнопку на новое место. Слева они встанут в том же порядке.' : 'Перетащи кнопку пальцем на новое место.'} DJ всегда посередине.</p>
      <h2>Комната</h2>
      <button class="btn" onClick={() => openPage({ type: 'room' })}><I.Room size={20} />{roomNow()?.name || 'Выбрать комнату'}</button>
      <h2>Анимация музыки</h2>
      <div class="looks" role="group" aria-label="Анимация музыки">{[...LOOKS, ...(S.awards.retro ? [['retro', 'Ретро-проигрыватель', I.Disc]] : [])].map(([id, label, Icon]) => (
        <button key={id} aria-pressed={S.look === id} onClick={() => A.setLook(id)}><Icon size={26} /><span>{label}{id === 'auto' && <small>Приложение само подбирает эпоху песни</small>}</span></button>))}</div>
      <p class="plain dim under">{S.look === 'auto' ? <>До 1980 года граммофон, 80-е кассета, 90-е и 2000-е пиксели, с 2010 волна. {now && (yearOf(now) < Infinity ? `Сейчас песня ${yearOf(now)} года.` : 'Год этой песни неизвестен, поэтому волна.')}</> : 'Эта анимация играет для всех песен.'}</p>
      <h2>Анимации</h2>
      <div class="card"><label class="switch-row"><span>Убрать анимации</span>
        <input type="checkbox" role="switch" checked={S.still} onChange={(e) => A.setStill(e.currentTarget.checked)} aria-label="Убрать анимации" /></label></div>
      <p class="plain dim">Пропадут волна, прыгающее свечение и плавные переходы. {PHONE ? 'Телефон' : 'Компьютер'} будет меньше греться.</p>
      <h2>Звук</h2>
      <Sound />
      <h2>{PHONE ? 'Музыка на телефоне' : 'Музыка на компьютере'}</h2>
      <p class="plain">{tracksWord(S.tracks.size)}, {gb(used)}.{space?.quota ? ` Доступно ещё примерно ${gb(Math.max(0, space.quota - space.usage))}.` : ''}</p>
      <p class="plain dim">{PHONE ? 'Файлы лежат только в этом приложении. Если удалить его иконку, музыка сотрётся, поэтому оригиналы держи на компьютере.' : 'Файлы лежат внутри этого браузера. Если очистить его данные для этого сайта, музыка сотрётся.'}</p>
      <FileButton class="btn"><I.Plus size={20} />Добавить файлы</FileButton>
      <YouTubeAccess />
      <AppleAccess />
      <JamendoAccess />
    </>
  );
}

/* ---------- Плеер ---------- */

function useTick() {
  const [, set] = useState(0);
  const audio=web()?.audio;
  useEffect(()=>{
    const tick=()=>set(n=>n+1);
    if (!audio) return player.onTick(tick);
    const events=['timeupdate','durationchange','seeked','ended'];
    events.forEach(k=>audio.addEventListener(k,tick));
    return ()=>events.forEach(k=>audio.removeEventListener(k,tick));
  },[audio]);
}

function Mini() {
  useTick();
  const p=web(), t=p?.track || current();
  const g = useRef(null);
  if (!t || p?.youtube || S.onlinePlayer && !p) return null;
  const duration=p ? p.duration : S.duration, at=p ? p.audio?.currentTime||0 : S.position;
  // Плеер вытягивается из плашки пальцем вверх.
  const down = (e) => { if (!e.target.closest('input')) g.current = { y: e.clientY, x: e.clientX, id: e.pointerId, on: false, track: tracker() }; };
  const move = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.on) {
      if (Math.abs(e.clientX - s.x) > 16) { g.current = null; return; }
      if (s.y - e.clientY < 9) return;
      s.on = hand.on = true; s.y = e.clientY; hand.p = 0;
      e.currentTarget.setPointerCapture(e.pointerId);
      expand(true);
    }
    s.track.add(e.timeStamp, e.clientY);
    hand.pull((s.y - e.clientY) / (innerHeight * 0.72));
  };
  const up = (e) => {
    const s = g.current;
    g.current = null;
    if (!s?.on) return;
    const v = Math.max(-9, Math.min(9, -s.track.speed(e.timeStamp) / (innerHeight * 0.72)));
    if (e.type === 'pointerup' && hand.p + v * 0.2 > 0.3) hand.open(v); else { hand.on = false; expand(false); }
  };
  return (
    <div class="mini" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <button class="mini-main" onClick={() => expand(true)} aria-label={`Открыть плеер: ${t.title}`}>
        {p ? <WebCover t={t} p={p}/> : <TrackCover t={t} />}<span class="row-text"><b>{t.title}</b><span>{p?.problem?'Выбрать версию':t.artist || 'Неизвестный исполнитель'}</span></span></button>
      <div class="mini-acts">
        {!PHONE && !p?.youtube && <Volume />}
        <PlayButton size={24} />
        <button class="icon" aria-label="Следующий" disabled={p && !canNext(p)} onClick={p ? p.next : player.next}><I.Next size={22} /></button>
      </div>
      <span class="mini-line"><i style={{ transform: `scaleX(${duration ? Math.min(at / duration,1) : 0})` }} /></span>
    </div>
  );
}

const slotOf = (id) => { const i = S.tabs.indexOf(id); return i < 2 ? i : i + 1; };
function djButton() {
  if (S.dj && current()) { if (!S.playing) player.toggle(); show({ now: true }); }
  else if (S.tracks.size < 6) toast('Добавь хотя бы 6 треков, и диджей начнёт');
  else player.startDj();
}
function Nav({ tab, onTab, api, wide }) {
  const box = useRef(), unseen = S.news.unseen?.length || 0;
  const drop = useDrop(box, slotOf(tab), (i) => (i === 2 ? djButton() : onTab(S.tabs[i < 2 ? i : i - 1])));
  useLayoutEffect(() => { api.current = drop.current; }, []);
  useRail(box, wide);
  const cells = S.tabs.map((id) => {
    const [, label, Icon] = TABS.find((x) => x[0] === id);
    return <button key={id} data-item data-tab={id} aria-current={tab === id && !(WIDE.matches && (onSearch() || onTransfer())) ? 'page' : undefined} onClick={() => onTab(id)}><Icon /><span class="tab-name">{label}</span>{id === 'news' && unseen > 0 && <sup>{unseen}</sup>}</button>;
  });
  cells.splice(2, 0, <button key="dj" data-item class={`dj-tab ${S.dj ? 'lit' : ''}`} aria-label="Диджей" onClick={djButton}><I.Disc /><span class="dj-dot">DJ</span><span class="wide-only tab-name">Диджей</span></button>);
  return <nav aria-label="Разделы" ref={box}><button class="wide-only" aria-current={onSearch() ? 'page' : undefined} onClick={() => findMusic()}><I.Search /><span class="tab-name">Поиск</span></button><button class="wide-only" aria-current={onTransfer() ? 'page' : undefined} onClick={() => openTransfer()}><I.Migrate /><span class="tab-name">Перенос</span></button>{cells}<i class="drop" />{wide && <RailTools />}</nav>;
}

/* Общая плашка: перенос файлов, мини-плеер и вкладки. --c от 0 (вся) до 1 (маленькая строчка), размеры из него считает CSS. */
function Bar({ tab, wide, pages, children }) {
  const box = useRef(), inner = useRef(), api = useRef(null);
  const [small, setSmall] = useState(false);
  const t = current();
  const [, label, Icon] = TABS.find((x) => x[0] === tab);
  useLayoutEffect(() => {
    const el = box.current;
    const c = createSpring((x) => { el.style.setProperty('--c', x.toFixed(4)); setSmall(x > 0.5); }, { response: 0.46, damping: 0.74 });
    api.current = c;
    let last = 0, from = null, way = 0, finger = false, timer = 0;
    const rest = () => {
      if (finger || c.busy || c.x === 0 || c.x === 1) return;
      const y = from?.scrollTop || 0;
      c.to(y < 40 ? 0 : way > 0 ? +(c.x > 0.22) : +(c.x > 0.78));
    };
    // Плашка сжимается ровно настолько, насколько пролистали, а когда палец отпустили, доезжает сама.
    const scroll = (e) => {
      const p = e.target;
      if (WIDE.matches || web()?.youtube || p.dataset?.on === undefined || !p.classList.contains('scroll')) return;
      const y = Math.max(0, Math.min(p.scrollTop, p.scrollHeight - p.clientHeight)), d = p === from ? y - last : 0;
      from = p; last = y;
      if (!d || Math.abs(d) > 400) return;
      way = d;
      const x = y < 12 ? 0 : Math.max(0, Math.min(1, c.x + d / (d > 0 ? 130 : 190)));
      if (y < 12) { if (c.goal) c.to(0); } else if (x !== c.x && !(c.busy && Math.sign(c.goal - c.x) === Math.sign(d))) c.set(x);
      clearTimeout(timer);
      timer = setTimeout(rest, 110);
    };
    const down = () => { finger = true; }, up = () => { finger = false; clearTimeout(timer); timer = setTimeout(rest, 110); };
    const node = pages.current;
    node.addEventListener('scroll', scroll, { capture: true, passive: true });
    node.addEventListener('touchstart', down, { passive: true });
    node.addEventListener('touchend', up); node.addEventListener('touchcancel', up);
    const size = () => {
      if (c.x > 0.01) return;
      el.style.setProperty('--bw', `${el.offsetWidth}px`);
      el.style.setProperty('--full', `${inner.current.offsetHeight}px`);
      el.style.setProperty('--above', `${inner.current.querySelector('.mini')?.offsetTop || 0}px`);
    };
    const ro = new ResizeObserver(size);
    ro.observe(inner.current); ro.observe(el.parentNode);
    size();
    const lens = refract(el);
    return () => {
      c.stop(); clearTimeout(timer); ro.disconnect(); lens();
      node.removeEventListener('scroll', scroll, { capture: true }); node.removeEventListener('touchstart', down);
      node.removeEventListener('touchend', up); node.removeEventListener('touchcancel', up);
    };
  }, []);
  useEffect(() => { api.current.to(0); }, [tab, wide, !!web()?.youtube]);
  return (
    <div class={`bar glass ${small ? 'small' : ''}`} ref={box}>
      <div class="bar-in" ref={inner} inert={small}>
        {S.importing && <div class="importing" role="status"><span>Добавляю {Math.min(S.importing.done + 1, S.importing.total)} из {S.importing.total}</span><small>{S.importing.name}</small><i style={{ transform: `scaleX(${S.importing.done / S.importing.total})` }} /></div>}
        <LinkBar />
        <Mini />
        {children}
      </div>
      {!web() && (!t || S.onlinePlayer) && !wide && <span class="bar-tab" aria-hidden="true"><Icon size={20} />{label}</span>}
      {small && <button class="bar-open" aria-label="Развернуть плашку" onClick={() => api.current.to(0)} />}
    </div>
  );
}
function PlayButton({ size, class: cls = 'icon' }) {
  const p=web(), playing=p ? p.playing : S.playing, loading=p ? p.loading : S.loading;
  return <button class={cls+(loading?' busy':'')} disabled={p && loading && !p.audio} aria-label={p?.problem?'Повторить':playing?'Пауза':'Играть'} onClick={p?p.toggle:player.toggle}>
    {playing ? <I.Pause size={size} /> : <I.Play size={size} />}</button>;
}

function Volume() {
  const v = S.volume, set = (x, done) => A.setVolume(x, done);
  return (
    <div class="volume" data-nodrag>
      <button class="icon" aria-label={v ? 'Выключить звук' : 'Включить звук'} onClick={() => { if (v) { Volume.was = v; set(0, true); } else set(Volume.was || 1, true); }}>{v ? <I.Quiet size={20} /> : <I.Mute size={20} />}</button>
      <input type="range" min="0" max="1" step="0.01" value={v} aria-label="Громкость" aria-valuetext={`${Math.round(v * 100)}%`} style={{ '--p': `${v * 100}%` }}
        onInput={(e) => set(+e.currentTarget.value)} onChange={(e) => set(+e.currentTarget.value, true)} />
      <I.Loud size={20} />
    </div>
  );
}

function Scrubber() {
  useTick();
  const [drag, setDrag] = useState(null);
  const p=web(), at=drag ?? (p ? p.audio?.currentTime||0 : S.position), d=(p ? p.duration : S.duration)||0;
  const commit = e => {
    if (drag!==null || e.type==='change') {
      (p || player).seek(+e.currentTarget.value);
      setDrag(null);
    }
  };
  return (
    <div class="scrub" data-nodrag>
      <input type="range" disabled={p && (!p.audio || !d || !!p.problem)} min="0" max={d || 1} step="0.1" value={Math.min(at, d)} aria-label="Позиция" aria-valuetext={`${time(at)} из ${time(d)}`}
        style={{ '--p': `${d ? (at / d) * 100 : 0}%` }}
        onInput={(e) => setDrag(+e.currentTarget.value)} onChange={commit} onPointerUp={commit} />
      <div><span>{time(at)}</span><span>-{time(d - at)}</span></div>
    </div>
  );
}

// Общие для обоих плееров кнопки внизу.
function MoreButtons() {
  return <>
    <button class={`btn quiet ${S.sleep ? 'lit' : ''}`} onClick={() => show({ sleep: true })}><I.Moon size={20} /><span>{S.sleep ? sleepText() : 'Таймер'}</span></button>
    <button class="btn quiet" onClick={() => show({ car: true })}><I.Car size={20} /><span>Машина</span></button>
  </>;
}

const Now = () => (current() ? <NowView /> : null);
function NowView() {
  const t = current(), room = !ui.words && roomNow();
  const playing = S.queue[S.qi]?.key;
  const { root, badge } = useGestures({
    next: player.next, prev: () => player.prev(true), up: () => show({ queue: true }), tap: player.toggle,
    canNext: player.hasNext, canPrev: () => S.qi > 0,
    like: (x, y) => { const now = current(); if (now) { heartAt(x, y, !now.liked); A.like(now); } },
    seekBy: (s) => player.seek(S.position + s),
  }, '.now-cover > .cover, .now-room > *, .lyrics-wrap');
  return (
    <div class="now" ref={root} data-key={playing}>
      {!room && <Backdrop class="whole" />}
      <div class="now-top"><button class="icon" aria-label="Свернуть" onClick={() => show({ now: false })}><I.Down /></button>
        <span>{S.ctx?.title}</span>
        <button class="icon" aria-label="Действия с треком" onClick={() => show({ menu: { id: t.id } })}><I.More /></button></div>
      {room ? <div class="now-cover now-room"><RoomScene room={room.id} idle={ui.eq || ui.queue || ui.car}><Poke later /></RoomScene></div> : ui.words ? <Lyrics onEdit={() => show({ edit: t.id })} />
        : <div class={`now-cover ${S.playing ? '' : 'paused'}`}>{t.cover ? <TrackCover t={t} class="big" /> : <span class="cover big"><Ghost /><Poke later /></span>}</div>}
      {!room && <div class="now-scene"><Wave idle={ui.eq || ui.queue} />{!S.still && ['gramophone', 'cassette', 'retro'].includes(lookOf(current())) && <Poke later />}</div>}
      <div class="now-title"><div><h2>{t.title}</h2><p>{t.artist || 'Неизвестный исполнитель'}</p></div>
        <button class={`icon ${t.liked ? 'lit' : ''}`} aria-pressed={t.liked} aria-label="Нравится" onClick={() => A.like(t)}>{t.liked ? <I.HeartOn size={28} /> : <I.Heart size={28} />}</button></div>
      {S.shuffle || S.dj ? <button class="why dj-line" aria-label={`Настроение: ${player.djLine() || 'выбирает диджей'}. Выбрать`} data-nodrag onClick={() => show({ mood: true })}><span>{player.djLine() || 'Диджей выбирает'}</span><i>Выбрать<I.Down size={16} /></i></button>
        : <p class="why">{'\u00a0'}</p>}
      <Scrubber />
      <div class="now-controls">
        <button class={`icon ${S.shuffle ? 'lit' : ''}`} aria-pressed={S.shuffle} aria-label="Умный шаффл" onClick={player.toggleShuffle}><I.Shuffle /></button>
        <button class="icon" aria-label="Предыдущий" onClick={player.prev}><I.Prev size={34} /></button>
        <PlayButton size={34} class="play-big" />
        <button class="icon" aria-label="Следующий" onClick={player.next}><I.Next size={34} /></button>
        <button class={`icon ${S.repeat !== 'off' ? 'lit' : ''}`} aria-label={{ off: 'Повтор выключен', all: 'Повторять всё', one: 'Повторять трек' }[S.repeat]} onClick={player.cycleRepeat}><I.Repeat />{S.repeat === 'one' && <sup>1</sup>}</button>
      </div>
      {!(PHONE && ui.words) && <Volume />}
      <div class="now-foot">
        <button class={`btn quiet ${t.eq || S.eq.on ? 'lit' : ''}`} aria-label="Звук и эквалайзер" onClick={() => show({ eq: true })}><I.Sliders size={20} />Звук</button>
        <button class={`btn quiet ${ui.words ? 'lit' : ''}`} aria-pressed={ui.words} onClick={() => show({ words: !ui.words })}><I.Words size={20} />Текст</button>
        <button class="btn quiet" onClick={() => show({ queue: true })}><I.Queue size={20} />Очередь</button>
        <MoreButtons />
      </div>
      <span class="seek-badge" ref={badge} aria-hidden="true" />
    </div>
  );
}

const TURN = { up: 'Дальше качовое', mid: 'Дальше спокойное', low: 'Дальше грустное' };
function QueueView() {
  const rest = S.queue.slice(S.qi + 1).filter((q) => S.tracks.has(q.id) || q.online);
  return (
    <>
      <h2>Дальше</h2>
      <p class="plain dim">{S.dj && S.djMood ? 'Диджей держит настроение, которое ты выбрал.' : !S.dj && S.shuffle && S.mix.pure ? 'Порядок полностью случайный. Пока не прозвучат все песни списка, ни одна не повторится.' : !S.dj && S.shuffle && S.mood ? 'Умный шаффл держит настроение, которое ты выбрал.' : S.dj ? 'Диджей сам меняет настроение. Пропусти два трека подряд, и он сменит его раньше.' : S.shuffle ? 'Умный шаффл ставит примерно по пять треков одного настроения и учитывает, что ты любишь и пропускаешь. Пока не прозвучат все, ни одна не повторится.' : 'Треки идут по порядку.'}</p>
      {!rest.length && <p class="none">После этого трека музыка остановится. Включи шаффл, и она продолжится.</p>}
      <ul class="rows"><Lazy items={rest} render={(q) => {
        const t = S.tracks.get(q.id) || q.online;
        return (
          <li class="row" key={q.key}><button class="row-main" onClick={() => player.jumpTo(q.key)} {...peek(t)}>
            {q.online ? <Cover /> : <TrackCover t={t} />}<span class="row-text"><b>{t.title}</b><span>{t.artist || 'Неизвестный исполнитель'}</span>{(q.say || q.turn) && <span class="tag mood">{q.say || TURN[q.turn]}</span>}{q.reason && <span class={`tag ${q.added ? 'sug' : ''}`}>{q.reason}</span>}</span></button>
            <button class="icon" aria-label={`Убрать из очереди: ${t.title}`} onClick={() => player.removeFromQueue(q.key)}><I.Close size={18} /></button></li>);
      }} /></ul>
    </>
  );
}

function MoodPick() {
  const pure = !S.dj && S.mix.pure, now = pure ? 'pure' : S.dj ? S.djMood : S.mood, unknown = library().filter((t) => energyOf(t) === null).length;
  const pick = (m) => () => { show({ mood: false }); if (m === now) return; if (m === 'pure') player.setMix({ pure: true }); else player.setMood(m); };
  const list = [['', S.dj ? { say: 'Диджей решает сам', about: 'Меняет настроение каждые 3–7 треков' } : { say: 'Любое настроение', about: 'Чередует примерно по пять треков' }], ...Object.entries(DJ_MOODS), ...(S.dj ? [] : [['pure', { say: 'Настоящее случайное', about: 'Без подбора. Песни не повторяются, пока не сыграют все' }]])];
  return (
    <>
      <h2>{S.dj ? 'Настроение диджея' : 'Настроение шаффла'}</h2>
      <div class="menu moods">{list.map(([k, m]) => (
        <button key={k} aria-pressed={now === k} onClick={pick(k)}><span><b>{m.say}</b><small>{m.about}</small></span>{now === k && <I.Check />}</button>))}</div>
      <div class="card"><label class="switch-row"><span>Один исполнитель не идёт подряд</span>
        <input type="checkbox" role="switch" checked={S.mix.apart} onChange={(e) => player.setMix({ apart: e.currentTarget.checked })} aria-label="Один исполнитель не идёт подряд" /></label></div>
      {S.listening ? <p class="fine dim">Ещё узнаю настроение треков: {S.listening.done} из {S.listening.total}. Чем больше узнаю, тем точнее подбор.</p>
        : unknown > 0 && <p class="fine dim">Не удалось узнать настроение у {unknown} из {S.tracks.size}. Его можно поставить самому: нажми «⋯» у трека.</p>}
    </>
  );
}

/* ---------- Листы с действиями ---------- */

async function exportCopy(t) {
  try {
    const file = await db.get('files',t.id);
    if (!file) return toast('Копии на устройстве больше нет');
    const a = document.createElement('a');
    const ext = t.fileName?.match(/\.[a-z0-9]{2,5}$/i)?.[0] || '';
    a.download = [t.artist,t.title].filter(Boolean).join(' — ').replace(/[\\/:*?"<>|]/g,'-').slice(0,160) + ext;
    a.href = URL.createObjectURL(file);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  } catch { toast('Не удалось сохранить копию'); }
}

function TrackMenu({ m }) {
  const t = S.tracks.get(m?.id);
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [m?.id]);
  if (!t) return null;
  const close = () => show({ menu: null });
  const act = (f) => () => { close(); f(); };
  const album = S.albums.find((a) => a.id === m.album);
  const move = (d) => {
    const i = album.ids.indexOf(t.id), j = i + d;
    if (j < 0 || j >= album.ids.length) return;
    const next = [...album.ids];
    [next[i], next[j]] = [next[j], next[i]];
    saveAlbum({ ...album, ids: next });
  };
  return (
    <>
      <div class="menu-head"><TrackCover t={t} /><span class="row-text"><b>{t.title}</b><span>{t.artist || 'Неизвестный исполнитель'}</span></span></div>
      <div class="menu">
        <QueueActs t={t} close={close} />
        {t.artist && <button onClick={act(()=>openArtist(t.artist))}>Карточка артиста</button>}
        {t.onlineId && t.sourcePage && /^https:\/\/(?:commons\.wikimedia\.org\/wiki\/File:|archive\.org\/details\/|www\.loc\.gov\/item\/|github\.com\/0lhi\/FreePD\/blob\/|openverse\.org\/audio\/|www\.jamendo\.com\/track\/|ccmixter\.org\/files\/|incompetech\.com\/music\/royalty-free\/|musiclibrary\.allmyfriendsaresynths\.com\/|www\.zenapolae\.com\/zen[0-9]+$|www\.soundhelix\.com\/audio-examples$|blocsonic\.com\/releases\/track\/|enoughrecords\.scene\.org\/|audius\.co\/|dustedwax\.org\/dwk\d+\.html$|creativecommons\.org\/extras\/wired\/|www\.thefatrat\.com\/release\/|www\.quoteunquoterecords\.com\/qur\d{3}\.htm$|promodj\.com\/(?:djgroove|djsmash)\/tracks\/\d+\/)/.test(t.sourcePage) &&
          <a class="source-credit" href={t.sourcePage} target="_blank" rel="noopener noreferrer">{t.sourceArtist || 'Источник записи'} · {t.license}<I.External size={16} /></a>}
        {t.onlineId && /^https:\/\/creativecommons\.org\//.test(t.licenseUrl) &&
          <a class="source-credit" href={t.licenseUrl} target="_blank" rel="noopener noreferrer">Лицензия {t.license}<I.External size={16} /></a>}
        <button onClick={act(()=>exportCopy(t))}>Сохранить копию в файлы</button>
        {S.jam && <button onClick={act(() => addSongs([t]))}>Добавить в общую комнату</button>}
        <button onClick={act(() => A.like(t))}>{t.liked ? 'Убрать из любимых' : 'В любимое'}</button>
        <button onClick={act(() => show({ pick: t.id }))}>Добавить в альбом</button>
        {album && <><button onClick={() => move(-1)}>Поднять выше</button><button onClick={() => move(1)}>Опустить ниже</button>
          <button onClick={act(() => saveAlbum({ ...album, ids: album.ids.filter((x) => x !== t.id) }))}>Убрать из этого альбома</button></>}
        <button onClick={act(() => openMemo(t))}>Записать воспоминание</button>
        <button onClick={act(() => show({ edit: t.id }))}>Изменить название и обложку</button>
        <div class="feel"><span>Настроение</span><Segments label="Настроение" value={moodOf(t)} onChange={(v) => A.setFeel(t, v)} options={Object.entries(MOODS)} /></div>
        <button class="danger" onClick={sure ? act(() => A.deleteTrack(t)) : () => setSure(true)}>{sure ? 'Точно удалить отсюда?' : PHONE ? 'Удалить с телефона' : 'Удалить с компьютера'}</button>
      </div>
    </>
  );
}

function AlbumMenu({ id }) {
  const a = S.albums.find((x) => x.id === id);
  const [sure, setSure] = useState(false);
  if (!a) return null;
  const close = () => show({ albumMenu: null });
  return (
    <div class="menu">
      <button onClick={() => { close(); show({ name: { title: 'Название альбома', value: a.name, save: (v) => v.trim() && saveAlbum({ ...a, name: v.trim() }) } }); }}>Переименовать</button>
      <label>Выбрать обложку<input type="file" accept="image/*" class="hidden-input" onChange={async (e) => {
        const f = e.currentTarget.files[0];
        close();
        if (f && await setCover(a.id, f)) saveAlbum({ ...S.albums.find((x) => x.id === id), cover: Date.now() });
      }} /></label>
      <button class="danger" onClick={() => { if (!sure) return setSure(true); close(); goBack(); deleteAlbum(id); toast(`Альбом «${a.name}» удалён, треки остались`); }}>{sure ? 'Точно удалить альбом?' : 'Удалить альбом'}</button>
    </div>
  );
}

async function setCover(id, file) {
  try {
    const c = await squareImage(file);
    await db.put('covers', id, c.blob);
    dropCover(id);
    return c;
  } catch { toast('Эта картинка не открылась, попробуй другую'); return null; }
}

function PickAlbum({ id }) {
  return (
    <>
      <h2>В какой альбом?</h2>
      <div class="menu">
        <button onClick={() => { show({ pick: null, name: { title: 'Новый альбом', value: '', save: (v) => { const a = A.newAlbum(v, [id]); toast(`Добавлено в «${a.name}»`); } } }); }}><I.Plus size={20} />Новый альбом</button>
        {S.albums.map((a) => <button key={a.id} onClick={() => { show({ pick: null }); A.addToAlbum(a.id, [id]); }}><AlbumCover a={a} />{a.name}</button>)}
      </div>
    </>
  );
}

function Fill({ id }) {
  const [q, setQ] = useState('');
  const a = S.albums.find((x) => x.id === id);
  if (!a) return null;
  const nq = norm(q), inside = new Set(a.ids);
  const list = library().filter((t) => !nq || norm(`${t.title} ${t.artist} ${t.album}`).includes(nq));
  const flip = (t) => saveAlbum({ ...a, ids: inside.has(t.id) ? a.ids.filter((x) => x !== t.id) : [...a.ids, t.id] });
  return (
    <>
      <div class="head"><h2>{a.name}</h2><button class="link" onClick={() => show({ fill: null })}>Готово</button></div>
      <label class="search"><I.Search size={20} /><input type="search" placeholder="Найти трек" value={q} onInput={(e) => setQ(e.currentTarget.value)} /></label>
      <ul class="rows"><Lazy items={list} render={(t) => (
        <li class="row" key={t.id}><button class="row-main" aria-pressed={inside.has(t.id)} onClick={() => flip(t)}><TrackCover t={t} />
          <span class="row-text"><b>{t.title}</b><span>{t.artist}</span></span><span class={`tick ${inside.has(t.id) ? 'yes' : ''}`}>{inside.has(t.id) && <I.Check size={18} />}</span></button></li>)} /></ul>
    </>
  );
}

function NameForm({ n }) {
  const [v, setV] = useState(n.value);
  const ref = useRef();
  useEffect(() => { const x = setTimeout(() => ref.current?.focus(), 60); return () => clearTimeout(x); }, []);
  return (
    <form class="form" onSubmit={(e) => { e.preventDefault(); show({ name: null }); n.save(v); }}>
      <h2>{n.title}</h2><input ref={ref} value={v} onInput={(e) => setV(e.currentTarget.value)} placeholder="Например, В дорогу" aria-label="Название" maxLength={80} />
      <button class="btn main">Сохранить</button></form>
  );
}

function EditTrack({ id }) {
  const t = S.tracks.get(id);
  if (!t) return null;
  const save = (e) => {
    e.preventDefault();
    const f = Object.fromEntries(['title', 'artist', 'album'].map((k) => [k, e.currentTarget.elements[k].value.trim()]));
    updateTrack(id, { ...f, title: f.title || t.title, at: Date.now() });
    if (current()?.id === id) player.refreshMetadata();
    if (f.title !== t.title || f.artist !== t.artist) forgetLyrics(id).then(() => { if (current()?.id === id) loadLyrics(S.tracks.get(id), true); });
    show({ edit: null });
  };
  return (
    <form class="form" onSubmit={save}>
      <label class="cover-pick"><TrackCover key={t.color + t.cover} t={t} class="big" /><span class="link">Выбрать обложку</span>
        <input type="file" accept="image/*" class="hidden-input" onChange={async (e) => {
          const f = e.currentTarget.files[0];
          const c = f && await setCover(id, f);
          if (c) { await updateTrack(id, { cover: false }); setTimeout(() => updateTrack(id, { cover: true, color: c.color, coverAt: Date.now() }), 30); }
        }} /></label>
      <label>Название<input name="title" defaultValue={t.title} /></label>
      <label>Исполнитель<input name="artist" defaultValue={t.artist} /></label>
      <label>Альбом<input name="album" defaultValue={t.album} /></label>
      <button class="btn main">Сохранить</button>
    </form>
  );
}

// Держит содержимое листа, пока он уезжает вниз.
function useLast(v) { const r = useRef(v); if (v) r.current = v; return r.current; }

/* ---------- Каркас ---------- */

const TABS = [['listen', 'Слушать', I.Listen], ['library', 'Медиатека', I.Library], ['news', 'Новинки', I.News], ['settings', 'Настройки', I.Gear]];

const LOOKS = [['auto', 'По году', I.Clock], ['gramophone', 'Граммофон', I.Gramophone], ['cassette', 'Кассета', I.Cassette], ['pixels', 'Пиксели', I.Pixels], ['wave', 'Волна', I.WaveLine]];

function Install({ onSkip }) {
  return (
    <main class="install">
      <Mark /><h1>Поставь Hollow Music на экран «Домой»</h1>
      <ol>
        <li><span>Нажми «Поделиться» <I.Share size={20} /> внизу Safari. Если кнопки не видно, она под «•••».</span></li>
        <li><span>Выбери «На экран „Домой“» и нажми «Добавить».</span></li>
        <li><span>Открой Hollow с новой иконки и загружай музыку уже там.</span></li>
      </ol>
      <p class="plain dim">В Safari и в установленном приложении хранилища разные: музыка, загруженная здесь, туда не попадёт.</p>
      <button class="link" onClick={onSkip}>Просто посмотреть в браузере</button>
    </main>
  );
}

function App() {
  useStore();
  const [skip, setSkip] = useState(false);
  const last = { menu: useLast(ui.menu), song: useLast(ui.song), pick: useLast(ui.pick), edit: useLast(ui.edit), name: useLast(ui.name), fill: useLast(ui.fill), albumMenu: useLast(ui.albumMenu), memo: useLast(ui.memo) };
  if (IOS && !STANDALONE && !skip && !S.friendOpened && !guest) return <Install onSkip={() => setSkip(true)} />;
  if (!S.ready) return null;
  return <Shell last={last} />;
}

// Файлы можно бросить мышью в любое место окна. Без этого браузер открывал их вместо приложения.
function DropFiles() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let timer = 0;
    const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const drag = (e) => {
      if (!files(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setOver(true);
      clearTimeout(timer);
      timer = setTimeout(() => setOver(false), 400); // dragover идёт постоянно, а об уходе за край окна сообщают не всегда
    };
    const put = async (e) => {
      if (!files(e)) return;
      e.preventDefault();
      clearTimeout(timer);
      setOver(false);
      A.addFiles(await droppedFiles(e.dataTransfer));
    };
    addEventListener('dragenter', drag); addEventListener('dragover', drag); addEventListener('drop', put);
    return () => { clearTimeout(timer); removeEventListener('dragenter', drag); removeEventListener('dragover', drag); removeEventListener('drop', put); };
  }, []);
  return over && <div class="drop-files" role="status"><b>Отпусти, и музыка добавится</b><span>MP3, M4A, FLAC, WAV, OGG</span></div>;
}

function Shell({ last }) {
  const r = route(), pages = useRef(), drop = useRef(null);
  const [wide, setWide] = useState(WIDE.matches);
  useEffect(() => { const f = () => setWide(WIDE.matches); WIDE.addEventListener('change', f); return () => WIDE.removeEventListener('change', f); }, []);
  const pager = usePager({ box: pages, tabs: S.tabs, tab: r.tab, enabled: !r.page && !wide, drop, slot: slotOf, onTab: (tab) => go({ tab }, !route().page) });
  const onTab = (id) => {
    if (id === r.tab && !r.page) pageBox()?.scrollTo({ top: 0, behavior: S.still ? 'instant' : 'smooth' });
    else pager.jump(id);
    if (r.page && id === r.tab) go({ tab: id });
  };
  // Открыли ссылку с ДНК друга.
  useEffect(() => { if (S.dnaLink) { const id = addFriend(S.dnaLink); S.dnaLink = ''; if (id) openPage({ type: 'match', id }); } }, [S.dnaLink]);
  const p = web();
  const yt=!!p?.youtube;
  const ytCovered=yt && !!(ui.menu || ui.song || ui.albumMenu || ui.pair || ui.fill || ui.pick || ui.edit || ui.name || ui.queue || ui.eq || ui.mood || ui.sleep || ui.car || shelfSheet() || ui.memo || S.awardNew.length || S.party);
  const find=(t,files)=>files ? findFile(t) : findMusic(nameFor(t));
  const nav = <Nav tab={r.tab} onTab={onTab} api={drop} wide={wide} />;
  // Соседняя вкладка нарисована, только пока она видна на экране.
  const seen = r.page ? [] : S.tabs.filter((id) => id === r.tab || id === pager.side);
  const close = (k) => () => show({ [k]: null });
  return (
    <>
      {/* Листается только .scroll, а нижняя панель лежит рядом: если закрепить её поверх прокрутки страницы, на iPhone она уезжает. */}
      <div class="screen" data-yt-mini={yt && !p.expanded?'':undefined}>
      <div class="pages" ref={pages} inert={yt && p.expanded}>
        {r.page && <Panel key={keyOf(r)} id={keyOf(r)} on tab="page"><Page key={r.page.id} page={r.page} /></Panel>}
        {seen.map((id) => <Panel key={id} id={id} on={id === r.tab} tab={id}>
          {id === 'listen' ? <Listen /> : id === 'library' ? <LibraryTab /> : id === 'news' ? <NewsTab on={id === r.tab} onFind={findMusic} /> : <Settings />}</Panel>)}
      </div>
      <div class="dock" inert={yt && p.expanded}>
        {wide && nav}
        {S.update && !S.playlistBusy && <button class="glass update" onClick={applyUpdate}><span>Вышла новая версия</span><b>Обновить</b></button>}
        {S.away && <div class="glass away" role="status"><span><small>{S.away.on ? 'Играет на' : 'Остановилось на'} {S.away.name}</small><b>{S.away.title}</b></span>
          <button class="btn" onClick={takeAway}>Продолжить</button><button class="icon" aria-label="Скрыть" onClick={hideAway}><I.Close size={18} /></button></div>}
        {S.jam && r.page?.type !== 'party' && <button class="glass update" onClick={() => openPage({ type: 'party' })}><span>{S.jam.unread ? `Новых сообщений: ${S.jam.unread}` : `Слушаем вместе, ${peopleWord(S.jam.people.length)}`}</span><b>Комната</b></button>}
        <Transfer />
        <OnlinePlayer onFiles={findFile} />
        <Bar tab={r.tab} wide={wide} pages={pages}>{!wide && nav}</Bar>
      </div>
      {yt && <YouTubeNow p={p} expand={expand} covered={ytCovered} find={find} PlayButton={PlayButton}/>}
      </div>
      {!yt && <Sheet open={p ? p.expanded : ui.now && !!current()} onClose={()=>expand(false)} title="Сейчас играет" full>
        {p ? <WebNow p={p} collapse={()=>expand(false)} queue={()=>{ if (p.session.guide) { expand(false);if (r.page?.type!=='party') openPage({type:'party'}); } else show({queue:true}); }}
          find={find}
          more={MoreButtons} settings={openMusicSettings} artist={openArtist} PlayButton={PlayButton} Scrubber={Scrubber} Volume={Volume} showVolume={!PHONE || player.LIVE_VOLUME} /> : <Now/>}
      </Sheet>}
      <Sheet open={ui.queue} onClose={() => show({ queue: false })} title="Очередь"><div class="sheet-body" data-scroll>
        {p ? <WebQueue p={p} hide={()=>show({queue:false})}/> : <QueueView/>}
      </div></Sheet>
      <Sheet open={ui.mood} onClose={() => show({ mood: false })} title={S.dj ? 'Настроение диджея' : 'Настроение шаффла'}><div class="sheet-body" data-scroll><MoodPick /></div></Sheet>
      <Sheet open={ui.eq} onClose={() => show({ eq: false })} title="Звук"><div class="sheet-body" data-scroll><h2>Звук</h2><Sound /></div></Sheet>
      <Sheet open={ui.sleep} onClose={close('sleep')} title="Таймер сна"><div class="sheet-body" data-scroll><SleepSheet onClose={close('sleep')} /></div></Sheet>
      {ui.car && <Car onClose={close('car')} />}
      <PeekCard />
      <Sheet open={!!ui.fill} onClose={close('fill')} title="Добавить треки" bare><div class="sheet-body" data-scroll><Fill id={last.fill} /></div></Sheet>
      <Sheet open={!!ui.menu} onClose={close('menu')} title="Действия с треком"><div class="sheet-body" data-scroll><TrackMenu m={last.menu} /></div></Sheet>
      <Sheet open={!!ui.song} onClose={close('song')} title="Действия с песней"><div class="sheet-body" data-scroll><SongMenu t={last.song} /></div></Sheet>
      <Sheet open={!!ui.albumMenu} onClose={close('albumMenu')} title="Действия с альбомом"><div class="sheet-body" data-scroll><AlbumMenu key={last.albumMenu} id={last.albumMenu} /></div></Sheet>
      <Sheet open={!!ui.pick} onClose={close('pick')} title="Добавить в альбом"><div class="sheet-body" data-scroll><PickAlbum id={last.pick} /></div></Sheet>
      <Sheet open={!!ui.edit} onClose={close('edit')} title="Изменить трек"><div class="sheet-body" data-scroll><EditTrack key={last.edit} id={last.edit} /></div></Sheet>
      <Sheet open={!!ui.name} onClose={close('name')} title={last.name?.title}><div class="sheet-body" data-scroll>{last.name && <NameForm key={last.name} n={last.name} />}</div></Sheet>
      <Sheet open={!!ui.pair} onClose={() => show({ pair: false })} title="Подключить устройство"><div class="sheet-body" data-scroll><Pair onClose={() => show({ pair: false })} /></div></Sheet>
      <ShelfOver />
      <Sheet open={!!ui.memo} onClose={close('memo')} title="Воспоминание"><div class="sheet-body" data-scroll>{last.memo && <MemoForm key={last.memo} t={last.memo.t} id={last.memo.id} onDone={close('memo')} />}</div></Sheet>
      <AwardSheet openPage={openPage} />
      <Party />
      <DropFiles />
      {S.toast && <div class={`toast ${ui.now || S.onlinePlayer ? '' : 'low'}`} role="status">{S.toast.text}</div>}
    </>
  );
}

// На компьютере пробел включает и ставит на паузу, стрелки с Ctrl переключают треки.
addEventListener('keydown', (e) => {
  const p=web(), controls=p || player;
  if (e.defaultPrevented || e.target.closest?.('input, textarea, select, [role=slider], audio, a') || (!p && (S.onlinePlayer || !current()))) return;
  if (e.code === 'Space' && !e.repeat) { e.preventDefault(); controls.toggle(); }
  if (e.code === 'ArrowUp' && e.ctrlKey) { e.preventDefault(); A.setVolume(S.volume + 0.05); }
  if (e.code === 'ArrowDown' && e.ctrlKey) { e.preventDefault(); A.setVolume(S.volume - 0.05); }
  if ((e.ctrlKey || e.metaKey) && e.code === 'ArrowRight') { e.preventDefault(); controls.next(); }
  if ((e.ctrlKey || e.metaKey) && e.code === 'ArrowLeft') { e.preventDefault(); controls.prev(); }
});

render(<App />, document.getElementById('app'));
load()
  .then(() => loadYou().catch(() => {}))
  .then(() => { watchDevices(); followTabs(); takeLink(); listenToHelper(() => openTransfer()); resumeSpotify(() => go({ tab: 'library', page: { type: 'transfer' } }, true)); refreshFeed(); startLink(); startHandoff(); rereadTags(); learnMoods(); player.applyVolume(); resumeAfterUpdate(); })
  .catch(() => { document.getElementById('app').textContent = 'Не удалось открыть хранилище. Закрой приложение и открой снова.'; });

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost','127.0.0.1'].includes(location.hostname))) {
  watchUpdates();
}
