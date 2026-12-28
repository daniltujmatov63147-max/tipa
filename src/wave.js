import { KICK, BASS, MID, HIGH } from './pulse.js';

const TRAVEL = 0.9; // за сколько секунд удар добегает от центра до края
const LINES = 4;
const AXIS = 0.62;

/**
 * Высота волны в точке u от -1 до 1. Центр показывает звук сейчас, края то, что звучало TRAVEL секунд назад:
 * удар бочки вырастает пиком в середине и расходится в стороны. Чем быстрее трек, тем чаще идут пики.
 */
export function height(u, level, flow) {
  const d = Math.abs(u), ago = d * TRAVEL, win = (1 - d * d) ** 1.5;
  // Удар начинается резко, и на бегущей волне это выглядело бы изломом, поэтому по бокам берём среднее за 0,1 с.
  const soft = (channel) => (level(channel, ago - 0.05) + 2 * level(channel, ago - 0.025) + 3 * level(channel, ago) + 2 * level(channel, ago + 0.025) + level(channel, ago + 0.05)) / 9;
  const r = u / 0.07, spike = (1 - r * r) * Math.exp((-r * r) / 2);
  const y = level(KICK) * spike * 0.95
    + win * ((0.22 * soft(BASS) + 0.85 * soft(KICK) * Math.min(1, d * 6)) * Math.cos(u * 23 - flow)
      + 0.24 * soft(MID) * Math.sin(u * 41 + flow * 1.6 + 1)
      + 0.12 * soft(HIGH) * Math.sin(u * 83 - flow * 2.3));
  return Math.tanh(y * 1.15);
}

// halo: маленький холст под волной, который CSS размывает в широкое свечение.
export function createWave(canvas, halo, tone) {
  const g = canvas.getContext('2d'), hg = halo.getContext('2d');
  let w = 0, h = 0, k = 1, flow = 0, paint = null, paintKey = '';

  const size = () => {
    k = Math.min(2, devicePixelRatio || 1);
    w = canvas.width = Math.round(canvas.clientWidth * k);
    h = canvas.height = Math.round(canvas.clientHeight * k);
    halo.width = Math.max(1, Math.round(w / 5));
    halo.height = Math.max(1, Math.round(h / 5));
    paintKey = '';
  };
  const watch = new ResizeObserver(size);
  watch.observe(canvas);
  size();

  // Переливы вдоль трубки: основной цвет и соседние с ним.
  const colors = () => {
    const { h: hue, k: chroma, dark } = tone();
    const key = `${hue}|${chroma}|${dark}`;
    if (key !== paintKey) {
      paintKey = key;
      const line = (L, C, a, shift = 1) => {
        const p = g.createLinearGradient(0, 0, w, 0);
        [[0, 0, 0], [0.08, 0, a], [0.28, 26, a], [0.42, -14, a], [0.5, 8, a], [0.6, 20, a], [0.75, -26, a], [0.92, 0, a], [1, 0, 0]]
          .forEach(([at, turn, alpha]) => p.addColorStop(at, `oklch(${L} ${C * chroma} ${hue + turn * shift} / ${alpha})`));
        return p;
      };
      paint = dark
        ? { mix: 'lighter', body: line(0.42, 0.2, 0.3), tube: line(0.6, 0.23, 0.42), shine: line(0.9, 0.08, 0.7, -1), glow: 1 }
        : { mix: 'source-over', body: line(0.72, 0.15, 0.3), tube: line(0.58, 0.21, 0.6), shine: line(0.9, 0.08, 0.8, -1), glow: 0.55 };
    }
    return paint;
  };

  const draw = (level, dt) => {
    if (!w || !h) return;
    const beat = level(KICK), bass = level(BASS), mid = level(MID);
    flow += dt * (0.5 + 3 * bass + 2 * mid + 5 * beat);
    const p = colors(), up = h * AXIS - 12 * k, down = h * (1 - AXIS) - 10 * k, path = new Path2D(), step = 2 * k;
    for (let x = -step; x <= w + step; x += step) {
      const v = height((x / w) * 2 - 1, level, flow);
      const y = h * AXIS - v * (v > 0 ? up : down);
      x < 0 ? path.moveTo(x, y) : path.lineTo(x, y);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, w, h);
    g.lineJoin = g.lineCap = 'round';
    g.globalCompositeOperation = p.mix;
    // Пучок стеклянных трубок: одна кривая со сдвигом. От баса пучок раздвигается.
    const gap = (2.1 + 1.6 * bass) * k;
    const tubes = (strokes) => {
      for (let i = 0; i < LINES; i++) {
        const o = i - (LINES - 1) / 2;
        g.setTransform(1, 0, 0, 1, o * gap, o * gap * 0.6);
        for (const [style, width] of strokes(i)) { g.strokeStyle = style; g.lineWidth = width * k; g.stroke(path); }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    };
    tubes(() => [[p.body, 3.4], [p.tube, 1.5]]);
    // Свечение: уменьшенная копия, растянутая обратно. Снимаем до бликов, чтобы оно было цветным, а не белым.
    hg.globalCompositeOperation = 'copy';
    hg.drawImage(canvas, 0, 0, halo.width, halo.height);
    halo.style.opacity = (p.glow * (0.6 + 0.4 * beat)).toFixed(2);
    tubes((i) => [[p.shine, i % 2 ? 0.45 : 0.8]]);
    g.globalCompositeOperation = p.mix === 'lighter' ? 'lighter' : 'destination-over';
    g.globalAlpha = p.glow * (0.55 + 0.45 * beat);
    g.drawImage(halo, 0, 0, w, h);
  };
  return { draw, stop: () => watch.disconnect() };
}
