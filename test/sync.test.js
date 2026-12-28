import test from 'node:test';
import assert from 'node:assert/strict';
import { twins, missing, mergeTrack, mergeAlbum, mergeNews, mergeLists, newCode, cleanCode, showCode } from '../src/sync.js';

const track = (id, more) => ({ id, title: id, artist: 'A', album: '', liked: false, size: 10, fileName: `${id}.mp3`, plays: 0, skips: 0, lastPlayed: 0, ...more });
const lib = (...ts) => new Map(ts.map((t) => [t.id, t]));

test('переносятся только недостающие треки: без копий и без удалённых здесь', () => {
  const local = lib(track('a'), track('b', { fileName: 'Один.mp3' }));
  const remote = [track('a'), track('b2', { fileName: 'один.mp3' }), track('c'), track('d')];
  const same = twins(local, remote);
  assert.deepEqual([...same], [['b2', 'b']]);
  assert.deepEqual(missing(local, remote, new Set(['10|d mp3']), same).map((t) => t.id), ['c']);
});

test('трек: побеждает более поздняя правка, счётчики не уменьшаются', () => {
  const mine = track('a', { at: 5, title: 'Старое', plays: 7 }), theirs = track('a', { at: 9, title: 'Новое', liked: true, plays: 3, skips: 2 });
  assert.deepEqual(mergeTrack(mine, theirs), { title: 'Новое', liked: true, at: 9, skips: 2 });
  assert.deepEqual(mergeTrack(theirs, mine), { plays: 7 });
  assert.equal(mergeTrack(mine, mine), null);
});

test('лайк, поставленный до связи устройств, не теряется', () => {
  assert.deepEqual(mergeTrack(track('a'), track('a', { liked: true })), { liked: true });
  assert.equal(mergeTrack(track('a', { liked: true }), track('a')), null);
});

test('альбом: новый и более поздний принимаются, номера треков переводятся', () => {
  const theirs = { id: 'x', name: 'В дорогу', ids: ['b2', 'c', 'b'], cover: 77, created: 1, at: 9 };
  const same = new Map([['b2', 'b']]);
  assert.deepEqual(mergeAlbum(undefined, theirs, same), { ...theirs, ids: ['b', 'c'], cover: 0 });
  assert.equal(mergeAlbum({ ...theirs, at: 10 }, theirs, same), null);
  assert.equal(mergeAlbum({ ...theirs, at: 3, cover: 5 }, theirs, same).cover, 5);
});

test('после обмена в обе стороны альбом больше не гоняется туда-сюда', () => {
  const a = { id: 'x', name: 'A', ids: ['b2'], cover: 0, created: 1, at: 9 };
  const b = mergeAlbum(undefined, a, new Map([['b2', 'b']]));
  assert.equal(mergeAlbum(a, b, new Map([['b', 'b2']])), null);
});

test('подписки берутся с того устройства, где их меняли последними', () => {
  const mine = { follow: ['A'], muted: [], unseen: ['n'], at: 1 };
  assert.deepEqual(mergeNews(mine, { follow: ['B'], muted: ['A'], at: 2 }), { follow: ['B'], muted: ['A'], unseen: ['n'], at: 2 });
  assert.equal(mergeNews(mine, { follow: [], muted: [] }), null);
});

test('код из девяти цифр читается с пробелами и без', () => {
  for (let i = 0; i < 50; i++) assert.match(newCode(), /^\d{9}$/);
  assert.equal(cleanCode(' 012 345-678 9'), '012345678');
  assert.equal(showCode('012345678'), '012 345 678');
});

test('плейлисты: приезжают новые, побеждает поздняя правка, удалённый здесь не возвращается', () => {
  const a = { id: 'pl-a', updated: 5, added: 1, tracks: [1] }, b = { id: 'pl-b', updated: 2, added: 2, tracks: [] };
  assert.deepEqual(mergeLists([a], [a, b], new Set()), [b, a]);
  assert.equal(mergeLists([a], [a, b], new Set(['pl-b'])), null);
  assert.deepEqual(mergeLists([a], [{ ...a, updated: 9, tracks: [1, 2] }], new Set())[0].tracks, [1, 2]);
  assert.equal(mergeLists([a], [{ ...a, updated: 4 }], new Set()), null);
  assert.equal(mergeLists([a], undefined, new Set()), null);
});
