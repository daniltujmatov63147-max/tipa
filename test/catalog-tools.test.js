import test from 'node:test';
import assert from 'node:assert/strict';
import {
  artistGroups, artistId, sameArtist, countText, playsOf, sortTracks,
  translit, otherQueries, matchQuality, artwork, yearNumber,
} from '../src/catalog-tools.js';

const ids = items => items.map(item => item.id);

test('Каталог: сортировка не меняет исходный порядок, числа в названиях сравниваются как числа', () => {
  const items = Object.freeze([
    { id: 1, title: 'Отрывок 10', artist: 'Бета', duration: 70, year: 1991, added: 12 },
    { id: 2, title: 'Отрывок 2', artist: 'Бета', duration: 95, born: 2011, added: 7, liked: true },
    { id: 3, title: 'Отрывок 1', artist: 'Альфа', duration: 75, year: 2010, added: 35 },
    { id: 4, title: 'Отрывок 3', artist: '', duration: 0 },
  ]);
  const expected = {
    added: [3, 1, 2, 4], title: [3, 2, 4, 1], artist: [3, 2, 1, 4], year: [2, 3, 1, 4],
    duration: [1, 3, 2, 4], long: [2, 3, 1, 4], liked: [2, 1, 3, 4], rank: [1, 2, 3, 4],
  };
  for (const [mode, order] of Object.entries(expected)) assert.deepEqual(ids(sortTracks(items, mode)), order, mode);
  assert.deepEqual(ids(sortTracks(items, 'unknown')), [1, 2, 3, 4]);
  assert.deepEqual(ids(items), [1, 2, 3, 4]);
});

test('Каталог: популярность на площадке, личные прослушивания и давность воспроизведения независимы', () => {
  const local = { id: 'a', plays: 4, lastPlayed: 23 };
  const cloud = { id: 'b', source: 'archive', plays: 1000, platformPlays: 0 };
  const hit = { id: 'c', source: 'jamendo', platformPlays: 9999 };
  const items = [local, cloud, hit], stats = { b: { plays: 4, lastPlayed: 30 }, c: { plays: 1, lastPlayed: 81 } };
  assert.equal(playsOf(cloud), 0);
  assert.equal(playsOf(local, stats), 4);
  assert.deepEqual(ids(sortTracks(items, 'plays', stats)), ['b', 'a', 'c']);
  assert.deepEqual(ids(sortTracks(items, 'popular', stats)), ['c', 'b', 'a']);
  assert.deepEqual(ids(sortTracks(items, 'recent', stats)), ['c', 'b', 'a']);
  assert.deepEqual([1, 2, 11, 24].map(countText), ['1 прослушивание', '2 прослушивания', '11 прослушиваний', '24 прослушивания']);
});

test('Каталог: у исполнителя объединяются записи с приглашёнными участниками, без двойного подсчёта', () => {
  const solo = { id: 'a', artist: 'Ёлки', album: 'Лес', cover: true, plays: 2 };
  const guest = { id: 'b', artist: 'елки feat. Сосны', album: 'Лес', plays: 3 };
  const items = [
    { id: 'c', source: 'apple', artist: 'ЁЛКИ', album: 'Лето', art: 'apple', plays: 100 },
    solo, guest, { ...guest },
    { id: 'd', source: 'archive', artist: 'Ёлки', art: 'disc', portrait: 'face' },
    { id: 'e', artist: 'Сосны' }, { id: 'f', artist: '' },
    { id: 'g', artist: 'Various Artists' }, { id: 'h', artist: 'Wikimedia Commons' },
  ];
  assert.ok(sameArtist(solo, guest));
  assert.equal(sameArtist({ artist: '' }, { artist: '' }), false);
  assert.equal(artistId(guest), 'елки');
  const groups = artistGroups(items);
  assert.deepEqual(ids(groups), ['елки', 'сосны']);
  assert.deepEqual(ids(groups[0].tracks), ['c', 'a', 'b', 'd']);
  assert.deepEqual([...groups[0].albums], ['Лето', 'Лес']);
  assert.equal(groups[0].plays, 5);
  assert.equal(groups[0].cover, solo);
  assert.equal(groups[0].art, 'disc');
  assert.equal(groups[0].portrait, 'face');
  assert.deepEqual(ids(artistGroups(items, 'СОСНЫ')), ['сосны', 'елки']);
});

test('Каталог: поиск на латинице, варианты запроса без повторов и служебных приписок', () => {
  assert.equal(translit('Щука, ёж, съезд и юла!'), 'shchuka ezh sezd i yula');
  assert.equal(translit('Тихий дождь'), 'tikhiy dozhd');
  assert.equal(translit('Artist — Звезда 42'), 'artist zvezda 42');
  assert.deepEqual(otherQueries('Тишина — Дождь'), ['Дождь', 'dozhd', 'tishina dozhd']);
  assert.deepEqual(otherQueries('Test (Official Video)'), ['Test']);
  assert.deepEqual(otherQueries('...'), []);
});

test('Каталог: при поиске файла учитываются исполнитель, название, версия и продолжительность', () => {
  const wanted = { artist: 'Тишина', title: 'Дождь', duration: 172 };
  const score = patch => matchQuality({ ...wanted, ...patch }, wanted);
  assert.equal(matchQuality(wanted, null), 0);
  assert.equal(score({}), 10);
  assert.equal(score({ artist: 'Tishina feat. Test', title: 'Dozhd', duration: 175 }), 10);
  assert.equal(score({ title: 'Дождь (Official Audio)' }), 8);
  assert.equal(score({ title: 'Дождь (Live)' }), 4);
  assert.equal(score({ title: 'Дождь — Remix' }), 4);
  assert.equal(score({ duration: 0 }), 9);
  assert.equal(score({ duration: 207 }), 7);
  assert.equal(score({ artist: 'Другая группа' }), 7);
});

test('Каталог: обложки разрешены только на известных HTTPS-хостах, год берётся из даты', () => {
  for (const host of ['is1-ssl.mzstatic.com', 'tile.loc.gov', 'usercontent.jamendo.com', 'archive.org', 'upload.wikimedia.org']) {
    const url = 'https://' + host + '/cover.jpg?size=120';
    assert.equal(artwork(url), url);
  }
  for (const url of ['//archive.org/a', 'http://archive.org/a', 'https://fakearchive.org/a',
    'https://archive.org.example.org/a', 'https://a@tile.loc.gov/a', 'https://archive.org:444/a',
    'javascript:void(0)', 'data:text/plain,empty', '']) assert.equal(artwork(url), '');
  assert.equal(yearNumber('1910-01-03'), 1910);
  assert.equal(yearNumber('Live (2004)'), 2004);
  assert.equal(yearNumber('1231997456'), 0);
  assert.equal(yearNumber('без даты'), 0);
});
