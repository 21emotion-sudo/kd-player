// 단어 자료 (vocab.json — scripts/build-vocab.mjs 로 Reply Coach 에서 만듦) + 찾기
// 단어 자료는 앱에 들어 있지 않음: 플레이어 서버에서 구독 등급에 맞는 만큼 받아 기기에 저장 (remote.ts)
// 에어포트 다이어리 단어 (kd.json — scripts/kd-vocab.py 가 평일마다 그날 다이어리에서 10개씩 더함)
import { loadVocab, type Hero } from './remote'
import { JA, LS, toHira, kanaRow, KANA_ROWS } from './lang'
import { today } from './store'
const R = await loadVocab()
const VOCAB = { items: R.items, counts: R.counts as Record<string, number>, source: (R.source || {}) as unknown as { commit?: string } }
const KD = R.kd
/** 이 사람이 받은 범위: 무료면 다이어리 Day freeKd 까지의 단어만 (locked = 유료에서 열리는 것의 수) */
export const ACCESS = { free: R.free, freeWdays: R.freeWdays, freeKd: R.freeKd, start: R.start || (JA && !R.err ? deviceStart() : ''), hero: R.hero, err: R.err, v: R.v, locked: R.locked ?? null, price: R.price ?? '' }
/** 일본어 단어장: 구독 시작일이 없으면 이 기기에서 처음 연 날 (드라마 Day N = N번째 평일) */
function deviceStart(): string {
  const k = 'kdvj.start'
  let s = localStorage.getItem(k) || ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    s = new Date(today() * 86400000).toISOString().slice(0, 10)
    try {
      localStorage.setItem(k, s)
    } catch {}
  }
  return s
}
/** 주인공 이름 (유료): 다이어리 예문의 Joe / Mr. Lee 를 바꿔 보여 줌 */
export function heroize(s: string | undefined, h: Hero | null = ACCESS.hero): string | undefined {
  if (!s || !h || !h.first || JA) return s
  const full = h.last ? `${h.first} ${h.last}` : h.first
  return s
    .replace(/\bJoe Lee\b/g, full)
    .replace(/\bMr\. Lee\b/g, h.last ? `${h.title} ${h.last}` : h.first)
    .replace(/\bJoe\b/g, h.first)
}

export type Group = 'base' | 'aec' | 'daily' | 'kd'
/** 품사: v 동사(구동사 포함) · n 명사 · a 형용사·부사 · x 표현 */
export type Pos = 'v' | 'n' | 'a' | 'x'
export interface Item {
  /** 자주 쓰는 순위 (1 = 가장 자주) — 고정 */
  r: number
  en: string
  ko: string
  g: Group
  /** 품사 */
  p?: Pos
  alt?: string[]
  /** 미국식 발음기호 (IPA) */
  ipa?: string
  /** 철자 + 음절 '·' + 주강세 'ˈ' (예: sub·ˈmit·tal) */
  syl?: string
  /** 소리 파일 id (public/audio/<au>.mp3) */
  au?: string
  /** 예문과 번역 */
  ex?: string
  exKo?: string
  /** 예문에서 굵게 할 말 (예문에 나온 그대로: keeping me in the loop) */
  exB?: string
  /** 에어포트 다이어리 Day 번호 */
  kd?: number
  /** 일본어: 읽는 법 (히라가나) */
  kana?: string
  /** 일본어: 한글 발음 */
  kr?: string
  /** 일본어: 예문 읽는 법 (낱말 사이 빈칸) */
  exKana?: string
  /** 일본어: JLPT 급 (5 = N5 … 1 = N1) */
  lv?: number
}
export interface KdDay {
  day: number
  /** YYYY-MM-DD */
  date: string
  title: string
  title_ko?: string
  items: Item[]
}
interface Indexed extends Item {
  /** 찾기용: 영어(+복수형) 정리한 글 */
  hEn: string
  /** 찾기용: 한국어 빈칸 뺀 글 */
  hKo: string
  /** 한국어 뜻을 · , / 로 나눈 조각 (빈칸 뺌) */
  koParts: string[]
  letter: string
}

const indexed = (it: Item): Indexed => ({
  ...it,
  hEn: JA ? ' ' + [...new Set([it.en, ...(it.alt ?? []), ...(it.kana ? [it.kana] : [])].map(toHira))].join(' | ') + ' ' : ' ' + [it.en, ...(it.alt ?? [])].map(normEn).join(' | ') + ' ',
  hKo: noSpace(it.ko.toLowerCase()),
  koParts: it.ko.split(/[·,/()~]/).map((s) => noSpace(s.toLowerCase())).filter(Boolean),
  letter: JA ? kanaRow(it.kana || it.en) : firstLetter(it.en),
})
const mainItems = (VOCAB.items as Item[]).map(indexed)
// 다이어리: 시험용으로 localStorage 'vocab-coach:kdTest' 에 자료를 넣으면 그것을 씀
let kdRaw = KD as { days: KdDay[] }
try {
  const t = localStorage.getItem(LS + 'kdTest')
  if (t) kdRaw = JSON.parse(t)
} catch {}
const mainKeys = new Set(mainItems.map((it) => it.en))
/** 토·일요일인가 (날 번호 n 의 요일 = (n + 4) % 7, 0 = 일요일) */
export const isWeekend = (n: number) => (n + 4) % 7 === 0 || (n + 4) % 7 === 6
/** 다음 평일 (월~목 → 다음 날, 금·토 → 월요일) */
export const nextWeekday = (n: number) => {
  let d = n + 1
  while (isWeekend(d)) d++
  return d
}
/** 바로 앞 평일 (화~토 → 어제, 일·월 → 금요일) */
export const prevWeekday = (n: number) => {
  let d = n - 1
  while (isWeekend(d)) d--
  return d
}
/** a 부터 b 앞날까지 평일 수 [a, b) */
export function workDays(a: number, b: number): number {
  let k = 0
  for (let d = a; d < b; d++) if (!isWeekend(d)) k++
  return k
}
/** 다이어리 날마다. 다이어리가 나온 그날(dn)에 보여 줌 (주말 날짜면 다음 월요일). 단어는 다이어리 뜻·예문 그대로 (기록은 같은 영어끼리 함께) */
/** 시작일(YYYY-MM-DD)부터 n 번째 평일 (1 = 시작일, 주말이면 다음 월요일) — 플레이어의 Day 진행과 같음 */
function nthWeekday(start: string, n: number): number {
  const [y, m, dd] = start.split('-').map(Number)
  let d = Math.floor(Date.UTC(y, m - 1, dd) / 86400000)
  while (isWeekend(d)) d++
  for (let k = 1; k < n; ) {
    d++
    if (!isWeekend(d)) k++
  }
  return d
}
const paced = /^\d{4}-\d{2}-\d{2}$/.test(ACCESS.start)
/** 페이스가 있는 구독자의 Day 1 (앱의 날 번호) — 단어장 1일차도 이날로 맞춤. 없으면 null */
export const paceStart: number | null = paced ? nthWeekday(ACCESS.start, 1) : null
export const kdDays: (KdDay & { dn: number; items: Indexed[] })[] = kdRaw.days.map((d) => {
  const [y, m, dd] = d.date.split('-').map(Number)
  // 시작일이 있는 구독자: 다이어리 Day N 이 열리는 날(N번째 평일)에 / 나머지(영구·관리자 등): 다이어리가 나온 그날 (주말이면 다음 월요일)
  const dd0 = Math.floor(Date.UTC(y, m - 1, dd) / 86400000)
  const dn = paced ? nthWeekday(ACCESS.start, d.day) : isWeekend(dd0) ? nextWeekday(dd0) : dd0
  return { ...d, dn, items: d.items.map((it) => indexed({ ...it, ex: heroize(it.ex), exKo: heroize(it.exKo), r: d.day, g: 'kd', kd: d.day })) }
})
/** 다이어리 단어 (영어) — 원래 단어장에 있던 표현도 포함 */
export const kdSet = new Set(kdDays.flatMap((d) => d.items.map((it) => it.en)))
const kdOnly: Indexed[] = []
for (const d of kdDays) for (const it of d.items) if (!mainKeys.has(it.en) && !kdOnly.some((x) => x.en === it.en)) kdOnly.push(it)
/** 그날(앱의 날 번호)의 다이어리 */
export const kdFor = (dn: number) => kdDays.find((d) => d.dn === dn)

export const items: Indexed[] = [...mainItems, ...kdOnly]
export const counts = VOCAB.counts as Record<string, number> & { total: number; work: number; daily: number; base: number; aec: number }
export const source = VOCAB.source
/** 알파벳 순 (items 자체는 자주 쓰는 순) */
export const itemsAlpha: Indexed[] = JA
  ? [...items].sort((a, b) => toHira(a.kana || a.en).localeCompare(toHira(b.kana || b.en), 'ja') || a.en.localeCompare(b.en, 'ja'))
  : [...items].sort((a, b) => a.en.localeCompare(b.en, 'en', { sensitivity: 'base' }) || a.en.localeCompare(b.en))
export const byEn = new Map(items.map((it) => [it.en, it]))
export const letters = JA ? [...KANA_ROWS].filter((l) => items.some((it) => it.letter === l)) : [...new Set(items.map((it) => it.letter))].sort()
/** 일본어: 자료에 있는 JLPT 급 (5 → 1) */
export const levels = JA ? [...new Set(items.map((it) => it.lv).filter((x): x is number => !!x))].sort((a, b) => b - a) : []

export const GROUP_LABEL: Record<Group, string> = JA
  ? { base: '회의 표현', aec: '건축·공사', daily: '자주 쓰는 단어', kd: '하루의 성지 여행' }
  : { base: '회의 표현', aec: '건축·공사', daily: '일상 영어', kd: '에어포트 다이어리' }
export const POS_LABEL: Record<Pos, string> = { v: '동사', n: '명사', a: '형용사·부사', x: '표현' }
/** 순위 표시: 업무(회의·건축)와 일상 영어는 순위가 따로 */
export const rankLabel = (it: Item) =>
  JA ? (it.g === 'kd' ? `드라마 Day ${it.kd}` : `${it.r.toLocaleString('ko-KR')}위`) : it.g === 'kd' ? `다이어리 Day ${it.kd}` : `${it.g === 'daily' ? '일상 ' : ''}${it.r.toLocaleString('ko-KR')}위`

function noSpace(s: string): string {
  return s.replace(/\s+/g, '')
}
export function normEn(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[-‐–—_/.,()&+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
function firstLetter(s: string): string {
  const c = s.trim()[0]?.toUpperCase() ?? '#'
  return c >= 'A' && c <= 'Z' ? c : '#'
}
const HANGUL = /[ㄱ-ㆎ가-힣]/

/**
 * 영어·한국어 어느 쪽으로 쳐도 찾음. 결과는 잘 맞는 순(같으면 pool 순서), byPool 이면 정확히 같은 것 먼저 + pool 순서
 * - 영어: 대소문자·하이픈 무시, 복수형도 ('pile caps' → 'pile cap', glossary.ts lookup() 과 같은 규칙)
 * - 한국어: 빈칸 무시 ('방수공사' = '방수 공사')
 */
export function search(query: string, pool: readonly Indexed[] = items, byPool = false): Indexed[] {
  const q = query.trim()
  if (!q) return [...pool]
  const scored: { it: Indexed; s: number; i: number }[] = []
  if (HANGUL.test(q)) {
    const k = noSpace(q.toLowerCase())
    pool.forEach((it, i) => {
      if (!it.hKo.includes(k)) return
      const s = it.hKo === k || it.koParts.includes(k) ? 0 : it.hKo.startsWith(k) || it.koParts.some((p) => p.startsWith(k)) ? 1 : 2
      scored.push({ it, s, i })
    })
  } else if (JA) {
    // 일본어: 단어·읽는 법 (가타카나 = 히라가나, 빈칸 무시)
    const n = toHira(q)
    if (!n) return [...pool]
    const kq = noSpace(q.toLowerCase())
    pool.forEach((it, i) => {
      let s = 9
      if (it.hEn.includes(' ' + n + ' ')) s = toHira(it.en) === n ? 0 : 1
      else if (it.hEn.includes(' ' + n)) s = it.hEn.startsWith(' ' + n) ? 2 : 3
      else if (it.hEn.includes(n)) s = 4
      else if (it.hKo.includes(kq)) s = 5
      if (s < 9) scored.push({ it, s, i })
    })
  } else {
    const n = normEn(q)
    if (!n) return [...pool]
    const forms = [n]
    // 복수형: 뗀 뒤 3글자 이상일 때만 ('s' 하나 쳤다고 전부 나오지 않게)
    if (n.endsWith('es') && n.length >= 5) forms.push(n.slice(0, -2))
    if (n.endsWith('s') && n.length >= 4) forms.push(n.slice(0, -1))
    const kq = noSpace(q.toLowerCase())
    pool.forEach((it, i) => {
      let best = 9
      for (const f of forms) {
        if (it.hEn.includes(' ' + f + ' ')) best = Math.min(best, f === normEn(it.en) ? 0 : 1)
        else if (it.hEn.includes(' ' + f)) best = Math.min(best, it.hEn.startsWith(' ' + f) ? 2 : 3)
        else if (it.hEn.includes(f)) best = Math.min(best, 4)
      }
      // 뜻에 영어가 섞인 것 ('VE(가치공학)')
      if (best === 9 && it.hKo.includes(kq)) best = 5
      if (best < 9) scored.push({ it, s: best, i })
    })
  }
  // byPool: 정확히 같은 표현만 맨 위, 나머지는 pool 순서(자주 쓰는 순·알파벳 순) 그대로
  scored.sort(byPool ? (a, b) => Number(a.s > 0) - Number(b.s > 0) || a.i - b.i : (a, b) => a.s - b.s || a.i - b.i)
  return scored.map((x) => x.it)
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/**
 * 강세 표시한 영어 (HTML). 주강세 음절은 <b class="st">, 음절 사이는 dots 이면 옅은 '·'
 * syl 이 없으면 그냥 글자
 */
const NBH = '\u2011' // 줄바꿈 안 되는 하이픈 (fair-faced 가 '-' 에서 끊기지 않게)
export function stressHtml(it: Item, dots = false): string {
  if (!it.syl || JA) return escHtml(it.en).replace(/-/g, NBH)
  return it.syl
    .split(/(ˈ[^·\s\-–/,.?!…'’"]+)/)
    .map((part) => (part.startsWith('ˈ') ? `<b class="st">${escHtml(part.slice(1))}</b>` : escHtml(part)))
    .join('')
    .replace(/·/g, dots ? '<span class="dot">·</span>' : '')
    .replace(/-/g, NBH)
}

/** 예문에서 표현(또는 그 첫 낱말 어간)을 굵게 */
export function exampleHtml(it: Item): string {
  if (!it.ex) return ''
  const e = escHtml(it.ex)
  if (JA) {
    // 일본어: exB(없으면 단어)를 예문에서 찾아 굵게
    const b = [it.exB, it.en].find((x) => x && it.ex!.includes(x))
    if (!b) return e
    const k = it.ex.indexOf(b)
    return escHtml(it.ex.slice(0, k)) + '<b>' + escHtml(b) + '</b>' + escHtml(it.ex.slice(k + b.length))
  }
  const w = (it.exB && it.ex.toLowerCase().includes(it.exB.toLowerCase()) ? it.exB : it.en).replace(/[?.!,]+$/, '')
  const i = it.ex.toLowerCase().indexOf(w.toLowerCase())
  if (i >= 0) return escHtml(it.ex.slice(0, i)) + '<b>' + escHtml(it.ex.slice(i, i + w.length)) + '</b>' + escHtml(it.ex.slice(i + w.length))
  const first = w.split(/\s+/)[0]
  if (first.length < 3) return e
  const re = new RegExp('\\b(' + first.slice(0, Math.max(3, first.length - 2)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[a-z]*)', 'i')
  return e.replace(re, '<b>$1</b>')
}
