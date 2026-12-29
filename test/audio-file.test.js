import test from 'node:test';
import assert from 'node:assert/strict';
import { audioType, looksAudio, typeOf } from '../src/audio-file.js';
const b = (...x) => new Uint8Array(x.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : v)));
test('тип узнаём по содержимому', async () => {
  assert.equal(audioType(b(0, 0, 0, 32, 'ftypM4A ')), 'audio/mp4');
  assert.equal(audioType(b('ID3', 3)), 'audio/mpeg');
  assert.equal(audioType(b(0xff, 0xfb, 0x90)), 'audio/mpeg');
  assert.equal(audioType(b(0xff, 0xf1, 0x50)), 'audio/aac');
  assert.equal(audioType(b('RIFF', 0, 0, 0, 0, 'WAVE')), 'audio/wav');
  assert.equal(audioType(b('<html>')), '');
  assert.equal(audioType(b()), '');
  assert.equal(await typeOf(new Blob([b(0, 0, 0, 32, 'ftypdash')])), 'audio/mp4');
});
test('M4A подходит с любым типом от системы', () => {
  for (const type of ['', 'audio/x-m4a', 'video/mp4', 'application/octet-stream']) assert.ok(looksAudio({ name: 'Песня.M4A', type }));
  assert.ok(!looksAudio({ name: 'cover.jpg', type: 'image/jpeg' }));
});
