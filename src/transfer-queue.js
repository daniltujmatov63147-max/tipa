import { S, emit, library, toast, saveAlbum, saveKv } from './store.js';
import { T, patch, selected } from './transfer-state.js';
import { createSearch, FILES, available, fingerprint, heardSeconds, indexedCollections } from './search-core.js';
import { listen, savedHere, download } from './discovery.js';
import { fileTarget, otherQueries } from './catalog-tools.js';
import { candidatesFor, indexLocal, localCopy, queryFor, fileKey, albumOrder } from './playlist-model.js';

// Эти списки лежат в самом приложении и отвечают даже тогда, когда каталоги в сети молчат.
const INSIDE=['incompetech','ccmixter',...Object.keys(indexedCollections)];
const wait = ms=>new Promise(r=>setTimeout(r,ms));
let job;
const musicOn = ()=>S.playing || !!S.onlinePlayer?.playing;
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

const open=()=>FILES.filter(available);
const awake=b=>open().filter(k=>!((b.blocked.get(k)||0)>Date.now()));
// Каталоги просят подождать, когда вопросов много. Ждём, а не бросаем очередь на середине.
async function rested(b) {
  let keys=awake(b);
  while (!keys.length && !b.skip && !b.stopped) {
    if (b.rests>=5) { b.silent=true;return []; }
    if (b.stage!=='rest') { b.stage='rest';b.rests++;emit(); }
    await wait(1000);
    keys=awake(b);
  }
  return keys;
}

// Подходящие записи по очереди: если файл не открылся, берём следующую копию, потом запрос попроще.
// Один и тот же адрес не проигрываем повторно.
async function* recordings(b,t) {
  const search=createSearch(undefined,9500), seen=new Set(), failed=new Set();
  const first=queryFor(t);
  let answered=false;
  for (const term of [first,...otherQueries(first,t.title)].slice(0,3)) {
    if (term!==first) await wait(400);
    const keys=(term===first ? await rested(b) : awake(b)).filter(k=>!failed.has(k));
    if (!keys.length || b.stopped || b.skip || !navigator.onLine) break;
    b.stage='find';
    emit();
    const hits=[];
    await search(term,keys,(k,{tracks,error})=>{
      if (error) {
        failed.add(k);
        b.errors.set(k,(b.errors.get(k)||0)+1);
        if (b.errors.get(k)>=3) { b.blocked.set(k,Date.now()+60000);b.errors.set(k,0); }
      } else { b.errors.set(k,0);if (!INSIDE.includes(k)) { b.rests=0;answered=true; } }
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
  if (!seen.size && !answered && !b.silent && !b.skip && !b.stopped) throw Error('silent');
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
    if (p!==S.onlinePlayer) {
      if (!b.stopped) { b.stopped=true;b.why='Во время проверки записи включилась другая музыка.'; }
      return false;
    }
    const a=p.audio, heard=heardSeconds(a,file);
    const target=a.duration > 0 ? Math.min(a.duration*0.95,7) : 7;
    const left=Math.max(0,Math.ceil(target-heard));
    if (left!==b.left) { b.left=left;emit(); }
    if (p.heard===fingerprint(file) && (heard>=target || a.ended && heard>=target*0.95)) {
      a.pause();
      return true;
    }
    if (a.ended) return false;
    // Файл так и не начал открываться: у него тоже есть предел ожидания.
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
  const b=job={total:tracks.length,done:0,saved:0,exists:0,stage:'find',status:new Map(),errors:new Map(),blocked:new Map(),rests:0,left:7};
  const ids=new Map(), copies=new Map(), misses=new Set();
  // Уже проверенные за месяц песни заново не ищем, если рядом есть непроверенные.
  // Когда каталогов стало больше, проверяем всё заново.
  const kept=S.checked[list.id], past=kept?.at>Date.now()-30*864e5 && kept.from===open().join() ? new Set(S.checked[list.id].none) : new Set();
  const have=indexLocal(library());
  const skipPast=tracks.some(t=>!past.has(t.key) && !localCopy(have,t));
  S.playlistBusy=true;
  patch({busy:'batch',error:'',notice:'',result:null,progress:b});
  try {
    // Своя музыка во время поиска играет дальше. Найденные записи надо прослушать, их оставляем на конец.
    const todo=[...tracks], found=new Map();
    for (const t of todo) {
      if (b.done && b.done%50===0) await wait(16);
      if (b.stopped) break;
      Object.assign(b,{stage:'find',track:t,abort:new AbortController(),skip:false,left:7,attempt:0,source:''});
      emit();
      const target=fileTarget(t);
      const identity=fileKey(target)+'\n'+(target.duration||0);
      const old=copies.get(identity)||localCopy(have,t)||localCopy(have,target);
      if (old && S.tracks.has(old.id)) { ids.set(t.key,old.id);finish(b,t,'exists');continue; }
      if (!target.artist || misses.has(identity) || (skipPast && past.has(t.key))) { finish(b,t,'manual');continue; }
      if (!navigator.onLine) { b.stopped=true;b.why='Пропала сеть.';break; }
      try {
        const held=found.get(t.key), files=held?.files || recordings(b,target);
        let next=held?.next || await files.next(), copy, state='manual', later=false;
        for (;!next.done && !b.stopped && !b.skip;next=await files.next()) {
          const file=next.value;
          copy=savedHere(file);
          if (copy) { state='exists';break; }
          if (musicOn() && !held) { found.set(t.key,{files,next});b.found=found.size;todo.push(t);later=true;break; }
          while (musicOn() && !b.stopped && !b.skip) {
            if (b.stage!=='pause') { b.stage='pause';emit(); }
            await wait(500);
          }
          if (b.stopped || b.skip) break;
          state='error';
          Object.assign(b,{attempt:b.attempt+1,source:file.source,left:7});
          try {
            if (!await preview(b,file) || b.stopped || b.skip) continue;
            b.stage='write';
            emit();
            await download(b.player);
            copy=savedHere(file);
            if (copy) { state='saved';break; }
            if (b.player.saveCancelled) { b.stopped=true;break; }
            if (['full','busy'].includes(b.player.saveFailure)) { b.stopped=true;patch({error:b.player.saveError});break; }
          } finally { release(b); }
        }
        if (later) continue;
        if (copy) { ids.set(t.key,copy.id);copies.set(identity,copy); }
        else if (b.stopped) break;
        else if (b.skip) state='skip';
        else if (b.silent) { b.stopped=true;b.why='Каталоги не отвечают. Продолжи позже: проверенные песни второй раз искать не буду.';break; }
        else if (state==='manual') { misses.add(identity);await wait(600); }
        finish(b,t,state);
      } catch { if (!b.stopped) finish(b,t,'error'); }
      finally { release(b); }
    }
  } finally {
    release(b);
    try {
      if (ids.size) {
        const current=S.albums.find(a=>a.playlistId===list.id);
        const a=current || {id:crypto.randomUUID(),playlistId:list.id,name:list.title,ids:[],created:Date.now(),cover:0};
        await saveAlbum({...a,ids:albumOrder(list,a.ids,ids,S.tracks)});
      }
    } catch { patch({error:'Файлы остались в «Треках». Не удалось собрать альбом.'}); }
    const none=new Set([...past].filter(k=>!ids.has(k)));
    for (const t of tracks) b.status.get(t.key)==='manual' ? none.add(t.key) : ids.has(t.key) && none.delete(t.key);
    S.checked={...S.checked,[list.id]:{at:Date.now(),from:open().join(),none:[...none]}};
    saveKv('checked');
    const failed=tracks.filter(t=>!['saved','exists'].includes(b.status.get(t.key)));
    job=null;
    S.playlistBusy=false;
    patch({busy:'',progress:null,result:{...b,none:failed.filter(t=>b.status.get(t.key)==='manual').length,failed:failed.map(t=>t.key)}});
  }
}
