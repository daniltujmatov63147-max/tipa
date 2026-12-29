import { S, emit, toast } from './store.js';
import * as db from './db.js';
import { matchPersonal } from './transfer-personal.js';
import { sharedPlaylist, LIST_TEXT_LIMIT } from './playlist-input.js';
import { readList, HTML_LIMIT } from './playlist-reader.js';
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
  link:'', text:'',html:'',layout:'auto', manual:false, setup:false, personal:null,personalIndex:null, scanning:null, draft:null, saved:false,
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

export function setYouTubeKey(value) {
  const youtubeKey=value.trim();
  if (youtubeKey && !/^[A-Za-z0-9_-]{20,128}$/.test(youtubeKey)) throw Error('Проверь ключ YouTube Data API v3.');
  // Сохраняем только пользовательскую настройку, без адреса локального сервера.
  let saved={};
  try {saved=JSON.parse(localStorage.getItem(settingsKey)) || {};} catch {}
  localStorage.setItem(settingsKey,JSON.stringify({...saved,youtubeKey}));
  emit();
}

export function reset() {
  if (T.busy) return;
  patch({link:'',text:'',html:'',layout:'auto',manual:false,setup:false,personal:null,personalIndex:null,draft:null,saved:false,filter:'',keys:new Set(),error:'',notice:'',result:null});
}
function show(list,saved=false) {
  patch({draft:list,personal:null,personalIndex:null,saved,filter:'',keys:new Set(list.tracks.map(t=>t.key)),setup:false,manual:false,
    error:'',notice:'',result:null,...(saved ? {text:'',html:'',layout:'auto',link:''} : {})});
}
export function showSaved(list) {
  if (T.busy) return toast('Дождись завершения переноса или останови его');
  show(list,true);
}
export function selected() {
  return T.draft?.tracks.filter(t=>T.keys.has(t.key)) || [];
}

let scan;
export function stopScan() { scan?.abort(); }
export async function connectFiles(files) {
  if (!T.draft || !files.length || T.busy) return;
  scan=new AbortController();
  lock('scan');
  patch({scanning:{done:0,total:files.length},error:'',notice:''});
  try {
    let personalIndex;
    const personal=await matchPersonal(files,T.draft.tracks,scan.signal,
      (done,total)=>patch({scanning:{done,total}}),index=>{personalIndex=index;});
    scan.signal.throwIfAborted();
    patch({personal,personalIndex});
  } catch (e) {
    if (!scan.signal.aborted) patch({error:'Не удалось прочитать папку. Выбери аудиофайлы отдельно.'});
  } finally { scan=null; patch({scanning:null}); lock(''); }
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
    const list=await readList({file,text:T.text,html:T.html,layout:T.layout,info:sharedPlaylist(T.link)});
    if (file) patch({text:'',html:'',layout:'auto'});
    show(list);
  } catch(e) { patch({error:e.message || 'Не удалось прочитать список.', manual:true}); }
  finally {lock('');}
}

export function pasteList(e, address=false) {
  if (T.busy || !e.clipboardData) return;
  let text=e.clipboardData.getData('text/plain');
  const html=e.clipboardData.getData('text/html');
  const shared=address && sharedPlaylist(text);
  if (shared) {
    e.preventDefault();
    patch({link:shared.url,error:'',notice:''});
    // Поле input выкидывает переводы строк и склеивает подпись с адресом.
    // Если после ссылки идут строки песен, разбираем их с указанием площадки.
    const lines=text.split(/\r?\n/);
    const rest=lines.slice(lines.findIndex(line=>sharedPlaylist(line))+1);
    if (rest.filter(line=>/\s[-–—|]\s|\t|\d+:[0-5]\d/.test(line)).length<2) return;
    text=rest.join('\n');
  }
  const list=/[\n\t]|\s[-–—|]\s/.test(text.trim()) || /^\s*(?:[\[{]|<(?:!doctype|html|head|body|div|table|ol|ul|section|script)\b)/i.test(text);
  if (address && !list && (!html || text && !/audio_row|tracklist-row|song-list-row|d-track|playlist-track|ytmusic-responsive-list-item/i.test(html))) return;
  const field=e.currentTarget;
  if (!address && (field.selectionStart!==0 || field.selectionEnd!==field.value.length)) return;
  e.preventDefault();
  if (text.length>LIST_TEXT_LIMIT || (!text && html.length>HTML_LIMIT))
    return patch({manual:true,error:'Список слишком большой. Раздели его на части.'});
  patch({manual:true, text, html:html.length<=HTML_LIMIT ? html : '',error:'',notice:''});
  if (address || !text) importText();
}

// Приём только в черновик. Для сохранения и воспроизведения нужен клик в Hollow.
export function listenToHelper(open) {
  const host=document.documentElement;
  host.dataset.hollowImport='1';
  document.addEventListener('hollow:playlist',e=>{
    if (T.busy || T.draft && !T.saved || T.text.trim() || typeof e.detail!=='string' || e.detail.length>LIST_TEXT_LIMIT) return;
    let input;
    try { input=JSON.parse(e.detail); } catch {return;}
    if (input?.format!=='hollow-playlist-v1' || !Array.isArray(input.tracks) || !input.tracks.length) return;
    e.preventDefault();
    reset();
    patch({text:e.detail,manual:true});
    open();
    importText().then(()=>{ if (T.draft) patch({text:''}); });
  });
}

export async function openLink(input=T.link) {
  if (T.busy) return;
  const info=sharedPlaylist(input);
  patch({link:input.trim(),error:'',notice:'',setup:false});
  const fallback=notice=>patch({manual:true,notice});
  if (!info) return fallback('Не узнал ссылку. Вставь список треков или открой файл.');
  const options=settings();
  const platform=info.platform;
  if (info.accessKey) return fallback('Ссылка VK содержит ключ доступа. Скопируй список с открытой страницы. Ключ останется на устройстве.');
  if (info.short && (platform==='spotify' || !options.server)) return fallback('Открой короткую ссылку и скопируй полный адрес или сами строки с песнями.');
  if (platform==='spotify' && !hasSpotify(options.spotifyId))
    return fallback('Скопируй песни со страницы или войди в Spotify через «Подключения».');
  const direct=!info.short && (['spotify','soundcloud'].includes(platform) || (platform==='youtube' && options.youtubeKey));
  if (!direct && !options.server) return fallback('Для чтения по ссылке нужно настроить «Подключения». Можно перенести список прямо со страницы.');
  if (!navigator.onLine) return fallback('Нет сети. Вставь список или открой файл.');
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
    if (!signal.aborted) {
      const list=makeList(raw,platform,id);
      patch({text:'',html:'',layout:'auto',link:''});
      show(list);
    }
  } catch(e) {
    if (!signal.aborted || signal.reason==='timeout') patch({manual:true,
      error:signal.aborted ? 'Сервер не ответил вовремя.' : e instanceof TypeError ? 'Не удалось связаться с сервером переноса.' : e.message || 'Плейлист недоступен.'});
  } finally {clearTimeout(timer); reader=null;lock('');}
}

export async function authorizeSpotify(prefs) {
  if (T.busy) return;
  try {
    const options=setSettings(prefs);
    const info=sharedPlaylist(T.link);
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
    if (draft && sharedPlaylist(draft)?.platform==='spotify') await openLink(draft);
    else patch({notice:'Spotify подключён.'});
  } catch(e) { open();patch({error:e.message,setup:true}); }
}
