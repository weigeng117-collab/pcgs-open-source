/* Only this public probe shell; never intercept Atlas, Journal, APIs or credentials. */
const CACHE = 'pcgs-offline-probe-shell-v1';
const BASE = new URL('./', self.location.href);
const FILES = ['index.html', 'style.css', 'app.mjs', 'store.mjs', 'manifest.webmanifest'];
const URLS = FILES.map(file => new URL(file, BASE).href);
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(URLS))));
// No skipWaiting, forced reload, or unrelated cache/IndexedDB deletion.
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  url.search = '';
  if (event.request.method !== 'GET' || !URLS.includes(url.href)) return;
  event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(url.href)) || fetch(event.request)));
});
