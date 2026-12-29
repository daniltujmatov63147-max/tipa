const VERSION = "76c8c87f90", FILES = ["./","app.css","app.js","ghost-cover.webp","ghost-glow.webp","ghost.webp","hollow-180.png","hollow-192.png","hollow-512.png","hollow-import.zip","manifest.webmanifest","mood-worker.js","unbounded-cyrillic.woff2","unbounded-latin.woff2"];
// Приложение целиком лежит в кэше и открывается без интернета. FILES и VERSION подставляет build.mjs.
const CACHE = `tipa-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tipa-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  }));
});
