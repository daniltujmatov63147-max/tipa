import { useEffect, useRef, useState } from 'preact/hooks';
import { S, emit, saveKv, library } from './store.js';
import { onlineSongs } from './songs.js';
import { showPairCode, enterPairCode, stopPairing, unlink } from './link.js';
import { cleanCode, showCode } from './sync.js';
import { Check, Close } from './icons.jsx';

const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
const other = () => S.link?.name || (PHONE ? 'Компьютер' : 'iPhone');
const address = location.host + location.pathname.replace(/\/$/, '');

// Что сейчас происходит между устройствами, одной фразой.
function status() {
  const { state, get, give, error, left, old } = S.sync;
  const step = (x) => `${Math.min(x.done + 1, x.total)} из ${x.total}`;
  if (get) return `Переношу сюда: ${step(get)}`;
  if (give) return `Отправляю: ${step(give)}`;
  if (left && state !== 'on') return `${other()} не на связи, осталось перенести: ${left}`;
  if (state === 'on' && old) return `На связи, но на втором устройстве (${other()}) старая версия, списки песен она не берёт. Закрой там Hollow Music совсем и открой снова`;
  if (state === 'on') return `На связи, всё перенесено. Песен здесь: ${library().length + onlineSongs().length}`;
  if (state === 'other') return 'Hollow Music открыт ещё в одной вкладке, связь сейчас держит она';
  if (error) return error;
  return `Жду второе устройство (${other()}). Открой на нём Hollow Music`;
}

export function LinkSettings({ onPair }) {
  const [sure, setSure] = useState(false);
  return (
    <>
      <h2>{PHONE ? 'Музыка на компьютере' : 'Музыка с телефона'}</h2>
      {S.link ? <>
        <p class="plain" role="status">{status()}.</p>
        <p class="plain dim">Новые треки, плейлисты, лайки и альбомы появляются на обоих устройствах, когда приложение на них открыто. Удаление действует только там, где ты удалил.</p>
        <p class="plain dim">Начни слушать на одном устройстве, открой Hollow на другом и нажми «Продолжить»: заиграет та же песня с той же секунды.</p>
        <div class="playbar"><button class="btn" onClick={onPair}>Подключить ещё одно</button>
          <button class="btn" onClick={() => { if (sure) unlink(); setSure(!sure); }}>{sure ? 'Точно отвязать?' : 'Отвязать'}</button></div>
      </> : <>
        <p class="plain dim">{PHONE ? 'Все треки, альбомы и лайки перейдут на компьютер. Файлы идут напрямую с устройства на устройство и больше нигде не сохраняются.'
          : 'Треки, альбомы и лайки перейдут с iPhone сюда. Файлы идут напрямую с устройства на устройство и больше нигде не сохраняются.'}</p>
        <button class="btn main" onClick={onPair}>{PHONE ? 'Подключить компьютер' : 'Подключить iPhone'}</button>
      </>}
    </>
  );
}

// Подсказка на главной телефона, пока компьютер не подключён. Крестик убирает её навсегда.
export function ComputerHint({ onPair }) {
  if (!PHONE || S.link || S.hintOff) return null;
  return (
    <aside class="hint">
      <button class="icon" aria-label="Скрыть подсказку" onClick={() => { S.hintOff = true; saveKv('hintOff'); emit(); }}><Close size={18} /></button>
      <b>Слушай и на компьютере</b>
      <p class="dim">Все треки, альбомы и лайки можно перенести туда по коду.</p>
      <button class="link" onClick={onPair}>Подключить компьютер</button>
    </aside>
  );
}

// Полоска над плеером, пока идёт перенос.
export function LinkBar() {
  const { get, give, left, state } = S.sync, x = get || give;
  if (!x && left && state === 'search') return <div class="importing" role="status"><span>{status()}</span><small>Открой на нём Hollow Music, и перенос продолжится</small></div>;
  if (!x) return null;
  return (
    <div class="importing" role="status"><span>{status()}</span>
      <small>{get?.name || 'Не закрывай приложение и не блокируй экран'}</small><i style={{ transform: `scaleX(${x.done / Math.max(1, x.total)})` }} /></div>
  );
}

export function Pair({ onClose }) {
  const [typing, setTyping] = useState(PHONE);
  const [code, setCode] = useState('');
  const input = useRef();
  const p = S.pair || {};
  useEffect(() => { if (typing) stopPairing(); else showPairCode(); }, [typing]);
  useEffect(() => () => stopPairing(), []);
  useEffect(() => { if (p.done) { const t = setTimeout(onClose, 1800); return () => clearTimeout(t); } }, [p.done]);
  if (p.done) return <div class="pair-done" role="status"><Check size={44} /><h2>Устройства связаны</h2><p class="plain dim">Перенос начинается. Держи приложение открытым на обоих.</p></div>;
  const swap = <button class="link" onClick={() => { setTyping(!typing); setCode(''); }}>{typing ? 'Показать код здесь' : 'Ввести код здесь'}</button>;
  if (!typing) {
    return (
      <>
        <h2>Код для телефона</h2>
        {p.error ? <p class="plain">{p.error}</p> : <p class="pair-code">{p.code ? showCode(p.code) : '\u00a0'}</p>}
        {p.error && <button class="btn main" onClick={showPairCode}>Новый код</button>}
        <ol class="steps"><li>Открой Hollow Music на iPhone</li><li>Зайди в «Настройки», нажми «Подключить компьютер»</li><li>Набери этот код</li></ol>
        <p class="plain dim">Не закрывай это окно, пока телефон не подключится. Лучше, чтобы оба устройства были в одном Wi-Fi и без VPN.</p>
        {swap}
      </>
    );
  }
  return (
    <form class="form" onSubmit={(e) => { e.preventDefault(); input.current?.blur(); enterPairCode(code); }}>
      <h2>Подключить компьютер</h2>
      <ol class="steps"><li>Открой на компьютере <b>{address}</b></li><li>Нажми там «Взять музыку с iPhone»</li><li>Набери код с экрана компьютера</li></ol>
      <input ref={input} class="code-input" inputMode="numeric" autocomplete="off" placeholder="000 000 000" aria-label="Код с компьютера" value={showCode(code)}
        onInput={(e) => { setCode(cleanCode(e.currentTarget.value)); e.currentTarget.value = showCode(e.currentTarget.value); if (p.error) { S.pair = null; emit(); } }} />
      {p.error && <p class="plain" role="alert">{p.error}</p>}
      <button class={`btn main ${p.waiting ? 'busy' : ''}`} disabled={p.waiting || code.length !== 9}>{p.waiting ? 'Соединяю' : 'Подключить'}</button>
      <p class="plain dim">Лучше, чтобы оба устройства были в одном Wi-Fi и без VPN.</p>
      {swap}
    </form>
  );
}
