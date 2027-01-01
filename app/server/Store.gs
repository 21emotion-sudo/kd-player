/**
 * 말앤말 – 스토어 앱 추가 기능 (Store.gs)
 *
 * 2027-01-02 (관리 · 오너 01-01 결정): 가입 때 '소개해 준 분'을 받지 않음(명단 메모 · 새 가입 메일에서 뺌) ·
 *   등급 '맞춤형'(Code.gs 5.19.26~ 관리 화면에서 고름)을 결제 확인이 기본/상급으로 덮어쓰지 않음 · ad_custom_yearly = '맞춤형' · 등급 높낮이 기본 < 상급 < 맞춤형
 * 2026-12-28 보안 모의 점검 반영: 결제 알림이 236건 뒤 멈추던 것 · 계정을 지운 뒤 구독 갱신 알림으로 명단에 다시 생기던 것 ·
 *   결제 확인 되풀이 막기(하루 30번) · 광고 보상을 하루 몇백 명이 받아도 되게 · 계정 삭제 때 명단 줄이 밀리지 않게 · 맘껏 회원 등급 지키기 ·
 *   결제 회사에 주는 회원 번호를 메일 대신 지문으로 바꿀 준비(fn store 의 rcid – 앱이 쓰기 시작하기 전까지는 예전처럼 메일) (Code.gs 5.19.19 와 5.19.21 어느 쪽과도 됨)
 *
 * Code.gs 와 같은 Apps Script 프로젝트에 "새 파일"로 넣습니다 (파일 ＋ → 스크립트 → 이름 Store).
 * Code.gs 쪽에는 app/server/apply-store-hooks.py 가 넣는 몇 줄(“// [store]” 표시)만 있으면 됩니다.
 *
 * 하는 일
 *   1. RevenueCat 웹훅(fn=rc): App Store·Google Play 결제가 일어나면 명단의 등급·만료일을 자동으로 바꿈
 *        ad_basic_monthly·ad_basic_yearly → 등급 "기본"(예전 값 "유료"와 같은 뜻 – 서버 v5.15.0~), ad_adv_monthly·ad_adv_yearly → 등급 "상급", 만료일 = 스토어가 알려 준 다음 갱신일
 *        해지하면 그 만료일이 지난 뒤 잠김 (v5.1: 만료 = 잠김, 다시 구독하면 이어서). 영구·관리자는 등급을 건드리지 않음.
 *   2. 후원(일시 결제): ad_tip_coffee(3,300원)=커피 1잔, ad_tip_cake(5,500원)=2잔, ad_tip_big(11,000원)=3잔
 *        → 명단 Q열 "커피 응원"에 잔 수를 더함. 앱 설정 화면에 "☕ 커피 N잔 응원" 으로 보임.
 *   3. 스토어 앱에서 처음 가입한 사람은 관리자 승인 없이 바로 시작 (v5.1: 그날부터 5일 무료 체험) – 앱 심사 필수 조건.
 *        웹(GitHub Pages)에서 신청한 사람은 지금처럼 승인 대기.
 *   4. 심사용 계정: Script Properties 의 REVIEW_EMAIL + REVIEW_CODE 로 메일 없이 로그인 (애플·구글 심사관용).
 *        로그인할 때마다 시작일을 오늘로 다시 맞춰 5일 체험이 끝나지 않음 (재심사가 며칠 뒤여도 들어감).
 *        등급은 무료로 둬서 심사관이 구독·후원 화면과 샌드박스 결제를 볼 수 있게 함 ('영구'로 바꾸면 구독 버튼이 숨겨짐).
 *   5. 계정 삭제(fn=delAcct): 앱 안에서 본인 계정 삭제 (애플 필수). 명단에서 그 줄을 지움.
 *   6. 바로 반영(fn=storeSync): 앱에서 결제·구매 복원 직후 서버가 RevenueCat 에 직접 물어서 등급·만료일·잔 수를 맞춤
 *        (웹훅이 늦거나 빠져도 맞게 됨). RC_API_KEY 가 있어야 함.
 *   7. 앱에서 온 요청(app=1)에는 잠금 안내에 "관리자에게 문의" 대신 "설정 › 멤버십 · 후원" 을 보여 줌
 *        (앱 안에서 다른 결제 방법을 안내하면 스토어 심사에서 거절됨).
 *
 * Script Properties (프로젝트 설정 ⚙ → 스크립트 속성)
 *   RC_HOOK_KEY   = 아무도 모르는 긴 문자열 (RevenueCat 웹훅 주소 끝에 &k= 로 붙임)
 *   REVIEW_EMAIL  = 심사용 메일 주소 (예: review.maltong@gmail.com) – 명단에 무료로 자동 추가됨
 *   REVIEW_CODE   = 심사용 6자리 코드 (예: 246810)
 *   RC_API_KEY    = RevenueCat → Project settings → API keys → Secret API key (sk_ 로 시작, v1) – 앱에 넣지 않음, 서버에만
 *
 * RevenueCat → Project settings → Integrations → Webhooks
 *   URL: <WEBAPP_URL>?fn=rc&k=<RC_HOOK_KEY>      (Authorization 헤더는 비워 둠: Apps Script 는 헤더를 못 읽음)
 */

var STORE_SUBS = { ad_basic_monthly: '기본', ad_adv_monthly: '상급', ad_basic_yearly: '기본', ad_adv_yearly: '상급', ad_custom_yearly: '맞춤형' };   // 연간: 오너 결정 2026-12-15 · ad_custom_yearly = 맞춤형 연간(내 시리즈 주 5회·그림 5장·최상급까지, 기능 전까지 등급은 상급과 같음)
var PLAN_RANK = { '기본': 1, '유료': 1, '상급': 2, '맞춤형': 3 };   // 2027-01-02 여럿이면 높은 쪽 · 올리기는 바로 · 내리기는 다음 갱신
function planRank_(p) { return PLAN_RANK[String(p || '').trim()] || 0; }
/** 2027-01-02 관리자가 '맞춤형'으로 정해 둔 사람(만료일이 비었거나 아직 안 지남)은 스토어 맞춤형 구독이 아니면 등급 · 만료일을 그대로 둠.
 *  스토어가 적은 맞춤형은 RCC_<메일> = 스토어가 적은 만료일. 명단 만료일이 그 값과 같으면 스토어 것 → 스토어대로 내릴 수 있음
 *  (관리자가 나중에 새 만료일로 맞춤형을 주면 값이 달라져 다시 관리자 것으로 봄 · 등급 글자는 서버와 같이 /맞춤|custom/) */
function storeDay_(v) { return v instanceof Date ? Utilities.formatDate(v, 'Asia/Seoul', 'yyyy-MM-dd') : String(v || '').trim().slice(0, 10); }
function keepCustom_(sh, row, plan, email) {
  if (plan === '맞춤형' || !/맞춤|custom/i.test(String(sh.getRange(row, 11).getValue() || ''))) return false;
  var d = storeDay_(sh.getRange(row, 4).getValue());
  if (d && d < today_()) return false;                       // 관리자 맞춤형이 이미 끝남 → 스토어 결제대로
  var mark = PropertiesService.getScriptProperties().getProperty('RCC_' + norm_(email));
  return !(mark && mark === d);
}
/** 스토어가 등급을 적을 때: 맞춤형이면 그때 적은 만료일을 표시로, 다른 등급이면 표시를 지움 */
function storeCustomMark_(email, plan, exp) {
  var sp = PropertiesService.getScriptProperties(), k = 'RCC_' + norm_(email);
  if (plan === '맞춤형') sp.setProperty(k, String(exp || '')); else sp.deleteProperty(k);
}
var STORE_TIPS = { ad_tip_coffee: 1, ad_tip_cake: 2, ad_tip_big: 3 };   // 상품 → 커피 잔 수
var TIP_COL = 17, TIP_HEAD = '커피 응원';      // Q열
var STORE_COL = 18, STORE_HEAD = '스토어';     // R열: 마지막 스토어 결제 상태 (관리자 참고용)

/* ------------------------------------------------------------------ RevenueCat webhook */

/** 12-28: 이번 요청이 결제 알림(웹훅)인지 – 웹훅은 명단에 없는 사람을 새로 만들지 않고, 하루 확인 횟수에도 넣지 않음 */
var RC_HOOK_ = false;

/** doPost 에서 ?fn=rc 일 때 부름 */
function rcHook_(e) {
  var out = { ok: true };
  try {
    var key = prop_('RC_HOOK_KEY');
    if (!key || String((e.parameter && e.parameter.k) || '') !== key) throw new Error('bad key');
    RC_HOOK_ = true;
    var body = JSON.parse((e.postData && e.postData.contents) || '{}');
    out.r = rcEvent_(body.event || {});
  } catch (err) {
    out = { ok: false, e: String((err && err.message) || err) };
    Logger.log('rc: ' + out.e);
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** 같은 이벤트가 두 번 와도(재전송) 한 번만 처리. put = 처리했다고 적기.
 *  12-28: 속성 한 칸은 9KB 까지라 400개를 적으면 236건째부터 넘쳐 그 뒤 결제 알림을 '모두' 못 받았음 → 최근 150개만 · 적지 못해도 결제 처리는 계속 */
function rcSeen_(id, put) {
  if (!id) return false;
  id = String(id).slice(0, 50);
  var sp = PropertiesService.getScriptProperties(), list = null;
  try { list = JSON.parse(sp.getProperty('RC_SEEN') || '[]'); } catch (x) { }
  if (!Array.isArray(list)) list = [];
  if (list.indexOf(id) >= 0) return true;
  if (put) { list.push(id); try { sp.setProperty('RC_SEEN', JSON.stringify(list.slice(-150))); } catch (x) { Logger.log('RC_SEEN: ' + x); } }
  return false;
}
/** 12-28 웹훅을 받았는데 RevenueCat 확인이 실패한 사람을 적어 두었다가 다음 알림 때 다시 (웹 앱은 실패를 응답 번호로 알릴 수 없어 RevenueCat 이 실패한 줄 모름). ok = 됐으니 지움 → 남은 목록 */
function rcTodo_(email, ok) {
  var sp = PropertiesService.getScriptProperties(), a = null;
  try { a = JSON.parse(sp.getProperty('RC_TODO') || '[]'); } catch (x) { }
  if (!Array.isArray(a)) a = [];
  var b = a.filter(function (e) { return e !== email; }); if (!ok) b.push(email);
  if (!ok || b.length !== a.length) { if (b.length) sp.setProperty('RC_TODO', JSON.stringify(b.slice(-100))); else sp.deleteProperty('RC_TODO'); }
  return b;
}

function rcEmail_(ev) {
  var ids = [ev.app_user_id, ev.original_app_user_id].concat(ev.aliases || []);
  for (var i = 0; i < ids.length; i++) { var em = rcWho_(ids[i]); if (em) return em; }
  return '';
}
/** 12-28 결제 회사(RevenueCat)에 알려 주는 회원 번호: 서버만 아는 비밀로 만든 지문. 메일 주소를 그대로 쓰면 남이 메일만 알아도 구독 여부를 조회할 수 있음
 *  (RevenueCat 권고: 메일 주소를 쓰지 말 것 · https://www.revenuecat.com/docs/customers/identifying-customers). 앱은 fn store 의 rcid 를 Purchases.logIn 에 씀 */
function rcId_(email) { return 'm_' + b64u_(Utilities.computeHmacSha256Signature('rc:' + norm_(email), secret_())).slice(0, 32); }
/** 회원 번호(지문 또는 예전처럼 메일) → 메일. 지문 → 메일 표는 RCU_<지문> (fn store 때 적고, 계정을 지우면 지움) */
function rcWho_(id) {
  id = String(id == null ? '' : id).trim();
  if (/^m_[\w-]{32}$/.test(id)) return PropertiesService.getScriptProperties().getProperty('RCU_' + id) || '';
  id = norm_(id); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(id) ? id : '';
}

/** 스토어 1개월 무료 체험의 끝나는 날을 사람마다 기억 (스크립트 속성 RCT_<메일> = yyyy-MM-dd, ''면 지움).
 *  쓰는 곳: v5.7.0 '내 이름으로 듣기'는 체험 중 제외(결정 9), 출시일 체험 종료 안내 메일(7일 전·전날). */
function storeTrialSet_(email, end) {
  var sp = PropertiesService.getScriptProperties(), k = 'RCT_' + norm_(email);
  if (end) sp.setProperty(k, end); else sp.deleteProperty(k);
}
/** 스토어 무료 체험 중에 막는 기능의 안내 (오너 결정 2026-12-15: AI 회화·AI 대화 원어민 목소리·내 대화는 체험 중 제외) */
var STORE_TRIAL_NO = '무료 체험 중에는 AI 회화·AI 대화 원어민 목소리·내 대화를 쓸 수 없습니다. 체험이 끝나 첫 결제가 되면 바로 열립니다.';
/** 지금 스토어 무료 체험 중이면 체험 끝나는 날, 아니면 '' */
function storeTrial_(email) {
  var end = PropertiesService.getScriptProperties().getProperty('RCT_' + norm_(email)) || '';
  return end && end >= today_() ? end : '';
}

/** Google 구독은 "상품ID:기본요금제ID" 로 올 수 있어 앞부분만 씀 */
function rcProd_(p) { return String(p || '').split(':')[0]; }

function rcEvent_(ev) {
  var type = String(ev.type || '');
  if (!type || type === 'TEST') return 'test';
  if (type === 'TRANSFER') {                       // 구매 복원으로 구매가 다른 계정으로 옮겨 감 → 양쪽을 RevenueCat 기준으로 다시 맞춤
    var ids = [].concat(ev.transferred_to || [], ev.transferred_from || []), done = [];
    ids.forEach(function (id) { var em = rcWho_(id); if (em && done.indexOf(em) < 0 && roster_()[em]) { try { rcSync_(em); done.push(em); } catch (x) { Logger.log('rc transfer ' + em + ': ' + x); } } });
    return 'transfer ' + done.join(',');
  }
  // 12-27 보안: RevenueCat 비밀 API 키가 있으면 웹훅 내용은 믿지 않고 '신호'로만 씀 → RevenueCat 에 직접 물어 맞춤
  //   (웹훅 주소의 k 가 새어도 남의 등급·만료일·커피 잔 수를 마음대로 바꾸지 못함)
  if (prop_('RC_API_KEY')) {
    var em0 = rcEmail_(ev);
    if (!em0) return 'skip no email';
    if (rcSeen_(ev.id)) return 'dup';
    try { rcSync_(em0); } catch (x) { rcTodo_(em0); throw x; }   // 12-28 처리한 뒤에만 '봤음'으로 적음
    rcSeen_(ev.id, 1);
    rcTodo_(em0, 1).slice(0, 2).forEach(function (e) { try { rcSync_(e); rcTodo_(e, 1); } catch (x) { } });   // 전에 확인하지 못한 사람
    return 'sync ' + type;
  }
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (rcSeen_(ev.id, 1)) return 'dup';
    var email = rcEmail_(ev);
    if (!email) return 'no email (' + ev.app_user_id + ')';
    if (!roster_(true)[email]) return 'no member';   // 12-28 지운 계정의 구독 갱신 알림 → 명단에 새로 만들지 않음 (다시 가입하면 앱의 '구매 복원'으로 맞춤)
    var r = storeRow_(email, ev.store);
    var sh = rosterSheet_(), row = r.row;
    var prod = rcProd_(ev.product_id), store = /APP_STORE|MAC/.test(ev.store || '') ? 'iOS' : /PLAY/.test(ev.store || '') ? 'Android' : String(ev.store || '');

    if (type === 'NON_RENEWING_PURCHASE' && STORE_TIPS[prod]) {
      head_(sh, TIP_COL, TIP_HEAD);
      var cups = (parseInt(sh.getRange(row, TIP_COL).getValue(), 10) || 0) + STORE_TIPS[prod];
      sh.getRange(row, TIP_COL).setValue(cups);
      note_(sh, row, store + ' 후원 +' + STORE_TIPS[prod] + '잔 ' + today_());
      CacheService.getScriptCache().remove('roster');
      return 'tip ' + cups;
    }

    var plan = STORE_SUBS[prod];
    if (type === 'PRODUCT_CHANGE') {                // 올리기(기본→상급→맞춤형)는 바로, 내리기 · 같은 등급은 다음 갱신(RENEWAL)에서
      var np = STORE_SUBS[rcProd_(ev.new_product_id)];
      if (!np || planRank_(np) <= planRank_(plan)) return 'change later';
      plan = np;
    }
    if (!plan) return 'skip ' + prod;
    var comp = /^(comp|max)$/.test(plan_(r)) || email === OWNER;   // 12-28 맘껏도 그대로
    var keep = !comp && keepCustom_(sh, row, plan, email);   // 2027-01-02 관리자가 정한 맞춤형
    var exp = ev.expiration_at_ms ? Utilities.formatDate(new Date(+ev.expiration_at_ms), 'Asia/Seoul', 'yyyy-MM-dd') : '';
    var tag = { INITIAL_PURCHASE: '구독 시작', RENEWAL: '갱신', PRODUCT_CHANGE: '등급 변경', CANCELLATION: '해지 예약', UNCANCELLATION: '해지 취소',
      EXPIRATION: '만료', BILLING_ISSUE: '결제 문제', SUBSCRIPTION_EXTENDED: '연장', SUBSCRIPTION_PAUSED: '일시 중지', TEMPORARY_ENTITLEMENT_GRANT: '임시 이용' }[type] || type;
    // 스토어 1개월 무료 체험: 체험 중에도 등급·만료일(=체험 끝·첫 결제일)을 그대로 적고, 메모에만 표시
    if (ev.period_type === 'TRIAL') tag += ' (무료 체험)';
    if (type === 'RENEWAL' && ev.is_trial_conversion) tag = '체험 끝 첫 결제';

    if (!comp) {
      if (exp && !keep) {   // 스토어 맞춤형 표시가 이 만료일을 가리키고 있었으면(또는 이번이 맞춤형) 표시도 새 만료일로 옮김 – 결제 문제 · 해지 예약 · 연장 등 등급을 안 적는 알림에서도
        var sp0 = PropertiesService.getScriptProperties(), mk = sp0.getProperty('RCC_' + norm_(email));
        var was = mk !== null && mk === storeDay_(sh.getRange(row, 4).getValue());
        sh.getRange(row, 4).setValue(exp);
        if (was || plan === '맞춤형') sp0.setProperty('RCC_' + norm_(email), storeDay_(sh.getRange(row, 4).getValue()));
      }
      if (!keep && type !== 'CANCELLATION' && type !== 'BILLING_ISSUE' && type !== 'SUBSCRIPTION_PAUSED') { sh.getRange(row, 11).setValue(plan); storeCustomMark_(email, plan, storeDay_(sh.getRange(row, 4).getValue())); }
      if (/대기|신청/.test(r.st)) { sh.getRange(row, 3).setValue('활성'); sh.getRange(row, 14).setValue(today_()); }
    }
    if (keep) storeTrialSet_(email, '');   // 관리자 맞춤형은 체험 표시를 적지 않음 ('내 이름으로 듣기' 등이 막히지 않게)
    else if (ev.period_type === 'TRIAL') { if (exp) storeTrialSet_(email, exp); }
    else if (ev.period_type || type === 'EXPIRATION') storeTrialSet_(email, '');   // 체험 끝 첫 결제·정상 갱신·만료 → 체험 표시 지움
    note_(sh, row, store + ' ' + plan + ' ' + tag + (exp ? ' ~' + exp : '') + (comp ? ' (영구·관리자: 등급 그대로)' : keep ? ' (맞춤형: 등급 · 만료일 그대로)' : ''));
    CacheService.getScriptCache().remove('roster');
    return tag;
  } finally { storeDone_(lock); }
}
/** 12-28 명단에 쓴 것을 시트에 다 적은 뒤에 잠금을 풂 (안 그러면 다음 요청이 예전 내용을 볼 수 있음) */
function storeDone_(lock) { try { SpreadsheetApp.flush(); } catch (x) { } lock.releaseLock(); }
/** 12-28 결제 확인(바깥 부름)은 한 사람 하루 30번까지 – 되풀이해 서버의 하루 몫을 다 쓰지 못하게. 넘으면 아는 것만 답함 */
function rcMay_(email) {
  if (RC_HOOK_ || email === OWNER) return true;
  var c = CacheService.getScriptCache(), k = 'RCS_' + today_() + '_' + email, n = +(c.get(k) || 0);
  if (n >= 30) return false;
  c.put(k, String(n + 1), 21600); return true;
}

/** RevenueCat REST(v1)에서 이 사람의 구독·후원을 읽어 명단을 맞춤 (fn=storeSync, TRANSFER) */
function rcSync_(email) {
  email = norm_(email);
  var key = prop_('RC_API_KEY');
  if (!key) return store_(email);                  // 키가 없으면 웹훅만으로 (조금 늦게) 반영
  if (RC_HOOK_ && !roster_()[email] && !roster_(true)[email]) return 'no member';   // 12-28 지운 계정의 구독 갱신 알림 → 명단에 새로 만들지 않음 (다시 가입하면 앱의 '구매 복원'으로 맞춤)
  if (!rcMay_(email)) return store_(email);
  var sub = { subscriptions: {}, non_subscriptions: {} }, now = Date.now();
  /* 12-28 새 회원 번호(지문)와 예전 번호(메일) 둘 다 봄 → 앱이 번호를 바꾸는 동안에도 산 것이 그대로 이어짐 · 201 = 그 번호로 처음 물어봄(산 것 없음) */
  UrlFetchApp.fetchAll([rcId_(email), email].map(function (u) { return { url: 'https://api.revenuecat.com/v1/subscribers/' + encodeURIComponent(u), headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true }; })).forEach(function (res) {
    var c = res.getResponseCode(); if (c !== 200 && c !== 201) throw new Error('스토어 확인 실패 (' + c + ')');
    var o = (JSON.parse(res.getContentText()) || {}).subscriber || {}, a = o.subscriptions || {}, b = o.non_subscriptions || {}, k;
    for (k in a) if (!sub.subscriptions[k] || (Date.parse(a[k].expires_date || '') || 0) > (Date.parse(sub.subscriptions[k].expires_date || '') || 0)) sub.subscriptions[k] = a[k];
    for (k in b) {   // 두 번호가 같은 고객(별칭)이면 같은 후원이 두 번 오므로 거래 번호로 한 번만 셈
      var have = sub.non_subscriptions[k] || [], seen = {};
      have.forEach(function (t) { seen[String(t.id || t.store_transaction_id || '')] = 1; });
      (b[k] || []).forEach(function (t) { var tid = String(t.id || t.store_transaction_id || ''); if (!tid || !seen[tid]) { have.push(t); if (tid) seen[tid] = 1; } });
      sub.non_subscriptions[k] = have;
    }
  });
  var best = '', bestX = 0, lastX = 0, trialX = 0;
  var subs = sub.subscriptions || {};
  for (var id in subs) {
    var plan = STORE_SUBS[rcProd_(id)]; if (!plan) continue;
    var x = Date.parse(subs[id].expires_date || '') || 0;
    if (subs[id].refunded_at) x = Math.min(x, Date.parse(subs[id].refunded_at) || x);
    if (x > lastX) lastX = x;
    if (x > now && String(subs[id].period_type || '').toLowerCase() === 'trial') trialX = Math.max(trialX, x);
    if (x > now && (!best || planRank_(plan) > planRank_(best) || (planRank_(plan) === planRank_(best) && x > bestX))) { best = plan; bestX = Math.max(bestX, x); }
  }
  var cups = 0, ns = sub.non_subscriptions || {};
  for (var pid in ns) if (STORE_TIPS[rcProd_(pid)]) cups += STORE_TIPS[rcProd_(pid)] * (ns[pid] || []).length;
  if (!best && !lastX && !cups) return store_(email);  // 스토어 결제 기록 없음 → 그대로
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var r = storeRow_(email, 'app'), sh = rosterSheet_(), comp = /^(comp|max)$/.test(plan_(r)) || email === OWNER;
    var keep = !comp && keepCustom_(sh, r.row, best, email);   // 2027-01-02 관리자가 정한 맞춤형은 그대로
    if (!comp && !keep && (best || lastX)) {
      var d4 = Utilities.formatDate(new Date(best ? bestX : lastX), 'Asia/Seoul', 'yyyy-MM-dd');
      var sp1 = PropertiesService.getScriptProperties(), mk1 = sp1.getProperty('RCC_' + email);
      if (mk1 !== null && mk1 === storeDay_(sh.getRange(r.row, 4).getValue())) sp1.setProperty('RCC_' + email, d4);   // 표시가 옛 만료일을 가리키면 함께 옮김
      sh.getRange(r.row, 4).setValue(d4);
      if (best) { sh.getRange(r.row, 11).setValue(best); storeCustomMark_(email, best, d4); }
      if (/대기|신청/.test(r.st)) { sh.getRange(r.row, 3).setValue('활성'); sh.getRange(r.row, 14).setValue(today_()); }
    }
    storeTrialSet_(email, trialX && !keep ? Utilities.formatDate(new Date(trialX), 'Asia/Seoul', 'yyyy-MM-dd') : '');   // 관리자 맞춤형은 체험 표시 없음
    if (cups > (r.tips || 0)) { head_(sh, TIP_COL, TIP_HEAD); sh.getRange(r.row, TIP_COL).setValue(cups); }
    if (best || lastX) note_(sh, r.row, '스토어 확인 ' + today_() + ': ' + (best ? best + ' ~' + Utilities.formatDate(new Date(bestX), 'Asia/Seoul', 'yyyy-MM-dd') : '구독 없음(만료)') + (keep ? ' (맞춤형: 등급 · 만료일 그대로)' : ''));
    CacheService.getScriptCache().remove('roster');
  } finally { storeDone_(lock); }
  return store_(email);
}

/** 앱에서 온 요청: 잠금 안내 문구를 앱용으로 (Code.gs 의 전역 문구를 이번 요청에서만 바꿈) */
var STORE_APP_ = false;   // 이번 요청이 스토어 앱에서 왔는지
function storeAppMode_() {
  STORE_APP_ = true;
  PAY_HOW = '설정 › 멤버십 · 후원에서 구독';
  EXTRA_DISC_PRICE = '추가 분야는 준비 중';
  if (typeof PRE_LAUNCH !== 'undefined') PRE_LAUNCH = '';   // v5.3 '(앱 출시 전까지 무료 배포/테스트 예정)' 은 앱에서 빼기
}

/** 앱용 로그인 거절 문구 (애플 3.1.1: 앱 밖 결제·신청 안내 금지) */
function storeWhyNot_(email, st) {
  if (st === 'expired') return email + ' 의 구독 기간이 끝났습니다. 로그인 후 설정 › 멤버십 · 후원에서 구독해 주세요.';
  return email + ' 은(는) 이용이 중지된 주소입니다. 앱 정보에 있는 문의 메일로 연락해 주세요.';
}

/** 명단 줄 (없으면 스토어 가입으로 만듦) */
function storeRow_(email, store) {
  var r = roster_(true)[email];
  if (r) return r;
  rosterSheet_().appendRow([email, '', '활성', '', '스토어 앱 가입 (' + (store || '') + ')', today_(), '', '', '', refCode_(email), '무료', '', '', today_()]);
  CacheService.getScriptCache().remove('roster');
  return roster_(true)[email];
}
function head_(sh, col, name) { if (String(sh.getRange(1, col).getValue()) !== name) sh.getRange(1, col).setValue(name).setFontWeight('bold').setBackground('#e8eef3'); }
function note_(sh, row, s) { head_(sh, STORE_COL, STORE_HEAD); sh.getRange(row, STORE_COL).setValue(s); }

/* ------------------------------------------------------------------ app sign-up · review login · delete */

/** 스토어 앱(app=1)에서 처음 온 사람: 승인 없이 바로 무료. 웹에서 신청해 대기 중이던 사람도 앱으로 로그인하면 활성. */
function appEnter_(email, extra) {
  email = norm_(email);
  var st = member_(email);
  if (!st) {
    if (typeof nameFromGroup_ === 'function') nameFromGroup_(email, extra);   // v5.5.7: 테스터 그룹 자동 등록된 분은 첫 로그인 때 실명
    return issue_(email);
  }
  var rs = roster_(true);
  if (st === 'denied' && rs[email]) throw new Error(whyNot_(email, st));       // 정지·거절된 주소는 그대로 막음
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = rosterSheet_(), r = roster_(true)[email];
    if (!r) {
      var nm = typeof realName_ === 'function' ? realName_(extra) : String((extra && extra.name) || '').trim();   // v5.5.4: real name
      if (!nm) throw new Error('need:name');
      // 2027-01-02 오너 01-01: '소개해 준 분'은 받지 않음 (예전 앱이 via 를 보내도 적지 않음)
      sh.appendRow([email, nm, '활성', '', '스토어 앱 가입', today_(), '', '', '', refCode_(email), '무료', '', '', today_()]);
      storeTell_('스토어 앱 새 가입: ' + nm + ' (' + email + ')',
        '실명: ' + nm + '\n로그인 주소: ' + email + '\n\n스토어 앱에서 가입했습니다 (무료로 바로 시작).');
    } else if (/대기|신청/.test(r.st)) {
      sh.getRange(r.row, 3).setValue('활성'); sh.getRange(r.row, 14).setValue(today_());
      sh.getRange(r.row, 5).setValue(String(sh.getRange(r.row, 5).getValue()) + ' → 앱에서 시작 ' + today_());
    }
    CacheService.getScriptCache().remove('roster');
  } finally { storeDone_(lock); }
  return issue_(email);
}
/** 관리자에게 알림 메일. 12-28 하루 메일이 얼마 안 남았으면 보내지 않음 (로그인 코드 몫 · Code.gs 5.19.20 부터) */
function storeTell_(subject, body) {
  var o = { to: OWNER, name: '말앤말', subject: '[말앤말] ' + subject, body: body };
  if (typeof mailLeft_ === 'function') o.soft = 1;
  try { mail_(o); } catch (x) { }
}

/** 심사용 계정: REVIEW_EMAIL + REVIEW_CODE 가 맞으면 메일 없이 통과 */
function reviewLogin_(p) {
  var em = norm_(prop_('REVIEW_EMAIL')), code = String(prop_('REVIEW_CODE') || '');
  if (!em || code.length < 6 || norm_(p.email) !== em) return null;
  // 심사 주소는 문의 메일로 공개되므로 코드 맞히기를 막음: 1시간에 10번 틀리면 그동안 심사 코드를 받지 않음 (메일 코드는 그대로 됨)
  var cache = CacheService.getScriptCache(), fk = 'rvfail', fails = +(cache.get(fk) || 0);
  if (fails >= 10) return null;
  if (String(p.code || '').replace(/\D/g, '') !== code) { cache.put(fk, String(fails + 1), 3600); return null; }
  var out = appEnter_(em, { name: 'App Review' });
  var r = roster_(true)[em];
  if (r && plan_(r) === 'free' && r.start !== today_()) {          // 체험이 끝나지 않게 시작일을 오늘로
    rosterSheet_().getRange(r.row, 14).setValue(today_()); CacheService.getScriptCache().remove('roster');
  }
  return out;
}

/** 앱 안에서 계정 삭제: 명단 줄을 지움 (스토어 구독은 스토어에서 따로 해지해야 함) */
function delAcct_(email) {
  email = norm_(email);
  if (email === OWNER) throw new Error('관리자 계정은 지울 수 없습니다.');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var sh = rosterSheet_();
    /* 12-28 줄을 지우면 아래 회원들의 줄 번호가 하나씩 밀려, 바로 그때 저장 중이던 다른 회원의 진도 · 등급이 옆 사람 줄에 적힐 수 있었음 → 그 줄의 내용만 비움 (빈 줄은 명단에 안 보임) */
    for (var i = 0, r; i < 5 && (r = roster_(true)[email]); i++) sh.getRange(r.row, 1, 1, sh.getLastColumn()).clearContent();   // 같은 메일의 줄이 둘이어도 모두
    CacheService.getScriptCache().remove('roster');
  } finally { storeDone_(lock); }   // 아래 정리(myWipe_)도 같은 잠금을 잡으므로 먼저 풂
  try { if (typeof convDir_ === 'function') { var cd = convDir_(email, false); if (cd) cd.setTrashed(true); } } catch (x) { }   // v5.8.0 '내 대화' 저장 폴더
  try { if (typeof myWipe_ === 'function') myWipe_(email); } catch (x) { }   // v5.14.2+ 나만의 드라마: 직접 적은 역할 글·참고 지침·참고 파일·만든 드라마 (Code.gs 가 정의)
  var sp = PropertiesService.getScriptProperties(); ['RCT_', 'ADD_', 'RCC_'].forEach(function (k) { sp.deleteProperty(k + email); }); try { sp.deleteProperty('RCU_' + rcId_(email)); rcTodo_(email, 1); } catch (x) { }   // 체험 끝 날짜 · 광고로 연 Day
  storeTell_('계정 삭제: ' + email, email + ' 님이 앱에서 계정을 삭제했습니다. 명단에서 지웠습니다.');
  return { deleted: true };
}

/** 앱이 묻는 스토어 정보 (fn=store) */
function store_(email) {
  var r = roster_()[norm_(email)] || {};
  var review = !!prop_('REVIEW_EMAIL') && norm_(prop_('REVIEW_EMAIL')) === norm_(email);   // 심사 계정: 영구(v5.2)여도 앱이 구독 버튼을 보여 줌
  var me = me_(norm_(email)), rid = '';
  if (roster_()[norm_(email)]) try { rid = rcId_(email); var sp = PropertiesService.getScriptProperties(); if (sp.getProperty('RCU_' + rid) !== norm_(email)) sp.setProperty('RCU_' + rid, norm_(email)); } catch (x) { rid = ''; }   // 12-28 결제 회사에 쓸 회원 번호
  return { tips: r.tips || 0, me: me, review: review, rcid: rid, subs: STORE_SUBS, tipCups: STORE_TIPS, ads: storeAds_(norm_(email), me) };
}

/* ------------------------------------------------------------ 보상형 광고 (오너 결정 2026-12-15 "광고는 보상형 광고로")
 * 무료 회원(lite)만, 스토어 앱에서만. 광고를 끝까지 본 뒤 앱이 fn=adReward 를 부름.
 *   kind 'ai'  : 이번 주 AI 맛보기 +1번 (질문·회화 합쳐서)
 *   kind 'day' : 지난 Day 하나를 24시간 동안 열기 (한 번에 하나, 새로 열면 바뀜)
 * 한 사람 하루 STORE_AD_MAX 번까지 (KST). 구독자·체험 중인 사람에게는 광고가 없음 (앱이 버튼을 안 보이고, 여기서도 거절).
 * 보상은 앱이 "다 봤다"고 알려 주는 것을 믿음 – 하루 상한으로 남용을 막음. 나중에 AdMob 서버 확인(SSV)으로 바꿀 수 있음. */
var STORE_AD_MAX = 3;
var STORE_AD_HOURS = 24;
function storeAdKey_() { return 'ADR_' + today_().replace(/-/g, ''); }
function storeAdUsed_(sp, email) { if (typeof qRead_ === 'function') { var q = qRead_(sp, storeAdKey_(), email); return +q.P[q.id] || 0; } try { return JSON.parse(sp.getProperty(storeAdKey_()) || '{}')[email] || 0; } catch (e) { return 0; } }
/** 광고로 연 지난 Day (없으면 0) */
function storeAdDay_(email) {
  try { var o = JSON.parse(PropertiesService.getScriptProperties().getProperty('ADD_' + email) || 'null'); return o && o.x > Date.now() ? +o.d || 0 : 0; } catch (e) { return 0; }
}
/** 앱에 보여 줄 광고 상태 */
function storeAds_(email, me) {
  if (!me || !me.lite || email === OWNER) return null;
  var sp = PropertiesService.getScriptProperties(), o = null;
  try { o = JSON.parse(sp.getProperty('ADD_' + email) || 'null'); } catch (e) { }
  return { max: STORE_AD_MAX, left: Math.max(0, STORE_AD_MAX - storeAdUsed_(sp, email)), day: o && o.x > Date.now() ? +o.d : 0, until: o && o.x > Date.now() ? o.x : 0 };
}
function adReward_(email, me, p) {
  if (!STORE_APP_) throw new Error('광고 보상은 앱에서만 받을 수 있습니다');
  if (!me || !me.lite || email === OWNER) throw new Error('무료 회원만 광고로 더 들을 수 있습니다 (구독 중에는 광고가 없습니다)');
  var kind = String(p.kind || ''), day = parseInt(p.day, 10) || 0;
  if (kind !== 'ai' && kind !== 'day') throw new Error('알 수 없는 보상');
  if (kind === 'day' && !(day >= 1 && day < liteDay_(me))) throw new Error('지난 Day 번호를 골라 주세요 (Day 1–' + Math.max(1, liteDay_(me) - 1) + ')');
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    /* 12-28 한 칸(9KB)에 모든 회원을 적으면 하루 260명쯤에서 넘쳐 '모두' 못 받았음 → Code.gs 5.19.20 의 나눈 칸(qRead_ · qSave_)이 있으면 그것으로 */
    var sp = PropertiesService.getScriptProperties(), k = storeAdKey_(), many = typeof qRead_ === 'function', q = many ? qRead_(sp, k, email) : null, R = {};
    if (!many) try { R = JSON.parse(sp.getProperty(k) || '{}'); } catch (e) { R = {}; }
    if (many ? q.fresh : !sp.getProperty(k)) {   // 새 날: 지난 날 칸 · 24시간이 끝난 '연 Day' 지우기
      var all = sp.getProperties(), now = Date.now();
      for (var x in all) if (/^ADR_\d{8}/.test(x) && x.indexOf(k) !== 0) sp.deleteProperty(x); else if (x.indexOf('ADD_') === 0) { var od = null; try { od = JSON.parse(all[x]); } catch (e) { } if (!od || !(+od.x > now)) sp.deleteProperty(x); }
    }
    var n = many ? +q.P[q.id] || 0 : R[email] || 0;
    if (n >= STORE_AD_MAX) throw new Error('오늘 광고 보상 ' + STORE_AD_MAX + '번을 다 받았습니다 · 내일 다시 · 구독하면 광고 없이 모두 열립니다');
    if (kind === 'ai') {   // 이번 주 쓴 횟수를 하나 줄임 (Code.gs v5.5.9 weekKey_/weekRead_)
      if (many) { var w = qRead_(sp, weekKey_(), email); w.P[w.id] = (+w.P[w.id] || 0) - 1; qSave_(sp, w); }
      else { var wk = weekKey_(), W = weekRead_(sp); W[email] = (W[email] || 0) - 1; sp.setProperty(wk, JSON.stringify(W)); }
    } else {
      sp.setProperty('ADD_' + email, JSON.stringify({ d: day, x: Date.now() + STORE_AD_HOURS * 3600000 }));
    }
    if (many) { q.P[q.id] = n + 1; qSave_(sp, q); } else { R[email] = n + 1; sp.setProperty(k, JSON.stringify(R)); }
  } finally { lock.releaseLock(); }
  return { ok: kind, ads: storeAds_(email, me), ai: aiLeft_(email, me) };
}
