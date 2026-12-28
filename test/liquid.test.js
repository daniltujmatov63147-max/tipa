import test from 'node:test';
import assert from 'node:assert/strict';
import { placeAt, indexAt } from '../src/drop.js';

const rects = [{ x: 0, w: 80 }, { x: 80, w: 100 }, { x: 180, w: 140 }];
test('капля стоит ровно под пунктом и растягивается между ними', () => {
  rects.forEach((r, i) => assert.deepEqual(placeAt(rects, i), r));
  assert.deepEqual(placeAt(rects, 1.5), { x: 130, w: 120 });
});
test('точка под пальцем и место капли обратны друг другу', () => {
  for (const p of [0, 0.3, 1, 1.7, 2]) { const { x, w } = placeAt(rects, p); assert.ok(Math.abs(indexAt(rects, x + w / 2) - p) < 0.001, String(p)); }
});
test('за край капля почти не выезжает', () => { assert.ok(indexAt(rects, -500) >= -0.12); assert.ok(indexAt(rects, 900) <= 2.12); });
