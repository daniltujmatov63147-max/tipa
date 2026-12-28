import assert from 'node:assert/strict';
import test from 'node:test';
import {readDirect, connectSpotify, finishSpotify, hasSpotify, disconnectSpotify} from '../src/playlist-direct.js';

const clientId = 'c'.repeat(32);
function replace(t,key,value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  t.after(() => descriptor ? Object.defineProperty(globalThis,key,descriptor) : delete globalThis[key]);
}
function mockAuth(t) {
  const origin='https://test.example', pathname='/tipa/', target=origin+pathname;
  const store=new Map();
  replace(t,'sessionStorage',{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)});
  replace(t,'location',{href:target,origin,pathname,assign:url=>{location.href=url;}});
  replace(t,'history',{state:{},replaceState:(_,__,url)=>{location.href=url;}});
  return {store,target};
}
const spotify = {platform:'spotify',id:'validPlaylist'};
const youtube = {platform:'youtube',id:'PL123456'};
const soundcloud = {platform:'soundcloud',url:'https://soundcloud.com/test/sets/summer-evening'};

test('Spotify требует одноразовый PKCE и читает только метаданные личного списка через фиксированный хост',async t=>{
  const {store,target} = mockAuth(t);
  const calls = [];
  const item = {id:'abc123',name:'Демо',type:'track',duration_ms:94000,artists:[{name:'А'},{name:'Б'}]};
  const responses = [
    {access_token:'access',token_type:'Bearer',expires_in:3600,refresh_token:'never-store'},
    {id:'mine'}, {name:'Тест',owner:{id:'mine'}},
    {items:[{item},{item:null},{item:{type:'episode',name:'Тест'}}],next:'https://unrelated.example/test'},
    {items:[{item:{...item,id:'xyz123'}}],next:null,total:4},
  ];
  t.mock.method(globalThis,'fetch',async(u,opt)=>{
    calls.push({url:new URL(u),opt});
    return Response.json(responses.shift());
  });
  assert.equal(await finishSpotify(),false);
  await connectSpotify(clientId);
  const auth=new URL(location.href);
  assert.equal(auth.origin+auth.pathname,'https://accounts.spotify.com/authorize');
  assert.equal(auth.searchParams.get('scope'),'playlist-read-private');
  assert.equal(auth.searchParams.get('redirect_uri'),target);
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
  assert.equal(auth.searchParams.get('code_verifier'),null);
  const state=auth.searchParams.get('state');
  location.href=target+'?code=special&state='+state+'&other=1';
  assert.equal(await finishSpotify(),true);
  assert.equal(location.href,target+'?other=1');
  assert.equal(calls[0].url.href,'https://accounts.spotify.com/api/token');
  assert.equal(calls[0].opt.body.get('code'),'special');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(calls[0].opt.body.get('code_verifier')));
  assert.equal(Buffer.from(hash).toString('base64url'),auth.searchParams.get('code_challenge'));
  assert.ok(!JSON.stringify([...store.values()]).includes('never-store'));
  assert.ok(hasSpotify(clientId));
  assert.ok(!hasSpotify('wrong'));
  const r=await readDirect(spotify,{spotifyId:clientId});
  assert.equal(r.title,'Тест');
  assert.equal(r.partial,true);
  assert.equal(r.tracks.length,2);
  assert.deepEqual(r.tracks[0],{title:'Демо',artist:'А, Б',duration:94,url:'https://open.spotify.com/track/abc123'});
  assert.equal(calls[4].url.searchParams.get('offset'),'3');
  assert.ok(calls.slice(1).every(c=>c.opt.headers.Authorization==='Bearer access' && c.url.origin==='https://api.spotify.com' && c.opt.redirect==='error'));
  assert.equal(calls[3].url.pathname,'/v1/playlists/validPlaylist/items');
  assert.match(calls[2].url.searchParams.get('fields'),/owner\.id/);
  assert.match(calls[3].url.searchParams.get('fields'),/item\(.+track\(/);
  disconnectSpotify();
  assert.ok(!hasSpotify());
  assert.equal(store.size,0);
});

test('Spotify сохраняет полученные страницы при обрыве, но прерывает импорт при завершении сеанса', async t=>{
  const {target}=mockAuth(t);
  const track={id:'abc123',name:'Демо',artists:[{name:'Автор'}]};
  const page=[{id:'me'},{owner:{id:'me'}},{items:[{track},{item:{...track,is_local:true}}],next:'next'}];
  const answers=[
    Response.json({access_token:'access',token_type:'Bearer',expires_in:3600}),
    ...page.map(x=>Response.json(x)),Response.json({}, {status:503}),
    ...page.map(x=>Response.json(x)),Response.json({}, {status:401}),
  ];
  t.mock.method(globalThis,'fetch',async()=>answers.shift());
  await connectSpotify(clientId);
  location.href=target+'?code=ok&state='+new URL(location.href).searchParams.get('state');
  await finishSpotify();
  const result=await readDirect(spotify);
  assert.deepEqual(result.tracks,[{title:'Демо',artist:'Автор',url:'https://open.spotify.com/track/abc123'}]);
  assert.equal(result.partial,true);
  await assert.rejects(readDirect(spotify),/Сеанс Spotify/);
  assert.equal(hasSpotify(),false);
});

test('Spotify отклоняет несовпадающий state и повторный обмен кода',async t=>{
  const {target}=mockAuth(t);
  const mock=t.mock.method(globalThis,'fetch',()=>{throw new Error('Внешний запрос');});
  await connectSpotify(clientId);
  const original=new URL(location.href).searchParams.get('state');
  for(const state of ['invalid',original]) {
    location.href=target+'?code=demo&state='+state;
    await assert.rejects(finishSpotify(),/Сеанс Spotify/);
    assert.equal(location.href,target);
  }
  assert.equal(mock.mock.callCount(),0);
  assert.ok(!hasSpotify());
});

test('Spotify блокирует сторонние списки и забывает отключённый токен',async t=>{
  const {target}=mockAuth(t);
  const answers=[
    Response.json({access_token:'access',expires_in:3600,token_type:'Bearer'}),
    Response.json({id:'mine'}), Response.json({owner:{id:'other'}}),
    Response.json({error:'expired'},{status:401}),
  ];
  const mock=t.mock.method(globalThis,'fetch',async()=>answers.shift());
  await connectSpotify(clientId);
  location.href=target+'?code=demo&state='+new URL(location.href).searchParams.get('state');
  await finishSpotify();
  await assert.rejects(readDirect(spotify),/только свои/);
  assert.equal(mock.mock.callCount(),3);
  assert.equal(hasSpotify(),true);
  await assert.rejects(readDirect(spotify),/Сеанс Spotify/);
  assert.equal(hasSpotify(),false);
});

test('YouTube Music сохраняет порядок страниц и фильтрует недоступные видео', async t=>{
  const song=(id,name)=>({snippet:{resourceId:{videoId:id},title:name,videoOwnerChannelTitle:'Группа - Topic'}});
  const pages=[
    {items:[{snippet:{title:'Тестовый список'}}]},
    {items:[song('12345678901','Один'),song('bad','Три'),song('12345678902','Private video')],nextPageToken:'next1'},
    {items:[song('12345678903','Два')],nextPageToken:'next1'},
  ];
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json(pages.shift()));
  const r=await readDirect(youtube,{youtubeKey:'test-key'});
  assert.equal(r.title,'Тестовый список');
  assert.equal(r.partial,true);
  assert.deepEqual(r.tracks.map(tr=>tr.title),['Один','Два']);
  assert.deepEqual(r.tracks[0],{title:'Один',artist:'Группа',url:'https://music.youtube.com/watch?v=12345678901'});
  const calls=mock.mock.calls.map(c=>c.arguments);
  assert.ok(calls.every(([url,opt])=>url.startsWith('https://youtube.googleapis.com/youtube/v3/') && !url.includes('test-key') && opt.headers['X-Goog-Api-Key']==='test-key'));
  assert.equal(new URL(calls[2][0]).searchParams.get('pageToken'),'next1');
});

function ytFrame(t,ids) {
  let receive;
  const origin='https://www.youtube.com', frame={style:{},contentWindow:{postMessage(m,to) {
    assert.equal(to,origin);
    receive({source:{},origin,data:{info:{playlist:['99999999999']}}});
    receive({source:frame.contentWindow,origin,data:JSON.stringify({event:'initialDelivery',info:{playlist:ids}})});
  }},remove(){}};
  replace(t,'location',{origin:'https://player.example'});
  replace(t,'window',{addEventListener:(k,fn)=>{receive=fn;},removeEventListener(){}});
  replace(t,'document',{createElement:()=>frame,body:{append(){}}});
}
const oembed=async url=>{
  const target=new URL(url).searchParams.get('url');
  if (target.includes('list=')) return Response.json({title:'Открытый список'});
  if (target.endsWith('2')) return Response.json(null,{status:404});
  return Response.json({title:'Песня '+target.slice(-1),author_name:'Группа - Topic'});
};
test('YouTube без ключа: номера из плеера, названия из oEmbed',async t=>{
  ytFrame(t,['12345678901','12345678902','12345678903','<script>']);
  t.mock.method(globalThis,'fetch',oembed);
  const r=await readDirect(youtube);
  assert.equal(r.title,'Открытый список');
  assert.equal(r.partial,true);
  assert.deepEqual(r.tracks.map(x=>x.title),['Песня 1','Песня 3']);
  assert.equal(r.tracks[0].artist,'Группа');
});
test('YouTube: негодный ключ не мешает, причина названа',async t=>{
  ytFrame(t,['12345678901']);
  t.mock.method(globalThis,'fetch',async(url,o)=>url.includes('googleapis') ?
    Response.json({error:{message:'x',details:[{reason:'SERVICE_DISABLED'}]}},{status:403}) : oembed(url,o));
  const r=await readDirect(youtube,{youtubeKey:'test-key'});
  assert.equal(r.tracks.length,1);
  assert.match(r.note,/не включён YouTube Data API/);
});

test('YouTube Music не теряет треки из-за отсутствующего заголовка или обрыва следующей страницы',async t=>{
  const item={snippet:{title:'Трек',resourceId:{videoId:'12345678901'}}};
  const answers=[
    Response.json({items:[]}),Response.json({items:[item]}),
    Response.json({}, {status:404}),Response.json({items:[item],nextPageToken:'next'}),
    Response.json({}, {status:503}),
    Response.json({}, {status:403}),
  ];
  const mock=t.mock.method(globalThis,'fetch',async()=>answers.shift());
  for (const partial of [false,true]) {
    const result=await readDirect(youtube,{youtubeKey:'test'});
    assert.equal(result.title,'YouTube Music');
    assert.equal(result.partial,partial);
    assert.deepEqual(result.tracks.map(t=>t.title),['Трек']);
  }
  await assert.rejects(readDirect(youtube,{youtubeKey:'test'}),/не дал доступ по этому ключу/);
  assert.equal(mock.mock.callCount(),6);
});

test('Отмена загрузки следующей страницы YouTube не возвращает частичный результат',async t=>{
  const c=new AbortController();
  const answers=[{items:[]},{items:[{snippet:{title:'Трек',resourceId:{videoId:'12345678901'}}}],nextPageToken:'next'}];
  t.mock.method(globalThis,'fetch',async()=>{
    if (!answers.length) c.abort();
    return Response.json(answers.shift() || {});
  });
  await assert.rejects(readDirect(youtube,{youtubeKey:'test'},c.signal),{name:'AbortError'});
});

test('При отсутствии данных, неизвестном адресе и отмене запроса ключи не покидают браузер',async t=>{
  mockAuth(t);
  const mock=t.mock.method(globalThis,'fetch',()=>{throw new Error('Внешний запрос');});
  await assert.rejects(readDirect({...youtube,id:'LM'}),/видишь только ты/);
  await assert.rejects(readDirect({...spotify,short:true}),/полный адрес/);
  await assert.rejects(readDirect(spotify),/Подключи Spotify/);
  await assert.rejects(readDirect({...soundcloud,url:'https://soundcloud.com.bad.org/music/sets/example'}),/открытый сет/);
  await assert.rejects(readDirect(youtube,{youtubeKey:'example'},AbortSignal.abort()),{name:'AbortError'});
  assert.equal(mock.mock.callCount(),0);
});

test('Отмена во время получения метаданных прерывает запрос платформе',async t=>{
  t.mock.method(globalThis,'fetch',async(_,opts)=>new Promise((resolve,reject)=>{
    opts.signal.addEventListener('abort',()=>reject(opts.signal.reason));
  }));
  const c=new AbortController();
  const waiting=readDirect(youtube,{youtubeKey:'test'},c.signal);
  c.abort();
  await assert.rejects(waiting,{name:'AbortError'});
});

test('SoundCloud ждёт, пока виджет догрузит названия',async t=>{
  let receive;
  const frame={style:{},contentWindow:{postMessage(){}},setAttribute(){},remove(){}}, origin='https://w.soundcloud.com';
  replace(t,'window',{addEventListener:(k,fn)=>{receive=fn;},removeEventListener(){}});
  replace(t,'document',{createElement:()=>frame,body:{append(){}}});
  const pending=readDirect(soundcloud), say=value=>receive({source:frame.contentWindow,origin,data:JSON.stringify({method:'getSounds',value})});
  say([{title:'А'},{id:2}]);
  say([{title:'А'},{title:'Б'}]);
  const r=await pending;
  assert.equal(r.partial,false);
  assert.deepEqual(r.tracks.map(x=>x.title),['А','Б']);
});

test('SoundCloud ограничивает виджет и забирает названия, не запуская плеер',async t=>{
  let receive, attached=false;
  const sent=[], origin='https://w.soundcloud.com';
  const frame={style:{},contentWindow:{postMessage:(m,to)=>sent.push([m,to])},setAttribute(k,v){this[k]=v;},remove(){attached=false;}};
  replace(t,'window',{addEventListener:(k,fn)=>{receive=fn;},removeEventListener:()=>{receive=null;}});
  replace(t,'document',{createElement:()=>frame,body:{append:()=>{attached=true;}}});
  const pending=readDirect(soundcloud);
  assert.ok(attached);
  assert.equal(frame.sandbox,'allow-scripts allow-same-origin');
  assert.match(frame.src,/^https:\/\/w\.soundcloud\.com\/player\/\?auto_play=false&/);
  receive({source:{},origin,data:'{"method":"getSounds","value":[]}'});
  receive({source:frame.contentWindow,origin:'https://bad.org',data:'{"method":"getSounds","value":[]}'});
  assert.ok(attached);
  const sounds=[{title:'Пример',user:{username:'Группа'},duration:189000,permalink_url:'https://soundcloud.com/test/song'},null];
  receive({source:frame.contentWindow,origin,data:'{"method":"ready","value":null}'});
  assert.deepEqual(sent,[['{"method":"getSounds"}',origin]]);
  receive({source:frame.contentWindow,origin,data:JSON.stringify({method:'getSounds',value:sounds})});
  for (let i=0;i<8;i++) receive({source:frame.contentWindow,origin,data:JSON.stringify({method:'getSounds',value:sounds})});
  const r=await pending;
  assert.equal(r.partial,true);
  assert.deepEqual(r.tracks,[{title:'Пример',artist:'Группа',duration:189,url:'https://soundcloud.com/test/song'}]);
  assert.ok(!attached && !receive);
  const c=new AbortController();
  const loading=readDirect(soundcloud,{},c.signal);
  c.abort();
  await assert.rejects(loading,{name:'AbortError'});
  assert.ok(!attached && !receive);
});
