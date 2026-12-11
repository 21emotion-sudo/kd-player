import { defineConfig, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

// 빌드 번호 (설정 화면에 보임)
const BUILD = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13) // 20261206T1530

// 인터넷 없이 쓰기: 빌드가 끝나면 dist 의 파일 전부를 미리 저장하는 sw.js 를 만듦
// (파일이 바뀌면 캐시 이름이 바뀌어 새 버전이 받아짐)
const offline = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'vocab-sw',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir
    },
    closeBundle() {
      const files: string[] = []
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f)
          // 소리 파일(audio/)은 미리 받지 않음 — 들을 때 또는 설정의 '소리 모두 받기'로
          if (statSync(p).isDirectory()) relative(outDir, p) !== 'audio' && walk(p)
          else if (f !== 'sw.js') files.push(p)
        }
      }
      walk(outDir)
      const h = createHash('sha256')
      for (const p of files.sort()) h.update(p).update(readFileSync(p))
      const urls = ['./', ...files.map((p) => './' + relative(outDir, p).split('\\').join('/'))]
      const tpl = readFileSync('src/sw-template.js', 'utf8')
      writeFileSync(
        join(outDir, 'sw.js'),
        tpl.replace('__CACHE__', 'vocab-' + h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(urls)),
      )
    },
  }
}

// 상대 경로(base './') → GitHub Pages 하위 주소(/vocab-coach/)에서도 그대로 동작
export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [offline()],
  build: { target: 'es2022', outDir: 'dist', assetsInlineLimit: 0 },
})
