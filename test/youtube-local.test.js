import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createLocalServer } from '../server.mjs';
import { searchYouTube } from '../src/search-youtube.js';

// Проверяем маршруты через обработчик запросов без сокетов и реального API.
const key='local-search-placeholder-4242';
const {server,origin}=createLocalServer({PORT:9831,YOUTUBE_API_KEY:' '+key+' '});
const host='127.0.0.1:9831';
const local={'sec-fetch-site':'same-origin'};
const url='/api/youtube?q=test';
function call({path=url,method='GET',headers=local,app=server,res=new EventEmitter()}={}) {
  return new Promise(resolve=>{
    const req={method,url:path,headers:{host,...headers}};
    res.writeHead=(status,headers)=>Object.assign(res,{status,headers});
    res.end=body=>resolve({status:res.status,headers:res.headers,text:body?.toString() || ''});
    app.emit('request',req,res);
  });
}

test('Метатег YouTube выдаётся только при наличии серверного ключа',async()=>{
  const marker='<meta name="hollow-youtube-api" content="1">';
  for (const path of ['/','/index.html?reload=1']) {
    const {text}=await call({path});
    assert.ok(text.includes(marker));
    assert.ok(text.includes('name="hollow-local-api"'));
    assert.equal(text.includes(key),false);
  }
  const {server:app}=createLocalServer({PORT:9831,YOUTUBE_API_KEY:'   '});
  assert.equal((await call({app,path:'/'})).text.includes(marker),false);
  const r=await call({app});
  assert.equal(r.status,503);
  assert.equal(JSON.parse(r.text).error.code,'key');
});

test('Запросы с другого сайта, неподходящие методы и неверные параметры не расходуют квоту',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({items:[]}));
  for (const headers of [{},{origin:'null'},{host:'example.net',origin},{origin:'https://example.net'},
    {'sec-fetch-site':'same-site'},{origin,'sec-fetch-site':'cross-site','x-hollow-search':'1'}]) {
    assert.equal((await call({headers})).status,403);
  }
  for (const method of ['POST','OPTIONS','HEAD']) assert.equal((await call({method})).status,405);
  for (const path of ['/api/youtube','/api/youtube?q=+','/api/youtube?q=x%00y',url+'&q=two',
    url+'&key=forged','/api/youtube?q='+'a'.repeat(161)]) {
    assert.equal((await call({path})).status,400);
  }
  assert.equal(fetch.mock.callCount(),0);
  for (const headers of [local,{origin},{'x-hollow-search':'1'}]) {
    assert.equal((await call({headers})).status,200);
  }
});

test('Поиск получает только карточки, ключ остаётся в заголовке запроса к YouTube',async t=>{
  const q='Группа & название + 2026';
  const videoId='abcdefghij1';
  const picture='https://i.ytimg.com/vi/'+videoId+'/mqdefault.jpg';
  const meta={id:{videoId},snippet:{title:'Песня',channelTitle:'Группа - Topic',
    thumbnails:{medium:{url:picture,extra:key},high:{url:'https://example.net/file'}},
    description:key},audio:'https://example.net/file'};
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({
    items:[meta,{id:{videoId:'invalid'},snippet:{}},null],secret:key,
  }));
  const r=await call({path:'/api/youtube?'+new URLSearchParams({q})});
  assert.equal(fetch.mock.callCount(),1);
  const [address,options]=fetch.mock.calls[0].arguments;
  const endpoint=new URL(address);
  assert.equal(endpoint.origin+endpoint.pathname,'https://youtube.googleapis.com/youtube/v3/search');
  assert.equal(endpoint.searchParams.get('q'),q);
  assert.equal(endpoint.searchParams.get('videoEmbeddable'),'true');
  assert.equal(endpoint.searchParams.get('videoSyndicated'),'true');
  assert.equal(endpoint.searchParams.get('videoCategoryId'),'10');
  assert.equal(endpoint.searchParams.has('key'),false);
  assert.ok(!endpoint.href.includes(key));
  assert.equal(options.headers['X-Goog-Api-Key'],key);
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  assert.equal(r.status,200);
  assert.equal(r.headers['Cache-Control'],'no-store');
  assert.equal(r.headers['Cross-Origin-Resource-Policy'],'same-origin');
  assert.equal(r.text.includes(key),false);
  assert.equal(r.text.includes('example.net'),false);
  const {items}=JSON.parse(r.text);
  assert.equal(items.length,1);
  assert.equal(items[0].id.videoId,videoId);
  assert.equal(items[0].snippet.thumbnails.medium.url,picture);
  assert.equal(items[0].snippet.title,'Песня');
});

test('Ошибки квоты, авторизации и стороннего ответа не раскрывают ключ',async t=>{
  let reply;
  t.mock.method(globalThis,'fetch',async()=>reply());
  for (const [status,reason,code,localStatus] of [
    [403,'quotaExceeded','quota',429],[429,'busy','quota',429],[403,'forbidden','key',403],
    [400,'keyInvalid','key',403],[502,'no','unavailable',503],
  ]) {
    reply=()=>Response.json({error:{message:key,errors:[{reason}]}},{status});
    const r=await call();
    assert.equal(r.status,localStatus);
    assert.deepEqual(JSON.parse(r.text),{error:{code}});
  }
  for (reply of [()=>new Response(key),()=>Response.json({secret:key}),()=>{throw Error(key);}]) {
    const r=await call();
    assert.equal(r.status,503);
    assert.deepEqual(JSON.parse(r.text),{error:{code:'unavailable'}});
  }
});

test('Браузер без своего ключа получает карточку от локального сервера',async t=>{
  for (const [name,value] of Object.entries({
    location:new URL(origin),localStorage:{getItem:()=>null},
    document:{querySelector:s=>s==='meta[name="hollow-youtube-api"]'},
  })) {
    const prior=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>prior?Object.defineProperty(globalThis,name,prior):Reflect.deleteProperty(globalThis,name));
  }
  const search=t.mock.method(globalThis,'fetch',async(address,options)=>{
    const u=new URL(address);
    if (u.origin===origin) {
      const {status,text}=await call({path:u.pathname+u.search,headers:Object.fromEntries(new Headers(options.headers))});
      return new Response(text,{status});
    }
    return Response.json({items:[{
      id:{videoId:'abcdefghij1'},snippet:{title:'Карточка',channelTitle:'Группа - Topic'},
    }]});
  });
  const result=await searchYouTube('Группа');
  assert.equal(search.mock.callCount(),2);
  const headersFor=site=>search.mock.calls.find(c=>new URL(c.arguments[0]).origin===site).arguments[1].headers;
  assert.equal(headersFor(origin)['X-Goog-Api-Key'],undefined);
  assert.equal(headersFor('https://youtube.googleapis.com')['X-Goog-Api-Key'],key);
  assert.equal(result[0].id,'youtube:abcdefghij1');
  assert.equal(result[0].artist,'Группа');
  assert.equal(result[0].download,false);
});

test('При закрытии соединения или тайм-ауте незавершённый запрос останавливается',async t=>{
  const timeout=t.mock.method(globalThis,'setTimeout',()=>0);
  const pending=t.mock.method(globalThis,'fetch',(_,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  for (const close of [false,true]) {
    const res=new EventEmitter();
    const response=call({res});
    const {signal}=pending.mock.calls.at(-1).arguments[1];
    const [expire,ms]=timeout.mock.calls.at(-1).arguments;
    assert.ok(ms>0 && ms<18000);
    if (close) res.emit('close'); else expire();
    assert.equal(signal.aborted,true);
    assert.equal((await response).status,504);
    assert.equal(res.listenerCount('close'),0);
  }
});
