import { STEP_DB } from './sound.js';

/*
 * Громкость внутри MP3. Safari на iPhone не даёт странице менять громкость, поэтому меняем её в самом файле:
 * у каждого кадра есть число «общее усиление», один шаг равен 1,5 дБ. Звук не пережимается, качество то же.
 */
const BITRATE = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const SAMPLE = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

// Слух воспринимает громкость не линейно: половина ползунка это примерно на 12 дБ тише.
export const loudness = (v) => v * v;
export const steps = (v) => (v >= 1 ? 0 : v <= 0 ? -60 : Math.max(-60, Math.round((20 * Math.log10(loudness(v))) / STEP_DB)));

function frameAt(b, i) {
  if (b[i] !== 0xff || (b[i + 1] & 0xe6) !== 0xe2) return null;
  const version = (b[i + 1] >> 3) & 3, rate = SAMPLE[version]?.[(b[i + 2] >> 2) & 3], v1 = version === 3;
  const kbps = BITRATE[v1 ? 1 : 2][b[i + 2] >> 4];
  if (!rate || !kbps) return null;
  const mono = b[i + 3] >> 6 === 3;
  return { v1, mono, time: (v1 ? 1152 : 576) / rate, crc: !(b[i + 1] & 1), size: Math.floor(((v1 ? 144 : 72) * kbps * 1000) / rate) + ((b[i + 2] >> 1) & 1), side: v1 ? (mono ? 17 : 32) : mono ? 9 : 17 };
}

function checksum(b, i, side) {
  let c = 0xffff;
  const eat = (v) => { for (let k = 7; k >= 0; k--) { const top = (c >> 15) ^ ((v >> k) & 1); c = (c << 1) & 0xffff; if (top) c ^= 0x8005; } };
  eat(b[i + 2]); eat(b[i + 3]);
  for (let k = 0; k < side; k++) eat(b[i + 6 + k]);
  b[i + 4] = c >> 8; b[i + 5] = c & 255;
}

// Возвращает новый файл или null, если это не похоже на обычный MP3. extra(секунда) добавляет шаги по ходу трека.
export function mp3Gain(buf, base, extra) {
  const b = new Uint8Array(buf.slice(0));
  let i = 0, frames = 0, lost = 0, at = 0;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) i = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) + (b[5] & 16 ? 10 : 0);
  const start = i;
  while (i + 4 < b.length) {
    const f = frameAt(b, i);
    if (!f || (i + f.size + 4 < b.length && !frameAt(b, i + f.size) && !(b[i + f.size] === 0x54 || b[i + f.size] === 0x41))) { i++; lost++; continue; }
    const change = base + (extra ? extra(at) : 0);
    at += f.time;
    const side = (i + 4 + (f.crc ? 2 : 0)) * 8, channels = f.mono ? 1 : 2;
    let bit = side + (f.v1 ? 9 + (f.mono ? 5 : 3) + 4 * channels : 8 + channels);
    for (let g = 0; g < (f.v1 ? 2 : 1) * channels; g++, bit += f.v1 ? 59 : 63) {
      const from = bit + 21, o = from >> 3, s = from & 7;
      if (o + 1 >= b.length) break;
      const old = (((b[o] << 8) | b[o + 1]) >> (8 - s)) & 255;
      if (!old) continue;
      const word = (((b[o] << 8) | b[o + 1]) & ~(255 << (8 - s))) | (Math.max(0, Math.min(255, old + change)) << (8 - s));
      b[o] = word >> 8; b[o + 1] = word & 255;
    }
    if (f.crc) checksum(b, i, f.side);
    frames++;
    i += f.size;
  }
  return frames > 10 && lost < (b.length - start) * 0.05 + 200 ? b.buffer : null;
}
