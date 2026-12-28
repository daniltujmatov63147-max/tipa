import test from 'node:test';
import assert from 'node:assert/strict';
import { pick, fromLrc, fromWords, finish, cleanTitle } from '../src/lyrics.js';

const rec = (o) => ({ trackName: 'Дом', artistName: 'Лампа', duration: 200, plainLyrics: 'раз\nдва', syncedLyrics: '[00:10.00] раз два\n[00:14.50] три', ...o });
const t = { title: 'Дом', artist: 'Лампа', duration: 200 };

test('название очищается от приписок, но не от версии', () => {
  assert.equal(cleanTitle('Bad Habits (feat. Nobody)'), 'Bad Habits');
  assert.equal(cleanTitle('Teardrop - Remastered 2019'), 'Teardrop');
  assert.equal(cleanTitle('Дом (Remix)'), 'Дом (Remix)');
});
test('исполнитель совпадает и латиницей, и среди нескольких', () => {
  assert.equal(pick([rec({ artistName: 'Lampa' })], t).kind, 'sync');
  assert.equal(pick([rec({ artistName: 'Кто-то, Лампа' })], t).kind, 'sync');
});
test('чужая песня и другая версия не подходят', () => {
  assert.equal(pick([rec({ artistName: 'Фонарь' })], t).kind, 'none');
  assert.equal(pick([rec({ trackName: 'Дом (Live)' })], t).kind, 'none');
  assert.equal(pick([rec()], { ...t, artist: '', duration: 190 }).kind, 'none');
});
test('если длина другая, текст без времени', () => {
  assert.equal(pick([rec({ duration: 215 })], t).kind, 'text');
});
test('инструментал', () => assert.equal(pick([rec({ syncedLyrics: null, plainLyrics: null, instrumental: true })], t).kind, 'instrumental'));

test('LRC: повторы строк, сдвиг, пустые строки', () => {
  const l = fromLrc('[offset:500]\n[00:20.00][00:05.50] припев\n[00:08.00]\n[ar:Лампа]');
  assert.deepEqual(l, [{ t: 5, text: 'припев' }, { t: 7.5, text: '' }, { t: 19.5, text: 'припев' }]);
});
const YAML = `version: '1.0'
metadata:
  title: Дом
lines:
- text: 'don''t stop'
  start_ms: 1000
  end_ms: 2500
  words:
  - text: 'don''t '
    start_ms: 1000
  - text: stop
    start_ms: 1800
- text: "a: \\"b\\""
  start_ms: 12000
  end_ms: 13000
plain: |-
  не сюда
`;
test('слова с собственным временем', () => {
  const l = finish(fromWords(YAML), 20);
  assert.deepEqual(l[0].words, [{ t: 1, end: 1.8, text: "don't " }, { t: 1.8, end: 2.5, text: 'stop' }]);
  assert.equal(l[1].rest, true);
  assert.equal(l[2].words.map((w) => w.text).join(''), 'a: "b"');
  assert.equal(l.length, 3);
});
test('без времени у слов они идут по порядку и не залезают на следующую строку', () => {
  const [a, b] = finish(fromLrc('[00:01.00] раз два три четыре\n[00:02.00] пять'), 10);
  assert.equal(a.words.length, 4);
  assert.ok(a.end <= b.t && a.words.every((w, i) => w.end > w.t && (!i || w.t === a.words[i - 1].end)));
});
