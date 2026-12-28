import { useEffect, useRef, useState } from 'preact/hooks';
import { S, current } from './store.js';
import { loadLyrics, shiftLyrics } from './lyrics.js';
import { onPulse, songTime } from './pulse.js';
import { seek } from './player.js';

const LOOK_AROUND = 3500; // столько после касания текст не прокручивается сам

export function Lyrics({ onEdit }) {
  const t = current(), l = S.lyrics?.id === t?.id ? S.lyrics : null;
  useEffect(() => { if (t && !l) loadLyrics(t); }, [t?.id]);
  const again = () => loadLyrics(t, true);
  if (!l || l.kind === 'busy') return <Note text="Ищу текст" busy />;
  if (l.kind === 'sync') return <Karaoke key={l.id} lines={l.lines} shift={l.shift || 0} />;
  if (l.kind === 'text') return <div class="lyrics plain-text" data-nodrag><p class="lyrics-note">Для этой записи нет времени строк, поэтому текст не бежит.</p><p>{l.text}</p></div>;
  if (l.kind === 'instrumental') return <Note text="В этом треке нет слов" />;
  if (l.kind === 'error') return <Note text="Не получилось загрузить текст. Проверь интернет" button="Повторить" onClick={again} />;
  return <Note text="Текст не нашёлся. Проверь, правильно ли записаны название и исполнитель" button="Изменить название" onClick={onEdit} />;
}

const Note = ({ text, button, onClick, busy }) => (
  <div class="lyrics-empty"><p class={busy ? 'busy' : ''} role="status">{text}</p>{button && <button class="btn quiet" onClick={onClick}>{button}</button>}</div>
);

function Karaoke({ lines, shift }) {
  const box = useRef(), list = useRef(), touched = useRef(-Infinity);
  const [on, setOn] = useState(-1);
  const live = useRef({});
  live.current = { on, shift };

  useEffect(() => onPulse(() => {
    const now = songTime() - live.current.shift;
    let i = lines.length - 1;
    while (i >= 0 && lines[i].t > now) i--;
    if (i !== live.current.on) { live.current.on = i; setOn(i); }
    const words = list.current?.children[i]?.querySelectorAll('.w');
    words?.forEach((el, j) => {
      const w = lines[i].words[j];
      const p = S.still ? 1 : Math.min(1, Math.max(0, (now - w.t) / Math.max(0.05, w.end - w.t)));
      if (el.p !== p) { el.p = p; el.style.setProperty('--p', p.toFixed(3)); }
    });
  }), [lines]);

  // Поющаяся строка держится чуть выше середины.
  useEffect(() => {
    const b = box.current, el = list.current.children[Math.max(0, on)];
    if (!el || performance.now() - touched.current < LOOK_AROUND) return;
    b.scrollTo({ top: el.offsetTop - b.clientHeight * 0.42 + el.offsetHeight / 2, behavior: S.still ? 'instant' : 'smooth' });
  }, [on]);

  const look = () => { touched.current = performance.now(); };
  return (
    <div class="lyrics-wrap" data-nodrag>
      <div class="lyrics" ref={box} onTouchMove={look} onWheel={look}>
        <ol ref={list}>{lines.map((line, i) => (
          <li key={i} class={`${i === on ? 'on' : i < on ? 'past' : ''} ${line.rest ? 'rest' : ''}`}>
            <button aria-current={i === on ? 'true' : undefined} onClick={() => { touched.current = -Infinity; seek(line.t + shift); }}>
              {line.words.map((w, j) => <span class="w" key={j}>{w.text}</span>)}</button></li>
        ))}</ol>
        <p class="lyrics-note">Текст из открытой базы LRCLIB</p>
      </div>
      <div class="lyrics-shift">
        <button aria-label="Показывать текст раньше" onClick={() => shiftLyrics(-0.25)}>Раньше</button>
        <span>{shift ? `${shift > 0 ? '+' : '−'}${String(Math.abs(shift)).replace('.', ',')} с` : 'Время строк'}</span>
        <button aria-label="Показывать текст позже" onClick={() => shiftLyrics(0.25)}>Позже</button>
      </div>
    </div>
  );
}
