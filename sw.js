/* Vasavi Magazine offline cache — versioned shell for the rebuilt reader. */
const CACHE_VERSION = 'vasavi-magazine-reader-v6';
const APP_CACHE = `${CACHE_VERSION}-app`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const APP_FILES = [
  './',
  './index.html',
  './styles.css?v=6',
  './config.js?v=3',
  './app.js?v=7',
  './cover.png',
  './magzine.pdf.pdf'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    await cache.addAll(APP_FILES.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith('vasavi-magazine-') && name !== APP_CACHE && name !== RUNTIME_CACHE)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

  const scopeUrl = new URL(self.registration.scope);
  if (url.origin === self.location.origin && url.pathname.startsWith(scopeUrl.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(APP_CACHE);
      // The reader downloads the whole PDF once; this branch also makes a
      // cached full-file response available if the browser later asks by range.
      const cacheKey = request.headers.has('range') ? new Request(url.href) : request;
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && !request.headers.has('range')) await cache.put(request, response.clone());
        return response;
      } catch (_) {
        return new Response('This magazine file has not been cached yet. Reconnect and open the magazine once.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // On the second online visit the PDF.js script and worker are captured here,
  // making the reader available when the laptop has no network connection.
  if (request.destination === 'script' || request.destination === 'style' ||
      request.destination === 'font' || request.destination === 'worker') {
    event.respondWith((async () => {
      const cache = await caches.open(RUNTIME_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') {
          try { await cache.put(request, response.clone()); } catch (_) { /* Cache quota/network policy. */ }
        }
        return response;
      } catch (_) {
        const fallback = await cache.match(request);
        if (fallback) return fallback;
        return new Response('This reader library has not been cached yet. Reconnect and refresh once.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
  }
});
