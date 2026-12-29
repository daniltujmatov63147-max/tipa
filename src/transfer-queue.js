import { S, emit, library, toast, saveAlbum, subscribe } from './store.js';
import { T, patch, selected } from './transfer-state.js';
import { artistSources, fingerprint, heardSeconds } from './search-core.js';
import { listen, previewOwn, savedHere, download } from './discovery.js';
import { findRecordings, transferSources, resolveTransferSong } from './transfer-sources.js';
import { releaseFor } from './release-pages.js';
import { fileTarget } from './catalog-tools.js';
import { indexLocal, localCopy, fileKey, albumOrder } from './playlist-model.js';

const wait = ms=>new Promise(r=>setTimeout(r,ms));
let job;
export function stopBatch() {
  const b=job;
  if (!b) return;
  b.stopped=true;
  b.abort?.abort();
  if (b.player && S.transfer?.track === b.player.track) S.transfer.cancel?.();
  if (b.player && S.onlinePlayer===b.player) b.player.close();
  emit();
}
export function skipBatch() {
  if (!job || job.stage==='write') return;
  job.skip=true;
  job.abort?.abort();
}

// Перед каждой записью проигрываем тот же файл, который будет импортирован.
// Таймер считает проигранные интервалы. Пауза и перемотка не ускоряют очередь.
async function preview(b,file) {
  if (S.onlinePlayer?.track.id === file.id) S.onlinePlayer.close();
  if (file.file) file=previewOwn(file.file, file);
  else listen(file);
  if (!file) return false;
  const p=S.onlinePlayer;
  if (!p?.audio || p.track.id!==file.id) return false;
  b.player=p;
  b.stage='preview';
  p.batch=b;
  emit();
  let stalled=0, prev=0;
  while (!b.stopped && !b.skip && !p.problem) {
    if (p!==S.onlinePlayer) { b.stopped=true; return false; }
    const a=p.audio, heard=heardSeconds(a,file);
    const target=a.duration > 0 ? Math.min(a.duration*0.95,7) : 7;
    const left=Math.max(0,Math.ceil(target-heard));
    if (left!==b.left) { b.left=left;emit(); }
    if (p.heard===fingerprint(file) && (heard>=target || a.ended && heard>=target*0.95)) {
      a.pause();
      return true;
    }
    if (a.ended) return false;
    // Если браузер ждёт жеста или пользователь нажал паузу, не меняем запись.
    if (!a.readyState && a.networkState===a.NETWORK_LOADING) {
      if (++stalled>=160) return false;
      await wait(160);
      continue;
    }
    stalled = a.paused || a.muted || a.volume===0 || heard>prev ? 0 : stalled+1;
    if (stalled>=160) return false;
    prev=heard;
    await wait(160);
  }
  return false;
}

function release(b) {
  if (b.player && b.player===S.onlinePlayer) b.player.close();
  b.player=null;
}
function finish(b,t,state) {
  if (['manual','unavailable','error'].includes(state) && (b.pages.has(t.key) || releaseFor(t))) state='artist';
  b.status.set(t.key,state);
  b.done++;
  if (state==='saved') b.saved++;
  if (state==='exists') b.exists++;
  emit();
}
export async function downloadSelected(single) {
  const list=T.draft;
  const tracks=single ? [single] : selected();
  if (!list || T.busy || !tracks.length || job) return;
  if (S.importing || S.transfer) return toast('Дождись завершения текущей загрузки.');
  const sources=transferSources();
  const health=new Map();
  const b=job={total:tracks.length,done:0,saved:0,exists:0,stage:'find',status:new Map(),pages:new Map(),issues:new Set(),count:sources.indexed.length+sources.remote.length,left:7};
  const ids=new Map(), copies=new Map(), misses=new Set();
  const local=indexLocal(library());
  // Не прерываем музыку, включённую пользователем во время поиска.
  const baseline=S.onlinePlayer;
  let playing=S.playing, current=S.queue[S.qi];
  const unsub=subscribe(()=>{
    const otherOnline=S.onlinePlayer && S.onlinePlayer!==baseline && S.onlinePlayer!==b.player;
    const otherLocal=S.playing && (!playing || current!==S.queue[S.qi]);
    if (!b.stopped && (otherOnline || otherLocal)) stopBatch();
    playing=S.playing;
    current=S.queue[S.qi];
  });
  S.playlistBusy=true;
  patch({busy:'batch',error:'',notice:'',result:null,progress:b});
  try {
    for (let t of tracks) {
      if (b.done && b.done%50===0) await wait(16);
      if (b.stopped) break;
      Object.assign(b,{stage:'find',track:t,abort:new AbortController(),skip:false,left:7,attempt:0,source:'',checked:new Set(),errors:new Set()});
      emit();
      if (navigator.onLine && t.url && (!fileTarget(t).artist || t.title.startsWith('YouTube · '))) {
        const resolved=await resolveTransferSong(t,b.abort.signal).catch(()=>t);
        if (b.stopped) break;
        if (b.skip) { finish(b,t,'skip'); continue; }
        if (resolved!==t) {
          b.track=t=resolved;
          const personal=T.personalIndex && localCopy(T.personalIndex,t);
          if (personal) T.personal.set(t.key,personal);
          patch({draft:{...T.draft,tracks:T.draft.tracks.map(row=>row.key===t.key?t:row)}});
        }
      }
      const target=fileTarget(t);
      const identity=fileKey(target)+'\n'+(target.duration||0);
      const old=copies.get(identity)||localCopy(local,target);
      if (old && S.tracks.has(old.id)) { ids.set(t.key,old.id);finish(b,t,'exists');continue; }
      if (/^YouTube · [\w-]{11}$/.test(t.title)) { finish(b,t,navigator.onLine?'metadata':'offline');continue; }
      if (!target.artist) { finish(b,t,'noArtist');continue; }
      if (misses.has(identity) && !T.personal?.has(t.key)) { finish(b,t,'manual');continue; }
      try {
        let copy, state='manual';
        const report=(key,error)=>{
          const first=!b.checked.has(key);
          b.checked.add(key);
          if (error) { b.errors.add(key); b.issues.add(key); }
          if (first && b.stage==='find' && (b.checked.size%4===0 || b.checked.size===b.count)) emit();
        };
        for await (const file of findRecordings(t,{health,sources,signal:b.abort.signal,report,
          personal:T.personal?.get(t.key), saved:S.onlineTracks})) {
          if (b.stopped || b.skip) break;
          copy=savedHere(file);
          if (copy) { state='exists';break; }
          state='error';
          b.attempt++;
          b.source=file.source;
          // Запоминаем только проверенную страницу лейбла. Если сеть не даст
          // загрузить MP3, у слушателя останется переход к кнопке автора.
          if (Object.hasOwn(artistSources,file.source) && artistSources[file.source].valid(file)) {
            b.pages.set(t.key,{page:file.page,source:file.source});
          }
          b.left=7;
          try {
            if (!await preview(b,file) || b.stopped || b.skip) continue;
            b.stage='write';
            emit();
            const result=await download(b.player);
            copy=file.file ? S.tracks.get(result?.ids?.[0]) || (result?.duplicates && localCopy(indexLocal(library()),target)) : savedHere(file);
            if (copy) { state='saved';break; }
            if (b.player.saveCancelled) { b.stopped=true;break; }
            if (['full','busy'].includes(b.player.saveFailure)) {
              b.stopped=true;
              patch({error:b.player.saveError});
              break;
            }
          } finally { release(b); b.stage='find'; emit(); }
        }
        if (copy) {
          ids.set(t.key,copy.id);
          copies.set(identity,copy);
        } else if (b.stopped) break;
        else if (b.skip) state='skip';
        else if (state==='manual') {
          if (!navigator.onLine) state='offline';
          else {
            if (b.errors.size===sources.remote.length && sources.remote.length) state='unavailable';
            else if (!b.errors.size) misses.add(identity);
            await wait(200);
          }
        }
        finish(b,t,state);
      } catch { if (!b.stopped) finish(b,t,'error'); }
      finally { release(b); }
    }
  } finally {
    unsub();
    release(b);
    try {
      if (ids.size) {
        const current=S.albums.find(a=>a.playlistId===list.id);
        const a=current || {id:crypto.randomUUID(),playlistId:list.id,name:list.title,ids:[],created:Date.now(),cover:0};
        await saveAlbum({...a,ids:albumOrder(T.draft||list,a.ids,ids,S.tracks)});
      }
    } catch { patch({error:'Файлы остались в «Треках». Не удалось собрать альбом.'}); }
    const failed=tracks.filter(t=>!['saved','exists'].includes(b.status.get(t.key)));
    job=null;
    S.playlistBusy=false;
    patch({busy:'',progress:null,result:{...b,failed:failed.map(t=>t.key)}});
  }
}
