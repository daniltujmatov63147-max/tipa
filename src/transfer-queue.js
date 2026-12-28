import { S, emit, library, toast, saveAlbum, saveKv } from './store.js';
import { T, patch, selected } from './transfer-state.js';
import { createSearch, FILES, available, fingerprint, heardSeconds } from './search-core.js';
import { listen, savedHere, download } from './discovery.js';
import { bestCandidate, indexLocal, localCopy, queryFor, fileKey, albumOrder } from './playlist-model.js';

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

async function resolveRecording(b,t) {
  if (!t.artist || !navigator.onLine) return null;
  const open=()=>FILES.filter(k=>available(k) && !((b.blocked.get(k)||0)>Date.now()));
  let keys=open();
  // Каталоги просят подождать, когда вопросов много. Ждём, а не бросаем очередь на середине.
  while (!keys.length && !b.skip && !b.stopped) {
    if (b.rests>=5) return null;
    if (b.stage!=='rest') { b.stage='rest';b.rests++;emit(); }
    await wait(1000);
    keys=open();
  }
  if (b.skip || b.stopped) return null;
  if (b.stage==='rest') { b.stage='find';emit(); }
  let answered=false;
  const search=createSearch(undefined,9500);
  const hits=[];
  const lookup = async (term,sources)=>{
    if (!term || b.skip || b.stopped) return;
    await search(term,sources,(k,{tracks,error})=>{
      if (error) {
        b.errors.set(k,(b.errors.get(k)||0)+1);
        if (b.errors.get(k)>=3) { b.blocked.set(k,Date.now()+60000);b.errors.set(k,0); }
      } else { b.errors.set(k,0);b.rests=0;answered=true; }
      hits.push(...tracks);
    },b.abort.signal);
  };
  await lookup(queryFor(t),keys);
  let file=bestCandidate(hits,t);
  if (!file && !b.skip && !b.stopped && t.title.length>=3) {
    await wait(400);
    await lookup(t.title.slice(0,160),keys.filter(k=>!b.errors.get(k)));
    file=bestCandidate(hits,t);
  }
  if (!file && !answered && !b.skip && !b.stopped) throw Error('silent');
  return file;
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
  const past=S.checked[list.id]?.at>Date.now()-30*864e5 ? new Set(S.checked[list.id].none) : new Set();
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
      Object.assign(b,{stage:'find',track:t,abort:new AbortController(),skip:false,left:7});
      emit();
      const identity=fileKey(t)+'\n'+(t.duration||0);
      const old=copies.get(identity)||localCopy(have,t);
      if (old && S.tracks.has(old.id)) { ids.set(t.key,old.id);finish(b,t,'exists');continue; }
      if (!t.artist || misses.has(identity) || (skipPast && past.has(t.key))) { finish(b,t,'manual');continue; }
      if (!navigator.onLine) { b.stopped=true;b.why='Пропала сеть.';break; }
      try {
        const file=found.get(t.key) || await resolveRecording(b,t);
        if (b.stopped) break;
        if (b.skip) { finish(b,t,'skip');continue; }
        if (!file) {
          if (b.stage==='rest') { b.stopped=true;b.why='Каталоги не отвечают. Продолжи позже: проверенные песни второй раз искать не буду.';break; }
          misses.add(identity);
          finish(b,t,'manual');
          await wait(600);
          continue;
        }
        let copy=savedHere(file);
        if (copy) { ids.set(t.key,copy.id);copies.set(identity,copy);finish(b,t,'exists');continue; }
        if (musicOn() && !found.has(t.key)) { found.set(t.key,file);b.found=found.size;todo.push(t);continue; }
        while (musicOn() && !b.stopped && !b.skip) {
          if (b.stage!=='pause') { b.stage='pause';emit(); }
          await wait(500);
        }
        if (b.stopped) break;
        if (b.skip) { finish(b,t,'skip');continue; }
        if (!await preview(b,file)) {
          if (b.stopped) break;
          finish(b,t,b.skip?'skip':'error');continue;
        }
        if (b.stopped || b.skip) break;
        b.stage='write';
        emit();
        await download(b.player);
        copy=savedHere(file);
        if (!copy) {
          if (b.player.saveError?.includes('места')) { b.stopped=true;patch({error:b.player.saveError}); }
          finish(b,t,'error');continue;
        }
        ids.set(t.key,copy.id);
        copies.set(identity,copy);
        finish(b,t,'saved');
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
    S.checked={...S.checked,[list.id]:{at:Date.now(),none:[...none]}};
    saveKv('checked');
    const failed=tracks.filter(t=>!['saved','exists'].includes(b.status.get(t.key)));
    job=null;
    S.playlistBusy=false;
    patch({busy:'',progress:null,result:{...b,none:failed.filter(t=>b.status.get(t.key)==='manual').length,failed:failed.map(t=>t.key)}});
  }
}
