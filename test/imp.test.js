import test from 'node:test';
import assert from 'node:assert/strict';
import { INK, PARTS } from '../src/imp-art.js';
import { REST, TRICKS, pose } from '../src/imp-pose.js';

test('каждая часть дьяволёнка закрыта, раскрашена известными красками и имеет сустав', () => {
  for (const [id, { pivot, faces }] of Object.entries(PARTS)) {
    assert.equal(pivot.length, 2, id);
    for (const [d, from, to] of faces) {
      assert.match(d, /^(M[-\d. ]+(?:[LC][-\d. ]+)+Z)+$/, `${id}: ${d.slice(0, 30)}`);
      assert.equal(d.match(/\d+/g).length % 2, 0, id);
      for (const c of [from, to]) assert.ok(INK[c] || c.startsWith('#'), `${id}: ${c}`);
    }
  }
});
test('движения идут без скачков во всех занятиях', () => {
  const acts = [undefined, { type: true }, { sing: true }, { float: true }, { drive: true }, { calm: true }, { crank: true }];
  for (const act of acts) {
    let was = null;
    for (let i = 0; i < 60 * 45; i++) {
      const time = i / 60, p = pose({ time, beat: time, run: 1, kick: 0.3, bass: 0.4, mid: 0.4, seed: 1 }, act);
      for (const k of Object.keys(REST)) {
        assert.ok(Number.isFinite(p[k]), k);
        if (was && !['lid', 'bolt', 'jaw'].includes(k)) assert.ok(Math.abs(p[k] - was[k]) < 24, `${JSON.stringify(act)} ${k} ${time.toFixed(2)}: ${was[k]} и ${p[k]}`);
      }
      was = p;
    }
  }
});
test('с пластинкой обе лапы внизу, а когда музыка пошла, он радуется', () => {
  const at = (t) => pose({ time: 1 }, { hold: true }, t);
  assert.ok(at(1.9).upL + at(1.9).foL < 45 && at(1.9).upR + at(1.9).foR < 45);
  assert.ok(at(3.4).foL > 100 && at(3.4).foR > 100 && at(3.4).jaw > 0.8);
  assert.equal(Object.keys(TRICKS).length, 4);
});
