/* Настоящее преломление по краю стекла. Работает только в Chrome и Edge на компьютере: Safari не умеет искажать фон
   (WebKit 245510), там остаются прозрачность, блик и ободок из style.css. */
const can = !!navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium') && !/Android|iPhone|iPad/.test(navigator.userAgent);
const NS = 'http://www.w3.org/2000/svg';
let count = 0;

// Карта сдвига: в красном канале сдвиг по x, в зелёном по y. Середина ровная, край загнут внутрь.
function lens(w, h, r, bezel) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + 0.5 - w / 2, py = y + 0.5 - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.hypot(ox, oy);
    const inside = r - len - Math.min(Math.max(qx, qy), 0), k = Math.max(0, 1 - Math.max(0, inside) / bezel) ** 2;
    const nx = len ? ox / len : qx > qy ? 1 : 0, ny = len ? oy / len : qx > qy ? 0 : 1, i = (y * w + x) * 4;
    d[i] = 128 - Math.sign(px) * nx * k * 127; d[i + 1] = 128 - Math.sign(py) * ny * k * 127; d[i + 2] = 128; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

const node = (name, attrs, ...kids) => {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  e.append(...kids);
  return e;
};

export function refract(el) {
  if (!can || !el || matchMedia('(prefers-reduced-transparency: reduce)').matches) return () => {};
  let svg = null, timer = 0;
  const build = () => {
    const w = el.offsetWidth, h = el.offsetHeight;
    if (w < 20 || h < 20) return;
    const id = `glass${++count}`, r = Math.min(h / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
    const only = (row) => ['1 0 0 0 0', '0 1 0 0 0', '0 0 1 0 0'].map((v, i) => (i === row ? v : '0 0 0 0 0')).join(' ') + ' 0 0 0 1 0';
    const f = node('filter', { id, filterUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h, 'color-interpolation-filters': 'sRGB' },
      node('feImage', { href: lens(w, h, r, Math.min(20, h / 2)), x: 0, y: 0, width: w, height: h, result: 'map' }),
      // Цвета гнутся по-разному, отсюда радужная кромка.
      ...[52, 60, 68].flatMap((scale, i) => [
        node('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale, xChannelSelector: 'R', yChannelSelector: 'G', result: `d${i}` }),
        node('feColorMatrix', { in: `d${i}`, values: only(i), result: `c${i}` })]),
      node('feBlend', { in: 'c0', in2: 'c1', mode: 'screen', result: 'a' }), node('feBlend', { in: 'a', in2: 'c2', mode: 'screen' }));
    const next = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, f);
    document.body.append(next);
    el.style.backdropFilter = `url(#${id}) blur(3px) saturate(1.5)`;
    el.dataset.refract = '';
    svg?.remove(); svg = next;
  };
  const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(build, 120); });
  ro.observe(el);
  return () => { ro.disconnect(); clearTimeout(timer); svg?.remove(); el.style.backdropFilter = ''; delete el.dataset.refract; };
}

// Блик загорается там, где коснулись.
addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.('.btn, .mini, nav, .play-big');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--x', `${(e.clientX - r.left).toFixed(0)}px`);
  el.style.setProperty('--y', `${(e.clientY - r.top).toFixed(0)}px`);
}, { passive: true });
