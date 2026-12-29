import test from 'node:test';
import assert from 'node:assert/strict';
import { electronicSources } from '../src/search-electronic.js';
import { theFatRat } from '../src/electronic-index.js';
import { candidatesFor,transferQueries } from '../src/playlist-model.js';

const catalog=electronicSources.thefatrat;

test('TheFatRat · в индексе только кнопки полных MP3, у всех карточек уникальные страницы и адреса',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',()=>{throw Error('Сеть не нужна');});
  const urls=new Set(), pages=new Set();
  for (const [slug,title] of theFatRat) {
    const result=await catalog.search(title);
    const track=result.find(t=>t.id==='thefatrat:'+slug);
    assert.ok(track,title);
    assert.ok(track.duration>30 && track.kind==='full' && track.download && catalog.valid(track));
    assert.equal(track.page,'https://www.thefatrat.com/release/'+slug);
    assert.match(track.stream,/^https:\/\/static\.wixstatic\.com\/mp3\/[a-f0-9]{6}_[a-f0-9]{32}\.mp3$/);
    assert.ok(catalog.url(track.stream,true,track));
    assert.equal(track.licenseUrl,'https://www.thefatrat.com/terms-and-conditions');
    assert.match(track.art,/^https:\/\/static\.wixstatic\.com\/media\/[a-f0-9]{6}_[a-f0-9]{32}(?:~mv2)?\.(?:jpg|png)$/);
    urls.add(track.stream); pages.add(track.page);
  }
  assert.equal(urls.size,77);
  assert.equal(pages.size,77);
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(await catalog.search('Give Myself To You'),[]);
});

test('TheFatRat · заголовки YouTube, участники, защита от ремиксов и фрагментов',async()=>{
  async function lookup(title,artist,duration) {
    const target={source:'youtube',title,artist,duration};
    const rows=await Promise.all(transferQueries(target).map(s=>catalog.search(s)));
    return candidatesFor(rows.flat(),target).map(t=>t.title);
  }
  assert.deepEqual(await lookup('TheFatRat - Unity (Official Music Video)','Канал',249),['Unity']);
  assert.deepEqual(await lookup('Xenogenesis','TheFatRat - Topic',232),['Xenogenesis']);
  assert.deepEqual(await lookup('TheFatRat - Monody (feat. Laura Brehm)','TheFatRat',291),['Monody']);
  assert.deepEqual(await lookup('Monody','TheFatRat & Laura Brehm',291),['Monody']);
  assert.deepEqual(await lookup('Monody','TheFatRat',0),['Monody']);
  assert.deepEqual(await lookup('Monody (feat. Another Artist)','TheFatRat',291),[]);
  assert.deepEqual(await lookup('Monody','TheFatRat',14),[]);
  assert.deepEqual(await lookup('Unity (Live)','TheFatRat',249),[]);
  assert.deepEqual(await lookup('Close To The Sun','TheFatRat & Anjulie',192),['Close To The Sun']);
});

test('TheFatRat · замена файла, лицензии, метаданных или домена отклоняется',async()=>{
  const [a,b]=await catalog.search('зэ фэт рэт');
  for (const bad of [{stream:b.stream},{license:'CC0'},{title:'Cover'},{kind:'preview'},{download:false},
    {page:b.page},{licenseUrl:''},{mime:'audio/wav'},{duration:1},{platformPlays:123}])
    assert.equal(catalog.valid({...a,...bad}),false);
  assert.equal(catalog.url(b.stream,true,a),false);
  assert.equal(catalog.url(a.stream+'?file=preview',true),false);
  assert.equal(catalog.url(a.stream.replace('static.wixstatic.com','music.wixstatic.com'),true),false);
  assert.ok(catalog.valid((await catalog.search('The Fat Rat Unity'))[0]));
  await assert.rejects(catalog.search('Unity',AbortSignal.abort()),{name:'AbortError'});
});
