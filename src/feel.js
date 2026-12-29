// Замеры звука превращаются в одно число: от 0 (тихий, грустный) до 1 (качает).
// Веса подобраны на 425 отрывках из грустных и бодрых плейлистов: [вес, среднее, разброс].
// Проверка на плейлистах, которых не было при подборе: пара «бодрый и грустный» упорядочена верно в 83% случаев.
const BIAS = 0.197, WEIGHTS = {
  flux: [0.687, 0.162, 0.04], kick: [0.564, 0.203, 0.054], loud: [0.359, 12.759, 3.328], range: [-0.292, 8.039, 4.593],
  low: [0.375, 0.618, 0.183], high: [0.181, -1.621, 0.375], bright: [0.618, 1.793, 0.366],
};
export function score(f) {
  if (!f || f.loud === undefined) return null;
  let z = BIAS;
  for (const k in WEIGHTS) z += WEIGHTS[k][0] * Math.max(-3, Math.min(3, (f[k] - WEIGHTS[k][1]) / WEIGHTS[k][2]));
  return 1 / (1 + Math.exp(-z));
}

// Границы немного подстраиваются под медиатеку: в сборнике рэпа «грустное» звучит бодрее, чем в сборнике баллад.
export function cuts(scores) {
  const s = [...scores].sort((a, b) => a - b), q = (p, lo, hi) => Math.max(lo, Math.min(hi, s[Math.floor((s.length - 1) * p)] ?? (lo + hi) / 2));
  return s.length < 12 ? { low: 0.38, up: 0.58 } : { low: q(0.36, 0.25, 0.5), up: q(0.6, 0.5, 0.75) };
}
export const moodBy = (s, c) => (s === null ? '' : s >= c.up ? 'up' : s < c.low ? 'low' : 'mid');

// Насколько два трека подходят друг к другу: похожий напор и темп (вдвое быстрее считается тем же темпом).
export function closeness(a, b, x = score(a), y = score(b)) {
  if (x === null || y === null) return 1;
  const d = Math.log2((a?.bpm || 1) / (b?.bpm || 1)), tempo = a?.bpm && b?.bpm ? Math.abs(d - Math.round(d)) : 0;
  return Math.exp(-3 * Math.abs(x - y) - 1.5 * tempo);
}

// Место по порядку среди всех замеров, но с оглядкой на само число: весёлая песня не станет грустной только потому,
// что остальные в медиатеке ещё веселее, и наоборот.
export function place(s, all) {
  if (all.length < 2) return s;
  const below = all.findIndex((x) => x >= s), rank = (below < 0 ? all.length : below) / (all.length - 1);
  if (s > 0.55) return Math.max(rank, 0.35);
  if (s < 0.4) return Math.min(rank, 0.6);
  return Math.min(1, rank);
}
