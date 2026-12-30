import { useEffect, useRef, useState } from 'preact/hooks';
import { S } from './store.js';
import { ACCEPT } from './audio-file.js';
import { partyLink } from './letter.js';
import { WOWS, HUES, addSongs, back, dropSong, enter, goStep, jump, lastParty, leave, moveTo, newPartyKey, openParty, partyAt, partyKey, partyMe, partyNow, partyOn, partyQueue, partyRoom, saveMe, seekAll, sendText, sendWow, toggleAll } from './party.js';
import { web } from './web-player.js';
import { RoomScene } from './rooms.jsx';
import { ROOMS, isOpen, roomNow } from './room-list.js';
import { Ghost, Sheet, Lazy } from './ui.jsx';
import { SongPicker, shareLink, copyLink } from './friends.jsx';
import { time, plural } from './text.js';
import * as I from './icons.jsx';

export const peopleWord = (n) => plural(n, 'человек', 'человека', 'человек');
const invite = () => shareLink(partyLink(S.jam.key), 'Заходи слушать музыку вместе');

function Who({ go, action }) {
  const submit = (e) => { e.preventDefault(); go(); };
  return (
    <form class="form who" onSubmit={submit}>
      <div class="who-ghost" style={{ '--h': S.hue }}><Ghost /><b>{S.me.name || 'Гость'}</b></div>
      <label>Как тебя зовут<input value={S.me.name} maxLength={24} placeholder="Имя" autocomplete="nickname" onInput={(e) => saveMe({ name: e.currentTarget.value })} /></label>
      <div class="hues" role="group" aria-label="Цвет призрака">{HUES.map((h, i) => <button type="button" key={h} style={{ '--h': h }} aria-label={`Цвет ${i + 1}`} aria-pressed={S.hue === h} onClick={() => saveMe({ hue: h })} />)}</div>
      <button class="btn main wide">{action}</button>
    </form>
  );
}

function Door({ invited }) {
  const [last, setLast] = useState('');
  useEffect(() => { if (!invited) lastParty().then(setLast); }, []);
  return (
    <>
      <h1>{invited ? 'Тебя зовут слушать музыку вместе' : 'Слушать вместе'}</h1>
      <p class="plain dim door-text">{invited ? 'Песни включатся у всех одновременно. Каждый слушает свой файл или запись из открытого доступа.' : 'Открой комнату и отправь друзьям ссылку. Музыка пойдёт у всех одновременно, у каждого из своей медиатеки или открытого доступа.'}</p>
      <Who action={invited ? 'Войти' : 'Открыть комнату'} go={() => enter(invited || newPartyKey(), !invited && (roomNow()?.id || 'club'))} />
      {last && <button class="btn wide" onClick={() => enter(last)}>Вернуться в прошлую комнату</button>}
    </>
  );
}

const STATE = { search: 'ищет песню', none: 'нет этой песни', tap: 'звук на паузе', away: 'слушает своё' };
function Stage() {
  const { people, wows, chat } = S.jam, p = web()?.session.guide ? web() : null, at = Date.now();
  const last = new Map(chat.filter((x) => x.from && at - x.at < 6000).map((x) => [x.from, x]));
  const [, set] = useState(0);
  // Облачко с текстом гаснет само.
  useEffect(() => { if (!last.size) return; const t = setTimeout(() => set((x) => x + 1), 6100); return () => clearTimeout(t); }, [chat]);
  const over = (x) => <>{last.has(x.id) && <span class="bubble" key={last.get(x.id).key}>{last.get(x.id).text}</span>}
    {wows.filter((w) => w.from === x.id).map((w) => <span class="wow" key={w.key} style={{ '--shift': `${w.shift}px` }}>{w.e}</span>)}</>;
  const room = ROOMS.find((r) => r.id === partyRoom()) || ROOMS.find((r) => r.id === 'club');
  const picks = useRef();
  useEffect(() => { const el = picks.current, b = el.querySelector('[aria-pressed=true]'); el.scrollTo({ left: b.offsetLeft - (el.clientWidth - b.offsetWidth) / 2, behavior: S.still ? 'auto' : 'smooth' }); }, [room.id]);
  return <>
    <div class="stage room-stage"><RoomScene room={room.id} online={p} self={over({ id: partyMe })}
      guests={people.filter((x) => x.id !== partyMe).map((x) => ({ id: x.id, name: x.name || 'Гость', wear: x.wear || '', dim: STATE[x.st], over: over(x) }))} /></div>
    <div class="party-rooms" ref={picks} role="group" aria-label="Обстановка для всех">{ROOMS.filter((r) => isOpen(r) || r === room).map((r) => <button key={r.id} aria-pressed={r === room} onClick={() => moveTo(r.id)}>{r.name}</button>)}</div>
  </>;
}

function Line() {
  const [, set] = useState(0), [drag, setDrag] = useState(null), song = partyNow();
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), 500); return () => clearInterval(t); }, []);
  const d = song?.duration || web()?.duration || 0, at = drag ?? Math.min(partyAt(), d);
  const commit = (e) => { if (drag !== null) { seekAll(+e.currentTarget.value); setDrag(null); } };
  if (!song || !d) return null;
  return <div class="scrub" data-nodrag><input type="range" min="0" max={d} step="0.5" value={at} aria-label="Место в песне для всех" aria-valuetext={`${time(at)} из ${time(d)}`} style={{ '--p': `${(at / d) * 100}%` }} onInput={(e) => setDrag(+e.currentTarget.value)} onChange={commit} onPointerUp={commit} />
    <div><span>{time(at)}</span><span>-{time(d - at)}</span></div></div>;
}

function Trouble({ onFind, onFiles }) {
  const p = web()?.session.guide ? web() : null, song = partyNow();
  if (S.jam.away) return <div class="trouble"><span>Ты слушаешь своё, комната играет дальше</span><button class="btn main" onClick={back}>Вернуться</button></div>;
  if (!song) return null;
  if (p?.problem) return <div class="trouble"><span>У тебя нет этой песни. Остальные её слышат, ты можешь добавить свой файл</span>
    <label class="btn main">Выбрать файл<input type="file" accept={ACCEPT} class="hidden-input" onChange={(e) => { onFiles([...e.currentTarget.files], song); e.currentTarget.value = ''; }} /></label><button class="btn" onClick={() => onFind(song)}>Найти</button></div>;
  if (partyOn() && S.jam.st === 'tap') return <div class="trouble"><span>Звук у тебя остановлен</span><button class="btn main" onClick={back}>Слушать</button></div>;
  return null;
}

function Chat() {
  const [v, setV] = useState(''), box = useRef(), { chat } = S.jam;
  useEffect(() => { box.current.scrollTop = box.current.scrollHeight; }, [chat.length]);
  return (
    <section class="chat">
      <h2>Чат</h2>
      <ol ref={box} aria-live="polite" class="chat-lines">{!chat.length && <li class="sys">Здесь будут сообщения</li>}
        {chat.map((x) => (x.sys ? <li class="sys" key={x.key}>{x.text}</li> : <li key={x.key} class={x.from === partyMe ? 'me' : ''} style={{ '--h': x.hue }}><b>{x.name}</b>{x.text}</li>))}</ol>
      <form onSubmit={(e) => { e.preventDefault(); sendText(v); setV(''); }}><input value={v} maxLength={300} placeholder="Написать" aria-label="Сообщение" enterkeyhint="send" autocomplete="off" onInput={(e) => setV(e.currentTarget.value)} /><button class="icon solid" aria-label="Отправить" disabled={!v.trim()}><I.Send size={20} /></button></form>
    </section>
  );
}

export function PartyPage({ link, onFind, onFiles, onLeave }) {
  const [pick, setPick] = useState(false);
  const party = S.jam, on = !!party;
  useEffect(() => { openParty(true); return () => openParty(false); }, [on]);
  if (!party || (link && link !== party.key)) return <div class="door"><Door invited={link} /></div>;
  const song = partyNow(), list = partyQueue(), key = partyKey(), i = list.findIndex((x) => x.key === key), rest = i < 0 ? list : list.slice(i + 1);
  const keys = new Set();
  return (
    <div class="jam">
      <div class="head"><h1>Слушаем вместе</h1></div>
      <p class="plain dim" role="status">{!party.link ? 'Соединяюсь' : party.people.length > 1 ? `В комнате ${peopleWord(party.people.length)}` : 'Пока здесь только ты. Позови друзей по ссылке'}</p>
      <Stage />
      <div class="wows" role="group" aria-label="Реакции">{WOWS.map((e) => <button key={e} aria-label={`Реакция ${e}`} onClick={() => sendWow(e)}>{e}</button>)}</div>
      <div class="party-cols">
        <div>
          <div class="party-now">{song ? <><h2>{song.title}</h2><p class="dim">{song.artist || 'Неизвестный исполнитель'}</p></> : <><h2>Ничего не играет</h2><p class="dim">Добавь песню, и она включится у всех</p></>}</div>
          <Trouble onFind={onFind} onFiles={onFiles} />
          <Line />
          {list.length > 0 && <div class="now-controls"><button class="icon" aria-label="Предыдущая для всех" onClick={() => goStep(-1)}><I.Prev size={32} /></button>
            <button class="play-big" aria-label={partyOn() ? 'Пауза для всех' : 'Играть для всех'} onClick={toggleAll}>{partyOn() && party.st !== 'tap' ? <I.Pause size={32} /> : <I.Play size={32} />}</button>
            <button class="icon" aria-label="Следующая для всех" onClick={() => goStep(1)}><I.Next size={32} /></button></div>}
          <div class="playbar"><button class="btn main" onClick={() => setPick(true)}><I.Plus size={20} />Добавить песни</button><button class="btn" onClick={invite}><I.Share size={19} />Позвать</button></div>
          {rest.length > 0 && <><h2>{i < 0 ? 'Очередь' : 'Дальше'}</h2><ul class="rows"><Lazy items={rest} render={(x) => <li class="row" key={x.key}><button class="row-main" onClick={() => jump(x.key)}><span class="row-text"><b>{x.song.title}</b><span>{x.song.artist || 'Неизвестный исполнитель'}</span><span class="tag">от {x.by}</span></span></button>
            <button class="icon" aria-label={`Убрать: ${x.song.title}`} onClick={() => dropSong(x.key)}><I.Close size={18} /></button></li>} /></ul></>}
        </div>
        <Chat />
      </div>
      <div class="party-foot"><button class="link" onClick={() => copyLink(partyLink(party.key))}>Скопировать ссылку</button><button class="link danger" onClick={() => { leave(true); onLeave(); }}>Выйти из комнаты</button></div>
      <Sheet open={pick} onClose={() => setPick(false)} title="Песни для комнаты" bare><div class="sheet-body" data-scroll>
        <SongPicker title="Что послушаем" picked={keys} onDone={() => setPick(false)} onPick={(t) => addSongs([t])} onMany={(ts) => addSongs(ts)} /></div></Sheet>
    </div>
  );
}

