import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { S } from './store.js';
import { createSpring } from './motion.js';
import { indexAt, placeAt } from './drop.js';

/* Капля под выбранным пунктом. Её место это дробный номер пункта: 1,5 значит между вторым и третьим.
   Каплю можно тянуть пальцем, на ходу она вытягивается. */

export function useDrop(box, index, onPick) {
  const api = useRef(null), pick = useRef(onPick), chosen = useRef(index);
  pick.current = onPick;
  chosen.current = index;
  useLayoutEffect(() => {
    const el = box.current, drop = el.querySelector('.drop');
    let rects = [], g = null, eat = false;
    const measure = () => { rects = [...el.querySelectorAll('[data-item]')].map((b) => ({ x: b.offsetLeft, w: b.offsetWidth })); };
    const move = createSpring((p, v) => {
      if (!rects.length || !rects[0].w) return;
      const { x, w } = placeAt(rects, p), s = Math.min(0.24, Math.abs(v * w) / 5200);
      drop.style.width = `${w.toFixed(1)}px`;
      drop.style.transform = `translateX(${x.toFixed(1)}px) scale(${(1 + s).toFixed(3)}, ${(1 - s * 0.7).toFixed(3)})`;
    }, { response: 0.44, damping: 0.72, at: Math.max(0, index) });
    const snap = () => { measure(); if (!g?.on && !move.busy) move.set(Math.max(0, chosen.current)); };
    const spot = (e) => indexAt(rects, e.clientX - el.getBoundingClientRect().left);
    const down = (e) => { if (e.button || !drop.offsetWidth) return; /* на компьютере капли нет */ measure(); g = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false }; };
    const drag = (e) => {
      if (!g || g.id !== e.pointerId) return;
      if (!g.on) {
        const dx = Math.abs(e.clientX - g.x);
        if (Math.abs(e.clientY - g.y) > 14 && dx < 10) { g = null; return; }
        if (dx < 7) return;
        g.on = true;
        el.setPointerCapture(e.pointerId);
        drop.classList.add('held');
      }
      move.to(spot(e), { response: 0.09, damping: 1 });
    };
    const up = (e) => {
      const was = g;
      g = null;
      drop.classList.remove('held');
      if (!was?.on) return;
      eat = true; setTimeout(() => { eat = false; }, 60);
      const i = Math.max(0, Math.min(rects.length - 1, Math.round(spot(e))));
      if (e.type === 'pointerup' && i !== chosen.current) pick.current(i);
      // Если выбор не сменился (отпустили на том же пункте или на кнопке), капля возвращается.
      setTimeout(() => { if (!g) move.to(Math.max(0, chosen.current)); }, 0);
    };
    const click = (e) => { if (eat) { e.preventDefault(); e.stopPropagation(); } };
    const events = { pointerdown: down, pointermove: drag, pointerup: up, pointercancel: up };
    for (const k in events) el.addEventListener(k, events[k]);
    el.addEventListener('click', click, true);
    const ro = new ResizeObserver(snap);
    ro.observe(el);
    snap();
    api.current = {
      select(i) { if (!g?.on && i >= 0) { measure(); move.to(i); } },
      follow(p) { if (!g?.on) { if (!rects.length) measure(); move.set(p); } },
    };
    return () => { move.stop(); ro.disconnect(); for (const k in events) el.removeEventListener(k, events[k]); el.removeEventListener('click', click, true); };
  }, []);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } api.current.select(index); }, [index]);
  return api;
}

export function Segments({ label, value, options, onChange }) {
  const box = useRef(), at = options.findIndex(([id]) => id === value);
  useDrop(box, at, (i) => onChange(options[i][0]));
  return (
    <div class="segments" role="group" aria-label={label} ref={box}>
      {options.map(([id, text]) => <button key={id} data-item type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}
      <i class="drop" hidden={at < 0} />
    </div>
  );
}

/* Порядок вкладок: значок едет за пальцем, соседи расступаются. Диджей всегда посередине. */
export function TabOrder({ tabs, names, onChange }) {
  const box = useRef(), g = useRef(null), was = useRef(new Map());
  const slot = (i) => (i < 2 ? i : i + 1);
  const cell = (id) => box.current.querySelector(`[data-id=${id}]`);
  useLayoutEffect(() => {
    for (const id of tabs) {
      const el = cell(id), x = el.offsetLeft, from = was.current.get(id);
      was.current.set(id, x);
      if (g.current?.id === id) { el.style.transform = `translateX(${g.current.at - x}px) scale(1.1)`; continue; }
      if (from !== undefined && from !== x && !S.still) el.animate([{ transform: `translateX(${from - x}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.3, 1.35, .5, 1)' });
    }
  }, [tabs.join()]);
  const shift = (id, to) => {
    const from = tabs.indexOf(id);
    if (to < 0 || to > 3 || to === from) return;
    const next = tabs.filter((x) => x !== id);
    next.splice(to, 0, id);
    onChange(next);
  };
  const down = (id) => (e) => {
    const el = cell(id);
    el.setPointerCapture(e.pointerId);
    g.current = { id, px: e.clientX, x0: el.offsetLeft, at: el.offsetLeft };
    el.dataset.held = '';
  };
  const move = (e) => {
    const s = g.current;
    if (!s) return;
    const el = cell(s.id), w = el.offsetWidth, room = box.current.clientWidth;
    s.at = Math.max(0, Math.min(room - w, s.x0 + e.clientX - s.px));
    el.style.transform = `translateX(${s.at - el.offsetLeft}px) scale(1.1)`;
    const place = Math.round(s.at / (room / 5)), to = place === 2 ? -1 : place > 2 ? place - 1 : place;
    if (to >= 0 && to !== tabs.indexOf(s.id)) shift(s.id, to);
  };
  const up = () => {
    const s = g.current;
    if (!s) return;
    g.current = null;
    const el = cell(s.id), from = el.style.transform;
    delete el.dataset.held;
    el.style.transform = '';
    if (!S.still) el.animate([{ transform: from }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.3, 1.5, .5, 1)' });
  };
  const key = (id) => (e) => { const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); shift(id, tabs.indexOf(id) + d); } };
  return (
    <div class="order" ref={box} data-nodrag>
      {tabs.map((id, i) => {
        const [, label, Icon] = names.find((n) => n[0] === id);
        return <button key={id} type="button" data-id={id} style={{ gridColumn: slot(i) + 1 }} aria-label={`${label}, место ${i + 1} из 4. Стрелки меняют место`}
          onPointerDown={down(id)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key(id)}><Icon />{label}</button>;
      })}
      <span class="dj-dot" aria-hidden="true">DJ</span>
    </div>
  );
}

/* Тумблер можно и нажать, и перетащить пальцем. */
let t = null, eat = null;
addEventListener('pointerdown', (e) => {
  const el = e.target;
  if (el.getAttribute?.('role') !== 'switch' || el.tagName !== 'INPUT') return;
  t = { el, x: e.clientX, from: el.checked ? 1 : 0, on: false, p: 0 };
  el.setPointerCapture(e.pointerId);
});
addEventListener('pointermove', (e) => {
  if (!t) return;
  const dx = e.clientX - t.x;
  if (!t.on && Math.abs(dx) < 4) return;
  t.on = true;
  t.p = Math.max(0, Math.min(1, t.from + dx / 20));
  t.el.dataset.drag = '';
  t.el.style.setProperty('--t', t.p);
});
const release = (e) => {
  const s = t;
  t = null;
  if (!s?.on) return;
  delete s.el.dataset.drag;
  s.el.style.removeProperty('--t');
  eat = s.el;
  setTimeout(() => { eat = null; if (e.type === 'pointerup' && s.p > 0.5 !== s.el.checked) s.el.click(); }, 30);
};
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('click', (e) => { if (eat && e.target === eat) { e.preventDefault(); e.stopPropagation(); } }, true);
