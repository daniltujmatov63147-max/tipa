import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { createElement: () => ({ setAttribute() {}, addEventListener() {} }), body: { append() {} }, addEventListener() {} };
globalThis.addEventListener = () => {};
const { envelope } = await import('../src/pulse.js');

test('свечение вспыхивает на ударах баса и гаснет между ними', () => {
  const rate = 8000, s = new Float32Array(rate * 240);
  for (let i = 0; i < s.length; i++) { const t = (i / rate) % 0.5; s[i] = Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t * 14); }
  const e = envelope(s, rate);
  const hit = e[Math.round(30 * 230.04)], rest = e[Math.round(30 * 230.42)];
  assert.ok(hit > 150 && rest < 40, `${hit} ${rest}`);
});
test('тишина не даёт свечения', () => assert.equal(Math.max(...envelope(new Float32Array(8000), 8000)), 0));
