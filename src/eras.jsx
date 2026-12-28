import { useEffect, useRef } from 'preact/hooks';
import { current, S } from './store.js';
import { BASS, HIGH, KICK, MID, onPulse } from './pulse.js';
import { BARS } from './spectrum.js';
import * as player from './player.js';
import { isHolding, live } from './act.js';
import { Imp, poseImp } from './imp.jsx';

/* Сцены старых песен: граммофон, у которого дьяволёнок крутит ручку, и кассета, на которой он сидит.
   Рисунок в SVG, цвет общий с приложением (--h и --k). Каждый кадр меняются только transform и opacity. */

const range = (n) => Array.from({ length: n }, (_, i) => i);
const CALM = { hold: 0, rage: 0, annoy: 0, sleep: 0, party: 0, jolt: 0 }; // в онлайн-плеере и ленте он просто играет
const put = (el, v) => el?.setAttribute('transform', v);

// Скорость набирается и гаснет плавно, как у настоящего мотора.
function useScene(draw, idle, needBars, online) {
  const ref = useRef(), latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    if (idle || S.still) return;
    // У виджета площадки нет доступа к звуку. Его мотор медленно крутится вхолостую.
    const speed = () => !online ? Number(S.playing) : online.track.kind === 'embed' && !online.native ? 0.38
      : Number(!online.audio?.paused && !online.audio?.ended && !online.problem && online.audio?.readyState >= 2);
    const el = ref.current, part = {}, m = { run: speed(), time: 0 };
    el.querySelectorAll('[data-p]').forEach((n) => { (part[n.dataset.p] ||= []).push(n); });
    return onPulse((level, dt, band) => {
      if (!ref.current) return;
      m.run += (speed() - m.run) * Math.min(1, dt * 3.5);
      const a = online ? CALM : live();
      latest.current(part, m, level, dt, band, a);
    }, needBars, online);
  }, [idle, S.still, online]);
  return ref;
}

/* ---------- Граммофон ---------- */

const NOTES = 11, MOUTH = [104, 84], HUB = [276, 186], IMP = [331, 181, 0.9];
// Восьмая, две восьмые под ребром и шестнадцатая.
export const NOTE = [
  'M-4 9a5.200 4 -20 1 0 5.200-3.600V-10c5 1.500 8 4.500 6.500 10 4-6 .5-11-3-14.500-1.500-1.600-3-3-3.500-5h-2.200V3.500A6 6 0 0 0-4 9z',
  'M-10 9a5 3.900 -20 1 0 5-3.500V-9l13-3V4a6 5 0 0 0-3-.4 5 3.900 -20 1 0 5 3.500V-17L-7-13V4.500A6 6 0 0 0-10 9z',
  'M-4 9a5.200 4 -20 1 0 5.200-3.600V-4c4 1 6 3 5.500 7 3-5 0-9-5.500-11v-3c4 1 6 3 5.500 7 3-5.500-.5-9.500-3.500-12-1.300-1.200-2-2.500-2.300-4h-2V3.500A6 6 0 0 0-4 9z',
];
const petal = (i, n, rx, ry, out) => { const a = (i / n) * 2 * Math.PI; return [Math.cos(a) * rx * out, Math.sin(a) * ry * out]; };
// Раструб в форме цветка: по краю идут округлые лепестки.
const flower = (n, rx, ry) => range(n).map((i) => {
  const a = petal(i, n, rx, ry, 1), b = petal(i + 1, n, rx, ry, 1), c = petal(i + 0.5, n, rx, ry, 1.2);
  return `${i ? '' : `M${a.map((v) => v.toFixed(1))}`}Q${c.map((v) => v.toFixed(1))} ${b.map((v) => v.toFixed(1))}`;
}).join('') + 'Z';

export function Gramophone({ idle, online }) {
  const notes = useRef(range(NOTES).map(() => ({ t: 9 }))), beat = useRef({ was: 0, wait: 0, n: 0 });
  // Держат палец: ручка и пластинка разгоняются, и музыка вместе с ними. Отпустили: всё плавно возвращается.
  useEffect(() => (online ? undefined : () => player.spin(1)), [online]);
  const ref = useScene((p, m, level, dt, band, mood) => {
    const go = mood.hold;
    m.time += dt * Math.max(m.run, go) * (1 + go * 2.8);
    if (!online) player.spin(1 + go * 0.85);
    const kick = level(KICK), a = m.time * 3.4, x = Math.cos(a) * 8, y = Math.sin(a) * 14;
    put(p.crank[0], `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    p.arm[0].setAttribute('x2', (HUB[0] + 14 + x).toFixed(2)); p.arm[0].setAttribute('y2', (HUB[1] + y).toFixed(2));
    // Лапа держит ручку, а сам он наклоняется вслед за ней. Во сне лапа соскальзывает.
    poseImp(p, mood, m, dt, { kick, bass: level(BASS), sly: go, lean: Math.sin(a - 0.6) * 4, left: mood.sleep > 0.4 || mood.rage > 0.4 ? undefined : [(HUB[0] + 18 + x - IMP[0]) / IMP[2], (HUB[1] + y - IMP[1]) / IMP[2]] });
    put(p.disc[0], `rotate(${((m.time * 200) % 360).toFixed(1)})`);
    const wob = Math.sin(m.time * 6.7);
    put(p.head[0], `translate(0 ${(wob * 0.6 * m.run).toFixed(2)})`);
    put(p.horn[0], `translate(222 128) rotate(${(-kick * 2.2).toFixed(2)}) scale(${(1 + kick * 0.05 + level(BASS) * 0.02).toFixed(3)}) translate(-222 -128)`);
    p.breath[0].style.opacity = (0.25 + 0.75 * Math.min(1, kick + level(MID) * 0.4)).toFixed(2);

    // Нота вылетает на удар, а в тихих местах просто время от времени.
    const b = beat.current;
    b.wait -= dt;
    b.wait -= dt * go * 2;
    if (m.run > 0.5 && b.wait < 0 && ((kick > 0.45 && kick > b.was) || b.wait < -0.55)) {
      const free = notes.current.findIndex((n) => n.t >= 1);
      if (free >= 0) {
        b.n++;
        notes.current[free] = { t: 0, life: 2.3 + (b.n % 4) * 0.3, side: [-1, 0.35, -0.45, 1][b.n % 4], size: 0.85 + Math.min(1, kick) * 0.55, spin: b.n % 2 ? 1 : -1 };
        b.wait = 0.24;
      }
    }
    b.was = kick;
    notes.current.forEach((n, i) => {
      const el = p.note[i];
      if (n.t >= 1) { if (n.t < 5) { el.style.opacity = 0; n.t = 9; } return; }
      n.t += (dt / n.life) * (0.25 + 0.75 * m.run);
      const t = Math.min(1, n.t), out = 1 - (1 - t) ** 2;
      const px = MOUTH[0] - 46 * out * (1 - 0.35 * t) + n.side * 46 * t + Math.sin(t * 9 + n.side * 3) * 7 * t, py = MOUTH[1] - 20 * out - 104 * t ** 1.25;
      put(el, `translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${(Math.sin(t * 6) * 16 * n.spin).toFixed(1)}) scale(${(n.size * (0.3 + 0.9 * Math.min(1, t * 3))).toFixed(3)})`);
      el.style.opacity = Math.min(1, t * 7, (1 - t) * 2.6).toFixed(2);
    });
  }, idle, false, online);
  return (
    <span class="scene gramophone" ref={ref}>
      <svg viewBox="0 0 393 240" overflow="visible">
        <defs>
          <linearGradient id="g-box" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="c3" /><stop offset=".45" class="c2" /><stop offset="1" class="c1" /></linearGradient>
          <linearGradient id="g-neck" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" class="c5" /><stop offset=".35" class="c4" /><stop offset="1" class="c1" /></linearGradient>
          <radialGradient id="g-horn" cx=".62" cy=".58" r=".62"><stop offset="0" class="c0" /><stop offset=".38" class="c2" /><stop offset=".78" class="c4" /><stop offset="1" class="c5" /></radialGradient>
          <radialGradient id="g-glow"><stop offset="0" class="lit a7" /><stop offset="1" class="lit a0" /></radialGradient>
          <linearGradient id="g-metal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="c6" /><stop offset=".5" class="c4" /><stop offset="1" class="c2" /></linearGradient>
        </defs>
        <ellipse cx="205" cy="229" rx="150" ry="9" fill="url(#g-glow)" opacity=".5" />
        {/* Ящик */}
        <path d="M124 222h158l-7-11H131z" fill="url(#g-box)" class="rim" /><path d="M136 176h134v35H136z" fill="url(#g-box)" class="rim" />
        <path d="M146 184h114v19H146z" class="f0 rim thin" rx="4" /><path d="M157 193.500q11.500-10 23 0t23 0 23 0 23 0" class="line" />
        <path d="M129 176h148l-9-13H138z" fill="url(#g-box)" class="rim" />
        {/* Пластинка */}
        <ellipse cx="200" cy="163" rx="58" ry="12.500" fill="url(#g-metal)" />
        <g transform="translate(200 160) scale(1 .205)"><circle r="56" class="f0" />
          <g data-p="disc">{[49, 43, 37, 31, 25].map((r) => <circle key={r} r={r} class="groove" />)}
            <path d="M0 0 22-50A55 55 0 0 1 46-30zM0 0-22 50A55 55 0 0 1-46 30z" class="f5" opacity=".34" /><circle r="17" class="f4" /><path d="M0 0V-17A17 17 0 0 1 17 0z" class="f6" opacity=".7" /><circle r="3" class="f0" /></g></g>
        {/* Держатель, труба и головка с иглой */}
        <path d="M262 168V136q0-12-13-12" fill="none" class="pipe" /><path d="M262 168V136q0-12-13-12" fill="none" class="pipe-shine" />
        <g data-p="head"><path d="M250 125q-4 20-28 21" fill="none" class="pipe" /><path d="M250 125q-4 20-28 21" fill="none" class="pipe-shine" /><circle cx="218" cy="147" r="8" fill="url(#g-metal)" class="rim" /><circle cx="218" cy="147" r="3.500" class="f0" /><path d="M215 154l-3 7" class="needle" /></g>
        <g data-p="horn">
          <path d="M254 119c-34-2-62-20-88-52C152 48 140 30 128 24L112 143c18-6 40-18 66-18 28 0 52 6 74 9z" fill="url(#g-neck)" class="rim" />
          <path d="M250 122C210 116 176 96 140 50M250 126c-40-2-84-10-122-22" class="seam" />
          <g transform="translate(104 84) rotate(-9)"><path d={flower(9, 45, 62)} fill="url(#g-horn)" class="rim" />
            {range(9).map((i) => { const [x, y] = petal(i, 9, 45, 62, 0.98); return <path key={i} d={`M12 6Q${(x * 0.5 + 9).toFixed(1)} ${(y * 0.5).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`} class="seam" />; })}
            <ellipse cx="12" cy="6" rx="13" ry="19" class="f0" /><ellipse data-p="breath" cx="4" cy="3" rx="40" ry="55" fill="url(#g-glow)" /></g>
        </g>
        {/* Ручка */}
        <circle cx={HUB[0] - 2} cy={HUB[1]} r="6.500" fill="url(#g-metal)" class="rim" />
        <line data-p="arm" x1={HUB[0]} y1={HUB[1]} x2={HUB[0] + 22} y2={HUB[1]} class="arm" />
        <g data-p="crank"><rect x={HUB[0] + 10} y={HUB[1] - 5} width="17" height="10" rx="5" fill="url(#g-metal)" class="rim" /></g>
        {range(NOTES).map((i) => <path key={i} data-p="note" d={NOTE[i % 3]} class="note" style={{ opacity: 0 }} />)}
        <Imp at={`translate(${IMP[0]} ${IMP[1]}) scale(${IMP[2]})`} />
      </svg>
    </span>
  );
}

/* ---------- Кассета ---------- */

const SIDE = 7, REELS = [[-54, 0], [54, 1]], REEL_X = 111, SEAT = [165, 39, 0.72];

export function Cassette({ idle, online }) {
  const t = online?.track || current(), tops = useRef(new Float32Array(SIDE));
  const ref = useScene((p, m, level, dt, band, mood) => {
    const duration = online ? online.audio?.duration : S.duration, pos = online ? online.audio?.currentTime : S.position;
    const kick = level(KICK), done = duration ? Math.min(1, pos / duration) : 0;
    // Держат палец: дьяволёнок вставляет карандаш в левую катушку и крутит назад, всё быстрее. В начале трека упирается.
    const go = mood.hold;
    m.held = isHolding() && !online ? (m.held || 0) + dt : 0;
    const back = go > 0.55 && m.held && pos > 0 ? Math.min(1, m.held / 2.5) : 0;
    if (back) player.reelBy(dt * (5 + back * 23));
    m.back = (m.back || 0) + ((back ? 1.6 + back * 2.4 : 0) - (m.back || 0)) * Math.min(1, dt * 8);
    m.turn = (m.turn || 0) + dt * m.back * 7;
    // Плёнка перематывается слева направо: полная катушка крутится медленнее.
    [1 - done, done].forEach((full, i) => {
      const r = 15 + 17 * Math.sqrt(full);
      p.tape[i].setAttribute('r', r.toFixed(2));
      m[i] = ((m[i] || 0) + (dt * (m.run * (1 - go) - m.back) * 3600) / r) % 360;
      put(p.reel[i], `rotate(${(-m[i]).toFixed(1)})`);
    });
    ref.current.style.setProperty('--b', kick.toFixed(3));
    const tilt = 9 + Math.sin(m.turn) * 5 * go, sink = Math.cos(m.turn) * 2 * go, up = (1 - Math.min(1, go * 1.25)) * -74;
    put(p.pencil[0], `translate(${REEL_X} 105) rotate(${tilt.toFixed(1)}) translate(0 ${(up + sink).toFixed(1)})`);
    p.pencil[0].style.opacity = Math.min(1, go * 3).toFixed(2);
    p.facet.forEach((el, i) => { const f = (((m.turn / 6.283 + i / 3) % 1) + 1) % 1; put(el, `translate(${(f * 9 - 4.5).toFixed(2)} 0)`); el.style.opacity = (Math.sin(f * Math.PI) * 0.75).toFixed(2); });
    const shift = -10 * go, rad = (tilt * Math.PI) / 180, grip = -56 + up + sink;
    put(p.seat[0], `translate(${SEAT[0] + shift} ${SEAT[1]}) scale(${SEAT[2]})`);
    poseImp(p, mood, m, dt, { kick, bass: level(BASS), sly: go * 0.75, lean: go * -5, left: go > 0.15 && mood.rage < 0.4 ? [(REEL_X - Math.sin(rad) * grip - SEAT[0] - shift) / SEAT[2], (105 + Math.cos(rad) * grip - SEAT[1]) / SEAT[2]] : undefined });
    const v = tops.current;
    for (let i = 0; i < SIDE; i++) {
      const k = Math.floor((i / SIDE) * BARS), now = Math.max(band(k), band(k + 1), band(k + 2));
      v[i] = Math.max(now, v[i] - dt * 1.8);
      const s = `scale(1 ${(0.08 + 0.92 * v[i]).toFixed(3)})`;
      put(p.left[i], s); put(p.right[i], s);
    }
    p.led[0].style.opacity = (0.35 + 0.65 * Math.max(kick, level(HIGH) * 0.6)).toFixed(2);
  }, idle, true, online);
  const bar = (i, x, side) => <g key={side + i} transform={`translate(${x} 70)`}><rect data-p={side} x="-3" y="-38" width="6" height="38" rx="1.500" class="f6" transform="scale(1 .08)" /></g>;
  return (
    <span class="scene cassette" ref={ref}>
      <svg viewBox="0 0 330 212" overflow="visible">
        <defs>
          <linearGradient id="k-shell" x1="0" y1="0" x2=".5" y2="1"><stop offset="0" class="c3" /><stop offset=".4" class="c1" /><stop offset="1" class="c0" /></linearGradient>
          <linearGradient id="k-label" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="c5" /><stop offset=".5" class="c4" /><stop offset="1" class="c3" /></linearGradient>
          <linearGradient id="k-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="c6 a3" /><stop offset=".4" class="c6 a0" /></linearGradient>
          <clipPath id="k-window"><rect x="75" y="80" width="180" height="50" rx="25" /></clipPath>
        </defs>
        <rect x="6" y="6" width="318" height="200" rx="15" fill="url(#k-shell)" class="rim" />
        <rect x="10" y="10" width="310" height="192" rx="12" fill="none" class="rim thin" opacity=".5" />
        {[[19, 19], [311, 19], [19, 193], [311, 193]].map(([x, y]) => <g key={x + y * 9} transform={`translate(${x} ${y}) rotate(${x + y})`}><circle r="4.800" class="f3" /><path d="M-3 0H3M0-3V3" class="screw" /></g>)}
        <path d="M38 16h254l12 12v128a7 7 0 0 1-7 7H33a7 7 0 0 1-7-7V28z" fill="url(#k-label)" />
        <path d="M26 74h278v5H26zM26 131h278v3H26z" class="f1" opacity=".5" />
        {range(SIDE).map((i) => bar(i, 46 + i * 9, 'left'))}{range(SIDE).map((i) => bar(i, 284 - i * 9, 'right'))}
        <rect x="69" y="75" width="192" height="60" rx="30" class="f1" /><rect x="75" y="80" width="180" height="50" rx="25" class="f0 rim thin" />
        <g clip-path="url(#k-window)">{REELS.map(([x, i]) => <circle key={i} data-p="tape" cx={165 + x} cy="105" r={i ? 15 : 32} class="tape" />)}
          <rect x="136" y="91" width="58" height="28" rx="4" class="rim thin" fill="url(#k-glass)" /><path d="M146 119v-5M155.500 119v-3M165 119v-5M174.500 119v-3M184 119v-5" class="tick" /></g>
        {REELS.map(([x, i]) => <g key={i} transform={`translate(${165 + x} 105)`}><circle r="15.500" class="f6" /><g data-p="reel"><circle r="11" class="f0" />{range(6).map((k) => <rect key={k} x="-1.700" y="-12" width="3.400" height="5.500" rx="1" class="f6" transform={`rotate(${k * 60})`} />)}</g></g>)}
        <rect x="75" y="80" width="180" height="50" rx="25" fill="url(#k-glass)" />
        <rect x="36" y="137" width="258" height="22" rx="4" class="paper" />
        <path d="M72 206l9-34h168l9 34z" class="f1 rim thin" /><circle data-p="led" cx="165" cy="183" r="3" class="f6" />
        {[[104, 5.500], [130, 4.500], [200, 4.500], [226, 5.500]].map(([x, r]) => <circle key={x} cx={x} cy="194" r={r} class="f0 rim thin" />)}
        <clipPath id="k-pencil"><rect x="-4.500" y="-84" width="9" height="74" /></clipPath>
        <g data-p="pencil" opacity="0"><path d="M0 0-4.500-13h9z" fill="#ffe3b8" class="rim thin" /><path d="M0 0-1.800-5h3.600z" class="f0" /><rect x="-4.500" y="-84" width="9" height="71" fill="#ffb63d" class="rim thin" />
          <g clip-path="url(#k-pencil)">{range(3).map((i) => <rect key={i} data-p="facet" x="-1.300" y="-84" width="2.600" height="71" fill="#c96a10" />)}</g>
          <rect x="-5" y="-90" width="10" height="7" class="f6 rim thin" /><rect x="-4.500" y="-98" width="9" height="9" rx="3" fill="#ff7fa5" class="rim thin" /></g>
        <g data-p="seat" transform={`translate(${SEAT[0]} ${SEAT[1]}) scale(${SEAT[2]})`}><Imp /></g>
      </svg>
      <b class="tape-title">{t ? t.title : 'Hollow Music'}</b>
    </span>
  );
}
