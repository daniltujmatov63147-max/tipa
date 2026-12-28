import test from 'node:test';
import assert from 'node:assert/strict';
import { jamendoId, jamendoURL, searchJamendo, validJamendo } from '../src/search-jamendo.js';

const dl = 'https://prod-1.storage.jamendo.com/download/track/712345678/mp32/';
const track = {
  id: '712345678', name: 'Example', artist_name: 'Synthetic Artist', album_name: 'Test Album',
  license_ccurl: 'http://creativecommons.org/licenses/by-nc-sa/3.0/',
  audiodownload_allowed: true, audiodownload: dl, audio: 'https://unrelated.example/another.mp3',
  image: 'https://usercontent.jamendo.com?type=album&id=7777&width=300',
  duration: '188', releasedate: '2021-08-13', stats: { rate_listened_total: '716' },
};

function fake(t, rows, key = 'synthetic-id') {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: name => name === 'hollow.jamendo.id' ? key : null },
  });
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ u: new URL(url), opts });
    return { ok: true, json: async () => ({ headers: { status: rows ? 'success' : 'failed' }, results: rows || [] }) };
  });
  return calls;
}

test('Jamendo: один запрос метаданных по Client ID и явный адрес загрузки MP3', async t => {
  const calls = fake(t, [track, track], '  synthetic-id  ');
  const signal = new AbortController().signal;
  const result = await searchJamendo('Тест & Example', signal);
  assert.equal(calls.length, 1);
  const { u, opts } = calls[0];
  assert.equal(u.origin + u.pathname, 'https://api.jamendo.com/v3.0/tracks/');
  assert.equal(u.searchParams.get('client_id'), 'synthetic-id');
  assert.equal(u.searchParams.get('audiodlformat'), 'mp32');
  assert.equal(u.searchParams.get('type'), 'single albumtrack');
  assert.equal(u.searchParams.get('search'), 'Тест & Example');
  assert.equal(opts.signal, signal);
  assert.equal(opts.credentials, 'omit');
  assert.deepEqual(result, [{
    id: 'jamendo:712345678', source: 'jamendo', title: 'Example', artist: 'Synthetic Artist',
    album: 'Test Album', art: track.image, year: 2021, duration: 188, platformPlays: 716,
    license: 'CC BY-NC-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/3.0/',
    page: 'https://www.jamendo.com/track/712345678', stream: dl, download: true,
    kind: 'full', filename: 'jamendo-712345678.mp3', mime: 'audio/mpeg',
  }]);
  const [song] = result;
  assert.ok(validJamendo(song));
  assert.equal(validJamendo({ ...song, license: 'Public domain' }), false);
  assert.equal(validJamendo({ ...song, licenseUrl: 'https://creativecommons.org/licenses/by/3.0/' }), false);
  assert.equal(validJamendo({ ...song, page: 'https://www.jamendo.com/track/11' }), false);
  assert.equal(validJamendo({ ...song, stream: track.audio }), false);
  assert.equal(validJamendo({ ...song, artist: '' }), false);
});

test('Jamendo: без явного согласия автора, публичной лицензии или ссылки на тот же MP3 трек исключается', async t => {
  fake(t, [
    { audiodownload_allowed: false }, { audiodownload_allowed: 'true' }, { audiodownload_allowed: undefined },
    { audiodownload: '' }, { audiodownload: dl.replace('mp32', 'mp31') }, { id: '8' },
    { artist_name: '' }, { license_ccurl: 'https://creativecommons.org.evil.example/licenses/by/4.0/' },
    { license_ccurl: '' }, { license_ccurl: 'https://creativecommons.org/licenses/other/4.0/' },
  ].map(patch => ({ ...track, ...patch })));
  assert.deepEqual(await searchJamendo('test'), []);
});

test('Jamendo: не приписывает число прослушиваний по рейтингу, чужие обложки и адреса отбрасываются', async t => {
  fake(t, [{ ...track, image: 'https://usercontent.jamendo.com.example.com/a.jpg', stats: { popularity_total: '47' },
    license_ccurl: 'https://creativecommons.org/publicdomain/zero/1.0/' }]);
  const [song] = await searchJamendo('Example');
  assert.ok(validJamendo(song));
  assert.equal(song.license, 'CC0');
  assert.equal(song.art, '');
  assert.equal('platformPlays' in song, false);
  assert.ok(jamendoURL(dl));
  assert.equal(jamendoURL('https://prod-2.storage.jamendo.com/file.mp3'), false);
  assert.ok(jamendoURL('https://prod-2.storage.jamendo.com/file.mp3', true));
  for (const bad of [dl.replace('https:', 'http:'), dl.replace('com/', 'com.evil.test/'),
    dl.replace('prod-1', 'user@prod-1'), dl.replace('mp32', 'ogg'), 'javascript:void(0)']) {
    assert.equal(jamendoURL(bad, true), false);
  }
});

test('Jamendo: нет корректного ID или запрос отменён, значит запросов к сервису нет', async t => {
  const calls = fake(t, [track], 'invalid&key=secret');
  assert.equal(jamendoId(), '');
  assert.deepEqual(await searchJamendo('Example'), []);
  await assert.rejects(searchJamendo('Example', AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls.length, 0);
});

test('Jamendo: отклонённый клиент отличается от пустой выдачи', async t => {
  fake(t, null);
  await assert.rejects(searchJamendo('Example'), /Jamendo/);
});
