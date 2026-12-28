import { useEffect, useRef, useState } from 'preact/hooks';
import { coverUrl, S, subscribe } from './store.js';
import { hash } from './text.js';

export function useStore() {
  const [, set] = useState(0);
  useEffect(() => subscribe(() => set((n) => n + 1)), []);
  return S;
}

const HUES = ['#E4572E', '#2E86AB', '#7A4FBF', '#1F9E7A', '#D1427B', '#C98A00', '#3D5AD6', '#8C3B4A'];
export const trackColor = (t) => t.color || HUES[hash(t.album || t.artist || t.title) % HUES.length];

// Обложка-заглушка: полосы эквалайзера, у каждого альбома свой рисунок.
function Drawn({ seed, color }) {
  const h = hash(seed + 'x');
  return (
    <svg viewBox="0 0 70 70" aria-hidden="true" style={{ background: color || HUES[hash(seed) % HUES.length] }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={10 + i * 10.5} y="-8" width="7" height={22 + ((h >>> (i * 5)) & 31) * 1.3} rx="3.5" fill="#fff" fill-opacity=".88" />
      ))}
    </svg>
  );
}

export function Cover({ id, has, seed, color, class: cls = '' }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let live = true;
    setUrl('');
    if (has) coverUrl(id).then((u) => live && setUrl(u));
    return () => { live = false; };
  }, [id, has]);
  return (
    <span class={`cover ${cls}`}>
      {has ? url && <img src={url} alt="" draggable={false} /> : <Drawn seed={seed || '?'} color={color} />}
    </span>
  );
}
export const TrackCover = ({ t, class: cls }) => (
  <Cover id={t.id} has={t.cover} seed={t.album || t.artist || t.title} class={cls} />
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
