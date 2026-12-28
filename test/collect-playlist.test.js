import test from 'node:test';
import assert from 'node:assert/strict';
import { collectRows } from '../src/collect-playlist.js';
import { readList } from '../src/playlist-reader.js';
import { sharedPlaylist } from '../src/playlist-input.js';

const row=(position,title='Север')=>({position,title,artist:'Дуэт'});
const list=(tracks,total=3)=>({title:'Дорога',tracks,total});
const append=(prev,tracks,total)=>collectRows(prev,list(tracks,total),'spotify');

test('Порядок восстанавливается по номерам, два вхождения одной песни остаются',()=>{
  let state=append(null,[row(2,'Вечер'),row(3)]);
  assert.ok(state.partial);
  state=append(state,[row(1),row(2,'Вечер')]);
  assert.deepEqual(state.tracks.map(t=>t.title),['Север','Вечер','Север']);
  assert.equal(state.partial,false);
  assert.deepEqual(append(state,[row(1),row(2,'Вечер'),row(3)]),state);
  assert.equal(append(state,[row(2,'Подмена')]).partial,true);
});

test('Без индексов перекрывающиеся фрагменты не размножаются, неизвестная полнота отмечается',()=>{
  let state=append(null,[row(null),row(null,'Вечер')],0);
  state=append(state,[row(null,'Вечер'),row(null,'Полдень')],0);
  assert.equal(state.tracks.length,3);
  assert.ok(state.partial);
  assert.deepEqual(append(state,state.tracks,0),state);
});

test('Предел 5000 строк, при превышении список помечается неполным',()=>{
  const state=append(null,Array.from({length:5001},(_,i)=>row(i+1)),5001);
  assert.equal(state.tracks.length,5000);
  assert.ok(state.partial);
});

test('Файл помощника проверяется повторно, ключи и произвольные адреса не сохраняются',async()=>{
  const state=append(null,[{...row(1),stream:'https://example.net',url:'javascript:alert(1)'},row(2)]);
  const text=JSON.stringify({...state,private:'secret'});
  const info=sharedPlaylist('https://vk.com/music/playlist/1234_33_secret');
  const playlist=await readList({text,info});
  assert.equal(playlist.platform,'spotify');
  assert.equal(playlist.tracks.length,2);
  assert.ok(playlist.partial);
  assert.equal(playlist.id,(await readList({text})).id);
  assert.doesNotMatch(JSON.stringify(playlist),/secret|javascript|example.net/);
});

test('Порядок и длительность текста сохраняются при импорте и в UTF-16LE',async()=>{
  const text='Название\nМузыкант\n3:21\nВторой пример\nДуэт\n3:22';
  const file=new File([Buffer.from('\ufeff'+text,'utf16le')],'проверка.txt');
  const list=await readList({file});
  assert.equal(list.tracks[0].duration,201);
  assert.equal(list.tracks[1].artist,'Дуэт');
  assert.equal(list.title,'проверка');
});

