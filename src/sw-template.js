/* Echo Isles service worker. Generated at build time from src/sw-template.js (see vite.config.ts). */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `echo-isles-${VERSION}`;

self.addEventListener('install', (event) => {
  // Precache the whole build, so the second visit is instant and the game works offline.
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new URL(f, self.registration.scope).href)))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // Every deploy has a new cache name; drop the old ones so stale files never linger.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('echo-isles-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Only our own GETs; the gallery's GitHub API calls and everything else go straight out.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // Pages: network first (new deploys show up at once), cache when offline.
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(new URL('./', self.registration.scope).href, copy));
          return res;
        })
        .catch(() => caches.match(new URL('./', self.registration.scope).href, { ignoreVary: true }).then((r) => r || Response.error())),
    );
    return;
  }
  // Hashed assets never change: cache first.
  // ignoreVary: dev/preview servers send Vary: Origin, and module scripts carry an Origin header
  // the precache requests did not, which would make every lookup miss.
  event.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req)));
});
