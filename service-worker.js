/* Рацион — service worker (офлайн-режим) */
const VERSION = 'v1.0.0';
const CACHE = 'racion-' + VERSION;

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/favicon-32.png',
];

const scopeUrl = (path) => new URL(path, self.registration.scope).href;
const INDEX_URL = scopeUrl('index.html');

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map(async (path) => {
      const url = scopeUrl(path);
      try {
        const resp = await fetch(new Request(url, { cache: 'reload' }));
        if (resp && resp.ok) await cache.put(url, resp);
      } catch (e) {
        /* при установке без сети просто пропускаем файл — попадёт в кеш при первом запросе */
      }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('racion-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Навигация: сначала кеш (мгновенно и офлайн), параллельно обновляем копию из сети.
  if (req.mode === 'navigate') {
    const cachePromise = caches.open(CACHE);
    const networkPromise = fetch(req).then(async (resp) => {
      if (resp && resp.ok && resp.type === 'basic') {
        try {
          const cache = await cachePromise;
          await cache.put(INDEX_URL, resp.clone());
        } catch (e) {}
      }
      return resp;
    });
    event.waitUntil(networkPromise.catch(() => null));
    event.respondWith((async () => {
      let cached = null;
      try {
        const cache = await cachePromise;
        cached = (await cache.match(INDEX_URL)) || (await cache.match(scopeUrl('./')));
      } catch (e) {}
      if (cached) return cached;
      try {
        const fresh = await networkPromise;
        if (fresh && fresh.ok) return fresh;
      } catch (e) {}
      return new Response('Офлайн. Откройте приложение при подключении к интернету.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    })());
    return;
  }

  // Остальные файлы: cache-first с фолбэком в сеть.
  event.respondWith((async () => {
    let cache = null;
    try { cache = await caches.open(CACHE); } catch (e) {}
    if (cache) {
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
    }
    try {
      const resp = await fetch(req);
      if (cache && resp && resp.ok && resp.type === 'basic') {
        const copy = resp.clone();
        cache.put(req, copy).catch(() => {});
      }
      return resp;
    } catch (e) {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
