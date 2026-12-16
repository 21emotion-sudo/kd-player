// 소리: 미리 녹음한 MP3 (public/audio/<id>.mp3) 를 <audio> 로 틂
//  - iPhone 무음 스위치·홈 화면 앱에서도 나옴 (브라우저 음성 합성은 iPhone 에서 소리가 안 나는 일이 많았음)
//  - 한 번 들은 소리는 기기에 저장 → 인터넷 없이도 (설정에서 한꺼번에 받을 수도 있음)
//  - 소리 파일이 없거나 못 받으면 브라우저 음성 합성(en-US, 일본어 단어장은 ja-JP)으로 대신
import { state } from './store'
import { JA } from './lang'
import type { Item } from './data'

const player = typeof Audio !== 'undefined' ? new Audio() : null
if (player) {
  player.preload = 'auto'
  ;(player as HTMLAudioElement & { playsInline?: boolean }).playsInline = true
}

export const audioUrl = (au: string) => `./audio/${au}.mp3`

let onFail: (why: string) => void = () => {}
export function onSpeakFail(f: (why: string) => void): void {
  onFail = f
}

function synth(text: string): void {
  if (!('speechSynthesis' in window)) {
    onFail('소리 파일을 받지 못했고, 이 브라우저는 음성 합성도 지원하지 않아요.')
    return
  }
  const s = window.speechSynthesis
  if (s.speaking || s.pending) s.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = JA ? 'ja-JP' : 'en-US'
  u.rate = state.rate
  let started = false
  u.onstart = () => (started = true)
  s.speak(u)
  setTimeout(() => {
    if (!started && !s.speaking) onFail('소리를 내지 못했어요. 인터넷에 연결된 상태에서 한 번 들으면 그다음부터는 인터넷 없이도 나와요.')
  }, 2500)
}

/** 표현 소리 내기 (앞에 나던 소리는 멈춤) */
export function play(it: Pick<Item, 'en' | 'au'>): void {
  if (!player || !it.au) {
    synth(it.en)
    return
  }
  try {
    window.speechSynthesis?.cancel()
  } catch {}
  player.pause()
  player.src = audioUrl(it.au)
  player.playbackRate = state.rate
  ;(player as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true
  player.currentTime = 0
  const p = player.play()
  p?.catch((e: DOMException) => {
    // 자동 재생이 막힌 경우(NotAllowedError)는 조용히 넘어감 — 🔊 를 누르면 남
    if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return
    synth(it.en)
  })
}

/** 미리 받아 두기 (다음 카드) */
export function preload(it: Pick<Item, 'au'> | undefined): void {
  if (it?.au) fetch(audioUrl(it.au)).catch(() => {})
}
