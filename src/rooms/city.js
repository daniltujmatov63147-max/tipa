import { alpha, clamp, dice, mix, wrap } from '../room-kit.js';

/* Ночной город за окном: окна ближних домов горят столбиками эквалайзера. */
const TOWERS = (() => {
  const r = dice(11), out = [];
  for (let x = 40; x < 780;) { const cols = Math.floor(r(3, 6)), w = cols * 11 + 10; out.push({ x, w, cols, rows: Math.floor(r(9, 17)), tint: r() < 0.28 ? '#7fe3ff' : r() < 0.4 ? '#ff9be0' : '#ffd58a' }); x += w + r(3, 16); }
  return out;
})();
const BASE = 352, FLOOR = 11;

export default {
  roam: 16, seat: { x: 482, y: 262, size: 212 }, guests: [[-258, 20, 0.6], [-172, 34, 0.55], [98, -96, 0.48], [-90, 40, 0.5]],
  back(k) {
    const r = dice(5);
    k.box(-20, -20, 840, 460, k.down(0, 350, '#070a22', [0.4, '#151a4a'], [0.68, '#43296f'], [0.88, '#93406f'], '#e07a63'));
    for (let i = 0; i < 90; i++) k.dot(r(0, 800), r(0, 190), r(0.4, 1.2), alpha('#ffffff', r(0.2, 0.9)));
    k.glow(292, 86, 120, '#aab4ff', 0.5); k.dot(292, 86, 25, k.grad(272, 66, 312, 110, '#fffdf2', '#c9cdf5'));
    [[284, 80, 5], [300, 94, 6.5], [296, 76, 3]].forEach(([x, y, s]) => k.dot(x, y, s, '#a9afe055'));
    k.glow(400, 350, 460, '#ff8a6b', 0.5, 120);
    for (let x = -10, i = 0; x < 810; i++) { const w = r(22, 48), h = r(70, 175); k.box(x, BASE - h, w, h, k.down(BASE - h, BASE, '#2b2560', '#6b3a72')); if (i % 4 === 0) k.box(x + w / 2, BASE - h - 22, 1.2, 22, '#2b2560'); for (let j = 0; j < 16; j++) k.box(x + 3 + Math.floor(r(0, w / 6)) * 6, BASE - h + 6 + Math.floor(r(0, h / 9)) * 9, 2.4, 3.2, alpha('#ffd9a0', r(0.1, 0.55))); x += w - 1; }
  },
  behind(k, s) {
    for (let i = 0; i < 4; i++) k.glow(wrap(i * 260 + s.clock * 5, 1100) - 150, 60 + i * 26, 150, '#8f86e0', 0.1, 20);
    const px = wrap(s.clock * 16, 1000) - 100; k.dot(px, 44 + px * 0.03, 1.3, '#ffffff'); k.glow(px, 44 + px * 0.03, 9, '#ff4d5e', s.clock % 1.2 < 0.2 ? 1 : 0.1);
    k.stamp('towers', 0, 0, 800, 360, (b) => TOWERS.forEach((t) => { const h = t.rows * FLOOR + 14, y = BASE - h; b.box(t.x, y, t.w, h, b.across(t.x, t.x + t.w, '#141031', '#0a0820')); b.box(t.x, y, t.w, 1.4, '#6d5cc466'); b.box(t.x, y, 1, h, '#8d7cff38');
      for (let c = 0; c < t.cols; c++) for (let f = 0; f < t.rows; f++) b.box(t.x + 7 + c * 11, BASE - 12 - f * FLOOR, 7, 6, '#ffffff0b'); }));
    let col = 0;
    for (const t of TOWERS) for (let c = 0; c < t.cols; c++, col++) {
      const v = clamp(0.1 + s.band((col * 7) % 20) * 1.05) * t.rows, n = Math.floor(v), x = t.x + 7 + c * 11;
      k.g.fillStyle = t.tint;
      for (let f = 0; f <= n && f < t.rows; f++) { k.g.globalAlpha = (f === n ? v - n : 1) * mix(0.62, 0.95, f / t.rows); k.g.fillRect(x, BASE - 12 - f * FLOOR, 7, 6); }
      k.g.globalAlpha = 1;
    }
    k.glow(400, 330, 430, '#ffb070', 0.13 + s.bass * 0.2, 70);
    k.stamp('sign', 226, 176, 122, 50, (b) => b.neon('HOLLOW', 61, 25, '700 19px Unbounded, sans-serif', '#ff4fb4'), 0.55 + 0.45 * clamp(s.kick * 1.4) + 0.05 * Math.sin(s.clock * 40));
    k.box(0, 340, 800, 14, '#0a0718');
    for (let i = 0; i < 16; i++) { const way = i % 2, x = wrap(i * 77 + s.clock * (way ? -46 : 58) * (0.6 + (i % 5) * 0.13), 860) - 30; k.glow(x, way ? 344 : 349, 11, way ? '#ff3b48' : '#fff1c9', 0.8, 4); }
  },
  mid(k) {
    const wood = k.down(0, 420, '#241a3a', '#120c22');
    k.box(-20, -20, 150, 460, wood); k.box(670, -20, 160, 460, wood); k.box(-20, -20, 840, 38, wood);
    // Рама
    for (const [x, w] of [[122, 12], [666, 12], [366, 9]]) { k.box(x, 14, w, 346, k.across(x, x + w, '#4c3c74', '#1f1636')); k.box(x + w - 1.2, 14, 1.2, 346, '#ff9f8955'); }
    k.box(122, 12, 556, 11, k.down(12, 23, '#52417c', '#231940')); k.box(122, 104, 556, 6, k.down(104, 110, '#4a3a72', '#20173a'));
    // Отблеск стекла
    k.g.globalCompositeOperation = 'lighter';
    k.poly([[150, 116], [236, 116], [150, 296]], '#a9a4ff0d'); k.poly([[392, 116], [520, 116], [392, 340]], '#a9a4ff0b'); k.poly([[560, 116], [592, 116], [480, 350], [448, 350]], '#a9a4ff09');
    k.g.globalCompositeOperation = 'source-over';
    // Шторы
    for (const [x, w] of [[60, 88], [654, 88]]) { k.box(x, 0, w, 420, k.across(x, x + w, '#2f1f52', [0.18, '#5a3a86'], [0.34, '#2b1c4c'], [0.52, '#5e3d8a'], [0.7, '#2c1d4e'], [0.86, '#573983'], '#281a48')); }
    k.box(-20, 348, 840, 18, k.down(348, 366, '#7a5fae', [0.3, '#4a3778'], '#2a1e4a')); k.box(-20, 348, 840, 1.6, '#ffb59a88');
    k.box(-20, 366, 840, 80, k.down(366, 420, '#160f2a', '#0c0818'));
    k.g.globalAlpha = 0.7; for (let x = 160; x < 660; x += 34) k.box(x, 376, 20, 60, k.across(x, x + 20, '#2a1f49', '#1a1232'), 6); k.g.globalAlpha = 1;
    // Цветок
    k.shape('M612 348l5-34h34l5 34z', k.across(612, 656, '#c2577a', '#6e2b56')); k.box(613, 311, 42, 7, '#d56e8c', 2);
    for (const [x, y, t] of [[-34, -52, -0.5], [-14, -74, -0.18], [10, -80, 0.12], [30, -56, 0.5], [-2, -48, 0]]) k.at(634, 312, () => { k.shape(`M0 0Q${x - 13} ${y / 2} ${x} ${y}Q${x + 13} ${y / 2} 0 0z`, k.down(y, 0, '#3f7f7a', '#173a4a')); k.shape(`M0 0Q${x * 0.4} ${y * 0.5} ${x} ${y}`, null, '#8fe0c844', 1); }, t * 0.2);
  },
  near(k, s) {
    // Пластинка песни стоит на подоконнике
    const y = 348 - s.kick * 1.5;
    k.at(286, y, () => { k.box(-48, -92, 100, 94, '#00000055', 4); k.dot(48, -46, 41, '#0b0815'); for (const r of [36, 31, 26]) k.ring(48, -46, r, '#ffffff14', 0.8); k.cover(s, -46, -92, 92); k.frame(-46, -92, 92, 92, '#ffffff33', 1); k.poly([[-46, -92], [4, -92], [-46, -26]], '#ffffff12'); }, -0.05);
    k.glow(482, 352, 110, '#b18cff', 0.35 + s.kick * 0.4, 14);
  },
  front(k) { k.vignette(0.62); },
};
