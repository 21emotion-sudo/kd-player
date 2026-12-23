/* 2.10.26 (오너: "앱을 실행시키고 사용하면서 느리다고 생각될 수 있는 요소들 … 면밀하게 개선"):
   공개판 index.html 의 큰 스크립트에서 설명 주석과 빈칸만 뺌 (이름 바꾸기 · 코드 고치기 없음) → 내려받기와 첫 실행이 가벼워짐.
   관리자판(me-d68b88c2)은 그대로 둠. 줄이다가 문제가 보이면 원래 파일을 그대로 둠 (공개판은 언제나 나감).
   Usage: node tools/minify_public.cjs index.html   (terser 가 설치되어 있어야 함) */
const fs = require('fs'), f = process.argv[2] || 'index.html';
(async () => {
  let minify; try { ({ minify } = require('terser')); } catch (e) { console.log('terser 없음 · 그대로 둠'); return; }
  const s = fs.readFileSync(f, 'utf8'), re = /<script>([\s\S]*?)<\/script>/g; let m, big = null;
  while ((m = re.exec(s))) if (!big || m[1].length > big[1].length) big = { at: m.index, len: m[0].length, js: m[1], 1: m[1] };
  if (!big || big.js.length < 100000) { console.log('큰 스크립트 없음 · 그대로 둠'); return; }
  let r; try { r = await minify(big.js, { compress: false, mangle: false, format: { comments: false, inline_script: true, ascii_only: false, max_line_len: 2000 } }); }
  catch (e) { console.log('줄이기 실패 · 그대로 둠:', e.message); return; }
  const out = s.slice(0, big.at) + '<script>' + r.code + '\n</script>' + s.slice(big.at + big.len);
  const cnt = (x, w) => x.split(w).length - 1;
  for (const w of ['관리자에게 문의', 'function init', 'function checkUpdate', 'function bootDone']) if (cnt(out, w) !== cnt(s, w)) { console.log('확인 실패 (' + w + ') · 그대로 둠'); return; }
  if (/<\/script/i.test(r.code)) { console.log('스크립트 끝 글자가 들어 있음 · 그대로 둠'); return; }
  try { new Function(r.code); } catch (e) { console.log('문법 확인 실패 · 그대로 둠:', e.message); return; }
  fs.writeFileSync(f, out); console.log('줄임', s.length, '→', out.length);
})();
