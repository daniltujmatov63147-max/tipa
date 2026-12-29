import { mountYouTube } from './youtube-player.js';
import { useState, useLayoutEffect, useRef } from 'preact/hooks';
import { S, emit } from './store.js';
import { web, webName } from './web-player.js';
import { appleReady, configureApple, authorizeApple, disconnectApple } from './apple-player.js';
import { validTrack, downloadable, LABELS } from './search-core.js';
import { download, savedHere, toggleSave, listen } from './discovery.js';
import { stepIndex } from './online-plan.js';
import { Artwork } from './catalog-ui.jsx';
import { Backdrop } from './backdrop.jsx';
import { Lazy, TrackCover, Ghost, Wave } from './ui.jsx';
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
        <button class="row-main" aria-current={i===s.index?'true':undefined} onClick={()=>{if (i!==s.index) p.jump(i);hide();}}>
          <span class="web-number">{i===s.index && p.playing?<I.Play size={16}/>:i+1}</span>
          <span class="row-text"><b>{t.title}</b><span>{t.artist || LABELS[t.source] || 'Поиск записи'}</span></span>
        </button>
      </li>}/></ul>
  </>;
}

function YouTubeNow({p,collapse,queue,covered,find}) {
  const box=useRef();
  const t=p.track, s=p.session;
  const bookmarked=S.onlineTracks.some(x=>x.id===t.id);
  useLayoutEffect(()=>{
    if (p.expanded && !covered) return mountYouTube(p,box.current);
  },[p,p.expanded,covered]);
  return <div class="now web-now yt-now" data-scroll>
    <div class="now-top">
      <button class="icon" aria-label="Свернуть" onClick={collapse}><I.Down/></button>
      <span>YouTube · {s.index+1} из {s.order.length}</span>
      <button class="icon" aria-label="Остановить и закрыть плеер" onClick={p.close}><I.Close/></button>
    </div>
    <div class="yt-stage" data-nodrag ref={box}/>
    <div class="now-title">
      <div><h2>{t.title}</h2><p>{t.channel || t.artist || 'YouTube'}</p></div>
      <button class={'icon'+(bookmarked?' lit':'')} aria-label={bookmarked?'Убрать из онлайн-медиатеки':'В онлайн-медиатеку'}
        aria-pressed={bookmarked} onClick={()=>toggleSave(t)}>{bookmarked?<I.Check size={26}/>:<I.Plus size={26}/>}</button>
    </div>
    <p class={'why'+(p.problem?' web-error':'')} role="status">{p.problem || p.hint || 'При сворачивании плеера видео остановится.'}</p>
    <div class="now-controls">
      <button class={'icon'+(s.shuffle?' lit':'')} aria-label="Перемешать" aria-pressed={s.shuffle} disabled={s.order.length<2} onClick={p.shuffle}><I.Shuffle/></button>
      <button class="icon" aria-label="Предыдущий" disabled={stepIndex(s,-1)<0} onClick={p.prev}><I.Prev size={30}/></button>
      <button class="icon yt-queue" aria-label="Очередь" onClick={queue}><I.Queue size={27}/></button>
      <button class="icon" aria-label="Следующий" disabled={stepIndex(s,1)<0} onClick={p.next}><I.Next size={30}/></button>
      <button class={'icon'+(s.repeat==='off'?'':' lit')} aria-label={s.repeat==='off'?'Повтор выключен':s.repeat==='one'?'Повторять трек':'Повторять всё'} onClick={p.repeat}>
        <I.Repeat/>{s.repeat==='one' && <sup>1</sup>}</button>
    </div>
    <div class="yt-tools">
      {p.problem && <button class="link" onClick={()=>{p.close();find(t);}}>Другие версии</button>}
      <a class="link" href={t.page} target="_blank" rel="noopener noreferrer">YouTube Music <I.External size={15}/></a>
    </div>
  </div>;
}

export function WebNow({p,collapse,queue,find,settings,artist,PlayButton,Scrubber,Volume,showVolume,covered}) {
  if (p.youtube) return <YouTubeNow p={p} collapse={collapse} queue={queue} covered={covered} find={find}/>;
  const t=p.track, s=p.session;
  const full=downloadable(t), stored=full && savedHere(t);
  const bookmarked=S.onlineTracks.some(x=>x.id===t.id);
  const canPreview=p.problem && p.requested.kind==='embed' && validTrack(p.requested);
  const status=p.problem || p.hint || (s.title==='Перед скачиванием' && !stored && !p.loading ?
    p.heard?'Если версия подходит, нажми «Скачать»':'Сначала послушай эту запись'
    : p.loading?'Загружаю…':
    (t.id!==p.requested.id ? 'Найдено · ' : '') + webName(p) + ' · '+ (s.index+1)+' из '+s.order.length);
  const retry=()=>{const t=p.requested;p.close();find(t);};
  return <div class="now web-now">
    <Backdrop class="whole" online={t}/>
    <div class="now-top">
      <button class="icon" aria-label="Свернуть" onClick={collapse}><I.Down/></button>
      <span>{s.title}</span>
      <button class="icon" aria-label="Остановить и закрыть плеер" onClick={p.close}><I.Close/></button>
    </div>
    <div class={'now-cover'+(p.playing?'':' paused')}><WebCover t={t} big p={p}/></div>
    {!p.problem && <div class="now-scene"><Wave key={t.id} online={p} idle={!p.expanded}/></div>}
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
      <button class="icon" aria-label="Следующий" disabled={stepIndex(s,1)<0} onClick={p.next}><I.Next size={34}/></button>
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
      {canPreview && <button class="btn quiet" onClick={()=>{const song=p.requested;p.close();listen(song);}}><I.Play size={18}/>{['apple','deezer'].includes(t.source)?'Фрагмент':'Виджет'}</button>}
      {p.problem && t.source==='apple' && !appleReady() ?
        <button class="btn quiet" onClick={()=>{collapse();settings();}}><I.Sliders size={18}/>Подключить</button>
        : t.artist && !p.problem && <button class="btn quiet" onClick={()=>{collapse();artist(t.artist);}}><I.Disc size={18}/>К артисту</button>}
      {(!p.problem || (!canPreview && s.order.length>1)) && <button class="btn quiet" onClick={queue}><I.Queue size={20}/>Очередь</button>}
    </div>
  </div>;
}
