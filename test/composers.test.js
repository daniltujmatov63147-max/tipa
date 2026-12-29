import test from 'node:test';
import assert from 'node:assert/strict';
import { composerSources } from '../src/search-composers.js';
import { blocSonic, enoughRecords } from '../src/composers-index.js';

const examples=[
  ['blocsonic','A-Grav Lab','Spacewalkers','blocsonic.com','assets.blocsonic.com',blocSonic],
  ['enough','ps','Lost in familiar alleys','enoughrecords.scene.org','archive.scene.org',enoughRecords],
];

for (const [id,artist,title,page,media,albums] of examples) {
  const provider=composerSources[id];

  test(id+' ищет локально, возвращает копии и соблюдает отмену',async t=>{
    const net=t.mock.method(globalThis,'fetch',async()=>assert.fail('unexpected fetch'));
    const [track]=await provider.search(artist+' '+title);
    assert.equal(track.title,title);
    assert.equal(track.artist,artist);
    assert.equal(track.source,id);
    assert.equal(track.kind,'full');
    assert.equal(track.download,true);
    assert.equal(new URL(track.page).hostname,page);
    assert.equal(new URL(track.stream).hostname,media);
    assert.equal(track.filename,new URL(track.stream).pathname.split('/').pop());
    assert.match(track.license,/^CC BY(-NC)?(-SA|-ND)? 4\.0$/);
    assert.equal(track.licenseUrl,'https://creativecommons.org/licenses/'+track.license.split(' ')[1].toLowerCase()+'/4.0/');
    assert.ok(provider.valid(track));
    track.title='edited';
    assert.equal((await provider.search(title))[0].title,title);
    for (const q of [null, '   ! ', {}, 'a'.repeat(161)]) assert.deepEqual(await provider.search(q),[]);
    await assert.rejects(provider.search('rap',AbortSignal.abort()),{name:'AbortError'});
    assert.throws(()=>provider.genre('rap',AbortSignal.abort()),{name:'AbortError'});
    assert.equal(net.mock.callCount(),0);
  });

  test(id+' не принимает подмену лицензии, файла или адреса даже после редиректа',async()=>{
    const [track]=await provider.search(title);
    for (const [k,v] of Object.entries(track)) {
      if (k!=='genre') assert.equal(provider.valid({...track,[k]:String(v)+'x'}),false,k);
    }
    assert.equal(provider.valid(null),false);
    for (const redirect of [false,true]) {
      assert.ok(provider.url(track.stream,redirect));
      for (const u of [null,track.page,track.stream+'?v=1',track.stream+'#test',
        track.stream.replace(media,media+'.invalid'),track.stream.replace('https:','http:'),
        track.stream.replace(track.filename,'not-listed.mp3')]) assert.equal(provider.url(u,redirect),false);
    }
    const ids=new Set();
    for (const row of albums) {
      for (const f of row.at(-1)) {
        const [part,name]=typeof f==='string' ? [row[7]+'-'+f.split('_')[0],f] : [f[0],f[3]];
        assert.ok(!ids.has(part));
        ids.add(part);
        const root=id==='enough' ? 'https://archive.scene.org/pub/music/groups/enough_records/' : 'https://assets.blocsonic.com/';
        const url=root+row[5]+name;
        assert.equal(new URL(url).href,url);
        assert.ok(provider.url(url));
      }
    }
    assert.ok(ids.size>100);
  });

  test(id+' фильтрует жанры по тегам и сначала показывает разных артистов',async()=>{
    const rap=provider.genre('rap');
    assert.ok(rap.length>1);
    assert.notEqual(rap[0].artist,rap[1].artist);
    for (const track of rap) {
      assert.ok(provider.valid({...track,genre:'Рэп'}));
      assert.ok(track.genre.split(', ').some(tag=>tag==='hip-hop'||tag==='hiphop'));
      assert.equal(track.platformDownloads,undefined);
    }
    assert.ok((await provider.search('рэп')).length);
    assert.deepEqual(provider.genre('hop'),[]);
    assert.deepEqual(provider.genre('unknown'),[]);
  });
}
