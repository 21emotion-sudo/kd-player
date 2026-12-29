// 인터넷 없이 쓰기 + 새 버전 바로 받기 (서버 없음, 단어 자료도 앱 안에 있음)
//  - 화면(index.html): 인터넷이 되면 늘 새것부터 받음 → 새로고침만 해도 새 버전. 안 되면(3초) 저장본으로
//  - 앱 파일(js·css·아이콘): 처음 열 때 모두 저장. 이름에 해시가 붙어 있어 새 버전이면 새 파일을 받음
//  - 소리(audio/*.mp3): 한 번 들으면 'vocab-audio' 에 저장 (새 버전이 와도 지우지 않음)
const CACHE = 'jvocab-7def218c554b'
const AUDIO = 'jvocab-audio'
const FILES = ["./","./assets/index-CnVGdoq-.js","./assets/index-DFi9oZRE.css","./icons/apple-touch-icon.png","./icons/favicon-64.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png","./index.html","./maltong-dark.webp","./maltong.webp","./manifest.webmanifest"]

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('jvocab-') && k !== CACHE && k !== AUDIO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

function fresh(req) {
  // 3초 안에 못 받으면 저장본으로
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), 3000)
    fetch(req, { cache: 'no-store' }).then(
      (r) => {
        clearTimeout(t)
        r.ok ? resolve(r) : reject(new Error('status ' + r.status))
      },
      (err) => {
        clearTimeout(t)
        reject(err)
      },
    )
  })
}

async function partial(r, range) {
  const buf = await r.arrayBuffer()
  const size = buf.byteLength
  const m = /bytes=(\d*)-(\d*)/.exec(range) || []
  let start = m[1] ? Number(m[1]) : 0
  let end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  if (!m[1] && m[2]) {
    start = Math.max(0, size - Number(m[2]))
    end = size - 1
  }
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': r.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  })
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return
  if (req.mode === 'navigate') {
    e.respondWith(
      fresh(req)
        .then((r) => {
          const copy = r.clone()
          caches.open(CACHE).then((c) => c.put('./index.html', copy))
          return r
        })
        .catch(() => caches.match('./index.html', { cacheName: CACHE }).then((r) => r || caches.match('./index.html')).then((r) => r || fetch(req))),
    )
    return
  }
  if (url.pathname.endsWith('/sw.js')) return
  if (url.pathname.includes('/data/')) return
  if (url.pathname.includes('/audio/')) {
    // 소리: 저장본 먼저, 없으면 받아서 저장. Safari 는 소리를 Range(부분) 요청으로 받으므로 206 으로 잘라서 답함
    const key = url.origin + url.pathname
    const range = req.headers.get('range')
    e.respondWith(
      caches
        .open(AUDIO)
        .then((c) =>
          c.match(key).then(
            (hit) =>
              hit ||
              fetch(key).then((r) => {
                if (r.ok && r.status === 200) c.put(key, r.clone())
                return r
              }),
          ),
        )
        .then((r) => (range && r.status === 200 ? partial(r, range) : r)),
    )
    return
  }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((r) => {
          if (r.ok) {
            const copy = r.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return r
        }),
    ),
  )
})
