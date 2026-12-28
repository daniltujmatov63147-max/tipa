import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../src/store.js';
import { lookOf } from '../src/years.js';

test('анимация по году песни', () => {
  S.look = 'auto';
  const look = (year, born) => lookOf({ year, born });
  assert.deepEqual([1928, 1965, 1979, 1980, 1989, 1990, 2009, 2010, 2024, 0].map((y) => look(y)),
    ['gramophone', 'gramophone', 'gramophone', 'cassette', 'cassette', 'pixels', 'pixels', 'wave', 'wave', 'wave']);
  assert.equal(look(2015, 1986), 'cassette', 'переиздание');
  assert.equal(look(1988, 0), 'cassette', 'в базе не нашли');
  S.look = 'gramophone';
  assert.equal(look(2024), 'gramophone', 'выбор вручную важнее года');
});
