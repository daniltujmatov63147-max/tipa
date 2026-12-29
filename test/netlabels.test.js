import test from 'node:test';
import assert from 'node:assert/strict';
import { netlabelURL, searchArchive, searchNetlabels, validNetlabel } from '../src/search-archive.js';

const by = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
const pd = 'https://creativecommons.org/publicdomain/zero/1.0/';
const song = { name: '01.mp3', title: 'Волна', length: '3:25', artist: 'Лето' };
const album = (identifier, fields = {}, files = [song]) => ({
  metadata: { identifier, collection: ['label', 'netlabels'], mediatype: 'audio', licenseurl: by, ...fields }, files,
});
function fake(t, items) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (value, opts) => {
    const url = new URL(value);
    calls.push({url, opts});
    assert.equal(url.origin, 'https://archive.org');
    if (url.pathname === '/advancedsearch.php') {
      return Response.json({response:{docs:Object.keys(items).map(identifier => ({identifier}))}});
    }
    assert.match(url.pathname, /^\/metadata\/[\w-]+$/);
    return Response.json(items[url.pathname.split('/')[2]]);
  });
  return calls;
}

test('Netlabels выбирает полную запись, сохраняет автора и каноническую ссылку на лицензию', async t => {
  const calls = fake(t, {
    album: album('album', { licenseurl: by.replace('https:', 'http:') }, [
      { ...song, name: 'А/1.flac' },
      { name: 'А/1 #2.mp3', original: 'А/1.flac', licenseurl: by },
    ]),
    free: album('free', {licenseurl:pd}),
  });
  const signal = new AbortController().signal;
  const tracks = await searchNetlabels('Лето — волна', signal);
  assert.equal(tracks.length, 1);
  const [track] = tracks;
  assert.equal(track.id, 'netlabels:album:%D0%90/1%20%232.mp3');
  assert.equal(track.stream, 'https://archive.org/download/album/%D0%90/1%20%232.mp3');
  assert.equal(track.page, 'https://archive.org/details/album');
  assert.equal(track.artist, 'Лето');
  assert.equal(track.title, 'Волна');
  assert.equal(track.license, 'CC BY-NC-SA 4.0');
  assert.equal(track.licenseUrl, by);
  assert.equal(track.duration, 205);
  assert.equal(validNetlabel(track), true);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(({opts}) => opts.signal === signal && opts.credentials === 'omit'));
  assert.equal(calls[0].url.searchParams.get('q'),
    'mediatype:audio AND collection:netlabels AND licenseurl:* AND NOT collection:(librivoxaudio OR podcasts) AND "Лето" AND "волна"');
  assert.deepEqual((await searchArchive('Лето')).map(track => track.id), ['archive:free:01.mp3']);
  for (const patch of [
    { source:'archive' }, { kind:'preview' }, { download:false }, { duration:30 }, { private:true }, { artist:'' },
    { title:'Excerpt' }, { id:'netlabels:other:1.mp3' }, { page:track.page + 'x' }, { stream:track.stream + '.mp3' },
    { filename:'other.mp3' }, { mime:'audio/wav' }, { license:'CC0' }, { licenseUrl:by + '?test' },
  ]) assert.equal(validNetlabel({ ...track, ...patch }), false);
});

test('Netlabels перепроверяет коллекцию, идентификатор, открытость и лицензию записи', async t => {
  fake(t, {
    other: album('other', {collection:'not-netlabels'}),
    mismatch: album('wrong'),
    missing: album(undefined),
    dark: {...album('dark'), is_dark:true},
    locked: album('locked', {'access-restricted-item':'true'}),
    falseLicense: album('falseLicense', {licenseurl:by.replace('.org', '.org.invalid')}),
    unknown: album('unknown', {licenseurl:by.replace('4.0','5.0')}),
    podcast: album('podcast', {collection:['netlabels','podcasts']}),
  });
  assert.deepEqual(await searchNetlabels('волна'), []);
});

test('Netlabels исключает фрагменты, закрытые оригиналы и файлы с другой лицензией', async t => {
  fake(t, {
    album: album('album', {collection:'netlabels', licenseurl:'https://creativecommons.org/licenses/by/3.0/'}, [
      { ...song, name:'a.flac', private:true }, { ...song, name:'a.mp3', original:'a.flac' },
      { ...song, name:'b.flac', licenseurl:by }, { ...song, name:'b.mp3', original:'b.flac' },
      { ...song, name:'c.mp3', original:'missing.flac' }, { ...song, name:'d.mp3', licenseurl:'' },
      { ...song, name:'preview.mp3' }, { ...song, name:'short.mp3', length:'0:29.9' },
      { ...song, name:'e.mp3', is_preview:true }, { ...song, name:'f.mp3', rights:'All rights reserved' },
      { ...song, name:'g.mp3', artist:'' }, { ...song, name:'h.mp3', length:null },
      { ...song, name:'i.mp3', license:'CC0' }, { ...song, name:'j.mp3', downloadable:false },
      song,
    ]),
  });
  const rows = await searchNetlabels('волна');
  assert.deepEqual(rows.map(x => [x.filename, x.license]), [['01.mp3', 'CC BY 3.0']]);
});

test('Netlabels разрешает серверы хранения только после перенаправления и проверяет каждый сегмент пути', () => {
  const root = 'https://archive.org/download/album/';
  const cdn = 'https://dn801708.us.archive.org/0/items/album/01.mp3';
  assert.equal(netlabelURL(root + '01.mp3'), true);
  assert.equal(netlabelURL(cdn), false);
  assert.equal(netlabelURL(cdn, true), true);
  assert.equal(netlabelURL(cdn.replace('01.mp3', '01%20%28Live%29.mp3'), true), true);
  for (const url of [null, root, root + 'file.mp3?url=example.com', root + '1.mp3#fragment', root + '../1.mp3',
    root + '%252e%252e/1.mp3', root + 'foo%2F1.mp3', root + '%5C1.mp3', root + 'preview.wav', root + '1.mp3.exe',
    root + '%zz.mp3', cdn.replace('archive.org', 'archive.org.example'), cdn.replace('https:', 'http:'),
    cdn.replace('archive.org', 'archive.org:444'), cdn.replace('/items/', '/else/'), 'https://archive.org/details/1.mp3',
  ]) assert.equal(netlabelURL(url, true), false, String(url));
});
