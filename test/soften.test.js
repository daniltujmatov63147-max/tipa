import test from 'node:test';
import assert from 'node:assert/strict';
import { brightness, soften, veil } from '../src/soften.js';

const image = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(f(i % w, Math.floor(i / w)), i * 4); return d; };

test('ровный цвет размытие не меняет, и края не темнеют', () => {
  const out = soften(image(12, 9, () => [200, 40, 90, 255]), 12, 9);
  for (let i = 0; i < out.length; i += 4) assert.deepEqual([...out.slice(i, i + 4)], [200, 40, 90, 255]);
});
test('резкая граница становится плавной по обеим осям', () => {
  for (const axis of [0, 1]) {
    const out = soften(image(20, 20, (...p) => (p[axis] < 10 ? [0, 0, 0, 255] : [255, 255, 255, 255])), 20, 20);
    const line = Array.from({ length: 20 }, (_, i) => out[(axis ? i * 20 + 7 : 7 * 20 + i) * 4]);
    assert.ok(line.every((v, i) => !i || v >= line[i - 1]));
    assert.ok(Math.max(...line.slice(1).map((v, i) => v - line[i])) < 70);
    assert.equal(line[0], 0); assert.equal(line[19], 255);
  }
});
test('светлую обложку затемняем сильнее тёмной', () => {
  assert.equal(brightness(image(2, 2, () => [255, 255, 255, 255])).toFixed(3), '1.000');
  assert.ok(veil(1) > veil(0.5) && veil(0.5) > veil(0.1));
  assert.ok(veil(0) >= 0.2 && veil(1) <= 0.75);
});
