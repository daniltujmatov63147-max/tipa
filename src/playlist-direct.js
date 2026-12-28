// Только метаданные. При пагинации адрес каждого запроса создаём заново,
// чтобы API-ключ или токен не ушёл на произвольную ссылку из чужого ответа.
const MAX = 5000;
const clean = v => typeof v === 'string' ? v.replace(/\s+/g,' ').trim().slice(0,320) : '';
const seconds = ms => Number.isFinite(ms) && ms > 0 ? { duration: Math.round(ms / 1000) } : {};
const aborted = signal => signal.reason || new DOMException('Перенос отменён', 'AbortError');
function check(signal) { if (signal?.aborted) throw aborted(signal); }

async function request(url, init, signal, message) {
  check(signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, 16000);
  signal?.addEventListener('abort',cancel,{once:true});
  try {
    let response, body;
    try {
      response = await fetch(url, { credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer',
        ...init, signal:controller.signal });
      body = await response.json().catch(() => null);
    } catch {
      check(signal);
      throw new Error(controller.signal.aborted ? 'Площадка не ответила вовремя.' : 'Нет связи с площадкой. Проверь подключение.');
    }
    check(signal);
    if (response.status === 429) throw new Error('Слишком много запросов. Повтори попытку позже.');
    if (!response.ok || !body) {
      const error = new Error(message(response.status, body));
      error.status = response.status;
      throw error;
    }
    return body;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

// https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow
const PENDING = 'hollow.spotify.pending.v1';
const SESSION = 'hollow.spotify.session.v1';
const AUTH = 'https://accounts.spotify.com';
const callback = () => location.origin + location.pathname;
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));
function get(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}
function set(key,value) {
  try { sessionStorage.setItem(key,JSON.stringify(value)); }
  catch { throw new Error('Разреши хранение данных вкладки, чтобы войти в Spotify.'); }
}
function forget(key) {
  try { sessionStorage.removeItem(key); } catch { /* Хранилище недоступно. */ }
}

export function hasSpotify(clientId) {
  const s = get(SESSION);
  return !!s?.token && s.until > Date.now() && (!clientId || clientId === s.clientId);
}
let authVersion = 0;
export function disconnectSpotify() {
  authVersion++;
  forget(PENDING);
  forget(SESSION);
}

export async function connectSpotify(clientId) {
  clientId = clean(clientId);
  if (!/^[a-z0-9]{32}$/i.test(clientId)) throw new Error('Проверь публичный Client ID приложения Spotify.');
  const url = new URL(callback());
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1','[::1]'].includes(url.hostname) && url.port)) {
    throw new Error('Для входа нужен HTTPS или адрес 127.0.0.1 с номером порта.');
  }
  disconnectSpotify();
  const version = authVersion;
  const verifier = random(), state = 'hm_' + random();
  const challenge = base64(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  if (version !== authVersion) return;
  const redirect = callback();
  set(PENDING,{clientId,verifier,state,redirect,at:Date.now()});
  const args = new URLSearchParams({ client_id:clientId, response_type:'code', redirect_uri:redirect,
    scope:'playlist-read-private', code_challenge_method:'S256', code_challenge:challenge, state });
  location.assign(AUTH + '/authorize?' + args);
}

export async function finishSpotify() {
  const url = new URL(location.href);
  const args = url.searchParams;
  if (!args.has('code') && !args.has('error')) return false;
  const pending = get(PENDING), state = args.get('state'), code = args.get('code'), error = args.get('error');
  if (!pending && !state?.startsWith('hm_')) return false;
  for (const key of ['code','state','error','error_description']) args.delete(key);
  history.replaceState(history.state,'',url.href);
  forget(PENDING);
  if (!pending || !state || state !== pending.state || pending.redirect !== callback() ||
    !pending.verifier || !pending.at || Date.now() - pending.at > 600000) {
    throw new Error('Сеанс Spotify истёк. Начни вход заново в этой вкладке.');
  }
  if (error || !code) throw new Error('Вход в Spotify отменён.');
  const version = authVersion;
  const data = await request(AUTH + '/api/token',{
    method:'POST',
    body:new URLSearchParams({grant_type:'authorization_code',code,code_verifier:pending.verifier,
      client_id:pending.clientId,redirect_uri:pending.redirect}),
  }, null, () => 'Не удалось войти в Spotify. Проверь Client ID и адрес возврата.');
  if (version !== authVersion) return false;
  const life = Math.min(3600, Number(data.expires_in));
  if (typeof data.access_token !== 'string' || !data.access_token || !(life > 5) ||
    !/^bearer$/i.test(data.token_type)) throw new Error('Spotify не подтвердил вход.');
  // Токен обновления не сохраняем. После истечения доступа потребуется новый вход.
  set(SESSION,{clientId:pending.clientId,token:data.access_token,until:Date.now()+(life-5)*1000});
  return true;
}

async function spotify(id, clientId, signal) {
  if (!/^[A-Za-z0-9]{1,64}$/.test(id)) throw new Error('Нужна полная ссылка на свой плейлист Spotify.');
  if (!hasSpotify(clientId)) throw new Error('Подключи Spotify для переноса своих плейлистов.');
  const {token} = get(SESSION);
  const version = authVersion;
  const api = async path => {
    if (version !== authVersion) throw new Error('Spotify отключён.');
    const data = await request('https://api.spotify.com/v1/' + path,
      {headers:{Authorization:'Bearer ' + token}}, signal, status => {
        if (status === 401) {
          if (version === authVersion) disconnectSpotify();
          return 'Сеанс Spotify истёк. Войди снова.';
        }
        if (status === 403) return 'Spotify не дал доступ. Проверь аккаунт и настройки приложения.';
        return 'Spotify не открыл этот список. Укажи ссылку на собственный плейлист.';
      });
    if (version !== authVersion) throw new Error('Spotify отключён.');
    return data;
  };
  const path = 'playlists/' + id;
  const me = await api('me');
  const list = await api(path + '?fields=name,owner.id');
  if (!me.id || list.owner?.id !== me.id) throw new Error('Из Spotify можно перенести только свои плейлисты.');
  const tracks = [];
  // API возвращает item, а у старых ответов эти же поля находятся в track.
  const songFields = '(id,name,type,is_local,duration_ms,artists(name))';
  const fields = 'next,total,items(is_local,item'+songFields+',track'+songFields+')';
  let offset = 0, partial = false;
  while (offset < MAX) {
    let page;
    try {
      page = await api(path + '/items?' + new URLSearchParams({ fields, limit:Math.min(100,MAX-offset), offset }));
      if (!Array.isArray(page.items)) throw new Error('Spotify не вернул треки.');
    } catch (error) {
      check(signal);
      if (!tracks.length || version !== authVersion || error.status === 403) throw error;
      partial = true;
      break;
    }
    for (const row of page.items) {
      const song = row?.item ?? row?.track, title = clean(song?.name);
      if (row?.is_local || song?.is_local || !title || (song.type && song.type !== 'track') ||
          !/^[a-z0-9]{1,64}$/i.test(song.id || '')) { partial = true; continue; }
      const artist = (Array.isArray(song.artists) ? song.artists : []).map(a => clean(a?.name)).filter(Boolean).join(', ');
      tracks.push({title,artist,url:'https://open.spotify.com/track/' + song.id,...seconds(song.duration_ms)});
    }
    offset += page.items.length;
    if (!page.next) { if (page.total > offset) partial = true; break; }
    if (!page.items.length || offset >= MAX) { partial = true; break; }
  }
  return {title:clean(list.name) || 'Spotify', tracks:tracks.slice(0,MAX), partial:partial || tracks.length > MAX};
}

// https://developers.google.com/youtube/v3/docs/playlistItems/list
async function youtubeByKey(id,key,signal) {
  if (!/^[a-zA-Z0-9_-]{1,180}$/.test(id)) throw new Error('Проверь ссылку на плейлист YouTube Music.');
  const api = (path, params) => request('https://youtube.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams(params),
    { headers:{'X-Goog-Api-Key':key}, referrerPolicy:'strict-origin' },signal,(status,body) => {
      const error = body?.error, why = [error?.errors?.[0]?.reason,...(Array.isArray(error?.details) ? error.details : []).map(d => d?.reason)].join(' ');
      if (/quota|limit/i.test(why)) return 'Достигнут лимит YouTube. Попробуй позже.';
      if (/accessNotConfigured|SERVICE_DISABLED/i.test(why)) return 'В проекте Google не включён YouTube Data API v3.';
      if (/REFERRER|ipReferer/i.test(why)) return 'Ключ Google не разрешён для этого сайта.';
      if (/SERVICE_BLOCKED/i.test(why)) return 'Ключу Google не разрешён YouTube Data API v3.';
      if (/API_KEY_INVALID|keyInvalid/i.test(why) || /API key not valid/i.test(error?.message || '')) return 'Google не принял ключ: он неверный или удалён.';
      if (status === 400 || status === 403) return 'YouTube не дал доступ по этому ключу.';
      return 'YouTube не открыл плейлист. Выбери открытый список или доступный по ссылке.';
    });
  let title = 'YouTube Music';
  try {
    const list = await api('playlists',{id,part:'snippet',fields:'items/snippet/title'});
    title = clean(list.items?.[0]?.snippet?.title) || title;
  } catch (error) {
    // У некоторых списков доступны треки, но отсутствует карточка плейлиста.
    check(signal);
    if (error.status !== 404 && !(error.status >= 500)) throw error;
  }
  const tracks = [], seen = new Set();
  let pageToken = '', partial = false, offset = 0;
  do {
    let page;
    try {
      page = await api('playlistItems',{playlistId:id, part:'snippet,status',maxResults:50,
        fields:'nextPageToken,pageInfo/totalResults,items(status/privacyStatus,snippet(title,videoOwnerChannelTitle,resourceId/videoId))',
        ...(pageToken && {pageToken})});
      if (!Array.isArray(page.items)) throw new Error('YouTube не вернул список треков.');
    } catch (error) {
      check(signal);
      if (!tracks.length) throw error;
      partial = true;
      break;
    }
    for (const row of page.items) {
      const s = row?.snippet, vid = s?.resourceId?.videoId;
      const title = clean(s?.title), artist = clean(s?.videoOwnerChannelTitle).replace(/\s+-\s+Topic$/i,'');
      if (!title || row.status?.privacyStatus === 'private' || !/^[A-Za-z0-9_-]{11}$/.test(vid || '') ||
          /^(deleted video|private video|удал[её]нное видео|видео с ограниченным доступом)$/i.test(title)) {
        partial = true; continue;
      }
      tracks.push({title,artist,url:'https://music.youtube.com/watch?v='+vid});
    }
    offset += page.items.length;
    pageToken = page.nextPageToken;
    if (!pageToken && page.pageInfo?.totalResults > offset) partial = true;
    if (pageToken && (typeof pageToken !== 'string' || pageToken.length > 1024 ||
        seen.has(pageToken) || !page.items.length || offset >= MAX || seen.size >= 99)) { partial = true; break; }
    seen.add(pageToken);
  } while (pageToken);
  return {title,tracks:tracks.slice(0,MAX),partial:partial || tracks.length > MAX};
}

// Без ключа: номера видео знает встроенный плеер YouTube, названия отдаёт oEmbed. Плеер открыт с адреса YouTube,
// ничего не играет и отдаёт не больше 200 видео.
// https://developers.google.com/youtube/player_parameters#listType
const YT = 'https://www.youtube.com', YT_MAX = 200;
function youtubeIds(id,signal) {
  return new Promise((resolve,reject) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:-999px;top:0;width:400px;height:300px;visibility:hidden';
    // Без адреса сайта YouTube встроенный плеер не открывает.
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const done = (error,ids) => {
      clearInterval(ask);
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      window.removeEventListener('message',receive);
      frame.remove();
      if (error) reject(error); else resolve(ids);
    };
    const cancel = () => done(aborted(signal));
    const receive = event => {
      if (event.source !== frame.contentWindow || event.origin !== YT) return;
      let data = event.data;
      try { if (typeof data === 'string') data = JSON.parse(data); } catch { return; }
      const ids = data?.info?.playlist;
      if (Array.isArray(ids) && ids.length) done(null,[...new Set(ids.filter(v => /^[A-Za-z0-9_-]{11}$/.test(v)))].slice(0,MAX));
    };
    const ask = setInterval(() => frame.contentWindow?.postMessage('{"event":"listening","id":1,"channel":"widget"}',YT),400);
    const timer = setTimeout(() => done(new Error('YouTube не отдал список. Проверь, что плейлист открыт всем или доступен по ссылке.')),16000);
    window.addEventListener('message',receive);
    signal?.addEventListener('abort',cancel,{once:true});
    frame.src = YT + '/embed/videoseries?' + new URLSearchParams({list:id,enablejsapi:1,autoplay:0,origin:location.origin});
    document.body.append(frame);
  });
}

async function youtubeOpen(id,signal) {
  if (/^(?:LL|LM|WL)$/.test(id)) throw new Error('Этот список YouTube видишь только ты. Добавь песни в обычный плейлист с доступом по ссылке.');
  const about = url => request(YT + '/oembed?' + new URLSearchParams({format:'json',url}),{},signal,() => 'YouTube не отдал название.');
  const ids = await youtubeIds(id,signal);
  const rows = new Array(ids.length);
  let next = 0;
  await Promise.all(Array.from({length:8},async () => {
    while (next < ids.length) {
      const i = next++;
      const data = await about(YT + '/watch?v=' + ids[i]).catch(() => null);
      check(signal);
      const title = clean(data?.title);
      if (title) rows[i] = {title,artist:clean(data.author_name).replace(/\s+-\s+Topic$/i,''),url:'https://music.youtube.com/watch?v='+ids[i]};
    }
  }));
  const tracks = rows.filter(Boolean);
  if (!tracks.length) throw new Error('YouTube не отдал названия песен. Повтори чуть позже.');
  const list = await about(YT + '/playlist?list=' + id).catch(() => null);
  check(signal);
  return {title:clean(list?.title) || 'YouTube Music',tracks,partial:tracks.length < ids.length || ids.length >= YT_MAX};
}

async function youtube(id,key,signal) {
  if (!/^[a-zA-Z0-9_-]{1,180}$/.test(id)) throw new Error('Проверь ссылку на плейлист YouTube Music.');
  if (!key) return youtubeOpen(id,signal);
  let problem;
  try { return await youtubeByKey(id,key,signal); }
  catch (e) { check(signal); problem = e.message; }
  try { return {...await youtubeOpen(id,signal),note:problem + ' Список прочитан без ключа.'}; }
  catch (e) { check(signal); throw new Error(problem + ' ' + e.message); }
}

// https://developers.soundcloud.com/docs/api/html5-widget
// Виджет открыт с адреса SoundCloud, поэтому не видит ни сессию Spotify, ни базу Hollow, а их скрипт к нам не грузится:
// список спрашиваем сами сообщением. Без allow-same-origin виджет не запускается. Команд воспроизведения нет.
const SC_WIDGET = 'https://w.soundcloud.com';
function soundcloud(url, signal) {
  const valid = /^https:\/\/(?:soundcloud\.com\/[\w.-]+\/sets\/[\w.-]+|api\.soundcloud\.com\/playlists\/\d+)\/?$/;
  if (!valid.test(url)) throw new Error('Вставь полную ссылку на открытый сет SoundCloud.');
  return new Promise((resolve,reject) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;left:-999px;top:0;width:400px;height:300px;visibility:hidden';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');
    // Сначала виджет знает только пять песен, остальные догружает сам. Спрашиваем, пока названия прибавляются.
    let named = 0, stale = 0, again, best = null;
    const ask = () => frame.contentWindow.postMessage('{"method":"getSounds"}',SC_WIDGET);
    const fail = () => best ? finish(null,best) : finish(new Error('SoundCloud не открыл сет. Проверь ссылку или вставь список треков.'));
    const cancel = () => finish(aborted(signal));
    const receive = event => {
      if (event.source !== frame.contentWindow || event.origin !== SC_WIDGET) return;
      let data = event.data;
      try { if (typeof data === 'string') data = JSON.parse(data); } catch { return; }
      if (data?.method === 'ready') return ask();
      if (data?.method === 'error') return fail();
      if (data?.method !== 'getSounds') return;
      const rows = data.value;
      if (!Array.isArray(rows) || !rows.length) return fail();
      const tracks = [];
      for (const row of rows.slice(0,MAX)) {
        const title = clean(row?.title);
        if (!title) continue;
        const artist = clean(row.publisher_metadata?.artist) || clean(row.user?.username);
        const link = /^https:\/\/soundcloud\.com\/[\w.-]+\/[\w.-]+\/?$/.test(row.permalink_url) ? row.permalink_url : '';
        tracks.push({title,artist,...(link && {url:link}),...seconds(row.duration)});
      }
      if (!tracks.length) return fail();
      const slug = url.replace(/\/$/,'').split('/').pop().replace(/[-_]+/g,' ');
      best = {title:'SoundCloud · ' + slug,tracks,partial:tracks.length !== rows.length};
      stale = tracks.length > named ? 0 : stale + 1;
      if (tracks.length > named) { clearTimeout(timer); timer = setTimeout(fail,16000); }
      named = tracks.length;
      if (!best.partial || stale > 7) return finish(null,best);
      clearTimeout(again);
      again = setTimeout(ask,700);
    };
    const finish = (error,data) => {
      clearTimeout(timer);
      clearTimeout(again);
      signal?.removeEventListener('abort',cancel);
      window.removeEventListener('message',receive);
      frame.remove();
      if (error) reject(error); else resolve(data);
    };
    let timer = setTimeout(fail,16000);
    window.addEventListener('message',receive);
    signal?.addEventListener('abort',cancel,{once:true});
    frame.src = SC_WIDGET + '/player/?auto_play=false&url=' + encodeURIComponent(url);
    document.body.append(frame);
  });
}

export async function readDirect(info, options = {}, signal) {
  check(signal);
  if (info?.short) throw new Error('Открой короткую ссылку и скопируй полный адрес плейлиста.');
  switch (info?.platform) {
    case 'youtube': return youtube(info.id, clean(options.youtubeKey),signal);
    case 'spotify': return spotify(info.id, clean(options.spotifyId),signal);
    case 'soundcloud': return soundcloud(info.url,signal);
    default: throw new Error('Для этой ссылки подключи сервер переноса или вставь список треков.');
  }
}
