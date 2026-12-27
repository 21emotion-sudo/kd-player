/**
 * 말N말(옛 말통) – 스토어 앱 추가 기능 (Store.gs)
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

var STORE_SUBS = { ad_basic_monthly: '기본', ad_adv_monthly: '상급', ad_basic_yearly: '기본', ad_adv_yearly: '상급', ad_custom_yearly: '상급' };   // 연간: 오너 결정 2026-12-15 · ad_custom_yearly = 맞춤형 연간(내 시리즈 주 5회·그림 5장·최상급까지, 기능 전까지 등급은 상급과 같음)
var STORE_TIPS = { ad_tip_coffee: 1, ad_tip_cake: 2, ad_tip_big: 3 };   // 상품 → 커피 잔 수
var TIP_COL = 17, TIP_HEAD = '커피 응원';      // Q열
var STORE_COL = 18, STORE_HEAD = '스토어';     // R열: 마지막 스토어 결제 상태 (관리자 참고용)

/* ------------------------------------------------------------------ RevenueCat webhook */

/** doPost 에서 ?fn=rc 일 때 부름 */
function rcHook_(e) {
  var out = { ok: true };
  try {
    var key = prop_('RC_HOOK_KEY');
    if (!key || String((e.parameter && e.parameter.k) || '') !== key) throw new Error('bad key');
    var body = JSON.parse((e.postData && e.postData.contents) || '{}');
    out.r = rcEvent_(body.event || {});
  } catch (err) {
    out = { ok: false, e: String((err && err.message) || err) };
    Logger.log('rc: ' + out.e);
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** 같은 이벤트가 두 번 와도(재전송) 한 번만 처리 */
function rcSeen_(id) {
  if (!id) return false;
  var sp = PropertiesService.getScriptProperties(), list;
  try { list = JSON.parse(sp.getProperty('RC_SEEN') || '[]'); } catch (x) { list = []; }
  if (list.indexOf(id) >= 0) return true;
  list.push(id); if (list.length > 400) list = list.slice(-400);
  sp.setProperty('RC_SEEN', JSON.stringify(list));
  return false;
}

function rcEmail_(ev) {
  var ids = [ev.app_user_id, ev.original_app_user_id].concat(ev.aliases || []);
  for (var i = 0; i < ids.length; i++) { var em = norm_(ids[i]); if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return em; }
  return '';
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
    ids.forEach(function (id) { var em = norm_(id); if (/@/.test(em) && roster_()[em]) { try { rcSync_(em); done.push(em); } catch (x) { Logger.log('rc transfer ' + em + ': ' + x); } } });
    return 'transfer ' + done.join(',');
  }
  // 12-27 보안: RevenueCat 비밀 API 키가 있으면 웹훅 내용은 믿지 않고 '신호'로만 씀 → RevenueCat 에 직접 물어 맞춤
  //   (웹훅 주소의 k 가 새어도 남의 등급·만료일·커피 잔 수를 마음대로 바꾸지 못함)
  if (prop_('RC_API_KEY')) {
    var em0 = rcEmail_(ev);
    if (!em0) return 'skip no email';
    if (rcSeen_(ev.id)) return 'dup';
    rcSync_(em0);
    return 'sync ' + type;
  }
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    if (rcSeen_(ev.id)) return 'dup';
    var email = rcEmail_(ev);
    if (!email) return 'no email (' + ev.app_user_id + ')';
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
    if (type === 'PRODUCT_CHANGE') {                // 올리기(기본→상급)는 바로, 내리기는 다음 갱신(RENEWAL)에서
      var np = STORE_SUBS[rcProd_(ev.new_product_id)];
      if (np !== '상급') return 'change later';
      plan = np;
    }
    if (!plan) return 'skip ' + prod;
    var comp = /^(comp)$/.test(plan_(r)) || email === OWNER;
    var exp = ev.expiration_at_ms ? Utilities.formatDate(new Date(+ev.expiration_at_ms), 'Asia/Seoul', 'yyyy-MM-dd') : '';
    var tag = { INITIAL_PURCHASE: '구독 시작', RENEWAL: '갱신', PRODUCT_CHANGE: '등급 변경', CANCELLATION: '해지 예약', UNCANCELLATION: '해지 취소',
      EXPIRATION: '만료', BILLING_ISSUE: '결제 문제', SUBSCRIPTION_EXTENDED: '연장', SUBSCRIPTION_PAUSED: '일시 중지', TEMPORARY_ENTITLEMENT_GRANT: '임시 이용' }[type] || type;
    // 스토어 1개월 무료 체험: 체험 중에도 등급·만료일(=체험 끝·첫 결제일)을 그대로 적고, 메모에만 표시
    if (ev.period_type === 'TRIAL') tag += ' (무료 체험)';
    if (type === 'RENEWAL' && ev.is_trial_conversion) tag = '체험 끝 첫 결제';

    if (!comp) {
      if (type !== 'CANCELLATION' && type !== 'BILLING_ISSUE' && type !== 'SUBSCRIPTION_PAUSED') sh.getRange(row, 11).setValue(plan);
      if (exp) sh.getRange(row, 4).setValue(exp);
      if (/대기|신청/.test(r.st)) { sh.getRange(row, 3).setValue('활성'); sh.getRange(row, 14).setValue(today_()); }
    }
    if (ev.period_type === 'TRIAL') { if (exp) storeTrialSet_(email, exp); }
    else if (ev.period_type || type === 'EXPIRATION') storeTrialSet_(email, '');   // 체험 끝 첫 결제·정상 갱신·만료 → 체험 표시 지움
    note_(sh, row, store + ' ' + plan + ' ' + tag + (exp ? ' ~' + exp : '') + (comp ? ' (영구·관리자: 등급 그대로)' : ''));
    CacheService.getScriptCache().remove('roster');
    return tag;
  } finally { lock.releaseLock(); }
}

/** RevenueCat REST(v1)에서 이 사람의 구독·후원을 읽어 명단을 맞춤 (fn=storeSync, TRANSFER) */
function rcSync_(email) {
  email = norm_(email);
  var key = prop_('RC_API_KEY');
  if (!key) return store_(email);                  // 키가 없으면 웹훅만으로 (조금 늦게) 반영
  var res = UrlFetchApp.fetch('https://api.revenuecat.com/v1/subscribers/' + encodeURIComponent(email),
    { headers: { Authorization: 'Bearer ' + key }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('스토어 확인 실패 (' + res.getResponseCode() + ')');
  var sub = (JSON.parse(res.getContentText()) || {}).subscriber || {}, now = Date.now();
  var best = '', bestX = 0, lastX = 0, trialX = 0;
  var subs = sub.subscriptions || {};
  for (var id in subs) {
    var plan = STORE_SUBS[rcProd_(id)]; if (!plan) continue;
    var x = Date.parse(subs[id].expires_date || '') || 0;
    if (subs[id].refunded_at) x = Math.min(x, Date.parse(subs[id].refunded_at) || x);
    if (x > lastX) lastX = x;
    if (x > now && String(subs[id].period_type || '').toLowerCase() === 'trial') trialX = Math.max(trialX, x);
    if (x > now && (!best || plan === '상급' || (best !== '상급' && x > bestX))) { best = plan; bestX = Math.max(bestX, x); }
  }
  var cups = 0, ns = sub.non_subscriptions || {};
  for (var pid in ns) if (STORE_TIPS[rcProd_(pid)]) cups += STORE_TIPS[rcProd_(pid)] * (ns[pid] || []).length;
  if (!best && !lastX && !cups) return store_(email);  // 스토어 결제 기록 없음 → 그대로
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var r = storeRow_(email, 'app'), sh = rosterSheet_(), comp = plan_(r) === 'comp' || email === OWNER;
    if (!comp && (best || lastX)) {
      if (best) sh.getRange(r.row, 11).setValue(best);
      sh.getRange(r.row, 4).setValue(Utilities.formatDate(new Date(best ? bestX : lastX), 'Asia/Seoul', 'yyyy-MM-dd'));
      if (/대기|신청/.test(r.st)) { sh.getRange(r.row, 3).setValue('활성'); sh.getRange(r.row, 14).setValue(today_()); }
    }
    storeTrialSet_(email, trialX ? Utilities.formatDate(new Date(trialX), 'Asia/Seoul', 'yyyy-MM-dd') : '');
    if (cups > (r.tips || 0)) { head_(sh, TIP_COL, TIP_HEAD); sh.getRange(r.row, TIP_COL).setValue(cups); }
    if (best || lastX) note_(sh, r.row, '스토어 확인 ' + today_() + ': ' + (best ? best + ' ~' + Utilities.formatDate(new Date(bestX), 'Asia/Seoul', 'yyyy-MM-dd') : '구독 없음(만료)'));
    CacheService.getScriptCache().remove('roster');
  } finally { lock.releaseLock(); }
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
      var via = (extra && extra.via) || '';
      sh.appendRow([email, nm, '활성', '', '스토어 앱 가입', today_(), '', via ? '소개: ' + via : '', '', refCode_(email), '무료', '', '', today_()]);
      try { mail_({ to: OWNER, name: '말N말', subject: '[말N말] 스토어 앱 새 가입: ' + nm + (via ? ' · 소개 ' + via : '') + ' (' + email + ')',
        body: '실명: ' + nm + '\n소개해 준 분: ' + (via || '(안 적음)') + '\n로그인 주소: ' + email + '\n\n스토어 앱에서 가입했습니다 (무료로 바로 시작).' }); } catch (x) { }
    } else if (/대기|신청/.test(r.st)) {
      sh.getRange(r.row, 3).setValue('활성'); sh.getRange(r.row, 14).setValue(today_());
      sh.getRange(r.row, 5).setValue(String(sh.getRange(r.row, 5).getValue()) + ' → 앱에서 시작 ' + today_());
    }
    CacheService.getScriptCache().remove('roster');
  } finally { lock.releaseLock(); }
  return issue_(email);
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
    var r = roster_(true)[email];
    if (r) rosterSheet_().deleteRow(r.row);
    CacheService.getScriptCache().remove('roster');
    try { if (typeof convDir_ === 'function') { var cd = convDir_(email, false); if (cd) cd.setTrashed(true); } } catch (x) { }   // v5.8.0 '내 대화' 저장 폴더
    try { if (typeof myWipe_ === 'function') myWipe_(email); } catch (x) { }   // v5.14.2+ 나만의 드라마: 직접 적은 역할 글·참고 지침·참고 파일·만든 드라마 (Code.gs 가 정의)
    var sp = PropertiesService.getScriptProperties(); ['RCT_', 'ADD_'].forEach(function (k) { sp.deleteProperty(k + email); });   // 체험 끝 날짜 · 광고로 연 Day
    try { mail_({ to: OWNER, name: '말N말', subject: '[말N말] 계정 삭제: ' + email, body: email + ' 님이 앱에서 계정을 삭제했습니다. 명단에서 지웠습니다.' }); } catch (x) { }
  } finally { lock.releaseLock(); }
  return { deleted: true };
}

/** 앱이 묻는 스토어 정보 (fn=store) */
function store_(email) {
  var r = roster_()[norm_(email)] || {};
  var review = !!prop_('REVIEW_EMAIL') && norm_(prop_('REVIEW_EMAIL')) === norm_(email);   // 심사 계정: 영구(v5.2)여도 앱이 구독 버튼을 보여 줌
  var me = me_(norm_(email));
  return { tips: r.tips || 0, me: me, review: review, subs: STORE_SUBS, tipCups: STORE_TIPS, ads: storeAds_(norm_(email), me) };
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
function storeAdUsed_(sp, email) { try { return JSON.parse(sp.getProperty(storeAdKey_()) || '{}')[email] || 0; } catch (e) { return 0; } }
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
    var sp = PropertiesService.getScriptProperties(), k = storeAdKey_(), R = {};
    try { R = JSON.parse(sp.getProperty(k) || '{}'); } catch (e) { R = {}; }
    if (!sp.getProperty(k)) sp.getKeys().forEach(function (x) { if (/^ADR_\d{8}$/.test(x) && x !== k) sp.deleteProperty(x); });   // 새 날
    var n = R[email] || 0;
    if (n >= STORE_AD_MAX) throw new Error('오늘 광고 보상 ' + STORE_AD_MAX + '번을 다 받았습니다 · 내일 다시 · 구독하면 광고 없이 모두 열립니다');
    if (kind === 'ai') {   // 이번 주 쓴 횟수를 하나 줄임 (Code.gs v5.5.9 weekKey_/weekRead_)
      var wk = weekKey_(), W = weekRead_(sp);
      W[email] = (W[email] || 0) - 1; sp.setProperty(wk, JSON.stringify(W));
    } else {
      sp.setProperty('ADD_' + email, JSON.stringify({ d: day, x: Date.now() + STORE_AD_HOURS * 3600000 }));
    }
    R[email] = n + 1; sp.setProperty(k, JSON.stringify(R));
  } finally { lock.releaseLock(); }
  return { ok: kind, ads: storeAds_(email, me), ai: aiLeft_(email, me) };
}
