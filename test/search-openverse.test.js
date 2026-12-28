import test from 'node:test';
import assert from 'node:assert/strict';
import { openverseURL, validOpenverse, searchOpenverse } from '../src/search-openverse.js';

const uuid = '11111111-2222-4333-8444-555555555555';
const root = 'https://upload.wikimedia.org/wikipedia/commons/';
const file = root + '4/4e/Fictional_Orchestra.ogg';
const converted = root + 'transcoded/4/4e/Fictional_Orchestra.ogg/Fictional_Orchestra.ogg.mp3';
const item = (extra = {}) => ({
  id: uuid, title: 'File:Тихий вальс.ogg', creator: '  Ансамбль  ', source: 'wikimedia_audio',
  url: file, category: 'music', duration: 125450, filesize: 1212121, license: 'cc0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/', ...extra,
});
const answer = (t, results) => t.mock.method(globalThis, 'fetch', async () => Response.json({ results }));

test('Openverse получает описания, переводит миллисекунды и привязывает ссылки к записи, не загружая аудио', async (t) => {
  const fetch = answer(t, [item({ thumbnail: 'https://api.openverse.org/v1/audio/' + uuid + '/thumb/', view_count: 77 }), item()]);
  const signal = new AbortController().signal;
  const tracks = await searchOpenverse('  Вальс & джаз ', signal);
  assert.equal(fetch.mock.callCount(), 1);
  const [addr, options] = fetch.mock.calls[0].arguments;
  const url = new URL(addr);
  assert.equal(url.origin + url.pathname, 'https://api.openverse.org/v1/audio/');
  assert.equal(url.searchParams.get('license'), 'cc0,pdm');
  assert.equal(url.searchParams.get('q'), 'Вальс & джаз');
  assert.equal(options.signal, signal);
  assert.equal(options.mode, 'cors');
  assert.equal(options.credentials, 'omit');
  assert.equal(tracks.length, 1);
  const track = tracks[0];
  assert.equal(track.title, 'Тихий вальс');
  assert.equal(track.artist, 'Ансамбль');
  assert.equal(track.duration, 125.45);
  assert.equal(track.stream, file);
  assert.equal(track.license, 'CC0');
  assert.equal(track.mime, 'audio/ogg');
  assert.equal(track.page, 'https://openverse.org/audio/' + uuid + '/');
  assert.equal(track.art, 'https://api.openverse.org/v1/audio/' + uuid + '/thumb/');
  assert.equal(track.plays, undefined);
  assert.ok(validOpenverse(track));
  for (const patch of [
    { source: 'commons' }, { id: 'openverse:bogus' }, { page: 'https://evil.example' },
    { stream: 'https://127.0.0.1/test.mp3' }, { mime: 'audio/mpeg' }, { license: 'CC BY' },
    { art: 'https://example.net/image.jpg' }, { filename: 'test.wav' }, { download: false },
  ]) assert.equal(validOpenverse({ ...track, ...patch }), false);
});

test('Openverse не показывает фрагменты, звуковые эффекты и неоднозначные лицензии', async (t) => {
  answer(t, [
    item({ license: 'by' }), item({ license: 'pdm' }), item({ license_url: 'https://example.org/license' }),
    item({ is_preview: true }), item({ title: 'Piano loop' }), item({ category: 'sound_effect' }),
    item({ title: 'Пение птиц', category: null }), item({ tags: [{ name: 'field recording' }] }),
    item({ duration: 8200 }), item({ filesize: 120 * 1024 * 1024 }), item({ downloadable: false }),
    item({ url: 'https://cdn.freesound.org/previews/111/111111_11-hq.mp3' }),
    item({ url: 'https://prod-1.storage.jamendo.com/?trackid=123' }),
  ]);
  assert.deepEqual(await searchOpenverse('test'), []);
});

test('Openverse находит музыку без категории и принимает её только с подходящей лицензией', async (t) => {
  answer(t, [item({ category: null, title: 'File:Example.ogg', tags: [{ name: 'Orchestral music' }],
    license: 'pdm', license_url: 'https://creativecommons.org/publicdomain/mark/1.0/' })]);
  const [track] = await searchOpenverse('Example');
  assert.equal(track.license, 'Public domain');
  assert.ok(validOpenverse(track));
});

test('Openverse принимает только известные адреса полных записей и их точных перекодировок', () => {
  assert.ok(openverseURL(file));
  assert.ok(openverseURL(converted));
  for (const input of [
    file.replace('https:', 'http:'), file.replace('upload.', 'upload.wikimedia.org@evil.'),
    file.replace('upload.', 'me@upload.'), file.replace('/4e/', '/4e/%2F'), file + '#t=5,10',
    file + '?end=30', file.replace('Fictional', 'Preview'), file.replace('Fictional', 'Sample'),
    file.replace('Fictional', 'Private/thing'), converted.replace('mp3', 'clip.mp3'),
    file.replace('wikimedia.org', 'wikimedia.org.example.net'), converted.replace('Fictional', 'Another'),
    'https://localhost/a.mp3', 'https://127.0.0.1/file.ogg', 'data:audio/wav;base64,', null,
  ]) assert.equal(openverseURL(input), false, input);
});

test('Openverse на старом iPhone выбирает только подходящую MP3-версию того же файла', async (t) => {
  const previous = globalThis.Audio;
  globalThis.Audio = class { canPlayType(type) { return type === 'audio/mpeg' ? 'probably' : ''; } };
  t.after(() => { if (!previous) delete globalThis.Audio; else globalThis.Audio = previous; });
  const fetch = t.mock.method(globalThis, 'fetch', async address => {
    if (new URL(address).host === 'api.openverse.org') return Response.json({ results: [item()] });
    const url = new URL(address);
    assert.equal(url.host, 'commons.wikimedia.org');
    assert.equal(url.pathname, '/w/api.php');
    assert.equal(url.searchParams.get('titles'), 'File:Fictional_Orchestra.ogg');
    return Response.json({ query: { pages: [{ videoinfo: [{
      mediatype: 'AUDIO', url: file,
      derivatives: [{ src: converted.replaceAll('Fictional', 'Other') }, { src: converted }],
    }] }] } });
  });
  const [track] = await searchOpenverse('test');
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(track.stream, converted);
  assert.equal(track.mime, 'audio/mpeg');
  assert.ok(validOpenverse(track));
});

test('Openverse различает пустой ответ, отмену и недоступность сервиса', async (t) => {
  const fetch = answer(t, []);
  assert.deepEqual(await searchOpenverse('   '), []);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(await searchOpenverse('test'), []);
  fetch.mock.mockImplementation(async () => Response.json({ detail: 'restricted' }));
  await assert.rejects(searchOpenverse('test'), /Openverse/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(searchOpenverse('test'), /429/);
  fetch.mock.mockImplementation(async (_, { signal }) => signal.throwIfAborted());
  await assert.rejects(searchOpenverse('test', AbortSignal.abort()), { name: 'AbortError' });
});
