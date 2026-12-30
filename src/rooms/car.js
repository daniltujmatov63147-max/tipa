import { alpha, clamp, dice, mix, TAU, wrap } from '../room-kit.js';

/* Ночная трасса: кабриолет едет вправо, мимо идут фонари, город и щиты с обложкой. */
const R = dice(88);
const SKY = Array.from({ length: 90 }, () => [R(0, 800), R(0, 190), R(0.4, 1.3), R(0, 6)]);
const TOWN = Array.from({ length: 46 }, (_, i) => ({ x: i * 26, w: R(16, 27), h: R(24, 96), lit: Array.from({ length: 7 }, () => [R(2, 13), R(5, 80)]) }));
const ROAD = 322, FLOOR = 372, WHEELS = [[296, 361], [540, 361]];
const bounce = (s) => Math.sin(s.t * 9) * 0.7 * s.run - s.kick * 3;

export default {
  act: { drive: true }, seat: { x: 424, y: 236, size: 178 }, guests: [[-92, 2, 0.66], [86, 4, 0.55], [-152, -46, 0.45], [134, -50, 0.42]],
  sway: (s) => [0, bounce(s)], lift: bounce,
  back(k) {
    k.box(-20, -20, 840, 360, k.down(0, 290, '#0a0524', [0.42, '#2c0d50'], [0.72, '#8c1f6c'], [0.9, '#ff5e6c'], '#ffb45e'));
    k.glow(560, 262, 210, '#ff9a5e', 0.6); k.dot(560, 236, 54, k.down(182, 290, '#ffe38a', '#ff4f86')); { const sun = new Path2D(); sun.arc(560, 236, 54, 0, TAU); k.clip(sun, () => { for (let i = 0; i < 6; i++) k.box(500, 226 + i * 10, 120, 1.2 + i * 0.9, '#c02f70'); }); }
  },
  behind(k, s) {
    const go = s.t * 300;
    for (const [x, y, r, p] of SKY) k.dot(x, y, r, alpha('#ffffff', 0.25 + 0.6 * Math.abs(Math.sin(s.clock * 0.7 + p))));
    for (const b of TOWN) { const x = wrap(b.x - go * 0.03, 1196) - 60; if (x > 830) continue; k.box(x, 290 - b.h, b.w + 1, b.h + 6, '#2b0d48'); for (const [a, y] of b.lit) if (y < b.h - 4) k.box(x + a, 290 - b.h + y, 2, 2.6, '#ffd08acc'); }
    const hills = [[-20, 330]]; for (let x = -20; x <= 820; x += 16) hills.push([x, 284 + Math.sin((x + go * 0.12) * 0.012) * 10 + Math.sin((x + go * 0.12) * 0.027) * 5]); hills.push([820, 330]); k.poly(hills, '#1a0833');
    // Щит с обложкой проезжает мимо
    for (let i = 0; i < 2; i++) { const x = wrap(i * 620 + 560 - go * 0.24, 1240) - 200; if (x > 820) continue; k.box(x + 20, 190, 6, 130, '#0d0418'); k.box(x + 98, 190, 6, 130, '#0d0418'); k.box(x, 66, 126, 134, '#0d0418', 4); k.cover(s, x + 5, 71, 116, 116, '#ff5e9c'); k.frame(x, 66, 126, 134, alpha('#ffd0e4', 0.35 + s.kick * 0.5), 1.6, 4); k.glow(x + 63, 130, 130, '#ff8ab0', 0.12 + s.kick * 0.15); for (const a of [24, 63, 102]) k.glow(x + a, 196, 16, '#fff0c0', 0.8); }
    // Отбойник
    k.box(-20, 308, 840, 7, k.down(308, 315, '#9a7fc4', '#3d2660')); for (let x = -wrap(go, 62); x < 820; x += 62) k.box(x, 304, 5, 24, '#4a3070');
    k.box(-20, ROAD, 840, 120, k.down(ROAD, 420, '#241338', [0.4, '#170a27'], '#0b0514')); k.box(-20, ROAD, 840, 2, '#e9c9ff66');
    for (let x = -wrap(go * 1.25, 150); x < 820; x += 150) k.poly([[x + 8, 392], [x + 88, 392], [x + 84, 399], [x, 399]], '#fff1d0cc');
    // Фонари
    for (let i = 0; i < 3; i++) { const x = wrap(i * 420 - go, 1260) - 200; if (x > 900) continue; k.box(x, 84, 5, 240, '#150722'); k.shape(`M${x + 2} 88q4-22 44-20`, null, '#150722', 4.5); k.box(x + 34, 64, 26, 6, '#2a1240', 3); k.glow(x + 47, 72, 54, '#ffcf7a', 0.95); k.poly([[x + 38, 72], [x + 58, 72], [x + 150, 400], [x - 52, 400]], k.down(72, 400, '#ffcf7a40', '#ffcf7a00')); k.glow(x + 47, 390, 120, '#ffcf7a', 0.3, 20); }
    k.glow(420, 392, 260, '#ff3fb0', 0.3 + s.bass * 0.55, 30);
    const hit = s.kick * 0.25; k.poly([[628, 326], [830, 268], [830, 420], [628, 346]], k.across(628, 830, alpha('#fff3c0', 0.34 + hit), '#fff3c000'));
    // Ветер
    for (let i = 0; i < 8; i++) { const x = 820 - wrap(i * 143 + go * (1.6 + (i % 3) * 0.3), 1100), y = 150 + ((i * 47) % 150); k.line([[x, y], [x + 46, y]], alpha('#ffe0f4', 0.16 * s.run), 1.2); }
  },
  near(k, s) {
    // Спинки сидений и дальний борт
    const y = bounce(s); k.at(0, y, () => { k.shape('M330 300v-56q2-14 16-14h12q12 2 12 16v54z', k.across(330, 372, '#6e1238', '#34081f')); k.box(330, 284, 210, 30, '#1b0612'); });
  },
  front(k) {
    // Кузов
    k.shape('M206 330q-6-34 20-42 44-10 108-12h180q12 1 20 6l22 10q52 4 72 22 12 10 8 32l-8 8H214q-8-6-8-24z', k.down(276, 354, '#ff5a9e', [0.28, '#e02a7c'], [0.62, '#8e1160'], '#3a0a35'));
    k.shape('M210 312q90-12 210-11t212 14', null, '#ffc2dc', 1.6); k.shape('M222 290q50-10 112-11h180', null, '#ffe4f0aa', 2);
    k.shape('M206 336h428', null, '#ffd0e466', 1.4);
    // Дверь, ручка, молдинг
    k.shape('M372 279l-6 60h138l12-56', null, '#4a0c3a', 1.6); k.box(382, 298, 22, 4, '#ffe4f0', 2);
    // Лобовое стекло и руль
    k.shape('M508 282l-22-58q-1-5 4-5l6 1q5 1 8 6l30 56z', k.grad(484, 220, 534, 282, '#d5efff66', '#8fb8ff22'), '#ffd9ec', 2.2);
    k.ring(478, 262, 13, '#1a0714', 3.5, 17); k.line([[478, 262], [500, 284]], '#1a0714', 4);
    // Арки, пороги, фары
    for (const [x, y] of WHEELS) { k.dot(x, y - 2, 37, '#0d0310'); k.ring(x, y - 2, 37, '#ff8abf', 1.4); } k.box(334, 350, 168, 6, '#14040f', 3);
    k.shape('M616 312q18 4 20 20l-14 1q-8-8-6-21z', '#fffbe0'); k.shape('M207 304l13-2v20h-14z', '#ff2f3f'); k.box(622, 346, 18, 7, '#b9a8c9', 3); k.box(198, 346, 18, 7, '#b9a8c9', 3);
  },
  before(k, s) {
    const y = bounce(s), a = s.t * 11;
    for (const [x, wy] of WHEELS) { k.dot(x, wy, 30, '#08030a'); k.ring(x, wy, 25, '#2c2030', 3); k.at(x, wy, () => { k.dot(0, 0, 19, k.grad(-19, -19, 19, 19, '#f4eefb', '#7a6a94')); for (let i = 0; i < 5; i++) k.at(0, 0, () => k.poly([[-3.5, -5], [3.5, -5], [6, -17], [-6, -17]], '#1c1024'), (i / 5) * TAU); k.dot(0, 0, 4.5, '#ff5a9e'); }, a); }
    k.glow(630, 322 + y, 66, '#fff3c0', 0.75 + s.kick * 0.25); k.glow(208, 313 + y, 40, '#ff2f3f', 0.6 + s.kick * 0.4);
    // Блик фонаря пробегает по кузову
    const go = s.t * 300; for (let i = 0; i < 3; i++) { const x = wrap(i * 420 - go, 1260) - 153; if (x > 200 && x < 640) k.glow(x, 296 + y, 74, '#ffe0a0', 0.55, 15); }
    k.glow(420, FLOOR + 12, mix(180, 230, clamp(s.kick)), '#ff3fb0', 0.35 + s.bass * 0.5, 20);
    k.stamp('edge', 0, 0, 800, 420, (b) => b.vignette(0.5));
  },
};
