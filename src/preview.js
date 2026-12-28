import { S, emit, toast } from './store.js';
import { previewOf } from './news.js';
import * as player from './player.js';

/* Отрывок в ленте. Сцене нужны только часы уже играющего элемента и год релиза. */
const audio = new Audio();
// Адрес отрывка приходит после паузы на запрос, поэтому разрешение на звук берём сразу, в момент касания.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
const set = (v) => { S.preview = v; emit(); };

export function stopPreview() { if (S.preview) { audio.pause(); set(null); } }

export async function togglePreview(key, what) {
  S.onlinePlayer?.close();
  if (S.preview?.key === key) return stopPreview();
  if (S.playing) player.toggle();
  const pending = { key, state: 'busy' };
  set(pending);
  audio.src = SILENCE;
  audio.play().catch(() => {});
  try {
    const p = await previewOf(what);
    if (S.preview !== pending) return;
    if (!p) throw new Error('none');
    audio.src = p.url;
    await audio.play();
    if (S.preview !== pending) return;
    const year = what.album && /^\d{4}(?:-|$)/.test(what.date) ? Number(what.date.slice(0, 4)) : 0;
    set({ key, state: 'on', title: p.title, audio, track: { kind: 'preview', id: 'news:' + key, title: p.title, year } });
  } catch {
    if (S.preview !== pending) return;
    set(null);
    toast('Отрывка для этой музыки нет');
  }
}
audio.addEventListener('ended', () => { if (S.preview?.state === 'on') set(null); });
audio.addEventListener('pause', () => { if (S.preview?.state === 'on' && !audio.ended && audio.src !== SILENCE) set(null); });
export const previewProgress = () => (audio.duration ? audio.currentTime / audio.duration : 0);
