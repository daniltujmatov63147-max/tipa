/* Как дьяволёнок двигается. Здесь только счёт: из времени, музыки и занятия получаются углы всех частей.
   Плечо, локоть и кулак: 0 как на рисунке, вверх и внутрь положительные. Градусы, остальное от 0 до 1. */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
// Плавно начался, подержался, плавно кончился.
export const hump = (t, a, b, soft = 0.25) => smooth((t - a) / soft) * smooth((b - t) / soft);

export const REST = { x: 0, y: 0, lean: 0, head: 0, nod: 0, look: 0, jaw: 0, lid: 1, brow: 0, upL: 0, foL: 0, fiL: 0, upR: 0, foR: 0, fiR: 0, shrug: 0, bolt: 0.25, sway: 1 };

/* Чем он занят сам по себе: раз в несколько секунд одно из этих дел. Каждое длится n секунд, t идёт от 0 до n. */
export const TRICKS = {
  look: [3.8, (p, t) => { const a = hump(t, 0, 1.9, 0.7), b = hump(t, 1.7, 3.8, 0.7); p.look += b - a; p.head += (b - a) * 9; }],
  // Локоть ведёт, кисть и когти чуть отстают: так взмах мягкий, а не как у робота.
  wave: [4, (p, t) => { const a = hump(t, 0, 3.8, 0.9), b = hump(t, 0.15, 4, 0.9), w = t * 5.6; p.upR += a * (24 + Math.sin(w) * 3); p.foR += b * (127 + Math.sin(w - 0.5) * 15); p.fiR += b * Math.sin(w - 1.3) * 12; p.head -= a * 6; p.lean -= a * 1.5; p.jaw += a * 0.4; }],
  roar: [3.4, (p, t) => { const w = hump(t, 0, 0.9, 0.45), a = hump(t, 0.5, 3.3, 0.75), b = hump(t, 0.6, 3.4, 0.8), q = Math.sin(t * 5); p.y += w * 14 - a * 12; p.upL += a * 20 - w * 8; p.upR += a * 20 - w * 8; p.foL += b * (136 + q * 4); p.foR += b * (136 - q * 4); p.fiL -= b * 14; p.fiR -= b * 14; p.jaw += a * 0.95; p.nod -= a * 8; p.bolt += a; p.shrug += a; }],
  claws: [3.6, (p, t) => { const a = hump(t, 0, 3.4, 0.8), b = hump(t, 0.15, 3.6, 0.8); p.upL += a * 14; p.foL += b * 70; p.fiL += b * Math.sin(t * 5) * 18; p.look -= a * 0.8; p.head -= a * 7; }],
};
// Плечо и локоть левой лапы, при которых кулак приходит в точку hand (в координатах рисунка).
const deg = 180 / Math.PI, SHOULDER = [340, 418], UPPER = [-86, 138], FORE = [53, 349];
export const GRIP = [250, 805]; // где середина ручки: src/style.css ставит дьяволёнка под неё
export function reach([x, y] = GRIP, shrug = 0) {
  const a = Math.hypot(...UPPER), b = Math.hypot(...FORE), dx = x - SHOULDER[0], dy = y - SHOULDER[1] + shrug * 14, d = clamp(Math.hypot(dx, dy), b - a + 5, a + b - 2);
  const up = Math.atan2(dy, dx) + Math.acos((a * a + d * d - b * b) / (2 * a * d)), px = Math.cos(up) * a, py = Math.sin(up) * a, way = Math.atan2(dy, dx);
  const fore = Math.atan2(Math.sin(way) * d - py, Math.cos(way) * d - px), turn = (v) => ((((v * deg) % 360) + 540) % 360) - 180;
  const upL = turn(up - Math.atan2(UPPER[1], UPPER[0]));
  return { upL: upL + 7, foL: turn(fore - Math.atan2(FORE[1], FORE[0])) - upL - 2 };
}
const ORDER = ['look', 'wave', 'claws', 'look', 'roar'];
const GAP = 8.5;

/* s: { time, beat (растёт от музыки), kick, bass, mid, run (0 стоит, 1 играет), seed } */
export function pose(s, act, t = 0) {
  const p = { ...REST }, { time, beat = 0, kick = 0, bass = 0, mid = 0, run = 0, seed = 0 } = s;
  const breath = Math.sin(time * 1.7 + seed), swing = Math.sin(beat * 2.2 + seed), slow = Math.sin(time * 0.9 + seed * 2);
  p.y = breath * 4 - kick * 9;
  p.lean = swing * 2.6 * run + slow * 0.8;
  p.head = -swing * 5 * run + slow * 1.6;
  p.nod = kick * 9 + breath * 1.5;
  p.look = Math.sin(time * 0.37 + seed) * 0.5;
  p.shrug = kick * 0.7 + breath * 0.12;
  p.upL = breath * 2 + swing * 6 * run + kick * 7; p.upR = breath * 2 - swing * 6 * run + kick * 7;
  p.foL = Math.sin(time * 1.7 + seed - 0.7) * 3 + kick * 6; p.foR = Math.sin(time * 1.7 + seed - 1) * 3 + kick * 6;
  p.fiL = Math.sin(time * 1.3 + seed) * 5 + kick * 10; p.fiR = Math.sin(time * 1.3 + seed + 1.4) * 5 + kick * 10;
  p.jaw = mid * 0.3 * run + kick * 0.18;
  p.bolt = 0.22 + kick * 0.8;
  const blink = (time * 1 + seed * 3) % 4.3;
  p.lid = 1 - hump(blink, 0, 0.2, 0.09);

  if (act?.hold) {
    // Сцена с носителем: рука тянется к коробке, обе лапы держат, потом нажимает «пуск» и радуется.
    const grab = hump(t, 0.4, 1.25, 0.3), hold = smooth((t - 1.0) / 0.35) * smooth((2.45 - t) / 0.2), press = hump(t, 2.42, 2.85, 0.16), joy = smooth((t - 2.7) / 0.6);
    const free = 1 - Math.max(grab, hold, press);
    for (const k of ['upL', 'foL', 'fiL', 'upR', 'foR', 'fiR']) p[k] *= free;
    p.upL += grab * 24 + hold * 4 + press * 14; p.foL += grab * 26 + hold * 8 - press * 12; p.fiL += grab * (smooth((t - 0.6) / 0.3) * 32 - 16) + hold * 14;
    p.upR += grab * 8 + hold * 4; p.foR += hold * 8; p.fiR += hold * 14;
    p.look = grab * -0.9; p.nod += hold * 8 + press * 10; p.head -= grab * 8;
    p.upL += joy * (16 + Math.sin(t * 8) * 7); p.upR += joy * (16 - Math.sin(t * 8) * 7); p.foL += joy * (140 + Math.sin(t * 8 - 0.7) * 12); p.foR += joy * (140 - Math.sin(t * 8 - 0.7) * 12); p.fiL -= joy * 12; p.fiR -= joy * 12;
    p.jaw += joy * 0.9 + press * 0.3; p.bolt += joy; p.y -= joy * Math.sin(t * 6) ** 2 * 14;
    return p;
  }
  if (act?.crank) {
    // Стоит на месте, а левая лапа ведёт ручку граммофона. Смотрит на трубу и кивает в такт.
    Object.assign(p, { lean: 0, x: 0, y: 0, fiL: 10, look: -0.55 + p.look * 0.3, head: p.head * 0.5 - 3, shrug: breath * 0.12 });
    Object.assign(p, reach(act.hand, p.shrug));
  }
  if (act?.type) { // стучит когтями по клавишам
    const k = 0.35 + run * 0.65, a = Math.sin(time * 7 + seed), b = Math.sin(time * 7 + seed + 2.4);
    p.upL += k * (0.5 + 0.5 * a) ** 2 * 10; p.upR += k * (0.5 + 0.5 * b) ** 2 * 10; p.fiL += k * a * 12; p.fiR += k * b * 12; p.nod += 4; p.look -= 0.35;
  }
  if (act?.drive) { const turn = Math.sin(time * 0.8 + seed); p.upR += 13 + turn * 6; p.foR += 20 + turn * 5; p.fiR += 12; p.lean += turn * 1.5; p.look += 0.6; }
  if (act?.sing) { p.jaw += (0.25 + mid * 0.7) * run; p.upR += 9 * run; p.foR += 14 * run; p.upL += (swing * 0.5 + 0.5) * 10 * run; p.foL += (swing * 0.5 + 0.5) * 120 * run; p.head += swing * 4 * run; }
  if (act?.float) { p.upL += 16 + Math.sin(time * 0.7) * 13; p.upR += 16 + Math.sin(time * 0.6 + 2) * 13; p.foL += Math.sin(time * 0.8) * 10; p.foR += Math.sin(time * 0.75 + 1) * 10; p.sway = 1.6; }
  if (!act?.crank && !act?.calm) {
    const at = time + seed * 5, n = Math.floor(at / GAP), [long, f] = TRICKS[ORDER[(n + Math.floor(seed)) % ORDER.length]], from = GAP - long;
    if (at % GAP > from) f(p, (at % GAP) - from);
  }
  p.jaw = clamp(p.jaw); p.look = clamp(p.look, -1, 1); p.bolt = clamp(p.bolt); p.lid = clamp(p.lid);
  return p;
}
