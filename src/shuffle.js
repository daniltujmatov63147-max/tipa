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
  // Два блока одного настроения рядом не ставим, пока есть чем их разделить.
  const rest = blocks.filter((b) => b.size > 0).sort((a, b) => a.at - b.at), out = first.filter((b) => b.size > 0);
  // Настроения, которого больше половины, не разделить: тогда важнее, чтобы остальные шли равномерно.
  if (all.some(([m]) => rest.filter((b) => b.mood === m).length > Math.ceil(rest.length / 2))) return [...out, ...rest];
  while (rest.length) {
    const prev = out.at(-1)?.mood ?? (lead.run >= BLOCK ? lead.mood : null), count = new Map();
    for (const b of rest) count.set(b.mood, (count.get(b.mood) || 0) + 1);
    // Если какого-то настроения осталось больше половины, его пора ставить, иначе хвост выйдет одинаковым.
    const heavy = [...count].find(([m, n]) => m !== prev && n > rest.length / 2)?.[0];
    let i = rest.findIndex((b) => (heavy ? b.mood === heavy : b.mood !== prev));
    if (i < 0) i = 0;
    out.push(...rest.splice(i, 1));
  }
  return out;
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
    // Одного настроения осталось больше, чем всех остальных: ставим его, чтобы под конец не шло только оно.
    const all = [...left.values()].reduce((s, n) => s + n, 0), heavy = options.find((m) => left.get(m) > all / 2 + 2);
    if (heavy !== undefined) options = [heavy];
    const w = options.map((m) => (left.get(m) / total.get(m)) ** 2 * Math.sqrt(total.get(m)) * (night ? { up: 0.6, low: 1.3 }[m] || 1 : { up: 1.3 }[m] || 1));
    let r = rnd() * w.reduce((s, x) => s + x, 0), i = 0;
    while (i < w.length - 1 && (r -= w[i]) > 0) i++;
    const mood = options[i], n = left.get(mood), others = Math.max(0, ...[...left].filter(([m]) => m !== mood).map(([, x]) => x));
    let size = 3 + Math.floor(rnd() * 5);
    // Редкое настроение растягиваем на весь вечер, частое отдаём порциями побольше.
    if (others && n < others) size = Math.min(size, Math.max(3, Math.round(n / Math.ceil(others / 6))));
    if (others && n > others) size = Math.max(size, Math.min(7, Math.ceil(n / (Math.ceil(others / 3) + 1))));
    size = Math.min(n, size);
    left.get(mood) > size ? left.set(mood, left.get(mood) - size) : left.delete(mood);
    const lines = LINES[mood];
    sets.push({ mood, size, say: lines[Math.floor(rnd() * lines.length)] });
    prev = mood;
    planned += size;
  }
  return sets;
}

/*
 * Настроение, которое выбрал сам слушатель. range(k, from): какой напор нужен k-му треку, от 0 (самые тихие и грустные
 * треки медиатеки) до 1 (самые качовые); from это напор трека, который уже играет.
 */
const near10 = (c) => [c - 0.1, c + 0.1];
export const DJ_MOODS = {
  lift: { say: 'Поднимаю настроение', about: 'Начну спокойнее и буду разгонять', range: (k, from) => near10(Math.min(0.75, Math.max(0.4, from ?? 0) + 0.05 * (k + 1))) },
  fire: { say: 'Прибавляю огня', about: 'Только самое качовое', range: () => [0.8, 1] },
  mid: { say: 'Держу ровный ритм', about: 'Спокойные треки, без скачков', range: () => [0.35, 0.65] },
  low: { say: 'Время погрустить', about: 'Самое грустное из твоей музыки', range: () => [0, 0.28] },
};
// Подходящие кончились: сначала берём самые близкие, и чем дальше трек от нужного, тем он реже.
const fits = (e, [lo, hi]) => (e === null ? 0.05 : Math.exp(-Math.max(0, lo - e, e - hi) / 0.05));

// Сколько треков подходит под выбранное настроение. Очередь не длиннее этого, иначе в конец попадёт совсем другое.
export function matching(pool, hold, energy) {
  const [lo, hi] = DJ_MOODS[hold].range(9, null);
  return pool.filter((t) => { const e = energy(t); return e !== null && e >= lo - 0.1 && e <= hi + 0.1; }).length;
}
export const heldLimit = (pool, hold, energy) => Math.max(5, Math.min(25, matching(pool, hold, energy)));

/**
 * Составляет очередь: взвешенный случайный порядок блоками по настроению, один исполнитель не идёт подряд,
 * а в альбом после каждых трёх треков подмешивается похожий из остальной медиатеки.
 * hold: ключ из DJ_MOODS, если настроение выбрали вручную, для диджея или для шаффла; energy(t) от 0 до 1 или null, если трек ещё не разобран.
 * moodOf(t) отдаёт 'up', 'mid', 'low' или '' (ещё неизвестно), near(a, b) от 0 до 1: насколько треки близки по звуку.
 */
export function plan(pool, { library = [], recent = [], sessionSkips = {}, now = Date.now(), rnd = Math.random, limit = 200,
  moodOf = () => '', near = () => 1, dj = false, avoid = '', hold = '', energy = () => null, hour = new Date(now).getHours() } = {}) {
  const held = DJ_MOODS[hold];
  const bags = new Map(), extras = new Map();
  const fill = (map, list) => { for (const t of list) { const m = held ? 'all' : moodOf(t); if (!map.has(m)) map.set(m, []); map.get(m).push({ t, w: weight(t, now, sessionSkips) }); } };
  fill(bags, pool);
  if (pool.length >= 3 && !dj && !held) fill(extras, similar(pool, library));
  const history = recent.map((t) => ({ artist: artistKey(t), album: norm(t.album) }));
  const out = [];
  // Пока почти всё в медиатеке новое, эта пометка ничего не говорит.
  const mostlyNew = pool.filter((t) => !t.plays && !t.skips).length > pool.length / 2;
  let prev = recent.at(-1);
  const from = held && prev ? energy(prev) : null;

  const draw = (items) => {
    const last = history.slice(-3);
    let total = 0;
    const weights = items.map(({ t, w }) => {
      const a = artistKey(t), al = norm(t.album);
      const back = a ? last.map((h) => h.artist).lastIndexOf(a) : -1;
      if (back >= 0) w *= [0.3, 0.08, 0.005][back + 3 - last.length];
      else if (al && last.some((h) => h.album === al)) w *= 0.4;
      if (prev) w *= 0.25 + 0.75 * near(prev, t) ** (dj && !held ? 3 : 1);
      if (held) w *= fits(energy(t), held.range(out.length, from));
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
  const sets = held ? [{ mood: 'all', size: pool.length, say: held.say }] : dj ? djSets(sizes, { avoid: avoid || lead.mood, hour, rnd, limit }) : byTurns(sizes, lead, rnd);
  let left = pool.length;
  for (const set of sets) {
    const main = bags.get(set.mood), extra = extras.get(set.mood);
    for (let k = 0; k < set.size && out.length < limit; k++) {
      const t = draw(main), item = { id: t.id, reason: dj ? '' : reason(t, now, mostlyNew) };
      left--;
      if ((dj || held) && k === 0) item.say = set.say;
      if (!dj && k === 0 && !set.whole && !set.more && !held && set.mood) item.turn = set.mood;
      out.push(item);
      if (extra?.length && out.length % 4 === 3 && left) out.push({ id: draw(extra).id, reason: 'Похожее из медиатеки', added: true });
    }
  }
  return out;
}
