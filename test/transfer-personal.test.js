import test from 'node:test';
import assert from 'node:assert/strict';
import { matchPersonal } from '../src/transfer-personal.js';
import { importFiles } from '../src/import.js';

// Синтетическая тишина PCM 8 кГц, необязательные теги RIFF INFO.
function wav(name, seconds=2, fields={}) {
  function chunk(type,data) {
    const header=Buffer.alloc(8);
    header.write(type); header.writeUInt32LE(data.length,4);
    return Buffer.concat([header,data,Buffer.alloc(data.length%2)]);
  }
  const tags=Object.entries(fields).map(([k,v])=>chunk(k,Buffer.from(v+'\0')));
  const fmt=Buffer.from([1,0,1,0,64,31,0,0,64,31,0,0,1,0,8,0]);
  const data=Buffer.concat([Buffer.from('WAVE'),chunk('fmt ',fmt),
    chunk('LIST',Buffer.concat([Buffer.from('INFO'),...tags])),chunk('data',Buffer.alloc(8000*seconds,128))]);
  return new File([chunk('RIFF',data)],name,{type:'audio/wav'});
}

const track={key:'a',title:'В компы дорога',artist:'ИЛЮША',duration:2};

test('Выбирается одна ближайшая по длине запись из папки, без сети и без подмены версии',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('Сеть недоступна');});
  const file=wav('Илюша-В компы дорога.wav');
  const files=[wav('Илюша - В компы дорога (Remix).wav'),wav('Илюша - В компы дорога.wav',4),file,
    wav('Без тегов.wav'),new File(['текст'],'Илюша - В компы дорога.txt')];
  const matches=await matchPersonal(files,[track,{...track,key:'b',duration:18},
    {...track,key:'c',artist:'Другой'},{...track,key:'d'}]);
  assert.deepEqual([...matches.keys()],['a','b','d']);
  // Файл из клипа бывает длиннее или короче песни, до 45 секунд это всё ещё она.
  assert.equal(matches.get('b').file,files[1]);
  const hit=matches.get('a');
  assert.equal(hit,matches.get('d'));
  assert.equal(hit.file,file);
  assert.match(hit.id,/^local:/);
  assert.deepEqual({...hit,file:null,id:null},{file:null,id:null,source:'local',kind:'full',download:true,
    title:track.title,artist:'Илюша',duration:2});
  assert.equal(fetch.mock.callCount(),0);
});

test('Теги имеют приоритет, пропущенный тег дополняется из имени и сохраняется без onlineId',async t=>{
  const file=wav('Forest - Old title.wav',2,{INAM:'Rain'});
  const tagged=wav('Forest - Rain.wav',2,{INAM:'Rain',IART:'Another'});
  const entry={key:'one',artist:'Forest',title:'Rain'};
  const match=(await matchPersonal([tagged,file],[entry])).get(entry.key);
  assert.equal(match.file,file);
  // При записи перехватываем только транзакцию IndexedDB, без файлов на диске.
  globalThis.indexedDB={open(){
    const req={result:{transaction(){
      const tx={objectStore:()=>({put(){}})};
      queueMicrotask(()=>tx.oncomplete());
      return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());
    return req;
  }};
  t.after(()=>delete globalThis.indexedDB);
  const saved=[];
  const opts={onProgress(){},onTrack:row=>saved.push(row),sourceTrack:match};
  const result=await importFiles([file],[{onlineId:match.id}],opts);
  assert.equal(result.added,1);
  assert.equal(saved[0].artist,entry.artist);
  assert.equal(saved[0].title,entry.title);
  assert.ok(!('onlineId' in saved[0]) && !('file' in saved[0]));
  const raw=wav('Илюша-В компы дорога.wav');
  await importFiles([raw],[],{...opts,sourceTrack:undefined});
  assert.equal(saved[1].artist,'Илюша');
  assert.equal(saved[1].title,track.title);
});

test('Прогресс отправляется пакетами, отмена останавливает разбор папки',async()=>{
  const files=Array(45).fill(new File(['x'],'notes.txt'));
  const calls=[];
  await matchPersonal(files,[track],null,(...args)=>calls.push(args));
  assert.deepEqual(calls,[[20,45],[40,45],[45,45]]);
  const stop=new AbortController();
  const done=[];
  await assert.rejects(matchPersonal(files,[track],stop.signal,n=>{done.push(n);stop.abort();}),{name:'AbortError'});
  assert.deepEqual(done,[20]);
});
