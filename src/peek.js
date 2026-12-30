/* Послушать песню, пока держишь на ней палец. Нынешняя музыка замирает и потом продолжается с того же места. */
import * as db from './db.js';
import { S, emit } from './store.js';
import * as player from './player.js';
import { web } from './web-player.js';
import { fullTrack } from './online-plan.js';
import { loudness } from './gain.js';
import { factor, levelDb } from './sound.js';
import { deezer } from './news.js';
import { stopPreview } from './preview.js';
import { sameRecording } from './catalog-tools.js';

const HOLD = 380, SLIP = 10;
const audio = new Audio();
audio.setAttribute('playsinline', '');
player.openWithTap(audio);
let turn = 0, back = null, url = '';

// Готовой записи нет: берём официальный отрывок в 30 секунд.
async function sample(t) {
  if (!t.artist || !t.title) return '';
  const r = await deezer(`search?limit=5&q=${encodeURIComponent(`${t.artist} ${t.title}`.slice(0, 160))}`);
  const x = (r.data || []).find((d) => /^https:/.test(d.preview) && sameRecording({ title: d.title, artist: d.artist?.name || '' }, { title: t.title, artist: t.artist }));
  return x?.preview || '';
}
async function open(t) {
  const file = S.tracks.get(t.deviceId || t.id);
  if (file) {
    const blob = await db.get('files', file.id);
    if (blob) return { src: url = URL.createObjectURL(blob), whole: true, db: levelDb(file.mood, S.level) };
  }
  const rec = t.entry || t;
  if (navigator.onLine && rec.source !== 'youtube' && fullTrack(rec) && rec.stream) return { src: rec.stream, whole: true, db: 0 };
  return { src: navigator.onLine ? await sample(t) : '', whole: false, db: 0 };
}

async function begin(t) {
  const my = ++turn;
  stopPreview();
  const p = web();
  if (p) { if (p.playing) { p.toggle(); back = () => { if (web() === p && !p.playing) p.toggle(); }; } } else if (player.hush()) back = player.unhush;
  S.peek = { id: t.id, title: t.title, artist: t.artist, state: 'busy', back: !!back };
  emit();
  try {
    const { src, whole, db: cut } = await open(t);
    if (my !== turn) return;
    if (!src) throw new Error('none');
    audio.src = src;
    if (player.LIVE_VOLUME) audio.volume = Math.max(0, Math.min(1, loudness(S.volume) * factor(cut)));
    audio.muted = S.volume <= 0;
    // Начало у песен часто тихое, поэтому берём место ближе к припеву.
    audio.onloadedmetadata = () => { if (whole && audio.duration > 60 && audio.duration < 1200) try { audio.currentTime = audio.duration * 0.3; } catch { /* с начала */ } };
    await audio.play();
    if (my !== turn) return;
    S.peek = { ...S.peek, state: 'on' };
    emit();
  } catch (e) {
    if (my !== turn || e?.name === 'AbortError') return;
    S.peek = { ...S.peek, state: 'none' };
    emit();
  }
}
function end() {
  turn++;
  audio.pause();
  audio.onloadedmetadata = null;
  if (url) { URL.revokeObjectURL(url); url = ''; }
  S.peek = null;
  const f = back;
  back = null;
  f?.();
  emit();
}

/** Обработчики для строки с песней: <button {...peek(t)}>. Короткое нажатие работает как раньше. */
export function peek(t) {
  return { 'data-peek': '', onPointerDown: (e) => press(e, t) };
}
function press(e, t) {
  if (e.button > 0 || S.peek) return;
  const { clientX: x, clientY: y, pointerId: id } = e;
  let on = false;
  const timer = setTimeout(() => { on = true; navigator.vibrate?.(12); begin(t); }, HOLD);
  const move = (m) => { if (m.pointerId === id && !on && Math.hypot(m.clientX - x, m.clientY - y) > SLIP) done(m); };
  // Пока слушают, список под пальцем не едет. Обычная прокрутка до этого работает как всегда.
  const still = (m) => { if (on && m.cancelable) m.preventDefault(); };
  const done = (m) => {
    if (m.pointerId !== undefined && m.pointerId !== id) return;
    clearTimeout(timer);
    for (const [k, f] of events) removeEventListener(k, f, true);
    removeEventListener('touchmove', still, { capture: true });
    if (!on) return;
    end();
    // Палец отпустили после прослушивания: это не нажатие.
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', eat, true), 350);
  };
  const menu = (m) => { if (on || e.pointerType !== 'mouse') m.preventDefault(); };
  const hide = () => { if (document.hidden) done({}); };
  const events = [['pointermove', move], ['pointerup', done], ['pointercancel', (m) => { if (!on || m.pointerType === 'mouse') done(m); }], ['touchend', () => done({})], ['touchcancel', () => done({})], ['contextmenu', menu], ['blur', (m) => { if (m.target === window) done({}); }], ['visibilitychange', hide]];
  for (const [k, f] of events) addEventListener(k, f, true);
  addEventListener('touchmove', still, { capture: true, passive: false });
}
export const peekProgress = () => (audio.duration ? audio.currentTime / audio.duration : 0);
