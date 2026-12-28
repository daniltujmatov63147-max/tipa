import { fft, hann } from './features.js';

/* Столбики для пиксельного экрана: громкость BARS полос от баса до тарелок, BAR_FPS раз в секунду. Здесь только счёт. */
export const BARS = 20, BAR_FPS = 25;
const SIZE = 1024, LOW = 45, HIGH = 7200;

export async function bars(x, rate, inParts = async (n, f) => f(0, n)) {
  const n = Math.floor((x.length / rate) * BAR_FPS), db = new Float32Array(n * BARS), win = hann(SIZE);
  const edge = (i) => LOW * (HIGH / LOW) ** (i / BARS), bin = rate / SIZE;
  const ranges = Array.from({ length: BARS }, (_, i) => { const a = Math.max(1, Math.round(edge(i) / bin)); return [a, Math.max(a + 1, Math.round(edge(i + 1) / bin))]; });
  await inParts(n, (from, to) => {
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
    for (let k = from; k < to; k++) {
      const at = Math.round((k * rate) / BAR_FPS) - SIZE / 2;
      for (let i = 0; i < SIZE; i++) { re[i] = (x[at + i] || 0) * win[i]; im[i] = 0; }
      fft(re, im);
      ranges.forEach(([a, b], j) => {
        let top = 0;
        for (let i = a; i < b; i++) top = Math.max(top, re[i] * re[i] + im[i] * im[i]);
        // Верха в музыке тише баса, без поправки правая половина экрана всегда лежала бы на дне.
        db[k * BARS + j] = 10 * Math.log10(top + 1e-9) + j * 1.35;
      });
    }
  });
  const sorted = Float32Array.from(db.filter((_, i) => i % 7 === 0)).sort(), hi = sorted[Math.floor(sorted.length * 0.992)], span = 34;
  const out = new Uint8Array(n * BARS);
  if (hi > -40) for (let i = 0; i < out.length; i++) out[i] = 255 * Math.min(1, Math.max(0, (db[i] - hi + span) / span)) ** 1.25;
  return out;
}
