/*
 * Жесты плеера. Влево и вправо меняют песню, вверх открывает очередь, двойное касание ставит сердечко,
 * зажатый край экрана перематывает. Вниз плеер сворачивает сам лист (ui.jsx).
 */
import { useEffect, useRef } from 'preact/hooks';
import { createSpring, tracker } from './motion.js';
import { S } from './store.js';

const TAP = 260, HOLD = 420;

/** f: { next, prev, up, like, tap, seekBy, canNext, canPrev, down }. pic находит то, что едет за пальцем. */
export function useGestures(f, pic) {
  const root = useRef(), live = useRef(f), badge = useRef();
  live.current = f;
  useEffect(() => {
    const el = root.current;
    let g = null, tapTimer = 0, lastTap = 0, hold = 0, run = 0;
    const moved = () => el.querySelector(pic);
    const slide = createSpring((x) => { if (Math.abs(x) < 0.4) x = 0; const m = moved(); if (m) { m.style.translate = x ? `${x.toFixed(1)}px 0` : ''; m.style.opacity = x ? 1 - Math.min(0.75, Math.abs(x) / el.clientWidth) : ''; } }, { response: 0.32, damping: 0.88 });
    const say = (text, side) => { const b = badge.current; if (!b) return; b.textContent = text; b.dataset.side = side; b.dataset.on = text ? 'yes' : ''; };

    const stopRun = () => { clearTimeout(hold); clearInterval(run); if (run) say('', ''); run = 0; };
    const startRun = (dir) => {
      let total = 0, n = 0;
      g.used = true;
      clearTimeout(tapTimer); lastTap = 0;
      navigator.vibrate?.(10);
      const step = () => {
        // Чем дольше держат, тем быстрее едет.
        const s = n < 8 ? 2 : n < 20 ? 4 : 8;
        n++; total += s;
        live.current.seekBy(dir * s);
        say(`${dir > 0 ? '+' : '−'}${total} с`, dir > 0 ? 'right' : 'left');
      };
      step();
      run = setInterval(step, 260);
    };
    const down = (e) => {
      if (e.button > 0 || (g && g.id !== e.pointerId)) { if (g) { stopRun(); g = null; slide.to(0); } return; }
      const t = e.target;
      if (t.closest('input, a, [role=slider], [data-nodrag], [data-scroll]:not(.now), button:not(.poke)')) return;
      const box = el.getBoundingClientRect(), k = (e.clientX - box.left) / box.width;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, way: '', at: tracker(), up: tracker(), poke: !!t.closest('.poke'), used: false, pic: !!t.closest('.now-cover, .now-scene, .car-pic') };
      const edge = k < 0.2 ? -1 : k > 0.8 ? 1 : 0;
      if (edge) hold = setTimeout(() => { if (g && !g.way) startRun(edge); }, HOLD);
    };
    const move = (e) => {
      if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (run) return;
      if (!g.way) {
        if (Math.hypot(dx, dy) < 10) return;
        clearTimeout(hold);
        g.way = Math.abs(dx) > Math.abs(dy) * 1.1 ? 'x' : dy < 0 ? 'up' : 'down';
        if (g.way === 'down') { if (!live.current.down) g.way = 'no'; }
        if (g.way === 'x') { g.x = e.clientX; g.base = slide.x; try { el.setPointerCapture(g.id); } catch { /* палец уже ушёл */ } }
      }
      if (g.way === 'x') {
        g.at.add(e.timeStamp, e.clientX);
        let x = g.base + e.clientX - g.x;
        if ((x < 0 && !live.current.canNext()) || (x > 0 && !live.current.canPrev())) x *= 0.3;
        slide.set(x);
      } else g.up.add(e.timeStamp, e.clientY);
    };
    const end = (e) => {
      if (!g || g.id !== e.pointerId) return;
      const s = g, L = live.current;
      g = null;
      stopRun();
      if (e.type === 'pointercancel') { slide.to(0); return; }
      if (s.used) return;
      if (s.way === 'x') {
        const v = s.at.speed(e.timeStamp), x = slide.x, goal = x + v * 0.18, dir = goal < 0 ? -1 : 1, w = el.clientWidth;
        if (Math.abs(goal) < Math.min(130, w * 0.28) || !(dir < 0 ? L.canNext() : L.canPrev())) { slide.to(0, { velocity: v }); return; }
        // Обложка уезжает за край, а новая приезжает с другой стороны.
        slide.to(dir * w * 0.9, { velocity: v, response: 0.2, damping: 1, onEnd: () => { (dir < 0 ? L.next : L.prev)(); slide.set(-dir * w * 0.45); slide.to(0); } });
        return;
      }
      const dy = e.clientY - s.y, v = s.up.speed(e.timeStamp);
      if (s.way === 'up' && s.pic && dy + v * 0.12 < -60) { L.up(); return; }
      if (s.way === 'down' && dy + v * 0.12 > 90) { L.down(); return; }
      if (s.way || !s.pic) return;
      // Два касания подряд это сердечко. Одиночное ждёт четверть секунды, чтобы пауза не мигала.
      clearTimeout(tapTimer);
      if (e.timeStamp - lastTap < TAP) { lastTap = 0; L.like(e.clientX, e.clientY); return; }
      lastTap = e.timeStamp;
      if (s.poke || L.tapAll) tapTimer = setTimeout(() => L.tap(), TAP);
    };
    // Иначе iPhone примет движение за прокрутку и отберёт палец.
    const keep = (e) => { if (g && ['x', 'up'].includes(g.way) && e.cancelable) e.preventDefault(); };
    const no = (e) => { if (e.target.closest('.now-cover, .now-scene, .car-pic') || run) e.preventDefault(); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    // Лист сворачивания перехватывает палец, поэтому конец жеста ловим на всём окне.
    addEventListener('pointerup', end); addEventListener('pointercancel', end);
    el.addEventListener('touchmove', keep, { passive: false }); el.addEventListener('contextmenu', no);
    return () => {
      clearTimeout(tapTimer); stopRun(); slide.stop();
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      el.removeEventListener('touchmove', keep); el.removeEventListener('contextmenu', no);
    };
  }, []);
  return { root, badge };
}

// Сердечко вылетает из-под пальца.
export function heartAt(x, y, on) {
  if (S.still) return;
  const h = document.createElement('span');
  h.className = `heart-pop ${on ? '' : 'off'}`;
  h.innerHTML = '<svg width="92" height="92" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21S3.5 16 3.5 9.8A5.2 5.2 0 0 1 12 5.9a5.2 5.2 0 0 1 8.5 3.9C20.5 16 12 21 12 21z"/></svg>';
  Object.assign(h.style, { left: `${x}px`, top: `${y}px` });
  document.body.append(h);
  setTimeout(() => h.remove(), 800);
}
