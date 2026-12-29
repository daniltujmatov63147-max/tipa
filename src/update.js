import { S, current, emit } from './store.js';
import * as player from './player.js';

/* Новая версия включается сама, если ничего не прервёт. Иначе ждёт: показываем кнопку и пробуем ещё раз, когда приложение свернули. */
const busy = () => S.playing || S.playlistBusy || S.onlinePlayer || S.transfer || S.importing || S.sync.get || S.sync.give || S.pair;

export function watchUpdates() {
  const sw = navigator.serviceWorker, updating = !!sw?.controller;
  if (!sw) return;
  sw.register('sw.js').then((r) => {
    if (!r?.update) return;
    const look = () => r.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
    setInterval(look, 30 * 60e3); // на компьютере вкладка бывает открыта весь день
  }).catch(() => {});
  sw.addEventListener('controllerchange', () => {
    if (!updating) return;
    if (!busy()) { location.reload(); return; }
    S.update = true;
    emit();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.update && !busy()) location.reload(); });
}

export function applyUpdate() {
  try { if (S.playing) sessionStorage.setItem('resume', '1'); } catch { /* приватное окно */ }
  if (S.playing) player.toggle(); // пауза сохраняет место в треке
  setTimeout(() => location.reload(), 150);
}
// После обновления по кнопке музыка продолжается с того же места, если браузер разрешит играть без нажатия.
export function resumeAfterUpdate() {
  try { if (!sessionStorage.getItem('resume')) return; sessionStorage.removeItem('resume'); } catch { return; }
  if (current() && !S.playing) player.toggle();
}
