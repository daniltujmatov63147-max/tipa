/*
 * Продолжение с другого устройства. Пока музыка играет, устройство оставляет на открытых узлах зашифрованную записку:
 * что играет, на какой секунде и что дальше. Узлы её хранят, поэтому второе устройство прочтёт её, даже если первое
 * уже закрыто. Ключ есть только у связанных устройств.
 */
import { S, emit, subscribe, onChange, toast, current } from './store.js';
import * as player from './player.js';
import { adoptOnline, web } from './web-player.js';
import { STORED, connect, event, keysOf, seal, unseal } from './nostr.js';
import { DEVICE } from './link.js';
import { packOnline, packQueue, unpack, whereIs } from './handoff-state.js';

// Эти узлы проверены 30.12.2026: хранят записку и заменяют старую новой.
const NODES = ['nos.lol', 'relay.primal.net', 'relay.nostr.net', 'nostr.mom', 'nostr.hifish.org'].map((h) => `wss://${h}`), BEAT = 15000, DAY = 86400e3;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const enc = new TextEncoder(), dec = new TextDecoder();

const kept = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch { /* приватное окно */ } return v || ''; };
const id = kept('device') || kept('device', Math.random().toString(36).slice(2, 12));

let me = null; // { secret, keys, socks, others: Map, last }
let run = null; // что я сам играю: { since, sig, pos, at, on }
let taken = null; // откуда только что забрал музыку

/* ---------- Что играет здесь ---------- */

function where() {
  const p = web();
  if (p) return { on: p.playing, pos: p.audio?.currentTime || p.youtube?.position || 0, dur: p.duration || p.track.duration || 0, t: p.requested, key: p.session.order[p.session.index] + p.requested.id };
  const t = current();
  // На iPhone файл идёт по кругу, поэтому место берём у плеера, а не у звука.
  return t ? { on: S.playing, pos: S.position, dur: S.duration, t, key: S.queue[S.qi].key } : null;
}
function describe() {
  const w = where(), p = web();
  if (!w) return null;
  const base = { id, name: DEVICE, at: Date.now(), since: run.since, on: w.on ? 1 : 0, pos: Math.round(w.pos * 10) / 10, dur: Math.round(w.dur || 0), title: w.t.title, artist: w.t.artist || '',
    sh: S.shuffle ? 1 : 0, rep: S.repeat, dj: S.dj ? 1 : 0, dm: S.djMood, md: S.mood, ...(taken && { took: taken.id, tk: taken.at }), ...(run.gave && { gave: run.gave }) };
  if (!p) return { ...base, ...packQueue(S.queue, S.qi, S.tracks, S.ctx) };
  const s = p.session;
  if (s.guest) return { ...base, ...packQueue([...S.queue.slice(0, S.qi + 1), { online: p.requested }, ...S.queue.slice(S.qi + 1)], S.qi + 1, S.tracks, S.ctx) };
  return { ...base, sh: s.shuffle ? 1 : 0, rep: s.repeat, dj: 0, ...packOnline(s.order.map((i) => s.list[i]), s.index, s.title) };
}

/* ---------- Записка ---------- */

async function write(m, box = me) {
  const at = Math.max(Math.floor(m.at / 1000), box.last + 1);
  const e = await event(box.keys.sign, box.keys.pub, STORED, [['d', `now-${id}`], ['expiration', String(at + 7 * 86400)]], await seal(box.keys.key, enc.encode(JSON.stringify(m))), at);
  return { e, at };
}
function post({ e, at }, box = me) { box.last = Math.max(box.last, at); box.final = null; box.note = e; for (const s of box.socks) s.send('EVENT', e); }
let sendTimer;
async function publish() {
  clearTimeout(sendTimer);
  const box = me;
  if (!box?.keys || !run || S.jam) return;
  const m = describe();
  if (!m) return;
  run.sent = Date.now();
  const x = await write(m, box).catch(() => null);
  if (x && me === box && !leaving) post(x, box);
}
const soon = (ms = 500) => { clearTimeout(sendTimer); sendTimer = setTimeout(publish, ms); };

// Закрывая вкладку, шифровать уже некогда: записка «остановилось здесь» всегда лежит готовой.
async function prepare() {
  const box = me, m = box?.keys && run && where()?.on && !S.jam ? describe() : null;
  if (!m) return;
  m.on = 0;
  const x = await write(m, box).catch(() => null);
  if (x && me === box) box.final = x;
}
let leaving = false;
addEventListener('pagehide', () => { const p = me; leaving = true; if (p?.final && where()?.on) post(p.final, p); });
addEventListener('pageshow', (e) => { leaving = false; if (e.persisted) soon(100); });

let known = '';
function look() {
  open();
  const w = where(), on = !!w?.on;
  if (on && !run) run = { since: Date.now(), on: false };
  if (!run || !w) { card(); return; }
  if (on && !run.on) { if (!run.pausedAt || Date.now() - run.pausedAt > 10 * 60e3) run.since = Date.now(); run.gave = ''; }
  if (!on && run.on) run.pausedAt = Date.now();
  const sig = `${w.key}|${on}|${S.queue.length}|${S.shuffle}|${web()?.session.order.length || 0}`;
  const jump = run.at && Math.abs(w.pos - run.pos - (run.on ? (Date.now() - run.at) / 1000 : 0)) > 3;
  if (sig !== known || jump) soon();
  known = sig;
  Object.assign(run, { on, pos: w.pos, at: Date.now() });
  if (on) kept('lastHere', String(Date.now()));
  card();
}
let lookTimer = 0;
subscribe(() => { lookTimer ||= setTimeout(() => { lookTimer = 0; look(); }, 200); });
setInterval(() => {
  if (!me) return;
  if (where()?.on && run) {
    kept('lastHere', String(Date.now()));
    run.pos = where().pos; run.at = Date.now();
    if (Date.now() - (run.sent || 0) > BEAT) publish();
    else if (!IOS || !document.hidden) prepare();
  }
  card();
}, 2000);

/* ---------- Связь ---------- */

const needed = () => !!S.link?.secret && navigator.onLine && (!document.hidden || !!where()?.on);
async function open() {
  if (me && me.secret !== S.link?.secret) close();
  if (me || !needed()) return;
  const box = me = { secret: S.link.secret, socks: [], others: new Map(), last: 0, final: null };
  const raw = Uint8Array.from(box.secret.match(/../g), (x) => parseInt(x, 16));
  const keys = await keysOf(raw);
  if (me !== box) return;
  box.keys = keys;
  box.socks = NODES.map((url) => {
    let caught = false; // узел отдал всё, что хранил, дальше идут свежие записки
    const sock = connect(url, {
      open: () => { caught = false; sock.send('REQ', 'n', { kinds: [STORED], authors: [keys.pub] }); if (box.note) sock.send('EVENT', box.note); },
      message: async ([type, , e]) => {
        if (type === 'EOSE') caught = true;
        if (type !== 'EVENT' || e?.pubkey !== keys.pub || !Number.isFinite(e.created_at)) return;
        const live = caught, seen = Date.now();
        try { hear(box, JSON.parse(dec.decode(await unseal(keys.key, e.content))), e.created_at, live, seen); } catch { /* чужое или битое */ }
      },
    });
    return sock;
  });
}
function close() { me?.socks.forEach((s) => s.close()); me = null; if (S.away) { S.away = null; emit(); } }

function hear(box, m, order, live, seen) {
  if (me !== box || typeof m?.id !== 'string' || !Number.isFinite(m.at)) return;
  if (m.id === id) { box.last = Math.max(box.last, order); return; }
  const had = box.others.get(m.id);
  if (had && had.order >= order) return;
  const skew = live && m.on ? Math.min(had?.skew ?? Infinity, seen - m.at) : had?.skew;
  box.others.set(m.id, { m, order, skew });
  // Второе устройство забрало музыку себе: здесь она замолкает и говорит, где остановилась.
  if (live && m.took === id && m.tk !== box.tk && where()?.on) {
    box.tk = m.tk;
    const at = where().pos;
    stop();
    run.gave = m.id; run.pos = at;
    publish();
    toast(`Музыка играет дальше: ${m.name}`);
  }
  if (taken?.id === m.id && m.gave === id) settle(m, seen);
  card();
}
function stop() { const p = web(); if (p) p.toggle(); else player.toggle(); }

// Часы на устройствах могут расходиться. Второе ответило, где остановилось на самом деле: поправляем место.
function settle(m, seen) {
  const t = taken, w = where();
  if (!t || t.done || seen - t.at > 8000 || !w || w.key !== t.key || m.title !== t.title) return;
  t.done = true;
  const lag = Math.min(2, (seen - t.at) / 2000), off = t.pos - (m.pos - lag);
  if (Math.abs(off) > 1.5) { const to = Math.max(0, w.pos - off); if (web()) web().seek(to); else player.seek(to); }
}

/* ---------- Карточка «Продолжить здесь» ---------- */

function best() {
  if (!me || S.jam || S.peek || where()?.on) return null;
  const here = Number(kept('lastHere')) || 0, no = kept('awayNo');
  let top = null;
  for (const x of me.others.values()) if (!top || x.m.at > top.m.at) top = x;
  if (!top || Date.now() - top.m.at > DAY || top.m.at + (top.skew || 0) < here || no === `${top.m.id}:${top.m.since}`) return null;
  return unpack(top.m, S.tracks) ? top : null;
}
let shown = '';
function card() {
  const x = best(), at = x && whereIs(x.m, Date.now(), x.skew), key = x ? `${x.order}|${at.on}|${S.tracks.size}` : '';
  if (key === shown) return;
  shown = key;
  S.away = x && { name: x.m.name === 'iPhone' ? 'iPhone' : x.m.name === 'Телефон' ? 'телефоне' : 'компьютере', title: String(x.m.title), on: at.on };
  emit();
}
export function hideAway() { const x = best(); if (x) kept('awayNo', `${x.m.id}:${x.m.since}`); card(); }
// Вызывать прямо из нажатия: заодно браузер разрешает звук.
export function takeAway() {
  const x = best(), got = x && unpack(x.m, S.tracks);
  if (!got) return;
  const { m } = x, { pos: position } = whereIs(m, Date.now(), x.skew), repeat = ['off', 'all', 'one'].includes(m.rep) ? m.rep : 'off';
  if (got.online) adoptOnline({ ...got, shuffle: !!m.sh, repeat, position });
  else player.adopt({ ...got, position, repeat, shuffle: !!m.sh, dj: !!m.dj, djMood: String(m.dm || ''), mood: String(m.md || '') });
  run = { since: Date.now(), on: false };
  taken = { id: m.id, at: Date.now(), pos: position, title: m.title, key: where()?.key };
  const mine = taken;
  setTimeout(() => { if (taken === mine) taken = null; }, 12000);
  soon(0);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (run?.on) publish(); setTimeout(() => { if (me && !needed()) close(); }, 4000); return; }
  if (me) me.socks.forEach((s) => s.again());
  open();
});
addEventListener('online', () => { me?.socks.forEach((s) => s.again()); open(); });
onChange(() => { open(); card(); });
export const startHandoff = () => open();
