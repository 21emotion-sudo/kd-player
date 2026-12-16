/* Airport Diaries – service worker: the app opens without internet; a refresh / relaunch picks up new versions. */
const PFX = location.pathname.includes('/me-') ? 'kdme-' : 'kd-';   // owner build and public app share the origin
const CACHE = PFX + '1.47.3';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'favicon.png', 'img/intro.jpg', 'img/faces.jpg', 'img/ui/talk.webp', 'img/ui/diary.webp', 'img/ui/hello.webp', 'img/ui/rest.webp'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith(PFX)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('version.json')) return; // API calls go straight to the network
  // network first (always the newest version), cache when offline
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
