import test from 'node:test';
import assert from 'node:assert/strict';
import { mp3Gain, steps, loudness } from '../src/gain.js';

// Кадр MPEG-1, 128 кбит/с, 44,1 кГц, стерео: 417 байт, усиление всех четырёх частей равно 200.
function frame(crc) {
  const b = new Uint8Array(417);
  b.set([0xff, crc ? 0xfa : 0xfb, 0x90, 0]);
  const base = (crc ? 6 : 4) * 8 + 20;
  for (let g = 0; g < 4; g++) for (let k = 0; k < 8; k++) if ((200 >> (7 - k)) & 1) { const at = base + g * 59 + 21 + k; b[at >> 3] |= 128 >> (at & 7); }
  return b;
}
const gains = (b, crc) => [0, 1, 2, 3].map((g) => { let v = 0; for (let k = 0; k < 8; k++) { const at = (crc ? 6 : 4) * 8 + 20 + g * 59 + 21 + k; v = v * 2 + ((b[at >> 3] >> (7 - (at & 7))) & 1); } return v; });
const file = (n, crc) => { const out = new Uint8Array(417 * n); for (let i = 0; i < n; i++) out.set(frame(crc), i * 417); return out; };

test('усиление меняется во всех кадрах, остальные байты на месте', () => {
  for (const crc of [false, true]) {
    const src = file(20, crc), out = new Uint8Array(mp3Gain(src.buffer, -8));
    assert.equal(out.length, src.length);
    for (let i = 0; i < 20; i++) assert.deepEqual(gains(out.subarray(i * 417), crc), [192, 192, 192, 192]);
    const back = new Uint8Array(mp3Gain(out.buffer, 8));
    if (!crc) assert.deepEqual(back, src);
  }
});

test('не MP3 не трогаем', () => { assert.equal(mp3Gain(new Uint8Array(50000).fill(7).buffer, -4), null); });

test('ползунок: полная громкость ничего не меняет, половина около минус 12 дБ', () => {
  assert.equal(steps(1), 0);
  assert.equal(steps(0.5), -8);
  assert.equal(loudness(0), 0);
  assert.ok(steps(0.05) < -30);
});
