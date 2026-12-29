import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, heldLimit } from '../src/shuffle.js';

const NOW = 1.8e12;
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
const make = (spec) => Object.entries(spec).flatMap(([m, n]) => Array.from({ length: n }, (_, i) => ({ id: m + i, m, title: m + i, artist: `a${i % 9}`, album: '', genre: '', added: 0, plays: 1, skips: 0, lastPlayed: 0 })));
const run = (pool, o = {}) => { const by = new Map(pool.map((t) => [t.id, t])); return plan(pool, { now: NOW, moodOf: (t) => t.m, hour: 14, ...o }).map((x) => ({ ...x, m: by.get(x.id).m })); };
const runs = (q) => q.reduce((a, x) => { if (a.at(-1)?.m === x.m) a.at(-1).n++; else a.push({ m: x.m, n: 1 }); return a; }, []);

test('шаффл: по пять качовых и по пять грустных, поровну до конца', () => {
  for (let s = 1; s < 30; s++) {
    const q = run(make({ up: 50, low: 50 }), { rnd: rng(s) });
    assert.equal(new Set(q.map((x) => x.id)).size, 100);
    assert.ok(runs(q).every((r) => r.n === 5), JSON.stringify(runs(q)));
  }
});

test('грустные не копятся в конце, даже когда их мало или много', () => {
  for (const spec of [{ up: 70, low: 20 }, { up: 15, low: 60, mid: 25 }, { up: 33, low: 41, mid: 26 }]) for (let s = 1; s < 20; s++) {
    const pool = make(spec), q = run(pool, { rnd: rng(s) }), share = spec.up / pool.length;
    const tail = q.slice(-Math.round(pool.length / 2)).filter((x) => x.m === 'up').length / Math.round(pool.length / 2);
    assert.ok(Math.abs(tail - share) < 0.16, `${JSON.stringify(spec)} ${tail} ${share}`);
  }
});

test('после качового трека идут качовые, пока их не станет пять, потом настроение меняется', () => {
  const pool = make({ up: 30, low: 30, mid: 20 }), first = pool[0];
  for (let s = 1; s < 30; s++) {
    const q = run(pool.slice(1), { rnd: rng(s), recent: [first] });
    assert.equal(runs(q)[0].m, 'up');
    assert.equal(runs(q)[0].n, 4, JSON.stringify(runs(q).slice(0, 4)));
  }
});

test('диджей держит настроение от трёх до семи треков и всё время его меняет', () => {
  const lengths = new Set();
  for (let s = 1; s < 40; s++) {
    const q = run(make({ up: 60, mid: 60, low: 60 }), { rnd: rng(s), dj: true, limit: 40 });
    const r = runs(q);
    assert.ok(q.length <= 40 && q[0].say);
    r.slice(0, -1).forEach((x) => { assert.ok(x.n >= 3 && x.n <= 7); lengths.add(x.n); });
    assert.equal(new Set(q.map((x) => x.id)).size, q.length);
  }
  assert.ok(lengths.size >= 4);
});

test('«сменить настроение»: диджей уходит от текущего', () => {
  for (let s = 1; s < 30; s++) assert.notEqual(run(make({ up: 40, low: 40 }), { rnd: rng(s), dj: true, avoid: 'up' })[0].m, 'up');
});

test('пока настроения неизвестны, всё работает как раньше', () => {
  const pool = make({ up: 20 }).map((t) => ({ ...t, m: '' }));
  assert.equal(run(pool, { rnd: rng(2) }).length, 20);
  assert.ok(run(pool, { rnd: rng(2) }).every((x) => !x.turn));
});

test('по звуку: плотные удары качают, тихий тон грустный', async () => {
  const { features, RATE } = await import('../src/features.js');
  const { score, cuts, moodBy } = await import('../src/feel.js');
  const n = RATE * 20, r = rng(5);
  const drums = Float32Array.from({ length: n }, (_, i) => { const p = (i % (RATE / 2)) / RATE, h = (i % (RATE / 8)) / RATE; return 0.7 * Math.sin(2 * Math.PI * 60 * p) * Math.exp(-p * 9) + 0.35 * (r() * 2 - 1) * Math.exp(-h * 45) + 0.1 * Math.sin(i * 0.12); });
  const pad = Float32Array.from({ length: n }, (_, i) => 0.12 * (Math.sin((2 * Math.PI * 220 * i) / RATE) + Math.sin((2 * Math.PI * 262 * i) / RATE)) * (0.6 + 0.4 * Math.sin(i / RATE)));
  const a = features(drums), b = features(pad);
  assert.ok(score(a) > score(b) + 0.4, `${score(a)} ${score(b)}`);
  assert.ok(Math.abs(Math.log2(a.bpm / 120) - Math.round(Math.log2(a.bpm / 120))) < 0.03, `темп ${a.bpm}`);
  assert.equal(features(new Float32Array(n)), null);
  const c = cuts(Array.from({ length: 50 }, (_, i) => i / 50));
  assert.equal(moodBy(null, c), '');
  assert.equal(moodBy(0.9, c), 'up');
  assert.equal(moodBy(0.05, c), 'low');
});

test('одинаковые блоки не стоят рядом, и хвост не из одного настроения', async () => {
  const { plan } = await import('../src/shuffle.js');
  const longest = (s) => Math.max(...s.match(/(.)\1*/g).map((x) => x.length));
  for (const [up, mid, low] of [[14, 0, 14], [12, 2, 14], [30, 20, 30], [40, 5, 35]]) for (let seed = 1; seed <= 60; seed++) {
    const pool = ['u'.repeat(up), 'm'.repeat(mid), 'l'.repeat(low)].join('').split('').map((m, i) => ({ id: m + i, title: `${i}`, artist: `a${i % 9}`, genre: '' }));
    const moodOf = (t) => ({ u: 'up', m: 'mid', l: 'low' })[t.id[0]];
    const line = (dj) => plan(pool, { moodOf, dj, rnd: rng(seed), hour: 23 }).map((x) => x.id[0]).join('');
    const a = line(false), b = line(true);
    assert.equal(a.length, pool.length);
    assert.ok(longest(a) <= 6, `шаффл ${up}/${mid}/${low}: ${a}`);
    assert.ok(longest(b) <= 9, `диджей ${up}/${mid}/${low}: ${b}`);
  }
});

/* ---------- Настроение, которое выбрали сами ---------- */
const scale = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, e: i / (n - 1), title: `t${i}`, artist: `a${(i * 7) % 11}`, album: '', genre: '', added: 0, plays: 1, skips: 0, lastPlayed: 0 }));
const held = (pool, hold, o = {}) => plan(pool, { now: NOW, dj: true, hold, energy: (t) => t.e, limit: 12, ...o });
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const es = (pool, q) => q.map((x) => pool.find((t) => t.id === x.id).e);

test('четыре настроения подбирают разную музыку', () => {
  const pool = scale(80), avg = {};
  for (const m of ['low', 'mid', 'lift', 'fire']) avg[m] = mean(Array.from({ length: 30 }, (_, s) => mean(es(pool, held(pool, m, { rnd: rng(s + 1) })))));
  assert.ok(avg.low < 0.2 && avg.fire > 0.8, JSON.stringify(avg));
  assert.ok(avg.mid > 0.4 && avg.mid < 0.6 && avg.lift > avg.mid + 0.08 && avg.fire > avg.lift + 0.1, JSON.stringify(avg));
});
test('«Поднимаю настроение» разгоняется от трека к треку, даже после грустного', () => {
  const pool = scale(80), rows = Array.from({ length: 30 }, (_, s) => es(pool, held(pool.slice(1), 'lift', { rnd: rng(s + 1), recent: [pool[0]] })));
  assert.ok(mean(rows.map((r) => mean(r.slice(0, 3)))) + 0.15 < mean(rows.map((r) => mean(r.slice(-3)))));
});
test('подходящих мало: диджей добирает близкие и не повторяется', () => {
  const pool = scale(24);
  for (let s = 1; s < 20; s++) {
    const got = es(pool, held(pool, 'low', { rnd: rng(s) }));
    assert.equal(new Set(got).size, 12);
    assert.ok(Math.max(...got) < 0.8, String(got));
  }
});
test('шаффл держит выбранное настроение так же, как диджей', () => {
  const pool = scale(80);
  for (let s = 1; s < 20; s++) {
    const low = held(pool, 'low', { rnd: rng(s), dj: false }), fire = held(pool, 'fire', { rnd: rng(s), dj: false });
    assert.ok(mean(es(pool, low)) < 0.25 && mean(es(pool, fire)) > 0.75);
    assert.equal(low[0].say, 'Время погрустить');
    assert.ok(!low.some((x) => x.turn));
  }
});
test('очередь под настроение не длиннее, чем подходящих треков', () => {
  assert.equal(heldLimit(scale(300), 'fire', (t) => t.e), 25);
  assert.equal(heldLimit(scale(40), 'fire', (t) => t.e), 12);
  assert.equal(heldLimit(scale(10), 'fire', () => null), 5);
});
