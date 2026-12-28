const CACHE_NAME = 'udhaarbook-v10';
const APP_SHELL = ['/', '/manifest.json', '/logo.jpg'];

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

  // For navigations / app pages: always fetch fresh deploy first; only fall back to cache if offline or after 6s timeout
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
        }, 6000);

        fetch(event.request, { cache: 'no-store' })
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
