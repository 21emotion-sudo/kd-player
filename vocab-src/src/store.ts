// 기록(간격 반복 카드·별표·공부한 날)과 설정 — 이 기기 안(localStorage)에만 저장. 서버로 보내지 않음
// 일본어 단어장은 'vocab-coach-ja:' 로 따로 (lang.ts)
import { LS } from './lang'
export type Theme = 'auto' | 'light' | 'dark'
export type GroupSel = 'all' | 'base' | 'aec' | 'daily' | 'kd'
export type PosSel = 'all' | 'v' | 'n' | 'a' | 'x'
export type Dir = 'en' | 'ko' | 'mix'
/** 복습 종류: 오늘 외운 것 / 지금까지 외운 것 전체(랜덤) / 잊을 때쯤(간격 반복) / 자주 틀린 것 / 별표 */
export type Scope = 'today' | 'yest' | 'week' | 'month' | 'all'
export type SessionKind = Scope | 'due' | 'hard' | 'star' | 'wrong' | 'left'
/** 단어장 가리기: 없음 / 뜻 가리기 / 영어 가리기 */
export type Hide = 'none' | 'ko' | 'en'

/** 간격 반복 카드 상태 */
export interface Card {
  /** 단계 (0 = 배우는 중, 1 = 1일, 2 = 3일, 3 = 1주, 4 = 2주 …) */
  s: number
  /** 다음 복습 날 (day 번호) */
  d: number
  /** 답한 횟수 */
  n: number
  /** 모름 횟수 */
  l: number
  /** 마지막으로 답한 날 */
  ld: number
}
/** 날짜별 단어 나누기: from 날부터 (group·ps 범위의 자주 쓰는 순 목록에서) off 번째 단어부터 하루 goal 개씩 */
export interface PlanSeg {
  from: number
  group: GroupSel
  ps: PosSel
  goal: number
  off: number
}
export interface Session {
  kind: SessionKind
  day: number
  /** 카드 차례 (영어 표현). '모름' 이면 몇 장 뒤에 다시 끼움 */
  queue: string[]
  i: number
  stats: { again: number; hard: number; good: number }
}
export interface State {
  v: 2
  srs: Record<string, Card>
  stars: Record<string, 1>
  /** 날짜별 공부량: 새 카드 n, 복습 r */
  log: Record<string, { n: number; r: number }>
  plan: { group: GroupSel; ps: PosSel; perDay: number; dir: Dir }
  session: Session | null
  /** 날짜별 단어 계획 (목표·범위를 바꾼 날마다 한 칸) */
  plans: PlanSeg[]
  /** 날짜별 단어: 하루 보기 / 한 달 보기 */
  wview: 'day' | 'month'
  /** 단어장에서 '외웠다'고 체크한 단어 → 체크한 날 */
  checked: Record<string, number>
  /** 오늘 복습에서 '모름' 한 단어 (모른 단어만 다시 복습에서 '알아요' 하면 빠짐) */
  wrong: { day: number; words: string[] }
  /** 복습 대상: 오늘 외운 단어 / 지금까지 외운 단어 전체 */
  scope: Scope
  /** 전체 복습 때 몇 장 (0 = 모두) */
  revN: number
  /** 단어장 가리기 */
  hide: Hide
  /** 가리기: 첫 글자 힌트도 감춤 (밑줄만) */
  blind: boolean
  /** 단어장: 외운(체크한) 단어는 아예 안 보이게 */
  hideDone: boolean
  /** 단어장(날짜별) 순서 섞기 */
  shuffle: boolean
  /** 단어장: 오늘의 단어 / 전체 */
  wmode: 'today' | 'all'
  theme: Theme
  /** 글자 크기 0~3 */
  fs: number
  rate: number
  showIpa: boolean
  autoPlay: boolean
  /** 찾기 목록 순서 */
  sort: 'rank' | 'alpha'
}

const KEY = LS + 'v1'
const DEFAULT: State = {
  v: 2,
  srs: {},
  stars: {},
  log: {},
  plan: { group: 'all', ps: 'all', perDay: 20, dir: 'mix' },
  session: null,
  plans: [],
  wview: 'day',
  checked: {},
  wrong: { day: 0, words: [] },
  scope: 'today',
  revN: 20,
  hide: 'none',
  blind: false,
  hideDone: false,
  shuffle: false,
  wmode: 'today',
  theme: 'auto',
  fs: 2,
  rate: 1,
  showIpa: true,
  autoPlay: true,
  sort: 'rank',
}

/** 오늘 (새벽 3시에 날이 바뀜). 시험용으로 localStorage 'vocab-coach:dayShift' 만큼 옮길 수 있음 */
export function today(): number {
  const d = new Date()
  const shift = Number(localStorage.getItem(LS + 'dayShift') || 0)
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000 - 3 * 3600000) / 86400000) + shift
}

function load(): State {
  let raw: Record<string, unknown> = {}
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || '{}')
  } catch {}
  const s = { ...structuredClone(DEFAULT), ...raw } as State & Record<string, unknown>
  s.plan = { ...DEFAULT.plan, ...(raw.plan as object) }
  if (raw.v !== 2) {
    // 첫 판 기록 옮기기: 외움 → 3일 뒤 복습, 다시 → 오늘 복습. 별표·글자 크기·화면은 그대로
    const t = today()
    const marks = (raw.marks ?? {}) as Record<string, 'known' | 'again'>
    s.srs = {}
    for (const [en, m] of Object.entries(marks)) s.srs[en] = m === 'known' ? { s: 2, d: t + 3, n: 1, l: 0, ld: t - 1 } : { s: 0, d: t, n: 1, l: 1, ld: t - 1 }
    if (raw.dir === 'ko' || raw.dir === 'en') s.plan.dir = raw.dir
    if (typeof raw.rate === 'number') s.rate = raw.rate >= 1.05 ? 1.15 : raw.rate <= 0.8 ? 0.8 : 1
    if (typeof raw.autoSpeak === 'boolean') s.autoPlay = true
    for (const k of ['marks', 'deck', 'voice', 'autoSpeak', 'dir']) delete s[k]
    s.v = 2
  }
  if (!raw.checked) {
    // 체크가 생기기 전에 테스트한 단어는 '외운 단어'로 (테스트한 날에 체크)
    s.checked = {}
    for (const [en, c] of Object.entries(s.srs)) s.checked[en] = c.ld >= 0 ? c.ld : today()
  }
  if (!Array.isArray(raw.plans) || !raw.plans.length) {
    // 1일차 = 처음 쓴 날 (체크한 가장 이른 날, 없으면 오늘)
    const start = Math.min(today(), ...Object.values(s.checked))
    s.plans = [{ from: start, group: s.plan.group, ps: s.plan.ps, goal: s.plan.perDay, off: 0 }]
  }
  delete (s as Record<string, unknown>).today
  // 옮긴 기록은 바로 저장
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {}
  return s
}

export const state: State = load()

export function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {}
}

export function toggleCheck(en: string): boolean {
  if (state.checked[en] !== undefined) delete state.checked[en]
  else state.checked[en] = today()
  save()
  return state.checked[en] !== undefined
}
export function toggleStar(en: string): boolean {
  if (state.stars[en]) delete state.stars[en]
  else state.stars[en] = 1
  save()
  return !!state.stars[en]
}
export function clearRecords(): void {
  state.srs = {}
  state.stars = {}
  state.log = {}
  state.session = null
  state.checked = {}
  state.wrong = { day: 0, words: [] }
  state.plans = [{ from: today(), group: state.plan.group, ps: state.plan.ps, goal: state.plan.perDay, off: 0 }]
  save()
}
