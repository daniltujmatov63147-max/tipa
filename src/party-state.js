// Общая очередь комнаты. Главного нет: каждый применяет правки по одним правилам, и у всех выходит одно и то же.
import { cleanTrack } from './playlist-model.js';

export const MAX_QUEUE = 200;
export const blank = () => ({ n: 0, items: new Map(), gone: new Set(), play: { n: 0, by: '', key: '', on: false, pos: 0, t: 0, from: '' }, room: { n: 0, by: '', id: '' } });

const later = (a, b) => a.n > b.n || (a.n === b.n && a.by > b.by);
export const order = (s) => [...s.items.values()].sort((a, b) => a.o - b.o || (a.key < b.key ? -1 : 1));
export const now = (s) => s.items.get(s.play.key) || null;
export function step(s, d) {
  const list = order(s), i = list.findIndex((x) => x.key === s.play.key);
  return i < 0 ? list[0] || null : list[i + d] || null;
}

function cleanItem(x) {
  if (typeof x?.key !== 'string' || !/^[\w-]{4,24}$/.test(x.key) || !Number.isFinite(x.o)) return null;
  const song = cleanTrack(x.song || {});
  return song && { key: x.key, o: x.o, by: String(x.by || '').slice(0, 24), song };
}
function cleanPlay(p) {
  if (!Number.isFinite(p?.n) || !Number.isFinite(p.pos) || !Number.isFinite(p.t)) return null;
  return { n: p.n, by: String(p.by || '').slice(0, 24), key: String(p.key || '').slice(0, 24), on: !!p.on, pos: Math.max(0, p.pos), t: p.t, from: String(p.from || '').slice(0, 24) };
}
// Сливает чужие правки со своими. true, если что-то поменялось.
export function merge(s, { items = [], gone = [], play, room } = {}) {
  let changed = false;
  for (const key of (Array.isArray(gone) ? gone : []).slice(0, 1000)) if (typeof key === 'string' && !s.gone.has(key)) { s.gone.add(key); s.items.delete(key); changed = true; }
  for (const raw of Array.isArray(items) ? items : []) {
    const x = cleanItem(raw);
    if (!x || s.items.has(x.key) || s.gone.has(x.key) || s.items.size >= MAX_QUEUE) continue;
    s.items.set(x.key, x);
    changed = true;
  }
  const p = cleanPlay(play);
  if (p) { s.n = Math.max(s.n, p.n); if (later(p, s.play)) { s.play = p; changed = true; } }
  if (Number.isFinite(room?.n) && /^[a-z]{1,12}$/.test(room.id)) {
    const r = { n: room.n, by: String(room.by || '').slice(0, 24), id: room.id };
    s.n = Math.max(s.n, r.n);
    if (later(r, s.room)) { s.room = r; changed = true; }
  }
  return changed;
}
// Новые песни встают в конец, а next ставит сразу после той, что играет.
export function place(s, count, next) {
  const list = order(s), i = list.findIndex((x) => x.key === s.play.key);
  const a = next && i >= 0 ? list[i].o : list.at(-1)?.o ?? 0, b = next && i >= 0 && list[i + 1] ? list[i + 1].o : a + count + 1;
  return Array.from({ length: count }, (_, k) => a + ((b - a) * (k + 1)) / (count + 1));
}
export const full = (s) => ({ items: [...s.items.values()], gone: [...s.gone].slice(-500), play: s.play, room: s.room });
// По отпечатку видно, совпадают ли очереди у двух людей.
export const digest = (s) => `${s.items.size}.${s.gone.size}.${s.play.n}.${s.play.by}.${s.room.n}.${s.room.by}`;

/* ---------- Часы ---------- */

// Часы у телефонов расходятся. Спрашиваем время у другого и берём самый быстрый ответ: в нём меньше всего ошибки.
export function clock() {
  const best = new Map(); // id -> { off, rtt }
  return {
    // t0: когда спросили, t1: часы собеседника, t2: когда пришёл ответ.
    learn: (id, t0, t1, t2) => { const rtt = t2 - t0, had = best.get(id); if (rtt >= 0 && rtt < 5000 && (!had || had.guess || rtt <= had.rtt + 20)) best.set(id, { off: t1 - (t0 + t2) / 2, rtt }); },
    // Пока не спросили, считаем дорогу равной 150 мс.
    guess: (id, t, at) => { const off = t + 150 - at, had = best.get(id); if (!had || (had.guess && off > had.off)) best.set(id, { off, rtt: 5000, guess: true }); },
    local: (id, t) => t - (best.get(id)?.off || 0),
    knows: (id) => !!best.get(id) && !best.get(id).guess,
  };
}
export const whereNow = (play, startedAt, at) => (play.on ? play.pos + Math.max(0, at - startedAt) / 1000 : play.pos);
// Небольшое расхождение незаметно догоняем скоростью, большое исправляем перемоткой.
export function correct(drift) {
  const d = Math.abs(drift);
  if (d > 1.2) return { seek: true, rate: 1 };
  return { seek: false, rate: d < 0.045 ? 1 : 1 - Math.sign(drift) * Math.min(0.06, 0.015 + d * 0.08) };
}
