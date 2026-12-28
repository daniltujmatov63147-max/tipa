import { appleLink } from './search-catalog.js';

// MusicKit JS 3 воспроизводит запись в своей сессии. Hollow управляет
// только транспортом. Адрес потока и аудиоданные плееру не передаются.
const SDK = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
const denied = 'Для полного воспроизведения войди в Apple Music с активной подпиской.';
const unavailable = 'Полная запись недоступна в Apple Music. Проверь подписку и регион.';
let loading, music, active, session=0, queue=Promise.resolve();

function loadSDK() {
  if (globalThis.MusicKit?.configure) return Promise.resolve(globalThis.MusicKit);
  if (!loading) loading = new Promise((resolve,reject)=>{
    const node=document.createElement('script');
    const finish=ok=>{
      clearTimeout(timer);
      document.removeEventListener('musickitloaded',ready);
      node.onerror=null;
      if (ok) resolve(globalThis.MusicKit);
      else {
        node.remove();
        reject(Error('Не удалось загрузить MusicKit. Проверь соединение и настройки браузера.'));
      }
    };
    const ready=()=>finish(!!globalThis.MusicKit?.configure);
    const timer=setTimeout(()=>finish(false),18000);
    document.addEventListener('musickitloaded',ready);
    node.onerror=()=>finish(false);
    node.async=true;
    node.src=SDK;
    document.head.append(node);
  }).finally(()=>{loading=null;});
  return loading;
}

export function appleReady() {
  return !!music?.isAuthorized && music.hasMusicSubscription!==false;
}

export async function configureApple(token) {
  const developerToken=typeof token==='string' ? token.trim() : '';
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(developerToken) || developerToken.length>8192)
    throw Error('Укажи токен разработчика MusicKit для сайта. Закрытый ключ вводить нельзя.');
  const version=++session;
  active?.remove();
  music=null;
  const kit=await loadSDK();
  if (version!==session) return false;
  try {
    const instance=await kit.configure({ developerToken, app:{name:'Hollow Music',build:'1.0.0'} });
    if (version!==session) return false;
    music=instance || kit.getInstance();
    if (!music) throw Error();
    return appleReady();
  } catch { throw Error('Не удалось настроить MusicKit. Проверь токен разработчика и адрес сайта.'); }
}

// Вызывать непосредственно при нажатии, когда SDK уже загружен.
export async function authorizeApple() {
  if (!music) throw Error('Сначала настрой MusicKit.');
  const version=session;
  try { await music.authorize(); }
  catch { throw Error('Вход в Apple Music не завершён. Разреши всплывающие окна и повтори вход.'); }
  if (version!==session || !appleReady()) throw Error(denied);
  return true;
}

export async function disconnectApple() {
  session++;
  const previous=music;
  active?.remove();
  music=null;
  try { await previous?.unauthorize(); }
  catch { throw Error('Hollow отключён. Выйти из учётной записи в MusicKit не удалось.'); }
}

const playState=(code,name)=>code===name ||
  (code!=null && code===globalThis.MusicKit?.PlaybackStates?.[name]);
const ignore=()=>{};
function silence(m) {
  try { Promise.resolve(m.pause()).catch(ignore); } catch {}
}

export function createAppleAudio(track) {
  if (!appleReady()) throw Error(denied);
  const link=appleLink(track?.page), ref=track?.id || link?.id;
  if (!/^apple:[1-9]\d{0,14}$/.test(ref) || (link && link.id!==ref) || (track.source && track.source!=='apple'))
    throw Error('Проверь ссылку на песню Apple Music.');
  active?.remove();
  const id=ref.slice(6), m=music, audio=new EventTarget();
  active=audio;
  let loaded=false, started=false, wanted=false, paused=true, ended=false, seeking=false;
  let duration=Number(track.duration)||0, position=0, problem=null, pending;
  const emit=name=>audio.dispatchEvent(new Event(name));
  const live=()=>active===audio && music===m;
  const setPaused=value=>{
    if (value===paused) return;
    paused=value;
    emit(value ? 'pause' : 'playing');
  };
  const fail=()=>{
    if (!live() || problem) return;
    problem=Error(unavailable);
    wanted=false;
    silence(m);
    setPaused(true);
    emit('error');
  };
  function checkAccess() {
    const item=m.nowPlayingItem;
    if (!appleReady() || item?.isPreviewOnly===true || item?.isPreview===true || m.previewOnly===true ||
        (m.currentPlaybackDuration>0 && m.currentPlaybackDuration<=90 &&
          Math.max(track.duration||0,(item?.attributes?.durationInMillis||0)/1000)>m.currentPlaybackDuration+5))
      throw Error(unavailable);
  }
  const time=()=>{
    if (!live() || !loaded || problem || ended) return;
    try { checkAccess(); } catch { return fail(); }
    const seconds=m.currentPlaybackDuration;
    if (Number.isFinite(seconds) && seconds>0 && seconds!==duration) {
      duration=seconds;
      emit('durationchange');
    }
    if (Number.isFinite(m.currentPlaybackTime)) position=m.currentPlaybackTime;
    emit('timeupdate');
  };
  const state=e=>{
    if (!live() || !loaded || problem || ended) return;
    const code=e?.state ?? m.playbackState;
    if (playState(code,'playing')) {
      if (!wanted) return silence(m);
      time();
      if (!problem) { started=true;setPaused(false); }
    } else if (playState(code,'paused') || playState(code,'stopped')) {
      setPaused(true);
    } else if (started && (playState(code,'ended') || playState(code,'completed'))) {
      ended=true;
      wanted=started=false;
      position=duration || position;
      setPaused(true);
      emit('timeupdate');
      emit('ended');
    } else if (playState(code,'waiting') || playState(code,'stalled')) emit('waiting');
  };
  const auth=()=>{if (!appleReady()) fail();};
  const events=[['playbackStateDidChange',state],['playbackTimeDidChange',time],
    ['playbackDurationDidChange',time],['playbackError',fail],['authorizationStatusDidChange',auth]];
  events.forEach(([name,fn])=>m.addEventListener(name,fn));

  // У MusicKit общая очередь. При быстрых переключениях предыдущий setQueue
  // должен завершиться до нового, даже если его плеер уже был закрыт.
  audio.play=()=>{
    if (!live()) return Promise.reject(new DOMException('Плеер закрыт','AbortError'));
    if (problem) return Promise.reject(problem);
    wanted=true;
    if (pending) return pending;
    if (!paused) return Promise.resolve();
    pending=queue.then(async()=>{
      if (!live() || !wanted) return;
      if (!appleReady()) throw Error(denied);
      if (!loaded || ended) {
        loaded=ended=started=false;
        position=0;
        const result=await m.setQueue({song:id});
        if (!live() || !wanted) return;
        if (result?.items?.length===0 || m.queue?.items?.length===0) throw Error(unavailable);
        checkAccess();
        loaded=true;
        emit('loadedmetadata');
        emit('durationchange');
      }
      if (!live() || !wanted) return;
      await m.play();
      if (!live() || !wanted) { silence(m);return; }
      checkAccess();
      if (m.isPlaying===true || playState(m.playbackState,'playing')) state({state:'playing'});
    }).catch(e=>{
      if (!live() || !wanted) return;
      if (e?.name==='NotAllowedError') throw e;
      fail();
      throw problem;
    }).finally(()=>{pending=null;});
    queue=pending.catch(ignore);
    return pending;
  };
  audio.pause=()=>{
    if (!live()) return;
    wanted=false;
    if (loaded && !ended) silence(m);
    setPaused(true);
  };
  audio.remove=()=>{
    if (!live()) return;
    active=null;
    wanted=false;
    events.forEach(([name,fn])=>m.removeEventListener(name,fn));
    if (loaded && !ended) silence(m);
    paused=true;
  };
  audio.removeAttribute=name=>{if (name==='src') audio.remove();};
  audio.load=audio.setAttribute=ignore;
  Object.defineProperties(audio,{
    duration:{get:()=>duration}, paused:{get:()=>paused}, ended:{get:()=>ended},
    readyState:{get:()=>!loaded ? 0 : started ? 4 : 1}, seeking:{get:()=>seeking},
    error:{get:()=>problem}, currentSrc:{value:''}, played:{value:{length:0}},
    muted:{get:()=>m.volume===0},
    volume:{get:()=>m.volume ?? 1,set:v=>{if (live() && Number.isFinite(v)) m.volume=Math.min(1,Math.max(0,v));}},
    currentTime:{get:()=>position,set:v=>{
      if (!live() || !loaded || !Number.isFinite(v) || problem) return;
      seeking=true;
      const target=Math.min(duration||Infinity,Math.max(0,v));
      Promise.resolve().then(()=>live() && m.seekToTime(target)).then(()=>{
        if (!live()) return;
        position=target;
        seeking=false;
        emit('seeked');
        emit('timeupdate');
      },()=>{seeking=false;fail();});
    }},
  });
  return audio;
}
