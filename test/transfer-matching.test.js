import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePastedList} from '../src/playlist-paste.js';
import {sameRecording,fileTarget} from '../src/catalog-tools.js';
import {fileKey,candidatesFor,transferQueries,indexLocal,localCopy} from '../src/playlist-model.js';

const song={artist:'Тишина',title:'Дождь',duration:181};
const file={...song,stream:'file-1',kind:'full',download:true};
const url='https://youtu.be/abcdefghijk';

test('Для YouTube берём исполнителя из заголовка, если канал принадлежит издателю',()=>{
  for (const sep of [' — ', '–', ' - ', ' | ']) {
    const video={url,artist:'Канал',title:'Тишина'+sep+'«Дождь» [Official Audio]',duration:181};
    assert.equal(fileTarget(video).artist,song.artist);
    assert.equal(transferQueries(video)[0],'Тишина Дождь');
    assert.deepEqual(candidatesFor([file],video),[file]);
  }
  assert.ok(sameRecording(song,{url,artist:'Тишина - Topic',title:'Дождь (Официальный клип)'}));
  assert.ok(sameRecording(song,{url,artist:'Тишина',title:'Дождь — Тишина'}));
  assert.ok(sameRecording(song,{url,title:'Тишина — Дождь'}));
  assert.ok(!sameRecording(song,{url,artist:'Гости - Topic',title:'Тишина — Дождь'}));
});

test('Имена в feat., ft., списке исполнителей и при участии эквивалентны',()=>{
  const collab={...song,artist:'Тишина feat. Ветер'};
  for (const credit of [{artist:'Тишина & Ветер'},{artist:'Тишина, Ветер'},
      {artist:'Тишина x Ветер'},{title:'Дождь (при участии Ветер)'},{title:'Дождь ft. Ветер'}]) {
    assert.ok(sameRecording({...song,...credit},collab));
  }
  const different={...song,title:'Дождь (ft. Другой)'};
  assert.ok(!sameRecording(collab,different));
  assert.notEqual(fileKey(collab),fileKey(different));
  assert.ok(!sameRecording(song,{...song,artist:'Тишина & Другой'}));
});

test('Сверяем полные имена и названия в двух алфавитах, без совпадений по фрагментам',()=>{
  for (const [artist,alias] of [['Кино','Kino'],['Баста','Basta'],['КиШ','Король и Шут'],
      ['Холод','Holod'],['Холод','Kholod'],['O’Day','ODay'],['Beyoncé','Beyonce']]) {
    assert.ok(sameRecording({artist,title:'Лёд'},{artist:alias,title:'Lyod'}),alias);
    assert.ok(sameRecording({artist,title:'Лёд'},{artist:alias,title:'Лед'}));
  }
  assert.ok(!sameRecording({...song,title:'Угол'},{...song,title:'Уголь'}));
  assert.ok(!sameRecording(song,{...song,artist:'Тишина в лесу'}));
});

test('Короткий запрос не допускает другую версию, артиста, длину, превью или пустые метаданные',()=>{
  const invalid=['(Live)','(Live Video)','(Cover)',' (Acoustic)','(sped up)','(Remix)','ft. Ветер (Remix)',
    '— (Live)','— Кавер','(Акустика)','(Ремикс)'].map(s=>({...file,title:song.title+' '+s,url}));
  invalid.push({...file,artist:'Другой'},{...file,artist:''},{...file,duration:190},
    {...file,kind:'preview'},{...file,download:false});
  assert.deepEqual(candidatesFor(invalid,song),[]);
  assert.deepEqual(candidatesFor([file],{title:song.title}),[]);
});

test('Варианты поиска ограничены четырьмя запросами без адреса, ключа и повторов',()=>{
  const q=transferQueries({...song,url,title:'Дождь (feat. Ветер) [Official Music Video]'});
  assert.equal(q[0],'Тишина Дождь');
  assert.ok(q.includes('Дождь'));
  assert.ok(q.includes('tishina dozhd'));
  assert.equal(q.length,new Set(q).size);
  assert.ok(q.length<=4 && q.every(s=>s.length<=160 && !s.includes('abcdefghijk')));
  assert.deepEqual(transferQueries({title:'Дождь'}),[]);
  assert.deepEqual(transferQueries({...song,title:url}),[]);
  assert.ok(transferQueries({...song,artist:'КиШ'}).includes('король и шут Дождь'));
});

test('Локальные копии сверяются по тегам и исходным полям с учётом длины и версии',()=>{
  const saved={artist:'Папка',title:'Запись',sourceArtist:'Tishina',sourceTitle:'Dozhd',duration:180};
  const index=indexLocal([{...song,duration:177},{...song,title:'Дождь (Live)'},saved]);
  assert.equal(localCopy(index,song),saved);
  assert.equal(localCopy(index,{...song,title:'Дождь (Cover)'}),null);
  assert.equal(localCopy(index,{...song,duration:240}),null);
});

test('Слитный заголовок, премьера, Topic и ручной список дают один и тот же запрос',()=>{
  const title='Илюша-В компы дорога';
  const premiere='Илюша - В компы дорога (Официальная премьера трека)';
  const target={artist:'Илюша',title:'В компы дорога'};
  const track={...file,...target,artist:'ИЛЮША'};
  for (const entry of [
    {url,artist:'Канал',title},{source:'youtube',artist:'ИЛЮША',title},{url,artist:'Канал',title:premiere},
    {url,artist:'Илюша - Topic',title:target.title},{title},
    ...parsePastedList(title+'\n'+premiere).tracks,
  ]) {
    assert.equal(fileTarget(entry).title,target.title);
    assert.equal(transferQueries(entry)[0].toLowerCase(),'илюша в компы дорога');
    assert.deepEqual(candidatesFor([track],entry),[track]);
  }
  assert.ok(!sameRecording(track,{url,artist:'Канал',title:title+' (Remix)'}));
  assert.ok(!sameRecording(track,{artist:'Другой',title}));
});

test('Дефис не разрезает имена, составные слова и обозначения версии',()=>{
  for (const title of ['Би-2','Санкт-Петербург','Санкт-Петербург ждёт','Нью-Йорк сегодня','Кто-то рядом',
      'Тик-так','Сплин-Live','Тишина-Live Video','Тишина-Sped Up','Песня-Remix']) {
    assert.equal(fileTarget({url,title,artist:'Канал'}).title,title);
    assert.deepEqual(transferQueries({title}),[]);
  }
  assert.equal(fileTarget({url,title:'Би-2-Моя любовь',artist:'Би-2'}).title,'Моя любовь');
  assert.equal(fileTarget({url,title:'Би-2 — Моя любовь',artist:'Канал'}).artist,'Би-2');
  assert.equal(fileTarget({url,title:'Тишина-Live',artist:'Тишина'}).title,'Тишина-Live');
});
