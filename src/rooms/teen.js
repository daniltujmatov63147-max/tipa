import { alpha, clamp, dice, TAU } from '../room-kit.js';

/* Комната подростка из 2007: плакаты, гирлянда, телевизор с волнами из старого проигрывателя, лавовая лампа. */
const BULBS = Array.from({ length: 27 }, (_, i) => { const x = 20 + i * 29.5, a = (i % 9) / 8; return [x, 30 + Math.sin(a * Math.PI) * 24, ['#ff5fa2', '#ffd166', '#6ee7ff', '#b28bff', '#8dff9e'][i % 5]]; });

export default {
  roam: 13, seat: { x: 474, y: 262, size: 208 }, guests: [[108, -20, 0.55], [-96, 52, 0.5], [-206, 44, 0.48], [104, -108, 0.44]],
  back(k) {
    k.box(-20, -20, 840, 460, k.down(0, 330, '#3a1236', [0.5, '#561a4a'], '#2f1030'));
    for (let x = 0; x < 800; x += 40) k.box(x, 0, 20, 330, '#ff7ac00d');
    k.glow(300, 150, 330, '#ff4f9a', 0.16); k.glow(610, 120, 260, '#7b4dff', 0.22);
    const poster = (x, y, w, h, turn, draw) => k.at(x + w / 2, y + h / 2, () => { k.box(-w / 2 + 2, -h / 2 + 4, w, h, '#00000055'); k.clip((() => { const p = new Path2D(); p.rect(-w / 2, -h / 2, w, h); return p; })(), () => draw(w, h)); for (const [a, b] of [[-1, -1], [1, -1]]) k.at((a * w) / 2, (b * h) / 2, () => k.box(-9, -4, 18, 8, '#fff3c966'), a * 0.7); }, turn);
    poster(424, 50, 72, 100, 0.04, (w, h) => { k.box(-w / 2, -h / 2, w, h, k.down(-h / 2, h / 2, '#14080f', '#431026')); const star = (r) => Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * TAU - TAU / 4, q = i % 2 ? r * 0.42 : r; return [Math.cos(a) * q, Math.sin(a) * q - 8]; }); k.poly(star(30), '#ff3d86'); k.poly(star(17), '#14080f'); k.text('ЭМО', 0, 37, '800 17px Unbounded, sans-serif', '#ffffff'); });
    poster(516, 40, 88, 62, -0.03, (w, h) => { for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) k.box(-w / 2 + i * 8, -h / 2 + j * 8, 8, 8, (i + j) % 2 ? '#0e0a12' : '#efe6f2'); k.box(-w / 2, -9, w, 20, '#ff3d86'); k.text('ROCK 2007', 0, 1.5, '800 12px Unbounded, sans-serif', '#fff', { max: w - 10 }); });
    poster(92, 62, 76, 104, -0.05, (w, h) => { k.box(-w / 2, -h / 2, w, h, k.down(-h / 2, h / 2, '#0c1e3a', '#1ba0b8')); k.dot(0, -8, 24, '#ffd166'); for (let i = 0; i < 5; i++) k.box(-26, -2 + i * 5.5, 52, 1 + i * 0.7, '#0f4c66'); k.text('ЛЕТО', 0, 37, '800 15px Unbounded, sans-serif', '#fff'); });
    poster(520, 116, 58, 70, 0.05, (w, h) => { k.box(-w / 2, -h / 2, w, h, '#e9dfef'); k.shape('M-9 16a8 6 0 1 0 5 6V-13l18-5v26a8 6 0 1 0 5 6V-30L-9-22z', '#2b1230'); });
    // Окно с жалюзи слева
    k.box(-10, 40, 110, 170, '#1a0b20', 3); k.box(-4, 46, 98, 158, k.down(46, 204, '#0d1440', '#3a2468')); for (let y = 50; y < 204; y += 9) k.box(-4, y, 98, 4.5, '#7a4a7ccc');
    k.box(-20, 326, 840, 110, k.down(326, 420, '#2a1420', '#130910')); k.box(-20, 322, 840, 6, '#1a0a18'); for (let i = 0; i < 9; i++) k.line([[i * 100 + (i - 4) * 4, 328], [i * 100 + (i - 4) * 34, 420]], '#00000055', 1.2);
    // Гитара
    k.at(655, 325, () => { k.box(-4, -199, 8, 130, k.across(-4, 4, '#7a4a2c', '#40231a')); for (let i = 0; i < 9; i++) k.box(-4, -184 + i * 12, 8, 1, '#e8c89a88'); k.shape('M-4-196l-3-24q7-7 15-3l-3 27z', '#1c0f16'); k.shape('M-6-82C-30-92-40-70-30-52-24-40-46-30-40-8-34 8 34 8 40-10 45-32 22-40 29-54 38-76 24-90 7-80z', k.grad(-40, -90, 40, 10, '#ff3b57', '#7d0f35')); k.shape('M-16-60q18-10 32 4l-2 40-28 2z', '#f7e9ee'); k.box(-9, -54, 18, 5, '#222'); k.box(-9, -38, 18, 5, '#222'); k.line([[0, -190], [0, -22]], '#ffffff66', 0.8); }, 0.1);
    // Тумба
    k.box(196, 268, 176, 78, k.down(268, 346, '#5b2f4d', '#321a30'), 3); k.box(190, 262, 188, 9, k.down(262, 271, '#8a4c70', '#4d2a45'), 3);
    for (const x of [204, 288]) { k.box(x, 278, 76, 26, '#3f2039', 2); k.box(x, 309, 76, 30, '#3f2039', 2); k.dot(x + 38, 291, 3, '#e6b9d2'); k.dot(x + 38, 323, 3, '#e6b9d2'); }
    // Диски стопкой
    for (let i = 0; i < 7; i++) k.box(340 + (i % 3), 257 - i * 4.5, 28, 4, ['#6ee7ff', '#ff5fa2', '#f4eef8', '#ffd166', '#b28bff', '#2d2233', '#8dff9e'][i], 0.6);
  },
  behind(k, s) {
    k.line(BULBS.map(([x, y]) => [x, y - 5]), '#1c0a1c', 1.6);
    BULBS.forEach(([x, y, c], i) => { const v = clamp(0.25 + s.band((i * 3) % 20) * 0.9); k.glow(x, y, 26, c, v * 0.75); k.dot(x, y, 3.4, c, 4.6); k.dot(x, y, 1.6, alpha('#ffffff', v)); });
    // Главный плакат: обложка песни
    k.at(326, 118, () => { k.box(-56, -52, 114, 114, '#00000059'); k.cover(s, -57, -57, 114, 114, '#ff5fa2'); k.poly([[-57, -57], [10, -57], [-57, 30]], '#ffffff10'); for (const x of [-57, 57]) k.at(x, -57, () => k.box(-11, -4.5, 22, 9, '#fff3c977'), x < 0 ? -0.7 : 0.7); }, -0.025);
    // Телевизор
    k.glow(268, 214, 130, '#7b6bff', 0.35 + s.kick * 0.35);
    k.box(212, 170, 118, 94, k.down(170, 264, '#4a4552', '#1f1b28'), 9); k.box(219, 177, 92, 78, '#08060f', 10);
    k.clip((() => { const p = new Path2D(); p.roundRect(221, 179, 88, 74, 9); return p; })(), () => {
      k.box(221, 179, 88, 74, k.down(179, 253, '#150a3c', '#3b0f52'));
      for (let j = 0; j < 3; j++) { const p = []; for (let i = 0; i <= 30; i++) { const u = i / 30, v = s.flow(u * 19); p.push([221 + u * 88, 216 + Math.sin(u * 9 + s.t * 3 + j * 1.3) * (5 + v * 24) * Math.sin(u * Math.PI)]); } k.line(p, ['#6ee7ff', '#ff5fa2', '#8dff9e'][j], 1.8); }
      for (let i = 0; i < 5; i++) { const a = s.t * 0.9 + i * 1.257, r = 12 + s.bass * 22; k.glow(265 + Math.cos(a) * r, 216 + Math.sin(a) * r * 0.7, 9, '#ffd166', 0.7); }
      for (let y = 179; y < 253; y += 3) k.box(221, y, 88, 1, '#00000040');
    });
    k.poly([[224, 182], [262, 182], [230, 226]], '#ffffff12'); for (const y of [190, 204]) k.dot(320, y, 3.4, '#938da0'); k.dot(320, 246, 1.8, '#ff4d5e');
    // Лавовая лампа
    k.glow(192, 210, 74, '#ff5a3c', 0.5 + s.bass * 0.3); k.shape('M178 262l4-14h20l4 14z', '#b9b0c4'); k.shape('M183 249l-5-34 7-44h14l7 44-5 34z', k.down(170, 250, '#ff9d2e99', '#ff3d6fcc'));
    k.clip('M183 249l-5-34 7-44h14l7 44-5 34z', () => { for (let i = 0; i < 5; i++) { const y = 212 + Math.sin(s.clock * (0.35 + i * 0.09) + i * 2) * (28 + s.bass * 7); k.dot(192 + Math.sin(s.clock * 0.5 + i) * 5, y, 4.5 + (i % 3) * 1.8, '#ffe08a', 6 + (i % 2) * 3); } }); k.shape('M185 171l2-9h10l2 9z', '#b9b0c4');
    // Колонка
    k.box(572, 196, 58, 134, k.across(572, 630, '#2c2230', '#120c16'), 5); k.frame(572, 196, 58, 134, '#ffffff1c', 1, 5);
    const cone = (y, r, v) => { k.dot(601, y, r + 3, '#4b3f52'); k.dot(601, y, r, '#0c080f'); k.at(601, y, () => { k.dot(0, 0, r * 0.88, k.grad(-r, -r, r, r, '#3c3143', '#17101b')); k.dot(0, 0, r * 0.36, '#ff5fa2'); }, 0, 1 + v * 0.12); };
    cone(224, 13, s.high); cone(278, 24, s.kick); k.glow(601, 278, 56, '#ff5fa2', s.kick * 0.35);
  },
  front(k) {
    // Кровать с клетчатым пледом
    k.shape('M396 338q12-18 60-20h360v130H380z', k.down(316, 420, '#ff4f93', '#5e1745'));
    k.clip('M396 338q12-18 60-20h360v130H380z', () => { for (let i = 0; i < 16; i++) { k.poly([[400 + i * 32, 310], [416 + i * 32, 310], [404 + i * 34, 430], [386 + i * 34, 430]], '#1a071866'); } for (let y = 330; y < 420; y += 26) k.box(380, y, 440, 12, '#1a071866'); k.box(380, 316, 440, 5, '#ffb3d666'); });
    // Раскладушка на пледе
    k.at(572, 352, () => { k.box(-13, -17, 26, 20, '#1b1622', 3); k.box(-10, -14, 20, 14, '#6ee7ff', 1.5); k.box(-14, 4, 28, 18, '#2c2536', 3); for (let i = 0; i < 9; i++) k.box(-10 + (i % 3) * 7.5, 7 + Math.floor(i / 3) * 4.5, 5, 2.6, '#bcaed0', 0.7); }, 0.16);
    k.vignette(0.55);
  },
  before(k, s) { k.glow(572, 345, 36, '#6ee7ff', 0.3 + s.high * 0.5); k.glow(440, 420, 240, '#ff4f93', 0.12 + s.kick * 0.2, 80); },
};
