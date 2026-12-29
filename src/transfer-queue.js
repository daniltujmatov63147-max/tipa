import { S, emit, library, toast, saveAlbum, subscribe } from './store.js';
import { T, patch, selected } from './transfer-state.js';
import { createSearch, FILES, available, fingerprint, heardSeconds } from './search-core.js';
import { listen, savedHere, download } from './discovery.js';
import { fileTarget, otherQueries } from './catalog-tools.js';
import { candidatesFor, indexLocal, localCopy, queryFor, fileKey, albumOrder } from './playlist-model.js';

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

// Если все подходящие ссылки оказались недоступны, продолжаем с более
// коротким запросом. Один и тот же адрес не проигрываем повторно.
async function* recordings(b,t) {
  const search=createSearch(undefined,9500), seen=new Set();
  const first=queryFor(t);
  const terms=[first,...otherQueries(first,t.title)].slice(0,3);
  const failed=new Set();
  for (const term of terms) {
    const keys=FILES.filter(k=>available(k) && !b.blocked.has(k) && !failed.has(k));
    if (!keys.length || b.stopped || b.skip || !navigator.onLine) return;
    if (term!==first) await wait(400);
    if (b.stopped || b.skip) return;
    b.stage='find';
    emit();
    const hits=[];
    await search(term,keys,(k,{tracks,error})=>{
      if (error) {
        failed.add(k);
        b.errors.set(k,(b.errors.get(k)||0)+1);
        if (b.errors.get(k)>=2) b.blocked.add(k);
      } else b.errors.delete(k);
      hits.push(...tracks);
    },b.abort.signal);
    for (const file of candidatesFor(hits,t)) {
      if (b.skip || b.stopped || seen.size>=4) return;
      if (seen.has(file.stream)) continue;
      seen.add(file.stream);
      yield file;
    }
    if (seen.size>=4) return;
  }
}

// Перед каждой записью проигрываем тот же файл, который будет импортирован.
// Таймер считает проигранные интервалы. Пауза и перемотка не ускоряют очередь.
async function preview(b,file) {
  if (S.onlinePlayer?.track.id === file.id) S.onlinePlayer.close();
  listen(file);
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
  b.status.set(t.key,state);
  b.done++;
  if (state==='saved') b.saved++;
  if (state==='exists') b.exists++;
  emit();
}
export async function downloadSelected() {
  const list=T.draft;
  const tracks=selected();
  if (!list || T.busy || !tracks.length || job) return;
  if (S.importing || S.transfer) return toast('Дождись завершения текущей загрузки.');
  if (!navigator.onLine) return patch({error:'Для поиска доступных файлов нужна сеть.'});
  const b=job={total:tracks.length,done:0,saved:0,exists:0,stage:'find',status:new Map(),errors:new Map(),blocked:new Set(),left:7};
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
    for (const t of tracks) {
      if (b.done && b.done%50===0) await wait(16);
      if (b.stopped) break;
      Object.assign(b,{stage:'find',track:t,abort:new AbortController(),skip:false,left:7,attempt:0,source:''});
      emit();
      const target=fileTarget(t);
      const identity=fileKey(target)+'\n'+(target.duration||0);
      const old=copies.get(identity)||localCopy(local,target);
      if (old && S.tracks.has(old.id)) { ids.set(t.key,old.id);finish(b,t,'exists');continue; }
      if (!target.artist || misses.has(identity)) { finish(b,t,'manual');continue; }
      if (!navigator.onLine) { b.stopped=true;break; }
      try {
        let copy, state='manual';
        for await (const file of recordings(b,target)) {
          if (b.stopped || b.skip) break;
          copy=savedHere(file);
          if (copy) { state='exists';break; }
          state='error';
          b.attempt++;
          b.source=file.source;
          b.left=7;
          try {
            if (!await preview(b,file) || b.stopped || b.skip) continue;
            b.stage='write';
            emit();
            await download(b.player);
            copy=savedHere(file);
            if (copy) { state='saved';break; }
            if (b.player.saveCancelled) { b.stopped=true;break; }
            if (['full','busy'].includes(b.player.saveFailure)) {
              b.stopped=true;
              patch({error:b.player.saveError});
              break;
            }
          } finally { release(b); }
        }
        if (copy) {
          ids.set(t.key,copy.id);
          copies.set(identity,copy);
        } else if (b.stopped) break;
        else if (b.skip) state='skip';
        else if (state==='manual') {
          misses.add(identity);
          if (b.blocked.size===FILES.filter(available).length) { state='error';b.stopped=true; }
          else await wait(350);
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
        await saveAlbum({...a,ids:albumOrder(list,a.ids,ids,S.tracks)});
      }
    } catch { patch({error:'Файлы остались в «Треках». Не удалось собрать альбом.'}); }
    const failed=tracks.filter(t=>!['saved','exists'].includes(b.status.get(t.key)));
    job=null;
    S.playlistBusy=false;
    patch({busy:'',progress:null,result:{...b,failed:failed.map(t=>t.key)}});
  }
}
