import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ setAttribute() {}, addEventListener() {} }), body: { append() {} }, addEventListener() {} };
globalThis.addEventListener = () => {};
const { liveLevels, attachMotion } = await import('../src/online-motion.js');
const { KICK, BASS, MID, HIGH } = await import('../src/pulse.js');
const { S } = await import('../src/store.js');
const { inTurn } = await import('../src/eq.js');

function detector() {
  const bins = new Uint8Array(1024);
  return { bins, fftSize: 2048, frequencyBinCount: 1024, getByteFrequencyData(a) { a.set(bins); } };
}

test('онлайн-волна использует измерения, помнит удар и очищает след после перемотки', () => {
  const fft = detector(), read = liveLevels(fft, 48000);
  assert.equal(read(0).level(KICK), 0);
  fft.bins[3] = 241;
  const hit = read(1 / 60);
  assert.ok(hit.level(KICK) > 0.9 && hit.level(BASS) > 0.9 && hit.band(2) > 0.9);
  assert.equal(hit.level(MID), 0);
  for (let i = 2; i <= 30; i++) read(i / 60);
  assert.ok(hit.level(KICK) < 0.1);
  assert.ok(hit.level(KICK, 29 / 60) > 0.9);
  fft.bins.fill(0);
  fft.bins[45] = 190;
  fft.bins[260] = 220;
  const seek = read(100);
  assert.ok(seek.level(MID) > 0.1 && seek.level(HIGH) > 0.1);
  assert.equal(seek.level(KICK, 0.49), 0);
  assert.equal(read(0.1).level(MID, 0.2), 0);
});

test('встроенный плеер, отключённая анимация и отсутствие captureStream не затрагивают звук', () => {
  const frame = { track: { kind: 'embed' } };
  assert.equal(attachMotion(frame), undefined);
  const p = { audio: { readyState: 4, src: 'file' }, track: { kind: 'full', download: true } };
  const motion = attachMotion(p);
  assert.equal(motion.frame(true), null);
  assert.equal(p.audio.src, 'file');
  assert.equal(p.audio.crossOrigin, undefined);
  S.still = true;
  try { assert.equal(motion.frame(true), null); }
  finally { S.still = false; motion.stop(); }
});

test('захват работает с копией, блокирует уровни на паузе и освобождает дорожку один раз', t => {
  let closed = 0, released = 0, connected = 0;
  const fft = detector();
  fft.bins[3] = 255;
  const copy = new EventTarget();
  const channel = { stop() { released++; } };
  copy.getTracks = copy.getAudioTracks = () => [channel];
  globalThis.AudioContext = class {
    state = 'running';
    sampleRate = 48000;
    createMediaStreamSource(stream) {
      assert.equal(stream, copy);
      return { connect(node) { assert.equal(node, fft); connected++; }, disconnect() {} };
    }
    createAnalyser() { return fft; }
    async close() { closed++; }
  };
  t.after(() => { delete globalThis.AudioContext; });
  const audio = Object.assign(new EventTarget(), { readyState: 4, captureStream: () => copy, currentTime: 1 });
  const motion = attachMotion({ audio, track: { kind: 'full', download: true } });
  audio.dispatchEvent(new Event('playing'));
  assert.equal(connected, 1);
  assert.ok(motion.frame(true).level(BASS) > 0.9);
  audio.paused = true;
  assert.equal(motion.frame(false), null);
  motion.stop();
  motion.stop();
  audio.dispatchEvent(new Event('playing'));
  assert.deepEqual([connected, closed, released], [1, 1, 1]);
});

test('файловое превью без captureStream проходит обычный офлайн-анализ, без повторного чтения на каждом кадре', async t => {
  const rate = 16000, zero = new Float32Array(rate), bass = zero.slice();
  for (let i = 0; i < 1600; i++) bass[i] = Math.sin(i / 48);
  let decoded = 0;
  const signal = { sampleRate: rate, length: rate, numberOfChannels: 1, getChannelData: ch => ch === 0 ? bass : zero };
  class Node {
    frequency = {};
    Q = {};
    connect(other) { return other; }
    start() {}
  }
  globalThis.OfflineAudioContext = class {
    async decodeAudioData() { decoded++; return signal; }
    async startRendering() { return signal; }
    createBufferSource() { return new Node(); }
    createBiquadFilter() { return new Node(); }
    createChannelMerger() { return new Node(); }
  };
  t.after(() => { delete globalThis.OfflineAudioContext; });
  const audio = { currentTime: 0, duration: 1, readyState: 4 };
  const motion = attachMotion({ audio, track: { kind: 'local' }, file: new Blob(['test']) });
  motion.frame(false);
  await inTurn(() => {});
  assert.ok(motion.frame(false).level(BASS) > 0.5);
  audio.currentTime = 0.8;
  assert.equal(motion.frame(false).level(BASS), 0);
  assert.equal(decoded, 1);
  motion.stop();
  assert.equal(motion.frame(false), null);
});

test('При недоступном спектре волна и пиксели движутся, пауза и отключение эффектов останавливают их', async()=>{
  const {ambientFrame} = await import('../src/pulse.js');
  const p={track:{kind:'preview'}, audio:{currentTime:0,readyState:4}};
  const a=ambientFrame(p,10);
  p.audio.currentTime=1;
  const b=ambientFrame(p,11);
  assert.notEqual(a.band(3),b.band(3));
  assert.notEqual(a.level(KICK),b.level(KICK));
  p.audio.paused=true;
  assert.equal(ambientFrame(p,12),null);
  const widget={track:{kind:'embed'}};
  assert.notEqual(ambientFrame(widget,1).band(0),ambientFrame(widget,2).band(0));
  S.still=true;
  try { assert.equal(ambientFrame(widget,1),null); } finally { S.still=false; }
});
