import { alpha, clamp, dice, mix, wrap } from '../room-kit.js';

/* Редкая комната: пустой ночной концертный зал, лучи прожекторов ходят под музыку. Открывается наградой. */
const BEAMS = Array.from({ length: 9 }, (_, i) => ({ x: 90 + i * 77.5, c: ['#ff4fb4', '#8f5bff', '#39d5ff'][i % 3], b: i * 2 }));
const R = dice(3), DUST = Array.from({ length: 46 }, () => [R(0, 800), R(40, 330), R(0.5, 1.6), R(0, 6)]);
const STAGE = 300;

export default {
  act: { sing: true }, seat: { x: 400, y: 214, size: 204 }, guests: [[-132, 22, 0.62], [132, 22, 0.62], [-182, -62, 0.48], [182, -62, 0.48]],
  back(k) {
    k.box(-20, -20, 840, 460, k.down(0, 330, '#0b0618', '#1d0d33')); k.box(150, 40, 500, STAGE - 40, k.down(40, STAGE, '#150a2b', '#2a1147'));
    k.box(296, 52, 208, 128, '#05030c', 4); k.frame(294, 50, 212, 132, '#5d4a88', 2, 5);
    for (const f of [-1, 1]) k.at(400, 0, () => { for (let i = 0; i < 6; i++) { const x = 238 + i * 19; k.box(x, 0, 20, STAGE + 4, k.across(x, x + 20, '#4d0b2e', [0.4, '#b3204f'], '#3b0824')); } k.box(238, 0, 110, STAGE, k.down(0, STAGE, '#00000088', '#00000000')); k.box(148, 66, 40, 118, '#07040f', 4); for (let j = 0; j < 5; j++) k.box(151, 70 + j * 22.5, 34, 20, k.down(70 + j * 22.5, 90 + j * 22.5, '#352a4d', '#130c20'), 2); }, 0, f, 1);
    k.shape('M-20-20h840v62Q610 66 400 44 190 66-20 42z', k.down(0, 60, '#4a0a2c', '#a01c48')); for (let i = 0; i < 28; i++) k.shape(`M${i * 30} -20q6 34 0 72`, null, '#2a051a77', 4); k.shape('M-20 42Q190 66 400 44 610 66 820 42', null, '#ffc46b', 2.4);
    k.poly([[120, STAGE - 14], [680, STAGE - 14], [760, STAGE + 22], [40, STAGE + 22]], k.down(STAGE - 14, STAGE + 22, '#3a1c52', '#7a3c86')); k.box(40, STAGE + 22, 720, 24, k.down(STAGE + 22, STAGE + 46, '#1c0c2c', '#0a0512')); for (let i = 0; i < 12; i++) k.line([[150 + i * 46, STAGE - 14], [94 + i * 56, STAGE + 22]], '#00000033', 1);
  },
  behind(k, s) {
    k.cover(s, 344, 60, 112, 112, '#c08bff'); k.levels(s, 300, 178, 40, 112, 6, alpha('#ff4fb4', 0.75)); k.levels(s, 462, 178, 40, 112, 6, alpha('#39d5ff', 0.75)); for (let y = 54; y < 180; y += 3) k.box(296, y, 208, 0.8, '#00000040'); k.glow(400, 116, 190, '#a06bff', 0.22 + s.kick * 0.4);
    k.box(140, 46, 520, 7, '#0a0614'); BEAMS.forEach((b, i) => {
      const v = clamp(0.12 + s.band(b.b) * 0.75), a = Math.sin(s.t * 0.9 + i * 0.8) * 0.36 + (i - 4) * -0.045;
      k.at(b.x, 50, () => { k.g.globalCompositeOperation = 'lighter'; k.poly([[-3, 0], [3, 0], [44, 290], [-44, 290]], k.down(0, 290, alpha(b.c, v * 0.7), alpha(b.c, 0))); k.g.globalCompositeOperation = 'source-over'; k.box(-6, -7, 12, 11, '#1a1128', 3); }, a); k.glow(b.x, 53, 20, b.c, v);
    });
    for (const f of [-1, 1]) for (let j = 0; j < 5; j++) { const x = 400 + f * 168, y = 80 + j * 22.5; k.ring(x, y, 6.5 + s.kick * 1.8, alpha('#d9c4ff', 0.25 + s.kick * 0.6), 1.6); k.dot(x, y, 2.6, '#8a72b8'); }
    for (const [x, y, r, p] of DUST) k.dot(wrap(x + s.clock * 4 + Math.sin(s.clock * 0.5 + p) * 12, 800), y + Math.sin(s.clock * 0.4 + p) * 10, r, alpha('#ffe6ff', 0.25 + s.high * 0.4));
    k.glow(400, STAGE, 170, '#ffd9ff', 0.4 + s.kick * 0.35, 22);
  },
  front(k) {
    // Микрофон
    k.box(398.5, 262, 3, 46, '#cbbfe0'); k.dot(400, 309, 17, '#cbbfe0', 3.5); k.box(395, 244, 10, 18, '#2a2138', 3); k.dot(400, 241, 8, k.grad(392, 233, 408, 250, '#f4eefb', '#6a5a88'));
    // Ряды пустых кресел
    for (let j = 0; j < 4; j++) { const y = 344 + j * 21, w = 34 + j * 8, n = Math.ceil(860 / w); for (let i = 0; i < n; i++) { const x = 400 + (i - n / 2) * w + (j % 2) * w * 0.5; k.shape(`M${x + 2} ${y + 40}V${y + 9}q0-9 9-9h${w - 22}q9 0 9 9v31z`, k.down(y, y + 32, ['#5e1238', '#4a0e2f', '#360a24', '#220618'][j], '#0a0208')); k.shape(`M${x + 3} ${y + 9}q0-8 8-8h${w - 22}q8 0 8 8`, null, alpha('#ff9ad0', 0.4 - j * 0.07), 1); } }
    k.vignette(0.55);
  },
  before(k, s) { k.glow(400, 330, 420, '#c06bff', 0.1 + s.bass * 0.22, 40); k.glow(400, 241, mix(20, 34, s.kick), '#ffe6ff', 0.3); },
};
