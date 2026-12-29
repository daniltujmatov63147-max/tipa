import test from 'node:test';
import assert from 'node:assert/strict';
import {amfasURL,validAmfas} from '../src/search-amfas.js';

const endpoint='https://amfas-tracks.allmyfas.workers.dev';
const id=n=>n.toString(16).padStart(8,'0')+'-abcd-4567-8000-0123456789ab';
const link=(n,name='One.wav')=>'https://www.dropbox.com/scl/fi/'+String(n).padStart(21,'a')+'/'+name+'?rlkey='+'z'.repeat(25)+'&dl=0';
const source=(n,changes={})=>({id:id(n),audio:link(n),title:'Midnight',feel:['electronic','hip-hop'],...changes});
async function setup(t,name,data) {
  const calls=[];
  const {searchAmfas}=await import('../src/search-amfas.js?test='+name);
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls.push({url,opts});
    assert.equal(url,endpoint);
    return Response.json(data);
  });
  return {calls,search:searchAmfas};
}

test('AMFAS запрашивает только метаданные автора, ищет по псевдониму, тегу и названию',async t=>{
  const {calls,search}=await setup(t,'labels',{tracks:[
    source(1,{finalName:'Midnight rain'}),
    source(2,{audio:link(2,'Two.MP3').replace('&dl=0','&e=1&dl=0')}),
    source(3,{audio:link(2,'Two.MP3').replace('&dl=0','&e=1&dl=0')}),
    source(4,{title:'Alone',feel:['ambient']}),
  ]});
  const signal=new AbortController().signal;
  const rows=await search('midnight',signal);
  assert.deepEqual(rows.map(x=>x.title),['Midnight','Midnight rain']);
  assert.ok(rows.every(validAmfas));
  assert.equal(rows[0].artist,'Stephen McLeod aka allmyfriendsaresynths');
  assert.equal(rows[0].license,'CC BY-NC-SA 4.0');
  assert.equal(rows[0].licenseUrl,'https://creativecommons.org/licenses/by-nc-sa/4.0/');
  assert.equal(rows[0].mime,'audio/mpeg');
  assert.equal(rows[1].mime,'audio/wav');
  assert.equal(rows[1].page,'https://musiclibrary.allmyfriendsaresynths.com/#amfas-00000001-midnight-rain');
  assert.equal(rows[1].stream,link(1).replace('www.dropbox.com','dl.dropboxusercontent.com').replace('&dl=0',''));
  assert.equal((await search('эмбиент'))[0].title,'Alone');
  assert.equal((await search('электроника хип-хоп Stephen McLeod')).length,2);
  assert.equal((await search('allmyfriendsaresynths')).length,3);
  assert.deepEqual(await search('ненайденный трек'),[]);
  assert.equal(calls.length,1);
  assert.equal(calls[0].opts.signal,signal);
  assert.equal(calls[0].opts.credentials,'omit');
  assert.equal(calls[0].opts.redirect,'error');
  assert.equal(calls[0].opts.referrerPolicy,'no-referrer');
  await assert.rejects(search('rain',AbortSignal.abort()),{name:'AbortError'});
});

test('AMFAS исключает отрывки, приватные записи, строки без файлов и подменённые адреса',async t=>{
  const valid=source(7);
  const a=link(1);
  const fake=[undefined,null,'',a.replace('https','http'),a.replace('www.dropbox.com','dropbox.invalid'),
    a.replace('www.','login@www.'),a.replace('com/','com:8080/'),a.replace('/fi/','/fo/'),
    a.replace('One','..%2fOne'),a.replace('One','../One'),a.replace('One.wav','header.html'),
    a.replace('One.wav','preview.wav'),a+'#fragment',a+'&foo=42',a.replace('rlkey','other')];
  const {search}=await setup(t,'bad-links',{tracks:[null,source(2,{id:'not-an-id'}),
    source(3,{is_private:true}),source(4,{is_preview:true}),source(5,{title:'Midnight (snippet)'}),
    source(6,{downloadable:false}),...fake.map(audio=>source(1,{audio})),valid]});
  const rows=await search('Midnight');
  assert.equal(rows.length,1);
  const first=rows[0];
  assert.ok(validAmfas(first));
  for (const props of [{id:'amfas:'+id(7)},{artist:'other'},{license:'CC0'},{licenseUrl:'https://example.test'},
    {page:'https://example.test'}, {title:'other'}, {filename:'other.mp3'}, {download:false},
    {stream:first.stream.replace('a7/','a8/')},{stream:first.stream.replace('One','Another')}])
    assert.equal(validAmfas({...first,...props}),false);
  assert.equal(validAmfas(null),false);
  const url=first.stream;
  for (const bad of [a,null,url+'#',url+'&x=1',url.replace('.com/','.com.test/'),url.replace('dl.','name@dl.'),
    url.replace('.com/','.com:444/'),url.replace('One.wav','One.txt'),url.replace('One.wav','../One.wav')])
    assert.equal(amfasURL(bad,true),false);
  const cdn='https://dl.dropboxusercontent.com/cd/0/get/'+'x'.repeat(38);
  assert.equal(amfasURL(cdn,true),true);
  assert.equal(amfasURL(cdn,false),false);
  assert.equal(validAmfas({...first,stream:cdn}),false);
});

test('AMFAS не скрывает сбои сервиса и не запрашивает данные после отмены',async t=>{
  const {calls,search}=await setup(t,'failure',{error:'catalog unavailable'});
  await assert.rejects(search('music',AbortSignal.abort()),{name:'AbortError'});
  assert.deepEqual(await search('---'),[]);
  assert.equal(calls.length,0);
  await assert.rejects(search('artist'),/AMFAS/);
  const ac=new AbortController();
  globalThis.fetch.mock.mockImplementation(async()=>({ok:true,json:async()=>{
    ac.abort();
    return {tracks:[source(1)]};
  }}));
  await assert.rejects(search('artist',ac.signal),{name:'AbortError'});
  globalThis.fetch.mock.mockImplementation(async()=>Response.json({tracks:[]}));
  assert.deepEqual(await search('Midnight'),[]);
});

test('AMFAS ограничивает выдачу и обновляет индекс через 15 минут',async t=>{
  const data={tracks:Array.from({length:25},(_,i)=>source(i+1))};
  const {search,calls}=await setup(t,'expires',data);
  const start=Date.now();
  t.mock.method(Date,'now',()=>start);
  assert.equal((await search('Midnight')).length,20);
  data.tracks=[source(1,{title:'Another'})];
  assert.deepEqual(await search('Another'),[]);
  Date.now.mock.mockImplementation(()=>start+15*60*1000);
  assert.equal((await search('Another')).length,1);
  assert.equal(calls.length,2);
});
