import { alpha, clamp, dice, wrap } from '../room-kit.js';

/* Японская улица ночью: вывески мигают в такт, мокрый асфальт их отражает. Отражение берётся из самой картинки. */
const FONT = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans CJK JP", IPAGothic, sans-serif';
const SIGNS = [
  { x: 214, y: 176, w: 24, t: '音楽', c: '#36e4ff', b: 3 }, { x: 246, y: 206, w: 17, t: 'カフェ', c: '#ffcf4a', b: 9 }, { x: 180, y: 60, w: 30, t: '喫茶店', c: '#ff4f7d', b: 1 }, { x: 130, y: 126, w: 32, t: 'ゲーム', c: '#7dff8a', b: 6 },
  { x: 562, y: 40, w: 32, t: 'ラーメン', c: '#ff5a36', b: 0 }, { x: 528, y: 118, w: 22, t: '居酒屋', c: '#ffd166', b: 5 }, { x: 612, y: 44, w: 34, t: 'カラオケ', c: '#c36bff', b: 2 }, { x: 508, y: 168, w: 15, t: '本屋', c: '#7ff0ff', b: 11 }, { x: 78, y: 40, w: 36, t: '夜道', c: '#c36bff', b: 4 }, { x: 690, y: 60, w: 36, t: '寿司', c: '#36e4ff', b: 7 },
];
const LAMPS = [[590, 232, 15], [622, 238, 17], [658, 246, 19], [556, 227, 12]];
const GROUND = 326;
const R = dice(31), RAIN = Array.from({ length: 54 }, () => [R(0, 800), R(0, 420), R(0.6, 1.4)]);
const tall = (t) => t.t.length * t.w * 1.02 + 12;

export default {
  roam: 18, seat: { x: 420, y: 252, size: 206 }, guests: [[-138, -4, 0.52], [112, -8, 0.5], [-198, 26, 0.6], [166, 30, 0.56]],
  back(k) {
    const r = dice(9);
    k.box(-20, -20, 840, 460, k.down(0, 330, '#0b0620', [0.5, '#2a0f3f'], '#6b1f4c')); k.glow(400, 262, 210, '#ff7a8a', 0.55, 130);
    // Дома вдаль
    for (const [x, w, h, c] of [[330, 40, 130, '#311345'], [368, 28, 96, '#451a4f'], [396, 34, 116, '#3b1649'], [428, 44, 142, '#2d1141']]) { k.box(x, 300 - h, w, h + 20, c); for (let i = 0; i < 20; i++) k.box(x + 4 + Math.floor(r(0, (w - 6) / 6)) * 6, 306 - h + Math.floor(r(0, h / 9)) * 9, 3, 4, alpha(r() < 0.5 ? '#ffd9a0' : '#ff9ac0', r(0.2, 0.8))); }
    // Улица уходит вдаль: стены слева и справа
    const wall = (f, far, near, top, c1, c2) => k.at(400, 0, () => { k.poly([[far, top + 60], [near, top - 40], [near, 440], [far, 328]], k.across(far, near, c1, c2)); }, 0, f, 1);
    wall(-1, 70, 180, 90, '#3a1848', '#1d0c2e'); wall(1, 70, 180, 80, '#3a1848', '#1d0c2e'); wall(-1, 180, 300, 30, '#2c1240', '#150923'); wall(1, 180, 300, 20, '#2c1240', '#150923'); wall(-1, 300, 440, -30, '#220e35', '#0e0618'); wall(1, 300, 440, -30, '#220e35', '#0e0618');
    for (const f of [-1, 1]) for (let i = 0; i < 34; i++) { const d = 90 + Math.floor(i / 5) * 52, y = 60 + (i % 5) * 40, q = d / 440; k.at(400, 0, () => k.poly([[d, y + 24 - q * 20], [d + 20, y + 22 - q * 24], [d + 20, y + 44 - q * 20], [d, y + 45 - q * 17]], alpha(r() < 0.6 ? '#ffcf8a' : '#8ad8ff', r(0.08, 0.7))), 0, f, 1); }
    // Лавка справа и автомат слева
    k.poly([[536, 256], [700, 238], [700, 348], [536, 326]], k.across(536, 700, '#ffb25e', '#ff7d3a')); k.poly([[536, 256], [700, 238], [700, 252], [536, 267]], '#3b1020'); for (let i = 0; i < 6; i++) { const x = 542 + i * 26; k.poly([[x, 266 - i * 2], [x + 23, 264 - i * 2], [x + 23, 293 - i], [x, 291 - i]], '#8e1530'); k.text('らーめん屋台'[i], x + 11, 279 - i * 1.8, `700 13px ${FONT}`, '#ffe9c9'); } k.box(560, 296, 2, 30, '#5a1c10'); k.poly([[540, 316], [700, 326], [700, 352], [540, 330]], '#5a2418');
    k.poly([[166, 232], [216, 240], [216, 326], [166, 338]], k.across(166, 216, '#e8f4ff', '#a9c8e8')); k.poly([[171, 240], [211, 246], [211, 288], [171, 291]], '#15324f'); for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) k.box(174 + j * 7.4, 245 + i * 15 + j * 0.4, 5, 10, ['#ff5a5a', '#ffd166', '#5ad1ff', '#8dff9e', '#ff8ad1'][(i + j * 2) % 5], 1.2); k.box(178, 300, 24, 9, '#33506e', 2);
    // Провода и асфальт
    for (const [y, d] of [[52, 34], [62, 44], [92, 26]]) k.shape(`M-20 ${y}Q400 ${y + d * 2} 820 ${y - 14}`, null, '#07030fdd', 1.6); k.box(476, 60, 6, 250, '#0a0514'); k.box(456, 82, 46, 4, '#0a0514');
    k.box(-20, GROUND, 840, 120, k.down(GROUND, 420, '#2a1030', '#0b0412'));
  },
  behind(k, s) {
    // Экран с обложкой на доме
    k.g.save(); k.g.transform(1, -0.12, 0, 1, 0, 0); const by = 116; k.box(252, by - 6, 112, 112, '#07030f', 4); k.cover(s, 257, by - 1, 102, 102, '#ff4f7d'); for (let y = 0; y < 102; y += 3) k.box(257, by - 1 + y, 102, 0.8, '#00000040'); k.frame(252, by - 6, 112, 112, alpha('#ff8ab0', 0.5 + s.kick * 0.5), 2, 4); k.g.restore(); k.glow(308, 128, 120, '#ff6f9a', 0.16 + s.kick * 0.24);
    SIGNS.forEach((t, i) => {
      const h = tall(t), dead = i === 3 && wrap(s.clock, 5) < 0.3 && Math.sin(s.clock * 70) > 0, v = dead ? 0.15 : clamp(0.5 + s.band(t.b) * 0.65);
      k.box(t.x - 1, t.y - 1, t.w + 10, h + 2, '#0a0514', 4); k.stamp(`s${i}`, t.x - 16, t.y - 16, t.w + 40, h + 32, (b) => { b.box(17, 17, t.w + 6, h - 2, alpha(t.c, 0.13), 3); b.g.shadowColor = t.c; b.g.shadowBlur = 8 * b.px; b.frame(17, 17, t.w + 6, h - 2, t.c, 1.6, 3); b.g.shadowBlur = 0; [...t.t].forEach((ch, j) => (ch === 'ー' ? b.at(20 + t.w / 2, 22 + t.w * (j * 1.02 + 0.5), () => b.neon('ー', 0, 0, `700 ${t.w * 0.86}px ${FONT}`, t.c), Math.PI / 2) : b.neon(ch, 20 + t.w / 2, 22 + t.w * (j * 1.02 + 0.5), `700 ${t.w * 0.86}px ${FONT}`, t.c))); }, 0.35 + v * 0.65); k.glow(t.x + t.w / 2 + 4, t.y + h / 2, h * 0.8, t.c, v * 0.27);
    });
    LAMPS.forEach(([x, y, r], i) => k.at(x, y - r * 1.2, () => { k.glow(0, r, r * 3.4, '#ff5a36', 0.4 + s.bass * 0.4); k.box(-r * 0.4, -3, r * 0.8, 4, '#1a0710'); k.dot(0, r, r * 0.82, k.across(-r, r, '#a81d1d', [0.5, '#ff6a3d'], '#a81d1d'), r); for (let j = -2; j <= 2; j++) k.ring(0, r + j * r * 0.34, r * 0.8 * Math.sqrt(1 - (j * 0.34) ** 2), '#6b0f1455', 0.8, 1.5); k.text('酒', 0, r, `700 ${r * 0.8}px ${FONT}`, '#2a0508'); }, Math.sin(s.clock * 1.3 + i) * 0.05 + s.kick * 0.05 * (i % 2 ? 1 : -1)));
    k.glow(191, 282, 80, '#a9d8ff', 0.4);
    // Мокрый асфальт
    const g = k.g, m = g.getTransform(), c = g.canvas, line = m.d * GROUND + m.f, deep = Math.min(c.height - line, line / 1.7);
    if (deep > 4) {
      // Сначала один уменьшенный снимок, потом полоски из него: читать холст много раз за кадр дорого.
      const memo = s.memo, w = Math.ceil(c.width / 2), h = Math.ceil(deep / 2), rows = 26, q = deep / rows, mirror = (memo.mirror ||= document.createElement('canvas'));
      if (mirror.width !== w || mirror.height !== h) { mirror.width = w; mirror.height = h; }
      const mg = mirror.getContext('2d'); mg.setTransform(1, 0, 0, -1, 0, h); mg.drawImage(c, 0, line - deep * 1.7, c.width, deep * 1.7, 0, 0, w, h);
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 0.55;
      for (let i = 0; i < rows; i++) g.drawImage(mirror, 0, (i / rows) * h, w, h / rows, Math.sin(s.clock * 2.2 + i * 0.55) * (0.4 + i * 0.16) * m.a * (0.6 + s.bass), line + i * q, c.width, q + 0.6);
      g.restore();
    }
    k.box(-20, GROUND, 840, 120, k.down(GROUND, 420, '#1a081f22', '#0b0412dd')); k.box(-20, GROUND - 1, 840, 1.4, '#ff9ac033');
    k.glow(420, 366, 120, '#d9b0ff', 0.4 + s.kick * 0.45, 20);
  },
  front(k) { k.vignette(0.6); },
  before(k, s) {
    const a = 0.12 + s.high * 0.22; for (const [x, y, v] of RAIN) { const q = wrap(y + s.clock * 420 * v, 440) - 10; k.line([[wrap(x - q * 0.1, 800), q], [wrap(x - q * 0.1, 800) - 1.6, q + 14 * v]], alpha('#e6d4ff', a), 0.9); }
    for (let i = 0; i < 12; i++) { const p = wrap(s.clock * 0.9 + i * 0.37, 1); k.ring(wrap(i * 173 + Math.floor(s.clock * 0.9 + i * 0.37) * 97, 800), 344 + ((i * 31) % 66), 2 + p * 13, alpha('#ffd0ea', (1 - p) * 0.4), 0.9, 0.8 + p * 3.5); }
  },
};
