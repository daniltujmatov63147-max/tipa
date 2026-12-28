import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, weight, artistKey } from '../src/shuffle.js';
import { fixCyrillic, fromFileName, plural, time, mainArtist } from '../src/text.js';
import { encodeWav } from '../src/eq.js';
import { followed } from '../src/news.js';

const NOW = 1.8e12, DAY = 864e5;
const T = (id, o = {}) => ({ id: String(id), title: `t${id}`, artist: `a${id % 5}`, album: '', genre: '', added: NOW - 100 * DAY, plays: 0, skips: 0, lastPlayed: 0, ...o });
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

test('очередь содержит каждый трек ровно один раз', () => {
  const pool = Array.from({ length: 50 }, (_, i) => T(i));
  const q = plan(pool, { now: NOW, rnd: rng(3), library: pool });
  assert.equal(new Set(q.map((x) => x.id)).size, 50);
  assert.equal(q.length, 50);
});

test('один исполнитель почти никогда не идёт подряд', () => {
  const pool = Array.from({ length: 50 }, (_, i) => T(i));
  let repeats = 0;
  for (let s = 1; s <= 40; s++) {
    const q = plan(pool, { now: NOW, rnd: rng(s) }).slice(0, 35).map((x) => artistKey(pool[x.id]));
    repeats += q.filter((a, i) => i && a === q[i - 1]).length;
  }
  assert.ok(repeats < 40 * 35 * 0.03, `повторов ${repeats}`);
});

test('любимые раньше, пропускаемые и только что сыгранные позже', () => {
  assert.ok(weight(T(1, { liked: true }), NOW) > weight(T(1), NOW));
  assert.ok(weight(T(1, { skips: 6, lastPlayed: NOW - 20 * DAY }), NOW) < weight(T(1, { plays: 6, lastPlayed: NOW - 20 * DAY }), NOW) / 3);
  assert.ok(weight(T(1, { plays: 1, lastPlayed: NOW - 60e3 }), NOW) < weight(T(1), NOW) / 10);
  assert.ok(weight(T(1), NOW, { a1: 1 }) < weight(T(1), NOW) / 2);
});

test('в альбом подмешивается похожее, но не чужое', () => {
  const pool = Array.from({ length: 9 }, (_, i) => T(i, { artist: 'Кино', genre: 'Рок' }));
  const lib = [...pool, T(100, { artist: 'Алиса', genre: 'рок' }), T(101, { artist: 'X', genre: 'Джаз' })];
  const q = plan(pool, { library: lib, now: NOW, rnd: rng(1) });
  assert.deepEqual(q.filter((x) => x.added).map((x) => x.id), ['100']);
  assert.equal(q.length, 10);
});

test('чинит кириллицу из windows-1251 и не портит латиницу', () => {
  assert.equal(fixCyrillic('Êèíî'), 'Кино');
  assert.equal(fixCyrillic('Ãðóïïà êðîâè'), 'Группа крови');
  for (const s of ['Beyoncé', 'Mötley Crüe', 'Кино', 'Sigur Rós', '', undefined]) assert.equal(fixCyrillic(s), s);
});

test('название из имени файла', () => {
  assert.deepEqual(fromFileName('03. Кино - Группа крови.mp3'), { artist: 'Кино', title: 'Группа крови' });
  assert.deepEqual(fromFileName('Без_имени.flac'), { artist: '', title: 'Без имени' });
  assert.deepEqual(fromFileName('99.mp3'), { artist: '', title: '99' });
});

test('мелочи', () => {
  assert.equal(plural(1, 'трек', 'трека', 'треков'), '1 трек');
  assert.equal(plural(12, 'трек', 'трека', 'треков'), '12 треков');
  assert.equal(plural(23, 'трек', 'трека', 'треков'), '23 трека');
  assert.equal(time(65), '1:05');
  assert.equal(mainArtist('Баста feat. Guf'), 'Баста');
  for (const s of ['Drift', 'AC/DC', 'Tyler, The Creator']) assert.equal(mainArtist(s), s);
});

test('WAV не клиппует при перегрузе', async () => {
  const buf = await encodeWav([Float32Array.of(0, 2, -2), Float32Array.of(0, 1, -1)], 44100);
  assert.equal(buf.byteLength, 44 + 12);
  assert.deepEqual([...new Int16Array(buf, 44)], [0, 0, 32767, 16383, -32767, -16383]);
});

test('подписки: ручные впереди, скрытые убраны', () => {
  const list = followed([T(1, { artist: 'A' }), T(2, { artist: 'B' }), T(3, { artist: 'B' })], ['Новый'], ['a']);
  assert.deepEqual(list.map((x) => x.name), ['Новый', 'B']);
});
