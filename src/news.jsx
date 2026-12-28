import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { S, emit, library, saveKv } from './store.js';
import * as A from './actions.js';
import { compose, mineNow, more, refreshFeed } from './feed.js';
import { playOnline } from './web-player.js';
import { followed } from './news.js';
import { togglePreview, stopPreview } from './preview.js';
import { norm, plural } from './text.js';
import { Sheet } from './ui.jsx';
import { OnlineVisual } from './online-visual.jsx';
import * as I from './icons.jsx';

function ago(at) {
  const m = (Date.now() - at) / 6e4;
  if (m < 0) return `выйдет ${new Date(at).toLocaleDateString('ru', { day: 'numeric', month: 'long' })}`;
  if (m < 60) return 'только что';
  if (m < 24 * 60) return `${plural(Math.floor(m / 60), 'час', 'часа', 'часов')} назад`;
  if (m < 48 * 60) return 'вчера';
  if (m < 7 * 24 * 60) return `${plural(Math.floor(m / 1440), 'день', 'дня', 'дней')} назад`;
  return new Date(at).toLocaleDateString('ru', { day: 'numeric', month: 'long' });
}

const hide = (e) => { e.currentTarget.style.display = 'none'; };
const Pic = ({ src, class: cls }) => (src ? <img class={cls} src={src} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onError={hide} /> : null);
const Avatar = ({ name, photo }) => <span class="avatar" aria-hidden="true">{(name || '?')[0].toUpperCase()}<Pic src={photo} /></span>;

const Head = ({ name, photo, note, children }) => (
  <header><Avatar name={name} photo={photo} /><span class="row-text"><b>{name}</b><span>{note}</span></span>{children}</header>
);

function Listen({ id, what, children, name, title, onFind }) {
  const p = S.preview?.key === id ? S.preview : null;
  return (
    <>
      <div class="post-act">
        <button class="btn main" onClick={()=>{
          if (p?.title) playOnline({title:p.title,artist:name,kind:'lookup',id:'lookup:'+id});
          else onFind([name,title].filter(Boolean).join(' '));
        }}><I.Search size={17}/>{p?.title?'Найти целиком':'Найти треки'}</button>
        <button class={`btn ${p?.state === 'busy' ? 'busy' : ''}`} aria-pressed={!!p} onClick={() => togglePreview(id, what)}>
          {p ? <I.Pause size={18} /> : <I.Play size={18} />}{p?.title ? <span class="cut">{p.title}</span> : 'Отрывок'}</button>
        {children}
      </div>
      {p?.state === 'on' && !S.still && <div style={{ marginTop: '10px', '--visual-height': 'clamp(72px, 22vw, 110px)' }}>
        <OnlineVisual p={p} compact />
      </div>}
    </>
  );
}
function Follow({ name }) {
  const on = mineNow().some((a) => norm(a.name) === norm(name));
  return <button class={`btn ${on ? 'lit' : ''}`} aria-pressed={on} onClick={() => (on ? A.unfollow(name) : A.follow(name))}>{on ? 'Подписан' : 'Подписаться'}</button>;
}

const Story = ({ x }) => (
  <article class="post">
    <Head name={x.artist || x.source} photo={x.photo} note={`${x.artist ? `${x.source}, ` : ''}${ago(x.at)}`} />
    <Pic class="wide" src={x.image} />
    <h2>{x.title}</h2>
    {x.text && <p>{x.text}</p>}
    <a class="link" href={x.url} target="_blank" rel="noopener noreferrer">Читать полностью</a>
  </article>
);
const Release = ({ x, isNew, onFind }) => (
  <article class="post">
    <Head name={x.artist} photo={x.photo} note={`${x.at > Date.now() ? 'Скоро' : 'Новый'} ${x.kind}, ${ago(x.at)}`}>{isNew && <em>новое</em>}</Head>
    <Pic class="square" src={x.cover} />
    <h2>{x.title}</h2>
    {x.album && x.at <= Date.now() && <Listen id={x.key} name={x.artist} title={x.title} onFind={onFind} what={{ album: x.album, date: x.date }} />}
  </article>
);
const Fact = ({ x }) => (
  <article class="post fact">
    <Head name={x.artist} photo={x.photo} note="Интересный факт" />
    <p>{x.text}</p>
    <a class="link" href={x.url} target="_blank" rel="noopener noreferrer">Из Википедии</a>
  </article>
);
function Rec({ x, onFind }) {
  const r = x.release;
  return (
    <article class="post">
      <Head name={x.name} photo={x.photo} note={`Может понравиться: рядом с ${x.why}`} />
      <Pic class="square" src={r?.cover || x.photo} />
      {r && <h2>{r.title}</h2>}
      {r && <p>{r.date > new Date().toISOString().slice(0, 10) ? 'Скоро' : 'Новый'} {r.kind}, {ago(Date.parse(r.date))}</p>}
      <Listen id={`r${x.id}`} name={x.name} title={r?.title} onFind={onFind} what={{ album: r && Date.parse(r.date) <= Date.now() ? r.album : 0, date: r?.date, artist: x.id }}>
        <Follow name={x.name} />
      </Listen>
    </article>
  );
}
const KINDS = { story: Story, release: Release, fact: Fact };

export function NewsTab({ on = true, onFind }) {
  const [subs, setSubs] = useState(false);
  const [only, setOnly] = useState('');
  const [n, setN] = useState(12);
  const [end, setEnd] = useState(false);
  const artists = mineNow();
  const who = artists.map((a) => a.name).join('|');
  const make = () => compose({ artists, stories: S.feed.stories, own: S.feed.own, cards: S.feed.artists });
  const [snap, setSnap] = useState(make);
  const [fresh, setFresh] = useState(false);
  const from = useRef(S.feed), names = useRef(who);
  // Метка «новое» остаётся, пока вкладка открыта, а счётчик гаснет сразу.
  const [marks] = useState(() => new Set(S.news.unseen || []));

  useEffect(() => { refreshFeed(); return stopPreview; }, []);
  useEffect(() => { if (on && S.news.unseen?.length) { S.news.unseen.forEach((x) => marks.add(x)); S.news = { ...S.news, unseen: [] }; saveKv('news'); emit(); } });
  const tail = useRef();
  // Лента не прыгает под пальцем: пока человек листает, новое ждёт за кнопкой.
  const update = () => { from.current = S.feed; names.current = who; setSnap(make()); setFresh(false); };
  useEffect(() => {
    const f = from.current;
    if (names.current === who && f.stories === S.feed.stories && f.artists === S.feed.artists && f.own === S.feed.own) return;
    if (tail.current?.closest('[data-scroll]').scrollTop > 200 && names.current === who) { if (!S.feedBusy) setFresh(true); return; }
    const t = setTimeout(update, 400);
    return () => clearTimeout(t);
  }, [S.feed, who, S.feedBusy]);

  const list = useMemo(() => {
    if (only) return snap.mine.filter((x) => x.artist === only);
    const out = [...snap.mine];
    if (snap.mine.length) out.push({ type: 'line', key: 'line' });
    // На три новости один новый исполнитель, а когда новости кончаются, идут только они.
    let r = 0;
    snap.rest.forEach((x, i) => { out.push(x); if (i % 3 === 2 && S.feed.recs[r]) out.push({ type: 'rec', key: `r${S.feed.recs[r].id}`, ...S.feed.recs[r++] }); });
    return out.concat(S.feed.recs.slice(r).map((x) => ({ type: 'rec', key: `r${x.id}`, ...x })));
  }, [snap, only, S.feed.recs]);

  // Похожих подбираем с запасом, пока лента ещё не дошла до конца.
  const need = !only && !end && !S.feedBusy && snap.rest.length > 0 && n + 24 > snap.mine.length + S.feed.recs.length * 4;
  useEffect(() => { if (need) more().then((added) => { if (added === 0) setEnd(true); }).catch(() => {}); }, [need, S.feed.recs.length, n]);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      if (n < list.length) setN((v) => v + 12);
      else if (!only && !end && list.length) more().then((added) => { if (added === 0) setEnd(true); }).catch(() => setEnd(true));
    }, { root: tail.current.closest('[data-scroll]'), rootMargin: '1200px' });
    io.observe(tail.current);
    return () => io.disconnect();
  }, [n, list.length, only, end]);

  const has = new Set(snap.mine.map((x) => x.artist));
  const pick = (name) => { setOnly(only === name ? '' : name); setN(12); update(); };
  return (
    <>
      <div class="head top"><h1>Новинки</h1><button class="link" onClick={() => setSubs(true)}>Подписки</button></div>
      <ul class="circles">
        <li><button onClick={() => setSubs(true)}><span class="avatar add"><I.Plus size={26} /></span><span>Добавить</span></button></li>
        {artists.filter((a) => has.has(a.name)).slice(0, 40).map((a) => (
          <li key={a.name}><button aria-pressed={only === a.name} onClick={() => pick(a.name)}><Avatar name={a.name} photo={S.feed.artists[norm(a.name)]?.photo} /><span>{a.name}</span></button></li>))}
      </ul>
      {fresh && <button class="btn main fresh" onClick={() => { tail.current.closest('[data-scroll]').scrollTo({ top: 0, behavior: S.still ? 'instant' : 'smooth' }); setN(12); update(); }}>Есть новое</button>}
      {S.feedError && <p class="notice">Лента не загрузилась. Проверь интернет. <button class="link" onClick={() => refreshFeed(true)}>Повторить</button></p>}
      {S.feedBusy && <p class="none busy" role="status">Собираю новости</p>}
      {!artists.length && <p class="notice">Подпишись на исполнителей, и новости о них будут первыми. Те, чьи треки ты загрузил, добавятся сами.</p>}
      <div class="feed">
        {list.slice(0, n).map((x) => {
          if (x.type === 'line') return <h2 class="feed-line" key="line">О твоих исполнителях всё. Дальше другая музыка</h2>;
          if (x.type === 'rec') return <Rec key={x.key} x={x} onFind={onFind} />;
          const Kind = KINDS[x.type];
          return <Kind key={x.key} x={x} onFind={onFind} isNew={marks.has(x.id)} />;
        })}
      </div>
      <p class="none" ref={tail}>{n >= list.length && list.length > 0 && !only && !end && <span class="busy">Ищу ещё</span>}</p>
      <Sheet open={subs} onClose={() => setSubs(false)} title="Подписки"><div class="sheet-body" data-scroll><Subscriptions /></div></Sheet>
    </>
  );
}

function Subscriptions() {
  const [name, setName] = useState('');
  const artists = followed(library(), S.news.follow, S.news.muted, 1000);
  return (
    <>
      <h2>Подписки</h2>
      <p class="plain dim">Новости об этих исполнителях идут первыми. Все, чьи треки есть в медиатеке, подключаются сами.</p>
      <form class="search" onSubmit={(e) => { e.preventDefault(); A.follow(name); setName(''); document.activeElement?.blur(); }}>
        <I.Plus size={20} /><input placeholder="Имя исполнителя" value={name} onInput={(e) => setName(e.currentTarget.value)} enterkeyhint="done" aria-label="Имя исполнителя" />
        {name && <button class="link">Добавить</button>}
      </form>
      <ul class="rows">{artists.map((a) => (
        <li class="row" key={a.name}><span class="row-main"><Avatar name={a.name} photo={S.feed.artists[norm(a.name)]?.photo} /><span class="row-text"><b>{a.name}</b></span></span>
          <button class="link" aria-label={`Отписаться: ${a.name}`} onClick={() => A.unfollow(a.name)}>Отписаться</button></li>))}</ul>
    </>
  );
}
