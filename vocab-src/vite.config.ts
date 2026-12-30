import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync, statSync, cpSync } from 'node:fs'
import { join, relative } from 'node:path'

// 빌드 번호 (설정 화면에 보임)
const BUILD = new Date(Date.now() + 9 * 3600e3).toISOString().replace(/[-:]/g, '').slice(0, 13) // 20261206T1530 (한국 시각) → 설정 화면에 '판 2026.12.06'

// 인터넷 없이 쓰기: 빌드가 끝나면 dist 의 파일 전부를 미리 저장하는 sw.js 를 만듦
// (파일이 바뀌면 캐시 이름이 바뀌어 새 버전이 받아짐)
const offline = (ja: boolean): Plugin => {
  let outDir = 'dist'
  return {
    name: 'vocab-sw',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    closeBundle() {
      if (ja) {
        // 일본어 단어장: public/ 의 영어 소리(audio)는 빼고 아이콘만, 앱 이름·범위가 다른 manifest
        cpSync('public/icons', join(outDir, 'icons'), { recursive: true })
        cpSync('public/maltong.webp', join(outDir, 'maltong.webp'))   // 2026-12-17 맨 위 말통 로고
        cpSync('public/maltong-dark.webp', join(outDir, 'maltong-dark.webp'))   // 어두운 화면용 로고 (CSS 가 씀)
        writeFileSync(join(outDir, 'manifest.webmanifest'), JSON.stringify(JA_MANIFEST, null, 2) + '\n')
      }
      const files: string[] = []
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f)
          // 소리 파일(audio/)은 미리 받지 않음 — 들을 때 또는 설정의 '소리 모두 받기'로
          if (statSync(p).isDirectory()) relative(outDir, p) !== 'audio' && walk(p)
          else if (f !== 'sw.js') files.push(p)
        }
      }
      walk(outDir)
      const h = createHash('sha256')
      for (const p of files.sort()) h.update(p).update(readFileSync(p))
      const urls = ['./', ...files.map((p) => './' + relative(outDir, p).split('\\').join('/'))]
      let tpl = readFileSync('src/sw-template.js', 'utf8')
      if (ja) {
        // 일본어: 저장소 이름을 'jvocab-…' 로 (같은 주소의 영어 sw 가 'vocab-…' 를 지우므로 겹치지 않게)
        // 단어 자료(data/vocab.json)는 sw 가 잡지 않음 — 앱이 늘 새로 받고 IndexedDB 에 저장
        const swap = (a: string, b: string) => {
          if (!tpl.includes(a)) throw new Error('sw-template: ' + a)
          tpl = tpl.split(a).join(b)
        }
        swap("const AUDIO = 'vocab-audio'", "const AUDIO = 'jvocab-audio'")
        swap("k.startsWith('vocab-')", "k.startsWith('jvocab-')")
        swap("  if (url.pathname.endsWith('/sw.js')) return\n", "  if (url.pathname.endsWith('/sw.js')) return\n  if (url.pathname.includes('/data/')) return\n")
      }
      writeFileSync(
        join(outDir, 'sw.js'),
        tpl.replace('__CACHE__', (ja ? 'jvocab-' : 'vocab-') + h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(urls)),
      )
    },
  }
}

/* ---------------- 일본어 단어장 (vite build --mode ja → dist-ja/ → ../ja/voc/) ---------------- */
const JA_MANIFEST = {
  name: '말앤말 일본어 단어장',
  short_name: '일본어 단어장',
  description: '자주 쓰는 일본어 단어 + 드라마 표현 단어장 (일본어→한국어). 인터넷 없이도 동작',
  lang: 'ko',
  start_url: './',
  scope: './',
  display: 'standalone',
  orientation: 'any',
  background_color: '#FFF4EB',
  theme_color: '#FFF4EB',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}
/** index.html 의 영어 단어장 글 → 일본어 단어장 글 [원래, 바꿀 것, 개수] (원래 글이 바뀌면 빌드가 멈춤 — 고쳐 맞출 것) */
const JA_HTML: [string, string, number][] = [
  ['<title>말앤말 영어 단어장</title>', '<title>말앤말 일본어 단어장</title>', 1],
  ['content="일상 영어 + 건축·공사·회의 영어 단어장 — 간격 반복으로 외우기"', 'content="자주 쓰는 일본어 단어 + 드라마 표현 단어장 — 간격 반복으로 외우기"', 1],
  ['<meta name="apple-mobile-web-app-title" content="단어장" />', '<meta name="apple-mobile-web-app-title" content="일본어 단어장" />', 1],
  ['<html lang="ko">', '<html lang="ko" class="ja">', 1],
  ['<button data-v="en">영어 → 한글</button>', '<button data-v="en">일본어 → 한글</button>', 2],
  ['<button data-v="ko">한글 → 영어</button>', '<button data-v="ko">한글 → 일본어</button>', 2],
  ['‘가리기 영어·뜻’', '‘가리기 일본어·뜻’', 1],
  ['<span class="nw">영어→한글</span> / <span class="nw">한글→영어</span>로 확인해요', '<span class="nw">일본어→한글</span> / <span class="nw">한글→일본어</span>로 확인해요', 1],
  ['placeholder="영어·한글 검색"', 'placeholder="일본어·한글 검색"', 1],
  ['>일상 영어<', '>자주 쓰는 단어<', 2],
  ['>드라마 다이어리</button>', '>하루의 성지 여행</button>', 1],
  ['>알파벳 순</button>', '>가나 순</button>', 1],
  ['<option value="all">전체 (일상·업무 섞어서)</option>', '<option value="all">전체</option>', 1],
  ['<button data-v="en" aria-pressed="false">영어</button>', '<button data-v="en" aria-pressed="false">일본어</button>', 1],
  ['<h2 class="sec">발음</h2>', '<h2 class="sec">읽는 법</h2>', 1],
  ['<span>발음기호 보이기 (미국식 IPA)</span>', '<span>읽는 법·한글 발음 보이기</span>', 1],
  [
    '<p class="note foot">영어의 <b class="st">굵은</b> 부분(카드에서는 밑줄도)이 강세(세게 읽는 음절)예요. 발음기호의 ˈ 뒤가 강세, ˌ 뒤는 약한 강세.</p>',
    '<p class="note foot">한자 단어 옆의 작은 글씨가 읽는 법(히라가나), 그 뒤가 한글 발음이에요. 한글 발음은 비슷하게 적은 것이라 소리로 확인해 주세요.</p>',
    1,
  ],
  ['<small>한글→영어 카드는 답을 볼 때</small>', '<small>한글→일본어 카드는 답을 볼 때</small>', 1],
  ['소리 시험: “figure out”', '소리 시험', 1],
]
const jaHtml = (): Plugin => ({
  name: 'vocab-ja-html',
  transformIndexHtml(html) {
    for (const [a, b, n] of JA_HTML) {
      const k = html.split(a).length - 1
      if (k !== n) throw new Error(`index.html 일본어 바꾸기: "${a}" ${k}개 (기대 ${n}개)`)
      html = html.split(a).join(b)
    }
    if (/영어|다이어리|IPA/.test(html)) throw new Error('index.html 에 영어 단어장 글이 남음: ' + (html.match(/.{0,40}(영어|다이어리|IPA).{0,40}/) || [''])[0])
    return html
  },
})

// 상대 경로(base './') → GitHub Pages 하위 주소(/vocab-coach/)에서도 그대로 동작
export default defineConfig(({ mode }) => {
  const ja = mode === 'ja'
  return {
    base: './',
    define: { __BUILD__: JSON.stringify(BUILD) },
    plugins: ja ? [jaHtml(), offline(true)] : [offline(false)],
    build: { target: 'es2022', outDir: ja ? 'dist-ja' : 'dist', assetsInlineLimit: 0, copyPublicDir: !ja },
  }
})
