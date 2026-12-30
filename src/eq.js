import { shapeAt } from './sound.js';

export const BANDS = [60, 150, 400, 1000, 2400, 6000, 14000];
export const PRESETS = {
  'Ровно': [0, 0, 0, 0, 0, 0, 0],
  'Больше баса': [7, 5, 2, 0, 0, 0, 0],
  'Голос': [-3, -1, 1, 4, 4, 2, 0],
  'Рок': [5, 3, -1, -2, 1, 4, 5],
  'Электроника': [6, 4, 0, -2, 1, 3, 5],
  'Мягко': [2, 2, 1, 0, -2, -4, -5],
  'Ярко': [-1, 0, 0, 1, 3, 5, 6],
};
export const MAX_DB = 12;
export const MAX_SECONDS = 15 * 60;
const RATE = 44100;

export const eqActive = (eq) => eq.on && eq.gains.some((g) => g !== 0);
export const eqKey = (eq) => (eqActive(eq) ? eq.gains.join() : '');

// Обработка целого трека занимает много памяти, поэтому строго по одному.
let turn = Promise.resolve();
export const inTurn = (fn) => (turn = turn.catch(() => {}).then(fn));

/**
 * Перебирает 0..n частями и между ними отпускает интерфейс: иначе касания ждут, пока досчитается весь трек.
 * MessageChannel вместо setTimeout, потому что таймеры при заблокированном экране почти стоят.
 */
export async function inParts(n, part) {
  const { port1, port2 } = new MessageChannel();
  let from = 0;
  while (from < n) {
    const until = performance.now() + 6;
    do { const to = Math.min(n, from + 20000); part(from, to); from = to; } while (from < n && performance.now() < until);
    await new Promise((r) => { port1.onmessage = r; port2.postMessage(0); });
  }
  port1.close();
}

export async function encodeWav(channels, rate) {
  const n = channels[0].length, c = channels.length;
  let peak = 1;
  await inParts(n, (from, to) => {
    for (const ch of channels) for (let i = from; i < to; i++) { const v = Math.abs(ch[i]); if (v > peak) peak = v; }
  });
  // Усиление полос могло вывести сигнал за предел: опускаем громкость целиком, чтобы не хрипело.
  const k = 32767 / peak;
  const buf = new ArrayBuffer(44 + n * c * 2), v = new DataView(buf);
  const str = (o, s) => [...s].forEach((x, i) => v.setUint8(o + i, x.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * c * 2, true);
  v.setUint16(32, c * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * c * 2, true);
  const pcm = new Int16Array(buf, 44);
  await inParts(n, (from, to) => {
    for (let j = 0; j < c; j++) { const ch = channels[j]; for (let i = from, o = from * c + j; i < to; i++, o += c) pcm[o] = ch[i] * k; }
  });
  return buf;
}

/**
 * Эквалайзер применяется к треку заранее, а не на лету: живой AudioContext iOS
 * останавливает при блокировке экрана, а обычный <audio> с готовым файлом играет дальше.
 * needed() отвечает, нужен ли ещё результат: пока двигают ползунок, старые обработки бросаем на полпути.
 */
export async function renderEq(blob, gains, needed = () => true, volume = 1, shape = null) {
  const decoder = new OfflineAudioContext(2, 1, RATE);
  const source = await decoder.decodeAudioData(await blob.arrayBuffer());
  if (!needed()) return blob;
  const ctx = new OfflineAudioContext(Math.min(2, source.numberOfChannels), source.length, RATE);
  const node = ctx.createBufferSource();
  node.buffer = source;
  let tail = node;
  BANDS.forEach((f, i) => {
    const b = ctx.createBiquadFilter();
    b.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
    b.frequency.value = f;
    b.Q.value = 0.9;
    b.gain.value = gains[i];
    tail.connect(b);
    tail = b;
  });
  const loud = ctx.createGain();
  loud.gain.value = volume;
  if (shape) {
    loud.gain.setValueAtTime(volume * shapeAt(shape, 0), 0);
    for (const [from, to] of Object.values(shape)) for (let t = Math.max(0, from); t <= to + 0.1; t += 0.1) loud.gain.linearRampToValueAtTime(volume * shapeAt(shape, t), t + 0.001);
  }
  tail.connect(loud).connect(ctx.destination);
  node.start();
  const out = await ctx.startRendering();
  if (!needed()) return blob;
  const channels = Array.from({ length: out.numberOfChannels }, (_, i) => out.getChannelData(i));
  return new Blob([await encodeWav(channels, RATE)], { type: 'audio/wav' });
}
