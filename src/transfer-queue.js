import { S, emit, library, toast, saveAlbum, saveKv, updateTrack } from './store.js';
import { T, patch, selected } from './transfer-state.js';
import { artistSources, fingerprint, heardSeconds } from './search-core.js';
import { listen, savedHere, download } from './discovery.js';
import { findRecordings, transferSources, resolveTransferSong } from './transfer-sources.js';
import { releaseFor } from './release-pages.js';
import { fileTarget } from './catalog-tools.js';
import { indexLocal, localCopy, songId, fileKey, albumOrder } from './playlist-model.js';
import { addFiles } from './actions.js';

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

// Каталоги просят подождать, когда вопросов много. Ждём, а не бросаем очередь на середине.
const RESTS=20; // по 15 секунд
async function rested(b,sources,health) {
  const asleep=()=>sources.remote.length && sources.remote.every(k=>health.get(k)?.until>Date.now());
  while (asleep() && !b.skip && !b.stopped) {
    if (b.rests>=RESTS) { b.silent=true;return; }
    if (b.stage!=='rest') { b.stage='rest';emit(); }
    b.rests++;
    for (let i=0;i<16 && asleep() && !b.skip && !b.stopped;i++) await wait(1000);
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
  if (['manual','unavailable','error'].includes(state) && (b.pages.has(t.key) || releaseFor(t))) state='artist';
  b.status.set(t.key,state);
  b.done++;
  if (state==='saved') b.saved++;
  if (state==='exists') b.exists++;
  emit();
}
export async function downloadSelected(only) {
  const list=T.draft;
  const tracks=only || selected();
  if (!list || T.busy || !tracks.length || job) return;
  if (S.importing || S.transfer) return toast('Дождись завершения текущей загрузки.');
  if (!navigator.onLine && !T.personal?.size) return patch({error:'Для поиска доступных файлов нужна сеть.'});
  const sources=transferSources(), health=new Map(), from=[...sources.indexed,...sources.remote].join();
  const b=job={total:tracks.length,done:0,saved:0,exists:0,stage:'find',status:new Map(),pages:new Map(),issues:new Set(),
    count:sources.indexed.length+sources.remote.length,rests:0,left:7};
  const ids=new Map(), copies=new Map(), misses=new Set(), found=new Map();
  // Уже проверенные за месяц песни заново не ищем, если рядом есть непроверенные.
  // Когда каталогов стало больше, проверяем всё заново.
  const kept=S.checked[list.id], past=kept?.at>Date.now()-30*864e5 && kept.from===from ? new Set(S.checked[list.id].none) : new Set();
  const have=indexLocal(library());
  const skipPast=tracks.some(t=>!past.has(t.key) && !localCopy(have,t));
  S.playlistBusy=true;
  patch({busy:'batch',error:'',notice:'',result:null,progress:b});
  try {
    // Своя музыка во время поиска играет дальше. Найденные записи надо прослушать, их оставляем на конец.
    const todo=[...tracks];
    for (let t of todo) {
      if (b.done && b.done%50===0) await wait(16);
      if (b.stopped) break;
      Object.assign(b,{stage:'find',track:t,abort:new AbortController(),skip:false,left:7,attempt:0,source:'',checked:new Set(),errors:new Set()});
      emit();
      // Ссылка на YouTube без названия: спрашиваем карточку ролика у самого YouTube.
      if (navigator.onLine && t.url && (!fileTarget(t).artist || t.title.startsWith('YouTube · '))) {
        const full=await resolveTransferSong(t,b.abort.signal).catch(()=>t);
        if (b.stopped) break;
        if (b.skip) { finish(b,t,'skip');continue; }
        if (full!==t) {
          b.track=t=full;
          const mine=T.personalIndex && localCopy(T.personalIndex,t);
          if (mine) T.personal.set(t.key,mine);
          patch({draft:{...T.draft,tracks:T.draft.tracks.map(row=>row.key===t.key?t:row)}});
        }
      }
      const target=fileTarget(t);
      const identity=fileKey(target)+'\n'+(target.duration||0);
      const old=copies.get(identity)||localCopy(have,t)||localCopy(have,target);
      if (old && S.tracks.has(old.id)) { ids.set(t.key,old.id);finish(b,t,'exists');continue; }
      // Свой файл уже послушали и выбрали сами, проверять его семь секунд незачем.
      const mine=T.personal?.get(t.key)?.file;
      if (mine) {
        b.stage='write';
        emit();
        const r=await addFiles([mine],null,{...T.personal.get(t.key),title:t.title,artist:t.artist});
        const copy=S.tracks.get(r?.ids?.[0]) || (r?.duplicates && library().find(x=>x.size===mine.size && x.fileName===mine.name));
        if (r?.full) { b.stopped=true;b.why='На устройстве кончилось место.';break; }
        if (copy) {
          if (!copy.song) updateTrack(copy.id,{song:songId(t),at:Date.now()});
          ids.set(t.key,copy.id);copies.set(identity,copy);
        }
        finish(b,t,copy?'saved':'error');
        continue;
      }
      if (/^YouTube · [\w-]{11}$/.test(t.title)) { finish(b,t,navigator.onLine?'metadata':'offline');continue; }
      if (!target.artist) { finish(b,t,'noArtist');continue; }
      if (misses.has(identity) || (skipPast && past.has(t.key))) { finish(b,t,'manual');continue; }
      if (!navigator.onLine) { b.stopped=true;b.why='Пропала сеть.';break; }
      if (!found.has(t.key)) await rested(b,sources,health);
      if (b.stopped) break;
      if (b.silent) { b.stopped=true;b.why='Каталоги не отвечают. Продолжи позже: проверенные песни второй раз искать не буду.';break; }
      b.stage='find';
      try {
        const held=found.get(t.key);
        if (held) b.abort=held.abort;
        const checked=b.checked, errors=b.errors;
        const report=(key,error)=>{
          const first=!checked.has(key);
          checked.add(key);
          if (error) { errors.add(key);b.issues.add(key); }
          else if (sources.remote.includes(key)) b.rests=0;
          if (first && b.checked===checked && b.stage==='find' && (checked.size%4===0 || checked.size===b.count)) emit();
        };
        const files=held?.files || findRecordings(t,{health,sources,signal:b.abort.signal,report,saved:S.onlineTracks});
        let next=held?.next || await files.next(), copy, state='manual', later=false;
        for (;!next.done && !b.stopped && !b.skip;next=await files.next()) {
          const file=next.value;
          copy=savedHere(file);
          if (copy) { state='exists';break; }
          if (b.attempt>=4) break;
          if (musicOn() && !held) { found.set(t.key,{files,next,abort:b.abort});b.found=found.size;todo.push(t);later=true;break; }
          while (musicOn() && !b.stopped && !b.skip) {
            if (b.stage!=='pause') { b.stage='pause';emit(); }
            await wait(500);
          }
          if (b.stopped || b.skip) break;
          state='error';
          Object.assign(b,{attempt:b.attempt+1,source:file.source,left:7});
          // Запоминаем только проверенную страницу автора или лейбла. Если сеть не даст
          // загрузить MP3, останется переход к кнопке автора.
          if (Object.hasOwn(artistSources,file.source) && artistSources[file.source].valid(file)) {
            b.pages.set(t.key,{page:file.page,source:file.source});
          }
          try {
            if (!await preview(b,file) || b.stopped || b.skip) continue;
            b.stage='write';
            emit();
            await download(b.player);
            copy=savedHere(file);
            if (copy) { state='saved';break; }
            if (b.player.saveCancelled) { b.stopped=true;break; }
            if (['full','busy'].includes(b.player.saveFailure)) { b.stopped=true;patch({error:b.player.saveError});break; }
          } finally { release(b);b.stage='find';emit(); }
        }
        if (later) continue;
        await files.return?.();
        if (copy) { ids.set(t.key,copy.id);copies.set(identity,copy); }
        else if (b.stopped) break;
        else if (b.skip) state='skip';
        else if (state==='manual') {
          if (!navigator.onLine) state='offline';
          else if (sources.remote.length && sources.remote.every(k=>errors.has(k))) state='unavailable';
          else { if (!errors.size) misses.add(identity);await wait(200); }
        }
        finish(b,t,state);
      } catch { if (!b.stopped) finish(b,t,'error'); }
      finally { release(b); }
    }
  } finally {
    release(b);
    for (const x of found.values()) x.abort.abort();
    try {
      if (ids.size) {
        const current=S.albums.find(a=>a.playlistId===list.id);
        const a=current || {id:crypto.randomUUID(),playlistId:list.id,name:list.title,ids:[],created:Date.now(),cover:0};
        await saveAlbum({...a,ids:albumOrder(T.draft||list,a.ids,ids,S.tracks)});
      }
    } catch { patch({error:'Файлы остались в «Треках». Не удалось собрать альбом.'}); }
    const none=new Set([...past].filter(k=>!ids.has(k)));
    for (const t of tracks) b.status.get(t.key)==='manual' || (b.status.get(t.key)==='artist' && !b.pages.has(t.key)) ? none.add(t.key) : ids.has(t.key) && none.delete(t.key);
    S.checked={...S.checked,[list.id]:{at:Date.now(),from,none:[...none]}};
    saveKv('checked');
    const failed=tracks.filter(t=>!['saved','exists'].includes(b.status.get(t.key)));
    job=null;
    S.playlistBusy=false;
    patch({busy:'',progress:null,result:{...b,none:failed.filter(t=>b.status.get(t.key)==='manual').length,failed:failed.map(t=>t.key)}});
  }
}
