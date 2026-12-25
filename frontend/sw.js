const CACHE = 'kisansaathi-v2';
const SHELL = ['/', '/index.html', '/styles.css', '/app.js', '/views.js', '/store.js', '/i18n.js', '/knowledge.json', '/manifest.webmanifest', '/offline-model.js', '/icon-192.png', '/icon-512.png'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(url => new Request(url, {cache: 'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const current = await caches.open(CACHE);
  const oldShellCaches = (await caches.keys()).filter(key => key !== CACHE && /^kisansaathi-v\d+$/.test(key));
  for (const key of oldShellCaches) {
    const old = await caches.open(key);
    // Retain separately cached offline model assets without copying stale application files.
    for (const request of await old.keys()) {
      if (SHELL.includes(new URL(request.url).pathname) || await current.match(request)) continue;
      const response = await old.match(request);
      if (response) await current.put(request, response);
    }
    await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(event.request, copy)); }
    return response;
  }).catch(() => event.request.mode === 'navigate' ? caches.match('/') : Response.error())));
});
