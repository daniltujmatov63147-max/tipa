import test from 'node:test';
import assert from 'node:assert/strict';
import { genreSeed } from '../src/genre-selection.js';
import { genres, genreFor } from '../src/genre.js';
import { listeners } from '../src/genre-listeners.js';
import { popularIncompetech } from '../src/genre-incompetech.js';
import { albums } from '../src/openalbums-index.js';
import { incompetechByTitle,validIncompetech } from '../src/search-incompetech.js';

test('Число слушателей сопоставляется с конкретной записью из открытого альбома',()=>{
  for (const [artist,title,count,url] of listeners) {
    assert.ok(albums.some(a=>a.artist===artist && a.songs.some(song=>song[0]===title)),title);
    assert.ok(Number.isSafeInteger(count) && count>0 && url.startsWith('https://www.last.fm/music/'));
  }
  for (const [genre,title,count,url] of popularIncompetech) {
    assert.ok(genreFor(genre) && validIncompetech(incompetechByTitle(title)));
    assert.ok(Number.isSafeInteger(count) && count>0 && url.startsWith('https://www.last.fm/music/'));
  }
});

test('Прямые ссылки остаются на своих местах после сохранения и повторной загрузки',()=>{
  for (const g of genres) {
    const one=genreSeed(g);
    if (!one.length) continue;
    one[0].stream='https://invalid.example/test';
    assert.notEqual(genreSeed(g)[0].stream,one[0].stream);
  }
  const rock=genreSeed(genreFor('рок'));
  assert.ok(rock.some(t=>t.title==='Discipline' && t.artist==='Nine Inch Nails' && t.listeners>=50000));
  assert.equal(genreSeed(genreFor('рэп'))[0].title,'Spacewalkers');
});
