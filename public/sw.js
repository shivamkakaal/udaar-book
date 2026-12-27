const CACHE_NAME = 'udhaarbook-v3';
const APP_SHELL = ['/', '/settings', '/defaulters', '/cashbook', '/reports', '/more', '/manifest.json', '/logo.jpg', '/glodu.jpg'];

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

  // For navigations / app pages: fast network with 2.5s timeout fallback to cache so pages never hang
  if (event.request.mode === 'navigate') {
    event.respondWith(
      new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(async () => {
          if (settled) return;
          const cached = (await caches.match(event.request)) || (await caches.match('/'));
          if (cached) {
            settled = true;
            resolve(cached);
          }
        }, 2500);

        fetch(event.request)
          .then((res) => {
            clearTimeout(timer);
            if (res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            if (!settled) {
              settled = true;
              resolve(res);
            }
          })
          .catch(async () => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              const cached = (await caches.match(event.request)) || (await caches.match('/'));
              resolve(cached || Response.error());
            }
          });
      })
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || Response.error();
      })
  );
});
