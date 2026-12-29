import test from 'node:test';
import assert from 'node:assert/strict';
import { genreFor, genres, loadGenre } from '../src/genre.js';
import { searchAudiusGenre, validAudiusStream } from '../src/search-audius.js';
import { validJamendo } from '../src/search-jamendo.js';

const row = (id, fields = {}) => ({
  id, title: 'Пример', user: {name: 'Исполнитель'}, permalink: '/user/' + id, genre: 'Hip-Hop/Rap',
  duration: 123, is_streamable: true, is_private: false, ...fields,
});
const cc = (id, fields = {}) => ({
  id, name: 'Пример', artist_name: 'Исполнитель', duration: '211', audiodownload_allowed: true,
  audiodownload: 'https://storage.jamendo.com/download/track/' + id + '/mp32/',
  license_ccurl: 'https://creativecommons.org/licenses/by/4.0/', stats:{rate_listened_total:'100000'}, ...fields,
});
const audius = data => Response.json({data});
const jamendo = results => Response.json({headers: {status:'success'}, results});

function mocks(t, handler, key='') {
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage', {
    configurable: true, value: {getItem: name => name==='hollow.jamendo.id' ? key : null},
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const calls = [];
  t.mock.method(globalThis,'fetch',async (address, options) => {
    const url = new URL(address);
    calls.push({url, options});
    return handler(url, options);
  });
  return calls;
}

test('Жанры распознаются по запросу и локальным тегам, но не внутри имён',()=>{
  assert.equal(new Set(genres.map(g=>g.id)).size,genres.length);
  for (const g of genres) {
    assert.ok(g.hue>=0 && g.hue<360);
    for (const k of [g.id,g.label,g.audius,g.tag]) assert.equal(genreFor(k),g,k);
  }
  for (const s of ['реп','РЭП','Rap','хип хоп','Хип‑хоп',' hip hop ','плейлист с репом','Собери мне плейлист с рэпом!'])
    assert.equal(genreFor(s)?.id,'rap',s);
  for (const [q,id] of [['подборка рока','rock'],['поп-музыка','pop'],['Jazz','jazz'],['Lo‑Fi','lofi'],['лоу фай','lofi'],['драм-н-бейс','dnb']])
    assert.equal(genreFor(q)?.id,id);
  for (const s of [null,{},' ','репетиция','рокировка','Попробуй','Pop Smoke','Рок острова','https://example.org/rock'])
    assert.equal(genreFor(s),null);
});

test('Audius запрашивает недельный чарт и проверяет жанр, доступ и уникальность',async t=>{
  const calls = mocks(t,()=>audius([
    row('a'), row('a'), row('b',{is_streamable:undefined}), row('c',{genre:'Rock'}),
    row('d',{genre:undefined}), row('e',{is_private:true}), row('f',{is_preview:true}),
    row('g',{duration:0}), row('h',{genre:'hip hop / rap'}),
  ]));
  const signal = new AbortController().signal;
  const list = await searchAudiusGenre(genreFor('реп').audius,signal);
  assert.equal(calls.length,1);
  const [{url,options}] = calls;
  assert.equal(url.origin + url.pathname,'https://api.audius.co/v1/tracks/trending');
  assert.equal(url.searchParams.get('genre'),'Hip-Hop/Rap');
  assert.equal(url.searchParams.get('app_name'),'HollowMusic');
  assert.equal(url.searchParams.get('time'),'week');
  assert.equal(url.searchParams.has('query'),false);
  assert.equal(options.signal,signal);
  assert.equal(options.credentials,'omit');
  assert.deepEqual(list.map(t=>t.id),['audius:a','audius:h']);
  assert.ok(list.every(t=>validAudiusStream(t)));
});

test('Если чарт пуст после фильтрации, используется поиск с тем же жанром',async t=>{
  const calls=mocks(t,url=>url.pathname.endsWith('/trending') ?
    audius([row('a',{is_streamable:false})]) : audius([row('a'), row('b',{genre:'Jazz'})]));
  assert.deepEqual((await searchAudiusGenre('Hip-Hop/Rap')).map(t=>t.id),['audius:a']);
  assert.equal(calls.length,2);
  const {url} = calls[1];
  assert.equal(url.pathname,'/v1/tracks/search');
  assert.equal(url.searchParams.get('genre'),'Hip-Hop/Rap');
  assert.equal(url.searchParams.get('query'),'Hip-Hop/Rap');
});

test('Jamendo получает тег и сортировку, сохраняются только полные записи с лицензией',async t=>{
  const calls = mocks(t,()=>jamendo([
    cc('101'), cc('101'), cc('102',{audiodownload_allowed:false}), cc('103',{license_ccurl:''}),
    cc('104',{name:'Пример — превью'}), cc('105',{duration:0}), cc('106',{is_preview:true}),cc('107',{stats:{rate_listened_total:'99999'}}),
    cc('108',{stats:{}}),cc('109',{stats:{listens_total:200000}}),
  ]),'test-key');
  const list = await loadGenre({id:'rap',tag:'untrusted'});
  assert.equal(calls.length,1);
  const {url} = calls.find(({url})=>url.hostname==='api.jamendo.com');
  assert.equal(url.pathname,'/v3.0/tracks/');
  assert.equal(url.searchParams.get('client_id'),'test-key');
  assert.equal(url.searchParams.get('tags'),'hiphop');
  assert.equal(url.searchParams.get('order'),'popularity_total');
  assert.equal(url.searchParams.has('search'),false);
  assert.deepEqual(list.map(t=>t.id),['jamendo:109','jamendo:101']);
  assert.ok(list.every(t=>validJamendo(t) && t.genre==='Рэп' && t.platformPlays>=100000));
});

test('Недоступность Jamendo не запускает резервный поиск потоков без скачивания',async t=>{
  let hasResults=true;
  const calls=mocks(t,url=>hasResults && url.hostname==='api.jamendo.com' ?
    jamendo([cc('123')]) : new Response(null,{status:429}), 'test-key');
  assert.deepEqual((await loadGenre('rap')).map(t=>t.id),['jamendo:123']);
  hasResults=false;
  await assert.rejects(loadGenre('rap'),/429/);
  assert.equal(calls.length,2);
});

test('Отмена не запускает резервный поиск и отбрасывает запоздалый результат',async t=>{
  const c = new AbortController();
  const calls=mocks(t,()=>{ c.abort(); return jamendo([]); },'test-key');
  await assert.rejects(loadGenre('rap', AbortSignal.abort()),{name:'AbortError'});
  assert.deepEqual(await loadGenre('нет такого жанра'),[]);
  assert.equal(calls.length,0);
  await assert.rejects(loadGenre('rap', c.signal),{name:'AbortError'});
  assert.equal(calls.length,1);
});

test('Без ключа в жанре нет запросов на сторонние площадки',async t=>{
  const calls=mocks(t,()=>audius([row('hit',{play_count:9000000})]));
  assert.deepEqual(await loadGenre('rap'),[]);
  assert.equal(calls.length,0);
});
