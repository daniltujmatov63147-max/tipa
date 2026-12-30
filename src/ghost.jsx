import { Imp } from './imp.jsx';
import { S } from './store.js';

/* Дьяволёнок Данилы и то, что на него надето. Вещи рисуются поверх и ходят вместе с головой. Координаты по картинке 640 на 640. */
const Gold = () => (
  <>
    <defs>
      <linearGradient id="w-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:#fff3b8" /><stop offset=".3" style="stop-color:#ffd24a" /><stop offset=".62" style="stop-color:#d48a12" /><stop offset="1" style="stop-color:#8a4d05" /></linearGradient>
      <linearGradient id="w-pad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:#5a3510" /><stop offset="1" style="stop-color:#241204" /></linearGradient>
      <radialGradient id="w-cup" cx=".38" cy=".3" r=".8"><stop offset="0" style="stop-color:#fffbe0" /><stop offset=".35" style="stop-color:#ffd650" /><stop offset=".75" style="stop-color:#cf8410" /><stop offset="1" style="stop-color:#7d4304" /></radialGradient>
    </defs>
    <path d="M196 246C190 60 452 60 446 246" fill="none" stroke="#7d4304" stroke-width="31" stroke-linecap="round" />
    <path d="M196 246C190 60 452 60 446 246" fill="none" stroke="url(#w-gold)" stroke-width="25" stroke-linecap="round" />
    <path d="M226 158C262 98 380 98 416 158" fill="none" stroke="url(#w-pad)" stroke-width="13" stroke-linecap="round" transform="translate(0 15)" />
    <path d="M212 152C238 100 290 88 330 90" fill="none" stroke="#fffdf0" stroke-width="5" stroke-linecap="round" opacity=".85" />
    {[[200, 1], [442, -1]].map(([x, k]) => (
      <g key={x} transform={`translate(${x} 264) scale(${k} 1)`}>
        <rect x="8" y="-45" width="23" height="90" rx="11" fill="url(#w-pad)" />
        <ellipse rx="23" ry="51" fill="url(#w-cup)" stroke="#7d4304" stroke-width="3" /><ellipse rx="13" ry="33" fill="none" stroke="#8a4d05" stroke-width="3" opacity=".55" />
        <path d="M-13-24C-9-37-3-41 3-41" fill="none" stroke="#fffdf0" stroke-width="5" stroke-linecap="round" />
      </g>))}
    <path class="wear-shine" d="M300 70l5 13 13 5-13 5-5 13-5-13-13-5 13-5zM446 200l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#fffdf0" />
  </>
);
const Hat = () => (
  <g transform="rotate(9 320 170)">
    <defs>
      <linearGradient id="w-hat" x1="0" y1="0" x2="1" y2="0"><stop offset="0" style="stop-color:#ff5fa2" /><stop offset=".45" style="stop-color:#ff8cc0" /><stop offset="1" style="stop-color:#c42a72" /></linearGradient>
      <clipPath id="w-cone"><path d="M322 6L250 176q70 26 142 0z" /></clipPath>
    </defs>
    <path d="M322 6L250 176q70 26 142 0z" fill="url(#w-hat)" />
    <g clip-path="url(#w-cone)" fill="none" stroke-width="15"><path d="M270 82l110 34" stroke="#ffe27a" /><path d="M250 124l160 48" stroke="#7fe0ff" /><path d="M285 42l80 25" stroke="#fff" /></g>
    <path d="M250 176q70 26 142 0" fill="none" stroke="#ffe27a" stroke-width="13" stroke-linecap="round" stroke-dasharray="1 16" />
    <g transform="translate(322 8)">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <ellipse key={a} cy="-15" rx="8" ry="17" fill={a % 90 ? '#fff' : '#ffe27a'} transform={`rotate(${a})`} />)}<circle r="10" fill="#fff" /></g>
  </g>
);
export const WEAR = { gold: Gold, birthday: Hat };

// wear: примерить вещь, не надевая. Без него на призраке то, что выбрано в наградах.
// act: чем он занят (src/imp-pose.js), front: отдельный слой с лапами поверх того, что он держит.
export function GhostArt({ wear = S.wear, online, act, idle, seed, front }) {
  if (front) return <Imp {...{ online, act, idle, seed }} layer="front" />;
  const Thing = WEAR[wear];
  return (
    <>
      <img class="ghost-glow" src="imp-glow.webp" alt="" draggable={false} />
      <Imp {...{ online, act, idle, seed }} layer={act?.hold ? 'back' : 'all'}>
        {Thing && <svg class="ghost-wear" viewBox="0 0 640 640" overflow="visible"><g><Thing /></g></svg>}
      </Imp>
    </>
  );
}
