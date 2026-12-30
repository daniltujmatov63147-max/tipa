import { S, emit } from './store.js';
import { validTrack } from './search-core.js';

let pending;
function loadAPI() {
  if (globalThis.YT?.Player) return Promise.resolve(globalThis.YT);
  if (!pending) pending=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const before=window.onYouTubeIframeAPIReady;
    const finish=ok=>{
      clearTimeout(timer);
      if (window.onYouTubeIframeAPIReady===ready) window.onYouTubeIframeAPIReady=before;
      script.onerror=null;
      if (ok) resolve(window.YT);
      else {script.remove();reject(Error('YouTube')); }
    };
    const ready=()=>{finish(!!window.YT?.Player);before?.();};
    const timer=setTimeout(()=>finish(!!window.YT?.Player),10000);
    window.onYouTubeIframeAPIReady=ready;
    script.async=true;
    script.src='https://www.youtube.com/iframe_api';
    script.onerror=()=>finish(false);
    document.head.append(script);
  }).finally(()=>{pending=null;});
  return pending;
}

const errors={
  2:'Не удалось распознать видео. Проверь ссылку.',
  5:'Браузер не смог открыть видео YouTube.',
  100:'Автор удалил видео или ограничил к нему доступ.',
  101:'Автор запретил просмотр на других сайтах.',
  150:'Автор запретил просмотр на других сайтах.',
  153:'YouTube не видит адрес сайта. Проверь настройки браузера и открой Hollow по HTTP или HTTPS.',
};

// Аудио остаётся в официальном виджете. Вкладка общается с ним только
// через API управления видимым плеером. Развёрнутый и компактный режимы
// используют один и тот же iframe. При смене режима он не перезагружается.
export function mountYouTube(p,host) {
  const song=p.track, yt=p.youtube;
  if (!host || !yt || song.source!=='youtube' || !validTrack(song)) return;
  let alive=true, api, visible=false, observer, ready=false, attempted=false;
  const live=()=>alive && p===S.onlinePlayer && !p.controller.signal.aborted;
  const set=fields=>{if (live()) {Object.assign(p,fields);emit();}};
  const frame=document.createElement('iframe');
  const url=new URL(song.stream);
  url.search=new URLSearchParams({enablejsapi:'1',playsinline:'1',controls:'1',origin:location.origin,
    ...(yt.position>1 && {start:String(Math.floor(yt.position))})});
  frame.title='YouTube · '+song.title;
  frame.referrerPolicy='strict-origin-when-cross-origin';
  frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
  frame.allowFullscreen=true;
  frame.src=url.href;
  host.replaceChildren(frame);
  set({hint:'Открываю YouTube…',loading:true});
  const manual=()=>{if (!p.problem) set({hint:'Нажми ▶ в плеере YouTube.',loading:false,playing:false});};
  const safePlay=()=>{
    if (!live() || p.problem || !ready || !visible || document.hidden || attempted) return;
    attempted=true;
    if (yt.autostart===false) return manual();
    try {api.playVideo();} catch {manual();}
  };
  const pause=()=>{try {api?.pauseVideo?.();} catch {}};
  const check=()=>{
    if (!live()) return;
    if (document.hidden || !visible) {if (ready) pause();return;}
    safePlay();
  };
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pagehide',pause);
  if (typeof IntersectionObserver==='function') {
    observer=new IntersectionObserver(([entry])=>{visible=entry.intersectionRatio>0.5;check();},{threshold:[0,0.51,1]});
    observer.observe(frame);
  } else {
    visible=false; // В старом браузере остаются стандартные кнопки самого виджета.
  }
  const timer=setTimeout(()=>{if (!ready && !p.problem) manual();},11500);
  const events={
    onReady:e=>{
      if (!live() || p.problem) return;
      ready=true;api=e.target;clearTimeout(timer);
      set({loading:false,hint:'Нажми ▶ для прослушивания.'});
      safePlay();
    },
    onAutoplayBlocked:manual,
    onStateChange:e=>{
      if (!live() || p.problem) return;
      if (e.data===1) {
        if (document.hidden || observer && !visible) {pause();return;}
        attempted=true;
        set({hint:'',loading:false,playing:true});
      } else if (e.data===2) set({playing:false,loading:false,hint:'Пауза'});
      else if (e.data===3) set({loading:true,hint:'Загрузка…'});
      else if (e.data===0) {
        yt.position=0;
        set({playing:false,loading:false,hint:'Запись закончилась'});
        if (visible && !document.hidden) yt.ended();
      }
    },
    onError:e=>{
      if (!live()) return;
      clearTimeout(timer);
      set({playing:false,loading:false,hint:'',problem:errors[e.data] || 'YouTube не разрешил воспроизведение этой записи.'});
    },
  };
  loadAPI().then(YT=>{
    if (live()) api=new YT.Player(frame,{events});
  }).catch(()=>{if (!p.problem) manual();});
  yt.toggle=()=>{
    if (!live() || !ready || !api) {manual();return;}
    if (p.playing) pause();
    else if (!document.hidden && visible) { try { api.playVideo(); } catch { manual(); } }
  };
  yt.time=()=>{ try {return ready && api.getCurrentTime?.() || 0;} catch {return 0;} };
  yt.seek=sec=>{ try {if (ready) api.seekTo(sec,true);} catch {} };
  const unmount=()=>{
    if (!alive) return;
    alive=false;
    observer?.disconnect();
    document.removeEventListener('visibilitychange',check);
    window.removeEventListener('pagehide',pause);
    p.controller.signal.removeEventListener('abort',unmount);
    clearTimeout(timer);
    yt.autostart=p.playing || (!ready && !p.problem);
    try {yt.position=api?.getCurrentTime?.() || 0;} catch {}
    pause();
    try {api?.destroy?.();} catch {}
    frame.remove();
    yt.toggle=null;
    p.playing=p.loading=false;
    if (S.onlinePlayer===p) emit();
  };
  p.controller.signal.addEventListener('abort',unmount,{once:true});
  return unmount;
}
