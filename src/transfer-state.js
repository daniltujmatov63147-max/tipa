import { S, emit, toast } from './store.js';
import * as db from './db.js';
import { parsePlaylist, parseTrackList, LIST_TEXT_LIMIT } from './playlist-input.js';
import { parsePlaylistHtml } from './playlist-html.js';
import { connectSpotify, finishSpotify, hasSpotify, disconnectSpotify, readDirect } from './playlist-direct.js';
import { serviceName, fromServer, endpoint, makeList, listId, mergeSelection } from './playlist-model.js';

const settingsKey='hollow.transfer.settings.v1', draftKey='hollow.transfer.draft.v1';
export function settings() {
  let prefs={};
  try { prefs=JSON.parse(localStorage.getItem(settingsKey)) || {}; } catch {}
  // Встроенный локальный сервер помечает свою страницу. На GitHub Pages
  // ссылки не уходят на сторонний сервер, пока его явно не подключили.
  const local = document.querySelector('meta[name="hollow-local-api"]') && ['127.0.0.1','localhost'].includes(location.hostname);
  return {spotifyId:prefs.spotifyId||'', youtubeKey:prefs.youtubeKey||'', server:prefs.server || (local ? location.origin+'/api/playlists' : '')};
}

export const T = {
  link:'', text:'', manual:false, setup:false, draft:null, saved:false,
  keys:new Set(), filter:'', busy:'', error:'', notice:'', result:null, progress:null,
};
export function patch(p) { Object.assign(T,p); emit(); }
function lock(busy) { S.playlistBusy = !!busy; patch({busy}); }

export function setSettings(prefs) {
  const values = {spotifyId:prefs.spotifyId.trim(),youtubeKey:prefs.youtubeKey.trim(),server:endpoint(prefs.server)};
  if (values.spotifyId && !/^[a-z0-9]{32}$/i.test(values.spotifyId)) throw Error('Проверь публичный Client ID Spotify.');
  if (values.youtubeKey && !/^[A-Za-z0-9_-]{20,128}$/.test(values.youtubeKey)) throw Error('Проверь ключ YouTube Data API.');
  const prior=settings();
  localStorage.setItem(settingsKey,JSON.stringify(values));
  if (prior.spotifyId !== values.spotifyId) disconnectSpotify();
  patch({error:'', notice:'Подключения сохранены в этом браузере.'});
  return values;
}

export function reset() {
  if (T.busy) return;
  patch({link:'',text:'',manual:false,setup:false,draft:null,saved:false,filter:'',keys:new Set(),error:'',notice:'',result:null});
}
function show(list,saved=false) {
  patch({draft:list,saved,filter:'',keys:new Set(list.tracks.map(t=>t.key)),setup:false,manual:false,
    error:'',notice:'',result:null,text:'',link:''});
}
export function showSaved(list) {
  if (T.busy) return toast('Дождись завершения переноса или останови его');
  show(list,true);
}
export function selected() {
  return T.draft?.tracks.filter(t=>T.keys.has(t.key)) || [];
}

export async function saveSelected() {
  if (T.busy || !T.draft || !T.keys.size) return;
  lock('save');
  try {
    const list=T.draft;
    const prev=S.playlists.find(x=>x.id===list.id);
    const item=mergeSelection(prev,list,T.keys);
    const next=[item,...S.playlists.filter(x=>x.id!==item.id)];
    await db.put('kv','playlists',next);
    S.playlists=next;
    const n=item.tracks.length-(prev?.tracks.length||0);
    patch({notice:n ? 'Добавлено в «Медиатека → Онлайн» · '+n+'. В плейлисте '+item.tracks.length+'.' : 'Плейлист уже в медиатеке. Повторов нет.', error:''});
  } catch (e) { patch({error:e.message?.startsWith('В плейлисте') ? e.message : 'Не удалось сохранить плейлист. Проверь свободное место.'}); }
  finally {lock('');}
}

export async function removeSaved() {
  if (T.busy || !T.saved) return;
  const list=T.draft;
  if (!confirm('Удалить «'+list.title+'» из медиатеки? Скачанные файлы останутся.')) return;
  lock('save');
  try {
    const next=S.playlists.filter(x=>x.id!==list.id);
    await db.put('kv','playlists',next);
    S.playlists=next;
    lock('');
    reset();
    toast('Плейлист удалён');
  } catch {patch({error:'Не удалось удалить плейлист.'});}
  finally {lock('');}
}

let reader;
export function cancelRead() { reader?.abort(); }
export async function importText(file) {
  if (T.busy) return;
  lock('file');
  patch({error:'',notice:''});
  try {
    const info = parsePlaylist(T.link);
    const html = /\.html?$/i.test(file?.name||'') || (!file && /^\s*<(?:!doctype|html|head|body|div|script)\b/i.test(T.text));
    if (file && file.size > (html ? 8*1024*1024 : LIST_TEXT_LIMIT)) throw Error('Список слишком большой. Раздели его на части.');
    let text=T.text;
    if (file) {
      const buf = await file.arrayBuffer(), head = new Uint8Array(buf,0,Math.min(2,buf.byteLength));
      const enc = head[0]===255 && head[1]===254 ? 'utf-16le' : head[0]===254 && head[1]===255 ? 'utf-16be' : 'utf-8';
      try { text=new TextDecoder(enc,{fatal:true}).decode(buf); }
      catch { text=new TextDecoder('windows-1251').decode(buf); }
    }
    const raw = html ? parsePlaylistHtml(text, info?.platform || '') : parseTrackList(text, info?.platform || '');
    const fallback = file?.name?.replace(/\.[^.]+$/,'') || (info ? serviceName(info.platform) : 'Мой плейлист');
    const id=await listId(info,raw);
    show(makeList(raw,info?.platform||'file',id,fallback));
  } catch(e) { patch({error:e.message || 'Не удалось прочитать список.', manual:true}); }
  finally {lock('');}
}

export async function openLink(input=T.link) {
  if (T.busy) return;
  const info=parsePlaylist(input);
  patch({link:input.trim(),error:'',notice:''});
  if (!info) return patch({error:'Не узнал плейлист. Скопируй полную ссылку через «Поделиться» или вставь список треков.'});
  const options=settings();
  const platform=info.platform;
  if (info.accessKey) return patch({manual:true,error:'В ссылке VK есть ключ доступа. Он останется на устройстве. Вставь список песен или открой сохранённую страницу.'});
  if (info.short && (platform==='spotify' || !options.server)) return patch({error:'Открой короткую ссылку в браузере и скопируй полный адрес плейлиста.'});
  if (platform==='spotify' && !hasSpotify(options.spotifyId))
    return patch({setup:true,error:'Для чтения своего плейлиста подключи Spotify или выбери файл со списком.'});
  const direct=!info.short && (['spotify','soundcloud'].includes(platform) || (platform==='youtube' && options.youtubeKey));
  if (!direct && !options.server) {
    if (platform==='vk') return patch({manual:true,error:'VK Музыка распознана. Для чтения по ссылке нужен сервер с доступом к данным VK. Можно вставить список или выбрать сохранённую страницу HTML.'});
    const how=platform==='youtube' ? 'ключ YouTube Data API или сервер' : 'сервер переноса';
    return patch({manual:true,error:'Ссылка '+serviceName(platform)+' распознана. Для чтения по ссылке подключи '+how+' в «Подключениях». Можно сразу вставить список ниже.'});
  }
  if (!navigator.onLine) return patch({manual:true,error:'Нет сети. Можно открыть сохранённый список.'});
  reader=new AbortController();
  const {signal}=reader;
  lock('read');
  let timer;
  try {
    let raw;
    if (direct) {
      try { raw=await readDirect(info,options,signal); }
      catch (e) {
        if (signal.aborted || platform!=='soundcloud' || !options.server) throw e;
      }
    }
    if (!raw) {
      timer=setTimeout(()=>reader?.abort('timeout'),45000);
      raw=await fromServer(options.server,info,signal);
    }
    const id=await listId(info,raw);
    if (!signal.aborted) show(makeList(raw,platform,id));
  } catch(e) {
    if (!signal.aborted || signal.reason==='timeout') patch({manual:true,
      error:signal.aborted ? 'Сервер не ответил вовремя.' : e instanceof TypeError ? 'Не удалось связаться с сервером переноса.' : e.message || 'Плейлист недоступен.'});
  } finally {clearTimeout(timer); reader=null;lock('');}
}

export async function authorizeSpotify(prefs) {
  if (T.busy) return;
  try {
    const options=setSettings(prefs);
    const info=parsePlaylist(T.link);
    sessionStorage.setItem(draftKey,info?.platform==='spotify'?info.url:'');
    await connectSpotify(options.spotifyId);
  } catch(e) { patch({error:e.message, notice:''}); }
}

export async function resumeSpotify(open) {
  try {
    if (!await finishSpotify()) return;
    const draft=sessionStorage.getItem(draftKey);
    sessionStorage.removeItem(draftKey);
    open();
    if (draft && parsePlaylist(draft)?.platform==='spotify') await openLink(draft);
    else patch({notice:'Spotify подключён.'});
  } catch(e) { open();patch({error:e.message,setup:true}); }
}
