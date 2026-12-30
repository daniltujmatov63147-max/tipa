import { KICK } from './pulse.js';
import { BARS } from './spectrum.js';

/* Экран из светящихся точек, как у магнитол девяностых: столбики спектра с зависающими вершинами и точечный дьяволёнок. */
const PITCH = 5, DOT = 3.7, GHOST = 212;

// Дьяволёнок по клеткам, нарисован вручную: # горит ярко, + вполсилы. Уменьшенный рисунок в точках теряет глаза и зубы.
const IMP = [
  '.............####.........................',
  '.........######+..........................',
  '.......#####+.............................',
  '.....#####+......................#........',
  '....####+........................##.......',
  '...###+...........................##......',
  '..###+............................+##.....',
  '.###+....##..................##....##.....',
  '.##+.....#####............#####....+##....',
  '###+.....########.####.########.....##....',
  '###+......####################+.....##+...',
  '##+.......####################......##+...',
  '##+.......+##################+......+#+...',
  '##++.......##################.......+#+...',
  '.#++.......#..############..#......+++#...',
  '.+++.......#....########....#......+++##..',
  '.+++.......##.##..####..##.##......+++###.',
  '.++++......##..............##......+++####',
  '++++++.....+################+.....++++###.',
  '#+++++....#+################+#....+++###..',
  '.##++++...##.##.##.##.##.##.##...+++#####.',
  '..##++++..+##.#..#.##.#..#.##+..++++###...',
  '....#+++...##..............##...+++++.....',
  '.....##+....##............##....+++.......',
  '......##.....##..#....#..##.....++........',
  '.......#......##.##..##.##.......+........',
  '...............##########.................',
  '.........++.....########.....++...........',
  '.........++++....######....++++...........',
  '..........+++++....##....+++++............',
  '............+++++..##..+++++..............',
  '.........+....++++....++++....+...........',
  '..........+++...+++..+++...+++............',
  '...........++++...++++...++++.............',
  '.............++++..++..++++...............',
  '..........+....++++..++++....+............',
  '...........+++...++++++...+++.............',
  '.............+++...++...+++...............',
  '...............+++....+++.................',
  '.................++++++...................',
  '...................++.....................',
  '..........................................',
];
const SPRITE = IMP.flatMap((row, y) => [...row].flatMap((c, x) => (c === '.' ? [] : [[x, y, c === '#']])));

// Один столбик: вверх сразу, вниз не быстрее FALL в секунду; вершина висит, потом падает по клетке.
export function fall(bar, v, dt) {
  bar.v = Math.max(v, bar.v - 1.9 * dt);
  if (bar.v >= bar.top) { bar.top = bar.v; bar.hold = 0.45; } else if ((bar.hold -= dt) < 0) bar.top = Math.max(bar.v, bar.top - 0.75 * dt);
  return bar;
}

export function createPixels(canvas, halo, tone, { ghost }) {
  const g = canvas.getContext('2d'), hg = halo.getContext('2d'), grid = document.createElement('canvas');
  const state = Array.from({ length: BARS }, () => ({ v: 0, top: 0, hold: 0 }));
  let k = 1, w = 0, h = 0, cols = 0, rows = 0, left = 0, slots = [], floor = 0, tall = 0, key = '', paint = null;

  const size = () => {
    k = Math.min(2, devicePixelRatio || 1);
    w = canvas.width = Math.round(canvas.clientWidth * k); h = canvas.height = Math.round(canvas.clientHeight * k);
    halo.width = Math.max(1, Math.round(w / 5)); halo.height = Math.max(1, Math.round(h / 5));
    cols = Math.floor(canvas.clientWidth / PITCH); rows = Math.floor(canvas.clientHeight / PITCH);
    left = (canvas.clientWidth - cols * PITCH) / 2;
    slots = [];
    if (ghost) {
      // Бас у призрака, верха к краям, обе стороны одинаковые.
      const body = Math.round((GHOST * 0.94) / PITCH / 2), room = Math.floor(cols / 2) - body - 1, wide = room > BARS * 4 ? 3 : 2, n = Math.min(BARS, Math.floor(room / (wide + 1)));
      for (let i = 0; i < n; i++) { const x = body + i * (wide + 1), mid = cols / 2; slots.push([Math.floor(mid + x), wide, i, n], [Math.ceil(mid - x - wide), wide, i, n]); }
      floor = Math.round(rows * 0.79); tall = Math.round(rows * 0.56);
    } else {
      const wide = Math.max(1, Math.floor((cols + 1) / BARS) - 1), from = Math.floor((cols - BARS * (wide + 1) + 1) / 2);
      for (let i = 0; i < BARS; i++) slots.push([from + i * (wide + 1), wide, i, BARS]);
      floor = rows - 4; tall = rows - 5;
    }
    key = '';
  };
  const watch = new ResizeObserver(size);
  watch.observe(canvas);
  size();

  const dot = (path, x, y) => path.rect((left + x * PITCH) * k, y * PITCH * k, DOT * k, DOT * k);
  const colors = () => {
    const { h: hue, k: chroma, dark } = tone(), now = `${hue}|${chroma}|${dark}|${w}|${h}`;
    if (now === key) return paint;
    key = now;
    const c = (L, C, a = 1) => `oklch(${L} ${C * chroma} ${hue} / ${a})`;
    const bar = g.createLinearGradient(0, floor * PITCH * k, 0, (floor - tall) * PITCH * k);
    (dark ? [[0, c(0.58, 0.22)], [0.55, c(0.72, 0.2)], [1, c(0.88, 0.11)]] : [[0, c(0.66, 0.18)], [0.55, c(0.56, 0.21)], [1, c(0.46, 0.2)]]).forEach(([at, v]) => bar.addColorStop(at, v));
    paint = { bar, top: dark ? c(0.95, 0.05) : c(0.38, 0.17), body: dark ? c(0.95, 0.04) : c(0.5, 0.21), soft: dark ? c(0.7, 0.17) : c(0.68, 0.17), glow: dark ? 1 : 0.4 };
    // Погашенные точки видны, как на настоящем экране, и тают к краям.
    grid.width = w; grid.height = h;
    const q = grid.getContext('2d'), p = new Path2D();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) dot(p, x, y);
    q.fillStyle = dark ? c(0.62, 0.14, 0.13) : c(0.5, 0.17, 0.1);
    q.fill(p);
    q.globalCompositeOperation = 'destination-in';
    for (const [x, y] of [[w, 0], [0, h]]) {
      const m = q.createLinearGradient(0, 0, x, y);
      [[0, 0], [0.12, 1], [0.88, 1], [1, 0]].forEach(([at, a]) => m.addColorStop(at, `rgb(0 0 0 / ${a})`));
      q.fillStyle = m; q.fillRect(0, 0, w, h);
    }
    return paint;
  };

  const draw = (level, dt, band) => {
    if (!w || !h) return;
    const p = colors(), kick = level(KICK), lit = new Path2D(), tops = new Path2D();
    state.forEach((s, i) => fall(s, band(i), dt));
    for (const [x, wide, i, n] of slots) {
      // Когда столбиков меньше, чем полос, один столбик показывает самую громкую из своих.
      const a = Math.floor((i * BARS) / n), b = Math.max(a + 1, Math.floor(((i + 1) * BARS) / n));
      let v = 0, top = 0;
      for (let j = a; j < b; j++) { v = Math.max(v, state[j].v); top = Math.max(top, state[j].top); }
      const high = Math.max(1, Math.round(v * tall)), peak = Math.round(top * tall);
      for (let c = 0; c < wide; c++) {
        for (let y = 0; y < high; y++) dot(lit, x + c, floor - y);
        if (peak > high) dot(tops, x + c, floor - peak);
      }
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    g.fillStyle = p.bar; g.fill(lit);
    g.fillStyle = p.top; g.fill(tops);
    if (ghost) {
      const cells = IMP.length, x0 = Math.round((cols - cells) / 2) + 1, y0 = Math.round((rows - cells) / 2) + 1 - (kick > 0.45 ? 1 : 0);
      const body = new Path2D(), soft = new Path2D();
      for (const [x, y, full] of SPRITE) dot(full ? body : soft, x0 + x, y0 + y);
      g.fillStyle = p.soft; g.fill(soft);
      g.fillStyle = p.body; g.fill(body);
    }
    hg.globalCompositeOperation = 'copy';
    hg.drawImage(canvas, 0, 0, halo.width, halo.height);
    halo.style.opacity = (p.glow * (0.45 + 0.4 * kick)).toFixed(2);
    g.globalCompositeOperation = 'destination-over';
    g.drawImage(grid, 0, 0);
  };
  return { draw, stop: () => watch.disconnect() };
}
