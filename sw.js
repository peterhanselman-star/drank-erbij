/* Wat drink ik erbij? service worker: app-bestanden offline beschikbaar; netwerk eerst, cache als terugval. */
var CACHE = 'drank-erbij-v4';
var BESTANDEN = ['./', 'index.html', 'app.js', 'data.json', 'manifest.json', 'apple-touch-icon-v1.png', 'icon-192-v1.png', 'icon-512-v1.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(BESTANDEN); })); self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); })); self.clients.claim(); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { var k = r.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, k); }); return r; })
    .catch(function () { return caches.match(e.request).then(function (m) { return m || caches.match('index.html'); }); }));
});
