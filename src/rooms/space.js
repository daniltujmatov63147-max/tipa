import { alpha, clamp, dice, TAU, wrap } from '../room-kit.js';

/* Космическая станция: планета за окном, пульт мигает в такт, вещи и дьяволёнок висят в невесомости. */
const R = dice(404);
const STARS = Array.from({ length: 150 }, () => [R(150, 650), R(20, 310), R(0.4, 1.5), R(0, 6), R(0.4, 2)]);
const LAND = Array.from({ length: 13 }, () => [R(0, 620), R(-90, 90), R(20, 58), R(9, 24)]);
const WIN = 'M236 34h328l62 74v122l-62 64H236l-62-64V108z';
const LEDS = Array.from({ length: 72 }, (_, i) => ({ x: 176 + (i % 18) * 26, y: 356 + Math.floor(i / 18) * 13, c: ['#5affc8', '#ffcf5a', '#ff5a8a', '#6fb7ff'][Math.floor(R(0, 4))], b: Math.floor(R(0, 20)) })).filter((l) => l.x < 262 || l.x > 524);
const PX = 470, PY = 268, PR = 128;

export default {
  act: { float: true }, seat: { x: 480, y: 186, size: 200 }, guests: [[-118, -56, 0.52], [92, 62, 0.52], [-222, -14, 0.48], [102, -84, 0.45]],
  float: (s) => ({ x: Math.sin(s.clock * 0.42) * 15, y: Math.sin(s.clock * 0.61) * 12, turn: Math.sin(s.clock * 0.33) * 13 }),
  back(k) { k.box(-20, -20, 840, 460, '#03040d'); k.glow(300, 120, 260, '#5b2bd6', 0.5, 140); k.glow(560, 90, 200, '#d63f9a', 0.32, 120); k.glow(240, 240, 180, '#1b7fd6', 0.3); },
  behind(k, s) {
    k.clip(WIN, () => {
      for (const [x, y, r, p, v] of STARS) { const q = 0.35 + 0.65 * Math.abs(Math.sin(s.clock * v * 0.6 + p)); k.dot(wrap(x - s.clock * 0.9 * r - 150, 500) + 150, y, r * (1 + s.high * 0.5), alpha('#ffffff', q)); }
      // Падающая звезда
      const m = s.memo; if (s.kick > 0.7 && !(m.shoot > 0)) { m.shoot = 1; m.sx = 230 + ((s.clock * 97) % 260); m.sy = 50 + ((s.clock * 53) % 60); } if (m.shoot > 0) { m.shoot -= s.dt * 1.5; const q = 1 - m.shoot, x = m.sx + q * 150, y = m.sy + q * 62; k.line([[x, y], [x - 42 * m.shoot, y - 17 * m.shoot]], alpha('#e4f2ff', Math.max(0, m.shoot)), 1.8); k.glow(x, y, 10, '#ffffff', m.shoot); }
      k.glow(PX, PY, PR * 1.5, '#4aa8ff', 0.4 + s.bass * 0.4);
      const ball = new Path2D(); ball.arc(PX, PY, PR, 0, TAU);
      k.clip(ball, () => {
        k.box(PX - PR, PY - PR, PR * 2, PR * 2, k.grad(PX - 90, PY - 100, PX + 90, PY + 90, '#7fd4ff', [0.4, '#2a74d8'], '#0a1e63'));
        for (const [x, y, w, h] of LAND) { const u = wrap(x + s.clock * 7, 620) - 310, squeeze = Math.sqrt(Math.max(0.05, 1 - (u / 190) ** 2)); if (Math.abs(u) < 188) { k.dot(PX + u * 0.72, PY + y, w * squeeze, '#6fe0a855', h); k.dot(PX + u * 0.72 + 6, PY + y + 5, w * 0.6 * squeeze, '#d9ffb055', h * 0.6); } }
        for (let i = 0; i < 6; i++) k.dot(PX + (wrap(i * 97 + s.clock * 11, 420) - 210) * 0.72, PY - 84 + i * 31, 44, '#ffffff33', 5);
        k.g.fillStyle = (() => { const l = k.g.createRadialGradient(PX - 54, PY - 62, 20, PX, PY, PR * 1.02); l.addColorStop(0, '#ffffff22'); l.addColorStop(0.5, '#00000000'); l.addColorStop(0.86, '#02051acc'); l.addColorStop(1, '#6fc4ff99'); return l; })(); k.g.fillRect(PX - PR, PY - PR, PR * 2, PR * 2);
      });
      k.ring(PX, PY, PR + 1, alpha('#a9e0ff', 0.45 + s.kick * 0.5), 1.6);
    });
  },
  mid(k) {
    k.g.save(); const hole = new Path2D(); hole.rect(-20, -20, 840, 460); hole.addPath(new Path2D(WIN)); k.g.clip(hole, 'evenodd');
    k.box(-20, -20, 840, 460, k.down(0, 420, '#2a2d4d', [0.3, '#3d4169'], [0.7, '#23264a'], '#0d0e22'));
    for (const f of [-1, 1]) k.at(400, 0, () => { for (let i = 0; i < 4; i++) { const x = 246 + i * 52; k.poly([[x, -20], [x + 40, -20], [x + 40, 440], [x, 440]], k.across(x, x + 40, '#4a4f7c', '#242748')); k.box(x + 40, -20, 12, 460, '#0f1027'); for (let y = 30; y < 400; y += 62) { k.dot(x + 6, y, 1.8, '#8d93c7'); k.dot(x + 34, y, 1.8, '#8d93c7'); } } k.box(256, 60, 24, 90, '#c9d2ff22', 6); }, 0, f, 1);
    k.g.restore(); k.g.save(); k.g.lineJoin = 'round'; k.shape(WIN, null, '#0c0d20', 22); k.shape(WIN, null, '#666c9e', 14); k.shape(WIN, null, '#aab1ea', 2); k.g.restore();
    for (const [x, y] of [[236, 34], [564, 34], [626, 108], [626, 230], [564, 294], [236, 294], [174, 230], [174, 108], [400, 34], [400, 294]]) { k.dot(x, y, 3.4, '#2c3057'); k.dot(x - 0.8, y - 0.8, 1.4, '#cfd5ff'); }
    k.clip(WIN, () => { k.poly([[236, 34], [330, 34], [190, 294], [174, 230], [174, 108]], '#cfe0ff0c'); k.poly([[360, 34], [386, 34], [246, 294], [220, 294]], '#cfe0ff0a'); });
  },
  front(k) {
    k.poly([[132, 340], [668, 340], [720, 440], [80, 440]], k.down(340, 420, '#3d4272', '#14152e')); k.poly([[152, 326], [648, 326], [668, 342], [132, 342]], k.down(326, 342, '#7a80b8', '#3a3e6b')); k.line([[152, 326], [648, 326]], '#dfe4ff99', 1.4);
    k.box(268, 350, 250, 62, '#070a1c', 8); k.frame(268, 350, 250, 62, '#6fb7ff66', 1.2, 8); LEDS.forEach((l) => k.box(l.x - 6, l.y - 4, 13, 8, '#0c0e24', 2));
    k.dot(286, 332, 40, '#0a0c20', 7); k.ring(286, 331, 36, '#5ad8ff', 1.6, 5.5); k.vignette(0.6);
  },
  before(k, s) {
    LEDS.forEach((l) => { const v = clamp(0.2 + s.band(l.b)); k.box(l.x - 4, l.y - 2, 9, 4, alpha(l.c, v), 1.2); if (v > 0.6) k.glow(l.x, l.y, 12, l.c, (v - 0.4) * 0.8); });
    // Кривая звука на пульте
    const p = []; for (let i = 0; i <= 40; i++) { const u = i / 40; p.push([274 + u * 238, 381 + Math.sin(u * 22 + s.t * 7) * (2 + s.flow(u * 19) * 22)]); } k.line(p, '#5affc8', 1.8); for (let x = 288; x < 516; x += 20) k.box(x, 352, 0.6, 58, '#6fb7ff22'); k.glow(393, 381, 130, '#5affc8', 0.1 + s.bass * 0.2, 40);
    // Голограмма с обложкой
    const a = 0.72 + s.kick * 0.28 - (wrap(s.clock, 6) < 0.1 ? 0.4 : 0), y = 238 + Math.sin(s.clock * 0.9) * 4;
    k.poly([[250, 330], [322, 330], [338, y + 48], [234, y + 48]], k.down(y + 40, 330, '#5ad8ff10', alpha('#5ad8ff', 0.36 + s.bass * 0.2))); k.glow(286, y, 96, '#5ad8ff', 0.28 + s.kick * 0.3);
    k.g.globalAlpha = a; k.cover(s, 238, y - 48, 96, 96, '#5ad8ff'); k.g.globalAlpha = 1; k.box(238, y - 48, 96, 96, '#2fb8ff2b'); for (let q = 0; q < 96; q += 3) k.box(238, y - 48 + q, 96, 1, '#0a2a4a55'); k.box(238, y - 48 + wrap(s.clock * 34, 96), 96, 2, '#d5f6ff88'); k.frame(236, y - 50, 100, 100, alpha('#8fe8ff', a), 1.2, 3);
    // Невесомость
    const float = (x, y0, i, draw) => k.at(x + Math.sin(s.clock * 0.3 + i * 2) * 16, y0 + Math.sin(s.clock * 0.44 + i) * 13, draw, s.clock * (0.16 + i * 0.05) * (i % 2 ? 1 : -1));
    float(584, 268, 1, () => k.stamp('tape', -21, -14, 42, 28, (b) => { b.box(1, 1, 40, 26, b.down(0, 28, '#ff8ab8', '#a32b6b'), 3); b.box(6, 5, 30, 8, '#fff1e6', 1); b.dot(14, 18, 4, '#1a0a1a'); b.dot(28, 18, 4, '#1a0a1a'); b.dot(14, 18, 1.6, '#fff'); b.dot(28, 18, 1.6, '#fff'); }));
    float(366, 78, 2, () => k.stamp('cup', -16, -18, 34, 36, (b) => { b.shape('M4 4h20l-2 26H6z', b.across(4, 26, '#f3f5ff', '#8f96c8')); b.shape('M24 9q8 1 6 9t-8 6', null, '#c4caf2', 2.5); b.box(7, 12, 14, 7, '#7b5cff', 1); }));
    for (let i = 0; i < 5; i++) float(376 + i * 15, 92 + i * 10, i + 3, () => { k.dot(0, 0, 2 + (i % 3), '#8a4a2a'); k.dot(-0.7, -0.7, 0.8, '#ffd9b0'); });
  },
};
