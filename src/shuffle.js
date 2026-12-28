import { mainArtist, norm } from './text.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const artistKey = (t) => norm(mainArtist(t.artist));

// Чем больше вес, тем раньше трек обычно попадает в очередь.
export function weight(t, now, sessionSkips = {}) {
  const plays = t.plays || 0, skips = t.skips || 0;
  let w = 0.25 + 1.5 * ((plays + 1) / (plays + skips + 2));
  if (t.liked) w *= 2;
  if (t.lastPlayed) w *= Math.max(0.03, 1 - Math.exp(-(now - t.lastPlayed) / (36 * HOUR)));
  else w *= 1.25;
  if (now - t.added < 14 * DAY) w *= 1.25;
  return w * 0.35 ** (sessionSkips[artistKey(t)] || 0);
}

export function reason(t, now, mostlyNew = false) {
  if (!t.plays && !t.skips) return mostlyNew ? '' : 'Ещё не слушал';
  if (t.lastPlayed && now - t.lastPlayed > 30 * DAY) return 'Давно не слушал';
  if (t.liked) return 'В любимых';
  if (t.plays >= 3 && t.plays > 2 * (t.skips || 0)) return 'Часто дослушиваешь';
  return '';
}

function similar(pool, library) {
  const inPool = new Set(pool.map((t) => t.id));
  const artists = new Set(pool.map(artistKey).filter(Boolean));
  const genres = new Set(pool.map((t) => norm(t.genre)).filter(Boolean));
  return library.filter((t) => !inPool.has(t.id) && (artists.has(artistKey(t)) || genres.has(norm(t.genre))));
}

const BLOCK = 5;
const each = (n) => Array.from({ length: n }, (_, i) => i);

/*
 * Порядок настроений: по BLOCK треков одного, потом другое. Блоки каждого настроения стоят через равные промежутки,
 * поэтому и качовых, и грустных хватает до самого конца очереди.
 */
function byTurns(groups, lead, rnd) {
  const all = [...groups].filter(([, n]) => n > 0), blocks = [];
  if (all.length < 2) return all.map(([mood, size]) => ({ mood, size, whole: true }));
  const first = [];
  // Настроение, которое уже играет, сначала доигрывает свой блок.
  const now = all.find(([m]) => m === lead.mood);
  if (now && lead.run < BLOCK) { const size = Math.min(now[1], BLOCK - lead.run); first.push({ mood: lead.mood, size, more: true }); now[1] -= size; }
  const start = Math.floor(rnd() * all.length);
  all.forEach(([mood, n], g) => {
    const count = Math.max(1, Math.round(n / BLOCK));
    // Сразу после доигранного блока должно пойти другое настроение.
    const phase = mood === lead.mood ? 0.9 : (((g + start) % all.length) + 0.5) / (all.length + 1);
    for (const j of each(count)) blocks.push({ mood, size: Math.floor(((j + 1) * n) / count) - Math.floor((j * n) / count), at: (j + phase) / count });
  });
  return [...first, ...blocks.sort((a, b) => a.at - b.at)].filter((b) => b.size > 0);
}

const LINES = {
  up: ['Качаем', 'Прибавляю огня', 'Погнали, сейчас качовое', 'Поднимаю настроение'],
  mid: ['Выдыхаем, теперь спокойное', 'Держу ровный ритм', 'Сейчас что-нибудь на расслабоне'],
  low: ['Сбавляю, теперь грустное', 'Время погрустить', 'Включаю для души'],
  '': ['Ставлю на свой вкус', 'Сейчас будет сюрприз'],
};

// Диджей решает сам: сколько держать настроение и куда повернуть. Ночью он спокойнее, днём бодрее.
function djSets(groups, { avoid, hour, rnd, limit }) {
  const left = new Map([...groups].filter(([, n]) => n > 0)), total = new Map(left), sets = [];
  const night = hour >= 23 || hour < 6;
  let prev = avoid, planned = 0;
  while (left.size && planned < limit) {
    let options = [...left.keys()].filter((m) => m !== prev);
    if (!options.length) options = [...left.keys()];
    const w = options.map((m) => (left.get(m) / total.get(m)) ** 2 * Math.sqrt(total.get(m)) * (night ? { up: 0.6, low: 1.3 }[m] || 1 : { up: 1.3 }[m] || 1));
    let r = rnd() * w.reduce((s, x) => s + x, 0), i = 0;
    while (i < w.length - 1 && (r -= w[i]) > 0) i++;
    const mood = options[i], size = Math.min(left.get(mood), 3 + Math.floor(rnd() * 5));
    left.get(mood) > size ? left.set(mood, left.get(mood) - size) : left.delete(mood);
    const lines = LINES[mood];
    sets.push({ mood, size, say: lines[Math.floor(rnd() * lines.length)] });
    prev = mood;
    planned += size;
  }
  return sets;
}

/**
 * Составляет очередь: взвешенный случайный порядок блоками по настроению, один исполнитель не идёт подряд,
 * а в альбом после каждых трёх треков подмешивается похожий из остальной медиатеки.
 * moodOf(t) отдаёт 'up', 'mid', 'low' или '' (ещё неизвестно), near(a, b) от 0 до 1: насколько треки близки по звуку.
 */
export function plan(pool, { library = [], recent = [], sessionSkips = {}, now = Date.now(), rnd = Math.random, limit = 200,
  moodOf = () => '', near = () => 1, dj = false, avoid = '', hour = new Date(now).getHours() } = {}) {
  const bags = new Map(), extras = new Map();
  const fill = (map, list) => { for (const t of list) { const m = moodOf(t); if (!map.has(m)) map.set(m, []); map.get(m).push({ t, w: weight(t, now, sessionSkips) }); } };
  fill(bags, pool);
  if (pool.length >= 3 && !dj) fill(extras, similar(pool, library));
  const history = recent.map((t) => ({ artist: artistKey(t), album: norm(t.album) }));
  const out = [];
  // Пока почти всё в медиатеке новое, эта пометка ничего не говорит.
  const mostlyNew = pool.filter((t) => !t.plays && !t.skips).length > pool.length / 2;
  let prev = recent.at(-1);

  const draw = (items) => {
    const last = history.slice(-3);
    let total = 0;
    const weights = items.map(({ t, w }) => {
      const a = artistKey(t), al = norm(t.album);
      const back = a ? last.map((h) => h.artist).lastIndexOf(a) : -1;
      if (back >= 0) w *= [0.3, 0.08, 0.005][back + 3 - last.length];
      else if (al && last.some((h) => h.album === al)) w *= 0.4;
      if (prev) w *= 0.25 + 0.75 * near(prev, t) ** (dj ? 3 : 1);
      total += w;
      return w;
    });
    let r = rnd() * total, i = 0;
    while (i < items.length - 1 && (r -= weights[i]) > 0) i++;
    const [{ t }] = items.splice(i, 1);
    history.push({ artist: artistKey(t), album: norm(t.album) });
    prev = t;
    return t;
  };

  const sizes = new Map([...bags].map(([m, l]) => [m, l.length]));
  const lead = { mood: null, run: 0 };
  if (prev) { lead.mood = moodOf(prev); while (lead.run < recent.length && moodOf(recent.at(-1 - lead.run)) === lead.mood) lead.run++; }
  const sets = dj ? djSets(sizes, { avoid: avoid || lead.mood, hour, rnd, limit }) : byTurns(sizes, lead, rnd);
  let left = pool.length;
  for (const set of sets) {
    const main = bags.get(set.mood), extra = extras.get(set.mood);
    for (let k = 0; k < set.size && out.length < limit; k++) {
      const t = draw(main), item = { id: t.id, reason: dj ? '' : reason(t, now, mostlyNew) };
      left--;
      if (dj && k === 0) item.say = set.say;
      if (!dj && k === 0 && !set.whole && !set.more && set.mood) item.turn = set.mood;
      out.push(item);
      if (extra?.length && out.length % 4 === 3 && left) out.push({ id: draw(extra).id, reason: 'Похожее из медиатеки', added: true });
    }
  }
  return out;
}
