import test from 'node:test';
import assert from 'node:assert/strict';
import { artistFile, releaseFor, searchReleases } from '../src/release-pages.js';
import { artistSources, validTrack, downloadable, fetchRecording } from '../src/search-core.js';
import { findRecordings } from '../src/transfer-sources.js';
import { artwork } from '../src/catalog-tools.js';

test('Три каталога содержат только одобренные MP3, подмена файла или страницы отклоняется',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('Сеть не требуется');});
  const urls=new Set();
  for (const source of Object.values(artistSources)) {
    const songs=source.entries();
    for (const song of songs) {
      assert.ok(validTrack(song) && downloadable(song),song.id);
      assert.ok(source.url(song.stream,false,song));
      assert.match(song.stream,/^https:\/\/[^?#]+\.mp3$/);
      assert.ok(!urls.has(song.stream));
      urls.add(song.stream);
      if (song.art) assert.equal(artwork(song.art),song.art);
      assert.equal(validTrack({...song,page:'https://example.invalid'}),false);
      assert.equal(validTrack({...song,stream:'https://example.invalid/a.mp3'}),false);
    }
    assert.ok(!source.url(songs[0].stream,true,songs[1]));
    await assert.rejects(fetchRecording(songs[0],''),/preview/);
  }
  assert.equal(urls.size,891);
  assert.equal(fetch.mock.callCount(),0);
});

test('PromoDJ проверяет точную версию, исполнителя, длительность и ссылку на скачивание',async()=>{
  const catalog=artistSources.promodj;
  assert.equal(catalog.entries().length,16);
  for (const row of catalog.entries()) {
    const id=row.id.slice('promodj:'.length);
    assert.ok(row.platformPlays>=10000 && row.platformDownloads>=1000);
    assert.ok(row.page.includes('/tracks/'+id+'/'));
    assert.ok(row.stream.startsWith('https://promodj.com/download/'+id+'/'));
    assert.equal(catalog.url(row.stream.replace('/download/','/listen/'),true,row),false);
    const hits=await catalog.search(row.artist+' '+row.title);
    assert.ok(hits.some(t=>t.id===row.id));
  }
  const song={artist:'DJ Groove',title:'Счастье есть 2008',duration:222};
  assert.equal(artistFile(song).id,'promodj:341057');
  assert.equal(artistFile({...song,duration:51}),null);
  assert.equal(artistFile({...song,title:'Счастье есть'}),null);
  assert.equal(artistFile({artist:'DJ Smash',title:'Moscow Never Sleeps'}),null);
  assert.equal(artistFile({artist:'DJ Грув',title:'До небес'}).id,'promodj:313532');
  assert.equal(artistFile({artist:'DJ Грув',title:'До небес (Pop House Version)'}).id,'promodj:973590');
});

test('Страницы с бесплатными альбомами не выдаются за загружаемые файлы',()=>{
  const target={source:'youtube',artist:'Канал',title:'Каста — Созвон (Official Audio)'};
  const page=releaseFor(target);
  assert.equal(page.page,'https://kasta.world/release/novinki/');
  assert.equal(searchReleases('Kasta Sozvon')[0].page,page.page);
  assert.equal(searchReleases('Каста').length,1);
  assert.equal(searchReleases('Девятый район').length,8);
  assert.equal(searchReleases('Каста Созвон',{title:'Созвон',artist:'Другой'}).length,0);
  assert.equal(searchReleases('Созвон').length,0);
  assert.equal(releaseFor({...target,title:'Каста — Созвон (Live)'}),null);
  assert.ok(!validTrack(page) && !downloadable(page));
  assert.equal(artistFile(target),null);
});

test('Перенос первым берёт подтверждённую запись из индекса без сетевого поиска',async t=>{
  const net=t.mock.method(globalThis,'fetch',()=>{throw Error('Сеть не требуется');});
  const iter=findRecordings({artist:'The Fat Rat',title:'Unity'},{online:()=>true,signal:new AbortController().signal});
  assert.equal((await iter.next()).value?.id,'thefatrat:unity');
  await iter.return();
  // Эти сайты не отдают файл странице: вместо скачивания ссылка на страницу автора.
  assert.equal(releaseFor({artist:'роар',title:'Christmas Kids'}).page,'https://www.quoteunquoterecords.com/qur044.htm');
  assert.match(releaseFor({artist:'DJ Groove',title:'До небес'}).page,/^https:\/\/promodj\.com\/djgroove\/tracks\/313532\//);
  assert.equal(releaseFor({artist:'The Fat Rat',title:'Unity'}),null);
  assert.equal(net.mock.callCount(),0);
});
