import test from 'node:test';
import assert from 'node:assert/strict';
import { packOnline, packQueue, unpack, whereIs } from '../src/handoff-state.js';

const lib = (n, pre) => new Map(Array.from({ length: n }, (_, i) => [`${pre}${i}`, { id: `${pre}${i}`, size: 1000 + i, fileName: `Песня ${i}.mp3`, title: `Песня ${i}`, artist: `Певец ${i % 7}` }]));
const wire = (x) => JSON.parse(JSON.stringify(x));

test('очередь собирается из своих файлов, хотя номера у песен другие', () => {
  const pc = lib(30, 'a'), phone = lib(30, 'b'), rows = [...pc.keys()].map((id) => ({ id }));
  const got = unpack(wire(packQueue(rows, 12, pc, { ids: [...pc.keys()], title: 'Медиатека' })), phone);
  assert.equal(got.queue[got.qi].id, 'b12');
  assert.deepEqual(got.queue.map((q) => q.id), [...phone.keys()]);
  assert.equal(got.ctx.ids.length, 30);
});
test('песню, которой на втором устройстве нет, ищем по названию', () => {
  const pc = lib(10, 'a'), phone = lib(10, 'b');
  phone.delete('b4'); phone.delete('b6');
  const got = unpack(wire(packQueue([...pc.keys()].map((id) => ({ id })), 4, pc, { ids: ['a4', 'a5'], title: 'Альбом' })), phone);
  assert.equal(got.queue[got.qi].online.title, 'Песня 4');
  assert.equal(got.queue[got.qi + 1].id, 'b5');
  assert.equal(got.queue[got.qi + 2].online.title, 'Песня 6');
  assert.deepEqual(got.ctx.ids, ['b5']);
});
test('огромная очередь влезает в одну записку, нынешняя песня на месте', () => {
  const pc = lib(9000, 'a'), m = packQueue([...pc.keys()].map((id) => ({ id })), 4000, pc, { ids: [...pc.keys()], title: 'Всё' });
  assert.ok(Buffer.byteLength(JSON.stringify(m)) < 33000);
  const got = unpack(wire(m), pc);
  assert.equal(got.queue[got.qi].id, 'a4000');
  assert.ok(got.queue.length > 1000);
});
test('онлайн-очередь', () => {
  const list = Array.from({ length: 5 }, (_, i) => ({ id: `x:${i}`, title: `T${i}`, artist: '', source: 'x' }));
  const got = unpack(wire(packOnline(list, 3, 'Из поиска')), new Map());
  assert.equal(got.list[got.index].id, 'x:3');
  assert.equal(got.title, 'Из поиска');
});
test('битая записка не ломает', () => {
  for (const m of [null, {}, { q: 5 }, { q: [], i: 0 }, { w: [{}], i: 0 }, { q: [0, { o: 3 }], i: 1 }]) assert.equal(unpack(m, new Map()), null);
});
test('место в песне: играющая идёт, остановленная стоит, пропавшая не убегает', () => {
  const m = { at: 1000, pos: 10, dur: 200, on: 1 };
  assert.deepEqual(whereIs(m, 6000), { on: true, pos: 15 });
  assert.deepEqual(whereIs({ ...m, on: 0 }, 6000), { on: false, pos: 10 });
  assert.deepEqual(whereIs(m, 600000), { on: false, pos: 10 });
  assert.equal(whereIs(m, 66000, 60000).pos, 15);
});
