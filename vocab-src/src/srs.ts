// 간격 반복: 잊어버릴 때쯤 다시 보여 줌
//   모름  → 단계 0, 이번 공부 안에서 몇 장 뒤 다시 (맞힐 때까지)
//   애매  → 한 단계 아래로 (처음 보는 단어면 내일) — 늘 '알아요'보다 빨리
//   알아요 → 한 단계 위로 (처음 보는데 바로 알면 1주 뒤)
//   같은 날 두 번째부터: 알아요는 간격을 바꾸지 않음('다시 테스트'로 몇 번을 해도 부풀지 않게),
//   애매는 내일, 모름은 처음부터
import { items, byEn, isWeekend, prevWeekday, workDays, ACCESS, kdDays, type Item } from './data'
import { state, save, today, type Card, type SessionKind, type Scope, type GroupSel, type PosSel, type PlanSeg } from './store'

/** 단계별 간격(일) */
export const LADDER = [0, 1, 3, 7, 14, 30, 60, 120, 240, 365]
/** '익힘' = 2주 간격 이상 */
export const LEARNED_STEP = 4
/** '모름' 이면 이만큼 뒤에 다시 */
export const AGAIN_GAP = 4

export type Grade = 'again' | 'hard' | 'good'
export type Status = 'new' | 'learning' | 'learned'

export function status(en: string): Status {
  const c = state.srs[en]
  return !c ? 'new' : c.s >= LEARNED_STEP ? 'learned' : 'learning'
}

/** 답하면 바뀔 카드 상태 (바꾸지는 않음) */
export function next(en: string, g: Grade): Card {
  const t = today()
  const c: Card = state.srs[en] ?? { s: 0, d: t, n: 0, l: 0, ld: -1 }
  if (c.ld === t) {
    if (g === 'again') return { s: 0, d: t, n: c.n + 1, l: c.l + 1, ld: t }
    if (g === 'hard') return { ...c, s: 1, d: t + LADDER[1], n: c.n + 1 }
    return { ...c, n: c.n + 1 }
  }
  let s = c.s
  if (g === 'again') s = 0
  else if (g === 'hard') s = Math.max(1, s - 1)
  else s = c.n === 0 ? 3 : s + 1
  s = Math.min(s, LADDER.length - 1)
  return { s, d: t + LADDER[s], n: c.n + 1, l: c.l + (g === 'again' ? 1 : 0), ld: t }
}

/** 버튼 아래 작은 글씨: 다음에 언제 나오나 */
export function nextLabel(en: string, g: Grade): string {
  if (g === 'again') return '조금 뒤'
  const days = Math.max(1, next(en, g).d - today())
  return days <= 1 ? '내일' : days < 7 ? `${days}일 뒤` : days < 30 ? `${Math.round(days / 7)}주 뒤` : days < 365 ? `${Math.round(days / 30)}달 뒤` : '1년 뒤'
}

export function answer(en: string, g: Grade): void {
  const t = today()
  const before = state.srs[en]
  const day = String(t)
  const log = (state.log[day] ??= { n: 0, r: 0 })
  // 하루에 처음 답할 때만 셈: 처음 보는 카드면 새 카드, 아니면 복습
  if (!before || before.ld !== t) {
    if (!before || before.n === 0) log.n++
    else log.r++
  }
  state.srs[en] = next(en, g)
  // 오늘 '모름' 한 단어 모으기 → '모른 단어만 다시'. 그 복습에서 '알아요' 하면 빠짐
  if (state.wrong.day !== t) state.wrong = { day: t, words: [] }
  if (g !== 'good' && !state.wrong.words.includes(en)) state.wrong.words.push(en)
  if (g === 'good' && state.session?.kind === 'wrong') state.wrong.words = state.wrong.words.filter((k) => k !== en)
  const ses = state.session
  if (ses) {
    ses.stats[g]++
    if (g === 'again') {
      // 몇 장 뒤에 다시 (뒤에 이미 있으면 빼고 다시 끼움)
      const rest = ses.queue.slice(ses.i + 1).filter((k) => k !== en)
      rest.splice(Math.min(AGAIN_GAP, rest.length), 0, en)
      ses.queue = [...ses.queue.slice(0, ses.i + 1), ...rest]
    }
    ses.i++
  }
  save()
}

/** 오늘 '모름' 한 단어 */
export function wrongToday(): string[] {
  return state.wrong.day === today() ? state.wrong.words.filter((k) => byEn.has(k)) : []
}

/** 오늘 복습할 카드 (때가 된 것, 오래 밀린 것부터) */
/** 복습 탭 숫자의 내역 (겹치지 않게): 오늘 외웠는데 아직 복습 안 함 · 잊을 때쯤 · 오늘 모름·애매 */
export function badgeParts(): { left: Item[]; due: Item[]; wrong: Item[] } {
  const left = checkedTodayLeft()
  const inLeft = new Set(left.map((i) => i.en))
  const due = dueList().filter((i) => !inLeft.has(i.en))
  const wrong = wrongToday().map((k) => byEn.get(k)!)
  return { left, due, wrong }
}

export function dueList(): Item[] {
  const t = today()
  return items
    .filter((it) => {
      const c = state.srs[it.en]
      return c && c.d <= t && c.ld !== t
    })
    .sort((a, b) => state.srs[a.en].d - state.srs[b.en].d)
}

/* ---------- 날짜별 단어: 평일마다 목표만큼 끊어서 (1일차 = 1~20위, 2일차 = 21~40위 …). 토·일요일은 새 단어 없이 복습만 ---------- */
const listCache = new Map<string, Item[]>()
/** 범위(묶음·품사)의 단어 목록 — 자주 쓰는 순, 체크했든 안 했든 그대로 (날짜별 묶음이 바뀌지 않게) */
export function rangeList(group: GroupSel, ps: PosSel): Item[] {
  const k = group + '|' + ps
  let l = listCache.get(k)
  if (!l) {
    // 다이어리 단어는 날짜에 붙어 따로 나옴 (자주 쓰는 순으로 나누는 목록에는 안 넣음)
    l = items.filter((it) => it.g !== 'kd' && (group === 'all' || it.g === group) && (ps === 'all' || it.p === ps))
    listCache.set(k, l)
  }
  return l
}
function segOf(d: number): PlanSeg | undefined {
  let seg: PlanSeg | undefined
  for (const p of state.plans) if (p.from <= d) seg = p
  return seg
}
/** 그날의 단어 (주말은 없음) */
export function dayItems(d: number): Item[] {
  const seg = segOf(d)
  if (!seg || isWeekend(d)) return []
  const a = seg.off + workDays(seg.from, d) * seg.goal
  return rangeList(seg.group, seg.ps).slice(a, a + seg.goal)
}
/** 1일차 날 */
export function firstDay(): number {
  return state.plans[0]?.from ?? today()
}
/** 그날이 몇 일차인지 (평일만 셈). 주말이면 0 */
export function dayNum(d: number): number {
  return isWeekend(d) ? 0 : workDays(firstDay(), d) + 1
}
/** 단어가 있는 마지막 날. 무료 구독(업무·일상 단어 없음)은 다이어리 단어가 있는 마지막 날·오늘까지 */
export function lastDay(): number {
  const seg = state.plans[state.plans.length - 1]
  if (!seg) return today()
  let k = Math.max(0, Math.ceil((rangeList(seg.group, seg.ps).length - seg.off) / seg.goal) - 1)
  let d = seg.from
  while (isWeekend(d)) d++
  while (k > 0) {
    d++
    if (!isWeekend(d)) k--
  }
  return ACCESS.free ? Math.max(d, today(), ...kdDays.map((x) => x.dn)) : d
}
/** 오늘부터 목표·범위 바꾸기 (지난 날의 단어는 그대로). 같은 범위면 이어서, 다른 범위면 그 범위 1위부터 */
export function changePlan(group: GroupSel, ps: PosSel, goal: number): void {
  const t = today()
  const cur = segOf(t)
  const off = cur && cur.group === group && cur.ps === ps ? cur.off + workDays(cur.from, t) * cur.goal : 0
  state.plans = state.plans.filter((p) => p.from < t)
  state.plans.push({ from: t, group, ps, goal, off })
  state.plan.group = group
  state.plan.ps = ps
  state.plan.perDay = goal
  save()
}

/** 오늘 외웠다고 체크한 단어 (체크한 순) */
export function checkedToday(): Item[] {
  const t = today()
  return Object.entries(state.checked)
    .filter(([k, d]) => d === t && byEn.has(k))
    .map(([k]) => byEn.get(k)!)
}
/** 지금까지 체크한 단어 전체 */
export function checkedAll(): Item[] {
  return Object.keys(state.checked)
    .filter((k) => byEn.has(k))
    .map((k) => byEn.get(k)!)
}
/** 복습 대상의 날짜 범위 [처음, 끝]. '어제' = 바로 앞 평일부터 어제까지 (일·월요일엔 금요일부터), 주는 월요일부터 (일요일엔 지난 월~일) */
export function scopeRange(scope: Scope): [number, number] {
  const t = today()
  const d = new Date(t * 86400000)
  if (scope === 'today') return [t, t]
  if (scope === 'yest') return [prevWeekday(t), t - 1]
  if (scope === 'week') return [t - ((d.getUTCDay() + 6) % 7), t]
  if (scope === 'month') return [t - d.getUTCDate() + 1, t]
  return [-Infinity, Infinity]
}
/** 그 기간에 외웠다고 체크한 단어 */
export function checkedIn(scope: Scope): Item[] {
  const [a, b] = scopeRange(scope)
  return Object.entries(state.checked)
    .filter(([k, d]) => d >= a && d <= b && byEn.has(k))
    .map(([k]) => byEn.get(k)!)
}
/** 오늘·어제는 모두, 그보다 긴 기간은 '몇 장'(무작위) 만큼 */
export const scopeLimited = (scope: Scope) => scope === 'week' || scope === 'month' || scope === 'all'

/** 오늘 외운 단어 중 아직 오늘 복습 안 한 것 */
export function checkedTodayLeft(): Item[] {
  const t = today()
  return checkedToday().filter((i) => state.srs[i.en]?.ld !== t)
}

/** 자주 틀린 것: 모름이 있었고 아직 익히지 못한 것 (많이 틀린 것부터) */
export function hardList(): Item[] {
  return items
    .filter((it) => {
      const c = state.srs[it.en]
      return c && c.l > 0 && c.s < LEARNED_STEP
    })
    .sort((a, b) => state.srs[b.en].l - state.srs[a.en].l)
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function startSession(kind: SessionKind): boolean {
  let queue: string[] = []
  if (kind === 'today' || kind === 'yest' || kind === 'week' || kind === 'month' || kind === 'all') {
    queue = shuffle(checkedIn(kind).map((i) => i.en))
    if (scopeLimited(kind)) queue = queue.slice(0, state.revN || undefined)
  } else if (kind === 'due') queue = dueList()
      .slice(0, 200)
      .map((i) => i.en)
  else if (kind === 'hard') queue = shuffle(hardList().slice(0, 30).map((i) => i.en))
  else if (kind === 'wrong') queue = shuffle(wrongToday())
  else if (kind === 'left') queue = shuffle(checkedTodayLeft().map((i) => i.en))
  else if (kind === 'star') queue = shuffle(items.filter((i) => state.stars[i.en]).map((i) => i.en))
  if (!queue.length) return false
  state.session = { kind, day: today(), queue, i: 0, stats: { again: 0, hard: 0, good: 0 } }
  save()
  return true
}

export function current(): Item | undefined {
  const s = state.session
  if (!s) return undefined
  // 단어 자료가 바뀌어 없어진 표현은 건너뜀
  while (s.i < s.queue.length && !byEn.has(s.queue[s.i])) s.i++
  return byEn.get(s.queue[s.i])
}

/** 연속 공부한 날 (오늘 안 했으면 어제까지) */
export function streak(): number {
  const t = today()
  const did = (d: number) => {
    const l = state.log[String(d)]
    return !!l && l.n + l.r > 0
  }
  let d = did(t) ? t : t - 1
  let n = 0
  while (did(d)) {
    n++
    d--
  }
  return n
}

export function counts(filter: (it: Item) => boolean = () => true): { learned: number; learning: number; fresh: number; total: number } {
  let learned = 0
  let learning = 0
  let total = 0
  for (const it of items) {
    if (!filter(it)) continue
    total++
    const st = status(it.en)
    if (st === 'learned') learned++
    else if (st === 'learning') learning++
  }
  return { learned, learning, fresh: total - learned - learning, total }
}
