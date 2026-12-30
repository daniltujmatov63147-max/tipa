import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { coverUrl, current, S, subscribe } from './store.js';
import { onPulse, KICK } from './pulse.js';
import { Close } from './icons.jsx';
import { createWave } from './wave.js';
import { createPixels } from './pixels.js';
import { Cassette, Gramophone } from './eras.jsx';
import { Retro } from './retro.jsx';
import { GhostArt } from './ghost.jsx';
import { lookOf } from './years.js';
import { tone } from './theme.js';
import { createMorph, hand } from './morph.js';

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => {
    const redraw = () => set((n) => n + 1);
    redraw(); // хранилище могло загрузиться раньше подписки, тогда экран остался бы пустым
    return subscribe(redraw);
  }, []);
  return S;
}

// Призрак, свечение которого подпрыгивает от баса.
export function Ghost({ class: cls = '', online, wear, act, idle, seed, front }) {
  const ref = useRef();
  useEffect(() => {
    if (S.still) { ref.current.style.removeProperty('--b'); return; }
    let b = 0;
    return onPulse((level, dt) => { const v = level(KICK); b += (v - b) * (1 - Math.exp(-dt * (v > b ? 20 : 8))); ref.current?.style.setProperty('--b', b.toFixed(3)); }, false, online);
  }, [S.still, online]);
  return (
    <span class={`ghost ${cls}`} ref={ref} aria-hidden="true">
      <GhostArt {...{ wear, online, act, idle, seed, front }} />
    </span>
  );
}


// Волна, нарисованная из звука трека. idle: её сейчас закрывает другой экран.
// Для старых треков или по выбору вместо неё граммофон, кассета или точечный экран.
const SCENES = { gramophone: Gramophone, cassette: Cassette, retro: Retro };
export function Wave({ class: cls = '', idle, ghost, online }) {
  const ref = useRef(), look = lookOf(online?.track || current()), Scene = SCENES[look];
  useEffect(() => {
    if (idle || S.still || !ref.current || Scene) return;
    const make = look === 'pixels' ? createPixels : createWave;
    const wave = make(ref.current.lastChild, ref.current.firstChild, tone, { ghost });
    const off = onPulse(wave.draw, look === 'pixels', online);
    return () => { off(); wave.stop(); };
  }, [idle, S.still, look, online, ghost]);
  if (S.still) return null;
  if (Scene) {
    return <span key={look} class={`wave era ${cls}`} aria-hidden="true"><Scene idle={idle} online={online} /></span>;
  }
  return <span key={look} class={`wave ${look} ${cls}`} ref={ref} aria-hidden="true"><canvas class="halo" /><canvas /></span>;
}

export function Cover({ id, has, class: cls = '' }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true;
    setUrl('');
    if (has) coverUrl(id).then((u) => live && setUrl(u));
    return () => { live = false; };
  }, [id, has]);
  return (
    <span class={`cover ${cls}`}>
      {has ? url && <img src={url} alt="" draggable={false} /> : <img class="tinted" src="ghost-cover.webp" alt="" draggable={false} />}
    </span>
  );
}
export const TrackCover = ({ t, class: cls }) => (
  <Cover id={t.id} has={t.cover} class={cls} />
);

// Длинные списки рисуются порциями, чтобы тысячи треков не тормозили.
export function Lazy({ items, step = 60, render }) {
  const [n, setN] = useState(step);
  const end = useRef();
  useEffect(() => {
    if (n >= items.length) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setN((x) => x + step), { root: end.current.closest('[data-scroll]'), rootMargin: '900px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [n, items.length]);
  return <>{items.slice(0, n).map(render)}{n < items.length && <li ref={end} class="lazy-end" />}</>;
}

// Перетаскивание листа вниз: следует за пальцем, решение по скорости и направлению.
export function useDismiss(onClose, mounted) {
  const ref = useRef();
  const g = useRef(null);
  const down = (e) => {
    if (e.target.closest('input, [role=slider], [data-nodrag]')) return;
    const scroller = e.target.closest('[data-scroll]');
    if (scroller && scroller.scrollTop > 0) return;
    g.current = { y: e.clientY, x: e.clientX, id: e.pointerId, on: false, pts: [[e.timeStamp, e.clientY]] };
  };
  const move = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dy = e.clientY - s.y;
    if (!s.on) {
      if (Math.abs(e.clientX - s.x) > 12 || dy < -8) { g.current = null; return; }
      if (dy < 10) return;
      s.on = true; s.y = e.clientY;
      ref.current.setPointerCapture(e.pointerId);
      ref.current.style.transition = 'none';
      return;
    }
    s.pts = [...s.pts.slice(-4), [e.timeStamp, e.clientY]];
    // Плеер сжимается в плашку прямо под пальцем.
    if (ref.current.morph) { ref.current.morph.follow(1 - Math.max(0, dy) / (innerHeight * 0.85)); return; }
    ref.current.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };
  const up = (e) => {
    const s = g.current;
    g.current = null;
    if (!s?.on) return;
    const el = ref.current, [t0, y0] = s.pts[0], dy = Math.max(0, e.clientY - s.y);
    const v = ((e.clientY - y0) / Math.max(1, e.timeStamp - t0)) * 1000;
    el.style.transition = '';
    const close = e.type === 'pointerup' && v > -50 && dy + v * 0.25 > el.offsetHeight * (el.morph ? 0.28 : 0.35);
    if (el.morph) { el.speed = Math.max(-9, Math.min(9, -v / (innerHeight * 0.85))); if (close) onClose(); else el.morph.to(1, null, el.speed); return; }
    el.style.transform = '';
    if (close) onClose();
  };
  // Без этого iPhone принимает движение вниз за прокрутку листа и отбирает жест: лист не закрыть.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const hold = (e) => {
      const s = g.current, t = e.touches[0];
      if (s && e.cancelable && (s.on || (t.clientY > s.y && t.clientY - s.y >= Math.abs(t.clientX - s.x)))) e.preventDefault();
    };
    el.addEventListener('touchmove', hold, { passive: false });
    return () => el.removeEventListener('touchmove', hold);
  }, [mounted]);
  return { ref, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up };
}

export function Sheet({ open, onClose, title, children, full, bare }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const drag = useDismiss(onClose, mounted);
  const morph = useRef(null);
  useLayoutEffect(() => {
    if (!full || !mounted) return;
    const el = drag.ref.current;
    morph.current ||= el.morph = createMorph(el);
    if (!open) { morph.current.to(0, () => setMounted(false), el.speed); el.speed = undefined; } else if (hand.on) morph.current.follow(hand.p); else morph.current.to(1);
  }, [open, mounted]);
  useEffect(() => { if (!mounted) { morph.current?.stop(); morph.current = null; } }, [mounted]);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = setTimeout(() => setShown(true), 20);
      return () => clearTimeout(r);
    }
    setShown(false);
    if (full) return;
    const t = setTimeout(() => setMounted(false), S.still ? 0 : 380);
    return () => clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement;
    const key = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.sheet-wrap.shown')].at(-1)?.contains(drag.ref.current)) { e.stopPropagation(); onClose(); } };
    drag.ref.current?.focus({ preventScroll: true });
    addEventListener('keydown', key, true);
    return () => { removeEventListener('keydown', key, true); back?.focus?.({ preventScroll: true }); };
  }, [open, mounted]);
  if (!mounted) return null;
  return (
    <div class={`sheet-wrap ${shown ? 'shown' : ''}`}>
      {/* touchend надёжнее click: iPhone отменяет click, если экран успел измениться под пальцем. */}
      <div class="scrim" onClick={onClose} onTouchEnd={(e) => { if (e.cancelable) e.preventDefault(); onClose(); }} />
      <section class={`sheet ${full ? 'full' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} {...drag}>
        {!full && <div class="grab" />}
        {!full && !bare && <button class="icon sheet-x" aria-label="Закрыть" onClick={onClose}><Close size={20} /></button>}
        {children}
      </section>
    </div>
  );
}
