import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaylist, sharedPlaylist, trackURL, parseTrackList, PLAYLIST_LIMIT, LIST_TEXT_LIMIT } from '../src/playlist-input.js';

const spotifyID = '0123456789abcdefghijAB', spotifyURL = 'https://open.spotify.com/playlist/'+spotifyID;
const song = 'https://open.spotify.com/track/'+spotifyID;
const videoID = 'abcdef-_123', video = 'https://music.youtube.com/watch?v='+videoID;

test('Сообщение «Поделиться» даёт один канонический адрес без подписи, рекламы и пунктуации',()=>{
  for (const raw of [spotifyURL, 'Мой список 🎧\n«'+spotifyURL+'?si=abc».',
    'Слушай (spotify:playlist:'+spotifyID+').', 'Плейлист — open.spotify.com/playlist/'+spotifyID+'!',
    '\u2066'+spotifyURL+'\u2069', '[Слушать]('+spotifyURL+')']) {
    assert.deepEqual(sharedPlaylist(raw), parsePlaylist(spotifyURL), raw);
  }
  const yandex='https://music.yandex.ru/playlists/lk.abC123';
  assert.deepEqual(sharedPlaylist('Вечер — '+yandex+'…'),parsePlaylist(yandex));
  const apple="https://music.apple.com/gb/playlist/dj's-top/pl.abcd";
  assert.deepEqual(sharedPlaylist("Музыка '"+apple+"'."),parsePlaylist(apple));
  assert.equal(parsePlaylist('Слушай: '+spotifyURL),null);
  for (const raw of [null, 123, song, 'Два списка '+spotifyURL+' и '+yandex, 'https://example.net/?redirect='+spotifyURL,
    'Слушай http://open.spotify.com/playlist/'+spotifyID, 'javascript:'+spotifyURL, ' '.repeat(4096)+spotifyURL]) {
    assert.equal(sharedPlaylist(raw),null);
  }
});

test('Spotify распознаёт URI, локальную, старую и встроенную ссылку без параметров отслеживания',()=>{
  for (const raw of [spotifyURL,'spotify:playlist:'+spotifyID,'spotify:user:demo:playlist:'+spotifyID, 'open.spotify.com/intl-ru/playlist/'+spotifyID+'?si=abc',
    'https://open.spotify.com/user/name/playlist/'+spotifyID+'/', 'https://open.spotify.com/embed/playlist/'+spotifyID]) {
    assert.deepEqual(parsePlaylist(raw),{platform:'spotify',id:spotifyID,url:spotifyURL});
  }
  assert.equal(parsePlaylist(song),null);
  assert.equal(trackURL('spotify:track:'+spotifyID),song);
});

test('SoundCloud поддерживает set и ссылку на встроенный виджет с номером плейлиста',()=>{
  const id='a-b/sets/c_d', url='https://soundcloud.com/'+id;
  assert.deepEqual(parsePlaylist('https://m.soundcloud.com/'+id+'/?utm_source=abc'),{platform:'soundcloud',id,url});
  const api='https://api.soundcloud.com/playlists/1234';
  assert.deepEqual(parsePlaylist('https://w.soundcloud.com/player/?url='+encodeURIComponent(api)),{platform:'soundcloud',id:'1234',url:api});
  assert.equal(parsePlaylist('https://soundcloud.com/demo.user/sets/vol.1').id,'demo.user/sets/vol.1');
  assert.equal(parsePlaylist('https://soundcloud.com/a-b/c_d'),null);
  assert.equal(trackURL(url),'');
  assert.equal(trackURL('https://soundcloud.com/you/likes'),'');
  assert.equal(trackURL('https://soundcloud.com/artist/song?si=q'),'https://soundcloud.com/artist/song');
});

test('VK Музыка распознаёт владельца, номер, ключ доступа и старые адреса',()=>{
  const url='https://vk.com/music/playlist/-1251801_56_zXC67';
  for (const raw of [url,'https://vk.com/music/playlist/-1251801_56?access_key=zXC67','https://m.vk.ru/music.playlist-1251801_56_zXC67','vk.com/audio_playlist-1251801_56_zXC67',
    'https://vk.com/audios17?z=audio_playlist-1251801_56_zXC67%2Fmore',
    'https://vk.com/music?z=audio_playlist-1251801_56%2FzXC67',
    'https://vk.com/music/playlist/-1251801_56/zXC67']) {
    assert.deepEqual(parsePlaylist(raw),{platform:'vk',owner:'-1251801',id:'56',accessKey:'zXC67',url});
  }
  assert.deepEqual(parsePlaylist('https://vk.ru/music/playlist/300_42'),{platform:'vk',owner:'300',id:'42',url:'https://vk.com/music/playlist/300_42'});
  assert.equal(trackURL('https://vk.ru/audio-202_143'),'https://vk.com/audio-202_143');
});

test('Apple Music сохраняет регион, кириллический заголовок и ID, поддерживает адрес без названия',()=>{
  const url='https://music.apple.com/ru/playlist/Лето/pl.u-aBC123';
  assert.deepEqual(parsePlaylist(url+'?l=en'),{platform:'apple',id:'pl.u-aBC123',country:'ru',url:new URL(url).href});
  assert.equal(parsePlaylist('https://music.apple.com/gb/playlist/pl.abcd').id,'pl.abcd');
  assert.equal(trackURL('https://music.apple.com/gb/album/sample/123?i=34&l=en'),'https://music.apple.com/gb/album/sample/123?i=34');
  assert.equal(parsePlaylist('https://music.apple.com/gb/album/sample/123?i=34'),null);
});

test('YouTube Music использует list у плейлиста и видео, не подменяет его идентификатором видео',()=>{
  const id='PLxyz_1-2',url='https://music.youtube.com/playlist?list='+id;
  for (const s of [url,video+'&list='+id+'&index=1','https://youtu.be/'+videoID+'?list='+id,'https://www.youtube.com/playlist?list='+id,
    'https://music.youtube.com/browse/VL'+id+'?si=abc']) {
    assert.deepEqual(parsePlaylist(s),{platform:'youtube',id,url});
  }
  assert.equal(parsePlaylist(video),null);
  assert.equal(parsePlaylist(url+'&list=other'),null);
  assert.equal(parsePlaylist('https://music.youtube.com/browse/VL'+id+'?list=other'),null);
  assert.equal(trackURL('https://youtu.be/'+videoID+'?v=abc'),video);
});

test('Яндекс Музыка поддерживает ID нового вида, имена владельцев, номер подборки и старый iframe',()=>{
  const url='https://music.yandex.ru/users/test.name/playlists/18';
  for (const raw of [url, 'https://music.yandex.kz/users/test.name/playlists/18/?utm_source=copy','https://music.yandex.ru/iframe/#playlist/test.name/18']) {
    assert.deepEqual(parsePlaylist(raw),{platform:'yandex',owner:'test.name',id:'18',url});
  }
  for(const id of ['lk.abC123','aa018f0e-d160-4966-9130-2b41eea73ba8']) {
    const link='https://music.yandex.ru/playlists/'+id;
    assert.deepEqual(parsePlaylist(link),{platform:'yandex',id,url:link});
    assert.deepEqual(parsePlaylist('https://music.yandex.ru/iframe/#playlist/'+id),parsePlaylist(link));
  }
  assert.equal(parsePlaylist('https://music.yandex.ru/users/test%2B1%40example.org/playlists/18').owner,'test+1@example.org');
  assert.equal(trackURL('https://music.yandex.by/album/11/track/32?from=abc'),'https://music.yandex.ru/album/11/track/32');
});

test('Короткие ссылки помечены явно. Поддельные хосты, произвольные редиректы и пути не принимаются',()=>{
  for(const [platform,host] of [['soundcloud','on.soundcloud.com'],['vk','vk.cc'],['apple','apple.co'],['spotify','spotify.link']]) {
    const url='https://'+host+'/Abc_123';
    assert.deepEqual(parsePlaylist(url+'?s=1'),{platform,id:'Abc_123',url,short:true});
  }
  for (const raw of [undefined,3,null,'','abc','javascript:alert(1)','file:///folder/1',
    'http://vk.com/music/playlist/123_456','https://evil@vk.com/music/playlist/123_456',
    'https://vk.com.evil.example/music/playlist/123_456','https://vk.com@evil.example/music/playlist/123_456',
    'https://soundcloud.com:8443/user/sets/test','https://soundcloud.com/..%2fother/sets/test',
    'https://soundcloud.com/%2e%2e/user/sets/test','https://youtube.com/redirect?list=PLabc',
    'https://music.yandex.ru/users/a%2Fb/playlists/1','https://music.yandex.ru/playlists/..',
    'https://open.spotify.com/playlist/short','https://vk.com/music?z=https://evil.example/playlist/1_2',
    'https://w.soundcloud.com/player/?url=https://example.com/abc','https://music.apple.com/us/song/123/456%2f',
    'https://youtube.com/watch?v=wrong','https://on.soundcloud.com/a/redirect']) {
    assert.equal(parsePlaylist(raw),null,String(raw));
    assert.equal(trackURL(raw),'',String(raw));
  }
});

test('TXT сохраняет повторы и порядок. M3U извлекает описание, не импортируя локальные пути и ссылки на файлы',()=>{
  const text='1. Альфа — Ветер 3:10\nБета – Песня\nАльфа — Ветер 3:10\nhttps://evil.example/1.mp3';
  const a={title:'Ветер',artist:'Альфа',duration:190};
  assert.deepEqual(parseTrackList(text),{title:'',tracks:[a,{artist:'Бета',title:'Песня'},a]});
  const m3u='#EXTM3U\r\n#PLAYLIST:Дорога\r\n#EXTINF:190,Альфа - Ветер\r\nC:\\Secret\\Somefile.mp3\r\n#EXTINF:-1,Бета - Песня\r\n'+song;
  assert.deepEqual(parseTrackList(m3u),{title:'Дорога',tracks:[a,{artist:'Бета',title:'Песня',url:song}]});
  assert.deepEqual(parseTrackList('Название без артиста'),{title:'',tracks:[{title:'Название без артиста',artist:''}]});
});

test('CSV разбирает экранированные кавычки, перевод строки, BOM и длительность в миллисекундах',()=>{
  const csv='\ufeffTrack URI,Track Name,Album Name,Artist Name(s),Duration (ms)\r\n'+
    'spotify:track:'+spotifyID+',"Пример, ""Ночь""\nв июне",Луна,"Артист 1, Артист 2",93200';
  assert.deepEqual(parseTrackList(csv,'spotify').tracks,[{
    title:'Пример, "Ночь" в июне',artist:'Артист 1, Артист 2',duration:93,url:song,
  }]);
  assert.deepEqual(parseTrackList('sep=;\nАртист;Название;Ссылка;Время\nА;Б;https://evil.test/file.mp3;1:02:03').tracks,
    [{title:'Б',artist:'А',duration:3723}]);
  assert.deepEqual(parseTrackList('Name\tArtist\tTime\nПример\tГруппа\t123').tracks,[{title:'Пример',artist:'Группа',duration:123}]);
  assert.deepEqual(parseTrackList('А,Б\nВ,Г').tracks,[{title:'Б',artist:'А'},{title:'Г',artist:'В'}]);
  assert.deepEqual(parseTrackList('А, Б — Песня\nВ — Песня 2').tracks[0],{title:'Песня',artist:'А, Б'});
  assert.throws(()=>parseTrackList('Artist,Track\nА,"Б'),SyntaxError);
});

test('Экспорт YouTube Takeout работает с общей таблицей и с одними Video ID',()=>{
  const csv='Playlist ID,Playlist Title,Visibility\nPLtest,Тест,Unlisted\n\nVideo ID,Time Added\n'+videoID+',2020-01-03';
  assert.deepEqual(parseTrackList(csv,'youtube'),{title:'Тест',tracks:[{title:'YouTube · '+videoID,artist:'',url:video}]});
  assert.equal(parseTrackList('Video ID,Time Added\n'+videoID+',2020-01-01').tracks[0].url,video);
});

test('JSON получает метаданные Spotify, Apple, SoundCloud, VK, Яндекс Музыки и YouTube без обращения к сети',()=>{
  const track={title:'Ветер',artist:'Группа'};
  const read=(platform,value)=>parseTrackList(JSON.stringify(value),platform);
  const spotify={playlists:[{name:'Дорога',items:[{track:{trackName:'Ветер',artistName:'Группа',trackUri:'spotify:track:'+spotifyID}},{episode:{name:'Подкаст'}}]}]};
  assert.deepEqual(read('spotify',spotify),{title:'Дорога',tracks:[{...track,url:song}]});
  const appleSong='https://music.apple.com/us/song/123';
  const apple={data:[{attributes:{name:'Дорога'},relationships:{tracks:{data:[{attributes:{name:'Ветер',artistName:'Группа',url:appleSong,durationInMillis:88000}}]}}}]};
  assert.deepEqual(read('apple',apple),{title:'Дорога',tracks:[{...track,duration:88,url:appleSong}]});
  const scSong='https://soundcloud.com/band/test';
  assert.deepEqual(read('soundcloud',{tracks:[{title:'Ветер',user:{username:'Группа'},duration:75000,permalink_url:scSong}]}).tracks,[{...track,duration:75,url:scSong}]);
  assert.deepEqual(read('vk',{response:{items:[{...track,id:37,owner_id:-17}]}}).tracks,[{...track,url:'https://vk.com/audio-17_37'}]);
  assert.deepEqual(read('yandex',{result:{playlist:{tracks:[{track:{id:42,title:'Ветер',artists:[{name:'Группа'}]}}]}}}).tracks,
    [{...track,url:'https://music.yandex.ru/track/42'}]);
  assert.deepEqual(read('youtube',{items:[{snippet:{title:'Ветер',videoOwnerChannelTitle:'Группа',resourceId:{videoId:videoID}}}]}).tracks,[{...track,url:video}]);
});

test('Размер и число импортируемых треков ограничены явно',()=>{
  assert.equal(parseTrackList('A - B\n'.repeat(PLAYLIST_LIMIT)).tracks.length,PLAYLIST_LIMIT);
  assert.throws(()=>parseTrackList('A - B\n'.repeat(PLAYLIST_LIMIT+1)),RangeError);
  assert.throws(()=>parseTrackList('Группа — '+'Я'.repeat(5000)),RangeError);
  assert.throws(()=>parseTrackList('Я'.repeat(LIST_TEXT_LIMIT/2+1)),RangeError);
  for(const raw of [null,undefined,'','\n','\u0000','<html>abc</html>','{}','[]']) assert.deepEqual(parseTrackList(raw).tracks,[]);
});

