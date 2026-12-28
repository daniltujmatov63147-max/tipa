import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYLIST_LIMIT, parsePlaylist } from '../src/playlist-input.js';
import {
  cleanTrack, queryFor, listId, makeList, mergeSelection, toggleKeys, embedFromLink,
  indexLocal, localCopy, songId, albumOrder, bestCandidate, endpoint, fromServer, serviceName,
} from '../src/playlist-model.js';
import { validTrack, downloadable, fetchRecording, fingerprint, createSearch } from '../src/search-core.js';

const song = {title:'Лёд',artist:'Группа',duration:180};
const raw = {title:'  Список  ',tracks:[song,{...song,title:'Лес'},song,{...song,title:'Вода'}]};
const keySet = list => new Set(list.tracks.map(t=>t.key));
const youtube = parsePlaylist('https://www.youtube.com/playlist?list=PLdemo&si=ignore');
const server = 'https://reader.example/resolve';

test('Один плейлист сохраняет идентификатор после смены ссылки и ключа доступа',async()=>{
  const a=parsePlaylist('https://vk.com/music/playlist/-42_18_privateKey');
  const b=parsePlaylist('https://vk.ru/music/playlist/-42_18_newKey');
  const id=await listId(a,raw);
  assert.match(id,/^pl-[a-f0-9]{32}$/);
  assert.equal(await listId(b,{}),id);
  for(const entry of [{...a,owner:'42'},{...a,id:'19'},{...a,platform:'yandex'}])
    assert.notEqual(await listId(entry,raw),id);
  const local=await listId(null,raw);
  assert.equal(await listId(null,structuredClone(raw)),local);
  assert.notEqual(await listId(null,{...raw,tracks:raw.tracks.slice().reverse()}),local);
  const list=makeList(raw,a.platform,id);
  assert.ok(!JSON.stringify(mergeSelection(null,list,keySet(list))).includes('privateKey'));
});

test('Отдельные повторы песни остаются на своих местах при повторном и частичном переносе',()=>{
  const list=makeList(raw,'spotify','pl-test');
  assert.equal(keySet(list).size,4);
  const [a,b,c,d]=list.tracks;
  const keys=new Set([c.key]);
  const first=mergeSelection(null,list,keys,1);
  assert.deepEqual(first.tracks,[c]);
  const expanded=toggleKeys(keys,[a,c,d]);
  assert.deepEqual([...keys],[c.key]);
  assert.deepEqual(toggleKeys(expanded,[a,d]),keys);
  const second=mergeSelection(first,list,expanded,2);
  assert.deepEqual(second.tracks,[a,c,d]);
  const third=mergeSelection(second,list,new Set([b.key]),3);
  assert.deepEqual(third.tracks,list.tracks);
  assert.equal(third.added,1);
  assert.equal(third.updated,3);
  assert.equal(third.title,'Список');
  assert.deepEqual(mergeSelection(third,list,keySet(list),3),third);
  assert.throws(()=>mergeSelection(null,list,new Set()),/Выбери/);
  const partial=makeList({tracks:[raw.tracks[0]],partial:true},'spotify','pl-test');
  assert.deepEqual(mergeSelection(third,partial,keySet(partial)).tracks,list.tracks);
});

test('Список помечается неполным при пропусках, заголовок и строки нормализуются',()=>{
  const list=makeList({title:'',tracks:[null,raw.tracks[1],{title:' '},song]},'vk','id',' Полка ');
  assert.equal(list.partial,true);
  assert.equal(list.title,'Полка');
  assert.deepEqual(list.tracks.map(t=>t.title),['Лес','Лёд']);
  assert.equal(makeList({...raw,partial:true},'youtube','id').partial,true);
  assert.equal(makeList(raw,'spotify','id').partial,false);
  assert.equal(serviceName('__proto__'),'Список треков');
  assert.deepEqual(cleanTrack({artist:'  Артист\n Б',title:' Тест\t',duration:Infinity,file:'x',stream:'x'}),
    {artist:'Артист Б',title:'Тест'});
  assert.equal(queryFor({title:'X'.repeat(500),artist:'Y'}).length,160);
  assert.throws(()=>makeList({tracks:new Array(PLAYLIST_LIMIT+1)},'vk','id'),/больше/);
  assert.throws(()=>makeList({tracks:[null]},'vk','id'),/не найдено/);
  assert.throws(()=>makeList({},'vk','id'),/списка/);
});

test('Ссылки на одну запись объединяются независимо от рекламных параметров',()=>{
  const url='https://music.youtube.com/watch?v=abcdefghijk';
  const list=makeList({tracks:[{...song,url:url+'&si=token'},{...song,url:'https://youtu.be/abcdefghijk'}]},'youtube','id');
  assert.ok(list.tracks.every(t=>t.url===url));
  assert.equal(keySet(list).size,2);
  const copy=makeList({tracks:[{...song,title:'Исправленное имя',url}]},'youtube','id');
  const previous=mergeSelection(null,list,keySet(list));
  const result=mergeSelection(previous,copy,keySet(copy));
  assert.equal(result.tracks.length,2);
  assert.equal(result.tracks[0].title,'Исправленное имя');
});

test('Произвольные адреса и поля загрузки не попадают в медиатеку',()=>{
  for (const url of ['javascript:alert(1)','file:///song.mp3','https://open.spotify.com.evil.example/track/1',
    'https://soundcloud.com@bad.example/user/title','https://music.youtube.com/watch?v=invalid',
    'https://example.test/record.mp3','https://soundcloud.com/user/sets/test']) {
    assert.deepEqual(cleanTrack({...song,url,download:true,kind:'full',license:'CC0'}),song);
    assert.equal(embedFromLink({...song,url}),null);
  }
  for(const url of ['https://vk.com/audio-123_42','https://music.yandex.ru/album/11/track/333']){
    assert.ok(cleanTrack({...song,url}).url);
    assert.equal(embedFromLink({...song,url}),null);
  }
});

test('Виджеты сохраняют ссылку и не могут стать файлами для скачивания',async t=>{
  const mock=t.mock.method(globalThis,'fetch',()=>{throw Error('Неожиданный запрос');});
  for (const [source,url,host] of [
    ['spotify','https://open.spotify.com/track/'+'A'.repeat(22),'open.spotify.com'],
    ['soundcloud','https://soundcloud.com/artist/track','w.soundcloud.com'],
    ['youtube','https://youtu.be/abcdefghijk','www.youtube-nocookie.com'],
    ['apple','https://music.apple.com/ru/album/collection/111?i=222','embed.music.apple.com'],
  ]) {
    const track=embedFromLink({...song,url});
    assert.equal(track.source,source);
    assert.equal(new URL(track.stream).hostname,host);
    assert.equal(track.duration,180);
    assert.ok(validTrack(track));
    assert.equal(downloadable(track),false);
    for(const edit of [{id:track.id+'x'},{page:'https://other.example/'},{stream:'https://other.example/'},{download:true}])
      assert.equal(validTrack({...track,...edit}),false);
    await assert.rejects(fetchRecording(track,fingerprint(track)),/preview/);
  }
  assert.equal(mock.mock.callCount(),0);
});

test('Сопоставление учитывает исполнителя, вариант песни, длительность и доступ к файлу',()=>{
  const changed=[{...song,artist:'Другая группа'},{...song,title:'Лёд (Live)'},{...song,duration:260}];
  const saved={...song,title:'ЛЕД',artist:'Группа feat. Гость'};
  const clip={...song,duration:210}, bound={artist:'x',title:'y',song:songId(song),duration:9};
  assert.equal(localCopy(indexLocal([clip]),song),clip);
  assert.equal(localCopy(indexLocal([{...song,duration:240}]),song),null);
  assert.equal(localCopy(indexLocal([clip,bound]),song),bound);
  const swapped={artist:song.title,title:song.artist,duration:181};
  assert.equal(localCopy(indexLocal([swapped]),song),swapped);
  const exact={artist:'Gruppa',title:'Led',duration:181};
  const tags={artist:'tag',title:'demo',sourceTitle:'Лёд',sourceArtist:'Группа',duration:181};
  assert.equal(localCopy(indexLocal([tags]),song),tags);
  assert.equal(localCopy(indexLocal([{...song,duration:184},exact]),song),exact);
  assert.equal(localCopy(indexLocal(changed),song),null);
  assert.equal(localCopy(indexLocal([...changed,saved]),song),saved);
  assert.equal(localCopy(indexLocal([song]),{...song,artist:''}),null);
  const file={...song,download:true,kind:'full'};
  const wrong=[...changed.map(r=>({...file,...r})),{...file,kind:'embed'},{...file,download:false},{...file,duration:190}];
  assert.equal(bestCandidate(wrong,song),null);
  assert.equal(bestCandidate([file],{...song,artist:''}),null);
  const close={...file,duration:181};
  assert.equal(bestCandidate([...wrong,{...file,duration:0},{...file,duration:184},close],song),close);
});

test('Сервер видит только канонический URL. Cookie, токены и перенаправления отключены',async t=>{
  assert.equal(endpoint('  '),'');
  assert.equal(endpoint(' http://127.0.0.1:8080/a '),'http://127.0.0.1:8080/a');
  for(const v of ['http://server.example/a','https://user:passwd@server.example/',server+'?token=a',server+'#id','data:text/plain,x'])
    assert.throws(()=>endpoint(v));
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json(raw));
  await assert.rejects(fromServer(server,{...youtube,platform:'spotify'}));
  await assert.rejects(fromServer(server,parsePlaylist('https://vk.com/music/playlist/-42_18_privateKey')));
  await assert.rejects(fromServer('',youtube));
  assert.equal(mock.mock.callCount(),0);
  const c=new AbortController();
  assert.deepEqual(await fromServer(server,{...youtube,secret:'ignored'},c.signal),raw);
  const [path,opts]=mock.mock.calls[0].arguments;
  assert.equal(path,server);
  assert.deepEqual(JSON.parse(opts.body),{url:youtube.url});
  assert.equal(opts.method,'POST');
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.referrerPolicy,'no-referrer');
  assert.equal(opts.cache,'no-store');
  assert.equal(opts.signal,c.signal);
});

test('Проверяются тип, размер и ошибки ответа сервера',async t=>{
  const res=[
    new Response('<html></html>'),
    Response.json(raw,{headers:{'content-length':'9000000'}}),
    new Response(new Uint8Array(8*1024*1024+1),{headers:{'content-type':'application/json'}}),
    Response.json({error:'Нет\nдоступа'},{status:403}),
    Response.json({error:'Пустой список'}),
    Response.json({},{status:503}),
    new Response('bad json',{headers:{'content-type':'application/json'}}),
  ];
  t.mock.method(globalThis,'fetch',async()=>res.shift());
  for(const pattern of [/адрес сервера/,/большой/,/большой/,/Нет доступа/,/Пустой список/,/плейлист/,/JSON/i])
    await assert.rejects(fromServer(server,youtube),pattern);
});

test('После повтора недостающие записи встают на свои места в альбоме',()=>{
  const list=makeList(raw,'file','list');
  const tracks=new Map(list.tracks.map((t,i)=>[i+1,{...t,id:i+1}]));
  tracks.set(6,{...song,id:6,title:'Добавлено вручную'});
  const ids=new Map([[list.tracks[1].key,2]]);
  assert.deepEqual(albumOrder(list,[1,4,5,6],ids,tracks),[1,2,4,6]);
});

test('Отмена загрузки плейлиста и связанных поисков прерывает запросы и поздние результаты',async t=>{
  t.mock.method(globalThis,'fetch',async(_,init)=>new Promise((resolve,reject)=>{
    init.signal.addEventListener('abort',()=>reject(init.signal.reason));
  }));
  const c=new AbortController();
  const reading=fromServer(server,youtube,c.signal);
  let stop=0, callback=0;
  const run=createSearch({archive:(_,signal)=>new Promise(resolve=>{
    signal.addEventListener('abort',()=>{stop++; resolve([]);});
  })});
  const search=run('x',['archive'],()=>callback++,c.signal);
  c.abort();
  await assert.rejects(reading,{name:'AbortError'});
  await search;
  await run('x',['archive'],()=>callback++,c.signal);
  assert.equal(stop,1);
  assert.equal(callback,0);
});
