/* 말통 (옛 Airport Diaries) – service worker: the app opens without internet; a refresh / relaunch picks up new versions. */
try { importScripts((location.pathname.includes('/me-') ? '../' : '') + 'lib/vault-push.js'); } catch (e) { }   /* 2.10.65 공부방 1.15.0 알림 (push · notificationclick 만, 캐시는 건드리지 않음) */
const PFX = location.pathname.includes('/me-') ? 'kdme-' : 'kd-';   // owner build and public app share the origin
const CACHE = PFX + '2.20.20';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'favicon.png', 'img/intro.jpg', 'img/faces.webp', 'img/ui/talk.webp', 'img/ui/diary.webp', 'img/ui/hello.webp', 'img/ui/rest.webp', 'img/ui/interp.webp', 'img/ui/maltong.webp', 'img/ui/maltong-dark.webp', 'img/ui/share.webp', 'img/ui/micwait.webp?v=2', 'img/ui/listen.webp?v=1', 'img/ui/aibot.webp?v=1', 'fonts/fonts.css'];
const LIBCODE = p => /\/lib\//.test(p) && !/\.(webp|png|jpe?g|svg|gif)$/i.test(p);   // 2.12.4 lib 안의 그림이 아닌 파일 (js · wasm 등)
const BASE = new URL('./', location.href).pathname, HOME = p => p === BASE || p === BASE + 'index.html';   // 2.20.0 앱 화면은 주소 뒤가 무엇이든 한 자리(BASE)에 담음
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(x => new Request(x, { cache: x === './' || x === 'index.html' ? 'reload' : 'default' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k.startsWith(PFX)).map(k => caches.delete(k))))
    /* 2.12.4 옛 판이 kdimg-1 에 담아 둔 lib 의 프로그램 파일(.js 등)은 지움 — 이제 판마다 새로 받음 */
    .then(() => caches.open('kdimg-1')).then(c => c.keys().then(rs => Promise.all(rs.filter(r => LIBCODE(new URL(r.url).pathname)).map(r => c.delete(r))))).catch(() => { })
    .then(() => self.clients.claim()));
});
async function shareIn(q) {
  const go = Response.redirect(BASE + '?share=1', 303);
  try {
    const d = await q.formData(), g = k => String(d.get(k) || '').slice(0, 2000), F = d.getAll('f').filter(f => f && typeof f === 'object' && f.size), at = Date.now(), L = []; let sum = 0, over = 0;
    await caches.delete('mnm-share'); const c = await caches.open('mnm-share');
    for (const f of F) { if (L.length >= 20 || f.size > 104857600 || sum + f.size > 209715200) { over++; continue; } sum += f.size; const id = String(L.length); await c.put(BASE + '__share/' + id, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } })); L.push({ id, name: String(f.name || '').replace(/^.*[\\/]/, '').slice(0, 120), mime: f.type || '', size: f.size }); }
    await c.put(BASE + '__share/list', new Response(JSON.stringify({ at, title: g('title'), text: g('text'), url: g('url'), items: L, over })));
  } catch (x) { }
  return go;
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  /* 2.20.17 (오너 01-02: "공유할때 편집에 말앤말이 없네?"): 안드로이드 웹앱이 공유 창에서 받은 것. 이 기기의 상자(mnm-share)에만 잠깐 두고 앱을 엶 · 서버로 안 보냄 · 한 번에 20개, 하나 100MB, 모두 200MB */
  if (e.request.method === 'POST' && u.origin === location.origin && u.searchParams.has('share') && HOME(u.pathname)) { e.respondWith(shareIn(e.request)); return; }
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('version.json') || u.searchParams.has('nv')) return; // API calls go straight to the network
  // 1.50.0: 앱에 넣은 글꼴은 바뀌지 않음 → 기기에 있으면 바로 씀 (버전이 바뀌어도 'kdfont' 상자는 지우지 않음)
  if (u.pathname.includes('/fonts/') && /\.woff2$/.test(u.pathname)) {
    e.respondWith(caches.open('kdfont-1').then(c => c.match(e.request).then(h => h || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  /* 2.10.35 (오너: "앱을 실행시키고 사용하면서 느리다고 생각될 수 있는 요소들 … 개선"):
     그림 · 자료함 도구(lib)는 기기에 있으면 바로 쓰고 뒤에서 새것으로 바꿔 둠 (켤 때마다 그림 수십 개를 서버에 다시 묻느라 늦게 뜨던 것)
     · 버전이 바뀌어도 지우지 않는 상자(kdimg-1)라 새 판이 나와도 그림을 처음부터 다시 받지 않음 */
  /* 2.12.4 lib 의 프로그램 파일(자료함 · 전화 · 암호 도구)은 판마다 새로: 지금 판 상자(CACHE)에 있으면 바로 쓰고 뒤에서 새것으로 바꿔 둠 ·
     판이 바뀌면 상자가 비워지므로 첫 부름은 서버에서 받음 (전에는 판이 안 바뀌는 kdimg-1 에서 옛 파일을 먼저 꺼내 새 판이 한 번 늦게 들어갔음) */
  if (LIBCODE(u.pathname) || u.pathname.endsWith('/fonts/fonts.css')) {   // 2.20.0 글꼴 목록도 (첫 화면이 이것을 기다림)
    e.respondWith(caches.open(CACHE).then(c => c.match(e.request).then(h => {
      const n = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok && r.status === 200) c.put(e.request, r.clone()).catch(() => { }); return r; });
      if (h) { e.waitUntil(n.catch(() => { })); return h; }
      return n.catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error()));
    })));
    return;
  }
  if (/\/(img|lib)\//.test(u.pathname) || /\.(webp|png|jpe?g|svg|gif)$/i.test(u.pathname)) {
    e.respondWith(caches.open('kdimg-1').then(c => c.match(e.request).then(h => {
      const n = fetch(e.request).then(r => { if (r.ok && r.status === 200) c.put(e.request, r.clone()).catch(() => { }); return r; });
      if (h) { e.waitUntil(n.catch(() => { })); return h; }
      return n.catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error()));
    })));
    return;
  }
  /* 2.20.0 (오너: "다른앱에 있다가 말앤말로 들어가면 흰색 빈화면이 1~2초정도 있다가 화면이 나와"): 휴대폰이 쉬던 앱을 내렸다가 다시 열 때 기기에 있는 화면을 바로 보여 주고
     새 판은 뒤에서 담아 둠 · 판이 바뀌었으면 앱(checkUpdate → newPage)이 새 화면을 받아 담은 뒤 다시 엶 */
  if (e.request.mode === 'navigate' && HOME(u.pathname)) {
    const n = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok && r.status === 200 && !r.redirected) { const c = r.clone(); return caches.open(CACHE).then(cc => cc.put(BASE, c)).catch(() => { }).then(() => r); } return r; });
    e.respondWith(caches.open(CACHE).then(c => c.match(BASE)).catch(() => null).then(h => h || n.catch(() => caches.match(BASE).then(r => r || Response.error()))));
    e.waitUntil(n.catch(() => { }));
    return;
  }
  /* 2.10.35 그 밖의 화면(안내 · 약관 등): 새 판을 먼저 받되, 인터넷이 느려 2.5초가 넘으면 기기에 있는 판으로 먼저 열고(새 판은 뒤에서 담아 둠 → 앱이 새 버전을 알아채면 다시 엶) */
  if (e.request.mode === 'navigate') {
    const n = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok && r.status === 200) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)).catch(() => { }); } return r; });
    const fb = () => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'));
    e.respondWith(new Promise(res => {
      let done = false; const end = r => { if (r && !done) { done = true; clearTimeout(t); res(r); } };
      const t = setTimeout(() => fb().then(end), 2500);
      n.then(end, () => fb().then(r => end(r || Response.error())));
    }));
    e.waitUntil(n.catch(() => { }));
    return;
  }
  // network first (always the newest version), cache when offline
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok && r.status === 200) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)).catch(() => { }); }   // 1.58.4: 소리 일부(206)는 담지 않음
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
