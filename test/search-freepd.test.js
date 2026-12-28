import test from 'node:test';
import assert from 'node:assert/strict';
import { freePDURL, validFreePD } from '../src/search-freepd.js';

const commit = 'a'.repeat(40), treeId = 'b'.repeat(40);
const api = 'https://api.github.com/repos/0lhi/FreePD/';
const blob = (path, n, props) => ({ type: 'blob', path, sha: n.toString(16).padStart(40, '0'), size: 8192, ...props });
const catalog = [
  blob('Epic/Plains - Amber Sky.mp3', 1),
  blob('Epic/Plains - Sky.mp3', 2),
  blob('Zoned/Лес/03 Дождь #7.ogg', 3),
  blob('Electronic/Summer.WAV', 4),
];

// Каждый тест получает независимое состояние часового кэша.
async function setup(t, name, tree, head = { sha: commit }) {
  const mod = await import('../src/search-freepd.js?' + name);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push({ url, opts });
    const data = url === api + 'commits/stream' ? head
      : url === api + 'git/trees/' + commit + '?recursive=1' ? { sha: treeId, tree } : null;
    return { ok: !!data, json: async () => data };
  });
  return { calls, search: mod.searchFreePD };
}

test('FreePD: загрузка только метаданных, точное название выше частичного, ссылка закреплена за коммитом', async t => {
  const { calls, search } = await setup(t, 'revision', catalog);
  const signal = new AbortController().signal;
  const [first, second] = await search('SKY', signal);
  assert.deepEqual(calls.map(c => c.url), [api + 'commits/stream', api + 'git/trees/' + commit + '?recursive=1']);
  assert.ok(calls.every(({ opts }) => opts.signal === signal && opts.credentials === 'omit' && opts.referrerPolicy === 'no-referrer'));
  const path = commit + '/Epic/Plains%20-%20Sky.mp3';
  assert.deepEqual(first, {
    id: 'freepd:' + catalog[1].sha, source: 'freepd', title: 'Sky', artist: 'Plains', album: 'FreePD · Epic', art: '',
    page: 'https://github.com/0lhi/FreePD/blob/' + path,
    stream: 'https://raw.githubusercontent.com/0lhi/FreePD/' + path,
    kind: 'full', download: true, filename: 'Plains - Sky.mp3', mime: 'audio/mpeg', license: 'CC0', duration: 0,
  });
  assert.equal(second.title, 'Amber Sky');
  assert.ok(validFreePD(first));
  assert.equal(validFreePD({ ...first, page: second.page }), false);
  assert.equal(validFreePD({ ...first, license: 'unknown' }), false);
  assert.deepEqual(await search('эпическая Amber Plains'), [second]);
  assert.deepEqual(await search('пустой запрос'), []);
  await assert.rejects(search('Sky', AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls.length, 2);
});

test('FreePD: обработка кириллицы и специальных знаков, жанров, вложенных папок и регистра расширения', async t => {
  const { search } = await setup(t, 'names', catalog);
  const [song] = await search('эмбиент лес');
  assert.equal(song.artist, 'Лес');
  assert.equal(song.title, 'Дождь #7');
  assert.equal(song.mime, 'audio/ogg');
  assert.equal(song.stream.split('/').pop(), encodeURIComponent(song.filename));
  assert.ok(validFreePD(song));
  assert.equal((await search('электроника'))[0].mime, 'audio/wav');
});

test('FreePD: не показывает повреждённые, неподдерживаемые и слишком большие файлы, ограничивает длину списка', async t => {
  const { search } = await setup(t, 'filter', [
    blob('Epic/Skip.mp3', 30, { type: 'tree' }), blob('Epic/Skip.wav', 31, { size: 104857601 }),
    blob('Epic/Skip.m4a', 32, { size: 17 }), blob('Epic/Skip.mp3', 33, { sha: 'xx' }),
    blob('Epic/Skip.txt', 34), blob('Epic/../Skip.mp3', 35), blob('Epic/Folder\\Skip.mp3', 36),
    ...Array.from({ length: 22 }, (_, i) => blob('Epic/Tune ' + i + '.flac', i + 1)),
  ]);
  assert.deepEqual(await search('Skip'), []);
  assert.equal((await search('Tune')).length, 20);
});

test('FreePD: только разрешённый репозиторий и неизменяемая версия файла', () => {
  const url = 'https://raw.githubusercontent.com/0lhi/FreePD/' + commit + '/Epic/Test.mp3';
  assert.ok(freePDURL(url));
  for (const bad of [url.replace('https:', 'http:'), url.replace(commit, 'main'), url.replace('0lhi', 'other'),
    url.replace('.com/', '.com.invalid/'), url.replace('raw.', 'name@raw.'), url.replace('.mp3', '.js'),
    url + '#t=1', url + '?token=123', null]) assert.equal(freePDURL(bad), false);
});

test('FreePD: отмена до запроса, пустой ввод, недоступная ветка и некорректная ревизия', async t => {
  const { calls, search } = await setup(t, 'errors', catalog, null);
  await assert.rejects(search('Test', AbortSignal.abort()), { name: 'AbortError' });
  assert.deepEqual(await search('...'), []);
  assert.equal(calls.length, 0);
  await assert.rejects(search('Test'), /FreePD/);
  globalThis.fetch.mock.mockImplementation(async () => ({ ok: true, json: async () => ({ sha: 'invalid' }) }));
  await assert.rejects(search('Test'), /FreePD/);
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});
