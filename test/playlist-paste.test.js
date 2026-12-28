import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTrackList, PLAYLIST_LIMIT, LIST_TEXT_LIMIT } from '../src/playlist-input.js';
import { parsePastedList as read } from '../src/playlist-paste.js';

const a={title:'Река',artist:'Гости',duration:187};
const b={title:'Вечер',artist:'Восток',duration:251};
const rows=[a,b];

test('Spotify • выделение с шапкой, альбомами, значками и датами',()=>{
  const text='Плейлист: Лето\n2 трека • 7 мин.\nСлушать\n#\nНазвание\nАльбом\nДата добавления\n1\nРека\nE\nГости\nЛето\nВчера\n3:07\n2\nВечер\nВосток\nЗима\n12 июн. 2025 г.\n4:11';
  assert.deepEqual(read(text,'spotify'),{title:'Лето',tracks:rows});
});

test('YouTube Music • артисты, альбом и длительность через маркеры',()=>{
  const text='Река\nГости • Лето • 3:07\nВечер\nВосток\n•\nЗима\n4:11';
  assert.deepEqual(read(text,'youtube').tracks,rows);
});

test('VK и Яндекс • время в начале или конце, повторы песен сохраняются',()=>{
  assert.deepEqual(read('3:07\nРека\nГости\n4:11\nВечер\nВосток','vk').tracks,rows);
  assert.deepEqual(read('Река\nГости\n3:07\nВечер\nВосток\n4:11\nРека\nГости\n3:07','yandex').tracks,[a,b,a]);
});

test('Apple Music • номера, табуляция, время и промежуточные столбцы',()=>{
  assert.deepEqual(read('1\tРека\tГости\tЛето\t3:07\n2\tВечер\tВосток\tЗима\t4:11','apple').tracks,rows);
  assert.deepEqual(read('#\tНазвание\tИсполнитель\tАльбом\tДлительность\n1\tРека\tГости\tЛето\t3:07\n2\tВечер\tВосток\tЗима\t4:11','apple').tracks,rows);
});

test('SoundCloud • сначала артист, затем заголовок',()=>{
  assert.deepEqual(read('1\nГости\nРека\n3:07\n2\nВосток\nВечер\n4:11','soundcloud').tracks,rows);
});

test('Ручной выбор порядка полей работает для строк, столбцов и пар',()=>{
  const short=rows.map(({title,artist})=>({title,artist}));
  assert.deepEqual(read('Река\nГости\nВечер\nВосток','','title-artist').tracks,short);
  assert.deepEqual(read('Гости\nРека\nВосток\nВечер','','artist-title').tracks,short);
  assert.deepEqual(read('Река — Гости 3:07\nВечер — Восток 4:11','','title-artist').tracks,rows);
  assert.deepEqual(read('Гости\tРека\t3:07\nВосток\tВечер\t4:11','','artist-title').tracks,rows);
  assert.deepEqual(read('1\nРека\nГости\n2\nВечер\nВосток').tracks,short);
});

test('Обычные строки, таблицы и экспорты разбираются по старым правилам',()=>{
  for (const text of [
    'Река\nВечер\nТень\nГости',
    'Гости — Река 3:07\nВосток — Вечер\nЗвук — Утро 3:21',
    'Artist,Track,Time\nГости,Река,3:07',
    'Artist;Track;Time\nГости;Река;3:07',
    'Artist\tTrack\tTime\nГости\tРека\t3:07',
    'Гости\tРека\t3:07\nВосток\tВечер\t4:11',
    '#EXTM3U\n#EXTINF:187,Гости — Река\n/папка/файл.mp3',
    JSON.stringify({tracks:rows}),
    'https://youtu.be/abcd1234XYZ\nhttps://cloud.example/foo.mp3',
    'Песня без исполнителя',
  ]) assert.deepEqual(read(text),parseTrackList(text),text);
});

test('Номер песни не подменяет числовое название',()=>{
  assert.deepEqual(read('1\n1984\nГости\n3:07\n2\nВечер\nВосток\n4:11').tracks,[{...a,title:'1984'},b]);
});

test('Случайные адреса не становятся названиями или исполнителями',()=>{
  assert.deepEqual(read('Река\nhttps://private.example/foo.mp3\nГости\n3:07').tracks,[a]);
  assert.equal(read('https://vk.com/music/playlist/15_427_privateKey').tracks.length,0);
  assert.deepEqual(read('Река\nГости\n3:07 https://vk.ru/audio-202_143').tracks,[{...a,url:'https://vk.com/audio-202_143'}]);
});

test('Размер и число импортируемых записей ограничены',()=>{
  assert.throws(()=>read('Река\nГости\n3:07\n'.repeat(PLAYLIST_LIMIT+1)),RangeError);
  assert.throws(()=>read('д'.repeat(LIST_TEXT_LIMIT/2+1)),RangeError);
  assert.throws(()=>read('д'.repeat(4097)+'\n3:07'),RangeError);
});

test('Копирование описания плейлиста и кнопок до и после списка',()=>{
  const text='Плейлист\nЛето\n2 трека • 7 мин.\nСлушать\nРека\nГости\n3:07\nВечер\nВосток • 4:11\nДобавить в очередь\nПохожие плейлисты';
  assert.deepEqual(read(text,'youtube'),{title:'Лето',tracks:rows});
  assert.deepEqual(read('Плейлист: Лето\nСлушать\nРека\nВечер'),{title:'Лето',tracks:[{title:'Река',artist:''},{title:'Вечер',artist:''}]});
});

test('Отдельные строки TXT с длительностью через раз не объединяются',()=>{
  const text='Река 3:07\nВечер\nТень 3:21';
  assert.deepEqual(read(text),parseTrackList(text));
});

test('Таблица без шапки и списки с временем в строке артиста',()=>{
  const short=rows.map(({title,artist})=>({title,artist}));
  assert.deepEqual(read('Река\tГости\nВечер\tВосток','spotify').tracks,short);
  assert.deepEqual(read('Река\nГости 3:07\nВечер\nВосток 4:11','vk').tracks,rows);
  assert.deepEqual(read('2023\n2024'),parseTrackList('2023\n2024'));
});
