import test from 'node:test';
import assert from 'node:assert/strict';
import { localYouTube } from '../src/youtube-library.js';
import { embedFromLink } from '../src/playlist-model.js';

const videoId=n=>'sample'+String(n).padStart(5,'0');
const row=(n,title='Звёзды',artist='Май')=>({title,artist,url:'https://youtu.be/'+videoId(n)});
const saved=(...args)=>embedFromLink(row(...args));
const playlist=(...tracks)=>[{tracks}];
const ids=items=>items.map(t=>t.id);
const expected=(...numbers)=>numbers.map(i=>'youtube:'+videoId(i));

test('Локальный поиск YouTube учитывает кириллицу, все слова, их порядок и точность',()=>{
  const lists=playlist(row(1,'Звёзды мая'), row(2), row(3,'Звёзды','Апрель'), row(4,'Звёзды гаснут'), row(5,'Созвездие'));
  assert.deepEqual(ids(localYouTube('  МАЙ, звезды ',lists)),expected(2,1,4));
  assert.deepEqual(ids(localYouTube('звёзды — май',lists)),expected(2,1,4));
  assert.deepEqual(ids(localYouTube('зве МАЙ',lists)),expected(1,2,4));
  assert.deepEqual(ids(localYouTube('звезды',lists)),expected(2,3,1,4));
  assert.deepEqual(ids(localYouTube('май',lists)),expected(1,2,4,5));
  assert.deepEqual(localYouTube('звезды июнь',lists),[]);
});

test('Разные ссылки на видео объединяются, данные онлайн-медиатеки приоритетны',()=>{
  const id=videoId(1), url='https://www.youtube.com/watch?v='+id+'&list=private&si=temporary';
  const fromList=playlist(row(1),{...row(1),url},{...row(1),url:'https://m.youtube.com/shorts/'+id});
  const art='https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';
  const online={...saved(1,'Звёзды над крышей'),art,duration:193,page:url,extra:'private'};
  const hits=localYouTube('звезды',fromList,[online]);
  assert.deepEqual(hits,[{...saved(1,'Звёзды над крышей'),art,duration:193}]);
  assert.equal(online.page,url);
  assert.deepEqual(localYouTube('звезды',fromList),[saved(1)]);
});

test('Не принимаются чужие источники, адреса-подделки и подмена сохранённого виджета',()=>{
  const original=saved(1);
  const lists=playlist(null,row(1),{...row(2),url:'https://open.spotify.com/track/0123456789012345678901'},
    {...row(3),url:'https://youtube.com.example.org/watch?v='+videoId(3)},
    {...row(4),url:'https://youtu.be/not_valid'}, {...row(5),source:'apple'},
    {...row(6),url:'https://youtube.com/watch?v='+videoId(6)+'&v='+videoId(7)});
  const online=[null,{...original,source:'apple'},{...original,download:true},
    {...original,id:'youtube:'+videoId(2)}, {...original,stream:'https://example.org'},
    {...original,kind:'stream'},{...original,title:null}];
  assert.deepEqual(localYouTube('звезды',[],online),[]);
  assert.deepEqual(localYouTube('звезды',lists,online),[original]);
  const [clean]=localYouTube('май',null,[{...original,art:'https://example.org/img',sourcePage:'private',duration:-3}]);
  assert.deepEqual(clean,original);
  const [unrelated]=localYouTube('май',[],[{...original,art:'https://i.ytimg.com/vi/'+videoId(2)+'/hqdefault.jpg'}]);
  assert.equal(unrelated.art,'');
});

test('Учитывается предел после удаления повторов и сортировки',()=>{
  const rows=Array.from({length:32},(_,i)=>row(i,'Звёзды '+i));
  const lists=playlist(...rows,...rows,row(40));
  const hits=localYouTube('Звёзды',lists);
  assert.equal(hits.length,24);
  assert.deepEqual(ids(hits),expected(40,...Array.from({length:23},(_,i)=>i)));
  assert.deepEqual(ids(localYouTube('май',lists)),expected(...Array.from({length:24},(_,i)=>i)));
  for (const q of [null,undefined,{},'!?',' ','з'.repeat(161)]) assert.deepEqual(localYouTube(q,lists),[]);
  assert.deepEqual(localYouTube('май',[{},null,{tracks:'bad'}],undefined),[]);
});
