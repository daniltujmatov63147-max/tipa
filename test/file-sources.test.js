import test from 'node:test';
import assert from 'node:assert/strict';
import { fileTarget, sameRecording } from '../src/catalog-tools.js';
import { candidatesFor } from '../src/playlist-model.js';
import { createSearch, FILES, available, givesFiles, savable, validTrack, downloadable, fingerprint, fetchRecording } from '../src/search-core.js';

const expected={artist:'Тишина',title:'Дождь',duration:181};
test('Запрос по видео оставляет только название, исполнителя и длительность',()=>{
  const yt={source:'youtube',title:'Тишина — Дождь (Official Music Video)',artist:'Канал',duration:181,
    page:'https://example.test/never-send',stream:'https://example.test/embed'};
  assert.deepEqual(fileTarget(yt),expected);
  assert.deepEqual(fileTarget({...yt,title:'Дождь [Official Audio]',artist:'Тишина - Topic'}),expected);
  assert.deepEqual(fileTarget({...yt,title:'Тишина - Дождь (официальный клип)'}),expected);
  assert.deepEqual(fileTarget({...expected,title:'Дождь (Live Video)'}).title,'Дождь (Live Video)');
  for (const version of ['Live','Remix','Remastered','Cover','Radio Edit','Acoustic','инструментал']) {
    assert.equal(sameRecording(fileTarget({...yt,title:'Тишина — Дождь ('+version+')'}),expected),false);
  }
  assert.equal(sameRecording({...expected,duration:190},expected),false);
  assert.equal(sameRecording({...expected,duration:184},expected),true);
});

test('Запасные файлы сортируются по хронометражу, одинаковые адреса и другие исполнения исключены',()=>{
  const base={...expected,kind:'full',download:true};
  const songs=[
    {...base,stream:'longer',duration:184},
    {...base,stream:'exact'},
    {...base,stream:'unknown',duration:0},
    {...base,stream:'exact',id:'anotherCatalog'},
    {...base,stream:'different',duration:192},
    {...base,stream:'remix',title:'Дождь — Remix'},
    {...base,stream:'wrong',artist:'Гости'},
    {...base,stream:'embed',kind:'embed'},
    {...base,stream:'denied',download:false},
    {...base,stream:'translit',title:'Dozhd',artist:'Tishina',duration:180},
  ];
  assert.deepEqual(candidatesFor(songs,expected).map(t=>t.stream),['exact','translit','longer','unknown']);
});

test('Четыре новых каталога включены без ключа, у карточек проверяется лицензия и предпрослушивание',async t=>{
  const sources=['incompetech','ccmixter','amfas','netlabels'];
  for (const k of sources) assert.ok(FILES.includes(k) && available(k)===(!['ccmixter','promodj'].includes(k)));
  // Сайты, которые не отдают файл странице, не участвуют в скачивании.
  for (const k of ['ccmixter','incompetech','zenapolae','soundhelix','quoteunquote','promodj']) assert.ok(!givesFiles(k) && !savable({source:k}));
  for (const k of ['amfas','netlabels','openalbums','blocsonic','dustedwax','audiusfiles','communityaudio','enough','archive']) assert.ok(givesFiles(k),k);
  assert.equal(FILES.filter(k=>k!=='jamendo').length,22);
  assert.ok(!FILES.some(k=>['youtube','audius','apple'].includes(k)));
  const prev=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{value:{},configurable:true});
  t.after(()=>{if (prev) Object.defineProperty(globalThis,'window',prev);else delete globalThis.window;});
  let fixture=false;
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,settings)=>{
    const u=new URL(url);
    calls.push(u.hostname);
    if (fixture) {
      assert.equal(settings.credentials,'omit');
      assert.equal(settings.mode,'cors');
      return new Response(new Uint8Array([0,0,0,0]),{headers:{'Content-Type':'application/octet-stream'}});
    }
    if (u.hostname==='amfas-tracks.allmyfas.workers.dev') return Response.json({tracks:[{
      id:'10000000-4444-4444-8000-0123456789ab',title:'Test tone',
      audio:'https://www.dropbox.com/scl/fi/'+'a'.repeat(21)+'/Test.wav?rlkey='+'z'.repeat(25)+'&dl=0'}]});
    if (u.hostname==='archive.org' && u.pathname==='/advancedsearch.php') return Response.json({response:{docs:[{identifier:'demo'}]}});
    if (u.hostname==='archive.org' && u.pathname==='/metadata/demo') return Response.json({
      metadata:{mediatype:'audio',identifier:'demo',collection:['netlabels'],licenseurl:'https://creativecommons.org/licenses/by/4.0/'},
      files:[{title:'Дождь',artist:'Тишина',length:181,name:'demo.wav',source:'original'}],
    });
    throw new Error('Внешняя сеть отключена');
  });
  const lookup=createSearch();
  const tracks=[];
  for (const [k,q] of Object.entries({incompetech:'Kevin MacLeod',ccmixter:'grapes I dunno',amfas:'Test tone',netlabels:'Тишина Дождь'})) {
    await lookup(q,[k],(key,r)=>{
      assert.equal(key,k);
      assert.equal(r.error,false);
      assert.ok(r.tracks.length,key);
      tracks.push(r.tracks[0]);
    });
  }
  assert.deepEqual(calls,['amfas-tracks.allmyfas.workers.dev','archive.org','archive.org']);
  assert.equal(tracks.length,4);
  for (const song of tracks) {
    assert.ok(validTrack(song) && downloadable(song));
    for (const patch of [{licenseUrl:''},{license:'CC0'},{kind:'embed'},{download:false},{stream:'https://example.org/song.mp3'}]) {
      assert.ok(!validTrack({...song,...patch}));
    }
    await assert.rejects(fetchRecording(song,''),/preview/);
    await assert.rejects(fetchRecording(song,fingerprint({...song,stream:'other'})),/preview/);
  }
  assert.equal(calls.length,3);
  fixture=true;
  for (const song of tracks) {
    const file=await fetchRecording(song,fingerprint(song));
    assert.equal(file.type,song.mime);
    assert.ok(file.name.startsWith(song.source+'-'));
  }
  assert.equal(calls.length,7);
});

