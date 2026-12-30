// Дневник прослушиваний в хранилище: сколько играла музыка, в какие часы и какие песни. Нужен ДНК, воспоминаниям и наградам.
import * as db from './db.js';
import { S, library, changed, emit } from './store.js';
import { addTo, checkMonth, dayOf, monthOf, newMonth, songKey, sum } from './diary.js';
import { yearOf } from './years.js';

const STEP = 5000, SAVE = 30000;
let dev = '', months = new Map(), pending = [], saving = null, total = null, onNote = () => {};
export const whenNoted = (f) => { onNote = f; };
export const journalMonths = () => [...months.values()];
export const log = () => (total ??= sum(months.values()));

export async function loadJournal() {
  const index = await db.get('kv', 'journal');
  dev = index?.dev || crypto.randomUUID().slice(0, 8);
  const list = await Promise.all((index?.ids || []).map((id) => db.get('kv', `journal:${id}`)));
  months = new Map(list.filter(Boolean).map((m) => [m.id, m]));
  if (!index) {
    // До дневника приложение помнило только число прослушиваний: время за них оцениваем по длине песен.
    const base = library().reduce((n, t) => n + (t.plays || 0) * (t.duration || 0), 0);
    await store({ ...newMonth(dev, monthOf(new Date())), rev: 1, base });
  }
  total = null;
  setInterval(watch, STEP);
}

async function store(m) {
  const isNew = !months.has(m.id);
  months.set(m.id, m);
  total = null;
  await db.put('kv', `journal:${m.id}`, m);
  if (isNew) await db.put('kv', 'journal', { dev, ids: [...months.keys()] });
}

/* ---------- Запись ---------- */

export function flush() {
  if (saving) return saving;
  if (!dev || !pending.length) return Promise.resolve();
  const take = pending;
  pending = [];
  saving = (async () => {
    for (const month of new Set(take.map((x) => x.month))) {
      const id = `${dev}:${month}`;
      // Свежая запись из хранилища: её могла дополнить другая вкладка.
      const was = await db.get('kv', `journal:${id}`) || newMonth(dev, month);
      await store(addTo(was, take.filter((x) => x.month === month)));
    }
  })().catch(() => { pending = [...take, ...pending]; }).finally(() => { saving = null; onNote(); });
  return saving;
}

const stamp = () => { const d = new Date(); return { month: monthOf(d), day: dayOf(d).slice(8), hour: d.getHours() }; };
let lastSave = 0;
function addTime(sec) {
  const at = stamp(), x = pending.find((p) => p.sec && p.month === at.month && p.day === at.day && p.hour === at.hour);
  if (x) x.sec += sec; else pending.push({ ...at, sec });
  if (Date.now() - lastSave > SAVE) { lastSave = Date.now(); flush(); }
}
// Песню дослушали хотя бы до половины.
export function notePlayed(t) {
  if (!t?.title) return;
  const y = yearOf(t);
  pending.push({ ...stamp(), play: true, key: songKey(t), title: t.title, artist: t.artist || '', year: y < Infinity ? y : 0 });
  flush().then(() => { changed(); emit(); });
}

// Сколько секунд прозвучало: верим и часам, и месту в песне, поэтому перемотка не считается, а сон телефона не прибавляет лишнего.
let was = null;
function watch() {
  const p = S.onlinePlayer, on = p ? p.playing : S.playing;
  const now = on ? { at: performance.now(), key: p ? `o:${p.track?.id}` : S.queue[S.qi]?.key, pos: p ? p.audio?.currentTime ?? p.youtube?.position ?? 0 : S.position } : null;
  if (now && was) {
    const wall = (now.at - was.at) / 1000, moved = now.key === was.key ? now.pos - was.pos : now.pos;
    if (moved > 0) addTime(Math.min(moved, wall));
  }
  was = now;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { watch(); flush(); } });

/* ---------- Второе устройство ---------- */

export async function learnMonths(list) {
  if (!Array.isArray(list)) return;
  let got = false;
  for (const m of list.map(checkMonth).filter(Boolean)) {
    if (m.dev === dev || (months.get(m.id)?.rev || 0) >= m.rev) continue;
    await store(m);
    got = true;
  }
  if (got) { onNote(); changed(); emit(); }
}
