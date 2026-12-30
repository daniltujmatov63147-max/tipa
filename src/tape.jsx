import { useMemo, useRef, useState } from 'preact/hooks';
import { GRID, INKS, WIDTHS, HUES, pathOf, simplify } from './letter.js';
import { Back, Close } from './icons.jsx';

/* Кассета послания: корпус красит --h, на наклейке рисунок отправителя. */
export function Drawing({ strokes = [], paper = 0, extra }) {
  return (
    <svg class="drawing" viewBox={`0 0 ${GRID[0]} ${GRID[1]}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width={GRID[0]} height={GRID[1]} fill={INKS[paper]} />
      {strokes.map((s, i) => <path key={i} d={pathOf(s.p)} stroke={INKS[s.c]} stroke-width={WIDTHS[s.w]} fill="none" stroke-linecap="round" stroke-linejoin="round" />)}
      {extra}
    </svg>
  );
}
const teeth = [0, 60, 120, 180, 240, 300];
export function Tape({ letter, turning, class: cls = '' }) {
  return (
    <span class={`tape-body scene ${turning ? 'turning' : ''} ${cls}`} style={{ '--h': HUES[letter.hue] }} aria-hidden="true">
      <svg viewBox="0 0 330 212">
        <rect x="4" y="4" width="322" height="204" rx="16" class="f2 rim" />
        <rect x="9" y="9" width="312" height="194" rx="12" fill="none" class="rim thin" opacity=".45" />
        {[[19, 19], [311, 19], [19, 193], [311, 193]].map(([x, y]) => <g key={x + y * 9} transform={`translate(${x} ${y}) rotate(${x + y})`}><circle r="4.8" class="f4" /><path d="M-3 0H3M0-3V3" class="screw" /></g>)}
        <path d="M72 208l9-33h168l9 33z" class="f1 rim thin" />
        {[[104, 5.5], [130, 4.5], [200, 4.5], [226, 5.5]].map(([x, r]) => <circle key={x} cx={x} cy="195" r={r} class="f0 rim thin" />)}
      </svg>
      <span class="tape-label"><Drawing strokes={letter.strokes} paper={letter.paper} /><b>{letter.title || 'Без названия'}</b></span>
      <svg class="tape-reels" viewBox="0 0 330 212">
        <rect x="83" y="74" width="164" height="48" rx="24" class="f0 rim" /><circle cx="118" cy="98" r="20" class="tape" /><circle cx="212" cy="98" r="15" class="tape" />
        <rect x="144" y="84" width="42" height="28" rx="4" class="rim thin f1" />
        {[118, 212].map((x) => <g key={x} transform={`translate(${x} 98)`}><circle r="13" class="f6" /><g class="reel"><circle r="9" class="f0" />{teeth.map((a) => <rect key={a} x="-1.500" y="-10.500" width="3" height="5" rx="1" class="f6" transform={`rotate(${a})`} />)}</g></g>)}
      </svg>
    </span>
  );
}

const NAMES = ['белый', 'чёрный', 'красный', 'оранжевый', 'жёлтый', 'зелёный', 'синий', 'фиолетовый'];
export function Draw({ strokes, paper, onChange }) {
  const [c, setC] = useState(1), [w, setW] = useState(1), [live, setLive] = useState(null);
  const box = useRef(), pts = useRef(null);
  const done = useMemo(() => strokes, [strokes]);
  const at = (e) => { const r = box.current.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * GRID[0], ((e.clientY - r.top) / r.height) * GRID[1]].map((v, i) => Math.max(0, Math.min(GRID[i], v))); };
  const down = (e) => { if (e.button) return; e.preventDefault(); box.current.setPointerCapture(e.pointerId); pts.current = [at(e)]; setLive([...pts.current]); };
  const move = (e) => {
    if (!pts.current) return;
    for (const x of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const p = at(x), q = pts.current.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.2) pts.current.push(p); }
    setLive([...pts.current]);
  };
  const up = () => { if (!pts.current) return; onChange({ strokes: [...strokes, { c, w, p: simplify(pts.current).map(([x, y]) => [Math.round(x), Math.round(y)]) }] }); pts.current = null; setLive(null); };
  return (
    <div class="draw">
      <div class="draw-box" ref={box} data-nodrag onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} role="img" aria-label="Обложка. Рисуй пальцем или мышью">
        <Drawing strokes={done} paper={paper} extra={live && <path d={pathOf(live)} stroke={INKS[c]} stroke-width={WIDTHS[w]} fill="none" stroke-linecap="round" stroke-linejoin="round" />} />
        {!strokes.length && !live && <p>Рисуй здесь</p>}
      </div>
      <div class="inks" role="group" aria-label="Цвет линии">{INKS.map((x, i) => <button key={x} style={{ background: x }} aria-label={`Цвет: ${NAMES[i]}`} aria-pressed={c === i} onClick={() => setC(i)} />)}</div>
      <div class="draw-acts">
        <span role="group" aria-label="Толщина" class="nibs">{WIDTHS.map((x, i) => <button key={x} class="icon" aria-label={['Тонкая', 'Средняя', 'Толстая'][i]} aria-pressed={w === i} onClick={() => setW(i)}><i style={{ width: `${4 + x * 1.3}px`, height: `${4 + x * 1.3}px` }} /></button>)}</span>
        <button class="btn" onClick={() => onChange({ paper: c })}>Залить фон</button>
        <button class="icon" aria-label="Отменить линию" disabled={!strokes.length} onClick={() => onChange({ strokes: strokes.slice(0, -1) })}><Back size={20} /></button>
        <button class="icon" aria-label="Стереть всё" disabled={!strokes.length} onClick={() => onChange({ strokes: [] })}><Close size={20} /></button>
      </div>
    </div>
  );
}
