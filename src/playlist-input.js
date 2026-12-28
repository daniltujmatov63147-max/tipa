// Здесь нет сетевых запросов. Из ссылки берём только идентификаторы,
// необходимые для открытия плейлиста или страницы отдельной записи.
export const PLAYLIST_LIMIT = 5000;
export const LIST_TEXT_LIMIT = 5 * 1024 * 1024;

const shortLinks = new Map([
  ['spotify.link', 'spotify'], ['spotify.app.link', 'spotify'], ['spoti.fi', 'spotify'],
  ['on.soundcloud.com', 'soundcloud'], ['soundcloud.app.goo.gl', 'soundcloud'],
  ['vk.cc', 'vk'], ['apple.co', 'apple'],
]);
const ytHosts = ['music.youtube.com','youtube.com','www.youtube.com','m.youtube.com','youtu.be'];
const vkHosts = ['vk.com','www.vk.com','m.vk.com','vk.ru','www.vk.ru','m.vk.ru'];
const appleHosts = ['music.apple.com','geo.music.apple.com','embed.music.apple.com','itunes.apple.com'];
const scHosts = ['soundcloud.com','www.soundcloud.com','m.soundcloud.com'];
const scReserved = new Set(['you','discover','stream','settings','upload','search','charts','stations','connect','oauth2','terms-of-use']);
const yandexHost = /^music\.yandex\.(ru|by|kz|uz|com|com\.tr)$/;
const spotifyId = '[a-zA-Z0-9]{22}';
const spotifyPath = '(?:intl-[a-z]{2}(?:-[a-z]{2})?/)?(?:embed/)?';
const spotifyList = new RegExp('^/' + spotifyPath + '(?:user/[^/]+/)?playlist/(' + spotifyId + ')$','i');
const spotifySong = new RegExp('^/' + spotifyPath + 'track/(' + spotifyId + ')$','i');
const ytVideo = /^[a-zA-Z0-9_-]{11}$/;

function readURL(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  let input = value.trim();
  if (!input || /[\s\\\u0000-\u001f\u007f]/.test(input)) return null;
  input = input.replace(/^spotify:user:[\w.-]+:playlist:/,'spotify:playlist:');
  if (/^spotify:(playlist|track):[a-zA-Z0-9]+$/.test(input)) input = 'https://open.spotify.com/' + input.slice(8).replace(':','/');
  if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(input)) input = 'https://' + input;
  if (!/^https:\/\/[a-z0-9.-]+(?::443)?\//i.test(input)) return null;
  const path = input.split(/[?#]/,1)[0];
  if (/%(?:2f|5c|25|00)|\/(?:\.|%2e){1,2}(?:\/|$)|%(?![0-9a-f]{2})/i.test(path)) return null;
  try {
    const u = new URL(input);
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
    return { u, host:u.hostname, path:u.pathname.replace(/\/$/, '') };
  } catch { return null; }
}

const list = (platform, id, url, extra) => ({ platform,id,url,...extra });

function vkList(path, u) {
  const page = /^\/(?:music|audio(?:-?\d+)?|audios-?\d+)$/.test(path);
  const key = page ? u.searchParams.get('z') || u.searchParams.get('playlist') || '' : path.slice(1);
  const m = key.match(/^(?:music\/playlist\/|music\.playlist|audio_playlist|playlist\/)?(-?[1-9]\d{0,14})_(\d{1,15})(?:_([\w-]{1,128}))?(?:\/([\w-]{0,128}))?$/);
  if (!m || (!page && !/^(?:music|playlist|audio_playlist)/.test(key))) return null;
  const [,owner,id] = m;
  // В старых ссылках VK ключ может идти через «/» внутри параметра z.
  // Нельзя ошибочно принять такой плейлист за общедоступный.
  const accessKey = m[3] || u.searchParams.get('access_key') || m[4];
  if (accessKey && !/^[\w-]{1,128}$/.test(accessKey)) return null;
  return list('vk',id,'https://vk.com/music/playlist/'+owner+'_'+id+(accessKey?'_'+accessKey:''),
    {owner,...(accessKey && {accessKey})});
}

export function parsePlaylist(value) {
  const parts = readURL(value);
  if (!parts) return null;
  const {u, host, path} = parts;
  let m;
  if (shortLinks.has(host) && /^\/[a-zA-Z0-9_-]{3,160}$/.test(path)) {
    return list(shortLinks.get(host),path.slice(1),u.origin+path,{short:true});
  }
  if (host === 'open.spotify.com' && (m = path.match(spotifyList))) {
    return list('spotify',m[1],'https://open.spotify.com/playlist/'+m[1]);
  }
  if (ytHosts.includes(host)) {
    if (host === 'music.youtube.com' && (m = path.match(/^\/browse\/VL([a-zA-Z0-9_-]{2,180})$/)) && !u.searchParams.has('list'))
      return list('youtube',m[1],'https://music.youtube.com/playlist?list='+m[1]);
    const id = u.searchParams.get('list') || '';
    const ok = host === 'youtu.be' ? ytVideo.test(path.slice(1)) :
      /^\/(?:playlist|watch|embed\/videoseries|(?:shorts|embed|live)\/[a-zA-Z0-9_-]{11})$/.test(path);
    if (ok && /^[a-zA-Z0-9_-]{2,180}$/.test(id) && u.searchParams.getAll('list').length === 1)
      return list('youtube',id,'https://music.youtube.com/playlist?list='+id);
  }
  if (appleHosts.includes(host) &&
    (m = path.match(/^\/([a-z]{2})\/playlist\/(?:([^/]+)\/)?(pl\.[a-zA-Z0-9_-]{3,128})$/i))) {
    const country = m[1].toLowerCase();
    return list('apple',m[3],'https://music.apple.com/'+country+'/playlist/'+(m[2]?m[2]+'/':'')+m[3],{country});
  }
  if (scHosts.includes(host) && (m = path.match(/^\/([\w.-]{1,100})\/sets\/[\w.-]{1,255}$/)) && !scReserved.has(m[1])) {
    return list('soundcloud',path.slice(1),'https://soundcloud.com'+path);
  }
  if (host === 'api.soundcloud.com' && /^\/playlists\/[1-9]\d{0,18}$/.test(path)) {
    return list('soundcloud',path.split('/').pop(),u.origin+path);
  }
  if (host === 'w.soundcloud.com' && path === '/player') {
    const target = u.searchParams.get('url') || '';
    if (/^https:\/\/(?:api\.soundcloud\.com\/playlists\/|soundcloud\.com\/)/.test(target)) return parsePlaylist(target);
  }
  if (vkHosts.includes(host)) return vkList(path,u);
  if (yandexHost.test(host)) {
    let key = path;
    if (path === '/iframe' && (m = u.hash.match(/^#playlist\/([^/]+)(?:\/(\d+))?$/))) {
      key = m[2] ? '/users/'+m[1]+'/playlists/'+m[2] : '/playlists/'+m[1];
    }
    key = key.replace(/%40/g,'@').replace(/%2b/gi,'+');
    if ((m = key.match(/^\/users\/([\w@+.-]{1,128})\/playlists\/(\d{1,16})$/)) && !['.','..'].includes(m[1])) {
      return list('yandex',m[2],'https://music.yandex.ru'+key,{owner:m[1]});
    }
    if ((m = key.match(/^\/playlists?\/([\w~-][\w.~-]{2,159})$/))) {
      return list('yandex',m[1],'https://music.yandex.ru/playlists/'+m[1]);
    }
  }
  return null;
}

// Приложения добавляют к ссылке подпись, кавычки и переносы строк.
// Только для поля «Поделиться». Сервер по-прежнему принимает один точный адрес.
export function sharedPlaylist(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  const text = value.replace(/[\u200b\u200e\u200f\u2066-\u2069]/g, ' ');
  const links = text.matchAll(/(?:^|[\s(\[{<"'«“„‘])((?:https?:\/\/|spotify:(?:user:|playlist:)|[a-z0-9.-]+\.[a-z]{2,}\/)[^\s<>"«»“”]+)/gi);
  let link;
  for (const match of links) {
    if (link) return null;
    link = match[1].replace(/[)\]}.,!?:;…'’]+$/u,'');
  }
  return link ? parsePlaylist(link) : null;
}

// Даже в экспорте могут находиться ссылки на ресурсы, не связанные с музыкой.
// Сохраняем только страницы прослушивания. Убираем рекламные и служебные параметры.
export function trackURL(value) {
  const parts = readURL(value);
  if (!parts) return '';
  const {u,host,path} = parts;
  let m;
  if (host === 'open.spotify.com' && (m=path.match(spotifySong))) return 'https://open.spotify.com/track/'+m[1];
  if (ytHosts.includes(host)) {
    const id = host === 'youtu.be' ? path.slice(1) : path === '/watch' ? u.searchParams.get('v') :
      path.match(/^\/(?:shorts|embed|live)\/([\w-]+)$/)?.[1];
    if (id && ytVideo.test(id)) return 'https://music.youtube.com/watch?v='+id;
  }
  if (scHosts.includes(host) && (m=path.match(/^\/([\w-]{1,100})\/([\w-]{1,255})$/)) &&
    !scReserved.has(m[1]) && !['sets','likes','tracks','popular-tracks','reposts','followers','following'].includes(m[2]))
    return 'https://soundcloud.com'+path;
  if (host === 'api.soundcloud.com' && /^\/tracks\/[1-9]\d{0,18}$/.test(path)) return u.origin+path;
  if (vkHosts.includes(host) && /^\/audio-?[1-9]\d{0,14}_\d{1,15}(?:_[\w-]{1,128})?$/.test(path))
    return 'https://vk.com'+path;
  if (yandexHost.test(host) && /^\/(?:album\/\d{1,16}\/)?track\/\d{1,16}$/.test(path))
    return 'https://music.yandex.ru'+path;
  if (appleHosts.includes(host) && (m=path.match(/^\/[a-z]{2}\/(album|song)\/(?:[^/]+\/)?[1-9]\d{0,14}$/i))) {
    const song = u.searchParams.get('i');
    if (m[1] === 'song') return 'https://music.apple.com'+path;
    if (/^[1-9]\d{0,14}$/.test(song)) return 'https://music.apple.com'+path+'?i='+song;
  }
  return '';
}

// Импортируется только список и ссылки на треки. Содержимое локальных путей
// и произвольных URL из M3U приложение не читает.
const clean = v => typeof v === 'string' ? v.replace(/[\u0000-\u001f\s]+/g,' ').trim().slice(0,320) : '';
const key = s => clean(s).toLowerCase().replace(/[^\p{L}\d]/gu,'');
const asArtist = a => Array.isArray(a) ? a.map(x => clean(x?.name || x)).filter(Boolean).join(', ') : clean(a?.name || a);

function seconds(value, milliseconds = false) {
  if (typeof value !== 'number' && typeof value !== 'string') return 0;
  let n;
  const s = String(value).trim();
  if (/^\d+(?:[.,]\d+)?$/.test(s)) n = Number(s.replace(',', '.')) / (milliseconds ? 1000 : 1);
  else if (/^\d{1,3}(?::[0-5]\d){1,2}$/.test(s)) n = s.split(':').reduce((a,v) => a*60 + Number(v),0);
  return n > 0 && n <= 86400 ? Math.round(n) : 0;
}

const videoLink = id => typeof id === 'string' && ytVideo.test(id.trim()) ? 'https://music.youtube.com/watch?v='+id.trim() : '';

function addTrack(result, name, by, link, duration) {
  const url = trackURL(link), artist = clean(by);
  let title = clean(name);
  if (!title && url) {
    const u = new URL(url);
    const id = u.searchParams.get('v') || u.searchParams.get('i') || u.pathname.split('/').pop();
    title = (u.hostname === 'music.youtube.com' ? 'YouTube' : u.hostname) + ' · ' + id;
  }
  if (!title) return;
  if (result.tracks.length >= PLAYLIST_LIMIT) throw new RangeError('В списке больше 5000 треков. Раздели его на несколько частей.');
  result.tracks.push({title,artist,...(url && {url}),...(duration && {duration})});
}

function addLine(result,raw,link='',duration=0) {
  if (raw.length > 4096) throw new RangeError('Строка длиннее 4096 символов. Помести каждый трек на отдельную строку.');
  let s = raw.trim().replace(/^\d{1,5}[.)]\s+/, '');
  const onlyLink = trackURL(s);
  if (onlyLink) return addTrack(result,'','',onlyLink,duration);
  // Незнакомый адрес сам по себе не становится названием или поисковым запросом.
  if (!s || /^(?:(?:[a-z][\w+.-]*:(?!\s)|www\.)|\/|\\)/i.test(s)) return;
  const tail = s.match(/\s+(https:\/\/[^\s]+|spotify:track:\w+)$/i);
  if (tail) { link = tail[1]; s = s.slice(0,tail.index).trim(); }
  const time = s.match(/\s+[\[(]?(\d{1,3}(?::[0-5]\d){1,2})[\])]?$/);
  if (time) { duration ||= seconds(time[1]); s = s.slice(0,time.index).trim(); }
  const split = s.match(/\s+[-–—|]\s+|[–—]|\t+|\s*;\s*/);
  if (split) addTrack(result,s.slice(split.index+split[0].length),s.slice(0,split.index),link,duration);
  else addTrack(result,s,'',link,duration);
}

function importText(text, result) {
  const m3u = /^#(?:EXTM3U|EXTINF:|PLAYLIST:)/mi.test(text);
  let previous;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#PLAYLIST:/i.test(line)) result.title = clean(line.slice(10));
    else if (/^#EXTINF:/i.test(line)) {
      const comma = line.indexOf(',');
      if (comma < 0) continue;
      const before = result.tracks.length;
      addLine(result,line.slice(comma+1),'',seconds(line.slice(8,comma).split(' ')[0]));
      previous = result.tracks[before];
    } else if (line.startsWith('#')) continue;
    else if (m3u) {
      const url = trackURL(line);
      if (previous && url) previous.url = url;
      else if (!previous && url) addTrack(result,'','',url);
      else if (!previous && !/^[a-z][\w+.-]*:/i.test(line)) {
        const file = line.split(/[\\/]/).pop();
        if (/\.(mp3|ogg|flac|wav|m4a|aac|opus)$/i.test(file)) addLine(result,file.replace(/\.\w+$/,'').replace(/_/g,' '));
      }
      previous = null;
    } else addLine(result,line);
  }
}

// Поддерживается CSV с кавычками, переносами внутри значения и экранированием "".
function* csvRows(text, delimiter) {
  let row=[], field='', quoted=false;
  for (let i=0; i<=text.length; i++) {
    const c = i===text.length ? '\n' : text[i];
    if (quoted) {
      if (c!=='"') field+=c;
      else if (text[i+1]==='"') { field+='"'; i++; }
      else quoted=false;
    } else if (c==='"' && !field.trim()) { quoted=true; field=''; }
    else if (c===delimiter || c==='\n') {
      if (row.length >= 512) throw new RangeError('Слишком много столбцов в таблице.');
      row.push(field.trim());
      field='';
      if (c==='\n') { if (row.some(Boolean)) yield row; row=[]; }
    } else field+=c;
  }
  if (quoted) throw new SyntaxError('В файле CSV есть незакрытая кавычка.');
}

const headers = {
  title:['trackname','tracktitle','songtitle','songname','title','name','track','song','videotitle','названиетрека','названиепесни','название','имя','трек','песня','названиевидео'],
  artist:['artistnames','artistname','trackartist','trackartists','artist','artists','albumartist','author','uploader','channelname','исполнитель','исполнители','имяисполнителя','артист','автор','группа'],
  link:['trackuri','spotifytrackuri','uri','trackurl','spotifyurl','permalinkurl','url','link','ссылканатрек','ссылка'],
  video:['videoid','идентификаторвидео','idвидео'],
  milliseconds:['durationms','durationinmillis','tracktimemillis','длительностьмс'],
  duration:['duration','durationseconds','durationsec','length','time','время','длительность','продолжительность'],
  playlist:['playlistname','playlisttitle','названиеплейлиста','плейлист'],
  playlistId:['playlistid','идентификаторплейлиста'],
};
function columns(row) {
  const keys = row.map(key), map={};
  for (const [k,aliases] of Object.entries(headers)) {
    const alias = aliases.find(value => keys.includes(value));
    if (alias) map[k] = keys.indexOf(alias);
  }
  return map;
}

function importCSV(text,result) {
  const first = text.split('\n',1)[0];
  const delimiter = ['\t',';',','].find(d => first.includes(d) && (
    first.includes('"') ? (csvRows(text,d).next().value || []).length>1 : true));
  if (!delimiter) return false;
  const rows = csvRows(text,delimiter);
  const header = rows.next().value || [];
  let map = columns(header);
  if (map.video == null && map.playlistId == null && (map.title == null || Object.keys(map).length<2)) {
    // Без заголовка разделяем дорожки в TSV или в CSV с кавычками. Обычная
    // запятая в названии песни или списке артистов остаётся частью текста.
    if (!first.startsWith('"') && delimiter === ',' &&
      (!text.includes('\n') || header.length!==2 || /\s[-—–]\s/.test(first))) return false;
    if (header.length < 2) return false;
    for (const row of csvRows(text,delimiter)) {
      if (row.length < 2) addLine(result,row[0]);
      else addTrack(result,row[1],row[0],row[2],seconds(row[2]) || seconds(row[3]));
    }
    return true;
  }
  let awaitingVideo = false;
  for (const row of rows) {
    // Старые выгрузки YouTube Takeout содержат две таблицы подряд.
    if (map.playlistId != null && map.video == null && map.artist == null) {
      if (!awaitingVideo) {
        result.title ||= clean(row[map.playlist] || row[map.title]);
        awaitingVideo=true;
      } else {
        const candidate = columns(row);
        if (candidate.video != null) map = candidate;
      }
      continue;
    }
    result.title ||= clean(row[map.playlist]);
    const link = videoLink(row[map.video]) || row[map.link];
    addTrack(result,row[map.title],row[map.artist],link,seconds(row[map.milliseconds],true) || seconds(row[map.duration]));
  }
  return true;
}

function importJSON(data,result,platform) {
  const root = data?.result?.playlist || data?.response || data?.playlist || data;
  if (!root || typeof root !== 'object') return;
  const sets = Array.isArray(root.playlists) ? root.playlists :
    Array.isArray(root.data) && root.data[0]?.relationships?.tracks ? root.data : [root];
  for (const set of sets) {
    if (!set) continue;
    if (sets.length === 1) result.title = clean(set.attributes?.name || set.title || set.name || set.playlistName);
    const tracks = Array.isArray(set) ? set : set.relationships?.tracks?.data || set.tracks?.items ||
      set.tracks || set.items || set.playlistItems || set.entries || set.data;
    if (!Array.isArray(tracks)) continue;
    for (const item of tracks) {
      if (typeof item === 'string') { addLine(result,item); continue; }
      if (!item || item.episode || item.type === 'episode' || item.track === null) continue;
      const t = item.track || item.item || item;
      if (typeof t === 'string') {
        if (item.artist || item.artists) addTrack(result,t,asArtist(item.artist || item.artists),item.url,seconds(item.duration));
        else addLine(result,t);
        continue;
      }
      const a = t.attributes || t.snippet || t;
      const title = a.trackName || a.title || a.name || a.songName;
      const artist = asArtist(a.artistName || a.artist || a.artists || a.publisher_metadata?.artist ||
        a.user?.username || a.videoOwnerChannelTitle || a.author);
      const video = a.resourceId?.videoId || t.contentDetails?.videoId || a.videoId;
      let url = videoLink(video) || t.external_urls?.spotify || a.permalink_url || a.url ||
        a.trackViewUrl || a.trackUrl || a.link || a.trackUri || a.trackURI || a.uri;
      if (!url && platform==='vk' && a.owner_id && a.id) url='https://vk.com/audio'+a.owner_id+'_'+a.id;
      if (!url && platform==='yandex' && a.id) url='https://music.yandex.ru/track/'+a.id;
      if (!url && platform==='spotify' && a.id) url='spotify:track:'+a.id;
      const duration = seconds(a.duration_ms ?? a.durationMs ?? a.durationInMillis ?? a.trackTimeMillis,true) ||
        seconds(a.duration,platform==='soundcloud' || !!a.permalink_url);
      addTrack(result,title,artist,url,duration);
    }
  }
}

export function parseTrackList(text,platform='') {
  const result = {title:'',tracks:[]};
  if (typeof text !== 'string') return result;
  if (text.length > LIST_TEXT_LIMIT || new TextEncoder().encode(text).length > LIST_TEXT_LIMIT)
    throw new RangeError('Список больше 5 МиБ. Раздели его на несколько файлов.');
  const input = text.trim().replace(/\r\n?/g,'\n').replace(/^sep=[;,\t]\n/i,'').trim();
  if (!input || input.includes('\u0000') || /^<(?:!doctype |html[ >]|[?]xml)/i.test(input)) return result;
  if (input.startsWith('{') || input.startsWith('[')) {
    let data;
    try { data = JSON.parse(input); }
    catch {
      if (/^(?:\{\s*"|\[\s*[{"])/.test(input)) throw new SyntaxError('Не удалось прочитать список JSON.');
    }
    if (data) { importJSON(data,result,platform); return result; }
  }
  if (input.startsWith('#') || !importCSV(input,result)) importText(input,result);
  return result;
}


