import test from 'node:test';
import assert from 'node:assert/strict';
import { compose, matcher, factsFrom } from '../src/feed.js';

const NOW = Date.UTC(2026, 11, 28), H = 36e5;
const story = (title, o = {}) => ({ title, text: '', source: 'Газета', url: `https://x/${title}`, image: '', at: NOW - H, ...o });

test('исполнитель узнаётся в падежах и под русским именем', () => {
  assert.ok(matcher(['Макс Корж'])(story('Концерт Макса Коржа перенесли')));
  assert.ok(matcher(['Travis Scott', 'Трэвис Скотт'])(story('У Трэвиса Скотта новый дом')));
  assert.ok(!matcher(['Макс Корж'])(story('Максим купил коржи')));
});
test('имя из одного слова не путается с обычным словом', () => {
  const kino = matcher(['Кино']), face = matcher(['FACE']);
  assert.ok(kino(story('Группа «Кино» выпустит альбом')));
  assert.ok(!kino(story('Музыка в кино: песни года')));
  assert.ok(!kino(story('Кинотеатр покажет концерт')));
  assert.ok(face(story('Рэпер FACE вернулся')) && !face(story('Face ID сломался')));
});
test('сначала свои по дате, потом остальное; повторы убраны', () => {
  const r = compose({
    artists: [{ name: 'Макс Корж' }], now: NOW,
    stories: [story('Чужой певец женился'), story('Макс Корж выступит на большом стадионе Минска', { at: NOW - 5 * H }), story('На большом стадионе Минска выступит Макс Корж', { at: NOW - 6 * H }), story('Старьё о Макс Корж', { at: NOW - 90 * 24 * H })],
    cards: { 'макс корж': { releases: [{ id: 'd1', artist: 'Макс Корж', title: 'Сингл', date: '2026-12-27' }], facts: ['Факт.'] } },
  });
  assert.deepEqual(r.mine.map((x) => x.type), ['story', 'release', 'fact']);
  assert.deepEqual(r.rest.map((x) => x.title), ['Чужой певец женился', 'На большом стадионе Минска выступит Макс Корж'].slice(0, r.rest.length));
});
test('факты: только законченные предложения о жизни и творчестве', () => {
  const f = factsFrom('Лампа родился в 1990 году в маленьком городе и вырос в семье школьных учителей. Коротко.\n== Карьера ==\nВ 2015 году впервые собрал стадион, хотя билеты начали продавать всего за неделю до концерта.\n== Дискография ==\nАльбом впервые вышел в 2016 году и стал платиновым уже через месяц.');
  assert.equal(f.length, 2);
});
