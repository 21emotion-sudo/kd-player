// 말앤말 스토어 앱 전용: 멤버십(월간·연간 구독) · 일시 후원 · ☕ 커피 N잔 응원 · 보상형 광고(무료 회원) · 계정 삭제
// 웹판(index.html)의 전역 함수·변수(AUTH, LIB, API_FN, gs, toast, sync, purgeAll, showGate, $)를 그대로 씁니다.
// 이 파일은 스토어 앱 빌드(app/scripts/build-www.mjs)에만 들어가고 GitHub Pages 웹판에는 들어가지 않습니다.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Purchases, PRODUCT_CATEGORY } from '@revenuecat/purchases-capacitor';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { Share } from '@capacitor/share';
import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';
import { STORE } from './config.js';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { liveUpdate, liveConfirm, capFs, fetchNet } from './live.js';

const NATIVE = Capacitor.isNativePlatform();
const IOS = Capacitor.getPlatform() === 'ios';
const P = {};            // 상품 id → 스토어 상품 (가격 문자열 등)
let ready = null, rcUser = '', busy = false, cust = null;
const ELIG = {};          // iOS: 상품 id → 무료 체험을 받을 수 있는지 (2 = 가능). Android 는 받을 수 있을 때만 introPrice 가 옴

API_FN.store = () => ({ fn: 'store' });
API_FN.storeSync = () => ({ fn: 'storeSync' });
API_FN.delAcct = () => ({ fn: 'delAcct' });
API_FN.adReward = a => ({ fn: 'adReward', kind: a[0], day: a[1] || '' });

/* ------------------------------------------------------------ RevenueCat */
function init() {
  return ready || (ready = (async () => {
    if (!NATIVE) throw new Error('스토어 결제는 앱에서만 됩니다');
    const apiKey = IOS ? STORE.rcKeyIOS : STORE.rcKeyAndroid;
    if (/REPLACE_ME/.test(apiKey)) throw new Error('결제 준비 중입니다 (스토어 키 미설정)');
    await Purchases.configure({ apiKey });
    const subIds = STORE.subs.map(s => s.id), tipIds = STORE.tips.map(t => t.id);
    const a = await Purchases.getProducts({ productIdentifiers: subIds, type: PRODUCT_CATEGORY.SUBSCRIPTION });
    const b = await Purchases.getProducts({ productIdentifiers: tipIds, type: PRODUCT_CATEGORY.NON_SUBSCRIPTION });
    for (const p of [...a.products, ...b.products]) P[base(p.identifier)] = p;
    if (IOS) try { const e = await Purchases.checkTrialOrIntroductoryPriceEligibility({ productIdentifiers: subIds }); for (const k in e) ELIG[base(k)] = e[k] && e[k].status; } catch (x) { }
  })().catch(e => { ready = null; throw e; }));
}
const base = id => String(id || '').split(':')[0];     // Android 구독은 "상품:기본요금제"
async function who() {
  await init();
  if (!AUTH.t || !AUTH.email) throw new Error('먼저 로그인해 주세요');
  // 12-28 결제 회사에 주는 회원 번호: 서버(Store.gs 12-28+)가 준 rcid. 옛 서버면 예전처럼 메일 (서버가 두 번호를 다 확인)
  if (rcidFor !== AUTH.email) {   // 답이 왔는데 rcid 가 없을 때(옛 서버)만 메일. 답이 오지 않으면 로그인을 미루고 다음에 다시 물음 (메일 번호를 늘리지 않게)
    let s = null; try { s = await gs('store'); } catch (e) { throw new Error('서버에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요'); }
    rcid = (s && s.rcid) || ''; rcidFor = AUTH.email;
  }
  const uid = rcid || AUTH.email;
  if (rcUser !== uid) { const r = await Purchases.logIn({ appUserID: uid }); rcUser = uid; cust = r.customerInfo; }
}
const price = (id, fb) => (P[id] && P[id].priceString) || fb;
/** 스토어 무료 체험(첫 구독 혜택): '1개월' 같은 길이, 없으면 '' – 애플 규칙상 체험 길이·체험 뒤 가격·자동 갱신을 버튼 가까이에 보여 줌 */
function trialOf(id) {
  const ip = P[id] && P[id].introPrice;
  if (!ip || ip.price !== 0) return '';
  if (IOS && ELIG[id] !== 2) return '';
  const n = ip.periodNumberOfUnits || 1, u = { DAY: '일', WEEK: '주', MONTH: '개월', YEAR: '년' }[ip.periodUnit] || '';
  return u === '일' && n % 7 === 0 ? n / 7 + '주' : n + u;
}
/** 지금 스토어 무료 체험 중이면 그 끝 날짜 (yyyy-mm-dd), 아니면 '' */
function trialEnd() {
  const act = cust && cust.entitlements && cust.entitlements.active;
  for (const k in act || {}) if (act[k].periodType === 'TRIAL' && act[k].expirationDate) return String(act[k].expirationDate).slice(0, 10);
  return '';
}

/* ------------------------------------------------------------ 서버와 맞추기 */
async function refresh(want) {        // want(me, tips) 가 참이 될 때까지 서버를 몇 번 확인 (웹훅·RevenueCat 반영 시간)
  for (let i = 0; i < 6; i++) {
    let r = null;
    try { r = await gs(i === 0 ? 'storeSync' : 'store'); } catch (e) { if (/unknown fn/.test(e.message)) break; }
    if (r && r.me && LIB) LIB.me = Object.assign(LIB.me || {}, r.me);
    if (r) { tipsSrv = r.tips || 0; review = !!r.review; ads = r.ads || null; if (r.rcid && AUTH.email) { rcid = r.rcid; rcidFor = AUTH.email; } }
    render();
    if (!want || (r && want(r.me || {}, r.tips || 0))) break;
    await new Promise(res => setTimeout(res, 2500));
  }
  try { await sync(true); } catch (e) { }
  render();
}
let rcid = '', rcidFor = '';   // 12-28 서버가 준 결제용 회원 번호와 그 번호의 메일
let tipsSrv = null, review = false, ads = null;   // ads = 서버가 알려 준 보상형 광고 상태 {max, left, day, until} (무료 회원만)
// review = 스토어 심사 계정 (서버가 영구로 다뤄도 구독 버튼을 보여 줌)
function cups() {
  const me = LIB && LIB.me;
  let n = Math.max(tipsSrv || 0, (me && me.tips) || 0);
  if (cust && cust.nonSubscriptionTransactions) {        // 서버가 아직 모를 때를 위한 기기 쪽 계산
    const loc = cust.nonSubscriptionTransactions.reduce((s, t) => s + ((STORE.tips.find(x => x.id === base(t.productIdentifier)) || {}).cups || 0), 0);
    n = Math.max(n, loc);
  }
  return n;
}

/* ------------------------------------------------------------ 결제 */
async function buySub(s) {
  if (busy) return; busy = true; render();
  try {
    await who();
    const prod = P[s.id]; if (!prod) throw new Error('상품을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요');
    const opt = { product: prod };
    const cur = cust && (cust.activeSubscriptions || []).map(base).find(x => STORE.subs.some(y => y.id === x) && x !== s.id);
    if (!IOS && cur) opt.googleProductChangeInfo = { oldProductIdentifier: cur };   // Android: 기본 ↔ 상급 바꾸기 (두 개 결제 방지)
    const r = await Purchases.purchaseStoreProduct(opt);
    cust = r.customerInfo;
    toast(s.name + '을(를) 시작했습니다. 감사합니다!', 3500);
    await refresh(me => tierOf(me) === s.plan || (s.plan === 'paid' && tierOf(me) === 'adv'));
  } catch (e) { if (!(e && e.userCancelled)) toast(msg(e), 4000); }
  finally { busy = false; render(); }
}
async function buyTip(t) {
  if (busy) return; busy = true; render();
  try {
    await who();
    const prod = P[t.id]; if (!prod) throw new Error('상품을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요');
    const before = cups();
    const r = await Purchases.purchaseStoreProduct({ product: prod });
    cust = r.customerInfo;
    tipsSrv = Math.max(tipsSrv || 0, before + t.cups);        // 바로 보이게
    render(); celebrate(t.cups);
    await refresh((me, tips) => tips >= before + t.cups);
  } catch (e) { if (!(e && e.userCancelled)) toast(msg(e), 4000); }
  finally { busy = false; render(); }
}
async function restore() {
  if (busy) return; busy = true; render();
  try { await who(); const r = await Purchases.restorePurchases(); cust = r.customerInfo; toast('구매 내역을 확인했습니다'); await refresh(); }
  catch (e) { toast(msg(e), 4000); }
  finally { busy = false; render(); }
}
async function manage() {
  try {
    await who();
    const url = (cust && cust.managementURL) || (IOS ? 'https://apps.apple.com/account/subscriptions' : 'https://play.google.com/store/account/subscriptions');
    await Browser.open({ url });
  } catch (e) { toast(msg(e), 4000); }
}
const msg = e => (e && (e.message || e.errorMessage)) || String(e);

/* ------------------------------------------------------------ 계정 삭제 (애플 필수) */
async function delAccount() {
  if (!AUTH.t) return;
  if (liveCall()) { if (!confirm('통화 중이에요. 통화를 끝내고 계정 삭제를 이어 갈까요?')) return; try { VaultCall.end(); } catch (e) { } }   // 웹 2.14.2 와 같게
  if (!confirm('계정을 삭제할까요?\n\n' + AUTH.email + ' 의 이용 기록(등급·트랙·커피 응원)이 지워지고 이 기기에 받은 파일도 지워집니다.')) return;
  if (!confirm('정말 삭제합니다. 되돌릴 수 없습니다.\n\n※ 스토어 구독은 계정 삭제와 별개로 계속 청구됩니다. 구독 중이면 먼저 [구독 관리]에서 해지해 주세요.\n※ 1년 안에 다시 가입하면 무료 체험은 다시 드리지 않아요.')) return;   // 1.0.19 오너 12-28 (2027-01-10 부터 지운 계정 · 웹 2.16.0 과 같은 글)
  try {
    await gs('delAcct');
    try { if (NATIVE && ready) await Purchases.logOut(); } catch (e) { }
    rcUser = ''; cust = null; tipsSrv = null;
    AUTH.t = ''; localStorage.removeItem('kdp.tok'); localStorage.removeItem('kdp.em'); localStorage.removeItem('kdp.gk'); AUTH.email = '';   // 2.10.44: 웹처럼 Gemini 키(kdp.gk)도 지움
    await purgeAll(); await wipeDevice(); showGate('계정을 삭제했습니다. 이용해 주셔서 감사합니다.');
  } catch (e) { toast('삭제 실패: ' + msg(e), 4000); }
}

/* 1.0.17 계정 삭제 뒤 이 기기에 남은 것까지 지움 (포렌식 흔적 줄이기): 웹 저장소 전부 · 자료함 DB · 알림 DB · 캐시 ·
   휴대폰 보안 칩 열쇠(KDP_VKEY · 지문 열쇠) · 전화 벨 설정(MnmCall.off) · 받은 웹 판(live/). 하나가 실패해도 나머지는 계속 */
async function wipeDevice() {
  const T = (p, ms) => Promise.race([Promise.resolve().then(p).catch(() => { }), new Promise(r => setTimeout(r, ms || 4000))]);
  try { const C = window.Capacitor; if (C && C.isPluginAvailable && C.isPluginAvailable('MnmCall')) await T(() => C.Plugins.MnmCall.off()); } catch (e) { }
  for (const V of [window.KDP_VKEY, window.KDP_VKEY && window.KDP_VKEY.bio]) {
    if (!V || !V.list) continue;
    await T(async () => { const ids = await V.list(); for (const id of ids || []) await V.drop(id).catch(() => { }); });
  }
  await T(async () => { if (window.caches) for (const k of await caches.keys()) await caches.delete(k); });
  await T(async () => { const L = indexedDB.databases ? await indexedDB.databases() : [{ name: 'mnm-vault' }, { name: 'mnm-push' }, { name: 'kdp' }]; for (const d of L) if (d && d.name) await new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); }); });
  await T(async () => { if (NATIVE) { await Filesystem.rmdir({ path: 'live', directory: IOS ? Directory.Library : Directory.Data, recursive: true }); } });
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { }
}

/* ------------------------------------------------------------ 보상형 광고 (무료 회원만, 원할 때만) */
let adReady = null, adDay = 0;
function adInit() {
  return adReady || (adReady = (async () => {
    if (!NATIVE) throw new Error('광고는 앱에서만 나옵니다');
    await AdMob.initialize({});   // iOS: 추적 허용(ATT)을 묻지 않음 → 맞춤이 아닌 광고(npa)만
  })().catch(e => { adReady = null; throw e; }));
}
/** 광고를 끝까지 보면 true. 중간에 닫으면 false */
async function showReward() {
  await adInit();
  await AdMob.prepareRewardVideoAd({ adId: IOS ? STORE.ads.rewardIOS : STORE.ads.rewardAndroid, isTesting: !!STORE.ads.test, npa: IOS });
  let got = false; const hs = [];
  hs.push(await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => { got = true; }));
  const closed = new Promise(res => { AdMob.addListener(RewardAdPluginEvents.Dismissed, res).then(h => hs.push(h)); AdMob.addListener(RewardAdPluginEvents.FailedToShow, res).then(h => hs.push(h)); });
  try { await Promise.race([AdMob.showRewardVideoAd().then(() => { got = true; }), closed]); await new Promise(r => setTimeout(r, 300)); }
  finally { hs.forEach(h => { try { h.remove(); } catch (e) { } }); }
  return got;
}
async function watchAd(kind) {
  if (busy) return; busy = true; render();
  try {
    if (kind === 'day' && !adDay) throw new Error('열고 싶은 에피소드를 골라 주세요');
    if (!(await showReward())) { toast('광고를 끝까지 보면 열립니다', 3000); return; }
    const r = await gs('adReward', kind, kind === 'day' ? adDay : '');
    ads = r.ads || ads;
    if (kind === 'ai') toast('AI 맛보기 1번이 늘었습니다' + (r.ai && r.ai.left >= 0 ? ' (이번 주 ' + r.ai.left + '번 남음)' : ''), 3500);
    else { toast('Day ' + adDay + ' 에피소드를 24시간 동안 열었습니다. 재생목록에서 골라 들으세요', 4000); try { await sync(true); } catch (e) { } }
  } catch (e) { toast(msg(e), 4000); }
  finally { busy = false; render(); }
}
function adBox(me) {
  if (!STORE.ads || !STORE.ads.on || !NATIVE && !window.KDP_ADTEST || !me || !me.lite || !ads) return '';
  const top = (me.liteDay || me.maxDay || 0) - 1, md = t => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  if (!adDay || adDay > top) adDay = top > 0 ? top : 0;
  const off = busy || !ads.left;
  return `<div class="mlb">광고 보고 더 듣기 <span>오늘 ${ads.left}/${ads.max}번 남음</span></div>
    ${ads.day ? `<div class="mad">🔓 Day ${ads.day} 에피소드 열림 · ${esc(md(ads.until))}까지</div>` : ''}
    <div class="madr"><button class="mbtn a" data-ad="ai" ${off ? 'disabled' : ''}><b>🎬 AI 맛보기 1번 더</b><small>이번 주 AI 맛보기(질문·대화)에 1번 추가</small></button>
    ${top > 0 ? `<div class="mbtn a"><b>🎬 이전 에피소드 하나 24시간 듣기</b><small><select id="madDay" ${off ? 'disabled' : ''}>${Array.from({ length: top }, (_, i) => top - i).map(d => `<option value="${d}" ${d === adDay ? 'selected' : ''}>Day ${d}</option>`).join('')}</select>
      <button class="btn" data-ad="day" ${off ? 'disabled' : ''}>광고 보고 열기</button></small></div>` : ''}</div>
    <div class="mnote">광고는 무료 회원이 원할 때만 나옵니다 (하루 ${ads.max}번). 구독하면 광고 없이 모두 열립니다.</div>`;
}

/* ------------------------------------------------------------ 화면 */
const APP_NAME = '말앤말';   // 2026-12-25 오너 '전부 말앤말로' (영문 Mal N Mal)
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function planLine(me) {
  if (!AUTH.t) return '로그인하면 구독·후원을 할 수 있습니다.';
  if (!me) return '';
  if (me.plan === 'owner') return '관리자 · 모든 기능';
  if (me.plan === 'max') return '준관리자 · 모든 기능';   // 오너 12-21: 맘껏 = 판매하지 않는 준관리자 (앱 gradeOf 와 같은 말)
  if (me.plan === 'comp') return '상급 구독 회원 · 기한 없음 (구독 필요 없음)';   // 오너 12-21: '영구 회원'이라는 말은 쓰지 않음
  const md = d => d ? +d.slice(5, 7) + '/' + +d.slice(8, 10) : '';
  if (subOf(me)) { const te = trialEnd(), s0 = STORE.subs.find(x => x.id === subOf(me)) || {}, nm = s0.hidden ? '맞춤형' : s0.plan === 'adv' ? '상급 구독' : '기본 구독', yr = s0.per === 'year' ? ' (연간)' : '';   // 2.8.1 회원 등급 이름 (오너 12-19): 기본 구독 회원 · 상급 구독 회원 · 맞춤형 회원
    return te ? `${nm}${yr} · 무료 체험 중 (${md(te)}까지) · 그날부터 ${price(subOf(me), '')} 자동 결제, 그 전에 해지하면 청구되지 않습니다`
      : nm + ' 회원' + yr + (me.exp ? ' · 다음 갱신 ' + me.exp : ''); }
  if (me.trial && me.trial.on) return `무료 체험 중 · ${md(me.trial.end)}까지 (${me.trial.left}일 남음) · 모든 기능을 써 볼 수 있습니다`;
  if (me.lite) return (me.lapsed ? '구독이 끝나 지금은 무료 회원' : '무료 회원') + ' · 매일 그날의 중급(B1) 에피소드와 매주 중급(B2) 한 편을 들을 수 있습니다 · 구독하면 이전 에피소드·단어장·AI와 대화가 열리고, 상급 구독은 상급(C1)까지 열립니다';
  if (me.ended) return (me.lapsed ? '구독 기간이 끝났습니다' : '무료 체험이 끝났습니다') + ' · 구독하면 바로 이어서 들을 수 있습니다';
  return (me.lapsed ? '구독이 끝나 지금은 무료 회원' : '무료 회원');
}
/** 서버 명단의 유료 등급: 'paid' | 'adv' | '' (v5.1 무료 체험 중에는 paid 가 참이라 plan 으로 봄) */
function tierOf(me) {
  if (!me || me.lapsed || me.ended) return '';
  return me.plan === 'adv' || me.plan === 'paid' ? me.plan : '';
}
/** 지금 쓰는 구독 상품 ID: 스토어가 알려 준 활성 구독 중 같은 등급(월간/연간), 없으면(관리자가 준 등급 등) 그 등급의 월간 */
function subOf(me) {
  const t = tierOf(me); if (!t) return '';
  const act = cust && (cust.activeSubscriptions || []).map(base);
  const s = act && (STORE.subs.find(x => x.plan === t && x.hidden && act.indexOf(x.id) >= 0) || STORE.subs.find(x => x.plan === t && act.indexOf(x.id) >= 0));
  return s ? s.id : (STORE.subs.find(x => x.plan === t && x.per === 'month') || {}).id || '';
}
let per = '';                          // 결제 화면에서 고른 주기 'month' | 'year' (처음엔 지금 구독의 주기, 없으면 월간)
function render() {
  const box = document.getElementById('memSet'); if (!box) return;
  const me = LIB && LIB.me, n = cups();
  const comp = me && (me.plan === 'comp' || me.plan === 'owner' || me.plan === 'max') && !review;
  const curId = comp ? '' : subOf(me), cur0 = STORE.subs.find(s => s.id === curId);
  const pr = per || (cur0 && cur0.per) || 'month', list = STORE.subs.filter(s => (s.per || 'month') === pr && (!s.hidden || s.id === curId));
  box.innerHTML = `<div class="lb">멤버십 · 후원</div>
    <div class="mplan">${esc(planLine(me)).replace(/ ·/g, '\u00a0·').replace(/(\S)·/g, '$1\u2060·')}</div>
    ${n ? `<div class="mcup">☕ 커피 ${n}잔 응원 <span>· 고맙습니다!</span></div>` : ''}
    ${comp ? '' : `<div class="mper"><button data-per="month" class="${pr === 'month' ? 'on' : ''}">월간</button><button data-per="year" class="${pr === 'year' ? 'on' : ''}">연간 <span>2달 무료 효과</span></button></div>
      <div class="msub">${list.map(s => `<button class="mbtn${curId === s.id ? ' on' : ''}" data-sub="${s.id}" ${busy || curId === s.id ? 'disabled' : ''}>
        <b>${esc(s.name)} · ${esc(trialOf(s.id) && curId !== s.id ? trialOf(s.id) + ' 무료 체험' : price(s.id, s.fallback))}</b><small>${curId === s.id ? '이용 중' : (trialOf(s.id) ? '체험 뒤 ' + esc(price(s.id, s.fallback)) + ' 자동 갱신 · ' : '') + (s.save ? esc(s.save) + ' · ' : '') + esc(s.desc)}</small></button>`).join('')}</div>
      <div class="mnote">${pr === 'year' ? '연간 구독은 1년 요금을 한 번에 결제하고 매년' : '월간 구독은 매월'} 자동 갱신됩니다. 결제는 ${IOS ? 'Apple ID' : 'Google Play'} 계정으로 청구되며, 다음 갱신일 24시간 전까지 해지하지 않으면 같은 요금으로 자동 갱신됩니다. 해지는 [구독 관리]에서 언제든 할 수 있고, 해지해도 남은 기간은 그대로 이용합니다.${STORE.subs.some(s => trialOf(s.id)) ? ' 무료 체험은 처음 구독하는 분께 한 번 드리며, 체험이 끝나는 날 첫 결제가 됩니다. 체험이 끝나기 24시간 전까지 해지하면 요금이 청구되지 않습니다.' : ''}</div>`}
    ${adBox(me)}
    <div class="mrow"><button class="btn g" data-act="restore" ${busy ? 'disabled' : ''}>구매 복원</button>${comp ? '' : '<button class="btn g" data-act="manage">구독 관리</button>'}</div>
    <div class="mlb">후원하기 <span>기능은 그대로, 만드는 사람에게 커피 한 잔 응원</span></div>
    <div class="mtip">${STORE.tips.map(t => `<button class="mbtn t" data-tip="${t.id}" ${busy ? 'disabled' : ''}><b>${esc(t.name)}</b><small>${esc(price(t.id, t.fallback))}</small></button>`).join('')}</div>
    <div class="mnote">후원은 한 번만 결제되는 응원이며 기능이 추가로 열리지 않습니다. 구독 기한이 없는 회원도 후원할 수 있습니다.</div>
    <div class="mlinks"><a href="#" data-url="${STORE.termsUrl}">이용약관</a> · <a href="#" data-url="${STORE.privacyUrl}">개인정보처리방침</a>${STORE.ossUrl ? ` · <a href="#" data-url="${STORE.ossUrl}">오픈소스 라이선스</a>` : ''}</div>`;
}
function celebrate(k) {
  const d = document.createElement('div'); d.className = 'mcele'; d.textContent = '☕'.repeat(Math.min(k, 3)) + '  고맙습니다!';
  document.body.appendChild(d); setTimeout(() => d.remove(), 2200);
}
function mount() {
  const acct = document.getElementById('acctSet'); if (!acct || document.getElementById('memSet')) return;
  const st = document.createElement('style');
  st.textContent = `html body .setfoot .lgl{display:none}
#memSet .mplan{font-size:14px;margin-bottom:6px;word-break:keep-all}
#memSet .mcup{font-size:17px;font-weight:700;color:#7a4a12;background:#fff4e6;border:1px solid #f1d3a8;border-radius:12px;padding:8px 12px;margin:6px 0 10px}
#memSet .mcup span{font-weight:400;font-size:13px}
#memSet .mper{display:flex;gap:0;margin:8px 0 2px;border:1.5px solid var(--accent);border-radius:12px;overflow:hidden}
#memSet .mper button{flex:1;padding:8px 6px;border:0;background:#fff;color:var(--accent);font-size:14px;font-weight:600}
#memSet .mper button.on{background:var(--accent);color:#fff}#memSet .mper span{font-size:11px;font-weight:400}
#memSet .msub,#memSet .mtip{display:flex;flex-direction:column;gap:8px;margin:8px 0}
#memSet .mtip{flex-direction:row;flex-wrap:wrap}
#memSet .mbtn{display:flex;flex-direction:column;align-items:flex-start;gap:2px;text-align:left;padding:11px 14px;border-radius:12px;border:1.5px solid var(--accent);background:#fff;color:#223}
#memSet .mbtn b{font-size:15px}#memSet .mbtn small{font-size:12px;color:var(--mute)}
#memSet .mbtn.on{background:var(--accent);color:#fff}#memSet .mbtn.on small{color:#eef}
#memSet .mbtn.t{flex:1 1 30%;min-width:96px;padding:10px 6px;border-color:#e0b77a;align-items:center;text-align:center}
#memSet .mbtn.t b{font-size:14px;white-space:normal;word-break:keep-all;line-height:1.25}
#memSet .mbtn:disabled{opacity:.55}
#memSet .mbtn.on:disabled{opacity:1;cursor:default}
#memSet .mrow{display:flex;gap:8px;margin:6px 0 12px}
#memSet .mlb{font-size:15px;font-weight:600;margin-top:6px}#memSet .mlb span{font-weight:400;font-size:12px;color:var(--mute);margin-left:6px}
#memSet .mnote{font-size:12px;color:var(--mute);line-height:1.5}
#memSet .madr{display:flex;flex-direction:column;gap:8px;margin:8px 0}
#memSet .mbtn.a{border-color:#7bb38a}#memSet .mbtn.a small{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#memSet .mbtn.a select{font-size:14px;padding:4px 6px;border-radius:8px}#memSet .mbtn.a .btn{padding:6px 12px;font-size:13px}
#memSet .mad{font-size:13px;color:#2d6a3e;background:#eaf6ee;border-radius:10px;padding:6px 10px;margin:6px 0}
#memSet .mlinks{font-size:13px;margin-top:10px}#memSet .mlinks a{color:var(--accent)}
.mcele{position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);font-size:28px;background:#fff;padding:18px 26px;border-radius:18px;box-shadow:0 8px 30px rgba(0,0,0,.2);z-index:9999;animation:mcele 2.2s ease forwards}
/* 2.4.0 어두운 화면 (html.dark) – 말앤말 웹의 자동 변환은 이 스타일을 모르므로 직접 */
html.dark #memSet .mcup{color:#f3c98b;background:#3a2b1d;border-color:#6b4f2a}
html.dark #memSet .mper button{background:#241d19}
html.dark #memSet .mbtn{background:#241d19;color:#ece4dc}
html.dark #memSet .mbtn.on{background:var(--accent);color:#fff}
html.dark #memSet .mbtn.t{border-color:#8a6a3c}
html.dark #memSet .mbtn.a{border-color:#4f7d5b}
html.dark #memSet .mad{color:#a8dcb5;background:#1e3226}
html.dark .mcele{background:#2a221d;color:#ece4dc}
html.dark #memEnd{background:#3a2f12!important;border-color:#6b5a24!important;color:#f0d98a!important}
@keyframes mcele{0%{opacity:0;transform:translate(-50%,-40%)}15%{opacity:1;transform:translate(-50%,-50%)}80%{opacity:1}100%{opacity:0}}
#acctDel{margin-top:10px}`;
  document.head.appendChild(st);
  const box = document.createElement('div'); box.className = 'set'; box.id = 'memSet';
  acct.parentNode.insertBefore(box, acct);
  box.addEventListener('change', e => { if (e.target.id === 'madDay') adDay = +e.target.value; });
  box.addEventListener('click', e => {
    const b = e.target.closest('button,a'); if (!b || b.disabled) return;
    if (b.dataset.url) { e.preventDefault(); Browser.open({ url: b.dataset.url }); return; }
    if (b.dataset.per) { per = b.dataset.per; render(); }
    else if (b.dataset.ad) { const sel = document.getElementById('madDay'); if (sel) adDay = +sel.value; watchAd(b.dataset.ad); }
    else if (b.dataset.sub) buySub(STORE.subs.find(s => s.id === b.dataset.sub));
    else if (b.dataset.tip) buyTip(STORE.tips.find(t => t.id === b.dataset.tip));
    else if (b.dataset.act === 'restore') restore();
    else if (b.dataset.act === 'manage') manage();
  });
  bakMount(acct); scrMount(document.getElementById('bakSet') || acct);
  const del = document.createElement('button'); del.className = 'btn g'; del.id = 'acctDel'; del.textContent = '계정 삭제';
  del.onclick = delAccount; acct.appendChild(del);
  // 설정이 열릴 때마다 멤버십 칸을 새로 그림. 2.0 처음 화면은 위 줄 단추(#bSet) 말고 큰 칸·다른 길로도 openSet()을 부르므로 openSet 자체를 감쌈
  const onSet = () => { render(); if (AUTH.t) refreshQuiet(); };
  if (typeof window.openSet === 'function') { const o = window.openSet; window.openSet = function () { const r = o.apply(this, arguments); try { onSet(); } catch (e) { } return r; }; }
  else document.getElementById('bSet').addEventListener('click', onSet);
  render();
}
/* ------------------------------------------------------------ 1.0.15 휴대폰 백업 (안드로이드 · 기본 꺼짐 – 오너 12-27 "기본으로 꺼 주세요, 옵션으로 두세요, 안내해 주세요")
   네이티브 MnmBackup(get/set) + MnmBackupAgent: 꺼져 있으면 구글 백업·새 폰으로 옮기기에 이 앱 자료가 하나도 안 실림.
   켜도 통화 흔적은 늘 빠짐. 칩 안의 열쇠는 백업에 안 실림 – 12-31 고침 전까지 칩이 쓰인 적 없어 방 열쇠는 웹 저장소(백업 대상)에 있었음 → 안내 문장 사실대로 고침 */
const BAK = NATIVE && !IOS && Capacitor.isPluginAvailable('MnmBackup') ? Capacitor.registerPlugin('MnmBackup') : null;
const BAK_INFO = '휴대폰 백업 안내\n\n' +
  '• 기본은 꺼짐: 로그인 정보와 이 앱의 자료가 구글 백업이나 \'새 휴대폰으로 옮기기\'에 실리지 않아요. 휴대폰을 바꾸거나 앱을 다시 깔면 로그인부터 새로 해요.\n' +
  '• 켜면: 새 휴대폰에서 로그인과 앱 설정이 이어질 수 있어요. 백업은 내 구글 계정에 저장돼요.\n' +
  '• 어느 쪽이든: 통화 기록(벨이 온 때 등)은 백업에 넣지 않아요.\n' +
  '• 대화방 · 자료함 열쇠: 앱 1.0.20부터 휴대폰 보안 칩에 옮겨 두고, 칩 안의 열쇠는 백업에 실리지 않아요. 그 전에는 이 앱의 저장소에 있어서, 백업을 켜면 앱 자료와 함께 백업에 실릴 수 있어요. 새 휴대폰에서는 자료함 기기 연결(QR)을 다시 해 주세요.\n' +
  '• 끄기 전에 이미 올라간 예전 백업은 휴대폰 설정 › Google › 백업에서 지울 수 있어요.';
function bakMount(acct) {
  if (!BAK || document.getElementById('bakSet')) return;
  const w = document.createElement('div'); w.id = 'bakSet'; w.className = 'set';   // 로그인과 상관없이 보이게 – 계정 칸(#acctSet, 로그인 때만 보임) 바로 뒤 별도 칸
  w.innerHTML = '<div class="lb">휴대폰 백업</div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px"><button class="btn g" id="bakTg" style="padding:5px 12px;font-size:13px">…</button><a href="#" id="bakQ" style="font-size:13px;color:var(--accent)">무엇인가요?</a></div>' +
    '<div id="bakNote" style="font-size:12px;color:var(--mute);line-height:1.5;margin-top:4px"></div>';
  acct.parentNode.insertBefore(w, acct.nextSibling);
  const tg = w.querySelector('#bakTg'), note = w.querySelector('#bakNote');
  const show = on => {
    tg.textContent = on ? '켜짐 – 끄기' : '꺼짐 – 켜기'; tg.dataset.on = on ? '1' : '';
    note.textContent = on ? '이 앱의 자료가 구글 백업·새 휴대폰 옮기기에 실려요 (통화 기록은 빼고 · 자세한 것은 \'무엇인가요?\').' : '이 앱의 자료는 구글 백업·새 휴대폰 옮기기에 실리지 않아요 (기본).';
  };
  BAK.get().then(r => show(!!(r && r.on))).catch(() => show(false));
  w.querySelector('#bakQ').onclick = e => { e.preventDefault(); alert(BAK_INFO); };
  tg.onclick = async () => {
    const on = !tg.dataset.on;
    if (on && !confirm(BAK_INFO + '\n\n휴대폰 백업을 켤까요?')) return;
    try { const r = await BAK.set({ on }); show(!!(r && r.on)); toast(r && r.on ? '휴대폰 백업을 켰어요' : '휴대폰 백업을 껐어요'); } catch (e) { toast('바꾸지 못했어요'); }
  };
}
/* ------------------------------------------------------------ 1.0.17 화면 보호 (안드로이드 · 기본 켜짐)
   대화방·자료함(#vaultHost)이 화면에 있는 동안 MnmScreen.set({on:true}) → 캡처·녹화 막고 '최근 앱' 미리보기 그림 안 남김.
   설정 › 화면 보호에서 끌 수 있음 (kdp.scrOff = '1') */
const SCR = NATIVE && !IOS && Capacitor.isPluginAvailable('MnmScreen') ? Capacitor.registerPlugin('MnmScreen') : null;
const SCR_KEY = 'kdp.scrOff', scrOff = () => { try { return localStorage.getItem(SCR_KEY) === '1'; } catch (e) { return false; } };
let scrNow = null;
function scrTick() {
  if (!SCR) return;
  let v = false; try { const h = document.getElementById('vaultHost'); v = !!(h && h.getClientRects().length && getComputedStyle(h).display !== 'none'); } catch (e) { }
  const want = v && !scrOff();
  if (want !== scrNow) { scrNow = want; SCR.set({ on: want }).catch(() => { scrNow = null; }); }
}
if (SCR) { setInterval(scrTick, 700); document.addEventListener('visibilitychange', scrTick); try { new MutationObserver(scrTick).observe(document.body, { attributes: true, childList: true, subtree: false, attributeFilter: ['class', 'style'] }); } catch (e) { } }
function scrMount(after) {
  if (!SCR || document.getElementById('scrSet')) return;
  const w = document.createElement('div'); w.id = 'scrSet'; w.className = 'set';
  w.innerHTML = '<div class="lb">화면 보호</div><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px"><button class="btn g" id="scrTg" style="padding:5px 12px;font-size:13px">…</button></div>' +
    '<div id="scrNote" style="font-size:12px;color:var(--mute);line-height:1.5;margin-top:4px"></div>';
  after.parentNode.insertBefore(w, after.nextSibling);
  const tg = w.querySelector('#scrTg'), note = w.querySelector('#scrNote');
  const show = () => { const on = !scrOff(); tg.textContent = on ? '켜짐 – 끄기' : '꺼짐 – 켜기'; note.textContent = on ? '대화방·자료함이 열려 있는 동안 화면 캡처·녹화를 막고, \'최근 앱\' 화면에 내용을 보이지 않게 해요 (기본).' : '대화방·자료함 화면도 캡처할 수 있어요. 캡처한 그림은 갤러리에 남으니 조심해 주세요.'; };
  show();
  tg.onclick = () => {
    const on = !scrOff();
    if (on && !confirm('화면 보호를 끌까요?\n\n끄면 대화방·자료함 화면을 캡처할 수 있고, \'최근 앱\' 화면에 내용이 보이며 그 그림이 휴대폰 안에 남을 수 있어요.')) return;
    try { if (on) localStorage.setItem(SCR_KEY, '1'); else localStorage.removeItem(SCR_KEY); } catch (e) { }
    show(); scrTick(); toast(on ? '화면 보호를 껐어요' : '화면 보호를 켰어요');
  };
}
let lastQuiet = 0;
async function refreshQuiet() {          // 설정을 열 때: 가격·잔 수를 조용히 새로 읽음 (1분에 한 번)
  if (Date.now() - lastQuiet < 60000) return; lastQuiet = Date.now();
  try { await who(); const r = await Purchases.getCustomerInfo(); cust = r.customerInfo; } catch (e) { }
  try { const r = await gs('store'); tipsSrv = r.tips || 0; review = !!r.review; ads = r.ads || null; if (r.me && LIB) LIB.me = Object.assign(LIB.me || {}, r.me); } catch (e) { }
  render();
}

/* ------------------------------------------------------------ AI 질문 첫 사용 동의 (애플 5.1.2: 다른 회사 AI로 보내는 개인 데이터) */
const AI_OK = 'kdp.aiok';
const openAsk0 = window.openAsk;
function aiAgree(fn0) { return function (...a) {
  if (localStorage.getItem(AI_OK)) return fn0.apply(this, a);
  if (confirm('AI 기능 안내\n\nAI 질문·AI 대화·통역에서 답과 번역을 만들기 위해 입력한 글·녹음한 목소리와 지금 보고 있는 문장이 Google(Gemini)로 전송됩니다. 운영자는 답을 만든 뒤 질문 내용을 저장하지 않습니다 (AI 회화에서 직접 저장한 대화만 \'내 대화\'에 남고 언제든 지울 수 있습니다). (설정 › 개인정보처리방침)\n\n동의하고 AI 기능을 쓸까요?')) {
    localStorage.setItem(AI_OK, new Date().toISOString()); return fn0.apply(this, a);
  }
}; }
if (NATIVE && typeof openAsk0 === 'function') window.openAsk = aiAgree(openAsk0);
const openTalk0 = window.openTalk;   // 1.27.0 AI 회화 연습 (말한 내용이 Gemini 로 감)
if (NATIVE && typeof openTalk0 === 'function') { window.openTalk = aiAgree(openTalk0); const b = document.getElementById('akTalk'); if (b) b.onclick = () => window.openTalk(); }
/* 2.4.13 말앤말 공유하기 (#u2Sh → appShare): 웹판은 웹앱 주소 + 추천 코드 + '웹 가입 시 무료' 안내를 보냄.
   앱에서는 스토어 주소와 기능 소개만 보냄 – 앱 밖 가입·결제로 이끄는 글은 스토어 심사에서 문제가 됨. 추천 코드(ref)는 앱 설치로는 이어지지 않아 넣지 않음 */
async function appShareApp() {
  const C = STORE.share || {}, url = IOS ? (C.appStoreUrl || C.siteUrl) : C.playUrl;
  const text = C.text || APP_NAME;
  try { await Share.share({ title: APP_NAME, text, url, dialogTitle: APP_NAME + ' 공유하기' }); return; }
  catch (e) { if (/cancel/i.test((e && e.message) || '')) return; }
  try { await navigator.clipboard.writeText(text + '\n' + url); (window.toast || alert)(APP_NAME + ' 주소를 복사했어요 · 카톡이나 문자에 붙여 넣어 보내세요', 3500); }
  catch (e) { window.prompt('이 주소를 복사해서 보내 주세요', url); }
}
if (NATIVE && typeof window.appShare === 'function') {
  const s0 = window.appShare; window.appShare = appShareApp;
  const b = document.getElementById('u2Sh'); if (b && b.onclick === s0) b.onclick = appShareApp;
}
const itOpen0 = window.itOpen;   // 2.3.0 통역 (상대 말 녹음이 Gemini 로 감)
if (NATIVE && typeof itOpen0 === 'function') { window.itOpen = aiAgree(itOpen0); const h = document.getElementById('hmIt'); if (h && h.onclick === itOpen0) h.onclick = () => window.itOpen(); }

/* ------------------------------------------------------------ 1.32.0 처음 3단계 안내(AI와 대화): 스토어 무료 체험 중에는 대화가 막혀 있으므로 띄우지 않음 */
let trialSeen = null, trialAt = 0;
async function storeTrialNow() {
  if (cust && Date.now() - trialAt < 60000 && trialSeen !== null) return trialSeen;
  try { await who(); const r = await Purchases.getCustomerInfo(); cust = r.customerInfo; } catch (e) { }
  trialAt = Date.now(); trialSeen = !!trialEnd(); return trialSeen;
}
const obMaybe0 = window.obMaybe;
if (NATIVE && typeof obMaybe0 === 'function') window.obMaybe = function (...a) {
  if (!AUTH.t) return obMaybe0.apply(this, a);
  storeTrialNow().then(t => { if (!t) obMaybe0.apply(this, a); }, () => obMaybe0.apply(this, a));
};

/* ------------------------------------------------------------ 체험·구독이 끝난 사람: 아래쪽에 구독 안내 줄 */
function endBar() {
  const me = LIB && LIB.me, on = !!(AUTH.t && me && me.ended);
  let bar = document.getElementById('memEnd');
  if (!on) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div'); bar.id = 'memEnd';
    bar.style.cssText = 'position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:900;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:#fff7e0;border:1px solid #f0dc9c;color:#6b5200;font-size:14px;box-shadow:0 4px 18px rgba(0,0,0,.15)';
    bar.innerHTML = '<span style="flex:1"></span><button class="btn">구독하기</button>';
    bar.querySelector('button').onclick = () => { openSet(); setTimeout(() => { const m = document.getElementById('memSet'); if (m) m.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 300); };
    document.body.appendChild(bar);
  }
  bar.querySelector('span').textContent = me.lapsed ? '구독 기간이 끝났습니다' : '무료 체험이 끝났습니다';
  bar.style.display = document.getElementById('sheetSet').classList.contains('open') ? 'none' : 'flex';
}
setInterval(endBar, 1500);

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
/* ------------------------------------------------------------ 2.3.7 마이크 도움 창: 앱 안에서는 브라우저(Chrome·Safari) 대신 말앤말 앱 권한 안내 */
function micHelpApp(nm) {
  nm = esc(nm || APP_NAME);
  const ios = document.querySelector('#micHelp section[data-os="ios"] ol'), and = document.querySelector('#micHelp section[data-os="and"] ol');
  if (ios) ios.innerHTML = '<li><b>설정</b> 앱 → <b>앱</b> → <b>' + nm + '</b> → <b>마이크</b> 켜기<br><small>iOS 17 이하: 설정 → 아래로 내려 <b>' + nm + '</b> → 마이크</small></li>'
    + '<li>말을 받아쓰지 못하면: 같은 화면에서 <b>음성 인식</b>도 켜기</li>'
    + '<li>그래도 안 되면: 설정 → <b>일반</b> → <b>키보드</b> → <b>받아쓰기 활성화</b> 켜기</li>';
  if (and) and.innerHTML = '<li><b>' + nm + '</b> 아이콘을 길게 누름 → <b>ⓘ 앱 정보</b> → <b>권한</b> → <b>마이크</b> → <b>앱 사용 중에만 허용</b></li>'
    + '<li>또는 <b>설정</b> → <b>애플리케이션</b> → <b>' + nm + '</b> → <b>권한</b> → <b>마이크</b></li>'
    + '<li>말을 받아쓰지 못하면: Play 스토어에서 <b>Google</b> 앱을 업데이트하세요.</li>';
}
if (NATIVE) { micHelpApp(); App.getInfo().then(i => i && i.name && micHelpApp(i.name)).catch(() => {}); }   // 휴대폰 홈 화면의 실제 앱 이름 (말앤말 / Mal N Mal)
/** 2.8.7 '내 등급' 줄: 스토어 자동 갱신 구독이면 만료일을 '○○까지'로 쓰지 않음 (갱신일은 설정 › 멤버십 줄이 '다음 갱신'으로 보여 줌) */
window.kdpStoreSub = me => !!(cust && (cust.activeSubscriptions || []).length && tierOf(me));

/* ------------------------------------------------------------ 안드로이드 뒤로 가기 단추: 앱을 바로 끄지 않고 열린 창 → 통역·단어장·일본어 → 이전 화면(2.3.19 navBack) → 처음 화면 순서로 한 단계씩 */
function backStep() {
  const $q = s => document.querySelector(s), W = window;
  const mh = $q('#micHelp.on'); if (mh) { mh.classList.remove('on'); return; }
  // 2.10.38 라운지·친구·공부방·자료함(#vaultHost)이 열려 있으면 그 안에서 한 단계 뒤로 (웹 appBack – 옛 웹이면 없음)
  try { if (typeof W.appBack === 'function' && W.appBack()) return; } catch (e) { }
  // 2.6.1 말풍선 ⌄ 메뉴 (.bdd.open): 뒤로 단추는 메뉴만 닫음 (재생은 그대로)
  if ($q('#lyrIn .bdd.open') && typeof W.bddHide === 'function') { W.bddHide(); return; }
  if ($q('#flPop.on') && typeof W.flPopClose === 'function') { W.flPopClose(); return; }
  // 2.4.15: 처음 화면 '모든 Day 목록'으로 연 목록은 listShut() 이 처음 화면으로 돌려보냄 (화면의 닫기·바깥 누르기와 같게)
  if ($q('#side.open') && !$q('[id^="sheet"].open') && typeof W.listShut === 'function') { W.listShut(); return; }
  if ($q('#side.open, [id^="sheet"].open') && typeof W.closeAll === 'function') { W.closeAll(); return; }
  if ($q('#itp.on') && typeof W.itClose === 'function') { W.itClose(); return; }
  if ($q('#vocWrap.show') && typeof W.closeVoc === 'function') { W.closeVoc(); return; }
  const ja = $q('#jaWrap.show'); if (ja) { ja.classList.remove('show'); return; }
  let home = true; try { home = typeof W.isRootScreen === 'function' ? !!W.isRootScreen() : (W.MODE === undefined ? true : (W.eval('MODE') === 'home' && !W.eval('U2SUB'))); } catch (e) { }   // 2.10.38 isRootScreen: 학습 홈 맨 처음 + 공부방 쪽 화면 닫힘
  if (!home) { if (typeof W.navBack === 'function') W.navBack(); else if (typeof W.goHome === 'function') W.goHome(); return; }
  App.minimizeApp().catch(() => { });
}
/* ------------------------------------------------------------ 2.4.0 어두운 화면: 휴대폰 위·아래 막대 글자색을 앱 화면에 맞춤 (휴대폰은 밝은데 앱만 어두울 때 시계·배터리가 안 보이지 않게) */
function barsSync() { const d = document.documentElement.classList.contains('dark'); SystemBars.setStyle({ style: d ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => { }); }
if (NATIVE) { try { barsSync(); new MutationObserver(barsSync).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); } catch (e) { } }

window.__kdpBack = backStep;   // 시험용
if (NATIVE && Capacitor.getPlatform() === 'android') App.addListener('backButton', () => { try { backStep(); } catch (e) { } }).catch(() => { });

if (NATIVE) init().catch(() => { });     // 가격을 미리 받아 둠

/* ------------------------------------------------------------ 2026-12-25 친구 초대 링크(https://malnmal.com/?vf=코드)로 앱이 열리면 웹과 같게 ?vf= 를 붙여 다시 엶
   (안드로이드: AndroidManifest 의 malnmal.com '/' 링크 받기 – 1.0.9 부터. 웹이 kdp.vf 로 하루 기억하고 공부방 초대를 이어 감) */
function vfOpen(url) {
  const m = /[?&]vf=([A-Za-z0-9-]{10,12})(?:[&#]|$)/.exec(String(url || ''));
  if (!m || !/^https:\/\/(www\.)?malnmal\.com\//.test(url)) return false;
  const kq = /[?&]kf=([A-Za-z0-9_-]{24})(?:[&#]|$)/.exec(String(url)), kf = kq ? kq[1] : '';   // 12-30 방장 공개 열쇠 지문(비밀 아님) – 있을 때만 함께 넘김
  try { localStorage.setItem('kdp.vf', JSON.stringify(kf ? { v: m[1], at: Date.now(), k: kf } : { v: m[1], at: Date.now() })); } catch (e) { }
  const cur = new URLSearchParams(location.search);
  if (cur.get('vf') === m[1] && (cur.get('kf') || '') === kf) return false;
  // 12-28 통화 중이면 화면을 새로 열지 않음(통화가 끊김) → 적어 둔 kdp.vf 로 다음에 열 때 이어 감
  if (liveCall() || (typeof window.inCall === 'function' && (() => { try { return window.inCall(); } catch (e) { return false; } })())) { try { toast('통화가 끝나면 초대를 이어서 열어요'); } catch (e) { } return false; }
  location.replace(location.pathname + '?vf=' + m[1] + (kf ? '&kf=' + kf : ''));
  return true;
}
window.__kdpVfOpen = vfOpen;   // 시험용
if (NATIVE) {
  App.getLaunchUrl().then(r => { if (r && r.url) vfOpen(r.url); }).catch(() => { });
  App.addListener('appUrlOpen', e => { try { vfOpen(e && e.url); } catch (x) { } }).catch(() => { });
}

/* ------------------------------------------------------------ 2026-12-20 앱 실시간 갱신 (native/live.js): 웹판이 바뀌면 바뀐 파일만 받아 다음에 열 때부터 씀 */
let liveBusy = false, liveAt = 0, livePaused = 0, liveReady = false;
/* 1.0.16 마지막 확인 결과를 live/last 에 남김 (벨 점검 화면 · 고장 찾기용 – 판 id·결과·시각만, 개인 정보 없음) */
function liveNote(fs, what) { try { fs.write('live/last', new Date().toISOString().slice(0, 19) + ' ' + String(what).slice(0, 120)).catch(() => { }); } catch (e) { } }
async function liveRun(fs) {
  if (liveBusy || Date.now() - liveAt < 30 * 60e3) return; liveBusy = true; liveAt = Date.now();   // 1.0.16: 3시간 → 30분
  try {
    const base = await (await fetch('live-base.json', { cache: 'no-store' })).json();
    const info = await App.getInfo();
    const r = await liveUpdate({ fs, net: fetchNet, base, build: info.build });
    liveNote(fs, r && (r.done ? 'ok ' + r.done : r.skip ? 'skip ' + r.skip : '?'));
    if (r && r.done && r.done !== 'builtin') { liveReady = true; liveOffer(); }   // 'builtin' = 서버 판이 앱에 든 판과 같음 → 바꿀 것 없음
  } catch (e) { liveAt = Date.now() - 20 * 60e3; liveNote(fs, 'err ' + ((e && e.message) || e)); }   // 실패 → 10분 뒤 다시
  finally { liveBusy = false; }
}
function liveIdle() { const a = [...document.querySelectorAll('audio,video')]; return !a.some(x => !x.paused && !x.ended); }
function liveCall() { try { return !!(window.VaultCall && VaultCall.busy()); } catch (e) { return false; } }
/* 1.0.16 새 판을 다 받으면 위 줄의 [업데이트 ↻] 단추를 보임 (웹판과 같은 단추 · 누르면 다시 열림 → 네이티브가 그 자리에서 새 판으로 바꿈).
   통화 중이면 끝난 뒤에. 듣는 중·입력 중이 아니고 앱을 막 켠 참(20초 안)이면 묻지 않고 바로 다시 엶 */
const liveT0 = Date.now();
function liveUiBusy() {   // 설정·창이 열려 있거나 자료함/공부방이 떠 있으면 바로 다시 열지 않음
  try { if (document.querySelector('.sheet.open,#veil.show')) return true; const v = document.getElementById('vaultHost'); return !!(v && v.getClientRects().length && getComputedStyle(v).display !== 'none'); } catch (e) { return true; }
}
function liveOffer() {
  if (liveCall()) { setTimeout(liveOffer, 15000); return; }
  const typing = (() => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value); })();
  let rl = 0; try { rl = +sessionStorage.getItem('kdp.liveRl') || 0; } catch (e) { }
  if (Date.now() - liveT0 < 20000 && Date.now() - rl > 600000 && liveIdle() && !typing && !liveUiBusy()) {   // 10분 안에 두 번 저절로 다시 열지는 않음 (혹시 바뀌지 않아 되풀이되는 일 막기)
    try { sessionStorage.setItem('kdp.liveRl', String(Date.now())); } catch (e) { } location.reload(); return;
  }
  const u = document.getElementById('upd'); if (u) u.classList.add('show');
  try { toast('새 판을 받았어요 · 위의 [업데이트 ↻] 를 누르면 바로 바뀌어요', 4000); } catch (e) { }
}
/* 1.0.20 벨 점검 화면 '마지막 통화 소리' – 웹 전화(vault-call)가 남긴 마지막 보통 전화 기록(localStorage mnm-call-lg · 비공개 전화는 없음)을
   요약해 diag/call 에 씀(BellCheck.java 가 읽음). 받은 소리 세기 rx(5초마다)의 가운데 · 가장 큰 값 → 넉넉한데 작게 들리면 이 휴대폰 소리길, 0 가까우면 상대 마이크 */
function callDiag(fs) {
  try {
    const j = JSON.parse(localStorage.getItem('mnm-call-lg') || 'null'); if (!j || !Array.isArray(j.lg)) return;
    const o = j.lg.map(x => x && x[1]).filter(x => x && typeof x === 'object'), rx = o.map(x => +x.rx).filter(n => isFinite(n) && n >= 0).sort((a, b) => a - b);
    const last = k => { for (let i = o.length - 1; i >= 0; i--) if (o[i][k] != null && o[i][k] !== '') return o[i][k]; return '-'; };
    const t = `${j.day || '?'} ${j.dir || '?'} · 전화 ${j.v || '?'} · 받은 소리 가운데 ${rx.length ? rx[rx.length >> 1] : '-'} / 최대 ${rx.length ? rx[rx.length - 1] : '-'} · 음량 ${last('vol')} · 소리길 ${last('rt')} · 멈춤 ${o.some(x => x.held) ? '있음' : '없음'}`;
    fs.write('diag/call', t.slice(0, 300)).catch(() => { });
  } catch (e) { }
}
if (NATIVE) {
  const fs = capFs(Filesystem, Directory, Capacitor.getPlatform());
  setTimeout(() => callDiag(fs), 3000); App.addListener('resume', () => callDiag(fs)).catch(() => { });
  // 화면이 제대로 떴으면 '시험 중' 표시를 지움 (새 판이 깨졌으면 여기까지 오지 못해 네이티브가 되돌림)
  // 1.0.16: 4초 기다리지 않고 첫 화면이 준비되는 대로 (짧게 켰다 끄면 멀쩡한 판이 '되돌림'으로 남던 것) – 0.5초마다 15초까지
  let lcN = 0; const lc = setInterval(() => { if (typeof window.openSet === 'function' && document.querySelector('#sheetSet')) { clearInterval(lc); liveConfirm(fs).catch(() => { }); setTimeout(() => liveRun(fs), 1500); } else if (++lcN > 30) clearInterval(lc); }, 500);
  App.addListener('pause', () => { livePaused = Date.now(); }).catch(() => { });
  App.addListener('resume', () => {
    const away = livePaused ? Date.now() - livePaused : 0;
    // 새 판을 받아 두었고 30분 넘게 다른 앱에 있다 돌아왔으면, 듣는 중이 아닐 때 새 판으로 다시 엶
    if (liveReady && away > 5 * 60e3 && liveIdle() && !liveCall()) { location.reload(); return; }   // 1.0.16: 30분 → 5분 · 통화 중 아님
    liveRun(fs);
  }).catch(() => { });
}
