import { S, emit, toast } from './store.js';
import { previewOf } from './news.js';
import * as player from './player.js';

/* Бесплатный отрывок 30 секунд прямо в ленте. S.preview = { key, state: 'busy' | 'on', title } */
const audio = new Audio();
// Адрес отрывка приходит после паузы на запрос, поэтому разрешение на звук берём сразу, в момент касания.
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
const set = (v) => { S.preview = v; emit(); };

export function stopPreview() { if (S.preview) { audio.pause(); set(null); } }

export async function togglePreview(key, what) {
  S.onlinePlayer?.close();
  if (S.preview?.key === key) return stopPreview();
  if (S.playing) player.toggle();
  set({ key, state: 'busy' });
  audio.src = SILENCE;
  audio.play().catch(() => {});
  try {
    const p = await previewOf(what);
    if (S.preview?.key !== key) return;
    if (!p) throw new Error('none');
    audio.src = p.url;
    await audio.play();
    if (S.preview?.key === key) set({ key, state: 'on', title: p.title });
  } catch {
    if (S.preview?.key !== key) return;
    set(null);
    toast('Отрывка для этой музыки нет');
  }
}
audio.addEventListener('ended', () => { if (S.preview?.state === 'on') set(null); });
audio.addEventListener('pause', () => { if (S.preview?.state === 'on' && !audio.ended && audio.src !== SILENCE) set(null); });
export const previewProgress = () => (audio.duration ? audio.currentTime / audio.duration : 0);
