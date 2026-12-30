import { useEffect, useRef, useState } from 'preact/hooks';
import * as db from './db.js';
import { S, emit, toast, saveKv, changed } from './store.js';
import { HUES, MAX_LINK, MAX_SONGS, packLetter, readLetter, letterLink, storedLink, readLink } from './letter.js';
import { store, fetchStored, random, toB64, fromB64 } from './nostr.js';
import { record, wavOf, secondsOf, MAX_SECONDS } from './voice.js';
import { songOf } from './share-songs.js';
import { songId, listId, embedFromLink, makeList } from './playlist-model.js';
import { playlistEntry } from './online-plan.js';
import { playOnline, unlockSound, web } from './web-player.js';
import * as player from './player.js';
import { togglePreview } from './preview.js';
import { saveMe } from './party.js';
import { Tape, Draw, Drawing } from './tape.jsx';
import { Ghost, Sheet, Lazy } from './ui.jsx';
import { SongPicker, copyLink, shareLink, songsWord } from './friends.jsx';
import { time } from './text.js';
import * as I from './icons.jsx';

const blank = () => ({ title: '', note: '', hue: 0, paper: 0, strokes: [], songs: [], voice: null });
const hush = () => { const p = web(); if (p?.playing) p.toggle(); else if (!p && S.playing) player.toggle(); };

/* ---------- Мои послания ---------- */

// Храним и отправленные, и полученные: ссылку легко потерять в переписке.
async function keep(x) {
  S.letters = [x, ...S.letters.filter((y) => y.link !== x.link)].slice(0, 60);
  await saveKv('letters');
  emit();
}
const dropLetter = (x) => { S.letters = S.letters.filter((y) => y !== x); saveKv('letters'); emit(); };

/* ---------- Запись кассеты ---------- */

function Voice({ voice, onChange }) {
  const [state, setState] = useState('idle'), [sec, setSec] = useState(0), [playing, setPlaying] = useState(false);
  const stop = useRef(null), box = useRef(), sound = useRef(null);
  useEffect(() => () => { stop.current?.().catch(() => {}); sound.current?.pause(); }, []);
  const finish = async () => {
    const f = stop.current;
    if (!f) return;
    stop.current = null;
    setState('busy');
    try { onChange(await f()); } catch (e) { toast(e.message || 'Запись не получилась'); }
    setState('idle');
  };
  const begin = async () => {
    hush();
    setState('busy'); setSec(0);
    try { stop.current = await record((level, s) => { box.current?.style.setProperty('--b', level.toFixed(2)); setSec(Math.floor(s)); }, finish); setState('on'); } catch (e) { toast(e.message); setState('idle'); }
  };
  const listen = () => {
    if (playing) { sound.current.pause(); setPlaying(false); return; }
    hush();
    const url = URL.createObjectURL(wavOf(voice)), a = sound.current = new Audio(url);
    a.onended = () => { setPlaying(false); URL.revokeObjectURL(url); };
    a.play().then(() => setPlaying(true)).catch(() => toast('Не получилось включить'));
  };
  if (voice) return <div class="voice"><button class="icon solid" aria-label={playing ? 'Пауза' : 'Прослушать'} onClick={listen}>{playing ? <I.Pause size={20} /> : <I.Play size={20} />}</button>
    <span class="row-text"><b>Голосовое, {time(secondsOf(voice))}</b><span>Прозвучит перед первой песней</span></span>
    <button class="icon" aria-label="Удалить голосовое" onClick={() => { sound.current?.pause(); setPlaying(false); onChange(null); }}><I.Close size={20} /></button></div>;
  return <div class={`voice ${state === 'on' ? 'rec' : ''}`} ref={box}>
    <button class="icon solid" disabled={state === 'busy'} aria-label={state === 'on' ? 'Остановить запись' : 'Записать голосовое'} onClick={state === 'on' ? finish : begin}>{state === 'on' ? <i class="stop" /> : <I.Mic size={22} />}</button>
    <span class="row-text"><b role="status">{state === 'on' ? `Идёт запись, ${time(sec)}` : state === 'busy' ? 'Готовлю' : 'Сказать пару слов'}</b><span>{state === 'on' ? `Можно до ${MAX_SECONDS} секунд` : `До ${MAX_SECONDS} секунд, прозвучит перед первой песней`}</span></span></div>;
}

async function send(d, onStep) {
  let voice = null;
  if (d.voice) {
    const secret = random(16);
    await store(secret, d.voice, onStep);
    voice = { key: toB64(secret), seconds: secondsOf(d.voice) };
  }
  const letter = { ...d, title: d.title.trim(), from: S.me.name.trim(), note: d.note.trim(), voice };
  const bytes = await packLetter(letter);
  let link = letterLink(bytes);
  // Подробный рисунок в ссылку не влезает: кладём послание целиком туда же, где голосовое.
  if (link.length > MAX_LINK) { const secret = random(16); await store(secret, bytes, onStep); link = storedLink(toB64(secret)); }
  const clean = await readLetter(bytes);
  if (d.voice) await db.put('kv', `voice:${voice.key}`, d.voice).catch(() => {});
  await keep({ out: true, at: Date.now(), link, letter: clean });
  return link;
}

export function TapeMaker({ onOpen }) {
  const [d, setD] = useState(null), [pick, setPick] = useState(false), [busy, setBusy] = useState(null), [ready, setReady] = useState('');
  useEffect(() => { db.get('kv', 'tapeDraft').catch(() => null).then((x) => { const fresh = S.tapeSongs; S.tapeSongs = null; setD({ ...blank(), ...x, ...(fresh && { songs: fresh.songs, title: fresh.title || x?.title || '' }) }); }); }, []);
  useEffect(() => { S.taping = !!d; if (!d) return; const t = setTimeout(() => db.put('kv', 'tapeDraft', d).catch(() => {}), 400); return () => clearTimeout(t); }, [d]);
  useEffect(() => () => { S.taping = false; }, []);
  if (!d) return null;
  const set = (p) => setD((x) => ({ ...x, ...p })), ids = new Set(d.songs.map((s) => s.id));
  const wrap = (t) => { const song = songOf(t); return song && { id: t.id || `song:${songId(t)}`, song }; };
  const add = (ts) => { const have = new Set(ids), more = ts.map(wrap).filter((x) => x && !have.has(x.id) && have.add(x.id)), free = MAX_SONGS - d.songs.length; if (more.length > free) toast(`На кассету влезает ${MAX_SONGS} песен`); set({ songs: [...d.songs, ...more.slice(0, free)] }); };
  const go = async () => {
    setBusy(0);
    try {
      const link = await send({ ...d, songs: d.songs.map((s) => s.song) }, setBusy);
      setReady(link);
      setD(blank());
    } catch { toast(navigator.onLine ? 'Не получилось отправить голосовое или рисунок. Попробуй ещё раз или убери их' : 'Нет интернета. Кассета сохранена, отправь её позже'); }
    setBusy(null);
  };
  const letter = { ...d, from: S.me.name };
  const missing = !d.title.trim() ? 'Придумай название' : !d.songs.length ? 'Добавь хотя бы одну песню' : '';
  return (
    <div class="maker">
      <h1>Музыкальное послание</h1>
      <Tape letter={letter} turning={!S.still} class="maker-tape" />
      <div class="hues" role="group" aria-label="Цвет кассеты">{HUES.map((h, i) => <button key={h} style={{ '--h': h }} aria-label={`Цвет кассеты ${i + 1}`} aria-pressed={d.hue === i} onClick={() => set({ hue: i })} />)}</div>
      <div class="form">
        <label>Название<input value={d.title} maxLength={60} placeholder="Например, Для ночной дороги" onInput={(e) => set({ title: e.currentTarget.value })} /></label>
        <label>От кого<input value={S.me.name} maxLength={24} placeholder="Твоё имя" onInput={(e) => saveMe({ name: e.currentTarget.value })} /></label>
        <label>Пара слов, если хочется<textarea value={d.note} maxLength={300} rows={2} onInput={(e) => set({ note: e.currentTarget.value })} /></label>
      </div>
      <h2>Обложка</h2>
      <Draw strokes={d.strokes} paper={d.paper} onChange={set} />
      <h2>Голос</h2>
      <Voice voice={d.voice} onChange={(voice) => set({ voice })} />
      <div class="head"><h2>Песни</h2><button class="link" onClick={() => setPick(true)}>Добавить</button></div>
      {!d.songs.length && <p class="plain dim">Друг услышит те песни, которые есть у него самого или открыты в сети. Твои файлы никуда не отправляются.</p>}
      <ol class="rows numbered">{d.songs.map((s, i) => <li class="row" key={s.id}><span class="no">{i + 1}</span><span class="row-main"><span class="row-text"><b>{s.song.title}</b><span>{s.song.artist || 'Неизвестный исполнитель'}</span></span></span>
        {i > 0 && <button class="icon" aria-label={`Поднять: ${s.song.title}`} onClick={() => { const x = [...d.songs]; [x[i - 1], x[i]] = [x[i], x[i - 1]]; set({ songs: x }); }}><I.Up size={19} /></button>}
        <button class="icon" aria-label={`Убрать: ${s.song.title}`} onClick={() => set({ songs: d.songs.filter((y) => y !== s) })}><I.Close size={18} /></button></li>)}</ol>
      <button class={`btn main wide ${busy !== null ? 'busy' : ''}`} disabled={!!missing || busy !== null} onClick={go}>{busy !== null ? `Запечатываю${busy ? `, ${Math.round(busy * 100)}%` : ''}` : missing || 'Запечатать'}</button>
      {S.letters.length > 0 && <><h2>Мои послания</h2><ul class="rows">{S.letters.map((x) => <li class="row" key={x.link}><button class="row-main" onClick={() => onOpen(readLink(x.link))}>
        <span class="cover letter-cover"><Drawing strokes={x.letter.strokes} paper={x.letter.paper} /></span>
        <span class="row-text"><b>{x.letter.title}</b><span>{x.out ? 'Отправлено' : x.letter.from || 'От друга'}, {new Date(x.at).toLocaleDateString('ru', { day: 'numeric', month: 'long' })}</span></span></button>
        <button class="icon" aria-label={`Поделиться: ${x.letter.title}`} onClick={() => shareLink(x.link, invite(x.letter))}><I.Share size={20} /></button>
        <button class="icon" aria-label={`Убрать из списка: ${x.letter.title}`} onClick={() => dropLetter(x)}><I.Close size={18} /></button></li>)}</ul></>}
      <Sheet open={pick} onClose={() => setPick(false)} title="Песни для кассеты" bare><div class="sheet-body" data-scroll>
        <SongPicker title={`На кассете: ${songsWord(d.songs.length)}`} picked={ids} onDone={() => setPick(false)} onMany={add} onPick={(t) => (ids.has(t.id) ? set({ songs: d.songs.filter((x) => x.id !== t.id) }) : add([t]))} /></div></Sheet>
      <Sheet open={!!ready} onClose={() => setReady('')} title="Кассета готова"><div class="sheet-body" data-scroll><Ready link={ready} onOpen={() => { setReady(''); onOpen(readLink(ready)); }} /></div></Sheet>
    </div>
  );
}
const invite = (l) => `Тебе кассета «${l.title}»`;
function Ready({ link, onOpen }) {
  const last = useRef(link);
  if (link) last.current = link;
  const x = S.letters.find((y) => y.link === last.current);
  if (!x) return null;
  return <div class="ready"><Tape letter={x.letter} /><h2>Кассета запечатана</h2><p class="plain dim">Отправь ссылку другу. Приложение ему не нужно, кассета откроется в браузере.</p>
    <button class="btn main wide" onClick={() => shareLink(x.link, invite(x.letter))}><I.Share size={20} />Отправить</button>
    <button class="btn wide" onClick={() => copyLink(x.link)}>Скопировать ссылку</button><button class="link" onClick={onOpen}>Посмотреть, как увидит друг</button></div>;
}

/* ---------- Распаковка ---------- */

const sound = new Audio();
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

export function LetterPage({ link, onOwn, onInstall, onFind }) {
  const [l, setL] = useState(null), [bad, setBad] = useState(''), [stage, setStage] = useState(0), [voice, setVoice] = useState(''), [saved, setSaved] = useState(false), [lost, setLost] = useState(new Set());
  const bytes = useRef(null), alive = useRef(true);
  const read = async () => {
    setBad('');
    try {
      const letter = await readLetter(link.data ? fromB64(link.data) : await fetchStored(fromB64(link.key)));
      if (!alive.current) return;
      setL(letter);
      const same = S.letters.find((x) => readLink(x.link)?.data === link.data && readLink(x.link)?.key === link.key);
      if (!same) keep({ at: Date.now(), link: link.data ? letterLink(fromB64(link.data)) : storedLink(link.key), letter });
      if (letter.voice) bytes.current = (async () => {
        const k = `voice:${letter.voice.key}`, had = await db.get('kv', k).catch(() => null);
        if (had) return had;
        const b = await fetchStored(fromB64(letter.voice.key));
        db.put('kv', k, b).catch(() => {});
        return b;
      })();
      bytes.current?.catch(() => {});
    } catch { if (alive.current) setBad(link.data ? 'Ссылка обрезана или испорчена. Попроси друга прислать её ещё раз.' : navigator.onLine ? 'Кассета не открылась. Возможно, её уже нет в сети. Попроси друга прислать её ещё раз.' : 'Нет интернета.'); }
  };
  useEffect(() => { read(); return () => { alive.current = false; sound.pause(); }; }, []);
  if (bad) return <div class="empty"><h1>Не открывается</h1><p>{bad}</p><button class="btn main" onClick={read}>Попробовать ещё раз</button></div>;
  if (!l) return <div class="empty"><Ghost /><p role="status">Несу твою кассету</p></div>;

  const songs = l.songs.map((song, i) => playlistEntry({ ...song, key: `${i}` }, embedFromLink(song)));
  const play = (i, auto = 0) => { sound.pause(); setVoice(''); if (!auto) setLost((x) => { const y = new Set(x); y.delete(songs[i].key); return y; }); playOnline(songs[i], songs, l.title, true, { quiet: true, auto, onLost: (t) => alive.current && setLost((x) => new Set(x).add(t.key)) }); };
  const speak = async (then) => {
    if (voice === 'on') { sound.pause(); setVoice(''); return; }
    hush();
    setVoice('wait');
    sound.src = SILENCE; sound.play().catch(() => {}); // разрешение на звук берём сразу, в момент касания
    try {
      const url = URL.createObjectURL(wavOf(await bytes.current));
      if (!alive.current) return;
      sound.src = url;
      sound.onended = () => { URL.revokeObjectURL(url); setVoice(''); if (then) then(); };
      await sound.play();
      setVoice('on');
    } catch { setVoice(''); bytes.current = fetchStored(fromB64(l.voice.key)); bytes.current.catch(() => {}); toast('Голосовое не загрузилось. Нажми ещё раз'); }
  };
  const unwrap = () => {
    if (stage) return;
    unlockSound();
    hush();
    if (l.voice) { sound.src = SILENCE; sound.play().catch(() => {}); }
    setStage(1);
    const fast = S.still;
    setTimeout(() => alive.current && setStage(2), fast ? 0 : 900);
    setTimeout(() => { if (!alive.current) return; setStage(3); if (l.voice) speak(() => play(0, 1)); }, fast ? 50 : 2300);
  };
  const save = async () => {
    const list = makeList({ title: l.title, tracks: l.songs }, 'file', await listId(null, { title: l.title, tracks: l.songs })), at = Date.now();
    S.playlists = [{ ...list, updated: at, added: at }, ...S.playlists.filter((x) => x.id !== list.id)];
    await db.put('kv', 'playlists', S.playlists).catch(() => {});
    changed();
    setSaved(true);
    toast('Кассета сохранена в «Медиатека», «Онлайн»');
  };
  const now = web()?.session.title === l.title ? web() : null;
  return (
    <div class="letter" data-stage={stage}>
      <div class="unpack" style={{ '--hue': HUES[l.hue] }}>
        <button class="parcel" onClick={unwrap} disabled={stage > 0} aria-label="Открыть послание">
          <span class="env-back" />
          <span class="env-tape"><Tape letter={l} turning={voice === 'on' || !!now?.playing} /></span>
          <span class="env-front"><i class="env-to">От кого</i><b>{l.from || 'Твой друг'}</b></span>
          <span class="env-flap" />
          <span class="env-seal"><Ghost /></span>
        </button>
      </div>
      {stage < 3 ? <p class="tap-hint" role="status">{stage ? '\u00a0' : 'Нажми, чтобы открыть'}</p> : <div class="inside">
        <h1>{l.title}</h1>
        <p class="dim">{l.from ? `${l.from}, ` : ''}{songsWord(l.songs.length)}</p>
        {l.note && <blockquote>{l.note}</blockquote>}
        {l.voice && <button class="voice" onClick={() => speak(() => play(0, 1))}><span class="icon solid">{voice === 'on' ? <I.Pause size={20} /> : <I.Play size={20} />}</span><span class="row-text"><b>{voice === 'wait' ? 'Загружаю голосовое' : `Голосовое, ${time(l.voice.seconds)}`}</b><span>{voice === 'on' ? 'Потом начнётся музыка' : 'Послушать'}</span></span></button>}
        <div class="playbar"><button class="btn main" onClick={() => play(0, 1)}><I.Play size={18} />Слушать кассету</button><button class="btn" disabled={saved} onClick={save}>{saved ? 'Сохранено' : 'Сохранить себе'}</button></div>
        <ol class="rows numbered"><Lazy items={songs} render={(s, i) => { const on = now?.requested.key === s.key; const none = lost.has(s.key) && !(on && now.loading), cut = S.preview?.key === `cassette:${s.key}` && S.preview; return <li class={`row ${on && !none || cut ? 'on' : ''}`} key={s.key}><span class="no">{Number(s.key) + 1}</span><button class="row-main" onClick={() => play(Number(s.key))}><span class="row-text"><b>{s.title}</b><span>{none ? 'Целиком не нашлась' : on && now.loading ? 'Ищу запись' : s.artist || 'Неизвестный исполнитель'}</span></span></button>
          {none && <button class="link" onClick={() => togglePreview(`cassette:${s.key}`, { song: s })}>{cut ? cut.state === 'busy' ? 'Ищу' : 'Стоп' : 'Отрывок'}</button>}
          <button class="icon" aria-label={`Найти: ${s.title}`} onClick={() => onFind(l.songs[Number(s.key)])}><I.Search size={19} /></button></li>; }} /></ol>
        <p class="plain dim">Играют песни, которые уже есть у тебя, и записи из открытого доступа. У остальных можно включить отрывок или поискать другую версию кнопкой справа.</p>
        <div class="reply"><h2>Ответить кассетой</h2><p class="plain dim">Собери свою: песни, рисунок и пара слов голосом.</p><button class="btn main" onClick={onOwn}><I.Cassette size={22} />Записать кассету</button>{onInstall && <button class="link" onClick={onInstall}>Поставить Hollow Music себе</button>}</div>
      </div>}
    </div>
  );
}

