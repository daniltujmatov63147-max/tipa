// Всё личное вокруг музыки: ДНК, воспоминания, награды. Счёт в taste.js, memories.js и award-rules.js, здесь хранение и связь с медиатекой.
import * as db from './db.js';
import { S, emit, library, saveKv, onChange, changed, forgetHere, dropCover, toast } from './store.js';
import { journalMonths, learnMonths, loadJournal, log, whenNoted } from './journal.js';
import { songKey } from './diary.js';
import { award, AWARDS, birthdayToday, progress } from './award-rules.js';
import { codeFrom, decode, encode, genreId, genreOfAlbums, profile } from './taste.js';
import { ofDay, recall, shift } from './memories.js';
import { mergeLists } from './sync.js';
import { energyOf } from './mood.js';
import { onlineSongs } from './songs.js';
import { yearOf } from './years.js';
import { deezer } from './news.js';
import { mainArtist, norm } from './text.js';

export const SITE = 'https://daniltujmatov63147-max.github.io/tipa/';
Object.assign(S, {
  awards: {},      // { id: когда получена }
  awardNew: [],    // о чём ещё не рассказали
  wear: '',        // что надето на призрака: gold, birthday
  me: { name: '', day: '', at: 0, year: 0 }, // имя для ДНК, день рождения ММ-ДД, в каком году уже поздравили
  memos: [],       // свои воспоминания о песнях
  friends: [],     // чужие ДНК
  kinds: {},       // жанр исполнителя, если в файлах он не записан
  party: false,    // сегодня день рождения и поздравления ещё не было
  dnaLink: '',     // открыли ссылку друга
});
const KEYS = ['awards', 'wear', 'me', 'memos', 'friends', 'kinds'];
export let youReady = false;

export async function loadYou() {
  const got = await Promise.all(KEYS.map((k) => db.get('kv', k)));
  KEYS.forEach((k, i) => { if (got[i]) S[k] = got[i]; });
  await loadJournal();
  youReady = true;
  whenNoted(checkAwards);
  onChange(() => { clearTimeout(checking); checking = setTimeout(checkAwards, 1200); });
  checkAwards();
  party();
  // Приложение на телефоне живёт днями: день рождения мог начаться, пока оно было свёрнуто.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { party(); emit(); } });
  readLink();
  addEventListener('hashchange', readLink);
  emit();
}

/* ---------- Награды ---------- */

let checking;
export const awardsNow = () => progress({ log: log(), tracks: [...library(), ...onlineHeard()], yearOf, birthday: !!S.awards.birthday });
// Онлайн-песни, которые слушали до появления дневника.
const onlineHeard = () => { const seen = new Set(); return [...S.onlineTracks, ...onlineSongs()].filter((t) => S.onlineStats[t.id]?.plays && !seen.has(t.id) && seen.add(t.id)).map((t) => ({ ...t, plays: S.onlineStats[t.id].plays, lastPlayed: S.onlineStats[t.id].lastPlayed })); };
function checkAwards() {
  if (!youReady) return;
  const { all, fresh } = award(S.awards, awardsNow(), Date.now());
  if (fresh.length) give(all, fresh);
}
function give(all, fresh) {
  S.awards = all;
  S.awardNew = [...S.awardNew, ...fresh];
  saveKv('awards');
  changed();
  emit();
}
export function awardSeen() { S.awardNew = S.awardNew.slice(1); emit(); }
export const awardOf = (id) => AWARDS.find((a) => a.id === id);
export function setWear(id) { S.wear = S.awards[id] ? id : ''; saveKv('wear'); emit(); }

/* ---------- День рождения ---------- */

function party() {
  if (birthdayToday(S.me.day) && S.me.year !== new Date().getFullYear()) S.party = true;
}
export function openGift() {
  S.party = false;
  S.me = { ...S.me, year: new Date().getFullYear() };
  saveKv('me');
  S.awards = { ...S.awards, birthday: S.awards.birthday || Date.now() };
  saveKv('awards');
  setWear('birthday');
  changed();
}
export function setMe(patch) {
  S.me = { ...S.me, ...patch, at: Date.now() };
  saveKv('me');
  changed();
  party();
  emit();
}

/* ---------- ДНК ---------- */

export const kindOf = (t) => genreId(t.genre) || S.kinds[norm(mainArtist(t.artist))] || '';
export function songsHeard() {
  const songs = new Map();
  const add = (t, w) => { const k = songKey(t), was = songs.get(k); songs.set(k, { artist: t.artist, genre: kindOf(t) || was?.genre || '', energy: energyOf(t) ?? was?.energy ?? undefined, bpm: t.mood?.bpm || was?.bpm || 0, w: Math.max(was?.w || 0, w) }); };
  for (const t of [...library(), ...onlineHeard()]) add(t, (t.plays || 0) + (t.liked ? 1 : 0));
  // Удалённые песни и то, что слушали на втором устройстве.
  const l = log(), counts = new Map();
  for (const d of l.days.values()) for (const [k, n] of d.p) counts.set(k, (counts.get(k) || 0) + n);
  for (const [k, n] of counts) { const s = l.songs.get(k); if (s) { if (songs.has(k)) songs.get(k).w = Math.max(songs.get(k).w, n); else add({ title: s.t, artist: s.a }, n); } }
  return [...songs.values()];
}
export function myDna() {
  const p = profile(songsHeard(), log().hours, S.me.name), code = encode(p);
  return { ...p, code, seen: decode(code) };
}
export const dnaLink = (code) => `${SITE}#dna=${code}`;

// У части русских исполнителей в Deezer нет альбомов: тогда смотрим метки в MusicBrainz. База просит не чаще запроса в секунду.
async function kindByTags(name, k) {
  await new Promise((r) => setTimeout(r, 1100));
  const r = await fetch(`https://musicbrainz.org/ws/2/artist?fmt=json&limit=5&query=${encodeURIComponent(`artist:"${name.replace(/["\\]/g, ' ')}"`)}`);
  if (!r.ok) throw new Error(`musicbrainz ${r.status}`);
  const a = ((await r.json()).artists || []).find((x) => [x.name, ...(x.aliases || []).map((y) => y.name)].some((n) => norm(n) === k));
  return (a?.tags || []).sort((x, y) => y.count - x.count).map((t) => genreId(t.name)).find(Boolean) || '';
}
let learning = false;
// Жанры любимых исполнителей. Наружу уходит только имя исполнителя, как и для «Новинок».
export async function learnKinds() {
  if (learning || !navigator.onLine) return;
  learning = true;
  const weight = new Map();
  for (const s of songsHeard()) { const name = mainArtist(s.artist), k = norm(name); if (k && !s.genre && !(k in S.kinds)) weight.set(k, { name, w: (weight.get(k)?.w || 0) + s.w + 0.01 }); }
  let failed = 0, n = 0;
  for (const [k, { name }] of [...weight].sort((a, b) => b[1].w - a[1].w).slice(0, 80)) {
    try {
      const id = S.feed.artists[k]?.id || ((await deezer(`search/artist?limit=15&q=${encodeURIComponent(name)}`)).data || []).filter((x) => norm(x.name) === k).sort((a, b) => b.nb_fan - a.nb_fan)[0]?.id;
      const kind = id ? genreOfAlbums((await deezer(`artist/${Number(id)}/albums?limit=50`)).data || []) : '';
      S.kinds = { ...S.kinds, [k]: kind || await kindByTags(name, k) };
      if (++n % 5 === 0) { saveKv('kinds'); emit(); }
    } catch { if (++failed > 3) break; }
    await new Promise((r) => setTimeout(r, 250));
  }
  learning = false;
  if (n) { saveKv('kinds'); emit(); }
}

function readLink() {
  const code = codeFrom(location.hash);
  if (!code) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!decode(code)) { toast('Ссылка на ДНК повреждена. Попроси друга прислать её ещё раз'); return; }
  S.dnaLink = code;
  S.friendOpened = true; // на iPhone ссылка открывается в Safari: показываем ДНК, а не просьбу установить приложение
  emit();
}
// Возвращает номер друга или пустую строку, если в тексте нет ДНК.
export function addFriend(text) {
  const code = codeFrom(text), p = code && decode(code);
  if (!p) return '';
  const old = S.friends.find((f) => f.code === code || (p.name && f.name === p.name));
  const f = { id: old?.id || crypto.randomUUID(), name: p.name || old?.name || 'Друг', code, added: Date.now() };
  S.friends = [f, ...S.friends.filter((x) => x.id !== f.id)].slice(0, 100);
  saveKv('friends');
  emit();
  return f.id;
}
export function dropFriend(id) { S.friends = S.friends.filter((f) => f.id !== id); saveKv('friends'); emit(); }

/* ---------- Воспоминания ---------- */

export function memories(now = new Date()) {
  const tracks = [...library(), ...onlineHeard()], l = log(), byKey = new Map(tracks.map((t) => [songKey(t), t]));
  const taste = shift(l, { now, energyOf: (k) => energyOf(byKey.get(k)) ?? undefined, genreOf: (k) => kindOf(byKey.get(k) || { artist: l.songs.get(k)?.a }) });
  const list = recall({ log: l, tracks, memos: S.memos, now, taste });
  return { list, today: ofDay(list, now) };
}
export const memosOf = (t) => { const k = songKey(t); return S.memos.filter((m) => m.key === k); };
// Большая фотография телефона уменьшается: для экрана хватает, а место не тратится.
export async function shrink(file, side = 1400) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    await img.decode();
    const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('blob'))), 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
export const photoId = (id) => `memo:${id}`;
// photo: Blob новой фотографии, null убрать, undefined оставить как есть.
export async function saveMemo(t, { id, text, photo }) {
  const old = S.memos.find((m) => m.id === id), now = Date.now();
  const m = { id: old?.id || crypto.randomUUID(), key: old?.key || songKey(t), title: t.title, artist: t.artist || '', text: text.trim().slice(0, 2000), photo: photo === undefined ? old?.photo || 0 : photo ? now : 0, added: old?.added || now, updated: now };
  if (photo) { await db.put('covers', photoId(m.id), photo); dropCover(photoId(m.id)); }
  if (photo === null) { await db.del('covers', photoId(m.id)); dropCover(photoId(m.id)); }
  S.memos = [m, ...S.memos.filter((x) => x.id !== m.id)].sort((a, b) => b.added - a.added);
  await db.put('kv', 'memos', S.memos);
  changed();
  emit();
}
export async function deleteMemo(id) {
  forgetHere(id);
  S.memos = S.memos.filter((m) => m.id !== id);
  await saveKv('memos');
  await db.del('covers', photoId(id)).catch(() => {});
  dropCover(photoId(id));
  emit();
}

/* ---------- Второе устройство ---------- */

export const youParts = () => (youReady ? { journal: journalMonths(), memos: S.memos, me: [{ id: 0, name: S.me.name, day: S.me.day, at: S.me.at, awards: S.awards }] } : { journal: [], memos: [], me: [] });
const str = (x, n) => String(x ?? '').slice(0, n);
// Возвращает воспоминания, к которым надо забрать фотографии.
export async function learnYou(m, gone) {
  if (!youReady) return [];
  await learnMonths(m.journal);
  const me = m.me?.[0];
  if (me) {
    if (Number(me.at) > S.me.at) { S.me = { ...S.me, name: str(me.name, 24), day: /^\d\d-\d\d$/.test(me.day) ? me.day : '', at: Number(me.at) }; saveKv('me'); party(); }
    const more = AWARDS.filter((a) => Number(me.awards?.[a.id]) > 0 && !S.awards[a.id]);
    if (more.length) { S.awards = { ...S.awards, ...Object.fromEntries(more.map((a) => [a.id, Number(me.awards[a.id])])) }; saveKv('awards'); }
  }
  const was = new Map(S.memos.map((x) => [x.id, x.photo])), want = [];
  const clean = (Array.isArray(m.memos) ? m.memos : []).filter((x) => typeof x?.id === 'string' && typeof x.key === 'string').map((x) => ({ id: x.id, key: x.key, title: str(x.title, 300), artist: str(x.artist, 300), text: str(x.text, 2000), photo: Number(x.photo) || 0, added: Number(x.added) || 0, updated: Number(x.updated) || 0 }));
  const memos = mergeLists(S.memos, clean, gone);
  if (memos) { S.memos = memos; saveKv('memos'); changed(); }
  emit();
  // Фотография новая или в прошлый раз не доехала.
  for (const x of S.memos) if (x.photo && clean.some((c) => c.id === x.id && c.photo === x.photo) && (x.photo !== was.get(x.id) || !(await db.get('covers', photoId(x.id))))) want.push(x);
  return want;
}
