import test from 'node:test';
import assert from 'node:assert/strict';
import {findRecordings,transferSources,resolveTransferSong} from '../src/transfer-sources.js';
import {validTrack,downloadable,FILES,TRANSFER_FILES,fetchRecording,fingerprint} from '../src/search-core.js';
import {audiusFiles} from '../src/search-audius-files.js';

const target={artist:'Илюша',title:'В компы дорога',duration:150};
const hit={...target,kind:'full',download:true,stream:'test://one'};
const options=(keys,search)=>({sources:{indexed:[],remote:keys},makeSearch:()=>search,
  signal:new AbortController().signal,online:()=>true});
const all=async iter=>{const out=[]; for await(const row of iter)out.push(row);return out;};

test('Перенос проверяет 16 источников без ключа, которые отдают файл странице, у Audius отдельная выдача с разрешением',()=>{
  const {indexed,remote}=transferSources();
  assert.equal(new Set([...indexed,...remote]).size,16);
  for (const id of ['ccmixter','incompetech','zenapolae','soundhelix','wiredcc','quoteunquote','promodj']) assert.ok(![...indexed,...remote].includes(id));
  assert.ok(!FILES.includes('audiusfiles') && !TRANSFER_FILES.includes('audius'));
  for (const id of ['wiredcc','dustedwax','communityaudio','audiusfiles','thefatrat','quoteunquote','promodj']) assert.ok(TRANSFER_FILES.includes(id));
});

test('Ответ по второму запросу приходит до первого ответа медленного источника, после выбора всё отменяется',{timeout:3000},async()=>{
  let cancelled=false;
  const queries=[];
  const opts=options(['slow','fast'],async(q,[key],cb,signal,t)=>{
    assert.deepEqual(t,target);
    if (key==='slow') return new Promise(resolve=>signal.addEventListener('abort',()=>{cancelled=true;resolve();}));
    queries.push(q);
    cb(key,{tracks:queries.length===1 ? [{...hit,artist:'Другой'}] : [hit]});
  });
  const result=findRecordings({...target,url:'https://music.youtube.com/watch?v=exampleId00',key:'secret'},opts);
  assert.equal((await result.next()).value,hit);
  await result.return();
  assert.equal(cancelled,true);
  assert.deepEqual(queries,['Илюша В компы дорога','В компы дорога']);
});

test('Одинаковые адреса не дублируются, при неудаче остаются другие варианты, стоп прерывает поиск',async()=>{
  const abort=new AbortController();
  const opts=options(['one','two'],async(q,[key],cb)=>{
    cb(key,{tracks:[hit,{...hit,stream:'test://'+key},{...hit,stream:'test://wrong',title:'В компы дорога (Live)'}]});
  });
  const result=findRecordings(target,{...opts,signal:abort.signal});
  assert.equal((await result.next()).value.stream,'test://one');
  assert.equal((await result.next()).value.stream,'test://two');
  abort.abort();
  assert.equal((await result.next()).done,true);
});

test('Сетевые сбои не отключают каталог на весь плейлист',async()=>{
  let now=0,calls=0;
  const opts=options(['test'],async(q,[key],cb)=>{
    calls++;
    cb(key,{error:calls<=3,tracks:calls<=3 ? [] : [hit]});
  });
  opts.health=new Map();
  opts.now=()=>now;
  for(let i=0;i<4;i++)assert.deepEqual(await all(findRecordings(target,opts)),[]);
  assert.equal(calls,3);
  now=16000;
  const it=findRecordings(target,opts);
  assert.equal((await it.next()).value,hit);
  await it.return();
  assert.equal(calls,4);
});

test('Сохранённая копия и локальный индекс проверяются до внешних каталогов',async t=>{
  globalThis.window={}; // На обычном сайте ccMixter использует локальный индекс.
  t.after(()=>delete globalThis.window);
  const fetch=t.mock.method(globalThis,'fetch',async()=>{throw Error('network');});
  const song={artist:'Boogie Belgique',title:'Smile'};
  const opt={online:()=>true,signal:new AbortController().signal};
  const it=findRecordings(song,opt);
  const local=(await it.next()).value;
  await it.return();
  assert.equal(local.source,'dustedwax');
  const next=findRecordings(song,{...opt,saved:[local]});
  assert.equal((await next.next()).value,local);
  await next.return();
  assert.equal(fetch.mock.callCount(),0);
});

test('Карточка по голой ссылке YouTube уточняет название, повторный запрос не нужен',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(new URL(url).pathname,'/oembed');
    return Response.json({type:'video',author_name:'Канал',title:'Илюша - В компы дорога (Официальная премьера трека)'});
  });
  const link={url:'https://music.youtube.com/watch?v=exampleId00',key:'1',artist:'',title:'YouTube · exampleId00'};
  const song=await resolveTransferSong(link);
  assert.deepEqual(song,{...link,artist:target.artist,title:target.title});
  assert.equal(await resolveTransferSong(song),song);
  assert.equal(fetch.mock.callCount(),1);
});

const cid='a'.repeat(62);
const url='https://creatornode.audius.co/tracks/cidstream/'+cid+'?signature=test';
const row={id:'abC23',permalink:'/sample/hello',title:'Hello',user:{name:'Sample'},duration:140,
  is_available:true,is_streamable:true,is_downloadable:true,is_download_gated:false,
  access:{download:true,stream:true},download_conditions:null,is_original_available:true,
  orig_filename:'Hello.mp3',orig_file_cid:cid,download:{url},stream:{url:'https://example.invalid/stream'}};

test('Audius допускает только выданный оригинал, без гейта, оплаты и подмены подписанного URL',async t=>{
  const invalid=[{is_downloadable:false},{is_download_gated:true},{is_download_gated:null},{access:{stream:true}},
    {is_available:false},{is_original_available:false},{is_unlisted:true},{is_private:true},{is_purchasable:true},
    {download_conditions:{follow:true}},{stem_of:{id:'1'}},{orig_filename:'Hello.zip'},{orig_file_cid:'b'.repeat(62)},
    {download:{url:'https://creatornode.audius.co/unrelated'}},{download:{url:url.replace('audius.co','example.org')}},
    {download:{url:url.split('?')[0]}},{stream:{url}},{download:null}];
  const fetch=t.mock.method(globalThis,'fetch',async input=>{
    assert.equal(new URL(input).pathname,'/v1/tracks/search');
    return Response.json({data:[row,...invalid.map(o=>({...row,...o}))]});
  });
  const results=await audiusFiles.search('Sample Hello');
  assert.equal(results.length,1);
  const [file]=results;
  assert.equal(file.stream,url);
  assert.ok(validTrack(file) && downloadable(file) && audiusFiles.url(file.stream,true,file));
  assert.ok(!validTrack({...file}) && !validTrack({...file,stream:row.stream.url}));
  assert.ok(!audiusFiles.url(url+'2',true,file));
  await assert.rejects(fetchRecording(file,''),/preview/);
  assert.equal(fetch.mock.callCount(),1);
  // Независимая синтетическая заглушка. Никаких запросов к аудиосерверам.
  fetch.mock.mockImplementation(async(input,init)=>{
    assert.equal(input,url);
    assert.equal(init.redirect,'error');
    return new Response(new Uint8Array(32),{headers:{'content-type':'audio/mpeg'}});
  });
  const saved=await fetchRecording(file,fingerprint(file));
  assert.equal(saved.size,32);
  assert.match(saved.name,/^audiusfiles-[a-f0-9]+\.mp3$/);
  assert.equal(fetch.mock.callCount(),2);
});
