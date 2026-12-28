import test from 'node:test';
import assert from 'node:assert/strict';
import { searchAudius } from '../src/search-audius.js';

const row = (extra = {}) => ({
  id: 'Ab93X', title: ' Ветер ', user: { name: 'Шум', handle: 'noise' }, permalink: '/noise/wind',
  duration: 153, is_streamable: true, is_downloadable: true, is_stream_gated: false,
  stream_conditions: null, ...extra,
});
const answer = (t, data) => t.mock.method(globalThis, 'fetch', async () => Response.json({ data }));

test('Audius запрашивает только метаданные, отдаёт ссылку на встроенный плеер и убирает повторы', async (t) => {
  const fetch = answer(t, [row(), row(), row({
    id: 'De08Y', permalink: 'https://audius.co/noise/other?tracking=1', user: { handle: 'noise' },
    duration: -1, stream_conditions: {}, stream: 'https://example.net/direct.mp3',
  })]);
  const signal = new AbortController().signal;
  const tracks = await searchAudius(' Шум & Ветер ', signal);
  assert.equal(fetch.mock.callCount(), 1);
  const [addr, options] = fetch.mock.calls[0].arguments;
  const url = new URL(addr);
  assert.equal(url.origin + url.pathname, 'https://api.audius.co/v1/tracks/search');
  assert.equal(url.searchParams.get('query'), 'Шум & Ветер');
  assert.equal(url.searchParams.get('limit'), '16');
  assert.equal(url.searchParams.get('app_name'), 'HollowMusic');
  assert.equal(options.signal, signal);
  assert.equal(tracks.length, 2);
  assert.deepEqual(tracks[0], {
    id: 'audius:Ab93X', source: 'audius', title: 'Ветер', artist: 'Шум', art: '', page: 'https://audius.co/noise/wind',
    stream: 'https://audius.co/embed/track/Ab93X?flavor=compact', duration: 153, license: '', download: false, kind: 'embed', album: '',
  });
  assert.equal(tracks[1].page, 'https://audius.co/noise/other');
  assert.equal(tracks[1].artist, 'noise');
  assert.equal(tracks[1].duration, 0);
  assert.equal(tracks[1].stream, 'https://audius.co/embed/track/De08Y?flavor=compact');
});

test('Audius различает фото артиста, обложку и число прослушиваний именно этой записи', async (t) => {
  const cover = 'https://creator.audius.co/content/cover.jpg';
  const portrait = 'https://image.audiuscdn.com/content/portrait.jpg';
  answer(t, [
    row({
      user: { name: 'Шум', profile_picture: { '150x150': portrait }, play_count: 6000 },
      artwork: { '480x480': cover }, release_date: '2021-12-01', play_count: 243, favorite_count: 9,
    }),
    row({ id: 'Plain', play_count: 0, artwork: { '480x480': 'http://example.org/a', '150x150': cover } }),
    row({ id: 'Other', play_count: -1, favorite_count: 500, artwork: { '480x480': 'https://example.org/image' } }),
  ]);
  const [a, b, c] = await searchAudius('Тест');
  assert.equal(a.art, cover);
  assert.equal(a.portrait, portrait);
  assert.equal(a.year, 2021);
  assert.equal(a.platformPlays, 243);
  assert.equal(b.art, cover);
  assert.equal(b.platformPlays, 0);
  assert.equal(c.art, '');
  assert.equal(c.platformPlays, undefined);
});

test('Audius пропускает закрытые записи, некорректные поля и посторонние ссылки', async (t) => {
  const blocked = [
    { is_streamable: false }, { is_available: false }, { is_stream_gated: true }, { is_private: true },
    { access: { stream: false } }, { stream_conditions: { usdc_purchase: {} } }, { is_unlisted: true },
    { is_delete: true }, { allowed_api_keys: ['app'] }, { id: 'evil?/path' }, { title: '' }, { user: null },
    { permalink: '//example.net/a/b' }, { permalink: 'javascript:alert(1)' }, { permalink: '/bad' },
  ];
  answer(t, [null, ...blocked.map(row)]);
  assert.deepEqual(await searchAudius('любой'), []);
});

test('Audius ограничивает выдачу и отличает пустой ответ от ошибок запроса', async (t) => {
  const fetch = answer(t, Array.from({ length: 20 }, (_, i) => row({ id: 'track' + i })));
  assert.deepEqual(await searchAudius('   '), []);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await searchAudius('test')).length, 16);
  fetch.mock.mockImplementation(async () => Response.json({ data: [] }));
  assert.deepEqual(await searchAudius('test'), []);
  fetch.mock.mockImplementation(async () => Response.json({ error: 'bad response' }));
  await assert.rejects(searchAudius('test'), /Audius/);
  fetch.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(searchAudius('test'), /429/);
  fetch.mock.mockImplementation(async (_, { signal }) => signal.throwIfAborted());
  await assert.rejects(searchAudius('test', AbortSignal.abort()), { name: 'AbortError' });
});
