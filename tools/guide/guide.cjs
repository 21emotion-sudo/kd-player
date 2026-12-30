// Builds the picture user guide (guide/index.html + guide/img/*.jpg) from the PUBLIC build (index.html).
// It opens the app with sample data (tools/guide/fixtures), takes phone-size screenshots, puts red numbers on the
// buttons and writes the numbered explanations next to them. Button names are read from the app itself, so when the
// app's design or wording changes, running this again brings the guide up to date.
// Run from the repo:  python3 tools/make_public.py . && node tools/guide/guide.cjs
// (.github/workflows/guide.yml runs both on every push to main.)  Needs: playwright (chromium) + a Korean font.
// It stops with an error, and writes nothing, when a button it explains is gone: then the texts below need a look.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..'), FX = path.join(__dirname, 'fixtures'), OUTD = path.join(ROOT, 'guide');
const IMG = path.join(OUTD, 'img');
const PORT = +process.env.GUIDE_PORT || 8795;
const MP3 = fs.readFileSync(path.join(FX, 'day001.mp3'));
const V = JSON.parse(fs.readFileSync(path.join(FX, 'sample-vocab.json'), 'utf8'));
const KD = JSON.parse(fs.readFileSync(path.join(FX, 'sample-kd.json'), 'utf8'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg' };
const KO = { v: 1, day: 1, title_ko: '1일차. 중단된 인수인계', lines: [
  { s: '', k: '7:30 a.m. The PMC', ko: '오전 7시 30분. PMC 현장 사무실 – 운영 중인 Terminal A와 반쯤 지어진 Terminal B 사이의 가설 사무실.' },
  { s: '', k: 'Even in December', ko: '12월인데도 햇볕이 벌써 강하다.' },
  { s: '', k: "Joe Lee, the PMC", ko: 'PMC의 새 시니어 공항 건축가 Joe Lee가 서울에서 막 도착했다.' },
  { s: 'David', k: 'Joe, welcome on board', ko: 'Joe, 합류를 환영해요.' },
  { s: 'David', k: 'I hope the flight', ko: '비행이 너무 힘들지 않았길 바라요. 가운데 좌석에서 밤을 새운 사람 얼굴이네요.' },
  { s: 'Joe', k: 'Close enough', ko: '거의 맞아요. 그래도 빨리 시작하고 싶으니 봐주지 마세요.' },
  { s: 'David', k: "Good, because I won't", ko: '좋아요, 안 봐줄 거니까. Priya가 서류 일로 데려가기 전에 현황부터 알려 줄게요.' },
  { s: 'David', k: 'The structure of Terminal B', ko: 'Terminal B 골조는 사실상 끝났고, 제가 밤잠을 설치는 건 지붕과 외장이에요.' },
  { s: 'Joe', k: "That's more or less", ko: '입찰 문서에서 대충 그렇게 읽었어요.' },
  { s: 'Joe', k: 'Where do we stand', ko: '제출 서류는 어떤 상황이에요?' },
  { s: 'David', k: "That's the awkward part", ko: '그게 곤란한 부분이에요. 전임자 Mark가 3주 전에 꽤 급하게 떠났어요.' },
  { s: 'David', k: 'On paper we have', ko: '서류상 밀린 제출 서류가 140건쯤이고, 그중 상당수는 이미 14일 검토 기간을 넘겼어요.' }] };
const F = (id, name) => ({ id, name, size: MP3.length, mod: 5, mime: 'audio/mpeg' });
const ME = { email: 'minsoo.kim@example.com', paid: true, ai: 30, adv: false, plan: 'paid', maxDay: 0, exp: '2027-03-31', role: 'pmc', disc: ['arch'], nd: 1, ndisc: 1,
  hero: null, lapsed: false, start: '', pace: false, next: '', top: 3, lock: '', voice: '' };   /* 2.10.51 voice = 서버 v5.8.0+ (AI 대화가 열림) */
const DAY = '2026-12-16';   // the pictures always show this weekday (Wed), so they do not change with the date of the run

/* ------------------------------------------------------------------ what the guide says
   Each section: shots; each shot: the numbered items, in number order. An item: s = selector(s) that get the SAME
   number, p = where the number sits (tl tr bl br tc bc l r), t = the explanation (HTML). {L:#id} = that button's
   name as the app shows it now. Settings (scroll: true) is split into as many pictures as it needs. */
const SECTIONS = [
  { id: 'start', h: '처음 시작 · 홈 화면에 추가', how: '휴대폰 브라우저로 앱을 처음 열면 로그인 화면이 나옵니다. <b>로그인하기 전에 먼저 홈 화면에 추가</b>하고, 홈 화면에 생긴 아이콘으로 열어서 로그인하세요. 이 안내는 로그인 뒤에도 하루 한 번, 그리고 <a href="#set">설정</a>의 <span class="k">📱 홈 화면에 추가하는 방법</span>에서 다시 볼 수 있습니다. (홈 화면 아이콘으로 열면 나오지 않습니다)',
    shots: [{ name: '00_start', prep: 'start', items: [
      { s: '#gA2', p: 'tr', t: '<b>홈 화면에 추가</b>: 휴대폰과 브라우저에 맞는 방법이 나옵니다.<br>· <b>아이폰</b>: Safari 공유 버튼(네모에 위쪽 화살표) → <b>홈 화면에 추가</b>. iOS 16.3 이하는 <b>Safari에서만</b> 됩니다 (Chrome·카카오톡에서는 <b>주소 복사</b> 단추 → Safari에 붙여 넣기).<br>· <b>안드로이드</b>: <b>홈 화면에 추가</b> 단추 → 설치 (카카오톡 안이면 <b>Chrome으로 열기</b>).<br>추가하지 않고 메일 링크나 카카오톡에서 열면 <b>열 때마다 인증코드를 다시 받아야</b> 할 수 있고, 아이폰은 일주일 넘게 안 열면 <b>받아 둔 파일도 지워집니다</b>.' },
      { s: '#gEmail', p: 'bl', t: '<b>메일 주소</b>: 승인받은(또는 새로 신청할) 메일 주소.' },
      { s: '#gSend', p: 'tr', t: '<b>{L:#gSend}</b>: 이 주소로 6자리 인증코드를 보냅니다. 메일(스팸함 포함)의 코드를 넣으면 로그인됩니다. 한 번 로그인하면 그 아이콘(브라우저)에서 <b>90일</b> 동안 유지되고, 앱을 쓰는 동안에는 저절로 이어집니다.' },
      { s: '#gate .gnote', p: 'bl', t: '<b>처음이신가요?</b> 코드를 넣으면 이용 신청이 됩니다. 승인되면 메일로 알려 드립니다.' }] }] },
  { id: 'home', h: '처음 화면 (2.0)', how: '앱을 열면 나오는 화면입니다. <b>오늘의 한 편</b>을 바로 듣거나, 큰 칸 4개 중 하나를 눌러 그 안에서 더 고릅니다. 예전 화면이 편하면 설정 → <b>새 화면 (2.0) 쓰기</b>를 끄세요.',
    shots: [{ name: '00b_home', prep: 'home', items: [
      { s: '#u2Lang', p: 'bl', t: '<b>공부할 외국어</b>: 영어 · 일본어를 고릅니다.' },
      { s: '.hbW', p: 'bl', t: '<b>기능 소개 배너</b>: 드라마 다이어리 · AI대화 · 통역 · 단어·표현 4장이 5초마다 넘어갑니다. 옆으로 밀거나 양쪽 화살표로 넘기고, 배너를 누르면 그 기능으로 들어갑니다. 홈에서 화면을 옆으로 밀면 다른 기능 화면으로도 넘어갑니다.' },
      { s: '#u2D', p: 'tr', t: '<b>오늘의 한 편</b>: 새 Day나 듣던 Day를 바로 재생합니다. 아래 줄에서 내 이름 · 역할을 바꿀 수 있습니다.' },
      { s: '#u2Tabs', p: 'bl', t: '<b>위쪽 탭</b>: <b>홈</b> · <b>드라마</b>(중급 · 상급 · 이어 듣기 · 모든 Day 목록 · 단어 복습) · <b>AI대화</b>(상황을 골라 외국어로 말하기) · <b>통역</b>(마주 보고 한국어 ↔ 외국어) · <b>단어</b>(단어 카드 · 저장한 표현) 를 바로 엽니다. 화면을 옆으로 밀어도 차례로 넘어갑니다.' },
      { s: '#u2St', p: 'tr', t: '<b>오늘의 학습</b>: 듣기 · 대화 · 복습 3가지 중 오늘 한 것과 연속 공부한 날. 누르면 펼쳐집니다.' },
      { s: '#ndNav', p: 'tc', t: '<b>아래 메뉴</b>: <b>라운지로</b>(새 소식 · 친구 초대) · <b>친구</b> · <b>대화방</b>(친구와 글 · 자료 나누기) · <b>자료함</b>(비밀번호로 잠그는 나만의 보관함) · <b>내정보</b>. 라운지 · 대화방 안에서도 같은 메뉴가 아래에 나옵니다. 말풍선을 길게 누르면 복사 · 반응 · 신고 메뉴가 나옵니다.' }] }] },
  { id: 'talk', h: 'AI와 대화', how: '처음 화면의 <b>AI와 대화</b>. 상황을 고르면 AI가 상대역이 되어 목소리로 대화합니다. 한국어로 말해도 알아듣고 외국어로 이어 가며, 내가 한 말은 화면에 더 자연스러운 표현으로 고쳐 보여 줍니다.',
    shots: [{ name: '12_talk', prep: 'talk', items: [
      { s: '#tkOwn', p: 'tr', t: '<b>어떤 상황에서 대화할까요?</b>: 지금 고른 상황. <b>🎲 다른 상황</b>을 누르면 다른 상황을 골라 줍니다.' },
      { s: '#tkPre', p: 'tr', t: '<b>상황 칸</b>: 현장 회의 · 자재 납품 · 공항 · 호텔 · 식당 같은 상황을 눌러 바로 고릅니다. <b>직접 상황 만들기</b>로 내 상황을 적을 수도 있습니다. 아래로 내리면 나와 AI 상대의 성별, 드라마에서 배운 단어로 대화하기가 있습니다.' },
      { s: '#tkRoT', p: 'tr', t: '<b>역할 직접 정하기</b>: 내 역할과 상대 역할, 상황을 직접 적습니다.' },
      { s: '#tkStart', p: 'tr', t: '<b>이 상황으로 시작</b>: 마이크를 허락하면 바로 대화가 시작됩니다. 하루 쓸 수 있는 시간은 구독에 따라 다르고, 다 쓰면 글로 이어서 대화합니다.' }] }] },
  { id: 'interp', h: '통역', how: '처음 화면의 <b>통역</b>. 휴대폰을 사이에 두고 마주 앉아 번갈아 말하면, 한국어는 외국어로 · 외국어는 한국어로 글과 소리로 옮겨 줍니다.',
    shots: [{ name: '13_interp', prep: 'interp', items: [
      { s: '#itEn', p: 'bl', t: '<b>상대 쪽 화면</b>: 마주 앉은 사람이 읽기 좋게 거꾸로 보입니다. 상대가 외국어로 말하면 여기에 적힙니다.' },
      { s: '#itMic', p: 'tr', t: '<b>통역 시작</b>: 누르면 듣기 시작합니다. 다시 누르면 멈춥니다. 번갈아 말하면 됩니다.' },
      { s: '#itSens', p: 'tr', t: '<b>감도</b>: 주변이 시끄러우면 낮추고, 소리가 작으면 높입니다.' },
      { s: '#itKo', p: 'tl', t: '<b>내 쪽 화면</b>: 내가 한국어로 말하면 옮긴 외국어가 여기와 상대 쪽에 함께 나옵니다.' },
      { s: '#itMid', p: 'bl', t: '<b>단추 줄</b>: 옆으로 밀면 <b>상황</b>(예: 현장 회의 – 그 상황에 맞는 말로 옮김) · <b>마주 보기</b>(상대 쪽 글을 거꾸로) · <b>🎧 이어폰</b>(옮긴 말을 소리로 들려줌)이 더 있습니다.' }] }] },
  { id: 'main', h: '기본 화면', how: '앱을 열면 보이는 화면입니다. 위에는 메뉴, 가운데는 대화 말풍선, 아래는 재생 단추가 있습니다.',
    shots: [{ name: '01_main', prep: 'main', items: [
      { s: '#u2Back', p: 'bl', t: '<b>말앤말 그림</b>: 처음 화면으로 돌아갑니다.' },
      { s: '#bList', p: 'bl', t: '<b>{L:#bList}</b>: 날짜(Day)를 고르는 목록을 엽니다.' },
      { s: '#tt', p: 'bc', t: '<b>제목</b>: 지금 듣는 날짜와 제목입니다. 눌러도 목록이 열립니다.' },
      { s: '#bVoc', p: 'bl', t: '<b>{L:#bVoc}</b>: 오늘의 단어를 외우고 복습합니다. (아래 <a href="#voc">단어장</a>)' },
      { s: '#bAsk', p: 'bl', t: '<b>{L:#bAsk}</b>: 지금 문장에 대해 AI에게 한국어로 물어봅니다. (아래 <a href="#ask">{L:#bAsk}</a>)' },
      { s: '#bPrint', p: 'bl', t: '<b>{L:#bPrint}</b>: 그날 대본을 PDF 파일로 저장하거나 인쇄합니다.' },
      { s: '#bSet', p: 'bl', t: '<b>{L:#bSet}</b>: 글자 크기, 한글 번역 보이기, 구독 트랙 등. (아래 <a href="#set">설정</a>)' },
      { s: '#lyrIn .b.on', p: 'tr', pad: 4, t: '<b>말풍선</b>: 테두리가 진한 것 = 지금 나오는 문장. 아래 작은 글씨는 한글 번역입니다.<br>· <b>한 번 누르기</b> = 그 문장부터 재생<br>· <b>길게 꾹 누르기</b> = 메뉴: ✨ AI 강사 · 이 문장 반복 · 여러 문장 고르기 (→ <a href="#lp">길게 누르기 메뉴</a>)' }] }] },
  { id: 'sync', h: '새 다이어리 받기', how: '앱을 열면 <b>목록을 먼저</b> 보여 줍니다. 음성은 <b>날짜를 눌러 재생할 때</b> 그날 것만 받습니다 (한 번 받은 날은 인터넷 없이도 들을 수 있음). 받는 동안 위 제목 자리에 진행 상황이 보이고, 다 받으면 사라집니다. 미리 다 받아 두려면 설정 › 미리 받아 두기.',
    shots: [{ name: '01b_sync', prep: 'sync', clip: 'top', wide: true, items: [
      { s: '#tStat', p: 'tr', pad: 3, t: '<b>⬇ 45% · 3개</b>: 음성을 받는 중입니다 (진행률 · 남은 개수). 새 에피소드 확인은 앱을 열 때 뒤에서 조용히 합니다.<br>아래 작은 글씨 = 이번에 받을 <b>총 용량</b>. 데이터가 걱정되면 와이파이에서 여세요.<br><b>⚠ 오프라인</b> = 인터넷 없음 (받아 둔 날은 그대로 들을 수 있음) · <b>🔒 로그인 필요</b> = 다시 로그인.' }] }] },
  { id: 'ctl', h: '아래 재생 단추', how: '화면 맨 아래에 있습니다.',
    shots: [{ name: '02_controls', prep: 'ctlOpen', clip: 'ctl', wide: true, items: [
      { s: '#seek', p: 'tc', pad: 3, t: '<b>재생 위치</b>: 동그라미를 끌어서 원하는 곳으로 옮깁니다. 왼쪽은 지난 시간, 오른쪽은 전체 길이.' },
      { s: '#bPrev', p: 'tc', t: '<b>처음으로</b>: 그날 처음으로. 한 번 더 누르면 <b>이전 날</b>.' },
      { s: '#bRew', p: 'tc', t: '<b>이전 말풍선</b>: 앞 문장으로. 누르고 있으면 계속 넘어갑니다.' },
      { s: '#bPlay', p: 'tc', pad: 0, t: '<b>재생 / 멈춤</b>' },
      { s: '#bFf', p: 'tc', t: '<b>다음 말풍선</b>: 다음 문장으로. 누르고 있으면 계속.' },
      { s: '#bNext', p: 'tc', t: '<b>다음 날</b>' },
      { s: '#bLoop', p: 'tl', t: '<b>반복</b>: 누를 때마다 바뀝니다.<br>끔 → <b>이 문장</b> 이 문장만 N번 → <b>1A</b> 한 문장씩 N번씩 끝까지 → <b>1day</b> 그날 전체를 N바퀴 → <b>Aday</b> 고른 날 전체를 차례로 N바퀴 → 끔<br>(N = "반복 횟수". Aday는 날짜를 2개 이상 골랐을 때. 고른 문장이 있으면 그 문장들만: 이 문장 → 1A → A 전체)' },
      { s: '#bFlip', p: 'tc', t: '<b>한/영 바꾸기</b>: 단추 그림이 지금 상태입니다. 흰 카드(말풍선)에 큰 글씨로 들어간 말과, 아래 작은 줄의 말. 누를 때마다 <b>English 카드 + 한글 줄</b> ↔ <b>한글 카드 + English 줄</b>로 바뀝니다. 한글 카드는 한글을 보고 영어로 말해 보는 연습용.' },
      { s: '#bFocus', p: 'tr', t: '<b>가사 크게</b>: 메뉴와 단추를 줄이고 말풍선을 크게. (<a href="#focus">가사 크게</a>)' },
      { s: '#ctl .cell:has(#nV)', p: 'l', t: '<b>반복 횟수</b>: 반복할 때 몇 번씩 들을지 (− / +).' },
      { s: '#ctl .cell:has(#gV)', p: 'l', t: '<b>따라말하기 텀</b>: 문장이 끝날 때마다 따라 말할 시간을 줍니다. ×1 = 문장 길이만큼 쉼, ×0 = 쉬지 않고 이어 듣기.' },
      { s: '#ctl .cell:has(#rV)', p: 'l', t: '<b>재생 속도</b>: 0.8(느리게) ~ 1.2(빠르게).' }] }] },
  { id: 'lp', h: '길게 누르기 메뉴 (✨ AI 강사)', how: '모르는 문장이 나오면 그 말풍선을 <b>길게 꾹</b> 누르세요. 메뉴 맨 위 <b>✨ AI 강사에게 묻기</b>를 누르면 그 문장을 두고 한국어로 (또는 🎤 말로) 물어볼 수 있습니다. 앱을 처음 열면 이 순서를 1분 동안 직접 따라 해 봅니다 (설정 → "처음 사용법 다시 보기").',
    shots: [{ name: '02b_menu', prep: 'lpmenu', items: [
      { s: '#lpQ', p: 'tl', t: '<b>길게 누른 문장</b>' },
      { s: '#lpAI', p: 'tl', t: '<b>✨ AI 강사에게 묻기</b>: 이 문장의 뜻·쓰임, "이렇게 말해도 돼요?"를 한국어로 묻습니다. (아래 <a href="#ask">AI 강사</a>)' },
      { s: '#lpRep', p: 'tl', t: '<b>이 문장 반복</b>: 이 문장만 반복 횟수만큼 듣습니다.' },
      { s: '#lpSel', p: 'tl', t: '<b>여러 문장 고르기</b>: 이 문장부터 골라 두고, 다른 말풍선을 짧게 눌러 더 고릅니다. (<a href="#sel">문장 고르기</a>)' }] }] },
  { id: 'sel', h: '문장 고르기', how: '말풍선을 길게 꾹 → 메뉴에서 <b>✓ 여러 문장 고르기</b>를 누르면 ✓ 가 붙으며 골라집니다. 그다음부터는 짧게 눌러도 더 고를 수 있습니다.',
    shots: [{ name: '03_select', prep: 'select', items: [
      { s: ['#lyrIn .b.sel', '#lyrIn .b.sel ~ .b.sel'], p: 'l', pad: 4, t: '<b>고른 문장</b>: 테두리와 ✓ 표시. 다시 누르면 빠집니다.' },
      { s: '#selN', p: 'br', t: '<b>고른 개수</b>' },
      { s: '#bSelPlay1', p: 'tc', t: '<b>{L:#bSelPlay1}</b>: 고른 문장을 한 문장씩 N번씩 반복합니다.' },
      { s: '#bSelPlayA', p: 'tc', t: '<b>{L:#bSelPlayA}</b>: 고른 문장을 처음부터 끝까지 차례로 N바퀴.' },
      { s: '#bSelAsk', p: 'tc', t: '<b>{L:#bSelAsk}</b>: 고른 문장에 대해 AI에게 묻기.' },
      { s: '#bSelClr', p: 'tc', t: '<b>{L:#bSelClr}</b>: 고른 것을 모두 풀기.' }] }] },
  { id: 'focus', h: '가사 크게', how: '현장에서 휴대폰을 멀리 두고 볼 때 좋습니다. 위 메뉴와 아래 설정 줄이 사라지고 말풍선만 크게 보입니다.',
    shots: [{ name: '04_focus', prep: 'focus', items: [
      { s: '#bFocus', p: 'tc', t: '<b>원래대로</b>: 다시 누르면 보통 화면으로 돌아갑니다.' }] }] },
  { id: 'list', h: '목록 (날짜 고르기)', how: '왼쪽 위 <span class="k">{L:#bList}</span>을 누르면 열립니다.',
    shots: [{ name: '05_list', prep: 'list', items: [
      { s: '#tabs button[data-k=continuous]', p: 'tl', t: '<b>중급</b>: 기본 다이어리. 숫자 = 받은 날 수.' },
      { s: '#tabs button[data-k=adv]', p: 'bc', t: '<b>상급</b>: 더 길고 어려운 이야기. 한글 번역은 기본으로 숨겨져 있습니다. 기본 구독도 상급 Day 1–30은 들을 수 있습니다.' },
      { s: '#tabs button[data-k=pl]', p: 'br', t: '<b>재생목록</b>: 내가 저장한 날짜 묶음 ("목록 저장"으로 만듦).' },
      { s: '#plist .row[data-id=D3]', p: 'tl', t: '<b>날짜 줄</b>: 누르면 그날을 엽니다. 오른쪽 ✓ = 휴대폰에 받아 둠 (인터넷 없이도 재생). 🔒 = 아직 열리지 않은 날.' },
      { s: '#plist .row[data-id=D1] .ck', p: 'bl', t: '<b>네모 칸</b>: 눌러서 여러 날을 체크합니다. 숫자 = 듣는 순서.' },
      { s: '#pickN', p: 'tl', t: '<b>체크한 날 수</b>' },
      { s: '#side .pfoot .stp', p: 'tr', t: '<b>여러 날 반복 횟수</b>: 체크한 날들을 몇 번 들을지.' },
      { s: '#bQueue', p: 'tl', t: '<b>{L:#bQueue}</b>: 체크한 날들을 순서대로 재생.' },
      { s: '#bPlSave', p: 'tc', t: '<b>{L:#bPlSave}</b>: 체크한 날들을 "재생목록"으로 저장.' },
      { s: '#bPickPrint', p: 'tc', t: '<b>{L:#bPickPrint}</b>: 체크한 날들을 한 PDF로 저장·인쇄.' },
      { s: '#bPickClr', p: 'tr', t: '<b>{L:#bPickClr}</b>: 체크를 모두 풀기.' },
      { s: '#bSyncNow', p: 'tr', t: '<b>{L:#bSyncNow}</b>: 새 다이어리를 지금 바로 받아 오기. (앱을 열면 자동으로도 받습니다)' },
      { s: '#bSort', p: 'bl', t: '<b>정렬</b>: 날짜순 ↑ / ↓ 바꾸기.' },
      { s: '#bListClose', p: 'br', t: '<b>{L:#bListClose}</b>' },
      { s: '#porder', p: 'tr', t: '<b>재생 순서</b>: 체크한 날의 순서. 오른쪽 ≡ 를 끌어서 바꾸고, ✕ 로 빼기.' }] }] },
  { id: 'days', h: '여러 날 이어 듣기 방식', how: '목록에서 날짜를 2개 이상 체크하고 <span class="k">▶ 선택 날짜 재생</span>. 날짜를 차례로 이어 듣고, 아래 <b>반복</b> 단추로 날짜 단위 반복을 고릅니다.',
    shots: [{ name: '06_days', prep: 'days', clip: 'ctl', wide: true, items: [
      { s: '#bLoop', p: 'tl', pad: 3, t: '<b>1day</b>: 한 날짜를 반복 횟수만큼 돌고 다음 날짜로. (Day 1 ×N → Day 2 ×N)<br><b>Aday</b>: 고른 날 전체를 처음부터 끝까지 반복 횟수만큼. (Day 1 → Day 2 → Day 1 → Day 2)' }] }] },
  { id: 'set', h: '설정', how: '오른쪽 위 <span class="k">{L:#bSet}</span> 단추. 맨 위 <b>설정 찾기</b> 칸에 <b>글자</b>, <b>알림</b>처럼 적으면 그 설정만 보여 줍니다. 맨 위 노란 단추가 바로 이 설명서입니다. 아래로 밀면 더 있습니다.',
    shots: [{ name: '07_set', prep: 'set', scroll: '#sheetSet .bd', items: [
      { s: '#sheetSet .set:has(#fe)', t: '<b>영어 글자 크기</b>' },
      { s: '#sheetSet .set:has(#fk)', t: '<b>한글 번역 글자 크기</b>' },
      { s: 'label:has(#ko)', t: '<b>한글 번역 보이기</b>: 끄면 영어만 보입니다.' },
      { s: 'label:has(#sv)', t: '<b>주어·동사 색</b>: 주어와 동사에 색을 넣어 문장 뼈대를 보여 줍니다.' },
      { s: 'label:has(#gl)', t: '<b>단어 뜻 (괄호 안 한글)</b>: 끄면 단어 뜻을 번역 아래에 모아서 보여 줍니다.' },
      { s: 'label:has(#ph)', t: '<b>인물 사진 보이기</b>' },
      { s: 'label:has(#cutO)', t: '<b>그날의 한 컷(삽화) 보이기</b>: 그날 이야기의 한 장면 그림이 제목 아래에 나옵니다. 그림을 누르면 크게 봅니다. 그림이 있는 날만 보이고, 출력·PDF에도 들어갑니다.' },
      { s: 'label:has(#cutBgO)', t: '<b>삽화를 바탕에 연하게</b>: 같은 그림을 말풍선 뒤에 아주 연하게 깝니다. 글씨가 잘 안 보이면 끄세요.' },
      { s: 'label:has(#dimO)', t: '<b>지금 문장 말고는 흐리게</b>: 지금 나오는 문장만 또렷하게.' },
      { s: 'label:has(#wake)', t: '<b>재생 중 화면 켜 두기</b>: 듣는 동안 화면이 꺼지지 않게.' },
      { s: 'label:has(#office)', t: '<b>사무실 모드</b>: ▶를 두 번 눌러야 소리가 납니다. 사무실에서 실수로 소리가 나는 것을 막습니다.' },
      { s: '#sheetSet .set:has(#gx)', t: '<b>따라말하기 텀</b>: 아래 재생 단추의 "따라말하기 텀"과 같은 설정입니다. 화면이 꺼져 있으면 쉬지 않고 재생합니다.' },
      { s: '#sheetSet .set:has(#rate)', t: '<b>재생 속도</b>: 아래 재생 단추의 "재생 속도"와 같은 설정입니다.' },
      { s: '#sheetSet .set:has([data-dl])', t: '<b>미리 받아 두기</b>: 꺼 두면(기본) 목록만 먼저 보이고 날짜를 눌러 재생할 때 받습니다. 켜 두면 새 다이어리를 저절로 휴대폰에 받아 둡니다 (인터넷 없는 현장용, 데이터 많이 씀).' },
      { s: '#trkSet', t: '<b>내 구독 트랙</b>: 맨 위 줄은 <b>내 구독 상태</b>입니다. 무료 회원은 <b>승인된 날부터 30일 동안 모든 기능</b>(다이어리·상급·단어장·AI 강사)을 쓸 수 있고, 그 뒤에는 <b>무료 회원</b>으로 계속 들을 수 있습니다 (트랙은 처음 한 번만 고름). <b>분야</b>에서 <b>건설·엔지니어링</b>을 누르면 바로 밑에 <b>자리</b>(설계자·시공자·감리자·PMC·운영자)와 <b>세부</b>가 펼쳐집니다 (한 번 더 누르면 접힘). 고른 뒤 <span class="k">트랙 저장</span>. 처음에는 모두 발주자대리인 · 건축(Joe) 이야기이고, 고른 트랙의 주인공 이야기가 <b>그날의 Day부터</b> 나옵니다 (지난 Day·진도는 그대로). 하루에 3가지까지 바꿔 볼 수 있습니다. 점선 분야는 준비 중이며 차례로 열립니다. 그동안은 발주자대리인 · 건축 이야기가 나옵니다.' },
      { s: '#acctSet', t: '<b>구독 계정 · 로그아웃</b>: 로그아웃하면 이 휴대폰에 받은 다이어리 파일도 지워집니다.' },
      { s: '#sheetSet .set:has(#bWipe)', t: '<b>저장 공간</b>: 휴대폰에 받은 파일의 크기. "모두 지우기" 후에도 다시 받을 수 있습니다.' }] }] },
  { id: 'ask', h: '{L:#bAsk}', how: '위 <span class="k">{L:#bAsk}</span> 단추, 또는 문장을 고른 뒤 <span class="k">{L:#bSelAsk}</span>. 한국어로 물어보면 한국어로 답합니다.',
    shots: [{ name: '08_ask', prep: 'ask', items: [
      { s: '#sheetAsk .akctx', p: 'tr', t: '<b>질문할 문장</b>: 영어 문장과 한글 번역.' },
      { s: '#akPrev', p: 'bl', t: '<b>◀ ▶</b>: 앞 문장 / 뒤 문장으로 바꾸기.' },
      { s: '#akQ', p: 'tr', t: '<b>질문 쓰는 칸</b>: 예) "이 문장을 ○○○ 이렇게 말하면 안 돼?"' },
      { s: '#akMic', p: 'tr', t: '<b>🎤 누른 채 말하기</b>: 말하고 손을 떼면 받아 적어 바로 질문합니다.' },
      { s: '#akGo', p: 'tl', t: '<b>{L:#akGo}</b>: 앱 안에서 바로 답을 받습니다.' },
      { s: '#akLeft', p: 'tr', t: '<b>오늘 남은 횟수</b>: 기본 하루 20번 · 상급 30번 (무료 체험 중에는 20번, 질문·회화 합쳐서). 매일 다시 채워집니다. 다 쓰면 <b>Claude 앱에서 묻기</b> 단추가 나와서 Claude 앱(웹)으로 물을 수 있습니다.' },
      { s: '#akAns', p: 'tr', t: '<b>답</b>: 새 답이 맨 위에 나옵니다.' }] }] },
  { id: 'prt', h: '출력 · PDF 저장', how: '위 <span class="k">{L:#bPrint}</span> 단추. 목록에서 여러 날을 체크했다면 그 날들을 한 번에 출력합니다.',
    shots: [{ name: '09_print', prep: 'print', items: [
      { s: '#prtWhat', p: 'tr', t: '<b>출력할 것</b>: 지금 연 날, 또는 목록에서 체크한 날들.' },
      { s: '#prtPdf', p: 'tr', t: '<b>{L:#prtPdf}</b>: 영어·한글·단어가 담긴 A4 PDF를 만듭니다. 만든 뒤 나오는 단추로 휴대폰에 저장하거나 카카오톡·메일로 보낼 수 있습니다.' },
      { s: '#prtPrint', p: 'tr', t: '<b>{L:#prtPrint}</b>: 프린터로 바로 인쇄.' }] }] },
  { id: 'voc', h: '단어장', how: '위 <span class="k">{L:#bVoc}</span> 단추. 하루 정해진 개수의 단어와 다이어리에 나온 표현을 외웁니다. 목록 아래쪽에는 그날 드라마 다이어리에 나온 단어 · 표현 묶음이 있습니다.',
    shots: [{ name: '10_vocab', prep: 'vocab', frame: true, items: [
      { s: ['#d-prev', '#d-next'], p: ['bl', 'tr'], t: '<b>◀ 날짜 ▶</b>: 다른 날의 단어 보기. "오늘" 표시 = 오늘 분량.' },
      { s: '#w-cal', p: 'bl', t: '<b>달력</b>: 날짜를 골라 이동.' },
      { s: '#w-search', p: 'br', t: '<b>찾기</b>: 단어 검색.' },
      { s: '#goalbox summary', p: 'bl', t: '<b>외움 0/목표</b>: 오늘 외운 수 / 목표. 옆 단추로 하루 목표 개수(5~50)·범위·품사를 바꿉니다.' },
      { s: '#w-shuf', p: 'br', t: '<b>섞기</b>: 단어 순서를 섞습니다.' },
      { s: '#hide .hseg', p: 'bl', t: '<b>가리기 (영어 / 뜻)</b>: 누른 쪽을 가려서 스스로 떠올려 봅니다. 다시 누르면 모두 보임.' },
      { s: '#blind', p: 'br', t: '<b>힌트</b>: 가린 상태에서 첫 글자 힌트를 보이거나 감춥니다.' },
      { s: 'li.row', p: 'l', t: '<b>단어 줄</b>: 누르면 자세히 열립니다 (예문, 🔊 발음 듣기, ☆ 별표). 가린 글자도 보입니다. 다시 누르면 접힘.' },
      { s: 'button.chk', p: 'l', t: '<b>○ 외웠어요</b>: 외운 단어에 체크. 손가락으로 끌면 여러 줄을 한 번에 체크. 체크한 단어는 복습에 나옵니다.' },
      { s: '#w-test', p: 'tl', t: '<b>체크한 단어 복습</b>: 카드로 복습을 시작합니다.' },
      { s: '#w-hidedone', p: 'tr', t: '<b>외운 것 숨기기</b>: 체크한 단어를 목록에서 감춥니다.' },
      { s: '.tabbar .to-player', p: 'tc', t: '<b>말앤말 그림</b>: 앱 처음 화면으로 돌아가기.' },
      { s: '.tabbar button[data-view=today]', p: 'tc', t: '<b>복습</b>: 복습할 단어 카드. 빨간 숫자 = 오늘 복습할 단어 수.' },
      { s: '.tabbar button[data-view=settings]', p: 'tc', t: '<b>설정</b>: 단어장 설정 (보기·발음·소리·내 기록).' }] }] },
  { id: 'end', h: '무료 체험이 끝나면', how: '가입하면 <b>승인된 날부터 30일 동안 모든 기능</b>(다이어리·상급·단어장·AI 강사)을 쓸 수 있습니다. 체험 중에는 하루 한 번 남은 날짜를 알려 주고, <a href="#set">설정</a>의 내 구독 트랙 맨 위에도 나옵니다. 체험이 끝나도 잠기지 않고 <b>무료 회원</b>으로 계속 들을 수 있습니다: <b>중급은 오늘 Day만</b>, <b>상급은 이번 주 월요일 편(발주자대리인·건축) 하나</b>를 일주일 동안, AI 강사 질문·회화는 합쳐서 <b>주 5번</b>. 친구에게 거는 전화는 <b>하루 5번 · 한 번에 10분</b>이고, 받는 전화는 제한이 없습니다. 비공개 전화(상대 화면에 내 이름이 뜨지 않는 전화)는 구독하면 걸 수 있습니다. 지난 Day·단어장·트랙 변경은 구독하면 열립니다.',
    shots: [{ name: '11_ended', prep: 'lite', items: [
      { s: '#plist .row:not(.locked)', p: 'tr', t: '<b>오늘 Day</b>: 무료 회원은 중급의 오늘 Day 하나가 목록에 나옵니다. <b>진도(Day)는 그대로 이어집니다</b> (평일마다 다음 Day).' },
      { s: '#plist .lockrow', p: 'bc', pad: 6, t: '<b>잠금 안내</b>: 지난 Day는 구독 회원 전용이라 🔒 안내와 요금이 나옵니다. 구독하면 바로 모두 열립니다.' }] }] }];

/* ------------------------------------------------------------------ page helpers */
function serve() {
  return http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p); if (!f.startsWith(ROOT)) { r.writeHead(403); r.end(); return; }
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
  }).listen(PORT);
}
async function mock(ctx) {
  await ctx.addInitScript(() => { localStorage.setItem('kdp.tok', 'TOK'); localStorage.setItem('kdp.em', 'minsoo.kim@example.com'); localStorage.setItem('kdp.areq', '1'); localStorage.setItem('kdp.oneWin', '1'); localStorage.setItem('kdp.aok', Date.now()); localStorage.setItem('kdp.tut', '1'); localStorage.setItem('kdp.tip.set', '1'); localStorage.setItem('kdp.tip.list', '1'); localStorage.setItem('kdp.pn0102', '1'); localStorage.setItem('kdp.pn0110', '1'); localStorage.setItem('kdp.pn0110b', '1');   /* 처리방침 안내 띠가 단추를 가리지 않게 */ try { const s = JSON.parse(localStorage.getItem('kdp.s') || '{}'); if (!s.ob) { s.ob = 1; localStorage.setItem('kdp.s', JSON.stringify(s)); } } catch (e) { } });   /* 2.10.51 설명서도 새 디자인(아래 메뉴 · 공부방)으로 찍음 (2.10.31~2.10.50 은 예전 화면으로 찍었음) · 처음 설정(이름·성별 4단계)은 마친 것으로 */
  const kd = { days: KD.days.map(d => Object.assign({}, d, { date: d.date || DAY })) };
  await ctx.route(/script\.google\.com/, rt => {
    const rq = rt.request(); let p = Object.fromEntries(new URL(rq.url()).searchParams), out;
    if (rq.method() === 'POST') { try { const b = JSON.parse(rq.postData() || '{}'); if (b && b.fn && !/^(talk|talkLive|talkFix|say|conv|interp|liveTok|liveEnd|ask|dict)$/.test(b.fn)) p = Object.assign(p, b); } catch (e) { } }   /* 2.10.41 앱의 보통 부름도 본문(POST)으로 옴 */
    if (rq.method() === 'POST' && !p.fn) { rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, r: { t: '…', left: 28, max: 30 } }) }); return; }
    if (p.fn === 'cfg') out = { ok: true, r: { auth: true, gid: '', v: '5.19.15', kk: '' } };   /* 2.10.51 지금 서버 판 – AI 대화 · 통역 · 공부방 메뉴가 열림 */
    else if (p.fn === 'lib') out = { ok: true, r: { me: ME, at: 1, ask: true, faces: [], ko: [{ id: 'KO1', name: 'Airport_Diaries_Day001_ko.json', size: 1, mod: 7 }], folders: [
      { key: 'continuous', label: '중급', files: [F('D1', 'Airport_Diaries_Day001_continuous.mp3'), F('D2', 'Airport_Diaries_Day002_continuous.mp3'), F('D3', 'Airport_Diaries_Day003_continuous.mp3')] },
      { key: 'compc', label: '모음', files: [] }, { key: 'adv', label: '상급', files: [F('A1', 'Airport_Diaries_ADV_Day001_continuous.mp3')] }] } };
    else if (p.fn === 'text' && p.id === 'KO1') out = { ok: true, r: JSON.stringify(KO) };
    else if (p.fn === 'chunk') { const s = +p.s, n = +p.n; out = { ok: true, r: MP3.subarray(s, s + n).toString('base64') }; }
    else if (p.fn === 'vocab') out = { ok: true, r: { v: 'guide', free: false, start: '', hero: null, freeWords: 0, freeWdays: 0, freeKd: 30, items: V.items, kd, counts: V.counts, source: V.source } };
    else if (p.fn === 'ask') out = { ok: true, r: { t: '"bring you up to speed"는 "지금 상황을 빠르게 알려 주다"라는 뜻이에요. 회의에 늦게 온 동료에게 "Let me bring you up to speed."라고 하면 자연스러워요.', left: 29, max: 30 } };
    else if (p.fn === 'ai') out = { ok: true, r: { max: 30, used: 1, left: 29, server: true } };
    else out = { ok: false, e: 'n/a ' + p.fn };
    rt.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  });
}
// numbers on the page: [{s: [sel..], n, p: [pos..], pad}] -> list of missing selectors
async function badges(target, list) {
  return target.evaluate(list => {
    document.querySelectorAll('.gdL').forEach(e => e.remove());
    const L = document.createElement('div'); L.className = 'gdL'; L.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:99999';
    const W = innerWidth, H = innerHeight, R = 12, miss = [];
    for (const it of list) it.s.forEach((s, k) => {
      const el = document.querySelector(s);
      const r = el && el.getBoundingClientRect();
      if (!el || !r.width || !r.height || r.bottom < 0 || r.top > H) { miss.push(s); return; }
      const p = it.pad === undefined ? 2 : it.pad, ps = it.p[k] || it.p[0] || 'tl';
      const bx = document.createElement('div');
      bx.style.cssText = `position:fixed;left:${r.left - p}px;top:${r.top - p}px;width:${r.width + 2 * p}px;height:${r.height + 2 * p}px;border:2px solid #e53935;border-radius:8px;box-sizing:border-box`;
      L.appendChild(bx);
      const X = { tl: r.left - p, bl: r.left - p, l: r.left - p, tr: r.right + p, br: r.right + p, r: r.right + p, tc: r.left + r.width / 2, bc: r.left + r.width / 2 }[ps];
      const Y = { tl: r.top - p, tr: r.top - p, tc: r.top - p, bl: r.bottom + p, br: r.bottom + p, bc: r.bottom + p, l: r.top + r.height / 2, r: r.top + r.height / 2 }[ps];
      const x = Math.max(R + 1, Math.min(W - R - 1, X)), y = Math.max(R + 1, Math.min(H - R - 1, Y));
      const b = document.createElement('div'); b.textContent = it.n;
      b.style.cssText = `position:fixed;left:${x - R}px;top:${y - R}px;width:${2 * R}px;height:${2 * R}px;border-radius:50%;background:#e53935;color:#fff;font:700 13px/24px 'Pretendard Variable',system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 1px 4px rgba(0,0,0,.4)`;
      L.appendChild(b);
    });
    document.body.appendChild(L);
    return miss;
  }, list);
}
const clear = t => t.evaluate(() => document.querySelectorAll('.gdL').forEach(e => e.remove()));
const arr = x => Array.isArray(x) ? x : [x];

const PREP = {
  async start(pg) {
    await pg.evaluate(() => { closeAll(); Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
      Object.assign(A2, { ios: true, and: false, inapp: false, other: false }); showGate(); clearTimeout(toastT); $('#toast').style.display = 'none'; });
  },
  async sync(pg) { await PREP.main(pg); await pg.evaluate(() => { INFL.guideDemo = new Promise(() => { }); PROG.guideDemo = 0.45; syncLeft = 3; syncBytes = 14.2 * 1048576; setChip(); }); },   /* 2.10.30: '새 에피소드 확인 중'은 이제 안 보여서 받는 중 모습으로 */
  async lite(pg) {   // 1.24.2: the trial no longer locks – a 무료 회원 keeps today's Day (server 5.5.9+)
    await pg.evaluate(() => { try { closeVoc(); } catch (e) { } });
    await PREP.main(pg);
    await pg.evaluate(() => { closeAll(); const fo = LIB.folders.find(x => x.key === 'continuous'); fo.files = fo.files.slice(-1);
      LIB.me = Object.assign({}, LIB.me, { plan: 'free', paid: false, adv: false, lite: true, picked: true, advLock: '',
        lock: '지난 Day는 구독 회원 전용입니다 · 구독하면 바로 열립니다 · 기본 구독 월 9,900원 · 상급 구독 월 13,900원' });
      S.tab = 'continuous'; renderTabs(); renderList(); openList(); });
    await pg.waitForTimeout(300);
  },
  async ctlOpen(pg) { await PREP.main(pg); await pg.evaluate(() => { S.stO = true; stUI(); }); await pg.waitForTimeout(200); },
  async home(pg) {
    await pg.evaluate(() => { hideGate(); Object.defineProperty(navigator, 'webdriver', { get: () => true, configurable: true }); A2.ios = false; syncMsg = ''; syncBytes = 0; setChip();
      closeAll(); S.why2 = 1; if (typeof U2SUB !== 'undefined') U2SUB = ''; setMode('home'); $('#homeMain').scrollTop = 0; clearTimeout(toastT); $('#toast').style.display = 'none'; });
    await pg.waitForTimeout(300);
  },
  async main(pg) {
    await pg.evaluate(() => { try { if ($('#itp').classList.contains('on')) itClose(); } catch (e) { } });   /* 2.10.51 통역 화면을 닫고 */
    await pg.evaluate(() => { if (MODE !== 'diary') { setMode('diary'); openTrack(fileById('D1'), { play: false }); } });
    await pg.waitForFunction(() => document.querySelectorAll('#lyrIn .b').length > 3, null, { timeout: 15000 });

    await pg.evaluate(() => { if (typeof stUI === 'function') { S.stO = false; stUI(); } });
    await pg.evaluate(() => { hideGate(); Object.defineProperty(navigator, 'webdriver', { get: () => true, configurable: true }); A2.ios = false;
      syncMsg = ''; syncBytes = 0; setChip(); });
    await pg.evaluate(() => { closeAll(); lpClose(); setFocus(false); sel = new Set(); markSel(); pick = []; renderList(); dmShow(); });
    await pg.evaluate(() => { au.currentTime = 22; }); await pg.waitForTimeout(500);
    await pg.evaluate(() => { const el = document.querySelectorAll('#lyrIn .b')[2]; $('#lyr').scrollTop = el.offsetTop - 260; });
  },
  async lpmenu(pg) { await PREP.main(pg); await pg.evaluate(() => { const el = document.querySelectorAll('#lyrIn .b')[2]; $('#lyr').scrollTop = el.offsetTop - 75; lpOpen(2); }); },
  async select(pg) { await PREP.main(pg); await pg.evaluate(() => { const el = document.querySelectorAll('#lyrIn .b')[2]; $('#lyr').scrollTop = el.offsetTop - 75; sel = new Set([2, 3]); markSel(); }); },
  async focus(pg) { await PREP.main(pg); await pg.evaluate(() => setFocus(true)); },
  async list(pg) {
    await PREP.main(pg);
    await pg.evaluate(() => {
      openList(); pick = ['D1', 'D2']; renderList(); dmShow();
      const T = { D2: 'First Site Walk', D3: 'The Missing Submittal' };
      for (const k in T) { const e = document.querySelector(`#plist .row[data-id=${k}] .t2`); if (e) e.textContent = T[k]; }
      const r2 = $('#porder').children, last = r2[r2.length - 1];
      if (last) { const w = document.createTreeWalker(last, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (/Handover, Interrupted/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace('Handover, Interrupted', T.D2); }
    });
  },
  async days(pg) { await PREP.main(pg); await pg.evaluate(() => { pick = ['D1', 'D2']; renderList(); dmShow(); }); },
  async set(pg) { await PREP.main(pg); await pg.evaluate(() => openSet()); },
  async talk(pg) { await PREP.home(pg); await pg.evaluate(() => { openTalk(); $('#tkBd').scrollTop = 0; }); await pg.waitForTimeout(500); },   /* 2.10.51 */
  async interp(pg) { await PREP.home(pg); await pg.evaluate(() => itOpen()); await pg.waitForTimeout(500); await pg.waitForTimeout(1500); await pg.evaluate(() => { $('#itMid').scrollLeft = 0; }); await pg.waitForTimeout(300); },
  async ask(pg) {
    await PREP.main(pg); await pg.evaluate(() => openAsk(4)); await pg.waitForTimeout(300);
    await pg.fill('#akQ', 'bring you up to speed 가 무슨 뜻이야?'); await pg.evaluate(() => $('#akGo').onclick()); await pg.waitForTimeout(700); await pg.fill('#akQ', '');
    await pg.evaluate(() => { const c = document.querySelector('#sheetAsk .akctx'); if (c) c.scrollIntoView({ block: 'start' }); }); await pg.waitForTimeout(300);   /* 2.10.51 새 디자인: 위 그림이 커서 답이 보이게 내림 */
  },
  async print(pg) { await PREP.main(pg); await pg.evaluate(() => $('#bPrint').click()); },
  async vocab(pg) { await PREP.main(pg); await pg.evaluate(() => $('#bVoc').click()); await pg.waitForTimeout(1800); }
};

(async () => {
  const srv = serve();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  await ctx.clock.setSystemTime(new Date(DAY + 'T10:00:00+09:00'));
  await mock(ctx);
  const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.goto(`http://localhost:${PORT}/`);
  await pg.waitForFunction(() => typeof syncing !== 'undefined' && LIB && !syncing, null, { timeout: 60000 });
  await pg.evaluate(() => openTrack(fileById('D1'), { play: false })); await pg.waitForTimeout(1500);
  await pg.addStyleTag({ content: '*{transition:none!important;animation:none!important}' });
  const VER = await pg.evaluate(() => VER);
  // button names as the app shows them now
  const ids = new Set(); for (const sct of SECTIONS) for (const x of [sct.h, sct.how, ...sct.shots.flatMap(s => s.items.map(i => i.t))]) for (const m of x.matchAll(/\{L:([^}]+)\}/g)) ids.add(m[1]);
  const LBL = await pg.evaluate(ids => Object.fromEntries(ids.map(s => { const e = document.querySelector(s); if (!e) return [s, null];
    const sp = e.querySelector(':scope > span'), t = ((sp && sp.textContent) || e.textContent || '').replace(/\s+/g, ' ').trim();
    return [s, t.replace(/\s*[·(].*$/, '') || e.title || null]; })), [...ids]);
  const bad = Object.keys(LBL).filter(k => !LBL[k]); if (bad.length) throw new Error('이름을 못 찾은 단추: ' + bad.join(', '));
  const fill = s => s.replace(/\{L:([^}]+)\}/g, (_, k) => LBL[k].replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;'));
  fs.mkdirSync(IMG, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'guide-')), made = [], problems = [];
  const html = [];
  let fr = null;
  for (const sct of SECTIONS) {
    const parts = [];
    for (const sh of sct.shots) {
      await PREP[sh.prep](pg); await pg.waitForTimeout(400);
      if (sh.frame) { fr = pg.frames().find(x => x.url().includes('/vocab/')); if (!fr) throw new Error('단어장 화면이 열리지 않음');
        await fr.addStyleTag({ content: '*{transition:none!important;animation:none!important}' }); }
      const target = sh.frame ? fr : pg;
      const items = sh.items.map((it, i) => ({ s: arr(it.s), p: arr(it.p || 'tr'), pad: it.pad, n: i + 1, t: it.t }));
      const clip = sh.clip === 'top' ? await pg.evaluate(() => ({ x: 0, y: 0, width: innerWidth, height: Math.ceil(Math.max($('#top').getBoundingClientRect().bottom, $('#tStat').getBoundingClientRect().bottom) + 90) })) : sh.clip ? await pg.evaluate(() => { const r = $('#ctl').getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top - 14), width: innerWidth, height: innerHeight - Math.max(0, r.top - 14) }; }) : undefined;
      if (!sh.scroll) {
        const miss = await badges(target, items); if (miss.length) problems.push(sh.name + ': ' + miss.join(', '));
        const f = sh.name + '.jpg'; await pg.screenshot({ path: path.join(tmp, f), type: 'jpeg', quality: 82, clip }); made.push(f);
        await clear(target);
        parts.push({ img: f, wide: sh.wide, items });
      } else {
        // a long sheet: as many pictures as needed, every item in exactly one
        const done = new Set(); let k = 0;
        for (let guard = 0; guard < 12 && done.size < items.length; guard++) {
          const vis = await pg.evaluate(([items, sc]) => { const H = innerHeight, top = document.querySelector(sc).getBoundingClientRect().top;
            return items.filter(it => { const e = document.querySelector(it.s[0]); if (!e) return false; const r = e.getBoundingClientRect(); return r.height && r.top >= top - 1 && (r.bottom <= H - 2 || (r.height > H - top - 12 && r.top <= top + 12)); }).map(it => it.n); }, [items, sh.scroll]);   // 2.4.6: 화면보다 키 큰 칸은 맨 위에 왔을 때 찍음
          const todo = items.filter(it => vis.includes(it.n) && !done.has(it.n));
          if (todo.length) {
            k++; const f = `${sh.name}${k}.jpg`;
            await badges(pg, todo); await pg.screenshot({ path: path.join(tmp, f), type: 'jpeg', quality: 82 }); await clear(pg); made.push(f);
            todo.forEach(it => done.add(it.n)); parts.push({ img: f, items: todo, cap: true });
          }
          // 1.21.0: scroll so the next item not yet pictured starts at the top of the sheet (a tall box never falls between two pictures)
          const moved = await pg.evaluate(([sc, sels]) => { const bd = document.querySelector(sc), b0 = bd.scrollTop, top = bd.getBoundingClientRect().top;
            const e = sels.map(x => document.querySelector(x)).filter(x => x && x.getBoundingClientRect().height && x.getBoundingClientRect().top > top + 4).sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top)[0];   // 2.4.6: 화면에서 가장 위에 있는 남은 칸부터
            bd.scrollTop += e ? Math.min(e.getBoundingClientRect().top - top - 4, innerHeight - 120) : innerHeight - 300; return bd.scrollTop !== b0; },
            [sh.scroll, items.filter(it => !done.has(it.n)).map(it => it.s[0])]);
          if (!moved && !todo.length) break; await pg.waitForTimeout(250);
        }
        const left = items.filter(it => !done.has(it.n)); if (left.length) problems.push(sh.name + ': ' + left.map(it => it.s[0]).join(', '));
        const nPics = parts.filter(p => p.cap).length; let c = 0; parts.forEach(p => { if (p.cap) p.capText = `${sct.h} ${++c}/${nPics}`; });
      }
    }
    html.push(`<section id="${sct.id}">\n  <h2>${fill(sct.h)}</h2>\n  <p class="how">${fill(sct.how)}</p>\n` + parts.map((p, i) =>
      `  <div class="pair"${i ? ' style="margin-top:16px"' : ''}>\n    <figure${p.wide ? ' class="wide"' : ''}><a href="img/${p.img}?v=${VER}" target="_blank"><img src="img/${p.img}?v=${VER}" alt="${fill(sct.h)}" loading="lazy"></a>${p.capText ? `<figcaption>${p.capText}</figcaption>` : ''}</figure>\n    <ol class="lg">\n` +
      p.items.map(it => `      <li><span class="n">${it.n}</span><div>${fill(it.t)}</div></li>`).join('\n') + '\n    </ol>\n  </div>\n').join('') + '</section>');
  }
  await b.close(); srv.close();
  if (errs.length) problems.push('page errors: ' + errs.join(' | '));
  if (problems.length) { console.error('설명서를 만들지 않았습니다 – 앱에서 찾지 못한 단추:\n  ' + problems.join('\n  ') + '\n(찍은 그림: ' + tmp + ')' + '\n→ tools/guide/guide.cjs 의 SECTIONS 를 새 화면에 맞게 고쳐 주세요.'); process.exit(1); }
  // write: template + sections; replace the old pictures
  const tpl = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
  const toc = SECTIONS.map(s => `<a href="#${s.id}">${fill(s.h).replace(/ \(.*\)$/, '')}</a>`).join('');
  const page = tpl.replace('<!--TOC-->', toc).replace('<!--SECTIONS-->', html.join('\n\n')).replace(/<!--VER-->/g, VER).replace(/\{L:([^}]+)\}/g, (_, k) => LBL[k] || k);
  if (/\{L:/.test(page)) throw new Error('template label not filled');
  for (const f of fs.readdirSync(IMG)) if (!made.includes(f)) fs.unlinkSync(path.join(IMG, f));
  for (const f of made) fs.copyFileSync(path.join(tmp, f), path.join(IMG, f));
  fs.writeFileSync(path.join(OUTD, 'index.html'), page);
  console.log(`사용 설명서 v${VER}: 그림 ${made.length}장 · ${Object.entries(LBL).map(([k, v]) => k + '=' + v).join(' · ')}`);
})().catch(e => { console.error(e); process.exit(1); });
