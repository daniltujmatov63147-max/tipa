import { S } from './store.js';
import { spring } from './motion.js';

export { spring };

/* Плеер вырастает из мини-плеера и сворачивается обратно в него. Одно число p (0 мини, 1 весь экран) ведёт пружина:
   её можно развернуть на полпути, поэтому нажатия во время движения не теряются. */

const mix = (a, b, p) => a + (b - a) * p;
const part = (p, from, to) => Math.max(0, Math.min(1, (p - from) / (to - from)));
export const mini = () => document.querySelector('.bar');

// Плеер можно вытянуть из плашки пальцем: пока hand.on, вместо пружины его ведёт палец.
let live = null;
export const hand = {
  on: false, p: 0,
  pull(p) { hand.p = p; live?.follow(p); },
  open(v) { hand.on = false; live?.to(1, null, v); },
};

export function createMorph(el) {
  let p = 0, v = 0, goal = 0, raf = 0, last = 0, done = null, box = null;
  const measure = () => {
    const m = mini(), at = m?.getBoundingClientRect(), k = el.querySelector('.now-cover'), pic = k?.querySelector('.cover');
    const style = k?.style.transform;
    if (k) k.style.transform = '';
    const f = el.getBoundingClientRect(), small = m?.querySelector('.cover')?.getBoundingClientRect(), big = pic?.getBoundingClientRect();
    if (k) k.style.transform = style;
    box = {
      f, k, r: m ? parseFloat(getComputedStyle(m).borderTopLeftRadius) || 0 : 30,
      m: at || { top: f.bottom, bottom: f.bottom + 60, left: f.left, right: f.right },
      fly: small && big?.width ? { s: small.width / big.width, x: small.left + small.width / 2 - big.left - big.width / 2, y: small.top + small.height / 2 - big.top - big.height / 2 } : null,
    };
  };
  const draw = () => {
    const { f, m, k, r, fly } = box, q = Math.min(1, p);
    // Вбок раскрывается раньше, чем вверх: так движется остров на iPhone.
    const wide = p < 0 ? p : 1 - (1 - q) ** 2, side = (a) => Math.max(0, mix(a, 0, wide)).toFixed(1);
    el.style.clipPath = `inset(${Math.max(0, mix(m.top - f.top, 0, q)).toFixed(1)}px ${side(f.right - m.right)}px ${Math.max(0, mix(f.bottom - m.bottom, 0, wide)).toFixed(1)}px ${side(m.left - f.left)}px round ${(mix(r, 0, q) + 34 * Math.sin(Math.PI * Math.max(0, q))).toFixed(1)}px)`;
    el.style.opacity = part(p, 0, 0.05);
    el.style.setProperty('--show', part(p, 0.4, 0.9).toFixed(3));
    el.style.setProperty('--rise', `${(mix(46, 0, q)).toFixed(1)}px`);
    if (k) k.style.transform = fly ? `translate(${mix(fly.x, 0, p).toFixed(1)}px, ${mix(fly.y, 0, p).toFixed(1)}px) scale(${mix(fly.s, 1, p).toFixed(4)})` : '';
    const one = mini();
    if (one) one.style.opacity = 1 - part(p, 0.01, 0.06);
  };
  const clean = () => {
    el.removeAttribute('data-morph');
    for (const x of ['clipPath', 'opacity']) el.style[x] = '';
    if (box?.k) box.k.style.transform = '';
  };
  const end = () => {
    raf = 0; p = goal; v = 0;
    if (goal) clean(); else { draw(); const one = mini(); if (one) one.style.opacity = ''; }
    done?.();
  };
  const frame = (now) => {
    [p, v] = spring(p, v, goal, (now - last) / 1000, goal ? 0.42 : 0.36, goal ? 0.86 : 0.9);
    last = now;
    if (Math.abs(p - goal) < 0.002 && Math.abs(v) < 0.02) return end();
    draw();
    raf = requestAnimationFrame(frame);
  };
  const begin = () => { if (!el.hasAttribute('data-morph')) { measure(); el.setAttribute('data-morph', ''); } };
  const api = {
    to(target, onEnd, velocity) {
      goal = target; done = onEnd;
      if (velocity !== undefined) v = velocity;
      cancelAnimationFrame(raf);
      if (S.still) return measure(), end();
      begin();
      last = performance.now();
      draw();
      raf = requestAnimationFrame(frame);
    },
    follow(at) { cancelAnimationFrame(raf); raf = 0; begin(); p = Math.max(0, Math.min(1, at)); v = 0; draw(); },
    stop() { cancelAnimationFrame(raf); raf = 0; if (live === api) live = null; const one = mini(); if (one) one.style.opacity = ''; },
  };
  live = api;
  return api;
}
