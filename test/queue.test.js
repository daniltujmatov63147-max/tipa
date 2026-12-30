import test from 'node:test';
import assert from 'node:assert/strict';
import { albumEnd, apart, mixed, placeFor } from '../src/queue.js';
import { factor, fadeFor, fall, levelDb, rise, shapeAt, shapeSteps, wavFadeIn } from '../src/sound.js';
import { mp3Gain } from '../src/gain.js';

const who = (x) => x[0];
const pairs = (list) => list.filter((x, i) => i && who(x) && who(x) === who(list[i - 1])).length;

test('один исполнитель не идёт подряд, пока это возможно', () => {
  for (let k = 0; k < 300; k++) {
    const list = mixed([...'aaaaaabbbccd'].map((c, i) => c + i));
    const out = apart(list, who, 'a');
    assert.deepEqual([...out].sort(), [...list].sort());
    assert.ok(pairs(out) <= 1 && who(out[0]) !== 'a', out.join());
  }
  assert.equal(pairs(apart(['a1', 'a2', 'a3', 'a4', 'b1'], who)), 2); // больше не разделить
  assert.deepEqual(apart([' 1', ' 2'], () => ''), [' 1', ' 2']);
});

test('места в очереди', () => {
  const tracks = { 1: { album: 'А' }, 2: { album: 'А' }, 3: { album: 'А' }, 4: { album: 'Б' }, 5: {} };
  const get = (id) => tracks[id], q = (...ids) => ids.map((id) => ({ id }));
  assert.equal(albumEnd(q(1, 2, 3, 4), 0, get, () => false, false), 3);
  assert.equal(albumEnd(q(4, 1, 2), 0, get, () => false, false), 1);
  assert.equal(albumEnd(q(5, 5, 1), 0, get, () => false, false), 1);
  assert.equal(albumEnd(q(2, 1, 3, 4, 5), 0, get, (id) => id < 4, true), 3); // альбом вперемешку
  const has = [{ id: 1 }, { id: 5, manual: true }, { id: 4 }];
  assert.equal(albumEnd(has, 0, get, () => false, false), 2);
  assert.equal(placeFor('end', has, 0, get, () => false, false), 3);
  assert.equal(placeFor('next', has, 0, get, () => false, false), 1);
});

test('громкость: тихие песни не трогаем, громкие убавляем', () => {
  assert.equal(levelDb({ loud: 5 }), -0);
  assert.equal(levelDb({ loud: 14 }), -6);
  assert.equal(levelDb({ loud: 14 }, false), 0);
  assert.equal(levelDb(undefined), 0);
  assert.ok(Math.abs(factor(-6) - 0.501) < 0.01);
});

test('переход: вместе две песни звучат ровно', () => {
  for (const k of [0, 0.3, 0.5, 1]) assert.ok(Math.abs(rise(k) ** 2 + fall(k) ** 2 - 1) < 1e-9);
  assert.equal(fadeFor(12, 20), 5); assert.equal(fadeFor(5, 200), 5); assert.equal(fadeFor(5, 6), 0); assert.equal(fadeFor(0, 200), 0);
  const s = { in: [0, 4], out: [96, 100] };
  assert.equal(shapeAt(s, 50), 1); assert.equal(shapeSteps(s, 50), 0); assert.equal(shapeSteps(s, 0), -60); assert.ok(shapeSteps(s, 98) < 0);
});

test('плавное начало WAV меняет только начало', async () => {
  const n = 44100 * 3, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  v.setUint16(22, 2, true); v.setUint32(24, 44100, true);
  new Int16Array(buf, 44).fill(10000);
  const out = new Int16Array(await (await wavFadeIn(new Blob([buf], { type: 'audio/wav' }), 1)).arrayBuffer(), 44);
  assert.equal(out.length, n * 2); assert.equal(out[0], 0); assert.ok(out[44100] > 6900 && out[44100] < 7200); assert.equal(out[44100 * 2 + 10], 10000);
});

test('громкость внутри MP3 может меняться по ходу', () => {
  // Пустые кадры MPEG1 Layer3 128 кбит, 44100, с усилением 100 в первой грануле.
  const size = 417, b = new Uint8Array(size * 40);
  for (let i = 0; i < b.length; i += size) { b.set([0xff, 0xfb, 0x90, 0x00], i); for (let c = 0; c < 4; c++) { const at = (i + 4) * 8 + 20 + c * 59 + 21; for (let k = 0; k < 8; k++) if ((100 >> (7 - k)) & 1) b[(at + k) >> 3] |= 128 >> ((at + k) & 7); } }
  const gain = (o, i) => { const at = (i * size + 4) * 8 + 41; let v = 0; for (let k = 0; k < 8; k++) v = v * 2 + ((o[(at + k) >> 3] >> (7 - ((at + k) & 7))) & 1); return v; };
  const out = new Uint8Array(mp3Gain(b.buffer, -2, (t) => (t < 0.5 ? 0 : -10)));
  assert.equal(gain(out, 0), 98); assert.equal(gain(out, 30), 88);
});
