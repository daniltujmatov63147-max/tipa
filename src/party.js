/*
 * Совместное прослушивание. По сети ходят только названия песен, место в треке и сообщения: каждый слушает
 * свой файл или свою онлайн-запись. Своего сервера нет, сообщения передают узлы из nostr.js.
 */
import * as db from './db.js';
import { S, emit, toast, saveKv, subscribe, changed } from './store.js';
import { openChannel, random, toB64, fromB64 } from './nostr.js';
import { blank, clock, correct, digest, full, merge, now, order, place, step, whereNow, MAX_QUEUE } from './party-state.js';
import { embedFromLink } from './playlist-model.js';
import { playlistEntry } from './online-plan.js';
import { playShared, unlockSound, web } from './web-player.js';
import { songOf } from './share-songs.js';

const BEAT = 10000, GONE = 32000;
export const WOWS = ['❤️', '🔥', '😂', '😭', '🤘', '👏'];
export const HUES = [302, 350, 28, 95, 165, 235];
const id = toB64(random(6));
let me = null; // { key, line, state, clock, peers, timers }

export const partyMe = id;
export const partyNow = () => me && now(me.state)?.song;
export const partyQueue = () => (me ? order(me.state) : []);
export const partyKey = () => me?.state.play.key || '';
export const partyRoom = () => me?.state.room.id || '';
export const partyOn = () => !!me?.state.play.on;
export const partyAt = () => (me ? whereNow(me.state.play, begun(), Date.now()) : 0);
const begun = () => { const p = me.state.play; return p.from === id ? p.t : me.clock.local(p.from, p.t); };
const mine = () => { const p = web(); return p?.session.guide === guide ? p : null; };
const people = () => [{ id, name: S.me.name, hue: S.hue, wear: S.wear, st: S.jam.st }, ...me.peers.values()].sort((a, b) => (a.id < b.id ? -1 : 1));

function show(patch) { if (S.jam) { S.jam = { ...S.jam, ...patch }; emit(); } }
const refresh = () => show({ people: people(), count: me.state.items.size });
const send = (m) => me?.line.send({ ...m, id }).catch(() => {});
const hello = (want) => { me.beat = Date.now(); send({ k: 'hi', name: S.me.name, hue: S.hue, wear: S.wear, st: S.jam.st, d: digest(me.state), t: Date.now(), ...(want && { want: 1 }) }); };
// Время старта переводим на свои часы: того, кто нажал, в комнате может уже не быть.
const share = (part) => { const s = part || full(me.state); send({ k: 'set', ...s, ...(s.play && { play: { ...s.play, t: begun(), from: id } }), t: Date.now() }); };

export const newPartyKey = () => toB64(random(12));
export function saveMe({ name, hue }) {
  if (hue) { S.hue = hue; saveKv('hue'); }
  if (name !== undefined) { S.me = { ...S.me, name, at: Date.now() }; saveKv('me'); changed(); }
  if (me) { refresh(); hello(); } else emit();
}

// Вызывать прямо из нажатия: заодно браузер разрешает звук.
export async function enter(key, room) {
  unlockSound();
  if (me?.key === key) return;
  leave();
  const mineNow = me = { key, state: blank(), clock: clock(), peers: new Map(), asked: new Map(), line: null, beat: 0 };
  if (room) merge(me.state, { room: { n: 1, by: id, id: room } });
  S.jam = { key, link: 0, st: 'idle', people: [], chat: [], wows: [], unread: 0, count: 0, away: false };
  emit();
  db.put('kv', 'party', { key, at: Date.now() }).catch(() => {});
  const line = await openChannel(fromB64(key), {
    onMessage: (m, at) => { if (me === mineNow) hear(m, at); },
    onState: (n) => { if (me !== mineNow) return; const first = !S.jam.link; show({ link: n }); if (first && n) hello(true); },
  });
  if (me !== mineNow) { line.close(); return; }
  me.line = line;
  me.timer = setInterval(tick, 500);
  if (line.up) hello(true);
  setTimeout(() => { if (me === mineNow && !S.jam.link) toast('Не получается связаться с комнатой. Проверь интернет'); }, 12000);
  refresh();
}
export function leave(forget) {
  if (!me) return;
  send({ k: 'bye' });
  const p = mine(), was = me;
  me = null;
  S.jam = null;
  clearInterval(was.timer); clearTimeout(was.end);
  was.line?.close();
  p?.close();
  if (forget) db.del('kv', 'party').catch(() => {});
  emit();
}

/* ---------- Что пришло от других ---------- */

function hear(m, at) {
  if (typeof m?.id !== 'string' || m.id === id || !/^[\w-]{8}$/.test(m.id)) return;
  if (m.k === 'bye') { const p = me.peers.get(m.id); if (me.peers.delete(m.id)) { note(`${p.name} выходит`); refresh(); } return; }
  if (Number.isFinite(m.t)) me.clock.guess(m.id, m.t, at);
  const known = me.peers.get(m.id);
  if (known) known.seen = at;
  if (m.k === 'hi') {
    if (!known && me.peers.size >= 11) return;
    me.peers.set(m.id, { id: m.id, name: String(m.name || 'Гость').slice(0, 24), hue: HUES.includes(m.hue) ? m.hue : 302, wear: String(m.wear || '').slice(0, 12), st: String(m.st || '').slice(0, 8), seen: at });
    if (!known) { note(`${me.peers.get(m.id).name} заходит`); hello(); }
    // Очереди разошлись или человек только пришёл: рассказываем всё, что знаем.
    if ((m.want || m.d !== digest(me.state)) && me.state.n && at - (me.told || 0) > 2500) {
      me.told = at;
      const wait = people().filter((p) => p.id !== m.id).findIndex((p) => p.id === id) * 250;
      setTimeout(() => { if (me) share(); }, wait);
    }
    refresh();
    if (!me.clock.knows(m.id)) ping(m.id);
  } else if (m.k === 'ping' && m.to === id) send({ k: 'pong', to: m.id, t0: m.t0, t1: at });
  else if (m.k === 'pong' && m.to === id && Number.isFinite(m.t0) && Number.isFinite(m.t1)) me.clock.learn(m.id, m.t0, m.t1, at);
  else if (m.k === 'set') { if (merge(me.state, m)) { refresh(); follow(); } }
  else if (m.k === 'say') say(m.id, String(m.text || '').slice(0, 300), !!m.sys);
  else if (m.k === 'wow' && WOWS.includes(m.e)) wow(m.id, m.e);
}
function ping(to) {
  for (let i = 0; i < 4; i++) setTimeout(() => { if (me?.peers.has(to)) send({ k: 'ping', to, t0: Date.now() }); }, i * 700);
  me.asked.set(to, Date.now());
}
const line = (x) => { const chat = [...S.jam.chat, { key: Math.random(), at: Date.now(), ...x }].slice(-150); show({ chat }); };
const note = (text) => line({ sys: true, text });
function say(from, text, sys) {
  if (!text.trim()) return;
  if (sys) { note(text); return; }
  const who = from === id ? { ...S.me, hue: S.hue } : me.peers.get(from);
  line({ from, name: who?.name || 'Гость', hue: who?.hue || 302, text });
  if (from !== id && !S.jam.open) show({ unread: S.jam.unread + 1 });
}
function wow(from, e) {
  const x = { key: Math.random(), from, e, shift: Math.round(Math.random() * 40 - 20) };
  show({ wows: [...S.jam.wows, x].slice(-24) });
  setTimeout(() => S.jam && show({ wows: S.jam.wows.filter((w) => w !== x) }), 2600);
}
export const sendText = (text) => { text = text.trim().slice(0, 300); if (!me || !text) return; say(id, text); send({ k: 'say', text }); };
export const sendWow = (e) => { if (!me || Date.now() - (me.wow || 0) < 250) return; me.wow = Date.now(); wow(id, e); send({ k: 'wow', e }); };
export const openParty = (open) => { if (S.jam && S.jam.open !== open) show({ open, unread: 0 }); };

/* ---------- Очередь и управление ---------- */

function setPlay(p, extra = {}) {
  const s = me.state;
  s.play = { n: ++s.n, by: id, from: id, t: Date.now(), pos: 0, on: true, key: s.play.key, ...p };
  share({ play: s.play, ...extra });
  refresh();
  follow();
}
export function addSongs(tracks, { next, start } = {}) {
  if (!me) return;
  const s = me.state, songs = tracks.map(songOf).filter(Boolean).slice(0, MAX_QUEUE - s.items.size);
  if (!songs.length) { toast(s.items.size >= MAX_QUEUE ? 'Очередь комнаты заполнена' : 'Эту песню не добавить'); return; }
  const at = place(s, songs.length, next || start), items = songs.map((song, i) => ({ key: toB64(random(6)), o: at[i], by: S.me.name || 'Гость', song }));
  merge(s, { items });
  if (start || !now(s)) setPlay({ key: items[0].key }, { items }); else { share({ items }); refresh(); }
  toast(songs.length > 1 ? `В комнату добавлено песен: ${songs.length}` : `«${songs[0].title}» в очереди комнаты`);
}
export function dropSong(key) {
  if (!me) return;
  const next = key === me.state.play.key ? step(me.state, 1) : null, playing = key === me.state.play.key;
  merge(me.state, { gone: [key] });
  if (playing) setPlay({ key: next?.key || '', on: !!next }, { gone: [key] }); else { share({ gone: [key] }); refresh(); }
}
// Обстановка общая: кто угодно меняет её сразу для всех.
export function moveTo(room) {
  if (!me) return;
  const part = { room: { n: me.state.n + 1, by: id, id: room } };
  merge(me.state, part);
  share(part);
  refresh();
}
export const jump = (key) => setPlay({ key });
export function goStep(d) {
  if (!me) return;
  if (d < 0 && partyAt() > 4) { seekAll(0); return; }
  const x = step(me.state, d);
  if (x) setPlay({ key: x.key }); else if (d < 0) seekAll(0); else setPlay({ key: '', on: false });
}
export const seekAll = (sec) => me && now(me.state) && setPlay({ pos: Math.max(0, sec), on: me.state.play.on });
export function toggleAll() {
  if (!me) return;
  const p = mine(), { on } = me.state.play;
  if (!now(me.state)) { const x = order(me.state)[0]; if (x) setPlay({ key: x.key }); return; }
  // Остановилось только у меня: возвращаюсь к остальным, а не ставлю паузу всем.
  if (on && (!p || p.problem || (!p.playing && !p.loading))) { back(); return; }
  setPlay({ pos: partyAt(), on: !on });
}
// Вернуть звук у себя.
export function back() {
  if (!me) return;
  unlockSound();
  show({ away: false });
  const p = mine();
  if (p && !p.problem && p.own?.ready()) { p.own.play(); return; }
  me.loaded = '';
  follow();
}

/* ---------- Мой плеер идёт за комнатой ---------- */

const guide = {
  wants: () => partyOn(),
  toggle: toggleAll, step: goStep, seek: seekAll,
  ended: () => finished(),
  closed: () => { if (me && S.jam) { me.loaded = ''; status('away'); show({ away: true }); } },
};
function follow() {
  const x = now(me.state), { key, on } = me.state.play;
  if (!x) { me.loaded = ''; const p = mine(); if (p) quietly(() => p.close()); status('idle'); return; }
  if (S.jam.away) return;
  if (me.loaded !== key || !mine()) {
    me.loaded = key; clearTimeout(me.end); me.end = 0; me.noneAt = 0;
    quietly(() => playShared({ ...playlistEntry({ ...x.song, key }, embedFromLink(x.song)) }, guide));
    return;
  }
  const p = mine();
  if (!p.own?.ready()) return;
  if (on && !p.playing) p.own.play();
  if (!on) p.own.pause();
  align(true);
}
// Смену трека по воле комнаты не надо принимать за уход.
function quietly(f) { const { closed } = guide; guide.closed = () => {}; try { f(); } finally { guide.closed = closed; } }

function align(force) {
  const p = mine();
  if (!p?.own?.ready() || p.problem) return;
  const want = partyAt(), at = p.own.at();
  if (p.duration && want > p.duration - 0.3) return;
  if (!partyOn()) { p.own.rate(1); if (Math.abs(at - want) > 0.25) p.own.seek(want); return; }
  if (!p.playing) return;
  const fix = correct(at - want), limit = p.youtube ? 1.6 : 1.2;
  if (fix.seek) { if (Math.abs(at - want) > limit && (force || Date.now() - (me.sought || 0) > 4000)) { me.sought = Date.now(); p.own.seek(want + 0.08); } p.own.rate(1); } else p.own.rate(p.youtube ? 1 : fix.rate);
}
function status(st) { if (S.jam && S.jam.st !== st) { show({ st }); refresh(); hello(); } }

function finished() {
  if (!me || me.end) return;
  const key = me.state.play.key, first = people().find((p) => p.st === 'ok' || p.id === id);
  // Дальше переключает один, остальные ждут его и подхватывают, если он пропал.
  me.end = setTimeout(() => { if (me?.state.play.key === key && me.state.play.on) goStep(1); }, first?.id === id ? 0 : 2500);
}
function tick() {
  const at = Date.now(), { play } = me.state, x = now(me.state);
  let left = false;
  for (const p of me.peers.values()) if (at - p.seen > GONE) { me.peers.delete(p.id); left = true; note(`${p.name} не на связи`); }
  if (left) refresh();
  if (at - me.beat > BEAT) hello();
  for (const p of me.peers.keys()) if (at - (me.asked.get(p) || 0) > 45000) ping(p);
  if (!x) return;
  const p = mine();
  status(S.jam.away ? 'away' : !p ? 'search' : p.problem ? 'none' : p.loading || !p.own?.ready() ? 'search' : !play.on || p.playing ? 'ok' : me.end ? 'ok' : 'tap');
  align();
  if (!play.on) return;
  const all = people(), first = all[0].id === id;
  // Песни нет ни у кого: ждать её незачем.
  if (all.every((q) => q.st === 'none')) { me.noneAt ||= at; if (first && at - me.noneAt > 4000) { me.noneAt = 0; const text = `«${x.song.title}» ни у кого не нашлась, идём дальше`; note(text); send({ k: 'say', sys: 1, text }); goStep(1); } return; }
  me.noneAt = 0;
  if (x.song.duration && !all.some((q) => q.st === 'ok') && partyAt() > x.song.duration + 3 && first) goStep(1);
}

// Файл для песни появился: пробуем ещё раз.
let had = 0;
subscribe(() => { if (me && had && S.tracks.size > had && mine()?.problem) { had = S.tracks.size; me.loaded = ''; follow(); } had = S.tracks.size; });
document.addEventListener('visibilitychange', () => { if (!document.hidden && me?.line) { me.line.again(); hello(true); } });
addEventListener('online', () => me?.line?.again());
addEventListener('pagehide', () => { if (me) send({ k: 'bye' }); });
export const lastParty = async () => { const p = await db.get('kv', 'party').catch(() => null); return p && Date.now() - p.at < 12 * 3600e3 ? p.key : ''; };
