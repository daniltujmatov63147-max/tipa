// Считает по плейлистам из moods-collect.py, грустной или весёлой считают песню, и пишет public/moods.bin.
import fs from 'node:fs';
import { artistOf, hash, pack, songOf } from '../src/known.js';

const dir = process.argv[2], memo = new Map();
const artist = (a) => { if (!memo.has(a)) memo.set(a, artistOf(a)); return memo.get(a); };
const sigs = new Set(), lists = [];
for (const line of fs.readFileSync(`${dir}/data.jsonl`, 'utf8').split('\n')) {
  let p; try { p = JSON.parse(line); } catch { continue; }
  const sig = p.tr.slice(0, 6).map((t) => t[0]).join();
  if (p.tr.length < 8 || sigs.has(sig)) continue; // копия чужого списка второй раз не голосует
  sigs.add(sig); lists.push(p);
}
const add = (map, key, c, w) => { let s = map.get(key); if (!s) map.set(key, s = { sad: 0, calm: 0, up: 0, n: 0 }); s[c] += w; s.n++; };

function learn(from) {
  const songs = new Map(), artists = new Map(), total = { sad: 0, calm: 0, up: 0 };
  for (const p of from) {
    const w = 1 / Math.sqrt(Math.max(1, p.tr.length / 40)), seen = new Set(), by = new Map();
    for (const [, title, name] of p.tr) {
      const a = artist(name), k = songOf(a, title);
      if (!a || seen.has(k)) continue;
      seen.add(k); add(songs, k, p.c, w); total[p.c] += w; by.set(a, (by.get(a) || 0) + w);
    }
    for (const [a, x] of by) add(artists, a, p.c, Math.min(x, 2));
  }
  // Списков каждого вида собрано разное число, поэтому голоса уравниваем.
  const sad = total.up / total.sad, calm = (0.7 * total.up) / total.calm;
  const value = (x, prior, k) => { const s = x.sad * sad, c = x.calm * calm, n = s + c + x.up; return [(x.up + 0.45 * c + prior * k) / (n + k), n]; };
  const A = new Map([...artists].map(([a, x]) => { const [v, n] = value(x, 0.5, 2); return [a, { v, c: (0.6 * n) / (n + 4), n: x.n }]; }));
  const T = new Map([...songs].map(([k, x]) => { const a = A.get(k.slice(0, k.indexOf('|'))), [v, n] = value(x, a.v, 1); return [k, { v, c: Math.max(a.c, (0.95 * n) / (n + 1.2)), n: x.n, a }]; }));
  return { A, T };
}
function auc(low, high) {
  const z = [...low.map((v) => [v, 0]), ...high.map((v) => [v, 1])].sort((a, b) => a[0] - b[0]);
  let r = 0;
  for (let i = 0, j; i < z.length; i = j) { for (j = i; j < z.length && z[j][0] === z[i][0]; j++); for (let k = i; k < j; k++) if (z[k][1]) r += (i + j + 1) / 2; }
  return (r - (high.length * (high.length + 1)) / 2) / (low.length * high.length);
}
const kinds = {}; for (const p of lists) kinds[p.c] = (kinds[p.c] || 0) + 1;
console.log('списков', lists.length, kinds);

// Проверка на списках, которых не было при подсчёте.
const test = (p) => ((p.id * 2654435761) >>> 0) % 5 === 0, m = learn(lists.filter((p) => !test(p)));
for (const [name, ok] of [['песня известна', (s) => s?.n > 1], ['только исполнитель', (s, a) => !s && a?.n > 1]]) {
  const got = { sad: [], up: [] }; let all = 0;
  for (const p of lists) if (test(p) && p.c !== 'calm') for (const [, title, who] of p.tr) {
    const a = artist(who), s = m.T.get(songOf(a, title)), x = m.A.get(a); all++;
    if (ok(s, x)) got[p.c].push((s || x).v);
  }
  console.log(name, 'верных пар', auc(got.sad, got.up).toFixed(3), 'доля', ((got.sad.length + got.up.length) / all).toFixed(2));
}
const { A, T } = learn(lists), rows = [];
for (const [a, x] of A) if (x.n > 1 && x.c > 0.08) rows.push([hash(`@${a}`), x.v, x.c]);
const artists = rows.length;
for (const [k, x] of T) if (x.n > 1 || Math.abs(x.v - x.a.v) > 0.25) rows.push([hash(k), x.v, x.c]);
const buf = pack(rows);
fs.writeFileSync('public/moods.bin', Buffer.from(buf));
console.log('исполнителей', artists, 'песен', rows.length - artists, 'байт', buf.byteLength);
