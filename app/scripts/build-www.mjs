// 웹 플레이어(저장소 루트)를 앱용 www/ 로 복사하고, 앱에서만 필요한 몇 군데를 고칩니다.
//   node scripts/build-www.mjs        (app/ 폴더에서)
// 웹판 파일은 건드리지 않습니다. 기준 문장을 못 찾으면 멈춥니다 (웹판이 바뀐 경우 → 아래 PATCHES 를 맞춤).
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(APP, '..');
const OUT = join(APP, 'www');
const WEB = 'https://malnmal.com/';

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1. 파일 복사 (단어장 소리는 넣지 않고 웹에서 받음: 매일 새 소리가 늘기 때문)
for (const f of ['index.html', 'manifest.webmanifest', 'version.json', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) cpSync(join(ROOT, f), join(OUT, f));
cpSync(join(ROOT, 'lib'), join(OUT, 'lib'), { recursive: true });
if (existsSync(join(ROOT, 'fonts'))) cpSync(join(ROOT, 'fonts'), join(OUT, 'fonts'), { recursive: true });   // 2.x 자체 글꼴 (Jua·Pretendard, fonts/fonts.css) – 빠지면 앱은 기기 글꼴로 보임
if (existsSync(join(ROOT, 'img'))) cpSync(join(ROOT, 'img'), join(OUT, 'img'), { recursive: true });   // 1.32.0 로그인·첫 안내 그림
if (existsSync(join(ROOT, 'guide'))) cpSync(join(ROOT, 'guide'), join(OUT, 'guide'), { recursive: true });   // 그림 사용 설명서
if (existsSync(join(ROOT, 'ja'))) cpSync(join(ROOT, 'ja'), join(OUT, 'ja'), { recursive: true, filter: s => !s.includes(join('ja', 'voc', 'audio')) });   // 1.61.6 일본어 단어장 소리(24MB)는 공개판에서   // 1.59.0 일본어 맛보기 (iframe, 같은 출처라 앱 안에 함께 넣음)
// 2.6.4~ 앱 크기 (Play AAB 150MB): 일본어 Day 는 앱 안에 각 단계 처음 몇 개만 넣음 – 하루 1~5 · 출장 1~3.
// 나머지는 jaFetch 가 웹에서 받고(한 번 받은 Day 는 기기에 저장), index.json · words.json · 그림(img)은 모두 넣어 목록·단어장은 오프라인에서도 보임 (관리 세션 합의 12-19)
const JA_KEEP = { data: 5, trip: 3 };
let jaCut = 0;
for (const [story, keep] of Object.entries(JA_KEEP)) for (const lv of ['', 'adv', 'c1']) {
  const dir = join(OUT, 'ja', 'data', ...(story === 'trip' ? ['trip'] : []), ...(lv ? [lv] : []));
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir)) { const m = /^ep(\d+)\.(json|mp3)$/.exec(f); if (m && +m[1] > keep) { rmSync(join(dir, f)); jaCut++; } }
}
console.log(`  일본어 Day: 앱 안에는 하루 1~${JA_KEEP.data} · 출장 1~${JA_KEEP.trip} 만 (${jaCut}개 파일은 온라인)`);
cpSync(join(ROOT, 'vocab'), join(OUT, 'vocab'), { recursive: true, filter: s => !s.includes(join('vocab', 'audio')) });

// 2. 고칠 곳: [파일, 기준 문장, 바꿀 문장, 나와야 하는 횟수]
const PATCHES = [
  ['index.html', "'\\n메일(스팸함 포함)의 [바로 로그인] 단추를 누르거나, 6자리 코드를 아래에 입력해 주세요.'", "'\\n메일(스팸함 포함)에서 6자리 코드를 확인해 아래에 입력해 주세요.\\n(메일의 [바로 로그인] 단추는 앱이 아니라 웹판을 엽니다)'", 1],   // 2.4.16 링크 로그인은 웹 주소 → 앱은 코드 입력
  ['index.html', ' 웹앱 주소 보내기</span>', ' 앱 알려 주기</span>', 0],   // 2.9.74 처음 화면 공유 카드 없어짐(오너: 카톡 공유만) → 0번이어도 됨   // 앱 이름(말통→말N말 2.9.43)이 바뀌어도 맞도록 이름 뒤만 고침   // 2.4.13 공유 단추 (앱은 스토어 주소를 보냄 – store.js appShareApp)
  ['index.html', '\n<head>\n', '\n<head>\n<script>window.KDP_NATIVE = 1;</script>\n', 1],   // 2.4.0: 주석 안에도 <head> 글자가 생겨 줄 단위로 찾음
  ['index.html', '</body>', '<script src="native/store.js"></script>\n</body>', 1],
  // 12-27 웹 2.10.76 부터 CSP connect-src 가 좁아져 malnmal.com 이 빠짐 → 앱의 실시간 갱신(app-live/manifest.json)이 막혀 새 판을 못 받았음. 앱 판에만 malnmal.com 을 더함
  ['index.html', "connect-src 'self' ", "connect-src 'self' https://malnmal.com ", 1],
  ['index.html', '</head>', '<script src="native/stt.js"></script>\n<script src="native/vaultkey.js"></script>\n</head>', 1],   // 12-24 비밀 자료함 보안 칩 열쇠 (window.KDP_VKEY)   // 12-21 휴대폰 음성 인식 – 웹 스크립트보다 먼저 SpeechRecognition 을 채움 (native/stt.js)
  // 앱 안에서는 Google 로그인 버튼을 쓰지 않음 (앱 내장 화면에서 Google 이 막고, 애플은 Google 로그인이 있으면 Apple 로그인도 요구)
  ['index.html', "if (!AUTH.gid) { box.style.display = 'none'; return; }", "if (!AUTH.gid || window.KDP_NATIVE) { box.style.display = 'none'; return; }", 0],   // 2.9.49 부터 웹이 직접 Capacitor 에서 숨김 → 0번이어도 됨,
  // 모든 서버 요청에 app=1 → 서버가 승인 없이 가입시키고, 잠금 안내를 앱용 문구로
  ['index.html', 'const q = new URLSearchParams(API_FN[fn](args));', "const q = new URLSearchParams(API_FN[fn](args)); if (window.KDP_NATIVE) q.set('app', '1');", 1],
  ['index.html', "body: JSON.stringify(Object.assign({}, body, { fn, t: AUTH.t || '' }))", "body: JSON.stringify(Object.assign({}, body, { fn, t: AUTH.t || '', app: window.KDP_NATIVE ? 1 : 0 }))", 1],   // 2.3.17: 열쇠가 언제나 마지막
  // 앱 안에서 다른 결제 방법 안내 금지 (애플 3.1.1). 횟수 -1 = 1번 이상. 마지막에 '관리자에게' 가 하나라도 남으면 멈춤
  ['index.html', ' · 추가 분야 월 3,000원 · 관리자에게 문의', '', 0],   // 0 = 있으면 고치고 없어도 됨 (웹판에서 '추가 분야' 요금이 없어지는 중 – 12-20 오너 결정)
  ['index.html', '계속 들으려면 관리자에게 문의', '계속 들으려면 설정 › 멤버십 · 후원에서 구독', -1],
  ['index.html', '구독은 관리자에게 문의', '구독은 설정 › 멤버십 · 후원에서', -1],
  ['index.html', "'(관리자에게 문의)'", "''", -1],
  // 앱 이름: 플레이어 1.55.0부터 '말통'를 그대로 씀 (예전 AD플레이어 바꾸기 패치 6개 뺌)
  // 1.59.0 일본어 맛보기: 앱 안 파일 서버는 폴더 주소에 index.html 을 붙여 주지 않으므로 파일 이름까지
  ['index.html', "? '../ja/' : 'ja/', location.href)", "? '../ja/' : 'ja/index.html', location.href)", 1],
  // ja 화면: 새 Day 가 앱 업데이트 없이 보이게 data/ 는 공개판에서 먼저 받고(5초), 안 되면 앱 안 파일. 소리도 글을 받은 곳에서
  ['ja/index.html', "async function getJSON(u) { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return r.json(); }", "const JA_WEB = '" + WEB + "ja/'; async function getJSON0(u, ms) { const c = ms ? new AbortController() : null; const t = c && setTimeout(() => c.abort(), ms); try { const r = await fetch(u, { cache: 'no-cache', signal: c ? c.signal : undefined }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { if (t) clearTimeout(t); } } async function getJSON(u) { if (/^data\\//.test(u)) { try { const j = await getJSON0(JA_WEB + u, 5000); Object.defineProperty(j, '_b', { value: JA_WEB }); return j; } catch (e) { } } return getJSON0(u); }", 1],
  ['ja/index.html', 'au.src = `data/${EP.audio}`;', 'au.src = (EP._b || \'\') + `data/${EP.audio}`;', 1],
  ['ja/index.html', "const u = new URL('data/' + file, location.href).href;", "const u = new URL(((WD && WD._b) || '') + 'data/' + file, location.href).href;", 1],
  // 앱에서 팔지 않는 '추가 분야' 요금은 요금 안내(me.price)에서 뺌 – 영어 잠금 안내·멤버십 줄·일본어 잠금(kdj.acc) 모두 여기서 읽음
  ['index.html', "LIB = lib; await DB.put('kv', 'lib', lib);", "if (lib && lib.me && lib.me.price) lib.me.price = String(lib.me.price).replace(/ · 추가 분야[^·]*/g, ''); LIB = lib; await DB.put('kv', 'lib', lib);", 1],
  // 앱 안 파일 서버(안드로이드·iOS)는 점 없는 주소('vocab/')를 맨 위 index.html 로 보냄 → 단어장 iframe 에 말통이 다시 뜸. 파일 이름까지 적음
  ['index.html', "? '../vocab/' : 'vocab/', location.href)", "? '../vocab/' : 'vocab/index.html', location.href)", 1],
  ['index.html', "? '../ja/voc/' : 'ja/voc/', location.href)", "? '../ja/voc/' : 'ja/voc/index.html', location.href)", 1],
  // 1.62.0 일본어 Day 를 플레이어가 직접 재생: ja/data/(json·mp3·img) 를 공개판 먼저(응답 6초) → 안 되면 앱 안 파일. 새 Day 가 앱 업데이트 없이 보임
  ['index.html', "const jaUrl = p => new URL('data/' + p, JA_URL).href;", "const jaUrl = p => new URL('data/' + p, JA_URL).href; const jaFetch = (p, o) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 6000); return fetch('" + WEB + "ja/data/' + p, Object.assign({}, o, { signal: c.signal })).then(r => { clearTimeout(t); if (!r.ok) throw 0; return r; }).catch(() => { clearTimeout(t); return fetch(new URL('data/' + p, JA_URL).href, o); }); };", 1],
  ['index.html', 'fetch(jaUrl(', 'jaFetch((', -1],
  // 1.62.3 iOS 사파리용 맨 위 색 띠: 앱(웹뷰)은 상태 표시줄을 따로 그리므로 숨김. 1.62.3+
  ['index.html', '<div id="topTint" aria-hidden="true">', '<div id="topTint" aria-hidden="true" style="display:none">', 1],
  // 앱 가입은 승인 없이 바로 시작 (서버 Store.gs appEnter_)
  ['index.html', '처음이신가요? 메일 주소로 인증코드를 받아 입력하면 <b>이용 신청</b>이 됩니다.<br>관리자가 확인하면 메일로 알려 드리고, 앱에서 바로 다이어리를 받아 볼 수 있습니다.',
    '처음이신가요? 메일 주소로 인증코드를 받아 입력하면 바로 <b>무료 체험</b>이 시작됩니다.', -1],
  // 1.22+: 가입 실명 (앱에서는 승인 없이 바로 시작이므로 '관리자 확인' 문구를 뺌)
  ['index.html', '처음 오셨네요. 실명과 코드를 넣고 "신청"을 누르면 이용 신청이 됩니다.', '처음 오셨네요. 실명과 코드를 넣고 "시작"을 누르면 바로 무료 체험이 시작됩니다.', -1],
  ['index.html', '처음 오셨네요. 관리자가 누구신지 알아볼 수 있게 <b>실명</b>을 적어 주세요.', '처음 오셨네요. <b>실명</b>을 적어 주세요.', -1],
  ['index.html', "실명을 적어 주세요 (2글자 이상).\\n관리자가 누구신지 확인한 뒤 승인합니다.", '실명을 적어 주세요 (2글자 이상).', -1],
  ['index.html', "처음 오셨네요. 실명을 적고 \"' + (p.type === 'code' ? '신청' : '이용 신청') + '\"을 눌러 주세요.' + (refPre() ? '\\n누르면 바로 시작해요.' : '\\n관리자가 확인하면 메일로 알려 드립니다.')", "처음 오셨네요. 실명을 적고 \"' + (p.type === 'code' ? '시작' : '시작하기') + '\"을 눌러 주세요.'", 1],   // 2.4.13 형태 (refPre 추가)
  ['index.html', "function refPre() { return !!localStorage.getItem('kdp.ref') && verGE(AUTH.v, '5.13.7'); }", "function refPre() { return false; }   // 앱: 웹 추천 링크 혜택(정식 출시 전 영구 회원) 안내 안 함", 1],
  // 2.8.0 맛보기 끝 문구: 앱에서는 맞춤형 구독(ad_custom_yearly)이 아직 숨김이라 '회원이 되어 주세요' 대신 열릴 예정만 알림 (애플 3.1.1 – 앱 안에서 살 수 없는 등급 권유 피함). CUSTOM START 로 상품을 열 때 이 줄을 지움
  ['index.html', "MY_UP = '", "MY_UP = '맞춤형 구독은 앱에서 곧 열려요', MY_UP_WEB = '", 1],
  // 2.8.7 내 등급 줄: 스토어 구독은 자동 갱신이라 만료일을 '○○까지'로 보이지 않음 (끝나는 것처럼 읽힘)
  ['index.html', "till = me.exp ? ' (' + me.exp + '까지)' : ''", "till = me.exp && !(window.kdpStoreSub && window.kdpStoreSub(me)) ? ' (' + me.exp + '까지)' : ''", 1],
  ["index.html", "if (p.type === 'code') $('#gOk').textContent = '신청';", "if (p.type === 'code') $('#gOk').textContent = '시작';", -1],
  ['index.html', '<button class="btn" id="gApply" style="display:none">이용 신청</button>', '<button class="btn" id="gApply" style="display:none">시작하기</button>', -1],
  ["index.html", "$('#gOk').textContent = isNew ? '신청' : '확인';", "$('#gOk').textContent = isNew ? '시작' : '확인';", -1],
  // 서비스 워커는 앱에서 쓰지 않음 (파일이 앱 안에 있음)
  ['index.html', "if ('serviceWorker' in navigator && window.isSecureContext && !(window.google && google.script)) {", "if (!window.KDP_NATIVE && 'serviceWorker' in navigator && window.isSecureContext && !(window.google && google.script)) {", 1],
];
// 1.61.6 일본어 단어장 (ja/voc): 소리는 공개판, 단어 자료는 공개판 먼저(6초) → 안 되면 앱 안 data/
if (existsSync(join(OUT, 'ja', 'voc', 'assets'))) for (const f of readdirSync(join(OUT, 'ja', 'voc', 'assets')).filter(f => f.endsWith('.js')).map(f => join('ja', 'voc', 'assets', f))) {
  if (!readFileSync(join(OUT, f), 'utf8').includes('./audio/')) continue;
  PATCHES.push([f, '`./audio/${', '`' + WEB + 'ja/voc/audio/${', 1]);
  PATCHES.push([f, 'fetch("./data/vocab.json",{cache:"no-cache"})', 'fetch("' + WEB + 'ja/voc/data/vocab.json",{cache:"no-cache",signal:self.AbortSignal&&AbortSignal.timeout?AbortSignal.timeout(6000):void 0}).then(r=>{if(!r.ok)throw 0;return r}).catch(()=>fetch("./data/vocab.json",{cache:"no-cache"}))', 1]);
}
const vocabJs = readdirSync(join(OUT, 'vocab', 'assets')).filter(f => f.endsWith('.js')).map(f => join('vocab', 'assets', f));
for (const f of vocabJs) {
  PATCHES.push([f, '`./audio/${', '`' + WEB + 'vocab/audio/${', 1]);
  PATCHES.push([f, '"serviceWorker"in navigator', 'false', 1]);
}

for (const [file, from, to, n] of PATCHES) {
  const p = join(OUT, file);
  const s = readFileSync(p, 'utf8');
  const got = s.split(from).length - 1;
  // n: 정확한 횟수 · -1 = 1번 이상 · 0 = 0번 이상(있으면 고침, 웹판에서 없어질 예정인 문구)
  if (n === 0 ? false : n === -1 ? got < 1 : got !== n) { console.error(`✗ ${file}: "${from.slice(0, 60)}" ${got}번 (기대 ${n === -1 ? '1번 이상' : n + '번'})`); process.exit(1); }
  writeFileSync(p, s.split(from).join(to));
}

const left = readFileSync(join(OUT, 'index.html'), 'utf8').match(/.{0,50}관리자에게 문의.{0,30}/g);
if (left) { console.error('✗ 앱 화면에 "관리자에게 문의" 안내가 남음 → PATCHES 에 추가:\n  ' + left.join('\n  ')); process.exit(1); }

// 3. 스토어 결제 코드 묶기
mkdirSync(join(OUT, 'native'), { recursive: true }); cpSync(join(APP, 'native', 'stt.js'), join(OUT, 'native', 'stt.js')); cpSync(join(APP, 'native', 'vaultkey.js'), join(OUT, 'native', 'vaultkey.js'));   // 묶지 않고 그대로 (head 에서 바로 읽힘)
await build({ entryPoints: [join(APP, 'native', 'store.js')], bundle: true, format: 'iife', target: ['es2019', 'safari14'], minify: true, outfile: join(OUT, 'native', 'store.js'), logLevel: 'warning' });

const v = JSON.parse(readFileSync(join(ROOT, 'version.json'), 'utf8')).v;
// 4. 앱 실시간 갱신용 목록 (native/live.js): 파일마다 sha256. 앱에 든 것 = live-base.json, 공개판 app-live/manifest.json 도 같은 내용
//    MIN_NATIVE = 이 www 가 필요로 하는 가장 낮은 앱 빌드 번호(versionCode). 새 네이티브 플러그인을 쓰게 되면 그 AAB 의 versionCode 로 올림
const MIN_NATIVE = 2;
const files = {};
// 12-31 폴더마다 맨 앞에 받을 'live-stamp.txt'(내용 = 나머지 파일 전체의 해시 → 판마다 다르고, 같은 내용이면 같음 · id 가 날마다 바뀌지 않음).
//   1.0.19 까지의 live.js 는 지난 판에서 그대로 쓰는 파일을 fs.copy 로 새 폴더에 옮기는데, Filesystem.copy 는 상위 폴더를 만들지 않아
//   'Missing parent directory' 로 실패 → 한 번 실시간 판을 받은 휴대폰은 다음 판을 영영 못 받았음(부인 폰 2.20.1 에서 멈춤, 벨 점검 화면).
//   각 폴더의 첫 파일을 늘 새로 받게(writeBin recursive) 해 두면 옛 live.js 에서도 폴더가 먼저 생겨 copy 가 성공함.
const STAMP = 'live-stamp.txt';
(function walk(d) {
  for (const e of readdirSync(join(OUT, d), { withFileTypes: true })) {
    const p = d ? d + '/' + e.name : e.name;
    if (e.isDirectory()) walk(p);
    else if (p !== 'live-base.json' && p !== 'manifest.json' && e.name !== STAMP) files[p] = createHash('sha256').update(readFileSync(join(OUT, p))).digest('hex');
  }
})('');
const rest = Object.fromEntries(Object.keys(files).sort().map(k => [k, files[k]]));
const stampTxt = createHash('sha256').update(JSON.stringify(rest)).digest('hex') + '\n', stamps = {};
for (const d of [...new Set(Object.keys(rest).map(p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''))].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))) {
  const sp = d ? d + '/' + STAMP : STAMP; writeFileSync(join(OUT, sp), stampTxt); stamps[sp] = createHash('sha256').update(stampTxt).digest('hex');
}
const sorted = Object.assign({}, stamps, rest);   // 순서가 뜻이 있음: 폴더 표지가 먼저 (JSON 글자 순서 그대로 서명 · 앱이 이 순서로 받음)
const id = v + '-' + createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 10);
{ const h = readFileSync(join(OUT, 'index.html'), 'utf8'), m = h.match(/connect-src ([^;"]*)/);
  if (m && !/(^|\s)(https:\/\/malnmal\.com|https:|\*)(\s|$)/.test(m[1])) { console.error('✗ index.html CSP connect-src 가 https://malnmal.com 을 막음 → 실시간 갱신 안 됨'); process.exit(1); } }
writeFileSync(join(OUT, 'live-base.json'), JSON.stringify({ id, v, minNative: MIN_NATIVE, at: Date.now(), files: sorted }));   // at: 12-27 앱이 이보다 먼저 서명된 판은 받지 않음
console.log(`www/ 준비 완료 (웹판 v${v} + 스토어 결제 · 실시간 갱신 id ${id})`);
if (!existsSync(join(OUT, 'native', 'store.js'))) process.exit(1);
