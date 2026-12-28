import test from 'node:test';
import assert from 'node:assert/strict';
import { searchCommons } from '../src/search-commons.js';

const original = 'https://upload.wikimedia.org/wikipedia/commons/1/11/Test.oga';
const mp3 = 'https://upload.wikimedia.org/wikipedia/commons/transcoded/1/11/Test.oga/Test.oga.mp3';
const meta = (fields) => Object.fromEntries(Object.entries(fields).map(([k, value]) => [k, { value }]));
const recording = (pageid, fields = {}, overrides = {}) => ({
  pageid, index: pageid, title: 'File:Апрель & Май - Концерт.oga',
  videoinfo: [{
    url: original, mime: 'application/ogg', mediatype: 'AUDIO', duration: 123.5,
    extmetadata: meta({ License: 'pd', LicenseShortName: 'Public domain', Copyrighted: 'False', ...fields }),
    ...overrides,
  }],
});

function answer(t, pages) {
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ query: { pages } }));
}

test('Commons ищет аудиофайлы одним запросом, не загружает музыку и сохраняет порядок выдачи', async (t) => {
  const fetch = answer(t, [
    recording(2, { License: 'cc-zero', LicenseShortName: 'CC0' }),
    recording(1, { Artist: '<a href="#">Апрель &amp; Май</a>' }),
  ]);
  const signal = new AbortController().signal;
  const tracks = await searchCommons('  Апрель & Май — Концерт  ', signal);
  assert.equal(fetch.mock.callCount(), 1);
  const [addr, options] = fetch.mock.calls[0].arguments;
  const url = new URL(addr);
  assert.equal(url.origin, 'https://commons.wikimedia.org');
  assert.equal(url.searchParams.get('origin'), '*');
  assert.equal(url.searchParams.get('gsrnamespace'), '6');
  assert.match(url.searchParams.get('gsrsearch'), /^Апрель Май Концерт filetype:audio /);
  assert.equal(options.signal, signal);
  assert.deepEqual(tracks[0], {
    id: 'commons:1', source: 'commons', title: 'Концерт', artist: 'Апрель & Май', art: '',
    page: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent('Апрель_&_Май_-_Концерт.oga'),
    stream: original, duration: 123.5, license: 'Public domain', download: true, kind: 'full',
    filename: 'Апрель & Май - Концерт.oga', mime: 'audio/ogg',
  });
  assert.equal(tracks[1].license, 'CC0');
});

test('Commons берёт дату оригинала и только настоящую миниатюру, когда она есть', async (t) => {
  const thumburl = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Cover.jpg/250px-Cover.jpg';
  const request = answer(t, [
    recording(1, { DateTimeOriginal: '<span>1938-02-01</span>' }, { thumburl }),
    recording(2, { DateTime: '2024-12-11' }, { thumburl: 'https://commons.wikimedia.org/static/audio.png' }),
  ]);
  const [a, b] = await searchCommons('Test');
  const url = new URL(request.mock.calls[0].arguments[0]);
  assert.match(url.searchParams.get('viextmetadatafilter'), /DateTimeOriginal/);
  assert.equal(a.year, 1938);
  assert.equal(a.art, thumburl);
  assert.equal(b.year, undefined);
  assert.equal(b.art, '');
  assert.equal(b.platformPlays, undefined);
});

test('Commons исключает записи с неизвестной или противоречивой лицензией, речь и посторонние ссылки', async (t) => {
  answer(t, [
    recording(1, { License: 'cc-by-sa-4.0' }), recording(2, { Copyrighted: true }),
    recording(3, { License: '', LicenseShortName: '' }), recording(4, { AttributionRequired: 'True' }),
    recording(5, { Categories: 'English pronunciation|Lingua Libre' }), recording(6, {}, { duration: 1.5 }),
    recording(7, {}, { mediatype: 'VIDEO' }), recording(8, {}, { url: 'https://example.org/music.oga' }),
    recording(9, {}, { mime: 'audio/mpeg' }), recording(10, {}, { url: original + '.txt' }),
    recording(11, {}, { url: original.replace('https:', 'http:') }), recording(12, {}, { extmetadata: {} }),
  ]);
  assert.deepEqual(await searchCommons('Test'), []);
});

test('Commons на телефоне без Ogg отдаёт только предоставленную площадкой MP3-версию', async (t) => {
  const saved = globalThis.Audio;
  globalThis.Audio = class { canPlayType(type) { return type === 'audio/mpeg' ? 'probably' : ''; } };
  t.after(() => { if (!saved) delete globalThis.Audio; else globalThis.Audio = saved; });
  answer(t, [recording(1), recording(2, {}, { derivatives: [{ src: mp3, type: 'audio/mpeg' }] })]);
  const tracks = await searchCommons('Test');
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].stream, mp3);
  assert.equal(tracks[0].mime, 'audio/mpeg');
  assert.match(tracks[0].filename, /Концерт\.mp3$/);
});

test('Commons различает пустую выдачу, отказ сервера и отмену', async (t) => {
  const fetch = answer(t, []);
  assert.deepEqual(await searchCommons('...'), []);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await searchCommons('Test'), []);
  fetch.mock.mockImplementation(async () => Response.json({ error: { code: 'maxlag' } }));
  await assert.rejects(searchCommons('Test'), /maxlag/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(searchCommons('Test'), /429/);
  fetch.mock.mockImplementation(async (_, { signal }) => signal.throwIfAborted());
  await assert.rejects(searchCommons('Test', AbortSignal.abort()), { name: 'AbortError' });
});
