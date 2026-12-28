import test from 'node:test';
import assert from 'node:assert/strict';
import { locURL, searchLoc, validLoc } from '../src/search-loc.js';

const loc = 'https://www.loc.gov';
const file = 'https://tile.loc.gov/streaming-services/iiif/service:mbrsrs:mbrsjukebox:mock:recording/full/full/0/full/default.mp3';
const art = 'https://tile.loc.gov/image-services/iiif/service:mbrsrs:mbrsjukebox:mock:disc/full/!250,250/0/default.jpg';
const row = n => ({
  id: loc + '/item/jukebox-' + n + '/', date: '1917-03-26', title: 'The test waltz',
  contributor: ['The Test Orchestra'], image_url: ['https://unrelated.example/art.jpg', art],
});
const audio = { canDownload: true, download: file, mimetype: 'audio/mpeg', duration: 194 };
const resource = (f = audio) => ({ files: [[f]] });

function fake(t, data, detail) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const u = new URL(url);
    calls.push({ u, opts });
    const result = u.pathname.startsWith('/item/') ? detail : data;
    return { ok: !!result, status: result ? 200 : 503, json: async () => result };
  });
  return calls;
}

test('National Jukebox: запрашивает только описания ранних записей и запоминает карточку', async t => {
  const r = row(111);
  const calls = fake(t, { results: [r, r] }, { item: r, resources: [resource(), { image: art }] });
  const signal = new AbortController().signal;
  const [track] = await searchLoc('Waltz & orchestra', signal);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].u.pathname, '/collections/national-jukebox/');
  assert.equal(calls[0].u.searchParams.get('dates'), '1880/1922');
  assert.equal(calls[0].u.searchParams.get('q'), 'Waltz & orchestra');
  assert.equal(calls[1].u.pathname, '/item/jukebox-111/');
  assert.ok(calls.every(({ u, opts }) => u.origin === loc && u.searchParams.get('fo') === 'json' && opts.signal === signal));
  assert.deepEqual(track, {
    id: 'loc:jukebox-111', source: 'loc', title: r.title, artist: 'The Test Orchestra', year: 1917,
    page: r.id, stream: file, art, duration: 194, license: 'Public domain', download: true,
    kind: 'full', filename: 'jukebox-111.mp3', mime: 'audio/mpeg',
  });
  assert.ok(validLoc(track));
  assert.equal(validLoc({ ...track, page: row(222).id }), false);
  assert.equal(validLoc({ ...track, year: 1923 }), false);
  assert.equal(validLoc({ ...track, stream: 'https://elsewhere.example/test.mp3' }), false);
  assert.deepEqual(await searchLoc('Waltz'), [track]);
  assert.equal(calls.length, 3);
});

test('National Jukebox: сокращённая выдача с разрешением на загрузку, исключение поздних и закрытых записей', async t => {
  const resources = [{ download_restricted: false, audio: file, duration: '124' }];
  const calls = fake(t, { results: [
    { ...row(201), resources, date: '1922' }, { ...row(202), resources, date: '1923' },
    { ...row(203), resources, date: null }, { ...row(204), resources, access_restricted: true },
    { ...row(205), resources, id: loc + '/item/other-123/' },
    { ...row(206), resources: [resource({ ...audio, canDownload: false })] },
    { ...row(207), resources: [{ ...resource(), download_restricted: true }] },
  ] }, { resources: [] });
  const tracks = await searchLoc('Orchestra');
  assert.deepEqual(tracks.map(track => track.id), ['loc:jukebox-201']);
  assert.equal(tracks[0].duration, 124);
  assert.ok(!calls.some(({ u }) => /202|203|204|205/.test(u.pathname)));
});

test('National Jukebox: полные MP3 только с сервера Библиотеки Конгресса', () => {
  assert.ok(locURL(file));
  assert.ok(locURL(file.replace(/:/g, (s, i) => i > 8 ? '%3A' : s)));
  assert.ok(locURL('https://tile.loc.gov/storage-services/service/mbrsrs/mbrsjukebox/mock/mock_02.mp3'));
  for (const bad of [null, art, file.replace('https:', 'http:'), file.replace('gov/', 'gov.invalid/'),
    file.replace('tile', 'user@tile'), file.replace('mbrsjukebox', 'other'), file + '?target=x',
    file.replace('0/full/', '0/0,30/'), file.replace('default.mp3', 'default.mp4')]) {
    assert.equal(locURL(bad), false);
  }
});

test('National Jukebox: пустой запрос, отмена и ошибка источника', async t => {
  const calls = fake(t, null);
  assert.deepEqual(await searchLoc('  '), []);
  await assert.rejects(searchLoc('test', AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls.length, 0);
  await assert.rejects(searchLoc('test'), /503/);
});
