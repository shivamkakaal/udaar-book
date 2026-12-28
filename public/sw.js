const CACHE_NAME = 'udhaarbook-v14';
const APP_SHELL = ['/', '/manifest.json', '/logo.jpg', '/glodu.jpg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => {})))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Immutable Next.js hashed assets: Cache-First for 0ms repeat loads
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // HTML navigations: race network with 350ms cached shell so mobile PWA opens fast, while updating cache in background
  if (event.request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cached = (await caches.match(event.request)) || (await caches.match('/'));
        const networkPromise = fetch(event.request)
          .then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return res;
          })
          .catch(() => null);

        if (!cached) {
          const netRes = await networkPromise;
          return netRes || Response.error();
        }

        const fastRace = await Promise.race([
          networkPromise.then((res) => res || cached),
          new Promise((resolve) => setTimeout(() => resolve(cached), 350)),
        ]);
        return fastRace;
      })()
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return res;
        })
        .catch(() => cached || Response.error());
      return cached || fetchPromise;
    })
  );
});
