import test from 'node:test';
import assert from 'node:assert/strict';
import { artistDownloads } from '../src/artist-downloads.js';
import { fileKey } from '../src/playlist-model.js';
import { sameRecording } from '../src/catalog-tools.js';

const pages=artistDownloads.filter(t=>['kasta.world','www.9rayon.ru'].includes(new URL(t.page).hostname));

test('Официальные страницы с облачными папками не считаются автоматическими файлами',()=>{
  assert.equal(pages.filter(t=>t.album==='Новинки зарубежного рэпа').length,15);
  assert.equal(pages.filter(t=>t.artist==='9 Район').length,70);
  assert.equal(new Set(pages.map(fileKey)).size,pages.length);
  for (const t of pages) {
    assert.ok(t.title && t.album && t.artist);
    assert.match(t.page,/^https:\/\/(?:kasta\.world\/release\/novinki\/|www\.9rayon\.ru\/tvorchestvo\/audio\/[a-z0-9.-]+)$/);
    assert.ok(!t.stream && !t.download);
  }
});

test('Артист, версия и название различают песни, даже если они на одной странице',()=>{
  const pick=(artist,title)=>pages.filter(row=>sameRecording(row,{artist,title}));
  assert.equal(pick('Каста','Созвон')[0].page,'https://kasta.world/release/novinki/');
  assert.equal(pick('Каста, Михаил Сегал','Черная краска').length,1);
  assert.equal(pick('Каста','Созвон (remix)').length,0);
  assert.equal(pick('Другой','Созвон').length,0);
  assert.equal(pick('9 Район','Не забывай')[0].album,'Не забывай');
  assert.equal(pick('9 Район','Не забывай (2010)')[0].album,'Вулкан');
});
