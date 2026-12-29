import test from 'node:test';
import assert from 'node:assert/strict';
import { pieces } from '../src/incompetech-catalog.js';
import { searchIncompetech, validIncompetech, incompetechURL } from '../src/search-incompetech.js';

test('Incompetech ищет локально, без запросов к музыкальному серверу, и сохраняет авторство',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('Сетевые запросы для поиска не нужны'));
  const [item]=await searchIncompetech('Кевин Маклауд — Sneaky Snitch');
  assert.equal(item.artist,'Kevin MacLeod');
  assert.equal(item.title,'Sneaky Snitch');
  assert.equal(item.duration,137);
  assert.equal(item.license,'CC BY 4.0');
  assert.equal(item.licenseUrl,'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(item.page,'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100772');
  assert.equal(item.stream,'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Sneaky%20Snitch.mp3');
  assert.ok(validIncompetech(item));
  assert.deepEqual(await searchIncompetech('USUAN1100772'),[item]);
  assert.equal((await searchIncompetech('sneaky Kevin MacLeod'))[0].title,'Sneaky');
});

test('Incompetech распознаёт музыкальные жанры, пустой запрос, отмену и непохожие записи',async()=>{
  for (const [q,label] of [['джаз','Jazz'],['электроника','Electronica'],['классика','Classical']]) {
    const rows=await searchIncompetech(q);
    assert.ok(rows.some(t=>t.genre===label));
    assert.ok(rows.every(validIncompetech));
  }
  assert.equal((await searchIncompetech('Kevin MacLeod')).length,20);
  assert.deepEqual(await searchIncompetech('Нет такого трека 00001234'),[]);
  assert.deepEqual(await searchIncompetech('...'),[]);
  assert.deepEqual(await searchIncompetech(undefined),[]);
  await assert.rejects(searchIncompetech('jazz',AbortSignal.abort()),{name:'AbortError'});
});

test('Incompetech допускает только известные адреса и закреплённые за каждой записью метаданные',async()=>{
  const [one,two]=await searchIncompetech('Kevin MacLeod');
  assert.ok(incompetechURL(one.stream));
  for (const invalid of [undefined, null, one.stream+'?sid=123',one.stream+'#hash',
     one.stream.replace('https://','http://'),one.stream.replace('https://','https://a@'),
     one.stream.replace('.com/','.com.example/'),one.stream.replace(/[^/]+$/,'Not-A-Real-Track.mp3'),
     one.stream.replace('mp3-royaltyfree/', 'elsewhere/../mp3-royaltyfree/')]) {
    assert.equal(incompetechURL(invalid),false);
    assert.equal(incompetechURL(invalid,true),false);
  }
  for (const patch of [{title:''},{artist:'Other'},{stream:two.stream},{id:two.id},{page:two.page},
    {download:false},{mime:'audio/flac'},{kind:'embed'},{filename:'anything.mp3'},
    {licenseUrl:'http://example.org/'},{license:'CC0'},{duration:1}]) {
    assert.equal(validIncompetech({...one,...patch}),false);
  }
  one.artist='Other';
  assert.equal(validIncompetech(one),false);
  assert.equal((await searchIncompetech(one.id.slice('incompetech:'.length)))[0].artist,'Kevin MacLeod');
});

test('У разных версий одного названия независимые идентификаторы, а файл берётся из каталога',async()=>{
  const rows=(await searchIncompetech('B-Roll')).filter(t=>t.title==='B-Roll');
  assert.ok(rows.length>=2);
  assert.notEqual(rows[0].id,rows[1].id);
  assert.notEqual(rows[0].stream,rows[1].stream);
  assert.ok(rows.some(t=>t.stream.endsWith('B-Roll%20%28ska%29.mp3')));
  assert.ok(rows.every(validIncompetech));
  assert.ok(pieces.length>1000);
  assert.equal(new Set(pieces.map(row=>row[0])).size,pieces.length);
});
