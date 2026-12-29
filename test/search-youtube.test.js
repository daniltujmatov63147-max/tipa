import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubeLink, youtubeConfig, youtubeArtwork, youtubeSearchURL, searchYouTube, describeYouTube } from '../src/search-youtube.js';
import { validTrack, downloadable } from '../src/search-core.js';

const id='Ab1_Cde-234', other='234Def_67-H', browserKey='browser_KEY_'+('0'.repeat(18));
const page='https://music.youtube.com/watch?v='+id;
const image=v=>'https://i.ytimg.com/vi/'+v+'/mqdefault.jpg';
const entry=(v=id,fields={})=>({id:{videoId:v},snippet:{
  title:'Квартет &amp; Гости &#39;24 (Live)',channelTitle:'Квартет - Topic',
  thumbnails:{medium:{url:image(v)}},...fields,
}});

function replace(t,name,value) {
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{value,configurable:true});
  t.after(()=>descriptor ? Object.defineProperty(globalThis,name,descriptor) : delete globalThis[name]);
}

function browser(t,reply,token=browserKey,site='https://hollow.example',hosted=false) {
  const calls=[];
  replace(t,'localStorage',{getItem:k=>k==='hollow.transfer.settings.v1' ? JSON.stringify({youtubeKey:token}) : null});
  replace(t,'location',new URL(site));
  replace(t,'document',{querySelector:q=>hosted && q==='meta[name="hollow-youtube-api"]' ? {content:'1'} : null});
  replace(t,'fetch',async(url,options)=>{
    calls.push({url:new URL(url),...options});
    return reply?.();
  });
  return calls;
}

test('Прямая ссылка на видео даёт официальный виджет, очищенный от параметров плейлиста и отслеживания',()=>{
  for (const value of [page+'&si=token&list=PL123456', 'youtu.be/'+id+'?t=2', 'https://youtube.com/watch?v='+id,
    'https://www.youtube.com/shorts/'+id, 'https://m.youtube.com/live/'+id, 'https://www.youtube.com/embed/'+id]) {
    const track=youtubeLink(value);
    assert.ok(validTrack(track),value);
    assert.equal(track.page,page);
    assert.equal(track.stream,'https://www.youtube-nocookie.com/embed/'+id);
    assert.equal(track.id,'youtube:'+id);
    assert.equal(track.kind,'embed');
    assert.equal(downloadable(track),false);
  }
  for (const value of [null, {}, [],'тест', 'https://youtu.be/%zz', 'https://', 'https:////', 'x'.repeat(10000),'https://music.youtube.com/playlist?list=PL123',
    'https://www.youtube.com.evil.example/watch?v='+id,'https://youtube.com@evil.example/watch?v='+id,
    'https://youtu.be/short','http://youtu.be/'+id, page+'&v='+other, 'https://music.apple.com/ru/song/555']) {
    assert.equal(youtubeLink(value),null);
  }
});

test('YouTube Data API получает музыкальный запрос, фильтры для встроенного плеера и отдельный заголовок ключа',async t=>{
  const q='Гости + друзья & Север';
  const calls=browser(t,()=>Response.json({items:[
    entry(), entry(other,{title:'&#x41; &lt; &#10003; &quot;Б&quot;',channelTitle:'Канал &amp; Вечер'}),
    entry(), entry('bad id'), entry('X'.repeat(11),{title:''}), null,
  ]}));
  const {signal}=new AbortController();
  assert.equal(youtubeConfig(),'browser');
  const list=await searchYouTube(' '+q+' ',signal);
  assert.equal(calls.length,1);
  const [{url,headers,credentials,redirect,referrerPolicy,signal:sent}]=calls;
  assert.equal(url.href,youtubeSearchURL(q).href);
  assert.equal(url.origin+url.pathname,'https://youtube.googleapis.com/youtube/v3/search');
  assert.equal(url.searchParams.get('q'),q);
  for (const [k,v] of Object.entries({type:'video',videoEmbeddable:'true',videoSyndicated:'true',part:'snippet',videoCategoryId:'10',maxResults:'12'})) {
    assert.equal(url.searchParams.get(k),v);
  }
  assert.equal(url.href.includes(browserKey),false);
  assert.deepEqual(headers,{'X-Goog-Api-Key':browserKey});
  assert.equal(credentials,'omit');
  assert.equal(redirect,'error');
  assert.equal(referrerPolicy,'strict-origin');
  assert.equal(sent,signal);
  assert.deepEqual(list.map(t=>t.id),['youtube:'+id,'youtube:'+other]);
  assert.ok(list.every(t=>validTrack(t) && !downloadable(t)));
  assert.equal(list[0].artist,'Квартет');
  assert.equal(list[0].channel,'Квартет - Topic');
  assert.equal(list[0].title,"Квартет & Гости '24 (Live)");
  assert.equal(list[0].art,image(id));
  assert.equal(list[1].title,'A < ✓ "Б"');
  assert.equal(list[1].artist,'Канал & Вечер');
});

test('Обложки разрешены только на i.ytimg.com для выбранного видео',()=>{
  assert.equal(youtubeArtwork(image(id),id),image(id));
  for (const value of [image(other),image(id).replace('ytimg.com','ytimg.com.example.net'),image(id).replace('https','http'),
    image(id).replace('/vi/','/proxy/'),'https://i.ytimg.com/vi/'+id+'/audio.wav','https://audius.co/vi/'+id+'/cover.jpg']) {
    assert.equal(youtubeArtwork(value,id),'');
  }
});

test('Без ключа и доверенного локального сервера запросов нет',async t=>{
  const calls=browser(t,null,'','https://hollow.example',true);
  assert.equal(youtubeConfig(),'');
  assert.deepEqual(await searchYouTube('Группа'),[]);
  localStorage.getItem=()=>'{х';
  assert.equal(youtubeConfig(),'');
  localStorage.getItem=()=>JSON.stringify({youtubeKey:'bad key'});
  assert.equal(youtubeConfig(),'');
  localStorage.getItem=()=>{throw new Error('denied');};
  assert.deepEqual(await searchYouTube('Группа'),[]);
  assert.equal(calls.length,0);
});

test('В режиме локального сервера браузер посылает только строку запроса на свой адрес',async t=>{
  const calls=browser(t,()=>Response.json({items:[entry()]}),'','http://127.0.0.1:8787/',true);
  assert.equal(youtubeConfig(),'server');
  const q='Гость & Гость';
  assert.equal((await searchYouTube(q))[0].id,'youtube:'+id);
  assert.equal(calls[0].url.origin,'http://127.0.0.1:8787');
  assert.equal(calls[0].url.pathname,'/api/youtube');
  assert.deepEqual([...calls[0].url.searchParams],[['q',q]]);
  assert.deepEqual(calls[0].headers,{'X-Hollow-Search':'1'});
});

test('Неверный ключ, лимит, потеря сети и отмена различаются без передачи служебных данных в UI',async t=>{
  let reply;
  const calls=browser(t,()=>reply());
  for (const [status,error,code] of [[403,{errors:[{reason:'quotaExceeded'}]},'quota'],
    [403,{message:browserKey},'key'],[429,{},'quota'],[503,{code:'unavailable'},'unavailable']]) {
    reply=()=>Response.json({error},{status});
    await assert.rejects(searchYouTube('Гость'),e=>e.code===code && !e.message.includes(browserKey));
  }
  reply=()=>{throw new TypeError('network');};
  await assert.rejects(searchYouTube('Гость'),{code:'unavailable'});
  const n=calls.length;
  assert.deepEqual(await searchYouTube('  '),[]);
  await assert.rejects(searchYouTube('Гость',AbortSignal.abort()),{name:'AbortError'});
  assert.equal(calls.length,n);
});

test('Уточнение прямой ссылки читает только данные oEmbed, сохраняет исходный ID и не исполняет HTML ответа',async t=>{
  const calls=browser(t,()=>Response.json({type:'video',title:'Север',author_name:'Группа - Topic',
    html:'<iframe src="https://invalid.example"></iframe>',thumbnail_url:image(id)}));
  const source=youtubeLink(page+'&si=private');
  const song=await describeYouTube(source);
  assert.equal(song.id,source.id);
  assert.equal(song.title,'Север');
  assert.equal(song.artist,'Группа');
  assert.equal(song.channel,'Группа - Topic');
  assert.equal(song.stream,source.stream);
  assert.equal(song.art,image(id));
  assert.doesNotMatch(JSON.stringify(song),/invalid\.example/);
  assert.equal(await describeYouTube({...source,id:'youtube:'+other}),null);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url.origin+calls[0].url.pathname,'https://www.youtube.com/oembed');
  assert.equal(calls[0].url.searchParams.get('url'),'https://www.youtube.com/watch?v='+id);
  assert.equal(calls[0].headers,undefined);
  assert.equal(calls[0].credentials,'omit');
});

test('При таймауте oEmbed остаётся доступна ссылка, явная отмена запроса не скрывается',async t=>{
  const task=new AbortController();
  let fire;
  replace(t,'setTimeout',(fn,ms)=>{assert.equal(ms,7000); fire=fn; return 0;});
  replace(t,'fetch',(_,options)=>new Promise((resolve,reject)=>{
    options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});
  }));
  const pending=describeYouTube(youtubeLink(page),task.signal);
  fire();
  assert.equal(await pending,null);
  assert.equal(task.signal.aborted,false);
  const cancel=describeYouTube(youtubeLink(page),task.signal);
  task.abort();
  await assert.rejects(cancel,{name:'AbortError'});
});
