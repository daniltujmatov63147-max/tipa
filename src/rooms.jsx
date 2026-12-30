import { useEffect, useRef } from 'preact/hooks';
import { S, coverUrl, current } from './store.js';
import { artwork } from './catalog-tools.js';
import { BASS, HIGH, KICK, MID, onPulse } from './pulse.js';
import { advance, brush, createLayers, fit, flowOf, quiet } from './room-kit.js';
import { ART } from './room-art.js';
import { ROOMS, isOpen } from './room-list.js';
import { setRoom } from './actions.js';
import { Ghost } from './ui.jsx';
import { drawImp } from './imp-draw.js';
import { pose } from './imp-pose.js';
import { Lock, WaveLine } from './icons.jsx';

const FONTS = ['700 20px Unbounded', 'КОМПЫ HOLLOW'];
const fonts = () => document.fonts?.load(...FONTS).catch(() => {});

/* Комната: задний холст, дьяволёнок (и друзья рядом), передний холст. guests: [{ id, name, wear, dim, over }],
   over: что показать над призраком (облачко, реакции), self: то же для своего.
   Крутится от музыки (s.t), а дождь, снег и пар идут всегда (s.clock). */
export function RoomScene({ room, idle, online, guests = [], self, class: cls = '', children }) {
  const box = useRef(), state = useRef(quiet({ clock: 40, hop: 0 })), stage = useRef(null);
  const t = online ? online.track : current(), local = online ? S.tracks.get(t?.deviceId) : t;
  const key = local?.cover ? `${local.id}:${local.coverAt || 0}` : online ? artwork(t?.art) : '';
  state.current.title = t?.title || '';

  useEffect(() => {
    const el = box.current, [back, front] = el.querySelectorAll(':scope > canvas'), art = ART[room], s = state.current;
    s.memo = {};
    const layers = createLayers(art, back, front);
    const draw = () => {
      const p = layers.place;
      if (!p) return;
      layers.draw(s);
      const [sx, sy] = art.sway?.(s) || [0, 0], f = art.float?.(s) || { x: sx, y: sy, turn: 0 }, { seat } = art;
      const over = el.querySelectorAll(':scope > .room-over');
      el.querySelectorAll(':scope > .room-ghost').forEach((g, i) => {
        // Друзья покачиваются вразнобой, а не хором.
        const n = art.guests.length, far = i > n ? Math.floor((i - 1) / n) : 0, [gx, gy, gk] = i ? art.guests[(i - 1) % n] : [0, 0, 1];
        const walk = art.roam ? Math.sin(s.clock * 0.5 + i * 2.3) * art.roam * (i ? 0.5 : 1) : 0;
        const dx = gx + far * 34 + walk, dy = gy - far * 44, k = gk * 0.86 ** far, calm = Math.sin(s.clock * 1.4 + i * 1.7) * 2.4;
        const size = seat.size * k * p.s, x = p.x + (seat.x + dx + f.x) * p.s, y = p.y + (seat.y + dy + f.y + calm - s.hop * 5) * p.s;
        g.style.width = `${size.toFixed(1)}px`;
        g.style.transform = `translate(${(x - size / 2).toFixed(1)}px, ${(y - size / 2).toFixed(1)}px) rotate(${(f.turn + (art.roam ? Math.cos(s.clock * 0.5 + i * 2.3) * 2.6 : 0) + Math.sin(s.clock * 1.1 + i) * 1.6).toFixed(2)}deg)`;
        if (over[i]) { over[i].style.width = over[i].style.height = g.style.width; over[i].style.transform = g.style.transform.replace(/ rotate.*/, ''); over[i].style.setProperty('--slide', `${(Math.max(82, Math.min(el.clientWidth - 82, x)) - x).toFixed(0)}px`); over[i].style.setProperty('--drop', `${Math.max(0, 74 - (y - size * 0.38)).toFixed(0)}px`); }
      });
    };
    const size = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      layers.size(el.clientWidth, el.clientHeight);
      const p = layers.place, { seat } = art, r = seat.size * p.s;
      for (const [k, v] of [['--gx', p.x + seat.x * p.s - r * 0.4], ['--gy', p.y + seat.y * p.s - r * 0.34], ['--gw', r * 0.8]]) el.style.setProperty(k, `${v.toFixed(0)}px`);
      draw();
    };
    stage.current = { draw, s };
    const watch = new ResizeObserver(size);
    watch.observe(el);
    let live = true;
    fonts()?.then(() => live && size()); // вывески написаны шрифтом приложения
    return () => { live = false; watch.disconnect(); stage.current = null; };
  }, [room]);

  useEffect(() => {
    let live = true;
    const s = state.current, show = (img) => { if (live) { s.cover = img; stage.current?.draw(); } };
    (async () => {
      const url = local?.cover ? await coverUrl(local.id) : key;
      if (!url) return show(null);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = url;
      await img.decode();
      show(img);
    })().catch(() => show(null));
    return () => { live = false; };
  }, [key]);

  useEffect(() => {
    if (idle || S.still) { const s = state.current; Object.assign(s, { kick: 0, hop: 0 }); stage.current?.draw(); return; }
    const speed = () => (!online ? Number(S.playing) : online.track.kind === 'embed' && !online.native ? 0.6
      : Number(!online.audio?.paused && !online.audio?.ended && !online.problem && online.audio?.readyState >= 2));
    const tick = (level, dt, band) => {
      const s = state.current;
      s.run += (speed() - s.run) * Math.min(1, dt * 2.5);
      s.kick = level(KICK); s.hop += (s.kick - s.hop) * (1 - Math.exp(-dt * (s.kick > s.hop ? 16 : 7))); s.bass = level(BASS); s.mid = level(MID); s.high = level(HIGH);
      advance(s, dt);
      s.band = band; s.flow = flowOf(band);
      s.progress = online ? (online.audio?.currentTime || 0) / (online.duration || 1) : S.position / (S.duration || 1);
      stage.current?.draw();
    };
    // За краем экрана комната не рисуется, чтобы телефон не грелся.
    let off = null;
    const see = new IntersectionObserver(([e]) => { if (e.isIntersecting) off ||= onPulse(tick, true, online); else { off?.(); off = null; } });
    see.observe(box.current);
    return () => { see.disconnect(); off?.(); };
  }, [idle, S.still, online, room]);

  return (
    <div class={`room ${cls}`} ref={box}>
      <canvas aria-hidden="true" />
      <span class="room-ghost" aria-hidden="true"><Ghost online={online} idle={idle} act={ART[room].act} /></span>
      {guests.map((g, i) => <span key={g.id} class={`room-ghost guest ${g.dim ? 'dim-ghost' : ''}`} aria-hidden="true"><Ghost online={online} idle={idle} wear={g.wear} seed={i + 1} act={ART[room].act?.float && ART[room].act} /></span>)}
      <canvas aria-hidden="true" />
      {(self || guests.length > 0) && <span class="room-over">{self}</span>}
      {guests.map((g) => <span key={g.id} class="room-over">{g.over}<b>{g.name}</b>{g.dim && <small>{g.dim}</small>}</span>)}
      {children}
    </div>
  );
}

/* ---------- Выбор комнаты ---------- */

// Миниатюра это та же комната, нарисованная один раз.
let turn = Promise.resolve();
function Thumb({ id }) {
  const ref = useRef();
  useEffect(() => {
    let live = true;
    // По одной за кадр: девять комнат сразу задержали бы открытие страницы.
    turn = turn.then(() => new Promise(requestAnimationFrame)).then(async () => {
      if (!live) return;
      await fonts();
      const c = ref.current;
      if (!live || !c) return;
      const g = c.getContext('2d'), art = ART[id], p = fit(c.width, c.height), k = brush(g, p.s), s = quiet({ t: 2, clock: 3, kick: 0.4, bass: 0.6 });
      const layer = (f) => f && (g.setTransform(p.s, 0, 0, p.s, p.x, p.y), f(k, s));
      layer(art.back); layer(art.behind); layer(art.mid); layer(art.near);
      const { x, y, size } = art.seat;
      k.glow(x, y, size * 0.7, '#b26bff', 0.7);
      g.save(); g.translate(x - size / 2, y - size / 2); g.scale(size / 640, size / 640);
      drawImp(g, (p.s * size) / 640, pose({ time: 1, kick: 0.2 }, art.act), { time: 1 }); g.restore();
      layer(art.front); layer(art.before);
    }).catch(() => {});
    return () => { live = false; };
  }, [id]);
  return <canvas ref={ref} width="330" height="230" aria-hidden="true" />;
}

export function RoomPicker() {
  // Комната появляется вверху страницы: поднимаемся к ней, чтобы её было видно.
  const pick = (id) => (e) => { const page = e.currentTarget.closest('[data-scroll]'); setRoom(id); setTimeout(() => page?.scrollTo({ top: 0, behavior: S.still ? 'instant' : 'smooth' }), 60); };
  return (
    <ul class="room-picks">
      <li><button aria-pressed={!S.room} onClick={pick('')}><span class="room-pic none-pic"><WaveLine size={34} /></span><b>Без комнаты</b></button></li>
      {ROOMS.map((r) => {
        const open = isOpen(r);
        return <li key={r.id}><button aria-pressed={S.room === r.id} disabled={!open} onClick={pick(r.id)}>
          <span class="room-pic"><Thumb id={r.id} />{!open && <i><Lock size={26} /></i>}</span><b>{r.name}</b>{!open && <small>{r.hint}</small>}</button></li>;
      })}
    </ul>
  );
}
