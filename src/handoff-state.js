// Что одно устройство рассказывает другому о своей музыке. Здесь нет ни сети, ни плеера.
import { fileKey } from './sync.js';

const MAX = 33000, BACK = 60, NAMED = 40, STALE = 25000;

// Короткая метка файла (cyrb53): номера одной песни на двух устройствах бывают разными, а файл один.
const marks = new WeakMap();
export function markOf(t) {
  if (marks.has(t)) return marks.get(t);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of fileKey(t)) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const m = (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  marks.set(t, m);
  return m;
}

const size = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
// Берём окно вокруг нынешней песни: чуть-чуть назад и сколько влезет вперёд.
function fit(rows, index, make) {
  const from = Math.max(0, index - BACK);
  let n = rows.length - from;
  for (;;) {
    const part = make(rows.slice(from, from + n), index - from);
    if (n <= index - from + 1 || size(part) < MAX) return part;
    n = Math.max(index - from + 1, Math.floor(n * 0.7));
  }
}

/** Очередь файлов. rows: [{ id } | { online }], tracks: Map. */
export function packQueue(rows, index, tracks, ctx) {
  const whole = ctx?.ids && ctx.ids.length >= tracks.size;
  const list = ctx?.ids && !whole && ctx.ids.length <= 1200 ? ctx.ids.filter((id) => tracks.has(id)).map((id) => markOf(tracks.get(id))) : 0;
  return fit(rows, index, (part, i) => ({
    i, ctx: ctx?.title || '', all: whole ? 1 : 0, ...(list && { list }),
    q: part.map((q, k) => {
      if (q.online) return { o: q.online };
      const t = tracks.get(q.id);
      if (!t) return 0;
      // Имя нужно, если на втором устройстве этого файла нет: тогда песню можно поискать в сети.
      return k >= i && k < i + NAMED ? [markOf(t), t.title, t.artist, q.manual || 0] : q.manual ? [markOf(t), '', '', q.manual] : markOf(t);
    }),
  }));
}
export const packOnline = (list, index, title) => fit(list, index, (part, i) => ({ i, ctx: title, w: part }));

const text = (x, n = 300) => (typeof x === 'string' ? x.slice(0, n) : '');
const online = (t) => (t && typeof t === 'object' && typeof t.title === 'string' && t.title && typeof t.id === 'string' ? t : null);
const lookup = (title, artist) => ({ title: text(title), artist: text(artist), kind: 'lookup', id: `lookup:${text(title)}|${text(artist)}` });

/** Собирает очередь из своих файлов. null, если играть здесь нечего. */
export function unpack(m, tracks) {
  if (!m) return null;
  if (Array.isArray(m.w)) {
    const now = online(m.w[m.i]), list = m.w.filter(online);
    return now ? { online: true, list, index: list.indexOf(now), title: text(m.ctx) || 'Онлайн' } : null;
  }
  if (!Array.isArray(m.q)) return null;
  const mine = new Map([...tracks.values()].map((t) => [markOf(t), t.id])), queue = [];
  let qi = -1;
  m.q.forEach((x, k) => {
    let item = null;
    if (Array.isArray(x)) {
      const id = mine.get(x[0]), manual = [true, 'album', 'end'].includes(x[3]) ? { manual: x[3] } : {};
      item = id ? { id, reason: '', ...manual } : text(x[1]) ? { online: lookup(x[1], x[2]), ...manual } : null;
    } else if (typeof x === 'string') item = mine.has(x) ? { id: mine.get(x), reason: '' } : null;
    else if (x?.o && online(x.o)) item = { online: x.o };
    if (k === m.i && item) qi = queue.length;
    if (item) queue.push(item);
  });
  if (qi < 0) return null;
  const ids = m.all ? [...tracks.keys()] : Array.isArray(m.list) ? m.list.map((x) => mine.get(x)).filter(Boolean) : queue.filter((q) => q.id).map((q) => q.id);
  return { queue, qi, ctx: { ids, title: text(m.ctx) || 'Медиатека' } };
}

/** Где музыка на том устройстве сейчас. skew: на сколько его часы отстают от моих. */
export function whereIs(m, now, skew = 0) {
  const gone = Math.max(0, now - m.at - skew), on = !!m.on && gone < STALE;
  let pos = Math.max(0, Number(m.pos) || 0) + (on ? gone / 1000 : 0);
  if (m.dur > 3) pos = Math.min(pos, m.dur - 1.5);
  return { on, pos: Math.max(0, pos) };
}
