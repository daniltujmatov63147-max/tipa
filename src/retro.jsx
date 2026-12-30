import { useEffect, useRef, useState } from 'preact/hooks';
import { coverUrl, current, S } from './store.js';
import { HIGH, KICK } from './pulse.js';
import { BARS } from './spectrum.js';
import { useScene } from './eras.jsx';
import { artwork } from './catalog-tools.js';
import { GhostArt } from './ghost.jsx';

/* Ретро-проигрыватель: награда за пять десятилетий. Пластинка с обложкой вместо этикетки, игла идёт к центру вместе с песней. */
const put = (el, v) => el?.setAttribute('transform', v);
const LAMPS = 9;
export function Retro({ idle, online }) {
  const t = online?.track || current(), [pic, setPic] = useState('');
  useEffect(() => {
    let live = true;
    setPic('');
    if (online) setPic(artwork(online.track.art) || ''); else if (t?.cover) coverUrl(t.id).then((u) => live && setPic(u));
    return () => { live = false; };
  }, [t?.id, t?.coverAt, !!online]);
  const tops = useRef(new Float32Array(LAMPS)), arm = useRef(-8);
  const ref = useScene((p, m, level, dt, band) => {
    const duration = online ? online.audio?.duration : S.duration, pos = online ? online.audio?.currentTime : S.position;
    const kick = level(KICK), done = duration ? Math.min(1, pos / duration) : 0;
    m.a = ((m.a || 0) + dt * m.run * 200) % 360; // 33 оборота в минуту
    put(p.disc[0], `rotate(${m.a.toFixed(1)})`);
    // На паузе тонарм возвращается на стойку.
    const goal = m.run > 0.4 ? 12 + done * 19 : -8;
    arm.current += (goal - arm.current) * Math.min(1, dt * 2.6);
    put(p.arm[0], `rotate(${(arm.current + Math.sin(m.time * 6.6) * 0.25 * m.run).toFixed(2)})`);
    ref.current.style.setProperty('--b', kick.toFixed(3));
    for (let i = 0; i < LAMPS; i++) {
      const k = Math.floor((i / LAMPS) * BARS), now = Math.max(band(k), band(k + 1));
      tops.current[i] = Math.max(now, tops.current[i] - dt * 1.8);
      p.lamp[i].style.opacity = (0.16 + 0.84 * tops.current[i]).toFixed(2);
    }
    p.eye[0].style.opacity = (0.4 + 0.6 * Math.max(kick, level(HIGH) * 0.6)).toFixed(2);
  }, idle, true, online);
  return (
    <span class="scene retro" ref={ref}>
      <svg viewBox="0 0 330 212" overflow="visible">
        <defs>
          <linearGradient id="r-wood" x1="0" y1="0" x2="1" y2=".4"><stop offset="0" style="stop-color:#8a5227" /><stop offset=".3" style="stop-color:#a5672f" /><stop offset=".55" style="stop-color:#7c4620" /><stop offset="1" style="stop-color:#5a2f12" /></linearGradient>
          <linearGradient id="r-top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="c2" /><stop offset="1" class="c0" /></linearGradient>
          <linearGradient id="r-metal" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:#8e8a94" /><stop offset=".45" style="stop-color:#fff" /><stop offset="1" style="stop-color:#77737d" /></linearGradient>
          <clipPath id="r-label"><circle r="33" /></clipPath>
        </defs>
        <rect x="4" y="6" width="322" height="200" rx="16" fill="url(#r-wood)" />
        {[24, 58, 97, 141, 176].map((y, i) => <path key={y} d={`M8 ${y}q80 ${i % 2 ? 7 : -7} 160 0t154 0`} fill="none" stroke="#3d1f0a" stroke-width="1" opacity=".35" />)}
        <rect x="15" y="17" width="300" height="178" rx="9" fill="url(#r-top)" class="rim thin" />
        <circle cx="119" cy="106" r="85" fill="url(#r-metal)" /><circle cx="119" cy="106" r="81.500" class="f0" />
        <g transform="translate(119 106)"><g data-p="disc">
          {[77, 72, 67, 62, 57, 52, 47, 42].map((r) => <circle key={r} r={r} class="groove" />)}
          <path d="M0 0L30-74A80 80 0 0 1 58-55zM0 0L-30 74A80 80 0 0 1-58 55z" class="f5" opacity=".28" />
          <circle r="34.500" class="f4" />{pic ? <image href={pic} x="-33" y="-33" width="66" height="66" preserveAspectRatio="xMidYMid slice" clip-path="url(#r-label)" /> : <><circle r="33" class="f3" /><path d="M0-26V-12M0 26V12" class="line" /></>}
          <circle r="3.500" class="f0" /></g></g>
        {/* Тонарм: в покое лежит на стойке справа */}
        <circle cx="262" cy="46" r="19" class="f1 rim thin" /><rect x="258" y="120" width="13" height="9" rx="3" class="f3" />
        <g transform="translate(262 46)"><g data-p="arm" transform="rotate(-8)"><rect x="-6" y="-27" width="12" height="17" rx="3" fill="url(#r-metal)" /><path d="M0-14V84L-8 104" fill="none" stroke="url(#r-metal)" stroke-width="4.500" stroke-linejoin="round" /><path d="M-13 100l9 3-6 19-8-3z" class="f6" /><circle r="8" fill="url(#r-metal)" /><circle r="3" class="f0" /></g></g>
        {Array.from({ length: LAMPS }, (_, i) => <rect key={i} data-p="lamp" x={217 + i * 9.500} y="172" width="6" height="11" rx="2" fill={i > 6 ? '#ff7a5c' : i > 4 ? '#ffd25c' : '#8dfab0'} opacity=".16" />)}
        <circle cx="298" cy="146" r="9" fill="url(#r-metal)" /><path d="M298 146v-7" stroke="#333" stroke-width="2" /><circle data-p="eye" cx="226" cy="156" r="3.500" fill="#ff5a4a" />
      </svg>
      <span class="ghost"><GhostArt online={online} idle={idle} /></span>
    </span>
  );
}
