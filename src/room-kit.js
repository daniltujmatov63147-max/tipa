/* Кисти для комнат. Комната рисуется в своих единицах W×H, а на экране подгоняется так, чтобы заполнить всё место.
   Главное лежит в середине (x от 210 до 590): на телефоне видно только её, на компьютере ещё и края. */
export const W = 800, H = 420;
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, p) => a + (b - a) * p;
export const alpha = (hex, a) => hex + Math.round(clamp(a) * 255).toString(16).padStart(2, '0');
export const wrap = (x, n) => ((x % n) + n) % n;
// Одинаковая «случайность» при каждом запуске: дома и звёзды стоят на своих местах.
export function dice(seed) {
  let a = seed;
  return (from = 0, to = 1) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return from + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (to - from);
  };
}

const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

export function brush(g, px, sprites = new Map()) {
  const paint = (f) => { g.fillStyle = f; g.fill(); };
  const ink = (s, w) => { g.strokeStyle = s; g.lineWidth = w; g.stroke(); };
  const k = {
    g, px, sprites,
    box(x, y, w, h, fill, r = 0) { g.beginPath(); if (r) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); paint(fill); },
    frame(x, y, w, h, stroke, width = 1, r = 0) { g.beginPath(); g.roundRect(x, y, w, h, r); ink(stroke, width); },
    poly(points, fill) { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); paint(fill); },
    line(points, stroke, width = 1) { g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); ink(stroke, width); },
    dot(x, y, r, fill, ry = r) { g.beginPath(); g.ellipse(x, y, Math.max(0, r), Math.max(0, ry), 0, 0, TAU); paint(fill); },
    ring(x, y, r, stroke, width = 1, ry = r) { g.beginPath(); g.ellipse(x, y, r, ry, 0, 0, TAU); ink(stroke, width); },
    shape(d, fill, stroke, width) { const p = new Path2D(d); if (fill) { g.fillStyle = fill; g.fill(p); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = width || 1; g.stroke(p); } },
    down(y0, y1, ...colors) { return k.grad(0, y0, 0, y1, ...colors); },
    across(x0, x1, ...colors) { return k.grad(x0, 0, x1, 0, ...colors); },
    grad(x0, y0, x1, y1, ...colors) { const l = g.createLinearGradient(x0, y0, x1, y1); colors.forEach((c, i) => (Array.isArray(c) ? l.addColorStop(c[0], c[1]) : l.addColorStop(i / (colors.length - 1), c))); return l; },
    // Мягкий свет. Пятно каждого цвета рисуется один раз, дальше только растягивается.
    glow(x, y, r, color, a = 1, ry = r) {
      if (a <= 0.004) return;
      let c = sprites.get(color);
      if (!c) {
        c = newCanvas(128, 128);
        const s = c.getContext('2d'), l = s.createRadialGradient(64, 64, 0, 64, 64, 64);
        [[0, 1], [0.12, 0.78], [0.3, 0.42], [0.55, 0.14], [0.8, 0.03], [1, 0]].forEach(([at, v]) => l.addColorStop(at, alpha(color, v)));
        s.fillStyle = l; s.fillRect(0, 0, 128, 128);
        sprites.set(color, c);
      }
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha *= clamp(a);
      g.drawImage(c, x - r, y - ry, r * 2, ry * 2);
      g.restore();
    },
    // Картинка, которую дорого рисовать каждый кадр (неоновая надпись, дерево): рисуется один раз в своём размере.
    stamp(key, x, y, w, h, draw, a = 1) {
      let c = sprites.get(key);
      if (!c) {
        c = newCanvas(w * px, h * px);
        const s = c.getContext('2d');
        s.scale(px, px);
        draw(brush(s, px, sprites));
        sprites.set(key, c);
      }
      const old = g.globalAlpha;
      g.globalAlpha = old * a;
      g.drawImage(c, x, y, w, h);
      g.globalAlpha = old;
    },
    text(s, x, y, font, fill, { align = 'center', gap = 0, max } = {}) {
      g.font = font; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = fill;
      if ('letterSpacing' in g) g.letterSpacing = `${gap}px`;
      g.fillText(s, x, y, max);
    },
    // Неон: цветная трубка с белой серединой и свечением.
    neon(s, x, y, font, color, options) {
      g.save();
      g.shadowColor = color; g.shadowBlur = 14 * px;
      k.text(s, x, y, font, color, options); k.text(s, x, y, font, color, options);
      g.shadowBlur = 0;
      k.text(s, x, y, font, '#ffffffc8', options);
      g.restore();
    },
    clip(d, draw) { g.save(); g.clip(typeof d === 'string' ? new Path2D(d) : d); draw(); g.restore(); },
    at(x, y, draw, turn = 0, sx = 1, sy = sx) { g.save(); g.translate(x, y); if (turn) g.rotate(turn); if (sx !== 1 || sy !== 1) g.scale(sx, sy); draw(); g.restore(); },
    // Обложка песни, а если её нет, столбики звука.
    cover(s, x, y, w, h = w, tint = '#b98cff') {
      if (s.cover) { g.drawImage(s.cover, ...cut(s.cover, w / h), x, y, w, h); return; }
      k.box(x, y, w, h, '#0b0716');
      k.levels(s, x + w * 0.1, y + h * 0.88, w * 0.8, h * 0.72, 8, tint);
    },
    levels(s, x, y, w, h, n, color, gap = 0.28) {
      const step = w / n;
      for (let i = 0; i < n; i++) { const v = 0.06 + 0.94 * s.band(Math.floor((i / n) * 20)); k.box(x + i * step, y - h * v, step * (1 - gap), h * v, color); }
    },
    grain(seed, n, light = '#ffffff', a = 0.05, area = [0, 0, W, H]) { const r = dice(seed); for (let i = 0; i < n; i++) k.box(area[0] + r() * area[2], area[1] + r() * area[3], r(0.5, 1.6), r(0.5, 1.6), alpha(light, a * r())); },
    // Затемнение по краям собирает взгляд к середине.
    vignette(a = 0.6, color = '#04020a') { const l = g.createRadialGradient(W / 2, H * 0.52, 150, W / 2, H * 0.52, 480); l.addColorStop(0, alpha(color, 0)); l.addColorStop(1, alpha(color, a)); g.fillStyle = l; g.fillRect(-20, -20, W + 40, H + 40); },
  };
  return k;
}
function cut(img, ratio) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, cw = Math.min(w, h * ratio), ch = cw / ratio;
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}

// Как сцена ложится на место cw×ch: заполняет его целиком, лишнее уходит за края. На узком высоком экране
// вбок видно не меньше KEEP единиц, иначе дьяволёнку обрезало бы лапы; комнаты нарисованы с запасом до H + 20.
const KEEP = 392;
export function fit(cw, ch, anchor = 0.7) {
  const s = Math.min(Math.max(cw / W, ch / H), Math.max(cw / KEEP, ch / (H + 40)));
  if (H * s < ch) return { s, x: (cw - W * s) / 2, y: Math.min(20 * s, ch - H * s) };
  return { s, x: (cw - W * s) / 2, y: (ch - H * s) * anchor };
}

const QUIET = { t: 0, clock: 3, fall: 3, dt: 0, kick: 0, bass: 0.3, mid: 0.3, high: 0.3, run: 0, band: (i) => 0.25 + 0.5 * Math.abs(Math.sin(i * 1.7)), flow: (x) => 0.3 + 0.3 * Math.sin(x * 0.7), cover: null, title: 'Hollow Music', memo: {} };
// Плавная линия по полосам звука: между соседними полосами берётся среднее.
export const flowOf = (band) => (x) => { const i = Math.floor(x); return mix(band(i), band(Math.min(19, i + 1)), x - i); };
export const quiet = (more) => ({ ...QUIET, memo: {}, ...more });

// Часы комнаты. fall идёт быстрее на басах и только вперёд: по нему падает снег. Умножать сами часы на громкость
// нельзя: когда звук стихает, произведение уменьшается, и снег летит вверх.
export function advance(s, dt) {
  s.dt = dt; s.t += dt * s.run; s.clock += dt; s.fall += dt * (1 + s.bass * 0.8);
}

export function createLayers(art, back, front) {
  const g = back.getContext('2d'), f = front.getContext('2d');
  let place = null, still = [], b = null, over = null, scale = 1;
  const plate = (draw, px, w, h) => {
    if (!draw) return null;
    const c = newCanvas(w, h), s = c.getContext('2d');
    s.setTransform(px, 0, 0, px, place.x * scale, place.y * scale);
    draw(brush(s, px));
    return c;
  };
  return {
    get place() { return place; },
    size(cw, ch) {
      scale = Math.min(2, window.devicePixelRatio || 1);
      place = fit(cw, ch);
      const px = place.s * scale, w = Math.round(cw * scale), h = Math.round(ch * scale);
      back.width = front.width = w; back.height = front.height = h;
      still = [plate(art.back, px, w, h), plate(art.mid, px, w, h), plate(art.front, px, w, h)];
      const sprites = new Map();
      b = brush(g, px, sprites); over = brush(f, px, sprites);
    },
    draw(s) {
      if (!place) return;
      const set = (c) => c.setTransform(place.s * scale, 0, 0, place.s * scale, place.x * scale, place.y * scale);
      const whole = (c, img, dy = 0) => { if (img) { c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(img, 0, dy * place.s * scale); } };
      whole(g, still[0]); set(g); art.behind?.(b, s);
      whole(g, still[1]); set(g); art.near?.(b, s);
      f.setTransform(1, 0, 0, 1, 0, 0); f.clearRect(0, 0, front.width, front.height);
      whole(f, still[2], art.lift?.(s) || 0); set(f); art.before?.(over, s);
    },
  };
}
