import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artistOf, blend, hash, lookup, pack, songOf, table } from '../src/known.js';
import { place } from '../src/feel.js';

const row = (key, v, c) => [hash(key), v, c];
const find = table(pack([row(songOf(artistOf('Земфира'), 'Хочешь?'), 0.1, 0.9), row(`@${artistOf('Земфира')}`, 0.3, 0.4), row(songOf('x', 'y'), 1, 1)]));

test('песня находится при другом написании, иначе решает исполнитель, чужих не подставляем', () => {
  for (const t of [{ artist: 'Земфира', title: 'Хочешь?' }, { artist: 'Zemfira', title: 'хочешь (Official Audio)' }, { artist: 'Земфира, Кто-то', title: 'Хочешь? (feat. Кто-то)' }]) {
    assert.ok(Math.abs(lookup(find, t).v - 0.1) < 0.01, t.artist + t.title);
  }
  assert.ok(Math.abs(lookup(find, { artist: 'Земфира', title: 'Искала' }).v - 0.3) < 0.01);
  assert.ok(lookup(find, { artist: 'Земфира', title: 'Хочешь? (Remix)' }).c < 0.5);
  assert.equal(lookup(find, { artist: 'Другой', title: 'Хочешь?' }), null);
  assert.equal(lookup(find, { artist: '', title: 'Хочешь?' }), null);
});
test('испорченная таблица не читается', () => assert.throws(() => table(new ArrayBuffer(8).slice(0, 7))));
test('известной песне верим больше, чем звуку, неизвестную слышим', () => {
  assert.ok(blend(0.8, null) > 0.6 && blend(0, null) > blend(0, { v: 0.05, c: 0.9 }));
  assert.equal(blend(null, null), null);
  assert.ok(blend(0.8, { v: 0.05, c: 0.9 }) < 0.2);
  assert.ok(blend(0.8, { v: 0.05, c: 0.1 }) > 0.55);
  assert.equal(blend(null, { v: 0.1, c: 0.1 }), null);
});
test('весёлая песня не считается грустной, даже если остальные ещё веселее', () => {
  const all = [0.6, 0.7, 0.8, 0.9];
  assert.ok(place(0.6, all) > 0.28 && place(0.9, all) === 1);
  assert.ok(place(0.3, [0.1, 0.2, 0.3]) <= 0.6);
});
test('в таблице известные песни стоят на своих местах', () => {
  const b = readFileSync(new URL('../public/moods.bin', import.meta.url)), real = table(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const v = (artist, title) => lookup(real, { artist, title }).v;
  assert.ok(v('Adele', 'Someone Like You') < 0.3 && v('Pharrell Williams', 'Happy') > 0.7);
  assert.ok(v('Lil Peep', 'The Brightside') < v('Travis Scott', 'goosebumps'));
});
