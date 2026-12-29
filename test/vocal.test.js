import test from 'node:test';
import assert from 'node:assert/strict';
import { vocalSources } from '../src/search-vocal.js';
import { releases } from '../src/vocal-index.js';
import { candidatesFor, transferQueries } from '../src/playlist-model.js';

const catalog=vocalSources.quoteunquote;

test('Quote Unquote Records — у всех позиций есть уникальный адрес MP3 и точная лицензия из карточки релиза',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{ throw Error('Поиск не должен скачивать файлы'); });
  const streams=new Set();
  for (const [code,artist,album,year,,tracks,legacy] of releases) {
    assert.match(code,/^\d{3}$/);
    assert.ok(artist && album && year>=2000 && year<=2026);
    for (const [number,title] of tracks) {
      assert.match(number,/^\d{2,3}$/);
      const id='quoteunquote:'+code+':'+number;
      const results=await catalog.search(artist+' '+title);
      const track=results.find(row=>row.id===id);
      assert.ok(track,id+' · '+title);
      assert.ok(catalog.valid(track) && catalog.url(track.stream,false,track));
      assert.equal(track.page,'https://www.quoteunquoterecords.com/qur'+code+'.htm');
      assert.equal(track.stream,'https://www.quoteunquoterecords.com/qur'+code+'/'+number+'.mp3');
      assert.equal(track.license,legacy?'CC BY-NC-SA 2.5':'CC BY-NC-SA 3.0 US');
      assert.equal(track.licenseUrl,'https://creativecommons.org/licenses/by-nc-sa/'+(legacy?'2.5/':'3.0/us/'));
      assert.equal(track.kind,'full');
      assert.equal(track.mime,'audio/mpeg');
      assert.equal(track.download,true);
      assert.equal(streams.has(track.stream),false);
      streams.add(track.stream);
    }
  }
  assert.equal(streams.size,798);
  assert.equal(fetch.mock.callCount(),0);
});

test('Поиск песни Roar и перенос заголовка YouTube без подмены другим артистом или ремиксом',async()=>{
  const song={source:'youtube',title:'Roar - Christmas Kids (Official Audio)',artist:'Канал'};
  const tracks=await catalog.search(transferQueries(song)[0]);
  const [track]=candidatesFor(tracks,song);
  assert.equal(track.id,'quoteunquote:044:005');
  assert.deepEqual(candidatesFor(tracks,{title:'Christmas Kids',artist:'Другой'}),[]);
  assert.deepEqual(candidatesFor(tracks,{title:'Christmas Kids (Remix)',artist:'Roar'}),[]);
  const [change]=await catalog.search('роар I cant handle change');
  assert.equal(change.title,"I Can't Handle Change");
  assert.equal(change.id,'quoteunquote:044:001');
  assert.equal((await catalog.search('Jeff Rosenstock LIKED U BETTER'))[0].id,'quoteunquote:116:003');
  assert.equal((await catalog.search('Джефф Розенсток Nausea'))[0].id,'quoteunquote:077:004');
});

test('Источник не принимает подменённые ссылки, неизвестные записи и несовпадающие лицензии',async()=>{
  const [track]=await catalog.search('Roar Christmas Kids');
  const [another]=await catalog.search('Roar I Can’t Handle Change');
  for(const delta of [{id:another.id},{artist:'Wrong'},{license:'CC0'},{licenseUrl:''},
    {page:another.stream},{stream:another.stream},{filename:'000.mp3'},{duration:1},{kind:'stream'},{platformPlays:123}])
    assert.equal(catalog.valid({...track,...delta}),false);
  assert.ok(!catalog.url(another.stream,true,track));
  const canonical=track.stream.replace('www.','');
  assert.ok(catalog.url(canonical,true,track) && !catalog.url(canonical,false,track));
  for(const url of [track.stream+'?x',track.stream.replace('005.mp3','099.mp3'),
    track.stream.replace('https:','http:'),track.stream.replace('.com/','.com.example.org/'),
    track.stream.replace('/005','/../005'),track.stream.replace('www.','user@www.')])
    assert.equal(catalog.url(url,true),false);
  assert.deepEqual(await catalog.search(''),[]);
  assert.deepEqual(await catalog.search('a'.repeat(161)),[]);
  await assert.rejects(catalog.search('Roar',AbortSignal.abort()),{name:'AbortError'});
});
