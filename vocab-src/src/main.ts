import './styles.css'
import { setOnNewData } from './remote'
import { ACCESS, paceStart, items, itemsAlpha, byEn, counts as dataCounts, source, letters, levels, search, stressHtml, exampleHtml, GROUP_LABEL, POS_LABEL, rankLabel, kdFor, kdSet, kdDays, isWeekend, prevWeekday, workDays, type Item } from './data'
import { state, save, toggleStar, toggleCheck, clearRecords, today, type GroupSel, type PosSel, type Dir, type SessionKind, type Hide, type Scope } from './store'
import { answer, current, dueList, hardList, nextLabel, startSession, status, streak, counts, dayItems, firstDay, lastDay, changePlan, checkedAll, checkedIn, scopeLimited, checkedTodayLeft, wrongToday, badgeParts, dayNum, type Grade } from './srs'
import { play, preload, onSpeakFail, audioUrl } from './speech'
import { JA, WL, WORD, AUDIO_CACHE, toHira } from './lang'

declare const __BUILD__: string

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const fmt = (n: number) => n.toLocaleString('ko-KR')
const NBH = '‑'
const SPK_SVG = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6.5 9H3.5v6h3L11 19z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>'

/* ---------------- 화면 설정 (글자 크기·밝기) ---------------- */
const FS = [16, 18, 21, 24]
function applyLook(): void {
  const root = document.documentElement
  root.style.setProperty('--fs', FS[state.fs] + 'px')
  root.dataset.theme = state.theme
  const dark = state.theme === 'dark' || (state.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#12161C' : '#FFF4EB')
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyLook)
// 2026-12-16 다꾸: 말N말 본 화면의 글꼴(Pretendard · Jua)을 같이 씀 (빌드에 넣지 않고 ../fonts/ 를 그대로)
if (!document.querySelector('link[data-kdfont]')) {
  const l = document.createElement('link')
  l.rel = 'stylesheet'
  l.href = new URL(JA ? '../../fonts/fonts.css' : '../fonts/fonts.css', location.href).href
  l.dataset.kdfont = '1'
  document.head.appendChild(l)
}
applyLook()

/* ---------------- 탭 ---------------- */
type View = 'words' | 'today' | 'settings'
let view: View = 'words'
function show(v: View): void {
  view = v
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.view === v))
  for (const s of document.querySelectorAll<HTMLElement>('.view')) s.hidden = s.id !== 'view-' + v
  if (v === 'today') renderToday()
  if (v === 'words') renderWords()
  if (v === 'settings') renderSettings()
  badge()
  window.scrollTo(0, 0)
}
/** 복습 탭 옆 숫자: 오늘 외웠는데 아직 복습 안 한 단어 + 잊을 때쯤 복습할 단어 + 오늘 모름·애매 단어 */
function badge(): void {
  const p = badgeParts()
  const n = p.left.length + p.due.length + p.wrong.length
  $('tab-n').textContent = n > 99 ? '99+' : String(n)
  $('tab-n').hidden = n === 0
}
for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs button'))
  b.addEventListener('click', (e) => {
    // 빨간 숫자를 누르면 그 숫자의 내역 (탭은 그대로)
    if ((e.target as HTMLElement).closest('#tab-n')) openBadgeSheet()
    else show(b.dataset.view as View)
  })

/** 칩 묶음: 하나만 눌린 상태 */
function chips(id: string, value: string, onPick: (v: string) => void): void {
  const box = $(id)
  const paint = (v: string) => {
    for (const b of box.querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.v === v))
  }
  paint(value)
  box.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-v]')
    if (!b) return
    paint(b.dataset.v!)
    onPick(b.dataset.v!)
  })
}

/** 카드 영어는 한 줄로: 넘치면 글자를 줄임. 여러 낱말이라 그래도 넘치면 낱말 사이에서만 줄바꿈 (낱말 중간은 안 끊음) */
function fitWord(el: HTMLElement): void {
  el.classList.remove('multi')
  el.style.fontSize = ''
  const base = parseFloat(getComputedStyle(el).fontSize)
  const words = el.textContent!.trim().split(/\s+/).length
  const min = base * (words > 1 ? 0.62 : 0.32)
  let size = base
  while (el.scrollWidth > el.clientWidth + 1 && size > min) {
    size *= 0.92
    el.style.fontSize = size + 'px'
  }
  if (el.scrollWidth > el.clientWidth + 1 && words > 1) {
    el.classList.add('multi')
    el.style.fontSize = base * 0.8 + 'px'
  }
}

/* =====================================================================
   오늘 (간격 반복 공부)
   ===================================================================== */
let revealed = false
/** 이번 카드 방향 (섞어서이면 카드마다 정함) */
let cardDir: 'en' | 'ko' = 'en'
let cardKey = ''

function renderToday(): void {
  const ses = state.session
  // 날이 바뀌었으면 어제 하던 공부는 접음 (복습 카드는 그대로 남아 있음)
  if (ses && ses.day !== today()) state.session = null
  const it = current()
  const studying = !!state.session && !!it
  const finished = !!state.session && !it
  $('home').hidden = studying || finished
  $('study').hidden = !studying
  $('done').hidden = !finished
  if (studying) renderCard()
  else if (finished) renderDone()
  else renderHome()
}

const SCOPE_LABEL: Record<Scope, string> = { today: '오늘', yest: '어제', week: '이번 주에', month: '이번 달에', all: '지금까지' }
/** '어제' 칸: 화~토는 어제, 일·월요일은 금요일부터 어제까지 (주말엔 새 단어가 없으니) */
const yestLong = () => prevWeekday(today()) === today() - 1

function renderHome(): void {
  const due = dueList().length
  const SCOPES: Scope[] = ['today', 'yest', 'week', 'month', 'all']
  const cnt = Object.fromEntries(SCOPES.map((k) => [k, checkedIn(k).length])) as Record<Scope, number>
  const nAll = cnt.all
  const log = state.log[String(today())]
  $('h-streak').textContent = fmt(streak())
  $('h-done').textContent = fmt(log ? log.n + log.r : 0)
  $('h-learned').textContent = fmt(nAll)
  $('h-yest-l').textContent = yestLong() ? '어제' : '금·주말'
  for (const k of SCOPES) {
    $(`h-${k}-n`).textContent = fmt(cnt[k])
    $(`h-${k}-n`).classList.toggle('z', cnt[k] === 0)
  }
  $('h-due').textContent = fmt(due)
  paintChips('p-scope', state.scope)
  paintChips('p-revn', String(state.revN))
  paintChips('p-dir', state.plan.dir)
  const lim = scopeLimited(state.scope)
  $('revn-row').hidden = !lim
  const have = cnt[state.scope] ?? 0
  const n = lim && state.revN ? Math.min(state.revN, have) : have
  const start = $<HTMLButtonElement>('h-start')
  start.disabled = n === 0
  start.textContent = n ? `복습 시작 · ${fmt(n)}장` : '복습 시작'
  $('h-note').textContent = n
    ? `약 ${Math.max(1, Math.round(n * 0.15))}분`
    : nAll
      ? `${state.scope === 'yest' && !yestLong() ? '금요일부터 어제까지' : SCOPE_LABEL[state.scope]} 외웠다고 체크한 단어가 없어요. 다른 기간을 고르거나 단어장에서 ○ 를 눌러 체크하세요.`
      : '외웠다고 체크한 단어가 아직 없어요. 단어장에서 외운 단어 줄 끝의 ○ 를 눌러 체크하세요.'
  $<HTMLButtonElement>('h-due-b').disabled = due === 0
  const wn = wrongToday().length
  $('h-wrong-n').textContent = fmt(wn)
  $<HTMLButtonElement>('h-wrong').disabled = wn === 0
  const hard = hardList().length
  const stars = Object.keys(state.stars).filter((k) => byEn.has(k)).length
  $('h-hard-n').textContent = fmt(hard)
  $('h-star-n').textContent = fmt(stars)
  $<HTMLButtonElement>('h-hard').disabled = hard === 0
  $<HTMLButtonElement>('h-star').disabled = stars === 0
  // 진행 막대 (숫자를 누르면 그 단어 목록)
  $('h-progress').innerHTML = PROG_ROWS.map(([label, f], i) => {
    const c = counts(f)
    if (!c.total) return ''
    const pct = (n: number) => ((n / c.total) * 100).toFixed(2)
    const ck = items.filter((it) => f(it) && state.checked[it.en] !== undefined && status(it.en) !== 'learned').length
    const num = (k: ProgKind, n: number) => `<button class="num" data-i="${i}" data-k="${k}"${n ? '' : ' disabled'} aria-label="${label} ${PROG_LABEL[k]} ${n}개 보기">${fmt(n)}</button>`
    return `<div class="prog"><div class="prog-h"><span>${label}</span><small>외움 ${num('done', ck + c.learned)} · 익힘 ${num('learned', c.learned)} · 전체 ${num('total', c.total)}</small></div>
      <div class="pbar"><i class="l" style="width:${pct(c.learned)}%"></i><i class="m" style="width:${pct(ck)}%"></i></div></div>`
  }).join('')
}

/* ---------- 진행 숫자를 누르면: 그 단어와 뜻 목록 (아래에서 올라오는 판) ---------- */
type ProgKind = 'done' | 'learned' | 'total'
const PROG_LABEL: Record<ProgKind, string> = { done: '외움', learned: '익힘', total: '전체' }
const PROG_ROWS: [string, (it: Item) => boolean][] = [
  ['전체', () => true],
  [GROUP_LABEL.daily, (it) => it.g === 'daily'],
  ['회의 표현', (it) => it.g === 'base'],
  ['건축·공사', (it) => it.g === 'aec'],
  [GROUP_LABEL.kd, (it) => kdSet.has(it.en)],
  ['동사', (it) => it.p === 'v'],
]
let sheetItems: Item[] = []
let sheetShown = 0
function sheetMore(): void {
  const next = sheetItems.slice(sheetShown, sheetShown + 150)
  $('sheet-list').insertAdjacentHTML(
    'beforeend',
    next
      .map((it) => {
        const st = status(it.en)
        return `<li><span class="en" lang="${WL}">${esc(it.en).replace(/-/g, NBH)}</span><span class="ko">${esc(it.ko)}</span>${st === 'learned' ? '<i class="m-done" title="익힘">✓</i>' : ''}</li>`
      })
      .join(''),
  )
  sheetShown += next.length
}
function openSheet(i: number, k: ProgKind): void {
  const [label, f] = PROG_ROWS[i]
  sheetItems = items.filter((it) => {
    if (!f(it)) return false
    const st = status(it.en)
    return k === 'total' ? true : k === 'learned' ? st === 'learned' : st === 'learned' || state.checked[it.en] !== undefined
  })
  $('sheet-t').textContent = k === 'total' ? `${label === '전체' ? '전체 단어' : label} ${fmt(sheetItems.length)}개` : `${label} · ${PROG_LABEL[k]} ${fmt(sheetItems.length)}개`
  $('sheet-list').innerHTML = ''
  $('sheet-groups').hidden = true
  sheetShown = 0
  sheetMore()
  $('sheet').hidden = false
  document.body.classList.add('noscroll')
  $('sheet-body').scrollTop = 0
  $('sheet-x').focus()
}
/** 복습 탭 숫자 = 아래 세 묶음의 합. 묶음마다 단어 목록 + 바로 복습 */
const BADGE_GROUPS: [key: 'left' | 'due' | 'wrong', title: string, sub: string, go: string][] = [
  ['left', '오늘 외운 단어', '체크했는데 아직 복습 안 함', '복습'],
  ['due', '잊을 때쯤 복습', '다시 볼 때가 된 단어', '복습'],
  ['wrong', '오늘 모름·애매', '복습에서 모름·애매를 누른 단어', '다시'],
]
function openBadgeSheet(): void {
  const p = badgeParts()
  const n = p.left.length + p.due.length + p.wrong.length
  $('sheet-t').textContent = `복습할 단어 ${fmt(n)}개`
  sheetItems = []
  sheetShown = 0
  $('sheet-list').innerHTML = ''
  $('sheet-groups').innerHTML =
    `<p class="sg-note">복습 탭의 빨간 숫자 = 아래 단어를 모두 합친 수예요.</p>` +
    BADGE_GROUPS.filter(([k]) => p[k].length)
      .map(([k, title, sub, go]) => {
        const list = p[k]
        const rows = list
          .slice(0, 200)
          .map((it) => `<li><span class="en" lang="${WL}">${esc(it.en).replace(/-/g, NBH)}</span><span class="ko">${esc(it.ko)}</span></li>`)
          .join('')
        return `<section class="sgrp" data-k="${k}"><div class="sgrp-h"><div><b>${title} <span class="sg-n">${fmt(list.length)}</span></b><small>${sub}</small></div><button class="primary sg-go" data-k="${k}">${go} →</button></div><ul class="sheet-list">${rows}${list.length > 200 ? `<li class="sg-more">… ${fmt(list.length - 200)}개 더</li>` : ''}</ul></section>`
      })
      .join('')
  $('sheet-groups').hidden = false
  $('sheet').hidden = false
  document.body.classList.add('noscroll')
  $('sheet-body').scrollTop = 0
  $('sheet-x').focus()
}
$('sheet-groups').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button.sg-go')
  if (!b) return
  closeSheet()
  show('today')
  begin(b.dataset.k as 'left' | 'due' | 'wrong')
})
function closeSheet(): void {
  $('sheet').hidden = true
  document.body.classList.remove('noscroll')
}
$('h-progress').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button.num')
  if (b) openSheet(Number(b.dataset.i), b.dataset.k as ProgKind)
})
$('sheet-x').addEventListener('click', closeSheet)
$('sheet-bg').addEventListener('click', closeSheet)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('sheet').hidden) closeSheet()
})
// 아래로 내리면 더 붙임 (전체 4천여 개를 한 번에 그리지 않음)
new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && !$('sheet').hidden && sheetMore(), { root: $('sheet-body'), rootMargin: '600px' }).observe($('sheet-more'))

function begin(kind: SessionKind): void {
  if (!startSession(kind)) {
    toast(kind === 'star' ? '별표한 단어가 없어요. 단어장에서 줄을 눌러 ☆ 를 눌러 보세요.' : '지금은 복습할 단어가 없어요.')
    return
  }
  revealed = false
  cardKey = ''
  renderToday()
  window.scrollTo(0, 0)
}
$('h-start').addEventListener('click', () => begin(state.scope))
$('h-due-b').addEventListener('click', () => begin('due'))
$('h-hard').addEventListener('click', () => begin('hard'))
$('h-star').addEventListener('click', () => begin('star'))
$('h-wrong').addEventListener('click', () => begin('wrong'))
$('s-wrong').addEventListener('click', () => begin('wrong'))
$('d-wrong').addEventListener('click', () => begin('wrong'))
$('d-more').addEventListener('click', () => {
  state.session = null
  save()
  show('words')
})
$('d-home').addEventListener('click', () => {
  state.session = null
  save()
  renderToday()
  badge()
})
$('s-quit').addEventListener('click', () => {
  // 그만해도 답한 카드는 저장되어 있음. 같은 날 '시작'을 누르면 남은 카드부터
  state.session = null
  save()
  renderToday()
  badge()
})
// 복습 대상 · 장수 · 방향
chips('p-scope', state.scope, (v) => {
  state.scope = v as Scope
  save()
  renderHome()
})
chips('p-revn', String(state.revN), (v) => {
  state.revN = Number(v)
  save()
  renderHome()
})
chips('p-dir', state.plan.dir, (v) => {
  state.plan.dir = v as Dir
  save()
})
// 카드 화면에서도 방향 바꾸기: 답을 보기 전이면 지금 카드부터, 답을 봤으면 다음 카드부터
chips('s-dir', state.plan.dir, (v) => {
  state.plan.dir = v as Dir
  save()
  paintChips('p-dir', v)
  if (!revealed) {
    cardKey = ''
    renderToday()
  }
})

function cardTags(it: Item): string {
  return (
    `<span class="tag rank">${rankLabel(it)}</span>` +
    (it.p ? `<span class="tag pos-${it.p}">${POS_LABEL[it.p]}</span>` : '') +
    `<span class="tag ${it.g}">${GROUP_LABEL[it.g]}</span>` +
    lvTag(it) +
    (status(it.en) === 'new' ? '<span class="tag new">새 단어</span>' : '')
  )
}

/** 일본어: JLPT 급 태그 */
const lvTag = (it: Item) => (JA && it.lv ? `<span class="tag lv">N${it.lv}</span>` : '')
/** 일본어: 읽는 법(단어와 다를 때) · 한글 발음 */
function yomiHtml(it: Item, cls: string): string {
  if (!state.showIpa) return ''
  const kana = it.kana && it.kana !== it.en ? `<span lang="ja">${esc(it.kana)}</span>` : ''
  const kr = it.kr ? `<span class="kr">${esc(it.kr)}</span>` : ''
  return kana || kr ? `<div class="${cls} yomi-l">${kana}${kana && kr ? '<span class="sepd"> · </span>' : ''}${kr}</div>` : ''
}
/** 일본어: 단어·읽는 법과 다른 alt 만 */
const altJa = (it: Item) => (it.alt ?? []).filter((a) => a !== it.en && a !== it.kana)
function enBlock(it: Item): string {
  if (JA) {
    const alt = altJa(it)
    return `<div class="c-en" lang="ja">${esc(it.en)}</div>` + yomiHtml(it, 'c-ipa') + (alt.length ? `<div class="c-alt" lang="ja">${esc(alt.join(', '))}</div>` : '')
  }
  return (
    `<div class="c-en" lang="en">${stressHtml(it, true)}</div>` +
    (state.showIpa && it.ipa ? `<div class="c-ipa" lang="en">/${esc(it.ipa)}/</div>` : '') +
    (it.alt ? `<div class="c-alt">${esc(it.alt.join(', ')).replace(/-/g, NBH)}</div>` : '')
  )
}
/** 일본어 예문: 예문 → 읽는 법(작게) → 번역 */
function exJa(it: Item, cls: string): string {
  return `<div class="${cls}"><div lang="ja">${exampleHtml(it)}</div>${it.exKana ? `<div class="c-exkana" lang="ja">${esc(it.exKana)}</div>` : ''}<div class="c-exko">${esc(it.exKo ?? '')}</div></div>`
}
function exBlock(it: Item): string {
  if (JA) return it.ex ? exJa(it, 'c-ex') : ''
  return it.ex ? `<div class="c-ex"><div lang="en">${exampleHtml(it)}</div><div class="c-exko">${esc(it.exKo ?? '')}</div></div>` : ''
}

function renderCard(): void {
  const ses = state.session!
  const it = current()!
  const key = `${ses.i}:${it.en}`
  if (key !== cardKey) {
    // 새 카드: 방향 정하기 (섞어서이면 무작위, 새 단어는 처음엔 영어부터)
    cardKey = key
    revealed = false
    const d = state.plan.dir
    cardDir = d === 'mix' ? (status(it.en) === 'new' ? 'en' : Math.random() < 0.5 ? 'en' : 'ko') : d
    if (state.autoPlay && cardDir === 'en') play(it)
    preload(byEn.get(ses.queue[ses.i + 1] ?? ''))
  }
  paintChips('s-dir', state.plan.dir)
  const n = ses.queue.length
  $('s-at').textContent = `${fmt(Math.min(ses.i + 1, n))} / ${fmt(n)}`
  // 오늘 '모름'·'애매' 한 수 → 누르면 그 단어만 다시
  const wn = wrongToday().length
  $('s-wrong').hidden = ses.kind === 'wrong' || wn === 0
  $('s-wrong-n').textContent = fmt(wn)
  $('s-bar').style.width = `${(ses.i / n) * 100}%`
  $('c-tags').innerHTML = cardTags(it)
  const star = !!state.stars[it.en]
  $('c-star').textContent = star ? '★' : '☆'
  $('c-star').classList.toggle('on', star)
  $('c-star').setAttribute('aria-pressed', String(star))
  const card = $('card')
  card.classList.toggle('revealed', revealed)
  card.classList.toggle('dir-ko', cardDir === 'ko')
  if (cardDir === 'en') {
    $('c-q').innerHTML = enBlock(it)
    $('c-a').innerHTML = revealed ? `<div class="c-ko">${esc(it.ko)}</div>${exBlock(it)}` : ''
    $('c-hint').textContent = revealed ? '' : '뜻을 떠올려 보고 눌러서 확인'
  } else {
    $('c-q').innerHTML = `<div class="c-ko big">${esc(it.ko)}</div>`
    $('c-a').innerHTML = revealed ? enBlock(it) + exBlock(it) : ''
    $('c-hint').textContent = revealed ? '' : `${WORD}를 떠올려 보고 (소리 내 말해 보고) 눌러서 확인`
  }
  card.querySelectorAll<HTMLElement>('.c-en').forEach(fitWord)
  // 뜻→영어는 답을 보기 전에 소리로 답이 새지 않게 (자리는 그대로 — 아래 단추가 움직이지 않게)
  $('c-speak').style.visibility = cardDir === 'ko' && !revealed ? 'hidden' : ''
  // 채점 단추는 답을 보기 전에도 누를 수 있음 (바로 알면 바로 '알아요')
  for (const g of ['again', 'hard', 'good'] as Grade[]) $(`g-${g}-t`).textContent = nextLabel(it.en, g)
}

function reveal(): void {
  if (revealed || !current()) return
  revealed = true
  const it = current()!
  if (state.autoPlay && cardDir === 'ko') play(it)
  renderCard()
}
function grade(g: Grade): void {
  const it = current()
  if (!it) return
  answer(it.en, g)
  renderToday()
  badge()
  if ($('study').getBoundingClientRect().top < 0) window.scrollTo(0, 0)
}
$('card').addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('#c-star')) return
  if (!revealed) reveal()
})
$('g-again').addEventListener('click', () => grade('again'))
$('g-hard').addEventListener('click', () => grade('hard'))
$('g-good').addEventListener('click', () => grade('good'))
$('c-speak').addEventListener('click', () => {
  const it = current()
  if (it && !(cardDir === 'ko' && !revealed)) play(it)
})
$('c-star').addEventListener('click', () => {
  const it = current()
  if (!it) return
  toggleStar(it.en)
  renderCard()
})

function renderDone(): void {
  const s = state.session!
  const wn = wrongToday().length
  $('d-wrong').hidden = wn === 0
  $('d-wrong-n').textContent = fmt(wn)
  $('d-more').classList.toggle('primary', wn === 0)
  const log = state.log[String(today())]
  $('done-stats').innerHTML = `알아요 <b>${s.stats.good}</b> · 애매 <b>${s.stats.hard}</b> · 모름 <b>${s.stats.again}</b><br>오늘 본 카드 ${fmt(log ? log.n + log.r : 0)}장 · ${fmt(streak())}일 연속`
}

// iPad 키보드: 스페이스 답 보기 · 1 모름 · 2 애매 · 3 알아요 · S 듣기
document.addEventListener('keydown', (e) => {
  if (view !== 'today' || $('study').hidden || e.metaKey || e.ctrlKey || e.altKey) return
  const tag = (e.target as HTMLElement).tagName
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
  const k = e.key
  if ((k === ' ' || k === 'Enter') && !revealed) {
    e.preventDefault()
    reveal()
  } else if (k === '1' || k === '2' || k === '3') grade((['again', 'hard', 'good'] as Grade[])[Number(k) - 1])
  else if (k.toLowerCase() === 's') $('c-speak').click()
})

/* =====================================================================
   단어장: 오늘의 단어 / 전체 단어 — 한 줄에 한 단어 (줄을 누르면 자세히, 🔊 로 소리)
   ===================================================================== */
type MarkSel = 'any' | 'star' | 'new' | 'learning' | 'learned'
let sGroup: GroupSel = 'all'
$('s-group').querySelector<HTMLElement>('[data-v="kd"]')!.hidden = !kdDays.length
// 일본어: 회의 표현·건축·공사 묶음은 없음 → 거르기·범위에서 뺌
if (JA) {
  for (const v of ['base', 'aec']) $('s-group').querySelector<HTMLElement>(`[data-v="${v}"]`)!.hidden = true
  $('p-group').closest<HTMLElement>('.field')!.hidden = true
}
/** 일본어: JLPT 급 거르기 (0 = 모두) */
let sLv = 0
if (JA && levels.length > 1) {
  $('s-pos').insertAdjacentHTML(
    'afterend',
    `<div class="chips" id="s-lv" role="radiogroup" aria-label="JLPT 급"><button data-v="0" aria-pressed="true">모든 급</button>${levels.map((l) => `<button data-v="${l}" aria-pressed="false">N${l}</button>`).join('')}</div>`,
  )
  chips('s-lv', '0', (v) => {
    sLv = Number(v)
    renderWords()
  })
}
let sPos: PosSel = 'all'
let sMark: MarkSel = 'any'
let sLetter = ''
let results: Item[] = []
let shown = 0
const PAGE = 100
const q = $<HTMLInputElement>('q')
const list = $('list')
document.getElementById('kdv-load')?.remove()
const pGroup = $<HTMLSelectElement>('p-group')
const pPos = $<HTMLSelectElement>('p-pos')

function passMark(en: string, m: MarkSel): boolean {
  if (m === 'any') return true
  if (m === 'star') return !!state.stars[en]
  return status(en) === m
}

/** 가리기: 영어 / 뜻 단추. 하나만 켜지고, 켜진 것을 다시 누르면 모두 보임 */
function paintHide(): void {
  for (const b of $('hide').querySelectorAll<HTMLButtonElement>('button[data-v]')) b.setAttribute('aria-pressed', String(b.dataset.v === state.hide))
  $('blind').setAttribute('aria-pressed', String(state.blind))
  list.dataset.hide = state.hide
  list.dataset.blind = state.blind ? '1' : ''
  $('blind').classList.toggle('idle', state.hide === 'none')
}
const paintChips = (id: string, v: string) => {
  for (const b of $(id).querySelectorAll<HTMLButtonElement>('button[data-v]')) b.setAttribute('aria-pressed', String(b.dataset.v === v))
}
const optText = (sel: HTMLSelectElement) => (sel.options[sel.selectedIndex]?.text ?? '').replace(/ \(.*\)$/, '')

/* ---------- 날짜 ---------- */
const WD = '일월화수목금토'
/** day 번호 → 그날의 연·월·일·요일 */
function ymd(d: number): { y: number; m: number; dd: number; wd: number } {
  const t = new Date(d * 86400000)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), dd: t.getUTCDate(), wd: t.getUTCDay() }
}
const dayOf = (y: number, m: number, dd: number) => Math.floor(Date.UTC(y, m, dd) / 86400000)
/** 날짜별 단어의 원래 번호 (섞어도 번호는 그 단어를 따라감) */
let dayNo = new Map<string, number>()
/** 섞은 순서: 같은 날을 다시 그릴 때(체크·가리기 등)는 그대로, 섞기를 새로 켜면 새로 섞음 */
let shuf = { key: '', order: [] as string[] }
function shuffled(day: number, items: Item[]): Item[] {
  const key = `${day}:${items.map((i) => i.en).join('|')}`
  if (shuf.key !== key) {
    const a = items.map((i) => i.en)
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[a[i], a[j]] = [a[j], a[i]]
    }
    shuf = { key, order: a }
  }
  const pos = new Map(shuf.order.map((k, i) => [k, i]))
  return [...items].sort((x, y) => pos.get(x.en)! - pos.get(y.en)!)
}
/** 그날의 단어: 목표만큼(자주 쓰는 순) + 그 날짜의 에어포트 다이어리 단어 */
function wordsOf(d: number): Item[] {
  return [...dayItems(d), ...(kdFor(d)?.items ?? [])]
}
/** 단어장에서 보고 있는 날 (처음엔 오늘) */
let selDay = today()

function renderWords(): void {
  const allMode = state.wmode === 'all'
  const month = !allMode && state.wview === 'month'
  $('w-daybar').hidden = allMode
  $('w-all-bar').hidden = !allMode
  $('goalbox').hidden = allMode || month
  $('cal').hidden = !month
  list.hidden = month
  $('hide').hidden = month
  $('d-prog').hidden = allMode || month
  $('w-hidedone').hidden = month
  paintHide()
  paintHideDone()
  list.classList.toggle('numbered', !allMode)
  $('w-cal').setAttribute('aria-pressed', String(month))
  $('w-shuf').setAttribute('aria-pressed', String(state.shuffle))
  $('w-shuf').hidden = allMode || month
  $('w-cal').setAttribute('aria-label', month ? '날짜별 단어로' : '달력으로 보기')
  $('d-label').setAttribute('aria-label', month ? '날짜별 단어로' : '달력 열기')
  results = []
  if (month) renderMonth()
  else if (!allMode) {
    const t = today()
    selDay = Math.max(firstDay(), Math.min(selDay, Math.max(lastDay(), t)))
    const { m, dd, wd } = ymd(selDay)
    $('d-label').innerHTML = `${m + 1}월 ${dd}일 <span class="wd">${WD[wd]}</span>${selDay === t ? '<b class="today-b">오늘</b>' : ''}<i class="dl-c" aria-hidden="true">▾</i>`
    $('d-today').hidden = selDay === t
    $<HTMLButtonElement>('d-prev').disabled = selDay <= firstDay()
    $<HTMLButtonElement>('d-next').disabled = selDay >= lastDay()
    pGroup.value = state.plan.group
    pPos.value = state.plan.ps
    paintChips('goal', String(state.plan.perDay))
    results = wordsOf(selDay)
    dayNo = new Map(results.map((it, i) => [it.en, i + 1]))
    if (state.shuffle) {
      // 섞어도 다이어리 단어는 아래 묶음 안에서만 섞음
      const r = shuffled(selDay, results)
      results = [...r.filter((it) => it.g !== 'kd'), ...r.filter((it) => it.g === 'kd')]
    }
    const done = results.filter((i) => state.checked[i.en] !== undefined).length
    const range = [state.plan.group === 'all' ? '' : optText(pGroup), state.plan.ps === 'all' ? '' : optText(pPos)].filter(Boolean)
    const wkend = isWeekend(selDay)
    $('goal-sum').innerHTML = wkend
      ? '<b>주말 · 복습만</b><span class="nth"> · 새 단어 없음</span>'
      : `<b>${results.length ? `외움 ${fmt(done)}/${fmt(results.length)}` : '단어 없음'}</b><span class="nth"> · ${dayNum(selDay)}일차${range.length ? ' · ' + range.join(' · ') : ''}</span>`
    dayBar(done, results.length)
    $('count').textContent = results.length || wkend ? '' : ACCESS.free ? freeEmpty(selDay) : '이 범위의 단어를 모두 나눴어요. 범위를 바꿔 보세요.'
  } else {
    const query = q.value
    $('q-clear').hidden = !query
    const pool = (state.sort === 'alpha' ? itemsAlpha : items).filter(
      (it) => (sGroup === 'all' || (sGroup === 'kd' ? kdSet.has(it.en) : it.g === sGroup)) && (sPos === 'all' || it.p === sPos) && passMark(it.en, sMark) && (!sLv || it.lv === sLv) && (query.trim() || !sLetter || it.letter === sLetter),
    )
    results = search(query, pool, true)
    const before = results.length
    if (state.hideDone) results = results.filter((it) => state.checked[it.en] === undefined)
    const hiddenAll = before > 0 && !results.length
    const lab = (id: string) => $(id).querySelector('[aria-pressed="true"]')?.textContent ?? ''
    const sum = [lab('s-group'), lab('s-pos'), ...(JA && sLv ? [`N${sLv}`] : []), lab('s-mark'), lab('s-sort')].filter((x) => x && x !== '전체' && x !== '모든 품사' && x !== '모두')
    if (state.hideDone) sum.push('외운 것 숨김')
    if (sLetter && !query.trim()) sum.push(`${sLetter}…`)
    $('count').textContent = results.length ? `${fmt(results.length)}개 · ${sum.join(' · ')}` : hiddenAll ? `외운 단어만 ${fmt(before)}개 있어요. ‘외운 것 숨김’을 끄면 보여요.` : '찾는 표현이 없어요.'
  }
  $('count').hidden = !allMode && !month && results.length > 0
  list.innerHTML = ''
  shown = 0
  more()
  if (!allMode && !month) allDoneNote()
  const wk = !allMode && !month && isWeekend(selDay)
  $('w-shuf').hidden ||= wk
  $('hide').hidden ||= wk
  $('w-foot').hidden = wk
  if (wk)
    list.innerHTML = `<li class="wkend"><b>주말에는 새 단어 없이 복습만 해요</b><span>이번 주(월~${WD[ymd(selDay).wd]})에 외운 단어를 다시 보며 굳혀요.</span><button class="primary go-rev" id="go-rev">이번 주 복습하기 →</button>${lastKdBtn()}</li>`
}
/** 2.9.24 (오너: "최종 열었던 드라마 단어가 나와야되는건지는 모르겠지만 제안해줘"): 주말 안내에 '마지막으로 들은 드라마 Day N 표현 보기' (플레이어가 'kdp.lastDay' 에 적어 둠) */
function lastKd(): (typeof kdDays)[number] | null {
  if (JA) return null
  const n = Number(localStorage.getItem('kdp.lastDay') || 0)
  const d = n > 0 ? kdDays.find((k) => k.day === n) : undefined
  return d && d.dn <= Math.max(lastDay(), today()) ? d : null
}
function lastKdBtn(): string {
  const d = lastKd()
  return d ? `<button class="go-kd" id="go-kd">마지막으로 들은 드라마 Day ${d.day} 표현 보기</button>` : ''
}

/** 무료 구독: 다이어리 단어가 없는 평일의 안내 (Day 30 뒤의 날이면 유료 안내) */
function freeEmpty(d: number): string {
  const lastKd = kdDays.reduce((m, k) => Math.max(m, k.day), 0)
  const lastDn = kdDays.reduce((m, k) => Math.max(m, k.dn), -Infinity)
  const past = paceStart !== null ? workDays(paceStart, d) + 1 > ACCESS.freeKd : lastKd >= ACCESS.freeKd && d > lastDn
  return past
    ? `무료 단어장의 다이어리 단어는 Day ${ACCESS.freeKd}까지예요. Day ${ACCESS.freeKd + 1}부터의 다이어리 단어는 구독하면 받아요. 외운 단어는 복습 탭에서 계속 볼 수 있어요.`
    : '이날은 새 다이어리 단어가 없어요.'
}
/** 무료 구독: 목록 끝의 잠긴 줄 (유료에서 열리는 것). 체크·펼치기 없음 */
function lockRowHtml(): string {
  const L = ACCESS.locked
  if (!ACCESS.free || !L) return ''
  if (state.wmode === 'all') {
    if (!L.words || sGroup === 'kd') return ''
    return `<li class="lockrow" role="note"><span class="lk-i" aria-hidden="true">🔒</span> <span class="lk-t">업무·일상 단어 <b>${fmt(L.words)}개</b>는 구독 회원 전용이에요</span></li>`
  }
  if (state.wview === 'month' || isWeekend(selDay)) return ''
  return `<li class="lockrow" role="note"><span class="lk-i" aria-hidden="true">🔒</span> <span class="lk-t">${selDay === today() ? '오늘' : '이날'}의 업무·일상 단어 <b>${fmt(state.plan.perDay)}개</b></span> <span class="lk-p">— 구독 회원 전용</span></li>`
}
const paidToast = () => toast('🔒 구독 회원 전용이에요', 3000)

/** '외운 것 숨기기': 외운(체크한) 줄은 안 보임. 날짜별에서는 번호를 그대로 두려고 줄을 그리되 숨김 */
function paintHideDone(): void {
  const b = $('w-hidedone')
  b.setAttribute('aria-pressed', String(state.hideDone))
  b.querySelector('.hv')!.textContent = state.hideDone ? '숨김' : '숨기기'
  list.classList.toggle('hide-done', state.hideDone)
}
/** 그날 단어를 다 외웠는데 숨겨서 목록이 비면 안내 */
function allDoneNote(): void {
  const n = results.length
  const empty = state.hideDone && n > 0 && results.every((i) => state.checked[i.en] !== undefined)
  list.classList.toggle('all-hidden', empty)
  if (n) {
    $('count').hidden = !empty
    $('count').textContent = empty ? '이날 단어를 모두 외웠어요 🎉 ‘외운 것 숨김’을 끄면 다시 보여요.' : ''
  }
}

/** 그날 외운 만큼 채우는 얇은 막대 */
function dayBar(done: number, n: number): void {
  const bar = $('d-bar')
  bar.style.width = n ? `${(done / n) * 100}%` : '0'
  bar.classList.toggle('full', n > 0 && done === n)
}

/** 한 달 보기: 날마다 외운 수 (다 외운 날은 초록) */
function renderMonth(): void {
  const t = today()
  const { y, m } = ymd(selDay)
  const first = dayOf(y, m, 1)
  const last = dayOf(y, m + 1, 1) - 1
  const f = firstDay()
  const l = lastDay()
  $('d-label').innerHTML = (y === ymd(t).y ? `${m + 1}월` : `${y}년 ${m + 1}월`) + '<i class="dl-c up" aria-hidden="true">▾</i>'
  $('d-today').hidden = t >= first && t <= last
  $<HTMLButtonElement>('d-prev').disabled = first <= f
  $<HTMLButtonElement>('d-next').disabled = last >= l
  let fullDays = 0
  let doneSum = 0
  let wordSum = 0
  let cells = ''
  for (let k = 0; k < ymd(first).wd; k++) cells += '<span class="cd blank"></span>'
  for (let d = first; d <= last; d++) {
    const words = wordsOf(d)
    const done = words.filter((i) => state.checked[i.en] !== undefined).length
    const cls = !words.length ? 'out' : done === words.length ? 'full' : done ? 'part' : d < t ? 'miss' : ''
    if (words.length && d <= t) {
      wordSum += words.length
      doneSum += done
      if (done === words.length) fullDays++
    }
    cells += `<button class="cd ${cls}${d === t ? ' today' : ''}" data-d="${d}"${words.length ? '' : ' disabled'}><b>${ymd(d).dd}</b><small>${!words.length || (d > t && !done) ? '' : done === words.length ? '✓' : `${done}/${words.length}`}</small></button>`
  }
  $('cal').innerHTML = `<div class="cal-h">${[...WD].map((w) => `<span>${w}</span>`).join('')}</div><div class="cal-g">${cells}</div>`
  $('count').textContent = wordSum ? `오늘까지 외움 ${fmt(doneSum)}/${fmt(wordSum)} · 다 외운 날 ${fmt(fullDays)}일` : '날짜를 누르면 그날의 단어'
}

function highlight(text: string, query: string): string {
  const qq = query.trim().toLowerCase()
  const i = qq ? text.toLowerCase().indexOf(qq) : -1
  if (i < 0) return esc(text).replace(/-/g, NBH)
  return (esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + qq.length)) + '</mark>' + esc(text.slice(i + qq.length))).replace(/-/g, NBH)
}

function markOf(it: Item, todayMode: boolean): string {
  const star = state.stars[it.en] ? '<i class="m-star">★</i>' : ''
  if (todayMode) return star
  const st = status(it.en)
  return star + (st === 'learned' ? '<i class="m-done" title="익힘">✓</i>' : st === 'learning' ? '<i class="m-learn" title="공부 중">●</i>' : '')
}

/** 가리기 힌트: 낱말마다 첫 글자만 보이고 나머지는 밑줄 (go on → g_ o_). '가리기'를 켜면 첫 글자도 감춤 */
function hintHtml(text: string): string {
  // 낱말을 먼저 나누고 조각마다 HTML 이스케이프 (can't 의 ' 가 &#39; 로 바뀐 뒤 쪼개지지 않게)
  let out = ''
  let last = 0
  for (const m of text.matchAll(/[\p{L}\p{N}’']+/gu)) {
    const ch = [...m[0]]
    out += esc(text.slice(last, m.index)) + `<i class="bw" style="--n:${ch.length}"><b>${esc(ch[0])}</b><i class="bl"></i></i>`
    last = m.index! + m[0].length
  }
  return out + esc(text.slice(last))
}

function kdHead(d: number): string {
  const k = kdFor(d)
  if (!k) return ''
  return `<li class="kdh"><span class="kd-t">${JA ? '하루의 성지 여행' : '드라마 다이어리'} <b>Day ${k.day}</b></span><span class="kd-s">${esc(k.title_ko || k.title)}</span></li>`
}

function chkHtml(it: Item): string {
  const on = state.checked[it.en] !== undefined
  return `<button class="chk${on ? ' on' : ''}" aria-pressed="${on}" aria-label="외웠어요: ${esc(it.en)}"><i>${on ? '✓' : ''}</i></button>`
}

/** 일본어 목록 줄: 단어 + 읽는 법(단어와 다를 때, 작게) */
function rowJa(it: Item, query: string): string {
  const q2 = query.trim()
  // 긴 표현(드라마)은 줄에 읽기를 빼고 펼쳤을 때만 (뜻이 잘리지 않게)
  const y = state.showIpa && it.kana && it.kana !== it.en && [...it.en].length <= 6 ? `<small class="yomi">${q2 ? highlight(it.kana, toHira(q2)) : esc(it.kana)}</small>` : ''
  return (q2 ? highlight(it.en, q2) : esc(it.en)) + y
}
function rowHtml(it: Item, query: string, n: number, todayMode: boolean): string {
  return `<li class="row" data-en="${esc(it.en)}"><div class="line">${todayMode ? `<span class="n">${n}</span>` : ''}<span class="en" lang="${WL}">${JA ? rowJa(it, query) : query.trim() ? highlight(it.en, query) : stressHtml(it)}</span><span class="en-h" lang="${WL}" aria-hidden="true">${hintHtml(it.en)}</span><span class="ko">${highlight(it.ko, query)}</span><span class="ko-h" aria-hidden="true">${hintHtml(it.ko)}</span><span class="mk">${markOf(it, todayMode)}</span>${chkHtml(it)}</div></li>`
}

function detailHtml(it: Item): string {
  const star = !!state.stars[it.en]
  const st = status(it.en)
  const alt = JA ? altJa(it) : it.alt
  return `<div class="detail">
    ${JA ? yomiHtml(it, 'ipa') : state.showIpa && it.ipa ? `<div class="ipa" lang="en">/${esc(it.ipa)}/</div>` : ''}
    ${alt?.length ? `<div class="alt" lang="${WL}">${esc(alt.join(', ')).replace(/-/g, NBH)}</div>` : ''}
    <div class="ko-full">${esc(it.ko)}</div>
    ${!it.ex ? '' : JA ? exJa(it, 'ex') : `<div class="ex"><div lang="en">${exampleHtml(it)}</div><div class="c-exko">${esc(it.exKo ?? '')}</div></div>`}
    <div class="dfoot">
      <span class="meta"><span class="tag rank">${rankLabel(it)}</span>${it.p ? `<span class="tag pos-${it.p}">${POS_LABEL[it.p]}</span>` : ''}<span class="tag ${it.g}">${GROUP_LABEL[it.g]}</span>${lvTag(it)}${st === 'learned' ? '<span class="tag learned">✓ 익힘</span>' : st === 'learning' ? '<span class="tag learning">공부 중</span>' : ''}</span>
      <span class="dbtns"><button class="spk" aria-label="듣기: ${esc(it.en)}">${SPK_SVG}</button><button class="star${star ? ' on' : ''}" aria-label="별표" aria-pressed="${star}">${star ? '★' : '☆'}</button></span>
    </div>
  </div>`
}

function more(): void {
  if (shown < results.length) {
    const todayMode = state.wmode !== 'all'
    const query = todayMode ? '' : q.value
    const next = results.slice(shown, shown + PAGE)
    list.insertAdjacentHTML(
      'beforeend',
      next
        .map((it, k) => {
          // 날짜별: 다이어리 단어 묶음 앞에 제목 줄
          const prev = shown + k > 0 ? results[shown + k - 1] : undefined
          const head = todayMode && it.g === 'kd' && prev?.g !== 'kd' ? kdHead(selDay) : ''
          return head + rowHtml(it, query, dayNo.get(it.en) ?? shown + k + 1, todayMode)
        })
        .join(''),
    )
    shown += next.length
  }
  // 무료 구독: 다 그린 뒤 맨 끝에 잠긴 줄 하나
  if (shown >= results.length && !list.querySelector('.lockrow')) {
    const h = lockRowHtml()
    if (h) list.insertAdjacentHTML('beforeend', h)
  }
}
// 아래로 내리면 더 붙임 (5천여 개를 한 번에 그리지 않음)
new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && view === 'words' && more(), { rootMargin: '800px' }).observe($('more'))

// 2.9.24 주말 안내의 '마지막으로 들은 드라마 Day N 표현 보기' → 그 Day 가 나온 날의 단어
list.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('#go-kd')) return
  const d = lastKd()
  if (!d) return
  // 주말 안내 아래에 그 Day 표현을 바로 펼침 (날짜를 옮기지 않음: 새 기기는 단어장 시작일 앞의 날로 못 감)
  ;(e.target as HTMLElement).closest('#go-kd')!.remove()
  results = d.items
  dayNo = new Map(results.map((it, i) => [it.en, i + 1]))
  shown = results.length
  list.insertAdjacentHTML('beforeend', kdHead(d.dn) + results.map((it, i) => rowHtml(it, '', i + 1, true)).join(''))
})
// 주말 안내의 '이번 주 복습하기' → 복습 탭 (대상: 금주)
list.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('#go-rev')) return
  state.scope = 'week'
  save()
  show('today')
})

const goWords = (mode: 'today' | 'all') => {
  state.wmode = mode
  save()
  renderWords()
  window.scrollTo(0, 0)
}
$('w-search').addEventListener('click', () => {
  goWords('all')
  q.focus()
})
$('w-back').addEventListener('click', () => goWords('today'))
// 섞기: 켜면 그날 단어를 무작위 순서로 (번호는 그대로), 다시 누르면 원래 순서
$('w-shuf').addEventListener('click', () => {
  state.shuffle = !state.shuffle
  shuf.key = ''
  save()
  renderWords()
})
$('w-cal').addEventListener('click', () => {
  state.wview = state.wview === 'month' ? 'day' : 'month'
  save()
  renderWords()
})
// 이전 / 다음: 하루씩, 한 달 보기에서는 한 달씩
const step = (dir: number) => {
  if (state.wview === 'month') {
    const { y, m } = ymd(selDay)
    selDay = Math.max(firstDay(), Math.min(lastDay(), dayOf(y, m + dir, 1)))
  } else selDay += dir
  renderWords()
}
$('d-prev').addEventListener('click', () => step(-1))
$('d-next').addEventListener('click', () => step(1))
const toToday = () => {
  selDay = today()
  renderWords()
}
// 2026-12-16 (오너: "날짜를 누르면 달력이 나오면 좋겠어"): 날짜 글자 = 달력 열기/닫기 (오늘로는 [오늘] 단추)
$('d-label').addEventListener('click', () => {
  state.wview = state.wview === 'month' ? 'day' : 'month'
  save()
  renderWords()
})
$('d-today').addEventListener('click', toToday)
$('cal').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-d]')
  if (!b) return
  selDay = Number(b.dataset.d)
  state.wview = 'day'
  save()
  renderWords()
})
chips('goal', String(state.plan.perDay), (v) => {
  changePlan(state.plan.group, state.plan.ps, Number(v))
  selDay = today()
  renderWords()
})
const rangeChange = () => {
  changePlan(pGroup.value as GroupSel, pPos.value as PosSel, state.plan.perDay)
  selDay = today()
  renderWords()
}
pGroup.addEventListener('change', rangeChange)
pPos.addEventListener('change', rangeChange)
$('hide').addEventListener('click', (e) => {
  const t = e.target as HTMLElement
  // '가리기': 첫 글자 힌트도 감춤 (밑줄만). 영어·뜻을 고른 채로 켜고 끔
  if (t.closest('#blind')) state.blind = !state.blind
  else {
    const b = t.closest<HTMLButtonElement>('button[data-v]')
    if (!b) return
    const v = b.dataset.v as Hide
    state.hide = state.hide === v ? 'none' : v
  }
  save()
  paintHide()
})
$('w-hidedone').addEventListener('click', () => {
  state.hideDone = !state.hideDone
  save()
  if (state.wmode === 'all') renderWords()
  else {
    paintHideDone()
    allDoneNote()
  }
})
$('w-test').addEventListener('click', () => {
  state.scope = 'today'
  save()
  show('today')
})

let pending = 0
q.addEventListener('input', () => {
  cancelAnimationFrame(pending)
  pending = requestAnimationFrame(renderWords)
})
$('q-clear').addEventListener('click', () => {
  q.value = ''
  renderWords()
  q.focus()
})
$('f-toggle').addEventListener('click', () => {
  const f = $('filters')
  f.hidden = !f.hidden
  $('f-toggle').setAttribute('aria-expanded', String(!f.hidden))
})
chips('s-group', sGroup, (v) => {
  sGroup = v as GroupSel
  renderWords()
})
chips('s-pos', sPos, (v) => {
  sPos = v as PosSel
  renderWords()
})
chips('s-mark', sMark, (v) => {
  sMark = v as MarkSel
  renderWords()
})
chips('s-sort', state.sort, (v) => {
  state.sort = v as 'rank' | 'alpha'
  save()
  renderWords()
})
$('letters').innerHTML = letters.map((l) => `<button data-l="${l}" aria-pressed="false">${l}</button>`).join('')
$('letters').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-l]')
  if (!b) return
  sLetter = sLetter === b.dataset.l ? '' : b.dataset.l!
  for (const x of $('letters').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x.dataset.l === sLetter))
  renderWords()
})
/* ---------- 외웠어요 체크: 누르면 하나, 손가락으로 쭉 끌면 지나간 줄 모두 ---------- */
let kept: HTMLElement[] = []
/** 그 줄을 체크(on) 또는 풀기. 이미 그 상태면 그대로 */
function setCheck(row: HTMLElement, on: boolean): void {
  const en = row.dataset.en!
  if ((state.checked[en] !== undefined) === on) return
  toggleCheck(en)
  const b = row.querySelector<HTMLButtonElement>('.chk')!
  b.classList.toggle('on', on)
  b.setAttribute('aria-pressed', String(on))
  b.firstElementChild!.textContent = on ? '✓' : ''
  if (state.wmode !== 'all') {
    const keys = wordsOf(selDay)
    const done = keys.filter((k) => state.checked[k.en] !== undefined).length
    const gb = $('goal-sum').querySelector('b')
    if (gb) gb.textContent = `외움 ${fmt(done)}/${fmt(keys.length)}`
    dayBar(done, keys.length)
  }
  // '외운 것 숨김' 중이면 손을 뗄 때까지 남겨 두었다가 한꺼번에 사라짐 (끄는 동안 줄이 밀리지 않게)
  if (on && state.hideDone) {
    row.classList.add('keep')
    kept.push(row)
  }
  badge()
}
function fadeKept(): void {
  if (!kept.length) return
  const rows = kept
  kept = []
  for (const r of rows) r.classList.add('leaving')
  setTimeout(() => {
    for (const r of rows) {
      r.classList.remove('keep', 'leaving', 'open')
      r.querySelector('.detail')?.remove()
    }
    if (state.wmode !== 'all') allDoneNote()
  }, 650)
}
let drag: { on: boolean; x: number; last: HTMLElement } | null = null
list.addEventListener('pointerdown', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.chk')
  if (!b || (e.pointerType === 'mouse' && e.button !== 0)) return
  const row = b.closest<HTMLElement>('.row')!
  const r = b.getBoundingClientRect()
  // 처음 누른 줄의 반대 상태로 맞춤: 안 된 줄에서 시작하면 체크, 된 줄에서 시작하면 풀기
  drag = { on: state.checked[row.dataset.en!] === undefined, x: r.left + r.width / 2, last: row }
  setCheck(row, drag.on)
  list.classList.add('dragging')
  e.preventDefault()
})
window.addEventListener('pointermove', (e) => {
  if (!drag) return
  // 손가락이 옆으로 조금 벗어나도 높이로 줄을 찾음
  const row = document.elementFromPoint(drag.x, e.clientY)?.closest<HTMLElement>('#list .row')
  if (!row || row === drag.last) return
  // 빨리 끌어 건너뛴 줄도 채움
  const rows = [...list.querySelectorAll<HTMLElement>('.row')]
  const a = rows.indexOf(drag.last)
  const z = rows.indexOf(row)
  for (let i = Math.min(a, z); i <= Math.max(a, z); i++) if (rows[i].offsetParent || rows[i].classList.contains('keep')) setCheck(rows[i], drag.on)
  drag.last = row
})
const endDrag = () => {
  if (!drag) return
  drag = null
  list.classList.remove('dragging')
  fadeKept()
}
window.addEventListener('pointerup', endDrag)
window.addEventListener('pointercancel', endDrag)

list.addEventListener('click', (e) => {
  const t = e.target as HTMLElement
  if (t.closest('.lockrow')) return paidToast()
  const row = t.closest<HTMLElement>('.row')
  if (!row) return
  // 다이어리 단어는 다이어리 뜻·예문으로 (같은 영어가 원래 단어장에도 있으면 기록은 함께)
  const it = (results.find((x) => x.en === row.dataset.en) ?? byEn.get(row.dataset.en!))!
  if (t.closest('.spk')) return play(it)
  if (t.closest('.star')) {
    const on = toggleStar(it.en)
    const b = row.querySelector<HTMLButtonElement>('.detail .star')!
    b.classList.toggle('on', on)
    b.textContent = on ? '★' : '☆'
    b.setAttribute('aria-pressed', String(on))
    row.querySelector('.mk')!.innerHTML = markOf(it, state.wmode === 'today')
    return
  }
  if (t.closest('.chk')) {
    // 손가락·마우스는 pointerdown 에서 처리 (끌어서 여러 줄). 여기는 키보드(Enter·Space)로 누른 경우만
    if ((e as MouseEvent).detail === 0) {
      setCheck(row, state.checked[it.en] === undefined)
      fadeKept()
    }
    return
  }
  if (t.closest('.detail')) return
  // 줄을 누르면: 자세히 (가린 것도 보임). 소리는 🔊 를 눌러야. 다시 누르면 접음
  const open = !row.classList.contains('open')
  row.classList.toggle('open', open)
  if (open) {
    row.insertAdjacentHTML('beforeend', detailHtml(it))
  } else row.querySelector('.detail')?.remove()
})

/* =====================================================================
   설정
   ===================================================================== */
function renderSettings(): void {
  const c = counts()
  const star = Object.keys(state.stars).filter((k) => byEn.has(k)).length
  $('rec-stats').textContent = `외움 ${fmt(checkedAll().length)} · 익힘 ${fmt(c.learned)} · 공부 중 ${fmt(c.learning)} · 별표 ${fmt(star)} · ${fmt(streak())}일 연속 (전체 ${fmt(items.length)}개)`
  const dc = dataCounts as typeof dataCounts & { daily?: number }
  if (JA) {
    const nKd = kdDays.reduce((n, d) => n + d.items.length, 0)
    $('info').textContent =
      `${fmt(dc.total)}개 — 자주 쓰는 단어 ${fmt(dc.daily ?? 0)}${nKd ? ` · 하루의 성지 여행(드라마 표현) ${fmt(nKd)}` : ''}. ` +
      '단어 목록: JLPT 단어 (open-anki-jlpt-decks, MIT · 원자료 tanos.co.uk, CC BY) · 뜻·예문은 자동 생성. ' +
      '순위·읽는 법·한글 발음·품사·예문은 자동으로 만든 것이라 틀린 곳이 있을 수 있어요.'
  } else
  $('info').textContent =
    `${fmt(dc.total)}개 — 일상 영어 ${fmt(dc.daily ?? 0)} (구동사·대화 표현·일상 단어, 자동 생성) · 회의 표현 ${fmt(dc.base)} · 건축·공사 ${fmt(dc.aec)}. ` +
    '순위·발음기호·품사·예문·소리는 자동으로 만든 것이라 틀린 곳이 있을 수 있어요.' +
    (ACCESS.free
      ? ` 지금은 무료 회원이라 드라마 다이어리 Day 1~${ACCESS.freeKd}의 단어(${fmt(items.length)}개)만 받아요.` +
        (ACCESS.locked?.words ? ` 업무·일상 단어 ${fmt(ACCESS.locked.words)}개는 구독하면 열려요.` : '')
      : '')
  $('ver').textContent = `판 ${__BUILD__.slice(0, 4)}.${__BUILD__.slice(4, 6)}.${__BUILD__.slice(6, 8)}`
  audioInfo()
}
chips('set-fs', String(state.fs), (v) => {
  state.fs = Number(v)
  save()
  applyLook()
})
chips('set-theme', state.theme, (v) => {
  state.theme = v as typeof state.theme
  save()
  applyLook()
})
const sample = () => byEn.get(JA ? '会う' : 'figure out') ?? items[0]
if (JA && sample()) $('set-test').innerHTML = `소리 시험: “<span lang="ja">${esc(sample().en)}</span>”`
chips('set-rate', String(state.rate), (v) => {
  state.rate = Number(v)
  save()
  play(sample())
})
$<HTMLInputElement>('set-ipa').checked = state.showIpa
$<HTMLInputElement>('set-ipa').addEventListener('change', (e) => {
  state.showIpa = (e.target as HTMLInputElement).checked
  save()
})
$<HTMLInputElement>('set-auto').checked = state.autoPlay
$<HTMLInputElement>('set-auto').addEventListener('change', (e) => {
  state.autoPlay = (e.target as HTMLInputElement).checked
  save()
})
$('set-test').addEventListener('click', () => play(sample()))
$('rec-clear').addEventListener('click', () => {
  if (!confirm('공부 기록(외움 체크·복습·별표·연속 일수)을 모두 지울까요? 되돌릴 수 없어요.')) return
  clearRecords()
  renderSettings()
})

// 소리 파일: 인터넷 없이 듣도록 한꺼번에 받기 (sw.js 와 같은 'vocab-audio' 저장소)
const withAudio = items.filter((i) => i.au)
async function audioInfo(): Promise<void> {
  if (JA && !withAudio.length) {
    // 소리 파일이 아직 없음: 기기의 일본어 음성으로 읽음
    $('audio-dl').hidden = true
    $('audio-info').textContent = '소리는 기기의 일본어 음성으로 읽어요.'
    return
  }
  let have = 0
  try {
    have = (await (await caches.open(AUDIO_CACHE)).keys()).length
  } catch {}
  $('audio-info').textContent = `소리 파일 ${fmt(withAudio.length)}개 중 ${fmt(Math.min(have, withAudio.length))}개를 이 기기에 받아 둠 (전체 약 ${Math.round((withAudio.length * 5) / 1000)}MB). 한 번 들은 소리는 저절로 저장돼요.`
}
let downloading = false
$('audio-dl').addEventListener('click', async () => {
  if (downloading) return
  if (!('caches' in window)) return toast('이 브라우저에서는 받아 둘 수 없어요.')
  downloading = true
  const btn = $<HTMLButtonElement>('audio-dl')
  const c = await caches.open(AUDIO_CACHE)
  const have = new Set((await c.keys()).map((r) => new URL(r.url).pathname.split('/').pop()))
  const todo = withAudio.filter((i) => !have.has(`${i.au}.mp3`))
  const total = todo.length
  let done = 0
  let fail = 0
  const worker = async () => {
    while (todo.length) {
      const it = todo.pop()!
      try {
        const url = new URL(audioUrl(it.au!), location.href).href
        const r = await fetch(url)
        if (r.ok) await c.put(url, r)
        else fail++
      } catch {
        fail++
      }
      done++
      if (done % 25 === 0 || done === total) btn.textContent = `받는 중… ${fmt(done)} / ${fmt(total)}`
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  btn.textContent = fail ? `다 못 받음 (${fmt(fail)}개 실패) — 다시 누르기` : '소리 모두 받음 ✓'
  downloading = false
  audioInfo()
})

/* ---------------- 안내 띠 ---------------- */
let toastTimer = 0
function toast(html: string, ms = 8000): void {
  const t = $('toast')
  t.innerHTML = html
  t.hidden = false
  t.onclick = () => (t.hidden = true)
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (t.hidden = true), ms)
}
onSpeakFail((why) => toast(`<b>${esc(why)}</b>`, 10000))

/* =====================================================================
   새 버전: 열 때·다시 볼 때 확인하고, 새 버전이 오면 바로 바꿈
   (화면 파일은 인터넷이 되면 늘 새것부터 받음 — sw.js)
   ===================================================================== */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  const hadController = !!navigator.serviceWorker.controller
  let reloading = false
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => {
      const check = () => reg.update().catch(() => {})
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
      $('ver-check').addEventListener('click', async () => {
        $('ver-check').textContent = '확인 중…'
        await check()
        setTimeout(() => {
          $('ver-check').textContent = '새 버전 확인'
          if (!reg.installing && !reg.waiting) toast('지금이 최신 버전이에요.', 4000)
        }, 1500)
      })
    })
    .catch(() => {})
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return
    // 카드 답을 보고 있는 중이면 띠만 띄우고, 아니면 바로 새 버전으로 (기록은 저장되어 있음)
    if (view === 'today' && !$('study').hidden && revealed) {
      $('update').hidden = false
      return
    }
    reloading = true
    location.reload()
  })
  $('update-reload').addEventListener('click', () => location.reload())
}

/* =====================================================================
   말N말 안의 단어장
   - 말N말의 [단어 복습] 단추로 열림 (같은 주소라 로그인도 같이 씀). 아래 탭의 '처음 화면'으로 말N말 처음 화면에 돌아감
   - 무료 구독: 다이어리 Day 1~30 단어만. 유료 기능(목표·범위·품사, 업무·일상 단어)은 숨기지 않고 🔒 로 잠가 보여 줌 / 유료: 목표·범위 마음대로
   ===================================================================== */
{
  const embedded = window.parent !== window
  document.body.classList.toggle('embedded', embedded)
  const tabs = document.querySelector('.tabs')!
  const back = document.createElement('button')
  // 2026-12-16 (오너: "AD플레이어도 없애주고 … 처음화면으로 바꿔줘"): 말N말 처음 화면으로 돌아가는 스티커 단추
  //  home:1 → 새 말N말는 처음 화면으로 넘어감 (옛 말N말는 kdv:'close' 만 보고 단어장만 닫음)
  back.className = 'to-player'
  // 2026-12-17 (오너: "처음화면이 남아있으면 안 되는 거지 말통 아이콘이 와야지"): '처음 화면' 글자 → 말N말 로고 (누르면 말N말 처음 화면)
  back.innerHTML = '<img class="mt-logo" src="maltong.webp" alt="" aria-hidden="true"><span>말앤말</span>'
  back.title = '말앤말 처음 화면으로'
  back.setAttribute('aria-label', '말앤말 처음 화면으로')
  back.addEventListener('click', () => (embedded ? parent.postMessage({ kdv: 'close', home: 1 }, location.origin) : (location.href = '../')))
  tabs.insertBefore(back, tabs.firstChild)
  // 2026-12-18 (오너: "페이지가 여러번 거쳐야 되는거면 이전화면 아이콘도 말통우측옆에 하나 만들어줘"): 말N말 안에서 열렸을 때만 로고 옆 ‹ 이전 = 단어장을 닫고 열기 전 화면으로
  if (embedded) {
    const prev = document.createElement('button')
    prev.className = 'to-prev'
    prev.innerHTML = '<b aria-hidden="true">‹</b><span>이전</span>'
    prev.title = '이전 화면'
    prev.setAttribute('aria-label', '이전 화면')
    prev.addEventListener('click', () => parent.postMessage({ kdv: 'close' }, location.origin))
    tabs.insertBefore(prev, back.nextSibling)
  }
  // 새 구독자: 단어장 1일차 = 다이어리 Day 1 (구독 시작일). 아직 외운 기록이 없을 때만 (기록이 있으면 그대로)
  // 페이스가 없는 무료 구독: 가장 이른 다이어리 날 (Day 1~30 단어를 ‹ › 로 볼 수 있게)
  const day1 = paceStart ?? (ACCESS.free && kdDays.length ? Math.min(...kdDays.map((d) => d.dn)) : null)
  if (day1 !== null && !Object.keys(state.checked).length && state.plans[0] && state.plans[0].from !== day1) {
    state.plans[0].from = day1
    save()
  }
  if (ACCESS.free) {
    const p0 = state.plans[0]
    if (!p0 || state.plans.length > 1 || p0.group !== 'all' || p0.ps !== 'all' || p0.goal !== 20 || p0.off !== 0) {
      state.plans = [{ from: p0?.from ?? today(), group: 'all', ps: 'all', goal: 20, off: 0 }]
      state.plan.group = 'all'
      state.plan.ps = 'all'
      state.plan.perDay = 20
      save()
    }
    // 유료 기능은 숨기지 않고 잠가서 보여 줌 (누르면 안내)
    const box = $('goalbox')
    for (const el of box.querySelectorAll<HTMLElement>('.field-row, .field')) {
      el.classList.add('locked')
      for (const c of el.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button, select')) c.disabled = true
      el.insertAdjacentHTML('beforeend', '<span class="lock-b">🔒 유료</span>')
      el.addEventListener('click', (e) => {
        e.preventDefault()
        paidToast()
      })
    }
    box.querySelector<HTMLElement>(':scope > p.note:not(.free-note)')!.hidden = true
    const w = ACCESS.locked?.words ? ` ${fmt(ACCESS.locked.words)}개` : ''
    box.insertAdjacentHTML(
      'beforeend',
      `<p class="note free-note">무료 회원은 드라마 다이어리 Day 1~${ACCESS.freeKd}의 단어를 그날그날 받아요. 날마다 더하는 업무·일상 단어${w}와 목표·범위·품사 고르기는 🔒 구독하면 열려요.</p>`,
    )
  }
  if (ACCESS.err) {
    const msg: Record<string, string> = {
      login: '단어장은 말앤말 구독 회원 전용이에요.<br>플레이어에서 로그인한 뒤 다시 열어 주세요.',
      lite: `🔒 일본어 단어장은 구독 회원 전용입니다<br>영어·일본어 구독 하나로 모두 열려요${ACCESS.price ? `<br><b class="kdv-price">${esc(ACCESS.price)}</b>` : ''}`,
      denied: '구독 명단에 없는 계정이에요.<br>플레이어에서 구독 상태를 확인해 주세요.',
      expired: '구독 기간이 끝났어요.<br>외운 기록은 이 기기에 그대로 남아 있어요.',
      pending: '이용 신청이 접수되었어요.<br>관리자가 승인하면 단어장도 함께 열려요.',
      offline: '처음 한 번은 인터넷이 필요해요.<br>연결한 뒤 다시 시도해 주세요. (한 번 받으면 그다음부터는 인터넷 없이 열려요)',
    }
    document.querySelector('main')!.insertAdjacentHTML(
      'afterbegin',
      `<div class="kdv-gate"><b>${JA ? '일본어 단어장' : '단어장'}</b><p>${msg[ACCESS.err] ?? '단어 자료를 받지 못했어요: ' + esc(ACCESS.err)}</p><button class="primary" id="kdv-retry">다시 시도</button></div>`,
    )
    $('kdv-retry').addEventListener('click', () => location.reload())
  }
  setOnNewData(() => toast('새 단어 자료를 받았어요. <b>눌러서 바로 반영</b>', 15000))
  $('toast').addEventListener('click', () => {
    if (/새 단어 자료/.test($('toast').textContent || '')) location.reload()
  })
}

show(state.session && state.session.day === today() && current() ? 'today' : 'words')
