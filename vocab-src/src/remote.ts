// 단어 자료는 앱에 들어 있지 않고, 플레이어(말통)와 같은 서버에서 구독자에게만 받음
//  - 로그인: 플레이어와 같은 주소(origin)라 플레이어의 로그인(localStorage 'kdp.tok')을 그대로 씀
//  - 무료: 에어포트 다이어리 Day 1~30 단어만 (업무·일상 단어 items 는 비어 있음) / 유료: 전체. 서버가 등급에 맞는 것만 보냄 (서버 v4.5~)
//  - 받은 자료는 이 기기(IndexedDB 'kdv')에 저장 → 인터넷 없이도 늘 열림. 서버에 새 자료가 있으면 다음에 열 때 바뀜
//  - 일본어 단어장(JA 빌드): 서버를 부르지 않고 ./data/vocab.json (ja/voc/data/) 을 받음. 구독은 플레이어가 적어 둔 localStorage 'kdj.acc'
//    (영어·일본어 구독 하나) — 없으면 로그인 안내, lite 면 잠금 안내. 기기 저장은 IndexedDB 'kdvj' (영어 'kdv' 와 따로)
import type { Item, KdDay } from './data'
import { JA, LS } from './lang'

export const API = 'https://script.google.com/macros/s/AKfycbzMlKBwzCpurXVkelyCOqehYEasSj-Ks_ulijYesPGcEVwKRQm9NqRdNucFWEevro49vw/exec'
export interface Hero {
  first: string
  last: string
  title: string
}
export interface Remote {
  v: string
  free: boolean
  /** 페이스가 있는 구독자의 시작일 (YYYY-MM-DD) — 다이어리 Day N 단어는 그 사람의 N번째 평일에 나옴. '' = 날짜 그대로 */
  start: string
  hero: Hero | null
  freeWords: number
  freeWdays: number
  freeKd: number
  items: Item[]
  kd: { days: KdDay[] }
  counts: Record<string, number>
  source: unknown
  /** 무료 구독에서 잠긴 것 (서버 v4.5~): 유료면 받는 업무·일상 단어 수 · 안 보낸 다이어리 날 수 · 서버에 있는 마지막 다이어리 Day */
  locked?: { words: number; kdDays: number; kdTop: number }
}
export interface Loaded extends Remote {
  /** '' 정상 · 'login' 로그인 필요 · 'denied' 명단에 없음 · 'offline' 저장본 없음 + 인터넷 없음 · 기타 오류 글 */
  err: string
  /** 저장본을 쓰는 중 (인터넷 없음) */
  stale: boolean
  /** 일본어 단어장 잠금(lite) 안내에 보이는 값 */
  price?: string
}

const EMPTY: Remote = { v: '', free: true, start: '', hero: null, freeWords: 0, freeWdays: 0, freeKd: 30, items: [], kd: { days: [] }, counts: {}, source: '' }

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(JA ? 'kdvj' : 'kdv', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
async function idbGet<T>(k: string): Promise<T | undefined> {
  try {
    const db = await idb()
    return await new Promise((res) => {
      const q = db.transaction('kv').objectStore('kv').get(k)
      q.onsuccess = () => res(q.result as T)
      q.onerror = () => res(undefined)
    })
  } catch {
    return undefined
  }
}
async function idbPut(k: string, v: unknown): Promise<void> {
  try {
    const db = await idb()
    await new Promise<void>((res) => {
      const t = db.transaction('kv', 'readwrite')
      v === undefined ? t.objectStore('kv').delete(k) : t.objectStore('kv').put(v, k)
      t.oncomplete = () => res()
      t.onerror = () => res()
    })
  } catch {}
}

async function call(have: string): Promise<Remote & { same?: boolean }> {
  const tok = localStorage.getItem('kdp.tok') || ''
  if (!tok) throw new Error('auth:login')
  const q = new URLSearchParams({ fn: 'vocab', t: tok, v: have })
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 60000)   // 2.9.24: 처음 받는 자료가 커서 30초 → 60초
  let r: Response
  try {
    r = await fetch(API + '?' + q, { cache: 'no-store', redirect: 'follow', signal: ctl.signal })
  } catch {
    throw new Error('offline')
  } finally {
    clearTimeout(timer)
  }
  if (!r.ok) throw new Error('서버 ' + r.status)
  const j = await r.json()
  if (!j.ok) throw new Error(j.e || '서버 오류')
  return j.r
}

/** 앱을 열 때 한 번: 저장본이 있으면 바로 쓰고 서버는 뒤에서 확인, 없으면 서버에서 받음 */
export async function loadVocab(): Promise<Loaded> {
  // 시험용: localStorage 'vocab-coach:dataTest' 에 자료(JSON)를 넣으면 서버 없이 그것을 씀
  try {
    const t = localStorage.getItem(LS + 'dataTest')
    if (t) return { ...EMPTY, ...JSON.parse(t), err: '', stale: false }
  } catch {}
  if (JA) return loadJa()
  const cached = await idbGet<Remote>('data')
  if (cached && cached.v) {
    // 뒤에서 확인: 바뀌었으면 저장 → 다음에 열 때 반영 (쓰는 중에 단어가 바뀌지 않게)
    refresh(cached).catch(() => {})
    return { ...cached, err: '', stale: false }
  }
  try {
    const r = await call('')
    await idbPut('data', r)
    return { ...r, err: '', stale: false }
  } catch (e) {
    const m = (e as Error).message
    if (/^auth:/.test(m)) return { ...EMPTY, err: m.slice(5), stale: false }
    return { ...EMPTY, err: m === 'offline' ? 'offline' : m, stale: false }
  }
}

/** 새 자료가 생겼을 때 (뒤에서 받아 저장한 뒤) 부르는 곳 */
export let onNewData: (() => void) | null = null
export function setOnNewData(f: () => void): void {
  onNewData = f
}
async function refresh(cached: Remote): Promise<void> {
  try {
    const r = await call(cached.v)
    if (r.same) {
      // 등급·이름·시작일 같은 머리 정보만 바뀌었을 수 있음
      if (r.hero !== undefined || r.start !== undefined) await idbPut('data', { ...cached, hero: r.hero ?? null, start: r.start ?? cached.start })
      return
    }
    await idbPut('data', r)
    onNewData?.()
  } catch (e) {
    const m = (e as Error).message
    // 명단에서 빠졌거나 기간이 끝난 무료 구독: 기기의 단어 자료도 지움 (외운 기록은 남김)
    if (m === 'auth:denied' || m === 'auth:expired') {
      await idbPut('data', undefined)
      onNewData?.()
    }
  }
}

/* ---------------- 일본어 단어장 ---------------- */
/** 플레이어가 적어 두는 구독 정보 (같은 주소의 localStorage 'kdj.acc') */
interface JaAcc {
  /** 1 = 잠금 (구독 없음) */
  lite: number
  /** 볼 수 있는 드라마 Day 끝 (0 = 모두) */
  max: number
  price: string
  /** 구독 시작일 YYYY-MM-DD (없으면 이 기기에서 처음 연 날) */
  start?: string
}
function jaAcc(): JaAcc | null {
  try {
    const a = JSON.parse(localStorage.getItem('kdj.acc') || 'null')
    return a && typeof a === 'object' ? (a as JaAcc) : null
  } catch {
    return null
  }
}
async function fetchJa(): Promise<Remote> {
  let r: Response
  try {
    r = await fetch('./data/vocab.json', { cache: 'no-cache' })
  } catch {
    throw new Error('offline')
  }
  if (!r.ok) throw new Error('단어 자료 ' + r.status)
  const j = await r.json()
  return { ...EMPTY, ...j, v: String(j.v || ''), free: false, start: '', hero: null, freeKd: 0 }
}
/** 구독에 맞게: 드라마 Day 는 max 까지만, 시작일은 구독 시작일 */
function jaShape(d: Remote, acc: JaAcc): Remote {
  const max = Number(acc.max) || 0
  const days = (d.kd?.days ?? []).filter((x) => !max || x.day <= max)
  return { ...d, free: false, hero: null, locked: undefined, start: /^\d{4}-\d{2}-\d{2}$/.test(acc.start || '') ? acc.start! : '', kd: { days } }
}
async function loadJa(): Promise<Loaded> {
  const acc = jaAcc()
  if (!acc) return { ...EMPTY, err: 'login', stale: false }
  if (Number(acc.lite)) return { ...EMPTY, err: 'lite', price: String(acc.price || ''), stale: false }
  const cached = await idbGet<Remote>('data')
  if (cached && cached.v) {
    // 뒤에서 확인: 바뀌었으면 저장 → 다음에 열 때 반영
    fetchJa()
      .then(async (r) => {
        if (r.v === cached.v) return
        await idbPut('data', r)
        onNewData?.()
      })
      .catch(() => {})
    return { ...jaShape(cached, acc), err: '', stale: false }
  }
  try {
    const r = await fetchJa()
    await idbPut('data', r)
    return { ...jaShape(r, acc), err: '', stale: false }
  } catch (e) {
    const m = (e as Error).message
    return { ...EMPTY, err: m === 'offline' ? 'offline' : m, stale: false }
  }
}
