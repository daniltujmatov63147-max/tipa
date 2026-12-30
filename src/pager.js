import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createSpring, tracker } from './motion.js';
import { S } from './store.js';

/* Соседняя вкладка едет за пальцем. a уходит, b приходит, q от 0 до 1 показывает, сколько проехали. */
const SKIP = '.shelf, .circles, .segments, .order, [role=slider], input, textarea, select, [data-nodrag]';

export function usePager({ box, tabs, tab, enabled, onTab, drop, slot }) {
  const [side, setSide] = useState(null);
  const live = useRef({});
  Object.assign(live.current, { tabs, tab, enabled, onTab, slot });
  const m = useRef(null);
  if (!m.current) {
    const L = live.current;
    let run = null, finger = false;
    const el = (id) => box.current?.querySelector(`[data-page="${id}"]`);
    const draw = (q) => {
      if (!run) return;
      const a = el(run.a), b = run.b && el(run.b), k = run.b ? q : q * 0.28; // у края тянется туго
      if (a) a.style.transform = `translateX(${(-k * run.dir * 100).toFixed(2)}%)`;
      if (b) b.style.transform = `translateX(${((1 - k) * run.dir * 100).toFixed(2)}%)`;
      if (finger) { const i = L.slot(run.a), j = run.b ? L.slot(run.b) : i + run.dir * 0.3; drop.current?.follow(i + (j - i) * Math.min(1, q)); }
    };
    const q = createSpring(draw, { response: 0.4, damping: 0.92 });
    const finish = () => {
      for (const id of [run?.a, run?.b]) if (id && el(id)) el(id).style.transform = '';
      run = null;
      setSide(null);
    };
    const settle = (forward, velocity) => {
      const to = forward && run.b ? run.b : run.a;
      setSide(to === run.a ? run.b : run.a);
      if (to !== L.tab) L.onTab(to);
      drop.current?.select(L.slot(to));
      q.to(to === run.a ? 0 : 1, { velocity, onEnd: finish });
    };
    const aim = (dir) => {
      run = { a: L.tab, b: L.tabs[L.tabs.indexOf(L.tab) + dir] || null, dir };
      setSide(run.b);
    };
    m.current = {
      redraw: () => draw(q.x),
      get run() { return run; },
      // Нажали на вкладку: новая приезжает с той стороны, где стоит её значок.
      jump(to) {
        const from = L.tab;
        if (run) { q.stop(); finish(); }
        if (to === from) return;
        if (S.still || !L.enabled) return L.onTab(to);
        run = { a: from, b: to, dir: Math.sign(L.tabs.indexOf(to) - L.tabs.indexOf(from)) };
        q.set(0);
        setSide(from);
        L.onTab(to);
        q.to(1, { onEnd: finish });
      },
      listen(node) {
        let g = null;
        const width = () => node.clientWidth || 1;
        const start = (e) => {
          if (g || e.touches.length > 1) { if (g?.on) end(e); g = null; return; }
          if (!L.enabled || e.target.closest(SKIP)) return;
          const p = e.touches[0];
          g = { x: p.clientX, y: p.clientY, on: false, base: 0, track: tracker() };
          if (run) { q.stop(); g.caught = true; } // едущие вкладки замирают под пальцем
        };
        const move = (e) => {
          if (!g || S.peek) return;
          const p = e.touches[0], dx = p.clientX - g.x, dy = p.clientY - g.y;
          if (!g.on) {
            if (Math.abs(dy) > 9 && Math.abs(dy) > Math.abs(dx)) { if (g.caught) settle(q.x > 0.5); g = null; return; }
            if (Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
            g.on = finger = true;
            g.x = p.clientX;
            // Подхватили на ходу: продолжаем с того места, где вкладки сейчас.
            if (run) g.base = q.x; else aim(dx < 0 ? 1 : -1);
          }
          if (e.cancelable) e.preventDefault();
          g.track.add(e.timeStamp, p.clientX);
          let next = g.base - ((p.clientX - g.x) * run.dir) / width();
          if (next < 0) {
            // Палец перешёл через начало: теперь выезжает сосед с другой стороны.
            const dir = -run.dir, back = el(run.b), a = run.a;
            if (back) back.style.transform = '';
            if (a !== L.tab) L.onTab(a);
            run = { a, b: L.tabs[L.tabs.indexOf(a) + dir] || null, dir };
            setSide(run.b);
            g.x = p.clientX; g.base = 0; next = 0;
          }
          q.set(Math.min(1, next));
        };
        const end = (e) => {
          const s = g;
          g = null;
          if (!s?.on || !run) { finger = false; if (s?.caught && run) settle(q.x > 0.5); return; }
          const v = (-s.track.speed(e.timeStamp) * run.dir) / width();
          finger = false;
          settle(!!run.b && q.x + v * 0.3 > 0.36, Math.max(-6, Math.min(6, v)));
        };
        node.addEventListener('touchstart', start, { passive: true });
        node.addEventListener('touchmove', move, { passive: false });
        node.addEventListener('touchend', end);
        node.addEventListener('touchcancel', end);
        return () => { node.removeEventListener('touchstart', start); node.removeEventListener('touchmove', move); node.removeEventListener('touchend', end); node.removeEventListener('touchcancel', end); };
      },
    };
  }
  useLayoutEffect(() => m.current.redraw());
  // Подписываемся один раз на каждый узел: если переподписаться посреди свайпа, палец теряется.
  const bound = useRef({});
  useEffect(() => {
    const node = box.current;
    if (node === bound.current.node) return;
    bound.current.off?.();
    bound.current = { node, off: node && m.current.listen(node) };
  });
  return { side: side !== tab ? side : null, jump: m.current.jump };
}
