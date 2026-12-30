/*
 * Одна медиатека на телефоне и компьютере. Устройства находят друг друга через открытые серверы знакомств
 * (им виден только зашифрованный запрос), а музыка идёт напрямую с устройства на устройство.
 */
import { joinRoom } from 'trystero';
import * as db from './db.js';
import { S, emit, toast, library, updateTrack, saveAlbum, dropCover, onChange, changed } from './store.js';
import { twins, missing, mergeTrack, mergeAlbum, mergeNews, mergeLists, newCode, cleanCode } from './sync.js';
import { learnMoods } from './mood.js';
import { cleanTrack } from './playlist-model.js';
import { PLAYLIST_LIMIT } from './playlist-input.js';
import { validTrack } from './search-core.js';
import { plural } from './text.js';
import { learnYou, photoId, youParts } from './you.js';

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
export const DEVICE = IOS ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Телефон' : 'Компьютер';
const PAIR_MS = 10 * 60e3, FIND_MS = 60e3, STALL_MS = 30e3;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// Из короткого кода ключ выводится намеренно медленно, чтобы код нельзя было перебрать.
async function stretch(code) {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('hollow-pair'), iterations: 600000 }, key, 256));
}
const join = (secret) => joinRoom({
  appId: 'hollow-music-link', password: secret.slice(0, 32), identity: 'none', maxReceiveBytes: 2 ** 30,
  relayConfig: { redundancy: 6, warnOnRelayFailure: false },
}, secret.slice(32));

const set = (patch) => { S.sync = { ...S.sync, ...patch }; emit(); };

/* ---------- Знакомство по коду ---------- */

let pairing = null;
export function stopPairing() {
  const p = pairing;
  pairing = null;
  clearTimeout(p?.timer);
  p?.room?.leave().catch(() => {});
  if (S.pair) { S.pair = null; emit(); }
}
function pairFailed(error) {
  stopPairing();
  S.pair = { error };
  emit();
}
const BLOCKED = 'Устройства нашли друг друга, но сеть не даёт соединиться напрямую. Подключи оба к одному Wi-Fi, выключи VPN и попробуй ещё раз.';

async function openPairing(code, ms, onTime) {
  stopPairing();
  const me = pairing = {};
  const secret = await stretch(code);
  if (pairing !== me) return null;
  me.room = join(secret);
  me.room.onError((e) => { if (pairing === me && e.code === 'peer-connect-failed') pairFailed(BLOCKED); });
  me.timer = setTimeout(() => { if (pairing === me) onTime(); }, ms);
  return me;
}

async function remember(link) {
  S.link = link;
  await db.put('kv', 'link', link);
  navigator.storage?.persist?.().catch(() => {});
  leave();
  start();
}

// Это устройство показывает код и ждёт второе.
export async function showPairCode() {
  const code = newCode();
  S.pair = { code };
  const me = await openPairing(code, PAIR_MS, showPairCode);
  if (!me) return;
  S.pair = { code };
  emit();
  const key = me.room.makeAction('key'), ok = me.room.makeAction('ok');
  key.onMessage(async (m, { peerId }) => {
    if (pairing !== me || !/^[0-9a-f]{64}$/.test(m?.secret)) return;
    await ok.send({ name: DEVICE }, { target: peerId }).catch(() => {});
    await new Promise((r) => setTimeout(r, 600)); // ответ должен уйти до закрытия комнаты
    if (pairing !== me) return;
    stopPairing();
    await remember({ secret: m.secret, name: String(m.name || '').slice(0, 30) });
    S.pair = { done: true };
    emit();
  });
}

// На этом устройстве код вводят. Оно же раздаёт общий ключ, чтобы можно было подключить и третье устройство.
export async function enterPairCode(input) {
  const code = cleanCode(input);
  if (code.length !== 9) { S.pair = { error: 'В коде девять цифр. Проверь, все ли на месте.' }; emit(); return; }
  S.pair = { waiting: true };
  emit();
  const me = await openPairing(code, FIND_MS, () => pairFailed('Второе устройство не нашлось. Проверь код и интернет на обоих. Окно с кодом на втором устройстве должно быть открыто.'));
  if (!me) return;
  S.pair = { waiting: true };
  emit();
  const secret = S.link?.secret || hex(crypto.getRandomValues(new Uint8Array(32)));
  const key = me.room.makeAction('key'), ok = me.room.makeAction('ok');
  me.room.onPeerJoin(({ peerId }) => key.send({ secret, name: DEVICE }, { target: peerId }).catch(() => {}), { replay: true });
  ok.onMessage(async (m) => {
    if (pairing !== me) return;
    stopPairing();
    await remember({ secret, name: String(m?.name || '').slice(0, 30) });
    S.pair = { done: true };
    emit();
  });
}

export async function unlink() {
  S.link = null;
  leave();
  await db.del('kv', 'link').catch(() => {});
  toast('Устройства больше не связаны. Музыка осталась на обоих');
}

/* ---------- Общая комната ---------- */

let live = null; // { room, peers: Map(peerId -> { sent, tracks, same }), acts, free }

// Если приложение открыто в нескольких вкладках, связь держит та, на которую смотрят. Остальные ждут своей очереди.
export function start(take = !document.hidden) {
  if (!S.link || !navigator.onLine) return;
  if (live?.room || (live && !take)) return;
  leave();
  const me = live = { secret: S.link.secret, peers: new Map(), wants: new Map(), calls: new Map() };
  me.closed = new Promise((r) => { me.free = r; });
  set({ state: 'search', get: null, give: null, error: '' });
  const run = async () => { if (live === me) { open(me); await me.closed; } };
  if (!navigator.locks) { run(); return; }
  navigator.locks.request('tipa-link', { steal: take }, run).catch(() => {
    if (live !== me) return;
    leave();
    start(false);
    set({ state: 'other' });
  });
}

function leave() {
  const me = live;
  live = null;
  if (!me) return;
  clearTimeout(me.quiet);
  for (const c of me.calls.values()) c.fail(new Error('left'));
  Promise.resolve(me.room?.leave()).catch(() => {}).finally(me.free);
  awake(false);
  set({ state: 'off', get: null, give: null, left: 0 });
}

function open(me) {
  const room = me.room = join(S.link.secret);
  const act = me.act = Object.fromEntries(['meta', 'want', 'none', 'file'].map((n) => [n, room.makeAction(n)]));
  let line = Promise.resolve(); // сообщения о составе медиатеки разбираем строго по очереди
  act.meta.onMessage((m, { peerId }) => { line = line.then(() => learn(me, peerId, m)).catch(() => {}); });
  act.want.onMessage((m, { peerId }) => give(me, peerId, m));
  act.none.onMessage((m) => me.calls.get(`${m.what}:${m.id}`)?.done(null));
  act.file.onReceiveProgress((p, { metadata: m }) => me.calls.get(`${m.what}:${m.id}`)?.alive());
  act.file.onMessage((bytes, { metadata: m }) => me.calls.get(`${m.what}:${m.id}`)?.done(new Blob([bytes], { type: m.type })));
  room.onPeerJoin(({ peerId }) => {
    me.peers.set(peerId, { sent: new Map(), tracks: new Map(), same: new Map() });
    set({ state: 'on', error: '' });
    tell(me, peerId);
  }, { replay: true });
  room.onPeerLeave(({ peerId }) => {
    me.peers.delete(peerId);
    set({ old: [...me.peers.values()].some((p) => p.old) });
    if (me.wants.size) set({ left: me.wants.size });
    for (const [k, w] of me.wants) if (w.peerId === peerId) me.wants.delete(k);
    for (const c of me.calls.values()) if (c.peerId === peerId) c.fail(new Error('peer left'));
    if (!me.peers.size && live === me) { awake(false); set({ state: 'search', give: null }); }
  });
  room.onError((e) => { if (live === me && !me.peers.size && e.code === 'peer-connect-failed') set({ error: BLOCKED }); });
}

// Рассказываем второму устройству о своей медиатеке: сначала всё, потом только изменения.
async function tell(me, peerId) {
  const peer = me.peers.get(peerId);
  if (!peer) return;
  const fresh = (kind, list) => list.filter((x) => {
    const k = `${kind}:${x.id}`, v = JSON.stringify(x);
    if (peer.sent.get(k) === v) return false;
    peer.sent.set(k, v);
    return true;
  });
  const { follow, muted, at = 0 } = S.news;
  const m = { name: DEVICE, tracks: fresh('t', library()), albums: fresh('a', S.albums), lists: fresh('p', S.playlists), online: fresh('o', S.onlineTracks), news: fresh('n', [{ id: 0, follow, muted, at }])[0] || null };
  // Дневник, воспоминания и награды: src/you.js
  const you = youParts(), own = { journal: fresh('j', you.journal), memos: fresh('m', you.memos), me: fresh('w', you.me) };
  if (own.journal.length || own.memos.length || own.me.length) m.you = own;
  if (m.tracks.length || m.albums.length || m.lists.length || m.online.length || m.news || m.you || !peer.hello) {
    peer.hello = true;
    await me.act.meta.send(m, { target: peerId }).catch(() => { peer.sent.clear(); });
  }
}

function checkList(x) {
  if (typeof x?.id !== 'string' || !Array.isArray(x.tracks) || x.tracks.length > PLAYLIST_LIMIT) return null;
  const tracks = x.tracks.map((t) => { const c = cleanTrack(t); return c && { ...c, key: String(t.key) }; }).filter(Boolean);
  return { id: x.id, title: String(x.title || '').slice(0, 320), platform: String(x.platform || 'file'), tracks, updated: Number(x.updated) || 0, added: Number(x.added) || 0 };
}

async function learn(me, peerId, m) {
  const peer = me.peers.get(peerId);
  if (!peer || live !== me) return;
  if (m.name && S.link && S.link.name !== m.name) { S.link = { ...S.link, name: String(m.name).slice(0, 30) }; db.put('kv', 'link', S.link).catch(() => {}); }
  for (const t of m.tracks) peer.tracks.set(t.id, t);
  peer.same = twins(S.tracks, peer.tracks.values());
  const gone = new Set(S.gone);
  for (const t of missing(S.tracks, m.tracks, gone, peer.same)) me.wants.set(`t:${t.id}`, { peerId, kind: 't', t });
  for (const t of m.tracks) {
    const mine = S.tracks.get(peer.same.get(t.id) || t.id);
    if (!mine) continue;
    const patch = mergeTrack(mine, t);
    if (patch) updateTrack(mine.id, patch);
    if ((t.coverAt || 0) > (mine.coverAt || 0)) me.wants.set(`c:${t.id}`, { peerId, kind: 'c', t, mine: mine.id });
  }
  for (const a of m.albums) {
    if (gone.has(a.id)) continue;
    const mine = S.albums.find((x) => x.id === a.id), next = mergeAlbum(mine, a, peer.same);
    if (!next) continue;
    saveAlbum(next, true);
    if (a.cover && a.cover !== next.cover) me.wants.set(`a:${a.id}`, { peerId, kind: 'a', a });
  }
  const lists = mergeLists(S.playlists, (m.lists || []).map(checkList).filter(Boolean), gone);
  if (lists) {
    const had = new Set(S.playlists.map((x) => x.id)), songs = lists.filter((x) => !had.has(x.id)).reduce((n, x) => n + x.tracks.length, 0);
    if (songs) toast(`Пришёл список: ${plural(songs, 'песня', 'песни', 'песен')}`);
  }
  // Прежняя версия на втором устройстве не умеет передавать списки, и об этом надо сказать.
  peer.old = !('lists' in m);
  set({ old: [...me.peers.values()].some((p) => p.old) });
  if (lists) { S.playlists = lists; db.put('kv', 'playlists', lists).catch(() => toast('Не хватило места для плейлиста')); changed(); }
  const online = mergeLists(S.onlineTracks, (m.online || []).filter(validTrack), gone);
  if (online) { S.onlineTracks = online; db.put('kv', 'onlineTracks', online).catch(() => {}); changed(); }
  const news = mergeNews(S.news, m.news);
  if (news) { S.news = news; db.put('kv', 'news', news).catch(() => {}); }
  if (m.you) for (const x of await learnYou(m.you, gone)) me.wants.set(`m:${x.id}`, { peerId, kind: 'm', m: x });
  emit();
  pull(me);
}

function ask(me, peerId, what, id, count) {
  const key = `${what}:${id}`;
  return new Promise((resolve, reject) => {
    let timer;
    const end = (f) => (v) => { clearTimeout(timer); me.calls.delete(key); f(v); };
    const call = { peerId, done: end(resolve), fail: end(reject) };
    call.alive = () => { clearTimeout(timer); timer = setTimeout(() => call.fail(new Error('stall')), STALL_MS); };
    me.calls.set(key, call);
    call.alive();
    me.act.want.send({ what, id, ...count }, { target: peerId }).catch(call.fail);
  });
}

async function pull(me) {
  if (me.pulling) return;
  me.pulling = true;
  let got = 0, full = false;
  const tries = new Map(), skipped = [];
  awake(me.wants.size > 0);
  while (live === me && me.wants.size) {
    const [key, w] = me.wants.entries().next().value;
    const count = { done: got, total: got + me.wants.size };
    set({ get: { ...count, name: w.t?.title || w.a?.name || '' } });
    try {
      if (w.kind === 't') {
        const file = await ask(me, w.peerId, 'files', w.t.id, count);
        const cover = w.t.cover && file ? await ask(me, w.peerId, 'covers', w.t.id, count) : null;
        if (file && !S.tracks.has(w.t.id)) {
          const track = { ...w.t, cover: !!cover };
          await db.addTrack(track, file, cover);
          S.tracks = new Map([...S.tracks, [track.id, track]].sort((a, b) => b[1].added - a[1].added));
          got++;
        }
      } else {
        const id = w.kind === 'm' ? photoId(w.m.id) : w.kind === 'c' ? w.t.id : w.a.id, own = w.kind === 'c' ? w.mine : id;
        const cover = await ask(me, w.peerId, 'covers', id, count);
        if (cover) {
          await db.put('covers', own, cover);
          dropCover(own);
          if (w.kind === 'm') emit();
          else if (w.kind === 'a') { const a = S.albums.find((x) => x.id === own); if (a) saveAlbum({ ...a, cover: w.a.cover }, true); }
          else { await updateTrack(own, { cover: false }); updateTrack(own, { cover: true, color: w.t.color, coverAt: w.t.coverAt }); }
        }
      }
      if (me.wants.get(key) === w) me.wants.delete(key);
    } catch (e) {
      if (e?.name === 'QuotaExceededError') { full = true; me.wants.clear(); break; }
      if (!me.peers.has(w.peerId)) { if (me.wants.get(key) === w) me.wants.delete(key); continue; }
      // Сорвался один трек: ставим его в конец, после третьей неудачи пропускаем до следующего раза.
      const n = (tries.get(key) || 0) + 1;
      tries.set(key, n);
      me.wants.delete(key);
      if (n < 3) me.wants.set(key, w); else skipped.push(key);
    }
  }
  me.pulling = false;
  if (live !== me) return;
  awake(false);
  learnMoods();
  set({ get: null, ...(me.peers.size ? { left: 0 } : {}) });
  if (full) toast('Место кончилось, перенеслось не всё');
  else if (skipped.length) toast('Часть треков не перенеслась. Открой приложение на обоих ещё раз');
  else if (got && me.peers.size) toast(`Готово, новых: ${plural(got, 'трек', 'трека', 'треков')}`);
}

async function give(me, peerId, { what, id, done, total }) {
  if (what !== 'files' && what !== 'covers') return;
  set({ give: { done, total } });
  awake(true);
  clearTimeout(me.quiet);
  try {
    const blob = await db.get(what, id);
    if (blob?.size) await me.act.file.send(blob, { target: peerId, metadata: { what, id, type: blob.type } });
    else await me.act.none.send({ what, id }, { target: peerId });
  } catch { /* второе устройство попросит ещё раз */ }
  me.quiet = setTimeout(() => { if (live === me) { set({ give: null }); if (!me.pulling) awake(false); } }, 4000);
}

/* ---------- Когда быть на связи ---------- */

// Пока идёт перенос, экран не гаснет: иначе iPhone остановит приложение.
let lock = null, wanted = false;
async function awake(on) {
  wanted = on;
  if (!on) { lock?.release().catch(() => {}); lock = null; return; }
  if (lock || document.hidden) return;
  try {
    lock = await navigator.wakeLock?.request('screen');
    lock?.addEventListener('release', () => { lock = null; });
    if (!wanted) { lock?.release().catch(() => {}); lock = null; }
  } catch { lock = null; }
}

let timer;
onChange(() => {
  // Привязали или отвязали в другой вкладке.
  if (live && live.secret !== S.link?.secret) leave();
  if (!live && S.link) start(false);
  if (!live) return;
  clearTimeout(timer);
  timer = setTimeout(() => { const me = live; if (me) for (const id of me.peers.keys()) tell(me, id); }, 1500);
});
addEventListener('online', () => start());
addEventListener('offline', leave);
document.addEventListener('visibilitychange', () => {
  // Свёрнутый iPhone рвёт соединения сам. Выходим заранее, чтобы при возврате найтись сразу.
  if (IOS && document.hidden) leave();
  if (!document.hidden) { start(); if (wanted) awake(true); }
});
