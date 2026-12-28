import test from 'node:test';
import assert from 'node:assert/strict';
import { appleLink, deezerLink, searchApple, lookupApple } from '../src/search-catalog.js';

test('ссылка Apple Music ведёт на выбранную песню, включая песню внутри альбома', () => {
  const album = appleLink('https://music.apple.com/ru/album/тест/123?i=456&uo=4#test');
  assert.equal(album.id, 'apple:456');
  assert.equal(album.stream, 'https://embed.music.apple.com/ru/album/%D1%82%D0%B5%D1%81%D1%82/123?i=456');
  assert.equal(album.kind, 'embed');
  assert.equal(album.download, false);
  assert.equal(appleLink('https://music.apple.com/gb/song/title/456?l=en').id, album.id);
  assert.equal(appleLink('https://music.apple.com/us/song/456').id, album.id);
  for (const bad of ['https://music.apple.com/us/album/demo/123', 'https://music.apple.com/us/album/demo/123?i=x',
    'https://music.apple.com.invalid/us/song/456', 'https://music.apple.com@bad.test/us/song/456']) assert.equal(appleLink(bad), null);
});

test('Deezer использует только официальный плеер и сохраняет каноническую ссылку', () => {
  const r = deezerLink('https://www.deezer.com/fr/track/123?utm_campaign=x');
  assert.equal(r.stream, 'https://widget.deezer.com/widget/dark/track/123');
  assert.equal(r.page, 'https://www.deezer.com/track/123');
  assert.equal(r.download, false);
  for (const bad of ['https://deezer.com/album/123', 'https://www.deezer.com.invalid/track/123', 'http://deezer.com/track/123', 'тест']) {
    assert.equal(deezerLink(bad), null);
  }
});

// Подменяем только границу браузера. Скрипты из сети не запускаются.
function mockBrowser(t) {
  const listeners = new Set(), frames = new Set();
  globalThis.window = {
    addEventListener(_, cb) { listeners.add(cb); },
    removeEventListener(_, cb) { listeners.delete(cb); },
  };
  globalThis.document = {
    createElement() {
      return { setAttribute(key, value) { this[key] = value; }, contentWindow: {}, remove() { frames.delete(this); } };
    },
    body: { append(frame) { frames.add(frame); } },
  };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  return {
    frames, listeners,
    send(frame, rows, origin = 'null') {
      for (const cb of listeners) cb({ origin, source: frame.contentWindow, data: { catalog: 'apple', rows } });
    },
  };
}

test('По ссылке Apple уточняем только метаданные песни с тем же номером',async t=>{
  const browser=mockBrowser(t);
  const a=appleLink('https://music.apple.com/gb/song/123');
  assert.equal(await lookupApple({...a,id:'apple:789'}),null);
  const pending=lookupApple(a);
  const [f]=browser.frames;
  assert.match(f.srcdoc,/lookup\?country=GB&id=123/);
  browser.send(f,[456,123].map(trackId=>({trackId,kind:'song',trackName:'Название '+trackId,artistName:'Автор',
    trackViewUrl:'https://music.apple.com/gb/song/'+trackId,previewUrl:'https://bad.example/file'})));
  const result=await pending;
  assert.equal(result.title,'Название 123');
  assert.equal(result.download,false);
  assert.equal(result.stream,a.stream);
  assert.equal(browser.frames.size,0);
});

test('каталог изолирует запрос, отсеивает дубли, игнорирует сторонние сообщения и не берёт прямое аудио', async (t) => {
  const browser = mockBrowser(t);
  const pending = searchApple('  тест & " </script> ');
  const [frame] = browser.frames;
  assert.equal(frame.sandbox, 'allow-scripts');
  assert.match(frame.srcdoc, /%26\+%22\+%3C%2Fscript%3E/);
  browser.send({ contentWindow: {} }, []);
  browser.send(frame, [], 'https://example.org');
  const song = (n) => ({
    kind: 'song', trackId: n, trackName: ' Демозапись ', artistName: 'Тест', collectionName: 'Альбом',
    trackViewUrl: 'https://music.apple.com/gb/album/example/100?i=' + n, trackTimeMillis: 135000,
    previewUrl: 'https://example.org/audio', artworkUrl100: 'https://example.org/image',
  });
  browser.send(frame, [null, { ...song(1), kind: 'podcast' }, { ...song(2), trackId: 3 }, song(4), song(4),
    ...Array.from({ length: 20 }, (_, i) => song(i + 5))]);
  const items = await pending;
  assert.equal(items.length, 16);
  assert.equal(items[0].id, 'apple:4');
  assert.equal(items[1].id, 'apple:5');
  assert.equal(items[0].duration, 135);
  assert.equal(items[0].title, 'Демозапись');
  assert.doesNotMatch(JSON.stringify(items), /example\.org/);
  assert.equal(browser.frames.size + browser.listeners.size, 0);
});

test('Apple Music берёт обложку в исходном размере и год релиза, пропускает внешние ссылки', async (t) => {
  const browser = mockBrowser(t), task = searchApple('Тест');
  const small = 'https://is1-ssl.mzstatic.com/image/thumb/60x60bb.jpg';
  const large = 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg';
  const entry = n => ({
    kind: 'song', trackId: n, trackName: 'Трек', artistName: 'Артист',
    trackViewUrl: 'https://music.apple.com/gb/song/' + n, releaseDate: '2003-10-04T00:00:00Z',
    artworkUrl60: small, artworkUrl100: large,
  });
  browser.send([...browser.frames][0], [entry(1), { ...entry(2), artworkUrl100: 'https://mzstatic.com.example.org/art.jpg' }]);
  const [a, b] = await task;
  assert.equal(a.year, 2003);
  assert.equal(a.art, large);
  assert.equal(b.art, small);
  assert.equal(a.platformPlays, undefined);
});

test('отмена и ошибка каталога освобождают iframe и слушатели', async (t) => {
  const browser = mockBrowser(t), controller = new AbortController();
  const pending = searchApple('первый', controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(searchApple('другой', controller.signal), { name: 'AbortError' });
  assert.equal(browser.frames.size + browser.listeners.size, 0);
  const failing = searchApple('второй');
  browser.send([...browser.frames][0], null);
  await assert.rejects(failing, /Apple Music/);
  assert.deepEqual(await searchApple('  '), []);
  assert.equal(browser.frames.size + browser.listeners.size, 0);
});
