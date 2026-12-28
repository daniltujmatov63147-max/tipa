/*
 * Дьяволёнок Hollow Music, нарисованный для этих сцен с нуля: круглый чертёнок с динамиком в животе,
 * огоньком между рожками и хвостом-ноткой. Начало координат в середине тела, стоит на y = 50.
 */
const put = (el, v) => el?.setAttribute('transform', v);
const show = (el, on) => { const v = on ? '' : 'none'; if (el && el.style.display !== v) el.style.display = v; };
const FLAME = 'M0-33C-13-36-17-48-9-59-8-53-4-52-3-55-3-64 1-71 6-76 5-67 16-60 15-48 14-39 8-34 0-33Z';

export function Imp({ at = 'translate(0 0)' }) {
  return (
    <g transform={at}><g data-p="imp">
      <defs>
        <radialGradient id="i-body" cx=".38" cy=".26" r=".85"><stop offset="0" class="c5" /><stop offset=".45" class="c4" /><stop offset="1" class="c2" /></radialGradient>
        <radialGradient id="i-heat"><stop offset="0" style={{ stopColor: '#ffd27a', stopOpacity: .95 }} /><stop offset=".35" style={{ stopColor: '#ff5f5f', stopOpacity: .55 }} /><stop offset="1" style={{ stopColor: '#ff2f6d', stopOpacity: 0 }} /></radialGradient>
        <linearGradient id="i-fire" x1="0" y1="1" x2="0" y2="0"><stop offset="0" style={{ stopColor: '#ffe9a8' }} /><stop offset=".45" style={{ stopColor: '#ff9a4d' }} /><stop offset="1" style={{ stopColor: '#ff3d6e' }} /></linearGradient>
      </defs>
      <circle data-p="aura" r="112" fill="url(#i-heat)" opacity="0" />
      <g data-p="tail"><path d="M25 33C48 42 61 28 53 13 50 6 54-1 60-5" class="limb" /><path d="M57-3a6.500 4.800-24 1 0 6-5V-24c5 1 8 4 8 9 4-8-1-14-11-17v21A7 7 0 0 0 57-3z" class="f6" /></g>
      <path data-p="armR" d="" class="limb" /><circle data-p="handR" r="7.500" class="f5 rim" />
      <ellipse cx="-14" cy="47" rx="12" ry="6.500" class="f3 rim" /><ellipse cx="14" cy="47" rx="12" ry="6.500" class="f3 rim" />
      <g data-p="torso">
        <g data-p="fire"><path d={FLAME} fill="url(#i-fire)" /><path d={FLAME} transform="translate(0 -14) scale(.5 .55)" fill="#fff3c9" /></g>
        <path d="M-33-19C-50-24-56-39-46-52-44-42-34-37-19-34zM33-19C50-24 56-39 46-52 44-42 34-37 19-34z" class="f6 rim" />
        <path d="M0-39C24-39 39-22 39 5 39 32 23 47 0 47S-39 32-39 5C-39-22-24-39 0-39Z" fill="url(#i-body)" class="rim" />
        <path data-p="blush" d="M0-39C24-39 39-22 39 5 39 32 23 47 0 47S-39 32-39 5C-39-22-24-39 0-39Z" fill="#ff4632" opacity="0" />
        <g transform="translate(0 28)"><circle r="14.500" class="f1 rim" /><g data-p="cone"><circle r="10.500" class="f3" /><circle r="4.800" class="f5" /></g></g>
        {/* Обычный взгляд */}
        <g data-p="open"><g data-p="lids"><ellipse cx="-14" cy="-10" rx="10" ry="12.500" class="f6" /><ellipse cx="14" cy="-10" rx="10" ry="12.500" class="f6" />
          <g data-p="look"><circle cx="-12.500" cy="-8.500" r="5" class="f0" /><circle cx="12.500" cy="-8.500" r="5" class="f0" /><circle cx="-10.500" cy="-10.700" r="1.700" class="f6" /><circle cx="14.500" cy="-10.700" r="1.700" class="f6" /></g></g></g>
        <path data-p="smile" d="M-9 5Q0 12 10 4.500M4 8l1 4.500 3-5.500" class="mouth" />
        {/* Ехидный: прищур и ухмылка на пол-лица */}
        <g data-p="sly"><path d="M-25-9Q-14-13-4-6-7 3-15 3-23 2-25-9zM25-9Q14-13 4-6 7 3 15 3 23 2 25-9z" class="f6" /><circle cx="-13" cy="-3.800" r="4" class="f0" /><circle cx="13" cy="-3.800" r="4" class="f0" />
          <path d="M-26-17Q-13-19-3-10M26-23Q14-25 4-12" class="brow" /><path d="M-19 5Q-2 13 21 2 18 20 1 19-13 18-19 5z" class="f6 rim" /><path d="M-11 8.500-9 16.500M-3 10-2 18.500M6 8.700 7 18M14 6 14.500 14" class="tooth" /></g>
        {/* Злой: белые глаза без зрачков и оскал */}
        <g data-p="mad"><path d="M-27-17-4-5Q-7 4-15 3-25 1-27-17zM27-17 4-5Q7 4 15 3 25 1 27-17z" fill="#fff7d6" /><path d="M-29-22-3-9M29-22 3-9" class="brow" />
          <path d="M-18 7l6-2 6 3 6-3 6 3 6-3 6 2-3 9-6-3-5 3.500-5-3.500-5 3.500-6-3z" fill="#fff7d6" class="rim" /></g>
        {/* Спит */}
        <g data-p="shut"><path d="M-23-8Q-14-1-5-8M5-8Q14-1 23-8" class="mouth" /><ellipse data-p="snore" cx="1" cy="7" rx="3.500" ry="3" class="f0" /></g>
        <g data-p="cap"><path d="M-27-29C-22-52-2-61 20-54 41-49 50-36 53-21 41-30 34-33 27-31z" class="f3 rim" /><path d="M-13-46Q0-35 3-31M8-56Q20-44 21-32" class="seam" /><rect x="-32" y="-34" width="64" height="11" rx="5.500" class="f6 rim" /><circle cx="54" cy="-17" r="7" class="f6 rim" /></g>
      </g>
      <path data-p="armL" d="" class="limb" /><circle data-p="handL" r="7.500" class="f5 rim" />
      {[0, 1, 2].map((i) => <path key={i} data-p="zzz" d="M-6-7H6L-6 7H6" class="zzz" opacity="0" />)}
    </g></g>
  );
}

/** left и right это места лап в координатах дьяволёнка; если не заданы, лапы опущены. sly от 0 до 1: ухмылка. */
export function poseImp(p, a, m, dt, { kick = 0, bass = 0, left, right, sly = 0, lean = 0 } = {}) {
  const now = (m.imp = (m.imp || 0) + dt), hot = Math.max(a.rage, sly * 0.8), z = a.sleep;
  const shake = a.rage * 2.6 + sly * 0.9;
  put(p.imp[0], `translate(${(Math.sin(now * 71) * shake).toFixed(2)} ${(Math.cos(now * 57) * shake * 0.7 - a.rage * 5).toFixed(2)}) scale(${(1 + a.rage * 0.1).toFixed(3)})`);
  // Во сне дышит медленно и глубоко, в музыке покачивается, от нажатия сжимается и возвращается.
  const breath = Math.sin(now * (z > 0.5 ? 1.5 : 2.6)) * (0.012 + z * 0.03), squash = 1 + breath + kick * 0.05 + a.jolt * 0.5;
  put(p.torso[0], `translate(0 ${(47 + z * 3).toFixed(1)}) rotate(${(lean + z * 7 + Math.sin(now * 2.2) * 1.5 * (1 - z)).toFixed(2)}) scale(${(2 - squash).toFixed(3)} ${squash.toFixed(3)}) translate(0 -47)`);
  put(p.cone[0], `scale(${(1 + kick * 0.24 + bass * 0.08).toFixed(3)})`);
  put(p.tail[0], `rotate(${(Math.sin(now * (2 + hot * 13)) * (5 + hot * 9) * (1 - z * 0.8) + z * 16).toFixed(1)} 26 34)`);
  // Огонёк: во сне почти гаснет, в злости вырастает втрое.
  const f = (0.62 + kick * 0.3 + hot * 1.35) * (1 - z * 0.75), sway = Math.sin(now * 9) * 4 + Math.sin(now * 23) * 2 * hot;
  put(p.fire[0], `translate(0 -34) skewX(${sway.toFixed(1)}) scale(${(0.72 + hot * 0.75).toFixed(3)} ${(f * (1 + Math.sin(now * 17) * 0.06)).toFixed(3)}) translate(0 34)`);
  p.aura[0].style.opacity = (hot * (0.86 + Math.sin(now * 5) * 0.1)).toFixed(3);
  p.blush[0].style.opacity = (a.rage * 0.5 + sly * 0.16 + a.annoy * 0.14).toFixed(3);
  const mad = a.rage > 0.3 || a.annoy > 0.75, grin = !mad && sly > 0.25, doze = !mad && !grin && z > 0.45;
  show(p.mad[0], mad); show(p.sly[0], grin); show(p.shut[0], doze); show(p.open[0], !mad && !grin && !doze); show(p.smile[0], !mad && !grin && !doze);
  // Моргает раз в несколько секунд, а засыпая, закрывает глаза постепенно.
  const blink = now % 4.3 < 0.13 ? 0.1 : 1;
  put(p.lids[0], `translate(0 -8) scale(1 ${(blink * Math.max(0.1, 1 - z * 1.7)).toFixed(2)}) translate(0 8)`);
  put(p.look[0], `translate(${(Math.sin(now * 0.7) * 1.8 - (left ? 2 : 0)).toFixed(1)} ${(Math.cos(now * 0.9) * 0.9 + (left ? 2 : 0)).toFixed(1)})`);
  // Колпак падает сверху, а когда разбудили, слетает.
  const cap = Math.max(0, Math.min(1, (z - 0.35) / 0.4));
  p.cap[0].style.opacity = Math.min(1, cap * 2).toFixed(2);
  put(p.cap[0], `translate(${((1 - cap) * 10).toFixed(1)} ${((cap - 1) * 44).toFixed(1)}) rotate(${((1 - cap) * 24).toFixed(1)})`);
  put(p.snore[0], `translate(1 7) scale(${(1 + Math.sin(now * 1.5) * 0.28).toFixed(2)}) translate(-1 -7)`);
  p.zzz.forEach((el, i) => {
    const t = (now * 0.24 + i / 3) % 1;
    el.style.opacity = (z > 0.6 ? Math.min(1, t * 5, (1 - t) * 3) * (z - 0.6) * 2.5 : 0).toFixed(2);
    put(el, `translate(${(-30 - 34 * t + Math.sin(t * 8) * 5).toFixed(1)} ${(-32 - 62 * t).toFixed(1)}) rotate(${(Math.sin(t * 6) * 14).toFixed(1)}) scale(${(0.45 + t * 0.75).toFixed(2)})`);
  });
  const arm = (path, dot, side, hand) => {
    const up = a.party * (0.8 + Math.sin(now * 14 + side) * 0.2) + a.rage;
    const [x, y] = hand || [side * (47 + up * 8), 22 - up * 62 + Math.sin(now * 2.6 + side) * 2];
    const sx = side * 33, sy = 8;
    path.setAttribute('d', `M${sx} ${sy}Q${((sx + x) / 2 + side * 4).toFixed(1)} ${((sy + y) / 2 + 9).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`);
    dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1));
  };
  arm(p.armL[0], p.handL[0], -1, left); arm(p.armR[0], p.handR[0], 1, right);
}
