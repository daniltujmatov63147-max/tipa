import { S } from './store.js';

/* Все движения считает пружина на JS, а не переходы CSS: её можно вести пальцем, отпустить со скоростью пальца
   и развернуть на полпути. К тому же Safari не умеет плавно менять размеры, заданные через min() и проценты. */
export function spring(x, v, target, dt, response, damping) {
  const w = (2 * Math.PI) / response;
  // Мелкие шаги: после подвисшего кадра пружина не разлетается.
  for (let left = Math.min(dt, 0.064); left > 0; left -= 0.004) {
    const h = Math.min(left, 0.004);
    v += (-w * w * (x - target) - 2 * damping * w * v) * h;
    x += v * h;
  }
  return [x, v];
}

export function createSpring(draw, { response = 0.42, damping = 0.82, at = 0 } = {}) {
  let x = at, v = 0, goal = at, raf = 0, last = 0, done = null, r = response, d = damping;
  const frame = (now) => {
    [x, v] = spring(x, v, goal, (now - last) / 1000, r, d);
    last = now;
    if (Math.abs(x - goal) < 0.001 && Math.abs(v) < 0.02) {
      x = goal; v = 0; raf = 0; draw(x, 0);
      const f = done; done = null; f?.();
      return;
    }
    raf = requestAnimationFrame(frame);
    draw(x, v);
  };
  return {
    get x() { return x; }, get goal() { return goal; }, get busy() { return !!raf; },
    set(value) { cancelAnimationFrame(raf); raf = 0; done = null; x = goal = value; v = 0; draw(x, 0); },
    to(target, { velocity, onEnd, response: r2 = response, damping: d2 = damping } = {}) {
      goal = target; done = onEnd || null; r = r2; d = d2;
      if (velocity !== undefined) v = velocity;
      if (S.still) { cancelAnimationFrame(raf); raf = 0; x = goal; v = 0; draw(x, 0); const f = done; done = null; f?.(); return; }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    },
    stop() { cancelAnimationFrame(raf); raf = 0; done = null; v = 0; },
  };
}

// Скорость пальца по последним точкам, пикселей в секунду.
export function tracker() {
  let pts = [];
  return {
    add(t, x) { pts = [...pts.slice(-5), [t, x]]; },
    speed(t) { let p = pts.filter((q) => t - q[0] < 110); if (p.length === 1) p = pts.slice(-2).filter((q) => t - q[0] < 260); /* кадры редкие, а палец ещё ехал */ return p.length < 2 ? 0 : ((p.at(-1)[1] - p[0][1]) / Math.max(1, p.at(-1)[0] - p[0][0])) * 1000; },
  };
}
