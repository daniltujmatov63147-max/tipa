import test from 'node:test';
import assert from 'node:assert/strict';
import { spring } from '../src/morph.js';

const run = (x, v, to, fps, response, damping) => { let max = -9; for (let i = 0; i < fps; i++) { [x, v] = spring(x, v, to, 1 / fps, response, damping); max = Math.max(max, x); } return { x, max }; };
test('пружина доходит до цели и почти не перелетает', () => {
  for (const fps of [30, 60, 120]) { const r = run(0, 0, 1, fps, 0.42, 0.86); assert.ok(Math.abs(r.x - 1) < 0.003 && r.max < 1.02, `${fps}: ${r.x} ${r.max}`); }
});
test('пружина разворачивается на ходу без рывка', () => {
  const [x, v] = spring(0.5, 4, 0, 1 / 120, 0.36, 0.9);
  assert.ok(x > 0.5 && v < 4); // сначала продолжает ехать вперёд, но уже тормозит
  assert.ok(Math.abs(run(0.5, 4, 0, 60, 0.36, 0.9).x) < 0.01);
});
test('подвисший кадр не разгоняет пружину', () => { const [x] = spring(0, 0, 1, 5, 0.42, 0.86); assert.ok(x >= 0 && x <= 1.1); });
