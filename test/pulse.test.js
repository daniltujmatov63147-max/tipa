import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ setAttribute() {}, addEventListener() {} }), body: { append() {} }, addEventListener() {} };
globalThis.addEventListener = () => {};
const { features, FPS, KICK, BASS } = await import('../src/pulse.js');
const { height } = await import('../src/wave.js');

const RATE = 8000, quiet = new Float32Array(RATE * 240);
const kicks = (bpm) => Float32Array.from(quiet, (_, i) => { const t = (i / RATE) % (60 / bpm); return Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t * 14); });
const peaks = (env, channel) => { let n = 0; for (let i = 4; i < env.length; i += 4) if (env[i + channel] >= 90 && env[i - 4 + channel] < 90) n++; return n; };

test('каждый удар бочки виден, и к концу трека не отстаёт', async () => {
  const env = await features(kicks(120), quiet, quiet, RATE);
  const kick = (s) => Math.max(...[0, 1, 2, 3].map((i) => env[(FPS * s + i) * 4 + KICK]));
  assert.ok(kick(230) > 200 && kick(230.3) < 40, `${kick(230)} ${kick(230.3)}`);
  assert.ok(Math.abs(peaks(env, KICK) - 480) <= 1, String(peaks(env, KICK)));
});
test('быстрый трек даёт больше ударов', async () => {
  assert.ok(Math.abs(peaks(await features(kicks(170), quiet, quiet, RATE), KICK) - 680) <= 1);
});
test('ровный гул двигает бас, но не бочку', async () => {
  const hum = Float32Array.from(quiet, (_, i) => (i > RATE * 60 ? Math.sin((2 * Math.PI * 50 * i) / RATE) : 0));
  const env = await features(hum, quiet, quiet, RATE), i = FPS * 120 * 4;
  assert.ok(env[i + BASS] > 200 && env[i + KICK] < 40, `${env[i + BASS]} ${env[i + KICK]}`);
});
test('тишина даёт ровную линию', async () => {
  assert.equal((await features(quiet, quiet, quiet, RATE)).some(Boolean), false);
  assert.ok(Math.abs(height(0.3, () => 0, 5)) === 0);
});
test('удар поднимает середину сейчас, а до края добегает позже', async () => {
  const ago = (s) => (ch, back = 0) => (ch === KICK && Math.abs(back - s) < 0.05 ? 1 : 0);
  assert.ok(height(0, ago(0), 0) > 0.6);
  const reach = (s) => Math.max(...Array.from({ length: 200 }, (_, i) => i / 200).filter((u) => Math.abs(height(u, ago(s), 0)) > 0.05));
  assert.ok(reach(0.5) > reach(0.2));
});
