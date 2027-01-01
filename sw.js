// Service worker: keeps the app, its data snapshot and saved map areas available without signal.
const APP_CACHE = 'ga-trout-app-v16';
const TILE_HOSTS = ['basemap.nationalmap.gov'];
const SHELL = [
  './', 'index.html', 'app.css', 'manifest.webmanifest',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'src/main.js', 'src/streams.js', 'src/gauges.js', 'src/land.js', 'src/pins.js', 'src/offline.js', 'src/stocking.js', 'src/search.js', 'src/routes.js', 'src/notes.js', 'src/filters.js', 'src/weather.js', 'src/today.js', 'src/views.js', 'src/basemaps.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'data/trout-streams.geojson', 'data/land.geojson', 'data/access.geojson', 'data/routes.geojson', 'data/stream-notes.json', 'data/gauges.json', 'data/normals.json', 'data/meta.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Drop old app caches; saved-area caches (ga-trout-area-*) are kept.
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('ga-trout-app-') && n !== APP_CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (TILE_HOSTS.includes(url.hostname)) {
    // Map tiles: a saved area's copy if there is one, otherwise the network.
    event.respondWith(caches.match(request.url).then((hit) => hit ?? fetch(request)));
    return;
  }

  if (url.origin === self.location.origin) {
    // The app itself: answer from the cache at once and refresh the copy in the background.
    const cached = caches.open(APP_CACHE).then((cache) => cache.match(request, { ignoreSearch: true }));
    const refresh = fetch(request).then(async (res) => {
      if (res.ok) await (await caches.open(APP_CACHE)).put(request, res.clone());
      return res;
    });
    // Keep the worker alive until the fresh copy is stored, or iOS may stop it first.
    event.waitUntil(refresh.then(() => {}, () => {}));
    event.respondWith(cached.then((hit) => hit ?? refresh));
  }
  // Everything else (USGS readings) goes straight to the network; the app keeps its own last copy.
});
