// Дневник прослушиваний: счёт по дням без сети и хранилища. Каждое устройство ведёт свои месяцы,
// поэтому дневники телефона и компьютера складываются, а не затирают друг друга.
import { mainArtist, norm } from './text.js';

export const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthOf = (d) => dayOf(d).slice(0, 7);
// Песня узнаётся по названию и исполнителю: одинаково на обоих устройствах, для файла и для онлайн-записи.
export const songKey = (t) => `${norm(mainArtist(t.artist))}|${norm(t.title)}`;

export const newMonth = (dev, month) => ({ id: `${dev}:${month}`, dev, month, rev: 0, days: {}, songs: {} });

// more: секунды и засчитанные прослушивания, накопленные с прошлой записи.
export function addTo(m, more) {
  const next = { ...m, rev: m.rev + 1, days: { ...m.days }, songs: { ...m.songs } };
  for (const x of more) {
    const d = String(x.day), was = next.days[d] || { s: 0, h: {}, p: {} };
    const day = next.days[d] = { s: was.s + (x.sec || 0), h: { ...was.h }, p: { ...was.p } };
    if (x.sec) day.h[x.hour] = (day.h[x.hour] || 0) + x.sec;
    if (x.play) {
      day.p[x.key] = (day.p[x.key] || 0) + 1;
      next.songs[x.key] = { t: x.title, a: x.artist, y: x.year || next.songs[x.key]?.y || 0 };
    }
  }
  return next;
}

const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
// Месяц со второго устройства: берём только понятные поля.
export function checkMonth(m) {
  if (!/^[\w-]{4,40}:\d{4}-\d\d$/.test(m?.id) || typeof m.days !== 'object' || typeof m.songs !== 'object' || !m.days || !m.songs) return null;
  const [dev, month] = m.id.split(':'), days = {}, songs = {};
  for (const [d, x] of Object.entries(m.days)) {
    if (!/^\d\d$/.test(d) || !x) continue;
    days[d] = { s: num(x.s), h: Object.fromEntries(Object.entries(x.h || {}).filter(([k]) => k >= 0 && k < 24).map(([k, v]) => [k, num(v)])), p: Object.fromEntries(Object.entries(x.p || {}).map(([k, v]) => [k, num(v)])) };
  }
  for (const [k, x] of Object.entries(m.songs)) songs[k] = { t: String(x?.t || ''), a: String(x?.a || ''), y: num(x?.y) };
  return { id: m.id, dev, month, rev: num(m.rev), base: num(m.base), days, songs };
}

// Все устройства вместе: дни по порядку, песни, часы суток и общее время.
export function sum(months) {
  const days = new Map(), songs = new Map(), hours = new Array(24).fill(0);
  let seconds = 0, base = 0;
  for (const m of months) {
    base = Math.max(base, m.base || 0); // счётчики прослушиваний у связанных устройств общие, поэтому не складываем
    for (const [k, x] of Object.entries(m.songs)) songs.set(k, { ...songs.get(k), ...x, y: x.y || songs.get(k)?.y || 0 });
    for (const [d, x] of Object.entries(m.days)) {
      const id = `${m.month}-${d}`, day = days.get(id) || { s: 0, p: new Map() };
      day.s += x.s; seconds += x.s;
      for (const [h, s] of Object.entries(x.h)) hours[h] += s;
      for (const [k, n] of Object.entries(x.p)) day.p.set(k, (day.p.get(k) || 0) + n);
      days.set(id, day);
    }
  }
  return { days: new Map([...days].sort(([a], [b]) => (a < b ? -1 : 1))), songs, hours, seconds: seconds + base, night: hours.slice(0, 5).reduce((a, b) => a + b, 0) };
}

// Сколько раз песня звучала с from по to включительно (даты строками).
export function playsIn(log, from, to) {
  const out = new Map();
  for (const [d, x] of log.days) if (d >= from && d <= to) for (const [k, n] of x.p) out.set(k, (out.get(k) || 0) + n);
  return out;
}
export const topOf = (plays) => [...plays].sort((a, b) => b[1] - a[1]);
