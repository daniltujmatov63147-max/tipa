import { S, emit, toast, changed, forgetHere, saveKv } from './store.js';
import * as db from './db.js';
import { matchPersonal } from './transfer-personal.js';
import { sharedPlaylist, LIST_TEXT_LIMIT } from './playlist-input.js';
import { readList, HTML_LIMIT } from './playlist-reader.js';
import { connectSpotify, finishSpotify, hasSpotify, disconnectSpotify, readDirect } from './playlist-direct.js';
import { serviceName, fromServer, endpoint, makeList, listId, mergeSelection } from './playlist-model.js';

const settingsKey='hollow.transfer.settings.v1', draftKey='hollow.transfer.draft.v1';
// Приложение Данилы в Spotify. Это публичный номер, не секрет: вход идёт через PKCE и только на этот адрес.
const HOME='https://daniltujmatov63147-max.github.io/tipa/', HOME_SPOTIFY='25e7b76b8370405789bb94908d364b0f';
export function settings() {
  let prefs={};
  try { prefs=JSON.parse(localStorage.getItem(settingsKey)) || {}; } catch {}
  // Встроенный локальный сервер помечает свою страницу. На GitHub Pages
  // ссылки не уходят на сторонний сервер, пока его явно не подключили.
  const local = document.querySelector('meta[name="hollow-local-api"]') && ['127.0.0.1','localhost'].includes(location.hostname);
  return {spotifyId:prefs.spotifyId||(location.origin+location.pathname===HOME ? HOME_SPOTIFY : ''), youtubeKey:prefs.youtubeKey||'', server:prefs.server || (local ? location.origin+'/api/playlists' : '')};
}

export const T = {
  link:'', text:'', html:'', layout:'auto', manual:false, setup:false, draft:null, saved:false,
  personal:null, personalIndex:null, scanning:null, // свои файлы, сверенные со списком
  prefs:null, // поля «Подключений», пока их не сохранили
  keys:new Set(), filter:'', busy:'', error:'', notice:'', result:null, progress:null,
};
export function patch(p) { Object.assign(T,p); emit(); }
function lock(busy) { S.playlistBusy = !!busy; patch({busy}); }

const googleKey = v => /^(?:AIza[\w-]{30,}|AQ\.[\w-]{20,})$/.test(v);
const clientId = v => /^[a-f0-9]{32}$/i.test(v);
export function setSettings(prefs) {
  let spotifyId=prefs.spotifyId.trim(), youtubeKey=prefs.youtubeKey.trim();
  // Ключи легко перепутать местами, а вид у них разный.
  const pair=[spotifyId,youtubeKey];
  if (googleKey(spotifyId) || clientId(youtubeKey)) {
    spotifyId=pair.find(clientId) || '';
    youtubeKey=pair.find(googleKey) || '';
  }
  const values = {spotifyId,youtubeKey,server:endpoint(prefs.server)};
  if (values.spotifyId && !clientId(values.spotifyId)) throw Error('Это не Client ID Spotify. В нём 32 знака: цифры и буквы от a до f. Ключ Soloist API сюда не подходит, нужен Client ID из раздела Create app.');
  if (values.youtubeKey && !/^[A-Za-z0-9_.-]{20,128}$/.test(values.youtubeKey)) throw Error('Это не похоже на ключ Google. Поле можно оставить пустым: YouTube Music читается и без ключа.');
  const prior=settings();
  localStorage.setItem(settingsKey,JSON.stringify(values));
  if (prior.spotifyId !== values.spotifyId) disconnectSpotify();
  patch({prefs:null, error:'', notice:'Подключения сохранены в этом браузере.'});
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
    if (S.gone.includes(item.id)) { S.gone=S.gone.filter(k=>k!==item.id);saveKv('gone'); }
    changed();
    const n=item.tracks.length-(prev?.tracks.length||0);
    patch({notice:n ? 'Добавлено в медиатеку · '+n+'. В плейлисте '+item.tracks.length+'.' : 'Плейлист уже в медиатеке. Повторов нет.', error:''});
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
    forgetHere(list.id);
    changed();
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
  input=input.trim();
  patch({link:input,error:'',notice:''});
  // Ключ, вставленный вместо ссылки, кладём на место.
  if (googleKey(input) || clientId(input)) {
    try { setSettings({...settings(),...T.prefs,[googleKey(input)?'youtubeKey':'spotifyId']:input}); }
    catch (e) { return patch({setup:true,error:e.message}); }
    return patch({link:'',notice:'Это ключ, а не ссылка. Ключ сохранён, теперь вставь ссылку на плейлист.'});
  }
  if (!info) return patch({manual:true,error:'Не узнал плейлист. Скопируй полную ссылку через «Поделиться» или вставь список песен ниже.'});
  const platform=info.platform;
  // Поля могли заполнить и сразу нажать «Открыть». Ошибка в чужом поле чтению не мешает.
  if (T.prefs) {
    try { setSettings(T.prefs);patch({notice:''}); }
    catch (e) { if (['spotify','apple','yandex'].includes(platform)) return patch({setup:true,error:e.message}); }
  }
  const options=settings();
  if (info.accessKey) return patch({manual:true,error:'В ссылке VK есть ключ доступа. Он останется на устройстве. Вставь список песен или открой сохранённую страницу.'});
  if (info.short && (platform==='spotify' || !options.server)) return patch({manual:true,error:'Открой короткую ссылку в браузере и скопируй полный адрес плейлиста.'});
  if (platform==='spotify' && window.hollowApp) return patch({manual:true,error:NO_SPOTIFY});
  if (platform==='spotify' && !hasSpotify(options.spotifyId)) {
    if (options.spotifyId) return authorizeSpotify(options);
    return patch({setup:true,error:'Spotify отдаёт список только по Client ID. Вставь его ниже и нажми «Открыть» ещё раз.'});
  }
  const direct=!info.short && (['spotify','soundcloud','youtube'].includes(platform));
  if (!direct && !options.server) {
    if (platform==='vk') return patch({manual:true,error:'VK Музыка не отдаёт список по ссылке. Открой плейлист, выдели строки с песнями, скопируй и вставь ниже.'});
    return patch({manual:true,error:serviceName(platform)+' не отдаёт список по ссылке. Открой плейлист, выдели строки с песнями, скопируй и вставь ниже.'});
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
        if (signal.aborted || platform==='spotify' || !options.server) throw e;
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
      if (raw.note) patch({notice:raw.note});
    }
  } catch(e) {
    if (!signal.aborted || signal.reason==='timeout') patch({manual:true,
      error:signal.aborted ? 'Сервер не ответил вовремя.' : e instanceof TypeError ? 'Не удалось связаться с сервером переноса.' : e.message || 'Плейлист недоступен.'});
  } finally {clearTimeout(timer); reader=null;lock('');}
}

// Spotify возвращает после входа только на адрес сайта, в приложение он не попадёт.
const NO_SPOTIFY='Плейлисты Spotify открываются в Hollow на компьютере. Перенеси список там и подключи компьютер в настройках, песни появятся и здесь.';
export async function authorizeSpotify(prefs) {
  if (T.busy) return;
  if (window.hollowApp) return patch({error:NO_SPOTIFY,notice:''});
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
