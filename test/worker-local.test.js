import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createLocalServer } from '../server.mjs';

const {server,origin}=createLocalServer({PORT:9876,ALLOWED_ORIGIN:'https://example.net',APPLE_MUSIC_TOKEN:'fake'});
function call(path,method='GET',headers={},body='') {
  return new Promise(resolve=>{
    const req=Object.assign(Readable.from([Buffer.from(body)]),{
      url:path,method,headers:{host:'127.0.0.1:9876',...headers},
    });
    const res=new EventEmitter();
    res.writeHead=(status,headers)=>Object.assign(res,{status,headers});
    res.end=data=>resolve({status:res.status,headers:res.headers,text:data?.toString() || ''});
    server.emit('request',req,res);
  });
}

test('Локальный сервер показывает плеер с настройкой собственного API, обслуживает только разрешённые файлы',async()=>{
  assert.equal(origin,'http://127.0.0.1:9876');
  assert.equal(createLocalServer().origin,'http://127.0.0.1:8787');
  assert.throws(()=>createLocalServer({PORT:'-1'}));
  for (const path of ['/','/index.html?callback=ok']) {
    const data=await call(path);
    assert.equal(data.status,200);
    assert.match(data.headers['Content-Type'],/^text\/html/);
    assert.ok(data.text.includes('<meta name="hollow-local-api" content="1">'));
  }
  const head=await call('/app.js','HEAD');
  assert.equal(head.status,200);
  assert.equal(head.text,'');
  assert.ok(head.headers['Content-Length']>100);
  for (const path of ['/.env','/server.mjs','/src/app.jsx','/../README.md','//index.html','/docs/app.js','/worker/index.mjs']) {
    assert.equal((await call(path)).status,404);
  }
  assert.equal((await call('/','GET',{host:'bad.example'})).status,403);
  assert.equal((await call('/','GET',{origin:'http://127.0.0.1:1000'})).status,403);
});

test('Локальный сервер принимает только запросы своего сайта и передаёт их обработчику метаданных',async t=>{
  const path='/api/playlists',headers={origin,'content-type':'application/json'};
  assert.equal((await call(path)).status,405);
  assert.equal((await call(path,'POST')).status,403);
  assert.equal((await call(path,'POST',{...headers,origin:'https://example.net'})).status,403);
  assert.equal((await call(path,'POST',headers,'x'.repeat(9000))).status,413);
  assert.equal((await call(path,'POST',headers,'no-json')).status,400);
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer fake');
    return Response.json({data:[{id:'pl.test',attributes:{name:'Облако'},relationships:{
      tracks:{data:[{type:'songs',attributes:{name:'Песня'}}]},
    }}]});
  });
  const result=await call(path,'POST',headers,JSON.stringify({url:'https://music.apple.com/ru/playlist/pl.test'}));
  assert.equal(result.status,200);
  assert.ok(!result.text.includes('fake'));
  assert.equal(JSON.parse(result.text).tracks[0].title,'Песня');
});
