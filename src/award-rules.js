// За что открываются награды. Здесь только счёт.
import { mainArtist, norm } from './text.js';

export const HOURS = 100, ARTISTS = 100, DECADES = 5, NIGHT = 3600;
export const AWARDS = [
  { id: 'gold', name: 'Золотые наушники', how: '100 часов музыки', unit: 'ч' },
  { id: 'moon', name: 'Лунная тема', how: 'Час музыки ночью, с полуночи до пяти', unit: 'мин' },
  { id: 'artists', name: 'Ночной концертный зал', how: '100 разных исполнителей', unit: '' },
  { id: 'retro', name: 'Ретро-проигрыватель', how: 'Музыка пяти разных десятилетий', unit: '' },
  { id: 'birthday', name: 'Праздничный колпак', how: 'Зайди в свой день рождения', unit: '' },
];

export function progress({ log, tracks, yearOf, birthday = false }) {
  const people = new Set(), decades = new Set();
  const hear = (artist, year) => { const a = norm(mainArtist(artist)); if (a) people.add(a); if (year > 1000 && year < 3000) decades.add(Math.floor(year / 10)); };
  for (const t of tracks) if (t.plays > 0) hear(t.artist, yearOf(t));
  for (const s of log.songs.values()) hear(s.a, s.y);
  const of = (now, goal, shown = now, end = goal) => ({ now: Math.min(end, Math.floor(shown)), goal: end, part: Math.min(1, now / goal), done: now >= goal });
  return {
    gold: of(log.seconds, HOURS * 3600, log.seconds / 3600, HOURS), moon: of(log.night, NIGHT, log.night / 60, NIGHT / 60),
    artists: of(people.size, ARTISTS), retro: of(decades.size, DECADES), birthday: of(birthday ? 1 : 0, 1), decades: [...decades].sort((a, b) => a - b).map((d) => d * 10),
  };
}
export function award(had, p, now) {
  const fresh = AWARDS.map((a) => a.id).filter((id) => p[id]?.done && !had[id]);
  return { all: { ...had, ...Object.fromEntries(fresh.map((id) => [id, now])) }, fresh };
}

// Родился 29 февраля: в обычный год празднуем 28-го.
export function birthdayToday(day, now = new Date()) {
  const m = day?.match(/^(\d\d)-(\d\d)$/);
  if (!m) return false;
  const leap = new Date(now.getFullYear(), 1, 29).getMonth() === 1;
  const d = day === '02-29' && !leap ? 28 : +m[2];
  return now.getMonth() + 1 === +m[1] && now.getDate() === d;
}
