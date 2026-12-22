/* ======================================================
   Publication Scout – Service Worker (Offline Support)
   - Network-first for conferences.json & data/curated.json
   - Stale-while-revalidate for same-origin static assets
   - Skips non-GET and cross-origin requests
   ====================================================== */

const CACHE_NAME = 'publication-scout-v4';

const STATIC_ASSETS = [
    './',
    './index.html',
    './styles.css?v=4',
    './db.js',
    './logo.svg',
    './favicon.svg?v=4',
    './manifest.webmanifest',
    './js/theme-init.js',
    './js/main.js',
    './js/state.js',
    './js/filters.js',
    './js/utils.js',
    './js/calendar.js',
    './js/render.js',
    './js/dropdown.js'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => Promise.allSettled(STATIC_ASSETS.map(url => cache.add(url))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    let url;
    try {
        url = new URL(req.url);
    } catch (_) {
        return;
    }

    // Only handle same-origin HTTP(S) requests
    if (url.origin !== self.location.origin) return;

    // Network-first for live conference JSON data
    if (url.pathname.endsWith('/conferences.json') || url.pathname.endsWith('/curated.json')) {
        event.respondWith(
            fetch(req)
                .then(resp => {
                    if (resp && resp.ok) {
                        const clone = resp.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
                    }
                    return resp;
                })
                .catch(() => caches.match(req))
        );
        return;
    }

    // Stale-while-revalidate for static assets & navigation
    event.respondWith(
        caches.match(req, { ignoreSearch: true }).then(cached => {
            const networkFetch = fetch(req)
                .then(resp => {
                    if (resp && resp.ok) {
                        const clone = resp.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(req, clone));
                    }
                    return resp;
                })
                .catch(() => cached);

            return cached || networkFetch;
        })
    );
});
