import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { createPokes } = await import('../src/act.js');

function setup() {
  let t = 1000, playing = true, flips = 0, job = null;
  const poke = createPokes(() => { playing = !playing; flips++; }, { now: () => t, later: (f, ms) => { job = { f, at: t + ms }; return job; }, cancel: () => { job = null; }, react: () => false });
  const go = (ms) => { t += ms; if (job && job.at <= t) { const f = job.f; job = null; f(); } };
  return { poke, go, get playing() { return playing; }, get flips() { return flips; } };
}
test('одно нажатие ставит на паузу сразу, следующее включает', () => {
  const s = setup();
  s.poke(); assert.equal(s.playing, false);
  s.go(900); s.poke(); assert.equal(s.playing, true);
});
test('два подряд: пауза и снова играет', () => {
  const s = setup();
  s.poke(); s.go(200); s.poke(); s.go(500);
  assert.equal(s.playing, true); assert.equal(s.flips, 2);
});
test('серия быстрых нажатий не дёргает музыку', () => {
  for (const n of [3, 4, 5, 9, 12]) {
    const s = setup();
    for (let i = 0; i < n; i++) { s.poke(); s.go(130); }
    s.go(2000);
    assert.equal(s.playing, true, `${n}`); assert.equal(s.flips, 2, `${n}`);
  }
});
