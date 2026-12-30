// Послание: что лежит в ссылке и как оно читается. Здесь нет ни сети, ни хранилища.
import { cleanTrack } from './playlist-model.js';
import { toB64, fromB64 } from './nostr.js';

export const SITE = 'https://daniltujmatov63147-max.github.io/tipa/';
export const MAX_SONGS = 60, MAX_LINK = 3600; // длиннее Telegram режет сообщение
export const HUES = [302, 350, 28, 95, 165, 235]; // цвет корпуса кассеты
export const INKS = ['#fff7ea', '#1d1427', '#f2495c', '#ff9f43', '#ffd84d', '#3fbf7f', '#3d8bfd', '#a66bff'];
export const WIDTHS = [2, 5, 11];
export const GRID = [240, 150];
const MAX_DRAW = 9000;

const text = (v, n) => (typeof v === 'string' ? v.replace(/[\x00-\x08\x0b-\x1f]+/g, ' ').trim().slice(0, n) : '');
const pick = (v, list) => (Number.isInteger(v) && v >= 0 && v < list.length ? v : 0);

/* ---------- Рисунок ---------- */

// Лишние точки на прямых участках не нужны: они только удлиняют ссылку.
export function simplify(p, e = 0.7) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p.at(-1)], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  let far = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = len ? Math.abs(dy * (p[i][0] - a[0]) - dx * (p[i][1] - a[1])) / len : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (d > far) { far = d; at = i; }
  }
  return far <= e ? [a, b] : [...simplify(p.slice(0, at + 1), e).slice(0, -1), ...simplify(p.slice(at), e)];
}
export function packDrawing(strokes) {
  const out = [];
  for (const { c, w, p } of strokes) {
    const pts = p.map(([x, y]) => [Math.max(0, Math.min(GRID[0], Math.round(x))), Math.max(0, Math.min(GRID[1], Math.round(y)))]);
    for (let i = 0; i < pts.length; i += 254) {
      const run = pts.slice(Math.max(0, i - 1), i + 254); // длинный штрих режем, половинки сходятся в одной точке
      if (out.length + 2 + run.length * 2 > MAX_DRAW) return Uint8Array.from(out);
      out.push(c * 8 + w, run.length);
      for (const [x, y] of run) out.push(x, y);
    }
  }
  return Uint8Array.from(out);
}
export function unpackDrawing(b) {
  const strokes = [];
  for (let i = 0; i + 1 < b.length;) {
    const c = b[i] >> 3, w = b[i] & 7, n = b[i + 1];
    i += 2;
    if (!n || c >= INKS.length || w >= WIDTHS.length || i + n * 2 > b.length) break;
    const p = [];
    for (let k = 0; k < n; k++, i += 2) p.push([Math.min(GRID[0], b[i]), Math.min(GRID[1], b[i + 1])]);
    strokes.push({ c, w, p });
  }
  return strokes;
}
// Плавная линия через середины отрезков.
export function pathOf(p) {
  if (p.length === 1) return `M${p[0][0]} ${p[0][1]}h.1`;
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) d += `Q${p[i][0]} ${p[i][1]} ${(p[i][0] + p[i + 1][0]) / 2} ${(p[i][1] + p[i + 1][1]) / 2}`;
  return `${d}L${p.at(-1)[0]} ${p.at(-1)[1]}`;
}

/* ---------- Упаковка ---------- */

async function through(bytes, stream, limit = Infinity) {
  const w = stream.writable.getWriter(), r = stream.readable.getReader(), parts = [];
  w.write(bytes).catch(() => {}); w.close().catch(() => {});
  let size = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    size += value.length;
    if (size > limit) { r.cancel().catch(() => {}); throw new Error('big'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// voice: секрет, по которому лежит голосовое, и его длина в секундах.
export async function packLetter({ title, from, note, hue, paper, strokes, songs, voice }) {
  const rows = songs.slice(0, MAX_SONGS).map((t) => { const r = [t.title, t.artist || '', Math.round(t.duration || 0), t.url || '']; while (!r.at(-1)) r.pop(); return r; });
  const m = { v: 1, t: title, f: from, n: note, h: hue, p: paper, s: rows, ...(strokes?.length && { d: toB64(packDrawing(strokes)) }), ...(voice && { a: [voice.key, Math.ceil(voice.seconds)] }) };
  return through(new TextEncoder().encode(JSON.stringify(m)), new CompressionStream('deflate-raw'));
}
export async function readLetter(bytes) {
  const m = JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('deflate-raw'), 300000)));
  if (m?.v !== 1 || !Array.isArray(m.s)) throw new Error('letter');
  const songs = m.s.slice(0, MAX_SONGS).map((r) => (Array.isArray(r) ? cleanTrack({ title: r[0], artist: r[1], duration: r[2], url: typeof r[3] === 'string' ? r[3] : '' }) : null)).filter(Boolean);
  if (!songs.length) throw new Error('letter');
  let strokes = [];
  try { strokes = typeof m.d === 'string' ? unpackDrawing(fromB64(m.d)) : []; } catch { /* без рисунка */ }
  const voice = Array.isArray(m.a) && /^[\w-]{22}$/.test(m.a[0]) ? { key: m.a[0], seconds: Math.max(1, Math.min(60, Number(m.a[1]) || 1)) } : null;
  return { title: text(m.t, 60) || 'Кассета', from: text(m.f, 30), note: text(m.n, 300), hue: pick(m.h, HUES), paper: pick(m.p, INKS), strokes, songs, voice };
}

/* ---------- Ссылки ---------- */

export const letterLink = (bytes) => `${SITE}#letter=${toB64(bytes)}`;
export const storedLink = (key) => `${SITE}#letter=.${key}`;
export const partyLink = (key) => `${SITE}#party=${key}`;
// Понимает и адрес страницы, и текст, который человек вставил вместе со ссылкой.
export function readLink(s) {
  const m = String(s).match(/#(letter|party)=(\.?)([\w-]+)/);
  if (!m) return null;
  const [, kind, stored, data] = m;
  if (kind === 'party') return !stored && /^[\w-]{16}$/.test(data) ? { kind, key: data } : null;
  if (stored) return /^[\w-]{22}$/.test(data) ? { kind, key: data } : null;
  return data.length <= 8000 ? { kind, data } : null;
}
