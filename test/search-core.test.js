import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSearch, interleave, listened, downloadable, validTrack, fingerprint, pasted, fetchRecording } from '../src/search-core.js';

const one = {
  source: 'archive', id: 'archive:one:demo.wav', title: 'Проба', artist: 'Hollow',
  page: 'https://archive.org/details/one', stream: 'https://archive.org/download/one/demo.wav',
  kind: 'full', download: true, mime: 'audio/wav', license: 'CC0', filename: 'demo.wav',
};
const two = { ...one, stream: 'https://archive.org/download/one/other.wav', id: 'archive:one:other.wav' };
const player = {
  currentSrc: one.stream, duration: 40, currentTime: 29, muted: false, volume: 1,
  played: {length: 2, start: i => [0, 29][i], end: i => [0.6, 29.7][i]},
};

test('перемотка, пауза до начала, ошибка и отключённый звук не засчитываются как прослушивание', () => {
  assert.equal(listened(player, one), true);
  assert.equal(listened(player, two), false);
  for (const change of [{error:{}},{muted:true},{volume:0},{seeking:true},{played:{length:0}}, {played:{...player.played, length:1}}]) {
    assert.equal(listened({...player,...change}, one), false);
  }
});

test('плеер площадки, подмена адреса и неясная лицензия не разрешают скачивание', () => {
  assert.ok(validTrack(one));
  for (const patch of [{license:''},{license:'unknown'},{kind:'embed'},{download:false},
    {stream:'https://archive.org.example.com/download/one/a.mp3'}, {stream:'http://archive.org/download/one/a.mp3'},
    {stream:'https://archive.org@localhost/download/one/a.mp3'}, {filename:'demo.exe'}]) {
    assert.equal(downloadable({...one,...patch}), false);
  }
  for(const url of ['https://music.apple.com/gb/song/test/1234','https://deezer.com/track/7123']) {
    const [item] = pasted(url);
    assert.ok(validTrack(item));
    assert.equal(validTrack({...item, stream:one.stream}),false);
    assert.equal(downloadable(item),false);
  }
  assert.deepEqual(pasted('https://example.org/song?token=private'),[]);
  assert.equal(pasted('музыка для сна'),null);
});

test('используется адрес прослушанной версии и только после явного запроса', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array([34,35]), { headers: { 'Content-Type': 'audio/wav' } }));
  for (const track of [two,{...one,stream:two.stream},{...one,license:'Public domain'}]) {
    await assert.rejects(fetchRecording(track, fingerprint(one)), /preview/);
  }
  await assert.rejects(fetchRecording(one, ''), /preview/);
  assert.equal(mock.mock.callCount(),0);
  const output = await fetchRecording(one, fingerprint(one));
  assert.equal(mock.mock.callCount(),1);
  assert.equal(mock.mock.calls[0].arguments[0],one.stream);
  assert.equal(output.type,one.mime);
  assert.deepEqual([...new Uint8Array(await output.arrayBuffer())],[34,35]);
  assert.notEqual(output.name, (await fetchRecording(two,fingerprint(two))).name);
});

test('при ошибке сервера, незавершённой загрузке, превышении размера или возврате страницы файл не импортируется',async t=>{
  const mock = t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}));
  const grab = () => fetchRecording(one,fingerprint(one));
  await assert.rejects(grab(),/unavailable/);
  for (const [headers, expected] of [[{'content-type':'text/html'},/invalid/],[{'content-length':128000000},/size/],[{'content-length':4000},/incomplete/]]) {
    mock.mock.mockImplementation(async () => new Response(new Uint8Array(8),{headers}));
    await assert.rejects(grab(),expected);
  }
});

test('медленный старый поиск не меняет новую выдачу, отказ одной площадки не мешает остальным', async () => {
  let finish;
  const run = createSearch({
    archive: q => q === 'old' ? new Promise(resolve => {finish=resolve;}) : [two],
    commons: async () => { throw Error('unavailable'); }
  });
  const updates = [];
  const receive = (source, result) => updates.push([source, result.error, ...result.tracks.map(t=>t.id)]);
  const old = run('old',['archive'],receive);
  await run('new',['commons','archive'],receive);
  finish([one]);
  await old;
  assert.deepEqual(updates.sort(),[['archive',false,two.id],['commons',true]]);
});

test('результаты чередуются без повторов', () => {
  assert.deepEqual(interleave([[one,{id:'A'}],[two,one],[],[{id:'C'}]]).map(x=>x.id),[one.id,two.id,'C','A']);
});

test('отмена поиска прерывает передачу сигнала адаптеру', async () => {
  let stopped = false;
  const run = createSearch({archive: (_, signal) => new Promise((resolve,reject) => {
    signal.addEventListener('abort',()=>{stopped=true;reject(signal.reason)});
  })});
  const old = run('old',['archive'],()=>assert.fail('stale result'));
  await run('',[],()=>{});
  await old;
  assert.equal(stopped,true);
});
