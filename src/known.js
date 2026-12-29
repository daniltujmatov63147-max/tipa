/*
 * Какое настроение у песни считают люди. Таблица moods.bin собрана из открытых плейлистов Deezer, которые назвали
 * грустными, спокойными или весёлыми (scripts/moods-*.{py,mjs}). В ней только хеши названий и два числа: ищем на
 * устройстве, никакие названия наружу не уходят.
 */
import { names, titleKey, version } from './lyrics.js';

export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
// «Сердючка» пишут и Serduchka, и Serdyuchka.
const soft = (s) => s.replace(/i(?=[ua])/g, '');
export const artistOf = (s) => soft(names(s || '')[0] || '');
export const songOf = (artist, title) => { const v = version(title); return `${artist}|${soft(titleKey(title))}${v ? `~${v}` : ''}`; };

// rows: [хеш, веселье 0..1, уверенность 0..1]
export function pack(rows) {
  rows = [...new Map(rows.map((r) => [r[0], r])).values()].sort((a, b) => a[0] - b[0]);
  const n = rows.length, buf = new ArrayBuffer(4 + n * 6), d = new DataView(buf);
  d.setUint32(0, n, true);
  rows.forEach(([h, v, c], i) => { d.setUint32(4 + i * 4, h, true); d.setUint8(4 + n * 4 + i, Math.round(v * 255)); d.setUint8(4 + n * 5 + i, Math.round(c * 255)); });
  return buf;
}
export function table(buf) {
  const d = new DataView(buf), n = d.getUint32(0, true);
  if (buf.byteLength !== 4 + n * 6) throw new Error('moods.bin');
  return (h) => {
    let lo = 0, hi = n - 1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1, x = d.getUint32(4 + m * 4, true);
      if (x === h) return { v: d.getUint8(4 + n * 4 + m) / 255, c: d.getUint8(4 + n * 5 + m) / 255 };
      if (x < h) lo = m + 1; else hi = m - 1;
    }
    return null;
  };
}

// Сначала сама песня, потом её исполнитель: о нём известно меньше, поэтому и уверенность ниже.
export function lookup(find, { artist, title }) {
  const a = artistOf(artist);
  return a ? find(hash(songOf(a, title || ''))) || find(hash(`@${a}`)) : null;
}
// Звук и мнение людей вместе. Чем лучше песню знают, тем меньше решает звук. Одному звуку верим не до конца:
// неизвестный тихий трек не должен оказаться грустнее песни, которую грустной назвали сотни людей.
export function blend(sound, people) {
  const s = sound === null ? null : 0.5 + (sound - 0.5) * 0.5;
  if (!people) return s;
  return s === null ? (people.c > 0.2 ? people.v : null) : s * (1 - people.c) + people.v * people.c;
}

let find = null;
const memo = new WeakMap();
export async function loadKnown() {
  if (find) return true;
  try { const r = await fetch('moods.bin'); if (r.ok) find = table(await r.arrayBuffer()); } catch { /* без таблицы судим по звуку */ }
  return !!find;
}
export function people(t) {
  if (!find || !t) return null;
  const k = `${t.artist}\n${t.title}`, old = memo.get(t);
  if (old?.k === k) return old.p;
  const p = lookup(find, t);
  memo.set(t, { k, p });
  return p;
}
