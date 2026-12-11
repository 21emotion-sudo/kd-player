// 빌드한 단어장(dist/)을 플레이어 저장소의 vocab/ 로 옮김 (소리 audio/ 는 그대로 두고 나머지만 바꿈)
//   npm run build && node scripts/to-player.mjs   → git add ../vocab && 커밋 → main + gh-pages 에 push
import { cpSync, readdirSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist'), out = join(root, '..', 'vocab')
if (!existsSync(join(dist, 'index.html'))) throw new Error('먼저 npm run build')
for (const f of readdirSync(out)) if (f !== 'audio') rmSync(join(out, f), { recursive: true, force: true })
for (const f of readdirSync(dist)) if (f !== 'audio') cpSync(join(dist, f), join(out, f), { recursive: true })
// 새 소리 파일(다이어리 단어)은 public/audio = ../vocab/audio 에 바로 만들어지므로 옮길 것 없음
console.log('vocab/ 갱신:', readdirSync(out).filter((f) => f !== 'audio').join(', '))
