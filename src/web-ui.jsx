import { mountYouTube } from './youtube-player.js';
import { useState, useLayoutEffect, useRef } from 'preact/hooks';
import { S, emit } from './store.js';
import { web, webName, canNext } from './web-player.js';
import { useGestures, heartAt } from './gestures.js';
import { peek } from './peek.js';
import { appleReady, configureApple, authorizeApple, disconnectApple } from './apple-player.js';
import { validTrack, savable, LABELS } from './search-core.js';
import { download, savedHere, toggleSave, listen } from './discovery.js';
import { stepIndex } from './online-plan.js';
import { Artwork } from './catalog-ui.jsx';
import { Backdrop } from './backdrop.jsx';
import { Lazy, TrackCover, Ghost, Wave } from './ui.jsx';
import { RoomScene } from './rooms.jsx';
import { roomNow } from './room-list.js';
import * as I from './icons.jsx';

const ownerToken=()=>document.querySelector('meta[name="hollow-musickit"]')?.content.trim() || '';
let prepared=false;
export function AppleAccess() {
  const [token,setToken]=useState(''), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const ready=appleReady(), hosted=ownerToken();
  const act=async fn=>{
    if (busy) return;
    setError('');setBusy(true);
    try {
      if (fn===disconnectApple) {
        if (web()?.apple) web().close();
        prepared=false;
      }
      await fn();
    } catch (e) {setError(e.message);}
    finally {setBusy(false);emit();}
  };
  return <section class="music-access" id="music-access">
    <h2>Apple Music</h2>
    <p class="plain dim">{ready?'Аккаунт подключён. Доступные песни играют в Hollow.':
      'С активной подпиской можно слушать доступные треки целиком в плеере Hollow. Для остальных источников вход не нужен.'}</p>
    {ready ? <button class="link" disabled={busy} onClick={()=>act(disconnectApple)}>Отключить Apple Music</button>
    : prepared ? <button class="btn main" disabled={busy} onClick={()=>act(authorizeApple)}>Войти в Apple Music</button>
    : <form onSubmit={e=>{e.preventDefault();act(async()=>{
      await configureApple(hosted || token);
      setToken('');prepared=true;
    });}}>
      {!hosted && <>
        <label>Токен разработчика MusicKit для сайта
          <input type="password" autoComplete="off" placeholder="Токен для браузера" value={token} maxLength={8192}
            onInput={e=>setToken(e.currentTarget.value)} />
        </label>
        <p class="fine">Владелец сайта может настроить <a class="link" href="https://developer.apple.com/musickit/" target="_blank" rel="noopener noreferrer">MusicKit</a> для всех. Не вводи пароль Apple или закрытый ключ.</p>
      </>}
      <button class="btn" disabled={busy||!(hosted||token.trim())} type="submit">Подключить MusicKit</button>
    </form>}
    {busy && <p class="fine" role="status">Подключаюсь…</p>}
    {error && <p class="plain" role="alert">{error}</p>}
  </section>;
}

export function WebCover({t,big=false,p}) {
  const local=t.deviceId && S.tracks.get(t.deviceId);
  if (local?.cover) return <TrackCover t={local} class={big?'big':''}/>;
  return <span class={'cover web-cover'+(big?' big':'')}>
    <Ghost online={p}/><Artwork value={t.art}/>
  </span>;
}

export function WebQueue({p,hide}) {
  const s=p.session;
  return <>
    <h2>{s.title} · {s.order.length}</h2>
    <p class="plain dim">{s.shuffle?'Случайный порядок':'По порядку'} · {s.index+1} из {s.order.length}</p>
    <ul class="rows"><Lazy items={s.order.map((key,i)=>({key,i,t:s.list[key]}))}
      render={({key,i,t})=><li class="row" key={key}>
        <button class="row-main" aria-current={i===s.index?'true':undefined} onClick={()=>{if (i!==s.index) p.jump(i);hide();}} {...peek(t)}>
          <span class="web-number">{i===s.index && p.playing?<I.Play size={16}/>:i+1}</span>
          <span class="row-text"><b>{t.title}</b><span>{t.artist || LABELS[t.source] || 'Поиск записи'}</span></span>
        </button>
      </li>}/></ul>
  </>;
}

// У плеера постоянное место в дереве страницы. Даже перенос готового
// iframe в другой контейнер прерывает воспроизведение в ряде браузеров.
export function YouTubeNow({p,expand,covered,find,PlayButton}) {
  const box=useRef(), panel=useRef(), swipe=useRef();
  const [queue,setQueue]=useState(false);
  const t=p.track, s=p.session, compact=!p.expanded;
  const bookmarked=S.onlineTracks.some(x=>x.id===t.id);
  const collapse=()=>{setQueue(false);expand(false);};
  const open=()=>expand(true);
  useLayoutEffect(()=>{
    if (!covered) return mountYouTube(p,box.current);
  },[p,covered]);
  // Высота панели меняется при смене ориентации, импорте и появлении
  // уведомления об обновлении. Оставляем кнопки навигации доступными.
  useLayoutEffect(()=>{
    const screen=box.current.closest('.screen'), dock=screen.querySelector('.dock');
    const measure=()=>screen.style.setProperty('--yt-nav',Math.max(0,dock.offsetHeight-18)+'px');
    const observer=new ResizeObserver(measure);
    observer.observe(dock);
    measure();
    return ()=>{ observer.disconnect();screen.style.removeProperty('--yt-nav'); };
  },[]);
  useLayoutEffect(()=>{
    const el=panel.current;
    el.querySelector('.yt-now').scrollTop=0;
    if (compact) return;
    const back=document.activeElement;
    el.focus({preventScroll:true});
    return ()=>{ if (back?.isConnected) back.focus?.({preventScroll:true}); };
  },[compact]);
  useLayoutEffect(()=>{
    if (compact || covered) return;
    const key=e=>{
      if (e.key!=='Escape' || e.isComposing || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      if (queue) setQueue(false); else collapse();
    };
    addEventListener('keydown',key,true);
    return ()=>removeEventListener('keydown',key,true);
  },[compact,queue,covered]);
  const start=e=>{
    if (compact || e.target.closest('button,a,[data-nodrag]') || e.currentTarget.scrollTop>0) return;
    if (e.target.closest('.now-top')) e.currentTarget.setPointerCapture?.(e.pointerId);
    swipe.current={x:e.clientX,y:e.clientY,id:e.pointerId};
  };
  const end=e=>{
    const ref=swipe.current;
    swipe.current=null;
    if (ref?.id===e.pointerId && e.clientY-ref.y>56 && Math.abs(e.clientX-ref.x)<50) collapse();
  };
  const close=<button class="icon" aria-label="Остановить и закрыть плеер" onClick={p.close}><I.Close size={21}/></button>;
  return <div class={compact?'yt-docked':'sheet-wrap shown yt-sheet'} data-covered={covered?'':undefined}>
    <div class="scrim" onClick={collapse}/>
    <section ref={panel} tabIndex={-1} role={compact?'region':'dialog'} aria-modal={compact?undefined:'true'}
      aria-label={compact?'Мини-плеер YouTube':'Сейчас играет'} class={compact?'yt-window glass':'sheet full'}>
      <div class={'now web-now yt-now'+(queue?' yt-list-open':'')} data-scroll onPointerDown={start} onPointerUp={end} onPointerCancel={()=>{swipe.current=null;}}>
        <div class="now-top">
          {!compact && <>
            <button class="icon" aria-label="Свернуть" onClick={collapse}><I.Down/></button>
            <span>YouTube · {s.index+1} из {s.order.length}</span>
            {close}
          </>}
        </div>
        <div class="yt-stage" data-nodrag ref={box}/>
        {compact ? <div class="yt-compact-controls">
          <button class="icon yt-expand" aria-label="Развернуть плеер YouTube" title="Развернуть" onClick={open}><I.Down size={22}/></button>
          {close}
          <button class="yt-caption" aria-label={'Открыть плеер · '+t.title} onClick={open}>
            <span>YouTube</span>
            <b title={t.title}>{t.title}</b>
            <small>{p.problem?'Недоступно':p.loading?'Загрузка…':p.playing?t.artist:p.hint || t.artist}</small>
          </button>
          <PlayButton size={20} class="icon yt-toggle"/>
          <button class="icon yt-next" aria-label="Следующий" disabled={!canNext(p)} onClick={p.next}><I.Next size={21}/></button>
        </div> : queue ? <div class="yt-tracklist" data-nodrag>
          <button class="link" onClick={()=>setQueue(false)}><I.Back size={17}/>К плееру</button>
          <div class="yt-tracks" data-scroll><WebQueue p={p} hide={()=>setQueue(false)}/></div>
        </div> : <>
          <div class="now-title">
            <div><h2>{t.title}</h2><p>{t.channel || t.artist || 'YouTube'}</p></div>
            <button class={'icon'+(bookmarked?' lit':'')} aria-label={bookmarked?'Убрать из онлайн-медиатеки':'В онлайн-медиатеку'} aria-pressed={bookmarked}
              onClick={()=>toggleSave(t)}>{bookmarked?<I.Check size={26}/>:<I.Plus size={26}/>}</button>
          </div>
          <p class={'why'+(p.problem?' web-error':'')} role="status">{p.problem || p.hint || 'Сверни плеер, чтобы слушать и искать музыку.'}</p>
          <div class="now-controls">
            <button class={'icon'+(s.shuffle?' lit':'')} aria-label="Перемешать" aria-pressed={s.shuffle} disabled={s.order.length<2} onClick={p.shuffle}><I.Shuffle/></button>
            <button class="icon" aria-label="Предыдущий" disabled={stepIndex(s,-1)<0} onClick={p.prev}><I.Prev size={30}/></button>
            <button class="icon yt-queue" aria-label="Очередь" onClick={()=>setQueue(true)}><I.Queue size={27}/></button>
            <button class="icon" aria-label="Следующий" disabled={!canNext(p)} onClick={p.next}><I.Next size={30}/></button>
            <button class={'icon'+(s.repeat==='off'?'':' lit')} aria-label={s.repeat==='off'?'Повтор выключен':s.repeat==='one'?'Повторять трек':'Повторять всё'} onClick={p.repeat}>
              <I.Repeat/>{s.repeat==='one' && <sup>1</sup>}</button>
          </div>
          <div class="yt-tools">
            {p.problem && <button class="link" onClick={()=>{p.close();find(t);}}>Другие версии</button>}
            {t.title!=='YouTube · '+t.id.slice(8) && <button class="link" onClick={()=>{collapse();find(t,true);}}><I.Search size={16}/>Найти файл в открытых каталогах</button>}
            <a class="link" href={t.page} target="_blank" rel="noopener noreferrer">YouTube Music <I.External size={15}/></a>
          </div>
        </>}
      </div>
    </section>
  </div>;
}

export function WebNow({p,collapse,queue,find,settings,artist,PlayButton,Scrubber,Volume,showVolume,more:More}) {
  const t=p.track, s=p.session;
  const live=useRef(p);live.current=p;
  const {root,badge}=useGestures({
    next:()=>live.current.next(), prev:()=>live.current.prev(true), up:queue, tap:()=>live.current.toggle(),
    canNext:()=>canNext(live.current), canPrev:()=>!!live.current.session.guide || stepIndex(live.current.session,-1)>=0,
    like:(x,y)=>{const t=live.current.track;if (!validTrack(t)) return;heartAt(x,y,!S.onlineTracks.some(o=>o.id===t.id));toggleSave(t);},
    seekBy:s=>live.current.seek((live.current.audio?.currentTime||0)+s),
  },'.now-cover > .cover, .now-room > *');
  const full=savable(t), stored=full && savedHere(t);
  const bookmarked=S.onlineTracks.some(x=>x.id===t.id);
  const canPreview=p.problem && p.requested.kind==='embed' && validTrack(p.requested);
  const status=p.problem || p.hint || (s.title==='Перед скачиванием' && !stored && !p.loading ?
    p.heard?'Если версия подходит, нажми «Скачать»':'Сначала послушай эту запись'
    : p.loading?'Загружаю…':
    (t.id!==p.requested.id ? 'Найдено · ' : '') + webName(p) + ' · '+ (s.index+1)+' из '+s.order.length);
  const retry=()=>{const t=p.requested;p.close();find(t);};
  const room=!p.problem && roomNow();
  return <div class="now web-now" ref={root}>
    {!room && <Backdrop class="whole" online={t}/>}
    <div class="now-top">
      <button class="icon" aria-label="Свернуть" onClick={collapse}><I.Down/></button>
      <span>{s.title}</span>
      <button class="icon" aria-label="Остановить и закрыть плеер" onClick={p.close}><I.Close/></button>
    </div>
    {room ? <div class="now-cover now-room"><RoomScene room={room.id} online={p} idle={!p.expanded}/></div>
      : <div class={'now-cover'+(p.playing?'':' paused')}><WebCover t={t} big p={p}/></div>}
    {!p.problem && !room && <div class="now-scene"><Wave key={t.id} online={p} idle={!p.expanded}/></div>}
    <div class="now-title">
      <div><h2>{t.title}</h2><p>{t.artist || webName(p)}</p></div>
      {validTrack(t) && <button class={'icon'+(bookmarked?' lit':'')} aria-label={bookmarked?'Убрать из онлайн-медиатеки':'В онлайн-медиатеку'} aria-pressed={bookmarked}
        onClick={()=>toggleSave(t)}>{bookmarked?<I.Check size={26}/>:<I.Plus size={26}/>}</button>}
    </div>
    <p class={'why'+(p.problem?' web-error':'')} role="status">{status}</p>
    {!p.problem && <Scrubber key={s.order[s.index]}/>}
    <div class="now-controls">
      <button class={'icon'+(s.shuffle?' lit':'')} aria-label="Перемешать" aria-pressed={s.shuffle} disabled={s.order.length<2} onClick={p.shuffle}><I.Shuffle/></button>
      <button class="icon" aria-label="Предыдущий" onClick={p.prev}><I.Prev size={34}/></button>
      <PlayButton size={34} class="play-big"/>
      <button class="icon" aria-label="Следующий" disabled={!canNext(p)} onClick={p.next}><I.Next size={34}/></button>
      <button class={'icon'+(s.repeat==='off'?'':' lit')} aria-label={s.repeat==='off'?'Повтор выключен':s.repeat==='one'?'Повторять трек':'Повторять всё'} onClick={p.repeat}>
        <I.Repeat/>{s.repeat==='one' && <sup>1</sup>}</button>
    </div>
    {!p.problem && showVolume && <Volume/>}
    {p.saveError && <p class="fine" role="alert">{p.saveError} {full && p.heard && <a class="link" href={t.stream} target="_blank" rel="noopener noreferrer" download={t.filename}>Открыть файл</a>} <button class="link" onClick={()=>{collapse();find(t,true);}}>Искать ещё</button></p>}
    <div class="now-foot">
      {p.problem ? <button class="btn quiet" onClick={retry}><I.Search size={19}/>{t.source==='apple' && !appleReady() ? 'Искать на YouTube' : 'Другие версии'}</button>
        : full ? <button class="btn quiet" disabled={!!stored || !p.heard || !!S.transfer || !!S.importing || !!S.playlistBusy}
          onClick={()=>download(p)}>{stored?<I.Check size={20}/>:<I.Download size={20}/>}{stored?'Скачано':S.transfer?.track.id===t.id?'Загрузка…':'Скачать'}</button>
        : validTrack(t) && <button class="btn quiet" onClick={()=>{collapse();find(t,true);}}><I.Download size={20}/>Найти файл</button>}
      {p.problem && full && <button class="btn quiet" onClick={()=>{collapse();find(t,true);}}><I.Search size={18}/>Другие файлы</button>}
      {canPreview && <button class="btn quiet" onClick={()=>{const song=p.requested;p.close();listen(song);}}><I.Play size={18}/>{['apple','deezer'].includes(t.source)?'Фрагмент':'Виджет'}</button>}
      {p.problem && t.source==='apple' && !appleReady() ?
        <button class="btn quiet" onClick={()=>{collapse();settings();}}><I.Sliders size={18}/>Подключить</button>
        : t.artist && !p.problem && <button class="btn quiet" onClick={()=>{collapse();artist(t.artist);}}><I.Disc size={18}/>К артисту</button>}
      {(!p.problem || (!canPreview && s.order.length>1)) && <button class="btn quiet" onClick={queue}><I.Queue size={20}/>Очередь</button>}
      {!p.problem && <More/>}
    </div>
    <span class="seek-badge" ref={badge} aria-hidden="true"/>
  </div>;
}
