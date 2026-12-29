import test from 'node:test';
import assert from 'node:assert/strict';
import { genres, genreFor } from '../src/genre.js';
import { genreSeed, genreTracks, refreshGenre } from '../src/genre-selection.js';
import { genreCCMixter } from '../src/search-ccmixter.js';
import { FILES, available, validTrack, downloadable, fetchRecording, fingerprint, indexedCollections } from '../src/search-core.js';

const rap=genreFor('реп');
test('Все жанры содержат только готовые к скачиванию песни с показателем популярности самой песни',t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('network');});
  for (const g of genres) {
    const tracks=genreSeed(g);
    assert.ok(tracks.length>0,g.id);
    assert.ok(tracks.every(t=>validTrack(t) && t.genre===g.label && downloadable(t)));
    assert.ok(tracks.every(t=>t.kind==='full' && t.licenseUrl && t.filename && t.stream.startsWith('https://')));
    const top=genreCCMixter(g.id).slice(0,3);
    for (const song of tracks) {
      assert.ok(song.listeners>=50000 || song.source==='ccmixter' && song.recommendationCount>=30 && top.some(t=>t.id===song.id) ||
        song.source==='zenapolae' && song.platformDownloads>=2000, song.title);
    }
    assert.equal(new Set(tracks.map(t=>t.id)).size,tracks.length);
    assert.equal(new Set(tracks.map(t=>t.stream)).size,tracks.length);
    assert.deepEqual(genreTracks(g.id,tracks),tracks);
  }
  assert.equal(fetch.mock.callCount(),0);
});

test('Старые подборки отбрасывают виджеты, локальные теги, повторы и подменённые адреса',async ()=>{
  const {youtubeLink}=await import('../src/search-youtube.js');
  const popular=genreSeed(rap)[0];
  const clip={...youtubeLink('https://www.youtube.com/watch?v=nidQCt_HEsY'),genre:'Рэп',platformPlays:1e9};
  const stream={id:'audius:abc',source:'audius',kind:'stream',title:'Test',artist:'Test',duration:210,
    download:false,page:'https://audius.co/test/abc',stream:'https://api.audius.co/v1/tracks/abc/stream?app_name=HollowMusic',platformPlays:9999999,genre:'Рэп'};
  assert.ok(validTrack(clip) && validTrack(stream));
  const other=genreCCMixter(rap.id).at(-1);
  assert.deepEqual(genreTracks('rap',[null,clip,stream,{source:'local',genre:'Рэп'},popular,popular,
    {...popular,stream:'https://example.test/no.mp3'},{...popular,licenseUrl:''},
    {...other,genre:'Рэп',recommendationCount:1e6},...genreSeed(genreFor('рок'))]),[popular]);
});

test('Скачивания релиза не считаются признаком популярности отдельной песни',()=>{
  const t=indexedCollections.openalbums.genre('classical')[0];
  assert.ok(t.collectionDownloads>10000);
  assert.deepEqual(genreTracks('classical',[{...t,genre:'Классика',collectionDownloads:1e9}]),[]);
});

test('При смене жанра отменённый ответ не обновляет экран',async t=>{
  const ctrl=new AbortController();
  const fetch=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected network');});
  assert.deepEqual(await refreshGenre(rap,ctrl.signal),genreSeed(rap));
  ctrl.abort();
  await assert.rejects(refreshGenre(rap,ctrl.signal),{name:'AbortError'});
  assert.equal(fetch.mock.callCount(),0);
});

test('У новых каталогов проверяются ссылки, права и предпрослушивание до импорта',async t=>{
  for (const id of ['fma','jamendoarchive','openalbums','zenapolae','soundhelix','blocsonic','enough'])
    assert.ok(FILES.includes(id) && available(id));
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([0]),{headers:{'Content-Type':'audio/mpeg'}}));
  const queries={openalbums:'NIN Discipline',zenapolae:'ambient',soundhelix:'SoundHelix Song 1',blocsonic:'hip hop',enough:'ambient'};
  for (const [id,q] of Object.entries(queries)) {
    const [row]=await indexedCollections[id].search(q);
    assert.ok(row && validTrack(row) && downloadable(row),id);
    assert.equal(indexedCollections[id].url(new URL(row.stream).href,true),true,id);
    assert.equal(validTrack({...row,stream:'https://example.test/test.mp3'}),false,id);
    assert.equal(validTrack({...row,license:''}),false,id);
    const before=fetch.mock.callCount();
    await assert.rejects(fetchRecording(row,''),/preview/);
    assert.equal(fetch.mock.callCount(),before);
    const file=await fetchRecording(row,fingerprint(row));
    assert.equal(file.size,1);
  }
});

test('Сортировки по оценкам и скачиваниям удалены, сортировка по прослушиваниям сохранена',async ()=>{
  const {sortTracks,sortLabels}=await import('../src/catalog-tools.js');
  const tracks=[{platformPlays:1},{platformPlays:9}];
  for (const k of ['platformDownloads','collectionDownloads','recommendationCount']) assert.ok(!(k in sortLabels));
  assert.equal(sortTracks(tracks,'popular')[0],tracks[1]);
});

test('Песни для прослушивания онлайн из старых подборок остаются отдельным списком',async()=>{
  const {genreStreams}=await import('../src/genre-selection.js');
  const stream={id:'audius:abc',source:'audius',kind:'stream',title:'Test',artist:'Test',duration:210,
    download:false,page:'https://audius.co/test/abc',stream:'https://api.audius.co/v1/tracks/abc/stream?app_name=HollowMusic',platformPlays:5};
  const popular=genreSeed(rap)[0];
  assert.deepEqual(genreStreams('rap',[null,popular,stream,stream,{...stream,id:'audius:x',stream:'https://example.test/x'}]),[stream]);
  assert.deepEqual(genreTracks('rap',[popular,stream]),[popular]);
});
