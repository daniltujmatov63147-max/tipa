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

/**
 * Составляет очередь: взвешенный случайный порядок, один исполнитель не идёт подряд,
 * а в альбом после каждых трёх треков подмешивается похожий из остальной медиатеки.
 */
export function plan(pool, { library = [], recent = [], sessionSkips = {}, now = Date.now(), rnd = Math.random, limit = 200 } = {}) {
  const bag = (list) => list.map((t) => ({ t, w: weight(t, now, sessionSkips) }));
  const main = bag(pool);
  const extra = pool.length >= 3 ? bag(similar(pool, library)) : [];
  const history = recent.map((t) => ({ artist: artistKey(t), album: norm(t.album) }));
  const out = [];
  // Пока почти всё в медиатеке новое, эта пометка ничего не говорит.
  const mostlyNew = pool.filter((t) => !t.plays && !t.skips).length > pool.length / 2;

  const draw = (items) => {
    const last = history.slice(-3);
    let total = 0;
    const weights = items.map(({ t, w }) => {
      const a = artistKey(t), al = norm(t.album);
      const back = a ? last.map((h) => h.artist).lastIndexOf(a) : -1;
      if (back >= 0) w *= [0.3, 0.08, 0.005][back + 3 - last.length];
      else if (al && last.some((h) => h.album === al)) w *= 0.4;
      total += w;
      return w;
    });
    let r = rnd() * total, i = 0;
    while (i < items.length - 1 && (r -= weights[i]) > 0) i++;
    const [{ t }] = items.splice(i, 1);
    history.push({ artist: artistKey(t), album: norm(t.album) });
    return t;
  };

  while (main.length && out.length < limit) {
    const t = draw(main);
    out.push({ id: t.id, reason: reason(t, now, mostlyNew) });
    if (extra.length && out.length % 4 === 3 && main.length) {
      out.push({ id: draw(extra).id, reason: 'Похожее из медиатеки', added: true });
    }
  }
  return out;
}
