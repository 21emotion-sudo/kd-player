/* 말앤말 공부방 알림 받는 쪽 (lib/vault-push.js) · sw.js 맨 위에서 importScripts('lib/vault-push.js') 한 줄로 부름
   글 내용은 오지 않음 (서버도 모름). 보안 공부방은 이름도 없음 · 1.18.3 전화(call 1 옴 · 2 받기 전에 끊김)는 새 글과 따로, 이름 없이 */
(() => {
  const DB = 'mnm-push', idb = f => new Promise((ok, no) => { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onerror = () => no(q.error); q.onsuccess = () => { const d = q.result, t = d.transaction('k', 'readwrite'), g = f(t.objectStore('k')); t.oncomplete = () => { d.close(); ok(g && g.result); }; t.onerror = () => { d.close(); no(t.error); }; }; });
  self.addEventListener('push', e => {
    let m = {}; try { m = e.data.json(); } catch (x) { } const n = Math.max(0, m.n | 0), from = String(m.from || '').slice(0, 40);
    const cl = m.call === 1 || m.call === 2 ? m.call : 0, body = cl ? (cl === 1 ? '음성 통화가 왔어요 · 눌러서 받기' : '못 받은 음성 통화가 있어요') : m.dev ? '새 기기에서 로그인했어요 · 눌러서 확인해 주세요' : m.inv ? (from ? from + '님이 대화방에 초대했어요' : '새 초대가 왔어요') : m.me ? (m.sec ? '보안 대화방에서 나를 찾는 글이 왔어요' : from ? from + '님이 나를 불렀어요' : '나를 부른 글이 왔어요') : m.sum ? '조용한 방에 새 글이 왔어요' : m.sec ? '보안 대화방에 새 글이 왔어요' : from ? from + '님이 새 글을 보냈어요' : '새 글이 왔어요';
    e.waitUntil(Promise.all([
      cl === 1 ? self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => L.forEach(w => w.postMessage({ mnm: 'call' }))).catch(() => { }) : 0,   /* 1.18.9 열려 있는 창은 서버 연결을 바로 확인 */
      self.registration.showNotification('말앤말', { body, tag: cl ? 'mnm-call' : 'mnm-' + (m.r || (m.sec ? 'sec' : 'x')) + (m.me ? '-me' : ''), renotify: cl !== 2, silent: cl === 2, icon: 'icon-192.png', badge: 'icon-192.png', data: { mnm: 1, r: String(m.r || '').slice(0, 60) } }),
      /* l: 앱이 받아 두었지만 아직 안 읽은 글 수. 서버가 센 수(아직 안 받은 글)에 더함 */
      idb(s => s.get('n')).catch(() => null).then(o => { const l = (o && o.l) || 0, t = n + l; return Promise.all([idb(s => s.put({ n: t, l, at: Date.now() }, 'n')).catch(() => { }), self.navigator.setAppBadge ? self.navigator.setAppBadge(t || undefined).catch(() => { }) : 0]); })
    ]));
  });
  self.addEventListener('notificationclick', e => {
    const d = e.notification.data; if (!d || !d.mnm) return; e.notification.close();
    e.waitUntil((async () => {
      await idb(s => s.put({ r: d.r || '', at: Date.now() }, 'go')).catch(() => { });
      const L = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }), c = L.find(w => w.url.startsWith(self.registration.scope)); if (c) { try { await c.focus(); } catch (x) { } c.postMessage({ mnm: 'go' }); return; } await self.clients.openWindow(self.registration.scope);
    })());
  });
})();
