import test from 'node:test';
import assert from 'node:assert/strict';
import { ccMixterQueryURL, ccMixterRows, ccMixterURL, searchCCMixter, validCCMixter } from '../src/search-ccmixter.js';

const src='https://ccmixter.org/content/demo/demo_-_Evening_(Long).mp3';
const make=(row={},file={})=>({
  upload_id:31, upload_name:'Evening', user_name:'demo', user_real_name:'Test Artist',
  file_page_url:'https://ccmixter.org/files/demo/31', license_url:'http://creativecommons.org/licenses/by-nc/3.0/',
  upload_tags:',media,remix,audio,mp3,electronic,', upload_description_plain:'Unrelated word',
  files:[{file_upload:31,file_order:0,file_is_remote:0,download_url:src,file_name:'demo_-_Evening_(Long).mp3',
    file_nicname:'mp3',file_rawsize:'4128640',file_format_info:{'media-type':'audio',mime_type:'audio/mpeg',ps:'4:11'},
    ...file}], ...row,
});

test('ccMixter запрашивает JSON с музыкальными публикациями и проверяет метаданные',async t=>{
  const q='Test Artist Evening', calls=[];
  t.mock.method(globalThis,'fetch',async (uri,options)=>{
    calls.push([new URL(uri),options]);
    return new Response(JSON.stringify([make(),make()]),{headers:{'content-type':'text/plain'}});
  });
  const result=await searchCCMixter(q,new AbortController().signal);
  assert.equal(calls.length,1);
  const [[url,options]]=calls;
  assert.equal(url.origin+url.pathname,'https://ccmixter.org/api/query');
  assert.equal(url.searchParams.get('f'),'json');
  assert.equal(url.searchParams.get('tags'),'remix');
  assert.equal(url.searchParams.get('search'),q);
  assert.equal(url.searchParams.get('search_type'),'all');
  assert.equal(options.credentials,'omit');
  assert.equal(result.length,1);
  const [track]=result;
  assert.ok(validCCMixter(track));
  assert.equal(track.duration,251);
  assert.equal(track.licenseUrl,'https://creativecommons.org/licenses/by-nc/3.0/');
  assert.equal(track.license,'CC BY-NC 3.0');
  assert.equal(track.stream,src);
  assert.equal(track.artist,'Test Artist');
  assert.ok(!JSON.stringify(track).includes('Unrelated'));
  const long=ccMixterQueryURL('ж'.repeat(200)+'&f=xml');
  assert.equal(long.searchParams.get('search').length,160);
  assert.deepEqual(long.searchParams.getAll('f'),['json']);
});

test('У ccMixter проверяются права, тип записи, размер и длительность основного файла',()=>{
  const badRows=[{license_url:null},{license_url:'https://creativecommons.org/licenses/nc-sampling+/1.0/'},
    {license_url:'https://creativecommons.org.evil.test/licenses/by/3.0/'},{upload_tags:',sample,mp3,'},
    {upload_name:'Evening (PREVIEW)'},{file_page_url:'https://ccmixter.org/files/demo/33'},
    {download_allowed:false},{is_private:true},{files:[]}];
  const badFiles=[{file_upload:32},{file_order:1},{file_is_remote:1},{file_name:'other.mp3'},
    {file_nicname:'stems'},{file_rawsize:0},{file_rawsize:108000000},{download_url:undefined},
    {download_allowed:false},{is_preview:true},{file_format_info:{'media-type':'audio',mime_type:'audio/mpeg',ps:'0:19'}}];
  assert.deepEqual(ccMixterRows([...badRows.map(r=>make(r)),...badFiles.map(f=>make({},f))]),[]);
  assert.deepEqual(ccMixterRows([make()],'unrelated'),[]);
  assert.equal(ccMixterRows([make()],'electronic').length,1);
  assert.throws(()=>ccMixterRows({html:'error'}));
});

test('Повторная проверка отсекает подмену лицензии, исполнителя в пути и поддельные хосты',()=>{
  const [track]=ccMixterRows([make()]);
  assert.ok(ccMixterURL(src));
  for (const bad of [null,src+'?track=2',src+'#t=10',src.replace('https','http'),src.replace('org','org.example'),
    src.replace('/demo/','/../'),src.replace('/demo/','/demo/%2E%2E/'),src.replace('Evening','Sample'),
    src.replace('demo_-_','other_-_'),src.replace('https://','https://user@')]) {
    assert.equal(ccMixterURL(bad,true),false);
    assert.equal(validCCMixter({...track,stream:bad}),false);
  }
  for (const patch of [{license:'CC0'},{id:'ccmixter:99'},{page:'https://ccmixter.org/files/other/31'},
    {download:false},{kind:'stream'},{duration:0},{filename:'test.mp3'},{mime:'audio/aac'}])
    assert.equal(validCCMixter({...track,...patch}),false);
});

test('Пустой запрос и прерванный поиск не обращаются к ccMixter',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected request'));
  assert.deepEqual(await searchCCMixter('   '),[]);
  await assert.rejects(searchCCMixter('song',AbortSignal.abort()),{name:'AbortError'});
});

test('На статическом сайте используются только проверенные метаданные CC BY, без сетевых обращений',async t=>{
  const before=Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{value:{},configurable:true});
  t.after(()=>{if (before) Object.defineProperty(globalThis,'window',before);else delete globalThis.window;});
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected request'));
  const {ccMixterIndex}=await import('../src/ccmixter-index.js');
  assert.ok(ccMixterIndex.length>=300);
  const rows=await searchCCMixter('рэп');
  assert.ok(rows.length && rows.length<=16);
  assert.deepEqual(rows,await searchCCMixter('hip-hop'));
  for (const t of rows) {
    assert.ok(validCCMixter(t));
    assert.match(t.license,/^CC BY (2\.5|3\.0|4\.0)$/);
  }
  const [id,owner,artist,title]=ccMixterIndex[0];
  const found=await searchCCMixter((artist || owner)+' '+title);
  assert.equal(found[0].id,'ccmixter:'+id);
  assert.deepEqual(await searchCCMixter('qxyxyqzzzbxxzuuuurrrr'),[]);
});
