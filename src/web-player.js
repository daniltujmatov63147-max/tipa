import { S, emit, library, toast, saveKv, updateTrack } from './store.js';
import * as db from './db.js';
import * as local from './player.js';
import { stopPreview } from './preview.js';
import { createSearch, available, FILES, listened, fingerprint, validTrack, LABELS } from './search-core.js';
import { refreshAudius } from './search-audius.js';
import { queryFor, indexLocal, localCopy } from './playlist-model.js';
import { fullTrack, findRecording, playlistEntry, setOrder, stepIndex } from './online-plan.js';
import { attachMotion } from './online-motion.js';
import { appleReady, createAppleAudio } from './apple-player.js';
import { loudness } from './gain.js';
import { albumEnd } from './queue.js';
import { notePlayed } from './journal.js';
import { artwork } from './catalog-tools.js';

let openWidget = ()=>{};
export const onWidget = f => { openWidget=f; };
export const web = () => S.onlinePlayer?.native ? S.onlinePlayer : null;
export const playable = t => t?.source==='youtube' ? validTrack(t) : fullTrack(t,appleReady());
export const activeTrack = t => !!web() && [web().track.id,web().requested.id].includes(t.id);
export const webName = p => p.track.deviceId ? 'На устройстве' : LABELS[p.track.source] || 'Hollow Music';
const live = p => web()===p;
let deck;
const getDeck = () => {
  // Один элемент на всю очередь. Повторно разрешать звук в Safari не нужно.
  if (!deck) {
    deck=new Audio();
    deck.setAttribute('playsinline','');
    deck.hidden=true;
    document.body.append(deck);
  }
  return deck;
};

function release(p) {
  p.controller.abort();
  clearTimeout(p.timer);
  p.motion?.stop();
  if (p.audio) {
    p.audio.pause();
    p.audio.removeAttribute('src');
    p.audio.removeAttribute?.('crossorigin');
    p.audio.load();
  }
  if (p.blob) URL.revokeObjectURL(p.blob);
}

function stop(p) {
  if (!live(p)) return;
  S.onlinePlayer=null;
  release(p);
  p.session.guide?.closed();
  local.lockButtons();
  local.refreshMetadata();
  emit();
}

function problem(p, message) {
  if (!live(p) || p.problem) return;
  clearTimeout(p.timer);
  p.controller.abort();
  if (!p.saved && (!navigator.onLine || p.session.guest) && leaveOnline(p)) return;
  p.hint='';
  p.problem=message;
  p.loading=p.playing=false;
  p.audio?.pause();
  p.motion?.stop();
  // При автопереходе не останавливаем весь список из-за одного пропуска.
  // После трёх ошибок ждём пользователя, исключая бесконечные повторы.
  if (p.session.guide) { emit();return; } // в общей комнате решает она
  p.session.onLost?.(p.requested);
  const next=stepIndex(p.session,1);
  if (p.automatic && navigator.onLine && next>p.session.index && (p.automatic<3 || p.session.quiet)) {
    if (!p.session.quiet) toast('«'+p.requested.title+'» недоступен. Перехожу к следующему треку.');
    change(p.session,next,p.expanded,p.automatic+1);
    return;
  }
  if (!p.session.quiet) p.expanded=true;
  emit();
}

// Гость: онлайн-песня внутри обычной очереди. Доиграла или не открылась, и музыка с устройства идёт дальше.
function guestDone(p) {
  const back=p.session.guest;
  if (!back || !live(p)) return false;
  const open=p.expanded;
  stop(p);
  if (open) local.hooks.show(true);
  back();
  return true;
}
local.hooks.guest=(t,back)=>{
  playOnline(t,[t],S.ctx?.title || 'Очередь',true);
  const p=web();
  if (!p) return back();
  p.session.guest=back;
  p.expanded=!!document.querySelector('.sheet.full');
};
export const canNext=p=>!!p.session.guest || !!p.session.guide || stepIndex(p.session,1)>=0;

const copyOf=t=>t.deviceId ? S.tracks.get(t.deviceId) : localCopy(indexLocal(library()),t);
/* Интернет пропал. Есть эта песня файлом: продолжаем её с той же секунды. Нет: берём ближайшую из очереди, которая есть,
   а если в очереди таких нет, играем музыку с устройства. */
export function leaveOnline(p=web()) {
  if (!p || !live(p) || p.blob || p.leaving || p.session.guide) return false;
  const s=p.session;
  if (copyOf(p.requested)) {
    const at=p.audio?.currentTime || p.youtube?.position || 0;
    toast('Нет интернета. Продолжаю с устройства');
    change(s,s.index,p.expanded,1);
    const now=web();
    now.saved=true;now.resumeAt=at;
    return true;
  }
  if (s.guest) { toast('Нет интернета, играю дальше');return guestDone(p); }
  const n=s.order.length;
  for (let k=1;k<n;k++) {
    const i=s.index+k;
    if (i>=n && s.repeat!=='all') break;
    if (copyOf(s.list[s.order[i%n]])) {
      toast('Нет интернета. Включаю следующую песню, которая есть на устройстве');
      change(s,i%n,p.expanded,1);
      return true;
    }
  }
  if (!S.tracks.size) return false;
  const open=p.expanded;
  p.leaving=true;
  stop(p);
  local.play([...S.tracks.keys()],{title:'Медиатека',shuffle:true});
  if (open) local.hooks.show(true);
  toast('Нет интернета. Играю музыку с устройства');
  return true;
}
// Ждём, пока звук кончится на самом деле: в запасе бывает ещё полминуты, а связь за это время часто возвращается.
let lostTimer;
const stuck=p=>p.playing || p.loading;
function watchLost() {
  clearTimeout(lostTimer);
  const p=web();
  if (navigator.onLine || !p || p.blob || !stuck(p)) return;
  const a=p.audio, dry=!a || a.readyState<3 || p.youtube;
  if (dry && ++p.dry>2) { leaveOnline(p);return; }
  if (!dry) p.dry=0;
  lostTimer=setTimeout(watchLost,1000);
}
addEventListener('offline',()=>{ const p=web();if (p) p.dry=0;watchLost(); });

/** Песню в очередь онлайн-плеера: next, now, end, album. */
export function addOnline(t,how) {
  const p=web(), s=p?.session;
  if (!s) return;
  const at=how==='end' ? s.order.length : how==='album' ? albumEnd(s.order.map(i=>({id:i})),s.index,i=>s.list[i],()=>false,false) : s.index+1;
  s.list.push({...t,key:'added:'+Math.random().toString(36).slice(2)});
  s.order.splice(at,0,s.list.length-1);
  if (how==='now') return change(s,at,p.expanded);
  toast({next:'Сыграет следующим',end:'Добавлено в конец очереди',album:'Сыграет после этого альбома'}[how]);
  emit();
}

function updateDuration(p) {
  const d=p.audio?.duration;
  if (Number.isFinite(d) && d>0) p.duration=d;
}

function timeState(p) {
  const a=p.audio;
  if (!a || !live(p)) return;
  try {
    if (p.duration>0) navigator.mediaSession?.setPositionState({duration:p.duration,
      position:Math.min(p.duration,Math.max(0,a.currentTime)),playbackRate:1});
  } catch {}
}

function displayMetadata(p) {
  const ms=navigator.mediaSession;
  if (!ms || !globalThis.MediaMetadata) return;
  const t=p.track, art=artwork(t.art);
  try {
    ms.metadata=new MediaMetadata({title:t.title, artist:t.artist, album:t.album || p.session.title,
      artwork:[{src:art || new URL('hollow-512.png',location.href).href}]});
  } catch {}
}

function start(p) {
  if (!live(p) || !p.audio || p.problem) return;
  const a=p.audio;
  if (a.ended) (p.own || p).seek(0);
  p.loading=true;
  emit();
  clearTimeout(p.timer);
  p.timer=setTimeout(()=>{if (p.loading) problem(p,'Источник долго не отвечает. Повтори попытку или выбери другую запись.');},25000);
  const attempt=++p.attempt;
  const failed=e=>{
    if (!live(p) || attempt!==p.attempt || p.problem) return;
    if (e.name==='NotAllowedError' || e.name==='AbortError') {
      clearTimeout(p.timer);
      p.loading=p.playing=false;
      p.hint='Нажми ▶, чтобы продолжить';
      emit();
    } else problem(p,p.apple?'Apple Music не открыл трек. Проверь подписку и доступ к записи.':'Запись недоступна. Попробуй другую версию.');
  };
  try { a.play().catch(failed); } catch (e) { failed(e); }
}

function bindAudio(p,track,url) {
  if (!live(p)) return;
  p.track=track;
  p.duration=track.duration||0;
  p.apple=track.source==='apple';
  const a=p.audio=p.apple ? createAppleAudio(track) : getDeck();
  p.volume();
  if (!p.apple) attachMotion(p);
  const on=(event,callback)=>a.addEventListener(event,()=>{ if (live(p) && !p.problem) callback(); },{signal:p.controller.signal});
  let retried=false, last=0, heard=0, counted=false;
  on('error',()=>{
    if (!p.apple && !retried && a.crossOrigin==='anonymous') {
      retried=true;
      p.motion?.stop();
      a.removeAttribute('crossorigin');
      a.src=url;
      start(p);
      return;
    }
    problem(p,p.apple ? 'Полная версия недоступна. Проверь подключение Apple Music и подписку.' : 'Не удалось воспроизвести запись целиком. Проверь сеть или выбери другую версию.');
  });
  const duration=()=>{
    updateDuration(p);
    if (p.resumeAt) { try { a.currentTime=Math.min(p.resumeAt,(p.duration||p.resumeAt)-1); } catch {} p.resumeAt=0; }
    timeState(p);emit();
  };
  on('loadedmetadata',duration);
  on('durationchange',duration);
  on('playing',()=>{
    clearTimeout(p.timer);
    p.loading=false;p.playing=true;p.hint='';
    last=a.currentTime;
    updateDuration(p);
    local.lockButtons();
    displayMetadata(p);
    timeState(p);
    emit();
  });
  on('pause',()=>{
    if (a.ended) return;
    p.playing=p.loading=false;
    timeState(p);
    emit();
  });
  on('seeked',()=>{last=a.currentTime;timeState(p);});
  on('waiting',()=>{ if (!navigator.onLine) { p.dry=0;watchLost(); } });
  on('timeupdate',()=>{
    if (S.sleep) { local.sleepTick();p.volume(); }
    const now=a.currentTime, dt=now-last;
    last=now;
    if (p.playing && !a.seeking && !a.muted && a.volume>0 && dt>0 && dt<=2) heard+=dt;
    if (!p.heard && track.download && listened(a,track)) {
      p.heard=fingerprint(track);
      emit();
    }
    if (!counted && p.duration>0 && heard>=Math.min(240,p.duration/2)) {
      counted=true;
      if (track.deviceId) {
        const t=S.tracks.get(track.deviceId);
        if (t) updateTrack(t.id,{plays:(t.plays||0)+1,lastPlayed:Date.now()});
      } else {
        S.onlineStats[track.id]={plays:(S.onlineStats[track.id]?.plays||0)+1,lastPlayed:Date.now()};
        saveKv('onlineStats');
      }
      notePlayed(track);
      emit();
    }
  });
  on('ended',()=>{
    if (track.download && listened(a,track)) p.heard=fingerprint(track);
    p.playing=p.loading=false;
    if (local.sleepEnds(p)) { timeState(p);local.sleepNow();return; }
    if (p.session.guide) { emit();p.session.guide.ended();return; }
    if (guestDone(p)) return;
    const i=stepIndex(p.session,1,true);
    if (i<0) { heard=last=0;counted=false;timeState(p);emit();return; }
    change(p.session,i,p.expanded,1);
  });
  if (!p.apple) a.src=url;
  displayMetadata(p);
  if (p.session.guide && !p.session.guide.wants()) { p.loading=false;emit(); } else start(p);
}

// Проверяем только полные записи. Совпадения по одному названию недостаточно.
async function resolve(p) {
  const {requested:t,controller:{signal},session:s}=p;
  const direct=playable(t);
  const copy=t.deviceId ? S.tracks.get(t.deviceId) :
    (!direct || p.saved || !navigator.onLine ? localCopy(indexLocal(library()),t) : null);
  if (copy) {
    const blob=await db.get('files',copy.id);
    if (!live(p) || p.problem) return;
    if (blob) {
      p.blob=URL.createObjectURL(blob);
      bindAudio(p,playlistEntry(t,null,copy),p.blob);
      return;
    }
  }
  if (!navigator.onLine) return leaveOnline(p) || problem(p,'Нет сети. Открой скачанную запись в медиатеке.');
  if (direct && t.source==='youtube') {
    // Только штатный видимый плеер YouTube. URL виджета не передаётся в Audio.
    p.youtube={position:p.resumeAt || 0, autostart:!s.guide || s.guide.wants(), ended:()=>{
      if (!live(p) || document.hidden) return;
      if (local.sleepEnds(p)) { local.sleepNow();return; }
      if (s.guide) return s.guide.ended();
      if (guestDone(p)) return;
      const i=stepIndex(s,1,true);
      if (i>=0) change(s,i,p.expanded,1);
    }};
    p.loading=false;
    emit();
    return;
  }
  if (direct) return bindAudio(p,t,t.stream);
  p.hint='Ищу полную запись…';
  p.timer=setTimeout(()=>problem(p,'Поиск занял слишком много времени. Повтори попытку.'),16000);
  const found=track=>{
    if (!track || !live(p) || p.problem) return false;
    clearTimeout(p.timer);
    p.hint='';
    bindAudio(p,track,track.stream);
    return true;
  };
  if (t.source==='audius' && found(await refreshAudius(t,signal))) return;
  if (!live(p) || p.problem) return;
  if (found(findRecording([...s.candidates,...S.onlineTracks],t,appleReady()))) return;
  if (t.artist && t.title) {
    const search=createSearch(undefined,7500);
    const keys=['audius',...FILES,...(appleReady()?['apple']:[])].filter(available);
    const lookup=new AbortController();
    const cancel=()=>lookup.abort();
    signal.addEventListener('abort',cancel,{once:true});
    try {
      await search(queryFor(t),keys,(_,result)=>{
        if (!p.audio && found(findRecording(result.tracks,t,appleReady()))) cancel();
      },lookup.signal);
    } finally { signal.removeEventListener('abort',cancel); }
    if (p.audio || !live(p)) return;
  }
  // Полной записи нет. Если песню выбрал сам, открываем официальный плеер площадки.
  if (!p.automatic && !s.guide && !s.quiet && ['spotify','soundcloud'].includes(t.source) && validTrack(t)) {
    stop(p);
    openWidget(t);
    toast('Полной записи для Hollow нет, открыл плеер «'+LABELS[t.source]+'»');
    return;
  }
  problem(p,t.source==='apple' && !appleReady() ?
    'Apple Music требует подписку. Попробуй найти эту запись на YouTube.' :
    'Полной записи для плеера Hollow не нашлось. Можно выбрать другую версию.');
}

function change(s,i,expanded,automatic=0) {
  if (i<0 || i>=s.order.length) return;
  const prev=web();
  if (prev) release(prev);
  const t=s.list[s.order[i]];
  s.index=i;
  const p=S.onlinePlayer={
    native:true,track:t,requested:t,session:s,expanded,automatic,loading:true,playing:false,
    controller:new AbortController(),attempt:0,problem:'',hint:'',duration:t.duration||0,heard:'',
    close:()=>stop(p),
    toggle:()=>{
      if (!live(p)) return;
      if (p.problem) return change(s,s.index,p.youtube?p.expanded:true);
      if (p.youtube) return p.youtube.toggle?.();
      if (!p.audio) return;
      p.automatic=0;
      if (p.playing || !p.audio.paused) { p.attempt++;p.audio.pause();p.playing=p.loading=false;emit(); }
      else start(p);
    },
    volume:()=>{
      if (!p.audio) return;
      try {p.audio.volume=loudness(S.volume)*local.sleepLevel(p);if (!p.apple) p.audio.muted=S.volume<=0;} catch {}
    },
    seek:sec=>{
      if (!live(p) || !p.audio || !Number.isFinite(sec)) return;
      try {p.audio.currentTime=Math.max(0,Math.min(sec,p.duration||sec));timeState(p);emit();}
      catch {toast('Перемотка пока недоступна');}
    },
    more:()=>s.guest ? S.queue.length>S.qi+1 : s.index+1<s.order.length,
    prev:force=>{if (live(p)) {
      const i=stepIndex(s,-1);
      if ((p.audio?.currentTime>4 && force!==true) || i<0) p.seek(0);else change(s,i,p.expanded);
    }},
    next:()=>{if (live(p) && !guestDone(p)) change(s,stepIndex(s,1),p.expanded);},
    jump:i=>{if (live(p)) change(s,i,p.expanded);},
    shuffle:()=>{setOrder(s,!s.shuffle);emit();},
    repeat:()=>{s.repeat=({off:'all',all:'one',one:'off'})[s.repeat];emit();},
  };
  if (s.guide) steer(p,s.guide);
  emit();
  resolve(p).catch(()=>problem(p,'Не удалось открыть полную запись. Выбери другую версию или повтори попытку.'));
}

// Общая комната: кнопки плеера управляют ею, а own меняет звук только здесь.
function steer(p,guide) {
  const {toggle,seek}=p, yt=()=>p.youtube;
  p.own={
    ready:()=>!!(p.audio?.src || yt()?.toggle),
    at:()=>yt() ? yt().time?.() || 0 : p.audio?.currentTime || 0,
    play:()=>{ if (yt()) { if (!p.playing) toggle(); } else if (p.audio?.paused) start(p); },
    pause:()=>{ if (yt() ? p.playing : p.audio && !p.audio.paused) toggle(); },
    seek:sec=>yt() ? yt().seek?.(sec) : seek(sec),
    rate:x=>{ if (p.audio && !p.apple && p.audio.playbackRate!==x) p.audio.playbackRate=x; },
  };
  Object.assign(p,{toggle:guide.toggle,seek:guide.seek,next:()=>guide.step(1),prev:()=>guide.step(-1),
    shuffle:()=>{},repeat:()=>toast('Повтор в общей комнате не работает')});
}
export function playShared(t,guide) {
  if (!web()) S.onlinePlayer?.close();
  stopPreview();
  local.pauseForOnline();
  change({list:[t],title:'Слушаем вместе',order:[0],shuffle:false,repeat:'all',candidates:[t],guide},0,!!web()?.expanded);
}
// Онлайн-очередь, начатая на другом устройстве.
export function adoptOnline({list,index,title,shuffle,repeat,position}) {
  if (!web()) S.onlinePlayer?.close();
  stopPreview();
  local.pauseForOnline();
  change({list,title,order:list.map((_,i)=>i),shuffle,repeat,candidates:list},index,!!web()?.expanded);
  const p=web();
  if (p) p.resumeAt=position;
}
// Safari разрешает звук элементу, который хоть раз запустили из нажатия.
export function unlockSound() {
  const a=getDeck();
  if (web() || a.src) return;
  a.src='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
  a.play().catch(()=>{});
}

// Сессия живёт отдельно от локального диджея и не меняет его очередь.
// quiet: недоступные песни не открывают плеер на весь экран, список узнаёт о них через onLost.
export function playOnline(t,items=[t],title='Онлайн',playlist=false,{quiet=false,auto=0,onLost}={}) {
  if (!t || (!validTrack(t) && !['lookup','device'].includes(t.kind))) return;
  if (activeTrack(t) && web().session.title===title && (!playlist || t.key===web().requested.key)) {
    const p=web();
    p.expanded=!quiet;
    if (!p.playing && !p.loading) p.toggle();
    emit();return;
  }
  S.onlinePlayer?.close();
  stopPreview();
  local.pauseForOnline();
  const match=!playlist && !playable(t) ? findRecording(items,t,appleReady()) : null;
  const list=items.filter(x=>playable(x) || playlist && ['device','lookup','embed'].includes(x.kind));
  if (!list.includes(t)) {
    if (match) list[list.indexOf(match)]=t;
    else list.unshift(t);
  }
  change({list,title,order:list.map((_,i)=>i),shuffle:false,repeat:'off',candidates:items,quiet,onLost},list.indexOf(t),!quiet,auto);
}
