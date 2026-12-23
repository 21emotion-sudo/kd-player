/* 말통 (옛 Airport Diaries) – service worker: the app opens without internet; a refresh / relaunch picks up new versions. */
const PFX = location.pathname.includes('/me-') ? 'kdme-' : 'kd-';   // owner build and public app share the origin
const CACHE = PFX + '2.10.21';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'favicon.png', 'img/intro.jpg', 'img/faces.jpg', 'img/ui/talk.webp', 'img/ui/diary.webp', 'img/ui/hello.webp', 'img/ui/rest.webp', 'img/ui/interp.webp', 'img/ui/maltong.webp', 'img/ui/maltong-dark.webp', 'img/ui/share.webp', 'img/ui/micwait.webp?v=2', 'img/ui/listen.webp?v=1', 'img/ui/aibot.webp?v=1', 'fonts/fonts.css'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith(PFX)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('version.json')) return; // API calls go straight to the network
  // 1.50.0: 앱에 넣은 글꼴은 바뀌지 않음 → 기기에 있으면 바로 씀 (버전이 바뀌어도 'kdfont' 상자는 지우지 않음)
  if (u.pathname.includes('/fonts/') && /\.woff2$/.test(u.pathname)) {
    e.respondWith(caches.open('kdfont-1').then(c => c.match(e.request).then(h => h || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  // network first (always the newest version), cache when offline
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok && r.status === 200) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)).catch(() => { }); }   // 1.58.4: 소리 일부(206)는 담지 않음
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
