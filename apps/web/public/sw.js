// Версията се подменя при build от vite.config.ts (хеш на asset-ите).
const CACHE = '__SW_CACHE_VERSION__';
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/bg-outline.geojson',
  '/bg-oblasti.geojson'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const API_CACHE_MAX = 96;

function apiCacheKey(url) {
  // За сериите ключът е без from/to — офлайн се показва последно кешираното за метриката.
  if (/^\/api\/nodes\/[^/]+\/series$/.test(url.pathname)) {
    const metric = url.searchParams.get('metric') || 't';
    const res = url.searchParams.get('res') || 'raw';
    return new Request(`${url.origin}${url.pathname}?metric=${metric}&res=${res}`);
  }
  return new Request(url.href);
}

async function apiNetworkFirst(req, url) {
  const key = apiCacheKey(url);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(key, res.clone());
      const keys = (await cache.keys()).filter((k) =>
        new URL(k.url).pathname.startsWith('/api/')
      );
      for (let i = 0; i < keys.length - API_CACHE_MAX; i++) await cache.delete(keys[i]);
    }
    return res;
  } catch {
    // Офлайн: последният успешен отговор от кеша (ако има).
    const cache = await caches.open(CACHE);
    const hit = await cache.match(key);
    if (hit) return hit;
    return new Response(JSON.stringify({ error: 'offline' }), {
      status: 503,
      headers: { 'content-type': 'application/json' }
    });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // API-то: network-first с fallback към последния кеширан отговор (офлайн режим).
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(apiNetworkFirst(req, url));
    return;
  }

  // Навигация: network-first, при офлайн - кешираният index.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Хеширани asset-и: cache-first.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  // Статични geojson/икони/manifest: stale-while-revalidate.
  if (url.pathname.endsWith('.geojson') || url.pathname.endsWith('.png') || url.pathname.endsWith('.webmanifest')) {
    event.respondWith(
      caches.match(req).then((hit) => {
        const network = fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => hit);
        return hit || network;
      })
    );
    return;
  }

  // Останалите статични файлове: cache с fallback към мрежата.
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});

// Web Push известия (scripts/check-push.mjs): payload { title, body, tag, url }.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'MeterAC Platform';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: data.tag,
      data: { url: data.url || '/' }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = new URL(data.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      for (const client of list) {
        if (client.url.startsWith(self.location.origin)) {
          try {
            await client.navigate(targetUrl);
            return client.focus();
          } catch {
            /* навигацията може да е забранена — отваряме нов прозорец */
            return self.clients.openWindow(targetUrl);
          }
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
