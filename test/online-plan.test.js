import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTrack, findRecording, setOrder, stepIndex, playlistEntry, sameRecording } from '../src/online-plan.js';
import { downloadable, validTrack, fetchRecording, fingerprint } from '../src/search-core.js';
import { appleLink, deezerLink } from '../src/search-catalog.js';

const song={artist:'Группа',title:'Прогулка',duration:210};
const direct={...song,source:'archive',id:'archive:test:track.wav',kind:'full',download:true,
  stream:'https://archive.org/download/test/track.wav',page:'https://archive.org/details/test',
  mime:'audio/wav',filename:'track.wav',license:'CC0'};
const stream={...song,source:'audius',id:'audius:abc31',kind:'stream',download:false,
  page:'https://audius.co/test/music',stream:'https://api.audius.co/v1/tracks/abc31/stream?app_name=HollowMusic'};
const apple={...appleLink('https://music.apple.com/gb/song/test/1234'),...song};
const widget={...deezerLink('https://deezer.com/track/1'),...song};

test('Только подтверждённые полные записи доступны для непрерывного воспроизведения',()=>{
  assert.equal(fullTrack(direct),true);
  assert.equal(fullTrack(stream),true);
  assert.equal(fullTrack(apple),false);
  assert.equal(fullTrack(apple,true),true);
  assert.equal(fullTrack(widget,true),false);
  assert.equal(fullTrack({...direct,download:false}),false);
  assert.equal(fullTrack({...stream,stream:direct.stream}),false);
  assert.equal(fullTrack({...apple,id:'apple:8'},true),false);
});

test('Стрим и MusicKit не попадают в ветку скачивания даже после прослушивания',async t=>{
  const mock=t.mock.method(globalThis,'fetch',()=>{throw Error('Неожиданный запрос');});
  for (const track of [stream,apple,widget]) {
    assert.ok(validTrack(track));
    assert.equal(downloadable(track),false);
    await assert.rejects(fetchRecording(track,fingerprint(track)),/preview/);
  }
  assert.equal(mock.mock.callCount(),0);
});

test('Подбор версии требует совпадения имени и названия и проверяет длительность',()=>{
  const bad=[{...direct,artist:'Другая группа'},{...direct,title:'Прогулка (Live)'},{...stream,duration:217},widget];
  assert.equal(findRecording(bad,apple),null);
  assert.ok(!sameRecording(apple,{...song,artist:''}));
  assert.equal(findRecording([apple,{...direct,duration:0},{...direct,duration:214},stream,...bad],apple),stream);
  assert.equal(findRecording([apple,widget],song,true),apple);
  assert.equal(findRecording([apple,widget],song,false),null);
});

test('Порядок, повторы и перемешивание сохраняют текущую позицию одинаковых треков',()=>{
  const s={list:[song,song,stream,direct],order:[0,1,2,3],index:1,shuffle:false,repeat:'off'};
  setOrder(s,true,()=>.83);
  assert.equal(s.order[s.index],1);
  assert.equal(new Set(s.order).size,4);
  assert.equal(stepIndex(s,-1),-1);
  setOrder(s,false);
  assert.equal(s.index,1);
  assert.deepEqual(s.order,[0,1,2,3]);
  s.index=3;
  assert.equal(stepIndex(s,1,true),-1);
  s.repeat='all';
  assert.equal(stepIndex(s,1,true),0);
  s.index=0;
  assert.equal(stepIndex(s,-1),3);
  s.repeat='one';
  assert.equal(stepIndex(s,1,true),0);
  assert.equal(stepIndex(s,1),1);
});

test('У трека из плейлиста локальная копия имеет приоритет, произвольные ссылки не воспроизводятся',()=>{
  const row={...song,key:'k1',stream:'https://invalid.example/download',url:'https://invalid.example/'};
  const item=playlistEntry(row,apple,{...song,id:'existing'});
  assert.equal(item.deviceId,'existing');
  assert.equal(item.key,row.key);
  assert.equal(playlistEntry(row,apple).id,apple.id);
  const lookup=playlistEntry(row);
  assert.equal(lookup.kind,'lookup');
  assert.equal(lookup.stream,undefined);
  assert.equal(fullTrack(lookup),false);
});
