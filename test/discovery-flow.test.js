import test from 'node:test';
import assert from 'node:assert/strict';
import { FILES, downloadable, validTrack, interleave, fetchRecording, fingerprint, listened } from '../src/search-core.js';
import { localMatches, matchQuality } from '../src/catalog-tools.js';

const basic = { artist:'Пример', title:'Ветер', duration:120, license:'Public domain', mime:'audio/mpeg',
  download:true, kind:'full', filename:'demo.mp3' };
const path = 'a'.repeat(40)+'/Epic/Example.mp3';
const id = 'aabbccdd-2345-1234-bbcc-1234567890ab';
const tracks = [
  {...basic, source:'loc', id:'loc:jukebox-8', page:'https://www.loc.gov/item/jukebox-8/', year:1911,
    filename:'jukebox-8.mp3', stream:'https://tile.loc.gov/streaming-services/iiif/service:mbrsrs:mbrsjukebox:mock:recording/full/full/0/full/default.mp3'},
  {...basic, source:'freepd', id:'freepd:' + 'b'.repeat(40), license:'CC0', filename:'Example.mp3',
    page:'https://github.com/0lhi/FreePD/blob/' + path, stream:'https://raw.githubusercontent.com/0lhi/FreePD/' + path},
  {...basic, source:'jamendo', id:'jamendo:11', license:'CC BY 4.0', licenseUrl:'https://creativecommons.org/licenses/by/4.0/',
    filename:'jamendo-11.mp3', page:'https://www.jamendo.com/track/11', stream:'https://prod-1.storage.jamendo.com/download/track/11/mp32/'},
  {...basic, source:'openverse', id:'openverse:' + id, page:'https://openverse.org/audio/'+id+'/',
    stream:'https://upload.wikimedia.org/wikipedia/commons/0/0a/Example.mp3'},
];

test('Все новые каталоги проходят общую проверку и требуют прослушивания именно выбранного файла', async t=>{
  const calls = [];
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(url);
    const r = new Response(new Uint8Array([0,1,2]),{headers:{'content-type':'audio/mpeg'}});
    Object.defineProperty(r,'url',{value:url});
    return r;
  });
  for (const track of tracks) {
    assert.ok(FILES.includes(track.source));
    assert.ok(validTrack(track),track.source);
    assert.ok(downloadable(track),track.source);
    assert.ok(!validTrack({...track,stream:'https://example.org/a.mp3'}));
    assert.ok(!validTrack({...track,download:false}));
    assert.ok(!validTrack({...track,license:'unknown'}));
    const a = {currentSrc:track.stream,played:{length:1,start:()=>0,end:()=>2}};
    assert.ok(listened(a,track));
    assert.ok(!listened({...a,muted:true},track));
    await assert.rejects(fetchRecording(track,''),/preview/);
    const file = await fetchRecording(track,fingerprint(track));
    assert.equal(file.type,track.mime);
    assert.equal(file.size,3);
  }
  assert.deepEqual(calls,tracks.map(t=>t.stream));
});

test('Один и тот же файл из двух каталогов появляется в общей выдаче один раз',()=>{
  const ov=tracks[3], twin={...ov,source:'commons',id:'commons:8',page:'https://commons.wikimedia.org/wiki/File:Example.mp3'};
  assert.ok(validTrack(twin));
  assert.deepEqual(interleave([[twin],[ov,tracks[0]]]),[twin,tracks[0]]);
});

test('Локальные совпадения исключают внешние ссылки, другого артиста и заметно отличающиеся версии',()=>{
  const items = [tracks[0],{...basic,id:'user'}, {...basic,artist:'Другое имя'}, {...basic,duration:2000}, {...basic,title:'Ветер (Live)'}];
  assert.deepEqual(localMatches(items,'Пример Ветер',basic),[items[1]]);
  assert.ok(matchQuality(items[1],basic) > matchQuality(items[4],basic));
  assert.deepEqual(localMatches(items,'ветер пример').map(t=>t.title),['Ветер','Ветер','Ветер (Live)']);
  assert.deepEqual(localMatches(items,''),[]);
});
