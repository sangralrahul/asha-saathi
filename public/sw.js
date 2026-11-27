// Keeps the app shell on the phone so it opens with no signal.
// Network first (so a new version shows up immediately), cache as the fallback.
// API calls are never cached: the app's own queue handles offline saving.
const CACHE = 'asha-saathi-v1';
const SHELL = [
  '/', '/index.html', '/css/app.css', '/css/fonts.css', '/manifest.webmanifest', '/icons/icon.svg',
  '/js/app.js', '/js/voice.js', '/js/offline.js',
  '/js/core/text.js', '/js/core/numbers.js', '/js/core/parse.js', '/js/core/rules.js', '/js/core/speak.js', '/js/core/vaccines.js',
  '/fonts/mukta-devanagari-400-normal.woff2', '/fonts/mukta-devanagari-600-normal.woff2', '/fonts/mukta-devanagari-800-normal.woff2',
  '/fonts/mukta-latin-400-normal.woff2', '/fonts/mukta-latin-600-normal.woff2', '/fonts/mukta-latin-800-normal.woff2',
  '/fonts/kalam-devanagari-400-normal.woff2', '/fonts/kalam-latin-400-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('/'))),
  );
});
