// Локальное хранилище: всё лежит в IndexedDB на самом телефоне.
const STORES = ['tracks', 'files', 'covers', 'albums', 'kv'];
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('tipa', 1);
    req.onupgradeneeded = () => STORES.forEach((s) => req.result.createObjectStore(s));
    req.onsuccess = () => {
      // iOS может закрыть базу, пока приложение свёрнуто: откроем заново при следующем обращении.
      req.result.onclose = () => { opening = null; };
      resolve(req.result);
    };
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

async function tx(stores, mode, fn) {
  let db = await open();
  let t;
  try {
    t = db.transaction(stores, mode);
  } catch {
    opening = null;
    db = await open();
    t = db.transaction(stores, mode);
  }
  return new Promise((resolve, reject) => {
    const req = fn(t);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

// Приложение бывает открыто в нескольких вкладках: остальные узнают, что изменилось в хранилище.
let tabs = null;
const SHARED = new Set(['playlists', 'onlineTracks', 'genrePlaylists', 'gone', 'link']);
const tell = (store, key) => { if (store === 'tracks' || store === 'albums' || (store === 'kv' && SHARED.has(key))) tabs?.postMessage(1); };
export function onOtherTab(fn) {
  if (typeof BroadcastChannel !== 'function') return;
  tabs = new BroadcastChannel('tipa-db');
  tabs.onmessage = fn;
}

export const get = (store, key) => tx([store], 'readonly', (t) => t.objectStore(store).get(key));
export const all = (store) => tx([store], 'readonly', (t) => t.objectStore(store).getAll());
export const put = (store, key, value) => tx([store], 'readwrite', (t) => t.objectStore(store).put(value, key)).then((r) => { tell(store, key); return r; });
export const del = (store, key) => tx([store], 'readwrite', (t) => t.objectStore(store).delete(key)).then((r) => { tell(store, key); return r; });

export const addTrack = (track, file, cover) => tx(['tracks', 'files', 'covers'], 'readwrite', (t) => {
  t.objectStore('tracks').put(track, track.id);
  t.objectStore('files').put(file, track.id);
  if (cover) t.objectStore('covers').put(cover, track.id);
}).then(() => tell('tracks'));

export const removeTrack = (id) => tx(['tracks', 'files', 'covers'], 'readwrite', (t) => {
  for (const s of ['tracks', 'files', 'covers']) t.objectStore(s).delete(id);
}).then(() => tell('tracks'));
