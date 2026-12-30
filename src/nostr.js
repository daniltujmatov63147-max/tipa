/*
 * Почта без своего сервера: открытые узлы Nostr. Им виден только зашифрованный текст, ключ живёт в ссылке после «#»,
 * а эту часть адреса браузер никуда не отправляет. Послания узлы хранят, сообщения комнаты только передают.
 */
import { schnorr } from '@noble/secp256k1';

export const RELAYS = ['nos.lol', 'relay.damus.io', 'relay.primal.net', 'relay.nostr.net', 'relay.snort.social', 'bucket.coracle.social', 'nostr.mom', 'nostr.sathoarder.com', 'relay.ditto.pub', 'nostr.hifish.org'].map((h) => `wss://${h}`);
const LIVE = 6; // столько узлов держит комната
export const STORED = 30078;
const PASSING = 21777; // вид записи: хранить или только передать
export const PART = 36000; // узлы не берут записи больше 64 КБ

const enc = new TextEncoder(), dec = new TextDecoder();
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const random = (n) => crypto.getRandomValues(new Uint8Array(n));
export const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const derive = (secret, what) => sha(new Uint8Array([...enc.encode(`hollow ${what} `), ...secret]));

// Из одного короткого секрета в ссылке выводится всё: ключ шифра, подпись и метка, по которой узлы находят записи.
export async function keysOf(secret) {
  const key = await crypto.subtle.importKey('raw', await derive(secret, 'key'), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const sign = await derive(secret, 'sign');
  return { key, sign, pub: hex(schnorr.getPublicKey(sign)), tag: hex(await derive(secret, 'tag')).slice(0, 32) };
}
export async function seal(key, bytes) {
  const iv = random(12), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const out = new Uint8Array(12 + body.length);
  out.set(iv); out.set(body, 12);
  return toB64(out);
}
export async function unseal(key, text) {
  const all = fromB64(text);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12)));
}
export async function event(sign, pub, kind, tags, content, at = Math.floor(Date.now() / 1000)) {
  const e = { kind, tags, content, pubkey: pub, created_at: at };
  const id = await sha(enc.encode(JSON.stringify([0, pub, e.created_at, kind, tags, content])));
  return { ...e, id: hex(id), sig: hex(await schnorr.signAsync(id, sign)) };
}

// Один узел. Сам переподключается, пока не закрыли.
export function connect(url, { open, message, retry = true }) {
  let ws, dead = false, wait = 1500, timer;
  const start = () => {
    if (dead) return;
    try { ws = new WebSocket(url); } catch { return; }
    ws.onopen = () => { wait = 1500; open?.(); };
    ws.onmessage = (m) => { let d; try { d = JSON.parse(m.data); } catch { return; } if (Array.isArray(d)) message(d); };
    ws.onclose = () => { if (dead) return; if (retry) { timer = setTimeout(start, wait); wait = Math.min(wait * 2, 30000); } };
  };
  start();
  return {
    get up() { return ws?.readyState === 1; },
    send: (...m) => { if (ws?.readyState !== 1) return false; ws.send(JSON.stringify(m)); return true; },
    // Свёрнутый телефон рвёт связь молча: при возврате не ждём, а открываем заново.
    again: () => { if (dead || ws?.readyState === 1 || ws?.readyState === 0) return; clearTimeout(timer); wait = 1500; start(); },
    close: () => { dead = true; clearTimeout(timer); try { ws?.close(); } catch { /* уже закрыт */ } },
  };
}

/* ---------- Хранение ---------- */

// Каждую часть должны принять хотя бы два узла, иначе послание может не дойти.
export async function store(secret, bytes, onStep, relays = RELAYS) {
  const { key, sign, pub } = await keysOf(secret), total = Math.max(1, Math.ceil(bytes.length / PART)), events = [];
  for (let i = 0; i < total; i++) {
    const body = bytes.subarray(i * PART, (i + 1) * PART), part = new Uint8Array(body.length + 1);
    part[0] = total; part.set(body, 1);
    events.push(await event(sign, pub, STORED, [['d', String(i)]], await seal(key, part)));
  }
  const took = events.map(() => new Set()), need = Math.min(2, relays.length);
  const good = () => took.every((s) => s.size >= need);
  await new Promise((resolve, reject) => {
    let last = 0;
    const socks = [], end = (f, v) => { clearTimeout(hard); clearTimeout(last); socks.forEach((s) => s.close()); f(v); };
    const hard = setTimeout(() => (good() ? end(resolve) : end(reject, new Error('store'))), 45000);
    for (const url of relays) {
      let n = 0;
      const next = () => { if (n < events.length) sock.send('EVENT', events[n]); };
      const sock = connect(url, {
        retry: false, open: next,
        message: ([type, id, ok, why]) => {
          if (type !== 'OK' || id !== events[n]?.id) return;
          if (!ok && !/^duplicate/.test(why || '')) return;
          took[n++].add(url);
          onStep?.(took.filter((s) => s.size >= need).length / events.length);
          next();
          // Двух узлов хватает, но ждём и остальные: чем больше копий, тем дольше послание живёт.
          if (good()) { last ||= setTimeout(() => end(resolve), 5000); if (took.every((s) => s.size === relays.length)) end(resolve); }
        },
      });
      socks.push(sock);
    }
  });
}

export async function fetchStored(secret, relays = RELAYS) {
  const { key, pub } = await keysOf(secret), parts = new Map();
  let total = 0;
  return new Promise((resolve, reject) => {
    let over = false;
    const socks = [], end = (f, v) => { if (over) return; over = true; clearTimeout(hard); socks.forEach((s) => s.close()); f(v); };
    const hard = setTimeout(() => end(reject, new Error('fetch')), 25000);
    let empty = 0;
    for (const url of relays) {
      const sock = connect(url, {
        retry: false, open: () => sock.send('REQ', 'l', { kinds: [STORED], authors: [pub] }),
        message: async ([type, , e]) => {
          if (type === 'EOSE' && ++empty === relays.length && !parts.size) setTimeout(() => !parts.size && end(reject, new Error('gone')), 1500);
          if (type !== 'EVENT' || e?.pubkey !== pub) return;
          const i = Number(e.tags?.find((t) => t[0] === 'd')?.[1]);
          if (!(i >= 0 && i < 32) || parts.has(i)) return;
          try {
            const part = await unseal(key, e.content);
            total = part[0];
            parts.set(i, part.subarray(1));
          } catch { return; }
          if (parts.size < total) return;
          const list = Array.from({ length: total }, (_, k) => parts.get(k));
          if (list.some((x) => !x)) return;
          const out = new Uint8Array(list.reduce((n, x) => n + x.length, 0));
          let at = 0;
          for (const x of list) { out.set(x, at); at += x.length; }
          end(resolve, out);
        },
      });
      socks.push(sock);
    }
  });
}

/* ---------- Комната ---------- */

// Всё, что отправлено сюда, получают остальные с той же ссылкой. Копии с разных узлов отсеиваются.
export async function openChannel(secret, { onMessage, onState }, relays = RELAYS.slice(0, LIVE)) {
  const { key, tag } = await keysOf(secret), own = schnorr.keygen(), pub = hex(own.publicKey), seen = new Set();
  let closed = false;
  const state = () => onState?.(socks.filter((s) => s.up).length);
  const socks = relays.map((url) => {
    const sock = connect(url, {
      open: () => { sock.send('REQ', 'r', { kinds: [PASSING], '#x': [tag], since: Math.floor(Date.now() / 1000) - 5 }); state(); },
      message: async ([type, , e]) => {
        if (type !== 'EVENT' || !e?.id || e.pubkey === pub || seen.has(e.id)) return;
        seen.add(e.id);
        if (seen.size > 3000) for (const x of [...seen].slice(0, 1500)) seen.delete(x);
        const at = Date.now();
        try { const m = JSON.parse(dec.decode(await unseal(key, e.content))); if (!closed) onMessage(m, at); } catch { /* чужое или битое */ }
      },
    });
    return sock;
  });
  return {
    get up() { return socks.some((s) => s.up); },
    again: () => socks.forEach((s) => s.again()),
    send: async (m) => {
      const e = await event(own.secretKey, pub, PASSING, [['x', tag]], await seal(key, enc.encode(JSON.stringify(m))));
      return socks.map((s) => s.send('EVENT', e)).some(Boolean);
    },
    close: () => { closed = true; setTimeout(() => socks.forEach((s) => s.close()), 400); },
  };
}
