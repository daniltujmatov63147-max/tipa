import { useEffect, useRef, useState } from 'preact/hooks';
import { coverUrl, S, subscribe } from './store.js';
import { onPulse } from './pulse.js';

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => subscribe(() => set((n) => n + 1)), []);
  return S;
}

export const trackColor = (t) => t.color || '#8a35d9';

// Призрак, свечение которого подпрыгивает от баса.
export function Ghost({ class: cls = '' }) {
  const ref = useRef();
  useEffect(() => onPulse((beat) => ref.current?.style.setProperty('--b', beat.toFixed(3))), []);
  return (
    <span class={`ghost ${cls}`} ref={ref} aria-hidden="true">
      <img class="ghost-glow" src="ghost-glow.webp" alt="" draggable={false} />
      <img class="ghost-body" src="ghost.webp" alt="" draggable={false} />
    </span>
  );
}

const still = matchMedia('(prefers-reduced-motion: reduce)');
const waveImg = new Image();
waveImg.src = 'wave.webp';
const AXIS = 554 / 842; // линия покоя на картинке

// Волна рисуется тонкими столбиками картинки: каждый тянется вверх и вниз по-своему.
export function Wave({ class: cls = '' }) {
  const ref = useRef();
  useEffect(() => {
    const c = ref.current, g = c.getContext('2d');
    let w = 0, h = 0;
    const size = () => {
      const k = Math.min(2, devicePixelRatio || 1), r = c.getBoundingClientRect();
      w = c.width = Math.round(c.clientWidth * k || r.width * k);
      h = c.height = Math.round(c.clientHeight * k || r.height * k);
    };
    const ro = new ResizeObserver(size);
    ro.observe(c);
    size();
    const draw = (beat, energy, t) => {
      if (!waveImg.complete || !waveImg.naturalWidth || !w || !h) return;
      const iw = waveImg.naturalWidth, ih = waveImg.naturalHeight, step = 2;
      if (still.matches) { beat = 0; t = 0; }
      g.clearRect(0, 0, w, h);
      for (let x = 0; x < w; x += step) {
        const p = x / w;
        const sway = Math.sin(p * 19 - t * 4.2) * 0.13 + Math.sin(p * 43 + t * 6.1) * 0.07;
        const k = Math.min(1, 0.4 + energy * (0.16 + sway) + beat * (0.4 + 0.12 * Math.sin(p * 31 - t * 9)));
        const full = h * k;
        g.drawImage(waveImg, p * iw, 0, (step / w) * iw, ih, x, h * AXIS - full * AXIS, step, full);
      }
    };
    const stop = onPulse(draw);
    return () => { stop(); ro.disconnect(); };
  }, []);
  return <canvas class={`wave ${cls}`} ref={ref} aria-hidden="true" />;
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
      {has ? url && <img src={url} alt="" draggable={false} /> : <img src="ghost-cover.webp" alt="" draggable={false} />}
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
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setN((x) => x + step), { rootMargin: '900px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, [n, items.length]);
  return <>{items.slice(0, n).map(render)}{n < items.length && <li ref={end} class="lazy-end" />}</>;
}

// Перетаскивание листа вниз: следует за пальцем, решение по скорости и направлению.
export function useDismiss(onClose) {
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
    ref.current.style.transform = `translateY(${Math.max(0, dy)}px)`;
  };
  const up = (e) => {
    const s = g.current;
    g.current = null;
    if (!s?.on) return;
    const el = ref.current, [t0, y0] = s.pts[0], dy = Math.max(0, e.clientY - s.y);
    const v = ((e.clientY - y0) / Math.max(1, e.timeStamp - t0)) * 1000;
    el.style.transition = '';
    const close = e.type === 'pointerup' && v > -50 && dy + v * 0.25 > el.offsetHeight * 0.35;
    el.style.transform = '';
    if (close) onClose();
  };
  return { ref, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up };
}

export function Sheet({ open, onClose, title, children, full }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const drag = useDismiss(onClose);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = setTimeout(() => setShown(true), 20);
      return () => clearTimeout(r);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), 380);
    return () => clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement;
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    drag.ref.current?.focus({ preventScroll: true });
    addEventListener('keydown', key, true);
    return () => { removeEventListener('keydown', key, true); back?.focus?.({ preventScroll: true }); };
  }, [open, mounted]);
  if (!mounted) return null;
  return (
    <div class={`sheet-wrap ${shown ? 'shown' : ''}`}>
      <div class="scrim" onClick={onClose} />
      <section class={`sheet ${full ? 'full' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} {...drag}>
        <div class="grab" />
        {children}
      </section>
    </div>
  );
}
