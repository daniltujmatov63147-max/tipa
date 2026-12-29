import test from 'node:test';
import assert from 'node:assert/strict';
import { featuredSources } from '../src/search-featured.js';
import { zenReleases } from '../src/featured-catalog.js';

const { zenapolae: zen, soundhelix: helix } = featuredSources;

test('Zenapolæ ищет по артисту, названию, альбому и жанру', async () => {
  const [track] = await zen.search('December Nightskies Cold Water');
  assert.equal(track.title, 'Cold Water Ocean Remix');
  assert.equal(track.artist, 'December Nightskies');
  assert.equal(track.album, 'Collection');
  assert.equal(track.license, 'CC BY-SA 3.0');
  assert.equal(track.page, 'https://www.zenapolae.com/zen093');
  assert.equal(track.art, 'https://www.zenapolae.com/releases/zen093/zen093.jpg');
  assert.equal(track.stream, 'https://www.zenapolae.com/releases/zen093/zen093_CD2_6_ColdWater_OceanRemix.mp3');
  assert.equal((await zen.search('Tenth Oar')).length, 4);
  assert.equal((await zen.search('Naive Mind Three of Seven'))[0].title, 'Three of Seven');
  assert.equal((await zen.search('Aidan Baker Dermal'))[0].duration, 892);
  assert.equal((await zen.search('Thisconaut'))[0].licenseUrl, 'https://creativecommons.org/licenses/by-nc-sa/4.0/');
  assert.deepEqual(await zen.search('эмбиент'), await zen.search('Ambient'));
  assert.ok((await zen.search('ambient')).some(t => t.id === track.id));
  assert.deepEqual(await zen.search('ambient Naive Mind'), []);
});

test('Каждая запись Zenapolæ имеет уникальный адрес и разрешённую лицензию', async () => {
  const seen = new Set();
  for (const [code, terms, , songs] of zenReleases) {
    for (const [file, name] of songs) {
      const t = (await zen.search(name)).find(t => t.filename === file);
      assert.ok(t, file);
      assert.ok(zen.valid(t));
      assert.ok(zen.url(t.stream));
      assert.equal(t.page, 'https://www.zenapolae.com/' + code);
      assert.equal(t.licenseUrl, 'https://creativecommons.org/licenses/' + terms + '/');
      assert.ok(['CC BY-SA 3.0', 'CC BY-NC-SA 4.0'].includes(t.license));
      assert.ok(!seen.has(t.stream));
      seen.add(t.stream);
    }
  }
  assert.ok(seen.size >= 140);
});

test('Подборка Zenapolæ содержит только эмбиент из таблицы загрузок по трекам', () => {
  const tracks = zen.genre('ambient');
  assert.ok(Array.isArray(tracks));
  assert.ok(tracks.length > 0 && tracks.length <= 10);
  assert.ok(tracks.every(t => t.genre === 'Эмбиент' && t.platformDownloads > 0 && zen.valid(t)));
  assert.deepEqual(tracks, [...tracks].sort((a,b) => b.platformDownloads - a.platformDownloads));
  assert.ok(tracks.some(t => t.artist === 'Venus Vulture' && t.title === 'Row Hard, Young Man'));
  assert.ok(tracks.some(t => t.artist === 'Cheval Cheval' && t.title === 'Airless Passage'));
  tracks[0].title = 'Изменено';
  assert.ok(zen.valid(zen.genre('ambient')[0]));
  assert.deepEqual(zen.genre('rap'), []);
  assert.equal(helix.genre, undefined);
});

test('SoundHelix сохраняет указание автора и ищет с диакритикой и без', async () => {
  const tracks = await helix.search('T. Schürger');
  assert.equal(tracks.length, 15);
  assert.deepEqual(tracks, await helix.search('schurger'));
  assert.ok(tracks.every(t => helix.valid(t) && t.artist === 'T. Schürger · SoundHelix' &&
    t.license === 'С указанием авторства' && t.licenseUrl === 'https://www.soundhelix.com/audio-examples'));
  assert.deepEqual(await helix.search('SoundHelix-Song-1'), [tracks[0]]);
  assert.equal(tracks[0].stream, 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3');
  assert.deepEqual(await helix.search('SoundHelix Song 8'), []);
  assert.deepEqual(await helix.search('SoundHelix Song 17'), []);
  assert.deepEqual(await helix.search('ambient'), []);
});

test('Подмену имени, источника, адреса, лицензии и числа загрузок отклоняем', async () => {
  for (const source of [zen, helix]) {
    const [item, other] = await source.search(source.label);
    assert.ok(source.valid(item));
    assert.ok(source.url(item.stream, true));
    assert.ok(!source.valid(null));
    for (const key of ['source', 'artist', 'album', 'title', 'id', 'filename', 'license', 'licenseUrl', 'page', 'kind', 'mime', 'duration', 'download', 'platformDownloads']) {
      assert.ok(!source.valid({ ...item, [key]: null }), key);
    }
    assert.ok(!source.valid({ ...item, stream: other.stream }));
    for (const address of [item.stream + '?x', item.stream + '#x', item.stream.replace('www.', 'www.evil.'),
      item.stream.replace('https:', 'http:'), item.stream.replace(item.filename, 'unknown.mp3')]) {
      assert.ok(!source.valid({ ...item, stream: address }));
      assert.ok(!source.url(address));
      assert.ok(!source.url(address, true));
    }
    item.artist = 'Изменено';
    assert.ok(!source.valid(item));
    assert.ok(source.valid((await source.search(source.label))[0]));
  }
});

test('Пустой или отменённый запрос не выводит каталог', async () => {
  const signal = AbortSignal.abort();
  for (const source of [zen, helix]) {
    for (const query of [null, '   ', '..', 'a'.repeat(161)]) assert.deepEqual(await source.search(query), []);
    await assert.rejects(source.search(source.label, signal), { name: 'AbortError' });
  }
  assert.throws(() => zen.genre('ambient', signal), { name: 'AbortError' });
});
