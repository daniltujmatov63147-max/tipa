import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createLocalServer } from '../server.mjs';
import { searchCCMixter } from '../src/search-ccmixter.js';

const {server,origin}=createLocalServer({PORT:9832,YOUTUBE_API_KEY:'unused-for-ccmixter'});
const host=new URL(origin).host;
const own={'x-hollow-search':'1','sec-fetch-site':'same-origin'};
const path='/api/ccmixter?q=Evening';
const url='https://ccmixter.org/content/demo/demo_-_Evening.mp3';
const file={file_name:'demo_-_Evening.mp3',file_upload:72,file_order:0,file_is_remote:0,download_url:url,
  file_nicname:'mp3',file_rawsize:'3050055',file_format_info:{'media-type':'audio',mime_type:'audio/mpeg',ps:'3:01'}};
const row={upload_id:72,upload_name:'Evening',user_name:'demo',user_real_name:'Sample Artist',
  file_page_url:'https://ccmixter.org/files/demo/72',license_url:'https://creativecommons.org/licenses/by/4.0/',
  upload_tags:',media,remix,audio,mp3,',files:[file]};

function call({url=path,method='GET',headers=own,res=new EventEmitter()}={}) {
  return new Promise(resolve=>{
    res.writeHead=(status,headers)=>Object.assign(res,{status,headers});
    res.end=body=>resolve({status:res.status,headers:res.headers,text:body?.toString() || ''});
    server.emit('request',{method,url,headers:{host,...headers}},res);
  });
}

test('ccMixter принимает локальный GET только с меткой поиска и единственным запросом',async t=>{
  const net=t.mock.method(globalThis,'fetch',async()=>Response.json([]));
  for (const headers of [{},{origin},{'sec-fetch-site':'same-origin'},{...own,'x-hollow-search':'0'},
    {...own,host:'example.org'},{...own,origin:'null'},{...own,origin:'https://other.invalid'},
    {...own,'sec-fetch-site':'cross-site'},{...own,'sec-fetch-site':'same-site'}]) {
    assert.equal((await call({headers})).status,403);
  }
  for (const method of ['POST','OPTIONS','HEAD','PUT']) assert.equal((await call({method})).status,405);
  for (const url of ['/api/ccmixter','/api/ccmixter?q=+','/api/ccmixter?q=%09first',
    '/api/ccmixter?q=a%0Ab','/api/ccmixter?q=bad%7F','/api/ccmixter?q='+'a'.repeat(161),
    path+'&q=two',path+'&url=https://other.invalid/','/api/ccmixter?url=https://other.invalid']) {
    assert.equal((await call({url})).status,400);
  }
  assert.equal((await call({url:'/api/ccmixter/unknown?q=example'})).status,404);
  assert.equal(net.mock.callCount(),0);
  for (const headers of [own,{origin,...own},{'x-hollow-search':'1'}]) assert.equal((await call({headers})).status,200);
});

test('ccMixter запрашивает только предопределённый каталог, без передачи секретов клиента или обращения к файлам',async t=>{
  const payload=[{...row,html:'not-metadata',files:[{...file,private_field:'secret'},
    {...file,download_url:'https://other.invalid/path.mp3'}]}, {...row,is_private:true},
    {...row,is_preview:true},{...row,download_allowed:false},{...row,files:[{...file,download_allowed:false}]}];
  const net=t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify(payload),
    {headers:{'Content-Type':'text/plain; charset=UTF-8'}}));
  const q='Музыка + https://other.invalid/file.mp3?f=rss&limit=2';
  const r=await call({url:'/api/ccmixter?'+new URLSearchParams({q}),headers:{...own,cookie:'local',authorization:'token'}});
  assert.equal(net.mock.callCount(),1);
  const [addr,opts]=net.mock.calls[0].arguments;
  const u=new URL(addr);
  assert.equal(u.origin+u.pathname,'https://ccmixter.org/api/query');
  assert.equal(u.searchParams.get('search'),q);
  assert.deepEqual(u.searchParams.getAll('f'),['json']);
  assert.deepEqual(u.searchParams.getAll('limit'),['36']);
  assert.deepEqual(Object.keys(opts.headers),['Accept']);
  assert.equal(opts.redirect,'error');
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.referrerPolicy,'no-referrer');
  assert.equal(r.status,200);
  assert.equal(r.headers['Cross-Origin-Resource-Policy'],'same-origin');
  assert.equal(r.headers['Cache-Control'],'no-store');
  assert.deepEqual(JSON.parse(r.text),[row]);
});

test('ccMixter ограничивает ответ 36 строками и проверяет формат и размер потока',async t=>{
  let reply;
  t.mock.method(globalThis,'fetch',async()=>reply());
  reply=()=>Response.json(Array(40).fill(row));
  assert.equal(JSON.parse((await call()).text).length,36);
  const limit=2*1024*1024;
  for (reply of [
    ()=>new Response('[]',{headers:{'Content-Type':'audio/mpeg'}}),
    ()=>new Response('[]',{headers:{'Content-Type':'text/html'}}),
    ()=>new Response('[]',{headers:{'Content-Length':String(limit+1)}}),
    ()=>new Response('[]'+' '.repeat(limit-1)),
    ()=>new Response('not json'),()=>Response.json({error:'not-an-array'}),
    ()=>new Response(null,{status:302,headers:{Location:'https://example.org/'}}),
    ()=>{throw Error('network details');},
  ]) {
    const r=await call();
    assert.equal(r.status,502);
    assert.deepEqual(JSON.parse(r.text),{error:'ccMixter'});
  }
  reply=()=>new Response('[]'+' '.repeat(limit-2));
  assert.equal((await call()).status,200);
  reply=()=>new Response(null,{status:429});
  assert.equal((await call()).status,429);
});

test('Тайм-аут в 9 секунд и закрытие вкладки прерывают соединение с ccMixter',async t=>{
  const timer=t.mock.method(globalThis,'setTimeout',()=>0);
  const net=t.mock.method(globalThis,'fetch',(_,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  for (const close of [false,true]) {
    const res=new EventEmitter();
    const response=call({res});
    const {signal}=net.mock.calls.at(-1).arguments[1];
    const [expire,ms]=timer.mock.calls.at(-1).arguments;
    assert.equal(ms,9000);
    if (close) res.emit('close'); else expire();
    assert.equal(signal.aborted,true);
    assert.equal((await response).status,504);
    assert.equal(res.listenerCount('close'),0);
  }
});

test('Запрос приложения проходит через локальный маршрут до фикстуры и обратно без потери лицензии',async t=>{
  for (const [name,value] of Object.entries({
    location:new URL(origin),document:{querySelector:s=>s==='meta[name="hollow-local-api"]'},
  })) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>old?Object.defineProperty(globalThis,name,old):Reflect.deleteProperty(globalThis,name));
  }
  const net=t.mock.method(globalThis,'fetch',async(addr,options)=>{
    const u=new URL(addr);
    if (u.origin===origin) {
      const r=await call({url:u.pathname+u.search,headers:Object.fromEntries(new Headers(options.headers))});
      return new Response(r.text,{status:r.status});
    }
    assert.equal(u.origin+u.pathname,'https://ccmixter.org/api/query');
    return Response.json([row]);
  });
  const result=await searchCCMixter('Evening');
  assert.equal(net.mock.callCount(),2);
  assert.equal(result.length,1);
  assert.equal(result[0].license,'CC BY 4.0');
  assert.equal(result[0].stream,url);
});

test('Посторонняя кодировка в описании не блокирует остальные записи. Полный FLAC подходит, MP3-превью и отдельная партия не подходят',async t=>{
  const preview={...file,file_nicname:'mp3 preview'};
  const mix={...file,file_order:1,file_nicname:'44.1K flac mix',download_url:url.replace('.mp3','.flac'),
    file_name:file.file_name.replace('.mp3','.flac'),file_format_info:{...file.file_format_info,mime_type:'audio/x-flac'}};
  const items=[{...row,description:'?',files:[preview,mix]}];
  const {ccMixterRows,validCCMixter}=await import('../src/search-ccmixter.js');
  t.mock.method(globalThis,'fetch',async()=>{
    const bytes=Buffer.from(JSON.stringify(items));
    bytes[bytes.indexOf('?')]=137;
    return new Response(bytes,{headers:{'Content-Type':'text/plain'}});
  });
  const reply=await call();
  assert.equal(reply.status,200);
  const [track]=ccMixterRows(JSON.parse(reply.text));
  assert.equal(track.stream,mix.download_url);
  assert.equal(track.mime,'audio/flac');
  assert.equal(validCCMixter(track),true);
  assert.equal(validCCMixter({...track,mime:'audio/mpeg'}),false);
  for (const bad of [{file_nicname:'01 vocals'},{file_nicname:'bass'},{file_nicname:'mp3 preview'},
      {file_order:2},{file_rawsize:0},{is_preview:true},{download_allowed:false},{file_format_info:file.file_format_info}]) {
    assert.equal(ccMixterRows([{...row,files:[preview,{...mix,...bad}]}]).length,0);
  }
  assert.equal(ccMixterRows([{...row,files:[mix,file]}])[0].stream,url);
});
