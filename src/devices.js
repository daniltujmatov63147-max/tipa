/*
 * Своё звучание для наушников, машины, колонок и самого устройства. Safari на iPhone не говорит сайту, куда идёт звук,
 * поэтому там место выбирают нажатием. На компьютере браузер называет устройства после разрешения, а приложение
 * для телефона может сообщить само: window.dispatchEvent(new CustomEvent('hollow-route', { detail: 'ear' })).
 */
import { S, emit, saveKv, toast } from './store.js';
import * as player from './player.js';

const PHONE = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
export const PLACES = [['ear', 'Наушники'], ['car', 'Машина'], ['room', 'Колонки'], ['own', PHONE ? 'Телефон' : 'Компьютер']];
export const placeName = (id) => PLACES.find((x) => x[0] === id)?.[1] || '';
const KEYS = ['eq', 'volume', 'fade', 'level'];
const snapshot = () => Object.fromEntries(KEYS.map((k) => [k, S[k]]));

// Поменяли звук: запоминаем для места, где сейчас слушают.
export function keepSound() {
  S.sound = { ...S.sound, sets: { ...S.sound.sets, [S.sound.now]: snapshot() } };
  saveKv('sound');
}
export function choosePlace(id, quiet) {
  if (!PLACES.some((x) => x[0] === id) || id === S.sound.now) return;
  keepSound();
  const set = S.sound.sets[id];
  S.sound = { ...S.sound, now: id, ...(label && !quiet ? { known: { ...S.sound.known, [label]: id } } : {}) };
  if (set) {
    for (const k of KEYS) if (set[k] !== undefined) S[k] = set[k];
    KEYS.forEach(saveKv);
    player.soundChanged();
    S.onlinePlayer?.volume?.();
  }
  saveKv('sound');
  if (quiet) toast(`Звук для: ${placeName(id)}`);
  emit();
}

let label = '';
export function guess(name) {
  const s = name.toLowerCase();
  if (/\bcar\b|carplay|car audio|автомоб|машин|hands-?free/.test(s)) return 'car';
  if (/headphone|headset|earphone|earbud|airpods|buds\b|наушник|гарнитур/.test(s)) return 'ear';
  if (/jbl|soundbar|колонк|hdmi|homepod|sonos|станция|boombox/.test(s)) return 'room';
  return /speaker|динамик|realtek/.test(s) ? 'own' : '';
}
async function look() {
  const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const out = list.filter((d) => d.kind === 'audiooutput'), now = (out.find((d) => d.deviceId === 'default') || out[0])?.label || '';
  if (!now || now === label) return !!now;
  label = now;
  const id = S.sound.known?.[now] || guess(now);
  if (id) choosePlace(id, true);
  return true;
}
export const canAsk = () => !PHONE && !window.hollowApp && !!navigator.mediaDevices?.enumerateDevices;
export const sees = () => !!label;
// Названия устройств браузер открывает только вместе с разрешением на микрофон. Сам микрофон сразу закрываем.
export async function askDevices() {
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch { toast('Без разрешения выбирай сам, кнопками выше'); return; }
  if (await look()) toast('Теперь переключаю сам'); else toast('Браузер не назвал устройство. Выбирай сам, кнопками выше');
  emit();
}
export function watchDevices() {
  if (!S.sound.now) S.sound = { ...S.sound, now: 'own' };
  addEventListener('hollow-route', (e) => choosePlace(e.detail, true));
  if (window.hollowRoute) choosePlace(window.hollowRoute, true);
  if (!canAsk()) return;
  look();
  navigator.mediaDevices.addEventListener?.('devicechange', look);
}
