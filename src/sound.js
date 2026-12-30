/* Громкость по ходу трека: выравнивание, плавные переходы и затухание таймера сна. Здесь только счёт. */
export const STEP_DB = 20 * Math.log10(2) / 4; // один шаг громкости внутри MP3
export const FADE_MAX = 12;
export const SLEEP_FADE = 30; // за сколько секунд до конца таймер начинает убавлять

/*
 * К этой громкости подтягиваем треки. Число в тех же единицах, что и замер настроения (features.js, loud): у обычной
 * современной песни там 12-16, у тихой 5-9. Только убавляем: прибавка у тихих песен дала бы хрип на громких местах.
 */
const TARGET = 8;
export const levelDb = (mood, on = true) => (on && Number.isFinite(mood?.loud) ? -Math.max(0, Math.min(15, mood.loud - TARGET)) : 0);
export const factor = (db) => 10 ** (db / 20);

// Короткие песни не должны состоять из одних переходов.
export const fadeFor = (want, duration) => (want > 0 && duration > 8 ? Math.min(want, FADE_MAX, duration / 4) : 0);

const part = (t, [from, to]) => Math.max(0, Math.min(1, (t - from) / Math.max(0.01, to - from)));
// Две песни вместе звучат так же громко, как одна: поэтому синус и косинус, а не прямая.
export const rise = (k) => Math.sin((Math.PI / 2) * Math.max(0, Math.min(1, k)));
export const fall = (k) => Math.cos((Math.PI / 2) * Math.max(0, Math.min(1, k)));

// shape: { in, out, sleep }, в каждом [с какой секунды, по какую]. Ответ от 0 до 1.
export function shapeAt(shape, t) {
  let k = 1;
  if (shape?.in) k *= rise(part(t, shape.in));
  if (shape?.out) k *= fall(part(t, shape.out));
  if (shape?.sleep) k *= (1 - part(t, shape.sleep)) ** 2;
  return k;
}
export const shapeSteps = (shape, t) => { const k = shapeAt(shape, t); return k >= 1 ? 0 : k <= 0.001 ? -60 : Math.max(-60, Math.round((20 * Math.log10(k)) / STEP_DB)); };
export const shapeKey = (s) => (s ? Object.entries(s).filter(([, v]) => v).map(([k, v]) => `${k}${v.map((x) => x.toFixed(1))}`).join(';') : '');

/* Плавное появление в начале готового WAV (16 бит, заголовок 44 байта). Остальной файл не трогаем и в память не берём. */
export async function wavFadeIn(blob, seconds) {
  const head = await blob.slice(0, 44).arrayBuffer(), v = new DataView(head);
  const channels = v.getUint16(22, true), rate = v.getUint32(24, true);
  const frames = Math.min(Math.floor(seconds * rate), Math.floor((blob.size - 44) / 2 / channels)), end = 44 + frames * channels * 2;
  const pcm = new Int16Array(await blob.slice(44, end).arrayBuffer());
  for (let i = 0; i < frames; i++) { const k = rise(i / frames); for (let c = 0; c < channels; c++) pcm[i * channels + c] *= k; }
  return new Blob([head, pcm, blob.slice(end)], { type: 'audio/wav' });
}
