import test from 'node:test';
import assert from 'node:assert/strict';
import { searchAudius, refreshAudius, validAudiusStream } from '../src/search-audius.js';

const row = (extra = {}) => ({
  id: 'Ab93X', title: ' Ветер ', user: { name: 'Шум', handle: 'noise' }, permalink: '/noise/wind',
  duration: 153, is_streamable: true, is_downloadable: true, is_stream_gated: false,
  stream_conditions: null, ...extra,
});
const answer = (t, data) => t.mock.method(globalThis, 'fetch', async () => Response.json({ data }));

test('Audius загружает только метаданные, отличает полный поток от виджета и убирает повторы', async (t) => {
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
    stream: 'https://api.audius.co/v1/tracks/Ab93X/stream?app_name=HollowMusic', duration: 153, license: '', download: false, kind: 'stream', album: '',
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
    { is_preview: true }, { preview_only: true }, { title: 'Ветер (Preview)' }, { title: 'Ветер — отрывок' },
    { is_purchasable: true }, { is_premium: true }, { is_scheduled_release: true },
    { is_delete: true }, { allowed_api_keys: ['app'] }, { id: 'evil?/path' }, { title: '' }, { user: null },
    { permalink: '//example.net/a/b' }, { permalink: 'javascript:alert(1)' }, { permalink: '/bad' },
  ];
  answer(t, [null, ...blocked.map(row)]);
  assert.deepEqual(await searchAudius('любой'), []);
});

test('Для отдельного потока Audius нужны явное разрешение и точный адрес этой записи', async (t) => {
  answer(t, [
    row({ is_streamable: undefined }),
    row({ id: 'Other', is_streamable: undefined, access: { stream: true }, stream: 'https://bad.example/song.mp3' }),
  ]);
  const [widget, track] = await searchAudius('ветер');
  assert.equal(widget.kind, 'embed');
  assert.equal(validAudiusStream(widget), false);
  assert.equal(track.stream, 'https://api.audius.co/v1/tracks/Other/stream?app_name=HollowMusic');
  assert.equal(validAudiusStream(track), true);
  assert.equal(validAudiusStream(null), false);
  for (const edit of [
    { stream: track.stream + '&preview=true' }, { stream: track.stream.replace('api.', 'host.') },
    { source: 'apple' }, { page: 'https://other.invalid/demo/song' }, { id: widget.id }, { kind: 'full' },
    { title: 'Preview' }, { artist: ' ' }, { duration: 0 }, { download: true },
  ]) assert.equal(validAudiusStream({ ...track, ...edit }), false);
});

test('Старая ссылка Audius обновляется через API метаданных с повторной проверкой доступа', async (t) => {
  const widget = {
    id: 'audius:Ab93X', source: 'audius', page: 'https://audius.co/noise/wind',
    kind: 'embed', stream: 'https://audius.co/embed/track/Ab93X?flavor=compact', download: false,
  };
  const fetch = answer(t, row());
  const signal = new AbortController().signal;
  for (const edit of [{ id: 'audius:../song' }, { stream: 'https://bad.example/x' }, { download:true }])
    assert.equal(await refreshAudius({ ...widget, ...edit }, signal), null);
  await assert.rejects(refreshAudius(widget, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 0);
  const track = await refreshAudius(widget, signal);
  assert.ok(validAudiusStream(track));
  assert.equal(track.id, widget.id);
  assert.equal(fetch.mock.callCount(), 1);
  const [addr, options] = fetch.mock.calls[0].arguments;
  assert.equal(addr, 'https://api.audius.co/v1/tracks/Ab93X?app_name=HollowMusic');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.signal, signal);
  for (const data of [null, row({ id:'Wrong' }), row({ is_streamable: undefined }), row({ access:{stream:false} })]) {
    fetch.mock.mockImplementation(async () => Response.json({data}));
    assert.equal(await refreshAudius(widget, signal), null);
  }
  fetch.mock.mockImplementation(async () => new Response(null, {status:403}));
  assert.equal(await refreshAudius(track, signal), null);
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
