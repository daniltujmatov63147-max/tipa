/* Таймер сна: когда замолчать и убавлять ли звук перед этим. */
import { useEffect, useState } from 'preact/hooks';
import { S } from './store.js';
import * as player from './player.js';
import { web } from './web-player.js';
import { plural } from './text.js';

const MINUTES = [5, 10, 15, 30, 45, 60, 90], SONGS = [2, 3, 5, 10, 15];
const songs = (n) => plural(n, 'песню', 'песни', 'песен');

export function sleepText() {
  const s = S.sleep;
  if (!s) return '';
  if (s.mode === 'time') { const m = Math.max(0, (s.until - Date.now()) / 60e3); return m < 1 ? 'меньше минуты' : `${Math.ceil(m)} мин`; }
  return s.mode === 'track' ? 'после песни' : s.mode === 'list' ? 'после списка' : `ещё ${s.left}`;
}

export function SleepSheet({ onClose }) {
  const [, tick] = useState(0), [fade, setFade] = useState(S.sleep?.fade ?? true), [own, setOwn] = useState('');
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const s = S.sleep, on = (mode, value) => s?.mode === mode && (value === undefined || s.value === value);
  const pick = (mode, value) => () => { player.setSleep(mode, value, fade); onClose(); };
  const soft = (v) => { setFade(v); if (s) S.sleep = { ...s, fade: v }; };
  const live = player.LIVE_VOLUME || !web();
  return (
    <>
      <h2>Таймер сна</h2>
      {s && <div class="sleep-now"><p class="plain"><b>{s.mode === 'time' ? `Музыка остановится через ${sleepText()}` : s.mode === 'track' ? 'Музыка остановится после этой песни' : s.mode === 'list' ? 'Музыка остановится, когда список доиграет' : `Музыка остановится через ${songs(s.left)}, считая эту`}</b></p>
        <button class="btn" onClick={() => { player.setSleep(null); onClose(); }}>Выключить таймер</button></div>}
      <h3 class="sub">Через время</h3>
      <div class="chips">{MINUTES.map((m) => <button key={m} aria-pressed={on('time', m)} onClick={pick('time', m)}>{m} мин</button>)}</div>
      <form class="sleep-own" onSubmit={(e) => { e.preventDefault(); const m = Math.round(+own); if (m > 0 && m <= 720) pick('time', m)(); }}>
        <input type="number" inputMode="numeric" min="1" max="720" placeholder="Свои минуты" aria-label="Свои минуты" value={own} onInput={(e) => setOwn(e.currentTarget.value)} />
        <button class="btn" disabled={!(+own > 0)}>Включить</button></form>
      <h3 class="sub">Через сколько песен</h3>
      <div class="chips"><button aria-pressed={on('track')} onClick={pick('track')}>После этой песни</button>
        {SONGS.map((n) => <button key={n} aria-pressed={on('count', n)} onClick={pick('count', n)}>{songs(n)}</button>)}
        <button aria-pressed={on('list')} onClick={pick('list')}>Когда список доиграет</button></div>
      <div class="card sleep-fade"><label class="switch-row"><span>Плавно убавлять звук</span>
        <input type="checkbox" role="switch" checked={fade} onChange={(e) => soft(e.currentTarget.checked)} aria-label="Плавно убавлять звук" /></label></div>
      <p class="plain dim">{live ? 'Последние полминуты музыка становится всё тише.' : 'Онлайн-записям iPhone не даёт убавлять звук: они просто остановятся.'}</p>
    </>
  );
}
