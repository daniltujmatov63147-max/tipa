import test from 'node:test';
import assert from 'node:assert/strict';
import { additionalSources } from '../src/search-additions.js';
import { dustedWax } from '../src/additions-index.js';
import { findRecordings } from '../src/transfer-sources.js';

const { wiredcc, dustedwax } = additionalSources;

test('WIRED различает две лицензии и возвращает точные ссылки с сайта CC', async () => {
  const songs = await wiredcc.search('The WIRED CD');
  assert.equal(songs.length, 16);
  assert.equal(new Set(songs.map(t => t.stream)).size, 16);
  assert.deepEqual(songs.filter(t => t.licenseUrl.endsWith('/nc-sampling+/1.0/')).map(t => t.artist),
    ['Beastie Boys', 'My Morning Jacket', 'Chuck D with Fine Arts Militia']);
  for (const t of songs) {
    assert.ok(wiredcc.valid(t) && wiredcc.url(t.stream));
    assert.equal(new URL(t.stream).hostname, 'mirrors.creativecommons.org');
    assert.equal(new URL(t.stream).href, t.stream);
    assert.equal(t.page, 'https://creativecommons.org/extras/wired/');
  }
  const [track] = await wiredcc.search('David Byrne — My Fair Lady');
  assert.equal(track.title, 'My Fair Lady');
  assert.equal(track.license, 'CC Sampling Plus 1.0');
  assert.equal(track.stream, 'https://mirrors.creativecommons.org/ccmixter/contrib/Wired/David%20Byrne%20-%20My%20Fair%20Lady.mp3');
});

test('Dusted Wax Kingdom ищет треки и альбомы по локальным метаданным лейбла', async () => {
  const [t] = await dustedwax.search('Dustmotes I Garden');
  assert.equal(t.title, 'I Garden');
  assert.equal(t.page, 'https://dustedwax.org/dwk375.html');
  assert.equal(t.art, 'https://dustedwax.org/images/dwk375.jpg');
  assert.equal(t.album, 'Dissolution Tapes (LP)');
  assert.equal(t.licenseUrl, 'https://creativecommons.org/licenses/by-nc-nd/3.0/');
  assert.equal(t.stream, 'https://archive.org/download/DWK375/Dustmotes_-_01_-_I_Garden.mp3');
  assert.ok((await dustedwax.search(t.album)).some(other => other.id === t.id));
  assert.equal((await dustedwax.search('Citizen Ten Black And Blue'))[0].artist, 'Citizen Ten');
  const redirect = t.stream.replace('archive.org/download/', 'ia123456.us.archive.org/23/items/');
  assert.ok(dustedwax.url(redirect, true));
  assert.ok(!dustedwax.url(redirect, false));
  assert.ok(!dustedwax.url(redirect.replace('I_Garden', 'Fake'), true));
  assert.ok(!dustedwax.url(redirect.replace('archive.org', 'archive.org.example'), true));
});

test('Каждый MP3 соответствует записи Dusted Wax Kingdom, без повторных ссылок', () => {
  const urls = new Set();
  for (const [code, folder, artist, album, , , songs] of dustedWax) {
    assert.ok(artist && album && songs.length);
    assert.equal(code, folder.split('_')[0].toLowerCase());
    for (const [title, filename] of songs) {
      const stream = 'https://archive.org/download/' + folder + '/' + encodeURIComponent(filename);
      assert.ok(title && dustedwax.url(stream), stream);
      assert.ok(!urls.has(stream));
      urls.add(stream);
    }
  }
  assert.ok(urls.size > 1000);
});

test('Изменённые треки, пустой запрос и прерванный поиск не дают разрешения', async () => {
  for (const [source, query] of [[wiredcc, 'Spoon'], [dustedwax, 'Bradata']]) {
    const [t] = await source.search(query);
    assert.ok(source.valid(t));
    for (const change of [{ download: false }, { kind: 'preview' }, { license: 'CC0' },
      { artist: 'Other' }, { title: '' }, { stream: t.stream + '?q=1' }, { page: 'https://example.org/' }]) {
      assert.ok(!source.valid({ ...t, ...change }));
    }
    t.artist = 'Other';
    assert.ok(source.valid((await source.search(query))[0]));
    assert.ok(!source.url(t.stream + '?q=1', true));
    assert.deepEqual(await source.search('—'), []);
    assert.deepEqual(await source.search('a'.repeat(161)), []);
    await assert.rejects(source.search(query, AbortSignal.abort()), { name: 'AbortError' });
  }
});

test('При переносе находит обе записи по метаданным и не подменяет исполнителя', async () => {
  const sources = { indexed: ['wiredcc', 'dustedwax'], remote: [] };
  const signal = new AbortController().signal;
  for (const [artist, title, source] of [
    ['Boogie Belgique', 'Smile', 'dustedwax'],
    ['David Byrne', 'My Fair Lady', 'wiredcc'],
    ['Boogie Belgique', 'My Fair Lady', null],
  ]) {
    const found = [];
    for await (const hit of findRecordings({ artist, title }, { sources, signal, online: () => true })) {
      found.push([hit.artist, hit.title, hit.source]);
    }
    assert.deepEqual(found, source ? [[artist, title, source]] : []);
  }
});
