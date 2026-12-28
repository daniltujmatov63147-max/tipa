import * as db from './db.js';
import { S, current, emit, subscribe } from './store.js';
import { mainArtist, norm } from './text.js';

/* Тексты берутся из открытой базы LRCLIB и остаются на телефоне, поэтому второй раз открываются без интернета. */
const API = 'https://lrclib.net/api/search?';
const NOT_FOUND_DAYS = 7;

/* ---------- Подбор записи ---------- */

const LATIN = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia' };
// «Земфира» и «Zemfira» должны совпасть.
const key = (s) => norm(s).replace(/[а-я]/g, (c) => LATIN[c]).replace(/kh/g, 'h').replace(/y/g, 'i').replace(/i+/g, 'i').replace(/ /g, '');
const VERSION = /remix|ремикс|live|концерт|acoustic|акустик|cover|кавер|karaoke|караоке|instrumental|sped up|slowed|speed up|nightcore|demo|remake/i;
export const version = (s) => (s.match(VERSION)?.[0] || '').toLowerCase();

// Убирает из названия то, чего нет в базе: «(feat. …)», «- Remastered 2019», «[Official Video]».
export const cleanTitle = (s) => s
  .replace(/\s*[([][^)\]]*(?:feat|ft\.|remaster|official|explicit|prod|lyric|audio|video|bonus)[^)\]]*[)\]]/gi, '')
  .replace(/\s+(?:feat|ft)\.?\s.*$/i, '')
  .replace(/\s+-\s+[^-]*(?:remaster|version|bonus)[^-]*$/i, '')
  .trim() || s;
export const titleKey = (s) => key(cleanTitle(s).replace(/\s*[([][^)\]]*[)\]]/g, '')) || key(s);
export const names = (s) => s.split(/[,;&/]|\s(?:feat|ft)\.?\s|\sx\s|\sand\s|\sи\s/i).map(key).filter(Boolean);

export function pick(list, { title, artist, duration }) {
  const mine = names(artist), whole = key(artist);
  const good = list.filter((x) => {
    if (titleKey(x.trackName || '') !== titleKey(title) || version(x.trackName) !== version(title)) return false;
    if (!whole) return Math.abs(x.duration - duration) <= 2;
    const theirs = names(x.artistName || '');
    return key(x.artistName || '') === whole || mine.some((n) => theirs.includes(n));
  }).map((x) => ({ x, off: Math.abs(x.duration - duration) })).sort((a, b) => a.off - b.off);
  // Время строк подходит только к той же записи: у другой версии другая длина.
  const same = good.filter((c) => c.off <= 3);
  const synced = same.filter((c) => c.x.syncedLyrics).sort((a, b) => (a.off - !!a.x.hasWordSync) - (b.off - !!b.x.hasWordSync))[0];
  if (synced) {
    const lines = fromWords(synced.x.lyricsfile) || fromLrc(synced.x.syncedLyrics);
    if (lines.length) return { kind: 'sync', lines: finish(lines, duration) };
  }
  if (same.some((c) => c.x.instrumental)) return { kind: 'instrumental' };
  const plain = good.find((c) => c.x.plainLyrics)?.x.plainLyrics;
  return plain ? { kind: 'text', text: plain.trim() } : { kind: 'none' };
}

/* ---------- Разбор ---------- */

// Обычный LRC: «[01:02.22] строка», иногда с несколькими отметками на строку.
export function fromLrc(lrc) {
  const shift = Number(lrc.match(/^\[offset:\s*([+-]?\d+)\]/im)?.[1] || 0) / 1000;
  const lines = [];
  for (const row of lrc.split(/\r?\n/)) {
    const marks = [...row.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    const text = row.replace(/\[[^\]]*\]/g, '').replace(/<\d+:[\d.]+>/g, '').trim();
    for (const [, m, s] of marks) lines.push({ t: Math.max(0, m * 60 + Number(s.replace(':', '.')) - shift), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

const scalar = (s) => {
  if (s[0] === "'") return s.slice(1, -1).replace(/''/g, "'");
  if (s[0] === '"') return JSON.parse(s);
  if (/^[|>]/.test(s)) throw new Error('многострочный текст');
  return s;
};
// Формат LRCLIB, где время есть у каждого слова. Это YAML, но всегда одной и той же простой формы.
export function fromWords(yaml) {
  const at = yaml?.search(/^lines:\s*$/m) ?? -1;
  if (at < 0) return null;
  const lines = [];
  let line = null, word = null, any = false;
  try {
    for (const row of yaml.slice(at).split('\n').slice(1)) {
      if (/^[a-z]/i.test(row)) break;
      const m = row.match(/^(\s*)(- )?(\w+):\s?(.*)$/);
      if (!m) continue;
      const [, pad, dash, name, value] = m, deep = pad.length + (dash ? 2 : 0) >= 4;
      if (dash && !deep) { word = null; lines.push(line = { t: 0, text: '' }); }
      if (dash && deep) { any = true; (line.words ??= []).push(word = { t: 0, text: '' }); }
      const to = deep ? word : line;
      if (name === 'text') to.text = scalar(value);
      if (name === 'start_ms') to.t = value / 1000;
      if (name === 'end_ms') to.end = value / 1000;
    }
  } catch { return null; }
  return any ? lines.sort((a, b) => a.t - b.t) : null;
}

const PAUSE = 6;
/**
 * Приводит строки к одному виду: у каждой есть конец и слова со своим временем.
 * Если база знает только начало строки, слова распределяются по длине. На проигрышах появляется строка «♪».
 */
export function finish(lines, duration) {
  const out = [];
  let free = 0; // когда допели прошлую строку
  lines.forEach((l, i) => {
    const next = lines[i + 1]?.t ?? Math.max(duration, l.t + 5), text = l.text.trim();
    if (!text) return;
    if (l.t - free > PAUSE) out.push({ t: free, end: l.t, words: [{ t: free, end: l.t, text: '♪' }], rest: true });
    let words = l.words;
    if (!words || words.map((w) => w.text).join('').trim() !== text) {
      const parts = text.match(/\S+\s*/g), took = Math.min(next - l.t, Math.max(0.8, 0.35 + text.length * 0.085));
      let at = 0;
      words = parts.map((p) => { const w = { t: l.t + (took * at) / text.length, text: p }; at += p.length; return w; });
      l.end = l.t + took;
    }
    const end = Math.max(l.end || 0, words.at(-1).t + 0.25);
    out.push({ t: l.t, end, words: words.map((w, j) => ({ t: w.t, end: words[j + 1]?.t ?? end, text: w.text })) });
    free = end;
  });
  return out;
}

/* ---------- Загрузка и хранение ---------- */

async function ask(params) {
  const r = await fetch(API + new URLSearchParams(params), { signal: AbortSignal.timeout?.(15000) });
  if (!r.ok) throw new Error(`lrclib ${r.status}`);
  const list = await r.json();
  return Array.isArray(list) ? list : [];
}

async function find(t) {
  const title = cleanTitle(t.title), artist = mainArtist(t.artist);
  let best = { kind: 'none' };
  if (artist) best = pick(await ask({ track_name: title, artist_name: artist }), t);
  // Второй заход без исполнителя: в базе он бывает записан другими буквами.
  if (best.kind === 'none' || best.kind === 'text') {
    const wide = pick(await ask({ track_name: title }), t);
    if (best.kind === 'none' || wide.kind === 'sync') best = wide;
  }
  return best;
}

const busy = new Map();
// Состояние для экрана: S.lyrics = { id, kind: 'busy' | 'error' | 'sync' | 'text' | 'instrumental' | 'none', … }
export async function loadLyrics(t, force) {
  const show = (v) => { if (current()?.id === t.id) { S.lyrics = { id: t.id, ...v }; emit(); } };
  const saved = await db.get('kv', `lyrics:${t.id}`).catch(() => null);
  if (saved && !force && (saved.kind !== 'none' || Date.now() - saved.at < NOT_FOUND_DAYS * 864e5)) return show(saved);
  show({ kind: 'busy' });
  if (!busy.has(t.id)) busy.set(t.id, find(t).finally(() => busy.delete(t.id)));
  try {
    const found = { ...(await busy.get(t.id)), at: Date.now(), shift: 0 };
    if (S.tracks.has(t.id)) db.put('kv', `lyrics:${t.id}`, found).catch(() => {});
    show(found);
  } catch { show({ kind: 'error' }); }
}

export function shiftLyrics(by) {
  const { id, ...saved } = S.lyrics;
  saved.shift = Math.round(((saved.shift || 0) + by) * 100) / 100;
  S.lyrics = { id, ...saved };
  db.put('kv', `lyrics:${id}`, saved).catch(() => {});
  emit();
}

export async function forgetLyrics(id) {
  await db.del('kv', `lyrics:${id}`).catch(() => {});
  if (S.lyrics?.id === id) S.lyrics = null;
}

// Текст ищется, когда трек заиграл, а не при быстром перелистывании.
let waiting = '', timer;
subscribe(() => {
  const t = current();
  const id = S.playing && t ? t.id : '';
  if (!id || id === waiting || S.lyrics?.id === id) return;
  waiting = id;
  clearTimeout(timer);
  timer = setTimeout(() => { waiting = ''; if (current()?.id === id && S.lyrics?.id !== id) loadLyrics(S.tracks.get(id)); }, 1500);
});
