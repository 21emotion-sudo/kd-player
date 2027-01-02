// 2027-01-02 Store.gs 맞춤형 · 소개 빼기 시험 (Code.gs 없이 필요한 것만 흉내): node app/server/test-store-custom.cjs app/server/Store.gs [Code.gs 경로 – 전역 이름 겹침 확인]
const fs=require('fs');
const props={}; const rows=[];
const head=['이메일','이름','상태','만료일','경로','등록일','접속','메모','추천인','코드','등급','역할','분야','시작일','','','커피','스토어'];
function reset(){ for(const k in props) if(k.startsWith('RCC_')) delete props[k]; rows.length=0; rows.push(head.slice());
 rows.push(['cust@x.com','맞춤','활성','2027-06-30','직접','','','','','','맞춤형']);
 rows.push(['norm@x.com','보통','활성','','앱','','','','','','무료']);
 rows.push(['comp@x.com','영구','활성','','직접','','','','','','영구']); mails.length=0; }
const cell=(r,c)=>({getValue:()=>(rows[r-1]||[])[c-1]??'',setValue(v){while(rows.length<r)rows.push([]);rows[r-1][c-1]=v;return this;},setFontWeight(){return this},setBackground(){return this}});
const sheet={getRange:cell,appendRow:r=>rows.push(r.slice())};
const mails=[];
Object.assign(global,{
 SpreadsheetApp:{flush(){}}, PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]??null,setProperty:(k,v)=>props[k]=v,deleteProperty:k=>delete props[k]})},
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})}, LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
 Utilities:{formatDate:(d)=>new Date(d.getTime()+9*3600e3).toISOString().slice(0,10),computeHmacSha256Signature:s=>Buffer.from(s)},
 Logger:{log(){}}, ContentService:{createTextOutput:s=>({s,setMimeType(){return this}}),MimeType:{JSON:1}},
 OWNER:'owner@x.com', today_:()=>'2027-01-02', norm_:e=>String(e||'').trim().toLowerCase(), prop_:k=>props[k]||'', secret_:()=>'s', b64u_:b=>Buffer.from(b).toString('base64url'),
 refCode_:()=>'R', rosterSheet_:()=>sheet, member_:e=>rows.some(r=>r[0]===e)?'':'none', issue_:e=>({tok:e}), whyNot_:()=>'no', mail_:o=>mails.push(o.subject),
 roster_:()=>{const m={};rows.forEach((r,i)=>{if(i&&r[0])m[r[0]]={row:i+1,st:r[2],tips:+r[16]||0,start:r[13],plan:r[10]}});return m;},
 plan_:r=>({'영구':'comp','맘껏':'max','맞춤형':'custom','상급':'adv','기본':'paid','무료':'free'})[r.plan]||'free',
});
let RC={}; global.UrlFetchApp={fetchAll:reqs=>reqs.map(q=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify({subscriber:RC[decodeURIComponent(q.url.split('/').pop())]||{}})}))};
(0,eval)(fs.readFileSync(process.argv[2],'utf8')+'\nstore_=function(){return {}};');
const get=e=>{const r=rows.find(x=>x[0]===e);return r[10]+' | '+r[3]+' | '+(r[17]||'')};
const exp=Date.parse('2027-02-02T03:00:00Z'), far=Date.parse('2028-01-02T03:00:00Z');
let ok=0,bad=0; const t=(n,c)=>{if(c){ok++}else{bad++;console.log('FAIL',n)}};
reset();
t('custom keeps on basic buy', (rcEvent_({id:'1',type:'INITIAL_PURCHASE',app_user_id:'cust@x.com',product_id:'ad_basic_monthly',expiration_at_ms:exp,store:'PLAY_STORE'}), get('cust@x.com').startsWith('맞춤형 | 2027-06-30 | Android 기본 구독 시작 ~2027-02-02 (맞춤형')));
t('custom buys custom yearly → updates', (rcEvent_({id:'2',type:'INITIAL_PURCHASE',app_user_id:'cust@x.com',product_id:'ad_custom_yearly:yearly',expiration_at_ms:far,store:'PLAY_STORE'}), get('cust@x.com').startsWith('맞춤형 | 2028-01-02')));
t('normal buys custom yearly → 맞춤형', (rcEvent_({id:'3',type:'INITIAL_PURCHASE',app_user_id:'norm@x.com',product_id:'ad_custom_yearly',expiration_at_ms:far}), get('norm@x.com').startsWith('맞춤형 | 2028-01-02')));
reset();
t('basic→adv now', rcEvent_({id:'4',type:'PRODUCT_CHANGE',app_user_id:'norm@x.com',product_id:'ad_basic_monthly',new_product_id:'ad_adv_monthly',expiration_at_ms:exp})!=='change later' && get('norm@x.com').startsWith('상급'));
t('adv→custom now', rcEvent_({id:'5',type:'PRODUCT_CHANGE',app_user_id:'norm@x.com',product_id:'ad_adv_yearly',new_product_id:'ad_custom_yearly',expiration_at_ms:far})!=='change later' && get('norm@x.com').startsWith('맞춤형'));
t('custom→adv later', rcEvent_({id:'6',type:'PRODUCT_CHANGE',app_user_id:'norm@x.com',product_id:'ad_custom_yearly',new_product_id:'ad_adv_yearly'})==='change later');
t('adv→basic later', rcEvent_({id:'7',type:'PRODUCT_CHANGE',app_user_id:'norm@x.com',product_id:'ad_adv_monthly',new_product_id:'ad_basic_monthly'})==='change later');
t('comp unchanged', (rcEvent_({id:'8',type:'INITIAL_PURCHASE',app_user_id:'comp@x.com',product_id:'ad_custom_yearly',expiration_at_ms:far}), get('comp@x.com').startsWith('영구 | ')));
// rcSync with key
reset(); props.RC_API_KEY='sk';
const S=(o)=>({subscriptions:o});
RC['norm@x.com']=S({ad_adv_yearly:{expires_date:'2028-06-01T00:00:00Z'},ad_custom_yearly:{expires_date:'2028-01-02T00:00:00Z'}});
rcSync_('norm@x.com'); t('sync picks custom over longer adv', get('norm@x.com').startsWith('맞춤형 | 2028-06-01'));
RC['cust@x.com']=S({ad_adv_monthly:{expires_date:'2027-02-02T00:00:00Z'}});
rcSync_('cust@x.com'); t('sync keeps admin custom', get('cust@x.com').startsWith('맞춤형 | 2027-06-30') && get('cust@x.com').includes('맞춤형: 등급'));
RC['cust@x.com']=S({ad_custom_yearly:{expires_date:'2028-01-02T00:00:00Z'}});
rcSync_('cust@x.com'); t('sync custom store updates admin custom', get('cust@x.com').startsWith('맞춤형 | 2028-01-02'));
RC['norm@x.com']=S({ad_basic_monthly:{expires_date:'2027-03-01T00:00:00Z'},ad_adv_monthly:{expires_date:'2027-02-01T00:00:00Z'}});
rcSync_('norm@x.com'); t('store-set custom can go down: sync adv beats longer basic (as before)', get('norm@x.com').startsWith('상급'));
reset(); for(const k in props) if(k.startsWith('RCC_')) delete props[k]; props.RC_API_KEY='sk';
RC['norm@x.com']=S({ad_basic_monthly:{expires_date:'2027-03-01T00:00:00Z'},ad_adv_monthly:{expires_date:'2027-02-01T00:00:00Z'}}); rcSync_('norm@x.com'); t('sync adv beats longer basic (as before)', get('norm@x.com').startsWith('상급'));
reset(); delete props.RC_API_KEY; rcEvent_({id:'9',type:'INITIAL_PURCHASE',app_user_id:'norm@x.com',product_id:'ad_custom_yearly',expiration_at_ms:far}); rcEvent_({id:'10',type:'RENEWAL',app_user_id:'norm@x.com',product_id:'ad_adv_yearly',expiration_at_ms:far}); t('hook: store custom then adv renewal → 상급', get('norm@x.com').startsWith('상급'));
props.RC_API_KEY='sk';
delete props.RC_API_KEY;
// signup without via
appEnter_('new@x.com',{name:'홍길동',via:'김소개'});
const nr=rows.find(r=>r[0]==='new@x.com');
t('no via memo', nr[7]==='' ); t('mail no 소개', mails.length===1 && !/소개/.test(mails[0]));
// 관리 01-02 A~D · 웹훅(키 없음) · sync(키 있음) 둘 다
const setRow=(e,k,d)=>{const r=rows.find(x=>x[0]===e); r[10]=k; r[3]=d;};
for (const mode of ['hook','sync']) {
  const buy=(e,prod,x,trial)=>{ if(mode==='hook'){ delete props.RC_API_KEY; return rcEvent_({id:mode+prod+e+x+Math.random(),type:'INITIAL_PURCHASE',period_type:trial?'TRIAL':'NORMAL',app_user_id:e,product_id:prod,expiration_at_ms:Date.parse(x+'T03:00:00Z')}); }
    props.RC_API_KEY='sk'; RC[e]={subscriptions:{[prod]:{expires_date:x+'T03:00:00Z',period_type:trial?'trial':'normal'}}}; const o=rcSync_(e); delete props.RC_API_KEY; return o; };
  reset(); setRow('cust@x.com','맞춤형','2026-12-01');   // A: 관리자 맞춤형이 끝난 뒤 기본 구매 → 기본
  buy('cust@x.com','ad_basic_monthly','2027-02-02'); t(mode+' A expired admin custom → 기본', get('cust@x.com').startsWith('기본 | 2027-02-02'));
  reset(); buy('norm@x.com','ad_custom_yearly','2027-01-10');   // B: 스토어 맞춤형 → 관리자가 새 1년 → 다음 확인이 덮지 않음
  setRow('norm@x.com','맞춤형','2028-01-01'); buy('norm@x.com','ad_basic_monthly','2027-02-02');
  t(mode+' B admin renews after store custom → kept', get('norm@x.com').startsWith('맞춤형 | 2028-01-01'));
  reset(); buy('norm@x.com','ad_custom_yearly','2028-01-02'); buy('norm@x.com','ad_adv_yearly','2028-03-01');   // 스토어 것은 그대로 내려감
  t(mode+' B store custom → adv goes down', get('norm@x.com').startsWith('상급'));
  reset(); setRow('cust@x.com','맞춤형 연간','2027-06-30'); buy('cust@x.com','ad_adv_monthly','2027-02-02');   // C
  t(mode+' C "맞춤형 연간" kept', get('cust@x.com').startsWith('맞춤형 연간 | 2027-06-30'));
  reset(); setRow('cust@x.com','custom',''); buy('cust@x.com','ad_basic_monthly','2027-02-02', true);   // D + 만료일 없는 관리자 맞춤형
  t(mode+' D no trial mark for admin custom', get('cust@x.com').startsWith('custom | ') && !props['RCT_cust@x.com']);
}
// 관리 01-02 (2): 등급을 안 적는 알림(결제 문제 · 해지 예약 · 연장)이 만료일만 바꿔도 스토어 맞춤형 표시가 따라감
for (const ty of ['BILLING_ISSUE','CANCELLATION','SUBSCRIPTION_EXTENDED','SUBSCRIPTION_PAUSED']) {
  reset(); delete props.RC_API_KEY;
  rcEvent_({id:ty+'a',type:'INITIAL_PURCHASE',app_user_id:'norm@x.com',product_id:'ad_custom_yearly',expiration_at_ms:Date.parse('2028-01-02T03:00:00Z')});
  rcEvent_({id:ty+'b',type:ty,app_user_id:'norm@x.com',product_id:'ad_custom_yearly',expiration_at_ms:Date.parse('2028-01-18T03:00:00Z')});
  rcEvent_({id:ty+'c',type:'RENEWAL',app_user_id:'norm@x.com',product_id:'ad_adv_yearly',expiration_at_ms:Date.parse('2029-01-02T03:00:00Z')});
  t('hook '+ty+' then adv renewal → 상급', get('norm@x.com').startsWith('상급 | 2029-01-02'));
}
// 관리자 맞춤형은 그 알림에서도 그대로
reset(); delete props.RC_API_KEY; rcEvent_({id:'bx',type:'BILLING_ISSUE',app_user_id:'cust@x.com',product_id:'ad_basic_monthly',expiration_at_ms:exp});
t('hook billing issue keeps admin custom', get('cust@x.com').startsWith('맞춤형 | 2027-06-30'));
// 두 파일의 전역 이름이 겹치지 않음 (Code.gs 경로를 셋째 인자로 주면)
if (process.argv[3]) {
  const names = src => new Set([...src.matchAll(/^(?:function\s+([\w$]+)|var\s+([\w$]+))/gm)].map(m => m[1] || m[2]));
  const a1 = names(fs.readFileSync(process.argv[2],'utf8')), b1 = names(fs.readFileSync(process.argv[3],'utf8'));
  const dup = [...a1].filter(n => b1.has(n)); t('no global name clash with Code.gs: ' + (dup.join(',') || 'none'), !dup.length);
}
console.log('ok',ok,'bad',bad);
