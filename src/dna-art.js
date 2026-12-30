import { HUES } from './taste.js';

/* Отпечаток вкуса. Линии складываются в узор, как на пальце:
   форму задают любимые исполнители, цвет жанры, число линий и скорость темп, толщину напор, а внешний край вытянут к часам, когда играет музыка. */
const TAU = Math.PI * 2, POINTS = 150;
export function printOf(p) {
  const arts = p.artists.slice(0, 8), top = arts[0]?.w || 1, bpm = p.bpm || 100;
  const waves = arts.map(({ h, w }, i) => ({ k: 2 + (h % 5) + (i > 3 ? 2 : 0), at: ((h >> 4) % 628) / 100, a: (0.028 + 0.062 * Math.sqrt(w / top)) / (1 + i * 0.32), turn: (((h >> 12) % 100) / 50 - 1) * 1.9, go: ((h >> 8) % 2 ? 1 : -1) * (0.1 + ((h >> 14) % 10) / 50) }));
  const seed = arts.reduce((s, x) => (s * 31 + x.h) >>> 0, 7);
  const kinds = p.genres.length ? p.genres.slice(0, 6) : arts.slice(0, 4).map((x) => ({ hue: x.h % 360, w: x.w }));
  const all = kinds.reduce((s, g) => s + g.w, 0) || 1;
  const h = p.hours, clock = h && h.map((x, i) => x * 0.5 + (h[(i + 1) % 24] + h[(i + 23) % 24]) * 0.25);
  return { waves, seed, lines: 13 + Math.round(Math.max(0, Math.min(1, (bpm - 70) / 100)) * 9), speed: bpm / 100, thick: 0.75 + (p.energy ?? 0.5) * 0.7,
    colors: kinds.length ? kinds.map((g) => ({ hue: g.hue ?? HUES[g.id], part: g.w / all })) : [{ hue: 302, part: 1 }],
    hour: (a) => { if (!clock) return 0; const x = ((a / TAU) * 24 + 30) % 24, i = Math.floor(x), k = x - i; return clock[i] * (1 - k) + clock[(i + 1) % 24] * k; } };
}

export function drawPrint(g, size, print, time, beat = 0, dark = true) {
  const { waves, lines, colors, thick, speed, hour, seed } = print, c = size / 2, R = size * 0.33, t = time * speed;
  g.clearRect(0, 0, size, size);
  g.save();
  g.translate(c, c);
  const paint = g.createConicGradient(-Math.PI / 2 + t * 0.05, 0, 0), L = dark ? 0.8 : 0.55, color = (hue, l = L) => `oklch(${l} .17 ${hue})`;
  let at = 0;
  // Каждый жанр занимает долю круга, равную его доле в музыке, и плавно переходит в соседний.
  for (const x of colors) { paint.addColorStop(Math.min(1, at + x.part * 0.2), color(x.hue)); paint.addColorStop(Math.min(1, at + x.part * 0.8), color(x.hue)); at += x.part; }
  g.strokeStyle = paint;
  g.lineCap = g.lineJoin = 'round';
  const reach = hour && Array.from({ length: POINTS }, (_, j) => hour((j / POINTS) * TAU));
  const width = (R / lines) * 0.44 * thick, paths = [];
  for (let i = 0; i < lines; i++) {
    const u = (i + 1) / lines, env = u * (1.35 - 0.35 * u), path = new Path2D();
    for (let j = 0; j <= POINTS; j++) {
      const a = (j / POINTS) * TAU;
      let r = 1;
      for (const w of waves) r += w.a * env * Math.sin(w.k * a + w.at + u * w.turn * 2 + t * w.go);
      r = R * (0.06 + 0.94 * u) * r + size * 0.085 * reach[j % POINTS] * u ** 3 + beat * size * 0.022 * Math.sin(u * 5 - t * 3) ** 2 * u;
      const x = Math.cos(a - Math.PI / 2) * r, y = Math.sin(a - Math.PI / 2) * r * 1.12;
      if (j) path.lineTo(x, y); else path.moveTo(x, y);
    }
    paths.push(path);
  }
  g.lineWidth = width * 3.4; g.globalAlpha = dark ? 0.1 + beat * 0.12 : 0.07; g.setLineDash([]);
  for (const p of paths) g.stroke(p);
  g.lineWidth = width; g.globalAlpha = 1;
  // Разрывы линий у каждого свои, как у настоящего отпечатка.
  paths.forEach((p, i) => {
    const rnd = (n) => ((Math.imul(seed ^ (i * 2654435761), 1103515245 + n * 12820163) >>> 8) % 1000) / 1000, len = R * 6.6 * ((i + 1) / lines);
    g.setLineDash(i < 1 ? [] : [len * (0.2 + rnd(1) * 0.3), width * 2.1, len * (0.08 + rnd(2) * 0.2), width * 2.1, len * (0.3 + rnd(3) * 0.3), width * 2.6]);
    g.lineDashOffset = rnd(4) * len + t * (i % 2 ? 5 : -5) * (size / 400);
    g.stroke(p);
  });
  g.restore();
}
