import test from 'node:test';
import assert from 'node:assert/strict';
import { searchArchive } from '../src/search-archive.js';

const zero = 'https://creativecommons.org/publicdomain/zero/1.0/';
const pd = 'http://creativecommons.org/publicdomain/mark/1.0/';
const item = (files, meta = {}) => ({
  metadata: { licenseurl: zero, mediatype: 'audio', creator: ['Тест', 'Лето'], title: 'Альбом', ...meta }, files,
});
const ok = (payload) => ({ ok: true, json: async () => payload });
function fake(t, items, ids = Object.keys(items)) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const u = new URL(url);
    calls.push({ u, opts });
    if (u.pathname === '/advancedsearch.php') return ok({ response: { docs: ids.map(identifier => ({ identifier })) } });
    const value = items[u.pathname.slice('/metadata/'.length)];
    if (typeof value === 'function') return value();
    return value ? ok(value) : { ok: false, status: 404 };
  });
  return calls;
}

test('Archive: выбирает нужную запись из альбома и одну кодировку, сохраняет точный адрес', async t => {
  const calls = fake(t, { summer: item([
    { name: 'Café/1.flac', artist: 'Лето', title: 'Гроза', length: '3:05.25' },
    { name: 'Café/1 #2.mp3', original: 'Café/1.flac' },
    { name: '02.MP3', title: 'Солнце' },
  ], { title: 'Гроза' }) });
  const signal = new AbortController().signal;
  const tracks = await searchArchive('Лето — гроза', signal);
  assert.deepEqual(tracks, [{
    id: 'archive:summer:Caf%C3%A9/1%20%232.mp3', source: 'archive', title: 'Гроза', artist: 'Лето', art: '',
    page: 'https://archive.org/details/summer', stream: 'https://archive.org/download/summer/Caf%C3%A9/1%20%232.mp3',
    duration: 185.25, license: 'CC0', download: true, kind: 'full', filename: '1 #2.mp3', mime: 'audio/mpeg',
  }]);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ u, opts }) => u.origin === 'https://archive.org' && opts.signal === signal && opts.mode === 'cors'));
  assert.match(calls[0].u.searchParams.get('q'), /licenseurl:.*"Лето" AND "гроза"/);
  assert.equal(calls[1].u.pathname, '/metadata/summer');
});

test('Archive выбирает год трека перед годом альбома и использует миниатюру только при наличии открытой обложки', async t => {
  fake(t, {
    first: item([
      { name: 'cover.PNG' }, { name: 'track.flac', year: '1973' }, { name: 'track.mp3', original: 'track.flac' },
      { name: 'second.mp3' },
    ], { date: '1984-05-04' }),
    second: item([{ name: 'cover.jpg', private: 'true' }, { name: 'third.mp3' }], { publicdate: '2025-11-11', downloads: 123 }),
  });
  const tracks = await searchArchive('Лето');
  assert.equal(tracks[0].art, 'https://archive.org/services/img/first');
  assert.equal(tracks[0].year, 1973);
  assert.equal(tracks[1].year, 1984);
  assert.equal(tracks[2].art, '');
  assert.equal(tracks[2].year, undefined);
  assert.equal(tracks[2].platformPlays, undefined);
});

test('Archive: не доверяет лицензии из поиска и не подменяет запись фрагментом', async t => {
  const song = [{ name: 'song.mp3' }];
  const other = 'https://creativecommons.org/licenses/by/4.0/';
  fake(t, {
    unknown: item(song, { licenseurl: '' }),
    spoofed: item(song, { licenseurl: zero + 'extra' }),
    wrong: item(song, { licenseurl: other }),
    private: item(song, { 'access-restricted-item': 'true' }),
    dark: { ...item(song), is_dark: true },
    conflicting: item(song, { rights: 'All rights reserved' }),
    podcast: item(song, { collection: ['community', 'podcasts'] }),
    valid: item([
      { name: 'song.avi' }, { name: 'skip.mp3', licenseurl: other }, { name: 'demo_preview.mp3' },
      { name: 'samples/title.mp3', title: 'Sample' }, { name: '04.mp3', private: 'true' },
      { name: 'xx.mp3', title: 'Лето (фрагмент)' }, { name: '../else.mp3' }, { name: 'huge.wav', size: '104857601' },
      { name: 'done.M4A', length: '147.5', title: 'Июнь' },
    ], { licenseurl: pd }),
  });
  const tracks = await searchArchive('Тест');
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].license, 'Public domain');
  assert.equal(tracks[0].mime, 'audio/mp4');
  assert.equal(tracks[0].duration, 147.5);
});

test('Archive: неполный ответ, повторы, ограничение числа треков и одновременных запросов', async t => {
  let active = 0, peak = 0;
  const albums = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['album' + i, async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return ok(item(Array.from({ length: 4 }, (_, n) => ({ name: n + '.mp3', title: 'Track ' + n }))));
  }]));
  const calls = fake(t, albums, ['missing', '../../bad', 'album1', ...Object.keys(albums)]);
  const tracks = await searchArchive('Лето');
  assert.equal(tracks.length, 16);
  assert.equal(new Set(tracks.map(track => track.id)).size, 16);
  assert.equal(calls.length, 9);
  assert.equal(peak, 3);
});

test('Archive: отменённый и пустой запросы ничего не загружают, сетевой сбой не равен пустой выдаче', async t => {
  const calls = fake(t, {}, ['lost']);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(searchArchive('Лето', controller.signal), { name: 'AbortError' });
  assert.deepEqual(await searchArchive('—" ()'), []);
  assert.equal(calls.length, 0);
  await assert.rejects(searchArchive('Лето'), /404/);
});
