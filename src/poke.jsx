import { useEffect, useMemo, useRef } from 'preact/hooks';
import { S, current, library } from './store.js';
import * as player from './player.js';
import { createPokes, hold, live, party } from './act.js';
import { BASS, KICK, onPulse } from './pulse.js';
import { Imp, poseImp } from './imp.jsx';
import { NOTE } from './eras.jsx';

const HOLD = 360, STRAY = 10; // сколько держать, миллисекунд, и насколько палец может уехать, точек

function toggle() {
  if (current()) player.toggle();
  else player.play(library().map((t) => t.id), { title: 'Вся музыка', shuffle: true });
}

/*
 * Прозрачная кнопка поверх персонажа. Нажатие: пауза или пуск. Удержание: граммофон разгоняется,
 * кассета отматывается, на волне и пикселях салют. Прокрутка и свайп браузер сам не считает нажатием.
 */
export function Poke({ look, class: cls = '' }) {
  const ref = useRef(), poke = useMemo(() => createPokes(toggle, { react: () => !S.still }), []);
  useEffect(() => {
    const el = ref.current;
    let g = null, held = false;
    const stop = () => {
      clearTimeout(g?.timer);
      if (g?.on) { hold(false); if (look === 'cassette') player.reelEnd(); }
      g = null;
    };
    const begin = () => {
      if (S.still || !g) return;
      g.on = held = true;
      if (look === 'gramophone') hold(true);
      else if (look === 'cassette') { if (player.reelStart()) hold(true); } else party();
    };
    const down = (e) => { if (e.button) return; stop(); held = false; g = { x: e.clientX, y: e.clientY, id: e.pointerId, timer: setTimeout(begin, HOLD) }; };
    const move = (e) => {
      if (!g || g.id !== e.pointerId) return;
      if (g.on) e.stopPropagation(); // пока держат, лист и вкладки не едут за пальцем
      else if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > STRAY) stop();
    };
    const still = (e) => { if (g?.on) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } };
    const click = (e) => { e.stopPropagation(); if (held) { held = false; return; } poke(); };
    const menu = (e) => e.preventDefault();
    const off = [['pointerdown', down], ['pointermove', move], ['touchmove', still, { passive: false }], ['click', click], ['contextmenu', menu]]
      .map(([k, f, o]) => { el.addEventListener(k, f, o); return () => el.removeEventListener(k, f, o); });
    for (const k of ['pointerup', 'pointercancel', 'blur']) addEventListener(k, stop);
    return () => { stop(); off.forEach((f) => f()); for (const k of ['pointerup', 'pointercancel', 'blur']) removeEventListener(k, stop); };
  }, [look]);
  return <button class={`poke ${cls && `on-${cls}`}`} ref={ref} aria-label={S.playing ? 'Дьяволёнок: пауза' : 'Дьяволёнок: играть'} />;
}

/* ---------- Луна и звёзды: ночь, музыка на паузе ---------- */

const STARS = [[14, 20, 2.2], [24, 52, 1.4], [33, 12, 1.6], [62, 9, 1.5], [70, 40, 1.8], [90, 62, 1.5], [8, 74, 1.5], [46, 30, 1.2]];
export function Night() {
  const ref = useRef();
  useEffect(() => (S.still ? undefined : onPulse(() => { const el = ref.current; if (el) { const v = live().sleep; el.style.opacity = v.toFixed(2); el.style.visibility = v > 0.02 ? '' : 'hidden'; } })), [S.still]);
  if (S.still) return null;
  return (
    <span class="night" ref={ref} aria-hidden="true" style={{ opacity: 0 }}>
      <svg class="moon" viewBox="0 0 40 40"><path d="M27 4A17 17 0 1 0 36 27 14 14 0 0 1 27 4z" /></svg>
      {STARS.map(([x, y, r], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%`, width: `${r * 2}px`, height: `${r * 2}px`, animationDelay: `${-i * 0.7}s` }} />)}
    </span>
  );
}

/* ---------- Гость на волне и пикселях: вылезает снизу, когда злится, спит или пускает салют ---------- */

const SALUTE = Array.from({ length: 20 }, (_, i) => ({ wait: (i * 0.13) % 1.5, side: Math.sin(i * 12.9), up: 0.75 + ((i * 7) % 5) / 12, size: 0.8 + (i % 4) * 0.22 }));
export function Visitor() {
  const ref = useRef();
  useEffect(() => {
    if (S.still) return undefined;
    const el = ref.current, p = {}, m = {};
    el.querySelectorAll('[data-p]').forEach((n) => { (p[n.dataset.p] ||= []).push(n); });
    let flying = -1;
    return onPulse((level, dt) => {
      const a = live(), out = Math.min(1, Math.max(a.rage, a.party, a.sleep, a.annoy) * 1.15);
      if (a.party > 0.12 && flying < 0) flying = 0;
      if (flying >= 0) { flying += dt; if (flying > 4) flying = -1; }
      el.style.visibility = out > 0.02 || flying >= 0 ? '' : 'hidden';
      if (el.style.visibility) return;
      p.rise[0].setAttribute('transform', `translate(0 ${((1 - out) * 130).toFixed(1)}) translate(${(-a.rage * 14).toFixed(1)} 50) scale(${(1 + a.rage * 0.25).toFixed(3)}) translate(0 -50)`);
      poseImp(p, a, m, dt, { kick: level(KICK), bass: level(BASS) });
      SALUTE.forEach((n, i) => {
        const t = flying < 0 ? -1 : (flying - n.wait) / 2.1, note = p.note[i];
        if (t < 0 || t > 1) { note.style.opacity = 0; return; }
        // Взлетают вверх и опускаются, как искры.
        const x = n.side * 190 * t - 40 * t, y = -45 - 330 * n.up * t + 290 * t * t;
        note.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(n.side * 60 * t).toFixed(1)}) scale(${n.size.toFixed(2)})`);
        note.style.opacity = Math.min(1, t * 8, (1 - t) * 2.5).toFixed(2);
      });
    });
  }, [S.still]);
  if (S.still) return null;
  return (
    <span class="scene visitor" ref={ref} aria-hidden="true" style={{ visibility: 'hidden' }}>
      <svg viewBox="-60 -70 120 120" overflow="visible">
        <g data-p="rise"><Imp /></g>
        {SALUTE.map((_, i) => <path key={i} data-p="note" d={NOTE[i % 3]} class="note" style={{ opacity: 0 }} />)}
      </svg>
    </span>
  );
}
