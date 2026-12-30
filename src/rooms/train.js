import { alpha, clamp, dice, wrap } from '../room-kit.js';

/* Поезд сквозь дождь: за окном лес, столбы и огни деревень, на столе чай в подстаканнике, над окном бегущая строка. */
const R = dice(77);
const PINES = Array.from({ length: 26 }, (_, i) => ({ x: i * 44 + R(-12, 12), h: R(46, 104), w: R(24, 40) }));
const HUTS = Array.from({ length: 9 }, (_, i) => ({ x: i * 170 + R(0, 90), y: R(196, 212), n: Math.floor(R(1, 4)) }));
const DROPS = Array.from({ length: 70 }, () => ({ x: R(196, 606), y: R(48, 262), r: R(0.8, 2.6), v: R(0, 1) < 0.25 ? R(6, 26) : 0, p: R(0, 9) }));
const WIN = 'M206 46h390q14 0 14 14v194q0 14-14 14H206q-14 0-14-14V60q0-14 14-14z';

export default {
  roam: 6, seat: { x: 500, y: 250, size: 204 }, guests: [[-228, -44, 0.5], [84, -92, 0.45], [-112, -8, 0.48], [-160, -98, 0.42]],
  sway: (s) => [Math.sin(s.t * 2.1) * 1.4 * s.run, Math.sin(s.t * 6.3) * 0.9 * s.run + s.kick * 1.6],
  back(k) { k.box(-20, -20, 840, 460, '#120e18'); k.box(190, 44, 422, 226, k.down(44, 240, '#0b1430', [0.5, '#1c2b52'], [0.85, '#3b4a72'], '#4d5878')); k.glow(330, 210, 260, '#8fa6d8', 0.25, 60); },
  behind(k, s) {
    const go = s.t * 230;
    k.clip(WIN, () => {
      for (let i = 0; i < 3; i++) k.glow(wrap(i * 260 - go * 0.02, 700) + 60, 78 + i * 24, 170, '#7b8fc4', 0.13, 26);
      const hills = [[190, 280]]; for (let x = 190; x <= 612; x += 14) hills.push([x, 200 + Math.sin((x + go * 0.05) * 0.013) * 14 + Math.sin((x + go * 0.05) * 0.031) * 7]); hills.push([612, 280]); k.poly(hills, '#16203f');
      for (const h of HUTS) { const x = wrap(h.x - go * 0.22, 1530) - 120; if (x > 160 && x < 640) for (let i = 0; i < h.n; i++) { k.glow(x + i * 17, h.y + 12, 16, '#ffbf69', 0.6); k.box(x + i * 17 - 2, h.y + 10, 4, 4, '#ffe0a6'); } }
      for (const p of PINES) { const x = wrap(p.x - go * 0.62, 1144) - 60; if (x > 160 && x < 650) k.stamp(`pine${Math.round(p.w)}`, x - p.w / 2, 262 - p.h, p.w, p.h, (b) => { for (let j = 0; j < 5; j++) { const y = (j / 5) * p.h, w = (0.25 + j * 0.19) * p.w; b.poly([[p.w / 2, y - 2], [p.w / 2 + w / 2, y + p.h * 0.26], [p.w / 2 - w / 2, y + p.h * 0.26]], '#0a1122'); } }); }
      k.box(190, 256, 422, 20, '#070b16');
      for (let i = 0; i < 2; i++) { const x = wrap(i * 520 - go * 2.3, 1040) - 130; k.line([[x, 40], [x, 280]], '#05070f', 7); k.line([[x - 24, 72], [x + 24, 72]], '#05070f', 4); }
      const sag = (y) => { const p = []; for (let x = 190; x <= 614; x += 16) { const u = wrap((x + go * 2.3) / 520 + 0.25, 1) - 0.5; p.push([x, y - 60 * u * u + 15]); } return p; }; k.line(sag(74), '#05070fcc', 1.4); k.line(sag(88), '#05070fcc', 1.2);
      // Встречный свет на сильный удар
      if (s.kick > 0.5) k.glow(400, 160, 330, '#bcd0ff', (s.kick - 0.5) * 0.4);
      // Дождь снаружи и капли на стекле
      const n = 46; for (let i = 0; i < n; i++) { const x = 190 + wrap(i * 73.7 - s.clock * 420, 470), y = 40 + wrap(i * 41.3 + s.clock * 380, 260), l = 16 + s.high * 14; k.line([[x, y], [x - l, y + l * 0.75]], alpha('#c6d6ff', 0.13 + s.high * 0.22), 1); }
      for (const d of DROPS) { const y = d.v ? 46 + wrap(d.y + s.clock * d.v, 222) : d.y, x = d.x - (d.v ? wrap(d.y + s.clock * d.v, 222) * 0.16 : 0); if (d.v) k.line([[x + 3.5, y - 20], [x, y]], '#cfe0ff2e', d.r); k.dot(x, y, d.r, '#d9e6ff66', d.r * 1.2); k.dot(x - d.r * 0.3, y - d.r * 0.3, d.r * 0.35, '#ffffffcc'); }
      // Отражение лампы в стекле
      k.glow(286, 112, 54, '#ffc477', 0.3); k.box(268, 108, 36, 4, '#ffe2b055', 2); k.poly([[230, 46], [330, 46], [214, 268], [192, 268], [192, 120]], '#dbe6ff0a');
    });
  },
  mid(k) {
    // Стенка вагона вокруг окна: рисуем рамкой, чтобы окно осталось окном
    k.g.save(); const hole = new Path2D(); hole.rect(-20, -20, 840, 460); hole.addPath(new Path2D(WIN)); k.g.clip(hole, 'evenodd');
    k.box(-20, -20, 840, 460, k.down(0, 330, '#4d3a35', [0.35, '#6e5145'], '#2f2220')); for (let x = 20; x < 800; x += 58) k.box(x, 0, 1.2, 330, '#00000033');
    k.glow(400, 20, 420, '#ffb060', 0.28, 130); k.g.restore();
    k.g.save(); k.g.lineJoin = 'round'; k.shape(WIN, null, '#2a1d1b', 13); k.shape(WIN, null, '#b08d72', 5); k.shape(WIN, null, '#ffe3bd66', 1.2); k.g.restore();
    k.box(196, 92, 410, 3.5, '#b08d72'); k.box(196, 92, 410, 1, '#ffe3bd77');
    k.box(300, 34, 4, 18, '#8e705a'); k.box(496, 34, 4, 18, '#8e705a'); k.box(262, 50, 276, 25, '#0c0a0d', 5); k.frame(262, 50, 276, 25, '#8e705a', 1.5, 5);
    // Полки и сиденья по бокам
    for (const f of [1, -1]) k.at(400, 0, () => { k.shape('M212 230q0-14 14-14h200v230H212z', k.across(212, 330, '#7c2f3c', [0.3, '#a8434f'], '#5a2130')); k.shape('M206 330q0-16 16-16h220v130H206z', k.down(314, 420, '#a8434f', '#4a1a28')); k.line([[222, 316], [430, 316]], '#ffb9a855', 1.6); k.box(228, 96, 200, 12, k.down(96, 108, '#9a7a62', '#4a3429'), 3); k.box(228, 60, 200, 37, k.down(60, 96, '#d9ccc4', '#8d7d78'), 9); }, 0, f, 1);
  },
  near(k, s) {
    // Бегущая строка
    k.clip((() => { const p = new Path2D(); p.rect(268, 52, 264, 21); return p; })(), () => { k.g.font = '700 13px Unbounded, sans-serif'; const name = `${s.title || 'Hollow Music'}   ·   Следующая станция: припев   ·   `, long = (s.memo.long = s.memo.name === name ? s.memo.long : k.g.measureText(name).width); s.memo.name = name; const x = 268 - wrap(s.clock * 30, long); for (let i = 0; i * long < 600; i++) k.text(name, x + i * long, 63, '700 13px Unbounded, sans-serif', alpha('#ff9d3c', 0.75 + s.kick * 0.25), { align: 'left' }); for (let i = 268; i < 532; i += 3) k.box(i, 52, 0.8, 21, '#0c0a0d88'); });
    k.glow(400, 63, 150, '#ff9d3c', 0.18, 26);
    // Шторки
    for (const [x, f] of [[198, 1], [604, -1]]) k.at(x, 48, () => { const w = Math.sin(s.t * 2.1) * 4 * s.run; k.shape(`M0 0h38q4 70 ${10 + w} 132l-${8 + w} 80H0z`, k.across(0, 40, '#efe1cf', [0.25, '#bfa891'], [0.45, '#f1e4d3'], [0.7, '#b59d88'], '#e9d9c6')); k.box(0, 126, 22 + w * 0.6, 5, '#a8434f'); }, 0, f, 1);
    k.glow(500, 330, 150, '#ffb77a', 0.2 + s.kick * 0.25, 40);
  },
  front(k) {
    // Столик
    k.dot(400, 352, 210, '#00000055', 10); k.poly([[232, 330], [600, 330], [636, 372], [196, 372]], k.down(330, 372, '#c79a72', '#7a5338')); k.poly([[196, 372], [636, 372], [634, 384], [198, 384]], k.down(372, 384, '#5b3b29', '#2c1b14')); k.line([[232, 331], [600, 331]], '#fff0d488', 1.4); k.poly([[384, 384], [440, 384], [430, 440], [394, 440]], '#2c1b14');
    k.poly([[210, 366], [250, 334], [360, 334], [356, 366]], '#f5ecdf'); k.line([[216, 362], [354, 362]], '#a8434f', 2);
    k.vignette(0.55, '#05030a');
  },
  before(k, s) {
    // Планшет с обложкой
    k.at(272, 352, () => { k.shape('M-34 0l-6 6h84l-8-6z', '#00000055'); k.box(-43, -86, 86, 88, '#0b0a10', 7); k.frame(-43, -86, 86, 88, '#ffffff2e', 1, 7); k.cover(s, -38, -81, 76, 78, '#ffb060'); k.poly([[-38, -81], [6, -81], [-38, -24]], '#ffffff12'); }, -0.04); k.glow(272, 310, 74, '#ffcf9a', 0.1 + s.kick * 0.16);
    // Чай
    const x = 372, y = 318, tilt = Math.sin(s.t * 6.3) * 1.2 * s.run + s.kick * 1.6;
    k.dot(x, y + 40, 22, '#00000055', 4); k.box(x - 14, y - 12, 28, 48, '#ffffff22', 3); k.poly([[x - 13, y - 2 + tilt], [x + 13, y - 2 - tilt], [x + 13, y + 34], [x - 13, y + 34]], k.down(y - 2, y + 34, '#e2752b', '#8a2f12')); k.dot(x, y - 2, 13, '#ffb46a', 2.5 + Math.abs(tilt) * 0.4);
    k.stamp('holder', x - 20, y + 4, 50, 38, (b) => { b.shape('M5 2h30l-2 30H7z', null, '#d9c08a', 2.4); b.box(4, 30, 32, 5, b.across(4, 36, '#8f7440', [0.4, '#fff0c0'], '#8f7440'), 2); for (let i = 0; i < 5; i++) b.ring(9 + i * 5.5, 17, 5, '#d9c08a', 1.2, 11); b.box(4, 1, 32, 3, '#f0dca8', 1); b.shape('M36 6q11 2 9 13t-12 9', null, '#d9c08a', 3); });
    k.line([[x + 5, y + 14], [x + 10, y - 26 + tilt]], '#e8e2d5', 1.8); for (let i = 0; i < 4; i++) { const p = wrap(s.clock * 0.28 + i * 0.25, 1); k.glow(x + Math.sin(p * 6 + i) * 7, y - 12 - p * 52, 9 + p * 13, '#fff4e4', (1 - p) * 0.2 * clamp(p * 5)); }
    k.glow(400, 340, 260, '#ffb060', 0.05 + s.bass * 0.06, 60);
  },
};
