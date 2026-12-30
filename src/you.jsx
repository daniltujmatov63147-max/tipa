import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { S, coverUrl, emit, library, toast, saveKv } from './store.js';
import * as player from './player.js';
import { playSong, onlineSongs } from './songs.js';
import { log } from './journal.js';
import { dayOf, songKey } from './diary.js';
import { AWARDS } from './award-rules.js';
import { compare, decode, genreName, HUES } from './taste.js';
import { daysWord } from './memories.js';
import { printOf, drawPrint } from './dna-art.js';
import { KICK, onPulse } from './pulse.js';
import { addFriend, awardOf, awardSeen, awardsNow, deleteMemo, dnaLink, dropFriend, learnKinds, memories, memosOf, myDna, openGift, photoId, saveMemo, setMe, setWear, shrink } from './you.js';
import { Cover, Ghost, Sheet, TrackCover } from './ui.jsx';
import { setLook, setRoom, setTint } from './actions.js';
import { mainArtist, norm, plural } from './text.js';
import * as I from './icons.jsx';

const longDate = (ms) => new Date(ms).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' });
const timesWord = (n) => plural(n, 'раз', 'раза', 'раз');
const percent = (x) => `${Math.round(x * 100)}%`;

/* ---------- Отпечаток ---------- */

export function Print({ dna, class: cls = '', label }) {
  const ref = useRef(), print = useMemo(() => printOf(dna), [dna.code || dna]);
  useEffect(() => {
    const el = ref.current, g = el.getContext('2d');
    let raf = 0, last = 0, beat = 0, seen = true, start = performance.now();
    const paint = (now) => {
      const box = el.clientWidth, size = Math.min(1100, Math.round(box * Math.min(3, devicePixelRatio || 1)));
      if (!size) return;
      if (el.width !== size) el.width = el.height = size;
      drawPrint(g, size, print, (now - start) / 1000 + 20, beat, document.documentElement.dataset.theme === 'dark');
    };
    const ro = new ResizeObserver(() => paint(performance.now()));
    ro.observe(el);
    if (S.still) return () => ro.disconnect();
    const io = new IntersectionObserver((e) => { seen = e.at(-1).isIntersecting; });
    io.observe(el);
    const loop = (now) => { raf = requestAnimationFrame(loop); if (!seen || now - last < 32) return; last = now; paint(now); };
    raf = requestAnimationFrame(loop);
    const off = onPulse((level) => { beat = level(KICK); });
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); off(); };
  }, [print, S.still, S.theme, S.tint]);
  return <canvas class={`print ${cls}`} ref={ref} role="img" aria-label={label || 'Отпечаток музыкального вкуса'} />;
}

const HOURS = [[5, 'утром'], [12, 'днём'], [17, 'вечером'], [23, 'ночью']];
function traits(p) {
  const out = [];
  if (p.energy !== null) out.push(['Характер', p.energy > 0.62 ? 'Качовый' : p.energy < 0.4 ? 'Грустный' : 'Спокойный']);
  if (p.bpm) out.push(['Темп', `${Math.round(p.bpm)} ударов в минуту`]);
  if (p.hours) { const h = p.hours.indexOf(Math.max(...p.hours)); out.push(['Чаще всего слушаешь', `${HOURS.findLast(([from]) => h >= from)?.[1] || 'ночью'}, около ${h}:00`]); }
  return out;
}
const Kinds = ({ p }) => p.genres.length > 0 && (
  <ul class="kinds">{p.genres.slice(0, 6).map((g) => <li key={g.id} style={{ '--hue': HUES[g.id] }}><i /><span>{genreName(g.id)}</span><b>{Math.max(1, Math.round(g.w * 100))}%</b></li>)}</ul>);

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('Не получилось скопировать'); }
}
async function share(link) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Моя музыкальная ДНК', text: 'Сравним, насколько совпадает наша музыка?', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  copy(link, 'Ссылка скопирована, отправь её другу');
}

// Счёт по всей медиатеке, поэтому только когда что-то изменилось.
const useDna = () => useMemo(myDna, [S.tracks, S.kinds, S.me.name, S.onlineStats, log(), S.listening === null]);

export function DnaPage({ openPage }) {
  const me = useDna(), [text, setText] = useState('');
  useEffect(() => { learnKinds(); }, []);
  const names = me.artists.slice(0, 5).map((a) => me.names.get(a.h));
  const paste = (e) => {
    e.preventDefault();
    const id = addFriend(text);
    if (!id) { toast('Это не похоже на ссылку с ДНК'); return; }
    setText('');
    openPage({ type: 'match', id });
  };
  if (!me.artists.length) return <div class="you"><h1>Музыкальная ДНК</h1><p class="none">Добавь музыку, и здесь появится отпечаток твоего вкуса.</p></div>;
  return (
    <div class="you">
      <h1>Музыкальная ДНК</h1>
      <Print dna={me} class="big" />
      <Kinds p={me} />
      {!me.genres.length && <p class="fine">Жанры ещё не известны: в файлах они не записаны. {navigator.onLine ? 'Узнаю их по исполнителям, это займёт около минуты.' : 'Появится интернет, и я узнаю их по исполнителям.'}</p>}
      <dl class="traits"><div><dt>Любимые исполнители</dt><dd>{names.join(', ')}</dd></div>
        {traits(me).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p class="fine">Узор складывается из исполнителей, цвет из жанров, число линий из темпа. Край вытянут к часам, когда у тебя играет музыка.</p>
      <h2>Сравнить с другом</h2>
      <label class="search name"><input type="text" value={S.me.name} maxLength={24} placeholder="Твоё имя, его увидит друг" aria-label="Твоё имя" onChange={(e) => setMe({ name: e.currentTarget.value })} /></label>
      <button class="btn main wide" onClick={() => share(dnaLink(me.code))}><I.Share size={20} />Отправить мою ДНК</button>
      <form class="paste" onSubmit={paste}><label class="search"><input type="text" value={text} placeholder="Вставь ссылку друга" aria-label="Ссылка друга" autocapitalize="off" autocomplete="off" onInput={(e) => setText(e.currentTarget.value)} /></label>
        <button class="btn" disabled={!text.trim()}>Сравнить</button></form>
      <p class="fine">В ссылке нет списка твоих песен и имён исполнителей. Друг увидит только тех, кого слушает и сам.</p>
      {S.friends.length > 0 && <ul class="rows">{S.friends.map((f) => { const p = decode(f.code); return p && (
        <li class="row" key={f.id}><button class="row-main" onClick={() => openPage({ type: 'match', id: f.id })}>
          <span class="cover friend"><Still dna={p} /></span><span class="row-text"><b>{f.name}</b><span>{longDate(f.added)}</span></span><b class="score">{compare(me.seen, p).score ?? 0}%</b></button></li>); })}</ul>}
    </div>
  );
}
// Маленький неподвижный отпечаток для списков.
function Still({ dna }) {
  const ref = useRef();
  useEffect(() => { ref.current.width = ref.current.height = 150; drawPrint(ref.current.getContext('2d'), 150, printOf(dna), 20, 0, document.documentElement.dataset.theme === 'dark'); }, [dna.code || dna.artists.map((x) => x.h).join(), S.theme, S.tint]);
  return <canvas ref={ref} aria-hidden="true" />;
}

const PARTS = { artists: 'Исполнители', genres: 'Жанры', mood: 'Настроение и темп', hours: 'Время, когда слушаете' };
const verdict = (n) => (n >= 85 ? 'Музыкальные близнецы' : n >= 65 ? 'Очень похожий вкус' : n >= 45 ? 'Есть что послушать вместе' : n >= 25 ? 'Разные, но пересекаетесь' : 'Совсем разная музыка');
function Counter({ to }) {
  const [n, set] = useState(S.still ? to : 0);
  useEffect(() => {
    if (S.still) { set(to); return; }
    let raf, start = performance.now();
    const f = (now) => { const x = Math.min(1, (now - start) / 1300); set(Math.round(to * (1 - (1 - x) ** 3))); if (x < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{n}%</>;
}
export function MatchPage({ id, goBack }) {
  const me = useDna(), f = S.friends.find((x) => x.id === id), them = useMemo(() => f && decode(f.code), [f?.code]);
  const [sure, setSure] = useState(false);
  if (!them) return <p class="none">Этой ДНК больше нет</p>;
  const mine = me.artists.length > 0, r = mine && compare(me.seen, them);
  if (!mine) return (
    <div class="you"><h1>{f.name === 'Друг' ? 'ДНК друга' : `ДНК: ${f.name}`}</h1><Print dna={them} class="big" /><Kinds p={them} />
      <p class="plain">Здесь пока нет твоей музыки, поэтому сравнить не с чем. Если Hollow Music уже стоит на экране «Домой», открой его, зайди в «Музыкальную ДНК» и вставь эту ссылку.</p>
      <button class="btn main wide" onClick={() => copy(dnaLink(f.code), 'Ссылка скопирована')}>Скопировать ссылку</button></div>);
  return (
    <div class="you match">
      <h1>{S.me.name || 'Ты'} и {f.name}</h1>
      <div class="pair-prints"><Print dna={me} label="Твой отпечаток" /><Print dna={them} label={`Отпечаток: ${f.name}`} /></div>
      <p class="big-score"><b><Counter to={r.score ?? 0} /></b><span>{verdict(r.score ?? 0)}</span></p>
      <ul class="meters">{r.parts.map((p) => <li key={p.id}><span>{PARTS[p.id]}</span><b>{percent(p.value)}</b><i style={{ '--p': p.value }} /></li>)}</ul>
      <h2>Общие исполнители</h2>
      <p class="plain">{r.common.length ? r.common.slice(0, 12).map((h) => me.names.get(h)).join(', ') : 'Среди любимых ни одного общего. Зато есть чем поделиться.'}</p>
      <button class="btn main wide" onClick={() => share(dnaLink(me.code))}><I.Share size={20} />Отправить свою в ответ</button>
      <button class="link danger" onClick={() => { if (!sure) return setSure(true); goBack(); dropFriend(id); }}>{sure ? 'Точно убрать?' : 'Убрать из списка'}</button>
    </div>
  );
}

/* ---------- Воспоминания ---------- */

const songOf = (m) => library().find((t) => t.id === m.track || songKey(t) === m.key) || onlineSongs().find((t) => songKey(t) === m.key);
function playMemory(m) {
  const t = songOf(m);
  if (!t) { toast('Этой песни больше нет в медиатеке'); return; }
  if (t.online) playSong(t, [t], 'Воспоминания');
  else player.play(library().map((x) => x.id), { startId: t.id, title: 'Воспоминания', shuffle: true });
}
function Photo({ id, at }) {
  const [url, set] = useState('');
  useEffect(() => { let live = true; coverUrl(photoId(id)).then((u) => live && set(u)); return () => { live = false; }; }, [id, at]);
  return url ? <img class="memo-photo" src={url} alt="Фотография к воспоминанию" /> : null;
}
function MemoryCard({ m, onMemo }) {
  if (m.kind === 'taste') return (
    <article class="memory"><p class="memory-text">{m.text}</p>
      {m.moves.length > 0 && <ul class="moves">{m.moves.map((x) => <li key={x.id} style={{ '--hue': HUES[x.id] }}><span>{genreName(x.id)}</span><i><em style={{ '--p': x.was }} /><em style={{ '--p': x.now }} /></i><b>{percent(x.was)} → {percent(x.now)}</b></li>)}</ul>}
      <p class="fine">{[m.is && (m.is === m.was ? `Любимый исполнитель прежний: ${m.is}.` : `Чаще всех был ${m.was}, теперь ${m.is}.`), Math.abs(m.energy) > 0.04 && (m.energy > 0 ? 'Музыка стала бодрее.' : 'Музыка стала спокойнее.'), m.newcomers.length > 0 && `Новые имена: ${m.newcomers.join(', ')}.`].filter(Boolean).join(' ')}</p></article>);
  const t = songOf(m), memo = m.memo && S.memos.find((x) => x.id === m.memo);
  return (
    <article class="memory"><p class="memory-text">{m.text}</p>
      {memo && <>{memo.photo > 0 && <Photo id={memo.id} at={memo.photo} />}{memo.text && <p class="memo-text">{memo.text}</p>}</>}
      <div class="memory-song"><button class="row-main" aria-label={`Включить: ${m.title}`} onClick={() => playMemory(m)}>{t && !t.online ? <TrackCover t={t} /> : <Cover />}<span class="row-text"><b>{m.title}</b><span>{m.artist || 'Неизвестный исполнитель'}</span></span><span class="icon solid"><I.Play size={20} /></span></button></div>
      {!memo && t && <button class="link" onClick={() => onMemo(t)}>Записать воспоминание</button>}</article>
  );
}

// Список считается по дневнику; день в ключе, чтобы в полночь появилось новое.
const useMemories = () => useMemo(memories, [dayOf(new Date()), S.tracks, S.memos, S.kinds, log(), S.onlineStats]);
export function MemoriesPage({ onMemo }) {
  const { list, today } = useMemories(), days = log().days, first = [...days.keys()][0];
  return (
    <div class="you">
      <h1>Воспоминания</h1>
      {today ? <><h2>Сегодня</h2><MemoryCard m={today} onMemo={onMemo} /></>
        : <p class="notice">{first ? `Дневник ведётся ${daysWord(days.size)}.` : 'Дневник начинается с первой песни.'} Что ты слушал раньше, приложение не записывало, поэтому первые воспоминания появятся через несколько дней, а «Ровно год назад» через год.</p>}
      {list.length > 1 && <><h2>Ещё можно вспомнить</h2>{list.filter((x) => x !== today).slice(0, 6).map((m) => <MemoryCard key={m.id} m={m} onMemo={onMemo} />)}</>}
      <h2>Твои записи</h2>
      {!S.memos.length && <p class="plain dim">Прикрепи к песне фотографию или пару слов: где ты был, с кем слушал. Нажми «⋯» у любой песни и выбери «Записать воспоминание».</p>}
      {S.memos.map((x) => <Memo key={x.id} x={x} onMemo={onMemo} />)}
    </div>
  );
}
function Memo({ x, onMemo, bare }) {
  return (
    <article class="memory memo">{x.photo > 0 && <Photo id={x.id} at={x.photo} />}
      {!bare && <div class="memory-song"><button class="row-main" aria-label={`Включить: ${x.title}`} onClick={() => playMemory(x)}><span class="row-text"><b>{x.title}</b><span>{x.artist}</span></span><span class="icon solid"><I.Play size={20} /></span></button></div>}
      {x.text && <p class="memo-text">{x.text}</p>}
      <div class="memo-foot"><time>{longDate(x.added)}</time><button class="link" onClick={() => onMemo(x, x.id)}>Изменить</button></div></article>
  );
}
export function MemoForm({ t, id, onDone }) {
  const old = S.memos.find((m) => m.id === id), past = old ? [] : memosOf(t);
  const [text, setText] = useState(old?.text || ''), [photo, setPhoto] = useState(undefined), [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  useEffect(() => { if (!photo) { setUrl(''); return; } const u = URL.createObjectURL(photo); setUrl(u); return () => URL.revokeObjectURL(u); }, [photo]);
  const has = photo || (old?.photo > 0 && photo === undefined);
  const pick = async (e) => {
    const f = e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!f) return;
    setBusy(true);
    try { setPhoto(await shrink(f)); } catch { toast('Эта картинка не открылась, попробуй другую'); }
    setBusy(false);
  };
  const save = async (e) => {
    e.preventDefault();
    if (!text.trim() && !has) { toast('Напиши пару слов или добавь фотографию'); return; }
    setBusy(true);
    try { await saveMemo(t, { id, text, photo }); onDone(); toast('Воспоминание сохранено'); } catch { setBusy(false); toast('Не хватило места, чтобы сохранить'); }
  };
  return (
    <form class="form memo-form" onSubmit={save}>
      <h2>Воспоминание</h2><p class="plain dim">{t.title}{t.artist && `, ${t.artist}`}</p>
      {has && (url ? <img class="memo-photo" src={url} alt="Выбранная фотография" /> : old && <Photo id={old.id} at={old.photo} />)}
      <div class="playbar"><label class="btn">{has ? 'Другая фотография' : <><I.Plus size={20} />Фотография</>}<input type="file" accept="image/*" class="hidden-input" onChange={pick} /></label>
        {has && <button type="button" class="btn" onClick={() => setPhoto(null)}>Убрать</button>}</div>
      <textarea value={text} rows={4} maxLength={2000} placeholder="Где ты был, с кем слушал, что чувствовал" aria-label="Текст воспоминания" onInput={(e) => setText(e.currentTarget.value)} />
      <button class="btn main" disabled={busy}>Сохранить</button>
      {old && <button type="button" class="link danger" onClick={() => { if (!sure) return setSure(true); deleteMemo(id); onDone(); }}>{sure ? 'Точно удалить?' : 'Удалить воспоминание'}</button>}
      {past.length > 0 && <><h2>Уже записано</h2>{past.map((x) => <Memo key={x.id} x={x} bare onMemo={() => {}} />)}</>}
    </form>
  );
}

/* ---------- Награды ---------- */

const ICON = { gold: I.Listen, moon: I.Moon, artists: I.Stage, retro: I.Disc, birthday: I.Gift };
const isOn = { gold: () => S.wear === 'gold', birthday: () => S.wear === 'birthday', moon: () => S.tint === 'moon' && !S.room, retro: () => S.look === 'retro' && !S.room, artists: () => S.room === 'hall' };
// Что делает кнопка у полученной награды.
function applyAward(id, openPage) {
  const on = isOn[id]();
  // В комнате своя сцена и свой цвет: луны и проигрывателя за ней не видно, поэтому выходим из неё.
  if ((id === 'moon' || id === 'retro') && !on && S.room) setRoom('');
  if (id === 'gold' || id === 'birthday') setWear(on ? '' : id);
  else if (id === 'moon') setTint(on ? 'cover' : 'moon');
  else if (id === 'retro') setLook(on ? 'auto' : 'retro');
  else openPage({ type: 'room' });
}
const actName = (id) => { const on = isOn[id](); return id === 'artists' ? 'Комнаты' : id === 'gold' || id === 'birthday' ? (on ? 'Снять' : 'Надеть') : on ? 'Выключить' : 'Включить'; };
const count = (id, p) => (id === 'birthday' ? '' : id === 'gold' ? `${p.now} из ${p.goal} часов` : id === 'moon' ? `${p.now} из ${p.goal} минут` : `${p.now} из ${p.goal}`);
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function AwardsPage({ openPage }) {
  const p = awardsNow(), got = AWARDS.filter((a) => S.awards[a.id]).length;
  return (
    <div class="you">
      <h1>Награды</h1>
      <div class="wardrobe"><Ghost /></div>
      <p class="plain center">{got ? `Открыто ${got} из ${AWARDS.length}` : 'Слушай музыку, и вещи начнут открываться'}</p>
      <ul class="awards">{AWARDS.map((a) => { const has = !!S.awards[a.id], Icon = ICON[a.id], x = p[a.id]; return (
        <li key={a.id} class={has ? 'has' : ''}><span class="award-icon"><Icon size={26} /></span>
          <div><b>{a.name}</b><span>{a.how}</span>
            {!has && a.id !== 'birthday' && <><i class="meter" style={{ '--p': x.part }} /><small>{count(a.id, x)}{a.id === 'retro' && p.decades.length > 0 && `: ${p.decades.map((d) => `${d}-е`).join(', ')}`}</small></>}
            {has && <small>Получено {longDate(S.awards[a.id])}</small>}
            {a.id === 'birthday' && <Birthday />}</div>
          {has && <button class={`btn ${isOn[a.id]() ? 'lit' : ''}`} onClick={() => applyAward(a.id, openPage)}>{actName(a.id)}</button>}</li>); })}</ul>
      <p class="fine">Награды меняют только вид. Раньше приложение не записывало, сколько играла музыка, поэтому прошлые часы посчитаны примерно, по счётчикам песен.</p>
    </div>
  );
}
function Birthday() {
  const [m, d] = S.me.day ? S.me.day.split('-').map(Number) : [0, 0], [half, setHalf] = useState({ m, d });
  const put = (part) => { const x = { ...half, ...part }; const max = new Date(2024, x.m || 1, 0).getDate(); if (x.d > max) x.d = max; setHalf(x); setMe({ day: x.m && x.d ? `${String(x.m).padStart(2, '0')}-${String(x.d).padStart(2, '0')}` : '' }); };
  return (
    <span class="bday"><select aria-label="День рождения" value={half.d} onChange={(e) => put({ d: +e.currentTarget.value })}><option value={0}>День</option>{Array.from({ length: new Date(2024, half.m || 1, 0).getDate() }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
      <select aria-label="Месяц рождения" value={half.m} onChange={(e) => put({ m: +e.currentTarget.value })}><option value={0}>Месяц</option>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select></span>
  );
}

const GIVEN = { gold: 'Сто часов музыки. Призрак теперь в золоте.', moon: 'Ты слушаешь музыку, пока все спят. За это в приложении взошла луна.', artists: 'Сто разных исполнителей. Для тебя открылась редкая комната.', retro: 'Музыка пяти десятилетий. Проигрыватель с настоящей иглой твой.', birthday: 'Колпак можно надевать в любой день.' };
export function AwardSheet({ openPage }) {
  const now = S.awardNew[0], last = useRef(now);
  if (now) last.current = now;
  const id = last.current, a = awardOf(id), Icon = id && ICON[id];
  return (
    <Sheet open={!!now && !S.party} onClose={awardSeen} title="Новая награда">
      {a && <div class="sheet-body award-new" data-scroll key={id}>
        <span class="award-rays" aria-hidden="true" />
        {id === 'gold' || id === 'birthday' ? <div class="wardrobe"><Ghost wear={id} /></div> : <span class="award-big"><Icon size={74} /></span>}
        <h2>{a.name}</h2><p class="plain">{GIVEN[id]}</p>
        <button class="btn main wide" onClick={() => { awardSeen(); if (!isOn[id]()) applyAward(id, openPage); }}>{id === 'artists' ? 'Открыть комнаты' : id === 'gold' ? 'Надеть' : 'Включить'}</button>
        <button class="link" onClick={awardSeen}>Потом</button></div>}
    </Sheet>
  );
}

/* ---------- День рождения ---------- */

const HUE = [330, 45, 190, 140, 265, 15];
function confetti(canvas) {
  const g = canvas.getContext('2d'), k = Math.min(2, devicePixelRatio || 1), W = canvas.width = innerWidth * k, H = canvas.height = innerHeight * k;
  const bits = Array.from({ length: 170 }, (_, i) => ({ x: W / 2, y: H * 0.5, vx: (Math.random() - 0.5) * W * 1.7, vy: -H * (0.5 + Math.random() * 0.95), r: Math.random() * 6, s: (5 + Math.random() * 7) * k, h: HUE[i % HUE.length], w: 3 + Math.random() * 6 }));
  let raf, last = performance.now(), age = 0;
  const f = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; age += dt;
    g.clearRect(0, 0, W, H);
    for (const b of bits) {
      b.vy += H * 1.15 * dt; b.vx *= 1 - 1.3 * dt; if (b.vy > H * 0.34) b.vy = H * 0.34;
      b.x += (b.vx + Math.sin(age * b.w) * 40 * k) * dt; b.y += b.vy * dt; b.r += b.w * dt;
      g.save(); g.translate(b.x, b.y); g.rotate(b.r); g.scale(1, Math.cos(b.r * 1.7)); g.fillStyle = `oklch(.78 .17 ${b.h})`; g.fillRect(-b.s / 2, -b.s * 0.3, b.s, b.s * 0.6); g.restore();
    }
    if (age < 7) raf = requestAnimationFrame(f); else g.clearRect(0, 0, W, H);
  };
  raf = requestAnimationFrame(f);
  return () => cancelAnimationFrame(raf);
}
export function Party() {
  const [step, setStep] = useState(''), canvas = useRef(), box = useRef();
  const on = S.party || step;
  useEffect(() => { if (on) box.current?.focus({ preventScroll: true }); }, [!!on]);
  useEffect(() => (step === 'open' && !S.still ? confetti(canvas.current) : undefined), [step]);
  if (!on) return null;
  const open = () => { setStep('open'); openGift(); };
  const best = library().filter((t) => t.plays || t.liked).sort((a, b) => (b.plays || 0) + (b.liked ? 2 : 0) - (a.plays || 0) - (a.liked ? 2 : 0)).slice(0, 25);
  const close = () => setStep('');
  return (
    <div class={`party ${step}`} role="dialog" aria-modal="true" aria-label="С днём рождения" ref={box} tabIndex={-1}>
      <canvas ref={canvas} aria-hidden="true" />
      <div class="balloons" aria-hidden="true">{HUE.map((h, i) => <i key={h} style={{ '--hue': h, '--x': `${6 + i * 17}%`, '--d': `${-i * 1.7}s` }} />)}</div>
      <div class="party-in">
        <div class="wardrobe"><Ghost wear={step ? 'birthday' : ''} /></div>
        <h1>С днём рождения{S.me.name && `, ${S.me.name}`}!</h1>
        {!step ? <><p>Призрак принёс тебе подарок</p><button class="gift" aria-label="Открыть подарок" onClick={open}><span class="gift-lid" /><span class="gift-box" /></button></>
          : <><p>В коробке праздничный колпак, он теперь твой навсегда{best.length > 4 && ', и сборник из песен, которые ты любишь больше всего'}.</p>
            {best.length > 4 && <button class="btn main wide" onClick={() => { player.play(best.map((t) => t.id), { title: 'Мой день рождения', shuffle: false }); close(); }}><I.Play size={20} />Включить мой сборник</button>}
            <button class="btn wide" onClick={close}>Спасибо</button></>}
      </div>
    </div>
  );
}

/* ---------- На главной ---------- */

export function YouHome({ openPage, onMemo }) {
  const { today } = useMemories(), me = useDna(), got = AWARDS.filter((a) => S.awards[a.id]).length;
  return (
    <section class="you-home">
      <div class="you-tiles">
        <button onClick={() => openPage({ type: 'dna' })}><span class="tile-pic">{me.artists.length ? <Still dna={me} /> : <I.Listen size={34} />}</span><b>ДНК</b></button>
        <button onClick={() => openPage({ type: 'memories' })}><span class="tile-pic"><I.Clock size={34} /></span><b>Память</b></button>
        <button onClick={() => openPage({ type: 'awards' })}><span class="tile-pic"><I.Gift size={34} /></span><b>Награды{got > 0 && ` · ${got}`}</b></button>
      </div>
      {today && <><h2>Вспомнить сегодня</h2><MemoryCard m={today} onMemo={onMemo} /></>}
    </section>
  );
}
