import test from 'node:test';
import assert from 'node:assert/strict';
import {openAlbums as catalog} from '../src/search-openalbums.js';
import {albums} from '../src/openalbums-index.js';

test('Открытые альбомы: синхронные жанры, не более трёх песен автора, без повторов', () => {
  const cases = {
    rock: ['Discipline', '1,000,000', 'Code Monkey'],
    alternative: ['Discipline', '1,000,000'],
    classical: ['Aria', 'Prelude No. 1 in C major, BWV 846'],
    ambient: ['34 Ghosts IV'], electronic: ['34 Ghosts IV'],
    pop: ['Code Monkey'], lofi: ['As Colourful As Ever'],
  };
  for (const [id, first] of Object.entries(cases)) {
    const rows = catalog.genre(id);
    assert.ok(Array.isArray(rows));
    assert.deepEqual(rows.slice(0, first.length).map(t => t.title), first);
    assert.equal(new Set(rows.map(t => t.artist + t.title)).size, rows.length);
    for (const t of rows) {
      assert.ok(rows.filter(x => x.artist === t.artist).length <= 3);
      assert.ok(catalog.valid(t) && catalog.url(t.stream));
      assert.ok(t.collectionDownloads > 0 && !('platformPlays' in t));
    }
  }
  assert.deepEqual(catalog.genre('rap'), []);
  assert.equal(catalog.genre('rock')[0].collectionDownloads, 84193);
  assert.equal(catalog.genre('ambient')[0].collectionDownloads, 317225);
});

test('Открытые альбомы: поиск по автору, альбому, названию, аббревиатуре и русским вариантам', async () => {
  const ghosts = await catalog.search('NIN Ghosts');
  assert.equal(ghosts.length, 36);
  assert.ok(ghosts.every(t => t.filename.endsWith('_320kb.mp3') && t.artist === 'Nine Inch Nails'));
  assert.equal((await catalog.search('1,000,000'))[0].title, '1,000,000');
  assert.equal((await catalog.search('The Slip')).length, 10);
  assert.equal((await catalog.search('Кимико Бах ария'))[0].title, 'Aria');
  assert.deepEqual((await catalog.search('прелюдия Баха 1')).map(t => t.title), ['Prelude No. 1 in C major, BWV 846']);
  assert.deepEqual((await catalog.search('Code Monkey')).map(t => t.album), ['JoCo Looks Back']);
  assert.equal((await catalog.search('Thing a Week Three Code Monkey'))[0].album, 'Thing A Week Three');
  assert.deepEqual(await catalog.search('I Need to Love Myself More and You Less'), []);
  assert.deepEqual(await catalog.search(''), []);
  assert.deepEqual(await catalog.search('constructor'), []);
});

test('Открытые альбомы: каждая запись ссылается на трек из своего релиза и сохранила лицензию', async () => {
  assert.equal(albums.length, 13);
  const unique = new Set();
  for (const album of albums) {
    const tracks = await catalog.search(album.album);
    assert.equal(tracks.length, album.songs.length);
    for (const t of tracks) {
      unique.add((t.artist + ' ' + t.title).toLowerCase());
      assert.equal(t.source, 'openalbums');
      assert.equal(t.page, 'https://archive.org/details/' + album.id);
      assert.equal(t.licenseUrl, album.licenseUrl);
      assert.ok(t.duration > 30 && t.filename.endsWith('.mp3') && t.kind === 'full');
      assert.ok(catalog.valid(t) && catalog.url(t.stream));
    }
  }
  assert.equal(unique.size, 224);
});

test('Открытые альбомы: подмена лицензии, исполнителя, адреса и посторонние редиректы запрещены', () => {
  const [t, other] = catalog.genre('rock');
  for (const field of ['title','artist','source','album','id','stream','license','licenseUrl','filename',
    'mime','page','download','duration','kind']) assert.equal(catalog.valid({...t,[field]:null}), false);
  assert.equal(catalog.valid({...t, stream:other.stream}), false);
  assert.equal(catalog.valid(null), false);
  const target = t.stream.replace('archive.org/download/', 'ia1234.us.archive.org/17/items/');
  assert.equal(catalog.url(target), false);
  assert.equal(catalog.url(target,true), true);
  for (const value of [target+'?x=1',target.replace('ia1234.us','evil'),target.replace('.mp3','_extra.mp3'),
    target.replace('/items/','/items/../'),target.replace('.mp3','%2F.mp3'),t.stream.replace('https','http'),null]) {
    assert.equal(catalog.url(value,true), false);
  }
  t.title = 'подмена';
  assert.equal(catalog.valid(t),false);
  assert.equal(catalog.genre('rock')[0].title,'Discipline');
});

test('Открытые альбомы: отмена работает в обоих режимах', async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  assert.throws(() => catalog.genre('rock',ctrl.signal), {name:'AbortError'});
  await assert.rejects(catalog.search('NIN',ctrl.signal), {name:'AbortError'});
});
