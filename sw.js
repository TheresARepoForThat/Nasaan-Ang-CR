// Keeps the app and its bathroom list working with bad signal.
// Tries the internet first and falls back to the saved copy.
const CACHE = 'nasaan-ang-cr-v1';
// This address is shared with other apps, so only ever delete our own caches.
const OURS = /^(nasaan-ang|nearest)-cr-/; // the app was called Nearest CR at first
const FILES = [
  './', 'style.css', 'app.js', 'logic.js', 'store.js', 'data/bathrooms.json', 'manifest.webmanifest',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'fonts/overpass-600.woff2', 'fonts/overpass-700.woff2', 'fonts/overpass-900.woff2',
];
const PATIENCE = 4000; // milliseconds to wait for a slow connection

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => OURS.test(name) && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(answer(request));
});

async function answer(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request, { ignoreSearch: true });
  const fresh = fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  });
  if (!saved) return fresh;
  const tooSlow = new Promise((resolve) => setTimeout(resolve, PATIENCE, saved));
  return Promise.race([fresh.catch(() => saved), tooSlow]);
}
