import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveCollections as sources } from '../src/search-archive.js';

const by='https://creativecommons.org/licenses/by/3.0/';
const jamID='jamendo-001234';
const fmaID='Moon_Lake-1234';
const track=(n,changes={})=>({
  name:'Moon_-_'+n+'.mp3',source:'original',title:'Moon '+n,artist:'Test',genre:'Hip-Hop',length:'3:02',format:'VBR MP3',size:'2345601',...changes,
});
function item(identifier,metadata={},files=[track(1)]) {
  const base=identifier===jamID?{collection:'jamendo-albums',source:'https://www.jamendo.com/album/1234'}
    :identifier===fmaID?{collection:'freemusicarchive',source:'http://freemusicarchive.org/music/Test/Moon_Lake/'}
    :{collection:['label','netlabels']};
  return {metadata:{identifier,...base,title:'Moon Lake',creator:'Test',licenseurl:by,mediatype:'audio',...metadata},files};
}
function fake(t,items,docs=Object.keys(items).map(identifier=>({identifier,downloads:1200}))) {
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,settings)=>{
    const u=new URL(url);
    calls.push(u);
    assert.equal(u.origin,'https://archive.org');
    assert.equal(settings.credentials,'omit');
    if(u.pathname==='/advancedsearch.php') return Response.json({response:{docs}});
    assert.match(u.pathname,/^\/metadata\/[a-z0-9._-]+$/i);
    const value=items[u.pathname.slice(10)];
    return value?Response.json(value):new Response(null,{status:404});
  });
  return calls;
}

test('В Free Music Archive нужна публикация из нужной коллекции с оригиналом и точной лицензией CC',async t=>{
  const album=item(fmaID,{licenseurl:by+'us/'},[
    track(1),track(2,{source:'derivative'}),track(3,{licenseurl:by}),
    track(4,{private:true}),track(5,{name:'preview.mp3'}),track(6,{format:'JPEG'}),track(7,{length:20}),track(8,{download_allowed:false}),
  ]);
  const calls=fake(t,{[fmaID]:album});
  const [song,...other]=await sources.fma.search('Test Moon');
  assert.equal(song.id,'fma:Moon_Lake-1234:Moon_-_1.mp3');
  assert.equal(song.license,'CC BY 3.0 US');
  assert.equal(song.licenseUrl,by+'us/');
  assert.equal(song.catalogPage,'https://freemusicarchive.org/music/Test/Moon_Lake/');
  assert.equal(song.page,'https://archive.org/details/Moon_Lake-1234');
  assert.equal(song.collectionDownloads,1200);
  assert.equal(song.platformPlays,undefined);
  assert.equal(other.length,0);
  assert.equal(calls.length,2);
  assert.ok(calls[0].searchParams.get('q').includes('collection:freemusicarchive'));
  assert.ok(sources.fma.valid(song));
  for (const patch of [{license:'CC0'},{kind:'embed'},{artist:''},{source:'jamendoarchive'},
    {catalogPage:'https://notfree.example/music/X/Y/'},{page:song.page+'2'},{download:false}]) {
    assert.equal(sources.fma.valid({...song,...patch}),false);
  }
  for(const patch of [{source:'https://freemusicarchive.org.example/music/Test/Moon_Lake/'},
    {collection:'opensource_audio'},{identifier:'bad'},{licenseurl:by+'../../'},{restricted:true},{license:'All rights reserved'}]) {
    album.metadata=item(fmaID,patch).metadata;
    assert.deepEqual(await sources.fma.search('Moon'),[]);
  }
});

test('Для Jamendo Albums проверяются исходная страница, номер альбома и файла, превью исключены',async t=>{
  const name='01-5399-Test-Moon.mp3';
  const album=item(jamID,{},[track(1,{name}),track(2,{name:'01-5399-Test-Preview.mp3'}),track(3)]);
  const calls=fake(t,{[jamID]:album});
  const [song,...other]=await sources.jamendoarchive.search('Moon');
  assert.equal(calls.length,2);
  assert.equal(other.length,0);
  assert.equal(song.jamendoId,'5399');
  assert.ok(sources.jamendoarchive.valid(song));
  assert.equal(sources.jamendoarchive.valid({...song,jamendoId:'88'}),false);
  assert.equal(sources.jamendoarchive.valid({...song,catalogPage:song.catalogPage+'3'}),false);
  assert.ok(sources.jamendoarchive.url(song.stream));
  const redirect='https://ia801234.us.archive.org/3/items/'+jamID+'/'+name;
  assert.ok(sources.jamendoarchive.url(redirect,true));
  assert.equal(sources.jamendoarchive.url(redirect),false);
  assert.equal(sources.jamendoarchive.url(redirect.replace('us.archive.org','us.archive.org.example'),true),false);
  assert.equal(sources.fma.url(song.stream),false);
  album.metadata.source='https://www.jamendo.com/album/42';
  assert.deepEqual(await sources.jamendoarchive.search('Moon'),[]);
});

test('Жанр Netlabels использует только допустимые теги, реальные загрузки выпусков и чередование артистов',async t=>{
  const docs=[['b',40],['a',13000],['c',400],['b',100],['d',0]].map(([identifier,downloads])=>({identifier,downloads}));
  const calls=fake(t,{
    a:item('a',{subject:'rock; hip-hop'},[track(1),track(2),track(3),track(4,{genre:'Rock'}),track(5,{length:27})]),
    b:item('b',{subject:'hip hop; test'},[track(6,{artist:'Duo',genre:''})]),
    c:item('c',{subject:'rap; jazz; alternative; rock'},[track(4,{genre:'Rock'}),track(7,{artist:'Guest',genre:'Other'})]),
  },docs);
  const list=await sources.netlabels.genre('rap');
  assert.equal(calls.length,4);
  assert.equal(calls[0].searchParams.get('sort[]'),'downloads desc');
  assert.deepEqual(calls[0].searchParams.getAll('fl[]'),['identifier','downloads']);
  assert.match(calls[0].searchParams.get('q'),/collection:netlabels.*subject:\(.*"rap"/);
  assert.deepEqual(list.map(t=>[t.title,t.collectionDownloads]),[['Moon 1',13000],['Moon 6',40],['Moon 2',13000]]);
  assert.ok(list.every(t=>sources.netlabels.valid(t) && t.platformPlays===undefined));
});

test('Плейлисты ищутся по всем 16 жанрам. Свободный ввод не становится выражением запроса',async t=>{
  const calls=fake(t,{});
  for(const id of ['rap','rock','pop','electronic','jazz','lofi','rnb','house','techno','classical','ambient','metal','trap','dnb','funk','alternative']){
    await sources.netlabels.genre(id);
  }
  assert.equal(calls.length,16);
  assert.ok(calls.every(u=>u.searchParams.get('q').includes('subject:(')));
  for(const provider of Object.values(sources)) {
    await assert.rejects(provider.genre('rock',AbortSignal.abort()),{name:'AbortError'});
    assert.deepEqual(await provider.genre('rock OR *'),[]);
    assert.deepEqual(await provider.genre('__proto__'),[]);
    assert.deepEqual(await provider.search(' '),[]);
  }
  assert.equal(calls.length,16);
});

test('Жанр FMA проверяется по тегу самой композиции, не по совпадениям в описании',async t=>{
  const album=item(fmaID,{},[track(3,{genre:'Classical'}),track(4,{genre:'Rock'})]);
  fake(t,{[fmaID]:album});
  assert.deepEqual((await sources.fma.genre('classical')).map(t=>t.title),['Moon 3']);
  assert.deepEqual(await sources.fma.genre('rap'),[]);
});
