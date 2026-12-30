import test from 'node:test';
import assert from 'node:assert/strict';
import { addTo, checkMonth, dayOf, newMonth, songKey, sum } from '../src/diary.js';
import { codeFrom, compare, decode, encode, genreId, genreOfAlbums, profile } from '../src/taste.js';
import { ofDay, recall, seasons, shift } from '../src/memories.js';
import { award, birthdayToday, DECADES, progress } from '../src/award-rules.js';

const song = (artist, title, more) => ({ id: `${artist}-${title}`, artist, title, plays: 0, ...more });
const play = (t, day, n = 1, hour = 12) => Array.from({ length: n }, () => ({ day: day.slice(8), hour, sec: 200, play: true, key: songKey(t), title: t.title, artist: t.artist }));
const diary = (list, dev = 'dev1') => {
  const m = new Map();
  for (const [t, day, n, hour] of list) { const k = day.slice(0, 7); m.set(k, addTo(m.get(k) || newMonth(dev, k), play(t, day, n, hour))); }
  return [...m.values()];
};
const a = song('Каста', 'Вокруг шум'), b = song('Кино', 'Группа крови');

test('дневники двух устройств складываются, а не затирают друг друга', () => {
  const log = sum([...diary([[a, '2026-12-30', 2]]), ...diary([[a, '2026-12-30', 1], [b, '2026-12-30', 1, 2]], 'dev2')]);
  assert.equal(log.days.get('2026-12-30').p.get(songKey(a)), 3);
  assert.equal(log.seconds, 800);
  assert.equal(log.night, 200);
});
test('старое время считается один раз на все устройства', () => {
  const [x] = diary([[a, '2026-12-30', 1]]), [y] = diary([[a, '2026-12-30', 1]], 'dev2');
  assert.equal(sum([{ ...x, base: 1000 }, { ...y, base: 900 }]).seconds, 1400);
});
test('месяц со второго устройства проверяется', () => {
  const [m] = diary([[a, '2026-12-30', 2]]);
  assert.deepEqual(checkMonth(JSON.parse(JSON.stringify(m))).days, m.days);
  for (const bad of [null, {}, { ...m, id: 'x' }, { ...m, days: null }]) assert.equal(checkMonth(bad), null);
});

const songs = [{ artist: 'Каста', w: 9, genre: 'rap', energy: 0.7, bpm: 92 }, { artist: 'Кино', w: 4, genre: 'rock', energy: 0.5, bpm: 120 }, { artist: 'TheFatRat', w: 2, genre: 'electronic', energy: 0.8, bpm: 128 }];
test('ДНК переживает дорогу в ссылке', () => {
  const p = profile(songs, [0, 0, 5, 10], 'Данила'), q = decode(codeFrom(`https://site/tipa/#dna=${encode(p)}`));
  assert.equal(q.name, 'Данила');
  assert.deepEqual(q.genres.map((g) => g.id), ['rap', 'rock', 'electronic']);
  assert.deepEqual(q.artists.map((x) => x.h), p.artists.map((x) => x.h));
  assert.ok(Math.abs(q.energy - p.energy) < 0.01 && Math.abs(q.bpm - p.bpm) < 1);
  assert.equal(q.hours[3], 1);
});
test('испорченная ссылка не открывается', () => {
  const code = encode(profile(songs));
  assert.equal(decode(code.slice(0, -4)), null);
  assert.equal(decode((code[0] === 'A' ? 'B' : 'A') + code.slice(1)), null);
  assert.equal(codeFrom('привет'), '');
});
test('пустая медиатека тоже кодируется', () => {
  const q = decode(encode(profile([])));
  assert.deepEqual([q.artists, q.genres, q.energy, q.bpm, q.hours], [[], [], null, null, null]);
  assert.equal(compare(q, q).score, null);
});
test('совместимость: с собой 100, одинакова для обоих, чужой вкус дальше близкого', () => {
  const via = (s, h) => decode(encode(profile(s, h)));
  const me = via(songs, [1, 2, 3]), close = via([...songs.slice(0, 2), { artist: 'Баста', w: 9, genre: 'rap', energy: 0.65, bpm: 95 }], [1, 2, 3]);
  const far = via([{ artist: 'Бах', w: 5, genre: 'classical', energy: 0.1, bpm: 70 }], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4]);
  assert.equal(compare(me, me).score, 100);
  assert.equal(compare(me, close).score, compare(close, me).score);
  assert.ok(compare(me, close).score > 50 && compare(me, far).score < 15);
  assert.equal(compare(me, close).common.length, 2);
});
test('жанр узнаётся из разных тегов', () => {
  assert.deepEqual(['Русский рэп', 'Hip-Hop', 'Grunge', 'Drum & Bass', 'Phonk', 'Disco', 'Trip'].map(genreId), ['rap', 'rap', 'alternative', 'dnb', 'trap', 'funk', '']);
  assert.equal(genreOfAlbums([{ genre_id: 116 }, { genre_id: 116 }, { genre_id: 132 }, { genre_id: -1 }]), 'rap');
});

const now = new Date(2026, 11, 30, 12);
test('сезоны: в декабре последним закончилась осень, лето перед ней', () => {
  assert.deepEqual(seasons(now).slice(0, 2).map((s) => [s.from, s.to, s.text]), [['2026-09-01', '2026-11-30', 'прошлой осенью'], ['2026-06-01', '2026-08-31', 'прошлым летом']]);
  assert.deepEqual([seasons(new Date(2027, 0, 5))[0].from, seasons(new Date(2027, 2, 5))[0].from, seasons(new Date(2027, 2, 5))[0].to], ['2026-09-01', '2026-12-01', '2027-02-28']);
});
test('ровно год назад, прошлым летом и 183 дня', () => {
  const quiet = song('Сплин', 'Выхода нет', { plays: 8, lastPlayed: +now - 183 * 864e5 });
  const log = sum(diary([[a, '2025-12-30', 2], [b, '2026-07-10', 6]]));
  const texts = recall({ log, tracks: [a, b, quiet], now }).map((x) => x.text);
  assert.deepEqual(texts, ['Ровно год назад ты слушал эту песню', 'Эта песня была твоей любимой прошлым летом', 'Ты не включал этот трек уже 183 дня']);
});
test('ничего не выдумывает, когда вспоминать нечего', () => {
  assert.deepEqual(recall({ log: sum([]), tracks: [a, b], now }), []);
  assert.equal(ofDay([], now), null);
});
test('31 марта месяц назад это конец февраля', () => {
  const log = sum(diary([[a, '2027-02-28', 1]]));
  assert.match(recall({ log, tracks: [a], now: new Date(2027, 2, 31, 9) })[0].text, /месяц назад/);
});
test('своя запись всплывает через год раньше остального', () => {
  const memos = [{ id: 'm', key: songKey(b), title: b.title, artist: b.artist, added: +new Date(2025, 11, 30, 23) }];
  assert.equal(recall({ log: sum(diary([[a, '2025-12-30', 2]])), tracks: [a, b], memos, now })[0].kind, 'memo');
});
test('сдвиг вкуса считается, только когда данных хватает', () => {
  const of = { now, genreOf: (k) => (k === songKey(a) ? 'rap' : 'rock'), energyOf: () => 0.5 };
  assert.equal(shift(sum(diary([[a, '2026-12-20', 30]])), of), null);
  const s = shift(sum(diary([[b, '2026-11-15', 30], [a, '2026-12-20', 30]])), of);
  assert.deepEqual([s.is, s.was, s.newcomers], ['Каста', 'Кино', ['Каста']]);
  assert.deepEqual(s.moves.map((m) => [m.id, m.was, m.now]).sort(), [['rap', 0, 1], ['rock', 1, 0]]);
});

test('награды считаются по дневнику и медиатеке', () => {
  const heard = Array.from({ length: 100 }, (_, i) => song(`Артист ${i}`, 'Песня', { plays: 1, year: 1970 + (i % 5) * 10 }));
  const p = progress({ log: { ...sum([]), seconds: 100 * 3600, night: 3599 }, tracks: heard, yearOf: (t) => t.year });
  assert.deepEqual([p.gold.done, p.moon.done, p.artists.done, p.retro.done], [true, false, true, true]);
  assert.equal(p.retro.now, DECADES);
  assert.equal(progress({ log: sum([]), tracks: heard.map((t) => ({ ...t, plays: 0 })), yearOf: (t) => t.year }).artists.now, 0);
});
test('новая награда выдаётся один раз', () => {
  const p = { gold: { done: true }, moon: { done: false } };
  assert.deepEqual(award({}, p, 5), { all: { gold: 5 }, fresh: ['gold'] });
  assert.deepEqual(award({ gold: 5 }, p, 9).fresh, []);
});
test('день рождения, в том числе 29 февраля', () => {
  assert.ok(birthdayToday('12-30', now));
  assert.ok(!birthdayToday('', now));
  assert.ok(birthdayToday('02-29', new Date(2027, 1, 28)) && !birthdayToday('02-29', new Date(2028, 1, 28)) && birthdayToday('02-29', new Date(2028, 1, 29)));
  assert.equal(dayOf(now), '2026-12-30');
});
