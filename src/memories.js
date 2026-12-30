// Что вспомнить сегодня. Каждое воспоминание берётся из настоящих записей: чего в дневнике нет, того и не предлагаем.
import { dayOf, playsIn, songKey, topOf } from './diary.js';
import { mainArtist, norm, plural } from './text.js';

const DAY = 864e5;
const back = (d, { y = 0, m = 0 }) => { const x = new Date(d.getFullYear() - y, d.getMonth() - m, 1, 12); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
export const daysWord = (n) => plural(n, 'день', 'дня', 'дней');
const AGO = [[{ y: 3 }, 'Ровно три года назад'], [{ y: 2 }, 'Ровно два года назад'], [{ y: 1 }, 'Ровно год назад'], [{ m: 6 }, 'Ровно полгода назад'], [{ m: 3 }, 'Ровно три месяца назад'], [{ m: 1 }, 'Ровно месяц назад']];
const SEASONS = [['зимой', 'прошлой зимой'], ['весной', 'прошлой весной'], ['летом', 'прошлым летом'], ['осенью', 'прошлой осенью']];

// Последние закончившиеся сезоны, новые впереди. Зима тянется с декабря по февраль следующего года.
export function seasons(now) {
  const out = [];
  for (let i = 1; i <= 4; i++) {
    const start = new Date(now.getFullYear(), Math.floor(((now.getMonth() + 1) % 12) / 3) * 3 - 1 + (now.getMonth() === 11 ? 12 : 0) - i * 3, 1, 12);
    const end = new Date(start.getFullYear(), start.getMonth() + 3, 0, 12);
    out.push({ from: dayOf(start), to: dayOf(end), text: SEASONS[((start.getMonth() + 1) % 12) / 3][1] });
  }
  return out;
}

/* log: сумма дневников, tracks: песни медиатеки, memos: свои записи, genreOf: жанр песни, energy: напор от 0 до 1. */
export function recall({ log, tracks, memos = [], now = new Date(), taste = null }) {
  const out = [], byKey = new Map(tracks.map((t) => [songKey(t), t]));
  const name = (k) => byKey.get(k) || (log.songs.has(k) ? { title: log.songs.get(k).t, artist: log.songs.get(k).a } : null);
  const add = (kind, rank, k, text, more = {}) => { const s = name(k); if (s?.title) out.push({ id: `${kind}:${k}`, kind, rank, key: k, title: s.title, artist: s.artist, track: byKey.get(k)?.id || '', text, ...more }); };

  for (const [ago, text] of AGO) {
    const d = dayOf(back(now, ago));
    for (const m of memos) if (dayOf(new Date(m.added)) === d) out.push({ id: `memo:${m.id}`, kind: 'memo', rank: 100, key: m.key, title: m.title, artist: m.artist, track: byKey.get(m.key)?.id || '', text: `${text} ты записал воспоминание`, memo: m.id });
    const best = topOf(log.days.get(d)?.p || new Map())[0];
    if (best) add('ago', ago.y ? 90 : 60, best[0], `${text} ты слушал эту песню`);
  }
  for (const [i, s] of seasons(now).entries()) {
    const best = topOf(playsIn(log, s.from, s.to))[0];
    if (best?.[1] >= 5) add('season', 70 - i, best[0], `Эта песня была твоей любимой ${s.text}`);
  }
  // Любимое, которое давно молчит. Чем дольше и чем чаще раньше звучало, тем выше.
  const quiet = tracks.filter((t) => t.lastPlayed && ((t.plays || 0) >= 2 || t.liked) && now - t.lastPlayed >= 30 * DAY)
    .map((t) => ({ t, days: Math.floor((now - t.lastPlayed) / DAY) })).sort((a, b) => b.days * Math.log2(2 + (b.t.plays || 0)) - a.days * Math.log2(2 + (a.t.plays || 0)));
  if (quiet.length) { const x = quiet[Math.floor(now / DAY) % Math.min(quiet.length, 10)]; add('quiet', 65, songKey(x.t), `Ты не включал этот трек уже ${daysWord(x.days)}`); }

  if (taste) out.push({ id: 'taste', kind: 'taste', rank: 68, text: 'Вот как изменился твой музыкальный вкус за месяц', ...taste });

  const week = topOf(playsIn(log, dayOf(new Date(now - 7 * DAY)), dayOf(new Date(now - DAY))))[0];
  if (week?.[1] >= 2) add('week', 30, week[0], `Песня последних семи дней: звучала ${plural(week[1], 'раз', 'раза', 'раз')}`);
  const seen = new Set();
  return out.sort((a, b) => b.rank - a.rank).filter((x) => { const k = x.key || x.id; if (seen.has(k)) return false; seen.add(k); return true; });
}

// Воспоминание дня: из самых сильных каждый день другое, а в течение дня одно и то же.
export function ofDay(list, now = new Date()) {
  if (!list.length || list[0].rank >= 90) return list[0] || null;
  const pool = list.filter((x) => x.rank >= Math.min(60, list[0].rank));
  return pool[Math.floor((now - now.getTimezoneOffset() * 6e4) / DAY) % pool.length];
}

// Последние 30 дней против 30 дней до них.
export function shift(log, { now = new Date(), genreOf, energyOf }) {
  const span = (a, b) => playsIn(log, dayOf(new Date(now - a * DAY)), dayOf(new Date(now - b * DAY)));
  const fresh = span(29, 0), old = span(59, 30), count = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  if (count(fresh) < 20 || count(old) < 20) return null;
  const look = (plays) => {
    const kinds = new Map(), people = new Map();
    let e = 0, n = 0;
    for (const [k, c] of plays) {
      const s = log.songs.get(k), g = genreOf(k), x = energyOf(k), a = mainArtist(s?.a);
      if (g) kinds.set(g, (kinds.get(g) || 0) + c);
      if (a) people.set(norm(a), { name: a, n: (people.get(norm(a))?.n || 0) + c });
      if (Number.isFinite(x)) { e += x * c; n += c; }
    }
    const all = [...kinds.values()].reduce((a, b) => a + b, 0) || 1;
    return { kinds: new Map([...kinds].map(([k, v]) => [k, v / all])), people, energy: n ? e / n : null, plays: count(plays) };
  };
  const a = look(old), b = look(fresh);
  const moves = [...new Set([...a.kinds.keys(), ...b.kinds.keys()])].map((id) => ({ id, was: a.kinds.get(id) || 0, now: b.kinds.get(id) || 0 })).sort((x, y) => Math.abs(y.now - y.was) - Math.abs(x.now - x.was)).filter((x) => Math.abs(x.now - x.was) >= 0.03).slice(0, 3);
  const top = (p) => [...p.values()].sort((x, y) => y.n - x.n)[0]?.name || '';
  return { moves, energy: a.energy === null || b.energy === null ? 0 : b.energy - a.energy, was: top(a.people), is: top(b.people), newcomers: [...b.people].filter(([k]) => !a.people.has(k)).sort((x, y) => y[1].n - x[1].n).slice(0, 3).map(([, v]) => v.name), plays: [a.plays, b.plays] };
}
