// 영어 단어장 / 일본어 단어장 — 같은 소스, 빌드만 다름
//   npm run build       → 영어 (dist/ → ../vocab/)
//   npm run ja          → 일본어 (vite build --mode ja → dist-ja/ → ../ja/voc/)
// 일본어 단어장: 서버 대신 ./data/vocab.json, 기록은 다른 이름(localStorage 'vocab-coach-ja:…', IndexedDB 'kdvj')으로 따로
export const JA = import.meta.env.MODE === 'ja'
/** localStorage 이름 앞머리 (영어·일본어 기록이 섞이지 않게) */
export const LS = JA ? 'vocab-coach-ja:' : 'vocab-coach:'
/** 단어 쪽 언어 (lang 속성) */
export const WL = JA ? 'ja' : 'en'
/** 화면 글: 단어 쪽 언어 이름 */
export const WORD = JA ? '일본어' : '영어'
/** 소리 저장소 이름 (sw.js 와 같게 — 영어 sw 가 지우지 않게 'vocab-' 로 시작하지 않음) */
export const AUDIO_CACHE = JA ? 'jvocab-audio' : 'vocab-audio'

/** 가타카나 → 히라가나, 반각 → 전각, 빈칸 뺌, 소문자 (찾기·가나 행) */
export function toHira(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[ヽヾ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, '')
    .toLowerCase()
}

/** 가나 행 (あ か さ た な は ま や ら わ) — 첫 글자(히라가나) 기준, 없으면 '#' */
export const KANA_ROWS = 'あかさたなはまやらわ'
const ROW_OF: Record<string, string> = {}
;[
  'ぁあぃいぅうゔぇえぉお',
  'かがきぎくぐけげこごゕゖ',
  'さざしじすずせぜそぞ',
  'ただちぢっつづてでとど',
  'なにぬねの',
  'はばぱひびぴふぶぷへべぺほぼぽ',
  'まみむめも',
  'ゃやゅゆょよ',
  'らりるれろ',
  'ゎわゐゑをん',
].forEach((s, i) => {
  for (const c of s) ROW_OF[c] = KANA_ROWS[i]
})
export const kanaRow = (kana: string): string => ROW_OF[toHira(kana)[0] ?? ''] ?? '#'
