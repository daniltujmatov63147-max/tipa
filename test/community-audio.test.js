import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveCollections } from '../src/search-archive.js';
import { FILES, downloadable, validTrack } from '../src/search-core.js';

const source = archiveCollections.communityaudio;
const by = 'https://creativecommons.org/licenses/by/4.0/';
const target = {artist:'Синий берег', title:'Волна', duration:198};
const song = (patch={}) => ({
  name:'03.mp3', source:'original', format:'VBR MP3', title:target.title,
  artist:target.artist, length:'198.1', size:'3000000', ...patch,
});
function item(metadata={}, files=[song()]) {
  return { metadata: { identifier:'Sea', mediatype:'audio', collection:['opensource_audio','community'],
    title:'Море', creator:target.artist, licenseurl:by, uploader:'синий.берег@example.org', ...metadata }, files };
}
function serve(t, release, docs=[{identifier:'Sea'}]) {
  const calls = [];
  t.mock.method(globalThis,'fetch',async(url,settings)=>{
    const u = new URL(url);
    calls.push(u);
    assert.equal(u.origin,'https://archive.org');
    assert.equal(settings.credentials,'omit');
    if(u.pathname==='/advancedsearch.php') return Response.json({response:{docs}});
    assert.match(u.pathname,/^\/metadata\/[a-z0-9._-]+$/i);
    return Response.json(release);
  });
  return calls;
}

test('В Community Audio перенос находит песню по метаданным альбома, не публикуя адрес загрузчика', async t=>{
  const calls = serve(t,item({},[song(),song({name:'02.mp3',title:'Песок'})]));
  const [record,...extra] = await source.search('Синий берег Волна',undefined,target);
  assert.deepEqual(extra,[]);
  assert.equal(record.id,'communityaudio:Sea:03.mp3');
  assert.equal(record.title,target.title);
  assert.equal(record.license,'CC BY 4.0');
  assert.ok(FILES.includes('communityaudio') && validTrack(record) && downloadable(record));
  assert.ok(!JSON.stringify(record).includes('@'));
  assert.equal(calls.length,2);
  const q = calls[0].searchParams.get('q');
  assert.match(q,/collection:opensource_audio AND licenseurl:\*/);
  assert.match(q,/\("Синий" AND "берег" AND "Волна"\) OR creator:"Синий берег"/);
  for (const patch of [{artist:'Другой'},{license:'CC0'},{kind:'embed'},{title:'Волна (cover)'},
    {duration:9000},{stream:'https://example.org/song.mp3'},{download:false}]) {
    assert.equal(downloadable({...record,...patch}),false);
  }
  assert.ok(source.url('https://ia801234.us.archive.org/4/items/Sea/03.mp3',true));
  assert.ok(!source.url('https://ia801234.us.archive.org.example.org/4/items/Sea/03.mp3',true));
});

test('Широкий поиск по автору не вытесняет точное совпадение и не отменяет проверку названия',async t=>{
  const docs = Array.from({length:10},(_,i)=>({identifier:'Row'+i,title:'Альбом',downloads:900+i}));
  const calls = serve(t,item(),[...docs,{identifier:'Sea',title:'Волна'}]);
  assert.equal((await source.search('Синий берег Волна',undefined,target)).length,1);
  assert.equal(calls[1].pathname,'/metadata/Sea');
  assert.equal(calls.length,5);
  assert.deepEqual(await source.search('Синий берег Тень',undefined,{...target,title:'Тень'}),[]);
});

test('Перезаливы, неточные лицензии, подкасты и записи из других коллекций не попадают в выдачу',async t=>{
  const release = item();
  const calls = serve(t,release);
  for (const patch of [{collection:'netlabels'},{collection:['opensource_audio','netlabels']},
    {identifier:'Other'},{creator:''},{uploader:'other@example.org'},{uploader:''},{access_restricted:true},
    {description:'rutracker.org'},{subject:'interview'},{subject:'Подкаст'},{licenseurl:''},
    {licenseurl:'https://creativecommons.org.example.org/licenses/by/4.0/'},{rights:'All Rights Reserved'}]) {
    release.metadata = item(patch).metadata;
    assert.deepEqual(await source.search('Волна'),[]);
  }
  assert.ok(!calls[0].searchParams.get('q').includes('creator:'));
  release.metadata = item().metadata;
  release.files = [{artist:'Другой'},{creator:'Другой'},{source:'derivative'},{original:'other.mp3'},
    {format:'JPEG'},{title:'Волна (кавер)'},{title:'Волна (preview)'},{licenseurl:by.replace('4.0','3.0')},
    {length:30},{size:0},{no_download:true}].map((patch,i)=>song({name:i+'.mp3',...patch}));
  assert.deepEqual(await source.search('Волна'),[]);
});

test('У авторской библиотеки проверяются метка источника в файле и конкретная лицензия',async t=>{
  const artist = 'Scott Buckley';
  const release = item({creator:artist},[song({artist,album:'www.scottbuckley.com.au/library'})]);
  serve(t,release);
  assert.equal((await source.search(artist)).length,1);
  release.metadata.licenseurl = by.replace('4.0','3.0');
  assert.deepEqual(await source.search(artist),[]);
  release.metadata.licenseurl = by;
  release.files[0].album = 'www.scottbuckley.com.au.example.org/library';
  assert.deepEqual(await source.search(artist),[]);
});

test('У загрузчика проверяется домен целиком, а не произвольный поддомен',async t=>{
  const artist = 'Demo Artist';
  const release = item({creator:artist,uploader:'music@demoartist.org'},[song({artist})]);
  serve(t,release);
  assert.equal((await source.search(artist)).length,1);
  release.metadata.uploader = 'music@demoartist.org.example.com';
  assert.deepEqual(await source.search(artist),[]);
});
