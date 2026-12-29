import { useMemo } from 'preact/hooks';
import { LABELS } from './search-core.js';
import { S, emit, library } from './store.js';
import { Lazy } from './ui.jsx';
import { tracksWord, addFiles } from './actions.js';
import { ACCEPT, looksAudio } from './audio-file.js';
import { norm, time } from './text.js';
import * as player from './player.js';
import * as I from './icons.jsx';
import { playOnline, playable } from './web-player.js';
import { playlistEntry } from './online-plan.js';
import { sharedPlaylist, trackURL } from './playlist-input.js';
import { hasSpotify, disconnectSpotify } from './playlist-direct.js';
import { services, serviceName, embedFromLink, queryFor, indexLocal, localCopy, toggleKeys } from './playlist-model.js';
import { releaseFor, artistFile } from './release-pages.js';
import { T, patch, connectFiles, stopScan, settings, setSettings, authorizeSpotify, saveSelected, removeSaved, reset, importText, openLink, cancelRead, pasteList } from './transfer-state.js';
import { downloadSelected, skipBatch, stopBatch } from './transfer-queue.js';

const symbols = {spotify:'S',soundcloud:'SC',apple:'♪',vk:'VK',youtube:'▶',yandex:'Я',file:'♫'};
function Mark({ platform }) {
  return <i aria-hidden="true" class={'pl-mark pl-'+platform}>{symbols[platform] || '♫'}</i>;
}
const top = () => document.querySelector('.scroll[data-on]')?.scrollTo(0,0);
const own = () => { reset();top(); };

function Connections() {
  const values=T.prefs || settings();
  const set=prefs=>patch({prefs});
  const field = (name,title,placeholder,type='text')=><label>{title}
    <input type={type} placeholder={placeholder} value={values[name]} autoComplete="off" autoCapitalize="off" spellCheck={false}
      onInput={e=>set({...values,[name]:e.currentTarget.value})}/></label>;
  const save = e=>{
    e.preventDefault();
    try { setSettings(values);patch({setup:false}); }
    catch (err) {patch({error:err.message,notice:''});}
  };
  return <form class="pl-settings" onSubmit={save} data-nodrag>
    <h2>Подключения</h2>
    <p>Заполни только нужные поля. Настройки сохраняются в этом браузере.</p>
    {field('spotifyId','Spotify · Client ID','32 знака из раздела Create app')}
    <p>Ключ Soloist API не подходит. Создай <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer">приложение Spotify</a> и укажи в нём адрес возврата <code>{location.origin+location.pathname}</code></p>
    {hasSpotify() ? <button class="link" type="button" onClick={()=>{disconnectSpotify();patch({notice:'Spotify отключён.'});}}>Отключить Spotify</button>
      : <button class="link" type="button" disabled={!!T.busy || !values.spotifyId.trim()} onClick={()=>authorizeSpotify(values)}>Войти в Spotify</button>}
    {field('youtubeKey','YouTube Music · ключ API, не обязательно','Ключ YouTube Data API v3','password')}
    <p>Без ключа читаются первые 200 песен плейлиста. Для больших списков и поиска по всему YouTube подойдёт <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">ключ Google</a> с ограничением по сайту и API.</p>
    {field('server','Сервер переноса','https://…','url')}
    <p>Для чтения ссылок Apple Music и Яндекс Музыки можно запустить сервер из архива. Для VK нужен доступ к данным плейлиста. На сервер отправляется только ссылка. Секретные ключи сюда не вводи.</p>
    <button class="btn main" disabled={!!T.busy} type="submit">Сохранить</button>
  </form>;
}

export function SavedPlaylists({onList, query=''}) {
  const q=norm(query);
  const lists=S.playlists.filter(x=>!q || norm(x.title).includes(q) || x.tracks.some(t=>norm(queryFor(t)).includes(q)));
  if (!lists.length) return null;
  return <section class="pl-history">
    <h2>Плейлисты</h2>
    <ul>{lists.map(list=><li key={list.id}>
      <button class="pl-open" onClick={()=>onList(list)}>
        <Mark platform={list.platform}/><span class="row-text"><b>{list.title}</b><span>{serviceName(list.platform)} · {tracksWord(list.tracks.length)}</span></span>
        <I.Back size={18}/>
      </button>
    </li>)}</ul>
  </section>;
}

function Manual({info}) {
  return <div class="pl-manual">
    <button class="link" aria-expanded={T.manual} onClick={()=>patch({manual:!T.manual})}>Вставить список песен <I.Down size={15}/></button>
    <label class="link pl-file"><I.Plus size={16}/>Из файла
      <input type="file" multiple class="hidden-input" disabled={!!T.busy} accept={'.csv,.tsv,.txt,.m3u,.m3u8,.json,.html,.htm,'+ACCEPT} onChange={e=>{
        const all=[...e.currentTarget.files],file=all[0];e.currentTarget.value='';
        // Сюда приносят и саму музыку: её сразу в медиатеку. M3U это список, хотя система зовёт его audio.
        const music=all.filter(f=>looksAudio(f) && !/\.m3u8?$/i.test(f.name));
        if (music.length) addFiles(music);
        else if (file) importText(file).then(top);
      }}/>
    </label>
    {T.manual && <div class="pl-paste" data-nodrag>
      {info && <a class="link" target="_blank" rel="noopener noreferrer" href={info.url}>Открыть в {serviceName(info.platform)} <I.External size={16}/></a>}
      <p>Выдели строки с песнями на странице плейлиста, скопируй и вставь сюда. Номера и длительность можно оставить.</p>
      <textarea rows={5} aria-label="Список песен" placeholder={'Исполнитель — Песня\nДругой артист — Название'} value={T.text} disabled={!!T.busy}
        onPaste={e=>pasteList(e)} onInput={e=>patch({text:e.currentTarget.value,html:'',error:'',notice:''})}/>
      <label class="pl-layout">Порядок строк
        <select value={T.layout} onChange={e=>patch({layout:e.currentTarget.value})} disabled={!!T.busy}>
          <option value="auto">Автоматически</option>
          <option value="title-artist">Название, исполнитель</option>
          <option value="artist-title">Исполнитель, название</option>
        </select>
      </label>
      <button class="btn main" disabled={!!T.busy || !T.text.trim() && !T.html} onClick={()=>importText().then(top)}>Разобрать список</button>
      <p class="fine">Из файла можно открыть CSV, TSV, TXT, JSON, M3U или сохранённую страницу HTML. Список разбирается на устройстве.</p>
    </div>}
    <details class="pl-helper" data-nodrag>
      <summary>Собрать длинный плейлист в Chrome или Edge</summary>
      <p>На компьютере <a class="link" href="./hollow-import.zip" download>скачай расширение Hollow</a> и распакуй архив. Открой «Расширения», включи режим разработчика и нажми «Загрузить распакованное расширение». Выбери папку с manifest.json.</p>
      <p>Оставь Hollow открытым. На странице плейлиста нажми значок расширения. Прокрути список до конца, снова нажми значок и выбери «В Hollow». Если вкладка недоступна, сохрани JSON и нажми «Из файла» здесь.</p>
      <p>Расширение читает видимые строки по твоей команде. Сверь число песен перед сохранением. Пароли, ключи доступа и аудио не переносятся.</p>
    </details>
  </div>;
}

function Message() {
  return <>{T.error && <p class="pl-message problem" role="alert">{T.error}</p>}
    {T.notice && <p class="pl-message" role="status">{T.notice}</p>}</>;
}

function Start({onList}) {
  const info=sharedPlaylist(T.link);
  const submit=e=>{e.preventDefault();document.activeElement?.blur();openLink().then(top);};
  return <>
    <div class="head top"><h1>Перенос</h1>
      <button class="link pl-setup" aria-expanded={T.setup} onClick={()=>patch({setup:!T.setup,error:'',notice:''})}><I.Sliders size={17}/>Подключения</button>
    </div>
    <section class="pl-intro">
      <div>
        <h2>Плейлист в Hollow</h2>
        <p>Вставь ссылку или сразу скопируй сюда строки с песнями. Перед переносом можно выбрать треки.</p>
      </div>
      <div class="pl-vinyl" aria-hidden="true"><img src="ghost.webp" alt="" draggable={false}/></div>
    </section>
    <form class="pl-address" onSubmit={submit}>
      <label class="search">
        {info ? <Mark platform={info.platform}/> : <I.Chain size={20}/>}
        <input aria-label="Ссылка на плейлист" placeholder="Ссылка или список песен" onPaste={e=>pasteList(e,true)} value={T.link} autoCapitalize="off" autoComplete="off" inputMode="url" enterkeyhint="go" spellCheck={false} maxLength={4096}
          disabled={!!T.busy} onInput={e=>patch({link:e.currentTarget.value,error:'',notice:''})} />
        {T.link && !T.busy && <button type="button" aria-label="Очистить ссылку" onClick={()=>patch({link:'',error:'',notice:''})}><I.Close size={18}/></button>}
      </label>
      {T.busy==='read' ? <button type="button" class="btn" onClick={cancelRead}>Отменить</button>
        : <button class="btn main" disabled={!!T.busy||!T.link.trim()} type="submit">Открыть</button>}
    </form>
    {info && <p class="pl-recognized" role="status">{serviceName(info.platform)} · {T.busy==='read'?'Получаю список…':info.short?'Короткая ссылка':'Плейлист распознан'}</p>}
    {T.busy==='file' && <p class="fine" role="status">Читаю файл…</p>}
    <Message/>
    {T.setup && <Connections/>}
    <Manual info={info}/>
    <SavedPlaylists onList={onList}/>
    <h2 class="pl-supported">Способы переноса</h2>
    <ul class="pl-services">{Object.entries(services).map(([id,name])=>
      <li key={id}><Mark platform={id}/><div><b>{name}</b><small>{({
        soundcloud:'Публичная ссылка на сет', spotify:hasSpotify()?'Свои плейлисты · подключено':'Свои плейлисты, вход через Spotify',
        apple:'Список, файл или сервер',vk:'Страница или список',
        youtube:'Открытый плейлист, ключ не нужен', yandex:'Список, файл или сервер',
      })[id]}</small></div></li>)}</ul>
  </>;
}

const statusText={saved:'Скачано',exists:'На устройстве',skip:'Пропущено',manual:'Нет файла, который разрешено скачать',artist:'Скачать у исполнителя',metadata:'YouTube не вернул название',noArtist:'Не указан исполнитель',offline:'Нет сети',unavailable:'Каталоги не ответили',error:'Файл не открылся'};
const STAGES={preview:'Прослушиваю запись',write:'Сохраняю',rest:'Каталоги просят подождать минуту',pause:'Поставь музыку на паузу, чтобы проверить найденное',find:'Ищу разрешённую запись'};
const OwnFiles=()=><label class="btn">
  <I.Plus size={17}/>Загрузить свои файлы
  <input type="file" multiple class="hidden-input" accept={ACCEPT} onChange={e=>{addFiles(e.currentTarget.files);e.currentTarget.value='';}}/>
</label>;
function Song({t, copy, play, onFiles}) {
  const chosen=T.keys.has(t.key);
  const embed=!copy && embedFromLink(t);
  const exact=copy || (embed && playable(embed));
  const source=trackURL(t.url);
  const state=(T.progress||T.result)?.status.get(t.key);
  const personal=T.personal?.has(t.key);
  const retry=!!state && !['saved','exists','skip'].includes(state);
  const direct=useMemo(()=>artistFile(t),[t]);
  const page=!copy && !personal && (releaseFor(t) || state==='artist' && (T.progress||T.result)?.pages.get(t.key));
  return <li class={'pl-song'+(T.progress?.track?.key===t.key?' now-working':'')}>
    <label><input type="checkbox" checked={chosen} disabled={!!T.busy} onChange={()=>patch({keys:toggleKeys(T.keys,[t])})}/>
      <span class="row-text"><b title={t.title}>{t.title}</b><span>{[t.artist,t.duration && time(t.duration)].filter(Boolean).join(' · ') || 'Исполнитель неизвестен'}</span>
        {!page && (state || copy || personal || direct || (embed && playable(embed))) && <small>{copy?'На устройстве':personal?'Есть в моих файлах':state?statusText[state]:direct?'MP3 · '+LABELS[direct.source]:embed?.source==='youtube'?'Плеер YouTube':'Целиком'}</small>}
      </span>
    </label>
    {retry && !personal && <button class="icon" disabled={!!T.busy} aria-label={'Искать вручную · '+t.title} onClick={()=>onFiles(t)}><I.Search size={17}/></button>}
    {source && <a class="icon" aria-label={'Открыть оригинал · '+t.title} target="_blank" rel="noopener noreferrer" href={source}><I.External size={16}/></a>}
    <button class="icon" disabled={!!T.busy} aria-label={(exact?'Слушать · ':'Найти полную запись · ')+t.title} onClick={play}><I.Play size={17}/></button>
    <button class="icon pl-download" disabled={!!T.busy||!!copy} aria-label={(copy?'Уже на устройстве · ':'Скачать · ')+t.title} onClick={()=>downloadSelected([t])}>{copy?<I.Check size={18}/>:<I.Download size={18}/>}</button>
    {page && <a class="pl-artist-link" href={page.page} target="_blank" rel="noopener noreferrer"
      aria-label={'Скачать у исполнителя · '+t.title} title={page.album || LABELS[page.source]}>
      {page.source==='quoteunquote'?'Скачать на сайте лейбла':'Скачать у исполнителя'} <I.External size={13}/>
    </a>}
  </li>;
}

function BatchStatus() {
  const b=T.progress;
  if (b) return <aside class="pl-progress">
    <b>{STAGES[b.stage]} · {Math.min(b.done+1,b.total)} из {b.total}</b>
    <p class="cut">{b.track?.title}</p>
    <p class="fine">Скачано · {b.saved}　Уже было · {b.exists}　Не нашлось · {b.done-b.saved-b.exists}</p>
    {b.stage==='find' && !!b.checked?.size && <p class="fine">Каталоги · {b.checked.size} из {b.count}</p>}
    {b.stage!=='find' && b.source && <p class="fine">{LABELS[b.source]}{b.attempt>1 && ' · попытка '+b.attempt}</p>}
    <progress max={b.total} value={b.done}/>
    <div><button class="link" disabled={b.stage==='write'} onClick={skipBatch}>Пропустить</button>
      <button class="link" onClick={stopBatch}>Остановить</button></div>
  </aside>;
  const r=T.result;
  if (!r) return null;
  const remaining=()=>patch({keys:new Set(r.failed),filter:''});
  const counts=new Map();
  for (const key of r.failed) {
    const state=r.status.get(key) || 'wait';
    if (state!=='manual') counts.set(state,(counts.get(state)||0)+1);
  }
  return <aside class="pl-progress" role="status">
    <b>{r.stopped?'Остановлено, проверено '+r.done+' из '+r.total:'Проверил '+tracksWord(r.total)}</b>
    {r.why && <p>{r.why}</p>}
    <p>Скачано · {r.saved}<br/>Уже было на устройстве · {r.exists}<br/>Нет файла, который разрешено скачать · {r.none}
      {[...counts].map(([key,n])=><span key={key}><br/>{key==='wait' ? 'Не проверено' : statusText[key]} · {n}</span>)}</p>
    {counts.has('artist') && <p class="fine">У части песен автор раздаёт файл на своём сайте. Скачай его по ссылке под песней, затем нажми «Мои файлы».</p>}
    {!!r.none && <p class="fine">Эти песни остались в «Треках» с пометкой «Онлайн». Если загрузишь свои файлы, они сами займут места в списке.</p>}
    {!!r.none && <OwnFiles/>}
    {!!r.issues.size && <details class="pl-errors"><summary>Не ответили при поиске · {r.issues.size}</summary>
      <p class="fine">{[...r.issues].map(k=>LABELS[k]).join(', ')}</p></details>}
    {!!r.failed.length && <div class="pl-retry">
      <button class="link" disabled={!!T.busy} onClick={remaining}>Выбрать оставшиеся</button>
      {r.failed.length>r.none && <button class="link" disabled={!!T.busy} onClick={()=>{remaining();downloadSelected();}}>Повторить поиск</button>}
      {!T.saved && <button class="link" disabled={!!T.busy} onClick={()=>{remaining();saveSelected();}}>Сохранить оставшиеся онлайн</button>}
    </div>}
  </aside>;
}

function PersonalFiles() {
  const read=e=>{
    const files=[...e.currentTarget.files];
    e.currentTarget.value='';
    connectFiles(files);
  };
  if (T.scanning) return <div class="pl-files" role="status">
    <span>Проверяю файлы · {T.scanning.done} из {T.scanning.total}</span>
    <button class="link" onClick={stopScan}>Отменить</button>
  </div>;
  if (T.busy) return null;
  return <div class="pl-files">
    <label class="link"><I.Plus size={15}/>Мои файлы
      <input class="hidden-input" type="file" multiple accept={ACCEPT} aria-label="Выбрать аудиофайлы" onChange={read}/></label>
    {'webkitdirectory' in HTMLInputElement.prototype && <label class="link">Выбрать папку
      <input class="hidden-input" type="file" multiple webkitdirectory={true} aria-label="Выбрать папку" onChange={read}/></label>}
    {T.personal && <><span role="status">Совпадений · {T.personal.size} из {T.draft.tracks.length}</span>
      {!!T.personal.size && <button class="link" onClick={()=>downloadSelected(T.draft.tracks.filter(t=>T.personal.has(t.key)))}>Добавить в медиатеку</button>}
      <button class="link" onClick={()=>patch({personal:null,personalIndex:null})}>Отключить</button></>}
  </div>;
}

function Selection({onFiles,onSaved}) {
  const list=T.draft, q=norm(T.filter);
  const rows=useMemo(()=>q ? list.tracks.filter(t=>norm(queryFor(t)).includes(q)) : list.tracks,[q,list.tracks]);
  const all=T.keys.size===list.tracks.length;
  const full=rows.length>0 && rows.every(t=>T.keys.has(t.key));
  const off=!!T.busy || !T.keys.size;
  const local=useMemo(()=>indexLocal(library()),[S.tracks,S.tracks.size,list.id,T.busy]);
  const play=(start)=>{
    const entries=list.tracks.filter(t=>T.keys.has(t.key) || t===start)
      .map(t=>playlistEntry(t,embedFromLink(t),localCopy(local,t)));
    const track=start ? entries.find(t=>t.key===start.key) : entries[0];
    if (entries.length && entries.every(t=>t.deviceId))
      return player.play(entries.map(t=>t.deviceId),{startId:track.deviceId,title:list.title,shuffle:false});
    playOnline(track,entries,list.title,true);
  };
  return <>
    <div class="head pl-back">
      <button class="link" disabled={!!T.busy} onClick={()=>{ if (!T.saved && T.text) {patch({draft:null,personal:null,personalIndex:null,manual:true,error:'',notice:'',result:null});top();} else own(); }}><I.Back size={19}/>{!T.saved && T.text ? 'К тексту' : 'Перенос'}</button>
      {T.saved ? <button class="link danger" disabled={!!T.busy} onClick={removeSaved}>Удалить список</button>
        : <button class="link" disabled={!!T.busy} onClick={onSaved}>В медиатеку</button>}
    </div>
    <header class="pl-summary">
      <Mark platform={list.platform}/>
      <div><p>{serviceName(list.platform)} · {tracksWord(list.tracks.length)}</p>
        {T.saved ? <h1>{list.title}</h1> : <input aria-label="Название плейлиста" disabled={!!T.busy} value={list.title} maxLength={150} onInput={e=>patch({draft:{...list,title:e.currentTarget.value}})}/>}
      </div>
    </header>
    {list.partial && <p class="pl-message">Список может быть неполным. Сверь количество треков перед переносом.</p>}
    <div class="pl-actions">
      {!T.saved && <button class="btn main" disabled={off} onClick={saveSelected}><I.Migrate size={17}/>{all?'Перенести всё':'Перенести · '+T.keys.size}</button>}
      <button class={'btn'+(T.saved?' main':'')} disabled={off} onClick={()=>downloadSelected()}><I.Download size={17}/>{all?'Скачать разрешённые':'Скачать разрешённые · '+T.keys.size}</button>
      {T.saved && <button class="btn" disabled={off} onClick={()=>play()}><I.Play size={16}/>Слушать · {T.keys.size}</button>}
    </div>
    {!T.busy && !T.result && <p class="fine pl-help">{!T.saved && 'Перенос сохранит весь список в медиатеку. '}Скачиваются только записи, которые автор разрешил скачивать. У песен с больших лейблов таких почти не бывает, они играют онлайн. Каждая найденная запись сначала звучит до 7 секунд.</p>}
    <PersonalFiles/>
    <Message/><BatchStatus/>
    <label class="search"><I.Search size={18}/><input aria-label="Найти в плейлисте" type="search" value={T.filter} placeholder="Найти в плейлисте" onInput={e=>patch({filter:e.currentTarget.value})}/></label>
    <div class="head pl-select"><span>Выбрано {T.keys.size} из {list.tracks.length}</span>
      <button class="link" disabled={!!T.busy || !rows.length} onClick={()=>patch({keys:toggleKeys(T.keys,rows)})}>
        {q ? full?'Снять найденные':'Выбрать найденные' : full?'Снять все':'Выбрать все'}</button>
    </div>
    {q && T.keys.size>rows.filter(t=>T.keys.has(t.key)).length && <p class="fine pl-help">В выборке есть треки за пределами поиска. <button class="link" onClick={()=>patch({keys:new Set(rows.map(t=>t.key))})} disabled={!!T.busy}>Оставить найденные</button></p>}
    {!rows.length ? <p class="none">Совпадений нет.</p> :
      <ol class="pl-rows"><Lazy items={rows} render={t=><Song key={t.key} t={t} copy={localCopy(local,t)} play={()=>play(t)} onFiles={onFiles}/>}/></ol>}
  </>;
}

export function TransferTab(props) {
  return <div class="playlists">{T.draft ? <Selection {...props}/> : <Start {...props}/>}</div>;
}
