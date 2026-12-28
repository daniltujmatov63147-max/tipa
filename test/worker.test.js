import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { parsePlaylistHtml } from '../src/playlist-html.js';

const origin='https://daniltujmatov63147-max.github.io';
const apple='https://music.apple.com/ru/playlist/title/pl.u-Abcd';
const youtube='https://music.youtube.com/playlist?list=PLabcde';
const vk='https://vk.com/music/playlist/-1_20';
const yandex='https://music.yandex.ru/users/test/playlists/17';
const sc='https://soundcloud.com/test/sets/name';
function request(url,env={},options={}) {
  const headers={'Content-Type':'application/json',Origin:origin,...options.headers};
  const method=options.method || 'POST';
  const req=new Request('https://worker.example/metadata',{headers,method,body:method==='POST'?JSON.stringify({url}):null});
  return worker.fetch(req,env);
}
function responses(t,...items) {
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,options});
    const item=items.shift();
    assert.ok(item,'Unexpected request');
    return item instanceof Response ? item : Response.json(item);
  });
  return calls;
}
const html=text=>new Response(text,{headers:{'Content-Type':'text/html; charset=utf-8'}});

test('Worker проверяет адрес сайта и формат запроса до обращения к каталогу',async t=>{
  const calls=responses(t);
  const preflight=await request(apple,{}, {method:'OPTIONS'});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  for (const bad of [origin+'.evil.com','https://localhost.evil.org','null','https://example.net']) {
    const r=await request(apple,{}, {headers:{Origin:bad}});
    assert.equal(r.status,403);
    assert.ok(!r.headers.has('access-control-allow-origin'));
  }
  assert.equal((await request(apple,{ALLOWED_ORIGIN:'http://localhost:9000'})).status,403);
  assert.equal((await request(apple,{ALLOWED_ORIGIN:'http://localhost:9000'},{method:'OPTIONS',headers:{Origin:'http://localhost:9000'}})).status,204);
  assert.equal((await request(apple,{}, {method:'GET'})).status,405);
  assert.equal((await request(apple,{}, {headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await request('x'.repeat(9000))).status,413);
  for (const bad of ['https://localhost/private','https://music.yandex.ru.evil.org/users/test/playlists/1','http://vk.com/music/playlist/-2_8',null]) {
    assert.equal((await request(bad)).status,400);
  }
  assert.equal(calls.length,0);
});

test('Worker возвращает понятные варианты, если нет настроенного доступа',async t=>{
  const calls=responses(t);
  for (const url of [apple,youtube,sc,vk,'https://open.spotify.com/playlist/1234567890123456789012']) {
    const r=await request(url);
    assert.equal(r.status,422);
    assert.ok((await r.json()).error.length>15);
  }
  assert.equal(calls.length,0);
});

test('Apple Music использует идентификатор и регион, обходит страницы по смещению, не выдаёт медиа',async t=>{
  const shape=(id)=>({type:'songs',attributes:{name:'Песня '+id,artistName:'Артист',durationInMillis:160500,
    url:'https://music.apple.com/ru/song/title/'+id,previews:[{url:'https://example.org/preview.mp3'}]}});
  const calls=responses(t,{data:[{id:'pl.u-Abcd',attributes:{name:'Дорога'},relationships:{tracks:{
    data:[shape(1)],next:'/v1/catalog/ru/playlists/pl.u-Abcd/tracks?offset=1&extra=unknown'
  }}}]},{data:[shape(2)]});
  const r=await request(apple,{APPLE_MUSIC_TOKEN:'test-only'});
  const data=await r.json();
  assert.equal(r.status,200);
  assert.equal(data.title,'Дорога');
  assert.equal(data.tracks.length,2);
  assert.equal(data.tracks[0].duration,160.5);
  assert.equal(data.partial,false);
  assert.ok(!JSON.stringify(data).includes('preview'));
  assert.equal(calls.length,2);
  assert.equal(calls[1].url,'https://api.music.apple.com/v1/catalog/ru/playlists/pl.u-Abcd/tracks?offset=1');
  for (const call of calls) {
    assert.equal(call.options.redirect,'error');
    assert.equal(call.options.headers.Authorization,'Bearer test-only');
    assert.equal(call.options.credentials,'omit');
  }
});

test('Apple Music не передаёт ключ на произвольный адрес из поля next',async t=>{
  const calls=responses(t,{data:[{id:'pl.u-Abcd',relationships:{tracks:{
    data:[{type:'songs',attributes:{name:'Песня'}}],next:'https://example.com/v1/catalog/ru/playlists/pl.u-Abcd/tracks?offset=1'
  }}}]});
  const r=await request(apple,{APPLE_MUSIC_TOKEN:'private'});
  assert.equal(calls.length,1);
  assert.equal((await r.json()).partial,true);
});

test('YouTube Music сохраняет порядок, помечает пропущенные видео и не раскрывает ключ',async t=>{
  const item=(id,title)=>({snippet:{title,videoOwnerChannelTitle:'Артист - Topic',resourceId:{videoId:id}}});
  const calls=responses(t,{items:[{snippet:{title:'Список'}}]},{
    items:[item('abcdefghijk','Один'),item('zzzzzzzzzzz','Private video')],nextPageToken:'offset,also-test'
  },{items:[item('abcdefghij2','Два')]});
  const data=await (await request(youtube,{YOUTUBE_API_KEY:'synthetic'})).json();
  assert.deepEqual(data.tracks.map(t=>t.title),['Один','Два']);
  assert.equal(data.tracks[0].artist,'Артист');
  assert.equal(data.partial,true);
  assert.equal(calls.length,3);
  assert.equal(new URL(calls[2].url).searchParams.get('pageToken'),'offset,also-test');
  assert.ok(calls.every(c=>!c.url.includes('synthetic') && c.options.headers['X-Goog-Api-Key']==='synthetic'));
});

test('SoundCloud ограничен публичными записями, теряет неполные строки с явным предупреждением',async t=>{
  const calls=responses(t,{kind:'playlist',sharing:'public',title:'Набор',track_count:3,tracks:[
    {title:'Трек',duration:62000,user:{username:'Автор'},permalink_url:'https://soundcloud.com/user/song',stream_url:'https://example.org/audio'},
    {id:123}, {title:'Скрытый',sharing:'private'},
  ]});
  const response=await request(sc,{SOUNDCLOUD_ACCESS_TOKEN:'test'});
  const data=await response.json();
  assert.equal(calls.length,1);
  assert.equal(new URL(calls[0].url).searchParams.get('url'),sc);
  assert.equal(data.partial,true);
  assert.deepEqual(data.tracks,[{title:'Трек',artist:'Автор',duration:62,url:'https://soundcloud.com/user/song'}]);
});

test('VK Музыка и Яндекс Музыка читают открытые подписи без исполнения кода, защищённые адреса не запрашиваются',async t=>{
  const vkPage='<title>Мой &amp; плейлист</title><div class="audio_row"><span class="audio_row__performers"><a>Имя</a></span><span class="audio_row__title_inner">Ветер &#35;1</span><div class="audio_row__duration">2:05</div></div>';
  const yPage='<h1>Тема</h1><div class="Track_root__Test"><a href="/album/1/track/32"><span>Песня</span></a><a href="/artist/4">Автор</a></div>';
  const calls=responses(t,html(vkPage),html(yPage));
  assert.equal((await request(vk+'_private',{VK_PUBLIC_METADATA:'approved'})).status,422);
  const data=await (await request(vk,{VK_PUBLIC_METADATA:'approved'})).json();
  assert.equal(data.title,'Мой & плейлист');
  assert.deepEqual(data.tracks,[{title:'Ветер #1',artist:'Имя',duration:125}]);
  const second=await (await request(yandex)).json();
  assert.deepEqual(second.tracks,[{title:'Песня',artist:'Автор',url:'https://music.yandex.ru/album/1/track/32'}]);
  assert.equal(second.partial,true);
  assert.deepEqual(calls.map(x=>x.url),[vk,yandex]);
});

test('Сохранённая страница читает JSON-LD и связи по @id без загрузки ресурсов',t=>{
  const calls=responses(t);
  const schema={'@graph':[
    {'@type':'MusicPlaylist',name:'День',numTracks:1,track:{'@type':'ItemList',itemListElement:[{'@type':'ListItem',item:{'@id':'#1'}}]}},
    {'@type':'MusicRecording','@id':'#1',name:'Песня',byArtist:[{name:'Автор'},{name:'Гость'}],duration:'PT1M12S',url:'javascript:alert(1)'},
  ]};
  const src='<script>globalThis.untrustedExecuted=true</script><script type="application/ld+json">'+JSON.stringify(schema)+'</script><img src="https://example.invalid/test">';
  const data=parsePlaylistHtml(src,'vk');
  assert.equal(data.title,'День');
  assert.equal(data.partial,false);
  assert.deepEqual(data.tracks,[{title:'Песня',artist:'Автор, Гость',duration:72}]);
  assert.equal(globalThis.untrustedExecuted,undefined);
  assert.equal(calls.length,0);
});

test('Короткие адреса не могут открыть посторонний домен, лишние заголовки не пересылаются',async t=>{
  const calls=responses(t,new Response(null,{status:302,headers:{location:'https://example.org/secret'}}));
  const result=await request('https://on.soundcloud.com/abc',{SOUNDCLOUD_ACCESS_TOKEN:'test'});
  assert.equal(result.status,422);
  assert.equal(calls.length,1);
  assert.equal(calls[0].options.method,'HEAD');
  assert.equal(calls[0].options.redirect,'manual');
  assert.ok(!calls[0].options.headers);
});

test('Разрешённый экспорт поставщика привязан к точной ссылке и проходит фильтрацию', async t=>{
  const calls=responses(t);
  const env={PLAYLISTS:{get:async k=>({public:k===vk,title:'Моё',tracks:[{title:'Ветер',artist:'Автор',url:'https://example.org/audio.mp3'}]})}};
  const data=await (await request(vk,env)).json();
  assert.deepEqual(data.tracks,[{title:'Ветер',artist:'Автор'}]);
  assert.equal(calls.length,0);
});
