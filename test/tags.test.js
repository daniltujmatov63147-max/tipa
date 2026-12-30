import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fill, readTags, V } from '../src/tags.js';

test('жанр, номер, диск и год читаются из настоящего файла', async () => {
  const f = await readTags(new Blob([readFileSync(new URL('./tags.mp3', import.meta.url))], { type: 'audio/mpeg' }));
  assert.deepEqual([f.title, f.artist, f.album, f.genre, f.no, f.disc, f.year], ['T', 'X', 'A', 'Поп', 3, 2, 1999]);
});
test('у загруженных песен дополняется только пустое', () => {
  const f = { genre: 'Поп', no: 3, disc: 1, year: 1999, artist: 'X' };
  assert.deepEqual(fill({ genre: '', no: 0, disc: 0, year: 2011, artist: 'Y' }, f), { tags: V, genre: 'Поп', no: 3, disc: 1, year: 1999 });
  assert.deepEqual(fill({ genre: 'Рок', no: 1, disc: 1, year: 1990, artist: '', at: 5 }, f), { tags: V });
  assert.deepEqual(fill({}, {}), { tags: V });
});
