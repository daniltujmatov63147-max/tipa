/*
 * Мост между плеером и телефоном. Загружается раньше app.js.
 * В Android WebView нет navigator.mediaSession, поэтому подставляем свой: плеер работает с ним как в браузере,
 * а уведомление, экран блокировки и музыку в фоне ведёт PlaybackService.
 */
import { registerPlugin, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';

const Phone = registerPlugin('HollowPlayer');
const quiet = () => {};

/* ---------- Экран блокировки ---------- */

const handlers = {};
let meta = null, media = null, timer = 0;

function state() {
  if (!meta || !media) return;
  const d = media.duration;
  Phone.state({ playing: !media.paused && !media.ended, position: media.currentTime || 0, duration: Number.isFinite(d) ? d : 0 }).catch(quiet);
}
const push = (wait) => { clearTimeout(timer); if (wait) timer = setTimeout(state, wait); else state(); };

window.MediaMetadata = class { constructor(x) { Object.assign(this, x); } };
Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: {
  playbackState: 'none',
  get metadata() { return meta; },
  set metadata(m) {
    meta = m;
    if (!m) { Phone.stop().catch(quiet); return; }
    const src = m.artwork?.[0]?.src || '';
    // Свою картинку приложение и так знает, пустая строка означает «дьяволёнок».
    Phone.track({ title: m.title || '', artist: m.artist || '', album: m.album || '', art: src.startsWith(location.origin) ? '' : src }).catch(quiet);
    push(0);
  },
  setActionHandler(name, f) { handlers[name] = f; },
  setPositionState() { push(0); },
} });
Phone.addListener('action', ({ action, seekTime }) => handlers[action]?.({ action, seekTime }));

// События <audio> не всплывают, но на этапе перехвата видны.
for (const name of ['playing', 'pause', 'seeked', 'ended', 'loadedmetadata']) {
  document.addEventListener(name, (e) => {
    const a = e.target;
    if (!(a instanceof HTMLMediaElement) || a.src.startsWith('data:')) return;
    if (name === 'playing') media = a;
    if (a !== media) return;
    // При смене трека плеер на миг встаёт на паузу. Кнопка на экране блокировки моргать не должна.
    push(name === 'pause' || name === 'ended' ? 700 : 0);
  }, true);
}

/* ---------- Файлы и экран ---------- */

const base64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});
const PART = 3 * 256 * 1024;
window.hollowApp = {
  async save(blob, name) {
    const { id } = await Phone.saveStart({ name, type: blob.type || 'audio/mpeg' });
    try {
      for (let i = 0; i < blob.size; i += PART) await Phone.savePart({ id, data: await base64(blob.slice(i, i + PART)) });
      await Phone.saveEnd({ id, ok: true });
    } catch (e) { await Phone.saveEnd({ id, ok: false }).catch(quiet); throw e; }
  },
};

if (!navigator.wakeLock) {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { async request() {
    await Phone.awake({ on: true });
    const lock = new EventTarget();
    lock.release = async () => { await Phone.awake({ on: false }); lock.dispatchEvent(new Event('release')); };
    return lock;
  } } });
}

/* ---------- Полоса с часами и кнопка «Назад» ---------- */

const root = document.documentElement;
const bars = () => SystemBars.setStyle({ style: root.dataset.theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(quiet);
new MutationObserver(bars).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
bars();

App.addListener('backButton', () => {
  if (document.querySelector('.sheet-wrap.shown')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  else if (history.state?.route?.page) history.back();
  else App.minimizeApp(); // музыка продолжает играть
});
