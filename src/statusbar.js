import { subscribe } from './store.js';

/*
 * Полоса с часами на iPhone. iOS 26 не смотрит на theme-color, а берёт цвет у закреплённой непрозрачной полоски вверху
 * страницы: во всю ширину, выше 10 точек. И пересчитывает его, только когда закреплённый элемент появился или исчез
 * (WebKit: LocalFrameView::fixedContainerEdges, WebPage::didAddOrRemoveViewportConstrainedObjects).
 * Поэтому полоска своя, а при каждой смене цвета ставим вместо неё новую.
 */
const make = () => { const el = document.createElement('div'); el.className = 'status-strip'; el.setAttribute('aria-hidden', 'true'); return el; };
const meta = document.querySelector('meta[name=theme-color]');
const dab = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
let strip = make(), last = '', until = 0, timer = 0;
document.body.append(strip);

function paint(force) {
  const color = getComputedStyle(strip).backgroundColor;
  if (color === last && !force) return;
  last = color;
  const fresh = make();
  strip.replaceWith(fresh);
  strip = fresh;
  // Для прежних iOS и окна на компьютере: обычный #rrggbb, oklch там понимают не все.
  dab.fillStyle = color;
  dab.fillRect(0, 0, 1, 1);
  meta.content = `#${[...dab.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
// Тон приложения перетекает 0,7 с, всё это время полоса идёт за ним.
function follow() {
  timer = 0;
  paint();
  if (performance.now() < until) timer = setTimeout(follow, 90);
}
export function matchStatusBar() {
  until = performance.now() + 1100;
  if (!timer) timer = setTimeout(follow, 0);
}
subscribe(matchStatusBar);
for (const e of ['pageshow', 'resize']) addEventListener(e, () => { paint(true); matchStatusBar(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { paint(true); matchStatusBar(); } });
