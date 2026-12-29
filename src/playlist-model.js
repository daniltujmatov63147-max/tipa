import { norm, mainArtist } from './text.js';
import { sameRecording, translit, plainTitle } from './catalog-tools.js';
import { trackURL, PLAYLIST_LIMIT } from './playlist-input.js';
import { appleLink } from './search-catalog.js';

export const services = {
  spotify:'Spotify', soundcloud:'SoundCloud', vk:'VK Музыка',
  apple:'Apple Music', youtube:'YouTube Music', yandex:'Яндекс Музыка',
};
export const serviceName = key => Object.hasOwn(services,key) ? services[key] : 'Список треков';
const field = v => typeof v === 'string' ? v.replace(/[\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,320) : '';
export const queryFor = t => [t.artist,t.title].filter(Boolean).join(' ').slice(0,160);
export function cleanTrack(row) {
  const title = field(row?.title), artist = field(row?.artist);
  if (!title) return null;
  const url = row.url ? trackURL(row.url) : '';
  const duration = Number.isFinite(row.duration) && row.duration > 0 && row.duration < 86400 ? row.duration : 0;
  return {title,artist,...(url && {url}),...(duration && {duration})};
}

// У каждой позиции есть свой ключ, поэтому два одинаковых трека на разных
// местах остаются двумя позициями. Повторный перенос не создаёт лишних копий.
export function makeList(raw, platform, id, fallback = '') {
  if (!raw || !Array.isArray(raw.tracks)) throw Error('Нет списка треков в ответе.');
  if (raw.tracks.length > PLAYLIST_LIMIT) throw Error('В списке больше ' + PLAYLIST_LIMIT + ' треков. Раздели его на части.');
  const seen = new Map(), tracks = [];
  for (const row of raw.tracks) {
    const track = cleanTrack(row);
    if (!track) continue;
    const base = track.url || JSON.stringify([norm(track.artist),norm(track.title),track.duration || 0]);
    const n = seen.get(base) || 0;
    seen.set(base,n+1);
    tracks.push({...track,key:base+'#'+n});
  }
  if (!tracks.length) throw Error('Треков не найдено. Проверь доступ к плейлисту или вставь список песен.');
  return {id, platform, title:field(raw.title) || field(fallback) || serviceName(platform),
    tracks, partial:!!raw.partial || tracks.length !== raw.tracks.length};
}

export function mergeSelection(previous, list, selected, now = Date.now()) {
  const have = new Map((previous?.tracks || []).map(x=>[x.key,x]));
  const tracks = [];
  for (const t of list.tracks) {
    if (selected.has(t.key) || have.has(t.key)) tracks.push(selected.has(t.key) ? t : have.get(t.key));
    have.delete(t.key);
  }
  tracks.push(...have.values());
  if (!tracks.length) throw Error('Выбери хотя бы один трек.');
  if (tracks.length > PLAYLIST_LIMIT) throw Error('В плейлисте достигнут лимит треков.');
  return {id:list.id, title:field(list.title) || serviceName(list.platform), platform:list.platform,
    tracks, updated:now, added:previous?.added || now};
}

export function toggleKeys(keys, items) {
  const next = new Set(keys);
  const remove = items.every(t=>next.has(t.key));
  for (const t of items) remove ? next.delete(t.key) : next.add(t.key);
  return next;
}

// Не сохраняем ссылки на приватные плейлисты или параметры доступа в медиатеку.
export async function listId(info, raw) {
  const identity = info ? [info.platform,info.owner || '',info.country || '',info.id] :
    [raw.title || '', ...raw.tracks.map(t=>[t.artist,t.title,t.url || ''])];
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(identity)));
  return 'pl-'+[...new Uint8Array(hash)].slice(0,16).map(n=>n.toString(16).padStart(2,'0')).join('');
}

export function embedFromLink(t) {
  const safe = t.url && trackURL(t.url);
  if (!safe) return null;
  const u = new URL(safe), host=u.hostname;
  const apple = appleLink(safe);
  if (apple) return {...apple,title:t.title, artist:t.artist, duration:t.duration || 0};
  let source, key, stream;
  if (host === 'open.spotify.com') {
    key = u.pathname.match(/\/track\/([a-zA-Z0-9]{10,40})\/?$/)?.[1];
    if (!key) return null;
    source = 'spotify';
    stream = 'https://open.spotify.com/embed/track/' + key;
  } else if (['www.youtube.com','music.youtube.com','youtube.com','youtu.be'].includes(host)) {
    key = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
    if (!/^[\w-]{11}$/.test(key || '')) return null;
    source = 'youtube';
    stream = 'https://www.youtube-nocookie.com/embed/' + key;
  } else if (['soundcloud.com','www.soundcloud.com','api.soundcloud.com','m.soundcloud.com'].includes(host)) {
    if (!/^\/[^/]+\/[^/]+\/?$/.test(u.pathname) || u.pathname.includes('/sets/')) return null;
    key = u.pathname.replace(/\/$/,'');
    source = 'soundcloud';
    stream = 'https://w.soundcloud.com/player/?url='+encodeURIComponent(u.origin + key)+'&auto_play=false';
  } else return null;
  return {source, id:source+':'+key, title:t.title,artist:t.artist,duration:t.duration||0,
    page:safe, stream,kind:'embed',download:false,license:'',art:'',album:''};
}

export const fileKey = t => translit(mainArtist(t.artist)) + '\n' + translit(t.title);
// Одна и та же песня в разных списках.
export const songId = t => (t.url && trackURL(t.url)) || fileKey(t);
const plainKey = t => 'plain:' + fileKey({title:plainTitle(t.title || ''),artist:t.artist});
export function indexLocal(items) {
  const m = new Map();
  for (const t of items) {
    const keys = new Set([fileKey(t),plainKey(t)]);
    if (t.song) keys.add('song:'+t.song); // файл привязали к песне вручную
    if (norm(t.artist)) keys.add('swap:'+fileKey({title:t.artist,artist:t.title})); // «Песня - Артист» в имени файла
    if (t.sourceTitle && t.sourceArtist) keys.add(fileKey({title:t.sourceTitle,artist:t.sourceArtist}));
    for (const k of keys) {
      if (!m.has(k)) m.set(k,[]);
      m.get(k).push(t);
    }
  }
  return m;
}

// У исходных тегов файла название может отличаться от карточки в каталоге.
function closest(rows,t,gap = Math.max(4,t.duration*0.03)) {
  let best=null, distance=Infinity;
  for (const row of rows) {
    const d = t.duration && row.duration ? Math.abs(t.duration-row.duration) : Infinity;
    if (d!==Infinity && d>gap) continue;
    if (!best || d<distance) { best=row;distance=d; }
  }
  return best;
}
export function localCopy(index,t) {
  if (!norm(t.artist) || !norm(t.title)) return null;
  const own = index.get('song:'+songId(t));
  if (own) return own[0];
  const rows = index.get(fileKey(t)) || [];
  // Свой файл той же песни часто взят из клипа: он длиннее или короче на вступление.
  return closest(rows,t) || closest(rows,t,45) || closest(index.get(plainKey(t)) || [],t) || closest(index.get('swap:'+fileKey(t)) || [],t);
}

// При несовпадении версии или большой разнице в длине нужен ручной выбор.
export function candidatesFor(rows,t) {
  if (!norm(t.artist) || !norm(t.title)) return [];
  const distance=r=>t.duration && r.duration ? Math.abs(t.duration-r.duration) : Infinity;
  const seen=new Set();
  return rows.filter(r=>r.download===true && r.kind==='full' && sameRecording(r,t))
    .sort((a,b)=>distance(a)-distance(b))
    .filter(r=>{
      const key=r.stream || r.id || r;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
export function bestCandidate(rows,t) {
  return candidatesFor(rows,t)[0] || null;
}

export function albumOrder(list, prior, matches, tracks) {
  const old=indexLocal(prior.map(id=>tracks.get(id)).filter(Boolean));
  const order=list.tracks.map(t=>matches.get(t.key) || localCopy(old,t)?.id);
  return [...new Set([...order,...prior])].filter(id=>id && tracks.has(id));
}

export function endpoint(value) {
  if (!value?.trim()) return '';
  const u = new URL(value.trim());
  if (u.protocol !== 'https:' && !(u.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(u.hostname))) throw Error('Для сервера нужен адрес HTTPS.');
  if (u.username || u.password || u.search || u.hash) throw Error('Укажи адрес без пароля и параметров.');
  return u.href;
}

export async function fromServer(address, info, signal) {
  const url=endpoint(address);
  if (!url || !info?.url || info.accessKey || info.platform==='spotify') throw Error('Источник не подключён.');
  const res = await fetch(url,{method:'POST',body:JSON.stringify({url:info.url}),signal,
    credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'}});
  if (!res.headers.get('content-type')?.includes('application/json')) throw Error('Проверь адрес сервера переноса.');
  const limit=8*1024*1024;
  if (Number(res.headers.get('content-length'))>limit) {
    await res.body?.cancel();
    throw Error('Ответ сервера слишком большой.');
  }
  if (!res.body) throw Error('Сервер не вернул JSON.');
  const reader=res.body.getReader(), decoder=new TextDecoder();
  let length=0, text='', json;
  try {
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      length+=value.byteLength;
      if (length>limit) {
        await reader.cancel();
        throw Error('Ответ сервера слишком большой.');
      }
      text+=decoder.decode(value,{stream:true});
    }
  } finally {reader.releaseLock();}
  try { json=JSON.parse(text+decoder.decode()); }
  catch { throw Error('Сервер вернул некорректный JSON.'); }
  if (!res.ok || json?.error) throw Error(field(json?.error) || 'Сервис не открыл этот плейлист.');
  return json;
}

// Песни из списков, которых нет файлом: каждая один раз.
export function collect(files, lists, saved) {
  const index = indexLocal(files), seen = new Set(), out = [];
  const add = (t, entry) => {
    const id = songId(t);
    if (seen.has(id) || localCopy(index, t)) return;
    seen.add(id);
    out.push({ ...t, id: `song:${id}`, online: true, added: -out.length - 1, ...(entry && { entry }) });
  };
  // При сортировке «сначала новые» сверху файлы, потом песни в порядке плейлиста.
  for (const list of lists) for (const t of list.tracks) add(t);
  for (const t of saved) add(t, t);
  return out;
}
