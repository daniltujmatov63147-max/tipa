import { INK, PARTS } from './imp-art.js';
import { REST } from './imp-pose.js';

/* Рисует дьяволёнка на холсте в единицах картинки 640×640. Части один раз раскрашиваются в нужном размере,
   дальше каждый кадр они только поворачиваются, поэтому телефону это почти ничего не стоит. */
const K = 0.475, CENTER = [630, 610], HEAD = 1.55, NECK = [733, 440], FACE = [733, 330];
const RAD = Math.PI / 180, PAD = 14, STRIPS = 16;

const numbers = (d) => d.match(/-?\d+(?:\.\d+)?/g).map(Number);
function bounds(d) {
  const n = numbers(d), x = n.filter((_, i) => i % 2 === 0), y = n.filter((_, i) => i % 2);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
}
const ink = (c) => INK[c] || c;
const sheets = new Map();
function paint({ faces }, k) {
  const box = faces.map(([d]) => bounds(d)).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  const x = box[0] - PAD, y = box[1] - PAD, w = box[2] - box[0] + PAD * 2, h = box[3] - box[1] + PAD * 2, c = document.createElement('canvas');
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
  const g = c.getContext('2d');
  g.scale(k, k); g.translate(-x, -y); g.lineJoin = 'round';
  for (const [d, from, to, rim] of faces) {
    const p = new Path2D(d), [x0, y0, x1, y1] = bounds(d), f = g.createLinearGradient(x0 + (x1 - x0) * 0.2, y0, x1 - (x1 - x0) * 0.2, y1);
    f.addColorStop(0, ink(from)); f.addColorStop(1, ink(to));
    // Светлый контур отделяет его от тёмной комнаты.
    if (rim) { g.strokeStyle = INK.main; g.lineWidth = 9; g.stroke(p); g.strokeStyle = INK.pale; g.lineWidth = 3.5; g.stroke(p); }
    g.fillStyle = f; g.fill(p);
    if (!rim) { g.strokeStyle = INK.pale; g.globalAlpha = 0.28; g.lineWidth = 1.6; g.stroke(p); g.globalAlpha = 1; }
  }
  return { c, x, y, w, h };
}
function sheet(k) {
  // Размеров немного: комната, миниатюра, маленький призрак. Лишние забываем.
  const key = k <= 0.2 ? 0.2 : Math.min(1.6, Math.ceil(k * 5) / 5);
  if (!sheets.has(key)) {
    if (sheets.size > 3) sheets.delete(sheets.keys().next().value);
    sheets.set(key, Object.fromEntries(Object.entries(PARTS).map(([id, part]) => [id, paint(part, part === PARTS.head || part === PARTS.jaw || part === PARTS.mouth ? key * HEAD : key)])));
  }
  return sheets.get(key);
}

// Молния из глаза: ломаная, которая каждый миг другая.
function bolt(g, x, y, side, power, time, seed) {
  if (power < 0.05) return;
  const n = 7, len = 120 + power * 130, step = Math.floor(time * 14), jag = (i) => { const v = Math.sin((i + 1) * 91.7 + step * 47.3 + seed * 13 + side * 5) * 43758.5; return (v - Math.floor(v)) * 2 - 1; };
  g.beginPath(); g.moveTo(x, y);
  for (let i = 1; i <= n; i++) g.lineTo(x + side * (len * i) / n, y - 6 * i + jag(i) * (8 + power * 20) * Math.sin((i / n) * 2.6));
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const [w, color, a] of [[15, INK.main, 0.35], [7, INK.lit, 0.85], [2.8, INK.white, 1]]) { g.lineWidth = w * (0.5 + power * 0.6); g.strokeStyle = color; g.globalAlpha = a * Math.min(1, power * 1.6); g.stroke(); }
  g.globalAlpha = 1;
}

/* g уже настроен: 640 единиц это сторона картинки. px: сколько точек холста в единице.
   layer: 'back' без предплечий, 'front' только они (носитель оказывается у него в лапах). Возвращает место головы для наушников и колпака. */
export function drawImp(g, px, p = REST, { time = 0, seed = 0, layer = 'all' } = {}) {
  const s = sheet(px * K), base = g.getTransform();
  const put = (id) => { const a = s[id]; g.drawImage(a.c, a.x, a.y, a.w, a.h); };
  const joint = (id, turn, draw, dx = 0, dy = 0) => {
    const [x, y] = PARTS[id].pivot, was = g.getTransform();
    g.translate(x + dx, y + dy); g.rotate(turn * RAD); g.translate(-x, -y);
    draw(); g.setTransform(was);
  };
  g.translate(320, 320); g.scale(K, K); g.translate(-CENTER[0] + p.x, -CENTER[1] + p.y);
  // Всё тело качается вокруг груди.
  g.translate(715, 560); g.rotate(p.lean * RAD); g.translate(-715, -560);
  const back = layer !== 'front', front = layer !== 'back';

  if (back) {
    const a = s.tail, h = a.h / STRIPS, off = (y) => { const f = Math.max(0, (y - 660) / 550); return (Math.sin(time * 2.3 + seed - f * 4.2) * 42 * f ** 1.2 - p.lean * 7 * f) * p.sway; };
    const was = g.getTransform(), cell = a.c.height / STRIPS;
    for (let i = 0; i < STRIPS; i++) {
      const y = a.y + i * h, o = off(y), slope = (off(y + h) - o) / h;
      g.transform(1, 0, slope, 1, o - slope * y, 0);
      const extra = i < STRIPS - 1 ? 1 : 0; // нахлёст, чтобы между полосами не было щелей
      g.drawImage(a.c, 0, i * cell, a.c.width, cell + extra, a.x, y, a.w, h + (extra * a.h) / a.c.height);
      g.setTransform(was);
    }
    for (const [id, k, r] of [['shardA', 1.3, 26], ['shardB', 1.05, 30]]) joint(id, time * 34 * k + seed * 40, () => put(id), Math.sin(time * k + seed) * r - (id === 'shardA' ? 40 : 0), Math.cos(time * k * 0.8 + seed) * r);
    put('torso');
  }
  const lift = -p.shrug * 14, armL = [22, lift], armR = [-14, lift];
  const arm = (side) => {
    const l = side === 'L', q = l ? 1 : -1, up = (l ? p.upL : p.upR) - 7, fore = (l ? p.foL : p.foR) + 2, curl = (l ? p.fiL : p.fiR);
    joint(`arm${side}`, q * up, () => {
      if (back) put(`arm${side}`);
      if (front) joint(`fore${side}`, q * fore, () => {
        if (l) joint('outerL', -curl * 0.35, () => put('outerL'));
        joint(`thumb${side}`, -q * curl * 0.7, () => put(`thumb${side}`));
        put(`fore${side}`);
        joint(`big${side}`, -q * curl * 0.8, () => put(`big${side}`));
        joint(`hook${side}`, q * curl, () => put(`hook${side}`));
      });
    }, ...(l ? armL : armR));
  };
  const raisedL = p.upL + p.foL > 45, raisedR = p.upR + p.foR > 45;
  if (!raisedL || !back) arm('L');
  if (!raisedR || !back) arm('R');
  let head = null;
  if (back) {
    joint('hornL', p.shrug * -2.5, () => put('hornL'), 0, lift);
    joint('hornR', p.shrug * 2.5, () => put('hornR'), 0, lift);
    g.translate(NECK[0] + p.look * 14, NECK[1] + 22 + p.nod * 1.6); g.rotate(p.head * RAD); g.scale(HEAD, HEAD * (1 - Math.min(0.06, Math.max(0, p.nod) * 0.004))); g.translate(-NECK[0], -NECK[1]);
    head = base.inverse().multiply(g.getTransform()).translate(FACE[0], FACE[1]);
    const jaw = p.jaw * 30;
    bolt(g, 655, 318, -1, p.bolt, time, seed); bolt(g, 818, 322, 1, p.bolt, time + 3, seed);
    const m = s.mouth; g.drawImage(m.c, m.x, m.y, m.w, m.h + jaw * 0.6);
    joint('jaw', 0, () => put('jaw'), 0, jaw);
    put('head');
    // Горящие глаза смотрят туда же, куда повёрнута голова.
    for (const [x, y, q] of [[688, 331, 1], [780, 333, -1]]) {
      const was = g.getTransform();
      g.translate(x + p.look * 7, y); g.rotate(q * 0.55); g.scale(1, Math.max(0.12, p.lid));
      for (const [rx, ry, color, a] of [[19, 11, INK.main, 0.45], [14, 7.5, INK.lit, 0.8], [9.5, 5, '#ffffff', 1]]) { g.globalAlpha = a; g.fillStyle = color; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1; g.setTransform(was);
    }
  }
  if (back) {
    // Поднятая лапа проходит перед головой и рогами, а не за ними.
    g.setTransform(base); g.translate(320, 320); g.scale(K, K); g.translate(-CENTER[0] + p.x, -CENTER[1] + p.y);
    g.translate(715, 560); g.rotate(p.lean * RAD); g.translate(-715, -560);
    if (raisedL) arm('L');
    if (raisedR) arm('R');
  }
  g.setTransform(base);
  return head;
}
