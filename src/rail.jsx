import { useLayoutEffect, useRef } from 'preact/hooks';
import { S } from './store.js';
import { setSide } from './actions.js';
import { createSpring } from './motion.js';
import { Pin } from './icons.jsx';

/*
 * Разделы слева на компьютере. Свёрнуты в иконки, под курсором выезжают поверх страницы, страница при этом стоит.
 * Булавка держит панель открытой, и тогда страница сдвигается. Ширина тянется за правый край.
 */
export const RAIL = 80, NARROW = 170, WIDEST = 380, USUAL = 208;
const OPEN_AFTER = 110, CLOSE_AFTER = 260; // чтобы не дёргалась, когда курсор просто пролетел мимо
export const fitSide = (w) => Math.round(Math.max(NARROW, Math.min(WIDEST, w)));

export function useRail(box, on) {
  const api = useRef(null), { pinned, width } = S.side;
  useLayoutEffect(() => {
    if (!on) return undefined;
    const el = box.current, root = document.documentElement;
    let wide = S.side.width, timer = 0, hover = false, keys = false, tapped = false, drag = null;
    // open: насколько выехала панель, push: насколько из-за неё сдвинута страница.
    const paint = () => {
      const o = Math.max(0, open.x);
      el.style.setProperty('--open', Math.min(1, o).toFixed(3));
      el.style.setProperty('--over', (Math.min(1, o * 3) * (1 - Math.min(1, push.x))).toFixed(3));
      el.style.setProperty('--w', `${(RAIL + (wide - RAIL) * o).toFixed(1)}px`);
      root.style.setProperty('--rail', `${(RAIL + (wide - RAIL) * Math.max(0, push.x)).toFixed(1)}px`);
    };
    const start = S.side.pinned ? 1 : 0;
    const open = createSpring(() => paint(), { response: 0.34, damping: 0.95, at: start });
    const push = createSpring(() => paint(), { response: 0.4, damping: 1, at: start });
    const settle = () => {
      const out = S.side.pinned || hover || keys || tapped || !!drag;
      el.toggleAttribute('data-open', out);
      if (!drag) open.to(out ? 1 : 0);
      push.to(S.side.pinned ? 1 : 0);
    };
    const later = (ms, f) => { clearTimeout(timer); timer = setTimeout(() => { f(); settle(); }, ms); };
    const enter = (e) => { if (e.pointerType !== 'touch') later(OPEN_AFTER, () => { hover = true; }); };
    const leave = (e) => { if (e.pointerType !== 'touch') later(CLOSE_AFTER, () => { hover = false; }); };
    const focus = (e) => { keys = e.target.matches(':focus-visible'); settle(); };
    const blur = (e) => { if (!el.contains(e.relatedTarget)) { keys = false; settle(); } };
    const esc = (e) => { if (e.key === 'Escape' && (keys || tapped || hover)) { keys = hover = tapped = false; settle(); } };
    // Сенсорный экран: нажатие на пустое место панели открывает её, нажатие мимо закрывает.
    const tap = (e) => {
      if (e.pointerType !== 'touch') return;
      const inside = el.contains(e.target);
      if (inside ? !e.target.closest('button, .edge') : tapped) { tapped = inside; settle(); }
    };

    const edge = el.querySelector('.edge');
    const grab = (e) => {
      if (e.button) return;
      e.preventDefault(); e.stopPropagation();
      clearTimeout(timer);
      edge.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, off: e.clientX - el.getBoundingClientRect().right, at: e.clientX, moved: false };
      el.setAttribute('data-drag', '');
    };
    const pull = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      e.stopPropagation();
      if (!drag.moved && Math.abs(e.clientX - drag.at) < 4) return;
      drag.moved = true;
      const w = Math.max(RAIL, Math.min(WIDEST, e.clientX - drag.off));
      drag.w = w;
      el.toggleAttribute('data-open', w > RAIL + 30);
      // Уже самой узкой панель сворачивается под рукой, а выбранная ширина остаётся прежней.
      if (w >= NARROW) wide = w;
      open.set(w >= NARROW ? 1 : (w - RAIL) / (wide - RAIL));
      if (S.side.pinned) push.set(open.x);
    };
    const drop = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { w, moved } = drag;
      drag = null;
      el.removeAttribute('data-drag');
      const r = el.getBoundingClientRect();
      hover = e.pointerType !== 'touch' && e.clientX < r.right + 8 && e.clientX >= 0;
      if (moved && w < (RAIL + NARROW) / 2) { hover = tapped = false; setSide({ pinned: false }); } else if (moved) { tapped = e.pointerType === 'touch'; setSide({ width: fitSide(w) }); }
      settle();
    };
    const usual = () => setSide({ width: USUAL });
    const step = (e) => {
      const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
      if (!d || e.ctrlKey || e.metaKey) return;
      e.preventDefault(); e.stopPropagation();
      setSide({ width: fitSide(S.side.width + d) });
    };
    const events = [[el, 'pointerenter', enter], [el, 'pointerleave', leave], [el, 'focusin', focus], [el, 'focusout', blur], [window, 'keydown', esc], [window, 'pointerdown', tap],
      [edge, 'pointerdown', grab], [edge, 'pointermove', pull], [edge, 'pointerup', drop], [edge, 'pointercancel', drop], [edge, 'dblclick', usual], [edge, 'keydown', step]];
    for (const [t, k, f] of events) t.addEventListener(k, f);
    api.current = { sync() { if (!drag) { wide = S.side.width; paint(); settle(); } } };
    paint();
    settle();
    return () => {
      clearTimeout(timer); open.stop(); push.stop();
      for (const [t, k, f] of events) t.removeEventListener(k, f);
      for (const k of ['--open', '--over', '--w']) el.style.removeProperty(k);
      root.style.removeProperty('--rail');
      api.current = null;
    };
  }, [on]);
  useLayoutEffect(() => { api.current?.sync(); }, [pinned, width]);
}

export function RailTools() {
  const { pinned, width } = S.side;
  return (
    <>
      <button class="pin" aria-pressed={pinned} onClick={() => setSide({ pinned: !pinned })}><Pin /><span class="tab-name">{pinned ? 'Открепить' : 'Закрепить'}</span></button>
      <i class="edge" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Ширина панели" aria-valuemin={NARROW} aria-valuemax={WIDEST} aria-valuenow={width} />
    </>
  );
}
