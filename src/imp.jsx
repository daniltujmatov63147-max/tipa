import { useEffect, useRef } from 'preact/hooks';
import { S } from './store.js';
import { BASS, KICK, MID, onPulse } from './pulse.js';
import { drawImp } from './imp-draw.js';
import { pose } from './imp-pose.js';

const WIDE = 1.4; // холст шире картинки, чтобы поднятым лапам было место (.ghost canvas)

// Живой дьяволёнок: дышит, качает головой в такт, шевелит когтями и хвостом. Когда его не видно, не рисуется.
export function Imp({ online, act, idle, seed = 0, layer = 'all', children }) {
  const ref = useRef(), latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    const el = ref.current, c = el.querySelector('canvas'), g = c.getContext('2d'), s = { time: 1, beat: 0, kick: 0, bass: 0, mid: 0, run: 0, seed };
    // Удар в музыке это скачок за один кадр. Тело догоняет его мягко, иначе движения дёргаются.
    const ease = (k, v, dt, up, down) => { s[k] += (v - s[k]) * (1 - Math.exp(-dt * (v > s[k] ? up : down))); };
    let hidden = false, check = 0;
    const draw = () => {
      if (!c.width) return;
      const k = c.width / (640 * WIDE), a = latest.current;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      g.setTransform(k, 0, 0, k, 640 * 0.2 * k, 640 * 0.2 * k);
      const head = drawImp(g, k, pose(s, a, a?.t), { time: s.time, seed, layer });
      const wear = el.querySelector('.ghost-wear > g');
      if (wear && head) {
        const m = head.scale(0.9).translate(-320, -250);
        wear.setAttribute('transform', `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => v.toFixed(3))})`);
      }
    };
    const size = () => {
      const w = Math.round(c.clientWidth * Math.min(3, devicePixelRatio || 1));
      if (w && w !== c.height) c.width = c.height = w;
      draw();
    };
    const box = new ResizeObserver(size);
    box.observe(c);
    if (idle || S.still) return () => box.disconnect();
    const tick = (level, dt) => {
      // Экран под плеером остаётся на месте, но закрыт: там двигаться незачем.
      if ((check -= dt) < 0) { check = 0.5; hidden = !!el.closest('[inert]'); }
      if (hidden) return;
      const on = online ? (online.track?.kind === 'embed' && !online.native) || !!(online.audio && !online.audio.paused && !online.audio.ended) : S.playing;
      s.run += (Number(on) - s.run) * Math.min(1, dt * 3);
      ease('kick', level(KICK), dt, 16, 7); ease('bass', level(BASS), dt, 8, 5); ease('mid', level(MID), dt, 14, 9);
      s.time += dt; s.beat += dt * s.run * (1 + s.bass * 0.6);
      draw();
    };
    let off = null;
    const see = new IntersectionObserver(([e]) => { if (e.isIntersecting) off ||= onPulse(tick, false, online); else { off?.(); off = null; } });
    see.observe(c);
    return () => { box.disconnect(); see.disconnect(); off?.(); };
  }, [idle, S.still, online, seed, layer]);
  return <span class="ghost-body" ref={ref}><canvas />{children}</span>;
}
