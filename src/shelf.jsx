import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { S, current, emit } from './store.js';
import * as player from './player.js';
import { web } from './web-player.js';
import { tracksWord } from './actions.js';
import { Cover, Ghost, Sheet, TrackCover } from './ui.jsx';
import { KINDS, albums, fillShelf, isOnShelf, kindName, move, onShelf, putOnShelf, setKind, takeOff } from './shelf.js';
import { LONG, SIZE, START, pose } from './shelf-motion.js';
import { Check, Plus, ShelfIcon } from './icons.jsx';

const R = { show: null, item: null, add: false, edit: false };
const set = (p) => { Object.assign(R, p); emit(); };
export const shelfSheet = () => !!(R.item || R.add || R.show);

const Art = ({ x }) => {
  if (x.own?.cover) return <Cover key={x.own.cover} id={x.own.id} has />;
  const t = x.tracks.find((q) => q.cover);
  return t ? <TrackCover t={t} /> : <Cover />;
};

/* ---------- Коробки и сами носители ---------- */

function Box({ x, kind = x.kind }) {
  return (
    <span class={`box-of ${kind}`}>
      {kind === 'vinyl' && <i class="disc-edge" />}
      {kind === 'usb' ? <Medium x={x} kind="usb" /> : <Art x={x} />}
      {kind === 'cassette' && <b>{x.title}</b>}
    </span>
  );
}
function Medium({ x, kind }) {
  return (
    <span class={`medium ${kind}`}>
      {kind === 'cassette' ? <><i class="label"><b>{x.title}</b></i><i class="window"><i class="reel" /><i class="reel" /></i></> : <Art x={x} />}
    </span>
  );
}

/* ---------- Полка ---------- */

function put(x, e) {
  if (R.show) return;
  const play = () => player.play(x.tracks.map((t) => t.id), { title: x.title, shuffle: false });
  if (S.still) { play(); return; }
  const p = web();
  if (p?.playing) p.toggle(); else if (S.playing) player.toggle();
  set({ show: { x, play, from: e.currentTarget.querySelector('.box-of').getBoundingClientRect() } });
}

export function ShelfView() {
  const list = onShelf(), playing = current() && S.ctx?.title, edit = R.edit && list.length > 0;
  useEffect(() => () => { R.edit = false; }, []);
  return (
    <section class="my-shelf">
      <div class="head"><h2>Моя полка</h2>{list.length > 0 && <button class="link" onClick={() => set({ edit: !R.edit })}>{edit ? 'Готово' : 'Изменить'}</button>}</div>
      {!list.length && <div class="shelf-empty"><p class="plain dim">Поставь сюда альбомы на пластинках, кассетах, дисках или флешках. Нажмёшь на коробку, и дьяволёнок сам вставит её в проигрыватель.</p>
        {albums().length > 0 ? <button class="btn main" onClick={fillShelf}>Расставить мои альбомы</button> : <p class="plain dim">Альбомов пока нет. Собери свой в «Медиатеке» или добавь файлы.</p>}</div>}
      <ul class="boards" data-edit={edit ? '' : undefined}>
        {list.map((x) => (
          <li key={x.id}><button class={playing === x.title ? 'on' : ''} aria-label={edit ? `Изменить: ${x.title}` : `Включить «${x.title}», ${kindName(x.kind).toLowerCase()}`} onClick={(e) => (edit ? set({ item: x.id }) : put(x, e))}>
            <span class="stand"><Box x={x} /></span><span class="tag-line"><b>{x.title}</b></span></button></li>
        ))}
        {(list.length > 0 || albums().length > 0) && <li><button aria-label="Поставить альбом на полку" onClick={() => set({ add: true })}><span class="stand"><span class="box-of add"><Plus size={28} /></span></span><span class="tag-line"><b>Добавить</b></span></button></li>}
      </ul>
    </section>
  );
}

// Кнопка на странице альбома.
export function ShelfButton({ id }) {
  const x = albums().find((a) => a.id === id), on = isOnShelf(id);
  if (!x) return null;
  return <button class="btn shelf-btn" aria-pressed={on} onClick={() => (on ? takeOff(id) : putOnShelf(x))}><ShelfIcon size={20} />{on ? 'Убрать с полки' : 'Поставить на полку'}</button>;
}

function ItemSheet({ id }) {
  const x = onShelf().find((a) => a.id === id);
  if (!x) return null;
  const kind = (k) => () => setKind(id, k);
  return (
    <>
      <div class="menu-head"><Art x={x} /><span class="row-text"><b>{x.title}</b><span>{tracksWord(x.tracks.length)}</span></span></div>
      <div class="media-kinds" role="group" aria-label="На чём лежит альбом">{KINDS.map(([k, name]) => <button key={k} aria-pressed={x.kind === k} onClick={kind(k)}><span class="stand"><Box x={x} kind={k} /></span><span>{name}</span></button>)}</div>
      <div class="menu"><button onClick={() => move(id, -1)}>Сдвинуть влево</button><button onClick={() => move(id, 1)}>Сдвинуть вправо</button>
        <button class="danger" onClick={() => { set({ item: null }); takeOff(id); }}>Убрать с полки</button></div>
    </>
  );
}
function AddSheet() {
  return (
    <>
      <div class="head"><h2>Что поставить?</h2></div>
      <ul class="rows">{albums().map((x) => { const on = isOnShelf(x.id); return (
        <li class="row" key={x.id}><button class="row-main" aria-pressed={on} onClick={() => (on ? takeOff(x.id) : putOnShelf(x, true))}><Art x={x} />
          <span class="row-text"><b>{x.title}</b><span>{[x.sub, tracksWord(x.tracks.length)].filter(Boolean).join(' · ')}</span></span><span class={`tick ${on ? 'yes' : ''}`}>{on && <Check size={18} />}</span></button></li>); })}</ul>
    </>
  );
}

/* ---------- Проигрыватели ---------- */

function Device({ kind }) {
  const metal = <defs><linearGradient id="d-body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="c3" /><stop offset=".5" class="c2" /><stop offset="1" class="c0" /></linearGradient><linearGradient id="d-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="c6" /><stop offset="1" class="c4" /></linearGradient><linearGradient id="d-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="c6 a3" /><stop offset=".6" class="c6 a0" /></linearGradient></defs>;
  const cone = (x, y, r) => <g key={x} transform={`translate(${x} ${y})`}><circle r={r} class="f0 rim" /><g data-p="cone"><circle r={r * 0.8} class="f1 rim thin" /><circle r={r * 0.32} class="f4" /></g></g>;
  return (
    <svg class="device scene" viewBox="0 0 360 170" overflow="visible" aria-hidden="true">{metal}
      {kind === 'vinyl' && <>
        <path d="M34 60h292l22 46H12z" fill="url(#d-body)" class="rim" /><path d="M12 106h336v34a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" fill="url(#d-body)" class="rim" /><path d="M34 148h40v9H34zM286 148h40v9h-40z" class="f0" />
        <ellipse cx="160" cy="81" rx="98" ry="27" fill="url(#d-metal)" class="rim thin" /><ellipse cx="160" cy="77" rx="94" ry="25" class="f1" />
        <g data-p="landed" style="opacity:0" transform="translate(160 75) scale(1 .27)"><circle r="92" class="f0 rim thin" /><g data-p="spin">{[82, 72, 62, 52].map((r) => <circle key={r} r={r} class="groove" />)}<path d="M0 0 36-84A92 92 0 0 1 76-50zM0 0-36 84A92 92 0 0 1-76 50z" class="f5" opacity=".34" /><circle r="29" class="f4" /><path d="M0 0V-29A29 29 0 0 1 29 0z" class="f6" opacity=".7" /></g></g><circle cx="160" cy="74" r="2.500" class="f6" />
        <circle cx="296" cy="76" r="11" fill="url(#d-metal)" class="rim thin" /><g data-p="arm" transform="translate(296 74)"><path d="M0 0-14 30-30 34" class="needle" style="stroke-width:4.500;fill:none" /><path d="M-26 31-38 38" class="arm" style="stroke-width:7" /></g><circle cx="44" cy="127" r="6" class="f4" data-p="lamp" />
      </>}
      {kind === 'cassette' && <>
        <path d="M70 22V6q0-6 6-6h208q6 0 6 6v16" class="pipe" fill="none" /><rect x="8" y="20" width="344" height="134" rx="20" fill="url(#d-body)" class="rim" />{cone(66, 92, 42)}{cone(294, 92, 42)}
        <rect x="118" y="30" width="124" height="16" rx="5" class="f0 rim thin" />{Array.from({ length: 9 }, (_, i) => <rect key={i} data-p="bar" x={124 + i * 12.800} y="34" width="9" height="8" rx="1.500" class="f5" opacity=".2" />)}
        <rect x="120" y="54" width="120" height="82" rx="8" class="f0 rim" />
        <g data-p="landed" style="opacity:0" transform="translate(180 95)"><rect x="-52" y="-33" width="104" height="66" rx="5" class="f3 rim thin" /><rect x="-44" y="-27" width="88" height="42" rx="3" class="paper" /><rect x="-30" y="-10" width="60" height="22" rx="11" class="f0" />{[-19, 19].map((x) => <g key={x} transform={`translate(${x} 1)`}><circle r="8.500" class="f6" /><g data-p="spin"><circle r="5.500" class="f0" /><path d="M-8 0H8M0-8V8" class="arm" style="stroke-width:2" /></g></g>)}</g>
        <g data-p="door"><rect x="120" y="54" width="120" height="82" rx="8" fill="url(#d-glass)" class="rim" /></g><circle cx="180" cy="145" r="3" class="f5" data-p="lamp" />
      </>}
      {kind === 'cd' && <>
        <rect x="18" y="32" width="324" height="92" rx="13" fill="url(#d-body)" class="rim" /><path d="M46 124h36v10H46zM278 124h36v10h-36z" class="f0" />
        <rect x="42" y="50" width="94" height="30" rx="5" class="f0 rim thin" /><text x="89" y="70" text-anchor="middle" class="screen-text" data-p="lamp">PLAY 01</text>{[226, 252, 278, 304].map((x) => <circle key={x} cx={x + 6} cy="65" r="8.500" fill="url(#d-metal)" class="rim thin" />)}
        <rect x="100" y="94" width="160" height="12" rx="4" class="f0" />
        <g data-p="tray"><path d="M106 98h148l14 26q2 6-6 6H98q-8 0-6-6z" fill="url(#d-body)" class="rim" /><ellipse cx="180" cy="110" rx="66" ry="15" class="f0 rim thin" /><g data-p="landed" style="opacity:0"><ellipse cx="180" cy="109" rx="63" ry="15" fill="url(#d-metal)" /><path d="M180 109 226 98.500a63 15 0 0 1 14 5zM180 109l-46 10.500a63 15 0 0 1-14-5z" class="f5" /><ellipse cx="180" cy="109" rx="10" ry="2.500" class="f0" /></g></g>
        <path d="M100 94h160v5H100z" class="f1" />
      </>}
      {kind === 'usb' && <>
        <rect x="60" y="40" width="240" height="116" rx="26" fill="url(#d-body)" class="rim" /><rect x="154" y="35" width="52" height="11" rx="4" class="f0 rim" />{cone(118, 98, 40)}{cone(242, 98, 40)}<circle cx="180" cy="140" r="4" class="f5" data-p="lamp" />
        {Array.from({ length: 5 }, (_, i) => <rect key={i} data-p="bar" x="174" y={118 - i * 13} width="12" height="8" rx="2" class="f5" opacity=".2" />)}
      </>}
    </svg>
  );
}

// Сцена поверх экрана: коробка прилетает с полки, дьяволёнок достаёт носитель, вставляет, начинается музыка.
function Show({ x, play, from }) {
  const root = useRef(), act = useRef({ hold: true, t: 0 });
  useLayoutEffect(() => {
    const el = root.current, q = (n) => el.querySelector(n), part = {}, kind = x.kind;
    el.querySelectorAll('[data-p]').forEach((n) => { (part[n.dataset.p] ||= []).push(n); });
    const stage = q('.show-in'), box = q('.show-box'), disc = q('.show-disc'), ghosts = el.querySelectorAll('.show-ghost'), device = q('.device');
    const frame = stage.getBoundingClientRect(), k = frame.width / 360, big = kind === 'usb' ? 118 : 150;
    // Место коробки на полке в единицах сцены: оттуда она и вылетает.
    const home = { x: (from.left + from.width / 2 - frame.left) / k, y: (from.top + from.height / 2 - frame.top) / k, h: from.height / k };
    let start = 0, last = 0, started = false, raf = 0, spin = 0;
    const begin = () => { if (!started) { started = true; play(); } };
    const draw = (now) => {
      start ||= now; const t = (now - start) / 1000, dt = (now - (last || now)) / 1000, p = pose(t, kind), d = p.device;
      last = now; act.current.t = t;
      if (t >= START) begin();
      if (t >= LONG) { set({ show: null }); return; }
      el.style.setProperty('--shade', p.shade.toFixed(3));
      const at = (a, b) => a + (b - a) * p.fly;
      box.style.transform = `translate(${at(home.x, 112) + p.box.nudge - p.box.gone * 46}px, ${at(home.y, 112) + p.box.gone * 34}px) translate(-50%, -50%) scale(${(at(home.h, big) / 100) * (1 - p.box.gone * 0.3)}) rotate(${p.box.gone * -13}deg)`;
      box.style.opacity = 1 - p.box.gone;
      box.toggleAttribute('data-empty', p.disc.shown);
      disc.style.opacity = p.disc.shown ? 1 : 0;
      disc.style.transform = `translate(${p.disc.x}px, ${p.disc.y}px) translate(-50%, -50%) scale(${p.disc.w / SIZE[kind]}, ${(p.disc.w / SIZE[kind]) * p.disc.flat}) rotate(${p.disc.turn}deg)`;
      ghosts.forEach((g) => { g.style.transform = `translate(${p.ghost.x}px, ${p.ghost.y}px) translate(-50%, -50%) rotate(${p.ghost.turn}deg)`; });
      device.style.transform = `translateY(${d.rise * 230}px)`;
      device.style.opacity = 1 - d.rise;
      spin += dt * d.on * 300;
      const beat = d.on * (0.5 + 0.5 * Math.abs(Math.sin(t * 7)));
      part.landed?.forEach((n) => { n.style.opacity = d.landed ? 1 : 0; });
      part.spin?.forEach((n) => n.setAttribute('transform', `rotate(${spin.toFixed(1)})`));
      part.arm?.forEach((n) => n.setAttribute('transform', `translate(296 74) rotate(${(d.arm * 32 - 8).toFixed(1)})`));
      part.tray?.forEach((n) => { n.setAttribute('transform', `translate(0 ${((d.tray - 1) * 26).toFixed(1)})`); n.style.opacity = Math.min(1, d.tray * 2.5); });
      part.door?.forEach((n) => { n.setAttribute('transform', `translate(0 ${((1 - d.door) * 78).toFixed(1)}) scale(1 ${Math.max(0.05, d.door).toFixed(3)})`); n.style.transformOrigin = '180px 54px'; });
      part.cone?.forEach((n) => n.setAttribute('transform', `scale(${(1 + beat * 0.09).toFixed(3)})`));
      part.bar?.forEach((n, i) => { n.style.opacity = 0.2 + 0.8 * d.on * Math.abs(Math.sin(t * 6 + i * 0.9)); });
      part.lamp?.forEach((n) => { n.style.opacity = 0.2 + 0.8 * d.on; });
      raf = requestAnimationFrame(draw);
    };
    draw(performance.now());
    // Уходя с экрана раньше времени, музыку всё равно включаем: её для того и нажали.
    return () => { cancelAnimationFrame(raf); begin(); };
  }, []);
  return (
    <div class="show" ref={root} role="status" aria-label={`Ставлю «${x.title}»`} onClick={() => set({ show: null })}>
      <div class="show-in">
        <span class="show-ghost"><Ghost act={act.current} /></span>
        <span class="show-disc" style={{ zIndex: x.kind === 'usb' ? 1 : 3 }}><Medium x={x} kind={x.kind} /></span>
        <span class="show-ghost paws"><Ghost act={act.current} front /></span>
        <Device kind={x.kind} />
        <span class="show-box"><Box x={x} /></span>
      </div>
      <p>{x.title}</p>
    </div>
  );
}

// Листы и сцена лежат поверх всего приложения, поэтому живут в каркасе, а не на странице.
export function ShelfOver() {
  const last = useRef();
  if (R.item) last.current = R.item;
  return (
    <>
      <Sheet open={!!R.item} onClose={() => set({ item: null })} title="Альбом на полке"><div class="sheet-body" data-scroll>{last.current && <ItemSheet id={last.current} />}</div></Sheet>
      <Sheet open={R.add} onClose={() => set({ add: false })} title="Поставить на полку"><div class="sheet-body" data-scroll><AddSheet /></div></Sheet>
      {R.show && <Show {...R.show} />}
    </>
  );
}
