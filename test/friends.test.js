import test from 'node:test';
import assert from 'node:assert/strict';
import { packLetter, readLetter, letterLink, storedLink, partyLink, readLink, packDrawing, unpackDrawing, simplify } from '../src/letter.js';
import { encodeVoice, decodeVoice, wavOf, secondsOf, RATE } from '../src/voice.js';
import { blank, merge, order, place, step, full, digest, clock, correct, whereNow } from '../src/party-state.js';
import { keysOf, seal, unseal, random, toB64, fromB64 } from '../src/nostr.js';
import { songOf } from '../src/share-songs.js';

const song = (title) => ({ title, artist: 'Каста', duration: 200 });
test('послание доезжает через ссылку целиком', async () => {
  const strokes = [{ c: 2, w: 1, p: [[0, 0], [100, 50], [240, 150]] }];
  const bytes = await packLetter({ title: 'В дорогу', from: 'Данила', note: 'Держи\nкассету', hue: 2, paper: 4, strokes, songs: [song('Вокруг шум'), { ...song('Сочиняй мечты'), url: 'https://music.youtube.com/watch?v=dQw4w9WgXcQ' }], voice: { key: toB64(random(16)), seconds: 4.2 } });
  const link = readLink(`Смотри: ${letterLink(bytes)} вот`);
  const l = await readLetter(fromB64(link.data));
  assert.equal(l.title, 'В дорогу'); assert.equal(l.note, 'Держи\nкассету'); assert.deepEqual(l.strokes, strokes);
  assert.equal(l.songs.length, 2); assert.match(l.songs[1].url, /dQw4w9WgXcQ/); assert.equal(l.voice.seconds, 5);
});
test('чужое в ссылке не проходит', async () => {
  assert.equal(readLink('https://example.com/#other=1'), null);
  assert.equal(readLink('#party=короткий'), null);
  await assert.rejects(readLetter(new Uint8Array([1, 2, 3])));
  const bytes = await packLetter({ title: 'x', from: '', note: '', hue: 99, paper: -1, strokes: [], songs: [{ ...song('y'), url: 'javascript:alert(1)' }] });
  const l = await readLetter(bytes);
  assert.equal(l.hue, 0); assert.equal(l.songs[0].url, undefined);
  assert.deepEqual(readLink(partyLink('AbCdEfGhIjKlMnOp')), { kind: 'party', key: 'AbCdEfGhIjKlMnOp' });
  assert.equal(readLink(storedLink('AbCdEfGhIjKlMnOpQrStUv')).key.length, 22);
});
test('длинный штрих рисунка не рвётся', () => {
  const p = Array.from({ length: 600 }, (_, i) => [i % 240, (i * 7) % 150]);
  const back = unpackDrawing(packDrawing([{ c: 1, w: 0, p }]));
  assert.deepEqual(back[0].p.at(-1), back[1].p[0]); assert.deepEqual(back.at(-1).p.at(-1), p.at(-1));
  assert.equal(simplify([[0, 0], [5, 0.1], [10, 0]]).length, 2);
});
test('голос после сжатия похож на исходный', () => {
  const x = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin(i * 0.1)), b = encodeVoice(x), y = decodeVoice(b);
  assert.equal(secondsOf(b), 1); assert.equal(wavOf(b).size, 44 + RATE * 2);
  let err = 0; for (let i = 200; i < RATE; i++) err += (y[i] / 32767 - x[i] * 1.8) ** 2;
  assert.ok(Math.sqrt(err / RATE) < 0.05);
});
test('узлы видят только шифр', async () => {
  const secret = random(12), a = await keysOf(secret), b = await keysOf(secret), other = await keysOf(random(12));
  const s = await seal(a.key, new TextEncoder().encode('привет'));
  assert.equal(new TextDecoder().decode(await unseal(b.key, s)), 'привет');
  await assert.rejects(unseal(other.key, s)); assert.equal(a.pub, b.pub); assert.notEqual(a.tag, other.tag);
});
const item = (key, o) => ({ key, o, by: 'я', song: song(key) });
const play = (n, by, key) => ({ n, by, key, on: true, pos: 0, t: 1, from: by });
test('в каком бы порядке ни пришли правки, очередь у всех одна', () => {
  const ops = [{ items: [item('aaaa', 1)] }, { items: [item('bbbb', 2)] }, { gone: ['aaaa'] }, { play: play(2, 'x', 'bbbb') }, { play: play(2, 'y', 'cccc') }, { items: [item('cccc', 1.5)] }];
  const a = blank(), b = blank();
  ops.forEach((o) => merge(a, o)); [...ops].reverse().forEach((o) => merge(b, o));
  assert.deepEqual(order(a).map((x) => x.key), ['cccc', 'bbbb']); assert.deepEqual(order(b), order(a)); assert.equal(digest(a), digest(b));
  assert.equal(a.play.by, 'y'); assert.equal(step(a, 1).key, 'bbbb');
  const c = blank(); merge(c, full(a)); assert.equal(digest(c), digest(a)); assert.equal(merge(c, full(a)), false);
  const [x, y] = place(a, 2, true); assert.ok(1.5 < x && x < y && y < 2);
  // Обстановка: побеждает поздний выбор, странное имя не проходит.
  const [r1, r2] = [{ room: { n: 9, by: 'x', id: 'train' } }, { room: { n: 9, by: 'y', id: 'japan' } }];
  merge(a, r1); merge(a, r2); merge(b, r2); merge(b, r1); assert.equal(a.room.id, 'japan'); assert.deepEqual(a.room, b.room); assert.equal(digest(a), digest(b));
  assert.equal(merge(a, { room: { n: 99, by: 'x', id: '<b>' } }), false);
  assert.equal(merge(a, { items: [{ key: 'dddd', o: 1, song: {} }], play: { n: 'x' } }), false);
});
test('часы сверяются, а небольшой сдвиг догоняется скоростью', () => {
  const c = clock(); // у друга часы впереди на 5000 мс
  c.guess('f', 6000, 1150); assert.equal(c.local('f', 6000), 1000); assert.equal(c.knows('f'), false);
  c.learn('f', 1000, 6100, 1200); assert.equal(c.knows('f'), true); assert.equal(c.local('f', 6000), 1000);
  assert.equal(whereNow({ on: true, pos: 10 }, 1000, 3500), 12.5); assert.equal(whereNow({ on: false, pos: 10 }, 0, 9e9), 10);
  assert.equal(correct(2).seek, true); assert.ok(correct(0.3).rate < 1); assert.ok(correct(-0.3).rate > 1); assert.equal(correct(0.01).rate, 1);
});
test('с песней уходит только описание', () => {
  assert.deepEqual(songOf({ id: 'x', title: 'Песня', artist: 'Кто-то', duration: 100.4, fileName: 'secret.mp3', size: 5 }), { title: 'Песня', artist: 'Кто-то', duration: 100 });
});
