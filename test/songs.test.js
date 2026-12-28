import test from 'node:test';
import assert from 'node:assert/strict';
import { collect } from '../src/playlist-model.js';

test('общий список: файл занимает место песни, повторы из двух плейлистов не двоятся', () => {
  const files = [{ id: 'f', title: 'Лёд', artist: 'Группа', duration: 200 }];
  const a = { title: 'Лед', artist: 'Группа', duration: 180, key: '1' }, b = { title: 'Б', artist: 'Группа', key: '2' }, c = { title: 'В', artist: 'Группа', key: '3' };
  const out = collect(files, [{ tracks: [a, b] }, { tracks: [b, c] }], [{ ...c, id: 'audius:1' }]);
  assert.deepEqual(out.map((t) => t.title), ['Б', 'В']);
  assert.ok(out.every((t) => t.online) && out[0].added > out[1].added && out[0].added < 0);
});
