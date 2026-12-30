/* Порядок очереди. Здесь нет ни плеера, ни хранилища. */
import { norm } from './text.js';

// Один исполнитель не идёт подряд, пока есть кем его разделить. key(x) пустой, если исполнитель неизвестен.
export function apart(list, key, before = '') {
  const rest = [...list], out = [], left = new Map();
  for (const x of rest) { const k = key(x); if (k) left.set(k, (left.get(k) || 0) + 1); }
  let prev = before;
  while (rest.length) {
    // Кого-то осталось больше половины: его пора ставить, иначе в конце он пойдёт сплошняком.
    const heavy = [...left].find(([k, n]) => k !== prev && n * 2 > rest.length)?.[0];
    let i = heavy ? rest.findIndex((x) => key(x) === heavy) : rest.findIndex((x) => !key(x) || key(x) !== prev);
    if (i < 0) i = 0;
    const [x] = rest.splice(i, 1);
    prev = key(x);
    if (prev) left.set(prev, left.get(prev) - 1);
    out.push(x);
  }
  return out;
}

export function mixed(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/*
 * Куда встаёт песня «после альбома». whole: играет альбом целиком, тогда это место после последней его песни.
 * Иначе ищем песни того же альбома, которые идут следом за нынешней.
 */
export function albumEnd(queue, qi, get, inList, whole) {
  let at = qi + 1;
  if (whole) queue.forEach((q, i) => { if (i > qi && !q.manual && !q.added && inList(q.id)) at = i + 1; });
  else {
    const album = norm(get(queue[qi]?.id)?.album || '');
    while (album && queue[at] && !queue[at].manual && norm(get(queue[at].id)?.album || '') === album) at++;
  }
  while (queue[at]?.manual && queue[at].manual !== 'end') at++; // выбранное раньше остаётся раньше
  return at;
}

// Место для добавленной песни. next сразу после нынешней, end в самом конце.
export function placeFor(how, queue, qi, get, inList, whole) {
  if (how === 'end') return queue.length;
  return how === 'album' ? albumEnd(queue, qi, get, inList, whole) : qi + 1;
}
