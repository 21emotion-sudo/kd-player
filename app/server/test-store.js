const fs = require('fs');
// --- minimal Apps Script mocks ---
const props = { RC_API_KEY: 'sk_x', RC_HOOK_KEY: 'secret', REVIEW_EMAIL: 'review@x.com', REVIEW_CODE: '246810', TOKEN_SECRET: 'abc' };
const rows = [
  ['이메일','이름','상태','만료일','등록 경로','등록일','최근 접속','메모','추천인','추천 코드','등급','역할','분야','시작일','주인공 이름','분야 수'],
  ['21emotion@gmail.com','관리자','활성','','직접','2026-12-01','','','','','','','','','',''],
  ['comp@x.com','영구님','활성','','직접','2026-12-01','','','','','영구','','','','',''],
  ['wait@x.com','대기님','대기','','앱에서 이용 신청','2026-12-01','','','','','무료','','','','',''],
];
const cell = (r, c) => ({ getValue: () => (rows[r-1]||[])[c-1] ?? '', setValue(v) { while (rows.length < r) rows.push([]); rows[r-1][c-1] = v; return this; }, setFontWeight() { return this; }, setBackground() { return this; } });
const sheet = { getDataRange: () => ({ getValues: () => rows.map(r => r.slice()) }), getRange: cell, appendRow: r => rows.push(r.slice()), deleteRow: r => rows.splice(r-1, 1), getParent: () => ({ getUrl: () => 'url' }) };
global.SpreadsheetApp = { openById: () => ({ getSheets: () => [sheet] }) };
global.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => props[k] = v, deleteProperty: k => { delete props[k]; }, getKeys: () => Object.keys(props) }) };
const cache = {}; global.CacheService = { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => cache[k] = v, remove: k => delete cache[k] }) };
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
global.Utilities = { formatDate: (d, tz, f) => { const s = new Date(d.getTime() + 9*3600e3).toISOString(); return f === 'u' ? String(new Date(d.getTime()+9*3600e3).getUTCDay() || 7) : f.includes('HH') ? s.slice(0,16).replace('T',' ') : s.slice(0,10); },
  computeHmacSha256Signature: (s) => Buffer.from(require('crypto').createHmac('sha256','k').update(s).digest()), base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'),
  base64DecodeWebSafe: s => Buffer.from(s, 'base64url'), newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString() }), getUuid: () => 'u' };
global.ContentService = { createTextOutput: s => ({ s, setMimeType() { return this; } }), MimeType: { JSON: 1 } };
const mails = []; global.MailApp = { sendEmail: o => mails.push(o.subject) }; global.GmailApp = {}; global.Logger = { log: console.log };
global.DriveApp = {}; global.ScriptApp = {}; let RC = {}; global.UrlFetchApp = { fetch: (u, o) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ subscriber: RC[decodeURIComponent(u.split('/').pop())] || {} }) }) }; global.HtmlService = {};
const code = fs.readFileSync(process.argv[2] || 'Code_store.gs', 'utf8') + '\n' + fs.readFileSync(require('path').join(__dirname, 'Store.gs'), 'utf8');
(0, eval)(code);
const hook = (ev, k = 'secret') => JSON.parse(doPost({ parameter: { fn: 'rc', k }, postData: { contents: JSON.stringify({ event: ev }) } }).s);
const exp = Date.parse('2027-01-12T03:00:00Z');
const show = em => { const r = rows.find(x => x[0] === em); return r && [r[2], r[3], r[10], r[16], r[17]].join(' | '); };
console.log('bad key:', hook({ id: 'x', type: 'RENEWAL' }, 'nope'));
console.log('new buyer:', hook({ id: 'e1', type: 'INITIAL_PURCHASE', app_user_id: 'New@X.com', product_id: 'ad_basic_monthly', expiration_at_ms: exp, store: 'APP_STORE' }), show('new@x.com'));
console.log('dup:', hook({ id: 'e1', type: 'INITIAL_PURCHASE', app_user_id: 'new@x.com', product_id: 'ad_basic_monthly', expiration_at_ms: exp, store: 'APP_STORE' }).r);
console.log('upgrade:', hook({ id: 'e2', type: 'PRODUCT_CHANGE', app_user_id: 'new@x.com', product_id: 'ad_basic_monthly:monthly', new_product_id: 'ad_adv_monthly:monthly', expiration_at_ms: exp, store: 'PLAY_STORE' }).r, show('new@x.com'));
console.log('downgrade:', hook({ id: 'e3', type: 'PRODUCT_CHANGE', app_user_id: 'new@x.com', product_id: 'ad_adv_monthly', new_product_id: 'ad_basic_monthly' }).r, show('new@x.com'));
console.log('cancel:', hook({ id: 'e4', type: 'CANCELLATION', app_user_id: 'new@x.com', product_id: 'ad_adv_monthly', expiration_at_ms: exp, store: 'APP_STORE' }).r, show('new@x.com'));
console.log('tip x2:', hook({ id: 'e5', type: 'NON_RENEWING_PURCHASE', app_user_id: 'comp@x.com', product_id: 'ad_tip_big', store: 'APP_STORE' }).r, hook({ id: 'e6', type: 'NON_RENEWING_PURCHASE', app_user_id: 'comp@x.com', product_id: 'ad_tip_coffee' }).r, show('comp@x.com'));
console.log('comp buys sub:', hook({ id: 'e7', type: 'INITIAL_PURCHASE', app_user_id: 'comp@x.com', product_id: 'ad_basic_monthly', expiration_at_ms: exp }).r, show('comp@x.com'));
console.log('pending buys:', hook({ id: 'e8', type: 'INITIAL_PURCHASE', app_user_id: 'wait@x.com', product_id: 'ad_basic_monthly', expiration_at_ms: exp }).r, show('wait@x.com'));
console.log('anon:', hook({ id: 'e9', type: 'INITIAL_PURCHASE', app_user_id: '$RCAnonymousID:abc', product_id: 'ad_basic_monthly' }).r);
// login paths
const tok = r => r && { email: r.email, pending: r.pending };
const err = f => { try { f(); return 'no error'; } catch (e) { return e.message; } };
console.log('enter app new, no name:', err(() => enter_('noname@x.com', { app: 1 })), 'row:', show('noname@x.com'));
console.log('enter app new:', tok(enter_('fresh@x.com', { app: 1, name: '홍길동', via: '김소개' })), show('fresh@x.com'));
console.log('enter web new:', tok(enter_('web@x.com', { name: '웹가입' })), show('web@x.com'));
console.log('review login:', tok(api_({ fn: 'login', type: 'code', email: 'Review@x.com', code: '246810' })), show('review@x.com'));
console.log('review wrong code -> normal path:', (() => { try { api_({ fn: 'login', type: 'code', email: 'review@x.com', code: '111111' }); } catch (e) { return e.message; } })());
const t = sign_('comp@x.com');
console.log('store fn:', JSON.stringify(api_({ fn: 'store', t })));
console.log('me tips:', me_('comp@x.com').tips, 'me paid(new):', me_('new@x.com').paid, me_('new@x.com').plan);
console.log('delAcct:', JSON.stringify(api_({ fn: 'delAcct', t: sign_('fresh@x.com') })), show('fresh@x.com'));
console.log('mails:', mails);

// storeSync from RevenueCat REST
enter_('sync@x.com', { app: 1, name: '싱크' });
RC['sync@x.com'] = { subscriptions: { 'ad_basic_monthly:monthly': { expires_date: '2027-02-01T00:00:00Z' }, ad_adv_monthly: { expires_date: '2026-12-01T00:00:00Z' } }, non_subscriptions: { ad_tip_cake: [{}, {}] } };
console.log('sync:', JSON.stringify(api_({ fn: 'storeSync', t: sign_('sync@x.com'), app: 1 }).tips), show('sync@x.com'));
RC['sync@x.com'].subscriptions['ad_basic_monthly:monthly'].expires_date = '2026-12-05T00:00:00Z';
console.log('sync lapsed:', me_('sync@x.com').paid === false || api_({ fn: 'storeSync', t: sign_('sync@x.com') }) && show('sync@x.com'), me_('sync@x.com').paid);
RC['comp@x.com'] = { subscriptions: {}, non_subscriptions: { ad_tip_coffee: [{}], ad_tip_big: [{}] } };
console.log('sync comp tips (has 4, rc says 4):', api_({ fn: 'storeSync', t: sign_('comp@x.com') }).tips);
console.log('transfer:', hook({ id: 't1', type: 'TRANSFER', transferred_from: ['comp@x.com'], transferred_to: ['sync@x.com'] }).r);
storeAppMode_(); console.log('app lock text:', PAY_HOW, '/', EXTRA_DISC_PRICE);
// v5.1+: trial over → store calls still work, notice uses the app wording
if (typeof TRIAL_DAYS !== 'undefined') {
  rows.push(['old@x.com', '', '활성', '', '앱', '2026-11-01', '', '', '', '', '무료', '', '', '2026-11-01']); CacheService.getScriptCache().remove('roster');
  const to = sign_('old@x.com');
  const r = api_({ fn: 'store', t: to, app: 1 });
  console.log('trial ended:', r.me.ended, '| lite:', r.me.lite, '| store ok:', r.tips === 0, '| endText:', r.me.endText, '| liteText:', r.me.liteText);
  try { api_({ fn: 'chunk', t: to, id: 'x', app: 1 }); } catch (e) { console.log('chunk refused:', e.message.slice(0, 60)); }
}
// review account: trial restarts on every review login (v5.1+)
if (typeof TRIAL_DAYS !== 'undefined') {
  const rr = rows.find(x => x[0] === 'review@x.com'); rr[13] = '2026-11-01'; CacheService.getScriptCache().remove('roster');
  console.log('review before:', me_('review@x.com').ended);
  api_({ fn: 'login', type: 'code', email: 'review@x.com', code: '246810', app: 1 });
  console.log('review after login:', me_('review@x.com').ended, me_('review@x.com').trial && me_('review@x.com').trial.on, '| plan:', me_('review@x.com').plan);
}
// review account flag (v5.2 forces 영구 — app must still show subscription buttons)
console.log('store review flag:', store_('review@x.com').review, '| normal:', store_('comp@x.com').review);
// app-mode login refusal wording (no '관리자에게' in the app)
{ const rr = rows.find(x => x[0] === 'comp@x.com'); const old = rr[2]; rr[2] = '정지'; CacheService.getScriptCache().remove('roster');
  STORE_APP_ = false; console.log('web refusal:', whyNot_('comp@x.com', 'denied'));
  storeAppMode_(); console.log('app refusal:', whyNot_('comp@x.com', 'denied'), '|', whyNot_('a@x.com', 'expired'));
  console.log('app lock has admin?', /관리자에게/.test(me_('review@x.com').endText || '') , PAY_HOW);
  rr[2] = old; STORE_APP_ = false; }
// v5.3 PRE_LAUNCH note must not show in the app
{ const rr = rows.find(x => x[0] === 'a@x.com') || rows[rows.length-1]; CacheService.getScriptCache().remove('roster');
  storeAppMode_(); const t = (me_(rr[0]).endText || ''); console.log('app endText pre-launch?', /출시 전/.test(t), t.slice(-40)); }
// v5.5: review account track (should be pmc_arch by default)
try { const m = me_('review@x.com'); console.log('review track:', m.track || m.trackKey || JSON.stringify(m).match(/"track[^,]*/)); } catch (e) { console.log('review track err', e.message); }

// review code guessing is limited (address is public as the contact mail)
{
  delete cache.rvfail;
  for (let i = 0; i < 10; i++) { try { api_({ fn: 'login', type: 'code', email: 'review@x.com', code: String(100000 + i) }); } catch (e) {} }
  let blocked; try { blocked = api_({ fn: 'login', type: 'code', email: 'review@x.com', code: '246810' }); } catch (e) { blocked = e.message; }
  console.log('review after 10 wrong:', typeof blocked === 'string' ? 'refused: ' + blocked : 'LOGGED IN (bad)', '| fails', cache.rvfail);
  delete cache.rvfail;
  console.log('review after reset:', !!api_({ fn: 'login', type: 'code', email: 'review@x.com', code: '246810' }).t);
}

// v5.5.7: a tester-group row with no name asks the real name on the first app login too
if (typeof GROUP_ROUTE !== 'undefined') {
  rows.push(['grp@x.com', '', '활성', '', GROUP_ROUTE + ' 2026-12-13', '2026-12-13', '', '', '', '', '영구', '', '', '2026-12-13']); CacheService.getScriptCache().remove('roster');
  let a; try { a = enter_('grp@x.com', { app: 1 }); a = 'no error (bad)'; } catch (e) { a = e.message; }
  const b = enter_('grp@x.com', { app: 1, name: '그룹테스터', via: '오너' });
  console.log('group row app login no name:', a, '| with name:', !!b, rows.find(x => x[0] === 'grp@x.com')[1]);
}

// store free trial (1 month) is written as a paid tier with the trial end as 만료일
{
  const exp2 = Date.parse('2027-01-13T00:00:00Z');
  console.log('trial buy:', hook({ id: 't1', type: 'INITIAL_PURCHASE', period_type: 'TRIAL', app_user_id: 'trial@x.com', product_id: 'ad_basic_monthly', expiration_at_ms: exp2, store: 'PLAY_STORE' }).r, show('trial@x.com'));
  const nm = () => api_({ fn: 'store', t: sign_('trial@x.com'), app: 1 }).me;
  console.log('trial named (v5.7.0+ must be false):', nm().named, '| trial end kept:', props['RCT_trial@x.com'], '| storeTrial_:', storeTrial_('trial@x.com'));
  if (typeof setHero_ === 'function' && nm().named !== undefined) { let h; try { h = api_({ fn: 'hero', t: sign_('trial@x.com'), app: 1, first: 'Minjun', last: 'Kim', g: 'M' }); h = 'no error (bad)'; } catch (e) { h = e.message; } console.log('trial hero:', h); }
  if (typeof talk_ === 'function') { const tk = sign_('trial@x.com'); const r = {}; for (const fn of ['talk', 'say', 'conv']) { try { api_({ fn, t: tk, app: 1, a: 'list' }); r[fn] = 'no error (bad)'; } catch (e) { r[fn] = e.message.slice(0, 22); } } console.log('trial talk/say/conv:', JSON.stringify(r)); }
  console.log('trial converts:', hook({ id: 't2', type: 'RENEWAL', period_type: 'NORMAL', is_trial_conversion: true, app_user_id: 'trial@x.com', product_id: 'ad_basic_monthly', expiration_at_ms: Date.parse('2027-02-13T00:00:00Z'), store: 'PLAY_STORE' }).r, show('trial@x.com'));
  console.log('after conversion named:', nm().named, '| trial mark:', props['RCT_trial@x.com'] ?? 'gone');
  const tt = sign_('trial@x.com'), m = api_({ fn: 'store', t: tt, app: 1 }).me;
  console.log('trial member: paid', m.paid, 'lite', m.lite);
  RC['sync2@x.com'] = { subscriptions: { 'ad_basic_monthly:monthly': { expires_date: '2027-01-20T00:00:00Z', period_type: 'trial' } }, non_subscriptions: {} };
  rcSync_('sync2@x.com'); const t1 = props['RCT_sync2@x.com'];
  RC['sync2@x.com'].subscriptions['ad_basic_monthly:monthly'] = { expires_date: '2027-02-20T00:00:00Z', period_type: 'normal' };
  rcSync_('sync2@x.com');
  console.log('yearly buy:', hook({ id: 'y1', type: 'INITIAL_PURCHASE', period_type: 'NORMAL', app_user_id: 'year@x.com', product_id: 'ad_adv_yearly', expiration_at_ms: Date.parse('2027-12-15T00:00:00Z'), store: 'APP_STORE' }).r, show('year@x.com'));
  console.log('yearly basic (play id with base plan):', hook({ id: 'y2', type: 'INITIAL_PURCHASE', period_type: 'NORMAL', app_user_id: 'year2@x.com', product_id: 'ad_basic_yearly:yearly', expiration_at_ms: Date.parse('2027-12-15T00:00:00Z'), store: 'PLAY_STORE' }).r, show('year2@x.com'));
  console.log('series yearly:', hook({ id: 'y3', type: 'INITIAL_PURCHASE', period_type: 'NORMAL', app_user_id: 'series@x.com', product_id: 'ad_custom_yearly:yearly', expiration_at_ms: Date.parse('2027-12-15T00:00:00Z'), store: 'PLAY_STORE' }).r, show('series@x.com'));
  console.log('sync trial mark:', t1, '-> after normal:', props['RCT_sync2@x.com'] ?? 'gone');
}

// 보상형 광고 (무료 회원만, 앱에서만, 하루 3번): AI +1 · 지난 Day 하나 24시간
if (typeof liteLib_ === 'function') {
  const to = sign_('old@x.com'), ad = a => { try { return api_(Object.assign({ fn: 'adReward', t: to, app: 1 }, a)); } catch (e) { return e.message; } };
  cache['lite:old@x.com'] = '10';
  const ai0 = api_({ fn: 'ai', t: to, app: 1 }).left;
  const r1 = ad({ kind: 'ai' });
  console.log('ad ai:', ai0, '->', r1.ai && r1.ai.left, '| ads left', r1.ads && r1.ads.left);
  console.log('ad day bad (10 = today):', ad({ kind: 'day', day: 10 }).slice(0, 20));
  const r2 = ad({ kind: 'day', day: 5 });
  console.log('ad day 5:', r2.ads && r2.ads.day, '| storeAdDay_', storeAdDay_('old@x.com'), '| store fn ads:', JSON.stringify(api_({ fn: 'store', t: to, app: 1 }).ads && api_({ fn: 'store', t: to, app: 1 }).ads.left));
  const me = { lite: true, email: 'old@x.com', maxDay: 10 };
  const lib = { folders: [{ key: 'mid', files: [3, 5, 10].map(d => ({ name: 'TAD_Day ' + String(d).padStart(2, '0') + '_x.mp3' })) }], ko: [], koa: [], imgs: [] };
  liteLib_(lib, me);
  console.log('lib with ad day:', lib.folders[0].files.map(f => f.name.slice(4, 10)).join(','), '| me.adDay', me.adDay);
  cache['nm:f5'] = 'TAD_Day 05_x.mp3'; cache['nm:f3'] = 'TAD_Day 03_x.mp3';
  console.log('dayOk day5:', err(() => dayOk_('f5', 0, false, false, 'old@x.com', me)), '| day3:', err(() => dayOk_('f3', 0, false, false, 'old@x.com', me)).slice(0, 12));
  console.log('3rd ad:', !!ad({ kind: 'ai' }).ads, '| 4th:', String(ad({ kind: 'ai' })).slice(0, 18));
  const sv = STORE_APP_; STORE_APP_ = false; console.log('web refused:', err(() => adReward_('old@x.com', me, { kind: 'ai' })).slice(0, 16)); STORE_APP_ = sv;
  console.log('subscriber refused:', (() => { try { return api_({ fn: 'adReward', t: sign_('year@x.com'), app: 1, kind: 'ai' }); } catch (e) { return e.message.slice(0, 20); } })());
  props['ADD_old@x.com'] = JSON.stringify({ d: 5, x: Date.now() - 1 });
  console.log('expired:', storeAdDay_('old@x.com'));
}

// 계정 삭제 때 '내 대화' 폴더·개인 속성도 지움
{
  let trashed = 0; const sv = global.convDir_; global.convDir_ = (e, mk) => e === 'del2@x.com' && !mk ? { setTrashed: () => trashed++ } : null;
  rows.push(['del2@x.com', '', '활성', '', '앱', '2026-12-10', '', '', '', '', '무료', '', '', '2026-12-10']); CacheService.getScriptCache().remove('roster');
  props['RCT_del2@x.com'] = '2027-01-01'; props['ADD_del2@x.com'] = '{}';
  delAcct_('del2@x.com');
  console.log('delAcct conv trashed:', trashed, '| props left:', ['RCT_', 'ADD_'].filter(k => props[k + 'del2@x.com']).length);
  global.convDir_ = sv;
}
