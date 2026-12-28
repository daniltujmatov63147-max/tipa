/*
 * Из чего складывается настроение трека: темп, удары, громкость, яркость и лад.
 * На вход моно 16 кГц, полминуты или больше. Здесь только счёт, без сети и хранилища.
 */
export const RATE = 16000;
const HOP = 512, FRAMES = RATE / HOP;

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + h; k++) {
        const xr = re[k + h] * cr - im[k + h] * ci, xi = re[k + h] * ci + im[k + h] * cr;
        re[k + h] = re[k] - xr; im[k + h] = im[k] - xi; re[k] += xr; im[k] += xi;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
}
function spectrum(x, from, size, window, out) {
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = (x[from + i] || 0) * window[i];
  fft(re, im);
  for (let i = 0; i < size / 2; i++) out[i] = Math.hypot(re[i], im[i]);
  return out;
}
export const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function match(chroma, key, tonic) {
  const mc = mean(chroma), mk = mean(key);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < 12; i++) { const x = chroma[(i + tonic) % 12] - mc, y = key[i] - mk; xy += x * y; xx += x * x; yy += y * y; }
  return xy / Math.sqrt(xx * yy || 1);
}

export function features(x) {
  const size = 1024, n = Math.floor((x.length - size) / HOP);
  if (n < FRAMES * 8) return null;
  const w = hann(size), half = size / 2, hz = RATE / size;
  let prev = new Float64Array(half), mag = new Float64Array(half);
  const flux = new Float64Array(n), kick = new Float64Array(n), power = new Float64Array(n);
  let low = 0, high = 0, all = 0, centre = 0, sum = 0;
  for (let f = 0; f < n; f++) {
    spectrum(x, f * HOP, size, w, mag);
    let p = 0;
    for (let i = 1; i < half; i++) {
      const v = Math.log1p(mag[i]), d = v - prev[i], e = mag[i] * mag[i];
      if (d > 0) { flux[f] += d; if (i * hz < 160) kick[f] += d; }
      prev[i] = v;
      p += e; all += e;
      if (i * hz < 160) low += e; else if (i * hz > 3000) high += e;
      centre += i * hz * mag[i]; sum += mag[i];
    }
    flux[f] /= half; kick[f] /= 10; power[f] = p;
  }
  if (all < 1e-3) return null;
  const db = Array.from(power, (p) => 10 * Math.log10(p / size + 1e-9)).sort((a, b) => a - b);
  const loud = db[Math.floor(n * 0.6)];

  // Темп: на каком расстоянии удары повторяют сами себя. Бочка важнее тарелок: те бьют и между долями.
  const m = mean(flux), mk = mean(kick), o = flux.map((v, i) => v - m + 2 * (kick[i] - mk)), memo = new Map(), self = (lag) => {
    if (!memo.has(lag)) { let s = 0; for (let i = lag; i < n; i++) s += o[i] * o[i - lag]; memo.set(lag, s / (n - lag)); }
    return memo.get(lag);
  };
  const zero = self(0) || 1;
  let best = 0, bpm = 0;
  for (let b = 65; b <= 190; b++) {
    // Смотрим и на два, и на четыре удара вперёд: одиночный промежуток короткий, и темп по нему выходит грубо.
    let s = 0;
    for (const beats of [1, 2, 4]) { const l = (60 / b) * FRAMES * beats, i = Math.floor(l), k = l - i; s += self(i) * (1 - k) + self(i + 1) * k; }
    s = (s / 3 / zero) * Math.exp(-0.5 * (Math.log2(b / 118) / 0.9) ** 2);
    if (s > best) { best = s; bpm = b; }
  }

  // Лад: по каким нотам собрана мелодия.
  const big = 4096, wb = hann(big), m2 = new Float64Array(big / 2), chroma = new Float64Array(12);
  for (let at = 0; at + big <= x.length; at += big) {
    spectrum(x, at, big, wb, m2);
    for (let i = Math.ceil((110 * big) / RATE); i < (1800 * big) / RATE; i++) {
      const note = Math.round(12 * Math.log2((i * RATE) / big / 440)) + 69;
      chroma[note % 12] += Math.sqrt(m2[i]);
    }
  }
  let major = -1, minor = -1;
  for (let t = 0; t < 12; t++) { major = Math.max(major, match(chroma, MAJOR, t)); minor = Math.max(minor, match(chroma, MINOR, t)); }

  const r = (v) => Math.round(v * 1000) / 1000;
  return {
    bpm, beat: r(best), flux: r(m), kick: r(mean(kick)), loud: r(loud), range: r(db[Math.floor(n * 0.95)] - db[Math.floor(n * 0.2)]),
    low: r(low / all), high: r(Math.log10(high / all + 1e-6)), bright: r(centre / sum / 1000), mode: r(major - minor),
  };
}
