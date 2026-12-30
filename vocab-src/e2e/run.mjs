// 자동 시험 (Playwright · Chromium): 오늘 공부(간격 반복) · 찾기 · 소리 · 옛 기록 옮기기 · 새 버전 받기 · 인터넷 없이 · 폰 폭 가로 넘침 · 한 낱말 한 줄
// 쓰는 법:  npm run build && npm run e2e        (화면 사진은 e2e/out/ 에)
// 필요: playwright (전역 설치 또는 npm i -D playwright && npx playwright install chromium)
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(root, 'e2e/out')
mkdirSync(OUT, { recursive: true })
const require = createRequire(import.meta.url)
let pw
try {
  pw = require('playwright')
} catch {
  pw = require(join(process.env.NODE_PATH || '', 'playwright'))
}
const { chromium, devices } = pw
const VOCAB = JSON.parse(readFileSync(join(root, 'vocab.json'), 'utf8'))
const SERVER_BODY = JSON.stringify({ ok: true, r: { v: 'e2e', free: false, start: '', hero: null, freeWords: 200, freeWdays: 10, freeKd: 10, items: VOCAB.items, kd: { days: [] }, counts: VOCAB.counts, source: VOCAB.source } })
const PORT = 4174
const rankLabel = (it) => `${it.g === 'daily' ? '일상 ' : ''}${it.r.toLocaleString('ko-KR')}위`
const idx = new Map(VOCAB.items.map((it, i) => [it.en, i]))
const URL = `http://localhost:${PORT}/`

// --- 결과 모으기 ---
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}
// 참고만 (통과/실패에 안 셈): 2026-12-16 오너 "20단어 한화면은 내 폰기준이라서 다른폰에는 맞추기 힘들거 같아"
function note(name, ok, detail = '') {
  console.log(`${ok ? '참고 OK' : '참고 --'}  ${name}${detail ? '  — ' + detail : ''}`)
}

// --- 화면 띄우기 (vite preview) ---
const server = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', 'localhost'], { cwd: root, stdio: 'pipe' })
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('preview 시작 안 됨')), 20000)
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && (clearTimeout(t), res()))
  let errText = ''
  server.stderr.on('data', (d) => (errText += d))
  server.on('exit', (c) => rej(new Error(`preview 끝남 (${c}) — 포트 ${PORT} 를 다른 것이 쓰는지 확인: ${errText.trim().slice(0, 300)}`)))
})

// 음성 합성: 실제 소리 대신 무엇을 어떤 언어로 읽으려 했는지 기록
const speechStub = () => {
  window.__spoken = []
  const S = window.SpeechSynthesis
  if (S && window.speechSynthesis) {
    S.prototype.speak = function (u) {
      window.__spoken.push({ text: u.text, lang: u.lang, rate: u.rate, voice: u.voice ? u.voice.name : null })
      // 기기가 실제로 읽기 시작한 것처럼 (window.__mute 이면 시작 안 함 → 안내가 떠야 함)
      if (!window.__mute) setTimeout(() => u.onstart && u.onstart(new Event('start')), 10)
    }
  }
}


// 소리 파일: 실제로 틀지 않고 무엇을 틀었는지 기록. window.__playFail 이면 파일을 못 튼 것처럼 (→ 음성 합성으로)
const audioStub = () => {
  window.__played = []
  HTMLMediaElement.prototype.play = function () {
    if (window.__playFail) return Promise.reject(new DOMException('no', 'NotSupportedError'))
    window.__played.push({ src: this.src, rate: this.playbackRate })
    return Promise.resolve()
  }
}
// 시험 날짜를 월요일(2026-12-07 정오, UTC)로 고정 — 주말엔 새 단어가 없어서, 실제로 돌리는 요일에 따라 결과가 흔들리지 않게
const FIXED = Date.UTC(2026, 11, 7, 12)
// 앱과 같은 '오늘' (새벽 3시 기준)
const todayIn = (shift = 0) => {
  const d = new Date(FIXED)
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000 - 3 * 3600000) / 86400000) + shift
}
const plain = (s) => s.replace(/[·\u2011]/g, (c) => (c === '\u2011' ? '-' : ''))

const browser = await chromium.launch()
// 실제 data/kd.json(다이어리 단어)이 날짜에 따라 다른 시험을 흔들지 않게, 기본은 다이어리 없이 (다이어리 시험만 따로 넣음)
const newContext0 = browser.newContext.bind(browser)
browser.newContext = async (o) => {
  const c = await newContext0(o)
  await c.clock.setSystemTime(FIXED)
  await c.addInitScript(() => { if (!localStorage.getItem('vocab-coach:kdTest')) localStorage.setItem('vocab-coach:kdTest', '{"days":[]}') })
  // 단어 자료는 플레이어 서버에서 받음 → 시험에서는 서버 대신 vocab.json 전체(유료 구독)를 돌려줌, 로그인 토큰은 가짜
  await c.addInitScript(() => { if (!localStorage.getItem('kdp.tok')) localStorage.setItem('kdp.tok', 'e2e') })
  await c.route('https://script.google.com/**', (r) => r.fulfill({ contentType: 'application/json', body: SERVER_BODY }))
  return c
}
const distIndex = join(root, 'dist/index.html')
const distSw = join(root, 'dist/sw.js')
const origIndex = readFileSync(distIndex, 'utf8')
const origSw = readFileSync(distSw, 'utf8')
try {
  // ================= iPad 크기 =================
  const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2 })
  await ctx.addInitScript(speechStub)
  await ctx.addInitScript(audioStub)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()))
  await page.goto(URL)
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem('vocab-coach:v1') || '{}'))
  const txt = (sel) => page.locator(sel).innerText()
  const lastPlayed = () => page.evaluate(() => window.__played.at(-1)?.src || '')
  const auOf = (it) => `/audio/${it.au}.mp3`

  // ---------- 자료 ----------
  const withAu = VOCAB.items.filter((i) => i.au).length
  check('소리 파일 (모든 표현)', withAu === VOCAB.items.length, `${withAu} / ${VOCAB.items.length}`)
  const withEx = VOCAB.items.filter((i) => i.ex && i.exKo).length
  check('예문 + 번역 자료', withEx >= VOCAB.items.length * 0.97, `${withEx} / ${VOCAB.items.length} · 예: ${VOCAB.items[0].en} → ${VOCAB.items[0].ex} / ${VOCAB.items[0].exKo}`)
  const mp3 = await page.evaluate(async (u) => {
    const r = await fetch(u)
    const b = new Uint8Array(await r.arrayBuffer())
    return { ok: r.ok, type: r.headers.get('content-type'), size: b.length, id3: String.fromCharCode(b[0], b[1], b[2]), sync: b[0] === 0xff && (b[1] & 0xe0) === 0xe0 }
  }, `./audio/${VOCAB.items[0].au}.mp3`)
  check('소리 파일이 실제로 받아짐 (MP3)', mp3.ok && mp3.size > 1000 && (mp3.id3 === 'ID3' || mp3.sync), JSON.stringify(mp3))

  // ---------- 단어장: 오늘의 단어 ----------
  const rowsEn = () => page.locator('#list .row').evaluateAll((rs) => rs.map((r) => r.dataset.en))
  const byKey = new Map(VOCAB.items.map((i) => [i.en, i]))
  const first20 = VOCAB.items.slice(0, 20).map((i) => i.en)
  const t0 = todayIn()
  check('처음 화면 = 단어장 · 오늘의 단어 20개 (자주 쓰는 순)', (await page.locator('#view-words').isVisible()) && (await rowsEn()).join('|') === first20.join('|') && (await page.locator('#list .row .n').first().innerText()) === '1', (await rowsEn()).slice(0, 4).join(', '))
  check('목표 줄: 외움 0/20 · 1일차 · 날짜 = 오늘', (await txt('#goal-sum')) === '외움 0/20 · 1일차' && (await txt('#d-label')).includes('오늘') && (await page.locator('#d-prev').isDisabled()), `${await txt('#d-label')} · ${await txt('#goal-sum')}`)
  await page.click('#d-next')
  check('다음 ▶ → 내일 단어 (21~40위)', (await rowsEn()).join('|') === VOCAB.items.slice(20, 40).map((i) => i.en).join('|') && (await txt('#goal-sum')).endsWith('2일차') && !(await txt('#d-label')).includes('오늘') && (await page.locator('#d-today').isVisible()), `${await txt('#d-label')} · ${await txt('#goal-sum')}`)
  await page.click('#d-label')
  check('날짜를 누르면 달력이 열림 (2026-12-16)', (await page.locator('#cal').isVisible()) && !(await page.locator('#list').isVisible()) && (await page.locator('#d-label').getAttribute('aria-label')) === '날짜별 단어로')
  await page.click('#d-label')
  check('달력에서 날짜 글자를 다시 누르면 날짜별 단어로', (await page.locator('#list').isVisible()) && !(await page.locator('#cal').isVisible()))
  await page.click('#d-today')
  check('[오늘] 단추 → 오늘로', (await txt('#d-label')).includes('오늘') && (await rowsEn())[0] === VOCAB.items[0].en)
  check('처음엔 복습 탭 숫자 없음', !(await page.locator('#tab-n').isVisible()))
  await page.evaluate(() => (window.__played = []))
  await page.locator('#list .row .line .en').first().click()
  check('줄을 누르면 자세히 (발음기호·예문), 소리는 안 남', (await page.evaluate(() => window.__played.length)) === 0 && (await page.locator('#list .row.open .detail .ipa').isVisible()) && (await page.locator('#list .row.open .detail .ex b').count()) > 0, (await txt('#list .row.open .detail')).replace(/\n+/g, ' | '))
  await page.locator('#list .row.open .spk').click()
  check('🔊 를 누르면 소리', (await lastPlayed()).endsWith(auOf(VOCAB.items[0])) && (await page.locator('#list .row.open').count()) === 1, await lastPlayed())
  const exBg = await page.locator('#list .row.open .ex').evaluate((e) => getComputedStyle(e).backgroundColor)
  check('예문은 파란 바탕', exBg === 'rgb(227, 238, 252)', exBg)
  await page.locator('#list .row .line .en').first().click()
  check('다시 누르면 접힘', (await page.locator('#list .row.open').count()) === 0)
  const pressed = async () => (await page.locator('#hide button[aria-pressed="true"]').allInnerTexts()).join(',')
  const vis = (sel) => page.locator(sel).first().isVisible()
  const hintOf = (sel) => page.locator(sel).first().evaluate((e) => [...e.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : (getComputedStyle(n.firstChild).display === 'none' ? '' : n.firstChild.textContent) + '_'.repeat(Math.round(n.lastChild.getBoundingClientRect().width / parseFloat(getComputedStyle(n).getPropertyValue('--w')) / parseFloat(getComputedStyle(n).fontSize))))).join(''))
  await page.click('#hide button[data-v="ko"]')
  const koHint = await hintOf('#list .row .ko-h')
  check("가리기 '뜻' → 뜻은 낱말마다 첫 글자 + 밑줄", (await pressed()) === '뜻' && !(await vis('#list .row .ko')) && (await vis('#list .row .ko-h')) && (await vis('#list .row .en')) && koHint.startsWith('계___'), koHint)
  await page.click('#hide button[data-v="en"]')
  const enHint = await hintOf('#list .row .en-h')
  check("뜻을 가린 채 '영어' → 영어만 첫 글자 + 밑줄 (go on → g_ o_), 뜻은 보임", (await pressed()) === '영어' && !(await vis('#list .row .en')) && enHint === 'g_ o_' && (await vis('#list .row .ko')) && !(await vis('#list .row .ko-h')), enHint)
  await page.click('#blind')
  await page.waitForTimeout(300)
  const blindHint = await hintOf('#list .row .en-h')
  check("'가리기' 누르면 첫 글자 힌트도 감춤 (__ __) · 단추 색 바뀜", blindHint === '__ __' && (await page.locator('#blind').getAttribute('aria-pressed')) === 'true' && (await page.locator('#blind').evaluate((e) => getComputedStyle(e).backgroundColor)) === 'rgb(192, 83, 27)' && (await st()).blind === true, blindHint)
  await page.click('#blind')
  check("'가리기' 다시 누르면 첫 글자 힌트", (await hintOf('#list .row .en-h')) === 'g_ o_' && (await st()).blind === false)
  await page.locator('#list .row .line').first().click()
  check('가린 채 줄을 누르면 영어가 다 보임', (await vis('#list .row.open .en')) && !(await vis('#list .row.open .en-h')))
  await page.locator('#list .row .line').first().click()
  await page.click('#hide button[data-v="en"]')
  check("'영어' 한 번 더 → 모두 보임", (await pressed()) === '' && (await vis('#list .row .en')) && (await vis('#list .row .ko')) && !(await vis('#list .row .en-h')) && (await st()).hide === 'none')
  // 외웠다고 체크
  for (let i = 0; i < 20; i++) await page.locator('#list .row .chk').nth(i).click()
  check('20개 체크 → 외움 20/20 · 복습 탭 20', (await txt('#goal-sum')).includes('외움 20/20') && (await txt('#tab-n')) === '20' && (await page.locator('#list .row .chk.on').count()) === 20 && (await page.locator('#list .row.open').count()) === 0, `${await txt('#goal-sum')} · 탭 ${await txt('#tab-n')}`)
  await page.locator('#list .row .chk').nth(19).click()
  check('체크 풀기', (await txt('#goal-sum')).includes('외움 19/20') && (await txt('#tab-n')) === '19')
  // 손가락으로 쭉 끌어 여러 줄 체크 / 풀기
  {
    const center = async (i) => {
      const b = await page.locator('#list .row .chk i').nth(i).boundingBox()
      return [b.x + b.width / 2, b.y + b.height / 2]
    }
    const dragChk = async (from, to) => {
      const [x0, y0] = await center(from)
      const [, y1] = await center(to)
      await page.mouse.move(x0, y0)
      await page.mouse.down()
      await page.mouse.move(x0 + 6, y1, { steps: 4 }) // 옆으로 조금 벗어나도 됨, 빨리 끌어 건너뛴 줄도
      await page.mouse.up()
    }
    const onIdx = () => page.locator('#list .row .chk').evaluateAll((bs) => bs.map((b, i) => (b.classList.contains('on') ? i : -1)).filter((i) => i >= 0))
    // 지금: 0~18 체크, 19 안 됨 → 19에서 위로 15까지 끌면 체크 안 된 19에서 시작 = 체크하기 (이미 된 줄은 그대로)
    await dragChk(19, 15)
    const a = await onIdx()
    await dragChk(3, 8) // 체크된 줄에서 시작 = 풀기
    const b = await onIdx()
    check('손가락으로 끌기: 지나간 줄 모두 체크 / 체크된 줄에서 시작하면 모두 풀기', a.length === 20 && b.length === 14 && !b.some((i) => i >= 3 && i <= 8) && (await txt('#goal-sum')).includes('외움 14/20'), `끈 뒤 ${a.length}개 → 푼 뒤 ${b.length}개 · ${await txt('#goal-sum')}`)
    await dragChk(3, 8)
    await page.locator('#list .row .chk').nth(19).click()
    check('다시 끌어 체크 · 하나 풀기 → 19/20', (await txt('#goal-sum')).includes('외움 19/20') && (await txt('#tab-n')) === '19', await txt('#goal-sum'))
  }
  // 외운 것 숨기기
  const visRows = () => page.locator('#list .row').evaluateAll((rs) => rs.filter((r) => r.offsetParent).map((r) => r.querySelector('.n').textContent))
  await page.click('#w-hidedone')
  check("'외운 것 숨기기' → 안 외운 1줄만 (번호 20 그대로)", (await visRows()).join() === '20' && (await page.locator('#w-hidedone').getAttribute('aria-pressed')) === 'true' && (await st()).hideDone === true, (await visRows()).join())
  await page.locator('#list .row .chk').nth(19).click()
  check('숨김 중 체크 → 잠깐 보였다가 사라짐', (await visRows()).join() === '20', (await visRows()).join())
  await page.waitForTimeout(900)
  check('다 외우면 목록 대신 안내', (await visRows()).length === 0 && (await txt('#count')).includes('모두 외웠어요'), await txt('#count'))
  await page.locator('#list .row .chk').nth(19).evaluate((b) => b.click())
  await page.click('#w-hidedone')
  check("다시 누르면 모두 보임", (await visRows()).length === 20 && (await st()).hideDone === false && !(await page.locator('#count').isVisible()))
  await page.locator('#list .row .chk').nth(19).click()
  check('체크는 기기에 저장 (체크한 날)', Object.keys((await st()).checked).length === 20 && Object.values((await st()).checked).every((d) => d === t0))
  await page.screenshot({ path: join(OUT, 'ipad-words-today.png') })
  await page.click('#w-test')

  // ---------- 복습: 오늘 외운 단어 ----------
  check("'체크한 단어 복습' → 복습 · 대상 '오늘 20'", (await page.locator('#home').isVisible()) && (await txt('#p-scope [aria-pressed="true"]')).startsWith('오늘') && (await txt('#h-today-n')) === '20' && (await txt('#h-start')) === '복습 시작 · 20장', await txt('#h-start'))
  check('외운 단어 20 · 잊을 때쯤 0 · 연속 0일', (await txt('#h-learned')) === '20' && (await txt('#h-due')) === '0' && (await txt('#h-streak')) === '0')
  check('진행 막대 (전체·일상·회의·건축·동사)', (await page.locator('#h-progress .prog').count()) === 5, (await txt('#h-progress')).split('\n').slice(0, 2).join(' '))
  {
    // 진행 숫자를 누르면 그 단어와 뜻 목록
    await page.click('#h-progress .prog:nth-child(1) button[data-k="done"]')
    const ens = await page.locator('#sheet-list li .en').allInnerTexts()
    const kos = await page.locator('#sheet-list li .ko').allInnerTexts()
    const want = first20 // 20개 체크 (자주 쓰는 순)
    check("진행 '외움 20' 누르면 그 20개 단어와 뜻", (await page.locator('#sheet').isVisible()) && (await txt('#sheet-t')) === '전체 · 외움 20개' && ens.map(plain).join('|') === want.join('|') && kos[0] === VOCAB.items[0].ko, `${await txt('#sheet-t')} · ${ens.slice(0, 3).map(plain).join(', ')} …`)
    await page.screenshot({ path: join(OUT, 'ipad-progress-sheet.png') })
    await page.click('#sheet-x')
    await page.click('#h-progress .prog:nth-child(2) button[data-k="total"]')
    const n1 = await page.locator('#sheet-list li').count()
    await page.locator('#sheet-body').evaluate((e) => (e.scrollTop = e.scrollHeight))
    await page.waitForTimeout(300)
    check("'전체' 숫자 → 그 묶음 단어 (나눠서 그림)", (await txt('#sheet-t')) === `일상 영어 ${VOCAB.counts.daily.toLocaleString('ko-KR')}개` && n1 === 150 && (await page.locator('#sheet-list li').count()) > 150, `${await txt('#sheet-t')} · 처음 ${n1}줄`)
    await page.keyboard.press('Escape')
    check('닫기 (Esc) · 0 은 못 누름', !(await page.locator('#sheet').isVisible()) && (await page.locator('#h-progress .prog:nth-child(1) button[data-k="learned"]').isDisabled()))
  }
  await page.screenshot({ path: join(OUT, 'ipad-home.png') })
  check('방향 기본 섞어서', (await txt('#p-dir [aria-pressed="true"]')) === '섞어서')
  await page.click('#p-dir button[data-v="en"]')
  await page.click('#h-start')
  const q = (await st()).session.queue
  const it0 = byKey.get(q[0])
  const cardEn = async () => plain(await page.locator('#c-q .c-en, #c-a .c-en').first().innerText())
  check('오늘 외운 20장 · 무작위 순서', q.length === 20 && [...q].sort().join('|') === [...first20].sort().join('|') && q.join('|') !== first20.join('|') && (await txt('#s-at')) === '1 / 20', q.slice(0, 4).join(', '))
  check('영어 → 한글: 앞면은 영어 + 발음기호', (await cardEn()) === it0.en && (!it0.ipa || (await txt('#c-q .c-ipa')) === `/${it0.ipa}/`) && (await page.locator('#c-a').innerText()) === '', `${await cardEn()} ${it0.ipa}`)
  check('카드가 뜨면 저절로 소리 (MP3)', (await lastPlayed()).endsWith(auOf(it0)), await lastPlayed())
  {
    const cb = await page.locator('#card').boundingBox()
    const ab = await page.locator('#answer').boundingBox()
    check('답 보기 전: 채점 단추는 카드 오른쪽에, 바로 누를 수 있음 · 답 보기 단추 없음', ab.x > cb.x + cb.width - 2 && Math.abs(ab.y - cb.y) < 4 && (await page.locator('#g-good').isEnabled()) && (await txt('#g-good-t')) === '1주 뒤' && (await page.locator('#s-reveal').count()) === 0, JSON.stringify({ cb, ab }))
    globalThis.__cardBox = cb
  }
  await page.screenshot({ path: join(OUT, 'ipad-card-front.png') })
  await page.click('#card')
  await page.waitForTimeout(250)
  const cardExBg = it0.ex ? await page.locator('#c-a .c-ex').evaluate((e) => getComputedStyle(e).backgroundColor) : 'rgb(227, 238, 252)'
  {
    const cb2 = await page.locator('#card').boundingBox()
    const cb = globalThis.__cardBox
    check('카드 크기 고정: 답을 봐도 카드 위치·크기 그대로', Math.abs(cb2.y - cb.y) < 1 && Math.abs(cb2.height - cb.height) < 1, `${cb.height} → ${cb2.height}`)
  }
  check('누르면 뜻 + 예문 (파란 바탕)', (await txt('#c-a .c-ko')) === it0.ko && cardExBg === 'rgb(227, 238, 252)', `${await txt('#c-a .c-ko')} · ${cardExBg}`)
  check('채점 단추: 다음에 언제', (await txt('#g-again-t')) === '조금 뒤' && (await txt('#g-hard-t')) === '내일' && (await txt('#g-good-t')) === '1주 뒤', [await txt('#g-again-t'), await txt('#g-hard-t'), await txt('#g-good-t')].join(' / '))
  await page.screenshot({ path: join(OUT, 'ipad-card-back.png') })
  await page.click('#g-good')
  check("'알아요' → 다음 카드", (await txt('#s-at')) === '2 / 20' && (await cardEn()) === q[1], `${await txt('#s-at')} ${await cardEn()}`)
  await page.click('#c-hint')
  await page.click('#g-again')
  let s = await st()
  check("'모름' → 4장 뒤에 다시", s.session.queue[6] === q[1] && s.session.queue.length === 21 && (await txt('#s-at')) === '3 / 21', `${await txt('#s-at')} · 7번째 ${s.session.queue[6]}`)
  check("'모름' → 카드 위에 '모름·애매 1'", (await page.locator('#s-wrong').isVisible()) && (await txt('#s-wrong-n')) === '1', await txt('#s-wrong'))
  await page.locator('#card').focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('2')
  check('키보드: 스페이스 답 보기 · 2 애매', (await txt('#s-at')) === '4 / 21', await txt('#s-at'))
  await page.click('#c-speak')
  check('🔊 듣기 → 지금 카드 소리', (await lastPlayed()).endsWith(auOf(byKey.get(q[3]))), await lastPlayed())
  await page.click('#c-star')
  check('카드 별표', (await txt('#c-star')) === '★')
  await page.reload()
  check('새로고침 → 복습하던 카드 그대로', (await page.locator('#study').isVisible()) && (await txt('#s-at')) === '4 / 21', await txt('#s-at'))
  s = await st()
  check(
    '기록: 간격 반복 단계',
    s.srs[q[0]].s === 3 && s.srs[q[0]].d === t0 + 7 && s.srs[q[1]].s === 0 && s.srs[q[2]].s === 1 && s.srs[q[2]].d === t0 + 1 && s.stars[q[3]] === 1 && s.log[String(t0)].n === 3,
    JSON.stringify([q[0], q[1], q[2]].map((k) => s.srs[k])),
  )
  await page.click('#s-quit')
  check('그만 → 오늘 본 3 · 연속 1일 · 복습 탭 19 (모름·애매 2 포함)', (await txt('#h-done')) === '3' && (await txt('#h-streak')) === '1' && (await txt('#tab-n')) === '19' && (await txt('#h-wrong-n')) === '2', `본 ${await txt('#h-done')} · 연속 ${await txt('#h-streak')} · 탭 ${await txt('#tab-n')}`)

  // ---------- 다음 날 ----------
  await page.evaluate(() => localStorage.setItem('vocab-coach:dayShift', '1'))
  await page.reload()
  check('다음 날: 2일차 = 21~40위', (await rowsEn()).join('|') === VOCAB.items.slice(20, 40).map((i) => i.en).join('|') && (await txt('#goal-sum')).includes('2일차'), (await rowsEn()).slice(0, 3).join(', '))
  await page.click('#d-prev')
  check('◀ 이전 → 어제(1일차) 단어 · 외움 20/20', (await rowsEn()).join('|') === first20.join('|') && (await txt('#goal-sum')) === '외움 20/20 · 1일차' && (await page.locator('#d-prev').isDisabled()), await txt('#goal-sum'))
  await page.click('#w-cal')
  const cell = (d) => page.locator(`#cal .cd[data-d="${d}"]`)
  check('월 보기: 어제는 다 외움(✓), 오늘은 0/20', (await page.locator('#cal').isVisible()) && (await cell(t0).getAttribute('class')).includes('full') && (await cell(t0 + 1).getAttribute('class')).includes('today') && (await cell(t0 + 1).innerText()).includes('0/20') && (await txt('#count')).includes('다 외운 날 1일'), `${await txt('#count')} · ${(await cell(t0).innerText()).replace(/\n/g, ' ')}`)
  await page.screenshot({ path: join(OUT, 'ipad-month.png') })
  await cell(t0 + 1).click()
  check('달력에서 날짜 누르면 그날 단어', (await page.locator('#list').isVisible()) && (await txt('#goal-sum')).includes('2일차') && (await txt('#d-label')).includes('오늘'), await txt('#goal-sum'))
  await page.click('#goalbox summary')
  await page.click('#goal button[data-v="5"]')
  check('목표 5개로 → 오늘부터 5개씩 (지난 날은 그대로)', (await rowsEn()).join('|') === VOCAB.items.slice(20, 25).map((i) => i.en).join('|') && (await txt('#goal-sum')).startsWith('외움 0/5 · 2일차') && (await txt('#tab-n')) === '2', `${await txt('#goal-sum')} · 탭 ${await txt('#tab-n')}`)
  await page.click('#d-next')
  const prevLen = (await rowsEn()).length
  await page.click('#d-prev')
  await page.click('#d-prev')
  check('내일은 26~30위, 어제는 그대로 20개', prevLen === 5 && (await rowsEn()).length === 20, `내일 ${prevLen}개 · 어제 ${(await rowsEn()).length}개`)
  await page.click('#d-today')
  await page.click('#goalbox summary')
  await page.click('.tabs button[data-view="today"]')
  check("다음 날: '오늘 외운 단어' 0 → 시작 못 함 · 잊을 때쯤 2 (모름·애매)", (await txt('#h-today-n')) === '0' && (await page.locator('#h-start').isDisabled()) && (await txt('#h-due')) === '2', `${await txt('#h-note')}`)
  {
    // 어제 · 이번 주(월요일부터) · 이번 달: 어제(t0) 체크한 20개가 들어가는지
    const t1 = t0 + 1
    const wk = t1 - ((new Date(t1 * 86400000).getUTCDay() + 6) % 7)
    const mo = t1 - new Date(t1 * 86400000).getUTCDate() + 1
    const want = { yest: 20, week: t0 >= wk ? 20 : 0, month: t0 >= mo ? 20 : 0 }
    const got = { yest: +(await txt('#h-yest-n')), week: +(await txt('#h-week-n')), month: +(await txt('#h-month-n')) }
    check(`대상 세분화: 어제 ${want.yest} · 이번 주 ${want.week} · 이번 달 ${want.month}`, JSON.stringify(got) === JSON.stringify(want), JSON.stringify(got))
    await page.click('#p-scope button[data-v="yest"]')
    check("'어제' → 20장 모두 (몇 장 고르기 없음)", (await txt('#h-start')) === '복습 시작 · 20장' && !(await page.locator('#revn-row').isVisible()))
    await page.click('#p-scope button[data-v="week"]')
    check("'이번 주' → 몇 장 고르기 보임", (await page.locator('#revn-row').isVisible()) && (await txt('#h-start')) === (want.week ? '복습 시작 · 20장' : '복습 시작'), await txt('#h-start'))
  }
  await page.click('#p-scope button[data-v="all"]')
  check("'지금까지 외운 단어 전체' 20 · 20장", (await txt('#h-all-n')) === '20' && (await page.locator('#revn-row').isVisible()) && (await txt('#h-start')) === '복습 시작 · 20장')
  await page.click('#h-due-b')
  check('잊을 때쯤 복습: 오래 밀린 것부터', (await st()).session.queue.join('|') === [q[1], q[2]].join('|'), (await st()).session.queue.join(', '))
  for (let i = 0; i < 2; i++) {
    await page.click('#c-hint')
    await page.click('#g-good')
  }
  check('다 하면 끝 화면', (await page.locator('#done').isVisible()) && (await txt('#done-stats')).includes('알아요 2'), (await txt('#done-stats')).replace(/\n/g, ' '))
  await page.screenshot({ path: join(OUT, 'ipad-done.png') })
  await page.click('#d-home')
  const afterDue = (await st()).srs[q[1]]
  check('잊을 때쯤 0 · 연속 2일', (await txt('#h-due')) === '0' && (await page.locator('#h-due-b').isDisabled()) && (await txt('#h-streak')) === '2')
  await page.click('#p-revn button[data-v="0"]')
  await page.click('#h-start')
  const qa = (await st()).session.queue
  check('전체 복습: 체크한 20장을 무작위로', qa.length === 20 && [...qa].sort().join('|') === [...first20].sort().join('|'), qa.slice(0, 3).join(', '))
  for (let i = 0; i < 20; i++) {
    await page.click('#c-hint')
    await page.click('#g-good')
  }
  const again = (await st()).srs[q[1]]
  check('같은 날 다시 복습해도 간격은 그대로', again.d === afterDue.d && again.s === afterDue.s && (await txt('#done-stats')).includes('알아요 20'), `${JSON.stringify(afterDue)} → ${JSON.stringify(again)}`)
  await page.click('#d-home')

  // ---------- 한글 → 영어 · 범위 · 10개 더 ----------
  await page.click('#p-scope button[data-v="today"]')
  await page.click('#p-dir button[data-v="ko"]')
  await page.click('.tabs button[data-view="words"]')
  await page.click('#goalbox summary')
  await page.selectOption('#p-group', 'daily')
  await page.selectOption('#p-pos', 'v')
  const seen = new Set(Object.keys((await st()).checked))
  const dvAll = VOCAB.items.filter((i) => i.g === 'daily' && i.p === 'v')
  check('범위 바꾸면 오늘부터 그 범위 1위부터', (await rowsEn()).join('|') === dvAll.slice(0, 5).map((i) => i.en).join('|') && (await txt('#goal-sum')).includes('일상 영어 · 동사'), await txt('#goal-sum'))
  await page.click('#goalbox summary')
  // 어제 체크한 단어를 오늘 다시 체크 → 오늘 외운 단어
  const dv = dvAll
  const ck = page.locator(`#list .row[data-en="${dv[0].en}"] .chk`)
  if (seen.has(dv[0].en)) await ck.click()
  await ck.click()
  await page.click('#w-test')
  await page.evaluate(() => (window.__played = []))
  await page.click('#h-start')
  const qIt = dv[0]
  check('한글 → 영어: 앞면은 뜻만, 소리 안 냄', (await txt('#s-at')) === '1 / 1' && (await txt('#c-q .c-ko')) === qIt.ko && (await page.locator('#card .c-en').count()) === 0 && !(await page.locator('#c-speak').isVisible()) && (await page.evaluate(() => window.__played.length)) === 0, `${await txt('#c-q')} (${qIt.en})`)
  await page.screenshot({ path: join(OUT, 'ipad-card-ko-front.png') })
  await page.click('#card')
  check('답 보기 → 영어 + 발음기호 + 소리', (await cardEn()) === qIt.en && (await page.locator('#c-a .c-ipa').isVisible()) && (await lastPlayed()).endsWith(auOf(qIt)), `${await cardEn()} · ${await lastPlayed()}`)
  await page.screenshot({ path: join(OUT, 'ipad-card-ko-back.png') })
  await page.click('#g-again')
  await page.click('#s-quit')
  // 처음에 '모름'한 카드(무작위)가 이 단어와 같으면 1개
  const hardWant = new Set([qIt.en, ...Object.entries((await st()).srs).filter(([, c]) => c.l > 0 && c.s < 4).map(([e]) => e)]).size
  check(`'자주 틀린 것' ${hardWant}개 · 별표 1개`, hardWant >= 1 && (await txt('#h-hard-n')) === String(hardWant) && (await txt('#h-star-n')) === '1', `틀린 ${await txt('#h-hard-n')} · 별표 ${await txt('#h-star-n')}`)
  await page.click('#p-dir button[data-v="mix"]')
  await page.click('#h-star')
  check('별표 카드만 공부', (await txt('#s-at')) === '1 / 1' && (await cardEn().catch(() => '')) !== null, await txt('#s-at'))
  await page.click('#s-quit')
  await page.evaluate(() => localStorage.removeItem('vocab-coach:dayShift'))
  await page.click('.tabs button[data-view="words"]')
  await page.click('#goalbox summary')
  await page.selectOption('#p-group', 'all')
  await page.selectOption('#p-pos', 'all')
  await page.click('#goalbox summary')

  // ================= 단어장: 전체 단어 =================
  await page.click('.tabs button[data-view="words"]')
  await page.click('#w-search')
  const count = () => page.locator('#count').innerText()
  const firstEn = async () => (await rowsEn())[0] ?? ''
  const type = async (s) => {
    await page.fill('#q', s)
    await page.waitForTimeout(60)
  }
  check('전체 단어 수', (await count()).startsWith(`${VOCAB.counts.total.toLocaleString('ko-KR')}개`), await count())
  check('자주 쓰는 순 1위가 맨 위', (await firstEn()) === VOCAB.items[0].en && VOCAB.items[0].r === 1, VOCAB.items.slice(0, 4).map((i) => `${rankLabel(i)} ${i.en}`).join(' · '))
  const withPos = VOCAB.items.filter((i) => i.p).length
  check('품사 자료', withPos >= VOCAB.items.length * 0.99, `${withPos} / ${VOCAB.items.length} · 동사 ${VOCAB.items.filter((i) => i.p === 'v').length}`)
  check('일상 영어 들어 있음', VOCAB.counts.daily > 500, `일상 영어 ${VOCAB.counts.daily}개 · 업무 ${VOCAB.counts.work}개`)
  const withSyl = VOCAB.items.filter((i) => i.syl).length
  const withIpa = VOCAB.items.filter((i) => i.ipa).length
  check('발음기호·강세 자료', withIpa >= VOCAB.items.length * 0.98 && withSyl >= VOCAB.items.length * 0.95, `발음기호 ${withIpa} · 강세 ${withSyl} / ${VOCAB.items.length}`)
  const hs = await page.locator('#list .row').evaluateAll((rs) => rs.slice(0, 60).map((r) => Math.round(r.getBoundingClientRect().height)))
  check('한 줄에 한 단어 (줄 높이가 모두 같음)', new Set(hs).size === 1, `줄 높이 ${[...new Set(hs)].join(', ')}px`)
  check('목록: 강세 음절 굵게', (await page.locator('#list .row').nth(1).locator('.st').count()) > 0, await page.locator('#list .row').nth(1).locator('.en').innerHTML())
  check('목록은 나눠 그림 (5천여 개를 한 번에 안 그림)', (await page.locator('#list .row').count()) <= 400, `${await page.locator('#list .row').count()}줄`)

  // --- 검색: 영어 ---
  await type('pile cap')
  check("영어 검색 'pile cap' → 첫 줄 pile cap", (await firstEn()) === 'pile cap', await firstEn())
  await type('pile caps')
  check("복수형 'pile caps' → pile cap", (await firstEn()) === 'pile cap', await firstEn())
  await type('SHOP DRAWING')
  check('대소문자 무시', (await firstEn()).toLowerCase() === 'shop drawing', await firstEn())
  await type('waterproof')
  const wp = await rowsEn()
  check("영어 검색 'waterproof' → 모두 waterproof 포함", wp.length > 0 && wp.every((t) => /waterproof/i.test(t + ' ' + (byKey.get(t).alt ?? []).join(' '))), `${wp.length}개, 첫 줄 ${wp[0]}`)
  check('찾은 글자 표시(<mark>)', (await page.locator('#list .row mark').count()) > 0)
  await type('con')
  const conE = (await rowsEn()).map((t) => idx.get(t))
  check("검색 결과도 자주 쓰는 순 ('con')", conE.length > 5 && conE.every((r, i) => i === 0 || conE[i - 1] < r), (await rowsEn()).slice(0, 5).join(', ') + ' …')

  // --- 검색: 한국어 ---
  await type('방수')
  const ko = (await rowsEn()).map((t) => byKey.get(t).ko)
  check("한국어 검색 '방수' → 모두 '방수' 포함", ko.length > 0 && ko.every((t) => t.includes('방수')), `${ko.length}개, 첫 줄 ${ko[0]}`)
  const spaced = VOCAB.items.find((i) => /^[가-힣]+ [가-힣]+$/.test(i.ko))
  await type(spaced.ko.replace(/ /g, ''))
  const ens = await rowsEn()
  check(`한국어 빈칸 무시 '${spaced.ko.replace(/ /g, '')}' → '${spaced.en}'`, ens.includes(spaced.en), ens.slice(0, 3).join(' / '))
  await type('없는말zzqq')
  check('없는 말 → 안내', (await count()) === '찾는 표현이 없어요.')

  // --- 검색 빠르기 ---
  await page.fill('#q', '')
  const times = await page.evaluate(async () => {
    const q = document.getElementById('q')
    const out = []
    for (const s of ['c', 'co', 'con', 'conc', 'concr', 'concre', 'concret', 'concrete', '콘', '콘크', '콘크리', '콘크리트']) {
      const t0 = performance.now()
      q.value = s
      q.dispatchEvent(new Event('input'))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      out.push(performance.now() - t0)
    }
    return out
  })
  const worst = Math.max(...times)
  check('글자 칠 때마다 결과 (가장 느린 것 < 100ms)', worst < 100, `가장 느림 ${worst.toFixed(1)}ms · 평균 ${(times.reduce((a, b) => a + b) / times.length).toFixed(1)}ms`)

  // --- 거르기 ---
  await page.fill('#q', '')
  await page.click('#f-toggle')
  await page.click('#s-group button[data-v="base"]')
  check('묶음 "회의 표현"', (await count()).startsWith(`${VOCAB.counts.base.toLocaleString('ko-KR')}개`), await count())
  await page.click('#s-group button[data-v="aec"]')
  check('묶음 "건축·공사"', (await count()).startsWith(`${VOCAB.counts.aec.toLocaleString('ko-KR')}개`), await count())
  await page.click('#s-group button[data-v="daily"]')
  check('묶음 "일상 영어"', (await count()).startsWith(`${VOCAB.counts.daily.toLocaleString('ko-KR')}개`) && (await firstEn()) === VOCAB.items.find((i) => i.g === 'daily').en, `${await count()} · 첫 줄 ${await firstEn()}`)
  await page.click('#s-group button[data-v="all"]')
  await page.click('#s-pos button[data-v="v"]')
  const nV = VOCAB.items.filter((i) => i.p === 'v').length
  const vRows = await rowsEn()
  check('품사 "동사"만', (await count()).startsWith(`${nV.toLocaleString('ko-KR')}개`) && vRows.every((e) => byKey.get(e).p === 'v'), `${await count()} · 첫 줄 ${await firstEn()}`)
  await page.click('#s-group button[data-v="daily"]')
  check('일상 영어 + 동사', (await count()).startsWith(`${VOCAB.items.filter((i) => i.p === 'v' && i.g === 'daily').length.toLocaleString('ko-KR')}개`) && (await count()).includes('일상 영어 · 동사'), `${await count()} · ${(await rowsEn()).slice(0, 4).join(', ')}`)
  await page.click('#s-group button[data-v="all"]')
  await page.click('#s-pos button[data-v="all"]')
  await page.click('#letters button[data-l="Z"]')
  const z = await rowsEn()
  check('첫 글자 Z', z.length > 0 && z.every((t) => /^z/i.test(t)), `${z.length}개 · ${await count()}`)
  await type('concrete')
  check('찾는 말을 치면 첫 글자는 무시', (await firstEn()).toLowerCase().includes('concrete'), await firstEn())
  await page.fill('#q', '')
  await page.waitForTimeout(60)
  check('지우면 고른 글자 Z 그대로', (await firstEn()).toLowerCase().startsWith('z'), await firstEn())
  await page.click('#letters button[data-l="Z"]')
  await page.click('#s-sort button[data-v="alpha"]')
  const sorted = (await rowsEn()).slice(0, 50)
  check('알파벳 순', sorted.every((t, i) => i === 0 || sorted[i - 1].localeCompare(t, 'en', { sensitivity: 'base' }) <= 0), sorted.slice(0, 4).join(', '))
  await page.click('#s-sort button[data-v="rank"]')
  check('다시 자주 쓰는 순', (await rowsEn()).slice(0, 5).join('|') === VOCAB.items.slice(0, 5).map((i) => i.en).join('|'))
  await page.click('#f-toggle')

  // --- 줄 누르기: 소리 · 예문 · 별표 ---
  await type('scupper')
  const scupper = VOCAB.items.find((i) => i.en === 'scupper')
  await page.locator('#list .row .line').first().click()
  await page.locator('#list .row.open .spk').click()
  check('🔊 누름 → MP3 소리 + 예문', (await lastPlayed()).endsWith(auOf(scupper)) && (await page.locator('#list .row.open .ex').innerText()).length > 5, (await page.locator('#list .row.open .ex').innerText()).replace(/\n/g, ' / '))
  await page.evaluate(() => {
    window.__playFail = true
    window.__spoken = []
  })
  await page.locator('#list .row.open .spk').click()
  await page.waitForTimeout(100)
  const sp = await page.evaluate(() => window.__spoken)
  check('파일을 못 틀면 음성 합성(en-US)으로', sp.length === 1 && sp[0].text === 'scupper' && sp[0].lang === 'en-US', JSON.stringify(sp))
  await page.evaluate(() => (window.__mute = true))
  await page.locator('#list .row.open .spk').click()
  await page.waitForTimeout(2800)
  check('그것도 안 되면 안내', await page.locator('#toast').isVisible(), (await txt('#toast')).slice(0, 50))
  await page.click('#toast')
  await page.evaluate(() => {
    window.__mute = false
    window.__playFail = false
  })
  await page.locator('#list .row.open .star').click()
  check('별표 → 줄에 ★', (await page.locator('#list .row .mk .m-star').count()) === 1)
  await page.fill('#q', '')
  await page.click('#f-toggle')
  await page.click('#s-mark button[data-v="star"]')
  check('"★ 별표" 거르기 (테스트에서 한 것 + 단어장)', (await count()).startsWith('2개'), `${await count()} ${await firstEn()}`)
  await page.click('#s-mark button[data-v="learning"]')
  const learning = Object.values((await st()).srs).filter((c) => c.s < 4).length
  check('"공부 중" 거르기', (await count()).startsWith(`${learning}개`) && (await page.locator('#list .row .m-learn').count()) === learning, `${await count()}`)
  await page.click('#s-mark button[data-v="any"]')
  await page.click('#f-toggle')
  await page.screenshot({ path: join(OUT, 'ipad-words-all.png') })

  // ================= 설정 =================
  await page.click('.tabs button[data-view="settings"]')
  check('판 번호 보임', /^판 \d{4}\.\d{2}\.\d{2}$/.test(await txt('#ver')), await txt('#ver'))
  await page.click('#set-rate button[data-v="0.8"]')
  check('천천히 → 0.8배로 틀기', (await page.evaluate(() => window.__played.at(-1).rate)) === 0.8)
  await page.click('#set-rate button[data-v="1"]')
  const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.click('#set-theme button[data-v="dark"]')
  const bgDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  check('어두운 화면', bgLight !== bgDark && bgDark === 'rgb(18, 22, 28)', `${bgLight} → ${bgDark}`)
  await page.uncheck('#set-ipa')
  await page.click('.tabs button[data-view="words"]')
  await page.locator('#list .row .line').first().click()
  check('발음기호 끄기', (await page.locator('#list .row.open').count()) === 1 && (await page.locator('#list .row .ipa').count()) === 0)
  await page.locator('#list .row .line').first().click()
  await page.click('.tabs button[data-view="settings"]')
  await page.check('#set-ipa')
  await page.click('#set-fs button[data-v="3"]')
  const fsz = await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
  check('글자 아주 크게', fsz === '24px', fsz)
  await page.screenshot({ path: join(OUT, 'ipad-settings-dark.png') })
  await page.click('#set-fs button[data-v="2"]')
  await page.click('#set-theme button[data-v="auto"]')

  // ================= 새 버전: 새로고침하면 바로 =================
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {})
  writeFileSync(distIndex, origIndex.replace('<title>단어장</title>', '<title>단어장 새판</title>'))
  await page.reload()
  check('화면 파일이 바뀌면 새로고침만으로 새 판 (저장본보다 새것 먼저)', (await page.title()) === '단어장 새판', await page.title())
  // 앱 파일(sw.js)이 바뀌면: 열려 있는 앱이 새 버전을 받고 저절로 다시 열림
  await page.evaluate(() => (window.__old = 1))
  writeFileSync(distSw, origSw.replace("const CACHE = '", "const CACHE = 'x"))
  await page.click('.tabs button[data-view="settings"]')
  let swReload = false
  try {
    await Promise.all([page.waitForEvent('load', { timeout: 15000 }), page.click('#ver-check')])
    swReload = (await page.evaluate(() => window.__old)) === undefined
  } catch {}
  check("'새 버전 확인' → 새 앱 파일 받고 저절로 다시 열림", swReload)
  writeFileSync(distIndex, origIndex)
  writeFileSync(distSw, origSw)
  await page.reload()

  // ================= 인터넷 없이 =================
  // 소리 모두 받기
  await page.click('.tabs button[data-view="settings"]')
  await page.click('#audio-dl')
  await page.waitForFunction(() => /모두 받음|실패/.test(document.getElementById('audio-dl').textContent), null, { timeout: 180000 }).catch(() => {})
  check("'소리 모두 받기'", (await txt('#audio-dl')).includes('모두 받음'), `${await txt('#audio-dl')} · ${await txt('#audio-info')}`)
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {})
  await ctx.setOffline(true)
  let offlineOk = false
  let offlineDetail = ''
  try {
    await page.reload({ waitUntil: 'load' })
    await page.click('.tabs button[data-view="words"]')
    if (await page.locator('#w-search').isVisible()) await page.click('#w-search')
    await page.fill('#q', 'formwork')
    await page.waitForTimeout(80)
    offlineDetail = `${await count()} · 첫 줄 ${await firstEn()}`
    offlineOk = (await firstEn()).startsWith('formwork')
  } catch (e) {
    offlineDetail = String(e).split('\n')[0]
  }
  check('인터넷 끊고 새로고침 → 그대로 열리고 찾기 됨', offlineOk, offlineDetail)
  const last = VOCAB.items.at(-1)
  const off = await page.evaluate(async (u) => {
    try {
      const r = await fetch(u)
      return `${r.status} ${(await r.arrayBuffer()).byteLength}B`
    } catch (e) {
      return String(e)
    }
  }, `./audio/${last.au}.mp3`)
  check('인터넷 없이 소리 파일', off.startsWith('200'), `${last.en}: ${off}`)
  const part = await page.evaluate(async (u) => {
    const r = await fetch(u, { headers: { Range: 'bytes=0-99' } })
    return `${r.status} ${r.headers.get('content-range')} ${(await r.arrayBuffer()).byteLength}B`
  }, `./audio/${last.au}.mp3`)
  check('Safari 식 부분 요청(Range) → 206', part.startsWith('206 bytes 0-99/') && part.endsWith(' 100B'), part)
  await ctx.setOffline(false)
  check('화면 오류 없음', errors.length === 0, errors.join(' | '))
  await ctx.close()

  // ================= 옛 판 기록 → 새 기록으로 옮기기 =================
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const [a, b, cc] = VOCAB.items.slice(10, 13).map((i) => i.en)
    await c.addInitScript(
      ([a, b, cc]) => {
        if (!sessionStorage.getItem('seeded')) {
          sessionStorage.setItem('seeded', '1')
          localStorage.setItem('vocab-coach:v1', JSON.stringify({ marks: { [a]: 'known', [b]: 'again' }, stars: { [cc]: 1 }, deck: { v: 3, keys: [a, b], pos: 1 }, dir: 'ko', fs: 3, theme: 'dark', rate: 1.2 }))
        }
      },
      [a, b, cc],
    )
    const p = await c.newPage()
    await p.goto(URL)
    // 단어 자료를 서버에서 받은 뒤에 기록을 옮김 → 옮겨질 때까지 기다림
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('vocab-coach:v1') || '{}').v === 2, null, { timeout: 15000 }).catch(() => {})
    const s2 = await p.evaluate(() => JSON.parse(localStorage.getItem('vocab-coach:v1')))
    const t = todayIn()
    check(
      "옛 기록: '외움' → 3일 뒤 복습, '다시' → 오늘 복습, 둘 다 '외운 단어'로, 별표·화면 설정 그대로",
      s2.v === 2 && s2.srs[a].s === 2 && s2.srs[a].d === t + 3 && s2.srs[b].d === t && s2.stars[cc] === 1 && s2.plan.dir === 'ko' && s2.fs === 3 && s2.theme === 'dark' && !s2.marks && !s2.deck && s2.checked[a] === t - 1 && s2.checked[b] === t - 1,
      `복습 ${await p.locator('#h-due').innerText()}장 · ${JSON.stringify(s2.srs)}`,
    )
    await p.click('.tabs button[data-view="today"]')
    check('옮긴 뒤 오늘 복습 1장', (await p.locator('#h-due').innerText()) === '1', await p.locator('#h-due').innerText())
    await c.close()
  }

  // ================= 모름 → 그 단어만 다시 복습 =================
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const ws = VOCAB.items.slice(20, 24).map((i) => i.en)
    const t = todayIn()
    await c.addInitScript(
      ([ws, t]) => {
        if (!sessionStorage.getItem('seeded')) {
          sessionStorage.setItem('seeded', '1')
          localStorage.setItem('vocab-coach:v1', JSON.stringify({ v: 2, scope: 'today', checked: Object.fromEntries(ws.map((w) => [w, t])) }))
        }
      },
      [ws, t],
    )
    const p = await c.newPage()
    const errs = []
    p.on('pageerror', (e) => errs.push(String(e)))
    await p.goto(URL)
    const tx = (sel) => p.locator(sel).innerText()
    const sget = () => p.evaluate(() => JSON.parse(localStorage.getItem('vocab-coach:v1')))
    const cur = async () => (await sget()).session?.queue[(await sget()).session.i]
    await p.click('.tabs button[data-view="today"]')
    check("처음엔 '오늘 모름·애매 다시' 0 · 눌리지 않음", (await tx('#h-wrong-n')) === '0' && (await p.locator('#h-wrong').isDisabled()), await tx('#h-wrong-n'))
    await p.click('#h-start')
    const grade = async (g) => { await p.click('#c-hint'); await p.click(`#g-${g}`); await p.waitForTimeout(30) }
    check("'모름' 없으면 칩 안 보임", !(await p.locator('#s-wrong').isVisible()))
    const w1 = await cur()
    await grade('again')
    check("'모름' → '모름·애매 1'", (await tx('#s-wrong')).replace(/\s+/g, ' ') === '모름·애매 1', await tx('#s-wrong'))
    const w2 = await cur()
    await grade('hard')
    check("'애매'도 더해짐 → '모름·애매 2'", (await tx('#s-wrong-n')) === '2' && (await p.locator('#s-wrong').isVisible()), await tx('#s-wrong'))
    await p.screenshot({ path: join(OUT, 'iphone-wrong-chip.png') })
    let guard = 0
    while ((await p.locator('#study').isVisible()) && guard++ < 20) await grade('good')
    check("끝 화면: '모름·애매만 다시 · 2장'", (await p.locator('#d-wrong').isVisible()) && (await tx('#d-wrong-n')) === '2', await tx('#d-wrong'))
    await p.screenshot({ path: join(OUT, 'iphone-wrong-done.png') })
    await p.click('#d-wrong')
    let s = await sget()
    check('모름·애매만 다시: 그 2장만', s.session.kind === 'wrong' && s.session.queue.length === 2 && [w1, w2].every((w) => s.session.queue.includes(w)) && (await tx('#s-at')) === '1 / 2', `${s.session.kind} · ${s.session.queue.join(', ')}`)
    check("다시 복습 중엔 '모름' 칩 숨김", !(await p.locator('#s-wrong').isVisible()))
    const k1 = await cur()
    await grade('hard')
    await grade('good')
    check("다시 복습: '애매'는 남고 '알아요'는 빠짐 → 끝 화면 1장", (await p.locator('#d-wrong').isVisible()) && (await tx('#d-wrong-n')) === '1' && JSON.stringify((await sget()).wrong.words) === JSON.stringify([k1]), await tx('#d-wrong'))
    await p.click('#d-home')
    check("남은 1 · 탭에 더해짐", (await tx('#h-wrong-n')) === '1' && Number(await tx('#tab-n')) >= 1, `모름 ${await tx('#h-wrong-n')} · 탭 ${await tx('#tab-n')}`)
    await p.click('.tabs button[data-view="words"]')
    await p.locator('#tab-n').click()
    const tabN = await tx('#tab-n')
    const grpN = await p.locator('.sgrp .sg-n').allInnerTexts()
    check('복습 탭 빨간 숫자 누르면 내역 (탭은 그대로) · 묶음 합 = 숫자', (await p.locator('#sheet').isVisible()) && (await tx('#sheet-t')) === `복습할 단어 ${tabN}개` && grpN.reduce((x, y) => x + Number(y), 0) === Number(tabN) && (await p.locator('#view-words').isVisible()), `${await tx('#sheet-t')} · ${grpN.join('+')}`)
    await p.screenshot({ path: join(OUT, 'iphone-badge-sheet.png') })
    await p.click('.sgrp[data-k="wrong"] .sg-go')
    check("내역에서 '다시 →' 누르면 그 단어만 복습", (await sget()).session?.kind === 'wrong' && (await p.locator('#study').isVisible()) && (await p.locator('#sheet').isHidden()))
    await p.click('#s-quit')
    await p.click('#h-wrong')
    s = await sget()
    check("메뉴 '오늘 모름·애매 다시' → 남은 1장", s.session.kind === 'wrong' && s.session.queue.length === 1 && (await tx('#s-at')) === '1 / 1', s.session.queue.join(', '))
    await p.click('#s-quit')
    await p.evaluate(() => localStorage.setItem('vocab-coach:dayShift', '1'))
    await p.reload()
    await p.click('.tabs button[data-view="today"]')
    check('다음 날엔 모름 목록 새로 시작', (await tx('#h-wrong-n')) === '0', await tx('#h-wrong-n'))
    check('모름 복습: 화면 오류 없음', errs.length === 0, errs.join(' | '))
    await c.close()
  }

  // ================= 애매는 늘 알아요보다 빨리 (같은 날 다시 볼 때도) =================
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const p = await c.newPage()
    await p.goto(URL)
    await p.waitForSelector('#list .row')
    const tx = (sel) => p.locator(sel).innerText()
    await p.locator('#list .row .chk').nth(0).click()
    await p.click('.tabs button[data-view="today"]')
    await p.click('#p-scope button[data-v="today"]')
    await p.click('#h-start')
    await p.click('#g-good') // 답을 보지 않고 바로 '알아요'
    check('답 보기 전에 바로 알아요 → 기록되고 끝 화면', (await p.locator('#done').isVisible()) && Object.keys((await p.evaluate(() => JSON.parse(localStorage.getItem('vocab-coach:v1')))).srs).length === 1)
    await p.click('#d-home')
    await p.click('#h-start')
    await p.click('#c-hint')
    check("같은 날 다시: 알아요 '1주 뒤'(그대로) · 애매 '내일'", (await tx('#g-good-t')) === '1주 뒤' && (await tx('#g-hard-t')) === '내일', `${await tx('#g-hard-t')} / ${await tx('#g-good-t')}`)
    await p.click('#g-hard')
    const s = await p.evaluate(() => JSON.parse(localStorage.getItem('vocab-coach:v1')))
    const card = Object.values(s.srs)[0]
    check('같은 날 애매 → 1단계(내일)로 기록', card.s === 1 && card.d === card.ld + 1, JSON.stringify(card))
    await p.evaluate((card) => {
      // 1주 단계(3) 카드가 며칠 뒤 나왔을 때: 애매 = 3일 뒤, 알아요 = 2주 뒤
      const st = JSON.parse(localStorage.getItem('vocab-coach:v1'))
      const k = Object.keys(st.srs)[0]
      st.srs[k] = { ...card, s: 3, ld: card.ld - 7, d: card.ld }
      st.session = null
      localStorage.setItem('vocab-coach:v1', JSON.stringify(st))
    }, card)
    await p.reload()
    await p.click('.tabs button[data-view="today"]')
    await p.click('#h-due-b')
    await p.click('#c-hint')
    check("1주 단계 카드: 애매 '3일 뒤' · 알아요 '2주 뒤'", (await tx('#g-hard-t')) === '3일 뒤' && (await tx('#g-good-t')) === '2주 뒤', `${await tx('#g-hard-t')} / ${await tx('#g-good-t')}`)
    await c.close()
  }

  // ================= 주말: 새 단어 없이 복습만 (월요일 12/07 = 1일차) =================
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const p = await c.newPage()
    const errs = []
    p.on('pageerror', (e) => errs.push(String(e)))
    await p.goto(URL)
    await p.waitForSelector('#list .row')
    const tx = (sel) => p.locator(sel).innerText()
    const en = () => p.locator('#list .row').evaluateAll((rs) => rs.map((r) => r.dataset.en))
    for (let i = 0; i < 3; i++) await p.locator('#list .row .chk').nth(i).click()
    const go = async (n) => {
      await p.evaluate((n) => localStorage.setItem('vocab-coach:dayShift', String(n)), n)
      await p.reload()
      await p.waitForSelector('#goal-sum')
    }
    await go(4)
    const gs = () => p.locator('#goal-sum').textContent()
    check('금요일 = 5일차 (81~100위)', (await gs()).includes('5일차') && (await en()).join('|') === VOCAB.items.slice(80, 100).map((i) => i.en).join('|'), `${await gs()} · ${(await en())[0]}`)
    await p.click('#d-next')
    check('토요일: 새 단어 없음 · 주말 안내 · 섞기·가리기·아래 복습 단추 숨김', (await p.locator('#list .row').count()) === 0 && (await tx('#goal-sum')).startsWith('주말 · 복습만') && (await p.locator('#list .wkend').isVisible()) && (await p.locator('#w-shuf').isHidden()) && (await p.locator('#hide').isHidden()) && (await p.locator('#w-foot').isHidden()), await tx('#goal-sum'))
    await go(6)
    await p.screenshot({ path: join(OUT, 'iphone-weekend.png') })
    await p.click('#go-rev')
    check("일요일 '이번 주 복습하기' → 복습 탭 · 금주(월~일) 3장", (await p.locator('#view-today').isVisible()) && (await p.locator('#p-scope button[data-v="week"]').getAttribute('aria-pressed')) === 'true' && (await tx('#h-week-n')) === '3' && (await tx('#h-yest-l')) === '금·주말', `${await tx('#h-week-n')} · ${await tx('#h-yest-l')}`)
    await go(7)
    check('다음 월요일 = 6일차 (101~120위, 주말 건너뜀)', (await gs()).includes('6일차') && (await en()).join('|') === VOCAB.items.slice(100, 120).map((i) => i.en).join('|'), `${await gs()} · ${(await en())[0]}`)
    await p.click('#w-cal')
    const wkCells = await p.locator('#cal .cd[data-d]').evaluateAll((cs) => cs.filter((c) => [0, 6].includes(new Date(+c.dataset.d * 864e5).getUTCDay())).map((c) => c.disabled))
    check('달력: 토·일요일 칸은 비어 있음', wkCells.length > 0 && wkCells.every(Boolean))
    check('주말: 화면 오류 없음', errs.length === 0, errs.join(' | '))
    await c.close()
  }

  // ================= 에어포트 다이어리 단어 (월요일 다이어리 → 그날 월요일) · 카드에서 방향 바꾸기 =================
  {
    const fx = JSON.parse(readFileSync(join(root, 'e2e/kd-fixture.json'), 'utf8'))
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await c.addInitScript((fx) => {
      // 앱의 '오늘'을 이번(또는 다음) 월요일로 옮기고, 다이어리도 그 월요일 날짜로 → 그날 바로 보여야 함 (시작일 없는 구독자)
      const d = new Date()
      const n = Math.floor((d.getTime() - d.getTimezoneOffset() * 60000 - 3 * 3600000) / 86400000)
      const shift = (1 - ((n + 4) % 7) + 7) % 7
      localStorage.setItem('vocab-coach:dayShift', String(shift))
      fx.days[0].date = new Date((n + shift) * 86400000).toISOString().slice(0, 10)
      localStorage.setItem('vocab-coach:kdTest', JSON.stringify(fx))
    }, fx)
    const p = await c.newPage()
    const errs = []
    p.on('pageerror', (e) => errs.push(String(e)))
    await p.goto(URL)
    await p.waitForSelector('#list .row')
    const tx = (sel) => p.locator(sel).innerText()
    const kd = fx.days[0].items
    const rows = () => p.evaluate(() => [...document.querySelectorAll('#list > li')].map((r) => (r.classList.contains('kdh') ? 'H' : r.dataset.en)))
    const r0 = await rows()
    const mainEn = new Set(VOCAB.items.map((i) => i.en))
    check('다이어리: 월요일 다이어리가 그날 20개 아래에 제목 줄 + 10개 (21~30번) · 외움 0/30',
      r0.length === 31 && r0[20] === 'H' && r0.slice(21).join('|') === kd.map((i) => i.en).join('|') && (await tx('#goal-sum')).startsWith('외움 0/30') && (await tx('#list .kdh')).includes('Day 14') && (await tx('#list .row:nth-child(22) .n')) === '21',
      `${r0.length}줄 · ${await tx('#list .kdh')} · ${await tx('#goal-sum')}`)
    const only = kd.find((i) => !mainEn.has(i.en) && i.ex)
    const row = p.locator(`#list .row[data-en="${only.en}"]`)
    await row.locator('.line .en').click()
    const det = await row.locator('.detail').innerText()
    check('다이어리 단어를 열면 다이어리 뜻·예문 · "다이어리 Day 14" 표시', det.includes(only.ko) && det.includes('다이어리 Day 14') && det.includes('에어포트 다이어리') && (await row.locator('.detail .ex b').count()) > 0, det.replace(/\n+/g, ' | ').slice(0, 160))
    await row.locator('.line .en').click()
    const dup = kd.find((i) => mainEn.has(i.en))
    if (dup) check('원래 단어장에도 있는 표현은 다이어리 뜻으로 보임', (await p.locator(`#list .row[data-en="${dup.en}"] .line .ko`).innerText()).includes(dup.ko.split(',')[0]), dup.en)
    await p.click('#w-shuf')
    const r1 = await rows()
    check('섞어도 다이어리 단어는 아래 묶음 안에서만', r1[20] === 'H' && [...r1.slice(21)].sort().join('|') === [...kd.map((i) => i.en)].sort().join('|') && r1.slice(0, 20).every((e) => !kd.some((k) => k.en === e) || mainEn.has(e)))
    await p.click('#w-shuf')
    await p.locator('#list .row .chk').nth(20).click()
    check('다이어리 단어도 체크 → 외움 1/30', (await tx('#goal-sum')).startsWith('외움 1/30'))
    await p.click('#d-next')
    check('다이어리가 없는 날은 20개만', (await rows()).length === 20 && !(await rows()).includes('H'))
    await p.click('#d-today')
    await p.click('.tabs button[data-view="today"]')
    const prog = await p.locator('#h-progress .prog', { hasText: '에어포트 다이어리' }).innerText()
    check('복습 탭 진행에 에어포트 다이어리 줄 (전체 10)', /전체\s*10/.test(prog), prog.replace(/\n/g, ' '))
    // 카드에서 방향 바꾸기
    await p.click('.tabs button[data-view="words"]')
    for (let i = 0; i < 3; i++) await p.locator('#list .row .chk').nth(i).click()
    await p.click('.tabs button[data-view="today"]')
    await p.click('#p-dir button[data-v="en"]')
    await p.click('#h-start')
    check('카드 화면에 방향 단추 (지금 방향 표시)', (await p.locator('#s-dir').isVisible()) && (await p.locator('#s-dir button[aria-pressed="true"]').innerText()) === '영어 → 한글' && (await p.locator('#c-q .c-en').count()) === 1)
    await p.click('#s-dir button[data-v="ko"]')
    const st2 = await p.evaluate(() => JSON.parse(localStorage.getItem('vocab-coach:v1')))
    check("카드에서 '한글 → 영어' → 지금 카드가 한글 문제로 · 복습 홈 방향도 같이", (await p.locator('#c-q .c-ko').count()) === 1 && st2.plan.dir === 'ko' && (await p.locator('#p-dir button[data-v="ko"]').getAttribute('aria-pressed')) === 'true')
    await p.screenshot({ path: join(OUT, 'iphone-card-dir.png') })
    await p.click('#c-hint')
    await p.click('#s-dir button[data-v="en"]')
    check('답을 본 뒤 바꾸면 지금 카드는 그대로 (다음 카드부터)', (await p.locator('#c-q .c-ko').count()) === 1 && (await p.locator('#g-good').isEnabled()))
    check('다이어리·방향: 화면 오류 없음', errs.length === 0, errs.join(' | '))
    await c.close()
  }

  // ================= 섞기 · 힌트의 ' (can't) =================
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } })
    const p = await c.newPage()
    const errs = []
    p.on('pageerror', (e) => errs.push(String(e)))
    await p.goto(URL)
    await p.waitForSelector('#list .row')
    const rows = () => p.evaluate(() => [...document.querySelectorAll('#list .row')].map((r) => [r.dataset.en, Number(r.querySelector('.n').textContent)]))
    const orig = VOCAB.items.slice(0, 20).map((i) => i.en)
    await p.click('#w-shuf')
    const a = await rows()
    check('섞기 → 같은 20개를 다른 순서로 · 번호는 단어를 따라감 · 단추 켜짐',
      a.map((r) => r[0]).join('|') !== orig.join('|') && [...a.map((r) => r[0])].sort().join('|') === [...orig].sort().join('|') && a.every(([en, n]) => orig[n - 1] === en) && (await p.locator('#w-shuf').getAttribute('aria-pressed')) === 'true',
      a.map((r) => r[1]).join(','))
    await p.locator('#list .row .chk').nth(2).click()
    check('섞은 채 체크해도 순서 그대로', (await rows()).map((r) => r[0]).join('|') === a.map((r) => r[0]).join('|'))
    await p.reload()
    await p.waitForSelector('#list .row')
    const b = await rows()
    check('새로 열어도 섞기 켜짐 (새로 섞음)', (await p.locator('#w-shuf').getAttribute('aria-pressed')) === 'true' && b.every(([en, n]) => orig[n - 1] === en))
    await p.click('#w-shuf')
    check('다시 누르면 원래 순서 1~20', (await rows()).map((r) => r[0]).join('|') === orig.join('|') && (await rows()).every(([, n], i) => n === i + 1))
    const apos = VOCAB.items.find((i) => /'/.test(i.en))
    await p.click('#w-search')
    await p.fill('#q', apos.en)
    await p.waitForTimeout(300)
    await p.click('#hide button[data-v="en"]').catch(() => {})
    const h = await p.locator('#list .row .en-h').first().evaluate((e) => [e.textContent, e.querySelectorAll('.bw').length])
    const words = apos.en.split(/[^\p{L}\p{N}'’]+/u).filter(Boolean)
    check(`힌트에 ' 가 깨지지 않음 (${apos.en})`, !h[0].includes('&') && !h[0].includes('#') && h[1] === words.length && h[0].replace(/\s/g, '') === words.map((w) => w[0]).join('') + apos.en.replace(/[\p{L}\p{N}'’\s]/gu, ''), JSON.stringify(h))
    check('섞기: 화면 오류 없음', errs.length === 0, errs.join(' | '))
    await c.close()
  }

  // ================= 폰 폭: 가로로 넘치지 않음 · 한 낱말은 한 줄 =================
  const phones = [
    { name: 'iPhone SE (320)', opt: { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
    { name: 'iPhone 13 mini (375)', opt: { viewport: { width: 375, height: 812 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
    { name: 'iPhone 15 (393)', opt: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
    { name: 'iPad mini 세로 (744)', opt: { viewport: { width: 744, height: 1133 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  ]
  const size = (i) => i.en.length + i.ko.length + (i.ipa || '').length + (i.ex || '').length
  const longest = [...VOCAB.items].sort((a, b) => size(b) - size(a))[0]
  // 띄어쓰기 없는 가장 긴 낱말 (하이픈 포함)
  const longWord = [...VOCAB.items].filter((i) => !/\s/.test(i.en)).sort((a, b) => b.en.length - a.en.length)[0]
  // 줄 수 세기 (글자 상자들의 서로 다른 윗줄 수)
  const linesOf = (p, sel) =>
    p.evaluate((sel) => {
      const el = document.querySelector(sel)
      if (!el) return -1
      const r = document.createRange()
      r.selectNodeContents(el)
      const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top / 4)))
      return tops.size
    }, sel)
  {
    // 홈 화면 앱(iPhone 13·14·15: 390×844, 위아래 안전 영역 빼면 약 763) · 글자 '크게'(기본) · 탭 막대(2026-12-16부터 위)에 가린 줄은 안 셈
    const c = await browser.newContext({ viewport: { width: 390, height: 763 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    const p = await c.newPage()
    await p.goto(URL)
    await p.waitForSelector('#list .row')
    const fit = async () => p.evaluate(() => [...document.querySelectorAll('#list .row')].filter((r) => { const b = r.getBoundingClientRect(); const f = document.getElementById('w-foot'); const tb = document.querySelector('.tabbar').getBoundingClientRect(); const lim = Math.min(tb.top > innerHeight / 2 ? tb.top : innerHeight, f.hidden ? Infinity : f.getBoundingClientRect().top + 1); return b.top >= (tb.top > innerHeight / 2 ? 0 : tb.bottom) && b.bottom <= lim }).length)
    const nToday = await fit()
    const foot = await p.evaluate(() => ({ btm: document.getElementById('w-test').getBoundingClientRect().bottom, tab: ((t) => (t.top > innerHeight / 2 ? t.top : innerHeight))(document.querySelector('.tabbar').getBoundingClientRect()), scroll: document.documentElement.scrollHeight - innerHeight }))
    note("iPhone: 20단어 + '체크한 단어 복습' 이 스크롤 없이 한 화면에", nToday >= 20 && foot.btm <= foot.tab && foot.scroll <= 1, JSON.stringify(foot))
    await p.screenshot({ path: join(OUT, 'iphone-words-today.png') })
    await p.click('#w-search')
    const nAll = await fit()
    await p.screenshot({ path: join(OUT, 'iphone-words-all.png') })
    note('iPhone 한 화면에 20단어 (오늘의 단어)', nToday >= 20, `오늘의 단어 ${nToday}줄 · 전체 단어 ${nAll}줄 보임`)
    await c.close()
  }
  for (const ph of phones) {
    for (const fs of [2, 3]) {
      const c = await browser.newContext(ph.opt)
      await c.addInitScript(audioStub)
      await c.addInitScript(
        ([fs, keys, t]) => {
          if (!localStorage.getItem('vocab-coach:v1'))
            localStorage.setItem('vocab-coach:v1', JSON.stringify({ v: 2, fs, plan: { group: 'all', ps: 'all', perDay: 20, dir: 'en' }, session: { kind: 'more', day: t, queue: keys, i: 0, stats: { again: 0, hard: 0, good: 0 } } }))
        },
        [fs, [longest.en, longWord.en], todayIn()],
      )
      const p = await c.newPage()
      await p.goto(URL)
      const over = []
      const measure = async (where) => {
        const r = await p.evaluate(() => {
          const W = document.documentElement.clientWidth
          const bad = []
          for (const el of document.querySelectorAll('body *')) {
            const b = el.getBoundingClientRect()
            if (b.width === 0 || b.height === 0) continue
            if (b.right > W + 0.5 || b.left < -0.5) bad.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${el.className}`)
          }
          return { sw: document.documentElement.scrollWidth, W, bad: bad.slice(0, 3) }
        })
        if (r.sw > r.W || r.bad.length) over.push(`${where}: 폭 ${r.sw}/${r.W} ${r.bad.join(',')}`)
      }
      await measure('카드 앞 (가장 긴 표현)')
      await p.click('#c-hint')
      await measure('카드 뒤 (예문)')
      if (fs === 3 && ph.opt.viewport.width === 375) await p.screenshot({ path: join(OUT, 'phone-375-card-xl.png') })
      await p.click('#g-good')
      const cardLines = await linesOf(p, '#c-q .c-en')
      const clipped = await p.evaluate(() => {
        const e = document.querySelector('#c-q .c-en')
        return e.scrollWidth > e.clientWidth + 1
      })
      if (fs === 3 && ph.opt.viewport.width === 320) await p.screenshot({ path: join(OUT, 'phone-320-longword-xl.png') })
      await p.click('#s-quit')
      await measure('테스트 처음 화면')
      await p.click('.tabs button[data-view="words"]')
      await measure('단어장 오늘의 단어')
      await p.click('#goalbox summary')
      await measure('목표·범위 펼침')
      await p.click('#goalbox summary')
      await p.locator('#list .row .line').first().click()
      await measure('줄 펼침 (예문)')
      await p.click('#w-search')
      await p.fill('#q', longWord.en)
      await p.waitForTimeout(60)
      await measure('전체 단어 (긴 낱말)')
      const rowLines = await linesOf(p, '#list .row .en')
      await p.fill('#q', '')
      await p.click('#f-toggle')
      await measure('거르기 펼침')
      await p.click('#f-toggle')
      if (fs === 3 && ph.opt.viewport.width === 375) await p.screenshot({ path: join(OUT, 'phone-375-words-xl.png') })
      await p.click('.tabs button[data-view="settings"]')
      await measure('설정')
      check(`폰 폭 넘침 없음: ${ph.name} · 글자 ${['작게', '보통', '크게', '아주 크게'][fs]}`, over.length === 0, over.join(' | ') || `가장 긴 카드 "${longest.en}"`)
      check(`한 낱말은 한 줄: ${ph.name} · 글자 ${['작게', '보통', '크게', '아주 크게'][fs]}`, cardLines === 1 && !clipped && rowLines === 1, `"${longWord.en}" 카드 ${cardLines}줄${clipped ? ' (잘림)' : ''} · 목록 ${rowLines}줄`)
      await c.close()
    }
  }
} catch (e) {
  check('시험 도중 오류', false, String(e).split('\n').slice(0, 3).join(' '))
} finally {
  writeFileSync(distIndex, origIndex)
  writeFileSync(distSw, origSw)
  await browser.close()
  server.kill()
}

const fail = results.filter((r) => !r.ok)
console.log(`\n${results.length - fail.length} / ${results.length} 통과${fail.length ? ' — 실패: ' + fail.map((f) => f.name).join(', ') : ''}`)
process.exit(fail.length ? 1 : 0)
