#!/usr/bin/env node
// Reply Coach 단어장 → vocab.json
//   자료 1: <reply-coach>/src/data/aec-terms.json   (건축·공사 용어 약 2,150개)
//   자료 2: <reply-coach>/src/glossary.ts 의 const BASE = { ... }  (회의·공사 자주 쓰는 표현)
//   같은 표현이 둘 다 있으면 BASE 뜻을 씀 (glossary.ts 의 { ...AEC, ...BASE } 와 같은 규칙)
//   + 일상 영어 data/daily.json, 순위 data/rank.json, 발음 data/pron.json, 품사 data/pos.json (이 저장소 안)
//
// 쓰는 법:  node scripts/build-vocab.mjs [reply-coach 폴더]     (기본: ../reply-coach-ipad)
//           RC_DIR=/경로/reply-coach-ipad node scripts/build-vocab.mjs
// reply-coach 쪽 파일은 읽기만 함 (고치지 않음)

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const rc = resolve(process.argv[2] || process.env.RC_DIR || join(root, '..', 'reply-coach-ipad'))
const aecPath = join(rc, 'src/data/aec-terms.json')
const glossPath = join(rc, 'src/glossary.ts')
for (const p of [aecPath, glossPath]) {
  if (!existsSync(p)) {
    console.error(`찾을 수 없음: ${p}\nreply-coach-ipad 폴더를 인자로 주세요: node scripts/build-vocab.mjs /경로/reply-coach-ipad`)
    process.exit(1)
  }
}

// --- 자료 1: aec-terms.json ---
const AEC = JSON.parse(readFileSync(aecPath, 'utf8'))

// --- 자료 2: glossary.ts 의 BASE (코드 실행 없이 글자만 읽음) ---
const src = readFileSync(glossPath, 'utf8')
const m = src.match(/const BASE\b[^=]*=\s*\{([\s\S]*?)\n\}/)
if (!m) {
  console.error('glossary.ts 에서 const BASE = { ... } 를 찾지 못함')
  process.exit(1)
}
const STR = String.raw`'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"`
const PAIR = new RegExp(`(?:${STR})\\s*:\\s*(?:${STR})`, 'g')
const unq = (s) => s.replace(/\\(.)/g, '$1')
const BASE = {}
const body = m[1].replace(/^\s*\/\/.*$/gm, '') // 줄 주석 빼기
for (const p of body.matchAll(PAIR)) BASE[unq(p[1] ?? p[2])] = unq(p[3] ?? p[4])
// 읽은 쌍 수가 줄 수와 맞는지 확인 (형식이 바뀌어 일부를 놓치면 멈춤)
const lines = body.split('\n').filter((l) => /\S/.test(l)).length
if (Object.keys(BASE).length === 0 || Object.keys(BASE).length < lines * 0.95) {
  console.error(`BASE 를 제대로 못 읽음: 쌍 ${Object.keys(BASE).length}개 / 줄 ${lines}개`)
  process.exit(1)
}

// --- 합치기: glossary.ts lookup() 과 같은 열쇠 (소문자가 있으면 대소문자 무시, 약어는 그대로) ---
const keyOf = (k) => (/[a-z]/.test(k) ? k.toLowerCase() : k)
const merged = new Map() // key → { en, ko, g }
for (const [en, ko] of Object.entries(AEC)) merged.set(keyOf(en), { en, ko, g: 'aec' })
let overridden = 0
for (const [en, ko] of Object.entries(BASE)) {
  if (merged.has(keyOf(en))) overridden++
  merged.set(keyOf(en), { en, ko, g: 'base' })
}

// --- 복수형 묶기 (lookup() 규칙: 끝의 -s, -es 를 떼면 같은 표현) ---
//     'working days' 와 'working day' 의 뜻이 같으면 카드는 하나로 두고 복수형은 alt 로 (검색은 됨)
const alts = new Map()
let folded = 0
for (const [k, it] of merged) {
  if (!k.endsWith('s')) continue
  const sing = merged.get(k.slice(0, -1)) ?? (k.endsWith('es') ? merged.get(k.slice(0, -2)) : undefined)
  if (!sing || sing === it || sing.ko !== it.ko) continue
  if (it.g === 'base') sing.g = 'base' // 회의 표현 쪽에 있던 것이면 회의 표현으로
  if (!alts.has(sing)) alts.set(sing, [])
  alts.get(sing).push(it.en)
  merged.delete(k)
  folded++
}

const alpha = (a, b) => a.en.localeCompare(b.en, 'en', { sensitivity: 'base' }) || a.en.localeCompare(b.en)
let work = [...merged.values()].map((it) => (alts.has(it) ? { ...it, alt: alts.get(it).sort() } : it)).sort(alpha)

// --- 일상 영어 (data/daily.json — scripts/daily-vocab.py 가 만듦, Reply Coach 자료와 별도) ---
//     업무 단어장에 이미 있는 표현(대소문자 무시)은 넣지 않음
const dailyPath = join(root, 'data/daily.json')
const dailyRaw = existsSync(dailyPath) ? JSON.parse(readFileSync(dailyPath, 'utf8')).items : []
const workKeys = new Set(work.flatMap((it) => [it.en, ...(it.alt ?? [])].map((e) => e.toLowerCase())))
const dSeen = new Set()
let daily = dailyRaw
  .filter((d) => {
    const k = d.en.toLowerCase()
    if (workKeys.has(k) || dSeen.has(k)) return false
    dSeen.add(k)
    return true
  })
  .map((d) => ({ en: d.en, ko: d.ko, g: 'daily' }))
  .sort(alpha)

// --- 자주 쓰는 순위 (data/rank.json — scripts/rank-vocab.py 가 만듦, 한 번 정한 순위는 고정) ---
//     업무(회의 표현·건축·공사)와 일상 영어는 순위가 따로 (r = 그 안에서 1위부터)
//     vocab.json 은 두 순위를 비율로 섞은 순서(업무 1위, 일상 1위, …)로 저장 → '전체'의 자주 쓰는 순
const rankPath = join(root, 'data/rank.json')
const rank = existsSync(rankPath) ? JSON.parse(readFileSync(rankPath, 'utf8')) : {}
let unranked = 0
function ranked(list, order) {
  const pos = new Map((order ?? []).map((en, i) => [en, i]))
  // 복수형 묶음 등으로 이름이 바뀐 표현은 묶인 쪽(alt) 순위를 이어받음
  for (const it of list) if (!pos.has(it.en)) for (const a of it.alt ?? []) if (pos.has(a)) pos.set(it.en, pos.get(a))
  const un = list.filter((it) => !pos.has(it.en))
  unranked += un.length
  return [...list.filter((it) => pos.has(it.en)).sort((a, b) => pos.get(a.en) - pos.get(b.en)), ...un].map((it, i) => ({ r: i + 1, ...it }))
}
work = ranked(work, rank.order)
daily = ranked(daily, rank.daily)
let items = []
for (let i = 0, j = 0; i < work.length || j < daily.length; ) {
  // 비율로 섞기: 남은 쪽 중 (순위 / 전체 수)가 작은 것 먼저
  if (j >= daily.length || (i < work.length && (i + 1) / work.length <= (j + 1) / daily.length)) items.push(work[i++])
  else items.push(daily[j++])
}
if (unranked)
  console.log(`  순위 없는 새 표현 ${unranked}개는 맨 뒤(알파벳 순) — python3 scripts/rank-vocab.py 로 점수를 매기면 순위가 붙음`)

// --- 품사 (data/pos.json — scripts/pos-vocab.py): v 동사 · n 명사 · a 형용사·부사 · x 표현 ---
const posPath = join(root, 'data/pos.json')
const posMap = existsSync(posPath) ? JSON.parse(readFileSync(posPath, 'utf8')).items : {}
let noPos = 0
items = items.map((it) => {
  const p = posMap[it.en]
  if (!p) noPos++
  return p ? { ...it, p } : it
})
if (noPos) console.log(`  품사 없는 표현 ${noPos}개 — python3 scripts/pos-vocab.py 로 매길 수 있음`)

// --- 발음기호·강세 (data/pron.json — scripts/pron-vocab.py 가 만듦) ---
//     ipa: 미국식 IPA · syl: 철자 + 음절(·) + 주강세(ˈ). syl 은 원래 철자와 글자가 같을 때만 씀
const pronPath = join(root, 'data/pron.json')
const pron = existsSync(pronPath) ? JSON.parse(readFileSync(pronPath, 'utf8')).items : {}
let noPron = 0
items = items.map((it) => {
  const p = pron[it.en]
  if (!p?.ipa) {
    noPron++
    return it
  }
  const syl = p.syl && p.syl.replace(/[·ˈ]/g, '') === it.en ? p.syl : undefined
  return { ...it, ipa: p.ipa, ...(syl ? { syl } : {}) }
})
if (noPron) console.log(`  발음기호 없는 표현 ${noPron}개 — python3 scripts/pron-vocab.py 로 만들 수 있음`)

// --- 예문 (data/examples.json — scripts/example-vocab.py 가 만듦) ---
const exPath = join(root, 'data/examples.json')
const exMap = existsSync(exPath) ? JSON.parse(readFileSync(exPath, 'utf8')).items : {}
let noEx = 0
// --- 소리 (public/audio/<id>.mp3 — scripts/audio-vocab.py 가 만듦). id = 영어 표현의 sha1 앞 10글자 ---
const aid = (en) => createHash('sha1').update(en, 'utf8').digest('hex').slice(0, 10)
let noAudio = 0
items = items.map((it) => {
  const x = exMap[it.en]
  const au = aid(it.en)
  const hasAu = existsSync(join(root, 'public/audio', au + '.mp3'))
  if (!x?.ex) noEx++
  if (!hasAu) noAudio++
  return { ...it, ...(hasAu ? { au } : {}), ...(x?.ex ? { ex: x.ex, exKo: x.ko } : {}) }
})
if (noEx) console.log(`  예문 없는 표현 ${noEx}개 — python3 scripts/example-vocab.py 로 만들 수 있음`)
if (noAudio) console.log(`  소리 없는 표현 ${noAudio}개 — python3 scripts/audio-vocab.py 로 만들 수 있음`)

let commit = ''
try {
  commit = execFileSync('git', ['-C', rc, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
} catch {}

const out = {
  source: { repo: '21emotion-sudo/reply-coach-ipad', commit, files: ['src/data/aec-terms.json', 'src/glossary.ts (BASE)'] },
  counts: {
    aecRaw: Object.keys(AEC).length,
    baseRaw: Object.keys(BASE).length,
    baseOverridesAec: overridden,
    pluralsFolded: folded,
    unranked,
    noPos,
    noPron,
    noEx,
    noAudio,
    total: items.length,
    base: items.filter((i) => i.g === 'base').length,
    aec: items.filter((i) => i.g === 'aec').length,
    daily: items.filter((i) => i.g === 'daily').length,
    work: work.length,
  },
  items,
}
writeFileSync(join(root, 'vocab.json'), JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{') + '\n')
console.log(`vocab.json: ${items.length}개 (회의 표현 ${out.counts.base} · 건축·공사 ${out.counts.aec} · 일상 영어 ${out.counts.daily})`)
console.log(`  자료 aec ${out.counts.aecRaw} + BASE ${out.counts.baseRaw} · BASE 가 덮어쓴 것 ${overridden} · 복수형 묶음 ${folded} · reply-coach ${commit || '?'}`)
