/* 말앤말 자료함 1단계 – 화면과 암호 (lib/vault.js) · 서버는 Vault.gs · 암호 도구는 lib/vault-pq.js
   쓰는 법: Vault.init({ call, ok, email, onLocked, base, badge, invite, refUrl, profile, lang }) 한 번 → Vault.open() · Vault.badge() · Vault.warm() · Vault.setProfile(p)
     call(body) → 서버 fn 'vault' 를 POST 로 부르고 결과를 돌려줌 (index.html 의 gsPost('vault', body))
     ok() → 자료함을 쓸 수 있는 회원인지 · email() → 로그인한 이메일 · onLocked() → 못 쓰는 회원이 눌렀을 때
     base → 'lib/' 앞에 붙일 경로 · badge(n) → 빨간 숫자 바꾸기
     profile() → 내 정보 { face, photo, name, bio, online } · lang() → 지금 배우는 외국어 이름 ('영어') · 둘 다 없어도 됨
   비밀번호·비밀 열쇠·풀린 내용은 이 파일 밖(서버·localStorage·로그)으로 나가지 않음. 하나뿐인 예외 = 받은 사람이 누른 '신고' */
(() => {
'use strict';
const VER = '1.26.7b', ITER = 600000, DBN = 'mnm-vault', TAG = 'malnmal-vault-v1', IDLE = 120000, TEXT_MAX = 5000, PIN = /^\d{6}$/, DAY = 86400000, LOG_N = 80;
const te = new TextEncoder(), td = new TextDecoder(), SC = crypto.subtle;
let H = null, root = null, host = null, K = null, box = null, st = null, items = new Map(), view = { tab: 'ch' }, busy = '', hidAt = 0, lastN = 0, urls = [], rec = null, cut = null, syncing = null, chg = {}, bad = {}, epoch = 0, sending = null, touchAt = 0, pollN = 0, thumbs = new Map(), logKey = '', barMode = '', rdT = 0, lost = [], home = '', VK = null, vids = new Set(), faces = new Map(), profK = '', isReg = 1, lpT = 0, lpF = false, inq = new Map(), gotS = new Set(), doneQ = new Set(), gotL = [], gotT = 0, tailP = Promise.resolve();   /* home: 어느 단추로 열었는지 ch 공부방 · vt 자료함 · VK: 자료함 열쇠 (비밀번호를 넣었을 때만) · vids: 잠긴 자료함에만 있는 자료 번호 */
const TABS = ['lg', 'fr', 'ch', 'vt', 'me'], first1 = () => ({ tab: home || 'ch' }), title1 = () => ({ lg: '라운지', vt: '자료함', fr: '친구' }[home] || '대화방');

/* ---------- 작은 도구 ---------- */
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const hex = u => [...u].map(b => b.toString(16).padStart(2, '0')).join('');
function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
const b64u = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64(s) { s = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
function cat(...a) { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }
const esc = s => String(s == null ? '' : s).replace(/(\p{M}{4})\p{M}+/gu, '$1').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sha = async (u, a) => new Uint8Array(await SC.digest(a || 'SHA-256', u));
const wait = ms => new Promise(r => setTimeout(r, ms)), inT = (p, ms) => { let t; return Promise.race([p, new Promise((f, no) => { t = setTimeout(() => no(new Error('late')), ms); })]).finally(() => clearTimeout(t)); };
const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
const code2 = c => { c = String(c == null ? '' : c).replace(/[^A-Za-z0-9]/g, ''); return c.slice(0, 5) + '-' + c.slice(5); };   /* 1.22.8 코드에 없는 글자는 뺌 */
function when(t) { const d = new Date(t), n = new Date(), hm = (d.getHours() < 12 ? '오전 ' : '오후 ') + (d.getHours() % 12 || 12) + ':' + d.getMinutes().toString().padStart(2, '0'); return d.toDateString() === n.toDateString() ? '오늘 ' + hm : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm; }
function loadJs(f, has) { return has() ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = H.base + 'lib/' + f; s.onload = () => ok(); s.onerror = () => { s.remove(); no(new Error('자료함 도구를 불러오지 못했어요 (인터넷 연결 확인)')); }; document.head.appendChild(s); }); }
const loadPq = () => loadJs('vault-pq.js', () => !!window.VaultPQ);

/* ---------- 기기 안 저장 (IndexedDB) ---------- */
let dbp = null;
function db() {
  return dbp || (dbp = new Promise((ok, no) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('a', { keyPath: 'k' }); d.createObjectStore('i', { keyPath: 'k' }).createIndex('a', 'a'); d.createObjectStore('b', { keyPath: 'k' }).createIndex('a', 'a'); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
    r.onerror = () => { dbp = null; no(new Error('이 브라우저에서는 자료함을 저장할 수 없어요 (비공개 창이면 일반 창에서 열어 주세요)')); };
  }));
}
async function tx(stores, mode, fn, hard) {
  if (fol && mode === 'readwrite' && stores.includes('a')) throw new Error('이 창에서는 할 수 없어요 · 대화방 목록이 있는 창에서 해 주세요');
  const d = await db();
  const f = own && mode === 'readwrite';
  return new Promise((ok, no) => { const t = d.transaction(f && !stores.includes('a') ? [...stores, 'a'] : stores, mode, hard ? { durability: 'strict' } : undefined); let out, no1 = 0; const go1 = () => { const q = fn(t); if (q) q.onsuccess = () => { out = q.result; }; };
    if (f) { const w = t.objectStore('a').get('~w'); w.onsuccess = () => { if (w.result && w.result.id !== WIN) { no1 = 1; t.abort(); } else go1(); }; } else go1();
    let er0 = null; t.oncomplete = () => ok(out); t.onerror = t.onabort = ev => { er0 = er0 || (ev && ev.target && ev.target.error) || t.error; if (no1) { setTimeout(pause, 0); no(new Error('다른 창에서 대화방을 쓰고 있어요')); return; } const e9 = new Error('휴대폰에 저장하지 못했어요 · 저장 공간을 확인해 주세요'), qt = x => !!x && /Quota/i.test(x.name + ' ' + x.message); if (qt(er0) || qt(t.error)) e9.quota = 1; no(e9); }; });
}
/* 1.17.0 같은 브라우저에서 창을 여러 개 열면 창마다 방 열쇠 묶음을 따로 기억하다가 서로 덮어써, 다시 열 때 글을 풀지 못했음.
   그래서 대화방은 한 창에서만 엶. 저장할 때마다 '~w' 에 적힌 주인이 나인지 같은 묶음(transaction) 안에서 확인하므로 밀려난 창은 아무것도 못 씀 */
const WIN = hex(rnd(8));
/* 1.24.1 앱을 켠 한 번: 화면만 다시 읽으면 그대로이고, 앱을 껐다 켜면 바뀜 */
const RUN = (() => { const n = hex(rnd(6)); try { const o = sessionStorage.getItem('mnm-rn'); if (o) return o; sessionStorage.setItem('mnm-rn', n); } catch (e) { } return n; })();
let own = 0, pz = 0, ansW = null, relW = null;
const bcW = (() => { try { const b = new BroadcastChannel('mnm-w'); b.onmessage = e => heardW(e.data || {}).catch(() => { }); return b; } catch (e) { return null; } })(), sayW = t => { try { if (bcW) bcW.postMessage({ t, w: WIN }); } catch (e) { } };
const busyW = () => !!(rpcR || sending || cut || rec || view.run || outQ.some(x => !x.bad));
async function heardW(m) {
  if (m.w === WIN) return; if (/^(hi|yo|no|q|r|it|st|tc|sv|ty|tyi)$/.test(m.t)) { await folMsg(m); return; } if (fol && (m.t === 'own' || m.t === 'free')) { folLost(); return; } if (m.t === 'bye' || m.t === 'busy') { if (ansW) ansW(m.t); return; }
  if (m.t === 'free') { for (const t of [0, 700, 2000]) setTimeout(() => { if (pz && !document.hidden) backW(); }, t); return; } if (!own || !K) return;
  if (m.t === 'own') { pause(); return; } if (m.t !== 'take') return; if (busyW()) { sayW('busy'); return; } dftEnd(view); await boxQ.catch(() => { }); pause(); sayW('bye');
}
/* 다른 창이 쓰고 있는지: 창이 닫히면 저절로 풀리는 표시(Web Locks)로 봄 */
async function usedW() { try { if (navigator.locks) { const L = await navigator.locks.query(); return L.held.some(x => x.name === 'mnm-w:1') && !relW; } } catch (e) { } const r = await tx(['a'], 'readonly', t => t.objectStore('a').get('~w')); return !!r && r.id !== WIN; }
/* 1.25.1 이 창 말고 대화방을 연 창이 있는지 */
async function othW() {
  try {
    if (!navigator.locks) return false; const n = 'mnm-w:1', m = 'mnm-me:' + WIN; let me = ''; await inT(navigator.locks.request(m, async () => { const x = (await navigator.locks.query()).held.find(x => x.name === m); me = (x && x.clientId) || ''; }), 2000).catch(() => { });
    for (let i = 0; ; i++) { const L = await navigator.locks.query(), A = [...L.held, ...L.pending].filter(x => x.name === n), y = me ? A.some(x => x.clientId !== me) : A.length > (relW ? 1 : 0); if (!y || me || i > 4) return y; await wait(100); }   /* 창 번호를 모르는 브라우저에서는 놓을 때까지 잠깐 다시 봄 */
  } catch (e) { } return false;
}
const markW = () => { if (relW || !navigator.locks) return; relW = () => { }; navigator.locks.request('mnm-w:1', { mode: 'shared' }, () => new Promise(f => { relW = f; })).catch(() => { relW = null; }); }, freeW = () => { if (relW) { relW(); relW = null; } };
async function claim(force) {
  if (!force && !(own && relW) && await usedW()) for (let i = 0; ; i++) {
    const r = await new Promise(f => { const t = setTimeout(() => f(''), 500); ansW = x => { clearTimeout(t); f(x); }; sayW('take'); }); ansW = null; if (r !== 'busy') break;
    if (!i && host && host.isConnected && !K) body('<p class="m" role="status">다른 창에서 보내는 중이에요 · 끝나면 열려요…</p>'); if (i > 24) return false; await wait(600);
  }
  const d = await db(); await new Promise((ok, no) => { const t = d.transaction(['a'], 'readwrite'); t.objectStore('a').put({ k: '~w', id: WIN, at: Date.now() }); t.oncomplete = ok; t.onerror = t.onabort = () => no(new Error('휴대폰에 저장하지 못했어요 · 저장 공간을 확인해 주세요')); });
  own = 1; pz = 0; markW(); sayW('own'); return true;
}
function pauseP(m) { if (vrK && !m) { body('<p class="m" role="status">창을 다시 잇는 중…</p>'); setTimeout(() => { if (pz && !K && host && host.isConnected) start(); }, 900); } pz = m ? 2 : 1; q('nav').hidden = q('footer').hidden = true; head(title1()); body(`<div class="c" role="status"><b>${m || '다른 창에서 대화방을 쓰고 있어요'}</b><p>글이 서로 어긋나거나 사라지지 않게 대화방은 한 창에서만 열려요. 그 창을 닫으면 여기서 이어져요.</p><button class="a" data-act="hereW">여기서 쓰기</button></div>`); }
function pause() { fols = 0; if (own && !pz) vtKeep(); if (pz || !own) return; const h = host && host.isConnected; freeW(); if (!K && !h) return; keepL(); rGate = null; hush(); lock(); if (!h) return; dlgX(); pauseP(); }
async function backW() { if (!pz || (vrK && fol) || !host || !host.isConnected || K || await usedW()) return; pz = 0; start(); }
addEventListener('pagehide', () => { if (own) { freeW(); sayW('free'); } });
document.addEventListener('visibilitychange', async () => { if (document.hidden) return; if (pz) { backW(); return; } if (!own || !K) return; try { const r = await tx(['a'], 'readonly', t => t.objectStore('a').get('~w')); if (r && r.id !== WIN) pause(); else markW(); } catch (e) { } });
/* 1.17.1 PC 에서 대화방을 여러 창으로: ?vr=<방 번호> 로 열린 창은 저장소의 주인이 되지 않고, 주인 창에 붙어서 그 방만 보여 줌.
   서버 연결 · 목록 · 방 열쇠 묶음 · 설정은 주인 창만 저장함. 붙은 창은 글 한 줄씩만 직접 저장하고(방 열쇠는 매번 주인에게 물음) 나머지는 주인에게 맡김.
   모두 같은 브라우저 안(BroadcastChannel)에서만 오가고 서버로는 안 감. 주인 창이 닫히면 남은 창 하나가 주인이 됨. 보안 대화방과 지문으로 잠근 대화방은 한 창에서만 */
const vrK = (() => { const m = /[?&]vr=([0-9A-Za-z]{6,40})(?:&|$)/.exec(location.search); return m ? m[1] : ''; })();
let fol = '', fols = 0, rpcN = 0, rpcR = 0, rpcW = new Map(), folT = 0, folS = '', folB = '', bxB = null, hiW = null, folA = 0, vtx = '';
/* 창이 이어받는 동안 쓰다 만 글: 화면이 여러 번 새로 그려져도 남게 따로 둠 */
const vtKeep = () => { if (!vrK || view.pg !== 'room') return; const t = view.edm ? view.tx0 || '' : (q('#txt') || {}).value || view.text || ''; if (t) vtx = t; }, vtTake = () => { const t = vtx; vtx = ''; return t; };
const toW = o => { try { if (bcW) bcW.postMessage(Object.assign({ w: WIN }, o)); } catch (e) { } }, plain = x => !!x && typeof x === 'object' && !Array.isArray(x), cl = x => JSON.parse(JSON.stringify(x));
/* 다른 곳에서 잡고 있는 것(w = box.rooms[k])이 끊기지 않게 제자리에서 바꿈 */
function putIn(d, s0) { for (const k of Object.keys(d)) if (!(k in s0)) delete d[k]; for (const k of Object.keys(s0)) if (plain(d[k]) && plain(s0[k])) putIn(d[k], s0[k]); else d[k] = s0[k]; }
function diffB(a, b, p, out) { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[k], y = b[k]; if (!(k in b)) out.push([[...p, k]]); else if (plain(x) && plain(y)) diffB(x, y, [...p, k], out); else if (JSON.stringify(x) !== JSON.stringify(y)) out.push([[...p, k], y]); } return out; }
function patB(P) { for (const [p, v] of P) { if (p.some(x => x === '__proto__' || x === 'constructor')) continue; let o = box; for (const k of p.slice(0, -1)) { if (!plain(o[k])) { if (v === undefined) { o = null; break; } o[k] = {}; } o = o[k]; } if (!o) continue; const k = p[p.length - 1]; if (v === undefined) delete o[k]; else o[k] = v; } }
const rpc = (f, a) => new Promise((ok, no) => { if (!fol) { no(L_NET()); return; } const i = ++rpcN, t = f === 'call' ? 0 : setTimeout(() => { if (rpcW.delete(i)) no(L_NET()); }, 40000); rpcW.set(i, { ok: v => { clearTimeout(t); ok(v); }, no: e => { clearTimeout(t); no(e); } }); toW({ t: 'q', to: fol, i, f, a }); });
const snap = () => ({ st, box, bad, chg, bg: bigS() });
/* 주인: 바뀐 것만 붙은 창들에 알림 */
function folPush() { if (!fols || !K || folT) return; folT = setTimeout(() => { folT = 0; if (!K || !st || !box) return; const bg = bigS(), a = JSON.stringify([st, bad, chg, bg]), b = JSON.stringify(box); if (a === folS && b === folB) return; const o = { t: 'st' }; if (a !== folS) Object.assign(o, { st, bad, chg, bg }); if (b !== folB) o.box = box; folS = a; folB = b; toW(o); }, 60); }
function itemW(id, o) { if (fols || fol) toW({ t: 'it', id, o: o || null, h: K.acc }); }
function gotSt(m) {
  if (m.box) { putIn(box, cl(m.box)); bxB = cl(m.box); } if (m.st) { st = m.st; bad = m.bad || {}; chg = m.chg || {}; bgF = m.bg || []; } const g = isG(vrK) ? groupOf(vrK) : friendOf(vrK); if (!g || st.closed || st.other) { vrEnd(); return; }
  document.title = roomName(vrK); if (view.pg === 'room') { roomHead(); paintLog(); if (!typing()) paintBar(); } else if (view.pg === 'mem') memUp(); else if (view.pg === 'friend') frUp();
}
async function folMsg(m) {
  if (m.t === 'hi') {   /* 붙겠다는 창 */
    if (!own || !relW || !K || !st || !st.rooms) return; const k = m.k, no = m.v !== VER ? 'ver' : m.h !== K.acc ? 'acc' : K.rl ? 'rl' : srOf(k) ? 'sec' : st.cached || !(isG(k) ? groupOf(k) : friendOf(k)) ? 'wait' : ''; if (no) { toW({ t: 'no', to: m.w, y: no }); return; }
    const rk = new Map(), x = K.rk.get(k); if (x && x.key && !x.s) rk.set(k, { id: x.id, key: x.key, use: 0, s: 0 }); fols++;
    toW({ t: 'yo', to: m.w, d: Object.assign(snap(), { K: { acc: K.acc, rk, miss: 0, xs: K.xs, ks: K.ks, pk: K.pk, vpk: K.vpk, lid: K.lid, lp: K.lp }, I: inRoom(k).concat([...items.values()].filter(o => keyOf(o) === k && o.h)), faces, dv: dvR, hold: [...hold].filter(([, h]) => (h.r || h.f) === k) }) }); return;
  }
  if (m.t === 'sv') { if (own && m.to === WIN) { if (m.v) folV.set(m.w, Date.now()); else folV.delete(m.w); seeing(); } return; }   /* 딸린 창을 보고 있는지 */
  if (m.t === 'ty') { if (own && m.to === WIN && K && m.h === K.acc && tyOn()) tySnd(m.k, m.v); return; }   /* 딸린 창에서 쓰는 중 */
  if (m.t === 'yo' || m.t === 'no') { if (m.to === WIN && hiW) hiW(m); return; }
  if (m.t === 'q') {
    if (m.to !== WIN || !own) return; let v = null, e = ''; rpcR++;
    try {
      if (!K) throw L_NET();
      if (m.f === 'call') v = await H.call(m.a); else if (m.f === 'sync') { await sync(m.a || undefined); soft(); if (view.pg === 'room') paintLog(); badgeSt(); v = cl(snap()); }
      else if (m.f === 'rk') { if (srOf(m.a)) throw new Error('보안 대화방은 한 창에서만 쓸 수 있어요'); const R = await roomKey(m.a); R.use++; setTimeout(() => { R.use--; }, 8000); v = { id: R.id, key: R.key, s: 0 }; }
      else if (m.f === 'dial' || m.f === 'dialS') { if (!callOk(m.a)) throw new Error('지금은 이 대화방에서 전화를 걸 수 없어요'); { const x = callKx(m.a); if (x) throw new Error(KXD(x)); } await callMod(); if (callOn()) throw new Error('이미 통화 중이에요'); hush(); stopRec(true); dialGo(m.a, m.f === 'dialS').catch(z => toast(errT(z))); }
      else if (m.f === 'box') { patB(m.a); await saveBox(); soft(); }
      else if (m.f === 'big') await bigDo(m.a[0], m.a[1]);
    } catch (x) { e = String((x && x.message) || x); } finally { rpcR--; } toW({ t: 'r', to: m.w, i: m.i, v, e }); folPush(); return;
  }
  if (m.t === 'r') { if (m.to !== WIN) return; const x = rpcW.get(m.i); if (!x) return; rpcW.delete(m.i); if (m.e) x.no(new Error(m.e)); else x.ok(m.v); return; }
  if (!K) return;
  if (m.t === 'tc') { if (fol && m.h === K.acc) toast(`📞 ${m.n} · 대화방 목록이 있는 창에서 받아 주세요`); return; }
  if (m.t === 'tyi') { if (fol && m.w === fol && m.h === K.acc && m.k === vrK) tySet(m.k, m.c, m.v); return; }
  if (m.t === 'st') { if (fol && m.w === fol) gotSt(m); return; }
  if (m.t === 'it') {   /* 다른 창이 글 하나를 저장했거나 지움 */
    if (m.h !== K.acc) return; const o = m.o, k = o && keyOf(o); if (fol && o && k !== vrK) return; if (!o) { items.delete(m.id); thumbs.delete(m.id); tnail.delete(m.id); vids.delete(m.id); } else if (o.v && o.h && K.vpk && !VK) { items.delete(o.id); vids.add(o.id); } else { const z = items.get(o.id); if (z) putIn(z, o); else items.set(o.id, o); }
    logKey = ''; if (view.pg === 'room') paintLog(); else soft(); if (own) { keepN(); V.badge(); }
  }
}
/* 붙은 창 열기. 못 붙으면 까닭 */
async function folGo() {
  const h = await accId(); await loadPq(); let r = null; for (let i = 0; i < 24; i++) {
    r = await new Promise(f => { const t = setTimeout(() => f(null), 900); hiW = x => { clearTimeout(t); f(x); }; toW({ t: 'hi', k: vrK, v: VER, h }); }); hiW = null; if (r && r.t === 'yo') break; if (r && r.y !== 'wait') return r.y; if (!r && (i > 2 || !await usedW())) return ''; if (r) await wait(500);
  }
  if (!r || r.t !== 'yo') return 'wait'; if (!host || !host.isConnected) return 'x'; const d = r.d; epoch++; fol = r.w; own = 0; K = Object.assign({ mk: null, bk: null, kr: { r: {} }, bio: null, bioNo: 1, rl: null }, d.K); box = cl(d.box); bxB = cl(d.box); st = d.st; bad = d.bad; chg = d.chg; bgF = d.bg || []; faces = d.faces; dvR = d.dv; hold = new Map(d.hold); items = new Map(d.I.map(o => [o.id, o])); vids = new Set(); VK = null; faceCss();
  document.title = roomName(vrK); ACT.room(vrK); folWatch(); seeing(); return 'ok';
}
/* 주인 창이 갑자기 꺼진 것도 앎: 주인이 쥔 표시가 풀리기를 기다림 */
function folWatch() { if (folA || !navigator.locks) return; folA = 1; navigator.locks.request('mnm-w:1', () => { }).then(() => { folA = 0; if (fol) folLost(); }, () => { folA = 0; }); }
function folLost() {
  if (!fol) return; vtKeep(); const W = [...rpcW.values()]; fol = ''; rpcW.clear(); W.forEach(x => x.no(L_NET())); hush(); lock(); if (!host || !host.isConnected) return; dlgX(); view = { tab: 'ch' };
  q('footer').hidden = true; body('<p class="m" role="status">창을 다시 잇는 중…</p>'); setTimeout(() => { if (!K && !fol && host.isConnected) start(); }, 500 + Math.random() * 700);
}
function vrEnd() { if (K) lock(); fol = ''; q('nav').hidden = q('footer').hidden = true; q('.p').classList.remove('rm'); head('대화방'); body('<div class="c" role="status"><b>이 창에서는 더 볼 대화가 없어요</b><p>대화방에서 나왔거나 방이 없어졌어요.</p><button class="a" data-act="winX">창 닫기</button></div>'); }
const VRNO = { ver: ['다른 창이 옛 화면이에요', '열려 있는 말앤말 창을 모두 닫았다가 다시 열어 주세요.'], rl: ['바이오인증으로 잠근 대화방이에요', '대화방 잠금을 켜 둔 동안은 한 창에서만 쓸 수 있어요.'], sec: ['보안 대화방이에요', '보안 대화방은 대화방 목록이 있는 창에서만 볼 수 있어요.'], acc: ['다른 계정으로 쓰는 창이 있어요', '그 창을 닫고 다시 열어 주세요.'], wait: ['대화방 창과 잇지 못했어요', '대화방 목록이 있는 창을 확인해 주세요.'] };
/* 여러 창은 마우스를 쓰는 PC 에서만 */
const winOk = k => { try { return !vrK && !!navigator.locks && !!bcW && matchMedia('(hover:hover) and (pointer:fine)').matches && !!K && !K.rl && !srOf(k) && !st.other && !isInv(k) && !!(isG(k) ? groupOf(k) : friendOf(k)); } catch (e) { return false; } };
const wins = new Map(), pcW = () => { try { return !vrK && matchMedia('(hover:hover) and (pointer:fine)').matches && screen.width >= 900; } catch (e) { return false; } }; let winB = 0;
/* 목록의 방을 누른 때: 새 창으로 열었으면 true. 막혔으면 이 창에서 엶 */
function winRow(b) { const k = b.dataset.v; return b.dataset.act === 'room' && !!K && (!view.pg || view.pg === 'arc') && view.tab === 'ch' && !!b.closest('.cs') && pcW() && !box.nw && winOk(k) && winOpen(k, 1); }
function winOpen(k, auto) { const w0 = wins.get(k); try { if (w0 && !w0.closed) { w0.focus(); return true; } } catch (e) { } const u = new URL(location.href); u.hash = ''; for (const x of ['vf', 'kf', 'ref', 'r', 'vo']) u.searchParams.delete(x); u.searchParams.set('vr', k); const w = window.open(u.href, 'mnm' + k, 'popup,width=420,height=760'); if (!w) { if (!auto) toast('새 창이 막혔어요 · 주소 칸 옆의 팝업 막힘 표시를 눌러 허용해 주세요'); else if (!winB) { winB = 1; setTimeout(() => toast('브라우저가 새 창을 막았어요 · 주소창 오른쪽에서 허용하면 다음부터 새 창으로 열려요'), 300); } return false; } wins.set(k, w); try { w.focus(); } catch (e) { } return true; }
const accId = async () => hex(await sha(te.encode('mnm:' + String(H.email() || '').trim().toLowerCase()))).slice(0, 24);
const getA = k => tx(['a'], 'readonly', t => t.objectStore('a').get(k));
const putA = v => tx(['a'], 'readwrite', t => { t.objectStore('a').put(v); });
/* 읽고 고쳐 쓰기를 한 번에 (비밀번호 틀린 횟수와 방 정보가 서로 덮어쓰지 않게) */
function updA(acc, fn) { return tx(['a'], 'readwrite', t => { const o = t.objectStore('a'), q = o.get(acc); q.onsuccess = () => { if (q.result) { fn(q.result); o.put(q.result); } }; }); }
async function wipe(acc) { shClr(); const old = await getA(acc); await tx(['a', 'i', 'b'], 'readwrite', t => { t.objectStore('a').delete(acc); t.objectStore('a').delete(acc + ':n'); t.objectStore('a').delete(acc + ':f'); t.objectStore('a').delete(acc + ':s'); for (const s of ['i', 'b']) { const q = t.objectStore(s).index('a').openKeyCursor(acc); q.onsuccess = () => { const c = q.result; if (c) { t.objectStore(s).delete(c.primaryKey); c.continue(); } }; } }); if (old) await Promise.all([dropChip(old.cid), dropBio(old.bio), dropBio(old.rl)]); }

/* 1.12.0 이 기기의 번호와 표: 서버는 표의 지문만 알고, 부름마다 함께 보내 어느 기기인지 알아봄. lk 1 = 휴대폰에 연결한 기기 */
let dvT = 0, dvR = null, dvQ = Promise.resolve(), srvV = '';
const dvOf = fresh => (dvQ = dvQ.catch(() => { }).then(async () => {
  const k = await accId() + ':d'; if (!fresh && dvR && dvR.k === k) return dvR; const n = { k, id: 'd' + hex(rnd(8)), t: b64u(rnd(32)), lk: 0 }; let out = n; if (fresh === 2) { dvT = 1; return (dvR = n); } if (erOn()) return (dvR = n); if (fresh) dvT = 0;   /* 1.25.0 2: 넘겨받기가 될 때까지 기억에만 둠 */
  await tx(['a'], 'readwrite', t => { const o = t.objectStore('a'), q = o.get(k); q.onsuccess = () => { if (q.result && !fresh) out = q.result; else o.put(n); }; }); return (dvR = out);
}));
const dvSet = async lk => { const d = await dvOf(); if (d.lk === lk) return; d.lk = lk; await putA(d); };
const dvName = () => { let a = 0; try { a = window.Capacitor && window.Capacitor.isNativePlatform(); } catch (e) { } return dvNm0() + (a ? ' (앱)' : ''); }, dvNm0 = () => { const u = navigator.userAgent, m = navigator.maxTouchPoints > 1; return /iPhone|iPod/.test(u) ? '아이폰' : /iPad/.test(u) || (/Macintosh/.test(u) && m) ? '아이패드' : /Android/.test(u) ? (/Mobile/.test(u) ? '안드로이드 휴대폰' : '안드로이드 태블릿') : /Windows/.test(u) ? '윈도우 PC' : /Macintosh/.test(u) ? '맥' : 'PC'; };

/* ---------- 암호 ---------- */
const aes = raw => SC.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(key, data, aad) { const iv = rnd(12); return cat(iv, new Uint8Array(await SC.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, data))); }
async function unseal(key, u, aad) { return new Uint8Array(await SC.decrypt({ name: 'AES-GCM', iv: u.subarray(0, 12), additionalData: te.encode(aad) }, key, u.subarray(12))); }
async function kek(pw, salt, it) { const k = await SC.importKey('raw', te.encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveKey']); return SC.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
/* 받는 사람마다 파일 열쇠(FK) 감싸기: 임시 X25519 + ML-KEM-768 + 보낸 사람 고정 X25519. 두 사람 공개 열쇠·코드·자료 번호를 모두 묶음 */
async function wrapKey(ss, eph, ct, fromX, toPk, from, to, id) {
  const ik = await SC.importKey('raw', ss, 'HKDF', false, ['deriveKey']); ss.fill(0);
  return SC.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: await sha(cat(eph, ct, fromX, toPk)), info: te.encode([TAG, from, to, id].join('|')) }, ik, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function wrapFor(fk, pk, from, to, id) {
  const { kem, x25519 } = window.VaultPQ, tx1 = pk.subarray(0, 32), e = rnd(32), eph = x25519.getPublicKey(e), q = kem.encapsulate(pk.subarray(32));
  const ss = cat(x25519.getSharedSecret(e, tx1), q.sharedSecret, x25519.getSharedSecret(K.xs, tx1)); e.fill(0);
  return b64u(cat(eph, q.cipherText, await seal(await wrapKey(ss, eph, q.cipherText, K.pk.subarray(0, 32), pk, from, to, id), fk, 'fk|' + id)));
}
async function unwrapFrom(w, fromPk, from, to, id) {
  const { kem, x25519 } = window.VaultPQ, u = unb64(w), eph = u.subarray(0, 32), ct = u.subarray(32, 1120), fx = fromPk.subarray(0, 32);
  const ss = cat(x25519.getSharedSecret(K.xs, eph), kem.decapsulate(ct, K.ks), x25519.getSharedSecret(K.xs, fx));
  return unseal(await wrapKey(ss, eph, ct, fx, K.pk, from, to, id), u.subarray(1120), 'fk|' + id);
}
/* 안전 번호: 두 사람의 코드·공개 열쇠 → 5자리 12묶음 (양쪽 화면이 같아야 함) */
async function safety(c, pk) { const a = [st.code + '|' + b64u(K.pk), c + '|' + pk].sort().join('\n'), d = await sha(te.encode(TAG + '\n' + a), 'SHA-512'), o = []; for (let i = 0; i < 12; i++) { let n = 0; for (let j = 0; j < 5; j++) n = (n * 256 + d[i * 5 + j]) % 100000; o.push(String(n).padStart(5, '0')); } return o; }

/* ---------- 만들기 · 열기 · 잠그기 ---------- */
/* 1.5.0 열쇠 둘: 공부방(rk) = 이 기기에만 있고 밖으로 꺼낼 수 없는 열쇠라 비밀번호 없이 열림 · 자료함 = 비밀번호로만 풀리는 열쇠.
   자료함에 담을 때는 공개 열쇠(vpk)로 잠그므로 비밀번호를 묻지 않고, 꺼내 볼 때만 비밀번호가 필요함 */
const devKey = () => SC.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
async function vKey(ss, eph, vpk) { const ik = await SC.importKey('raw', ss, 'HKDF', false, ['deriveKey']); ss.fill(0); return SC.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: await sha(cat(eph, vpk)), info: te.encode(TAG + '|vault') }, ik, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
/* 1.10.0 자료함 열쇠(xs) 하나에서 X25519 와 ML-KEM-768 열쇠를 함께 만듦. 공개 열쇠가 32바이트면 1.9 까지의 옛 모양 */
async function vKem(xs) { const k = await SC.importKey('raw', xs, 'HKDF', false, ['deriveBits']), b = new Uint8Array(await SC.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(TAG + '|vault-kem') }, k, 512)), p = window.VaultPQ.kem.keygen(b); b.fill(0); return p; }
async function vPub(xs) { const p = await vKem(xs); p.secretKey.fill(0); return cat(window.VaultPQ.x25519.getPublicKey(xs), p.publicKey); }
async function sealV(vpk, d, k) {
  const { x25519, kem } = window.VaultPQ, e = rnd(32), eph = x25519.getPublicKey(e), x = x25519.getSharedSecret(e, vpk.subarray(0, 32)); e.fill(0); if (vpk.length === 32) return cat(eph, await seal(await vKey(x, eph, vpk), d, 'vt|' + k));
  const q = kem.encapsulate(vpk.subarray(32)), h = cat(eph, q.cipherText), ss = cat(x, q.sharedSecret); x.fill(0); q.sharedSecret.fill(0); return cat(h, await seal(await vKey(ss, h, vpk), d, 'vt|' + k));
}
async function unsealV(xs, sk, vpk, u, k) {
  const { x25519, kem } = window.VaultPQ, x = x25519.getSharedSecret(xs, u.subarray(0, 32)); if (vpk.length === 32) return unseal(await vKey(x, u.subarray(0, 32), vpk), u.subarray(32), 'vt|' + k);
  const h = u.subarray(0, 1120), q = kem.decapsulate(u.subarray(32, 1120), sk), ss = cat(x, q); x.fill(0); q.fill(0); return unseal(await vKey(ss, h, vpk), u.subarray(1120), 'vt|' + k);
}
async function lockWith(a, pw, xs) { a.salt = rnd(16); a.it = ITER; a.pin = PIN.test(pw) ? 1 : 0; a.mk = await seal(await kek(pw, a.salt, ITER), xs, 'vk|' + a.k); a.fails = 0; a.until = 0; return a; }
async function make(reset) {   /* reset: 같은 계정으로 다시 시작 → 방마다 '예전 대화는 …' 한 줄 */
  await loadPq(); if (chLost) { await dvOf(true); chLost = 0; }   /* 백업으로 되살린 휴대폰일 수 있음: 옛 휴대폰의 연결 번호를 같이 쓰지 않음 */
  const { kem, x25519 } = window.VaultPQ, xs = rnd(32), kp = kem.keygen(), pk = await plant(xs, kp.secretKey, cat(x25519.getPublicKey(xs), kp.publicKey), { pins: {}, folders: [], ...(reset ? { rst: Date.now() } : {}) }), acc = K.acc;
  st = stOk(await H.call({ op: 'reg', pk: b64u(pk), reset: reset ? 1 : 0, name: dvName() })); if (st.rooms) { pre = { p: Promise.resolve(st), at: Date.now(), acc }; const lt = linkTok(); if (lt && !st.closed) peek1(acc, lt); }
}
/* 이 기기에 새 공부방 저장소를 만듦: 새로 만든 열쇠 또는 휴대폰에서 넘겨받은 열쇠로 */
async function plant(xs, ks, pk, bx) {
  const acc = await accId(), mr = rnd(32), mk = await aes(mr);
  await wipe(acc); const nb = await newBk(), kr = { mk: b64(mr), sec: b64(cat(xs, ks)), mk2: '', r: {} }; mr.fill(0);
  const b0 = fixBox(bx), a = { k: acc, v: 3, ...nb.f, kr: await packKr(nb.key, kr, acc), pk: b64u(pk), box: await seal(mk, te.encode(JSON.stringify(b0)), 'box|' + acc) };
  await putA(a);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  K = { acc, mk, bk: nb.key, kr, rk: new Map(), xs, ks, pk, vpk: null }; box = b0; faces = new Map(); items = new Map(); vids = new Set(); VK = null;
  return pk;
}
const recs = acc => tx(['i'], 'readonly', t => t.objectStore('i').index('a').getAll(acc));
/* mute 알림 끈 방 · nk 둘만의 방 이름 · past 없어진 방의 이름과 그림 · dlw 받을 곳 (다시 묻지 않기) */
const NOQ = ['mute', 'nc', 'nl', 'xa'], noN = o => Object.fromEntries(Object.entries(o || {}).filter(e => !isN(e[0])));   /* 1.26.5 나와의 대화(n…)는 알림이 없으므로 이 표에 안 둠: 방 번호가 서버나 내 다른 기기로 나가지 않게 */
const fixBox = b => { for (const x of ['rooms', 'open', 'mute', 'nc', 'nk', 'past', 'dlw', 'bm', 'pn', 'nl', 'xa', 'kw', 'my']) b[x] = b[x] || {}; for (const x of NOQ) for (const k in b[x]) if (isN(k)) delete b[x][k]; delete b.sent; return b; };
/* 1.9.0 열쇠 묶음(kr): 방마다 따로 만든 열쇠 · 목록 열쇠(mk) · 받는 열쇠(sec) · 자료함 반쪽(mk2)을 한데 묶어 바깥 열쇠(bk) 하나로 잠금.
   스토어 앱이면 바깥 열쇠를 휴대폰 보안 칩이 잠그고, 웹이면 꺼낼 수 없는 열쇠로 이 기기에 둠. 방을 지우면 그 방 열쇠를 빼고 묶음을 새 바깥 열쇠로 다시 잠근 뒤 옛 바깥 열쇠를 없앰
   → 지운 글과 옛 묶음의 조각을 되살려도 열 열쇠가 없음 (칩이 없는 웹에서는 옛 열쇠의 흔적까지 없다고 장담하지 못함) */
const chN = () => dkt() ? '이 컴퓨터의 보관함' : '휴대폰 보안 칩';
/* 1.24.1 bk2: 칩으로 옮긴 바깥 열쇠를 꺼낼 수 없는 꼴로 이 기기에도 잠깐 둠 (b2c 어느 칩 열쇠의 짝인지 · b2r 언제 켠 앱에서 만들었는지). 앱을 새로 켜서 칩으로 정말 열린 것을 본 뒤에 지움. 대화방 잠금을 켠 사람은 두지 않음
   force: 이미 칩을 쓰던 기록이면 available() 과 상관없이 칩으로 · skip: 칩이 자꾸 안 되어 이 앱의 저장소에 둠 */
const B2 = ['bk2', 'b2c', 'b2r', 'b2n', 'b2x'];
async function newBk(force, skip) {
  let c = skip ? null : window.KDP_VKEY; try { if (c && !force && !await c.available()) c = null; } catch (e) { c = null; }
  for (let i = 0; c && i < 2; i++) {   /* 1.19.0 잠깐 안 되는 때가 있어 한 번 더. 그래도 안 되면 이 앱의 저장소에 두고, [자료함 보안 설정]에 그대로 보임 */
    const cid = 'mnv' + hex(rnd(16)), raw = rnd(32), t = b64(raw);
    try { await c.make(cid); const cw = await c.wrap(cid, t); if (await c.unwrap(cid, cw) === t) { const key = await aes(raw); raw.fill(0); return { key, f: { cid, cw, bk2: key, b2c: cid, b2r: RUN } }; } } catch (e) { }
    try { await c.drop(cid); } catch (e) { }
  }
  const bk = await devKey(); return { key: bk, f: { bk } };
}
/* 1.10.0 공부방 잠금(고르는 사람만): 바깥 열쇠의 잠긴 값(cw)을 L 로 한 번 더 잠금. L 은 지문·얼굴이 있어야 쓰이는 칩 열쇠로 잠그고(w),
   지문이 안 될 때를 위해 자료함의 서버 반쪽(S)으로도 잠가 둠(f) → 지문 없이 열려면 자료함 비밀번호와 서버가 모두 있어야 함 */
const rlKey = async S => SC.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(TAG + '|rooms') }, await SC.importKey('raw', S, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const rlFall = async (S, L, id) => seal(await rlKey(S), L, 'rl|' + id);
let rlKeep = null, rlT = 0;   /* 닫았다가 2분 안에 다시 열면 또 묻지 않음 */
const keepL = () => { clearTimeout(rlT); if (rlKeep) rlKeep.L.fill(0); rlKeep = null; if (!K || !K.rl) return; rlKeep = { acc: K.acc, L: K.rl.L.slice(), at: Date.now() }; rlT = setTimeout(dropL, IDLE); };
const dropL = () => { clearTimeout(rlT); if (rlKeep) rlKeep.L.fill(0); rlKeep = null; };
async function roomOn(pw) {
  const k = K, c = bioApi(); if (!k || !k.lid || !c) throw new Error('이 기기에서는 바이오인증을 쓸 수 없어요');
  const S = await lkHalf(k.lid, pw), id = 'mnb' + hex(rnd(16)), L = rnd(32); bioBusy++;
  try { await c.make(id); const w = await c.wrap(id, b64(L), { title: '바이오인증으로 대화방 잠그기' }), f = await rlFall(S, L, k.lid); if (K !== k || !await rotate(null, { L, id, w, f, lid: k.lid })) throw new Error('다시 해 주세요'); if (box.shO) { delete box.shO; await saveBox(); } shNow(); }
  catch (e) { await dropBio({ id }); throw e.code ? new Error(bioErrOn(e) || '대화방 잠금을 켜지 않았어요') : e; } finally { bioBusy--; S.fill(0); }
}
async function roomOff() { const b = K && K.rl; if (!b) return; if (!await rotate(null, 0)) throw new Error('대화방 잠금을 끄지 못했어요 · 다시 해 주세요'); shNow(); dropL(); await dropBio(b); }
const noChip = () => Object.assign(new Error('앱을 완전히 닫았다가 다시 열어 주세요 · 지난 대화는 이 휴대폰에 그대로 있어요'), { chip: 'none' }), b2Of = a => !a.rl && a.bk2 && a.cid && a.b2c === a.cid ? a.bk2 : null;
async function openBk(a, L) {
  if (a.rl && !a.bk) { if (!L) throw new Error('대화방이 잠겨 있어요'); a = Object.assign({}, a, { cw: td.decode(await unseal(await aes(L), a.cw, 'cw|' + a.k)) }); }
  const c = window.KDP_VKEY, b2 = b2Of(a); if (a.bk) return a.bk; let raw; if (!c && b2) { a.b2u = 2; return b2; } if (!c && !dkt()) throw noChip();
  for (let i = 0; !raw; i++) try { raw = unb64(await c.unwrap(a.cid, a.cw)); } catch (e) { if (b2) { a.b2u = 1; return b2; } if (e && e.code === 'NO_KEY' && !i) { await wait(700); continue; }   /* 잠깐 못 찾는 때가 있어 한 번 더 */ throw Object.assign(new Error(chN() + '에서 열쇠를 꺼내지 못했어요 · 다시 해 주세요'), { chip: e && e.code === 'NO_KEY' ? 'lost' : 'fail' }); }
  const k = await aes(raw); raw.fill(0); return k;
}
const dropChip = async id => { try { if (id && window.KDP_VKEY) await inT(window.KDP_VKEY.drop(id), 4000); } catch (e) { } };
/* 지우다 멈춰 칩에 남은 옛 열쇠 치우기 */
const chipOn = async () => { try { return !!(window.KDP_VKEY && await window.KDP_VKEY.available()); } catch (e) { return false; } }, NOCHIP = '아직 준비 중이에요 · 앱을 새 판으로 올리면 쓸 수 있어요';
const sweepChip = () => inQ(async () => { const c = window.KDP_VKEY; if (!c) return; const L = (await c.list()).filter(x => /^mnv/.test(x)); if (!L.length) return; const on = new Set((await tx(['a'], 'readonly', t => t.objectStore('a').getAll())).map(x => x.cid)); for (const id of L) if (!on.has(id)) await dropChip(id); }).catch(() => { });
const sweepBio = async () => { const c = bioApi(); if (!c || !c.list) return; const on = new Set((await tx(['a'], 'readonly', t => t.objectStore('a').getAll())).flatMap(x => [x.bio && x.bio.id, x.rl && x.rl.id])); if (K && K.bio) on.add(K.bio.id); if (K && K.rl) on.add(K.rl.id); for (const id of await c.list()) if (/^mnb/.test(id) && !on.has(id) && !bioBusy) await dropBio({ id }); };
let bioBusy = 0;
const inQ = f => (boxQ = boxQ.catch(() => { }).then(f)), packKr = (key, kr, acc) => seal(key, te.encode(JSON.stringify(kr)), 'kr|' + acc);
/* 묶음 고치기 (목록 저장과 한 줄로 차례대로). more(t, y): 같은 저장에 함께 넣을 것 */
const krSet = (mut, more) => { const k = K; return inQ(async () => { const kr = JSON.parse(JSON.stringify(k.kr)); mut(kr); const e = await packKr(k.bk, kr, k.acc); await tx(['a', 'i'], 'readwrite', t => { const a = t.objectStore('a'), q = a.get(k.acc); q.onsuccess = () => { const y = q.result; if (!y) { t.abort(); return; } y.kr = e; if (more) more(t, y); a.put(y); }; }); k.kr = kr; }); };
/* 바깥 열쇠와 목록 열쇠를 새것으로 바꾸고 옛것을 없앰 */
/* rl: 없으면 잠금은 그대로 · 0 이면 끔 · { L, id, w, f, lid } 이면 켬 */
const rotate = (mut, rl) => { const k = K; return inQ(async () => {
  const kr = JSON.parse(JSON.stringify(k.kr)); if (mut) mut(kr); const nr = rl === undefined ? k.rl : rl || null, back = !nr && !!(k.b2 || (!k.chip && k.cx >= 2)), nb = await newBk(k.chip, back), raw = rnd(32), mk = await aes(raw); kr.mk = b64(raw); raw.fill(0);
  if (nr) { if (!nb.f.cid) throw new Error(chN() + '을 쓰지 못했어요 · 다시 해 주세요'); nb.f.cw = await seal(await aes(nr.L), te.encode(nb.f.cw), 'cw|' + k.acc); for (const x of B2) delete nb.f[x]; }
  const e = await packKr(nb.key, kr, k.acc), bx = K === k ? await seal(mk, te.encode(JSON.stringify(box)), 'box|' + k.acc) : null, fc = bx && faces.size ? await seal(mk, te.encode(JSON.stringify([...faces])), 'face|' + k.acc) : null; if (!bx) { await dropChip(nb.f.cid); return 0; }
  let old = ''; await tx(['a'], 'readwrite', t => { const a = t.objectStore('a'), q = a.get(k.acc); q.onsuccess = () => { const y = q.result; if (!y) { t.abort(); return; } old = y.cid; const pv = (y.cid && !y.bk2 && !y.rl) || !nb.f.cid, n = y.b2n, x0 = y.b2x; for (const x of ['bk', 'cid', 'cw', 'rl', ...B2]) delete y[x]; if (pv) for (const x of B2) delete nb.f[x]; else if (n && nb.f.bk2) { y.b2n = n; y.b2x = x0; } if (k.b2 && back) y.cx = (y.cx || 0) + 1; if (nr) y.rl = { id: nr.id, w: nr.w, f: nr.f, lid: nr.lid }; a.put(Object.assign(y, nb.f, { kr: e, box: bx })); a.delete(k.acc + ':s'); if (fc) a.put({ k: k.acc + ':f', e: fc }); else a.delete(k.acc + ':f'); }; }, 1);   /* 기기에 다 적힌 뒤에 옛 열쇠를 버림 */
  k.kr = kr; k.bk = nb.key; k.mk = mk; k.rl = nr; if (k.b2 && back) k.cx++; k.b2 = 0; k.chip = !!nb.f.cid; stK = ''; await dropChip(old); return 1;   /* 1.25.0 정말 바뀌었는지 */
}); };
/* 1.10.3 보안 공부방: 방 열쇠 = 이 기기의 반쪽 + 서버의 반쪽(그 방 사람에게만 줌). 서버 쪽 반은 기억에만 두고 저장하지 않으므로, 인터넷이 없으면 지난 글을 풀 수 없음.
   방이 없어지거나 방에서 빠지면 서버가 반쪽을 더 주지 않음 */
/* 고침 34 나와의 대화: 이 기기에만 저장하는 나만의 방. 방 번호는 'n' + 32글자 (친구 코드 · 'g…' 방 번호와 안 겹침), box.my[번호] = { n 이름, s 보안, at 만든 때 }.
   보통 방의 글은 다른 대화방처럼 방 열쇠로, 보안 방의 글(o.sm)은 자료함 열쇠로 잠금(저장 줄 p: 2). 서버에는 아무것도 안 보내므로 방이 있다는 것도 서버는 모름 */
const isN = k => typeof k === 'string' && k[0] === 'n' && k.length === 33, myR = k => (isN(k) && box && box.my && box.my[k]) || null, isMs = k => !!(myR(k) || {}).s, myL = () => Object.keys((box && box.my) || {}).filter(isN).sort((a, b) => box.my[a].at - box.my[b].at), myNm = k => (myR(k) || {}).n || '나와의 대화';
const srOf = k => isG(k) && !!((groupOf(k) || {}).s || (box && box.rooms[k] && box.rooms[k].sr)), secLk = k => isMs(k) ? !VK || !!K.weak || !!K.opn : srOf(k) && typeof (groupOf(k) || {}).s !== 'string';
const mixKey = async (raw, s, k) => { const m = cat(raw, unb64(s)), ik = await SC.importKey('raw', m, 'HKDF', false, ['deriveKey']); m.fill(0); return SC.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(TAG + '|sec|' + k) }, ik, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); };
let secOff = 0, secAt = 0;
/* 서버 답을 받은 뒤: 잠겨 있던 보안 공부방의 글을 풂 */
async function openSec(s, live) {
  if (navigator.onLine === false) { dropSec(s); secOff = s.rooms.some(g => secLk(g.r)) ? 1 : 0; return; }   /* 끊기기 직전에 받은 답이 늦게 와도 열지 않음 */
  let L = null; const z = K;
  for (const g of s.rooms) {
    const x = z.rk.get(g.r); if (typeof g.s !== 'string' || !g.s || !x || !x.s || x.key) continue;
    const key = await mixKey(unb64(z.kr.r[g.r].key), g.s, g.r), out = []; L = L || await recs(z.acc);
    for (const r of L) if (r.r === x.id && !(r.x && r.x <= Date.now())) try { out.push(JSON.parse(td.decode(await unseal(key, r.e, 'it|' + r.k)))); } catch (e) { }
    if (!live()) return; if (typeof g.s !== 'string') continue; x.key = key; for (const o of out) if (!items.has(o.id)) items.set(o.id, o);
  }
  if (navigator.onLine === false) dropSec(s);
  secOff = s.rooms.some(g => secLk(g.r)) ? 1 : 0;
}
/* 인터넷이 끊기면: 보안 공부방의 열쇠와 글을 기억에서 치움 (저장된 암호문은 그대로) */
function dropSec(s) {
  let hit = 0;
  for (const g of s.rooms) {
    if (typeof g.s !== 'string' || !g.s) continue; g.s = 1; hit = 1; const x = K.rk.get(g.r); if (x && x.s) x.key = null;
    for (const o of [...items.values()]) if (keyOf(o) === g.r && !(o.v && o.h)) { items.delete(o.id); thumbs.delete(o.id); tnail.delete(o.id); }
  }
  return hit;
}
function lockSec() {
  if (!K || !st || !st.rooms || !dropSec(st)) return; secOff = 1; logKey = ''; const k = view.pg === 'room' ? view.k : view.pg === 'item' && !items.has(view.id) && view.bk ? view.bk.k : '';
  if (view.pg === 'item' && k && srOf(k)) go(view.bk); else if (view.pg === 'room') { roomHead(); paintLog(true); } else if (!view.pg && view.tab === 'ch') soft();
}
addEventListener('offline', lockSec); for (const n of ['offline', 'online']) addEventListener(n, () => { if (K && root && st && !view.pg && view.tab === 'fr') soft(); }); addEventListener('online', () => { if (K && host && host.isConnected && st && (st.cached || secOff)) refresh(); });
/* 방 열쇠: 그 방에 처음 저장할 때 만듦 */
function roomKey(k) {
  if (fol) { const z = K; return rpc('rk', k).then(v => { const R = Object.assign(v, { use: 0 }); z.rk.set(k, R); return R; }); }
  const z = K, x = z.rk.get(k), s = srOf(k) ? 1 : 0; if (x && !(x.s && !x.key)) return x; if (x || secLk(k)) throw new Error('보안 대화방은 인터넷에 연결되어야 쓸 수 있어요');
  const p = (async () => { const raw = rnd(32), id = hex(rnd(8)), t = b64(raw), key = s ? await mixKey(raw, groupOf(k).s, k) : await aes(raw); raw.fill(0); await krSet(kr => { kr.r[k] = s ? { id, key: t, s } : { id, key: t }; }); return { id, key, use: 0, s }; })();
  z.rk.set(k, p); p.then(v => { if (z.rk.get(k) === p) z.rk.set(k, v); }, () => { if (z.rk.get(k) === p) z.rk.delete(k); }); return p;
}
/* 글이 하나도 안 남은 방의 열쇠를 없앰. ks: 꼭 없앨 방 */
async function prune(ks) {
  if (!K || fol) return; const on = new Set(), out = [], ids = [], acc = K.acc; for (const o of items.values()) if (!(o.v && o.h && K.vpk)) on.add(keyOf(o));
  for (const [k, x] of [...K.rk]) if (ks && ks.includes(k) ? !on.has(k) : !on.has(k) && x.use === 0 && !(x.s && !x.key)) { K.rk.delete(k); out.push(k); if (x.s) ids.push(x.id); }
  if (out.length) await rotate(kr => { for (const k of out) delete kr.r[k]; });
  if (ids.length) { const L = (await recs(acc)).filter(r => ids.includes(r.r)); if (L.length) await tx(['i', 'b'], 'readwrite', t => { for (const r of L) { t.objectStore('i').delete(r.k); t.objectStore('b').delete(IDBKeyRange.bound(r.k + ':', r.k + ':\uffff')); } }); }   /* 잠긴 채 없어진 보안 공부방의 암호문 */
}
/* 공부방 열기 (비밀번호 없음) */
async function openRooms(a, lk, live) {   /* live: 아직 이 부름의 차례인지. 아니면 아무것도 바꾸지 않고 물러남 */
  await loadPq(); const acc = a.k, m = new Map(), v = new Set(), L = await recs(acc), rk = new Map(), ids = {}; let kr, bk, mk, b, miss = 0;
  if (a.v >= 3) { bk = await openBk(a, lk); let e; try { e = await unseal(bk, a.kr, 'kr|' + acc); } catch (x) { bk = !a.bk && !a.b2u && b2Of(a); if (!bk) throw x; a.b2u = 1; e = await unseal(bk, a.kr, 'kr|' + acc); } kr = JSON.parse(td.decode(e)); mk = await aes(unb64(kr.mk)); for (const k in kr.r) { const s = kr.r[k].s ? 1 : 0, x = { id: kr.r[k].id, key: s ? null : await aes(unb64(kr.r[k].key)), use: 0, s }; rk.set(k, x); ids[x.id] = x.key; } }
  else mk = a.rk;
  b = fixBox(JSON.parse(td.decode(await unseal(mk, a.box, 'box|' + acc))));
  await Promise.all(L.map(async r => { if (r.p) { if (r.p !== 2) v.add(r.k.slice(acc.length + 1)); return; } const key = r.r ? ids[r.r] : a.v >= 3 ? null : mk; if (!key && r.r && !(r.r in ids)) miss++; if (key) try { const o = JSON.parse(td.decode(await unseal(key, r.e, 'it|' + r.k))); m.set(o.id, o); } catch (e) { } }));
  if (a.v < 3) {   /* 1.8 까지 쓰던 것: 방마다 새 열쇠로 다시 잠금. 한꺼번에 바뀌거나 아무것도 안 바뀜 */
    const s = await unseal(mk, a.sec, 'sec|' + acc), nb = await newBk(), raw = rnd(32), out = []; kr = { mk: b64(raw), sec: b64(s), mk2: a.mk2 ? b64(a.mk2) : '', r: {} }; s.fill(0); mk = await aes(raw); bk = nb.key;
    for (const r of L) { const o = r.p ? null : m.get(r.k.slice(acc.length + 1)); if (!o) continue; const k = keyOf(o); let x = rk.get(k); if (!x) { const w = rnd(32); x = { id: hex(rnd(8)), key: await aes(w), use: 0 }; kr.r[k] = { id: x.id, key: b64(w) }; rk.set(k, x); } out.push({ k: r.k, a: acc, x: r.x || 0, p: 0, r: x.id, e: await seal(x.key, te.encode(JSON.stringify(o)), 'it|' + r.k) }); }
    const e = await packKr(bk, kr, acc), bx = await seal(mk, te.encode(JSON.stringify(b)), 'box|' + acc);
    await tx(['a', 'i'], 'readwrite', t => { const A = t.objectStore('a'), q = A.get(acc); q.onsuccess = () => { const y = q.result; if (!y) { t.abort(); return; } for (const x of ['rk', 'sec', 'mk2']) delete y[x]; A.put(Object.assign(y, nb.f, { v: 3, kr: e, box: bx })); A.delete(acc + ':s'); A.delete(acc + ':f'); }; for (const r of out) t.objectStore('i').put(r); });
    a = Object.assign({}, a, nb.f);
  }
  if (live && !live()) throw Object.assign(new Error(''), { stale: 1 }); const s = unb64(kr.sec); K = { acc, mk, bk, kr, rk, miss, xs: s.slice(0, 32), ks: s.slice(32), pk: unb64(a.pk), vpk: a.vpk || null, lid: a.lid || '', lp: a.lp || 0, g: a.g || 0, ls: a.ls || '', vd: a.vd || null, bio: a.bio || null, bioNo: a.bioNo || 0, rl: a.rl && lk ? Object.assign({ L: lk }, a.rl) : null, chip: !!a.cid, b2: a.b2u || 0, cx: a.cx || 0 }; s.fill(0); box = b; items = m; vids = v; VK = null; await Promise.all([readFaces(), readSt()]);
  const k = K; setTimeout(async () => { if (K !== k) return; try { await b2Fin(a); if (K !== k) return; await prune(); if (K === k && a.bk && k.cx < 2 && window.KDP_VKEY && await window.KDP_VKEY.available() && K === k) await rotate(); await sweepChip(); await sweepBio(); } catch (e) { } }, 4000);   /* 끝맺지 못한 지우기 마저 하기 · 웹 열쇠를 칩으로 옮기기 */
  return k;
}
/* 연 뒤 마무리: 새로 켠 앱에서 칩으로 열렸으면 bk2 를 지움 · 앱을 켠 두 번 이어서 칩으로 못 열었으면 이 앱의 저장소로 되돌림 (옮기기는 모두 두 번까지만 해 봄) */
async function b2Fin(a) {
  const k = K; if (!k || fol || !a.bk2) return; if (a.b2u !== 1) { if (!a.b2u && (!b2Of(a) || a.b2r !== RUN)) await updA(k.acc, y => { if (!y.bk2 || y.b2c === a.b2c) for (const x of B2) delete y[x]; }); return; }
  let n = 0; await updA(k.acc, y => { if (y.b2c !== a.b2c) return; if (y.b2x !== RUN) { y.b2n = (y.b2n || 0) + 1; y.b2x = RUN; } n = y.b2n; }); if (n >= 2 && K === k && k.b2) await rotate();
}
/* 비밀번호 확인 → 잠긴 열쇠. 맞는지 보기 전에 먼저 한 번 센 것으로 적음 (확인 중에 앱을 꺼서 세기를 피하지 못하게) */
async function checkPin(pw, tag) {
  const acc = await accId(); let a = null, left = 0;
  await updA(acc, x => { left = (x.until || 0) - Date.now(); if (left > 0) return; x.fails = (x.fails || 0) + 1; x.until = x.fails >= 5 ? Date.now() + Math.min(3600000, 30000 * 2 ** (x.fails - 5)) : 0; a = x; });
  if (left > 0) throw new Error(`여러 번 틀려서 잠시 잠겼어요 · ${left > 60000 ? Math.ceil(left / 60000) + '분' : Math.ceil(left / 1000) + '초'} 뒤에 다시 해 주세요`);
  if (!a || !a.mk) throw new Error('이 기기에는 자료함이 없어요');
  let raw; try { const w = x => kek(x, a.salt, a.it).then(y => unseal(y, a.mk, tag + acc)); raw = await w(pw).catch(e => { if (rawOf.has(pw)) return w(rawOf.get(pw)); throw e; }); } catch (e) { throw new Error(a.fails >= 5 ? '비밀번호가 달라요 · 여러 번 틀려서 잠시 잠겨요' : `비밀번호가 달라요 (${a.fails}번째 · 5번 틀리면 잠시 잠겨요)`); }
  await updA(acc, x => { x.fails = 0; x.until = 0; }); return { a, raw };
}
/* 1.4 까지 쓰던 자료함: 비밀번호를 한 번 받아 열쇠를 둘로 나눔 (한꺼번에 바뀌거나 아무것도 안 바뀜) */
async function upgrade(pw) {
  await loadPq(); const { a, raw } = await checkPin(pw, 'mk|'), acc = a.k, old = await aes(raw), mk = await devKey(), vx = rnd(32), vpk = window.VaultPQ.x25519.getPublicKey(vx); raw.fill(0);
  const s = await unseal(old, a.sec, 'sec|' + acc), b = await unseal(old, a.box, 'box|' + acc), out = [];
  for (const r of await recs(acc)) { let d; try { d = await unseal(old, r.e, 'it|' + r.k); } catch (e) { continue; } const o = JSON.parse(td.decode(d)), p = o.v && o.h ? 1 : 0; out.push({ k: r.k, a: acc, x: r.x || 0, p, e: p ? await sealV(vpk, d, r.k) : await seal(mk, d, 'it|' + r.k) }); }
  const n = await lockWith({ k: acc, v: 2, rk: mk, pk: a.pk, vpk, sec: await seal(mk, s, 'sec|' + acc), box: await seal(mk, b, 'box|' + acc) }, pw, vx); s.fill(0);
  await tx(['a', 'i'], 'readwrite', t => { t.objectStore('a').put(n); for (const r of out) t.objectStore('i').put(r); });
  await openRooms(n); await loadVault(vx);
}
/* 자료함: 처음 만들기 · 열기 · 잠그기 */
/* 1.8.0 자료함 열쇠를 반씩: 휴대폰의 반(mk2)은 서버의 반(S)이 있어야 풀리고, S 는 서버가 비밀번호를 확인한 뒤에만 줌. S 도 비밀번호로 잠겨 있어 서버는 볼 수 없음.
   그래서 휴대폰을 통째로 복사해도 서버를 거치지 않고는 비밀번호를 하나씩 넣어 볼 수 없고, 웹에서 막으면 다시 열 수 없음 */
const lkSrv = () => !!(st && Array.isArray(st.lk)), lkRow = id => lkSrv() ? st.lk.find(x => x.id === id) : null;
/* 1.10.0 자료함 비밀번호는 길게. 6자리로 만든 자료함은 한 번 열 때 새로 만들게 함 */
/* 1.10.2 한글로 친 비밀번호는 같은 자리의 영문 글자로 바꿔 씀: 한글 자판으로 치든 영문 자판으로 치든 같은 비밀번호.
   아이폰은 비밀번호 칸(type=password)에서 한글 자판을 막으므로 글 칸을 쓰고 점으로 가림 */
const JC = 'r R s e E f a q Q t T d w W c z x v g'.split(' '), JV = 'k o i O j p u P h hk ho hl y n nj np nl b m ml l'.split(' '), JT = ' r R rt s sw sg e f fr fa fq ft fx fv fg a q qt t T d w c z x v g'.split(' '),
  JJ = 'r R rt s sw sg e E f fr fa fq ft fx fv fg a q Q qt t T d w W c z x v g k o i O j p u P h hk ho hl y n nj np nl b m ml l'.split(' '), rawOf = new Map(); let rawMiss = 0, rawHit = 0;
function toKeys(s) {
  let o = ''; for (const c of s.normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u00a0/g, ' ')) {
    const n = c.codePointAt(0); if (n >= 0xac00 && n <= 0xd7a3) { const x = n - 0xac00; o += JC[x / 588 | 0] + JV[(x % 588) / 28 | 0] + JT[x % 28]; } else if (n >= 0x3131 && n <= 0x3163) o += JJ[n - 0x3131]; else o += c;
  } return o;
}
const HAN = /[\u3131-\u3163\uac00-\ud7a3]/g;
/* 친 그대로도 잠깐 기억: 1.10.1 까지 한글 그대로 만든 비밀번호를 한 번 더 맞춰 보고, 너무 짧은 한글을 거르는 데만 씀 */
function pwOf(s) { const k = toKeys(s); if (k !== s) { rawOf.delete(k); rawOf.set(k, s); if (rawOf.size > 6) rawOf.delete(rawOf.keys().next().value); } return k; }
const PWT = (() => { try { return window.CSS.supports('-webkit-text-security', 'disc'); } catch (e) { return false; } })(), PWI = () => `type="${hanOn ? 'text' : 'password'}" class="pwi" autocorrect="off"`;
/* 평소에는 진짜 비밀번호 칸. [한글로 치기]를 켠 동안만 점으로 가린 글자 칸. 켠 것은 저장하지 않음.
   아이폰은 한 번이라도 비밀번호 칸이었던 칸에는 애플 영문 자판만 띄우므로, 종류를 바꾸지 않고 처음부터 글자 칸인 새 칸으로 갈아 끼움 */
let hanOn = false, hanE = null;
const HANB = () => PWT ? `<button type="button" class="hb" role="switch" aria-checked="${hanOn}" aria-label="한글 자판" data-act="han"><b>자판</b><span class="hs"><span>영어</span><span>한글</span></span></button>` : '';
const pwFix = e => { const s = q('#shw'), see = !!(s && s.checked && !e.closest('.dlg')), t = see || (PWT && hanOn) ? 'text' : 'password'; e.classList.toggle('see', see); if (e.type !== t) e.type = t; };
const pwSwap = (e, foc) => {
  if (e.inputMode === 'numeric') { if (foc) e.focus(); return e; }
  const n = document.createElement('input'), ac = e.dataset.ac || e.getAttribute('autocomplete') || 'off'; n.type = hanOn ? 'text' : 'password';
  for (const a of e.attributes) if (a.name !== 'type' && a.name !== 'id') n.setAttribute(a.name, a.value);
  n.dataset.ac = ac; n.setAttribute('autocomplete', hanOn ? 'off' : ac); n.value = e.value; e.after(n); if (foc) n.focus(); const id = e.id; if (id) { e.removeAttribute('id'); n.id = id; } e.remove(); pwFix(n); return n;
};
const PWH = '한글 8글자 또는 영문 12자 이상 · 서로 관계없는 낱말 다섯 개를 이어 쓰면 외우기 쉬워요';
function pwBad(p) {
  const L = [...p.normalize('NFC')], l = p.toLowerCase();
  if (p !== p.trim()) return '비밀번호 앞뒤의 빈칸을 지워 주세요';
  const hn = ((rawOf.get(p) || '').normalize('NFC').match(HAN) || []).length;
  if (hn && hn < 8 && L.length - toKeys((rawOf.get(p).match(HAN) || []).join('')).length < 12) return `한글은 8글자 이상이어야 해요 · ${8 - hn}글자만 더 써 주세요`;
  if (L.length > 64) return '비밀번호가 너무 길어요 · 조금 줄여 주세요';
  if (L.length < 12) return `비밀번호는 12자 이상으로 해 주세요 (지금 ${L.length}자)`;
  if (/^[\d\s.\-]+$/.test(p)) return '숫자만으로는 쉽게 풀려요 · 글자를 섞어 주세요';
  if (new Set(L).size < 6 || /^(.{1,5})\1+$/.test(l) || /12345678|qwertyui|password|abcdefgh/.test(l)) return '너무 쉬운 비밀번호예요 · 다른 것으로 해 주세요';
  return '';
}
/* 바이오인증으로 열기: 비밀번호로 만든 확인값과 반쪽 여는 값을 B 로 잠가 이 휴대폰에 두고, B 는 지문·얼굴이 있어야 쓰이는 보안 칩 열쇠로 잠금.
   서버의 반쪽은 그대로 필요하므로 웹에서 막으면 지문이 맞아도 안 열림 */
const bioApi = () => (window.KDP_VKEY && window.KDP_VKEY.bio) || null;
/* 1.22.8 바이오인증 자리: 휴대폰의 마지막 답. ok 등록할 수 있음 / none 지문 없음 / hw 장치 없음 / '' 모름 · 잠김 */
let bioA = '', noScr = 0;
const bioAv = async () => { let v = ''; try { const a = await bioApi().available(); v = a && a.ok ? 'ok' : { NONE_ENROLLED: 'none', NO_HARDWARE: 'hw' }[a && a.why] || ''; } catch (e) { } return bioA = v; };
const enrOk = () => !noScr && !!bioApi() && typeof bioApi().enroll === 'function', ENRT = '휴대폰 설정에서 지문을 등록한 뒤 다시 열어 주세요';
const enrGo = async () => { try { await bioApi().enroll(); return 1; } catch (e) { noScr = 1; return 0; } };
async function bioCan() {
  if (await bioAv() !== 'none') { const why = await bioWhy(); if (why) toast(why); return !why; }
  if (!enrOk()) { await ask({ title: '휴대폰에 등록된 지문이 없어요', text: ENRT, ok: '닫기', no: false }); return false; }
  if (await ask({ title: '휴대폰에 등록된 지문이 없어요', text: '휴대폰에 지문을 등록한 뒤 쓸 수 있어요', ok: '휴대폰에 지문 등록하러 가기' }) && !await enrGo()) toast(ENRT);
  return false;
}
/* 자리는 처음부터 비워 두고(가장 큰 것의 높이) 보일 것만 바꿈 → 비밀번호를 치는 중에 칸이 밀리거나 글자 · 초점이 없어지지 않음 */
const bwH = () => K.vpk && !K.bio && bioApi() && bioA !== 'hw' ? '<div id="bwS">' + [['reg', '<button data-act="bioReg">바이오인증 등록하기</button><small>다음부터 비밀번호 대신 지문이나 얼굴로 열어요</small>'], ['go', '<small role="status">비밀번호를 한 번 넣으면 자료함이 열리면서 바이오인증이 등록돼요</small><button data-act="bioReg">등록하지 않고 열기</button>'], ['enr', '<button data-act="bioEnr">휴대폰에 지문 등록하러 가기</button><small>휴대폰에 지문을 등록한 뒤 쓸 수 있어요</small>'], ['old', `<small>${ENRT}</small>`]].map(([k, h]) => `<div class="c" data-l="${k}">${h}</div>`).join('') + '</div>' : '';
function bwUp(fresh) {
  const n = q('#bwS'), b = q('[data-f=vopen] button.a'); if (!n || !b || !K) return; if (fresh && bioA !== 'ok') view.bw = 0;
  const can = !K.bio && !K.bioX && (K.lid || (lkSrv() && !st.cached && !st.other)), v = !can ? '' : bioA === 'ok' ? (view.bw ? 'go' : 'reg') : bioA === 'none' ? (enrOk() ? 'enr' : 'old') : '';
  for (const x of n.children) x.toggleAttribute('data-on', x.dataset.l === v); if (!b.disabled) b.textContent = v === 'go' ? '열고 등록하기' : '열기';
}
/* 만들기 화면의 한 줄: 만든 뒤 정말 물어볼 수 있을 때만 '이어서 등록' 이라고 함 */
const BWN = { ok: '비밀번호를 만들면 이어서 바이오인증을 등록할 수 있어요', none: '휴대폰에 지문을 등록하면 바이오인증으로도 열 수 있어요' };
const bwNote = () => { const n = q('#bwN'); if (!n) return; const x = K && (K.lid || (lkSrv() && !st.cached && !st.other)) && BWN[bioA]; if (x) n.textContent = x; n.classList.toggle('on1', !!x); };
const bwAsk = () => { if (q('#bwS') || q('#bwN')) bioAv().then(() => { bwUp(1); bwNote(); }); };
document.addEventListener('visibilitychange', () => { if (!document.hidden && root && K) bwAsk(); });
const bioOk = async () => { try { const c = bioApi(), a = c && await c.available(); return !!(a && a.ok); } catch (e) { return false; } };
const dropBio = async b => { try { const c = bioApi(); if (b && c) await inT(c.drop(b.id), 4000); } catch (e) { } };
async function bioOff() { const k = K, b = k && k.bio; if (!k) return; k.bio = null; await updA(k.acc, a => { delete a.bio; }); await dropBio(b); }
const bioErr = e => ({ CANCELED: '', BIO_LOCKED: '여러 번 틀려서 바이오인증이 잠겼어요 · 비밀번호로 열어 주세요', NO_KEY: '비밀번호로 열어 주세요' }[e && e.code] ?? '바이오인증을 확인하지 못했어요 · 비밀번호로 열어 주세요');
const bioErrOn = e => ({ CANCELED: '', BIO_LOCKED: '여러 번 틀려서 바이오인증이 잠겼어요 · 휴대폰 잠금을 한 번 푼 뒤 다시 켜 주세요', NONE_ENROLLED: /Android/.test(navigator.userAgent) ? '휴대폰 설정에서 지문을 먼저 등록해 주세요 · 휴대폰에 따라 얼굴 인식은 쓸 수 없어요' : '휴대폰 설정에서 지문이나 얼굴을 먼저 등록해 주세요', NO_HARDWARE: '이 휴대폰에서는 바이오인증을 쓸 수 없어요' }[e && e.code] ?? '바이오인증을 켜지 못했어요 · 조금 뒤 다시 해 주세요');
const bioWhy = async () => { let a; try { a = await bioApi().available(); } catch (e) { } return a && a.ok ? '' : bioErrOn({ code: { LOCKED: 'BIO_LOCKED', OTHER: 'X' }[a && a.why] || (a && a.why) || 'NONE_ENROLLED' }); };
async function bioOn(pw) {
  const k = K, c = bioApi(); if (!k || !k.lid || !c) throw new Error('이 기기에서는 바이오인증을 쓸 수 없어요');
  const { p } = await lkCall(k.lid, pw, 'open'), id = 'mnb' + hex(rnd(16)), B = rnd(32), t = b64(B), old = k.bio, title = { title: '바이오인증으로 자료함 열기' };
  bioBusy++; try {
    const bio = { id, lid: k.lid, e: await seal(await aes(B), te.encode(JSON.stringify({ s: p.s, b: b64(p.raw) })), 'bio|' + k.lid + '|' + id) };
    await c.make(id); bio.w = await c.wrap(id, t, title); if (K !== k) throw new Error('다시 해 주세요');
    await updA(k.acc, a => { a.bio = bio; delete a.bioNo; }); k.bio = bio; k.bioNo = 0; await dropBio(old);
  } catch (e) { await dropBio({ id }); throw e.code ? Object.assign(new Error(bioErrOn(e) || '바이오인증을 등록하지 않았어요'), { bio: 1 }) : e; }
  finally { bioBusy--; B.fill(0); p.raw.fill(0); }
}
async function bioUnlock() {
  const k = K, b = k.bio; let raw, d;
  try { raw = unb64(await bioApi().unwrap(b.id, b.w, { title: '자료함 열기' })); d = JSON.parse(td.decode(await unseal(await aes(raw), b.e, 'bio|' + b.lid + '|' + b.id))); }
  catch (e) { let m = bioErr(e); if (e && e.code === 'NO_KEY' && b.nr !== RUN) { const n = (b.nn || 0) + 1; k.bioRe = 1; if (n > 1) { await bioOff(); m = '휴대폰의 지문이나 얼굴이 바뀌었어요 · 비밀번호로 열면 다시 켤 수 있어요'; } else { b.nn = n; b.nr = RUN; await updA(k.acc, a => { if (a.bio && a.bio.id === b.id) Object.assign(a.bio, { nn: n, nr: RUN }); }); } } if (m && e && e.code === 'NO_KEY' && b.nn && k.bio === b) m = '바이오인증으로 열지 못했어요 · 지문이나 얼굴을 새로 등록했다면 비밀번호로 열어 주세요' + (k.bioNo ? '' : ' · 바로 다시 켤 수 있어요'); throw Object.assign(new Error(m), { bio: 1 }); } finally { if (raw) raw.fill(0); }
  if (b.nn || k.bioNo) { delete b.nn; delete b.nr; k.bioNo = 0; await updA(k.acc, a => { if (a.bio && a.bio.id === b.id) { delete a.bio.nn; delete a.bio.nr; delete a.bioNo; } }); }
  if (K !== k) return; const bits = unb64(d.b); let S;
  try { const p = await pairOf(bits), x = await H.call({ op: 'lk', a: 'open', id: b.lid, s: d.s, au: p.au }); S = await unseal(p.wk, unb64(x.w), 'lk|' + b.lid); }
  catch (e) { const m = /^(salt|pw|wait|off|gone):(.*)$/.exec(e.message); if (!m) throw e; if (m[1] === 'salt' || m[1] === 'pw' || m[1] === 'gone') { await bioOff(); throw new Error('비밀번호가 바뀌었어요 · 새 비밀번호로 열어 주세요'); } throw Object.assign(new Error(m[2]), { lk: m[1] }); }
  finally { bits.fill(0); }
  await openHalf(k, S);
}
/* 비밀번호로 연 뒤 한 번만 물어봄 */
async function bioAsk(pw) {
  const k = K; if (!k || !k.lid) return; const re = !!k.bioRe || !!(k.bio && k.bio.nn); if ((k.bio && !re) || k.bioNo || !await bioOk() || K !== k || !VK) return; k.bioRe = 0;
  if (!await ask({ title: re ? '바이오인증을 다시 켤까요?' : '다음부터 바이오인증(지문 · 얼굴)으로 열까요?', text: (re ? '휴대폰의 지문이나 얼굴이 바뀐 것 같아요. 지금 다시 켜면 다음부터 바이오인증으로 열려요.\n' : '') + '비밀번호는 휴대폰을 바꾸거나 앱을 다시 깔 때, 지문이나 얼굴을 새로 등록했을 때 필요하니 꼭 적어 두세요.\n이 휴대폰에 등록된 지문이나 얼굴이면 누구 것이든 열려요.', ok: '바이오인증으로 열기' })) { if (K === k) { k.bioNo = 1; await updA(k.acc, a => { a.bioNo = 1; }); } return; }
  await bioTurn(pw, 1);
}
/* 1.22.8 비밀번호 칸 아래에서 고른 사람: 묻지 않고 바로 켬 */
async function bioTurn(pw, re) {
  const k = K; if (!k || (k.bio && !re) || !VK) return; if (!k.lid) { k.bioX = 1; toast('지금은 바이오인증을 등록할 수 없어요'); return; } const why = await bioWhy(); if (K !== k || !VK) return; if (why) { toast(why); return; }
  try { await bioOn(pw); toast('다음부터 바이오인증으로 열려요'); if (!view.pg) paint(); } catch (e) { toast(errT(e)); }
}
/* 비밀번호가 바뀐 뒤 지문 · 얼굴 쪽도 새것으로 */
async function bioRenew(pw) { if (!K || !K.bio) return ''; try { await bioOn(pw); return ''; } catch (e) { await bioOff(); return ' · 바이오인증은 꺼졌어요'; } }
/* 비밀번호를 새로 정하면서 열쇠도 새로 만듦: 서버 시트의 지난 기록에 남은 짧은 비밀번호로는 지금 자료함이 안 열림 */
async function relock(pw) { const k = K, had = k.bio; await split(pw); if (K !== k) return ''; k.weak = 0; try { await rotate(); } catch (e) { } return had ? bioRenew(pw) : ''; }
async function pairOf(b) { return { wk: await aes(b.slice(0, 32)), au: b64u(b.slice(32)) }; }
async function pwPair(pw, salt) { const k = await SC.importKey('raw', te.encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveBits']), b = new Uint8Array(await SC.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, k, 512)), r = await pairOf(b); r.raw = b; r.s = b64u(salt); return r; }
/* 서버에 비밀번호 확인값을 보임. 웹에서 비밀번호를 바꿔 소금이 달라졌으면 새 소금으로 한 번 더 */
async function lkCall(id, pw, a, more) {
  let s = (lkRow(id) || {}).s || b64u(new Uint8Array(16));
  let raw = ''; for (let i = 0; ; i++) {
    const p = await pwPair(raw || pw, unb64(s));
    try { const r = await H.call(Object.assign({ op: 'lk', a, id, s, au: p.au }, more)); if (raw) rawHit = 1; return { r, p }; }
    catch (e) { const m = /^(salt|pw|wait|off|gone):(.*)$/.exec(e.message); if (!m) throw e; if (m[1] === 'salt' && i < 3) { s = m[2]; continue; } if (m[1] === 'pw') { if (raw) rawMiss = 1; else if (!rawMiss && rawOf.has(pw)) { raw = rawOf.get(pw); continue; } } throw Object.assign(new Error(m[1] === 'salt' ? '조금 뒤 다시 해 주세요' : m[2]), { lk: m[1] }); }
  }
}
async function lkHalf(id, pw, re) { const { r, p } = await lkCall(id, pw, 'open', re ? { re: 1 } : null); p.raw.fill(0); return unseal(p.wk, unb64(r.w), 'lk|' + id); }
async function lkMake(id, pw, S) { const salt = rnd(16), p = await pwPair(pw, salt); p.raw.fill(0); return { s: b64u(salt), au: p.au, w: b64u(await seal(p.wk, S, 'lk|' + id)) }; }
/* 새 열쇠로 자료함을 만들고(또는 옛 자료함을 옮기고), 담아 둔 것은 공부방에서 빼서 자료함에만 둠. 한꺼번에 바뀌거나 아무것도 안 바뀜 */
/* 1.26.0 내 기기끼리 자료함 하나를 같이 씀. 기기 사이에는 잠긴 것(mk2 · 고리)과 공개 열쇠만 오가고, 풀린 열쇠 · 서버 반쪽 · 비밀번호는 안 보냄 */
const vMe = () => !!(st && st.devs && st.devs.some(d => d.id === st.dv && d.vo)), voN = () => vMe() && verOk(1, 12, 4) ? ' 이 기기의 자료함을 막아 두어서, 새 기기도 자료함이 막힌 채 시작해요.' : '', vsS = () => !!(st && st.vg && !st.other && !st.cached), vsOn = () => vsS() && many() && st.devs.every(d => d.vz), vsG = () => vsS() && (K.g > 0 || st.vg.g > 0 || vsOn()), vsHas = () => vsS() && st.vg.g > 0 && st.devs.some(d => d.id !== st.dv && d.vg === st.vg.g), nkOf = () => { const n = K && K.kr.nk; return n && n.g > K.g ? n : null; };
const ringOf = async (xs, ring) => { const k = await aes(xs), L = []; for (const r of ring || []) try { L.push(await unseal(k, unb64(r.e), 'vr|' + K.acc)); } catch (e) { } return L; };
const ringMk = async (xs, L) => { const k = await aes(xs), o = []; for (const x of L.slice(0, 50)) o.push({ e: b64(await seal(k, x, 'vr|' + K.acc)) }); return o; };
const vkOk = y => y && Number.isInteger(y.g) && y.g > 0 && /^k[0-9a-f]{32}$/.test(y.lid) && typeof y.mk2 === 'string' && y.mk2.length < 400 && typeof y.vpk === 'string' && y.vpk.length < 4000 && Array.isArray(y.ring) && y.ring.length <= 50 && y.ring.every(r => r && typeof r.e === 'string' && r.e.length < 400);
let vkS = '', vkQ = '', vkB = 0, vkA = 0;
/* 목록을 맞출 때마다: 내 판과 차례를 알리고, 뒤처진 내 기기에 잠긴 열쇠를 보냄 */
/* 1.26.2 차례는 같은데 자물쇠가 다름 (판을 되돌린 사이 이 기기에서 새 비밀번호를 만든 것): 따로 쓰는 자료함으로 보고 차례 0 으로. 합치기 칸이 나옴 */
const vgOdd = () => vsS() && K.g > 0 && K.g === st.vg.g && K.lid !== st.vg.lid;
async function vgFix() { if (!K || !box || fol || !vgOdd()) return; const k = K; k.g = 0; vkS = vkQ = ''; for (const x of ['iq', 'vw', 'vp', 'vm', 'vn', 'vo', 'va']) delete box[x]; await updA(k.acc, a => { a.g = 0; }); if (K === k) await saveBox(); }
async function vkTick() {
  if (K && VK && vMe()) { lockVault(); if (calm()) paint(); } if (!K || fol || vkB || !vsS() || !st.dv) return; const k = K, me = st.devs.find(d => d.id === st.dv); if (!me) return; vkB = 1; k.g = k.g || 0;
  try {
    await vgFix(); if (K !== k) return; vdSend();
    const s = k.g + '|' + (k.lid || '') + '|' + st.dv; if (vkS !== s || ((!me.vz || me.vg !== k.g) && Date.now() - vkA > 60000)) {   /* 서버의 답이 늦어도 끝없이 다시 알리지 않게 */ vkA = Date.now(); if (k.g > 0 && me.vg !== k.g && box.va) { box.va = ''; await saveBox(); if (K !== k) return; }   /* 1.26.3 비운다고 알린 뒤 비우지 못하고 닫혔던 것: 다른 기기가 다시 알게 목록도 보냄 */ await H.call({ op: 'vk', z: 1, g: k.g, lid: k.lid || '' }); if (K !== k) return; vkS = s; me.vz = 1; me.vg = k.g; }
    const V = st.vg.g, dropOld = async () => { if (Date.now() - (k.dpx || 0) < 20000) return; for (const x of (st.lk || []).filter(x => x.id !== k.lid && /^k/.test(x.id))) try { const r = await H.call({ op: 'lk', a: 'drop', id: x.id }); if (K !== k) return; if (r.lk) st.lk = r.lk; } catch (e) { k.dpx = Date.now(); break; } };
    if (!vsOn()) { if (!many() && V > 0 && k.g === V && k.lid === st.vg.lid) await dropOld(); return; }
    if (k.g === V && V > 0 && k.kr.mk2) {
      const L = st.devs.filter(d => d.id !== st.dv && d.vg < V).map(d => d.id).sort(), t = V + '|' + L.join(), z = box.vt || {}; if (L.length && (z.t !== t || now1() - z.at > 3 * DAY)) { await tell({ t: 'vk', g: V, lid: k.lid, vpk: b64(k.vpk), mk2: k.kr.mk2, lp: k.lp ? 1 : 0, ring: k.kr.ring || [] }); if (K !== k) return; box.vt = { t, at: now1() }; await saveBox(); }
      if (!L.length) await dropOld();
    } else if (V > k.g && (!nkOf() || nkOf().lid !== st.vg.lid) && vsHas() && vkQ !== V + st.dv) { vkQ = V + st.dv; await tell({ t: 'vq', d: st.dv }); }
  } catch (e) { } finally { vkB = 0; } if (box && box.hz && !many()) { delete box.hz; await saveBox(); } if (vmOn()) vmSoon();
}
const vdOn = () => !!(K && K.g > 0 && many() && vsS() && !vgOdd()), vdPut = L => { const b = box.tb = box.tb || {}, n = now1(); for (const [id, x] of L) b[id] = x; const E = Object.entries(b).filter(e => n - Math.abs(e[1]) < 400 * DAY).sort((a, c) => Math.abs(c[1]) - Math.abs(a[1])).slice(0, 4000); box.tb = Object.fromEntries(E); };
/* 지우거나 다시 담은 것을 적어 두고 다른 내 기기에 알림. 못 보냈으면 다음에 다시 */
async function vdSay(ids, back) { if (!vdOn()) return; const n = now1(); vdPut(ids.map(id => [id, back ? -n : n])); box.tq = [...new Set([...(box.tq || []), ...ids])].slice(-4000); await saveBox(); vdSend(); }
let vdB = 0;
async function vdSend() { if (vdB || !vdOn() || !((box.tq || []).length || (box.vz || []).length)) return; const k = K; vdB = 1; try { while (K === k && (box.tq || []).length) { const L = box.tq.slice(0, 200), D = L.filter(id => (box.tb || {})[id]).map(id => [id, box.tb[id]]); if (D.length) await tell({ t: 'vd', L: D }); if (K !== k) return; const X = new Set(L); box.tq = box.tq.filter(id => !X.has(id)); await saveBox(); } while (K === k && (box.vz || []).length) { const d = box.vz[0]; await tell({ t: 've', d }); if (K !== k) return; box.vz = box.vz.filter(x => x !== d); await saveBox(); } } catch (e) { } finally { vdB = 0; } }
async function gotVd(y, live) {
  if (!vdOn()) return; const n = now1() + DAY;   /* 자료함을 같이 쓰기 전이면 따로 만든 자료함이므로 건드리지 않음 */
  for (const x of (Array.isArray(y.L) ? y.L : []).slice(0, 500)) {
    if (!Array.isArray(x) || typeof x[0] !== 'string' || !/^[\w-]{8,60}$/.test(x[0]) || !Number.isFinite(x[1]) || !x[1] || Math.abs(x[1]) > n) continue; const [id, at] = x; if (Math.abs((box.tb || {})[id] || 0) >= Math.abs(at)) continue; const o = items.get(id), a9 = Math.max(o && o.v ? o.va || 0 : 0, (!o || (o.v && o.h)) && (box.vi || {})[id] ? box.vi[id].a : 0); if (at > 0 && a9 > at) { vmQ('iq', [id]); continue; }   if (at > 0 && !o && vids.has(id) && !(box.vi || {})[id]) { (box.vdp = box.vdp || {})[id] = at; continue; }   /* 지운 뒤에 다시 담은 것: 지우지 않고 그 오래된 기록도 남기지 않으며, 지운 쪽에 줄을 다시 보냄 */ vdPut([[id, at]]); if (at < 0) continue;
    if (o) { if (!o.v) continue; if (o.h) { await dropItem(id); delete (box.vr || {})[id]; } else { o.v = 0; o.folder = ''; await saveItem(o); } } else if (vids.has(id)) { await dropLocked(id); delete (box.vr || {})[id]; } if (!live()) return;
  }
  await saveBox(); if (live() && !view.pg && view.tab === 'vt' && VK) paint();
}
/* 1.26.0 자료함에 담긴 것 옮기기: 목록 줄은 잠긴 채 모두 보내고, 파일은 받는 기기가 부탁한 것만 새것부터. 하루 몫을 넘으면 다음 날 이어 감 */
const VMA = 150 * 1048576, VMM = 250 * 1048576, VMC = 12 * 1048576, vmOn = () => vdOn() && vsOn() && K.g === st.vg.g, vmE = () => (box.vi = box.vi || {}), vmFp = async o => o.fk ? hex(await sha(unb64(o.fk))).slice(0, 12) : '', vmId = x => typeof x === 'string' && /^[\w-]{8,60}$/.test(x);
const vmAway = o => { const z = o && o.v && o.n && K && K.g > 0 && (box.vi || {})[o.id]; return !!z && !z.f; }, vmDay = () => { const d = new Date(now1()).toDateString(); return box.vb && box.vb.d === d ? box.vb : (box.vb = { d }); }, vmQ = (n, L) => { box[n] = [...new Set([...(box[n] || []), ...L])]; };
const vmRoomGone = z => { if (!z.r) return false; const w = (box.wip || {})[z.r], d = (box.dead || {})[z.r]; return !!w && z.t <= w || !!d && !z.m && (isG(z.r) || z.t <= d); };
let vmB = 0, vmT = 0, vmX = 0, vmR = 0; const vmW = () => !!(box && vmOn() && (box.hz || Object.keys(box.vw || {}).length) && ((!view.pg && view.tab === 'vt') || view.pg === 'item')); let vmN = 0; const vmSoon = ms => { const at = Date.now() + (ms || 1500); if (vmT && vmN <= at) return; clearTimeout(vmT); vmN = at; vmT = setTimeout(() => { vmT = 0; vmGo().catch(() => { }); }, ms || 1500); };   /* 먼저 잡아 둔 때를 미루지 않음: 소식이 잦아도 꼭 시작함 */
const vmCnt = id => tx(['b'], 'readonly', t => t.objectStore('b').count(IDBKeyRange.bound(K.acc + ':' + id + ':', K.acc + ':' + id + ':\uffff')));
async function vmPut(o, u) {
  if (!K || !(K.g > 0)) return; const k = K, p = await vmFp(o), c0 = o.n && !(vmE()[o.id] && vmE()[o.id].p === p) ? await vmCnt(o.id) : o.n || 0; if (K !== k) return; const E = vmE(), z = E[o.id], n = now1(), f0 = !o.n || c0 === o.n ? 1 : 0; if (!f0 && !(z && z.p === p)) box.va = '';   /* 파일이 다 없으면 가진 기기를 다시 알아봄 */
  E[o.id] = { u: u || Math.max(n, ((z && z.u) || 0) + 1) + Math.random(), a: Math.min(o.va || n, n), s: o.size || 0, n: o.n || 0, r: sec(o) ? keyOf(o) : '', m: o.mine ? 1 : 0, t: o.at, p, f: z && z.p === p ? z.f : f0, h: z && z.p === p ? z.h : [] }; if (!u) vmQ('iq', [o.id]);
  clearTimeout(vmX); vmX = setTimeout(() => { if (K && box) saveBox().then(() => vmSoon()).catch(() => { }); }, 300);
}
/* 목록을 실제로 있는 것에 맞춤. 자료함이 열려 있으면 빠진 것을 더하고, 잠긴 동안 미뤄 둔 바뀐 줄을 마저 적용 */
async function vmFix() {
  const k = K, E = vmE(), dy = new Date(now1()).toDateString(), on = new Set(st.devs.filter(d => d.vg === K.g).map(d => d.id)); let ch = 0; for (const id in E) { const o = items.get(id); if (!(o && o.v && o.h) && !vids.has(id)) { delete E[id]; ch = 1; } else if (E[id].h.some(d => !on.has(d))) { E[id].h = E[id].h.filter(d => on.has(d)); ch = 1; } }   /* 비웠거나 차례가 달라진 기기는 가진 기기로 치지 않음: 다시 맞으면 목록을 보내와 도로 적힘 */
  /* 하루에 한 번: 파일이 정말 다 있는지 세어 보고, 전체 목록을 다시 견줌 (한 기기만 옛 판이던 사이 빠진 것도 이때 맞춰짐) */
  if (box.vd1 !== dy) { for (const id of Object.keys(E)) { const z = E[id]; if (z && z.n) { const c = await vmCnt(id) === z.n ? 1 : 0; if (K !== k) return; if (E[id] === z && !!z.f !== !!c) { z.f = c; if (c) { delete (box.vw || {})[id]; vmQ('vo', [id]); } } } } box.vd1 = dy; box.va = ''; ch = 1; }
  if (VK) { for (const o of [...items.values()]) if (o.v && o.h && !E[o.id]) { await vmPut(o, o.va || 1); if (K !== k) return; vmQ('iq', [o.id]); ch = 1; } const Q = box.vdp || {}; for (const id in Q) { const o = items.get(id), at = Q[id]; delete Q[id]; ch = 1; if (o && o.v && o.h && (o.va || 0) <= at) { vdPut([[id, at]]); await dropItem(id); delete (box.vr || {})[id]; if (K !== k) return; } } const M = box.vm || {}; for (const id in M) { const x = M[id]; delete M[id]; ch = 1; await vmRow(x, x.d || ''); if (K !== k) return; } }
  if (ch) await saveBox();
}
async function vmOpen(id, e) { const k = K.acc + ':' + id, kem = async x => K.vpk.length > 32 ? (await vKem(x)).secretKey : null; for (const x of [VK.xs, ...await ringOf(VK.xs, K.kr.ring)]) try { const o = JSON.parse(td.decode(await unsealV(x, await kem(x), x === VK.xs ? K.vpk : await vPub(x), e, k))); return o.id === id ? o : null; } catch (z) { } return null; }
const vmSend = (text, L, sy) => sendOne({ kind: 'hist', text: JSON.stringify(text), blob: new Blob(L), ...(sy ? { sy: 1 } : {}) }, ME1, 1, () => { });
/* 오늘 이 계정이 올린 양: 대화방에 보낸 것과 다른 기기가 옮긴 것까지 서버가 셈. 1분 안에는 다시 묻지 않음 */
let vmUt = 0; async function vmUsed(now) { const D = vmDay(), k = K; if (D.u == null || now || Date.now() - vmUt > 60000) { const r = await H.call({ op: 'vk', z: 1, g: k.g, lid: k.lid || '' }); if (K !== k) return 0; vmUt = Date.now(); vmDay().u = +r.b || 0; } return vmDay().u; }
async function vmGo() {
  if (vmB) { vmR = 1; return; } if (fol || !vmOn()) return; vmB = 1; vmR = 0; const k = K, live = () => K === k && vmOn(), V = k.g, me = st.dv;
  try {
    if (!many()) return; if (box.hz) { if (now1() - box.hz.t > 3 * DAY) { box.hz.t = now1(); await saveBox(); await tell({ t: 'h', d: me, f: box.hz.f }); } return; }   /* 오래 쉰 기기는 지움 목록을 받을 때까지 보내지 않음 */
    await vmFix(); if (!live() || !vsHas()) return; const E = vmE(), tag = V + '|' + me;
    if (box.va !== tag) { const A = Object.keys(E).sort(); let lo = ''; for (let i = 0; !i || i < A.length; i += 350) { const L = A.slice(i, i + 350), hi = A[i + 350] || '~'; await tell({ t: 'va', d: me, g: V, lo, hi, L: L.filter(id => E[id]).map(id => [id, E[id].u, E[id].f]) }); if (!live()) return; lo = hi; } box.va = tag; box.fq = 1; await saveBox(); }
    if (box.fq) { box.fq = 0; await tell({ t: 'vf', g: V, F: box.folders.slice(0, 300).map(f => [f.id, f.name, f.u || 1]), X: Object.entries(box.fx || {}).slice(-300) }).catch(e => { box.fq = 1; throw e; }); if (!live()) return; await saveBox(); }
    while ((box.iq || []).length) {
      const L = box.iq.filter(id => E[id]).sort((a, b) => E[b].a - E[a].a), out = [], did = {}; let sz = 0;
      for (const id of L) { if (out.length >= 200 || sz > 1500000) break; const w = await tx(['i'], 'readonly', t => t.objectStore('i').get(k.acc + ':' + id)); did[id] = E[id] ? E[id].u : 0; if (!w || !w.p || !E[id]) continue; const { h, ...z } = E[id], e = b64u(w.e); sz += e.length; out.push({ ...z, i: id, e }); }
      if (!live()) return; if (out.length) await vmSend({ vr: { g: V, d: me } }, [JSON.stringify(out)]); if (!live()) return; box.iq = box.iq.filter(id => E[id] && !(id in did && did[id] === E[id].u)); await saveBox();
    }
    if ((box.vo || []).length) { const L = box.vo.slice(0, 500); await tell({ t: 'vo', d: me, L }); if (!live()) return; box.vo = box.vo.filter(x => !L.includes(x)); await saveBox(); }
    await vmAsk(); if (!live()) return;
    /* 부탁받은 파일을 보냄 */
    if ((box.vp || []).length) { const [i0, m0] = box.vp[0], z0 = E[i0], D0 = vmDay(); if (!(z0 && z0.f && D0.u != null && Date.now() - vmUt < 600000 && (D0.u + z0.s > (m0 ? VMM : VMA) || (D0.x && !m0)))) await vmUsed(1); if (!live()) return; }   /* 1.26.2 이미 다 쓴 것을 알면 10분 동안 다시 묻지 않음 */
    let vu = 0; while ((box.vp || []).length) {
      const [id, man] = box.vp[0], z = E[id]; if (vu && z && z.f && z.n && vu + z.s > VMA / 100) { await vmUsed(1); if (!live()) return; vu = 0; } const D = vmDay(); if (z && z.f && z.n) { if (D.u + z.s > (man ? VMM : VMA) || (D.x && !man)) break; try { await vmGive(id, z, live, !man); } catch (e) { if (!/내 기기끼리 더/.test((e && e.message) || '')) throw e; vmDay().x = 1; break; } if (!live()) return; vmDay().u += z.s; vu += z.s; } box.vp = box.vp.filter(x => x[0] !== id); await saveBox();
    }
  } finally { vmB = 0; if (vmR) vmSoon(); }
}
async function vmGive(id, z, live, sy) {
  const P = i => tx(['b'], 'readonly', t => t.objectStore('b').get(K.acc + ':' + id + ':' + i));
  for (let i = 0; i < z.n;) { const L = [], i0 = i; let sz = 0; while (i < z.n && (!L.length || sz + L[0].length <= VMC)) { const w = await P(i); if (!w) { z.f = 0; return; } L.push(w.d); sz += w.d.length; i++; } if (!live()) return; await vmSend({ vb: { id, g: K.g, p: z.p, i: i0, n: z.n, l: L.map(x => x.length) } }, L, sy); if (!live()) return; }
}
/* 없는 파일을 가진 기기에 부탁. one: 사람이 [가져오기]를 누른 것 */
async function vmAsk(one) {
  const E = vmE(), W = box.vw = box.vw || {}, n = now1(), on = st.devs.filter(d => d.id !== st.dv && d.vg === K.g).map(d => d.id), by = {}, pv = {}; let wc = 0; for (const id in W) { const z = E[id], w = W[id]; if (!z || z.f || !Array.isArray(w) || Math.abs(n - w[0]) >= 3 * DAY || !on.includes(w[1]) || !z.h.includes(w[1])) { if (Array.isArray(w)) pv[id] = w[1]; delete W[id]; wc = 1; } }   /* 1.26.2 답이 안 온 지 3일이 지났거나 부탁한 기기가 이제 안 가진 것: 하루 몫을 계속 차지하지 않게 지우고 다시 부탁함 */ if (one && W[one]) { if (n - W[one][0] > 600000) pv[one] = W[one][1]; delete W[one]; } const C = one ? [one] : Object.keys(E).filter(id => E[id].n && !E[id].f && !W[id]).sort((a, b) => E[b].a - E[a].a); if (!C.length) { if (wc) await saveBox(); return ''; }
  let used = one ? 0 : await vmUsed(); for (const id in W) used += E[id] ? E[id].s : 0;   /* 이미 부탁했지만 아직 안 온 것까지 */
  let free = Infinity; try { const q = await navigator.storage.estimate(); if (q.quota) free = q.quota - q.usage - 30 * 1048576; } catch (e) { }
  for (const id of C) {
    const z = E[id], H = z ? z.h.filter(d => on.includes(d)) : [], h = !one && z && z.s > BIGN ? '' : H.filter(d => d !== pv[id]).pop() || H[0];   /* 1.26.3 가장 최근에 소식이 온 기기. 다시 부탁할 때는 지난번 기기 말고 다른 기기 먼저 (10분 안에 다시 누른 것은 그대로) */ if (!h) { if (one) return 'none'; continue; } if (!one && box.vfull) break; if (z.s * 1.1 > free) { box.vfull = 1; await saveBox(); return 'full'; } if (!one && used + z.s > VMA) break;
    W[id] = [n, h]; used += z.s; free -= z.s * 1.1; (by[h] = by[h] || []).push(id);
  }
  for (const h in by) for (let i = 0; i < by[h].length; i += 500) try { await tell({ t: 'vw', d: h, L: by[h].slice(i, i + 500), ...(one ? { m: 1 } : {}) }); } catch (e) { for (const id of by[h]) delete W[id]; throw e; }
  if (Object.keys(by).length) await saveBox(); return '';
}
/* 내 기기끼리의 짧은 소식 */
async function vmSyn(y) {
  if (!vdOn() || (y.g != null && y.g !== K.g)) return; const E = vmE(), me = st.dv, L = Array.isArray(y.L) ? y.L.slice(0, 500) : [], hs = (z, on) => { z.h = z.h.filter(d => d !== y.d); if (on) z.h = [...z.h, y.d].slice(-5); };
  if (y.t === 'va' && y.d !== me && typeof y.d === 'string' && typeof y.lo === 'string' && typeof y.hi === 'string') {
    const S = new Set(), need = []; for (const x of L) { if (!Array.isArray(x) || !vmId(x[0]) || !Number.isFinite(x[1])) continue; const z = E[x[0]]; S.add(x[0]); if (z) { hs(z, x[2]); if (z.u > x[1]) vmQ('iq', [x[0]]); else if (z.u < x[1]) need.push(x[0]); } else if ((box.tb || {})[x[0]] > 0) vmQ('tq', [x[0]]); else need.push(x[0]); }
    for (const id in E) if (id >= y.lo && id < y.hi && !S.has(id)) { hs(E[id], 0); vmQ('iq', [id]); } if (need.length) vmQ('vn', need.map(id => y.d + '|' + id));
    const N = box.vn || []; box.vn = []; await saveBox(); const by = {}; for (const x of N) { const j = x.indexOf('|'); (by[x.slice(0, j)] = by[x.slice(0, j)] || []).push(x.slice(j + 1)); } for (const d in by) await tell({ t: 'vn', d, L: by[d] }).catch(() => { box.va = ''; }); vdSend();
  } else if (y.t === 'vn' && y.d === me) vmQ('iq', L.filter(id => vmId(id) && E[id]));
  else if (y.t === 'vw' && y.d === me) { const A = L.filter(id => vmId(id) && E[id] && E[id].f).map(id => [id, y.m ? 1 : 0]), H = new Set(A.map(x => x[0])), R = (box.vp || []).filter(x => !H.has(x[0])); box.vp = y.m ? [...A, ...R] : [...R, ...A]; }
  else if (y.t === 'vo' && y.d !== me) { for (const id of L) if (vmId(id) && E[id]) hs(E[id], 1); }
  else if (y.t === 'vf') {
    const F = new Map(box.folders.map(f => [f.id, f])), X = box.fx = box.fx || {}, n = now1() + DAY; for (const x of (Array.isArray(y.X) ? y.X : []).slice(0, 300)) if (Array.isArray(x) && vmId(x[0] + '--') && x[1] > 0 && x[1] < n && x[1] > (X[x[0]] || 0)) X[x[0]] = x[1];
    for (const x of (Array.isArray(y.F) ? y.F : []).slice(0, 300)) { if (!Array.isArray(x) || typeof x[0] !== 'string' || !/^f[0-9a-f]{12}$/.test(x[0]) || typeof x[1] !== 'string' || !(x[2] > 0 && x[2] < n)) continue; const f = F.get(x[0]); if (!f) F.set(x[0], { id: x[0], name: tx1(x[1], 20), u: x[2] }); else if (x[2] > (f.u || 0) || (x[2] === f.u && tx1(x[1], 20) > f.name)) {   /* 같은 순간에 바꿨으면 어느 기기에서나 같은 쪽을 고름 */ f.name = tx1(x[1], 20); f.u = x[2]; } }
    box.folders = [...F.values()].filter(f => !(X[f.id] >= (f.u || 0)));
  } else return;
  await saveBox(); vmSoon(); if (live1()) paint();
}
/* 받은 글을 적는 일과 자료함 줄을 적는 일을 한 줄로 세움: 겹치면 대화방 글이 먼저 와 있던 자료함 줄을 덮어써, 그 자료가 자료함에서 빠졌음 */
let wrQ = Promise.resolve(); const wr1 = f => { const p = wrQ.then(f); wrQ = p.catch(() => { }); return p; };
const vmRow = (x, d) => wr1(() => vmRow1(x, d));
async function vmRow1(x, d) {
  if (!K || !box) return; x.a = Math.min(x.a, now1()); const id = x.i, E = vmE(), z = E[id], T = (box.tb || {})[id] || 0, k = K.acc + ':' + id; if (T > 0 && x.a <= T) return; if (vmRoomGone(x)) { if (z) await dropLocked(id); return; }
  if (z && z.u >= x.u) { if (d && x.f && !z.h.includes(d)) z.h.push(d); return; } if (z && z.a > x.a) x.a = z.a;   /* 이름표는 상대의 것을 받아도 담은 때는 늦은 쪽을 둠: 합치기 전의 지움 기록이 지우지 않게 */ const o = items.get(id), h = d && x.f ? [d] : []; if (!z && !o && vids.has(id)) { (box.vm = box.vm || {})[id] = Object.assign({}, x, { d }); return; }   /* 아직 목록에 없는 잠긴 자료: 자료함을 연 뒤에 */
  const chat = o && !(o.v && o.h), p = z ? z.p : o ? await vmFp(o) : '', mine = z ? z.f : o && (!o.n || await vmCnt(id) === o.n) ? 1 : 0;
  if (mine && p !== x.p && x.n) {   /* 같은 자료지만 이 기기의 것은 다른 열쇠로 잠겨 있음: 내 파일은 그대로 두고 이름표만 맞춤 */
    if (!chat && !VK) { (box.vm = box.vm || {})[id] = Object.assign({}, x, { d }); return; } const y = VK ? await vmOpen(id, unb64(x.e)) : null; o.v = o.h = 1; o.va = x.a; if (y) { o.folder = y.folder || ''; o.fn = y.fn; o.star = y.star || 0; } keepRef(o); await saveItem(o, null, x.u); if (E[id]) E[id].h = h; if (chat) await note(keyOf(o), movedT(o)); return;
  }
  const f = !x.n || (mine && p === x.p) ? 1 : 0, e = unb64(x.e), v0 = VK, y0 = v0 ? await vmOpen(id, e) : null; if (!K || K.acc + ':' + id !== k || (o && v0 && VK === v0 && !y0)) return;   /* 1.26.2 못 여는 줄이 오면 읽을 수 있는 옛 줄을 그대로 둠 */ await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').put({ k, a: K.acc, e, x: 0, p: 1 }); if (!f && z && z.p !== x.p) t.objectStore('b').delete(IDBKeyRange.bound(k + ':', k + ':\uffff')); });
  const y1 = VK ? y0 || await vmOpen(id, e) : null, y = VK ? y1 : null; if (!K || K.acc + ':' + id !== k) return; if (((box.tb || {})[id] || 0) >= x.a) { await dropLocked(id); return; }   /* 목록(E)과 자료(items · vids)는 사이에 쉬지 않고 함께 적음: 그 틈에 vmFix 가 돌면 줄을 지웠다가 파일이 없는데 있다고 다시 적음 */
  E[id] = { u: x.u, a: x.a, s: x.s, n: x.n, r: x.r, m: x.m, t: x.t, p: x.p, f, h: z && z.p === x.p ? [...new Set([...z.h, ...h])] : h }; if (T > 0) vdPut([[id, -x.a]]); if (x.r && !x.m) (box.vr = box.vr || {})[id] = x.r; if (f && x.n && !z) vmQ('vo', [id]);
  thumbs.delete(id); tnail.delete(id); if (y) { items.set(id, y); vids.delete(id); } else { items.delete(id); vids.add(id); } if (chat) await note(keyOf(o), movedT(o));
}
/* 저장 공간이 모자람: 못 적은 줄은 [다시 받기]나 다음 날 전체 목록을 다시 견줄 때 옴 */
const vmFull = async e => { if (!e || !e.quota) throw e; box.vfull = 1; box.vw = {}; await saveBox().catch(() => { }); if (live1()) paint(); };
async function gotMv(y, m, key, parts, live) {
  if (!vdOn()) return; const B = []; for (let i = 0; i < m.n; i++) B.push(await unseal(key, parts[i], `part|${m.id}|${i}|${m.n}`)); const D = cat(...B);
  if (y.vr) {
    if (y.vr.g !== K.g || typeof y.vr.d !== 'string') return; const L = JSON.parse(td.decode(D)), n = now1() + DAY, num = v => Number.isFinite(v) && v >= 0; if (!Array.isArray(L)) return;
    try { for (const x of L.slice(0, 300)) { if (!live()) return; if (x && vmId(x.i) && [x.u, x.a, x.s, x.n, x.t].every(num) && x.u < n && x.a < n && x.n <= 5000 && typeof x.p === 'string' && typeof x.r === 'string' && typeof x.e === 'string') await vmRow(x, y.vr.d); } } catch (e) { await vmFull(e); }
  } else {
    const x = y.vb; await wr1(async () => {   /* 1.26.2 줄을 적는 일과 겹치지 않게 */ if (!live()) return; const z = x && vmE()[x.id]; if (!z || z.f || x.p !== z.p || x.n !== z.n || !Array.isArray(x.l) || !Number.isInteger(x.i) || x.i < 0 || x.i + x.l.length > x.n || x.l.reduce((a, b) => a + b, 0) !== D.length) return; const k = K.acc + ':' + x.id; let c = 0, at = 0;
    try { const P = x.l.map(l => D.slice(at, at += l)); await tx(['b'], 'readwrite', t => { P.forEach((d, i) => t.objectStore('b').put({ k: k + ':' + (x.i + i), a: K.acc, d })); }); c = await tx(['b'], 'readonly', t => t.objectStore('b').count(IDBKeyRange.bound(k + ':', k + ':\uffff'))); } catch (e) { await vmFull(e); return; }
    if (c === z.n && live()) { if (!vmE()[x.id]) { await dropLocked(x.id); return; } z.f = 1; delete (box.vw || {})[x.id]; vmQ('vo', [x.id]); } });
    if (!live()) return;
  }
  await saveBox(); vmSoon(); if (live1()) paint(); else if (live() && view.pg === 'item' && y.vb && view.id === y.vb.id) paint();
}
/* 연결을 끊으면 사라지는, 다른 기기에는 없는 자료의 수. 같은 차례를 쓰는 기기만 가진 기기로 침. v '*': 다른 기기 모두. -1: 알 수 없음 */
const vmOnly = v => {
  const E = Object.entries(box.vi || {}), on = st.devs.filter(d => d.vg === K.g).map(d => d.id), me = v === st.dv, x9 = z => z.h.some(x => x !== v && on.includes(x));
  if (!(K.g > 0)) return me ? vids.size + [...items.values()].filter(o => o.v && o.h).length : -1; if (me) return E.filter(([id, z]) => (box.iq || []).includes(id) || (z.n && z.f && !x9(z))).length;
  if (v === '*') { const n = E.filter(([, z]) => z.n && !z.f).length; return n || (st.devs.some(d => d.id !== st.dv && d.vg !== K.g && (d.vl || !d.vz)) ? -1 : 0); }
  const d = st.devs.find(x => x.id === v); return !d || d.vg !== K.g ? -1 : E.filter(([, z]) => z.n && !z.f && !x9(z)).length;
};
const devNow = () => Promise.race([sync().catch(() => { }), wait(2500)]);
const onlyT = (v, w, lost) => { const z = vmOnly(v), me = v === st.dv; return z > 0 ? `\n${w}의 자료함에만 있는 자료 ${z}개도 함께 사라져요.${lost ? '' : ` 먼저 ${me ? '다른 기기' : '이 기기'}의 자료함에서 [가져오기]로 받은 뒤 끊어 주세요.`}` : z < 0 ? `\n${w}의 자료함에만 있는 자료가 있으면 함께 사라져요.` : ''; };
async function gotVk(y, live) {
  if (y.t === 'vq') { if (box.vt && K.g > 0) { delete box.vt; await saveBox(); if (live()) vkTick(); } return; }
  const nk0 = K.kr.nk; if (!vkOk(y) || y.g <= K.g || (nk0 && nk0.g >= y.g && !(vsS() && y.g === st.vg.g && nk0.lid !== st.vg.lid)) || (vsS() && st.vg.g === y.g && st.vg.lid !== y.lid)) return;
  await krSet(kr => { kr.nk = { g: y.g, lid: y.lid, vpk: y.vpk, mk2: y.mk2, lp: y.lp ? 1 : 0, ring: y.ring.map(r => ({ e: r.e })) }; }); if (live() && !VK && !view.pg && view.tab === 'vt' && !K.opn && !(q('#p1') && q('#p1').value)) { view.vg = 0; paint(); }
}
/* 다른 기기의 자료함을 비밀번호로 열어 내 것으로 받음. 이 기기에만 있던 자료는 새 열쇠로 다시 잠가 함께 둠 */
async function vkJoin(pw, via) {
  await loadPq(); const k = K, n = nkOf(); if (!n) return false; if (k.vpk && !VK && !via) throw new Error('자료함이 잠겼어요 · 다시 해 주세요');
  let old = VK ? [VK.xs.slice()] : []; const wipe0 = () => old.forEach(x => x.fill(0)); if (VK) old.push(...await ringOf(old[0], k.kr.ring));   /* 이 기기의 옛 열쇠: 기다리기 전에 베껴 둠 */
  /* 그 사이 열쇠가 또 바뀌었으면 받아 둔 것을 버리고 다시 부탁 */
  const sv = await H.call({ op: 'vk', z: 1, g: k.g || 0, lid: k.lid || '' }); if (K !== k) return false; if (sv.g !== n.g || sv.lid !== n.lid) { await krSet(kr => { delete kr.nk; }); vkQ = ''; wipe0(); refresh(); throw new Error('자료함 열쇠가 또 바뀌었어요 · 조금 뒤 다시 해 주세요'); }
  const S = await lkHalf(n.lid, pw), vpk = unb64(n.vpk); let xs, rf; try { xs = await unseal(await aes(S), unb64(n.mk2), 'v2|' + k.acc); rf = k.rl ? await rlFall(S, k.rl.L, n.lid) : null; } finally { S.fill(0); }
  if (b64(await vPub(xs)) !== n.vpk) { xs.fill(0); await krSet(kr => { delete kr.nk; }); throw new Error('다른 기기에서 받은 자료함이 맞지 않아요 · 쓰던 기기에서 앱을 다시 열어 주세요'); }
  if (via && !VK) {   /* 이 기기의 옛 비밀번호로는 못 여는 때: 새 열쇠의 고리에서 이 기기의 옛 열쇠를 찾아 엶 */
    const mine = b64(k.vpk); for (const x of await ringOf(xs, n.ring)) { if (!old.length && b64(await vPub(x)) === mine) old = [x]; else x.fill(0); } if (!old.length || K !== k) { xs.fill(0); return K === k ? 0 : false; }   /* 0: 비밀번호는 맞지만 이 기기의 옛 열쇠가 그 안에 없음 */ await loadVault(old[0].slice()); if (K !== k || !VK) { xs.fill(0); wipe0(); return false; } old.push(...await ringOf(old[0], k.kr.ring));
  }
  const had = k.bio, rc = !!k.lid && k.lid !== n.lid && rcHas(), first = !k.vpk, weak = pwBad(pw) ? 1 : rawHit ? 2 : 0; if (K !== k) { xs.fill(0); wipe0(); return false; }
  const nr = await ringOf(xs, n.ring), eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]), one = old.filter((a, i) => !eq(a, xs) && !nr.some(b => eq(a, b)) && old.findIndex(b => eq(a, b)) === i); if (K !== k) { xs.fill(0); wipe0(); nr.forEach(x => x.fill(0)); return false; }
  const ring = [...await ringMk(xs, one), ...n.ring].slice(0, 50); nr.forEach(x => x.fill(0)); const va = k.g > 0 ? 0 : now1(); wipe0();   /* va: 따로 쓰던 자료함을 처음 합칠 때는 지금 담은 것으로 침 (합치기 전에 다른 기기에서 지운 기록이 이 기기의 것을 지우지 않게) */
  await putV(k, { id: n.lid, pw, vpk, mk2: unb64(n.mk2), xs, rf, g: n.g, ring, va }); if (K !== k || !VK) return false; k.weak = weak; if (first) await loadVault(VK.xs.slice()); else if (k.vbad) await loadVault(VK.xs.slice()); if (K !== k || !VK) return false;
  if (rc) { box.rcx = 1; await saveBox(); } try { await rotate(); } catch (e) { } if (had) await bioRenew(pw); vkS = ''; vkTick(); return true;
}
/* 비밀번호로 연 바로 뒤: 받아 둔 새 열쇠로 옮기거나, 바꿀 까닭이 있으면 새 열쇠를 만듦 */
async function vkTurn(pw) {
  const k = K; if (k.weak || !VK || fol) return;
  /* 앱을 켜자마자 열었으면 서버의 답과 내 판 알리기를 잠깐 기다림 */
  for (let i = 0; i < 25; i++) { if (st && !st.cached && !st.vg) return; const me = vsS() && st.devs.find(d => d.id === st.dv); if (me && me.vz) break; if (me) vkTick(); await new Promise(f => setTimeout(f, 200)); if (K !== k || !VK) return; }
  if (!vsS()) return; await vgFix(); if (K !== k || !VK) return;
  if (nkOf() && !(box.nkx === nkOf().lid && !vsHas())) {   /* 1.26.2 그 자료함을 가진 기기가 이제 없으면 기다리지 않고 이 기기의 것으로 새로 시작 */ const L = nkOf().lid; if (box.nkx === L) return; try { if (!await vkJoin(pw)) return; } catch (e) { if (K === k && (e.lk === 'pw' || e.lk === 'wait')) { box.nkx = L; await saveBox(); if (K !== k || !VK || vsHas()) return; } else return; }   /* 1.26.3 그 자료함을 가진 기기가 이제 없으면 두 번 열지 않아도 바로 아래로 */ if (K !== k || !VK || k.weak) return; }
  if (vsHas() && st.vg.g > k.g) return; const row = lkRow(k.lid) || {}, D = st.devs.map(d => d.id);
  if (!(k.g < st.vg.g ? 1 : k.g === 0 ? vsOn() : (k.ls && row.s && row.s !== k.ls) || st.vg.c || (k.vd || []).some(d => !D.includes(d)))) return;
  const rc = rcHas(); try { await relock(pw); if (rc && K === k) { box.rcx = 1; await saveBox(); } vkS = ''; vkTick(); } catch (e) { const m = (e && e.message) || ''; if (/^gen:/.test(m)) refresh(); else if (/^full:/.test(m)) toast(errT(e)); }
}
async function split(pw) {
  await loadPq(); const k = K, id = 'k' + hex(rnd(16)), S = rnd(32), xs = rnd(32), vpk = await vPub(xs), mk2 = await seal(await aes(S), xs, 'v2|' + k.acc), n = await lkMake(id, pw, S), rf = k.rl ? await rlFall(S, k.rl.L, id) : null; S.fill(0);
  const G = vsG(), V = G ? st.vg.g : 0, ring = VK && G ? await ringMk(xs, [VK.xs, ...await ringOf(VK.xs, k.kr.ring)]) : [];
  const s = await H.call(Object.assign({ op: 'lk', a: 'set', id }, n, G ? { g: V } : {})); if (K !== k) return; if (s.vg) st.vg = s.vg; if (s.lk) st.lk = s.lk; if (k.vpk && !VK) throw new Error('자료함이 잠겼어요 · 다시 해 주세요');   /* 잠긴 채로 옮기면 자료를 잃으므로 멈춤 */
  await putV(k, { id, pw, vpk, mk2, xs, rf, g: G ? V + 1 : 0, ring });
}
/* 이 기기의 자료함을 통째로 새 열쇠로: 한 번의 저장으로 모두 바뀌거나 아무것도 안 바뀜 */
async function putV(k, { id, pw, vpk, mk2, xs, rf, g, ring, va }) {
  const open0 = !!VK, chk = () => { if (k.vpk && !VK) { xs.fill(0); throw new Error('자료함이 잠겼어요 · 다시 해 주세요'); } }; chk();   /* 잠긴 채로 옮기면 자료를 잃으므로 멈춤 */
  const J = new Map(), ls = (lkRow(id) || {}).s || '', vd = g && st.devs ? st.devs.map(d => d.id) : null, L = [...items.values()].filter(o => o.v || o.sm), out = [], was = L.filter(o => !o.h && !o.sm);
  const jv = o => JSON.stringify(o.sm ? o : Object.assign({}, o, { h: 1 })), ed = new Set(); if (va) for (const o of L) if (!o.sm) o.va = va;
  for (const o of L) { const x = k.acc + ':' + o.id, j = jv(o); J.set(o.id, j); out.push({ k: x, a: k.acc, x: 0, p: o.sm ? 2 : 1, e: await sealV(vpk, te.encode(j), x) }); } if (K !== k) return; chk();
  await krSet(kr => { kr.mk2 = b64(mk2); kr.ring = ring; if (kr.nk && kr.nk.g <= g) delete kr.nk; }, (t, y) => { for (const x of ['mk', 'salt', 'it', 'fails', 'until']) delete y[x]; Object.assign(y, { vpk, lid: id, pin: PIN.test(pw) ? 1 : 0, lp: pwBad(pw) ? 0 : 1, g, ls, vd }); if (rf && y.rl) Object.assign(y.rl, { f: rf, lid: id }); for (const r of out) { const z = t.objectStore('i').getKey(r.k); z.onsuccess = () => { if (z.result !== undefined) t.objectStore('i').put(r); }; } });   /* 그 사이 지운 것은 되살리지 않음 */
  if (K !== k) { xs.fill(0); return; } if (VK) VK.xs.fill(0); k.vpk = vpk; k.lid = id; k.lp = pwBad(pw) ? 0 : 1; k.g = g; k.ls = ls; k.vd = vd; if (rf && k.rl) Object.assign(k.rl, { f: rf, lid: id }); if (open0 && !VK) { xs.fill(0); return; }   /* 적는 사이 잠겼으면 잠긴 채로 둠 */ VK = { xs };
  for (const o of was) { o.h = 1; keepRef(o); await note(keyOf(o), movedT(o)); } if (was.length) await saveBox();
  for (const o of [...items.values()]) { if (K !== k || !VK) return; if ((o.v || o.sm) && J.get(o.id) !== jv(o)) { ed.add(o.id); if (!o.sm) o.h = 1; await saveItem(o); } }   /* 옮기는 사이 새로 담았거나 바뀐 것 */
  if (g > 0) { for (const o of [...items.values()]) { if (K !== k) return; if (!(o.v && o.h) || ed.has(o.id)) continue; if (va) { await vmPut(o, 1 - Math.random()); if (K !== k) return; vmQ('iq', [o.id]); } else if (!(box.vi || {})[o.id]) await vmPut(o); } if (K === k) await saveBox(); }   /* 1.26.2 처음 합칠 때는 담은 때만 지금, 고친 때는 늘 가장 옛것(1.26.3): 양쪽에 다 있으면 쓰던 자료함의 폴더 · 별표 · 이름이 남음 */
}
const movedT = o => `${{ text: '글을', image: '사진을', audio: '음성을', video: '동영상을', pdf: 'PDF를', file: '파일을' }[o.kind]} 자료함으로 옮겼어요`;
/* 받은 보안 파일은 방이 없어질 때 잠긴 채로도 지울 수 있게 어느 방 것인지만 적어 둠 */
const keepRef = o => { if (sec(o) && !o.mine) (box.vr = box.vr || {})[o.id] = keyOf(o); };
const vmTomb = id => { if (vdOn() && !((box.tb || {})[id] > 0)) { vdPut([[id, now1()]]); vmQ('tq', [id]); } };
async function dropLocked(id) { vmTomb(id); const k = K.acc + ':' + id; await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').delete(k); t.objectStore('b').delete(IDBKeyRange.bound(k + ':', k + ':\uffff')); }); items.delete(id); thumbs.delete(id); tnail.delete(id); vids.delete(id); }
async function newVault(pw) {
  if (lkSrv()) { await split(pw); return; }
  const k = K, xs = rnd(32), vpk = await vPub(xs), w = await lockWith({ k: k.acc }, pw, xs); if (K !== k) return;
  await updA(k.acc, a => { Object.assign(a, w, { vpk }); }); k.vpk = vpk; VK = { xs };
  for (const o of [...items.values()]) if (o.v && o.h) await saveItem(o);
}
async function loadVault(xs) {
  const k = K, m = [], re = []; let nb = 0, R = null; if (!k) return; const sk = k.vpk.length > 32 ? (await vKem(xs)).secretKey : null; for (const r of await recs(k.acc)) if (r.p) try { m.push(JSON.parse(td.decode(await unsealV(xs, sk, k.vpk, r.e, r.k)))); } catch (e) { let ok = 0; if (!R) { R = []; for (const x of await ringOf(xs, k.kr.ring)) R.push({ x, p: await vPub(x), s: (await vKem(x)).secretKey }); } for (const o of R) try { const y = JSON.parse(td.decode(await unsealV(o.x, o.s, o.p, r.e, r.k))); m.push(y); re.push(y.id); ok = 1; break; } catch (e) { } if (!ok) nb++; }
  if (K !== k) { xs.fill(0); return; } VK = { xs }; k.vbad = nb;   /* 1.26.0 열리지 않은 자료의 수: 지우지 않고 목록에 알림 */ for (const o of m) { items.set(o.id, o); vids.delete(o.id); } for (const o of m) if (secGone(o)) await dropItem(o.id);
  for (const id of re) { const o = items.get(id); if (K !== k || !VK) return; if (o && ((o.v && o.h) || o.sm)) await saveItem(o); }   /* 1.26.2 열쇠가 바뀐 바로 뒤 잠겨 옛 열쇠로 남은 것: 지금 열쇠로 다시 잠가 다른 기기에도 보냄 */
}
async function openHalf(k, S) { await loadPq(); if (K !== k) return; let xs; try { xs = await unseal(await aes(S), unb64(k.kr.mk2), 'v2|' + k.acc); } finally { S.fill(0); } await loadVault(xs); }
/* 여는 중에는 (약한 비밀번호인지 정해지기 전) 목록을 그리지 않음 */
async function unlock(pw) { const k = K; k.opn = 1; try { await unlock1(pw); } finally { k.opn = 0; } }
const nkNew = () => Object.assign(new Error('새 비밀번호는 맞아요. 이 기기는 쓰던 비밀번호로 먼저 연 뒤 [맞추기]에 새 비밀번호를 넣어 주세요'), { lk: 'new' }), nkH = async (lid, pw) => hex(await sha(te.encode(lid + '|' + pw)));
async function unlock1(pw) {
  const k = K; rawHit = 0; if (k.lid) {
    if (k.nkm && nkOf() && k.nkm === await nkH(nkOf().lid, pw)) throw nkNew();   /* 1.26.2 이미 확인한 새 비밀번호를 다시 넣음: 서버에 묻지 않아 틀린 횟수가 안 쌓임. 이 표시는 저장하지 않음 */
    let S0; try { S0 = await lkHalf(k.lid, pw); } catch (e) {   /* 다른 기기에서 복구 번호로 새 비밀번호를 만든 뒤: 새 자물쇠에 한 번 넣어 봄 */
      if (!(e.lk === 'pw' || e.lk === 'gone') || !(k.g > 0) || !nkOf()) throw e; rawHit = 0; let y = false; try { y = await vkJoin(pw, 1); } catch (x) { if (!x.lk) throw x; } rawHit = 0; if (K !== k) return; if (y === 0 && nkOf()) { k.nkm = await nkH(nkOf().lid, pw); throw nkNew(); } if (!y) throw e; if (VK && !k.weak) await vkTurn(pw); return; }
    await openHalf(k, S0); if (K !== k || !VK) return;
    k.weak = pwBad(pw) ? 1 : rawHit ? 2 : 0; rawHit = 0; if (!k.weak && !k.lp && !st.cached && !st.other) try { await relock(pw); } catch (e) { } if (K === k && VK) await vkTurn(pw);   /* 웹에서 긴 비밀번호로 바꾼 뒤 처음 열 때 열쇠도 새것으로 */
    return;
  }
  await loadVault((await checkPin(pw, 'vk|')).raw); if (K === k && VK && lkSrv() && !st.cached && !st.other) try { await split(pw); if (K === k && pwBad(pw)) k.weak = 1; else if (K === k && VK) await vkTurn(pw); } catch (e) { }   /* 옛 자료함은 한 번 열 때 새 방식으로. 안 되면 다음에 */
}
/* 웹이나 휴대폰에서 비밀번호 바꾸기: 서버의 반쪽만 새 비밀번호로 다시 잠금 */
async function lkChange(id, oldPw, pw) { const S = await lkHalf(id, oldPw, 1), n = await lkMake(id, pw, S); S.fill(0); const s = (await lkCall(id, oldPw, 'chg', { s2: n.s, au2: n.au, w2: n.w })).r; if (st && s.lk) st.lk = s.lk; return s; }
function lockVault() { rawOf.clear(); vtL = []; vtR = []; vIx = new WeakMap();
  if (!VK) return; VK.xs.fill(0); VK = null;
  const my = view.k && isMs(view.k) ? view.k : view.pg === 'item' && (items.get(view.id) || {}).sm ? items.get(view.id).room : '';
  for (const o of [...items.values()]) if ((o.v && o.h) || o.sm) { items.delete(o.id); thumbs.delete(o.id); tnail.delete(o.id); if (!o.sm) vids.add(o.id); }
  root.querySelectorAll('.dlg [data-no]').forEach(d => d.click());
  if (my) { go({ tab: 'vt' }); myGo = my; myNote(); } else if (view.pg === 'item' ? !items.has(view.id) || !(view.bk && view.bk.pg) : !view.pg && view.tab === 'vt') go({ tab: 'vt' });
}
async function rekey(oldPw, pw) { if (K.lid) { try { await lkChange(K.lid, oldPw, pw); } catch (e) { throw e.lk === 'pw' ? new Error('지금 ' + e.message) : e; } K.weak = 0; return bioRenew(pw); } let c; try { c = await checkPin(oldPw, 'vk|'); } catch (e) { throw new Error(/^비밀번호가/.test(e.message) ? '지금 ' + e.message : e.message); } const w = await lockWith({ k: K.acc }, pw, c.raw); c.raw.fill(0); await updA(K.acc, a => { Object.assign(a, w); }); }
/* 자료함 비밀번호를 잊었을 때: 자료함에만 있는 자료를 버리고 비밀번호를 새로 만듦. 공부방은 그대로 */
async function forgotV() {
  if (!await ask({ title: '자료함을 비우고 새로 만들까요?', text: '자료함에만 있는 자료는 모두 지워지고 되돌릴 수 없어요.' + (myL().some(isMs) ? ' 보안으로 만든 나와의 대화도 함께 지워져요.' : '') + ' 대화방의 글과 자료는 그대로 있어요.', ok: '비우고 새로 만들기' })) return;
  if (await ask({ title: '정말 비울까요?', text: '확인을 위해 \'비우기\'라고 적어 주세요.', input: '', ok: '비우기' }) !== '비우기' || !K) { toast('그대로 두었어요'); return; }
  const wb = q('[data-act=wipeV]'), wt = wb && wb.textContent, wx = () => { if (wb) { wb.disabled = false; wb.textContent = wt; } const e = root && q('.ts'); if (e && /^비우는 중/.test(e.textContent)) e.hidden = true; }; if (wb) { wb.disabled = true; wb.textContent = '비우는 중이에요…'; } toast('비우는 중이에요 · 앱을 닫지 마세요'); clearTimeout(tsT);   /* 1.26.3 서버의 답을 기다리는 동안 보임 */
  try { await wipe1(); } finally { wx(); }
}
/* 자료함을 비우면 보안으로 만든 나와의 대화도 지움 (보통 것은 그대로) */
async function myWipe() {
  const acc = K.acc, L = myL().filter(isMs), I = (await recs(acc)).filter(r => r.p === 2).map(r => r.k); for (const o of [...items.values()]) if (o.sm) { items.delete(o.id); thumbs.delete(o.id); tnail.delete(o.id); }
  if (I.length) await tx(['i', 'b'], 'readwrite', t => { for (const k of I) { t.objectStore('i').delete(k); t.objectStore('b').delete(IDBKeyRange.bound(k + ':', k + ':\uffff')); } }); if (!L.length) return; for (const k of L) myForget(k); await saveBox();
}
const myForget = k => { dftX(k); for (const x of ['my', 'bm', 'pn', 'pf', 'arc', 'um', ...NOQ]) if (box[x]) delete box[x][k]; };
async function wipe1() {
  { const k = K; if (vsS() && st.dv) try { await Promise.race([H.call({ op: 'vk', z: 1, g: 0, lid: '' }), wait(4000)]); } catch (e) { } if (K !== k) return; }   /* 1.26.2 비운다는 것을 지우기 전에 알림: 다른 기기가 이 기기를 가진 기기로 세지 않게. 못 알렸으면 아래와 다음에 켤 때의 vkTick 이 다시 */
  if (K.rl) await roomOff();   /* 대신 열어 줄 자료함 비밀번호가 없어지므로 */
  await myWipe(); const acc = K.acc; for (const o of [...items.values()]) if (o.v && !o.h) { o.v = 0; o.folder = ''; await saveItem(o); }
  await tx(['i', 'b'], 'readwrite', t => { for (const id of vids) { const k = acc + ':' + id; t.objectStore('i').delete(k); t.objectStore('b').delete(IDBKeyRange.bound(k + ':', k + ':\uffff')); } });
  await updA(acc, a => { for (const x of ['mk', 'salt', 'it', 'pin', 'vpk', 'fails', 'until', 'lid', 'lp', 'g', 'ls', 'vd', 'bio', 'bioNo', 'hint']) delete a[x]; }); await dropBio(K.bio); K.g = 0; K.ls = ''; K.vd = null; vkS = ''; delete box.rcx; delete box.nkx; K.bio = null; K.bioNo = K.lp = K.weak = 0; vids = new Set(); K.vpk = null; K.lid = ''; box.vr = {}; box.folders = []; for (const x of ['vi', 'iq', 'vw', 'vp', 'vm', 'vn', 'vo', 'va', 'fx', 'fq', 'hz', 'vfull', 'tb', 'tq', 'vdp', 'vd1']) delete box[x]; await rotate(kr => { kr.mk2 = ''; delete kr.ring; }); vkS = ''; go({ tab: 'vt' }); vkTick();
}
/* 받았지만 아직 안 본 글·자료 수 */
const muted = k => !!(box && box.mute[k]);
/* 1.19 방 알림 네 단계. box.mute 는 그대로 '모두가 아닌 방'(옛 화면 · 옛 서버는 이것만 보고 조용히 둠), 자세한 것은 box.nl[k] = { l 1 필요한 글만 · 2 모아서 한 번 · 3 끔, p 꼭 알릴 사람, s 고른 적 있음, t 바꾼 때, w 1 · 2 로 들어간 때 }. nl 이 없는 꺼진 방 = 끔 (전부터 꺼 둔 방이 갑자기 울리지 않게) */
const LV = ['모두', '나에게 필요한 글만', '모아서 한 번', '끔'], alSrv = () => !!(st && st.al), nlOf = k => (box && box.nl && box.nl[k]) || {}, lvOf = k => !muted(k) ? 0 : [1, 2].includes(nlOf(k).l) ? nlOf(k).l : 3;
const nlPut = (k, x) => { const z = nlOf(k), o = Object.assign({ l: 0, p: [], s: 0 }, z, x), t = Date.now() + ((st && st.off) || 0), q = l => l === 1 || l === 2; box.nl[k] = { l: o.l, p: o.p, s: o.s ? 1 : 0, t, w: !q(o.l) ? 0 : q(z.l) ? z.w || 0 : t }; }, awOf = () => box.aw == null ? 30 : box.aw, awT = () => awOf() === 60 ? '1시간' : awOf() + '분', awS1 = () => awOf() ? ` 내가 글을 쓰면 ${awT()} 동안은 새 글도 모두 알려 드려요.` : '';
/* 이 사람이 나를 불러도 알리지 않기 (상대는 모름) */
const xaOf = c => !!(box && box.xa && box.xa[c]);
const alOn = k => alSrv() && isG(k);
/* 1.16.0 보관함: 새 글이 오면 목록으로 돌아옴 (알림을 끈 방이나 '그대로 두기'를 켠 때는 남음) */
const inArc = k => { const a = box && box.arc && box.arc[k]; return !!a && (!!box.arcK || muted(k) || !inRoom(k).some(o => !o.mine && !hid(o) && o.kind !== 'sys' && o.at > a)); };
/* 1.17.0 방 고정(목록 맨 위) · 안 읽음으로 표시: 이 회원의 기기끼리만 맞추고 서버는 모름 */
const pfd = k => !!(box && box.pf && box.pf[k]), umk = k => !!(box && box.um && box.um[k]);
/* 조용한 방: 알림을 끈 방이 저절로 모이는 자리 (따로 적어 두는 것 없이 알림 끔 하나로 정해짐 · 내 기기끼리 이미 맞춰짐) */
const qui = k => muted(k) && !pfd(k) && !isInv(k) && !inArc(k);
/* 방 밖에서도 보이는 표시: 보안 · 하루 */
const rmk = k => (srOf(k) || isMs(k) ? `<i class="rmk">${ic('lockS')}보안</i>` : '') + (ttlOf(k) ? '<i class="rmk dy" role="img" aria-label="하루 뒤 지우는 방">하루</i>' : '');
/* 쓰다 만 글: 이 기기에만 잠가 둠. 보안 대화방 것은 저장하지 않고 켜져 있는 동안만 기억 */
let dftS = new Map(), dfT = 0;
const dftOf = k => dftS.get(k) || (box && box.dft && box.dft[k]) || '';
function dftPut(k, t) {
  t = String(t || ''); if (!t.trim()) t = ''; if (!K || !box || !k || dftOf(k) === t) return; if (srOf(k) || isMs(k)) { if (t) dftS.set(k, t); else dftS.delete(k); return; }
  box.dft = box.dft || {}; if (t) box.dft[k] = t; else delete box.dft[k]; saveBox().catch(() => { });
}
/* 쓰는 칸에 글 남기기: 그 방 화면이 뒤에 열려 있으면(정보 · 사진 보기에서 돌아올 때) 그 화면의 글에도 이어 붙임 */
const dftAdd = (k, x) => { let w = null; for (let v = view, i = 0; v && i < 4 && !w; v = v.bk, i++) if (v.pg === 'room' && v.k === k) w = v; const a = (w ? w.edm ? w.tx0 : w.text : '') || dftOf(k), y = ((a ? a + '\n' : '') + x).slice(0, TEXT_MAX).replace(/[\ud800-\udbff]$/, ''); if (w) { if (w.edm) w.tx0 = y; else w.text = y; w.dfx = 0; } dftPut(k, y); };
const dftEnd = v => { clearTimeout(dfT); if (K && v && v.pg === 'room' && !v.edm && !v.dfx) { if ((v.cx || v.ap) && (v.text || '').trim()) dfC.set(v.k, { cx: v.cx, ap: v.ap }); else dfC.delete(v.k); } if (K && v && v.pg === 'room' && !v.dfx) dftPut(v.k, v.edm ? v.tx0 : v.text); }, dftSoon = () => { const v = view, k0 = K; clearTimeout(dfT); dfT = setTimeout(() => { if (K === k0 && view === v) dftEnd(v); }, 700); };
const dftX = k => { outQ = outQ.filter(x => x.k !== k || !x.bad); oqSoon(); dftS.delete(k); if (box.dft) delete box.dft[k]; if (box.um) delete box.um[k]; for (let v = view, i = 0; v && i < 4; v = v.bk, i++) if (v.pg === 'room' && v.k === k) { v.text = ''; v.edm = ''; v.dfx = 1; } };
const localN = () => [...items.values()].filter(o => !o.mine && !o.h && !o.sn && wn(o) && !hid(o)).length;
const keepN = () => { if (K && !fol) putA({ k: K.acc + ':n', n: localN(), m: Object.keys(box.mute), h: holdC(), ...(dkt() ? { pu: box.pu || {}, nc: Object.keys(box.nc) } : {}) }).catch(() => { }); };
/* r: 서버가 센 것 { n, k: 방마다 몇 개 } · 알림을 끈 방은 빼고 셈 */
async function showN(r) { let m = 0, off = [], pu = K && box ? box.pu : null; try { const a = K ? null : (await getA(await accId() + ':n')) || {}; m = K ? localN() : a.n || 0; off = K ? Object.keys(box.mute) : a.m || []; if (!K) pu = a.pu; if (!r.lo) r = Object.assign({}, r, { n: Math.max(0, (r.n || 0) - (K ? holdC() : a.h || 0)) }); } catch (e) { } bdL = m; const n = Math.max(0, (r.n || 0) - off.reduce((x, k) => x + ((r.k || {})[k] || 0), 0)) + m; H.badge(n); dkN(n, pu); }
function lock() { tyEnd(); tyM.clear(); clearTimeout(tyT); { const e = root && q('#tyl'); if (e) { e.hidden = true; e.innerHTML = ''; } } fcWeb(0); if (callOn()) VaultCall.end(); fols = 0; rawOf.clear(); vtL = []; vtR = []; vIx = new WeakMap();
  keepN();
  gotOut(); epoch++; stopRec(true); freeUrls(); if (K) { K.xs.fill(0); K.ks.fill(0); if (K.rl) K.rl.L.fill(0); } if (VK) VK.xs.fill(0); VK = null; vids = new Set();
  stopCut(); K = null; secOff = 0; box = null; st = null; items = new Map(); chg = {}; bad = {}; busy = ''; joinRun = farT = ''; farOn = farI = 0; outQ = []; linkRun = hereRun = 0; sending = null; thumbs = new Map(); tnail = new Map(); dftS = new Map(); dfC.clear(); clearTimeout(dfT); faces = new Map(); profK = ''; inq = new Map(); gotS = new Set(); doneQ = new Set(); gotL = []; clearTimeout(gotT); tailP = Promise.resolve(); logKey = barMode = ''; lost = []; clearTimeout(rdT); clearTimeout(synT); hold = new Map(); hqRun = 0; pairX(); askX(); askR = null; clearTimeout(askT); askSkip.clear(); camX(); view = first1();
}
let boxQ = Promise.resolve();
function saveBox() { shSoon(); if (fol) { const P = diffB(bxB, box, [], []); if (!P.length) return Promise.resolve(); bxB = cl(box); return rpc('box', cl(P)); } folPush(); synSoon(); const k = K, b = te.encode(JSON.stringify(box)); return (boxQ = boxQ.catch(() => { }).then(async () => { const e = await seal(k.mk, b, 'box|' + k.acc); await updA(k.acc, a => { a.box = e; }); })); }
/* parts 가 없으면 이미 있는 것을 고치는 것: 그 사이 지워졌으면 되살리지 않음. x = 하루 뒤 지울 때 (잠겨 있어도 지울 수 있게 시각만 그대로 적음) */
/* 받는 중인 조각: 오는 대로 '계정:~번호:지문:차례' 에 잠긴 채 적어 두고, 다 받으면 글 줄과 한 묶음으로 제자리에 옮김. 파일 열쇠는 적지 않으므로 이것만으로는 못 엶 */
const sgK = (id, p) => K.acc + ':~' + id + ':' + p + ':', sgR = a => IDBKeyRange.bound(a, a + '\uffff'), sgAll = a => tx(['b'], 'readonly', t => t.objectStore('b').getAllKeys(sgR(a)));
/* 옮기기: 한 조각씩 제자리로 옮기며 임시 조각은 바로 지움 (같은 파일이 두 벌이 되지 않게). 옮기는 동안 '…:m' 에 어디로 옮기는지 적어 두어, 사이에 꺼져도 다시 이어짐.
   글 줄은 조각이 모두 있는지 같은 묶음 안에서 센 뒤에만 적음 (rowP). L: { from, n, id 글 번호, mv 이미 옮긴 차례, ok 아직 받아도 되는지 } · keep 이면 베끼기만 */
const NOSV = '받은 자료를 저장하지 못했어요', svN = new Map(), svOn = (L, d) => { if (!L || !L.id) return; const n = (svN.get(L.id) || 0) + d; if (n > 0) svN.set(L.id, n); else svN.delete(L.id); };
async function mvP(k, acc, L, ep) {
  if (!L || Array.isArray(L)) return 1; const live = () => ep === epoch && (!L.ok || L.ok());
  for (let i = 0; i < L.n; i++) {
    let e = 0; await tx(['b'], 'readwrite', t => {
      if (!live()) { e = 2; return; } const b = t.objectStore('b'), q = b.get(L.from + i); if (!i && !L.keep) b.put({ k: L.from + 'm', a: acc, to: k });
      q.onsuccess = () => { const r = q.result; if (r) { b.put({ k: k + ':' + i, a: acc, d: r.d }); if (!L.keep) b.delete(L.from + i); return; } if (!L.mv || !L.mv.has(i)) { e = 1; return; } const c = b.getKey(k + ':' + i); c.onsuccess = () => { if (c.result === undefined) e = 1; }; };
    }); if (e === 2) return 0; if (e) throw new Error(NOSV);
  }
  return 1;
}
/* 줄 적기(put)와 조각을 한 묶음에. 1 적음 · 0 그 사이 받을 수 없게 됨 · 모자라면 오류 (다음에 모자란 것만 다시 받음) */
async function rowP(k, acc, L, ep, put) {
  let e = 0; await tx(['i', 'b'], 'readwrite', t => {
    const b = t.objectStore('b'); if (!L || Array.isArray(L)) { put(t); (L || []).forEach((d, i) => b.put({ k: k + ':' + i, a: acc, d })); return; }
    const q = b.getAllKeys(sgR(k + ':')); q.onsuccess = () => { if (ep !== epoch || (L.ok && !L.ok())) { e = 2; return; } const S = new Set(q.result); for (let i = 0; i < L.n; i++) if (!S.has(k + ':' + i)) { e = 1; return; } put(t); if (!L.keep) b.delete(sgR(L.from)); };
  }); if (e === 1) throw new Error(NOSV); return e ? 0 : 1;
}
/* 서버에 없는 것의 조각은 지움 (지워졌거나, 7일이 지났거나, 방에서 나온 것). 목록은 부를 때의 것이 아니라 지우는 순간의 것을 봄: 그 사이 새로 온 것 · 받는 중인 것 · 저장 중인 것은 건드리지 않음 */
async function sgClean(live) {
  const a = K.acc + ':~', idOf = k => k.slice(a.length).split(':')[0], on = id => !st || !st.inbox || st.inbox.some(m => m.id === id) || inq.has(id) || svN.has(id), L = await sgAll(a); if (!live()) return;
  if (L.some(k => !on(idOf(k)))) await tx(['i', 'b'], 'readwrite', t => {
    if (!live()) return; const b = t.objectStore('b'), no = k => { const q = t.objectStore('i').getKey(k); q.onsuccess = () => { if (q.result === undefined) b.delete(sgR(k + ':')); }; };
    for (const k of L) if (!on(idOf(k))) { if (k.endsWith(':m')) { const q = b.get(k); q.onsuccess = () => { if (q.result && q.result.to) no(q.result.to); b.delete(k); }; } else b.delete(k); }
  });
  if (live()) for (const n of ['gb', 'gs']) for (const id in box[n] || {}) if (!on(id)) delete box[n][id];
}
async function saveItem(o, parts, vu) {
  const z = K, acc = K.acc, ep = epoch, k = acc + ':' + o.id, x = o.v ? 0 : o.ex || 0, p = o.sm ? 2 : o.v && o.h && K.vpk ? 1 : 0; if (o.sm && (!K.vpk || !isMs(o.room))) throw new Error('자료함이 없어서 저장하지 못했어요'); const d = te.encode(JSON.stringify(o)), R = p ? null : await roomKey(keyOf(o)); if (R) R.use++;
  let wo = 0; svOn(parts, 1); try {
  if (!await mvP(k, acc, parts, ep)) return; if (R && !R.key) throw new Error('보안 대화방은 인터넷에 연결되어야 쓸 수 있어요'); const e = p ? await sealV(K.vpk, d, k) : await seal(R.key, d, 'it|' + k); if (ep !== epoch || (!parts && !items.has(o.id))) return; if (R && R.s && !R.key) { if (parts) throw new Error('보안 대화방은 인터넷에 연결되어야 쓸 수 있어요'); return; }
  if (!await rowP(k, acc, parts, ep, t => t.objectStore('i').put(R ? { k, a: acc, e, x, p, r: R.id } : { k, a: acc, e, x, p }))) return; wo = 1;
  if (ep !== epoch) return; if (p && !VK) { items.delete(o.id); thumbs.delete(o.id); tnail.delete(o.id); if (p === 1) vids.add(o.id); } else if (!(R && R.s && !R.key)) items.set(o.id, o); if (!(R && R.s) && !o.sm) itemW(o.id, o);
  } finally { svOn(parts, -1); if (R) R.use--; if (!wo && parts && parts.keep) tx(['i', 'b'], 'readwrite', t => { const q = t.objectStore('i').getKey(k); q.onsuccess = () => { if (q.result === undefined) t.objectStore('b').delete(sgR(k + ':')); }; }).catch(() => { }); }
  if (p === 1 && K === z) await vmPut(o, vu);
  if (R && K === z && items.has(o.id) && z.rk.get(keyOf(o)) !== R) await saveItem(o);   /* 저장하는 사이 방 열쇠가 바뀌었으면 새 열쇠로 다시 */
}
/* 지우기 = 파일 열쇠가 든 기록과 암호문을 함께 없앰 */
async function dropItem(id) { const o = items.get(id); if (!o) return; if (o.v && o.h) vmTomb(id); const k = K.acc + ':' + id; await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').delete(k); for (let i = 0; i < o.n; i++) t.objectStore('b').delete(k + ':' + i); }); items.delete(id); thumbs.delete(id); tnail.delete(id); itemW(id); }
/* 하루 뒤 지우기: 자료함에 담은 것은 공부방에서만 빠짐 */
async function purge() { let n = 0; for (const o of [...items.values()]) if (o.ex && o.ex <= Date.now() && !o.h) { n++; if (o.v) { o.h = 1; await saveItem(o); } else await dropItem(o.id); } if (n) await prune(); return n; }
/* 잠긴 채로도 때가 지난 것은 없앰 */
function purgeLocked(acc) { return tx(['i', 'b'], 'readwrite', t => { const q = t.objectStore('i').index('a').openCursor(acc), n = Date.now(); q.onsuccess = () => { const c = q.result; if (!c) return; const v = c.value; if (v.x && v.x <= n) { t.objectStore('b').delete(IDBKeyRange.bound(v.k + ':', v.k + ':\uffff')); c.delete(); } c.continue(); }; }); }
/* 공부방 안의 알림 줄 (내 기기에만) */
const joinT = (L, w) => `${nmL(L, 6)}${L.length > 6 ? '이' : '님이'} ${w ? '초대받았어요' : '들어왔어요'}`;
const noteJ = async (k, L, w) => {
  const l = inRoom(k).reduce((a, o) => !a || o.at >= a.at ? o : a, null);
  if (l && l.kind === 'sys' && Array.isArray(l.jn) && l.jw === (w ? 1 : 0) && Date.now() - l.at < 600000) { l.jn = [...l.jn, ...L].slice(0, 300); l.text = joinT(l.jn, w); await saveItem(l); return; }
  await note(k, joinT(L, w), 0, { jn: L, jw: w ? 1 : 0 });
};
const note = (k, text, at, x) => saveItem({ id: 's' + hex(rnd(16)), room: isG(k) ? k : '', f: isG(k) ? '' : k, name: '', kind: 'sys', text, at: at || Date.now(), size: 0, n: 0, mine: 0, v: 0, h: 0, sn: 1, rd: 1, rs: 1, dr: 0, ex: ttlOf(k) ? Date.now() + DAY : 0, ...(x || {}) }, []);

/* ---------- 서버와 맞추기 ---------- */
/* 지난번 목록(친구 · 공부방)을 이 기기에 잠가 두었다가, 다음에 열 때 서버 답을 기다리지 않고 먼저 그림 */
async function readSt() { try { const a = await getA(K.acc + ':s'); if (a) st = Object.assign(stOk(JSON.parse(td.decode(await unseal(K.mk, a.e, 'st|' + K.acc)))), { cached: 1 }); } catch (e) { } }
let stK = '';
async function keepSt(s) {
  const k = K, c = Object.assign({}, s, { inbox: [], delreq: [], sent: [], made: undefined, tok: undefined, on: s.on ? {} : undefined, rooms: s.rooms.map(g => Object.assign({}, g, { s: g.s ? 1 : g.s, on: undefined, ot: undefined })) }), t = JSON.stringify(Object.assign({}, c, { now: 0, off: 0, seen: 0 })); if (t === stK) return; stK = t;
  const e = await seal(k.mk, te.encode(JSON.stringify(c)), 'st|' + k.acc); if (K === k) await putA({ k: k.acc + ':s', e });
}
const dropSt = () => { stK = ''; return tx(['a'], 'readwrite', t => { t.objectStore('a').delete(K.acc + ':s'); }).catch(() => { }); };
/* 먼저 그린 목록으로는 서버에 아무 것도 하지 않음: 새로 확인한 뒤에 함 */
/* 1.10.0 서버 부름: 답이 없으면 끝없이 기다리지 않고, 두 번 해도 같은 부름은 끊겼을 때 저절로 다시 함.
   글(new)은 번호가 같으면 서버가 'bad id' 로 막으므로, 답만 끊긴 것이면 간 것으로 침 → 같은 글이 두 번 가지 않음 */
const isNet = e => /^(인터넷 연결|서버 (\d|연결|응답))/.test(errT(e)), REDO = { ttl: 1, hide: 1, prof: 1, face: 1, link: 1, inv: 1, delreq: 1, reg: 1, dev: 1, room: 2, state: 2, peek: 1, enter: 2, join: 2, got: 2, read: 1, new: 2, done: 2, sig: 2, sigs: 1 }, WAITS = { sig: 8000, sigs: 6000, part: 180000, get: 180000, repPart: 180000, new: 60000, done: 60000 };
const askAt = new WeakMap(); let lastMut = 0;   /* 상태를 물어본 때 · 내가 바꾼 답을 받은 때 */
/* 연결 기록: 끊긴 때 · 종류 · 걸린 시간만 (내용 · 이름 없음). 앱 정보에서 봄 */
/* 1.26.7b 동영상을 보낼 때 걸린 시간: 이 기기에만, 마지막 10번. 파일 이름 · 상대 · 방은 안 적음. [끝난 때, 원본 크기, 길이(초), 가로, 세로, 초당 장수, 줄인 시간, 그대로 옮김, 보낸 크기, 올린 시간, 저장한 시간] */
const vspH = () => { const L = ((box && box.vsp) || []).filter(Array.isArray), s = x => (x / 1000).toFixed(1) + '초'; return L.length ? `<details id="vsp"><summary>동영상을 보낼 때 걸린 시간 ${L.length}번</summary><small>이 기기에만 적어 두고 보내지 않아요. 마지막 10번까지예요.<br>${L.slice().reverse().map(x => `${new Date(x[0]).getMonth() + 1}/${new Date(x[0]).getDate()} ${hm(x[0])} · ${Math.floor(x[2] / 60)}분 ${x[2] % 60}초 · ${x[3]}×${x[4]} · 초당 ${x[5]}장 · ${mb(x[1])} → ${mb(x[8])} · ${x[7] ? '그대로 옮기기' : '줄이기'} ${s(x[6])} · 올리기 ${s(x[9])} · 저장 ${s(x[10])}`).join('<br>')}</small></details>` : ''; };
const NETK = 'mnm-net', netL = () => { try { const a = JSON.parse(localStorage.getItem(NETK) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
function netW(op, ms, ok) { if (/^sig/.test(op)) return;   /* 비공개 전화는 흔적을 안 남김 */ try { localStorage.setItem(NETK, JSON.stringify([...netL(), [Date.now(), op, ms, navigator.onLine === false ? 0 : 1, lw ? 1 : 0, ok]].slice(-12))); } catch (e) { } }
/* 1.18.10 공개 열쇠는 한 번 받으면 기억해 두고(열쇠 번호가 바뀌면 새로 받음), 서버에는 '이미 아는 것은 빼고' 라고 부탁함 (서버 1.9.4 · 50명 방이면 목록 한 번에 80KB 가 줄어듦). 옛 서버는 이 부탁을 모르고 전처럼 모두 줌 */
const kc = new Map(), kEach = (v, f) => { for (const s of [v, v && v.s]) if (s && Array.isArray(s.rooms)) { (s.friends || []).forEach(f); s.rooms.forEach(g => (g.mem || []).forEach(f)); } };
const kSet = m => { if (m && m.pk && m.c && m.kv) kc.set(m.c, { v: +m.kv, k: m.pk }); };
async function kNet(b) {
  if (b.op === 'where') return lNet(b); if (!kc.size && st) kEach(st, kSet);
  const v = await lNet(kc.size ? Object.assign({}, b, { kl: 1 }) : b), miss = () => { const L = new Set(); kEach(v, m => { if (!m) return; if (!m.px) { kSet(m); return; } const x = kc.get(m.c); if (x && x.v === +m.kv) { m.pk = x.k; delete m.px; } else L.add(m.c); }); return [...L]; };
  let L = miss(); for (let i = 0; L.length && i < 2; i++) { kEach(await lNet(Object.assign({ op: 'state', dv: b.dv, fr: 0 }, i ? {} : { kl: 1, kw: L })), kSet); L = miss(); }   /* 처음 보는 사람 · 열쇠가 바뀐 사람 것만 다시 물음 */
  if (L.length) throw new Error('서버 응답이 맞지 않아요 · 다시 해 주세요'); return v;
}
async function callR(raw, b0) {
  const had = b0.op === 'room' && st && st.rooms ? st.rooms.map(g => g.r) : null;
  const b = Object.assign({}, b0), op = b.op, q0 = Date.now(); if (op !== 'where') { const d = await dvOf(); b.dv = d.id + '.' + d.t; if (op === 'state' || op === 'n') b.fr = seeAny() ? 1 : 0; }
  for (let i = 0; ; i++) {
    const a0 = Date.now(); let t = 0; try { const v = await Promise.race([raw(b), new Promise((_, no) => { t = setTimeout(() => no(new Error('인터넷 연결이 느려서 답을 받지 못했어요 · 다시 해 주세요')), b.d ? 180000 : b.hz ? 8000 : WAITS[op] || 30000); })]); if (v && (v.rooms || v.friends || v.reg != null)) stOk(v); if (v && v.s && typeof v.s === 'object' && (v.s.rooms || v.s.friends)) stOk(v.s);   /* 1.22.8 서버 답은 모두 여기서 거른 뒤에 씀 */ if (v && v.reg != null && v.v) srvV = v.v; if (v && v.s && v.s.rooms) askAt.set(v.s, q0); if (v && v.rooms) { if (op === 'state') askAt.set(v, q0); else lastMut = Date.now(); } if (secOff && op !== 'state' && K && Date.now() - secAt > 10000) { secAt = Date.now(); setTimeout(() => { if (K && secOff) refresh(); }, 50); } return v; }
    catch (e) {
      /* 번호는 겹칠 수 없게 길어서, 이미 있다는 것은 앞서 보낸 것이 닿았다는 뜻 (브라우저가 스스로 다시 보내는 때도 있음) */
      if (op === 'sig' && e.message === 'bad id') return { id: b.id, on: 0 };   /* 앞서 보낸 것이 닿았음 */
      if (op === 'new' && e.message === 'bad id') return { on: b.d ? 1 : 0, id: b.id, at: Date.now() + ((st && st.off) || 0) };
      if (op === 'done' && /^보내던 자료를 찾을 수/.test(e.message)) { let x = null; try { x = ((await raw({ op: 'state', dv: b.dv })).sent || []).find(y => y.id === b.id); } catch (z) { } if (x) return { id: b.id, at: x.at }; }
      if (!isNet(e) || i >= (REDO[op] || 0) || navigator.onLine === false) { if (isNet(e) && !['part', 'get', 'repPart'].includes(op)) lockSec(); if (isNet(e)) netW(op, Date.now() - a0, 0); throw e; } netW(op, Date.now() - a0, 1); await wait(800 * (i + 1));
      /* 방 만들기: 답만 끊긴 것이면 이미 만들어졌으므로 그 방을 씀 (두 개가 되지 않게) */
      if (op === 'room') { if (!had) throw e; let s = null; for (let j = 0; !s; j++) try { s = await raw({ op: 'state', dv: b.dv }); } catch (z) { if (!isNet(z) || j > 1) throw e; await wait(1000 * (j + 1)); } const g = (s.rooms || []).find(x => b.k ? x.r === 'g' + b.k : x.own === st.code && !had.includes(x.r)); if (g) return Object.assign(s, { made: g.r }); }
    } finally { clearTimeout(t); }
  }
}
/* 1.11.0 실시간 연결: 옛 서버가 '새 판으로 옮겼어요' 라고 답할 때만 켜짐 (그 전에는 부름이 하나도 늘지 않음).
   어느 서버를 쓸지는 옛 서버만 정함 → 연결이 안 된다고 옛 서버에 적는 일은 없음 (글이 두 곳으로 갈라지지 않게).
   연결이 막힌 곳에서는 같은 새 서버를 보통 부름(/call)으로 씀. 큰 파일은 늘 보통 부름으로 보내 글이 밀리지 않게 함 */
const L_MOVED = /^새 판으로 옮겼어요/, L_BACK = /^이전 서버로 돌아왔어요/, L_KEY = 'mnm-live', L_NET = () => new Error('서버 연결이 잠깐 끊겼어요 · 다시 해 주세요');
let lw = null, ls = null, lup = null, lask = null, lseq = 0, lwait = new Map(), lback = 500, lrx = 0, lhttp = 0, lseen = 0, ltm = 0, lraw = null, ndT = 0;
const lUrl = u => typeof u === 'string' && (/^wss:\/\/[a-z0-9-]+\.malnmal\.com$/.test(u) || (['localhost', '127.0.0.1'].includes(location.hostname) && /^ws:\/\/127\.0\.0\.1:\d+$/.test(u)));
const liveOn = () => !!ls && ls.readyState === 1;
/* 1.25.1 Vault.erase() 를 부른 뒤: 로그아웃하고 다음에 로그인할 때까지(또는 사용자가 대화방을 직접 열 때까지) 이 기기에 새로 적거나 서버에 새로 잇지 않음. e 지운 계정 · out 로그아웃을 봄 */
let erS = null; const erMail = () => String((H && H.email()) || '').trim().toLowerCase(), erOn = () => { if (!erS) return false; if (!erS.run) { if (!H || !H.ok() || !erMail()) { erS.out = 1; return true; } if (erS.out || erMail() !== erS.e) { erS = null; dvR = null; return false; } } return true; };
function lForget() { lw = null; lhttp = 0; lseen = 0; clearTimeout(ltm); try { localStorage.removeItem(L_KEY); } catch (e) { } if (ls) ls.mnmEnd(1); }
function lAsk(acc) {
  return lask || (lask = (async () => {
    const r = await lraw({ op: 'where' }); if (await accId() !== acc) throw L_NET(); if (r && r.old) { lForget(); return null; } if (!r || !r.k || !lUrl(r.u)) throw new Error('서버 연결 주소가 맞지 않아요 · 앱을 새로 열어 주세요');
    lw = { acc, u: r.u, k: r.k, l: r.l, x: Date.now() + r.l }; if (erOn()) { lw = null; throw L_NET(); } try { localStorage.setItem(L_KEY, JSON.stringify(lw)); } catch (e) { } return lw;
  })().finally(() => { lask = null; }));
}
async function lWhere(fresh) {
  if (erOn()) return null;
  const acc = await accId(); if (lw && lw.acc !== acc) lForget();
  if (!lw) { try { const o = JSON.parse(localStorage.getItem(L_KEY) || 'null'); if (o && o.acc === acc && lUrl(o.u)) lw = o; } catch (e) { } }
  if (fresh) return lAsk(acc); if (!lw) return null; const left = lw.x - Date.now(); if (left < 60000 || left > lw.l + 60000) return lAsk(acc); if (left < lw.l / 2) lAsk(acc).catch(() => { }); return lw;
}
function lSock(w) {
  if (erOn()) return Promise.reject(L_NET());
  if (liveOn()) return Promise.resolve(ls); if (lup) return lup;
  return (lup = new Promise((ok, no) => {
    let on = 0, done = 0, s = null, t = 0; const end = quiet => { if (done) return; done = 1; clearTimeout(t); lup = null; if (s) { s.onopen = s.onmessage = s.onclose = s.onerror = null; try { s.close(); } catch (e) { } } if (ls === s) { ls = null; const W = lwait; lwait = new Map(); W.forEach(x => x.no(L_NET())); } no(L_NET()); if (on && !quiet) lRetry(); };
    t = setTimeout(end, 6000); try { s = new WebSocket(w.u + '/ws', ['mnm1', w.k]); } catch (e) { setTimeout(end, 0); return; }   /* 바로 부르면 lup 이 적히기 전이라 실패한 약속이 남음 */ s.mnmEnd = end; s.onclose = s.onerror = () => end();
    s.onopen = () => { clearTimeout(t); on = 1; ls = s; lup = null; lback = 500; lrx = Date.now(); lhttp = 0; ok(s); if (dkt() && !K) dvOf().then(d => { if (ls === s && !K) s.send(JSON.stringify({ i: 0, b: { op: 'see', ty: 1, cv: cvN(), v: 0, o: 0, dv: d.id + '.' + d.t } })); }).catch(() => { });   /* 1.20 잠긴 윈도우용 앱도 어느 기기인지 알려야 전화 소식이 옴 (서버 1.9.6) */ if (K) seeing(); else seeOut(); if (lseen) V.nudge(); lseen = 1; };
    s.onmessage = e => { lrx = Date.now(); if (e.data === 'pong') return; let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m.push === 'rej') { ringNo(m.id); return; } if (m.push === 'oth') { ringOth(m.id); return; } if (m.push === 'up' || m.push === 'upw') { ringUp(m.id, m.push === 'up' ? 1 : 0); return; } if (m.push === 'upn') { ringNone(m.id); return; } if (m.push === 'typ') { tyGot(m); return; } if (m.push === 'on') { onNow(m); return; } if (m.push === 'sig') { if (m.m && m.m.c === 1 && K && st && m.m.f !== st.code) callPrep(1); if (!sigPush(m.m)) sigGet(); return; } if (m.push === 'call') { if (m.on) callPrep(1); if (busyN()) callPull(); dkC(m).catch(() => { }); return; } if (m.push) { if (busyN() && callOn()) callPull(); V.nudge(); return; } const x = lwait.get(m.i); if (!x) return; lwait.delete(m.i); m.ok ? x.ok(m.r) : x.no(new Error(m.e || '서버 오류')); };
  }));
}
/* 끊기면 다시 이음: 화면이 보일 때만 · 점점 뜸하게 */
function lRetry() { clearTimeout(ltm); ltm = setTimeout(async () => { if (!lw || document.hidden || liveOn()) return; try { const w = await lWhere(); if (w) await lSock(w); } catch (e) { lRetry(); } }, lback); lback = Math.min(lback * 2, 15000); }
/* 살아 있는지: 답이 4초 안에 안 오면 끊고 새로 이음 (휴대폰이 잠들었다 깨면 죽은 연결이 산 것처럼 보임) */
function lPing(s) { if (s.bufferedAmount) return; const at = lrx; try { s.send('ping'); } catch (e) { } setTimeout(() => { if (ls === s && lrx === at && !s.bufferedAmount) s.mnmEnd(); }, 4000); }
/* 1.18.9 지금 살아 있는지: ms 안에 답이 없으면 끊고 기다림 없이 새로 이음 → 이어졌으면 true. 느린 망(왕복 시간의 4배)과 자료를 올리는 중에는 더 기다림 */
let lAl = null, lRt = 0;
function lAlive(ms) {
  return lAl = lAl || (async () => {
    if (!lw || navigator.onLine === false) return false; const s = ls, t0 = Date.now();
    if (liveOn()) {
      const at = lrx, b0 = s.bufferedAmount; try { s.send('ping'); } catch (e) { }
      while (Date.now() - t0 < Math.max(ms || 2500, lRt * 4, sending ? 8000 : 0)) { await wait(40); if (lrx !== at) { lRt = Math.min(1000, Date.now() - t0); return true; } if (ls !== s) break; }
      if (ls === s) { if (b0 && s.bufferedAmount && s.bufferedAmount < b0) return true; s.mnmEnd(); }
    }
    clearTimeout(ltm); lback = 500; lhttp = 0; try { const w = await lWhere(); if (!w) return false; await lSock(w); return true; } catch (e) { lRetry(); return false; }
  })().finally(() => { lAl = null; });
}
const lFirst = L => new Promise((ok, no) => { let n = L.length; L.forEach(q => q.then(ok, e => { if (!--n || e.message === 'bad id') no(e); })); });   /* 먼저 온 답을 씀 · 'bad id' 는 앞서 보낸 것이 닿았다는 뜻 */
async function lHttp(w, b) {
  const ac = new AbortController(), s0 = ls, t0 = Date.now(), tm = b.op === 'get' || (b.d && b.d.length > 200000) ? 0 : setInterval(() => { if (liveOn() && ls !== s0 && Date.now() - t0 > 4000) ac.abort(); }, 500);
  try { return await lHttp1(w, b, ac.signal); } catch (e) { throw ac.signal.aborted ? L_NET() : e; } finally { clearInterval(tm); }
}
async function lHttp1(w, b, signal) {
  const r = await fetch(w.u.replace(/^ws/, 'http') + '/call', { method: 'POST', headers: { authorization: 'Bearer ' + w.k, 'content-type': 'application/json' }, body: JSON.stringify({ b }), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal });
  if (r.status === 401) throw Object.assign(new Error('서버 연결 표가 지났어요'), { tick: 1 }); if (!r.ok) throw new Error('서버 ' + r.status + ' · 잠시 뒤 다시 해 주세요'); const j = await r.json(); if (!j.ok) throw new Error(j.e || '서버 오류'); return j.r;
}
async function lCall(w, b, hz) {
  let miss = 0;
  if (Date.now() > lhttp && b.op !== 'get' && !b.hq && !(b.d && b.d.length > 200000)) {
    const put = s => { if (Date.now() - lrx > 15000) lPing(s); return new Promise((ok, no) => { const i = ++lseq; lwait.set(i, { ok, no }); try { s.send(JSON.stringify({ i, b })); } catch (e) { lwait.delete(i); no(L_NET()); } }); };
    if (hz) { const q = lSock(w).then(put); let fin = 0; q.then(() => { fin = 1; }, () => { }); return lFirst([q, Promise.race([q.catch(() => 0), wait(1200)]).then(() => fin ? q : (lAlive(1500).catch(() => { }), lHttp(w, b)))]); }   /* 1.18.9 전화 신호 */
    let s = null; try { s = await lSock(w); } catch (e) { miss = 1; lRetry(); }
    if (s) return put(s);
  }
  const v = await lHttp(w, b); if (miss) { lhttp = Date.now() + 60000; lseen = 1; } return v;
}
async function lNet(b) {
  const hz = b.hz; if (hz) { b = Object.assign({}, b); delete b.hz; }
  let w = await lWhere();
  for (let n = 0; ; n++) {
    if (!w) { try { return await lraw(b); } catch (e) { if (!L_MOVED.test(errT(e)) || n > 2) throw e; w = await lWhere(1); if (!w) throw e; continue; } }
    try { return await lCall(w, b, hz); } catch (e) { if (n > 2) throw e; if (e.tick) { w = await lWhere(1); continue; } if (L_BACK.test(errT(e))) { lForget(); w = null; continue; } throw e; }
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden || !lw) return; lAlive(1500).catch(() => { }); });
window.addEventListener('online', () => { if (lw) lAlive(1500).catch(() => { }); }); try { navigator.connection.addEventListener('change', () => { if (lw && !document.hidden) lAlive(1500).catch(() => { }); }); } catch (e) { }
setInterval(() => { if (!document.hidden && liveOn() && Date.now() - lrx > 10000) lAlive(2500).catch(() => { }); }, 4000);
setInterval(() => { if (fol && K && !document.hidden && !sending) sync().catch(() => { }); }, 30000);
let hereRun = 0, linkRun = 0, lostTx = null;   /* 끝내 답을 못 받은 글: 같은 방에 같은 글을 다시 보내면 같은 번호로 */
async function ready() { if (st && st.cached) await sync(); if (!K || !st || st.closed) throw new Error('지금은 할 수 없어요 · 다시 열어 주세요'); }
/* 받았다고 알리기: 모아서 한 번에 (옛 서버면 하나씩) */
function got(id) { if (gotS.has(id) || gotL.includes(id)) return; gotL.push(id); clearTimeout(gotT); gotT = setTimeout(() => flushGot().catch(() => { }), 250); }
let gotP = null; const gotOut = () => { const L = gotL.splice(0, 100); if (L.length && K && !fol && H && H.ok() && newSrv()) { const a = gotP; gotP = Promise.all([a, H.call({ op: 'got', id: L[0], ids: L })]).catch(() => { }); } };
const flushGot = () => (gotP = flushG1());
async function flushG1() {
  clearTimeout(gotT); const L = gotL.splice(0, 100), ep = epoch; if (!L.length) return;
  if (newSrv()) await H.call({ op: 'got', id: L[0], ids: L }); else for (const id of L) { await H.call({ op: 'got', id }); if (ep !== epoch) return; }
  if (ep !== epoch) return; L.forEach(id => gotS.add(id)); if (gotL.length) await flushGot();
}
/* 서버에 한꺼번에 묻는 것은 셋까지 */
let gate3 = 0; const wait3 = [];
async function three(f) { if (gate3 >= 3) await new Promise(r => wait3.push(r)); else gate3++; try { return await f(); } finally { const n = wait3.shift(); if (n) n(); else gate3--; } }
/* 파일은 목록을 그린 뒤 뒤에서 받음. inq: 받을 것 { m, i 받은 조각, run } */
const BIGN = 60 * 1048576, freeB = async () => { try { const q = await navigator.storage.estimate(); if (q.quota) return q.quota - q.usage; } catch (e) { } return Infinity; };
/* 눌러야 받는 것: 60MB 를 넘는 것, 저장 공간이 모자라 못 받은 것, 그렇게 받는 중인 것 */
let bgF = []; const bigS = () => fol ? bgF : [...inq.values()].filter(x => x.hd || (x.h9 && (box.gb || {})[x.m.id])).map(x => ({ id: x.m.id, ...(x.hd || x.h9), r: x.hd ? 0 : 1, i: x.i, n: x.m.n, q: x.full || 0 })), bigV = () => bigS().filter(x => !blkd(x.w) && !items.has(x.id)), bigL = k => bigV().filter(x => x.k === k).sort((a, b) => a.at - b.at);
const bigT = x => `${x.kind === 'video' && x.z > BIGN ? '원본 동영상' : KIND[x.kind] || '파일'} ${mb(x.z)}`;
function bigBar(k) {
  return bigL(k).map(x => { const d = new Date(x.at + (st.keep || 7) * DAY - (st.off || 0)), w = x.w && isG(k) ? nameOf(x.w) + ' · ' : ''; return `<div class="n r" data-big="${esc(x.id)}"><span class="g"><b>${esc(w + bigT(x))}</b><br><small>${x.r ? `받는 중 · ${Math.floor(x.i / x.n * 100)}% · 앱을 나가면 멈췄다가 이어서 받아요` : x.q ? `저장 공간이 모자라요 · ${esc(mb(x.q))}쯤 비운 뒤 눌러 주세요` : `${d.getMonth() + 1}월 ${d.getDate()}일까지 받을 수 있어요 · 와이파이를 권해요`}</small></span><button data-act="${x.r ? 'bigNo' : 'bigGo'}" data-v="${esc(x.id)}">${x.r ? '멈추기' : '받기'}</button></div>`; }).join('');
}
/* 받기 · 멈추기: 목록이 있는 창이 함 */
async function bigDo(id, on) {
  if (fol) { await rpc('big', [id, on ? 1 : 0]); return; } const x = inq.get(id); if (!x) throw new Error('이제 받을 수 없는 자료예요'); const h = x.hd || x.h9; if (!h) return;
  if (on) { if (!x.hd) return; const fr = await freeB(), need = h.z * (h.z > BIGN ? 2 : 1) + 10 * 1048576; if (inq.get(id) !== x) return; if (need > fr && !x.i) { x.full = need - fr; shown(); return; } (box.gb = box.gb || {})[id] = Date.now(); inq.set(id, { m: x.m, i: 0, run: 0 }); await saveBox(); pullFiles(); }
  else { if (x.hd) return; delete (box.gb || {})[id]; inq.set(id, { m: x.m, i: x.i, run: 2, hd: h }); await saveBox(); pullFiles(); }
  shown();
}
const rcvOf = k => { let n = 0, i = 0; for (const x of inq.values()) if (!x.hd && (!k || (x.h9 ? x.h9.k : x.m.r || x.m.f) === k)) { n += x.m.n; i += x.i; } return n ? '받는 중 · ' + (n > 9 ? Math.floor(i / n * 100) + '%' : i + '/' + n) : ''; };   /* 동영상처럼 조각이 많으면 몇 % */
let rcvT = 0;
function shown() { clearTimeout(rcvT); rcvT = setTimeout(() => { if (!K) return; say2(rcvOf()); if (view.pg === 'room') paintLog(); else if (!view.pg && view.tab === 'ch') soft(); folPush(); }, 60); }
function pullFiles() {
  let run = 0; for (const x of inq.values()) if (x.run === 1) run++;
  for (const x of inq.values()) {
    if (run >= 3) break; if (x.run) continue; x.run = 1; run++; const ep = epoch, m = x.m, live = () => ep === epoch && !!K && inq.get(m.id) === x;
    x.i = 0; receive(m, live, () => { if (!live()) return; x.i++; shown(); }, x).then(r => { if (!live() || r === 'hd') return; doneQ.add(m.id); if ((box.gb || {})[m.id]) { delete box.gb[m.id]; saveBox().catch(() => { }); } delete bad[m.id]; got(m.id); }, e => { if (!live() || e.later) return; if ((e.full || e.quota) && x.h9) { x.hd = x.h9; x.full = e.full || Math.max(20 * 1048576, x.h9.z); if (box.gb) delete box.gb[m.id]; return; } bad[m.id] = { f: m.f, name: m.name, why: e.vault || '' }; })
      .then(() => { if (ep !== epoch || !K) return; if (inq.get(m.id) === x) { if (x.hd) x.run = 2; else inq.delete(m.id); } shown(); if (![...inq.values()].some(y => !y.hd)) badgeSt(); pullFiles(); });
  }
  if (inq.size) shown();
}
/* 빨간 숫자: 방금 받은 상태로 셈 (서버에 또 묻지 않음) */
function badgeSt() { if (vrK && !own) return; folPush();
  puOnce(); puCard(); seeing(); setTimeout(cpOld, 1500);
  if (!K || !st || st.cached || st.closed || st.other) return; lastN = Date.now(); keepN(); const k = {}; let n = st.delreq.length + st.friends.filter(f => f.st === 'in').length + st.rooms.filter(g => g.me === 'inv').length;
  for (const m of st.inbox) if (!m.q && !hold.has(m.id) && !bgSeen(m.id) && !gotS.has(m.id) && !gotL.includes(m.id) && !items.has(m.id)) { const r = m.r || m.f; k[r] = (k[r] || 0) + 1; n++; } showN({ n, k, lo: 1 });
}
/* s0: 방금 받은 상태가 있으면 다시 묻지 않음 */
let syncNet = null;   /* 서버 답을 기다리는 중인 확인. 내가 바꾼 답이 먼저 오면 그것부터 반영하고, 늦게 온 것은 버림 */
async function sync(s0) { if (fol) { const f = fol, d = await rpc('sync', s0 ? cl(s0) : null); if (fol === f && K) gotSt(d); return; } while (syncing) { if (!s0) return syncing; if (syncNet) break; await syncing.catch(() => { }); } const p = sync0(s0).finally(() => { if (syncing === p) syncing = null; folPush(); }); syncing = p; return p; }
/* 1.18.5 서버가 준 번호 · 코드는 정해진 모양만 받음: 서버가 뚫려도 화면에 엉뚱한 것이 끼지 못하게 */
const cid = v => typeof v === 'string' && /^[A-Z][A-Z0-9]{9}$/.test(v), gid = v => typeof v === 'string' && /^g[0-9a-f]{32}$/.test(v), did = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v), mid = v => typeof v === 'string' && !!qid(v);
function stOk(s) {
  if (!s || typeof s !== 'object') return s; const only = (n, f) => { if (Array.isArray(s[n])) s[n] = s[n].filter(x => !!x && f(x)); else if (n in s && s[n] !== undefined) s[n] = []; };
  if (!s.closed) for (const n of ['friends', 'rooms']) if (n in s && s[n] !== undefined && !Array.isArray(s[n])) throw new Error('서버 응답이 맞지 않아요 · 다시 해 주세요');   /* 빈 목록으로 바꾸면 방이 없어진 줄 알게 되므로 답을 통째로 버리고 지금 화면을 지킴 */
  if (s.code != null && !cid(s.code) && s.code !== '-') s.code = '';   /* 1.22.8 내 코드도 거름 ('-' 는 noDev 가 넣는 자리 표시) */ for (const n of ['kv', 'roomMax', 'linkDays', 'linkMax', 'devMax', 'max', 'vmax', 'part', 'keep', 'now']) if (s[n] != null && typeof s[n] !== 'number') { const v = +s[n]; if (Number.isFinite(v)) s[n] = v; else delete s[n]; }
  /* 1.22.8 모양도 맞춤: 글자 자리에 글자, 숫자 자리에 숫자, 목록 자리에 목록만. 바른 답은 그대로임 */
  const ob = v => !!v && typeof v === 'object' && !Array.isArray(v), tx = (o, L) => { for (const k of L) if (k in o && typeof o[k] !== 'string') o[k] = typeof o[k] === 'number' ? String(o[k]) : ''; }, nu = (o, L) => { for (const k of L) if (k in o && typeof o[k] !== 'number') o[k] = +(typeof o[k] === 'object' ? 0 : o[k]) || 0; }, mp = n => { if (s[n] == null) return; if (!ob(s[n])) { delete s[n]; return; } for (const k of Object.keys(s[n])) if (typeof s[n][k] !== 'number') delete s[n][k]; };
  const fc = (o, n) => { if (!(n in o) || o[n] == null) return; if (ob(o[n])) { tx(o[n], ['f', 'n', 'b', 'v']); nu(o[n], ['on', 'nr']); } else delete o[n]; }, who = m => { tx(m, ['name', 'pk', 'st']); nu(m, ['at', 'x', 'kv', 'ok', 'vis', 'ls']); fc(m, 'p'); };
  tx(s, ['code', 'pk', 'name', 'dv'].filter(k => s[k] != null)); fc(s, 'prof'); mp('seen'); mp('on'); if (s.lk != null) { if (Array.isArray(s.lk)) s.lk = s.lk.filter(ob); else delete s.lk; } if (s.rdl != null) s.rdl = Array.isArray(s.rdl) ? s.rdl.filter(x => typeof x === 'string') : [];
  only('friends', x => cid(x.c)); for (const f of s.friends || []) who(f); only('blocked', x => cid(x.c)); for (const b of s.blocked || []) tx(b, ['name']); only('rooms', x => gid(x.r)); for (const g of s.rooms || []) { tx(g, ['own', 'me']); nu(g, ['x', 'at']); if ('s' in g && !['string', 'number'].includes(typeof g.s)) g.s = 0; if ('lk' in g && !ob(g.lk)) g.lk = 0; if (g.lk) nu(g.lk, ['x', 'n']); if ('left' in g && !ob(g.left)) g.left = {}; } for (const g of s.rooms || []) g.mem = (Array.isArray(g.mem) ? g.mem : []).filter(m => m && cid(m.c)); for (const g of s.rooms || []) g.mem.forEach(who);
  only('inbox', x => mid(x.id) && cid(x.f) && (!x.r || gid(x.r))); only('delreq', x => mid(x.id) && cid(x.f)); only('sent', x => mid(x.id)); only('devs', x => did(x.id)); only('asks', x => did(x.id)); for (const m of s.inbox || []) { tx(m, ['r', 'pk', 'name', 'w', 'm']); nu(m, ['dl', 'at', 'size', 'n', 'q']); } for (const m of s.delreq || []) nu(m, ['at']); for (const d of s.devs || []) { tx(d, ['name']); nu(d, ['main', 'at', 'last']); } for (const a of s.asks || []) { tx(a, ['n']); nu(a, ['at']); a.c = Array.isArray(a.c) ? a.c : []; }
  for (const m of s.sent || []) { nu(m, ['at']); m.to = (Array.isArray(m.to) ? m.to : []).filter(ob); for (const x of m.to) { tx(x, ['c', 'name', 'st', 'da']); nu(x, ['got', 'rd', 'nr', 'dr']); } }
  if (+s.cb && Array.isArray(s.inbox)) for (const m of s.inbox) m.cb = +s.cb; return s;
}
/* 1.18.7 앱을 다시 깔았거나 휴대폰을 바꾼 사람 = 같은 사람 (오너 결정 12-27, 보안 대화방도). 같은 계정이면 서버의 번호(코드)가 그대로이므로 새 열쇠를 이어 붙이고,
   함께 있는 모든 방에 한 줄로 알림. 확인해 둔 안전 번호는 '확인 안 됨'으로 돌아감(uv: 전에 확인했던 사람). 옛 열쇠는 바뀌기 전에 보낸 글을 여는 데만 씀 */
const movT = n => n + '님이 앱을 다시 설치했거나 휴대폰을 바꿨어요 · 안전 번호가 바뀌었어요', OLDX = '예전 대화는 이 휴대폰에서 볼 수 없어요', oldX = () => TCH ? OLDX : OLDX.replace('휴대폰', '기기');
async function sync0(s0) {
  const ep = epoch, live = () => ep === epoch && !!K;
  let s = s0; if (!s) { const q0 = Date.now(), w = syncNet = {}; try { s = await H.call({ op: 'state' }); } catch (e) { if (q0 < lastMut) return; throw e; } finally { if (syncNet === w) syncNet = null; } } if (!live()) return;
  if (askAt.get(s) < lastMut) return; stOk(s);
  const fresh = !s.closed && !s.reg; if (fresh) s = await H.call({ op: 'reg', pk: b64u(K.pk), name: dvName() });
  if (!live()) return; stOk(s); if (s.nd) { await noDev(s, live); return; } if (s.rooms && s.devs && !s.devs.length && s.pk === b64u(K.pk)) s = stOk(await H.call({ op: 'dev', pk: s.pk, name: dvName() }));   /* 새 서버에서 처음: 지금 쓰는 기기가 중심 */
  if (!live()) return; if (!s.closed && !s.rooms) throw new Error('자료함을 새로 바꾸는 중이에요 · 조금 뒤 다시 열어 주세요');
  s.off = (s.now || Date.now()) - Date.now(); if (st && st.rooms && s.rooms) for (const g of s.rooms) { const o = g.on != null && st.rooms.find(x => x.r === g.r); if (o && o.ot > s.now) { g.on = o.on; g.ot = o.ot; } }   /* 목록보다 나중에 온 온라인 수는 그대로 둠 */ st = s; if (VK && K.lid && (lkRow(K.lid) || {}).off) { lockVault(); toast('이 휴대폰의 자료함이 막혔어요'); } if (s.closed) { shClr(); inq.clear(); await dropSt(); return; }
  if (s.pk === b64u(K.pk) && s.dv) { const d = s.devs.find(x => x.id === s.dv); if (d) await dvSet(d.main ? 0 : 1); if (!live()) return; }
  if (s.pk !== b64u(K.pk)) { st.other = 1; for (const g of s.rooms) if (g.s) g.s = 1; inq.clear(); shNow(); keepSt(s).catch(() => { }); say2(''); return; }
  hold.clear(); for (const id of [...inq.keys()]) if (!s.inbox.some(m => m.id === id)) inq.delete(id);   /* 그 사이 내보내졌거나 지워진 것은 그만 받음 */
  await openSec(s, live); if (!live()) return;
  chg = {}; let dirty = false;
  const who = new Map(), notes = [], dead = [], burn = [], moved = [];
  for (const f of s.friends) if (f.st === 'on') who.set(f.c, f);
  for (const g of s.rooms) for (const m of g.mem) if (m.pk && !who.has(m.c)) who.set(m.c, m);
  for (const f of who.values()) {
    const p = box.pins[f.c]; if (!p) { await pin1(f.c, f.pk, f.name); dirty = true; continue; }
    if (p.h) { const same = await pkH(f.pk) === p.h; if (same) { if (p.pk && p.pk !== f.pk) p.old = [p.pk, ...p.old].slice(0, 5); p.pk = f.pk; if (p.hv) p.ver = f.pk; } else { if (!p.pk) p.pk = '-'; if (p.hv) p.uv = 1; } delete p.h; delete p.hv; dirty = true; }   /* 휴대폰에서 넘겨받은 '확인한 열쇠'의 지문 */
    if (p.pk !== f.pk) { if (p.pk !== '-') p.old = [p.pk, ...p.old].slice(0, 5); if (p.ver) p.uv = 1; p.pk = f.pk; p.ver = ''; dirty = true; moved.push(f); if (p.kx && await kfOf(f.c, f.pk) === p.kx) kfOff(p, p.kx); } if (p.name !== f.name) { p.name = f.name; dirty = true; }
  }
  const TT = x => x ? '하루 뒤 지우기를 켰어요 · 이 대화방의 글과 자료는 모두 하루 뒤 지워져요' : '하루 뒤 지우기를 껐어요';
  for (const f of s.friends) if (f.st === 'on') { if (box.kw[f.c] > 0) { box.kw[f.c] = -(box.kw[f.c] + 1); dirty = true; } const p = box.pins[f.c]; if ((p.x || 0) !== f.x) { p.x = f.x; dirty = true; if (f.x) burn.push([f.c, f.x]); if (box.open[f.c] || inRoom(f.c).length) notes.push([f.c, TT(f.x)]); } }
  for (const c in box.pins) { const p = box.pins[c], on = s.friends.some(f => f.c === c && f.st === 'on') ? 1 : 0; if (p.fr === on || (!on && !p.fr)) continue; if (!on && fresh) continue; if (!on) dead.push(c); p.fr = on; dirty = true; }
  /* 누가 들어오고 나갔는지 꼭 보이게 (모르는 사람이 몰래 끼지 못하게) */
  for (const g of s.rooms) {
    const now = {}, w = box.rooms[g.r]; g.mem.forEach(m => { if (m.c !== s.code) now[m.c] = m.name; });
    if (w && w.on) {
      { const J = [[], []]; for (const c in now) if (!(c in w.mem)) J[g.mem.some(m => m.c === c && m.w) ? 1 : 0].push(now[c]); J.forEach((L, W) => { if (L.length) notes.push([g.r, L, W, 1]); }); if (J[0].length && g.own === s.code) toast(joinT(J[0])); }
      for (const c in w.mem) if (!(c in now) && g.left[c] !== 'quiet') notes.push([g.r, w.mem[c] + ({ kick: '님을 방장이 내보냈어요', ref: '님이 초대를 거절했어요' }[g.left[c]] || '님이 나갔어요')]);
      if (w.x !== g.x) { notes.push([g.r, TT(g.x)]); if (g.x) burn.push([g.r, g.x]); } if (w.own !== g.own) notes.push([g.r, g.own === s.code ? '이제 내가 방장이에요' : (now[g.own] || '다른 분') + '님이 방장이 되었어요']);
    }
    const o = Object.assign({ nick: '' }, w, { mem: now, x: g.x, own: g.own, at: g.at, on: 1, ...(g.s ? { sr: 1 } : {}) }); if (w && w.on && g.own === s.code && (w.pic != null || w.nv) && Object.keys(now).some(c => !(c in w.mem))) o.due = 1;   /* 새로 온 분에게 방 이름·그림을 알림 */
    if (Object.keys(now).length) delete o.ex; else { const E = Object.keys((w || {}).mem || {}).filter(c => g.left[c] !== 'quiet').map(c => w.mem[c]); if (E.length) o.ex = E; }   /* 모두 나가 혼자 남은 방: '보리 (나감)' */
    if (w && w.on && (w.kh || w.kg)) { const n = g.mem.filter(m => m.c !== s.code && !m.w && !(m.c in w.mem)).length; if (n) o.kj = (w.kj || 0) + n; }
    if (w && o.t && !o.nt && o.t !== o.na && noNm(g.r)) o.na = o.t;
    if (JSON.stringify(o) !== JSON.stringify(w)) { box.rooms[g.r] = o; dirty = true; }
  }
  for (const f of moved) {   /* 다시 온 사람이 이미 글을 보냈으면 그 바로 앞에 보이게 */
    const say = k => { const L = s.inbox.filter(m => m.f === f.c && (m.r || m.f) === k).map(m => m.at); notes.push([k, movT(f.name), L.length ? Math.min(...L) - 1 : 0]); };
    for (const g of s.rooms) if (g.me !== 'inv' && g.mem.some(m => m.c === f.c)) {
      say(g.r); const w = box.rooms[g.r], own = g.own !== f.c && g.mem.some(m => m.c === g.own), to = own ? g.own : g.mem.filter(m => m.c !== f.c && !m.w).map(m => m.c).sort()[0];
      if (w && to === s.code && (w.t || w.d || w.im || w.nv)) w.dn = 1;   /* 다시 온 사람은 방 이름 · 사진을 모름: 방장(방장이 다시 왔으면 다른 한 사람)이 알려 줌 */
    }
    if (friendOf(f.c) && (box.open[f.c] || inRoom(f.c).length)) say(f.c);
  }
  if (box.rst) { for (const g of s.rooms) if (g.me !== 'inv') notes.push([g.r, oldX(), box.rst]); box.rsf = Object.fromEntries(s.friends.filter(f => f.st === 'on').map(f => [f.c, box.rst])); delete box.rst; dirty = true; }
  if (!fresh) for (const k in box.rooms) if (!s.rooms.some(g => g.r === k)) dead.push(k);
  for (const m of s.inbox) if (m.pk && m.f !== s.code && !box.pins[m.f]) { await pin1(m.f, m.pk, m.name); dirty = true; }
  if (!box.po && verOk(1, 10, 0)) { box.po = 1; await saveBox(); if (!live()) return; }   /* 새 서버를 본 적이 있음: 나중에 옛 서버인 척해도 */
  if ((box.kfq || []).length) { await kfPend(); if (!live()) return; }   /* 들어온 방이 이제 보이면 글을 주고받기 전에 맞춰 봄 */
  /* 방과 친구가 한꺼번에 모두 사라졌다는 답은 서버 탈일 수 있음: 하루 넘게 같은 답이 이어질 때만 믿음 */
  if (dead.length > 1 && !s.rooms.length && !s.friends.some(f => f.st === 'on')) { const t = Date.now(); if (!box.gz || t < box.gz) box.gz = t; if (t - box.gz < DAY) { for (const c of dead) if (box.pins[c]) box.pins[c].fr = 1; dead.length = 0; dirty = true; } else delete box.gz; } else if (box.gz) { delete box.gz; dirty = true; }
  /* 없어진 방: 그 방의 글·자료를 모두 지움 (자료함에 담은 일반 파일과 글만 남음) */
  for (const k of dead) { const name = roomName(k, 1), n = inRoom(k).length || box.open[k] || isG(k); await clearRoom(k, true, 1); if (!live()) return; dirty = true; if (n && !lost.includes(name)) lost.push(name); if (['room', 'info', 'mem', 'pick', 'item', 'edit', 'inv'].includes(view.pg) && (view.k === k || (view.bk && view.bk.k === k))) { stopRec(true); view = { tab: 'ch' }; paint(); } }
  if (dead.length) { await prune(dead); if (!live()) return; }
  /* 하루 뒤 지우기를 켜면 전에 나눈 것도 켠 때부터 하루 뒤 */
  for (const [k, at] of burn) for (const o of inRoom(k)) if (!o.ex) { o.ex = Math.max(o.at, at) + DAY; await saveItem(o); if (!live()) return; }
  for (const [k, t, at, j] of notes) { await (j ? noteJ(k, t, at) : note(k, t, at)); if (!live()) return; }
  if (dirty) await saveBox();
  await purge();
  /* 글은 서버에 더 묻지 않고 풀 수 있어서 바로, 파일은 목록을 그린 뒤에 받음 */
  for (const m of s.inbox) {
    if (!live()) return; if (gotS.has(m.id) || inq.has(m.id)) continue; if (doneQ.has(m.id) || items.has(m.id) || vids.has(m.id)) { got(m.id); continue; }
    if (m.n && !m.dl && noSec()) { hold.set(m.id, m); continue; }   /* 보안 파일은 켜 둔 기기에서만 받음 */
    if (m.n) { inq.set(m.id, { m, i: 0, run: 0 }); continue; }
    try { await receive(m, live); if (!live()) return; doneQ.add(m.id); got(m.id); delete bad[m.id]; } catch (e) { if (!e.later) bad[m.id] = { f: m.f, name: m.name, why: e.vault || '' }; }
  }
  for (const id of s.rdl || []) { const o = items.get(id); if (o && !o.mine && !o.rd) { o.rd = Date.now(); o.rs = o.sn = 1; await saveItem(o); if (!live()) return; } }   /* 다른 내 기기에서 이미 읽은 것 */
  if (!live()) return; await purge();   /* 늦게 받은 것 중 이미 하루가 지난 것 */
  if (!live()) return; keepSt(s).catch(() => { }); shSoon(); say2(''); pullFiles(); askTick(); tailP = tailP.then(() => tail(s, live)).catch(() => { }).then(() => live() && sgClean(live)).catch(() => { });
}
/* 화면과 상관없는 뒷일: 지우기 요청 · 읽음 · 방 이름 알리기 · 내 정보 */
async function tail(s, live) {
  if (!live()) return; let ch = 0;
  for (const d of s.delreq) {
    if (!live()) return; if (ansd.has(d.id)) continue; const o = items.get(d.id); if (!o && (vids.has(d.id) || inq.has(d.id) || (box.vi || {})[d.id] || (vdOn() && (!vmOn() || box.hz || box.va !== K.g + '|' + s.dv)))) continue;   /* 잠긴 자료함 안의 것 · 아직 받는 중인 것은 나중에 물어봄 */
    if (!o) { if (s.devs && s.devs.length > 1 && linked()) continue; try { await H.call({ op: 'delans', id: d.id, a: 'ok' }); } catch (e) { } }   /* 연결한 기기에 없다고 대신 승인하지 않음: 휴대폰에서 물어봄 */
    else if (!o.dr) { o.dr = d.at; await saveItem(o); ch = 1; if (!live()) return; const k = keyOf(o); if (!isG(k) || groupOf(k)) { await note(k, `${o.name}님이 ${drS(o)} 지워 달라고 했어요`); if (!live()) return; } toast(`${o.name}님이 ${drS(o)} 지워 달라고 했어요`); }
  }
  if (s.devs && s.devs.length > 1) for (const o of [...items.values()]) if (o.dr && !ansd.has(o.id) && !s.delreq.some(d => d.id === o.id)) { o.dr = 0; await saveItem(o); ch = 1; if (!live()) return; }   /* 다른 내 기기에서 이미 답한 것 */
  if (ch && live()) shown();
  if (!live()) return; try { await flushRead(); } catch (e) { }
  for (const g of s.rooms) { const w = box.rooms[g.r]; if (!live()) return; if (!w || !(w.rq || w.dn || (w.due && g.own === s.code)) || !groupOf(g.r)) continue; try { if (people(g.r).some(f => f.ok)) { const v0 = w.nv, rq = w.rq; await sendOne({ kind: 'room', text: rnMsg(g.r, rq) }, g.r, 0, () => { }); if (!live()) return; const z = box.rooms[g.r]; if (z && z.nv === v0) { delete z.due; delete z.rq; delete z.dn; } await saveBox(); } } catch (e) { } }
  if (!live()) return; askTick(); { const t = now1(), p = box.sy || 0; if (t - p > DAY / 2) { box.sy = t; await saveBox(); if (!live()) return; if (p && t - p > 6 * DAY && vdOn()) { box.hz = { t, f: p - DAY }; await saveBox(); } if (p && t - p > 6 * DAY && many() && srv19()) tell({ t: 'h', d: s.dv, f: p - DAY }).catch(() => { box.sy = p; }); } }
  if (!live()) return; if (box.hq && !hqRun) sendOld().catch(() => { }); synSoon(); vkTick();
  if (!live()) return; syncProf(live).catch(() => { }); loadFaces(live).catch(() => { });
}
/* 읽음은 모아서 한 번에 알림 */
function read(o) { if (o.mine || o.rd || o.kind === 'sys') return; o.rd = Date.now(); saveItem(o).catch(() => { }); clearTimeout(rdT); rdT = setTimeout(() => flushRead().catch(() => { }), 500); }
async function flushRead() {
  if (!K || !st || st.other || st.closed) return; const ep = epoch, L = [...items.values()].filter(o => !o.mine && o.rd && !o.rs).slice(0, 200); if (!L.length) return;
  await H.call({ op: 'read', ids: L.map(o => o.id) }); for (const o of L) { if (ep !== epoch) return; o.rs = 1; await saveItem(o); }
}
/* 말풍선 반응: 방 이름처럼 조용히 가는 암호문 (kind 'room')에 실어 보냄. 1.10.2 까지의 화면은 그냥 버림 (방장이 보낼 때는 방 이름도 그대로 실어서 옛 화면의 이름이 안 바뀜) */
const RE = ['👍', '❤️', '😂', '😮', '👏', '💡', '✅', '😢', '🙏'], RE1 = 6, qid = v => /^m[0-9a-f]{32}$/.test(v || '') ? v : '', reB = new Map();
const reOf = o => RE.map(e => [e, Object.keys(o.re || {}).filter(c => o.re[c][0] === e)]).filter(x => x[1].length);
function gotRe(m, y) {
  const o = items.get(y.re); if (!o) { if (inq.has(y.re)) throw Object.assign(new Error('x'), { later: 1 }); return 0; }   /* 아직 받는 중인 자료에 단 반응은 받은 뒤에 */
  if (o.kind === 'sys' || keyOf(o) !== (m.k || m.r || m.f) || (y.e && !RE.includes(y.e))) return 0; const R = o.re = o.re || {}; if (R[m.f] && R[m.f][1] > m.at) return 0; R[m.f] = [y.e || '', m.at]; return 1;
}
/* 고정: 방마다 하나, 모두에게 보임. 나중 것이 이김 */
function gotPin(k, m, y) { const p = box.pn[k]; if (p && p.at > m.at) return 0; const id = qid(y.pn); if (y.pn && !id) return 0; box.pn[k] = { id, at: m.at }; return 1; }
async function pinTo(k, id) {
  const k0 = K, was = box.pn[k], set = v => { if (v) box.pn[k] = v; else delete box.pn[k]; if (view.pg === 'room') paintLog(true); return saveBox(); }, mine = { id, at: Date.now() + ((st && st.off) || 0) }; await set(mine); if (isN(k)) { if (K === k0) toast(id ? '고정했어요' : '고정을 풀었어요'); return; }
  try { await ready(); const g = isG(k) && groupOf(k), w = g && g.own === st.code && box.rooms[k]; await sendOne({ kind: 'room', text: JSON.stringify({ pn: id, ...(w ? { t: w.t || '', d: w.d || '', p: w.pic || 0 } : {}) }) }, k, 0, () => { }); if (K === k0) toast(id ? '고정했어요 · 이 방 모두에게 보여요' : '고정을 풀었어요'); }
  catch (z) { if (K === k0) { if (box.pn[k] === mine) await set(was); toast(errT(z)); } }
}
/* 1.17.0 보낸 글 고치기: 15분 안에. 잠근 새 글(kind 'room')로 보내므로 서버는 무엇을 고쳤는지 모름. 보낸 사람 것만, 나중 것이 이김 */
const ED = 900000, now1 = () => Date.now() + ((st && st.off) || 0), edOk = o => !!o && isN(o.room) ? o.kind === 'text' && !xtBig(o) : !!o && !!o.mine && o.kind === 'text' && !xtBig(o) && !!qid(o.id) && !!st && !st.other && now1() - o.at < ED && people(keyOf(o)).some(f => f.ok);
/* 1.17.1 방 이름 · 사진은 방원 누구나 바꾸고 모두에게 같게 보임. 글처럼 암호화해서 보내므로 서버는 모름.
   v = 바꾼 때(늦은 것이 이김), p = 고른 그림(-1 이면 기본), o = 방장만 바꾸기, c = 지금 바꿈(안내 한 줄). t·d·p 는 옛 화면(방장 것만 믿음)을 위한 것 */
const IMX = 24000, canRn = k => { const g = isG(k) && groupOf(k), w = g && box.rooms[k]; return !!w && g.me !== 'inv' && !st.other && (g.own === st.code || !w.ol); };
/* 1.18.9 아직 이름을 정하지 않은 방인가: 비어 있거나, 초대할 때 저절로 붙던 '○○님의 대화방'. 직접 적은 이름(nt)은 무엇이든 그대로 */
const nmA = s => String(s || '').replace(/\s*\(관리자\)/g, '');
function noNm(k) {
  const w = box.rooms[k] || {}; if (!w.t) return true; if (w.nt) return false; if (w.t === w.li || w.t === w.na) return true;
  const x = (/^(.+)님의 대화방$/.exec(nmA(w.t)) || [])[1]; if (!x) return false; const eq = n => !!n && (nmA(n) === x || tx1(nmA(n), 12) === x), g = groupOf(k);
  return eq(st.name) || eq((myProf() || {}).n) || !!(g && g.mem.some(m => eq(m.name))) || Object.values(w.mem || {}).some(eq) || Object.values(box.pins).some(p => eq(p.name));
}
const rnT = k => noNm(k) ? '' : box.rooms[k].t;   /* 정한 이름 (없으면 '') */
const rnMsg = (k, c) => { const w = box.rooms[k]; return JSON.stringify({ t: rnT(k), d: w.d || '', p: picOf(k), rn: { n: w.nt ? 1 : 0, v: w.nv || 0, p: 'pp' in w ? w.pp : -1, o: w.ol ? 1 : 0, c: c ? 1 : 0 }, im: w.im || '' }); };
async function gotRn(k, m, y, me) {
  const g = k && groupOf(k), w = g && box.rooms[k], x = y.rn; if (!w || !x || (!me && (st.blocked || []).some(b => b.c === m.f))) return; const by = me ? st.code : m.f, own = g.own === by; if (w.ol && !own) return;
  const v = Math.min(+x.v || 0, m.at), t = tx1(y.t, 30), pp = Number.isInteger(x.p) && PICS[x.p] ? x.p : -1, im = typeof y.im === 'string' && y.im.length <= IMX && PHOTO.test(y.im) ? y.im : ''; if (v < (w.nv || 0) || (v === (w.nv || 0) && !y.k)) return;
  const t0 = rnT(k), pc = im !== (w.im || '') || pp !== ('pp' in w ? w.pp : -1), ol = own || (g.own === st.code && !w.nv) ? x.o ? 1 : 0 : w.ol ? 1 : 0, oc = ol !== (w.ol ? 1 : 0);
  Object.assign(w, { t, nt: x.n ? 1 : 0, d: tx1(y.d, 40), pp, im, ol, nv: v }); delete w.li; const nm = rnT(k) !== t0; if (nm) w.nick = ''; await saveBox(); if (x.c) await rnNote(k, me ? '내가' : nameOf(m.f) + '님이', nm, pc, oc);
}
async function rnNote(k, who, nm, pc, oc) {
  const w = box.rooms[k]; if (nm) await note(k, rnT(k) ? `${who} 대화방 이름을 '${rnT(k)}'${euro(rnT(k))} 바꿨어요` : `${who} 대화방 이름을 기본으로 되돌렸어요`);
  if (pc) await note(k, w.im || w.pp >= 0 ? `${who} 대화방 사진을 바꿨어요` : `${who} 대화방 사진을 기본으로 되돌렸어요`); if (oc) await note(k, w.ol ? '이제 방장만 대화방 이름과 사진을 바꿀 수 있어요' : '이제 누구나 대화방 이름과 사진을 바꿀 수 있어요');
}
/* 고른 사진을 목록 크기로 줄임: 이 기기 안에서만 */
async function rImg(f) {
  const u = URL.createObjectURL(f), i = new Image(); try { await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error('이 사진은 열 수 없어요 · 다른 사진을 골라 주세요')); i.src = u; }); const z = Math.min(i.naturalWidth, i.naturalHeight), c = document.createElement('canvas');
    for (const [n, q1] of [[192, .8], [192, .6], [144, .6], [96, .6]]) { c.width = c.height = n; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, n, n); x.drawImage(i, (i.naturalWidth - z) / 2, (i.naturalHeight - z) / 2, z, z, 0, 0, n, n); const d = c.toDataURL('image/jpeg', q1); if (d.length <= IMX && PHOTO.test(d)) return d; } throw new Error('사진을 줄이지 못했어요 · 다른 사진을 골라 주세요'); } finally { URL.revokeObjectURL(u); }
}
const ownR = k => { const g = isG(k) && groupOf(k), w = g && g.own === st.code && box.rooms[k]; return w ? { t: w.t || '', d: w.d || '', p: w.pic || 0 } : {}; };   /* 방장이 보낼 때는 옛 화면이 방 이름을 잃지 않게 함께 실음 */
function gotEd(k, m, y, me) {
  const o = items.get(qid(y.ed)), t = String(y.x || '').slice(0, TEXT_MAX).trim(); if (!o || !t || o.kind !== 'text' || keyOf(o) !== k || (me ? !o.mine : o.mine || o.f !== m.f) || m.at - o.at > ED + 60000 || (o.ed || 0) >= m.at) return 0;
  o.text = t; o.ed = m.at; if (view.tr) delete view.tr[o.id]; vIx.delete(o); return 1;
}
async function edGo(id, t) {
  const o = items.get(id), k0 = K; if (!edOk(o)) { toast('보낸 지 15분이 지나 고칠 수 없어요'); return; } if (t === o.text) return;
  const k = keyOf(o), was = [o.text, o.ed || 0], at = o.ed = now1(); o.text = t; paintLog(true); await saveItem(o); if (isN(k)) { if (K === k0) toast('고쳤어요'); return; }
  try { await ready(); await sendOne({ kind: 'room', text: JSON.stringify({ ed: id, x: t, ...ownR(k) }) }, k, 0, () => { }); if (K === k0) toast('고쳤어요'); }
  catch (z) { if (K === k0 && items.get(id) === o && o.ed === at) { [o.text, o.ed] = was; await saveItem(o); paintLog(true); toast('고치지 못했어요 · ' + errT(z)); } }
}
async function react(id, e) {
  const o = items.get(id), k0 = K; if (!o || o.kind === 'sys' || !RE.includes(e) || !st || st.other) return; const me = st.code, R = o.re = o.re || {}, now = () => (R[me] || [''])[0], set = v => { R[me] = [v, Date.now()]; paintLog(); saveItem(o).catch(() => { }); };
  const was = now(); set(was === e ? '' : e); if (isN(o.room) || reB.has(id)) return; reB.set(id, 1); let sent = was;
  try { await ready(); while (K === k0 && items.has(id) && now() !== sent) { const v = now(), k = keyOf(o), g = isG(k) && groupOf(k), w = g && g.own === st.code && box.rooms[k]; await sendOne({ kind: 'room', text: JSON.stringify({ re: id, e: v, ...(w ? { t: w.t || '', d: w.d || '', p: w.pic || 0 } : {}) }) }, k, 0, () => { }); sent = v; } }
  catch (z) { if (K === k0 && items.has(id)) { set(sent); toast(errT(z)); } } finally { reB.delete(id); }
}
async function receive(m, live, step, X) {
  if (m && m.c === 1 && m.f !== st.code && now1() - m.at < 45000) callPrep(1);   /* 내용을 풀기 전에 */
  if (!m || !mid(m.id) || !cid(m.f) || (m.r && !gid(m.r))) throw Object.assign(new Error('x'), { vault: '자료가 손상되어 열지 않았어요' });
  const me = m.f === st.code ? 1 : 0, p = me ? { pk: b64u(K.pk), old: [] } : box.pins[m.f];   /* me: 다른 내 기기에서 온 것 */
  if (!p) throw Object.assign(new Error('x'), { vault: '보낸 분을 확인할 수 없어요' }); if (!me && !m.sg) tySet(m.r || m.f, m.f, 0);
  let fk = null; for (const pk of [p.pk, ...p.old]) { try { fk = await unwrapFrom(m.w, unb64(pk), m.f, st.code, m.id); break; } catch (e) { } }
  if (!fk) throw Object.assign(new Error('x'), { vault: '보낸 분을 확인할 수 없어 열지 않았어요' });
  const key = await aes(fk), x = JSON.parse(td.decode(await unseal(key, unb64(m.m), 'meta|' + m.id)));
  if (x.id !== m.id || x.n !== m.n || (x.room || '') !== m.r + (m.r && srOf(m.r) ? '!' : '') || !/^(text|image|audio|video|pdf|file|room)$/.test(me && /^(syn|hist)$/.test(x.kind) ? 'text' : x.kind) || (x.kind === 'file' && !DOCS.test(x.name))) throw Object.assign(new Error('x'), { vault: '자료가 손상되어 열지 않았어요' });
  if (m.sg && x.kind !== 'room') return;
  if (x.kind === 'syn') { await gotSyn(JSON.parse(String(x.text)), m.at, live); return; }
  const old1 = x.kind === 'hist', rk = m.r || (me ? String(x.to || '') : m.f); if (me && !m.r && !old1 && !friendOf(rk)) return;   /* 그 사이 끊긴 친구 */
  if (x.kind === 'room') {   /* 방장이 정한 방 이름 · 설명 · 그림: 글로 남기지 않음. 방장이 아닌 사람이 보낸 것은 버림 */
    let y = null; try { y = JSON.parse(String(x.text)); } catch (e) { } if (!y || typeof y !== 'object' || Array.isArray(y)) return; if (y.call) { callSig(rk, m, me, y.call, y); return; } if (m.sg) return; if (!me && blkd(m.f) && (y.re || y.fd || 'pn' in y)) return; if (y.re) { gotRe(Object.assign({ k: rk }, m), y) && await saveItem(items.get(y.re)); return; } if (y.vt) { if (gotVt(Object.assign({ k: rk }, m), y)) await saveItem(items.get(y.vt)); return; } if (y.ed) { if (gotEd(rk, m, y, me)) await saveItem(items.get(y.ed)); return; } if (y.lv) { if (m.r) return; if (!me) { if (box.open[rk] || inRoom(rk).length) await note(rk, `${nameOf(m.f)}님이 나갔어요`, m.at); return; } if (inRoom(rk).some(o => o.at > m.at)) { for (const o of inRoom(rk)) if (o.at <= m.at) { if (o.v) { o.h = 1; await saveItem(o); } else await dropItem(o.id); } return; } await clearRoom(rk, true); if (live() && view.k === rk && /^(room|info|pick)$/.test(view.pg || '')) go({ tab: 'ch' }); return; } if (y.fd) { const z = items.get(qid(y.fd)); if (!me && z && z.mine && keyOf(z) === rk && !(z.fw1 || []).includes(m.f)) { z.fw1 = [...(z.fw1 || []), m.f].slice(-50); await saveItem(z); await note(rk, `↪ ${nameOf(m.f)}님이 내가 보낸 ${z.kind === 'text' ? '글을' : '자료를'} 다른 대화방에 전달했어요`); } return; } if ('pn' in y) { if (gotPin(rk, m, y)) await saveBox(); return; } if (y.rn) { await gotRn(m.r || (me && isG(y.k) ? y.k : ''), m, y, me); return; } const g = m.r && groupOf(m.r), w = box.rooms[m.r]; if (!g || !w || g.own !== m.f) return; const lg = JSON.stringify([y.t, y.d, y.p]), l0 = w.lg; w.lg = lg; if (w.nv && (l0 == null || l0 === lg)) { await saveBox(); return; } if (w.nv) { w.nv = m.at; w.im = ''; w.pp = -1; } const t = tx1(y.t, 30), was = w.t; w.t = t; w.d = tx1(y.d, 40); w.pic = Number.isInteger(y.p) && PICS[y.p] ? y.p : 0; await saveBox();
    if (!me && was != null && was !== t && t && live()) await note(m.r, `방장이 대화방 이름을 '${t}'${euro(t)} 바꿨어요`); return;
  }
  const exF = () => old1 ? 0 : x.ex ? m.at + DAY : ttlOf(rk) ? Math.max(m.at, ttlOf(rk)) + DAY : 0; let ex = exF(); if (ex && ex <= Date.now()) return;   /* 이미 하루가 지난 것은 저장도 표시도 하지 않음 */
  const ho = old1 && x.text ? JSON.parse(x.text) : null, sg = m.n > 1 && !(old1 && (!ho || ho.vr || ho.vb)), fz = Math.max(+m.size || 0, +x.size || 0), ok9 = (box.gb || {})[m.id];
  if (X && m.n) { const h = { k: ho && !ho.vb && !ho.vr ? String(ho.room || ho.f || rk) : rk, w: me ? '' : m.f, kind: ho ? String(ho.kind || 'file') : x.kind, fn: String((ho ? ho.fn : x.name) || '').slice(0, 120), z: fz, at: m.at }; if (sg && fz > BIGN && !ok9) { X.hd = h; return 'hd'; } X.h9 = h; }   /* 큰 파일은 눌러야 받음 */
  let parts = new Array(m.n), i = 0; const pre = sg ? sgK(m.id, hex(await sha(fk)).slice(0, 12)) : '', KS = sg ? await sgAll(pre) : [], had = new Set(KS.filter(k => !k.endsWith(':m')).map(k => +k.slice(pre.length))), mv = new Set(); if (!live()) return;
  if (KS.includes(pre + 'm')) { const z = await tx(['b'], 'readonly', t => t.objectStore('b').get(pre + 'm')), to = K.acc + ':' + (ho ? String(ho.id) : m.id); if (!live()) return; if (z && z.to === to) for (const k of await sgAll(to + ':')) { const j = +k.slice(to.length + 1); if (j < m.n && !had.has(j)) { had.add(j); mv.add(j); } } if (!live()) return; }   /* 옮기다 꺼진 것: 이미 제자리에 간 조각은 다시 받지 않음 */
  if (sg) { for (const j of had) if (step) step(); const need = fz * (1 - had.size / m.n) + (fz > BIGN ? fz : 0) + 10 * 1048576, fr = await freeB(); if (!live()) return; if (need > fr) throw Object.assign(new Error('x'), { full: need - fr }); }
  const one = async () => { while (i < m.n && live()) { const j = i++; if (had.has(j)) continue; try { const d = unb64((await three(() => H.call({ op: 'get', id: m.id, i: j }))).d); await unseal(key, d, `part|${m.id}|${j}|${m.n}`); if (!live()) return; if (sg) await tx(['b'], 'readwrite', t => { t.objectStore('b').put({ k: pre + j, a: K.acc, d }); }); else parts[j] = d; if (step) step(); } catch (e) { i = m.n; throw e; } } };
  if (m.n) { const Q = await Promise.allSettled([one(), one(), one()]), er = Q.find(x => x.status === 'rejected'); if (er) throw er.reason; if (!live()) return; if (sg) parts = { from: pre, n: m.n, id: m.id, mv, ok: live }; ex = exF(); if (ex && ex <= Date.now()) return; }   /* 받는 사이 하루 뒤 지우기가 켜졌을 수 있음 */
  if (ho) { const y = ho; if (y.vr || y.vb) { await gotMv(y, m, key, parts, live); return; } }
  if (old1) { await gotOld(m, x, key, fk, parts, live); return; } const rdn = me || (st.rdl || []).includes(m.id) ? 1 : 0;
  if (await wr1(async () => {
    if (!live()) return 1; const v9 = items.get(m.id); if (!vids.has(m.id) && !(v9 && v9.v && v9.h)) { await putIn(); return 0; }   /* 이미 자료함 줄로 와 있으면 덮어쓰지 않고, 모자란 파일만 채움 */
    const z = (box.vi || {})[m.id]; if (z && !z.f && z.n === m.n && z.p === hex(await sha(fk)).slice(0, 12)) { const k = K.acc + ':' + m.id, ac = K.acc, ep = epoch; svOn(parts, 1); try { if (!await mvP(k, ac, parts, ep) || !await rowP(k, ac, parts, ep, () => { })) return 1; } finally { svOn(parts, -1); } z.f = 1; delete (box.vw || {})[m.id]; vmQ('vo', [m.id]); await saveBox(); } return 1;
  })) return; if (me && live()) try { await vCopy(items.get(m.id), sg ? null : parts); } catch (e) { } return;
  function putIn() { return saveItem({ id: m.id, room: m.r, f: me ? (m.r ? st.code : rk) : m.f, name: me ? st.name || '' : m.name, at: m.at, kind: x.kind, fn: String(x.name || '').slice(0, 120), mime: String(x.mime || ''), text: String(x.text || ''), size: +x.size || 0, sec: Math.min(999, +x.sec || 0), ...(qid(x.q) ? { q: x.q } : {}), ...(x.kind === 'text' ? xtF(x.xt) : {}), n: m.n, dl: x.dl ? 1 : 0, fk: b64(fk), mine: me, v: 0, h: 0, sn: rdn, folder: '', rd: rdn, rs: rdn, dr: 0, ex }, parts); }
}
async function openData(o) {
  if (vmAway(o)) throw new Error('이 자료는 아직 다른 기기에 있어요 · 자료를 눌러 [가져오기]를 해 주세요'); const key = await aes(unb64(o.fk)), k = K.acc + ':' + o.id, out = [];
  for (let i = 0; i < o.n; i++) { const r = await tx(['b'], 'readonly', t => t.objectStore('b').get(k + ':' + i)); if (!r) throw new Error('휴대폰에서 자료를 찾을 수 없어요'); out.push(new Blob([await unseal(key, r.d, `part|${o.pid || o.id}|${i}|${o.n}`)])); }
  return new Blob(out, { type: o.mime });
}

/* ---------- 1.12.0 내 기기끼리 맞추기 ----------
   회원 열쇠는 하나: 휴대폰이 QR 로 새 기기에만 암호화해서 넘김. 서버는 QR 의 글자를 모르므로 풀 수 없음.
   보낸 글은 내 다른 기기에도 함께 가고, 지우기 · 방 이름 · 알림 · 확인한 열쇠는 나에게 보내는 조용한 암호문(syn)으로 맞춤 */
const ME1 = '@me'; let hold = new Map(), synT = 0, hqRun = 0, pairR = null, cam = null;
const linked = () => !!(dvR && dvR.lk), many = () => !!(st && !st.other && !st.cached && st.devs && st.devs.length > 1), noSec = () => linked() && !(box && box.sf), bgSeen = id => !!((inq.get(id) || {}).hd && (box.gs || {})[id]), holdC = () => [...hold.values()].filter(m => !m.q).length + [...inq.keys()].filter(bgSeen).length;
const blkd = c => !!st && (st.blocked || []).some(b => b.c === c);   /* 내가 차단한 사람인가 */
const hid = o => !o.mine && o.kind !== 'sys' && blkd(o.f);   /* 차단한 사람의 글: 접어 둠 */
const pkH = async pk => b64u((await sha(te.encode('pk|' + pk))).subarray(0, 18));
/* 연결되지 않은 기기로 열렸을 때 */
async function noDev(s, live) {
  const d = await dvOf(); if (!live()) return; if (d.lk || s.cut) { await dropMe('이 기기의 연결이 끊어져서, 이 기기에 있던 글과 자료를 지웠어요'); return; }
  st = Object.assign({ friends: [], rooms: [], inbox: [], delreq: [], blocked: [], code: '', max: 0, part: 0 }, st, { v: s.v, lk: s.lk, name: s.name, reg: 1, other: 1, nd: 1, devs: [], sent: [], off: (st && st.off) || 0 }); delete st.cached; if (!st.code) st.code = '-';
  for (const g of st.rooms) if (g.s) g.s = 1; inq.clear(); shNow(); say2('');
}
async function dropMe(msg) { const acc = K ? K.acc : await accId(); lock(); await wipe(acc); await dvOf(true); if (host && host.isConnected) { noAsk = 1; await start(); noAsk = 0; toast(msg); } }
/* 다른 내 기기로 옮길 설정: 방 이름 · 알림 · 확인한 열쇠 */
async function synBox() {
  const srt = o => Object.fromEntries(Object.entries(o || {}).sort((a, b) => a[0] < b[0] ? -1 : 1)), nick = {}, own = {}, pins = {};
  for (const k in box.rooms) { const w = box.rooms[k]; if (w.nick) nick[k] = w.nick; if (w.nv) own[k] = [w.t || '', w.d || '', w.pic || 0, w.nv, 'pp' in w ? w.pp : -1, w.ol ? 1 : 0]; else if (w.own === st.code && w.t != null) own[k] = [w.t || '', w.d || '', w.pic || 0]; }
  for (const c in box.pins) { const p = box.pins[c]; if (p.pk && p.pk !== '-' && (p.ver === p.pk || p.old.length || p.kx != null)) pins[c] = [await pkH(p.pk), p.ver === p.pk ? 1 : 0, ...(p.kx != null ? [p.kx] : [])]; }
  const sn = o => srt(noN(o));
  return { pf: sn(box.pf), um: sn(box.um), arc: sn(box.arc), ak: [box.arcK ? 1 : 0, box.arcH ? 1 : 0], nk: srt(box.nk), mute: sn(box.mute), nc: sn(box.nc), nl: sn(box.nl), xa: sn(box.xa), ...(Object.keys(box.kw).length ? { kw: srt(box.kw) } : {}), ...(box.aw == null ? {} : { aw: box.aw }), ...(box.nq ? { nq: 1 } : {}), ...((box.nd || []).length ? { nd: box.nd } : {}), nick: srt(nick), own: srt(own), pins: srt(pins) };
}
const synHash = async () => hex(await sha(te.encode(JSON.stringify(await synBox())))).slice(0, 24);
function synSoon() { clearTimeout(synT); if (fol || !many()) return; synT = setTimeout(() => synGo().catch(() => { }), 1200); }
async function synGo() {
  if (!K || !many()) return; const k = K, j = await synHash(); if (K !== k || box.sj === j) return; const was = box.sj; box.sj = j; box.sa = Date.now() + (st.off || 0); await saveBox(); const b = await synBox();
  try { await tell({ t: 'b', b }); } catch (e) { if (K === k) box.sj = was || ''; }
}
const tell = o => sendOne({ kind: 'syn', text: JSON.stringify(o) }, ME1, 1, () => { });
/* 이 기기에서 지운 것을 다른 내 기기에서도. all: 자료함에 담은 것까지 */
const tellDel = (ids, all) => { ids = ids.filter(i => !isN((items.get(i) || {}).room)); if (many() && ids.length) tell({ t: 'd', ids, all: all ? 1 : 0 }).catch(() => { }); };
async function gotSyn(y, at, live) {
  if (y.t === 'd') {
    for (const id of (Array.isArray(y.ids) ? y.ids : []).slice(0, 500)) {
      if (!live()) return; if (inq.has(id)) { inq.delete(id); got(id); } if (hold.has(id)) { hold.delete(id); got(id); }
      const o = items.get(id); if (o) { if (o.v && !y.all) { o.h = 1; await saveItem(o); } else { await dropItem(id); if (y.all) await goneMark(o); } } else if (y.all && vids.has(id)) await dropLocked(id);
    }
    return;
  }
  if (y.t === 'vk' || y.t === 'vq') { await gotVk(y, live); return; }
  if (y.t === 'vd') { await gotVd(y, live); return; }
  if (/^v[anwof]$/.test(y.t)) { await vmSyn(y); return; }
  if (y.t === 've') { if (y.d === st.dv && box.hz) { delete box.hz; box.va = ''; await saveBox(); vmSoon(); if (live1()) paint(); } return; }
  if (y.t === 'h' && y.d !== st.dv && vdOn()) { const f = Math.max(0, +y.f || 0), L = Object.entries(box.tb || {}).filter(e => Math.abs(e[1]) >= f - DAY).map(e => e[0]); vmQ('tq', L); vmQ('vz', [y.d]); await saveBox(); vdSend(); }   /* 오래 쉰 기기에 그동안 지운 번호를 다시 알림 */
  if (y.t === 'w') { if (typeof y.k === 'string') await wipeRoom(y.k); return; }
  if (y.t === 'h') { const D = (st && st.devs) || [], a = D.find(d => d.id === y.d); if (a && y.d !== st.dv && (a.main || !linked()) && !box.hq) { box.hq = { d: [], f: Math.max(0, +y.f || 0) }; await saveBox(); } return; }   /* 오래 쉬었다 돌아온 내 기기가 빠진 글을 부탁함 */
  if (y.t !== 'b' || at < (box.sa || 0)) return; const b = y.b || {}, str = (o, n) => Object.fromEntries(Object.entries(o || {}).filter(e => typeof e[1] === 'string').map(e => [e[0], tx1(e[1], n)]));
  for (const n of ['pf', 'um']) if (b[n] && typeof b[n] === 'object') box[n] = Object.fromEntries([...Object.entries(b[n]).filter(e => e[1] > 0 && !isN(e[0])).map(e => [e[0], +e[1]]), ...Object.entries(box[n] || {}).filter(e => isN(e[0]))]);
  if (b.arc && typeof b.arc === 'object') { box.arc = Object.fromEntries([...Object.entries(b.arc).filter(e => e[1] > 0 && !isN(e[0])).map(e => [e[0], +e[1]]), ...Object.entries(box.arc || {}).filter(e => isN(e[0]))]); if (Array.isArray(b.ak)) { box.arcK = b.ak[0] ? 1 : 0; box.arcH = b.ak[1] ? 1 : 0; } }
  if (b.nc && typeof b.nc === 'object') { box.nc = Object.fromEntries(Object.keys(b.nc).filter(isG).map(k => [k, 1])); puSoon(); }
  /* 1.19 방마다 나중에 바꾼 쪽을 따름 (두 기기에서 따로 바꿔도 하나가 사라지지 않게). 옛 화면을 쓰는 내 기기는 nl 을 안 보냄: 그때는 그대로 둠 */
  let lag = 0; const keep = {}; if (b.nl && typeof b.nl === 'object') { const N = Object.fromEntries(Object.entries(b.nl).filter(e => e[1] && typeof e[1] === 'object').slice(0, 1000).map(([k, x]) => [k, { l: [1, 2, 3].includes(x.l) ? x.l : 0, p: (Array.isArray(x.p) ? x.p : []).filter(cid).slice(0, 10), s: x.s ? 1 : 0, t: +x.t || 0, w: +x.w || 0 }])); for (const k in box.nl) if (!N[k] || (box.nl[k].t || 0) > N[k].t) { N[k] = box.nl[k]; keep[k] = N[k].l; lag = 1; } box.nl = N; }
  if (b.xa && typeof b.xa === 'object') box.xa = Object.fromEntries(Object.keys(b.xa).filter(cid).slice(0, 200).map(c => [c, 1])); else if (b.nl) box.xa = {}; if ([0, 10, 30, 60].includes(b.aw)) box.aw = b.aw; if (b.nq) box.nq = 1; if (Array.isArray(b.nd)) box.nd = [...new Set([...(box.nd || []), ...b.nd.filter(x => typeof x === 'string').map(x => x.slice(0, 40))])].slice(-200);
  const kwB = b.kw && typeof b.kw === 'object' ? b.kw : {}; for (const [c, v] of Object.entries(kwB).slice(0, 1000)) if (cid(c) && Number.isFinite(v) && Math.abs(v) > Math.abs(box.kw[c] || 0)) box.kw[c] = v; for (const c in box.kw) if (Math.abs(+kwB[c] || 0) < Math.abs(box.kw[c])) lag = 1;   /* 1.20 사람마다 나중에 누른 쪽을 따름 */
  box.nk = str(b.nk, 30); box.mute = Object.fromEntries(Object.keys(b.mute || {}).map(k => [k, 1])); const nick = str(b.nick, 30); for (const k in box.rooms) box.rooms[k].nick = nick[k] || '';
  for (const k in keep) if (keep[k]) box.mute[k] = 1; else delete box.mute[k]; puSoon();
  for (const k in b.own || {}) { const w = box.rooms[k], v = b.own[k]; if (w && Array.isArray(v) && (+v[3] || 0) >= (w.nv || 0)) { if (v[3]) { if (v[3] !== w.nv) w.im = ''; w.nv = +v[3]; w.pp = Number.isInteger(v[4]) && PICS[v[4]] ? v[4] : -1; w.ol = v[5] ? 1 : 0; } w.t = tx1(v[0], 30); w.d = tx1(v[1], 40); w.pic = Number.isInteger(v[2]) && PICS[v[2]] ? v[2] : 0; } }
  for (const c in b.pins || {}) { const p = box.pins[c], f = [...st.friends, ...st.rooms.flatMap(g => g.mem)].find(x => x.c === c && x.pk), v = b.pins[c]; if (!p || !f || !Array.isArray(v) || await pkH(f.pk) !== v[0]) continue; if (p.pk !== f.pk) { p.old = [p.pk, ...p.old].slice(0, 5); p.pk = f.pk; } p.ver = v[1] ? f.pk : ''; if (p.ver) delete p.uv; if (typeof v[2] === 'string') { if (/^[\w-]{24}$/.test(v[2])) p.kx = v[2]; else if (p.kx) kfClr(p); } if (p.ver && p.kx) kfClr(p); }
  box.sa = at; box.sj = lag ? '' : await synHash(); await saveBox();
}
/* ---------- 기기 연결 ---------- */
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', pairT = c => c.replace(/(.{4})(?=.)/g, '$1-'), pairC = s => { const c = String(s || '').trim().toUpperCase().replace(/^MNM1:/, '').replace(/[\s-]/g, ''); return /^[A-HJ-NP-Z2-9]{16}$/.test(c) ? c : ''; };
async function pairKey(c) { const k = await SC.importKey('raw', te.encode(c), 'PBKDF2', false, ['deriveBits']), b = new Uint8Array(await SC.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(TAG + '|pair|' + await accId()), iterations: 200000 }, k, 416)), o = { pid: hex(b.subarray(0, 20)), key: await aes(b.slice(20)) }; b.fill(0); return o; }
/* 새 기기 쪽: 번호를 띄우고 휴대폰을 기다림 */
function pairX() { if (pairR) { clearTimeout(pairR.tm); pairR = null; } }
function pairShow(h) { if (K) { if (view.pg !== 'link') return; head(srv19() ? 'QR로 연결하기' : '휴대폰과 연결', 1); } else { view.gate = 'link'; q('nav').hidden = q('footer').hidden = true; head(srv19() ? 'QR로 연결하기' : '휴대폰과 연결'); } body(h + (K && !srv19() ? '' : '<button class="t" data-act="linkNo">뒤로</button>')); }
async function pairGo() {
  pairX(); askX(); const x = pairR = { tm: 0 }, on = () => pairR === x && host && host.isConnected; pairShow('<p class="m" role="status">연결 번호를 만드는 중…</p>');
  const fail = e => { if (on()) pairShow(`<div class="c"><b>연결하지 못했어요</b><p class="e">${esc(errT(e))}</p><button class="a" data-act="linkGo2">다시 하기</button></div>`); };
  try {
    await loadPq(); await loadJs('vault-qr.js', () => !!window.VaultQR); const s = await H.call({ op: 'state' }); if (!on()) return; if (s.dv && !chLost) await H.call({ op: 'devX', id: s.dv }).catch(() => { }); await dvOf(chLost ? 2 : true);   /* 연결만 되고 자료를 못 받은 채 멈췄던 자리를 비움 */
    const c = [...rnd(16)].map(b => B32[b & 31]).join(''), k = await pairKey(c); if (!on()) return; await H.call({ op: 'pair', pid: k.pid, name: dvName(), old: askOld() }); if (!on()) return;
    pairShow(`<div class="c lk1"><b>${srv19() ? '쓰던 기기에서 이 그림을 비춰 주세요' : '휴대폰에서 이 그림을 비춰 주세요'}</b><div class="qr" role="img" aria-label="연결 QR">${window.VaultQR('MNM1:' + c)}</div><p class="lkc" aria-label="연결 번호">${pairT(c)}</p><small>1. ${srv19() ? '쓰던 휴대폰이나 PC' : '휴대폰'}에서 말앤말 대화방을 열어요<br>2. 내정보 → 다른 기기 연동 → ${srv19() ? '[QR로 연결하기]' : '[기기 연결하기]'}를 눌러요<br>3. 이 그림을 비추거나, 위 번호를 적어요</small><small>번호는 10분 동안 한 번만 쓸 수 있어요. 다른 사람에게 보여 주지 마세요.</small></div>`);
    const loop = async () => {
      if (!on()) return; let r; try { r = await H.call({ op: 'pairGet', pid: k.pid }); } catch (e) { if (!on()) return; if (!isNet(e)) throw e; x.tm = setTimeout(() => loop().catch(fail), 3000); return; }
      if (!on()) return; if (r.end) { pairShow('<div class="c"><b>연결 번호의 시간이 지났어요</b><button class="a" data-act="linkGo2">새 번호 만들기</button></div>'); return; }
      if (r.wait) { x.tm = setTimeout(() => loop().catch(fail), 2000); return; } pairShow('<p class="m" role="status">휴대폰에서 넘겨받는 중…</p>');
      await adopt(JSON.parse(td.decode(await unseal(k.key, unb64(r.m), 'pair|' + k.pid))), () => H.call({ op: 'pairGet', pid: k.pid, ok: 1 }));
    };
    await loop();
  } catch (e) { fail(e); }
}
async function adopt(d, fin) {
  const s = unb64(d.sec), pk = unb64(d.pk), was = K, B = d.box, no = () => new Error('넘겨받은 내용이 맞지 않아요 · 다시 해 주세요'); if (s.length < 2000 || pk.length !== 1216 || !B) throw no(); if (b64(window.VaultPQ.x25519.getPublicKey(s.slice(0, 32))) !== b64(pk.subarray(0, 32))) throw no();
  if (was) {   /* 다른 열쇠로 쓰던 기기: 지난 글은 두고 열쇠만 바꿈 */
    await krSet(kr => { kr.sec = b64(s); }, (t, y) => { y.pk = b64u(pk); }); K.xs.fill(0); K.ks.fill(0); K.xs = s.slice(0, 32); K.ks = s.slice(32); K.pk = pk;
    for (const x of ['pins', 'rooms', 'nk', 'mute', 'nl', 'xa', 'kw', 'open', 'past']) Object.assign(box[x], B[x]); if ([0, 10, 30, 60].includes(B.aw)) box.aw = B.aw; if (B.nq) box.nq = 1; if (B.po) box.po = 1; if (B.kfe) box.kfe = { ...box.kfe, ...B.kfe }; if ((B.kfq || []).length) box.kfq = [...(box.kfq || []).filter(z => !B.kfq.some(x => x.t === z.t)), ...B.kfq].slice(-10); chg = {}; bad = {};
  } else await plant(s.slice(0, 32), s.slice(32), pk, Object.assign({ folders: [] }, B));
  s.fill(0); await dvSet(1); dvT = chLost = 0; chipF(0); await saveBox(); await fin().catch(() => { }); pairX(); askX(); st = null; pre = null; stK = ''; joinRun = farT = ''; farOn = 0; view = { tab: 'ch' }; await enter(); toast('연결했어요 · 다음부터는 로그인만 하면 돼요');
}
/* 휴대폰 쪽: QR 을 읽거나 번호를 적음 */
function camX() { const c = cam; cam = null; if (c) { clearTimeout(c.tm); if (c.s) c.s.getTracks().forEach(t => t.stop()); } }
async function camGo() {
  camX(); const c = cam = { tm: 0, s: null }, on = () => cam === c && view.pg === 'scan', say = m => { const e = q('#cams'); if (e) e.textContent = m; };
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('x');
    const [s] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then(s => { c.s = s; if (!on()) { s.getTracks().forEach(t => t.stop()); throw new Error('x'); } return s; }), loadJs('vault-scan.js', () => !!window.jsQR)]); if (!on()) return;
    const v = q('#cam'), g = document.createElement('canvas'), z = g.getContext('2d', { willReadFrequently: true }); v.srcObject = s; v.muted = true; v.playsInline = true; await v.play(); say('새 기기 화면의 그림을 비춰 주세요');
    const look = async () => {
      if (!on()) return;
      if (v.videoWidth) { const r = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight)); g.width = v.videoWidth * r; g.height = v.videoHeight * r; z.drawImage(v, 0, 0, g.width, g.height); const f = window.jsQR(z.getImageData(0, 0, g.width, g.height).data, g.width, g.height, { inversionAttempts: 'dontInvert' }), t = f && /^MNM1:/.test(f.data) && pairC(f.data); if (t) { camX(); await pairOk(t); return; } }
      c.tm = setTimeout(() => look().catch(() => { }), 180);
    }; look().catch(() => { });
  } catch (e) { if (on()) { camX(); const v = q('#cam'); if (v) v.hidden = true; say('카메라를 쓸 수 없어요. 아래에 연결 번호를 적어 주세요.'); } }
}
const giveOf = async k0 => {
  const pins = {}; for (const c in box.pins) { const p = box.pins[c]; if (p.pk && p.pk !== '-') pins[c] = { h: await pkH(p.pk), ...(p.ver === p.pk ? { hv: 1 } : {}), old: [], ver: '', name: p.name, ...(p.fr ? { fr: p.fr } : {}), ...(p.x ? { x: p.x } : {}), ...(p.kx ? { kx: p.kx, ...(p.kr ? { kr: p.kr } : {}), ...(p.ko ? { ko: 1 } : {}), ...(p.km ? { km: 1 } : {}) } : {}) }; }
  return te.encode(JSON.stringify({ v: 1, sec: k0.kr.sec, pk: b64u(k0.pk), box: { pins, rooms: box.rooms, nk: box.nk, mute: noN(box.mute), nl: noN(box.nl), xa: noN(box.xa), ...(Object.keys(box.kw).length ? { kw: box.kw } : {}), ...(box.aw == null ? {} : { aw: box.aw }), ...(box.nq ? { nq: 1 } : {}), ...(box.po ? { po: 1 } : {}), ...(Object.keys(box.kfe || {}).length ? { kfe: box.kfe } : {}), ...((box.kfq || []).length ? { kfq: box.kfq } : {}), open: box.open, past: box.past, fz: box.fz || 0 } }));
};
/* ---------- 1.18.0 새 기기에서 로그인 → 쓰던 기기에서 [허용] 한 번 ----------
   새 기기는 임시 열쇠(pk)와 무작위 값(x)의 지문만 먼저 맡김 → 쓰던 기기가 임시 열쇠(r)를 냄 → 새 기기가 pk·x 를 밝힘 → 두 기기가 pk·x·r 로 같은 여섯 자리 숫자를 만듦.
   서버가 가운데에서 열쇠를 바꿔 끼우려면 숫자를 미리 맞혀야 해서 두 화면의 숫자가 달라짐. 회원 열쇠는 두 임시 열쇠로만 풀리게 잠가 넘김 (서버는 못 풂) */
const srv19 = () => verOk(1, 9, 0), ASKN = 6, numT = n => n.slice(0, 3) + ' ' + n.slice(3);
const askC = async (k, x, pk) => b64u(await sha(cat(te.encode(TAG + '|askc|' + k + '|'), x, pk)));
const askNum = async (pk, x, r) => { const h = await sha(cat(te.encode(TAG + '|askn|' + await accId() + '|'), pk, x, r)); return String(new DataView(h.buffer, h.byteOffset).getUint32(0) % 1000000).padStart(6, '0'); };
async function askKey(a, b, pk, x, r, ct) { const ss = cat(a, b); a.fill(0); b.fill(0); const ik = await SC.importKey('raw', ss, 'HKDF', false, ['deriveKey']); ss.fill(0); return SC.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: await sha(cat(pk, x, r, ct)), info: te.encode(TAG + '|ask') }, ik, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
/* 새 기기 쪽. 다시 하거나 QR 로 바꾸면 앞의 물음을 거두어, 쓰던 기기에 확인 창이 두 번 뜨지 않게 함 */
let askW = null, askId = ''; const askOld = v => { try { if (v) { sessionStorage.setItem('mnm-ask', v); localStorage.setItem('mnm-ask', v); } return askId = v || sessionStorage.getItem('mnm-ask') || localStorage.getItem('mnm-ask') || askId; } catch (e) { return askId = v || askId; } };
function askX() { const w = askW; askW = null; if (w) { clearTimeout(w.tm); if (w.xs) w.xs.fill(0); if (w.sk) w.sk.fill(0); } }
function askShow(h) { if (K) { if (view.pg !== 'link') return; head('이 기기 연결', 1); } else { view.gate = 'link'; q('nav').hidden = q('footer').hidden = true; head(title1()); } body(h); }
const askNo = () => chLost && cfN < 3 ? '<button class="t" data-act="askBk">뒤로</button>' : `${chLost ? `<small class="hint">새로 시작하면 ${THIS()}의 지난 대화가 지워져요.</small>` : ''}<button class="t" data-act="askNew">쓰던 기기가 하나도 없어요</button>`, THIS = () => dkt() ? '이 컴퓨터' : TCH ? '이 휴대폰' : '이 기기';
const askFt = () => `<button class="t" data-act="linkQr">확인 창이 안 뜨면 QR로 연결하기</button>${K ? '' : askNo() + (farI === 2 ? `<div class="ls">${row('phone', '', 'lock', '휴대폰 자료함 막기', '휴대폰을 잃어버렸을 때 여기서 막아요')}</div>` : '')}`;
/* 휴대폰의 인터넷 창에서는 저절로 묻지 않음 (홈 화면 앱이 바로 그 '쓰던 기기'일 때가 많음) */
function askTab() { askX(); askShow(`<div class="c"><b>홈 화면의 말앤말 앱에서 열어 주세요</b><p>쓰던 대화는 홈 화면의 말앤말 앱에 있어요. 거기서 열면 바로 이어져요.</p><button data-act="askGo">이 창에서도 쓰기</button></div>${K ? '' : askNo()}`); }
async function askGo() {
  askX(); pairX(); const w = askW = { tm: 0, n: 0, at: Date.now() }, on = () => askW === w && host && host.isConnected && (K ? view.pg === 'link' : view.gate === 'link'), end = (t, p) => { if (!on()) return; askX(); askShow(`<div class="c"><b>${t}</b>${p ? `<p>${p}</p>` : ''}<button class="a" data-act="askGo">다시 하기</button></div>${askFt()}`); };
  askShow(`<div class="c lk1"><b>쓰던 기기에서 허용해 주세요</b><p>쓰고 있는 휴대폰이나 PC에서 말앤말 대화방을 열면 확인 창이 떠요. 두 화면의 숫자가 같으면 [허용]을 눌러 주세요.</p><div class="lkc akn" id="askn" aria-live="polite" aria-label="확인 숫자">· · ·</div><p id="asks" class="m" role="status">쓰던 기기를 기다리는 중이에요…</p><small>허용하면 지난 대화까지 그대로 이어져요. 다음부터는 로그인만 하면 돼요.</small></div>${askFt()}`);
  const say = t => { const e = on() && q('#asks'); if (e && e.textContent !== t) e.textContent = t; };
  try {
    await loadPq(); const s = await H.call({ op: 'state' }); if (!on()) return; if (s.dv && !chLost) await H.call({ op: 'devX', id: s.dv }).catch(() => { }); await dvOf(chLost ? 2 : true); if (!on()) return;   /* 연결만 되고 자료를 못 받은 채 멈췄던 자리를 비움 */
    const { kem, x25519 } = window.VaultPQ, kp = kem.keygen(), X = Array.from({ length: ASKN }, () => rnd(32)); w.xs = rnd(32); w.sk = kp.secretKey; const pk = cat(x25519.getPublicKey(w.xs), kp.publicKey), c = await Promise.all(X.map((x, i) => askC(i, x, pk))), id = c[0]; if (!on()) return;
    const old = askOld(); askOld(id); await H.call({ op: 'ask', c, name: dvName(), old }); let k = -1, r = null, shown1 = 0;
    const loop = async () => {
      if (!on()) return; let a; try { a = await H.call({ op: 'askGet', id }); } catch (e) { if (!on()) return; if (!isNet(e)) throw e; w.tm = setTimeout(go1, 3000); return; } if (!on()) return;
      if (a.no) { end('쓰던 기기에서 허용하지 않았어요', '잘못 눌렀다면 10분 뒤에 다시 해 주세요.'); return; } if (a.end) { end('기다리는 시간이 지났어요', '쓰던 기기를 옆에 두고 다시 해 주세요.'); return; }
      if (a.m) {
        if (a.k !== k || !r) throw new Error('넘겨받은 내용이 맞지 않아요 · 다시 해 주세요'); say('대화를 넘겨받는 중이에요…'); const u = unb64(a.m), ct = u.subarray(0, 1088); let d; try { d = JSON.parse(td.decode(await unseal(await askKey(x25519.getSharedSecret(w.xs, r), kem.decapsulate(ct, w.sk), pk, X[k], r, ct), u.subarray(1088), 'ask|' + id))); } catch (e) { throw new Error('넘겨받은 내용이 맞지 않아요 · 다시 해 주세요'); }
        if (on()) await adopt(d, () => H.call({ op: 'askGet', id, ok: 1 })); return;
      }
      if (Number.isInteger(a.k) && a.k > k && a.k < ASKN) {   /* 쓰던 기기가 확인 창을 엶 (다른 기기로 옮겨 가면 숫자도 새것). 한 자리의 값은 한 번만 밝힘 */
        const v = unb64(a.r); if (v.length !== 32) throw new Error('넘겨받은 내용이 맞지 않아요 · 다시 해 주세요'); k = a.k; r = v; const n = await askNum(pk, X[k], r); await H.call({ op: 'askRe', id, k, pk: b64u(pk), x: b64u(X[k]) }); if (!on()) return; q('#askn').textContent = numT(n); say('숫자가 같으면 쓰던 기기에서 [허용]을 눌러 주세요'); shown1 = 1;
      } else if (!shown1 && Date.now() - w.at > 40000) say('아직 기다리고 있어요 · 쓰던 기기에서 말앤말 대화방을 열어 주세요');
      w.tm = setTimeout(go1, Date.now() - w.at > 180000 ? 3000 : 1200);
    }, go1 = () => loop().catch(fail), fail = e => { const m = errT(e); end('연결하지 못했어요', esc(m)); };
    await loop();
  } catch (e) { end('연결하지 못했어요', esc(errT(e))); }
}
/* 쓰던 기기 쪽: 확인 창 */
let askR = null, askT = 0; const askSkip = new Set();
function askTick() {
  clearTimeout(askT); if (askR || fol || vrK || !K || !box || !st || st.other || st.cached || st.closed || !host || !host.isConnected) return; const a = (st.asks || []).find(x => !askSkip.has(x.id) && Array.isArray(x.c) && x.c.length === ASKN && now1() - x.at < 600000); if (!a) return;
  if (!seeNow() || root.querySelector('.dlg') || callOn() || view.run || view.pg === 'pw' || view.pg === 'scan') { askT = setTimeout(askTick, 1500); return; } askIn(a).catch(() => { });
}
async function askIn(a, take) {
  const k0 = K, C = a.c.slice(), x = askR = { tm: 0, e: null }, d = document.createElement('div'), prev = root.activeElement; d.className = 'dlg md1 akd'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', '새 기기 확인'); armD(d);
  const on = () => askR === x && K === k0 && d.isConnected, out = () => { clearTimeout(x.tm); if (x.e) x.e.fill(0); d.remove(); if (askR === x) askR = null; if (prev && prev.isConnected) prev.focus(); askT = setTimeout(askTick, 800); }, again = tk => { out(); clearTimeout(askT); askIn(a, tk).catch(() => { }); };
  const draw = h => { d.innerHTML = `<form class="c"><h2 style="font-size:var(--t3,19px)">새 기기에서 로그인했어요</h2>${h}</form>`; d.querySelector('form').onsubmit = e => e.preventDefault(); }, B = (n, t, c) => `<button type="button" data-x="${esc(n)}"${c || ''}>${t}</button>`, later = () => B('later', '나중에', ' class="t" data-no');
  const busy = nm => draw(`<p>${esc(nm)}에서 확인하고 있어요.</p><div class="r">${B('take', '이 기기에서 확인하기', ' class="a"')}</div>${later()}`), bad = t => { if (on()) { askSkip.add(a.id); draw(`<p class="e" role="alert">${esc(t)}</p>${B('later', '닫기', ' class="a" data-no')}`); } };
  let pk = null, X = null, r = null, k = -1, run = 0;
  draw(`<p><b>${esc(a.n)}</b>에서 내 계정으로 로그인했어요. 그 화면의 숫자가 아래와 같으면 허용해 주세요.</p><div class="lkc akn" aria-live="polite" aria-label="확인 숫자">· · ·</div><div class="r">${B('no', '내가 아니에요')}${B('ok', '허용', ' class="a" disabled')}</div><small>내 앞에 있는 내 기기일 때만 허용해 주세요. 허용하면 그 기기에서 내 대화를 보고 보낼 수 있어요.${voN()}</small>${later()}`);
  d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); askSkip.add(a.id); out(); } };
  d.onclick = async e => {
    const t = e.target.closest('[data-x]'), v = t && t.dataset.x; if (!v || run) return; if (v === 'later') { askSkip.add(a.id); out(); if (view.pg === 'dev') paint(); return; } if (v === 'take') { again(1); return; }
    if (v === 'no') { run = 1; t.disabled = true; clearTimeout(x.tm); askSkip.add(a.id); try { const s = await H.call({ op: 'askNo', id: a.id }); if (K !== k0) return; out(); sync(s).catch(() => { }); await ask({ title: '연결을 막았어요', text: '내가 한 로그인이 아니라면 다른 사람이 내 메일이나 구글 계정에 들어와 있을 수 있어요.\n메일이나 구글 계정의 비밀번호를 바꾸고, 말앤말 설정에서 [다른 기기 모두 로그아웃]을 눌러 주세요.', ok: '확인', no: false }); } catch (z) { run = 0; if (on()) bad(errT(z)); } return; }
    if (v !== 'ok' || !pk) return; run = 1; clearTimeout(x.tm); const L = (st.devs || []).filter(y => !y.main), full = L.length >= (st.devMax || 3); let cut = '';
    if (full) { const o = L.filter(y => y.id !== st.dv).sort((p, z) => p.last - z.last)[0]; d.hidden = true; const y = o && await ask({ title: '연결한 기기가 꽉 찼어요', text: `가장 오래 안 쓴 기기는 '${o.name}'(${dAgo(o.last)})예요. 이 기기를 끊고 새 기기를 이을까요?\n끊은 기기를 다음에 열 때 거기에 있는 글과 자료가 지워져요.`, ok: '끊고 허용하기' }); d.hidden = false; if (!y || !on()) { run = 0; if (on()) poll(); return; } cut = o.id; }
    t.disabled = true; t.textContent = '잇는 중…';
    try {
      const { kem, x25519 } = window.VaultPQ, z = kem.encapsulate(pk.subarray(32)), key = await askKey(x25519.getSharedSecret(x.e, pk.subarray(0, 32)), z.sharedSecret, pk, X, r, z.cipherText), m = b64u(cat(z.cipherText, await seal(key, await giveOf(k0), 'ask|' + a.id)));
      const s = await H.call({ op: 'askPut', id: a.id, k, m, cut }); if (K !== k0) return; askSkip.add(a.id); out(); box.hq = { d: [] }; await saveBox(); await sync(s); if (K !== k0) return; if (view.pg === 'dev') paint(); toast('새 기기를 이었어요 · 지난 글도 옮기고 있어요');
    } catch (z) { run = 0; if (on()) bad(errT(z)); }
  };
  q('.p').appendChild(d); { const b = d.querySelector('[data-x=no]'); if (b) b.focus(); }
  const poll = () => { x.tm = setTimeout(look, 900); }, look = async () => {
    if (!on() || run) return; try {
      const s = await H.call({ op: 'askSee', id: a.id, k }); if (!on() || run) return; if (s.end) { askSkip.add(a.id); out(); if (pk) toast('새 기기의 요청이 끝났어요'); if (view.pg === 'dev') paint(); return; } if (s.busy) { busy(s.busy); return; }
      if (s.pk && !pk) { const p = unb64(s.pk), y = unb64(s.x); if (p.length !== 1216 || y.length !== 32 || await askC(k, y, p) !== C[k]) { bad('숫자를 맞추지 못했어요 · 새 기기에서 다시 해 주세요'); return; } const n = await askNum(p, y, r); if (!on()) return; pk = p; X = y; d.querySelector('.akn').textContent = numT(n); const b = d.querySelector('[data-x=ok]'); if (b) b.disabled = false; }
    } catch (e) { if (!isNet(e)) { bad(errT(e)); return; } } if (on()) poll();
  };
  try { await loadPq(); x.e = rnd(32); r = window.VaultPQ.x25519.getPublicKey(x.e); const h = await H.call({ op: 'askHi', id: a.id, r: b64u(r), ...(take ? { take: 1 } : {}) }); if (!on() || run) return; if (h.busy) { busy(h.busy); return; } if (h.end || !(h.k >= 0 && h.k < ASKN)) { bad('시간이 지났거나 다른 곳에서 끝난 요청이에요'); return; } k = h.k; look(); } catch (e) { bad(errT(e)); }
}
const dAgo = t => { const n = Math.floor((Date.now() + (st.off || 0) - t) / DAY); return n < 1 ? '오늘 씀' : n + '일 전에 씀'; };
let pairW = 0;
async function pairOk(c) {
  if (pairW) return; pairW = 1; const k0 = K, w = view, lb = q('#cams'), out = () => { if (K === k0 && view === w) go(w.bk || { pg: 'dev', tab: 'me' }); }; if (lb) lb.textContent = '확인하는 중…';
  try {
    const k = await pairKey(c), s = await H.call({ op: 'pairSee', pid: k.pid }); if (K !== k0 || view !== w) return;
    if (s.left < 1) throw new Error('기기는 ' + (st.devMax || 3) + '대까지 연결할 수 있어요 · 안 쓰는 기기를 먼저 끊어 주세요');
    if (!await ask({ title: `'${s.name || '새 기기'}' 기기를 연결할까요?`, text: '내 앞에 있는 내 기기일 때만 연결해 주세요. 연결하면 그 기기에서 내 대화방의 글을 보고 보낼 수 있어요.\n보안 파일은 그 기기에서 따로 켜야 보여요.' + voN(), ok: '연결하기' }) || K !== k0) { out(); return; }
    const m = b64u(await seal(k.key, await giveOf(k0), 'pair|' + k.pid));
    const r = await H.call({ op: 'pairPut', pid: k.pid, m }); if (K !== k0) return; box.hq = { d: [] }; await saveBox(); await sync(r); go({ pg: 'dev', tab: 'me', bk: { pg: 'set', tab: 'me' } }); toast('연결했어요 · 지난 글도 옮기고 있어요');
  } catch (e) { if (K === k0) { toast(errT(e)); if (view === w) camGo(); } } finally { pairW = 0; }
}
/* 지난 글을 새 기기로: 글은 한데 묶고, 사진 · 파일은 새것부터 모두 합쳐 60MB 까지. 보안 공부방과 보안 파일은 옮기지 않음 */
async function sendOld() {
  if (!many() || (linked() && !srv19())) return; hqRun = 1; const from = (box.hq && box.hq.f) || 0; const k = K, live = () => K === k && many() && !!box.hq;
  try {
    const A = [...items.values()].filter(o => !o.h && o.at >= from && o.kind !== 'sys' && !srOf(keyOf(o)) && (isG(keyOf(o)) ? groupOf(keyOf(o)) : friendOf(keyOf(o)))).sort((a, b) => b.at - a.at), slim = o => { const x = Object.assign({}, o); for (const f of ['fk', 'v', 'va', 'h', 'folder', 'dr', 'pid', 'th']) delete x[f]; return x; };
    if (!box.hq.d.includes('t')) {
      const T = A.filter(o => o.kind === 'text').slice(0, 5000).map(slim);
      for (let i = 0; i < T.length; i += 500) { if (!live()) return; await sendOne({ kind: 'hist', text: '', blob: new Blob([JSON.stringify(T.slice(i, i + 500))]) }, ME1, 1, () => { }); }
      for (const g of st.rooms) { const w = box.rooms[g.r]; if (!w || !w.im) continue; if (!live()) return; await sendOne({ kind: 'room', text: JSON.stringify(Object.assign(JSON.parse(rnMsg(g.r, 0)), { k: g.r })) }, ME1, 1, () => { }); }
      if (!live()) return; box.hq.d.push('t'); await saveBox();
    }
    let sum = 0;
    for (const o of A) {
      if (o.kind === 'text' || !o.dl || !o.n || (sum += o.size) > 62914560) continue; if (!live()) return; if (box.hq.d.includes(o.id)) continue;
      try { await sendOne({ kind: 'hist', text: JSON.stringify(slim(o)), blob: await openData(o) }, ME1, 1, () => { }); } catch (e) { if (isNet(e) || /^오늘은/.test(e.message)) return; }
      if (!live()) return; box.hq.d.push(o.id); await saveBox();
    }
    if (live()) { delete box.hq; await saveBox(); }
  } finally { if (K === k) hqRun = 0; }
}
async function gotOld(m, x, key, fk, parts, live) {
  const fix = (o, more) => { const mine = o.mine ? 1 : 0; return Object.assign({ id: String(o.id), room: String(o.room || ''), f: mine && o.room ? st.code : String(o.f), name: String(o.name || ''), at: +o.at || 0, kind: o.kind, fn: String(o.fn || '').slice(0, 120), mime: String(o.mime || ''), text: String(o.text || ''), size: +o.size || 0, sec: +o.sec || 0, n: 0, dl: 1, fk: '', mine, v: 0, h: 0, sn: 1, folder: '', rd: 1, rs: 1, dr: 0, ex: +o.ex || 0, ...(o.re ? { re: o.re } : {}), ...(o.ed ? { ed: +o.ed || 0 } : {}), ...(qid(o.q) ? { q: o.q } : {}), ...(o.kind === 'text' ? xtF(o.xt) : {}), ...(o.pv && typeof o.pv === 'object' ? { pv: o.pv } : {}) }, more); };
  const okI = o => o && /^m[0-9a-f]{32}$/.test(o.id) && /^(text|image|audio|video|pdf|file)$/.test(o.kind) && !items.has(o.id) && !vids.has(o.id) && !(o.ex && o.ex <= Date.now()) && !!(o.room ? groupOf(o.room) : friendOf(o.f));
  if (x.text) { const o = JSON.parse(x.text); await wr1(async () => { if (live() && okI(o)) await saveItem(fix(o, { pid: m.id, n: m.n, fk: b64(fk) }), parts); }); return; }
  const B = []; for (let i = 0; i < m.n; i++) B.push(await unseal(key, parts[i], `part|${m.id}|${i}|${m.n}`)); const L = JSON.parse(td.decode(cat(...B))); for (const o of L) { if (!live()) return; await wr1(async () => { if (live() && okI(o) && o.kind === 'text') await saveItem(fix(o), []); }); }
}
/* 보안 파일을 이 기기에도 둘지 */
const shOk = o => !srOf(keyOf(o)) && !sec(o) && o.kind !== 'sys';
/* 책갈피: 방마다 하나 */
const pinBar = k => { const z = !secLk(k) && box.pn[k] && qOf(box.pn[k].id, k); return z ? `<div class="n r bmk"><button class="t g" data-act="qGo" data-v="${esc(z.id)}" aria-label="고정한 글로 가기">${ic('pinI')}<span>${esc(qText(z))}</span></button></div>` : ''; };
const markBar = k => { const z = !secLk(k) && qOf(box.bm[k], k); return z ? `<div class="n r bmk"><button class="t g" data-act="qGo" data-v="${esc(z.id)}" aria-label="책갈피로 가기">${ic('mark')}<span>${esc(qText(z))}</span></button><button class="i" data-act="mark" data-v="${esc(z.id)}" aria-label="책갈피 빼기">${ic('x')}</button></div>` : ''; };
/* 고른 글들을 그림 한 장으로 (이 기기 안에서만 만듦) */
async function capPic(L) {
  const W = 750, P = 28, MW = 520, c = document.createElement('canvas'), x = c.getContext('2d'), F = "'Pretendard Variable',Pretendard,system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif", f = (n, w) => { x.font = `${w || 400} ${n}px ${F}`; }, R = []; let y = 28;
  for (const o of L) {
    const im = o.kind === 'image' && !sec(o) && thumbs.get(o.id), T = []; let w = 0, h = 0;
    if (im && im.width) { const r = Math.min(1, 440 / im.width, 520 / im.height); w = im.width * r; h = im.height * r; }
    else { f(27); for (const p of (o.kind === 'text' ? o.text : sec(o) ? '🔒 보안 파일' : KIND[o.kind] + ' ' + (o.fn || '')).split('\n')) { let a = ''; for (const g of p) { if (x.measureText(a + g).width > MW - 44) { T.push(a); a = ''; } a += g; } T.push(a); } w = Math.max(...T.map(t => x.measureText(t).width)) + 44; h = T.length * 38 + 30; }
    const nm = o.mine ? 0 : 34; if (y + nm + h + 60 > 12000) break; R.push({ o, im: im && im.width ? im : null, T, w, h, y: y + nm, nm }); y += nm + h + 52;
  }
  if (!R.length) return null; c.width = W; c.height = Math.round(y + 14); x.fillStyle = '#f6f7f9'; x.fillRect(0, 0, W, c.height); x.textBaseline = 'middle';
  for (const { o, im, T, w, h, y, nm } of R) {
    const l = o.mine ? W - P - w : P; if (nm) { f(21, 600); x.fillStyle = '#44546e'; x.fillText('친구', l + 4, y - 18); } x.save(); x.beginPath(); if (x.roundRect) x.roundRect(l, y, w, h, 24); else x.rect(l, y, w, h);
    if (im) { x.clip(); x.drawImage(im, l, y, w, h); } else { x.fillStyle = o.mine ? '#dfe9f5' : '#ffffff'; x.fill(); f(27); x.fillStyle = '#14233c'; T.forEach((t, i) => x.fillText(t, l + 22, y + 15 + 38 * i + 19)); } x.restore();
    f(19); x.fillStyle = '#5b6b85'; const d = new Date(o.at), t = `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm(o.at)}`; x.fillText(t, o.mine ? W - P - x.measureText(t).width - 4 : l + 4, y + h + 20);
  }
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}
async function capOut(L) {
  const b = await capPic(L); if (!b) { toast('그림을 만들지 못했어요'); return; } const nm = '말앤말_대화.png';
    if (navigator.canShare) try { const F = new File([b], nm, { type: 'image/png' }); if (navigator.canShare({ files: [F] })) { await navigator.share({ files: [F] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = nm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); toast('그림으로 저장했어요');
}
async function tellFw(o) { const k = keyOf(o); if (o.mine || o.f === 'own' || !qid(o.id) || !people(k).some(f => f.ok)) return; const g = isG(k) && groupOf(k), w = g && g.own === st.code && box.rooms[k]; await sendOne({ kind: 'room', text: JSON.stringify({ fd: o.id, ...(w ? { t: w.t || '', d: w.d || '', p: w.pic || 0 } : {}) }) }, k, 0, () => { }); }
const msL = () => (view.ms || []).map(i => items.get(i)).filter(Boolean).sort((a, b) => a.at - b.at);
/* 전달: 다른 방으로 새로 보냄 (보안 파일 · 보안 공부방 글은 안 됨) */
async function fwd(ids) {
  const w = view, L = ids.map(i => items.get(i)).filter(o => o && shOk(o)).sort((a, b) => a.at - b.at), no = ids.length - L.length; if (!L.length) { toast('보안 파일은 전달할 수 없어요'); return; }
  const C = rooms().filter(x => x.k !== w.k && (isG(x.k) ? groupOf(x.k) && !isInv(x.k) : friendOf(x.k))).map(x => x.k); st.friends.forEach(f => { if (f.st === 'on' && f.c !== w.k && !C.includes(f.c) && !duoOf(f.c).length) C.push(f.c); });
  const R = C.filter(k => people(k).some(f => f.ok)).slice(0, 40); if (!R.length) { toast('전달할 다른 대화방이 없어요'); return; }
  const k = await ask({ title: '어디로 전달할까요?', text: (L.length > 1 ? L.length + '개' : titleOf(L[0])) + (no ? `\n보안 파일 ${no}개는 빼고 보내요` : '') + (L.some(o => !o.mine) ? '\n\n받은 글이나 자료를 전달하면 보낸 분에게 알려요.' : ''), list: R.map(k => [k, (srOf(k) ? '🔒 ' : '') + (ttlOf(k) ? '[하루] ' : '') + rmN(k) + (isG(k) && groupOf(k).mem.length > 2 ? ` · ${groupOf(k).mem.length}명` : '')]) }); if (!k || view !== w || !K) return; const ep = epoch, F = [];
  try { for (const o of L) if (o.kind !== 'text') F.push({ kind: o.kind, name: o.fn, mime: o.mime, blob: await openData(o), sec: o.sec || 0 }); } catch (e) { toast(errT(e)); return; } if (ep !== epoch || view !== w) return;
  if (F.length && sending && !sending.txt) { toast('앞의 것을 보내는 중이에요'); return; }
  go({ pg: 'room', k, tab: 'ch', text: '' }); for (const o of L) if (o.kind === 'text') outQ.push({ i: 'o' + hex(rnd(6)), mid: 'm' + hex(rnd(16)), k, t: o.text, q: '', xt: xtFw(o) }); oqSoon(); outShow(); if (!sending) pumpT(); if (F.length) { const left = await sendAll(F, 1); if (left.length) { toast(`${left.length}개를 전달하지 못했어요`); return; } } for (const o of L) { if (ep !== epoch) return; await tellFw(o).catch(() => { }); }
}
const holdBar = k => { const n = [...hold.values()].filter(m => (m.r || m.f) === k).length; return n ? `<div class="n r"><span class="g">🔒 보안 파일 ${n}개는 휴대폰에서 볼 수 있어요</span><button data-act="sfOn">이 기기에서도 보기</button></div>` : ''; };

/* ---------- 내 정보 · 얼굴 ---------- */
const tx1 = (x, n) => [...String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
const PHOTO = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+\/]+={0,2}$/, FACE = /^[a-z]{2,16}_[mf]$/, FACE0 = 'travel_m';
const verOk = (a, b, c) => { const v = String((st && st.v) || srvV).split('.').map(Number); return (v[0] - a || v[1] - b || v[2] - c) >= 0; };
const newSrv = () => !!(st && st.prof);   /* 서버가 1.2.0 이상인지 (초대 링크 · 내 정보 · 접속 상태) */
function myProf(p0) { let p = p0 || null; try { if (!p) p = H.profile && H.profile(); } catch (e) { } if (!p) return null; const ph = p.face === 'photo' && PHOTO.test(p.photo || '') ? p.photo : ''; return { f: ph ? 'photo' : FACE.test(p.face) ? p.face : FACE0, ph, n: tx1(p.name, 12), b: tx1(p.bio, 30), on: p.online === false ? 0 : 1 }; }
/* 앱에서 정한 내 정보와 서버의 것이 다르면 서버를 고침. 사진은 바뀌었을 때만 보냄 */
async function pushProf(p, cur) {
  if (!p) return null; const v = p.ph ? hex(await sha(te.encode(p.ph))).slice(0, 16) : '', c = cur || {};
  if (c.f === p.f && c.n === p.n && c.b === p.b && c.on === p.on && (c.v || '') === v) return null;
  const key = JSON.stringify([p.f, p.n, p.b, p.on, v]); if (cur && profK === key) return null; profK = key;
  const q = { op: 'prof', face: p.f, name: p.n, bio: p.b, online: !!p.on, v }; if (v && c.v !== v) q.photo = p.ph;
  return (await H.call(q)).prof;
}
async function syncProf(live) { if (fol || !newSrv()) return; const r = await pushProf(myProf(), st.prof); if (!r || !live()) return; const was = st.prof.on; st.prof = r; if (r.n) st.name = r.n; if (was !== r.on) refresh(); else soft(); }
const mates = () => { const m = new Map(); if (st) { for (const g of st.rooms) for (const x of g.mem) if (x.p) m.set(x.c, x.p); for (const f of st.friends) if (f.p) m.set(f.c, f.p); } return m; };
async function readFaces() { faces = new Map(); try { const a = await getA(K.acc + ':f'); if (a) for (const [c, x] of JSON.parse(td.decode(await unseal(K.mk, a.e, 'face|' + K.acc)))) if (PHOTO.test(x.d)) faces.set(c, x); } catch (e) { } faceCss(); }
/* 사진은 바뀐 것만 받아서 이 기기에 잠가 둠 */
async function loadFaces(live) {
  const M = mates(), need = [...M].filter(([c, p]) => p.f === 'photo' && p.v && (faces.get(c) || {}).v !== p.v).map(x => x[0]); let ch = 0;
  for (const c of [...faces.keys()]) if (!M.has(c) || M.get(c).f !== 'photo') { faces.delete(c); ch = 1; }
  for (let i = 0; i < need.length; i += 5) { const r = await H.call({ op: 'face', c: need.slice(i, i + 5) }); if (!live()) return; for (const c in r.face) if (PHOTO.test(r.face[c].d)) { faces.set(c, r.face[c]); ch = 1; } }
  if (!ch || !live()) return; faceCss(); shSoon(); soft(); if (view.pg === 'room') paintLog(); const k = K; await putA({ k: k.acc + ':f', e: await seal(k.mk, te.encode(JSON.stringify([...faces])), 'face|' + k.acc) });
}
function faceCss() { const e = root && q('#fst'); if (!e) return; const p = myProf(); const s0 = [...faces].map(([c, x]) => `.f-${c.replace(/[^A-Z0-9]/g, '')}{background-image:url(${x.d})}`).join('') + (p && p.ph ? `.f-me{background-image:url(${p.ph})}` : ''); if (e.textContent !== s0) e.textContent = s0; }
/* 접속 상태. 서버 1.9.1: 지금 앱을 앞에 띄워 보고 있는 사람만 온라인(st.on), 바뀌면 바로 알려 줌. 옛 서버: 3분 안에 앱을 썼으면 온라인. 시각은 서버 시계로 셈 */
/* 1.22.4 입력 중: 글 내용이나 길이는 안 보냄. 서버도 저장하지 않고 그때 보고 있는 화면에만 건넴 (서버 1.10.2).
   보내기: 내가 방금 글을 바꿨을 때만, 4초에 한 번 · 받기: 6초 동안 새 소식이 없으면 스스로 지움 */
let tyS = { k: '', at: 0 }, tyL = 0, tyT = 0; const tyM = new Map(), TY0 = 1798902000000 /* 1.22.7 입력 중은 2027-01-03 0시(한국)부터: 보내지도 보이지도 않고 설정에도 없음 */, tySrv = () => verOk(1, 10, 2), tyOn = () => now1() >= TY0 && !!(K && st && st.rooms && !st.cached && !st.other && !st.closed && st.ty !== 0 && tySrv());
const tySnd = (k, v) => { if (fol) { toW({ t: 'ty', to: fol, k, v, h: K.acc }); return; } if (liveOn()) try { ls.send(JSON.stringify({ i: 0, b: { op: 'typ', ...(isG(k) ? { r: k } : { c: k }), v } })); } catch (e) { } };
function tyIn() {
  const i = q('#txt'), k = view.k, t = Date.now(); if (view.pg !== 'room' || view.edm || !i || !tyOn()) return; if (!i.value.trim()) { tyEnd(); return; }
  if (tyS.k === k && t - tyS.at < 4000) return; if (tyS.k && tyS.k !== k) tyEnd(); if (t - tyL < 1000 || !people(k).some(f => f.ok && f.c !== st.code)) return; tyS = { k, at: t }; tyL = t; tySnd(k, 1);
}
function tyEnd() { const s = tyS; if (!s.k) return; tyS = { k: '', at: 0 }; if (K && Date.now() - s.at < 6500) tySnd(s.k, 0); }
const tyNow = k => { const M = tyM.get(k); return M && tyOn() ? [...M].filter(([c, t]) => t > Date.now() && !blkd(c)).map(([c]) => c) : []; };
function tyGot(m) {
  const c = m.c, k = m.r || c; if (!tyOn() || !cid(c) || c === st.code || blkd(c)) return; const g = isG(k) && groupOf(k); if (isG(k) ? !g || g.me === 'inv' || !g.mem.some(x => x.c === c && !x.w) : !friendOf(k)) return; tySet(k, c, m.v === 1);
}
function tySet(k, c, v) {
  let M = tyM.get(k); if (!v && !(M && M.has(c))) return; if (fols && K) toW({ t: 'tyi', k, c, v: v ? 1 : 0, h: K.acc }); const n = M ? M.size : 0; if (!M) tyM.set(k, M = new Map()); if (v) M.set(c, Date.now() + 6000); else M.delete(c); if (!M.size) tyM.delete(k); tyArm(); tyDraw(k, !n !== !M.size);
}
function tyArm() { clearTimeout(tyT); const L = [...tyM.values()].flatMap(M => [...M.values()]); if (L.length) tyT = setTimeout(() => { for (const [k, M] of [...tyM]) { const n = M.size; for (const [c, t] of [...M]) if (t <= Date.now()) M.delete(c); if (!M.size) tyM.delete(k); if (M.size !== n) tyDraw(k, !M.size); } tyArm(); }, Math.max(50, Math.min(...L) - Date.now() + 20)); }
function tyDraw(k, ed) { if (!K || !root || !st) return; if (view.pg === 'room') { if (view.k === k) tyBar(); } else if (!view.pg || view.pg === 'arc') { for (const b of root.querySelectorAll('.cs .rw')) if (b.dataset.v === k) { const L = [...b.querySelectorAll('.wh,.pv')], x = L.length && rooms().find(z => z.k === k), h = x && lastOf(x); if (!h) { if (ed) soft(); continue; } if (L.map(e => e.outerHTML).join('') === h) continue; L.slice(1).forEach(e => e.remove()); L[0].outerHTML = h; } } }
/* 글 칸 위에 떠 있는 한 줄: 자리를 차지하지 않으므로 대화가 튀지 않음. 화면 읽어 주기가 되풀이해 읽지 않게 알림 표시(aria-live)를 달지 않음 */
function tyBar() {
  const e = root && q('#tyl'); if (!e) return; const L = view.pg === 'room' && !view.ms ? tyNow(view.k) : [], n = c => { const a = [...String(nameOf(c))]; return `<b>${esc(a.length > 12 ? a.slice(0, 11).join('') + '…' : a.join(''))}</b>`; };
  const h = !L.length ? '' : `<i aria-hidden="true"><s></s><s></s><s></s></i>${n(L[0])}<span>${L.length === 2 ? '님,&nbsp;' : L.length > 2 ? `님 외 ${L.length - 1}명이 입력 중` : '님이 입력 중'}</span>${L.length === 2 ? n(L[1]) + '<span>님이 입력 중</span>' : ''}`;
  if (e.dataset.h === h) return; e.dataset.h = h; e.innerHTML = h; e.hidden = !h;
}
function onNow(m) {
  if (!st || !st.seen || !Array.isArray(st.rooms)) return; let d = 0;
  if (m.rn) for (const g of st.rooms) if (m.rn[g.r] != null && !(g.ot > m.t)) { g.ot = m.t; if (g.on !== m.rn[g.r]) { g.on = m.rn[g.r]; d = 1; } }   /* 단체방의 온라인 수: 서버가 세어 모두에게 같은 숫자를 줌 (친구가 아닌 사람 · 나도 들어감) */
  if (m.c && st.on && st.friends.some(f => f.c === m.c && f.st === 'on')) { if (m.v) st.on[m.c] = 1; else delete st.on[m.c]; if (m.at > 0) st.seen[m.c] = m.at; d = 1; } if (d) onDraw();
}
function onDraw() { if (!K || !root || !st || st.closed) return; folPush(); if (view.pg === 'room') { roomHead(); puCard(); if (view.wt != null && view.wt !== wtTop(view.k)) paintLog(); } else if (view.pg === 'mem') memUp(); else if (view.pg === 'friend') frUp(); else soft(); }
const ONLINE = 180000;
const seenOf = c => (st && st.seen && st.seen[c]) || 0, isOn = c => st && st.on ? !!st.on[c] : !!seenOf(c) && Date.now() + st.off - seenOf(c) < ONLINE;
function ago(t) {
  const n = Date.now(), at = t - st.off, m = Math.floor((n - at) / 60000), day = x => new Date(x).toDateString(); if (m < 1) return '방금 전'; if (m < 60) return m + '분 전'; if (m < 360 || day(at) === day(n)) return Math.floor(m / 60) + '시간 전';
  return day(at) === day(n - DAY) ? '어제' : `${new Date(at).getMonth() + 1}월 ${new Date(at).getDate()}일`;
}
const seenT = c => !seenOf(c) ? '' : isOn(c) ? '온라인' : ago(seenOf(c)) + ' 접속';
const seenLine = c => !seenOf(c) ? '' : isOn(c) ? '<small class="on"><i></i>온라인</small>' : `<small class="on x"><i></i>${ago(seenOf(c))} 접속</small>`;
/* 목록의 얼굴 · 방 그림 옆 초록 점 (둘만 쓰는 방과 친구) */
const onDot = c => c && isOn(c) ? '<span class="od" aria-hidden="true"><i></i></span>' : '', mateOf = k => { if (!isG(k)) return friendOf(k) ? k : ''; const g = groupOf(k), m = g && g.mem.length === 2 && g.mem.find(m => m.c !== st.code); return m && !m.w ? m.c : ''; };

/* ---------- 보내기 ---------- */
const VMIN = 10, maxOf = x => x.kind === 'video' ? st.vmax || st.max : st.max, clock = n => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
/* 줄이거나 보내는 동안 화면이 저절로 꺼지지 않게 */
let wl = null; async function awake(on) { try { if (on) { if (!wl && navigator.wakeLock) { const x = wl = await navigator.wakeLock.request('screen'); x.onrelease = () => { if (wl === x) wl = null; }; } } else if (wl) { const x = wl; wl = null; await x.release(); } } catch (e) { wl = null; } }
/* 내 기기 목록이 그 사이 바뀌었으면 한 번 새로 확인하고 다시 */
/* 1.20.1 서버가 '구독 회원이 아님'이라고 답한 전화(서버 1.9.8): 방금 결제한 분일 수 있으니 새 표를 받아 한 번만 다시 겁니다 */
const NODIAL = '회원 정보를 확인하는 중이에요 · 잠시 뒤 다시 걸어 주세요', NOSEC = '비공개 전화 걸기는 구독 회원 전용이에요 · 오는 전화는 받을 수 있어요';
/* 1.22.0 전화를 못 건 까닭 (서버 1.10.0). canSec: 비공개 전화를 걸 수 있는 회원 = 구독 회원. 앱이 H.callSec 을 안 주면(옛 앱) 걸 수 있는 회원은 모두 구독 회원 */
const canSec = () => !!(H.callOk && H.callOk()) && (!H.callSec || !!H.callSec()), callE = m => m === 'call:plan' ? NODIAL : m === 'call:sec' ? NOSEC : m === 'call:day' ? `오늘 걸 수 있는 전화 ${canSec() ? 20 : 5}번을 다 썼어요 · 내일 다시 걸 수 있어요 · 오는 전화는 받을 수 있어요` : m === 'call:old' ? '상대가 앱을 업데이트하면 비공개 전화를 걸 수 있어요' : '';
async function dial2(x, k, dl, prog, m) {
  const k0 = K, no = () => errNo(callE(m)); if (!K || !H.callOk || !H.callOk() || m === 'call:old' || (m !== 'call:plan' && !canSec())) throw no();
  await lWhere(1); if (K !== k0) throw no(); await H.call({ op: 'n', hq: 1 });   /* 보통 부름으로 가야 새 표의 회원 정보가 서버에 닿음 */ if (K !== k0) throw no();
  try { return await send1(x, k, dl, prog); } catch (e) { const y = callE(e.message); throw y ? errNo(y) : noE(e); }
}
/* 서버가 글로 풀어 준 까닭(상대가 옛 앱 · 횟수를 다 씀)에도 표시 */
const noE = e => { if (e && /^(상대가 앱을 업데이트하면|오늘 걸 수 있는 전화 )/.test(e.message)) { e.no = 1; e.message = e.message.replace('보안 전화', '비공개 전화');   /* 고침 15: 서버가 준 글은 옛 이름 */ } return e; };
/* 나와의 대화에 적기: 새 열쇠로 잠가 이 기기에만. ext: 옮길 때의 원래 시각 등 */
async function myPut(k, x, ext) {
  const z = K, sm = isMs(k) ? 1 : 0, no = () => { if (K !== z || !myR(k)) throw new Error('없어진 대화방이에요'); if (sm && !z.vpk) throw new Error('자료함이 없어서 저장하지 못했어요'); }; no(); const size = x.blob ? x.blob.size : 0, parts = [], id = qid(x.mid) || 'm' + hex(rnd(16)); let fk = '', n = 0;
  if (x.blob) { if (!size) throw new Error('빈 파일이에요 (' + x.name + ')'); if (size > (maxOf(x) || Infinity)) throw new Error(`한 파일은 ${maxOf(x) / 1048576}MB까지 담을 수 있어요 (${x.name})`); const f = rnd(32), key = await aes(f), P = st.part || 2097152; n = Math.ceil(size / P); for (let i = 0; i < n; i++) parts.push(await seal(key, new Uint8Array(await x.blob.slice(i * P, (i + 1) * P).arrayBuffer()), `part|${id}|${i}|${n}`)); fk = b64(f); f.fill(0); }
  no(); await saveItem({ id, room: k, f: st.code, name: '', at: now1(), kind: x.kind, fn: (x.name || '').slice(0, 120), mime: x.mime || '', text: x.text || '', size, sec: x.sec || 0, ...(x.q ? { q: x.q } : {}), ...xtF(x.xt), n, dl: 1, fk, mine: 1, v: 0, h: 0, sn: 1, folder: '', rd: 1, rs: 1, dr: 0, ex: 0, ...(sm ? { sm: 1 } : {}), ...ext }, parts); return id;
}
async function sendOne(x, k, dl, prog) { if (isN(k)) { await myPut(k, x); return; } try { return await send1(x, k, dl, prog); } catch (e) { noE(e); if (callE(e.message)) return dial2(x, k, dl, prog, e.message); if (!K || !/^(mem:내 기기|key:)/.test(e.message)) throw e; await sync(); return send1(x, k, dl, prog); } }
/* 1.15.0 보낸 보안 파일은 내 자료함에도 한 벌 더 넣음. 공개 열쇠로 잠그므로 비밀번호를 묻지 않음. 번호를 원본에서 만들어 두 번 넣어도 하나.
   공부방에서 지워도 자료함의 것은 남고, '완전히 지우기'를 하면 함께 사라짐 */
const cpId = id => 'c' + id.slice(1), cpAble = o => o && o.mine && !o.cp && o.n && o.f !== 'own' && sec(o);
async function vCopy(o, parts) {
  if (!cpAble(o) || (box.tb || {})[cpId(o.id)] > 0) return false; const k = K, id = cpId(o.id), src = k.acc + ':' + o.id, z = Object.assign({}, o, { id, pid: o.pid || o.id, cp: 1, v: 1, h: 1, va: now1(), folder: '', dr: 0, ex: 0, sn: 1, star: 0 }); delete z.q; delete z.re;
  if (!parts) { if (await vmCnt(o.id) !== o.n) return false; parts = { from: src + ':', n: o.n, keep: 1 }; }
  if (K !== k) return false; await saveItem(z, parts); return true;
}
/* 이 판 전에 보낸 보안 파일도 처음 한 번 넣어 줌 */
let cpRun = 0; async function cpOld() {
  const k = K; if (!k || !box || box.cp1 || cpRun || !st || st.cached || st.other) return; cpRun = 1; let n = 0;
  try { for (const o of [...items.values()]) { if (K !== k) return; if (!o.h && !o.v && cpAble(o) && await vCopy(o)) n++; } if (K === k) { box.cp1 = 1; await saveBox(); if (n && live1()) paint(); } } catch (e) { } finally { cpRun = 0; }
}
const live1 = () => root && VK && !K.opn && !view.pg && view.tab === 'vt' && !q('.dlg') && !view.sel && root.activeElement !== q('#flt');
async function send1(x, k, dl, prog) {
  const self1 = k === ME1, own = !!st.devs && st.devs.length > 1; if (self1 && !own) return;
  const lt = x.kind === 'text' && lostTx && lostTx.k === k && lostTx.t === x.text && Date.now() - lostTx.at < 600000 ? lostTx : null, id = qid(x.mid) || (lt ? lt.id : 'm' + hex(rnd(16))), fk = rnd(32), key = await aes(fk), P = st.part, size = x.blob ? x.blob.size : 0, n = Math.ceil(size / P);
  if (x.kind === 'file' && !dl) throw new Error('이 파일은 보안 파일로 보낼 수 없어요 (' + x.name + ')');
  if (size > maxOf(x)) throw new Error(`한 파일은 ${maxOf(x) / 1048576}MB까지 보낼 수 있어요 (${x.name})`);
  const room = isG(k) ? k : '', ex = !self1 && ttlOf(k) ? 1 : 0, L = self1 ? [] : people(k).filter(f => f.ok), acc = K, parts = []; if ((!self1 && !L.length)) throw new Error('받는 분을 다시 확인해 주세요'); { const x1 = kxOf(L); if (x1) throw new Error(`${x1.name}님의 ${KXH} · 새 초대 링크를 부탁해 주세요`); }
  const meta = { v: 1, id, kind: x.kind, name: x.name || '', mime: x.mime || '', text: x.text || '', size, n, dl: dl ? 1 : 0, room: room && srOf(k) ? room + '!' : room, ex, ...(own && !room && !self1 ? { to: k } : {}), ...(x.sec ? { sec: x.sec } : {}), ...(x.q ? { q: x.q } : {}), ...xtF(x.xt) };
  const m = b64u(await seal(key, te.encode(JSON.stringify(meta)), 'meta|' + id)), keys = [], hush = x.kind === 'room' && (x.ring !== 1 || verOk(1, 9, 3));   /* 1.18.3 전화 신호는 안 읽은 글로 안 셈 */ x.sid = id;
  for (const f of L) keys.push({ c: f.c, kv: f.kv, w: await wrapFor(fk, unb64(box.pins[f.c].pk), st.code, f.c, id) });
  if (own) keys.push({ c: st.code, kv: st.kv, w: await wrapFor(fk, K.pk, st.code, st.code, id) });   /* 다른 내 기기에도 */
  /* 서버 1.5.2: 조각이 하나뿐인 자료는 함께 보내 한 번에 끝냄 */
  let d1 = ''; if (n === 1 && verOk(1, 5, 2)) { const u = await seal(key, new Uint8Array(await x.blob.arrayBuffer()), `part|${id}|0|1`); parts[0] = u; d1 = b64u(u); }
  if ('ring' in x && ('sg' in x ? x.sg : sigOn(k))) { try { await H.call({ op: 'sig', id, r: room, m, c: x.ring, ...(x.ring === 1 ? { cv: 1 } : {}), keys, hz: 1, ...(x.sc ? { sc: 1 } : {}), ...(x.rt ? { rt: x.rt } : {}) }); } finally { fk.fill(0); } return; }
  let res; try { res = await H.call({ op: 'new', ...(d1 ? { d: d1 } : {}), id, r: room, x: ex, n, size, m, dl: dl ? 1 : 0, q: hush ? 1 : 0, ...(x.kind === 'text' && !hush ? await alOf(x, k, L) : {}), ...(x.ring ? { c: x.ring, ...(x.ring === 1 ? { cv: 1 } : {}) } : {}), ...('ring' in x ? { hz: 1 } : {}), ...(x.rt ? { rt: x.rt } : {}), ...(x.sy ? { sy: 1 } : {}), keys }); if (lt) lostTx = null; } catch (e) { if (x.kind === 'text' && isNet(e)) lostTx = { k, t: x.text, id, at: Date.now() }; throw e; }
  /* 첫 조각을 올려 자리를 만든 뒤, 나머지는 세 개씩 함께 올림(1.26.7b). 첫 조각이 20초 넘게 걸리는 느린 인터넷 · 내 기기끼리 옮기는 것 · 서버가 몰렸다고 한 뒤에는 두 개씩 */
  const vs0 = Date.now(); let nx = 0, up = 0, ln3 = 0; const put = async i => {
    const u = await seal(key, new Uint8Array(await x.blob.slice(i * P, (i + 1) * P).arrayBuffer()), `part|${id}|${i}|${n}`), d = b64u(u); parts[i] = u;
    for (let t = 0; ; t++) { if (K !== acc || (x.off && x.off())) throw new Error('보내기를 멈췄어요'); try { await H.call({ op: 'part', id, i, d }); break; } catch (e) { const full = /몰렸어요/.test((e && e.message) || ''); if (full) ln3 = 0; if (t >= (full ? 6 : 2)) throw e; await wait(1500 * (t + 1) + (full ? Math.random() * 1000 : 0)); } }
    prog(++up / n);
  }, lane = async (_, l3) => { while (nx < n && (l3 !== 2 || ln3)) { const i = nx++; try { await put(i); } catch (e) { nx = n; throw e; } } };
  if (d1 && res.on) prog(1); else if (n) { await put(nx++); ln3 = lw && !self1 && Date.now() - vs0 < 20000 ? 1 : 0; await Promise.all(Array.from({ length: ln3 ? 3 : 2 }, lane)); }
  if (n && !(d1 && res.on)) res = await H.call({ op: 'done', id });
  const vs1 = Date.now(); if (K !== acc || hush || x.ring || self1) { fk.fill(0); return; }
  await saveItem({ id, room, f: room ? st.code : k, name: st.name || '', at: res.at, kind: x.kind, fn: x.name || '', mime: x.mime || '', text: x.text || '', size, sec: x.sec || 0, ...(x.q ? { q: x.q } : {}), ...xtF(x.xt), n, dl: dl ? 1 : 0, fk: b64(fk), mine: 1, v: 0, h: 0, sn: 1, folder: '', rd: 1, rs: 1, dr: 0, ex: ex ? res.at + DAY : 0 }, parts); fk.fill(0); if (x.vs && K === acc) { box.vsp = [...(box.vsp || []), [vs1, ...x.vs, size, vs1 - vs0, Date.now() - vs1]].slice(-10); saveBox().catch(() => { }); } if (K === acc) try { await vCopy(items.get(id), parts); } catch (e) { if (K === acc) toast('보냈어요 · 내 자료함에는 넣지 못했어요'); }
}
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
const LONG = `동영상은 한 편에 ${VMIN}분까지 보낼 수 있어요`;
function stopCut() { if (cut) { const c = cut; cut = null; c.off = 1; c.stop(); } }
/* 동영상: 길이를 보고, 휴대폰 안에서 줄여서 보냄. 찍은 곳 같은 정보는 빠짐 */
async function prepV(f, name) {
  const c = cut = { p: 0, off: 0, t0: Date.now(), stop() { } }, ep = epoch, on = () => cut === c && ep === epoch; barMode = ''; paintBar();
  try {
    awake(1); await loadJs('vault-video.js', () => !!window.VaultVideo); const sec = await VaultVideo.seconds(f); if (!on()) return null;
    if (!sec) throw new Error(LONG + ' (길이를 읽을 수 없는 파일이에요)');
    if (sec > VMIN * 60 + .5) { const s = Math.ceil(sec - .5); throw new Error(`${LONG} (지금 ${Math.floor(s / 60)}분 ${s % 60}초)`); }
    const v0 = Date.now(); let vi = {}; const r = await VaultVideo.shrink(f, { limit: st.vmax || st.max, sec, info: x => { vi = x; }, prog: p => { if (on()) { c.p = p; paintBar(); } }, hold: x => { c.stop = x; if (c.off) x(); } });
    if (!on() || r === 'stop') return null; if (!r) throw new Error('이 휴대폰에서는 동영상을 줄일 수 없어요 · 더 짧게 찍어 주세요');
    return { kind: 'video', name: name.replace(/\.\w+$/, '') + '.mp4', mime: 'video/mp4', blob: r.blob, sec: Math.max(1, Math.round(sec)), vs: [f.size, Math.round(sec), vi.w || 0, vi.h || 0, Math.round(vi.f || 0), Date.now() - v0, r.how === 'copy' ? 1 : 0] };
  } finally { if (cut === c) cut = null; if (!sending) awake(0); if (ep === epoch) { barMode = ''; paintBar(); } }
}
async function prep(f) {
  let mime = (f.type || '').split(';')[0].toLowerCase(), name = f.name || '자료'; const ext = (/\.(\w+)$/.exec(name) || [])[1];
  if (!mime || mime === 'application/octet-stream') mime = EXT[String(ext).toLowerCase()] || '';
  if (/^video\//.test(mime)) return prepV(f, name);
  if (mime === 'application/pdf') return { kind: 'pdf', name, mime, blob: f };
  if (/^audio\//.test(mime)) return { kind: 'audio', name, mime, blob: f };
  if (DOCS.test(name)) return { kind: 'file', name, mime: 'application/octet-stream', blob: f };
  if (!/^image\//.test(mime) || /svg/.test(mime)) throw new Error('사진 · 음성 · 동영상(' + VMIN + '분까지) · PDF · PPT · 한글 · 워드 · 엑셀만 돼요 (' + name + ')');
  if (mime === 'image/gif') return { kind: 'image', name, mime, blob: f };
  /* 다시 그려서 보냄: 사진 속 위치·기기 정보가 빠지고 크기가 줄어듦 */
  let b; try { b = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch (e) { throw new Error('이 사진은 열 수 없는 형식이에요 (' + name + ')'); }
  const r = Math.min(1, 3000 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * r); c.height = Math.round(b.height * r); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
  const png = mime === 'image/png', o = await new Promise(k => c.toBlob(k, png ? 'image/png' : 'image/jpeg', .9)); c.width = 0;
  if (!o) throw new Error('사진을 준비하지 못했어요');
  return { kind: 'image', name: png ? name : name.replace(/\.\w+$/, '') + '.jpg', mime: o.type, blob: o };
}
async function startRec() {
  if (!navigator.mediaDevices || !window.MediaRecorder) throw new Error('이 브라우저에서는 녹음할 수 없어요 · 음성 파일을 골라 주세요');
  let s; try { s = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { throw new Error('마이크를 쓸 수 없어요 · 마이크 허용을 확인해 주세요'); }
  if (!K) { s.getTracks().forEach(t => t.stop()); return; }
  const mt = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)), r = new MediaRecorder(s, mt ? { mimeType: mt } : {}), d = [];
  rec = { r, s, at: Date.now(), drop: false, w: view }; const me = rec;
  r.ondataavailable = e => { if (e.data.size) d.push(e.data); };
  r.onstop = () => { s.getTracks().forEach(t => t.stop()); if (rec === me) rec = null; if (!me.drop && K && view === me.w) { const m = (r.mimeType || 'audio/mp4').split(';')[0], b = new Blob(d, { type: m }); if (b.size) offer([{ kind: 'audio', name: `녹음_${new Date().toTimeString().slice(0, 5).replace(':', '')}.${/mp4/.test(m) ? 'm4a' : 'weba'}`, mime: m, blob: b }]); } if (root && K) paintBar(); };
  r.start(1000); me.timer = setTimeout(() => stopRec(false), 600000);
}
/* 말로 쓰기: 휴대폰(브라우저)의 받아쓰기로 글 칸에 바로 적음. 보내기는 사람이 누름. 소리는 저장하지 않음 */
let dic = null;
/* 보안 공부방에서는 AI 기능을 쓰지 않음 (오너 결정 2026-12-26). 단추를 감추고, 부르기 직전에도 막고, 앱에도 알려 줌 */
const NOAI = '보안 대화방에서는 번역 · 오타 고치기 · 실시간 통역을 쓰지 않아요 (글이 기기 밖 AI로 나가지 않게)', aiGo = (k, f) => { const sec = srOf(k) || isMs(k); if (sec) throw new Error(NOAI); return f({ sec }); };
const SR = () => window.SpeechRecognition || window.webkitSpeechRecognition, NODIC = '이 기기에서는 자판의 마이크 단추를 눌러 말해 주세요';
/* 받아쓰기 준비 신호: 소리(기본) · 진동 · 무음. 소리는 앱에서 만들어 내므로 받아 올 파일이 없음 */
let bpC = null; const canVib = () => typeof navigator.vibrate === 'function';
/* ---------- 1.14.0 닫혀 있을 때 오는 알림 · 아이콘 숫자 · 말말알림 ----------
   알림 주소와 설정만 서버에 둠. 이름은 이 기기만 풀 수 있게 잠겨 오고, 글 내용은 넣지 않음. box.pu = { on, until, night:[분,분], nn 이름 숨김 } (이 기기에만) */
const pdb = f => new Promise((ok, no) => { const q = indexedDB.open('mnm-push', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onerror = () => no(q.error); q.onsuccess = () => { const d = q.result, t = d.transaction('k', 'readwrite'), g = f(t.objectStore('k')); t.oncomplete = () => { d.close(); ok(g && g.result); }; t.onerror = () => { d.close(); no(t.error); }; }; });
const puCan = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window, isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), puSrv = () => verOk(1, 8, 0) && !!(lw || liveOn());
/* 1.16.0 기본 켜짐: 스스로 끈 적(on === 0)이 없으면 켜진 것으로 봄. 다만 기기의 허락이 있어야 주소를 받으므로, 허락 전에는 서버에 아무것도 안 감 */
/* 1.17.3 안드로이드 스토어 앱: 앱이 꺼져 있어도 전화 벨. 휴대폰 쪽은 MnmCall (push 벨 주소 · web 지금 화면이 전화를 받을 수 있는지 · off 벨 주소 없애기 · 'ring' 벨을 눌러 열었음)
   구글에 가는 것은 전화가 왔는지 · 받기 전에 끊겼는지와 시각뿐. 옛 앱에 없는 부름은 조용히 넘어감 */
const fcP = () => { try { const C = window.Capacitor; return C && C.isNativePlatform && C.isNativePlatform() && C.isPluginAvailable && C.isPluginAvailable('MnmCall') ? C.Plugins.MnmCall : null; } catch (e) { return null; } };
const fcOn = () => !!fcP() && verOk(1, 8, 3), fcDo = async (f, o) => { const p = fcP(); try { return p && p[f] ? await p[f](o || {}) : null; } catch (e) { return null; } };
/* 1.18.0 정말 보고 있는지: 안드로이드 스토어 앱은 화면을 끄거나 다른 앱으로 가도 document.hidden 이 그대로일 때가 많아, 앱이 앞에 있는지도 함께 봄 (MnmCall 'fg' 또는 앱의 기본 신호).
   신호를 놓쳐 읽음이 영영 안 되는 일이 없게, 화면을 만지면 앞에 있는 것으로 봄 */
/* 1.19.0 윈도우용 앱: 웹 알림이 없으므로 '지금 알려도 되는 글'일 때만 앱에 넘김 (글 내용 · 이름 · 방은 넘기지 않음). KDP_DESKTOP 이 없으면 아래는 모두 아무 일도 하지 않음
   D.caps({ msg: 1, call: 1 }) 이 화면이 직접 알려 줌(앱은 숫자를 보고 알리던 것을 멈춤) · D.msg({ n, sum }) 새 글 · D.call(1, { shut: 1 }) 대화방을 열지 않은 화면에 전화가 옴 · D.call(0) 끝남 */
const dkt = () => window.KDP_DESKTOP || null; let dkL = 0, dkT = 0; const dkM = new Map(), dkS = new Set();
const dkQ = p => { p = p || {}; const t = Date.now(), d = new Date(), m = d.getHours() * 60 + d.getMinutes(), N = p.night; return p.on === 0 || p.until > t + ((st && st.off) || 0) || (Array.isArray(N) && (N[0] <= N[1] ? m >= N[0] && m < N[1] : m >= N[0] || m < N[1])); };
/* 숫자(이미 방마다 고른 알림을 따름)가 늘었을 때만. '모아서 한 번'인 방은 창을 다시 볼 때까지 한 번 */
function dkN(n, p) {
  const D = dkt(); if (!D || !D.msg) return; const was = dkL, up = n > dkL, see = seeNow(); dkL = n; let sum = 0; if (see) dkS.clear();
  if (K && box && st && st.rooms) for (const x of alSrv() ? rooms() : []) { if (lvOf(x.k) !== 2 || secLk(x.k)) continue; const c = inRoom(x.k).filter(o => !o.mine && !o.sn && o.kind !== 'sys' && !hid(o) && !wn(o)).length, w = dkM.get(x.k) || 0; dkM.set(x.k, c); if (c > w && !see && !dkS.has(x.k) && !dkQ(p)) { dkS.add(x.k); sum = 1; } }
  if (!see && (up || sum) && !dkQ(p)) { const go = () => { try { D.msg(up ? { n: dkL } : { n: dkL, sum: 1 }); } catch (e) { } }; if (folOn()) setTimeout(() => { if (!seeNow() && (sum || dkL > was)) go(); }, 1500); else go(); }   /* 따로 띄운 방 창에서 바로 읽으면 알리지 않음 */
}
/* 대화방이 열려 있으면 통화 화면이 스스로 알리므로, 열지 않았을 때만 */
const dkR = new Map();   /* 울리는 방 → 끝날 때 */
async function dkC(m) {
  const D = dkt(); if (!D || !D.call) return; const r = String(m.r || ''), x = Date.now() + 45000, off = () => { if (![...dkR.values()].some(t => t > Date.now()) && !callOn()) try { D.call(0); } catch (e) { } }; if (!m.on) { dkR.delete(r); off(); return; } if (K) return; dkR.set(r, x);
  let a = {}; try { a = (await getA(await accId() + ':n')) || {}; } catch (e) { } if (dkR.get(r) !== x) return; if (K || dkQ(a.pu) || (a.nc || []).includes(r) || (a.m || []).includes(r)) { dkR.delete(r); return; }   /* 기다리는 사이 끊겼거나, 알리지 않기로 한 방 */
  clearTimeout(dkT); dkT = setTimeout(() => { dkR.delete(r); off(); }, 45000); try { D.call(1, { shut: 1 }); } catch (e) { }
}
let fgOn = true, visW = !document.hidden; const seeNow = () => !document.hidden && fgOn, fgSet = on => { if (fgOn !== !!on) { fgOn = !!on; visC(); } };
function fgInit() {
  const D = window.KDP_DESKTOP; if (D && D.onFg) { D.onFg(fgSet); D.onOpen(() => { fcGo().catch(() => { }); }); return; }   /* 데스크탑: 창이 보이는지 · 알림을 눌러 열었는지 */
  try { const C = window.Capacitor, P = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins; if (!P) return; const A = C.isPluginAvailable && C.isPluginAvailable('App') && P.App, M = fcP();
    if (A && A.addListener) { A.addListener('appStateChange', v => fgSet(v && v.isActive)); if (A.getState) Promise.resolve(A.getState()).then(v => { if (v && v.isActive === false) fgSet(false); }).catch(() => { }); }
    if (M && M.addListener) M.addListener('fg', v => fgSet(v && v.on)); for (const k of ['pointerdown', 'keydown']) window.addEventListener(k, () => fgSet(true), true);
  } catch (e) { }
}
let fcW = 0; const fcWeb = on => { if (fcW !== on && fcP()) { fcW = on; fcDo('web', { on: !!on, ack: 1 }); } };
/* 1.26.4 아이폰의 진짜 전화 화면 (앱 1.0.24~). vtOn 이 기기의 애플 전화 알림 주소를 서버에 알렸는지 · vtId 지금 전화 화면이 울리는 전화의 번호표
   hushIn: 전화 화면이 울리므로 웹은 벨 소리를 내지 않을 때 = 앱이 뒤에 있거나, 바로 그 전화로 전화 화면이 이미 뜬 때. 받기 화면은 그대로 그림 */
let vtOn = 0, vtId = '', vtN = 0, vtT = 0; const hushIn = (k, id) => !!vtOn && (!seeNow() || (!!vtId && (ringM.get(id) || []).includes(vtId)));
async function fcSet(ask) {
  const k0 = K, v = await fcDo('push', { ask: true }); if (!K || K !== k0) return; if (!v || !v.token) { if (ask) throw new Error('이 앱에서는 아직 알림을 켤 수 없어요 · 앱을 새 판으로 바꿔 주세요'); return; }
  const r = await H.call({ op: 'push', a: 'fcm', tk: v.token, ...(v.platform === 'ios' ? { pf: 'ios', ...(v.vt ? { vt: v.vt } : {}) } : v.up ? { up: 1 } : {}), o: await puOpt() });
  if (K !== k0) return; if (v.platform === 'ios') { vtOn = v.vt && r && r.vt ? 1 : 0; clearTimeout(vtT); if (v.vt) vtN = 0; else if (v.vt === '' && v.perm !== false && vtN < 3) { vtN++; vtT = setTimeout(() => { if (K === k0) fcSet().catch(() => { }); }, 5000); } }   /* 애플 주소는 알림을 처음 허락한 뒤 조금 늦게 나올 수 있음 → 세 번까지 다시 물음 */
  if (K === k0 && r && r.rk && lw) { const h = lw.u.replace(/^ws/, 'http'), u = h + '/ring?id={id}'; fcDo('ringPic', { url: u, rej: u, ...(faOn() ? { up: h + '/ring/up?id={id}' } : {}), tok: r.rk }); }   /* 1.18.1 꺼진 앱의 받기 화면이 건 사람 이름 · 사진을 묻고 거절을 알리는 데에만 쓰는 열쇠 */
  if (ask && v.perm === false) toast('휴대폰 설정에서 말앤말 알림을 허용해야 벨과 새 글 알림이 와요');
}
/* 벨을 눌러 열었으면 대화방으로: 대화방이 열려야 잠긴 전화 신호를 풀 수 있음 */
async function fcGo() { for (let i = 0; i < 750 && !(H && H.ok()); i++) await wait(60);   /* 벨이 울리는 45초 동안은 기다림: 꺼진 앱을 열고 잠금을 푸는 데 오래 걸림 */
  if (!H || !H.ok()) return; if (host && host.isConnected) { if (K) V.nudge(); return; } ct1('대화방 열기'); if (H.go) await H.go('ch'); else V.open('ch'); for (let i = 0; i < 750 && !(K && st && !st.cached) && host && host.isConnected; i++) await wait(60); ct1('대화방 열림'); if (K && host && host.isConnected) V.nudge(); }
/* 1.18.9 전화 알림은 왔는데 화면에는 안 뜬 때(연결이 조용히 끊김): 연결을 바로 확인하고 새로 받아 옴 · 'call' 은 앱 1.0.19 부터 보냄 */
const lkNow = () => { if (K && callOn()) fcDo('web', { on: true, ack: 1 }); return lkNo1(); }, lkNo1 = () => lAlive(1500).then(async y => { if (!y || !K) return; let d = 0; const say = () => { if (!d) { d = 1; fcDo('web', { on: true, ack: 1 }); } }; if (callOn()) { say(); callPull(); return; } const t = setInterval(() => { if (callOn()) { clearInterval(t); say(); } }, 80); try { if (await callPull()) say(); } finally { clearInterval(t); } }).catch(() => { });   /* 1.24.1 벨이 화면에 뜨는 순간 바로 답함: 늦으면 휴대폰 벨이 겹침 */
/* 1.24.0 전화가 왔다는 알림: 글이나 파일을 보내는 중이어도 바로 읽음. 답 1 = 읽었음. 못 읽었으면 '화면이 받았어요'라고 답하지 않아 휴대폰이 벨을 울림 */
let cpR = null, cpN = 0; /* cpN: 읽는 중에 또 부름 → 끝난 뒤 한 번 더 */ const busyN = () => !!(sending || view.run || joinRun || linkRun || hereRun), callPull = () => { cpN = 1; return cpR || (cpR = (async () => { let v = 0; while (cpN) { cpN = 0; v = await pull1(); } return v; })().finally(() => { cpR = null; })); }, pull1 = (async () => { const k0 = K, t0 = Date.now(), no = () => !K || K !== k0 || fol || !st || st.closed || st.other; while (!no() && st.cached && Date.now() - t0 < 2000) await wait(50); if (no() || st.cached) return 0;
  try { if (syncing) await syncing.catch(() => { }); if (no()) return 0; await sync(); if (no()) return 0; if (verOk(1, 9, 2) && callAble() && !await sigGet()) return 0; } catch (e) { return 0; } if (no()) return 0; if (!busyN()) { if (view.pg === 'room') { roomHead(); paintLog(); paintBar(); } else onDraw(); } badgeSt(); return 1; });   /* web 을 다시 알림 = '화면이 받았어요'. 3초 안에 이 답이 없으면 휴대폰이 벨을 울림 (앱 1.0.19) */
async function fcNone() {
  const t0 = Date.now(); V.nudge();
  for (let i = 0; i < 180; i++) { await wait(100); if (callOn()) return; if (Date.now() - t0 < 2500 || !K || !st || !st.rooms || st.cached || !((askAt.get(st) || 0) > t0) || (st.rooms.some(g => g.s) && sigT < t0)) continue; await callQ; await wait(300); if (!callOn()) { fcDo('end'); toast('전화가 끝났어요 · 상대가 먼저 끊었어요'); } return; }
  if (!callOn()) fcDo('end');
}
function fcInit() { fgInit(); { const D = dkt(); if (D && D.caps) try { D.caps({ msg: 1, call: 1 }); } catch (e) { } } const p = fcP(); if (!p) return; try { if (p.addListener) p.addListener('call', v => { vtId = v && typeof v.id === 'string' ? v.id.slice(0, 16) : ''; lkNow(); }); if (p.addListener) ['ring', 'msg'].forEach(k => p.addListener(k, () => { if (k === 'ring') { ct1('받기 누름'); ringPull().catch(() => { }); } fcGo().then(() => { if (k === 'ring') return fcNone(); }).catch(() => { }); })); } catch (e) { } fcDo('push').then(v => { if (v && v.call) { ct1('받기로 켜짐'); ringPull().catch(() => { }); } if (v && v.call) return fcGo().then(fcNone); if (v && v.msg) return fcGo(); }).catch(() => { }); }
/* 로그아웃: 서버와 휴대폰 두 곳에서 지움. 한쪽이 안 되어도 앞 회원의 벨이 울리지 않게 */
function fcOff() { vtOn = vtN = 0; vtId = ''; clearTimeout(vtT); if (!fcP()) return; fcWeb(0); if (lw && dvR) lHttp(lw, { op: 'push', a: 'del', dv: dvR.id + '.' + dvR.t }).catch(() => { }); fcDo('off'); }
const puWant = () => !!box && (!box.pu || box.pu.on !== 0), puOk = () => !!dkt() || (puCan() && Notification.permission === 'granted') || fcOn();
/* 아래쪽 안내 한 장: [나중에] 는 3일 뒤 한 번만 더 */
const puAsk = () => {
  if (dkt()) return '';
  if (!K || !box || !st || !st.code || st.cached || st.closed || st.other || !puWant()) return ''; const a = box.pa || {}; if (a.n >= 2 || (a.n && Date.now() - a.at < 3 * DAY)) return '';
  const w = puCan() ? (Notification.permission === 'default' && puSrv() ? 'ask' : '') : isIos() && tabby() ? 'home' : ''; return w && rooms().length ? w : '';
};
function puCard(off) {
  const e = root && q('#pna'); if (!e) return; const w = !off && (view.pg === 'room' || (!view.pg && view.tab === 'ch')) ? puAsk() : ''; if ((e.dataset.w || '') === w) return; const m = q('main'), end = view.pg === 'room' && m.scrollHeight - m.scrollTop - m.clientHeight < 60; e.dataset.w = w; e.hidden = !w;
  e.innerHTML = !w ? '' : `<span class="g">${ic('bell')}<b>${w === 'ask' ? '앱을 닫아 두어도 새 글 알림을 받을까요?' : '홈 화면에 추가하면 닫아 두어도 알림을 받을 수 있어요'}</b></span><div class="r"><button data-act="puLate">나중에</button><button class="a" data-act="${w === 'ask' ? 'puGo' : 'puHow'}">${w === 'ask' ? '알림 받기' : '방법 보기'}</button></div>`; if (end) m.scrollTop = 1e9;
}
const paLate = async () => { const a = box.pa || {}; box.pa = { n: (a.n || 0) + 1, at: Date.now() }; puCard(); await saveBox(); };
const swReg = () => Promise.race([navigator.serviceWorker.ready, new Promise((x, no) => setTimeout(() => no(new Error('알림을 켜지 못했어요 · 앱을 완전히 닫았다가 다시 열어 주세요')), 8000))]);
const puOpt = async () => { const p = box.pu || {}, o = { mute: Object.keys(noN(box.mute)), tz: new Date().getTimezoneOffset() }; if (p.until > Date.now() + st.off) o.until = p.until; if (p.night) o.night = p.night; if (p.nn) o.noname = 1; const c = Object.keys(noN(box.nc)); if (c.length) o.nc = c; if (alSrv()) { const M = o.mute.filter(k => isG(k) ? groupOf(k) : friendOf(k)), N = M.filter(k => lvOf(k) === 1), S = M.filter(k => lvOf(k) === 2), F = {}; for (const k of [...N, ...S]) { const p = srOf(k) ? [] : (nlOf(k).p || []).filter(x => people(k).some(f => f.c === x)); if (p.length) F[k] = p; } if (N.length) o.need = N; if (S.length) o.sum = S; if (Object.keys(F).length) o.fav = F; if (awOf()) o.aw = awOf(); const X = Object.keys(noN(box.xa)); if (X.length) o.xa = X; const T = await alTags(N); if (T.length) o.tg = T; } return o; };
/* 서버에 이 기기의 알림 주소와 설정을 맞춤. ask: 단추를 눌러 처음 켤 때만 허락 창이 뜸 */
async function puSet(ask) {
  if (dkt()) { keepN(); return true; }
  if (fcOn()) { await fcSet(ask); if (!puCan()) return true; }
  if (ask && Notification.permission !== 'granted') { const v = await Notification.requestPermission(); if (v !== 'granted') throw new Error('알림이 허락되지 않았어요 · 휴대폰 설정에서 말앤말 알림을 켜 주세요'); }
  if (Notification.permission !== 'granted') return false; const k = await H.call({ op: 'push' }), g = await swReg(); let z = await g.pushManager.getSubscription(); const key = unb64(k.k);
  if (z && z.options && z.options.applicationServerKey && b64u(new Uint8Array(z.options.applicationServerKey)) !== k.k) { await z.unsubscribe(); z = null; } if (!z) z = await g.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); const j = z.toJSON();
  await H.call({ op: 'push', a: 'set', s: { ep: z.endpoint, p: j.keys.p256dh, a: j.keys.auth }, o: await puOpt() }); return true;
}
async function puDrop() { puDone = ''; unr = 0; try { if (!puCan()) return; const g = await navigator.serviceWorker.getRegistration(), z = g && await g.pushManager.getSubscription(); if (z) await z.unsubscribe(); bdL = 0; appBdg(0); } catch (e) { } }
let puT = 0, puDone = ''; const puSoon = ms => { clearTimeout(puT); puT = setTimeout(async () => { if (!K || !box || !st || !puWant() || !puOk() || !puSrv()) return; try { await puSet(); } catch (e) { puDone = ''; } }, ms || 600); };   /* 1.19 못 맡겼으면 다음에 다시 */
const puOnce = () => { const z = K && st && st.rooms ? K.acc + puSg() + (faOn() ? 'u' : '') : ''; if (z && puDone !== z && st && st.code && !st.cached && !st.closed && !st.other && puWant() && puOk() && puSrv()) { puDone = z; puSoon(3000); } };
/* 지금 화면을 보고 있는지 서버에 알림: 보고 있는 동안에는 알림이 안 옴 */
/* v: 대화방을 보고 있어 알림이 필요 없음 · o: 앱을 앞에 띄움(친구에게 온라인으로 보임). 앱이 뒤로 가면 둘 다 바로 0 */
let seeH = 0; const folV = new Map(), folOn = () => [...folV.values()].some(t => Date.now() - t < 150000), seeAny = () => seeNow() || folOn();
/* 1.22.4 대화 쪽을 아직 안 열었어도 앱을 앞에 띄워 보고 있으면 온라인. v 는 0 이라 새 글 알림은 그대로 옴 */
/* 1.23.1 서버에 마지막으로 알린 '앱을 앞에 띄움'. 내 줄의 온라인은 이 값을 따름 → 친구에게 보이는 것과 같음 */
let seeS = null, seeO = 0, seeT = 0; const seeTx = (s, b) => { s.send(JSON.stringify({ i: 0, b })); seeS = s; seeO = b.o; seeT = Date.now(); meLook(); };
const seeOut = () => { if (erOn() || K || fol || dkt() || !liveOn() || !H || !H.ok()) return; const s = ls; dvOf().then(d => { if (ls === s && !K && H.ok()) seeTx(s, { op: 'see', cv: cvN(), nk: 1, v: 0, o: seeAny() ? 1 : 0, dv: d.id + '.' + d.t }); }).catch(() => { }); };
const seeing = () => { if (!K && !fol && !dkt()) { seeOut(); return; } if (fol) { toW({ t: 'sv', to: fol, v: seeNow() ? 1 : 0 }); return; } if (!verOk(1, 8, 0) || !dvR) return; if (!liveOn()) { if (K && box && seeNow() && alSrv() && Object.values(box.nl || {}).some(z => z && z.l === 2) && Date.now() - seeH > 5000) { seeH = Date.now(); lNet({ op: 'see', ty: 1, cv: cvN(), v: 1, dv: dvR.id + '.' + dvR.t }).catch(() => { }); } return; } try { seeTx(ls, { op: 'see', ty: 1, ka: 1, ...(window.VaultCall && VaultCall.srvUp ? { up: 1 } : {}), ...(window.VaultCall && VaultCall.srvNone ? { un: 1 } : {}), cv: cvN(), ...(K ? {} : { nk: 1 }), v: K && seeNow() ? 1 : 0, o: seeAny() ? 1 : 0, dv: dvR.id + '.' + dvR.t }); } catch (e) { } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) icon(); }); window.addEventListener('pagehide', () => { tyEnd(); if (fol) toW({ t: 'sv', to: fol, v: 0 }); else if (liveOn() && dvR) try { seeTx(ls, { op: 'see', ty: 1, cv: cvN(), v: 0, o: folOn() ? 1 : 0, dv: dvR.id + '.' + dvR.t }); } catch (e) { } }); setInterval(() => { if (seeAny()) seeing(); if (seeNow() && st && st.seen) onDraw(); }, 60000);
/* 앱 아이콘 숫자 · 다 읽었으면 떠 있는 알림도 치움 */
let bdN = '', bdL = 0, icoQ = Promise.resolve(); function appBdg(n) {
  if (!puCan() || tabby()) return; if (n + '|' + bdL === bdN) return; bdN = n + '|' + bdL; const l = bdL; try { if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => { }); } catch (e) { }
  icoQ = icoQ.then(() => pdb(o => o.put({ n, l, at: Date.now() }, 'n'))).catch(() => { }); if (!n) navigator.serviceWorker.getRegistration().then(g => g && g.getNotifications ? g.getNotifications() : []).then(L => L.forEach(x => { if (x.data && x.data.mnm) x.close(); })).catch(() => { });
}
/* 말말알림: 아이콘에 숫자가 있을 때 앱을 켜거나 다시 열면 글이 온 공부방 목록, 알림을 눌렀으면 그 방으로 */
let unr = 0, icoAt = 0, ini = 0; const icon = async first => {
  if (!puCan() || (icoAt && Date.now() - icoAt < 800)) return; icoAt = Date.now(); let g = null, n = null; try { icoQ = icoQ.then(() => pdb(o => { const a = o.get('go'); o.delete('go'); return a; })).then(v => { g = v; }); await icoQ; n = await pdb(o => o.get('n')); } catch (e) { return; }
  const hit = g && Date.now() - g.at < 120000; if (!hit && !(first && !tabby() && n && n.n > 0)) return; for (let i = 0; i < 60 && !(H && H.ok()); i++) await new Promise(k => setTimeout(k, 250)); if (!H || !H.ok()) return; if (!hit && host && host.isConnected) return;
  const r = hit && /^[A-Za-z0-9_-]{1,60}$/.test(g.r) ? g.r : ''; if (!r) unr = 1; pend = ''; if (host && host.isConnected) { if (r && K && st && st.rooms && (isG(r) ? groupOf(r) : friendOf(r)) && !view.run && !sending) { if (view.k !== r || view.pg !== 'room') ACT.room(r); } else if (r && K && st && st.rooms && !view.run && !sending) { const w = view, has = () => K && st && st.rooms && (isG(r) ? groupOf(r) : friendOf(r)); for (let i = 0; i < 2 && K && !has(); i++) await refresh(); if (has() && view === w && !view.run && !sending) { if (isInv(r)) go({ tab: 'ch', rt: 'inv' }); else ACT.room(r); } } else if (!r && K && !view.run && !sending) go({ tab: 'ch' }); return; }
  if (H.go) await H.go('ch'); else V.open('ch'); if (r && !(K && st && st.rooms)) pend = r; else if (r && (isG(r) ? groupOf(r) : friendOf(r))) ACT.room(r);
};
if (puCan()) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.mnm === 'go') { icoAt = 0; icon(); } if (e.data && e.data.mnm === 'call') lkNow(); });
const m2h = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), mh = t => { const m = /^(\d\d):(\d\d)$/.exec(t); return m ? +m[1] * 60 + +m[2] : null; };
function puBox() {
  const p = box.pu || {}, now = Date.now() + st.off, sn = p.until > now, fc = !puCan() && fcOn(), fn = fc && verOk(1, 9, 0), dk = !!dkt(); if (!dk) { if (!puCan() && fcP() && !fc) return '<div class="c"><b>닫혀 있을 때 알림</b><p>서버를 확인하는 중이에요. 잠시 뒤 다시 열어 주세요.</p></div>'; if (!puCan() && !fc) return `<div class="c"><b>닫혀 있을 때 알림</b><p>${isIos() ? '아이폰 · 아이패드에서는 <b>홈 화면에 추가한 말앤말</b>에서만 알림을 받을 수 있어요.<br>사파리의 공유 단추 → [홈 화면에 추가]로 넣은 뒤 그 아이콘으로 열어 주세요.' : '이 브라우저는 알림을 받을 수 없어요.'}</p></div>`; }
  if (!dk && !puSrv()) return '<div class="c"><b>닫혀 있을 때 알림</b><p>서버를 확인하는 중이에요. 잠시 뒤 다시 열어 주세요.</p></div>';
  if (!dk && !fc && Notification.permission === 'denied') return `<div class="c"><b>닫혀 있을 때 알림</b><p>휴대폰이나 브라우저 설정에서 말앤말 알림이 꺼져 있어요.<br>${isIos() ? '설정 → 알림 → 말앤말 → 알림 허용' : '설정 → 앱 → 말앤말(또는 브라우저) → 알림'}을 켠 뒤 다시 열어 주세요.</p></div>`;
  if (puWant() && !puOk()) return `<div class="c"><b>닫혀 있을 때 알림</b><p>이 기기에서 한 번 허락하면, 앱을 닫아 두어도 새 글을 알려 드려요.</p><button class="a" data-act="puGo">알림 받기</button></div><small class="hint">글 내용은 알림에 나오지 않아요.</small>`;
  const on1 = puWant(), sw = (id, t, on, sm) => `<label class="tg"><span class="g"><b>${t}</b>${sm ? `<small>${sm}</small>` : ''}</span><input type="checkbox" role="switch" class="sw" id="${id}" aria-label="${t}"${on ? ' checked' : ''}></label>`;
  return `<div class="c">${dk ? sw('pu1', '창을 닫아 두었을 때 알림', on1, '시계 옆에 남아 있는 동안 알려 드려요') : fn ? sw('pu1', '닫혀 있을 때 알림', on1, '앱을 닫아도 새 글과 전화가 오면 알려요') : fc ? sw('pu1', '앱이 꺼져 있어도 전화 벨 울리기', on1, '전화가 오면 벨과 진동으로 알려요') : sw('pu1', '닫혀 있을 때 알림', on1, '앱을 닫아도 새 글이 오면 알려요')}${on1 ? `<div class="chs" role="group" aria-label="잠깐 끄기">${sn ? `<button data-act="puZ" data-v="0" aria-pressed="true">${tm(p.until - st.off)}까지 꺼 둠 · 다시 켜기</button>` : '<button data-act="puZ" data-v="1">1시간 끄기</button><button data-act="puZ" data-v="8">8시간 끄기</button>'}</div>
  ${sw('pu2', '밤에는 끄기', p.night, p.night ? '' : '정한 시간 동안 알림이 오지 않아요')}${p.night ? `<div class="r"><input type="time" id="pn0" aria-label="끄는 시각" value="${esc(m2h(p.night[0]))}"><span>~</span><input type="time" id="pn1" aria-label="켜는 시각" value="${esc(m2h(p.night[1]))}"></div>` : ''}${dk ? '' : fc ? verOk(1, 9, 1) ? sw('pu3', '전화 받기 화면에 이름 · 사진 보이기', !p.nn, '보안 대화방의 전화는 늘 숨겨요') : '' : sw('pu3', '보낸 사람 이름 보이기', !p.nn, '보안 대화방은 늘 이름을 숨겨요')}` : ''}</div><small class="hint">${dk ? '알림에는 이름과 글 내용이 나오지 않아요. 말앤말을 완전히 끝내면 알림이 오지 않아요.' : fn && verOk(1, 9, 1) ? '새 글 알림에는 이름과 글 내용이 나오지 않아요. 전화 받기 화면의 이름과 사진은 말앤말 서버에서 직접 받아요. 구글 · 애플 알림 서비스에는 새 글이나 전화가 왔는지 · 전화가 끊겼는지와 시각, 한 번만 쓰는 전화 번호표만 보내요.' : fn ? '알림에는 이름과 글 내용이 나오지 않아요. 누가 보냈는지는 앱을 열면 보여요. 알림을 보내려고 구글 · 애플 알림 서비스에 새 글이나 전화가 왔는지 · 전화가 끊겼는지와 시각만 보내요.' : fc ? '누가 걸었는지는 앱을 열면 보여요. 벨을 울리려고 구글 알림 서비스에 전화가 왔는지 · 끊겼는지와 시각만 보내요.' : '글 내용은 알림에 나오지 않아요. 알림 소리와 진동은 휴대폰의 알림 설정을 따라요.'}</small>`;
}
async function puTog(id, on) {
  const old = box.pu, p = Object.assign({}, old); if (id === 'pu1') { if (on) { box.pu = Object.assign(p, { on: 1 }); try { await puSet(true); puDone = K.acc; seeing(); toast('알림을 켰어요'); } catch (e) { if (box) { box.pu = old; paint(); toast(errT(e)); } return; } } else { if (!dkt()) await H.call({ op: 'push', a: 'del' }); box.pu = Object.assign(p, { on: 0 }); if (dkt()) keepN(); else if (puCan()) try { const g = await swReg(), z = await g.pushManager.getSubscription(); if (z) await z.unsubscribe(); } catch (e) { } toast('알림을 껐어요'); } }
  else { if (id === 'pu2') p.night = on ? [1380, 420] : null; else p.nn = on ? 0 : 1; box.pu = p; await puSet(); } if (!box) return; await saveBox(); paint();
}
function bpMk() { try { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; bpC = bpC || new C(); if (bpC.state !== 'running') bpC.resume().catch(() => { }); } catch (e) { } }
function bp() {
  const m = box && box.ds; if (m === 'off') return; if (m === 'vib') { if (canVib()) navigator.vibrate(60); return; }
  try { const c = bpC, t = c.currentTime + .02; if (c.state !== 'running') return; [[660, 0], [990, .11]].forEach(([f, d]) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.16, t + d + .015); g.gain.exponentialRampToValueAtTime(.001, t + d + .16); o.connect(g).connect(c.destination); o.start(t + d); o.stop(t + d + .18); }); } catch (e) { }
}
function dicOff() { const d = dic; dic = null; if (d) clearTimeout(d.t); if (d) try { d.r.abort(); } catch (e) { } dicBar(); }
function dicBar() { const e = root && q('#dc'), b = root && q('[data-act=dic]'); if (b) b.setAttribute('aria-pressed', String(!!dic)); if (!e) return; const mn = q('main'), lo = view.pg === 'room' && mn.scrollHeight - mn.scrollTop - mn.clientHeight < 120; if (lo) requestAnimationFrame(() => { if (view.pg === 'room') mn.scrollTop = 1e9; }); e.hidden = !dic; e.innerHTML = dic ? `<div class="r"><span class="g" role="status"><i class="dot"></i>${dic.on ? (box.dcl === 'en-US' ? '영어로' : '한국어로') + ' 듣고 있어요 · 말해 주세요' : '마이크를 준비하고 있어요…'}</span><button data-act="dicL">${box.dcl === 'en-US' ? '한국어로 바꾸기' : '영어로 바꾸기'}</button><button data-act="dic">마치기</button></div>` : ''; }
function dicGo() {
  const C = SR(), w = view, i = q('#txt'), base = i.value.replace(/\s+$/, ''), r = new C(), me = dic = { r }; r.lang = box.dcl || 'ko-KR'; r.continuous = true; r.interimResults = true;
  const rdy = () => { if (dic !== me || me.on) return; me.on = 1; clearTimeout(me.t); dicBar(); bp(); }; r.onaudiostart = rdy; r.onstart = () => { me.t = setTimeout(rdy, 700); };
  r.onresult = e => { const t = q('#txt'); if (dic === me && !me.on) { me.on = 1; clearTimeout(me.t); dicBar(); } if (dic !== me || view !== w || !t) return; let x = ''; for (const y of e.results) x += (x && !/\s$/.test(x) && !/^\s/.test(y[0].transcript) ? ' ' : '') + y[0].transcript; t.value = w.text = ((base ? base + ' ' : '') + x.trim()).slice(0, TEXT_MAX); t.dispatchEvent(new Event('input', { bubbles: true })); t.scrollTop = 1e9; };
  r.onerror = e => { if (dic !== me) return; if (/not-allowed|service/.test(e.error)) toast('마이크나 받아쓰기가 꺼져 있어요 · ' + NODIC); else if (e.error === 'network') toast('인터넷 연결을 확인해 주세요'); else if (e.error === 'no-speech') toast('말소리가 들리지 않았어요'); };
  r.onend = () => { if (dic === me) { dic = null; clearTimeout(me.t); dicBar(); } };
  try { r.start(); } catch (e) { dic = null; toast(NODIC); } dicBar();
}
function stopRec(drop) { dicOff(); if (!rec) return; rec.drop = drop; clearTimeout(rec.timer); try { rec.r.stop(); } catch (e) { rec.s.getTracks().forEach(t => t.stop()); rec = null; } }

/* ---------- 화면 ---------- */
const CSS = `:host{all:initial}
*{box-sizing:border-box;margin:0}
[hidden]{display:none!important}
.p{--bg:#e8eff7;--card:#fff;--ink:#172b43;--mute:#5a6a7d;--line:#dfe5ec;--ac:#2f5b93;--acT:#fff;--soft:#e8eff7;--btn:#e8eff7;--red:#bd4e35;--sh:0 3px 10px rgba(47,91,147,.1);--ok:#172b43;--warn:#172b43;--warnB:#fbf4e3;--gr:linear-gradient(#2f5b93,#2f5b93);--gs:0 3px 8px rgba(47,91,147,.28);--tex:none;--o:#e8eff7;--oi:#2f5b93;--y:#fbf4e3;--yi:#bd4e35;--u:#e8eff7;--ui:#2f5b93;
 position:fixed;inset:0;z-index:500;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);letter-spacing:-.2px;font:16px/1.5 'Pretendard Variable',Pretendard,-apple-system,system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
.p.dk{--bg:#111d2d;--card:#203247;--ink:#eef2f7;--mute:#b6c2d0;--line:#34445b;--ac:#c6d7ed;--acT:#203247;--soft:#34445b;--btn:#34445b;--red:#eec5b8;--sh:none;--ok:#8a97a6;--warn:#bd4e35;--warnB:#203247;--gr:linear-gradient(#2f5b93,#2f5b93);--gs:none;--tex:none;--o:#34445b;--oi:#c6d7ed;--y:#203247;--yi:#bd4e35;--u:#34445b;--ui:#c6d7ed;color-scheme:dark}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:var(--card);border-radius:14px;padding:10px 14px;min-height:46px;font-weight:600}
.c button:not(.a):not(.t),.n button:not(.a){background:var(--btn)}
button.a,#bwS{display:grid}#bwS>*{grid-area:1/1;visibility:hidden;align-items:center;justify-content:center;text-align:center;gap:8px}#bwS>[data-on]{visibility:visible}
.c button.a,.n button.a{background:var(--gr);color:var(--acT);font-weight:800;border-radius:16px;box-shadow:var(--gs)}button.a:active{transform:translateY(2px);box-shadow:none}button.a:disabled{box-shadow:none}
button.i{flex:none;width:44px;min-height:44px;padding:0;background:none;display:grid;place-items:center;border-radius:50%}
button:active{filter:brightness(.94)}
.ic{width:24px;height:24px;flex:none;display:block;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
button.t{border:0;background:none;color:var(--ac);padding:8px;font-weight:600}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
.shl .rp,.shl .av{flex:none;width:48px;height:48px;border-radius:50%}
.sfp{position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px)}
header{display:flex;align-items:center;gap:2px;padding:calc(6px + env(safe-area-inset-top,0px)) 6px 6px 16px;background:none}header:has(>[data-act=back]){padding-left:4px}header .pl{min-height:38px;padding:6px 14px;border-radius:19px;font-size:var(--b2,15px);background:var(--card);color:var(--ac);box-shadow:var(--sh);margin-right:4px;white-space:nowrap}
header h1{flex:1;font-size:var(--t1,28px);font-weight:800;letter-spacing:-.6px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
nav{display:flex;border-top:1px solid var(--line);background:var(--card);padding:0 8px env(safe-area-inset-bottom,0px)}
nav button{flex:1;position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;border-radius:0;background:none;padding:8px 4px 6px;min-height:58px;font-size:var(--s1,13px);color:var(--mute)}
nav button[aria-selected=true]{color:var(--ac);font-weight:700}nav .b{position:absolute;top:4px;left:calc(50% + 6px)}
#pin{border-radius:14px;font-size:var(--s1,13px);line-height:1.45;padding:8px 14px;margin:0 12px;text-align:center}
.log{display:flex;flex-direction:column;gap:12px}.ln{display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-width:84%}.ln.me,.pn{align-self:flex-end;align-items:flex-end}.pn{display:flex;flex-direction:column;gap:4px;max-width:84%;opacity:.75}.pn:has(.e){opacity:1}.pn .mt:has(.e){background:var(--card);border-radius:14px;padding:0 10px}
.bb{background:var(--card);border-radius:6px 20px 20px 20px;padding:10px 13px;max-width:100%}.me .bb{background:var(--soft);border-radius:20px 6px 20px 20px}
.bb.f{padding:0;overflow:hidden}.bb.f>button{border:0;border-radius:0;background:none;display:flex;gap:10px;align-items:center;text-align:left;padding:12px;width:100%}.bb.f>button.im{padding:0}.bb.f canvas{display:block;max-width:100%;max-height:300px;margin:0;border-radius:0}
.mt{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.me .mt{justify-content:flex-end}.mt button.t{min-width:44px;padding:4px 8px}.day{align-self:center;text-align:center;font-size:var(--s1,13px);background:rgba(23,43,67,.1);border-radius:14px;padding:4px 12px;max-width:92%}.day.cl{display:inline-flex;align-items:center;gap:7px;font-size:var(--b2,15px);font-weight:600;padding:8px 18px;border-radius:20px;background:#fff;color:#172b43;box-shadow:0 1px 4px rgba(0,0,0,.08)}.day.cl svg{width:18px;height:18px;flex:none;fill:#b5472f;stroke:none}.dk .day.cl{background:rgba(52,68,91,.12);color:#eef2f7}
footer{background:var(--card);padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px))}
footer>div{max-width:680px;margin:0 auto}#sb:not(:empty){padding-bottom:8px}footer .r{flex-wrap:nowrap;align-items:flex-end}footer .r.mid{align-items:center}footer textarea{flex:1;min-width:0;min-height:44px;height:44px;max-height:130px;padding:10px 16px;border-radius:22px}footer button{flex:none;padding:10px 12px;background:var(--btn)}footer button.i{background:none}footer button.i.a{background:var(--ac)}footer .r{gap:4px}
.fos{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}.fo{box-shadow:var(--sh);display:flex;flex-direction:column;align-items:center;gap:2px;padding:12px 6px;border-radius:16px;min-width:0}.fo svg{width:44px;height:44px;color:var(--ac)}.fo b{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.el{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
main{flex:1;overflow:auto;padding:12px 12px calc(24px + env(safe-area-inset-bottom,0px));-webkit-overflow-scrolling:touch}
.w{max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
.c{background:var(--card);border-radius:20px;box-shadow:var(--sh);padding:16px;display:flex;flex-direction:column;gap:10px}
.ls{background:var(--card);border-radius:20px;box-shadow:var(--sh);overflow:hidden}.ls>*+*{border-top:1px solid var(--line)}
.rr{display:flex;align-items:center}.rw{display:flex;gap:12px;align-items:center;width:100%;border-radius:0;background:none;padding:12px 16px;min-height:64px;text-align:left;font-weight:400}.rr .rw{flex:1;min-width:0}.rr>.i{color:var(--mute);margin-right:6px}
.rw .g{flex:1;min-width:0}.rw b{display:block;font-size:var(--t4,17px);letter-spacing:-.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rw small{display:block;line-height:1.4}.rw b small{display:inline;font-weight:600}.rw>.ic{color:var(--mute)}.rw.red,.rw.red>.ic{color:var(--red)}.rw.red b{font-weight:600}
.rw .e{min-height:0}.rw .sd{flex:none;text-align:right}.rw .sd .b{margin-top:3px}
.ck{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;color:var(--acT)}.ck .ic{width:16px;height:16px;stroke-width:3;opacity:0}[aria-pressed=true]>.ck{background:var(--ac);border-color:var(--ac)}[aria-pressed=true]>.ck .ic{opacity:1}
.av{flex:none;position:relative;width:46px;height:46px;border-radius:17px;display:grid;place-items:center;font-weight:700;font-size:18px;color:#172b43}.av.g2{background:none!important}.av.g2 i{position:absolute;width:31px;height:31px;border-radius:12px;display:grid;place-items:center;font-style:normal;font-size:var(--s1,13px)}.av.g2 i:first-child{left:0;top:0}.av.g2 i:last-child{right:0;bottom:0;box-shadow:0 0 0 2px var(--card)}
.hero{display:flex;flex-direction:column;align-items:center;gap:2px;padding:14px 12px 8px;text-align:center}.hero .av{zoom:1.75;margin-bottom:5px}.hero h2{font-size:var(--t2,22px);letter-spacing:-.6px;line-height:1.35}
.qk{display:flex;gap:10px}.qk button{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 6px 12px;border-radius:20px;box-shadow:var(--sh);font-size:var(--b2,15px)}.qk .ic{color:var(--ac)}
.ush{font-size:var(--t4,17px)}.usr{display:grid;gap:5px;padding:12px 0;border-top:1px solid var(--line)}.ust{display:flex;justify-content:space-between;gap:10px;align-items:baseline}.usp{white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--ac);font-weight:700}.usv{font-variant-numeric:tabular-nums}.usb{height:10px;border-radius:5px;background:var(--btn);overflow:hidden}.usb i{display:block;height:100%;border-radius:5px;background:var(--ac)}.usr.l1 .usp,.uss.l1{color:var(--warn)}.usr.l1 .usb i{background:var(--yi)}.usr.l2 .usp,.uss.l2{color:var(--red)}.usr.l2 .usb i{background:var(--red)}.uss{font-weight:700;color:var(--ok)}
.hint{padding:0 8px;margin-top:-2px;line-height:1.5;font-size:var(--s1,13px)}.tt{font-size:var(--t4,17px);font-weight:700;color:var(--mute);padding:6px 8px 0}
input.sw{appearance:none;-webkit-appearance:none;flex:none;width:52px;height:32px;border-radius:16px;background:#eef1f5;position:relative;cursor:pointer;transition:background .15s}input.sw::after{content:"";position:absolute;left:3px;top:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:left .15s}input.sw:checked{background:var(--ac)}input.sw:checked::after{left:23px}input.sw:disabled{opacity:.5}
.em{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:56px 20px 20px;color:var(--mute)}.em .ic{width:46px;height:46px;stroke-width:1.4}.em button{padding:12px 24px}
.r{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.r>.g{flex:1;min-width:0}
.it{display:flex;gap:12px;align-items:center;text-align:left;width:100%;border-radius:18px;box-shadow:var(--sh);padding:12px 14px;font-weight:400}
.it .g{flex:1;min-width:0}.it b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k{flex:none;min-width:44px;padding:4px 8px;border-radius:9px;background:var(--soft);color:var(--ac);font-size:var(--s1,13px);font-weight:700;text-align:center}
small,.m{color:var(--mute);font-size:var(--s1,13px)}
.e{color:var(--ac);font-weight:600;min-height:1.5em}
.n{background:var(--warnB);color:var(--warn);border-radius:12px;padding:10px 12px;font-size:var(--b2,15px)}
.b{display:inline-block;background:#c34848;color:#fff;border-radius:10px;padding:0 7px;font-size:var(--s1,13px);font-weight:700}
input[type=datetime-local]{-webkit-appearance:none;appearance:none;min-height:48px;color:var(--ink)}::-webkit-date-and-time-value{text-align:left}input[type=text],input[type=password],input[type=datetime-local],textarea,select{width:100%;border:0;border-radius:14px;background:var(--btn);padding:12px 14px;font-size:var(--b1,16px)}
select{-webkit-appearance:none;appearance:none;padding-right:42px;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' fill='none' stroke='%237b8aa0' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5 5 5-5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 12px center;background-size:22px;text-overflow:ellipsis}
textarea{resize:none}
label.x{display:flex;gap:10px;align-items:center;min-height:44px}label.x input{width:22px;height:22px;flex:none;accent-color:var(--ac)}
.code{font:700 26px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;text-align:center}
.lk1{text-align:center;align-items:center}.lk1 small{align-self:stretch;text-wrap:balance;word-break:keep-all}.lkc{font:700 20px ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em}.lk1 .qr svg{width:min(220px,calc(100dvh - 200px));height:min(220px,calc(100dvh - 200px))}#cam{width:100%;max-height:46vh;border-radius:14px;background:var(--btn);object-fit:cover}.akd .c>.r{gap:10px;align-self:stretch}.akd .c>.r button{flex:1;min-width:0}.akn{font-size:38px;line-height:1.3;letter-spacing:.06em;text-align:center}.lkn button.a{background:transparent;color:inherit;border:1px solid rgba(138,151,166,.35);box-shadow:none}button.blk{border:0;min-height:36px;color:var(--mute)}
.sn{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;font:600 18px ui-monospace,Menlo,Consolas,monospace;text-align:center}
.qr{align-self:center;background:#fff;padding:10px;border-radius:12px}.qr svg{display:block;width:min(190px,calc(100dvh - 200px));height:min(190px,calc(100dvh - 200px))}
.v{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.v video{display:block;width:100%;max-height:70vh;background:#000;border-radius:10px}.v canvas{display:block;max-width:100%;height:auto;margin:0 auto 10px;border-radius:8px;background:#fff}.v canvas.zo{cursor:zoom-in;touch-action:pan-y}.v .zh{display:block;text-align:center}.dlg.zv{outline:0;padding:0;background:#0b0f16;z-index:3;display:block;overflow:hidden}.zs{position:absolute;inset:0;overflow:hidden;touch-action:none;cursor:grab;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.zs:active{cursor:grabbing}.zs canvas{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform;max-width:none;margin:0;border-radius:0;background:#fff}.zs.an canvas{transition:transform .18s ease-out}@media (prefers-reduced-motion:reduce){.zs.an canvas{transition:none}}.zv button{position:absolute;min-height:46px;background:rgba(255,255,255,.94);color:#17202e;box-shadow:0 2px 10px rgba(0,0,0,.35);font-weight:700}.zv .zx{top:calc(12px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));padding:8px 18px}.zv .zb{position:absolute;left:0;right:0;bottom:calc(16px + env(safe-area-inset-bottom));display:flex;justify-content:center;gap:10px;pointer-events:none}.zv .zb button{position:static;pointer-events:auto;min-width:56px;padding:8px 14px;touch-action:manipulation}.zv .zb button[aria-disabled=true]{opacity:.45}.zv .zb .ic{display:block;margin:auto}
.v audio{width:100%}
.tx{white-space:pre-wrap;font-size:var(--b1,16px)}
.it[aria-pressed=true]{background:var(--soft)}
.dlg{position:absolute;inset:0;background:rgba(23,43,67,.5);display:flex;align-items:center;justify-content:center;padding:18px;z-index:2}
.dlg .c{border-radius:24px;padding:20px;width:100%;max-width:420px;max-height:90%;overflow:auto;gap:12px}
.bar{height:8px;border-radius:4px;background:var(--soft);overflow:hidden}.bar i{display:block;height:100%;background:var(--ac)}
.ts{position:absolute;left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom,0px));margin:auto;max-width:420px;background:#172b43;color:#fff;border-radius:16px;padding:13px 16px;font-size:var(--b2,15px);text-align:center;z-index:3}
footer button.i.a{background:var(--gr);box-shadow:none}footer,nav{box-shadow:0 -3px 12px rgba(47,91,147,.08);border-top:0}nav{border-radius:22px 22px 0 0}nav button[aria-selected=true]{font-weight:800}
header .i{background:var(--card);box-shadow:var(--sh);width:42px;min-height:42px;margin-left:6px}header .i[data-act=back]{margin:0 8px 0 6px}
.c,.ls,.qk button,.it{border-radius:22px}.rw b{font-weight:800}.hero h2{font-weight:800}.tt{color:var(--ink);font-size:var(--t4,17px);font-weight:800}
.rw>.ic{width:42px;height:42px;padding:10px;border-radius:14px;background:var(--o);color:var(--oi)}.rw.red>.ic{background:var(--o);color:var(--red)}
.qk .ic{width:46px;height:46px;padding:11px;border-radius:15px;background:var(--o);color:var(--oi)}.qk button:nth-child(2) .ic{background:var(--u);color:var(--ui)}.qk button:nth-child(3) .ic{background:var(--y);color:var(--yi)}.qk button{font-weight:800}
.hint,.w>small{color:var(--mute)}.day{background:rgba(255,255,255,.7)}.dk .day{background:rgba(52,68,91,.08)}
input.sw:checked{background:#2f5b93}.em img{width:132px;height:132px;object-fit:contain}
.hd{flex:1;min-width:0}.hd small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:var(--s1,13px);line-height:1.35}header .pl{background:var(--gr);color:var(--acT);font-weight:800;box-shadow:var(--gs)}
.cs{display:flex;flex-direction:column;gap:10px}.cs>.rr{background:var(--card);border-radius:22px;box-shadow:var(--sh);overflow:hidden}.cs .rw{padding:12px 14px}.cs .av{width:58px;height:58px;font-size:22px}
.mm{display:flex!important;align-items:center;gap:4px}.mm .ic{width:16px;height:16px}.av.pc{overflow:hidden}.av.pc img{width:100%;height:100%;object-fit:cover}
.rw>.b{flex:none;min-width:26px;height:26px;border-radius:13px;line-height:26px;text-align:center;background:#2f5b93}.cs .rw>.ic{width:22px;height:22px;padding:0;background:none;color:var(--mute)}
.ls .av,.hero .av:not(.pc){border-radius:50%}
.fos{grid-template-columns:repeat(2,minmax(0,1fr))}.fo{border-radius:22px;padding:14px 6px 12px}.fo svg{color:#b5472f}.fo[data-act=fdNew] svg{color:#2f5b93}
.chs{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:4px 2px}.chs button{flex:none;min-height:40px;padding:6px 16px;border-radius:20px;font-size:var(--b2,15px);font-weight:700;box-shadow:var(--sh)}.chs [aria-pressed=true]{background:#bd4e35;color:#fff}
.kt{flex:none;width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font-size:var(--b2,15px);font-weight:800;background:var(--o);color:var(--ac)}.kt.audio{background:var(--y);color:var(--warn)}.kt.image{background:var(--u);color:#1f62bd}.dk .kt.image{color:var(--ui)}.kt.text{background:var(--btn);color:var(--mute)}
.rr>.i{margin:0 2px 0 -6px}.rr>.i:last-child{margin-right:6px}.st[aria-pressed=true]{color:#f5a300}.st[aria-pressed=true] .ic{fill:currentColor}
.ob{display:flex;align-items:center;justify-content:center;gap:8px;border:1.5px solid var(--red);color:var(--red);border-radius:18px;font-weight:800;min-height:52px}.ob .ic{width:22px;height:22px}#pna{padding:12px 16px;background:var(--card);border-top:1px solid var(--line);position:relative;z-index:1}#pna[hidden],.p.kb #pna{display:none}#pna .g{display:flex;align-items:center;gap:10px;margin-bottom:10px;color:var(--ink)}#pna .g b{font-size:var(--b2,15px);line-height:1.4;word-break:keep-all}#pna .g .ic{flex:none;width:22px;height:22px;color:var(--ac)}#pna .r{display:flex;gap:8px}#pna .r button{flex:1;margin:0;min-height:44px}#pna .r button:not(.a){background:var(--soft)}.ob.gy{border-color:#cfdcee;color:var(--ink)}.dk .ob.gy{border-color:#34445b}
.bb{box-shadow:var(--sh)}.bb.f:not(:has(.im)){display:flex;align-items:center}.bb.f>button.i{width:46px;padding:0;display:grid;color:var(--ac);margin-right:4px}
#pin{border-radius:20px}footer button.i.a .ic{fill:currentColor;stroke-width:1.5}
header{padding:calc(10px + env(safe-area-inset-top,0px)) 16px 8px 20px}header:has(>[data-act=back]){padding-left:8px}header h1{font-size:var(--t1,28px);line-height:1.25}header:has(>[data-act=back]) h1{font-size:var(--t3,19px)}.hd small{font-size:var(--s1,13px);color:var(--mute)}
header .i,header .i[data-act=back]{background:none;box-shadow:none;margin:0;width:44px}header .bk{display:flex;align-items:center;gap:2px;background:none;padding:8px 10px 8px 4px;font-weight:600;font-size:var(--b2,15px)}header .bk .ic{width:22px;height:22px}header .pl{border-radius:21px;min-height:42px;padding:6px 16px;margin:0}
main{padding-left:16px;padding-right:16px}nav{border-radius:0;border-top:1px solid var(--line);box-shadow:none;background:var(--bar);padding:0 4px env(safe-area-inset-bottom,0px)}nav button{font-size:var(--s1,13px);color:var(--ink);font-weight:600}nav button[aria-selected=true]{color:#2f5b93}.dk nav button[aria-selected=true]{color:var(--ac)}nav button[aria-selected=true] .ic{fill:currentColor}.p{--bar:#fafcff}.p.dk{--bar:#203247}footer{background:var(--bar);box-shadow:none;border-top:1px solid var(--line)}
.cs{gap:9px}.cs .rw b{font-size:var(--t4,17px)}.mm{font-size:var(--s1,13px);margin-top:1px}.av.pc{background:linear-gradient(#e8eff7,#e8eff7);font-size:32px!important;border-radius:14px}.dk .av.pc{background:linear-gradient(#34445b,#34445b)}.cs .rr:nth-child(3n+2) .pc{background:linear-gradient(#f3ddd4,#f3ddd4)}.cs .rr:nth-child(3n) .pc{background:linear-gradient(#e8eff7,#e8eff7)}.dk .cs .pc{background:#34445b!important}
.qk .ic,.qk button:nth-child(n) .ic{background:none;color:#2f5b93;width:32px;height:32px;padding:0;stroke-width:2}.dk .qk button:nth-child(n) .ic{color:var(--ac)}.qk{gap:9px}.qk button{padding:13px 4px 11px;gap:5px;border-radius:16px}
.chs{gap:7px;padding:2px 0}.chs button{display:flex;align-items:center;gap:4px;min-height:38px;padding:5px 13px}.chs .ic{width:17px;height:17px}.chs [aria-pressed=true]{background:var(--gr)}
.kt{background:#fde3e0;color:#d2321f;font-size:var(--b2,15px)}.kt .ic{width:24px;height:24px;stroke-width:2.2}.kt.audio{background:#dfeaff;color:#e2632a}.kt.video{background:#efe6ff;color:#7a4fd0}.dk .kt.video{background:#3a2f52;color:#cbb2ff}.bb.f>button.vd{position:relative}.vd canvas{background:#222b38}.vd .pl{position:absolute;left:50%;top:50%;width:52px;height:52px;margin:-26px;border-radius:50%;background:rgba(20,14,10,.62);border:2px solid #fff}.vd .pl::after{content:'';position:absolute;left:19px;top:14px;border:10px solid transparent;border-left:16px solid #fff;border-right:0}.vd .du{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:10px;background:rgba(20,14,10,.68);color:#fff}.kt.image{background:#e3f0ff;color:#2f7ee8}.dk .kt{background:#4a2a26;color:#ffab9f}.dk .kt.audio{background:#49331f;color:#ffb98a}.dk .kt.image{background:#26364e;color:#8fbcff}
.tg{display:flex;align-items:center;gap:12px;padding:4px 6px;cursor:pointer}.tg .g{flex:1;min-width:0}.c .tg .g>b+small{display:block;margin-top:4px;line-height:1.5}.tg.no{cursor:default}.tg.no b{opacity:.55}
.tgi .tg b{display:flex;align-items:center}.tgi .tg b .i{flex:none;width:38px;height:44px;min-height:0;padding:0;margin:-12px 0;background:none!important;border:0;box-shadow:none;color:#5a6a7d}.dk .tgi .tg b .i{color:#b6c2d0}.tgi b .i .ic{width:21px;height:21px}
.lh{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 16px}.lh b{font-weight:800}.lh .g{flex:1}.lq{padding:8px 12px}.fl .rw{min-height:58px;padding:7px 14px}.fl .av{width:42px;height:42px;font-size:17px}.fl .i{color:var(--mute);margin:0!important}
.inf{gap:12px}.inf .nm{font-size:var(--t4,17px);font-weight:800}.c.inf>button:not(.a):not(.t){background:var(--card);border:1.5px solid var(--line);border-radius:16px;min-height:52px;font-weight:700;box-shadow:0 2px 5px rgba(47,91,147,.07)}.tk{display:flex;gap:12px;align-items:flex-start;padding:6px 4px;cursor:pointer}.tk input{width:24px;height:24px;flex:none;margin:1px 0 0;accent-color:#2f5b93}.tk .g{flex:1}.tk b,.tk small{display:block}.tk b{font-size:var(--t4,17px);font-weight:800}.tk small{margin-top:4px;line-height:1.5}
#pin{font-size:var(--s1,13px);font-weight:600;padding:7px 10px;margin:0 16px}.mt button.t[data-act=menu]{color:var(--mute)}.bb.f:has(.im){position:relative}.bb.f:has(.im)>button.i{position:absolute;right:8px;bottom:8px;width:44px;padding:0;display:grid;justify-items:center;border-radius:50%;background:rgba(255,255,255,.94);color:#2f5b93}.bb.f canvas{border-radius:16px}
.sq{flex:none;width:46px;min-height:46px;padding:0;border-radius:16px;background:var(--card);box-shadow:var(--sh);display:grid;place-items:center;position:relative;margin-left:8px}.sq[aria-expanded=true]{color:#2f5b93}.sq .dt{position:absolute;top:9px;right:10px;width:9px;height:9px;border-radius:50%;background:#bd4e35}
.bd{display:flex;align-items:center;gap:14px;width:100%;text-align:left;padding:14px 18px;min-height:78px;border-radius:28px;background:linear-gradient(#2f5b93,#2f5b93);color:#fff;box-shadow:0 5px 14px rgba(47,91,147,.25)}.bd .g{flex:1;min-width:0}.bd small{display:block;color:#fff;font-size:var(--b2,15px);font-weight:600;line-height:1.35}.bd b{display:block;font-size:var(--t4,17px);font-weight:800;line-height:1.3;letter-spacing:-.4px}
.kkb{width:24px;height:24px;border-radius:6px;vertical-align:-6px;margin-right:8px}.kk{flex:none;width:46px;height:46px;display:block}
.sg{display:flex;gap:8px;align-items:center;padding:4px 0 0}.sg button{display:flex;align-items:center;gap:7px;min-height:44px;padding:6px 14px;border-radius:22px;font-size:var(--b2,15px);font-weight:700;box-shadow:var(--sh);white-space:nowrap}.sg .n1{min-width:24px;height:24px;border-radius:12px;padding:0 6px;line-height:24px;font-size:var(--s1,13px);font-weight:800;text-align:center;background:#e8eff7;color:#2f5b93}.sg [aria-pressed=true]{background:var(--gr);color:var(--acT)}.sg [aria-pressed=true] .n1{background:#fff;color:#2f5b93}.sg .or{margin-left:auto;font-size:var(--s1,13px);padding:6px 10px 6px 13px;gap:2px}.sg .or .ic{width:18px;height:18px}
@media(max-width:420px){.sg{gap:6px;flex-wrap:wrap}.sg button{padding:6px 10px;font-size:var(--b2,15px);gap:5px}.sg .or{font-size:var(--s1,13px);padding:6px 6px 6px 9px}}
.cs .rw{align-items:stretch;padding:12px 0 12px 12px}.rp{flex:none;width:80px;height:80px;border-radius:20px;object-fit:cover;background:var(--o)}.cs .rw .g{display:flex;flex-direction:column;justify-content:center;gap:2px}.cs .rw .sd{display:flex;flex-direction:column;align-items:flex-end;gap:9px;padding-top:3px}.cs .rw .sd small{font-size:var(--s1,13px);white-space:nowrap}.cs .sd .b{min-width:28px;height:28px;border-radius:14px;line-height:28px;text-align:center;background:#c34848;font-size:var(--s1,13px);margin:0}.cs .sd .b.mu{background:var(--btn);color:var(--mute)}.cs .sd .ic{color:var(--mute);width:22px;height:22px;padding:0;background:none}.cs .rr{align-items:stretch}.cs .rr>.i{width:38px;margin:4px 2px 0 0;min-height:44px;color:var(--mute)}
.fs{display:flex;align-items:center;margin-top:3px}.fs .av{width:28px!important;height:28px!important;margin-left:-8px;box-shadow:0 0 0 2px var(--card)}.fs .av:first-child{margin-left:0}.fs small{margin-left:7px;font-weight:600}
.av{border-radius:50%!important;background:#e8eff7 50% 30%/140% auto no-repeat}.av.ph{background-position:center;background-size:cover}
.sm{display:flex;align-items:center;gap:10px;width:100%;border-radius:24px;min-height:54px;padding:8px 14px 8px 18px;box-shadow:var(--sh);text-align:left;font-weight:700}.sm>.ic:first-child{color:#2f5b93}.sm b{color:#2f5b93;font-weight:800}.dk .sm b{color:var(--ac)}.sm .g{flex:1}
.fc .rr{background:var(--card);border-radius:24px;box-shadow:var(--sh);overflow:hidden}.fc{display:flex;flex-direction:column;gap:10px}.fc .av{width:60px;height:60px}.fc .rw{padding:11px 14px;gap:14px}.fc .rw b{font-size:var(--t4,17px)}.fc .tb{flex:none;width:54px;height:48px;border-radius:24px;display:grid;place-items:center;padding:0;margin-right:14px;background:var(--o);color:#2f5b93;border:1.5px solid rgba(47,91,147,.16)}.dk .fc .tb{color:var(--ac)}
.on:not(.ln,.bb,.tk1,.pcu){display:flex!important;align-items:center;gap:6px;font-size:var(--b2,15px)!important}.on:not(.ln,.bb,.tk1,.pcu) i{width:10px;height:10px;border-radius:50%;background:#267a64}.on.x i{background:#8a97a6}
.em p,.bb small,.dlg p{text-wrap:balance;word-break:keep-all}.wh{display:flex;align-items:center;gap:6px}.wh .av{width:28px;height:28px}
nav{border-top:1px solid rgba(47,91,147,.16)}nav button{color:#5a6a7d;font-weight:700}.dk nav button{color:var(--mute)}nav .ic{stroke-width:2}
[data-lp]{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.dlg.bt{align-items:flex-end;padding:0}.dlg.bt .c{max-width:680px;border-radius:26px 26px 0 0;padding:22px 18px calc(18px + env(safe-area-inset-bottom,0px))}.wo{display:block;width:100%;text-align:left;padding:13px 16px;border-radius:18px}.wo b,.wo small{display:block}.wo b{font-size:var(--t4,17px)}.wo small{font-weight:400;line-height:1.4}.md1 .wo{text-align:center}
.pcs{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.c .pcs button{padding:3px;min-height:0;border-radius:18px;background:none;border:3px solid transparent}.c .pcs [aria-pressed=true]{border-color:#2f7ee8}.pcs img{display:block;width:100%;aspect-ratio:1;border-radius:13px}
.vk{padding:2px 0 6px}.p .chs.vk button{padding:5px 13px;min-height:40px;font-size:var(--b2,15px);white-space:nowrap;max-width:62vw;overflow:hidden;text-overflow:ellipsis}.vcn{align-items:center;min-height:36px;padding:0 6px}.vcn .t{white-space:nowrap}#vl mark{background:#f0d58a;color:#172b43;border-radius:4px}#vm1{display:block;height:1px}.sc{display:flex;align-items:center;gap:8px;background:var(--card);border-radius:22px;box-shadow:var(--sh);padding:0 6px 0 14px}.sc .ic{color:var(--mute);width:20px;height:20px}.sc input[type=text]{background:none;padding:11px 6px}.rr .g[data-by]::after{content:'함께 있는 친구 · ' attr(data-by);display:block;font-size:var(--s1,13px);font-weight:600;color:var(--ac);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sc input:focus-visible{outline:none}.sc:focus-within{outline:3px solid var(--ac);outline-offset:2px}
.me1{flex-direction:row;align-items:center;gap:14px}.me1 .av{width:64px;height:64px}.me1 .g{flex:1;min-width:0}.me1 b{font-size:var(--t4,17px)}.me1 small{display:block}.hero .av{zoom:1;width:92px;height:92px}.gp .rp{width:54px;height:54px;border-radius:15px}
.pwi{-webkit-text-security:disc}.pwi.see{-webkit-text-security:none}.kv{overflow-wrap:anywhere}.kv:empty{display:none}
.p.kb footer{padding-bottom:8px}.p.kb nav{display:none}.p.kb .dlg.bt .c{padding-bottom:18px}
/* 2026-12-25 새 시안 */
.p:not(.dk){--bg:#e8eff7;--ink:#172b43;--mute:#5a6a7d;--line:#dfe5ec;--ac:#2f5b93;--soft:#e8eff7;--btn:#e8eff7;--sh:0 2px 12px rgba(47,91,147,.09);--gr:#2f5b93;--gs:0 4px 12px rgba(47,91,147,.25);--o:#e8eff7;--oi:#2f5b93;--bar:#fafcff}
.p{letter-spacing:-.35px}.p.f1 .w{zoom:1.12}.p.f2 .w{zoom:1.25}
header{padding:calc(14px + env(safe-area-inset-top,0px)) 16px 10px 20px;gap:8px}header h1{font-size:var(--t1,28px);line-height:1.2;font-weight:800;letter-spacing:-1.2px}.hd small{font-size:var(--s1,13px);margin-top:5px;letter-spacing:-.5px}
header:has(>[data-act=back]){padding-left:12px}header:has(>[data-act=back]) h1{font-size:var(--t3,19px);letter-spacing:-.6px}header:has(>[data-act=back]) .hd small{margin-top:0;font-size:var(--s1,13px)}
.sq,header .i,header .i[data-act=back]{flex:none;width:44px;height:44px;min-height:44px;padding:0;margin:0;border-radius:50%;background:var(--card);box-shadow:var(--sh);display:grid;place-items:center;color:var(--ink)}.sq[aria-expanded=true]{color:#2f5b93}
.ic{stroke-width:1.8}.w{min-height:100%}main{padding:8px 14px calc(20px + env(safe-area-inset-bottom,0px))}
nav{background:var(--bar);border-top:1px solid var(--line)}nav button{color:var(--ink);font-size:var(--s1,13px);font-weight:600;letter-spacing:-.4px}nav button[aria-selected=true]{color:#2f5b93;font-weight:800}nav button[aria-selected=true] .ic{fill:currentColor}nav button[data-v=vt][aria-selected=true] .ic rect{fill:var(--bar);stroke:var(--bar)}nav button[data-v=vt][aria-selected=true] .ic rect~path{fill:none;stroke:var(--bar)}
.bd{background:#e8eff7;color:#172b43;border:1px solid #cfdcee;box-shadow:none;border-radius:18px;padding:16px 18px;min-height:88px;gap:14px}.bd b{font-size:var(--t4,17px);font-weight:700;line-height:1.45;letter-spacing:-.6px}.bd .kk{width:52px;height:52px;border-radius:12px}.dk .bd{background:#34445b;border-color:#7fb0e6;color:#eef2f7}
.tb3{display:flex;gap:8px;padding:2px 0 10px;border-bottom:1px solid var(--line);margin-bottom:4px}.tb3 button,.chs button{border-radius:22px;background:var(--btn);box-shadow:none;font-weight:700;min-height:42px;font-size:var(--b2,15px);letter-spacing:-.5px}.tb3 button{flex:1;position:relative;display:flex;align-items:center;justify-content:center;gap:6px;padding:6px}
.n1{min-width:24px;height:24px;border-radius:12px;padding:0 6px;line-height:24px;font-size:var(--s1,13px);font-weight:800;text-align:center;background:#e8eff7;color:#2f5b93}.dk .n1{background:#34445b;color:#eef2f7}
.tb3 [aria-pressed=true],.chs [aria-pressed=true]{background:#2f5b93;color:#fff}.dk .tb3 [aria-pressed=true],.dk .chs [aria-pressed=true]{background:#2f5b93;color:#eef2f7}[aria-pressed=true]>.n1{background:rgba(255,255,255,.22)!important;color:#fff!important}
.tb3 [aria-pressed=true]::after{content:'';position:absolute;left:0;right:0;bottom:-11px;height:2px;background:#2f5b93}
.chs{gap:8px;padding:4px 2px 8px}.chs button{padding:5px 16px;gap:7px;min-height:40px}.chs.f3{border-bottom:1px solid var(--line);padding-bottom:16px;margin-bottom:-2px}.chs.f3 button{padding:5px 12px}.chs.f3 button:not([aria-pressed=true]){background:var(--card);box-shadow:var(--sh)}.dtg{width:13px;height:13px;border-radius:50%;background:#267a64}.dtg.x{background:#eef1f5}.dgn{display:flex;align-items:center;min-width:0}.dgn b{min-width:0}.dg{flex:none;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:20px;height:20px;margin-left:6px;padding:0 5px;border-radius:10px;font-size:12px;line-height:1;font-weight:700;vertical-align:2px;position:relative;cursor:pointer}.dg:after{content:'';position:absolute;inset:-12px -8px}.dg.d1{background:#f9ede8;color:#b5472f}.dg.d2{background:#e8eff7;color:#2f5b93}.dg.d3{background:#f6f7f9;color:#5a6a7d}.dk .dg.d1{background:#34445b;color:#e9a08d}.dk .dg.d2{background:#34445b;color:#eef2f7}.dk .dg.d3{background:#34445b;color:#eef2f7}
.cs{gap:0;background:var(--card);border-radius:20px;box-shadow:var(--sh);padding:2px 12px}.cs>.rr{border-radius:0;box-shadow:none;background:none;overflow:visible;align-items:center;gap:4px}.cs>.rr+.rr{border-top:1px solid var(--line)}.cs .rw{padding:13px 0;gap:14px;align-items:center}.rp{width:62px;height:62px;border-radius:14px}.cs .rw b{font-size:var(--t4,17px);font-weight:700;letter-spacing:-.7px}.cs .rw .g{gap:4px}
.cs .rr>.i{width:40px;margin:0;color:#657283}.cs .rr>.b{min-width:28px;height:28px;border-radius:14px;line-height:28px;padding:0 7px;text-align:center;background:#c34848;font-size:var(--b2,15px);margin-left:2px}
.pp{display:flex!important;align-items:center;gap:5px;font-size:var(--s1,13px)!important;letter-spacing:-.4px}.pp .ic{width:19px;height:19px;fill:currentColor;stroke:none}
.cho{font-size:var(--b2,15px);font-weight:700;padding:6px 10px 6px}.fc{gap:8px}.fc .rr{border-radius:18px;padding-right:10px;gap:8px}.fc .rw{padding:12px 14px;min-height:80px}.fc .av{width:56px;height:56px}.fc .rw b{font-size:var(--t4,17px);font-weight:700;letter-spacing:-.6px}.fc .tb{width:44px;height:44px;min-height:44px;border-radius:50%;margin:0;background:var(--card);border:1px solid var(--line);box-shadow:0 2px 6px rgba(47,91,147,.08);color:#2f5b93}.on{font-size:var(--b2,15px)!important}.on i{width:13px;height:13px;background:#267a64}.on.x i{background:#eef1f5}
.fl2 .rw{padding:14px 0 14px 18px;min-height:86px;gap:18px}.fl2 .rr>.i{width:36px;margin:0;color:#657283}.fl2 .rw>.ck{margin-right:14px}.fl2 .rw b{font-size:var(--t4,17px);font-weight:700;letter-spacing:-.6px}.fl2 .rw small{font-size:var(--b2,15px);letter-spacing:-.3px;margin-top:3px}.fl2>.rr{position:relative}.fl2>.rr+.rr{border:0}.fl2>.rr+.rr::before{content:'';position:absolute;left:14px;right:14px;top:0;height:1px;background:var(--line)}
.fl2 .rr>.st[aria-pressed=true]{color:#e09a00}
.kt{width:46px;height:46px;border-radius:10px;background:#75706e;color:#fff;font-size:var(--b2,15px);font-weight:800;letter-spacing:-.3px}.kt.pdf{background:#e72422}.kt.ppt,.kt.pptx{background:#fd670c}.kt.doc,.kt.docx{background:#2b6fd6}.kt.xls,.kt.xlsx,.kt.csv{background:#1d8a4c}.kt.hwp,.kt.hwpx{background:#1f8fd0}.kt.audio{background:#efecf9;color:#4b3fe0}.kt.image,.kt.video,.kt.text{background:var(--btn);color:var(--mute)}.dk .kt:not(.audio):not(.image):not(.video):not(.text){color:#fff}.dk .kt.pdf{background:#c9302e}.dk .kt.audio{background:#3a3560;color:#c3bbff}
.fab{position:sticky;bottom:6px;align-self:flex-end;margin-top:auto;width:64px;height:64px;min-height:64px;padding:0;border-radius:50%;background:#2f5b93;color:#fff;display:grid;place-items:center;box-shadow:0 6px 16px rgba(47,91,147,.35);flex:none}.fab .ic{width:32px;height:32px}
.mel .rw{min-height:60px;padding:10px 18px}.mel .rw>.ic{background:none;color:var(--ink);padding:0;width:24px;height:24px}.mel .rw>.ic:last-child,.me1>.ic{width:20px;height:20px;color:var(--mute)}.mel .rw b{font-weight:700;font-size:var(--t4,17px)}.mel .rw .vv{color:var(--mute);font-size:var(--b2,15px)}.me1{width:100%;text-align:left;font-weight:400}.me1 b{font-size:var(--t4,17px)}.rl{display:inline-block;margin-left:7px;padding:1px 9px;border-radius:11px;background:var(--o);color:var(--ac);font-size:var(--s1,13px);font-weight:700;vertical-align:2px}
/* 대화방 */
.res{display:flex;flex-wrap:wrap;gap:5px}.mt small{white-space:nowrap}.me .res{justify-content:flex-end}.res button{min-height:32px;min-width:0;padding:2px 10px;border-radius:16px;background:#fff;border:1.500px solid transparent;font-size:var(--b2,15px);box-shadow:0 1px 4px rgba(23,43,67,0.084)}.res button[aria-pressed=true]{border-color:#2f5b93;background:#e8eff7}.res b{font-size:var(--s1,13px)}.rm.dk .res button{background:#34445b;color:#eef2f7}.rm.dk .res button[aria-pressed=true]{background:#34445b}.c .rer{display:grid;grid-template-columns:repeat(8,1fr);gap:3px}.c .rer button{min-width:0;min-height:44px;padding:0;font-size:23px;border-radius:14px;background:none}.c .rer button[aria-pressed=true]{background:#e8eff7}
.rm.dk .ln:not(.me) .bb{background:#34445b;color:#eef2f7}.rm.dk .ln:not(.me) .bb small{color:#b6c2d0}.me .mt .mo{order:-1}.p .chs button[aria-pressed=true]{background:#2f5b93;color:#fff}
.p.rm{--bg:#e8eff7;background:#e8eff7 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 390 850' preserveAspectRatio='none'%3E%3Cpath d='M0 345C70 270 150 330 215 265S330 60 390 40V0H0z' fill='%23dceafe' opacity='.75'/%3E%3Cpath d='M0 570C70 500 110 480 200 485S330 400 390 330V560C330 600 330 680 250 700S60 690 0 760z' fill='%23c6ddfb' opacity='.6'/%3E%3C/svg%3E") center/100% 100% no-repeat}
.p .sh1 .rp,.p .sh1 .av{width:46px;height:46px;flex:none}.p.rm.dk{--bg:#203247;background:#203247}.p.rm header{padding:calc(10px + env(safe-area-inset-top,0px)) 12px 8px;gap:8px}.rm header .i,.rm header .i[data-act=back]{width:40px;height:40px;min-height:40px;background:rgba(255,255,255,.72);box-shadow:none}.rm.dk header .i,.rm.dk header .i[data-act=back]{background:rgba(52,68,91,.12)}.rm header .av,.rm header .rp{flex:none;width:42px;height:42px}.rm header .rp{border-radius:50%}.p.rm header h1{font-size:var(--t4,17px)}.rm header .hd small{color:var(--ink);opacity:.8;font-size:var(--s1,13px)!important}.rm header .on i{width:10px;height:10px}
#pin{display:flex;align-items:center;gap:7px;margin:0 11px 4px;padding:2px 2px 2px 11px;border-radius:20px;background:#fbf4e3;color:#172b43;font-size:clamp(10px,3vw,13px);font-weight:600;letter-spacing:-.05em;text-align:left;box-shadow:0 2px 6px rgba(23,43,67,0.06)}#pin svg{flex:none;width:20px;height:20px}#pin span{flex:1;min-width:0}#pin>button{flex:none;width:34px;height:32px;min-height:32px;padding:0;background:none;display:grid;place-items:center;color:inherit}.dk #pin{background:#34445b;color:#eef2f7}
.log{gap:9px}.ln{max-width:88%;gap:4px}.ln:not(.me){padding-left:42px;position:relative}.ln.ct{margin-top:-4px}.ln .wh{font-size:var(--b2,15px);color:var(--ink)}.ln .wh b{font-weight:600}.ln .wh .av{position:absolute;left:0;top:0;width:34px;height:34px}
.bl{display:flex;align-items:flex-end;gap:7px;max-width:100%}.me .bl{flex-direction:column;gap:3px}.bl .bb{min-width:0}.ln:not(.me) .mt{flex:none;flex-wrap:nowrap}.ln:not(.me) .res{max-width:112px}
.rm .bb{border-radius:20px;padding:8px 14px;box-shadow:0 2px 6px rgba(23,43,67,0.072)}.rm .bb.f{padding:0}.bb .tx{font-size:var(--b1,16px);font-weight:500;line-height:1.5}.rm .me .bb,.rm .pn .bb{border-radius:20px;background:linear-gradient(#fbf4e3,#fbf4e3);color:#172b43}.me .bb small{color:#5a6a7d}.rm.dk .me .bb,.rm.dk .pn .bb{background:#34445b;color:#eef2f7}.rm.dk .me .bb small{color:#b6c2d0}
.rm .mt :is(small,button.t,.rds){text-shadow:0 0 3px var(--bg),0 0 3px var(--bg),0 0 5px var(--bg),0 0 5px var(--bg)}.rm .mt{gap:8px}.rm .mt small{font-size:var(--s1,13px);color:#5a6a7d}.rm.dk .mt small{color:#b6c2d0}.rm .mt button.t{min-height:30px;padding:2px 4px;min-width:0}.rds,.rm .mt button.rds{display:inline-flex;align-items:center;gap:4px;color:#2f5b93;font-size:var(--s1,13px);font-weight:700}.rm.dk .mt .rds{color:#8fb6e4}.rds svg{width:18px;height:14px}
.mo{width:26px;opacity:0}.ln:hover .mo,.mo:focus-visible{opacity:1}@media(hover:none){.mo{position:absolute;pointer-events:none}.mo:focus-visible{position:static}}
.dd{align-self:stretch;display:flex;align-items:center;gap:10px;padding:4px 12px}.dd::before,.dd::after{content:'';flex:1;height:1px;background:rgba(255,255,255,.85)}.dd span{display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.7);border-radius:14px;padding:4px 12px;font-size:var(--s1,13px);font-weight:600}.dd .ic{width:16px;height:16px}.dk .dd span{background:rgba(52,68,91,.12)}.dk .dd::before,.dk .dd::after{background:rgba(52,68,91,.16)}.rm .day{background:rgba(255,255,255,.6);color:#5a6a7d}.rm.dk .day{background:rgba(52,68,91,.1);color:#eef2f7}
.rm footer{background:rgba(232,239,247,.92);border:0;border-radius:20px 20px 0 0;box-shadow:0 -2px 10px rgba(23,43,67,0.048);padding:9px 10px calc(9px + env(safe-area-inset-bottom,0px))}.rm.dk footer{background:#203247}.rm footer .r{gap:6px}.rm footer .r:not(.mid) button.i{width:38px;height:42px;min-height:42px;border-radius:14px;background:rgba(255,255,255,.85)}.rm.dk footer .r:not(.mid) button.i{background:rgba(52,68,91,.1)}.rm footer .r:not(.mid) button.i.a{width:44px;height:44px;min-height:44px;border-radius:50%;background:#2f5b93;color:#fff}.rm footer button.i.a .ic{fill:currentColor}
.tin{flex:1;min-width:0;display:flex;align-items:flex-end;background:#e8eff7;border:2px solid #fff;border-radius:23px}.dk .tin{background:#203247;border-color:#34445b}.tin textarea{background:none;padding:9px 4px 9px 13px;min-height:42px;height:42px;caret-color:#2f5b93}.tin textarea:focus-visible{outline:none}.tin:focus-within{border-color:#b4c9e4}.p.rm footer .r:not(.mid) .tin button.i{width:36px;background:none}
#emo{grid-template-columns:repeat(8,1fr);gap:2px;padding-top:8px;max-height:214px;overflow:auto;display:grid}#emo button{padding:0;min-height:44px;background:none;font-size:25px}
.obr{display:flex;align-items:center;gap:10px;padding:4px 6px 4px 16px;border-radius:16px;background:var(--soft);font-size:var(--b2,15px);min-height:44px}.obr>.g{flex:1;min-width:0}.obr button{flex:none;white-space:nowrap;min-height:36px;padding:4px 14px;border-radius:18px;background:#2f5b93;color:#fff;font-size:var(--b2,15px);font-weight:700}
.lgo{flex:none;display:flex;align-items:center;gap:7px;padding:0;min-height:44px;background:none;color:var(--ink)}.lgo img{display:block;width:auto;height:64px;margin:-4px 0 -6px}.lgo .lgd,.dk .lgo .lgl{display:none}.dk .lgo .lgd{display:block}header:has(.lgo){padding-bottom:4px}header:has(.lgo) #busy{flex:1;min-width:0;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}header .lgo~#busy:empty{display:block}
.t4{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:9px;margin-top:2px}.t4 button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;min-height:78px;padding:8px 2px;border-radius:18px;background:var(--card);box-shadow:var(--sh);font-size:var(--s1,13px);font-weight:700;letter-spacing:-.6px}.t4 .ic{width:30px;height:30px;color:#2f5b93}
.st1{display:flex;align-items:center;justify-content:space-between;padding:0 4px;margin:-2px 0 -6px}.st1 h2{font-size:var(--t3,19px);font-weight:800;letter-spacing:-.8px}.st1 .t{display:flex;align-items:center;gap:2px;min-height:40px;font-size:var(--b2,15px);font-weight:600;color:var(--ink);background:none;padding:4px}.st1 .ic{width:18px;height:18px}
.ra .rw{width:100%}.cs.ra .rw{padding:9px 0}.ra .rw .g{min-width:0}.ra .rp{width:52px;height:52px}.ra .rt{flex:none;display:flex;flex-direction:column;align-items:flex-end;gap:5px}.ra .rt small{font-size:var(--s1,13px)}.ra .rt .b{font-style:normal;min-width:26px;height:26px;line-height:26px;border-radius:13px;padding:0 7px;text-align:center;background:#c34848;color:#fff;font-size:var(--s1,13px);font-weight:800}
/* 1.16.0 라운지 새 시안 (2026-12-26) */
.p.lgb{--H:calc(258px + env(safe-area-inset-top,0px))}.p.lgb::before,.p.lgb.dk::after{content:'';position:absolute;left:0;right:0;top:0;height:var(--H);transform:translateY(var(--ly,0));pointer-events:none;z-index:0;-webkit-mask-image:linear-gradient(#000 74%,transparent);mask-image:linear-gradient(#000 74%,transparent)}.p.lgb::before{background:var(--lbg) 50% 66%/cover no-repeat}.p.lgb.dk::after{background:rgba(17,29,45,.68)}.p.lgb>header,.p.lgb>main,.p.lgb>nav{position:relative;z-index:1}.lgb header h1{display:flex;align-items:center;gap:10px;color:#172b43}.lgb header .hd small{color:#172b43;opacity:1;font-weight:600;text-shadow:0 0 6px rgba(255,255,255,.95),0 0 2px #fff}.lgb header h1{text-shadow:0 0 10px rgba(255,255,255,.9)}.lgb.dk header h1{color:#eef2f7;text-shadow:none}.lgb.dk header .hd small{color:#eef2f7;text-shadow:none}.pln{width:25px;height:25px;color:#2f5b93;flex:none}.dk .pln{color:#8fb6e4}.lgb header .sq{position:relative;background:rgba(255,255,255,.94)}.lgb.dk header .sq{background:rgba(32,50,71,.92)}.ndt{position:absolute;right:9px;top:9px;width:10px;height:10px;border-radius:50%;background:#c34848;border:2px solid #fff;box-sizing:content-box}
.hero1{height:92px}.lgb .w{gap:12px}.lgb .t4{gap:10px}.lgb .t4 button{min-height:84px;border-radius:20px;font-size:var(--s1,13px);white-space:nowrap}.lgb .st1{margin:2px 0 -4px}.lgb .cs.ra,.lgb .ex1,.lgb .bd.b1{border-radius:20px}.lgb .ra .rr .rw{align-items:center;padding:10px 0}.lgb .ra .rt{align-self:stretch;justify-content:center}.lgb .ra .rt small{color:var(--mute)}.lgb .ra .rt .b{min-width:22px;height:22px;line-height:22px;border-radius:11px;padding:0 6px;font-size:var(--s1,13px)}.exb{gap:6px;min-height:36px}.lgb .ex1{position:relative;overflow:hidden}.lgb .ex1>*{position:relative;z-index:1}.lgb .ex1::after{content:'';position:absolute;right:-6%;bottom:-46px;width:64%;height:84px;border-radius:50%;background:var(--soft);opacity:.75;z-index:0}.lgb .ex1 .ext{font-size:var(--t3,19px);font-weight:800;line-height:1.32;letter-spacing:-.5px}.lgb .ex1 .pl1:not(.a):not(.t){width:54px;height:54px;min-height:54px}.lgb .exn{margin:0;font-weight:700;color:var(--ac)}
.tdi{display:block;width:37px;height:25px;overflow:hidden;margin:-3px 0 2px}.tdi img{display:block;width:49px;max-width:none;margin-left:-6px}.tdi .lgd,.dk .tdi .lgl{display:none}.dk .tdi .lgd{display:block}nav button[data-act=today]{color:#2f5b93;font-weight:800}.dk nav button[data-act=today]{color:var(--ac)}
@media(max-width:389px){.lgb header .hd small{font-size:var(--s1,13px)!important;letter-spacing:-.8px}}
@media(max-width:359px){.lgb .t4{gap:6px}.lgb .t4 button{font-size:var(--s1,13px);letter-spacing:-.9px}.lgb header .hd small{font-size:var(--s1,13px)!important;letter-spacing:-.9px}.lgb .bd.b1 b{font-size:var(--t4,17px);letter-spacing:-.9px}.lgb .bd.b1{padding:9px 12px;gap:10px}}
.cs>.rr[data-lp=rmenu],.rr.arw{position:relative;overflow:hidden}.swa{position:absolute;right:0;top:0;bottom:0;display:flex;z-index:0;clip-path:inset(0)}.swa button{width:72px;height:100%;border-radius:0;padding:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;color:#fff;font-size:var(--s1,13px);font-weight:700}.swa .w1{background:#bd4e35}.swa .w2{background:#c34848}.swa .w3{background:#172b43}.far .w3{background:#2f5b93}.rr:has(.swa)>:not(.swa){position:relative;z-index:1;background:var(--card)}.arw{background:var(--card);border-radius:18px;box-shadow:var(--sh);margin-bottom:6px;padding:0 10px 0 12px}.arw .rw{padding:10px 0;min-height:60px}.ari{flex:none;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:var(--soft);color:var(--ac)}.ari.big{width:72px;height:72px;margin:0 auto}.ari.big .ic{width:34px;height:34px}.dlg:has(.ari.big) h2{text-align:center}.md1 .c{text-align:center}.md1 .c>.av{margin:0 auto}.md1 .rp{margin:0 auto;width:72px;height:72px;border-radius:50%;object-fit:cover}.md1 form>button[data-l]{min-height:52px;font-size:var(--b1,16px)}.md1 .red,.dlg .red{color:var(--red)}
.w:has(>.pkb){min-height:100%;display:flex;flex-direction:column}.pkt{position:sticky;top:0;z-index:3;margin:0 -14px;padding:0 14px 6px;-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);display:flex;flex-direction:column;gap:8px}.pks{display:flex;gap:10px;overflow-x:auto;padding:4px 2px}.pks[hidden]{display:none}.pks button{flex:none;position:relative;width:60px;padding:0;background:none;display:flex;flex-direction:column;align-items:center;gap:2px;min-height:64px}.pks .av{width:46px;height:46px}.pks i{position:absolute;right:2px;top:-2px;width:20px;height:20px;border-radius:50%;background:#172b43;color:#fff;display:grid;place-items:center}.wi{display:flex;align-items:center;gap:14px}.wi .g{flex:1;min-width:0}.wi>.ic,.wi>.kkb{flex:none;width:34px;height:34px;margin:0}.wi>.ic{color:var(--ac)}.toL .rw>.rp,.toL .rw>.av{width:48px;height:48px;font-size:19px}.toL .rmk{margin:0 6px 0 0}.toL .rw>.ic{width:20px;height:20px;padding:0;background:none;color:var(--mute)}.bd.b2{min-height:58px;padding:9px 18px;background:var(--card)}.bd.b2>.ic:first-child{flex:none;width:32px;height:32px;margin:0 10px;color:var(--ac)}.toW{display:flex;flex-direction:row;align-items:center;gap:14px}.toW .g{flex:1;min-width:0}.toW b{display:block;font-size:var(--t4,17px);line-height:1.35;word-break:keep-all;overflow-wrap:anywhere}.toW small{display:block}.toA{display:flex;flex:none}.toA .av{width:44px;height:44px}.toA .av+.av{margin-left:-14px;box-shadow:0 0 0 2px var(--card)}.pks i .ic{width:12px;height:12px}.pks small{max-width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--s1,13px)}.w>.chs:not(.wr),.pkt>.chs{margin-left:-14px;margin-right:-14px;padding-left:16px;padding-right:16px;scroll-padding:0 16px}.pkc{overflow-x:auto;flex-wrap:nowrap}.pkc button{flex:none;white-space:nowrap}.pkb{position:sticky;bottom:0;margin-top:auto;padding:10px 0 calc(6px + env(safe-area-inset-bottom,0px));z-index:2}.pkb .a{width:100%}.ex1 .p2,.ex1.xon .p1{display:none}.ex1.xon .p2{display:block}.exn{display:flex;align-items:center;min-height:36px;padding:2px 2px 2px 10px;margin:-4px -6px -4px 0}.exn .ic,button.tg1 .ic{width:16px;height:16px}button.tg1{display:inline-flex;align-items:center;gap:2px;min-height:36px}.ex1{gap:5px;padding:11px 16px;cursor:pointer}.ex1.xon .pl1{animation:exb 1s infinite alternate}@keyframes exb{to{transform:scale(1.12)}}@media (prefers-reduced-motion:reduce){.ex1.xon .pl1{animation:none;outline:3px solid var(--ac);outline-offset:3px}}.ex1 .exi{width:28px;height:28px;border-radius:50%;background:#2f5b93;color:#fff;display:grid;place-items:center}.ex1 .exi .ic{width:17px;height:17px}.ext{display:block;font-size:var(--t3,19px);line-height:1.4}.c .pl1:not(.a):not(.t){flex:none;width:48px;height:48px;min-height:48px;padding:0;border-radius:50%;background:var(--o);color:#2f5b93;display:grid;place-items:center}.pl1 svg{width:26px;height:26px}.tg1{align-self:flex-start;padding:3px 10px;border-radius:10px;background:var(--o);color:var(--ac);font-size:var(--s1,13px);font-weight:700}
.dlg.bt form .r>[data-no]{background:none;color:var(--mute)}.dlg.bt form>button[data-l]{min-height:54px;font-size:var(--b1,16px)}
.dlg.mm{display:block;padding:0;background:rgba(23,43,67,.42);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);overflow:auto}.mw{position:absolute;left:10px;display:flex;flex-direction:column;align-items:flex-start;gap:9px;max-width:calc(100% - 20px)}.mw.me{left:auto;right:12px;align-items:flex-end}
.mw .rer{display:flex;gap:0;padding:5px 7px;border-radius:28px;background:var(--card);box-shadow:0 8px 26px rgba(23,43,67,0.1);max-width:100%}.mw .rer button{flex:1 1 42px;min-width:0;width:42px;height:44px;min-height:44px;padding:0;border-radius:50%;background:none;font-size:25px}.mw .rer .rem{display:flex;align-items:center;justify-content:center}.mw .rer button[aria-pressed=true]{background:#e8eff7}.dk .mw .rer button[aria-pressed=true]{background:#2f5b93}
.mw .mb.ln{max-width:300px;padding:0;pointer-events:none}.mw .mb .bb{max-height:34vh;overflow:hidden}.ml{min-width:232px;border-radius:18px;background:var(--card);box-shadow:0 8px 26px rgba(23,43,67,0.1);overflow:hidden}.ml button{display:flex;align-items:center;gap:20px;width:100%;min-height:50px;padding:10px 18px;border-radius:0;background:none;text-align:left;font-size:var(--b1,16px);font-weight:500;color:var(--ink)}.ml button>.g{flex:1}.ml button:focus-visible{outline-offset:-3px}.ml button+button{border-top:1px solid var(--line)}.ml button.red{color:var(--red)}.ml .ic{width:21px;height:21px}.mi{padding:9px 14px;border-radius:14px;background:var(--card);font-size:var(--s1,13px);white-space:pre-line}.mx{position:absolute;width:1px;height:1px;min-height:0;padding:0;overflow:hidden;clip-path:inset(50%)}
@media (prefers-reduced-motion:no-preference){.mw{animation:mw .16s ease-out}@keyframes mw{from{opacity:0;transform:scale(.95)}}}
.p .ts{background:#172b43;color:#fff}.dk .t4 .ic,.dk .c .pl1:not(.a):not(.t),.dk .fc .tb,.dk .sq[aria-expanded=true]{color:var(--ac)}
/* 2026-12-25 청색 시안 */
.p:not(.dk){--bg:#e8eff7;--card:rgba(255,255,255,.93);--ink:#172b43;--mute:#5a6a7d;--line:#cfdcee;--ac:#2f5b93;--btn:#e8eff7;--soft:#e8eff7;--gr:linear-gradient(#2f5b93,#2f5b93);--gs:0 4px 12px rgba(47,91,147,.28);--sh:0 3px 12px rgba(47,91,147,.13);--bar:rgba(250,252,255,.96)}
.p:not(.dk):not(.rm){background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 390 180' preserveAspectRatio='none'%3E%3Cpath d='M0 96c70 38 140 44 214 4S330 34 390 40v140H0z' fill='%23cfe1ff' opacity='.55'/%3E%3Cpath d='M0 150c90 10 150-20 220-58S340 60 390 64v116H0z' fill='%23bdd6fd' opacity='.5'/%3E%3Cpath d='M0 96c70 38 140 44 214 4S330 34 390 40' fill='none' stroke='%23fff' opacity='.8'/%3E%3C/svg%3E") bottom/100% 190px no-repeat,linear-gradient(#e8eff7,#e8eff7)}
.p:not(.dk) .dlg .c,.p:not(.dk) .mw .rer,.p:not(.dk) .ml,.p:not(.dk) .mi{background:#fff}
.p:not(.dk):not(.rm):has(.me1){background:linear-gradient(rgba(232,239,247,0) 42%,#e8eff7 99%) top/100% calc(110px + env(safe-area-inset-top,0px)) no-repeat,url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 390 190' preserveAspectRatio='xMaxYMax slice'%3E%3Cdefs%3E%3ClinearGradient id='s1' x2='0' y2='1'%3E%3Cstop stop-color='%23cfe1ff'/%3E%3Cstop offset='.62' stop-color='%23e8f1ff'/%3E%3Cstop offset='1' stop-color='%23fdf1ec'/%3E%3C/linearGradient%3E%3ClinearGradient id='s2' x2='0' y2='1'%3E%3Cstop stop-color='%237fb0f3'/%3E%3Cstop offset='1' stop-color='%23d3e6ff'/%3E%3C/linearGradient%3E%3ClinearGradient id='s3' x2='1' y2='0'%3E%3Cstop stop-color='%23ffffff'/%3E%3Cstop offset='1' stop-color='%23bcd3f3'/%3E%3C/linearGradient%3E%3CclipPath id='s4'%3E%3Cpath d='M176 180C214 160 238 131 290 127c40-3 74 6 100 16v37z'/%3E%3C/clipPath%3E%3C/defs%3E%3Cg fill='%23fff' opacity='.8'%3E%3Cpath d='M58 116c2-10 16-13 22-5 7-8 22-4 22 6 8 0 11 7 6 11H46c-6-5 4-13 12-12z'/%3E%3Cpath d='M262 62c2-6 11-7 14-2 6-3 12 1 12 5 6 0 7 5 3 7h-37c-4-4 2-10 8-10z' opacity='.8'/%3E%3C/g%3E%3Cpath d='M0 180v-26h12v-9h11v14h9v-28h11v21h9v-13h11v18h10v-23h9v16h12v10h11v-7h12v14h14v6h20v7z' fill='%23b9c9ee' opacity='.55'/%3E%3Cpath d='M176 180C214 160 238 131 290 127c40-3 74 6 100 16v37z' fill='url(%23s2)'/%3E%3Cg clip-path='url(%23s4)' stroke='%23f4f9ff' fill='none'%3E%3Cpath d='M186 90v100M201 90v100M216 90v100M231 90v100M246 90v100M261 90v100M276 90v100M291 90v100M306 90v100M321 90v100M336 90v100M351 90v100M366 90v100M381 90v100' stroke-width='1.600' opacity='.85'/%3E%3Cpath d='M170 170h220M200 158h190M230 146h160' stroke-width='1' opacity='.7'/%3E%3Cpath d='M176 180l60-34h154v10H246z' fill='%23fff' stroke='none' opacity='.16'/%3E%3C/g%3E%3Cpath d='M158 180C206 158 232 122 290 117c42-3 76 7 100 17v12c-26-11-60-19-98-16-50 4-72 32-112 50z' fill='url(%23s3)' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M190 166c30-18 52-38 100-42 40-3 74 6 100 16' fill='none' stroke='%238fb4ea' stroke-width='1' opacity='.7'/%3E%3Cpath d='M330 180l3-92h16l3 92z' fill='url(%23s3)' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M335 100h12M334.500 118h13M334 136h14' stroke='%23b7cdef'/%3E%3Cpath d='M322 70h38l-6 15h-26z' fill='%235f95e2'/%3E%3Cpath d='M328 71l3 13M336 71l1 13M346 71l-1 13M354 71l-3 13' stroke='%23dcebff' stroke-width='1.500'/%3E%3Cpath d='M318 65h46l-3 6h-40zM327 84h28l-3 6h-22z' fill='%23fff' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M328 65c0-6 5-9 13-9s13 3 13 9z' fill='%23e4efff' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M341 56V38M336 48h10' stroke='%237ea6dd' stroke-width='1.800'/%3E%3Cg transform='translate(214 98) rotate(-13) scale(1.05)'%3E%3Cpath d='M-40 2c0-5 6-8 15-8h50c12 0 20 4 24 9-5 4-12 6-22 6h-52c-9 0-15-2-15-7z' fill='%23fff' stroke='%238fb0de' stroke-width='1'/%3E%3Cpath d='M-39 1l-9-19h9L-24-6z' fill='%233f7fdc'/%3E%3Cpath d='M4 4l-22 22h9L22 5z' fill='%238fb4ea'/%3E%3Cpath d='M10-6L-2-18h7L22-6z' fill='%23b9d1f3'/%3E%3Cpath d='M-18-1h46' stroke='%236d9ce0' stroke-width='2' stroke-dasharray='2 3'/%3E%3Cpath d='M38-3l7 3h-9z' fill='%233f6fb8'/%3E%3Cpath d='M-37 5h78c-4 2-9 3-16 3h-48c-7 0-12-1-14-3z' fill='%23cfe0f7'/%3E%3C/g%3E%3Cpath d='M0 178h390v12H0z' fill='%23c9dcf8'/%3E%3Cpath d='M0 178h390' stroke='%23a9c6f0'/%3E%3C/svg%3E") right 0 top -4px/auto calc(112px + env(safe-area-inset-top,0px)) no-repeat,linear-gradient(#e8eff7,#e8eff7)}
header h1{color:var(--ink);letter-spacing:-1.400px}.sq,header .i,header .i[data-act=back]{border:1px solid rgba(255,255,255,.8)}.dk .sq,.dk header .i,.dk header .i[data-act=back]{border-color:transparent}
nav{border-radius:20px 20px 0 0;border-top:0;box-shadow:0 -3px 14px rgba(47,91,147,.1)}nav button[aria-selected=true]{color:#2f5b93}.dk nav{box-shadow:none;border-top:1px solid var(--line)}
.tb3{border:0;margin:0;padding:2px 0 8px}.tb3 [aria-pressed=true]::after{content:none}.tb3 button,.chs button,.p .chs.f3 button{background:var(--card);box-shadow:var(--sh)}.chs.f3{border:0;padding-bottom:6px;margin:0}.p .tb3 [aria-pressed=true],.p .chs button[aria-pressed=true],.p .chs.f3 button[aria-pressed=true]{background:var(--gr);color:#fff;box-shadow:var(--gs)}.dk .tb3 button[aria-pressed=true],.dk .chs button[aria-pressed=true]{background:linear-gradient(#2f5b93,#2f5b93)!important;color:#eef2f7}
.tb4 button:nth-child(2):not([aria-pressed=true]) .n1{background:#f9ede8;color:#b5472f}.dk .tb4 button:nth-child(2):not([aria-pressed=true]) .n1{background:#34445b;color:#e9a08d}
.bd{background:linear-gradient(#e8eff7,#e8eff7);border:1px solid #fff;box-shadow:var(--sh);color:var(--ink)}.dk .bd{background:#34445b}
.cs:not(.ra){background:none;box-shadow:none;padding:0;gap:6px}.cs:not(.ra)>.rr,.cs:not(.ra)>.rr+.rr{border:0;border-radius:18px;background:var(--card);box-shadow:var(--sh);padding:0 10px 0 12px}.cs:not(.ra) .rw{padding:11px 0}
.fl2{background:none;box-shadow:none;display:flex;flex-direction:column;gap:6px;overflow:visible}.fl2>.rr{border-radius:18px;background:var(--card);box-shadow:var(--sh)}.fl2>.rr+.rr::before{content:none}
.fl2 .kt{margin:4px;box-shadow:0 0 0 6px var(--btn)}.fl2 .kt.pdf{box-shadow:0 0 0 6px #fbe1e4}.fl2 .kt.ppt,.fl2 .kt.pptx{box-shadow:0 0 0 6px #ffe6d3}.fl2 .kt.audio{box-shadow:0 0 0 6px #efecf9}.dk .fl2 .kt{box-shadow:0 0 0 6px #26334a}.fl2 .rr>.st[aria-pressed=true]{color:#f5a300}.fl2 .rr>.st[aria-pressed=true] .ic{fill:currentColor}
.fc .tb{border-color:#fff;box-shadow:0 2px 8px rgba(47,91,147,.18)}.dk .fc .tb{border-color:transparent;box-shadow:none;background:var(--btn)}
.bd.b1{min-height:64px;padding:9px 16px}.bd.b1 .kk{width:44px;height:44px}.bd.b1 b{font-size:var(--t4,17px)}.mk{align-self:center;margin:18px 0 6px;min-width:210px;border-radius:26px!important;position:sticky;bottom:10px}
.t4 .ic{color:#2f5b93}.ex1 .exi,.c .pl1:not(.a):not(.t){background:var(--gr);color:#fff}.dk .c .pl1:not(.a):not(.t){color:#eef2f7}.tg1{background:var(--soft)}
.rl{background:#f9ede8;color:#b5472f}.dk .rl{background:#34445b;color:#e9a08d}
.p.dk{--bg:#203247;--card:#203247;--line:#34445b;--btn:#34445b;--soft:#34445b;--bar:#203247;--o:#34445b}.p.rm.dk{--bg:#203247;background:#203247}.rm.dk footer{background:#203247}.p.rm.dk .ln:not(.me) .bb{background:#34445b}.rm.dk .res button,.rm.dk .mt button.rep{background:#34445b}
/* 대화방 */
.p.rm:not(.dk){background:linear-gradient(rgba(232,239,247,0) 55%,rgba(232,239,247,.35)),url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 390 190' preserveAspectRatio='xMaxYMax slice'%3E%3Cdefs%3E%3ClinearGradient id='s1' x2='0' y2='1'%3E%3Cstop stop-color='%23cfe1ff'/%3E%3Cstop offset='.62' stop-color='%23e8f1ff'/%3E%3Cstop offset='1' stop-color='%23fdf1ec'/%3E%3C/linearGradient%3E%3ClinearGradient id='s2' x2='0' y2='1'%3E%3Cstop stop-color='%237fb0f3'/%3E%3Cstop offset='1' stop-color='%23d3e6ff'/%3E%3C/linearGradient%3E%3ClinearGradient id='s3' x2='1' y2='0'%3E%3Cstop stop-color='%23ffffff'/%3E%3Cstop offset='1' stop-color='%23bcd3f3'/%3E%3C/linearGradient%3E%3CclipPath id='s4'%3E%3Cpath d='M176 180C214 160 238 131 290 127c40-3 74 6 100 16v37z'/%3E%3C/clipPath%3E%3C/defs%3E%3Cg fill='%23fff' opacity='.8'%3E%3Cpath d='M58 116c2-10 16-13 22-5 7-8 22-4 22 6 8 0 11 7 6 11H46c-6-5 4-13 12-12z'/%3E%3Cpath d='M262 62c2-6 11-7 14-2 6-3 12 1 12 5 6 0 7 5 3 7h-37c-4-4 2-10 8-10z' opacity='.8'/%3E%3C/g%3E%3Cpath d='M0 180v-26h12v-9h11v14h9v-28h11v21h9v-13h11v18h10v-23h9v16h12v10h11v-7h12v14h14v6h20v7z' fill='%23b9c9ee' opacity='.55'/%3E%3Cpath d='M176 180C214 160 238 131 290 127c40-3 74 6 100 16v37z' fill='url(%23s2)'/%3E%3Cg clip-path='url(%23s4)' stroke='%23f4f9ff' fill='none'%3E%3Cpath d='M186 90v100M201 90v100M216 90v100M231 90v100M246 90v100M261 90v100M276 90v100M291 90v100M306 90v100M321 90v100M336 90v100M351 90v100M366 90v100M381 90v100' stroke-width='1.600' opacity='.85'/%3E%3Cpath d='M170 170h220M200 158h190M230 146h160' stroke-width='1' opacity='.7'/%3E%3Cpath d='M176 180l60-34h154v10H246z' fill='%23fff' stroke='none' opacity='.16'/%3E%3C/g%3E%3Cpath d='M158 180C206 158 232 122 290 117c42-3 76 7 100 17v12c-26-11-60-19-98-16-50 4-72 32-112 50z' fill='url(%23s3)' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M190 166c30-18 52-38 100-42 40-3 74 6 100 16' fill='none' stroke='%238fb4ea' stroke-width='1' opacity='.7'/%3E%3Cpath d='M330 180l3-92h16l3 92z' fill='url(%23s3)' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M335 100h12M334.500 118h13M334 136h14' stroke='%23b7cdef'/%3E%3Cpath d='M322 70h38l-6 15h-26z' fill='%235f95e2'/%3E%3Cpath d='M328 71l3 13M336 71l1 13M346 71l-1 13M354 71l-3 13' stroke='%23dcebff' stroke-width='1.500'/%3E%3Cpath d='M318 65h46l-3 6h-40zM327 84h28l-3 6h-22z' fill='%23fff' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M328 65c0-6 5-9 13-9s13 3 13 9z' fill='%23e4efff' stroke='%23a9c4ec' stroke-width='.8'/%3E%3Cpath d='M341 56V38M336 48h10' stroke='%237ea6dd' stroke-width='1.800'/%3E%3Cg transform='translate(214 98) rotate(-13) scale(1.05)'%3E%3Cpath d='M-40 2c0-5 6-8 15-8h50c12 0 20 4 24 9-5 4-12 6-22 6h-52c-9 0-15-2-15-7z' fill='%23fff' stroke='%238fb0de' stroke-width='1'/%3E%3Cpath d='M-39 1l-9-19h9L-24-6z' fill='%233f7fdc'/%3E%3Cpath d='M4 4l-22 22h9L22 5z' fill='%238fb4ea'/%3E%3Cpath d='M10-6L-2-18h7L22-6z' fill='%23b9d1f3'/%3E%3Cpath d='M-18-1h46' stroke='%236d9ce0' stroke-width='2' stroke-dasharray='2 3'/%3E%3Cpath d='M38-3l7 3h-9z' fill='%233f6fb8'/%3E%3Cpath d='M-37 5h78c-4 2-9 3-16 3h-48c-7 0-12-1-14-3z' fill='%23cfe0f7'/%3E%3C/g%3E%3Cpath d='M0 178h390v12H0z' fill='%23c9dcf8'/%3E%3Cpath d='M0 178h390' stroke='%23a9c6f0'/%3E%3C/svg%3E") right 0 bottom 58px/100% auto no-repeat,linear-gradient(180deg,#e8eff7 0,#e8eff7 45%,#e8eff7 100%)}
#pin{border-radius:14px;background:#f9ede8}.dd span{background:rgba(255,255,255,.88)}.dd::before,.dd::after{background:#dbe5f2}.dk .dd span{background:rgba(52,68,91,.12)}.dk .dd::before,.dk .dd::after{background:rgba(52,68,91,.16)}
.rep,.rm .mt button.rep{min-width:0;min-height:32px;width:32px;height:32px;padding:0;border-radius:50%;background:#fff;color:#5a6a7d;display:grid;place-items:center;box-shadow:0 1px 4px rgba(23,43,67,0.084);flex:none}.rep .ic{width:16px;height:16px}.rm.dk .mt button.rep{background:#34445b;color:#eef2f7}.me .rep{order:-1}.me .res{order:-1}.me .mt .mo{order:-2}
.ln:not(.me):has(.res){max-width:100%}.ml{overflow-y:auto}.ml button{min-height:45px;padding:8px 18px}.ml .sep{border-top:6px solid var(--bg)}.p #log .ln.ms{position:relative;align-self:stretch;width:auto;max-width:none;margin-left:40px;cursor:pointer}.ln.ms .bl{pointer-events:none}.p #log .ln .mk1{position:absolute;left:-38px;top:50%;transform:translateY(-50%);width:30px;height:30px;min-height:30px;padding:3px;border-radius:50%;background:var(--card);color:transparent;border:2px solid var(--line)}.p #log .ln .mk1[aria-pressed=true]{background:var(--ac);border-color:var(--ac);color:var(--acT,#fff)}.dot{display:inline-block;width:9px;height:9px;margin-right:8px;border-radius:50%;background:var(--red)}#dc .r{align-items:center;gap:6px;padding:0 4px 8px;font-size:var(--b2,15px)}#dc button{min-height:44px;font-size:var(--b2,15px);white-space:nowrap}[data-act=dic][aria-pressed=true]{background:var(--ac)!important;color:var(--acT,#fff)}.msb{display:flex;align-items:center;gap:2px}.msb b{flex:1;font-size:var(--b2,15px);white-space:nowrap}.msb button{display:grid;justify-items:center;gap:2px;min-width:54px;min-height:52px;padding:5px 4px;background:none;font-size:var(--s1,13px);color:var(--ink);box-shadow:none}.msb .red{color:var(--red)}.dlg .wo b,.dlg .wo small{display:block}.p .bmk button{background:none!important;box-shadow:none}.bmk{padding:2px 6px 2px 12px}.bmk .t{display:flex;align-items:center;gap:8px;min-width:0;min-height:44px;padding:0;text-align:left;color:var(--ink)}.bmk .t span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.rds{position:relative}
.qt{display:block;width:100%;max-width:260px;text-align:left;min-height:0;padding:5px 10px;margin:2px 0 6px;border-radius:9px;border-left:3px solid var(--ac);background:rgba(47,91,147,.09);font-weight:400;color:inherit}.qt b,.qt small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.qt b{font-size:var(--s1,13px);color:var(--ac)}.qt small{font-size:var(--s1,13px)}.dk .qt{background:rgba(52,68,91,.12)}
.qb{display:flex;align-items:center;gap:10px;padding:2px 2px 8px 8px;color:var(--ac)}.qb .g{min-width:0;color:var(--ink)}.qb b,.qb small{display:block}.qb b{font-size:var(--b2,15px);color:var(--ac)}.rm footer .qb button.i{width:40px;height:40px;min-height:40px;background:none;color:var(--mute)}
.bb.hl{outline:3px solid var(--ac);outline-offset:2px}.trx{margin-top:6px;padding-top:6px;border-top:1px solid rgba(138,151,166,.3);font-size:var(--b2,15px);line-height:1.5}
.rm footer{border-radius:24px 24px 0 0}.rm footer .r:not(.mid)>button.i:not(.a){width:44px;height:44px;min-height:44px;border-radius:50%;background:#fff;box-shadow:0 2px 8px rgba(47,91,147,.14)}.rm.dk footer .r:not(.mid)>button.i:not(.a){background:rgba(52,68,91,.1);box-shadow:none}.rm footer .r:not(.mid) button.i.a{background:var(--gr)}
.p:not(.dk) .tin{background:#f6f7f9}#att:not([hidden]){display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:clamp(3px,1.6vw,8px);padding:10px 0 2px}.trw{padding:2px 6px 8px;font-size:var(--s1,13px);color:var(--mute)}#att span{white-space:nowrap;letter-spacing:-.4px}#att button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-width:0;min-height:66px;padding:8px 0;border-radius:16px;background:var(--card);box-shadow:var(--sh);font-size:clamp(12px,3.6vw,14px)}#att .ic{color:var(--ac);width:26px;height:26px}
.p .mw .rer button[aria-pressed=true]{background:linear-gradient(#2f5b93,#2f5b93)}.mw .rer button[hidden]{display:none}.mw .rer{flex-wrap:wrap}.ml button{gap:16px}.ml button .ic{width:23px;height:23px}
.c .hb:not(.a),.hb{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:48px;padding:0 0 0 4px;border:0;background:none!important;color:var(--ink);box-shadow:none}.hb b{font-size:var(--b2,15px)}.hs{position:relative;display:grid;grid-template-columns:1fr 1fr;width:168px;height:44px;padding:4px;border-radius:22px;background:var(--soft);box-shadow:inset 0 0 0 1px var(--line)}.hs::before{content:'';position:absolute;top:4px;left:4px;width:80px;height:36px;border-radius:18px;background:var(--ac);transition:transform .18s}.hb[aria-checked=true] .hs::before{transform:translateX(80px)}.hs span{position:relative;display:grid;place-items:center;font-size:var(--s1,13px);font-weight:700;transition:color .18s}form .e{color:var(--red)}.hb[aria-checked=false] .hs span:first-child,.hb[aria-checked=true] .hs span:last-child{color:#fff}@media (prefers-reduced-motion:reduce){.hs::before{transition:none}}
.po{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.po .x{flex:1 1 auto;min-height:44px;padding:0;font-size:var(--b2,15px);white-space:nowrap}.c .po .hb:not(.a),.po .hb{width:auto;min-height:44px;padding:0;gap:0}.po .hb b{display:none}.hs{width:104px;height:32px;padding:3px;border-radius:16px}.hs::before{top:3px;left:3px;width:49px;height:26px;border-radius:13px}.hb[aria-checked=true] .hs::before{transform:translateX(49px)}.hs span{font-size:var(--s1,13px)}.c .po .ht:not(.a){flex:none;width:auto;min-height:44px;padding:0 8px;font-size:var(--b2,15px)}
.ps{display:flex;align-items:center;gap:6px;font-size:var(--b2,15px);font-weight:700;line-height:1.4}.ps:empty{display:none}.ps .ic{flex:none;width:20px;height:20px}.ps.no{color:var(--red)}.ps.ok{color:var(--ok)}.hf:not([hidden]){display:flex;flex-direction:column;gap:6px}.p:has(>.dlg) .rcn{filter:blur(12px);opacity:.5}.rcn{font-size:24px;line-height:1.7;max-width:17ch;margin:0 auto;text-align:center;user-select:text;-webkit-user-select:text}
@media print{.p{display:none}}
.c1{display:flex;align-items:center;gap:5px;min-width:0}.c1 b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.c1 .cn{flex:none;color:var(--mute);font-weight:600;font-size:var(--s1,13px)}.lk2{font-style:normal;font-size:13px;flex:none}.g .c1 .tm1{margin-left:auto;padding-left:6px;flex:none;width:auto;flex-wrap:nowrap;display:flex!important;align-items:center;gap:4px;color:var(--mute);font-size:var(--s1,13px);letter-spacing:-.3px;white-space:nowrap}.p .tm1 .ic{width:15px;height:15px;padding:0;background:none;color:var(--ac)}.tk1{display:inline-flex;color:var(--mute)}.tk1.on{color:#2f5b93}.dk .tk1.on{color:#8fb6e4}.tk1 svg{width:17px;height:12px}
.pv{display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--mute);font-size:var(--b2,15px);line-height:1.36;letter-spacing:-.4px;overflow-wrap:anywhere}.g .pv .dfr{display:inline;color:var(--red);font-size:inherit}.cs .rr>.b.um{min-width:14px;width:14px;height:14px;padding:0;border-radius:50%;margin:0 7px}
.rr.le .rw{gap:10px}.ck1{flex:none;width:28px;height:28px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;color:transparent}.ck1 .ic{width:18px!important;height:18px!important;padding:0;background:none;color:inherit!important}[aria-pressed=true]>.ck1{background:var(--ac);border-color:var(--ac);color:var(--acT)}.leb{position:sticky;bottom:0;margin-top:10px;background:var(--card);border-radius:18px;box-shadow:0 2px 14px rgba(23,43,67,0.1);padding:6px;z-index:2}
.leb .msb button{flex:1}.msb button{min-width:0;flex:1}.msb b{flex:0 1 auto;padding-right:4px;font-size:var(--b2,15px)}.qb .g{flex:1}
.tx a.lk{color:#2f5b93;text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere}.dk .tx a.lk{color:#8fb6e4}.dk .me .tx a.lk{color:inherit}.ofi{display:block;max-width:100%;max-height:min(38vh,300px);margin:0 auto 10px;border-radius:12px;object-fit:contain}.p.dgo main{outline:0;outline-offset:-8px}
.od{width:0;margin-left:-12px;position:relative;flex:none;align-self:stretch}.od i{position:absolute;right:-3px;bottom:2px;width:15px;height:15px;border-radius:50%;background:#267a64;border:2.5px solid var(--card)}.fc .od i{bottom:calc(50% - 25px)}.fc .on i{display:none}@media(hover:none){.ln:hover .mo:not(:focus-visible){opacity:0}}
.dnw{position:relative;height:0;z-index:4}.p footer button.kfb{flex:0 1 auto;min-width:0;max-width:100%;white-space:normal;word-break:keep-all;line-height:1.35}.fme{margin-bottom:8px}.fme[hidden]{display:none}#tyl{position:absolute;left:max(12px,calc(50% - 340px));bottom:4px;max-width:calc(100% - 84px);display:flex;align-items:center;min-height:22px;padding:1px 10px;border-radius:12px;background:var(--card);color:var(--ink);font-size:var(--s1,13px);line-height:1.5;white-space:nowrap;box-shadow:0 1px 5px rgba(23,43,67,0.1);pointer-events:none;box-sizing:border-box}#tyl[hidden]{display:none}#tyl b{min-width:1.6em;overflow:hidden;text-overflow:ellipsis;font-weight:700}#tyl span{flex:none}#tyl i{display:flex;gap:3px;flex:none;margin-right:7px}#tyl s{width:5px;height:5px;border-radius:50%;background:var(--ac)}.rm #log{padding-bottom:22px}@media (prefers-reduced-motion:no-preference){#tyl s{animation:tyl 1.2s infinite ease-in-out}#tyl s:nth-child(2){animation-delay:.15s}#tyl s:nth-child(3){animation-delay:.3s}@keyframes tyl{0%,60%,100%{transform:none;opacity:.45}30%{transform:translateY(-3px);opacity:1}}}.p:has(>.dlg) .dnw{z-index:auto}.p:has(>.dlg) .dnw button{visibility:hidden}.dnw button{position:absolute;right:14px;bottom:12px;width:46px;height:46px;min-height:46px;padding:0;border-radius:50%;display:grid;place-items:center;background:var(--card);color:var(--ac);box-shadow:0 3px 12px rgba(23,43,67,0.1)}.dnw button[hidden]{display:none}.dnw .ic{width:24px;height:24px;padding:0;background:none}.dnw .b{position:absolute;top:-7px;right:-4px;min-width:22px;height:22px;line-height:22px;border-radius:11px;padding:0 6px;background:#c34848;color:#fff;font-size:var(--s1,13px);font-weight:800;text-align:center}.dd.un span{background:#2f5b93;color:#fff}.dk .dd.un span{background:#2f5b93}
.gal{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}.gal button{position:relative;padding:0;border-radius:8px;overflow:hidden;aspect-ratio:1;background:var(--btn);min-height:0}.gal canvas{width:100%;height:100%;display:block}.gal .lk2{position:absolute;right:5px;bottom:4px}.gal .pl{position:absolute;left:50%;top:50%;width:36px;height:36px;margin:-18px;border-radius:50%;background:rgba(20,14,10,.62);border:2px solid #fff}.gal .pl::after{content:'';position:absolute;left:11px;top:8px;border:8px solid transparent;border-left:13px solid #fff;border-right:0}.lu{font-weight:500!important;font-size:var(--b2,15px)!important;overflow-wrap:anywhere;color:var(--ac)}a.rw{color:inherit;text-decoration:none}.al3 button{flex-direction:column;gap:3px!important;min-height:70px!important;font-size:var(--s1,13px)!important}.al3 small{color:var(--mute)}.al3 .ic{width:22px;height:22px;padding:0;background:none;color:var(--ac)}

/* 1.17.1 */
header:has(>.hd>small):not(:has(>[data-act=back])){flex-wrap:wrap;row-gap:2px}header:has(>.hd>small):not(:has(>[data-act=back]))>.hd{display:contents}header:has(>.hd>small):not(:has(>[data-act=back]))>.hd h1{flex:1;min-width:0}header:has(>.hd>small):not(:has(>[data-act=back]))>.hd small{order:9;flex:0 0 100%;margin-top:0;font-size:var(--s1,13px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sq{width:42px;min-height:42px;height:42px;border-radius:50%}.sq.nw{background:var(--gr);color:#fff;box-shadow:var(--gs)}.fdi{flex:none;width:34px;height:34px;color:#2f5b93}.fdi svg{width:100%;height:100%;display:block}
.cs:not(.ra){background:var(--card);border-radius:20px;box-shadow:var(--sh);padding:0;gap:0;overflow:hidden}.cs:not(.ra)>.rr,.cs:not(.ra)>.rr+.rr{border-radius:0;box-shadow:none;background:none;padding:0 14px 0 14px;position:relative}.cs:not(.ra)>.rr.le::before{left:122px!important}.cs:not(.ra) .rr.le:has(>.b)>.rw{margin-right:-34px}.cs:not(.ra) .rr.le:has(>.atb)>.rw{margin-right:-66px}.p .cs:not(.ra) .rr.le>.b{align-self:flex-end;margin-bottom:12px}.p .cs:not(.ra) .rr.le>.b.um{margin-bottom:16px}.cs:not(.ra) .rr.le:has(>.b)>.rw .g>:not(.c1){padding-right:36px}.cs:not(.ra) .rr.le:has(>.atb)>.rw .g>:not(.c1){padding-right:66px}.cs:not(.ra)>.rr:not([hidden])~.rr:not([hidden])::before{content:'';position:absolute;left:84px;right:0;top:0;height:1px;background:var(--line);z-index:2}.cs:not(.ra) .rw{padding:8px 0;min-height:72px;gap:14px}
.cs:not(.ra) .rp,.cs:not(.ra) .av{width:56px;height:56px;border-radius:50%;font-size:22px}.cs:not(.ra) .rw .g{gap:1px}.cs:not(.ra) .c1 b{font-size:var(--t4,17px)}.cs .wh{color:var(--ink);font-size:var(--b2,15px);line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pv.p1{-webkit-line-clamp:1}.cs:not(.ra) .od i{bottom:calc(50% - 28px)}.chs.wr{flex-wrap:wrap;overflow:visible}.p.ovr{visibility:hidden}.p.ovr>.dlg{visibility:visible}.cs:not(.ra) .od,.fc .od{margin-left:-14px}.cs:not(.ra) .od i,.fc .od i{right:-5px}
.p .cs:not(.ra) .rr>.b{min-width:24px;height:24px;line-height:24px;border-radius:12px;font-size:var(--s1,13px);padding:0 7px;background:#2f5b93;align-self:center;margin-left:8px}.p .cs .rr>.b.mu{background:#6f86a5}.p .cs .rr>.b.um{min-width:14px;width:14px;height:14px;padding:0}.mu1{flex:none;display:inline-flex;color:var(--mute)}.mu1 .ic{width:15px!important;height:15px!important}
.rp[class*=lt]{display:grid;place-items:center;color:#fff;font-weight:700;font-size:22px;border-radius:50%}.lt0{background:#c2410c}.lt1{background:#1d63cf}.lt2{background:#0f766e}.lt3{background:#7c3aed}.lt4{background:#b42357}.lt5{background:#3f6212}.lt6{background:#0369a1}.lt7{background:#8a5a00}.rm header .rp[class*=lt]{font-size:18px}
.inf .nm,.inf .nm~small{text-align:center}.rpb{display:grid;place-items:center}.rpb .rp,.rpb .av{width:84px;height:84px;border-radius:50%;font-size:34px!important}.dlg .rp{border-radius:50%}
.pcs{grid-template-columns:repeat(4,1fr)}.pcs button,.pcu{position:relative}.pcs .rp[class*=lt]{width:100%;height:auto;aspect-ratio:1;border-radius:13px}.pcs small{position:absolute;left:0;right:0;bottom:5px;text-align:center;font-size:var(--s2,11px);font-weight:700;color:#fff;text-shadow:0 0 3px #000,0 1px 2px #000}.pcu{display:block;padding:3px;border:3px solid transparent;border-radius:18px;cursor:pointer}.pcu.on{border-color:#2f5b93}.pcu:focus-within{outline:2px solid var(--ac)}.pcu input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}.pcu span{display:grid;place-items:center;aspect-ratio:1;border-radius:13px;background:#172b43;color:#fff}.pcu .ic{width:30px;height:30px}
.mk{position:static}.n.nx{display:flex;align-items:flex-start;gap:4px}.n.nx .i{flex:none;margin:-6px -4px 0 0}.c .tg{padding-left:0;padding-right:0}.c .pcu{background:var(--btn)}
.tb4{gap:6px;padding:8px 0 8px!important;align-items:center}.p .tb4 button{flex:none;min-height:36px;padding:4px 14px;font-size:var(--b2,15px);border-radius:18px}.p .tb4 .so1{margin-left:auto;background:none!important;box-shadow:none;color:var(--ac);padding:4px 4px}
@media(max-width:350px){.p.rm header{padding-left:6px;padding-right:6px;gap:4px}.rm header .av,.rm header .rp{width:36px;height:36px}.rm header .i,.rm header .i[data-act=back]{width:38px;height:38px;min-height:38px}.rm header .hd small{letter-spacing:-.6px}.rm header .sm1{display:none}.rm header:has(.sm1) h1::before{content:'🔒 ';font-size:.85em}.rr.le .cn,.rr.le .mu1{display:none!important}.n.fnb{flex-wrap:nowrap;gap:4px;padding-left:12px;padding-right:8px}.n.fnb .g{flex:1 1 0;min-width:0;word-break:keep-all}.n.fnb .i{width:38px;min-width:0;padding:0}.n.fnb button:not(.i){padding-left:9px;padding-right:9px;white-space:nowrap}}
.tb3:not(.tb4) button{flex:1 1 auto;white-space:nowrap}
@media(max-width:400px){.p .tb4{gap:6px}.p .tb4 button{padding-left:10px;padding-right:10px;gap:4px;flex:0 1 auto;min-width:0;white-space:nowrap}.p .tb4 .so1{padding-left:4px;padding-right:0;margin-left:auto}}
@media(max-width:350px){.p .tb4{gap:4px}.p .tb4 button{padding-left:8px;padding-right:8px;font-size:var(--s1,13px)}.p .tb4 .so1{padding-left:2px;padding-right:0}.p .tb4 .n1{padding:0 5px;min-width:18px}}
nav{margin:0 10px calc(8px + env(safe-area-inset-bottom,0px));padding:0 4px;border-radius:22px;box-shadow:0 4px 18px rgba(47,91,147,.2)}.dk nav{border:1px solid var(--line)}
.p .chs.vk.vt1{gap:6px}.p .chs.vk.vt1 button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:52px;min-height:62px;padding:6px 4px;border-radius:16px;font-size:var(--s1,13px);flex:1 0 auto}.vt1 .ic{width:23px;height:23px;color:var(--ac)}.vt1 [aria-pressed=true] .ic{color:#fff}
.vg1{display:inline-flex;margin-left:6px;border-radius:12px;background:var(--card);box-shadow:var(--sh);overflow:hidden}.vg1 button{width:40px;min-height:36px;height:36px;padding:0;border-radius:0;background:none;box-shadow:none;display:grid;place-items:center;color:var(--mute)}.vg1 [aria-pressed=true]{background:var(--gr);color:#fff}.vg1 .ic{width:19px;height:19px}
.fl2 .rr{position:relative}.sz1{position:absolute;right:14px;bottom:7px;font-size:var(--s1,13px);color:var(--mute);pointer-events:none}.fl2 .rr:has(.sz1)>.i{margin-bottom:14px}.fl2 .rw{position:relative}.vs1{position:absolute;left:24px;bottom:20px;padding:0 4px;border-radius:5px;background:rgba(0,0,0,.66);color:#fff;font-size:11px;font-style:normal;font-weight:700}
.vg2{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}.vgc button{position:relative;display:block;width:100%;padding:6px 6px 9px;border-radius:16px;background:var(--card);box-shadow:var(--sh);text-align:left;font-weight:400}.vgc .kt{width:100%;height:auto;aspect-ratio:1;border-radius:11px;display:grid;place-items:center;margin:0 0 6px}.vgc b,.vgc small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.vgc b{font-size:var(--b2,15px)}.vgc small{font-size:var(--s1,13px);color:var(--mute)}.vgc .vs1{left:12px;bottom:52px}header:has(>.hd>small):not(:has(>[data-act=back])):has(>#busy:not(:empty))>.hd small{display:none}header:has(>.hd>small):not(:has(>[data-act=back]))>#busy:not(:empty){order:9;flex:0 0 100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}.p.rm header>#busy{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}header:has(>[data-act=back])>#busy{max-width:46%;text-align:right;line-height:1.25}.vgc .ck{position:absolute;right:10px;top:10px}.dlg [data-l][aria-current=true]{box-shadow:inset 0 0 0 2px var(--ac);font-weight:800}
main:has(>.fab){padding-bottom:84px}@media(min-width:760px){.p header{padding-left:max(20px,calc(50% - 334px));padding-right:max(16px,calc(50% - 340px))}.p header:has(>[data-act=back]){padding-left:max(12px,calc(50% - 344px))}.p.rm header{padding-left:max(12px,calc(50% - 344px));padding-right:max(12px,calc(50% - 340px))}.p nav{max-width:680px;width:calc(100% - 20px);margin-left:auto;margin-right:auto}.rm #pin,.p #pin{max-width:680px;width:calc(100% - 22px);margin-left:auto;margin-right:auto}}.p.vr.rm header{padding-left:14px}.p.vr.rm header>[data-act=back]{display:none}.cs.ra .av{width:52px;height:52px;font-size:20px}.cs.ra .rp{border-radius:50%}.fl2 .rw .g{min-width:0}.fl2 .rw small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

#att:not([hidden]){grid-auto-flow:row;grid-template-columns:repeat(5,minmax(0,1fr));row-gap:8px}.p:not(.dk) .atl{background:#fff}.atl{display:flex;flex-direction:column;max-height:216px;overflow:auto;background:var(--card);border-radius:16px;box-shadow:var(--sh);margin-bottom:8px}.atl[hidden]{display:none}.atl button{display:flex;align-items:center;gap:10px;background:none;box-shadow:none;border-radius:0;min-height:48px;padding:6px 12px;text-align:left}.atl .av{width:34px;height:34px}.cax{display:flex;align-items:center;gap:8px;overflow-x:auto;scrollbar-width:none;padding:0 2px 8px}.cax[hidden]{display:none}.cax button{display:flex;align-items:center;gap:6px;min-height:40px;padding:4px 12px 4px 6px;border-radius:20px;background:var(--card);color:var(--mute);box-shadow:var(--sh);white-space:nowrap;font-size:var(--b2,15px);font-weight:700}.cax button[aria-pressed=true]{background:var(--soft);color:var(--ac)}.cax .av{width:28px;height:28px;font-size:13px}.cax .ic{width:16px;height:16px}.cax small{flex:none;color:var(--mute)}.cax b{display:inline-block;max-width:7em;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}.chw{flex-wrap:wrap}.mfw{background:var(--card);border-radius:18px;box-shadow:var(--sh);margin:0 0 10px;overflow:hidden}.mfw .rw>.b{flex:none}.rw.lvr{border-radius:16px;margin:0 0 8px;background:var(--btn)}.lvv{display:block;color:var(--ac);font-weight:700}.mfu{color:var(--warn);font-weight:700}.mfr{align-items:center}
.tx .at{color:#2f5b93;font-weight:700}.tx .at.me{background:rgba(47,91,147,.16);border-radius:5px;padding:0 3px}.dk .tx .at{color:#8fb6e4}.dk .rm .me .tx .at,.rm.dk .me .tx .at{color:#8fbbee}.p .cs .rr>.b.atb{background:#bd4e35;margin-right:-2px}
.pol{display:flex;flex-direction:column;gap:6px;width:min(250px,62vw);max-width:100%;padding:4px 0}.pol>b{display:flex;gap:7px;font-size:var(--t4,17px);line-height:1.35}.pol>b .ic{flex:none;width:20px;height:20px}.pol .po{position:relative;display:flex;align-items:center;gap:8px;min-height:44px;padding:8px 12px;border-radius:12px;background:rgba(255,255,255,.75);border:1.5px solid rgba(138,151,166,.35);box-shadow:none;color:#172b43;text-align:left;overflow:hidden;font-weight:600}.pol .po i{position:absolute;left:0;top:0;bottom:0;background:rgba(47,91,147,.2)}.pol .po span{position:relative;flex:1;min-width:0;overflow-wrap:anywhere}.pol .po em{position:relative;font-style:normal;font-weight:700}.pol .po[aria-pressed=true]{border-color:#2f5b93;border-width:2.5px}.pol .pw{margin:-2px 4px 2px;overflow-wrap:anywhere}.pol2[hidden]{display:none}.pol2 input{width:100%}
.cdx{display:flex;flex-direction:column;gap:4px;min-width:170px;padding:4px 0}.cdx b{font-size:var(--t4,17px);line-height:1.35;overflow-wrap:anywhere}.cdx .r{gap:6px;margin-top:4px;flex-wrap:wrap}.cdx .r button{min-height:40px;padding:6px 12px;font-size:var(--b2,15px);background:rgba(255,255,255,.75);color:#172b43;box-shadow:none;border:1px solid rgba(138,151,166,.3)}.cdx .lk{padding:8px 0;font-weight:700;color:#2f5b93}.dk .ln:not(.me) .cdx .lk{color:#8fb6e4}
.sc1 .bb{opacity:.75;border:1.5px solid rgba(138,151,166,.5)}.sc1 .mt small{display:inline-flex;align-items:center;gap:3px}.sc1 .ic{width:14px;height:14px}.bb.fq{outline:2px solid rgba(189,78,53,.45)}.bb.fq.on{outline:3px solid #bd4e35}.icb{display:flex;align-items:center;justify-content:center;gap:8px}.icb svg{width:20px;height:20px;flex:none}.fnb{align-items:center;gap:4px;flex-wrap:wrap}.fnb .g{flex:1 1 140px}.fnb .i{flex:none}.fnb .i:disabled{opacity:.35}.spd{justify-content:center;margin-top:10px}.sn{font-size:min(18px,4.4vw);white-space:nowrap}.bb.f:not(:has(.im))>button:not(.i):not(:last-child){padding-right:2px}@media(max-width:350px){.mw .rer button{flex-basis:38px;width:38px}.p.f1 .bl,.p.f2 .bl{flex-wrap:wrap}}@media(min-width:660px){.p.lgb:not(.dk)::before{background:linear-gradient(100deg,rgba(232,239,247,.94),rgba(232,239,247,.72) 18%,rgba(232,239,247,0) 42%),var(--lbg) 50% 66%/cover no-repeat}}
.p.rm.bg1:not(.dk){background:linear-gradient(#dff0ff,#c9e3fb)}.p.rm.bg2:not(.dk){background:linear-gradient(#e4f6ef,#cdebdf)}.p.rm.bg3:not(.dk){background:linear-gradient(#faf3e3,#f1e4c8)}.p.rm.bg4:not(.dk){background:#eef3fa}.p.rm.bg1.dk{background:#12233a}.p.rm.bg2.dk{background:#12291f}.p.rm.bg3.dk{background:#2a2317}.p.rm.bg4.dk{background:#141b26}
/* 조용한 방 · 보안과 하루 표시 */
.rmk{flex:none;display:inline-flex;align-items:center;gap:2px;height:20px;padding:0 7px;border-radius:10px;background:var(--soft);color:var(--ac);font-style:normal;font-size:var(--s2,11px);font-weight:700;letter-spacing:-.2px;white-space:nowrap}.p .rmk .ic{width:12px!important;height:12px!important;padding:0;background:none;color:inherit;stroke-width:2.4}.rmk.dy{background:var(--y);color:var(--warn)}.dk .rmk.dy{color:var(--yi)}
.arw.qtw{margin:6px 0 0}.qtw .ari{background:var(--btn);color:var(--mute)}.p .qtw .rw>.b{flex:none;min-width:24px;height:24px;line-height:24px;border-radius:12px;font-size:var(--s1,13px);padding:0 7px;text-align:center}.p .qtw .rw>.b.mu{background:#6f86a5;color:#fff}.p .qtw .rw>.b.atb{background:#bd4e35}@media(max-width:374px){.cs:not(.ra) .rr:not(.le):has(>.b)>.rw{margin-right:-34px}.cs:not(.ra) .rr:not(.le):has(>.atb)>.rw{margin-right:-66px}.p .cs:not(.ra) .rr:not(.le)>.b{align-self:flex-end;margin-bottom:12px}.p .cs:not(.ra) .rr:not(.le)>.b.um{margin-bottom:16px}.cs:not(.ra) .rr:not(.le):has(>.b)>.rw .g>:not(.c1){padding-right:36px}.cs:not(.ra) .rr:not(.le):has(>.atb)>.rw .g>:not(.c1){padding-right:66px}}.qts{margin-top:6px}
/* 글자 통일 (오너 12-28): 앱 화면과 같은 단계 */
button{font-size:var(--b2,15px)}button.a,.c button.a,.n button.a{font-size:var(--b1,16px);font-weight:800}
.p header h1{font-weight:800;letter-spacing:-.8px}.p header:has(>[data-act=back]) h1{font-size:var(--t3,19px);font-weight:800;letter-spacing:-.5px}.p.rm header:has(>[data-act=back]) h1{font-size:var(--t4,17px);font-weight:800;letter-spacing:-.4px}
.p .dlg h2,.p .c>h2{font-size:var(--t3,19px);font-weight:800;letter-spacing:-.5px}

/* ===== 새 디자인 (오너 12-30 디자인 시안): 바탕 #f6f7f9 · 대화 파랑 #2f5b93 · 글자 #172b43 · 얇은 선 · 모서리 12~14 · 그림자 거의 없음. 위의 옛 규칙은 색만 옮겨 두고 모양은 여기서 정함 ===== */
.p.p:not(.dk){--bg:#f6f7f9;--card:#fff;--ink:#172b43;--mute:#5a6a7d;--line:#dfe5ec;--ac:#2f5b93;--acT:#fff;--btn:#eceff3;--soft:#e8eff7;--gr:#2f5b93;--gs:none;--sh:none;--bar:#fff;--o:#e8eff7;--oi:#2f5b93;--u:#e8eff7;--ui:#2f5b93;--y:#fbf4e3;--yi:#8a5a12;--red:#c34848;--ok:#267a64;--warn:#8a5a12;--warnB:#fbf4e3}
.p.p.dk{--bg:#111d2d;--card:#203247;--ink:#eef2f7;--mute:#b6c2d0;--line:#34445b;--ac:#8fbbee;--acT:#111d2d;--btn:#34445b;--soft:#2b405a;--gr:#7eabda;--gs:none;--sh:none;--bar:#203247;--o:#2b405a;--oi:#8fbbee;--u:#2b405a;--ui:#8fbbee;--red:#f0938f;--ok:#7fcfb5;--warn:#f0d58a;--warnB:#45423f}
.p.p:not(.dk):not(.rm),.p.p:not(.dk):not(.rm):has(.me1){background:#f6f7f9}
.p.p.dk:not(.rm){background:#111d2d}
button.a,.c button.a,.n button.a{border-radius:12px}
.p .sq,.p header .i,.p header .i[data-act=back]{border:1px solid var(--line);border-radius:12px;background:var(--card);box-shadow:none}
.p .sq.nw{border:0;border-radius:50%;background:var(--gr);color:var(--acT)}
/* 목록 · 카드 */
.p .cs{border-radius:14px;box-shadow:none}
.p :is(.t4>button,.t4>*){border:1px solid var(--line);border-radius:14px;box-shadow:none}
.p :is(.tb3,.tb4,.chs) button{border-radius:10px}
.p :is(.tb3,.tb4,.chs) button[aria-pressed=true]{background:var(--gr)!important;color:var(--acT)!important;box-shadow:none}
.p.p .bd{background:var(--soft);border:0;border-radius:14px;color:var(--ink);box-shadow:none}
.fc .tb{border:1px solid var(--line);box-shadow:none}
/* 라운지 맨 위: 남색 대표 카드 */
.p.lgb::before,.p.lgb.dk::after{display:none}
.p.lgb header h1,.p.lgb header .hd small{text-shadow:none}
/* 아래 메뉴: 앱 쪽과 같은, 끝까지 붙은 흰 칸 */
.p nav{margin:0;padding:0 8px env(safe-area-inset-bottom,0px);border-radius:0;border-top:1px solid var(--line);background:var(--bar);box-shadow:none}
.p nav button{color:var(--mute);background:none}
.p nav button[aria-selected=true],.p nav button[data-act=today][aria-selected=true]{color:var(--ac)}
.p nav button[data-act=today]:not([aria-selected=true]){color:var(--mute)}
.p nav button[aria-selected=true] svg{background:var(--soft);border-radius:12px;box-shadow:0 0 0 5px var(--soft)}
/* 1.24.0 방 이름 · 인원수를 눌러 함께하는 사람 보기: 누르는 자리는 이름까지 44px 이상 */
.rm header .hd{position:relative}.hsb{display:block;max-width:100%;min-height:0;padding:0;margin:0;border:0;border-radius:0;background:none;box-shadow:none;text-align:left;font-weight:400;color:inherit}.hsb::before{content:'';position:absolute;inset:-6px -4px;min-height:48px;border-radius:10px}.p .hsb:active{filter:none;transform:none}.p .hsb:focus-visible{outline:none}.hsb:focus-visible::before{outline:3px solid var(--ac)}.hsb:empty{height:0}.hsb[data-act=mem] small::after{content:' ›';opacity:.8}
.mr>.t{flex:none;margin-right:8px;min-height:44px}.mrw{flex:none;margin-right:14px;color:var(--mute);font-size:var(--s1,13px)}.mr2{flex-wrap:wrap}.mr2>.rw{flex:1 0 100%}.mr2>.mrq{width:100%;padding:0 16px 12px 70px}.p .mrq button{flex:1;min-height:44px;background:var(--btn)}.p .mrq button.a{background:var(--gr);color:var(--acT)}.w>.mrq{flex-wrap:wrap;margin:4px 0 14px}.w>.mrq>.g{flex:1 0 100%;text-align:center}.p #rl0[hidden]{display:none}
/* 대화방 안 */
.p.p.rm:not(.dk):not(.bg1):not(.bg2):not(.bg3):not(.bg4){--bg:#f6f7f9;background:#f6f7f9}
.p.p.rm.dk:not(.bg1):not(.bg2):not(.bg3):not(.bg4){--bg:#111d2d;background:#111d2d}
.rm .bb{border-radius:14px;box-shadow:none}
.p.rm:not(.dk) .ln:not(.me) .bb{border:1px solid #e7ebef}
.p.rm .me .bb,.p.rm .pn .bb{border-radius:14px;background:#dfe9f5;color:#172b43}.me .bb small{color:#5a6a7d}
.p.rm.dk .me .bb,.p.rm.dk .pn .bb{background:#2f4a6b;color:#eef2f7}.p.rm.dk .me .bb small{color:#c3ccd7}
.p.rm.dk .ln:not(.me) .bb{background:#203247;color:#eef2f7}
.p #pin{border-radius:12px;background:#e8eff7;color:#172b43;box-shadow:none}.p.dk #pin{background:#2b405a;color:#eef2f7}
.dd::before,.dd::after{background:#dfe5ec}.dd span{background:#eceff3;color:#5a6a7d;box-shadow:none}
.p.rm footer{background:var(--bar);border-top:1px solid var(--line);border-radius:0;box-shadow:none}
.p.rm footer .r:not(.mid)>button.i:not(.a){background:var(--soft);color:var(--ac);box-shadow:none}
.p.rm footer .r:not(.mid) button.i.a{background:var(--gr);color:var(--acT)}
.p .tin{background:var(--bg);border:1px solid var(--line)}
.p .ts{background:#172b43;color:#fff}
/* 방 이름 첫 글자 동그라미: 옅은 파랑 한 가지 */
.rp[class*=lt]{background:var(--soft);color:var(--ac)}
.p :is(.on.x i,.dtg.x){background:#b9c3cf}
.p .hero1{height:auto;min-height:118px;padding:22px 20px;border-radius:16px;background:#172b43;color:#fff;display:flex;flex-direction:column;justify-content:center;gap:6px}
.p.dk .hero1{background:#2b405a}
.p .hero1 b{font-size:var(--t2,22px);font-weight:800;letter-spacing:-.6px}
.p .hero1 span{font-size:var(--b2,15px);color:#c3ccd7}
.p input.sw:not(:checked){background:#cfd6de}.p.dk input.sw:not(:checked){background:#4a5d78}
/* 넓은 화면: 아래 메뉴 바탕은 끝까지, 단추는 가운데 */
.p nav{width:auto;max-width:none;align-self:stretch;padding-left:max(8px,calc(50% - 340px));padding-right:max(8px,calc(50% - 340px))}
.p.dk .rmk.dy{background:#4a4233;color:#f0cf8e}
.p [aria-pressed=true]>.n1{background:#1d4270!important;color:#fff!important}
.p.dk [aria-pressed=true]>.n1{background:#111d2d!important;color:#eef2f7!important}
.p .pcs [aria-pressed=true],.p .pcs .pcu.on{border-color:var(--ac)}
.p .pcs .rp[class*=lt]+small{color:var(--ac);text-shadow:none}
/* 1.23.0 대화 쪽에 남아 있던 학습 색(주황)을 대화 색으로 · 위험은 빨강 */
.p.p.dk{--yi:#f0d58a}
.p .day.cl svg,.p .fo svg{color:var(--ac)}.p .day.cl svg{fill:var(--ac)}
.p .sq .dt,.p .cs .rr>.b.atb,.p .qtw .rw>.b.atb{background:var(--red)}.p.dk :is(.sq .dt,.rr>.b.atb,.rw>.b.atb){color:#111d2d}
.p .swa .w1{background:#2f5b93}
.p .cs .rr:nth-child(3n+2) .pc{background:var(--soft)}
.p .dg.d1,.p .rl,.p .tb4 button:nth-child(2):not([aria-pressed=true]) .n1{background:var(--soft);color:var(--ac)}
.p.p.dk .dd span{color:#b6c2d0}.p.p.dk .dd::before,.p.p.dk .dd::after{background:#34445b}
.p.rm:not(.dk):is(.bg1,.bg2,.bg3,.bg4) .mt small{color:#43536a}.p.rm:not(.dk):is(.bg1,.bg2,.bg3,.bg4) .me .bb{border:1px solid #a9c0da}
.p :is(input,textarea)::placeholder{color:var(--mute);opacity:1}
.p main{overflow-x:hidden}
.p .bb.fq{outline-color:rgba(47,91,147,.45)}.p .bb.fq.on{outline-color:var(--ac)}
.p .mfs .i{min-width:44px;min-height:44px}.p .mfs{min-height:46px}#mfr .m{padding:16px;margin:0}#mfr small{overflow-wrap:anywhere}.bwn{visibility:hidden}.bwn.on1{visibility:visible}
`;
const q = s => root.querySelector(s);
let tsT = 0;
function toast(m) { if (!root) return; const e = q('.ts'); e.textContent = m; e.hidden = false; clearTimeout(tsT); tsT = setTimeout(() => { e.hidden = true; }, 3500); }
function say2(m) { busy = m; const e = root && q('#busy'); if (e) e.textContent = m; if (e && K && st && box && view.pg === 'room' && q('.p.rm header .hd')) roomHead(); }
const errT = e => String((e && e.message) || e).replace(/공부방/g, '대화방').replace(/^gen:\d+$/, '다른 기기에서 먼저 바꿨어요 · 잠깐 뒤 다시 해 주세요').replace(/^(exists|key|mem|auth|dev|nomain|full|use):/, '').replace(/^(TypeError: )?(Failed to fetch|Load failed|NetworkError.*|Network request failed|network error|The network connection was lost\.?|The Internet connection appears to be offline\.?|The request timed out\.?)$/, () => navigator.onLine === false ? '인터넷 연결을 확인하고 다시 해 주세요' : '서버 연결이 잠깐 끊겼어요 · 다시 해 주세요');
function freeUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }
/* 잠그거나 닫으며 창을 모두 치움. gone 인 창은 기다리던 쪽에 '고르지 않음'을 알림 */
const dlgX = () => root.querySelectorAll('.dlg').forEach(d => { d.remove(); if (d.gone) d.gone(); });
function ask(o) {
  return new Promise(ok => {
    const d = document.createElement('div'); d.className = 'dlg' + (o.mid ? ' md1' : o.list ? ' bt' : ''); d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', o.title);
    armD(d); d.innerHTML = `<form class="c">${o.pic || ''}<h2 style="font-size:var(--t3,19px)">${esc(o.title)}</h2>${o.text ? `<p style="white-space:pre-line">${esc(o.text)}</p>` : ''}${o.emo ? `<div class="rer" role="group" aria-label="반응">${o.emo.map(x => `<button type="button" data-e="${esc(x[0])}" aria-pressed="${x[1]}">${x[0]}</button>`).join('')}</div>` : ''}${o.input != null ? `${o.pw ? HANB() : ''}<input ${o.pw ? PWI() : `type="${o.ty || 'text'}"${o.min ? ` min="${o.min}"` : ''}`} data-in${o.pw ? ' autocomplete="off" autocapitalize="off" spellcheck="false"' : ''} aria-label="${esc(o.title)}" maxlength="${o.max || 40}" value="${esc(o.input)}">` : ''}${(o.pick || []).map(x => `<label class="x"><input type="radio" name="p" value="${esc(x[0])}" required><span>${esc(x[1])}</span></label>`).join('')}${(o.list || []).map((x, i) => `<button type="button" data-l="${esc(i)}"${o.cur != null && x[0] === o.cur ? ' aria-current="true"' : ''}${x[2] || x[3] ? ` class="${x[2] ? 'wo' : ''}${x[3] ? ' red' : ''}"` : ''}>${x[4] ? `<span class="wi">${x[4]}<span class="g"><b>${esc(x[1])}</b><small>${esc(x[2])}</small></span></span>` : x[2] ? `<b>${esc(x[1])}</b><small>${esc(x[2])}</small>` : esc(x[1])}</button>`).join('')}${o.check ? `<label class="x"><input type="checkbox" data-ck><span>${esc(o.check)}</span></label><small>${esc(o.note || '')}</small>` : ''}<div class="r"><button type="button" class="g" data-no${o.no === false ? ' hidden' : ''}>${esc(o.no || '취소')}</button>${o.list ? '' : `<button class="a g">${esc(o.ok || '확인')}</button>`}</div></form>`;
    const prev = root.activeElement, end = v => { d.remove(); if (prev && prev.isConnected) prev.focus(); ok(v); };
    d.querySelector('[data-no]').onclick = () => end(null); d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    d.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => end('re:' + b.dataset.e); });
    d.querySelectorAll('[data-l]').forEach(b => { b.onclick = () => end(o.list[+b.dataset.l][0]); });
    d.querySelector('form').onsubmit = e => { e.preventDefault(); if (o.list) return; if (o.check) { end({ on: d.querySelector('[data-ck]').checked }); return; } const p = d.querySelector('input[name=p]:checked'), i = d.querySelector('[data-in]'); end(p ? p.value : i ? (o.pw ? pwOf(i.value.trim()) : i.value.trim()) : true); };
    if (o.gone) d.gone = () => ok(null);
    q('.p').appendChild(d); { const i = d.querySelector('input'); if (i && TCH && i.matches('[data-in]')) { d.tabIndex = -1; d.focus(); } else (i || d.querySelector('button.a') || d.querySelector('button')).focus(); }
  });
}
const KIND = { text: '글', image: '사진', audio: '음성', video: '동영상', pdf: 'PDF', file: '파일' };
const DOCS = /\.(pptx?|docx?|xlsx?|hwpx?|txt|csv)$/i, extOf = n => ((/\.(\w+)$/.exec(n || '') || [])[1] || '').toLowerCase();
/* 보안 파일: 보낸 사람이 자료함에만 받게 한 것 (1.5.1 까지 '휴대폰에 저장 허용'을 켜지 않은 자료도 같음) */
const sec = o => o.kind !== 'text' && !o.dl, lk = o => sec(o) ? '🔒 ' : '', SEC = '보안 파일 · 자료함에만 받을 수 있어요', getT = o => sec(o) || o.kind === 'text' ? '자료함에 다운받기' : '다운받기';
const SECT = o => o.mine ? '보안 파일 · 내 자료함에도 있어요' : SEC;
const titleOf = o => o.kind === 'text' || o.kind === 'sys' ? (o.text || '').replace(/\s+/g, ' ').slice(0, 60) : o.fn || o.name || KIND[o.kind];
/* 공부방 열쇠말 k: 둘만의 방 = 친구 코드 (대문자로 시작), 여럿이 있는 방 = 'g…' */
const isG = k => k[0] === 'g', keyOf = o => o.room || o.f;
const friendOf = c => st && st.friends.find(x => x.c === c && x.st === 'on');
const groupOf = k => st && st.rooms.find(x => x.r === k);
const people = k => { if (!isG(k)) return [friendOf(k)].filter(Boolean); const g = groupOf(k); return g ? g.mem.filter(m => m.pk) : []; };
const personOf = c => friendOf(c) || (st && st.rooms.flatMap(g => g.mem).find(m => m.pk && m.c === c));
const nameOf = c => { const f = personOf(c); return (f && f.name) || (box && box.pins[c] && box.pins[c].name) || code2(c); };
const ttlOf = k => { const x = isG(k) ? groupOf(k) : friendOf(k); return (x && x.x) || 0; };
/* s: 문장 속에 쓰는 짧은 이름 ('하늘, 바다 외 3명') */
/* 아직 아무도 안 들어온 방에서 기다리는 사람들 (한 사람이라도 들어왔으면 []) */
const waitL = k => { const g = groupOf(k), L = g ? g.mem.filter(m => m.c !== st.code) : []; return L.some(m => !m.w) ? [] : L.map(m => m.name); };
/* 카카오톡으로 부른 친구 수 (이름은 들어와야 알 수 있음). kh = 한 사람에게 보낸 채팅방의 지문들, kg = 단톡방에도 보냄, kq = 이 링크로 카카오톡을 연 적 있음 (안 보냈으면 '친구를 기다리는 중'), kj = 그 뒤 링크로 들어온 수.
   셀 수 있으면 n명, 단톡방 · 링크 복사처럼 셀 수 없고 아직 아무도 안 왔으면 '친구들'. 링크가 끝났으면 기다리지 않음 */
const kNow = k => { const g = groupOf(k); return !!g && g.own === st.code && !!g.lk && !(g.lk.x < now1()); };
const waitN = k => { const w = box.rooms[k] || {}; return kNow(k) && !w.kg ? Math.max(0, (w.kh || []).length - (w.kj || 0)) : 0; };
const waitK = k => { const n = waitN(k), g = groupOf(k), w = box.rooms[k] || {}; return n ? `카카오톡 친구 ${n}명` : kNow(k) && (w.kq || w.kg || w.sn) && g.mem.length === 1 && (!w.ex || w.kg) ? '카카오톡 친구들' : ''; };
function roomName(k, s) { if (isN(k)) return myNm(k); if (!isG(k) || (box.rooms[k] || {}).nick || rnT(k)) return rmN(k, s); const g = groupOf(k), L = waitL(k), x = g && !g.mem.some(m => m.c !== st.code && !m.w) ? waitK(k) : ''; return L.length ? `친구를 기다리는 중(${nmL(L, s ? 3 : 12)}${x ? ', ' + x : ''})` : x ? x + '을 기다리는 중' : rmN(k, s); }
/* 사람 이름만: 그림 글자 · 알림 · 통화 · 지난 방 이름 (그사이 들어왔는데 '기다리는 중'이라고 뜨지 않게) */
function rmN(k, s) { if (isN(k)) return myNm(k); if (!isG(k)) return (box && box.nk[k]) || nameOf(k); const g = groupOf(k), b = box.rooms[k] || {}, L = g ? g.mem.filter(m => m.c !== st.code).map(m => m.name) : Object.values(b.mem || {}); return b.nick || rnT(k) || nmL(L, s ? 3 : 12) || (b.ex ? nmL(b.ex) + ' (나감)' : '친구를 기다리는 중'); }
/* 이름을 정하지 않은 방: 나를 뺀 친구 이름으로 (사람마다 상대 이름이 보임) */
const euro = t => { const c = String(t).trim().slice(-1).charCodeAt(0), j = c >= 44032 && c < 55204 ? (c - 44032) % 28 : -1; return j === 0 || j === 8 ? '로' : j > 0 ? '으로' : /[1245789]$/.test(String(t).trim()) ? '로' : /[036]$/.test(String(t).trim()) ? '으로' : '(으)로'; };   /* 받침에 맞는 '로 · 으로' */
const nmL = (L, n = 3) => L.length > n ? `${L.slice(0, n - 1).join(', ')} 외 ${L.length - n + 1}명` : L.join(', ');
/* 방 그림: 방장이 고른 것, 없으면 방마다 늘 같은 것 */
const PICS = ['air', 'site', 'globe', 'talk', 'drama', 'plane', 'bag'], PICN = ['공항', '현장', '지구와 비행기', '커피와 말풍선', '드라마', '비행기', '여행 가방'], PICX = { plane: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Cdefs%3E%3ClinearGradient id='a' x2='0' y2='1'%3E%3Cstop stop-color='%23dcebff'/%3E%3Cstop offset='1' stop-color='%23b4d3fb'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M0 0h96v96H0z' fill='url(%23a)'/%3E%3Cg transform='translate(48 50) rotate(-16)'%3E%3Cpath d='M-34 3c0-5 6-8 14-8h38c10 0 17 4 20 9-4 4-10 5-18 5h-40c-8 0-14-1-14-6z' fill='%23f7fbff' stroke='%235b8fd6' stroke-width='1.5'/%3E%3Cpath d='M-33 1l-7-17h8l12 12z' fill='%232f6fd0'/%3E%3Cpath d='M4 4L-14 26h9L20 5z' fill='%234a86df'/%3E%3Cpath d='M8-5L-4-19h7L20-5z' fill='%238db6ee'/%3E%3Cpath d='M-14 0h36' stroke='%239fc0ee' stroke-width='2.500' stroke-dasharray='2.500 3'/%3E%3C/g%3E%3C/svg%3E`, bag: `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 96 96'%3E%3Cdefs%3E%3ClinearGradient id='a' x2='0' y2='1'%3E%3Cstop stop-color='%23e2f7f3'/%3E%3Cstop offset='1' stop-color='%23bfe9e2'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath d='M0 0h96v96H0z' fill='url(%23a)'/%3E%3Cpath d='M38 30v-9a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v9' fill='none' stroke='%230f766b' stroke-width='4'/%3E%3Crect x='24' y='29' width='48' height='45' rx='7' fill='%2322a293'/%3E%3Cpath d='M36 29v45M60 29v45' stroke='%230f7f73' stroke-width='5'/%3E%3Cpath d='M44 36v31M52 36v31' stroke='%234fc0b2' stroke-width='2'/%3E%3Cpath d='M31 74h7v5h-7zM58 74h7v5h-7z' fill='%230c5f56'/%3E%3C/svg%3E` };
const picSrc = i => { const p = PICS[i] || PICS[0]; return PICX[p] || `img/ui/room/${p}.webp`; }, PICW = [[4, /드라마|영화|미드|일드/], [3, /커피|카페|수다|잡담/], [6, /출장|여행|준비/], [1, /현장|공사|안전|건설/], [5, /비행|항공|기내|승무/], [0, /공항|관제|활주로/]];
const hashN = (k, n) => [...k].reduce((a, x) => (a * 31 + x.charCodeAt(0)) >>> 0, 7) % n, picImg = i => `<img class="rp" src="${esc(picSrc(i))}" alt="">`;
const picOf = k => { const w = box.rooms[k]; if (w && w.pp >= 0 && PICS[w.pp]) return w.pp; if (w && !('pp' in w) && w.pic != null && PICS[w.pic]) return w.pic; const t = (w && (w.nick || w.t)) || '', m = t && PICW.find(x => x[1].test(t)); return m ? m[0] : hashN(k, 5); };
function roomPic(k) {
  if (isN(k)) return `<span class="rp lt1" aria-hidden="true">${ic(isMs(k) ? 'lockS' : 'pen')}</span>`;
  if (!isG(k)) return av('', k); const w = box.rooms[k] || {}; if (w.im && PHOTO.test(w.im)) return `<img class="rp" src="${esc(w.im)}" alt="">`; if (w.pp >= 0 && PICS[w.pp]) return picImg(w.pp);
  const n = w.nick || w.t || ''; if (!('pp' in w) && w.pic != null) { const m = PICW.find(x => x[1].test(n)); if (m && m[0] === w.pic) return picImg(w.pic); }
  const g = groupOf(k), o = g && g.mem.length === 2 && g.mem.find(m => m.c !== st.code); return o && !o.w ? av('', o.c) : ltr(k, rmN(k));
}
const ltr = (k, n) => `<span class="rp lt${hashN(k || 'x', 8)}" aria-hidden="true">${esc([...String(n).replace(/[^0-9A-Za-z\u3131-\u318e\uac00-\ud7a3]/g, '')][0] || '방')}</span>`;
/* 자료함의 공부방별 묶음 이름: 없어졌거나 나온 방은 '(지난 방)' */
const alive = k => isN(k) || !st.code || !!(isG(k) ? groupOf(k) : friendOf(k));
const bundle = k => k === 'own' ? { n: '내가 담은 파일', p: 3 } : alive(k) ? { n: rmN(k), p: picOf(k) } : { n: ((box.past[k] || {}).n || (isG(k) ? '대화방' : nameOf(k))) + ' (지난 방)', p: box.past[k] ? box.past[k].p : hashN(k, 5) };
const inRoom = k => [...items.values()].filter(o => keyOf(o) === k && !o.h && !(o.kind === 'sys' && /^📞/.test(o.text) && srOf(k))).sort((a, b) => a.at - b.at);
const unseen = k => inRoom(k).filter(o => !o.mine && !hid(o) && (!o.sn || o.dr)).length;
const unN = k => inRoom(k).filter(o => !o.mine && !hid(o) && !o.sn).length;
const inVault = f => [...items.values()].filter(o => o.v && (f == null || (o.folder || '') === f)).sort((a, b) => (b.va || b.at) - (a.va || a.at));
const FOLDER = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.6a2.5 2.5 0 0 1 1.8.8L12.5 6.5h6A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>';
const IC = {
  inf: '<circle cx="12" cy="12" r="8.700"/><path d="M12 11.200v5M12 7.800h.01"/>',
  tel: '<path d="M6.500 3.500h3l1.500 4-2 1.300a11 11 0 0 0 6.200 6.200l1.300-2 4 1.500v3a2 2 0 0 1-2 2A16.500 16.500 0 0 1 4.500 5.500a2 2 0 0 1 2-2z"/>',
  wrn: '<path d="M12 4l9 15.500H3z"/><path d="M12 10v4.500M12 17h.01"/>',
  camI: '<path d="M4 8h3.500L9 5.500h6L16.500 8H20v11H4z"/><circle cx="12" cy="13" r="3.300"/>',
  pinI: '<path d="M8 4h8M9.500 4l.5 6-3 3.500h10L14 10l.5-6M12 13.500V20"/>', fwd: '<path d="M13 5.500l7 6-7 6v-3.700c-4 0-6.800 1.200-9 4 .5-5 3.500-8.300 9-8.600z"/>', sel: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 12.200l2.500 2.500 4.500-5"/>',
  shr: '<path d="M12 15V4.500M8 8l4-3.800L16 8M5 12.500V19h14v-6.500"/>', toMe: '<circle cx="12" cy="12" r="8.500"/><path d="M9 8v6h3.500M15 7.500v9M15 12h2"/>', mark: '<path d="M4.500 7h10l5 5-5 5h-10z"/><path d="M14.500 12h.01"/>', cap: '<path d="M7 3.500V17h13.500M3.500 7H17v13.500"/>',
  re: '<path d="M9.500 7L5 11.500 9.500 16M5.500 11.500H14a5 5 0 0 1 5 5v1"/>', fix: '<path d="M4 17l4.500-11L13 17M5.600 13h5.800M13.500 18.500l2.500 2.500 5-6"/>', tr: '<path d="M4 6h8M8 4v2M10.500 6c-.8 3.500-3 6-6.500 7.500M5.500 8.500c1 2 2.800 3.700 5 4.700M12.500 20l4-10 4 10M14 16.800h5"/>', binA: '<circle cx="9.500" cy="8" r="3.500"/><path d="M3 19.500c.4-3.700 3-5.700 6.500-5.700 1 0 1.900.1 2.700.4M14.500 15.500h6.500M16.500 15.500v-1.300h2.500v1.300M15.300 15.500l.5 5h4l.5-5"/>', warn: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500v5.500M12 16.200h.01"/>',
  lockS: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>', trash: '<path d="M4.500 7h15M9.500 7V4.500h5V7M6.500 7l1 12.500h9l1-12.500M10.300 10.500v5.500M13.700 10.500v5.500"/>', mute: '<path d="M6 16.500V11a6 6 0 0 1 9.500-4.900M18 11.500v5l1.500 2h-15l1.500-2M10 21h4M4 4l16 16"/>', grid: '<rect x="4" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500"/>',
  horn: '<path d="M4 10v4a1.500 1.500 0 0 0 1.500 1.500H8L18 20V4L8 8.500H5.500A1.500 1.500 0 0 0 4 10zM8 8.500v7M9 16l1 4.500M21 10v4"/>', addF: '<circle cx="10" cy="8" r="3.800"/><path d="M3 20c.4-4 3.200-6 7-6 1.500 0 2.900.3 4 1M18 14.500v6M15 17.500h6"/>', two: '<circle cx="9" cy="8" r="3.600"/><path d="M2.500 19.500c0-3.800 2.800-6 6.500-6s6.500 2.200 6.500 6z"/><circle cx="17" cy="9" r="2.900"/><path d="M17 19.500h4.500c0-3.300-1.900-5.200-4.600-5.400-.5 0-.9.1-1.300.2 1 1.300 1.500 3 1.400 5.200z"/>',
  cloud: '<path d="M7 18.500a4.500 4.500 0 0 1-.6-8.960A6 6 0 0 1 18 10.500a4 4 0 0 1-.5 8"/><path d="M12 19.500v-7M9 15l3-3 3 3"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>', smile: '<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14c.8 1.300 2 2 3.500 2s2.700-.7 3.500-2M9 9.700h.01M15 9.700h.01"/>', cal: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 9.500h16M8.500 3v3.500M15.500 3v3.500"/>',
  devP: '<rect x="3" y="4.500" width="18" height="12" rx="2"/><path d="M8.500 20.500h7M12 16.500v4"/>', devT: '<rect x="4.500" y="3" width="15" height="18" rx="2.500"/><path d="M10.500 18h3"/>', key: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2"/>', dev: '<rect x="6.500" y="3" width="11" height="18" rx="2.500"/><path d="M10.500 18h3"/>', lang: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/>', inf: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 8h.01"/>',
  nHome: '<circle cx="12" cy="12" r="9.5"/><path d="M10 8.3l5.6 3.7-5.6 3.7z"/>', nChat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/>', nBox: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><rect x="9.25" y="12.25" width="5.5" height="4.5" rx="1"/><path d="M10.5 12.25v-1.25a1.5 1.5 0 0 1 3 0v1.25"/>',
  nFr: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.5 2.2 4.5 5"/>', nMe: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c0-4 3.4-6.3 7.5-6.3s7.5 2.3 7.5 6.3"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4"/>', belx: '<path d="M6 16.500V11a6 6 0 0 1 9.500-4.900M18 11.500v5l1.500 2h-15l1.500-2M10 21h4M4 4l16 16"/>', vdot: '<path d="M12 5.500h.01M12 12h.01M12 18.500h.01" stroke-width="3.200"/>', dn: '<path d="M7 10l5 5 5-5"/>',
  film: '<rect x="3.500" y="5.500" width="17" height="13" rx="3"/><path d="M10.500 9.500v5l4-2.500z"/>',
  up1: '<path d="M6 15l6-6 6 6"/>', dn1: '<path d="M6 9l6 6 6-6"/>', poll: '<path d="M5 20V10M12 20V4M19 20v-7"/>', pin: '<path d="M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>', card: '<rect x="3.500" y="6" width="17" height="12.500" rx="2.500"/><path d="M7 10.500h6M7 14h9"/>', clk: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>', win: '<path d="M14 5h5v5M19 5l-7 7M17 14v3a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3"/>', grd: '<rect x="4.5" y="4.5" width="6" height="6" rx="1.2"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.2"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.2"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.2"/>', lst: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', arr: '<path d="M20 12H4.500M11 5l-7 7 7 7"/>', find: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4 4"/>', home: '<path d="M4.500 11L12 4.500 19.500 11v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z"/><path d="M12 13.500v3"/>', me: '<circle cx="12" cy="8" r="3.800"/><path d="M4.500 20c.5-4 3.500-6 7.500-6s7 2 7.500 6z"/>', doc: '<path d="M7 3.500h7l4 4v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM8.500 11h6M8.500 15h6"/>', wave: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>', pic: '<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9" cy="10" r="1.500"/><path d="M5 17l5-4 3 2.500 3-3 4 4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>', more: '<path d="M5 7h14M5 12h14M5 17h14"/>',
  chat: '<path d="M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.4-.3-3.4-.7L4 19.5l1.300-3.600C4.500 14.600 4 13.100 4 11.500 4 7.400 7.600 4 12 4s8 3.400 8 7.500z"/>', box: '<path d="M3.500 7.500A2 2 0 0 1 5.500 5.500h3.700l2 2.300h7.300a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  ppl: '<circle cx="9" cy="8.500" r="3.300"/><path d="M3 19c.4-3.300 2.800-5.200 6-5.200s5.600 1.900 6 5.200M15.500 5.600a3.300 3.300 0 0 1 0 5.800M17.500 14.300c2 .7 3.200 2.300 3.500 4.700"/>', add: '<circle cx="10" cy="8.500" r="3.500"/><path d="M3.500 19.500c.4-3.500 3-5.500 6.500-5.500 1.500 0 2.800.3 3.900 1M18 14v6M15 17h6"/>',
  lock: '<path d="M12 3.500l7 2.500v5.500c0 4.300-2.900 7.600-7 9-4.100-1.400-7-4.700-7-9V6z"/><path d="M9 12l2.200 2.200L15.200 10"/>', pen: '<path d="M4.500 19.500l.8-3.800L15.800 5.200a1.800 1.800 0 0 1 2.600 0l.4.4a1.800 1.800 0 0 1 0 2.600L8.300 18.700z"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>',
  bin: '<path d="M5 7h14M10 4h4M7 7l.8 12h8.400L17 7M10.300 11v5M13.700 11v5"/>', out: '<path d="M13 4.500H6.500a1.500 1.500 0 0 0-1.500 1.500v12a1.500 1.500 0 0 0 1.500 1.500H13M10 12h10M16.500 8.500L20 12l-3.500 3.500"/>', send: '<path d="M4.500 5L20 12 4.500 19 8 12z"/>', down: '<path d="M12 4.500v10M7.500 10.500L12 15l4.500-4.500M5 16v3h14v-3"/>', star: '<path d="M12 4l2.500 5.100 5.600.8-4 4 .9 5.600-5-2.700-5 2.700.9-5.600-4-4 5.600-.8z"/>', dots: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>', next: '<path d="M9.500 6l6 6-6 6"/>', qr: '<path d="M4.500 4.500h5.500v5.500H4.500zM14 4.500h5.500v5.500H14zM4.500 14h5.500v5.500H4.500zM14 14h2.500v2.500M19.500 14v5.500H17"/>', copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2.500"/><path d="M15.500 8.500V7A2.500 2.500 0 0 0 13 4.500H7A2.500 2.500 0 0 0 4.500 7v6A2.500 2.500 0 0 0 7 15.500h1.500"/>', off: '<circle cx="12" cy="12" r="8"/><path d="M6.500 6.500l11 11"/>', cut: '<path d="M9 15l6-6M11 6.500l1.500-1.500a4.200 4.200 0 0 1 6 6L17 12.500M13 17.500L11.500 19a4.200 4.200 0 0 1-6-6L7 11.500"/>'
};
/* 한 줄: 이름 · 쓴 양 / 한도 · 막대 · 남은 것. 색만으로 알리지 않고 글자도 함께 */
const useLv = p => p >= 90 ? 2 : p >= 70 ? 1 : 0, useP = (n, mx) => Math.min(100, n / mx * 100), num = n => Math.round(n).toLocaleString('ko-KR');
const useRow = (name, val, p, left, more) => { const l = p == null ? 0 : useLv(p); return `<div class="usr l${l}"><div class="ust"><b>${name}</b>${p == null ? '' : `<span class="usp">${p >= 100 ? '다 씀 · ' : l === 2 ? '거의 다 씀 · ' : l === 1 ? '주의 · ' : ''}${p > 0 && p < 1 ? '1% 미만' : Math.floor(p) + '%'}</span>`}</div>${p == null ? '' : `<div class="usb" role="img" aria-label="${name} ${Math.floor(p)}% 씀"><i style="width:${p > 0 ? Math.max(1.5, p).toFixed(1) : 0}%"></i></div>`}<span class="usv">${val}</span><small>${left}${more ? `<br>${more}` : ''}</small></div>`; };
const USE_GB = 0.13, useSz = b => b >= 1e9 ? (b >= 1e11 ? num(b / 1e9) : (b / 1e9).toFixed(1)) + 'GB' : num(b / 1e6) + 'MB';   /* 통화 1시간에 중계하는 양(GB)의 넉넉한 어림: 소리 48kbps + 포장, 두 사람 모두 중계를 거칠 때 */
function useBox(x) {
  const N = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, typeof v === 'number' && isFinite(v) ? v : null])), m0 = N(x.me), m = { n: m0.n || 0, max: m0.max ?? -1, min: m0.min || 0, all: m0.all }, a = x.all && N(x.all), me = `<div class="c us"><b class="ush">내 전화</b>${m.max > 0 ? useRow('오늘 건 전화', `${m.n}번 / ${m.max}번`, useP(m.n, m.max), m.n >= m.max ? '오늘은 다 썼어요. 밤 12시가 지나면 다시 걸 수 있어요.' : `오늘 ${m.max - m.n}번 더 걸 수 있어요. 밤 12시에 다시 채워져요.`) : `<p>${m.max === 0 ? '거는 횟수에 제한이 없어요.' : '회원 정보를 확인하는 중이에요. 잠시 뒤 다시 봐 주세요.'}</p>`}<small>${m.max < 0 ? '' : `한 번에 ${m.min}분까지 통화할 수 있어요. `}${m.max === 0 ? '' : '받지 않은 전화도 한 번으로 세요. '}받는 전화는 횟수에 넣지 않아요.<br>보안 대화방의 전화도 구독 회원만 걸 수 있어요 · 받기는 누구나</small></div>`;
  if (!a) return me; const no = '지금은 읽지 못했어요', R = [], put = (name, v, mx, f, left, more) => { const p = v == null ? null : useP(v, mx); R.push([p, name, useRow(name, v == null ? no : `${f(v)} / ${f(mx)}`, p, v == null ? '잠시 뒤 다시 확인해 주세요.' : left(Math.max(0, mx - v)), more)]); };
  if (!a.off) {
    put('이번 달 통화 중계', a.turn, 1e12, useSz, n => `앞으로 약 ${num(Math.floor(n / 1e9 / USE_GB / 10) * 10)}시간 더 통화할 수 있어요 (어림).`, '넘으면 1GB에 0.05달러씩 나와요. 두 휴대폰이 바로 이어진 통화는 여기에 안 들어가요.');
    put('오늘 서버가 받은 부름', a.req, 1e5, n => num(n) + '번', n => `${num(n)}번 남았어요. 아침 9시에 다시 채워져요.`, '넘으면 아침 9시까지 앱의 일부가 멈출 수 있어요.');
    if (a.dr !== undefined) put('오늘 대화 서버가 받은 부름', a.dr, 1e5, n => num(n) + '번', n => `${num(n)}번 남았어요. 아침 9시에 다시 채워져요.`, '넘으면 아침 9시까지 대화방이 멈출 수 있어요.');
    put('오늘 저장한 횟수', a.wr, 1e5, n => num(n) + '번', n => `${num(n)}번 남았어요. 아침 9시에 다시 채워져요.`, '넘으면 아침 9시까지 대화방이 멈출 수 있어요.');
    put('오늘 읽은 횟수', a.rd, 5e6, n => num(n) + '번', n => `${num(n)}번 남았어요. 아침 9시에 다시 채워져요.`);
    put('사진 · 파일 보관', a.r2, 1e10, useSz, n => `${useSz(n)} 남았어요.`, '넘으면 보관한 만큼 요금이 나와요.');
  }
  if (a.db != null) put('대화 서버 저장소', a.db, 1e9, useSz, n => `${useSz(n)} 남았어요.`, '다 차면 새 글을 저장하지 못해요.');
  const K = R.filter(z => z[0] != null), W = K.filter(z => useLv(z[0])).map(z => z[1]), bad = R.length - K.length, sum = W.length ? `살펴볼 것: ${W.join(', ')}` : a.off ? '아직 사용량을 읽을 수 없어요' : bad ? `읽은 ${K.length}가지는 여유 있어요 · ${bad}가지는 못 읽음` : '모두 여유 있어요', hr = a.at ? hm(a.at) : '';
  return `<div class="c us"><b class="ush">말앤말 전체 무료 한도</b><p class="uss l${K.some(z => useLv(z[0]) === 2) ? 2 : W.length ? 1 : 0}">${sum}</p><small>오너에게만 보여요.${hr ? ` ${hr} 기준이고 5분마다 새로 읽어요.` : ''}</small>${a.off ? '<p>클라우드플레어에서 사용량을 읽는 열쇠를 넣으면 통화 · 서버 · 파일의 한도가 여기에 나와요.</p>' : ''}${m.all == null ? '' : `<div class="usr"><div class="ust"><b>오늘 회원들이 건 전화</b><span class="usp">${num(m.all)}번</span></div><small>오너가 건 전화는 세지 않아요.</small></div>`}${R.map(z => z[2]).join('')}<button data-act="useRe">새로 고침</button></div>${me}<small class="hint">무료 요금제의 한도로 계산했어요. 합계만 읽고, 누가 누구와 통화했는지는 읽지 않아요.</small>`;
}
const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
/* 얼굴: 회원이 고른 캐릭터 · 사진(faceCss 가 그림) · 안 정했으면 기본 캐릭터 */
const faceOf = c => { if (st && c === st.code) { const p = myProf(); return p ? p.f : (st.prof && st.prof.f) || ''; } return (mates().get(c) || {}).f || ''; };
function av(n, c) { const f = faceOf(c), me = st && c === st.code; return f === 'photo' && (me || faces.has(c)) ? `<span class="av ph f-${me ? 'me' : c.replace(/[^A-Z0-9]/g, '')}" aria-hidden="true"></span>` : `<span class="av" aria-hidden="true" style="background-image:url(img/ui/role/${FACE.test(f) ? f : FACE0}.webp)"></span>`; }
/* 자료 종류 그림 */
/* 손으로 쓰는 기기에서는 '파일'이 사진 고르기 창을 띄우지 않고 파일 앱을 바로 열게 함 */
const TCH = /Android|iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const foc1 = e => { if (e && !TCH) e.focus(); };   /* 1.16.0 화면이 열릴 때 키보드가 저절로 올라오지 않게: 누르면 올라옴 */
const ACC = 'image/*,video/*,audio/*,application/pdf,.pdf,.m4a,.mp3,.wav,.mp4,.mov,.webm,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.hwp,.hwpx,.txt,.csv', XN = { pptx: 'PPT', docx: 'DOC', xlsx: 'XLS', hwpx: 'HWP' };
const kt = o => { const x = o.kind === 'file' ? extOf(o.fn) : ''; return `<span class="kt ${esc(x || o.kind)}">${o.kind === 'audio' ? ic('wave') : o.kind === 'image' ? ic('pic') : o.kind === 'video' ? ic('film') : x ? esc(XN[x] || x.toUpperCase()) : KIND[o.kind]}</span>`; };
/* 자료함 목록의 작은 그림: 한 번에 하나씩 */
let tnail = new Map(), tnP = Promise.resolve();
function nails() { root.querySelectorAll('canvas[data-tn]').forEach(c => { const id = c.dataset.tn, was = tnail.get(id), z = Math.min(280, Math.max(120, Math.round((c.clientWidth || 60) * Math.min(3, devicePixelRatio || 1)))); if (was && was.width >= z) { c.replaceWith(was); return; } const ep = epoch; tnP = tnP.then(async () => { const o = items.get(id); if (!o || ep !== epoch || !c.isConnected) return; const b = await createImageBitmap(o.kind === 'video' ? await firstOf(o) : await openData(o)); if (ep !== epoch || !items.has(id)) { b.close(); return; } const s = Math.min(b.width, b.height); c.width = c.height = z; c.getContext('2d').drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, z, z); b.close(); tnail.set(id, c); }).catch(() => { }); }); }
const row = (act, v, icon, t, sub, cls, dis) => `<button class="rw ${cls || ''}" data-act="${act}"${v ? ` data-v="${esc(v)}"` : ''}${dis || ''}>${ic(icon)}<span class="g"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
function mount() {
  if (host) return;
  host = document.createElement('div'); host.id = 'vaultHost'; root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><style id="fst"></style><i id="vh" aria-hidden="true" style="position:fixed;top:0;bottom:0;width:0;visibility:hidden;pointer-events:none"></i><div id="kbk" hidden aria-hidden="true" style="position:fixed;top:-50vh;bottom:-50vh;left:0;right:0;z-index:500;touch-action:none"></div><input type="file" id="vfile" multiple hidden accept="${ACC}"><div class="p" role="dialog" aria-modal="true" aria-label="자료함"><header></header><div id="pin" class="n" role="note" hidden></div><main><div class="w"></div></main><div class="dnw"><div id="tyl" hidden></div></div><aside id="pna" aria-label="알림 안내" hidden></aside><div class="dnw"><button id="dnb" data-act="dnGo" hidden></button></div><footer hidden></footer><nav role="tablist" hidden></nav><div class="ts" role="status" hidden></div></div>`;
  document.body.appendChild(host); dark(); dkO.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); root.addEventListener('change', onChange);
  root.addEventListener('pointerdown', () => { const a = root.activeElement; txF = !!a && a.id === 'txt'; }, true);
  root.addEventListener('focusin', e => { if (TCH && e.target.id === 'txt') { const a = q('#att'); if (a && !a.hidden) attX(); } });
  ['pointerdown', 'focusin'].forEach(t => root.addEventListener(t, e => { if (e.target.matches('.pwi')) hanE = e.target; }, true));
  root.addEventListener('contextmenu', e => { if (e.target.closest('.v')) e.preventDefault(); });
  /* 앱의 단축키(재생·넘기기)가 자료함 안에서 눌리지 않게 */
  ['keydown', 'keyup', 'keypress'].forEach(t => host.addEventListener(t, e => e.stopPropagation()));
  root.addEventListener('keydown', e => { if (e.target.id === 'mfi' && e.key === 'Enter' && !e.isComposing) e.target.blur(); });   /* 자판을 내려 결과가 보이게 */
  root.addEventListener('input', e => { if (e.target.matches('.pwi')) { kvSet(); psSet(); } if (e.target.id === 'flt') { view.q = e.target.value.trim(); flt(); } if (e.target.id === 'mfi') { view.mq = e.target.value; mfd(); } if (e.target.id === 'mmq') { view.mq = e.target.value; memD(); } if (e.target.id === 'rn' || e.target.id === 'rd') view[e.target.id] = e.target.value; if (e.target.id === 'txt') { view.text = e.target.value; tyIn(); if (!view.edm) dftSoon(); atBar(); e.target.style.height = '42px'; e.target.style.height = Math.min(130, e.target.scrollHeight + 2) + 'px'; } });
  /* PC 자판의 엔터: 한글을 조합하는 중에는 보내지 않음. 휴대폰 · 태블릿은 늘 줄바꿈 */
  root.addEventListener('keydown', e => { if (e.key !== 'Enter' || e.target.id !== 'txt' || TCH || !K || e.isComposing || e.keyCode === 229 || e.altKey) return; const c = e.ctrlKey || e.metaKey; if (e.shiftKey || (box.en && !c)) return; e.preventDefault(); if (!e.repeat) ACT.sendTxt(); });
  root.addEventListener('auxclick', e => { const a = e.target.closest('a[data-act=url]'); if (a) { e.preventDefault(); if (e.button === 1) ACT.url(a.dataset.v); } });
  /* 끌어다 놓기: 대화방이 열려 있을 때만 */
  { const has = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files'), P = v => { const p = root.querySelector('.p'); if (p) p.classList.toggle('dgo', v); }; let t = 0;
    root.addEventListener('dragover', e => { if (!has(e)) return; e.preventDefault(); const y = dropOk(); e.dataTransfer.dropEffect = y ? 'copy' : 'none'; P(y); clearTimeout(t); t = setTimeout(() => P(false), 300); });
    root.addEventListener('drop', e => { if (!has(e)) return; e.preventDefault(); P(false); if (dropOk()) takeF([...e.dataTransfer.files]); }); }
  /* 길게 누르기: data-lp 에 적힌 메뉴를 엶 */
  let px = 0, py = 0, pIn = true; const off = () => clearTimeout(lpT);
  ['pointerup', 'pointercancel'].forEach(k => { root.addEventListener(k, dnUp); window.addEventListener(k, dnUp); });
  /* 누른 단추가 그 사이 새로 그려졌으면(새 글이 온 때 등) 같은 자리의 같은 단추를 대신 누름. 화면이 스스로 눌러 주었으면 하지 않음 */
  let dB = null, dT = null, dV = null, dC = 0, dX = 0, dY = 0; root.addEventListener('pointerdown', e => { dX = e.clientX; dY = e.clientY; dT = e.target; dB = e.isPrimary && !e.button ? e.target.closest('[data-act]') : null; dV = view; dC = 0; }, true); root.addEventListener('click', e => { if (e.target.closest('[data-act]')) dC = 1; }, true); root.addEventListener('pointercancel', () => { dB = null; }, true);
  root.addEventListener('pointerup', e => { const b = dB; dB = null; if (!b || (b.isConnected && dT.isConnected) || lpF || view !== dV || Math.abs(e.clientX - dX) + Math.abs(e.clientY - dY) > 12) return; const at = () => { const t = root.elementFromPoint(e.clientX, e.clientY), z = t && t.closest('[data-act]'); return z && z.dataset.act === b.dataset.act && z.dataset.v === b.dataset.v ? z : null; }; if (at()) setTimeout(() => { const z = !dC && view === dV && at(); if (z) z.click(); }, 120); }, true);
  root.addEventListener('pointerdown', e => { dnAt = Date.now(); dnC(); off(); lpF = false; const x = e.target.closest('[data-lp]'); if (!x || e.button) return; pIn = !!x.closest('main'); px = e.clientX; py = e.clientY; lpT = setTimeout(() => { if (!K || (!x.isConnected && ![...root.querySelectorAll('[data-lp]')].some(z => z.dataset.lp === x.dataset.lp && z.dataset.v === x.dataset.v))) return; lpF = true; Promise.resolve(ACT[x.dataset.lp](x.dataset.v)).catch(z => toast(errT(z))); }, 550); });
  root.addEventListener('pointermove', e => { if (Math.abs(e.clientX - px) + Math.abs(e.clientY - py) > 12) off(); }); ['pointerup', 'pointercancel'].forEach(t => root.addEventListener(t, off)); q('main').addEventListener('scroll', () => { if (pIn) off(); if (!K || view.pg !== 'room') return; const m = q('main'); if (view.up && view.up.size && m.scrollHeight - m.scrollTop - m.clientHeight < 120) paintLog(); else dnB(); }, { passive: true });
  root.addEventListener('contextmenu', e => { const x = e.target.closest('[data-lp]'); if (!x) return; e.preventDefault(); if (e.pointerType === 'mouse' && K && !root.querySelector('.dlg')) Promise.resolve(ACT[x.dataset.lp](x.dataset.v)).catch(z => toast(errT(z))); });
  /* 라운지 배경 그림은 목록과 함께 올라감 */
  { const m = q('main'); host.style.setProperty('--lbg', `url("${new URL(H.base + 'img/lounge-bg.webp', location.href).href}")`); m.addEventListener('scroll', () => { host.style.setProperty('--ly', -Math.min(420, Math.max(0, m.scrollTop)) + 'px'); }, { passive: true }); }
  /* 1.16.0 방 줄을 왼쪽으로 밀면 [알림 · 지우기 · 보관]. 길게 끝까지 밀면 보관. 다른 곳을 누르면 닫힘 */
  { const m = q('main'), W = 216; let s = null, op = null; const mv = (r, x, t) => { [...r.children].forEach(c => { if (!c.classList.contains('swa')) { c.style.transition = t ? 'transform .18s ease-out' : 'none'; c.style.transform = x ? `translateX(${x}px)` : ''; } }); };
    const shut = () => { const r = op; op = null; if (!r) return; mv(r, 0, 1); setTimeout(() => { if (op !== r && !(s && s.r === r)) r.querySelectorAll('.swa').forEach(x => x.remove()); }, 190); };
    const btns = r => { if (r.querySelector('.swa')) return; const d = document.createElement('div'), v = r.dataset.v; d.className = 'swa'; d.innerHTML = r.classList.contains('arw') ? `<button class="w3" data-act="arcH" aria-label="보관함 줄 숨기기">${ic('nBox')}<span>숨기기</span></button>` : isN(v) ? `<button class="w1" data-act="pfT" data-v="${esc(v)}">${ic('pinI')}<span>${pfd(v) ? '고정 풀기' : '고정'}</span></button><button class="w3" data-act="arc" data-v="${esc(v)}">${ic('nBox')}<span>${inArc(v) ? '꺼내기' : '보관'}</span></button><button class="w2" data-act="rdel" data-v="${esc(v)}">${ic('bin')}<span>지우기</span></button>` : `<button class="w1" data-act="mute" data-v="${esc(v)}">${ic(muted(v) ? 'bell' : 'mute')}<span>${muted(v) ? '알림 켜기' : '알림 끄기'}</span></button><button class="w2" data-act="rdel" data-v="${esc(v)}">${ic('out')}<span>${isG(v) ? groupOf(v) ? '나가기' : '지우기' : friendOf(v) ? '나가기' : '지우기'}</span></button>${isInv(v) ? '' : `<button class="w3" data-act="arc" data-v="${esc(v)}">${ic('nBox')}<span>${inArc(v) ? '꺼내기' : '보관'}</span></button>`}`; r.appendChild(d); };
    const wide = r => 72 * r.querySelectorAll('.swa button').length;
    swRe = () => { const f = o => (view.tab === 'ch' && [...m.querySelectorAll('.rr[data-lp=rmenu],.rr.arw:not(.qtw)')].find(x => x.dataset.v === o.dataset.v)) || null; if (op && !op.isConnected) { op = f(op); if (op) { btns(op); mv(op, -wide(op)); } } if (s && !s.r.isConnected) { const n = f(s.r); if (n) { s.r = n; if (s.k) { btns(n); mv(n, s.p || 0); } } else s = null; } };
    m.addEventListener('touchstart', e => { s = null; const r = e.target.closest('.rr[data-lp=rmenu],.rr.arw:not(.qtw)'), t = e.touches[0]; if (op && op !== r) shut(); if (!K || !r || e.touches.length !== 1 || e.target.closest('.swa') || t.clientX < 24 || (view.pg && view.pg !== 'arc') || !(view.tab === 'ch')) return; s = { r, x: t.clientX, y: t.clientY, k: 0, o: op === r ? -wide(r) : 0 }; }, { passive: true });
    const move = e => { if (!s) return; const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y; if (!s.k) { if (Math.abs(dy) > 10 && Math.abs(dy) * 1.5 > Math.abs(dx)) { s = null; return; } if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return; s.k = 1; off(); btns(s.r); } if (!s.r.isConnected) { s = null; return; } dnAt = Date.now(); if (e.cancelable) e.preventDefault(); s.p = Math.min(0, s.o + dx); mv(s.r, s.p); s.r.classList.toggle('far', s.p < -Math.max(W + 40, s.r.offsetWidth * .72)); };
    const up = e => { const a = s; s = null; if (!a || !a.k || !a.r.isConnected) return; const far = a.r.classList.contains('far'), v = a.r.dataset.v; a.r.classList.remove('far'); if (e.type === 'touchend' && far) { if (a.r.classList.contains('arw')) ACT.arcH(); else if (!isInv(v)) ACT.arc(v); else { op = a.r; mv(a.r, -wide(a.r), 1); } return; } if ((a.p || 0) < (a.o ? a.o + 40 : -50)) { op = a.r; mv(a.r, -wide(a.r), 1); } else { op = a.r; shut(); } }, up1 = e => { up(e); dnUp(); };
    drg(m, move, up1);
    m.addEventListener('click', e => { if (!op) return; const r = op; if (!r.isConnected) { op = null; return; } if (e.target.closest('.swa')) { shut(); return; } e.preventDefault(); e.stopPropagation(); shut(); }, true);
    let pl = null; m.addEventListener('touchstart', e => { pl = K && !view.pg && view.tab === 'ch' && box.arcH && !view.ah && m.scrollTop <= 0 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
    m.addEventListener('touchend', e => { const p = pl, t = e.changedTouches[0]; pl = null; if (p && t && t.clientY - p[1] > 70 && t.clientY - p[1] > Math.abs(t.clientX - p[0]) * 2 && m.scrollTop <= 0 && !view.pg && view.tab === 'ch') { view.ah = 1; paint(); } }, { passive: true }); }
  /* 1.16.0 옆으로 밀어 아래 메뉴 화면 넘기기: 목록 첫 화면에서만. 가로로 움직이는 칸 · 방 줄 · 입력칸 · 왼쪽 끝(뒤로 가기 몸짓)은 뺌 */
  { const m = q('main'); let s = null; const can = e => { if (!K || !st || st.closed || view.pg || view.sel || view.le || e.touches.length !== 1 || root.querySelector('.dlg') || typing()) return false; const t = e.touches[0]; if (t.clientX < 24 || t.clientX > innerWidth - 18 || e.target.closest('input,textarea,select,[data-lp=rmenu],.arw')) return false; for (let n = e.target; n && n !== m; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(n).overflowX)) return false; return true; };
    const put = (x, t) => { const w = q('.w'); if (!w) return; w.style.transition = t ? 'transform .18s ease-out' : 'none'; w.style.transform = x ? `translateX(${x}px)` : ''; };
    m.addEventListener('touchstart', e => { s = can(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), v: view, k: 0 } : null; }, { passive: true });
    const move = e => { if (!s) return; const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y; if (!s.k) { if (Math.abs(dy) > 10 && Math.abs(dy) * 1.5 > Math.abs(dx)) { s = null; return; } if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.5) return; s.k = 1; off(); } if (view !== s.v) { put(0); s = null; return; } if (e.cancelable) e.preventDefault(); const i = TABS.indexOf(view.tab), end = dx > 0 ? i <= 0 : i >= TABS.length - 1; put(end ? dx / 5 : dx * .6); };
    const up = e => { const a = s; s = null; if (!a || !a.k) return; const dx = (e.changedTouches[0] || {}).clientX - a.x, i = TABS.indexOf(view.tab), j = i + (dx < 0 ? 1 : -1), fast = Math.abs(dx) / Math.max(1, Date.now() - a.t) > .35; if (view !== a.v) { put(0); return; } if (e.type === 'touchcancel' || !(Math.abs(dx) > innerWidth / 3 || (Math.abs(dx) >= 60 && fast)) || !TABS[j]) { put(0, 1); return; } put(0); TABS[j] === 'me' ? ACT.set() : ACT.tab(TABS[j]); };
    drg(m, move, up); }
  /* 이모티콘을 눌러도 키보드가 내려가지 않게 */
  root.addEventListener('mousedown', e => { if (e.target.closest('[data-act=emo],[data-act=emoji]')) e.preventDefault(); });
  ['pointerdown', 'keydown'].forEach(t => root.addEventListener(t, () => { touchAt = Date.now(); if (t === 'pointerdown') { const m = q('main'); lowT = m && m.scrollHeight - m.scrollTop - m.clientHeight < 120 ? touchAt : 0; } }, true));
  if (window.visualViewport) { ['resize', 'scroll'].forEach(t => window.visualViewport.addEventListener(t, fit)); ['focusin', 'focusout'].forEach(t => root.addEventListener(t, fitLate)); }
}
/* 1.10.1 키보드가 올라오면 보이는 만큼만 씀: 아이폰은 키보드가 화면을 줄이지 않고 덮어서 입력칸이 뒤에 숨음 */
let kbOn = false, kbAt = 0, fulW = 0, fulH = 0, lowT = 0;   /* kbAt: 입력칸에서 막 손을 뗀 때. 곧바로 되돌리면 누르던 '보내기'가 손가락 밑에서 움직임 */
function fit() {
  const w = window.visualViewport, p = root && q('.p'); if (!w || !p) return; if (!host.isConnected) { if (kbOn) { kbOn = false; q('#kbk').hidden = true; p.style.cssText = ''; p.classList.remove('kb'); } return; }
  if (innerWidth !== fulW) { fulW = innerWidth; fulH = 0; } fulH = Math.max(fulH, innerHeight);   /* 이 너비에서 본 가장 큰 높이 */
  const a = root.activeElement, ty = !!a && a.matches('textarea,select,input:not([type=checkbox]):not([type=file]):not([type=radio])'), m = q('main'), low = m.scrollHeight - m.scrollTop - m.clientHeight < 120 || Date.now() - lowT < 1500, was = p.style.cssText;
  const on = (ty || (kbOn && Date.now() - kbAt < 700)) && w.scale < 1.05 && Math.max(q('#vh').offsetHeight, TCH ? fulH : 0) - w.height > 100, css = on ? `top: ${Math.max(0, Math.round(w.offsetTop))}px; bottom: auto; height: ${Math.round(w.height)}px;` : '';
  if (css !== was) p.style.cssText = css; kbOn = on; const bk = q('#kbk'), fo = q('footer');   /* 반투명한 키보드 뒤로 앱 첫 화면이 비치지 않게 덮음 */
  bk.hidden = !on; if (on) { const c = getComputedStyle(fo.hidden ? p : fo).backgroundColor; bk.style.background = `linear-gradient(${c},${c}),${getComputedStyle(p).getPropertyValue('--bg').trim() || '#e9f2ff'}`; }
  p.classList.toggle('kb', on); if (css !== was) { if (low && view.pg === 'room') m.scrollTop = 1e9; else if (on && m.contains(a)) a.scrollIntoView({ block: 'nearest' }); }
}
const fitLate = e => { if (e.type === 'focusout') kbAt = Date.now(); fit(); [60, 350, 800].forEach(t => setTimeout(fit, t)); };
const dark = () => { if (root) q('.p').classList.toggle('dk', document.documentElement.classList.contains('dark')); };
const flt = () => { if (q('#vl')) { vtDraw(); q('main').scrollTop = 0; return; } const w = (view.q || '').trim(), W = norm(w).split(/\s+/).filter(Boolean); root.querySelectorAll('[data-n]').forEach(x => { const n = norm(x.dataset.n), hit = W.every(v => n.includes(v)); x.hidden = !hit; if (x.dataset.w != null) { const g = x.querySelector('.g'), by = hit && W.length && !W.every(v => x.dataset.t.includes(v)) ? x.dataset.w.split('\n').find(p => W.some(v => { const z = norm(p); return z.includes(v) || z.replace(/\s+/g, '').includes(v) || choS(z).includes(v); })) : ''; if (g) { if (by) g.dataset.by = by; else delete g.dataset.by; } } }); const M = q('.fme'); if (M) M.hidden = !!W.length; const Q = q('.qts'), R = q('.qtw'); if (Q) { Q.hidden = !w || !Q.querySelector('[data-n]:not([hidden])'); if (R) R.hidden = !!w; } const e = q('#none'); if (e) e.hidden = !w || !!root.querySelector('[data-n]:not([hidden])'); };
const srch = (l, v) => `<div class="sc">${ic('find')}<input type="text" id="flt" aria-label="${l}" placeholder="${l}" value="${esc(v || '')}" autocomplete="off"></div>`, NONE = '<p class="m" id="none" hidden style="text-align:center;padding:16px">찾는 것이 없어요</p>';
const dkO = new MutationObserver(dark);
/* 공부방 맨 위에 늘 보이는 안내 */
function pin() {
  const e = q('#pin'), rm = !!K && view.pg === 'room', on = rm && !!st && !st.closed && !view.pinX && !isN(view.k); q('.p').classList.toggle('rm', rm); e.hidden = !on;
  if (on) { const x = ttlOf(view.k) ? '하루 뒤 모두 사라져요 · 남길 자료는 길게 눌러 자료함에 담아 두세요' : '대화방이 없어지면 다운로드하지 않은 자료와 보안 파일이 사라져요'; if (e.dataset.x !== x) { e.dataset.x = x; e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.500 7A2.500 2.500 0 0 1 5 4.500h4l2 2h8A2.500 2.500 0 0 1 21.500 9v8.500A2.500 2.500 0 0 1 19 20H5a2.500 2.500 0 0 1-2.500-2.500z" fill="#f7b500"/><path d="M2.500 10h19v7.500A2.500 2.500 0 0 1 19 20H5a2.500 2.500 0 0 1-2.500-2.500z" fill="#ffd23e"/></svg><span>${x}</span><button data-act="pinX" aria-label="안내 닫기">${ic('x')}</button>`; } }
}
function head(t, back, more, sub, pre) { puCard(1); pin(); q('header').dataset.h = ''; q('header').innerHTML = `${back ? `<button class="i" data-act="back" aria-label="뒤로">${ic('back')}</button>` : ''}${pre || ''}<div class="hd"><h1>${esc(t)}</h1>${sub ? sub[0] === '<' ? sub : `<small>${sub}</small>` : ''}</div><span id="busy" class="m" role="status">${esc(busy)}</span>${more || ''}${K && st && !st.closed ? '' : `<button class="i" data-act="close" aria-label="닫기">${ic('x')}</button>`}`; }
/* 대화방 머리: 얼굴(여럿이면 방 그림) · 이름 · 온라인 또는 몇 명 */
/* 1.17.2 1:1 음성 전화. 걸기 · 받기 신호는 조용한 암호문(kind 'room')에 실어 받는 사람 열쇠로 잠가 보냄.
   앱이 H.callOk 을 넘겨줄 때만 켜짐: true 면 걸 수 있고 false 면 구독 회원 안내. 받기는 누구나. 통화는 늘 대화방 목록이 있는 창(주인)에서: 따로 연 창에서 누르면 그 창에 맡김 */
const callHw = () => !!H.callOk && !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia), callAble = () => !fol && callHw(), callOn = () => !!(window.VaultCall && VaultCall.busy());
const callSee = k => !!K && !!st && !st.other && !st.cached && !st.closed && k !== ME1 && !isInv(k) && (isG(k) ? !!groupOf(k) && groupOf(k).mem.length === 2 : !!friendOf(k)) && people(k).some(f => f.c !== st.code && f.ok && !blkd(f.c)), callIn = k => people(k).some(f => f.c !== st.code && !f.w), callOk = k => !fol && callSee(k) && callIn(k);   /* 확인 표시(kx)는 거는 곳에서만 봄: 여기서 막으면 온 전화가 소리 없이 사라짐 */
const KXD = x => `${x.name}님의 ${KXH} · 새 초대 링크를 부탁해 주세요`, callKx = k => kxOf(people(k).filter(f => f.ok));
/* 전화 화면에 넣을 얼굴 그림 주소 (없으면 '') */
const callFace = k => { const d = document.createElement('div'); d.innerHTML = roomPic(k); const i = d.querySelector('img'); if (i) return i.src; const o = people(k).find(f => f.c !== st.code); if (!o || !d.querySelector('.av')) return ''; if (faceOf(o.c) === 'photo') return (faces.get(o.c) || {}).d || ''; const f = faceOf(o.c); return new URL(H.base + `img/ui/role/${FACE.test(f) ? f : FACE0}.webp`, location.href).href; };
/* 1.18.6 통화 중에 대화방을 닫으면 통화도 끝남: 먼저 묻고, 끊음 신호가 나간 뒤에 닫음. 통화 화면이 맨 위를 덮으므로 묻는 동안만 이 화면을 그 위로 올림 */
let callSn = null, clsQ = 0;
async function endThen(fn) {
  if (!callOn()) { if (fn) fn(); return; } if (clsQ) return; clsQ = 1; const k0 = K, z = host.style.cssText, pe = q('.p'), un = () => { host.style.cssText = z; pe.classList.remove('ovr'); }; host.style.cssText = z + ';position:relative;z-index:2147483600'; pe.classList.add('ovr');
  try { const y = await ask({ title: '통화를 끝낼까요?', text: fn ? '대화방을 닫으면 통화도 끝나요.' : '', ok: '통화 끝내기', no: '계속 통화하기' }); un(); if (!y) return; if (callOn()) { callSn = null; VaultCall.end(); await wait(30); if (callSn) await Promise.race([callSn, wait(3000)]); } if (fn && K === k0) fn(); } finally { clsQ = 0; un(); }
}
/* 1.22.1 비공개 전화인지는 두 가지로만 정함. 어느 쪽이든 모르면 보내지 않고 멈춤 (비공개 전화가 보통 전화로 나가지 않게)
   secD: 그 상대에게 마지막으로 어떻게 걸었는지. 걸기 전에 dialGo 만 적고, 끝난 화면의 [다시 걸기]가 이어 씀. 온 전화로는 안 바뀜
   secM: 전화 번호 → 1 보안 · 0 보통. 처음 정한 것이 끝까지 감 · curC: 지금(마지막) 통화 · inC: 지금 넘기고 있는 신호 · svM: 상대가 빠른 길을 아는 전화 */
const secM = new Map(), secD = new Map(), svM = new Set(), kxS = new Set(); let dP = '', dPn = 0, dPt = 0, dK = '', outC = '', outA = '', cvD = '', curC = null, mayC = null, inC = null, sigM = 0, sigL = null;   /* sigL: 신호를 물어본 연결. 연결이 바뀌면(끊긴 사이 온 것이 있을 수 있음) 한 번 더 물어봄 */
const put1 = (s, v) => { if (s.size > 60) s.clear(); s.add(v); }, secSet = (id, on) => { if (!secM.has(id)) { if (secM.size > 300) for (const x of secM.keys()) if (!(curC && curC.id === x) && !(mayC && mayC.id === x)) { secM.delete(x); break; } secM.set(id, on ? 1 : 0); } return secM.get(id); };
/* 통화 화면이 비공개 전화를 아는지(0.8.0 부터): 1 앎 · 0 모름 · 2 아직 안 불러옴 */
const cvN = () => { if (!callHw()) return 0; const w = window.VaultCall; if (!w) return 2; const n = String(w.ver || '').split('.').map(x => parseInt(x, 10) || 0); return n[0] > 0 || n[1] >= 8 ? 1 : 0; };
/* 통화 줄을 남기지 않을 전화인지: 번호로 봄. 어느 통화인지 가릴 수 없으면 남기지 않는 쪽 */
const secN = (k, o) => { if (srOf(k)) return true; if (o && o.sec != null) return !!o.sec; if (inC) return secM.get(inC.id) !== 0; const c = curC && curC.k === k ? curC : null; if (mayC && mayC.k === k && (!c || secM.get(mayC.id) !== 0)) return secM.get(mayC.id) !== 0; return c ? secM.get(c.id) !== 0 : secD.get(k) === 1; };
/* 1.22.2 '통화 중'이라고 답한 보통 전화도 못 받은 줄을 남김 (통화 화면은 남기지 않음). 전화 하나에 한 번 */
const missN = (k, id, at) => { if (srOf(k) || !id || kxS.has(id)) return; put1(kxS, id); const k0 = K; note(k, '📞 못 받은 음성 통화', at).then(() => { if (K !== k0) return; if (view.pg === 'room' && view.k === k) paintLog(); else soft(); }).catch(() => { }); };
/* 1.22.4 통화 출입증을 미리 받아 둠 (전화 파일 0.8.8 부터. 아직 쓸 수 있는 것이 있으면 전화 파일이 아무것도 안 함).
   출입증은 한 사람 하루 20번이고 앱을 새로 켜면 다시 받아야 함 → 방 · 친구 화면을 열어서 받는 것은 이 기기에서 하루 세 번까지, 앱을 켠 동안 3시간에 한 번. 전화가 실제로 온 때(now)는 언제나 */
let prA = 0, prV = 0; const PR_KEY = 'mnm-pr';
function callPrep(now, k) {   /* k: 걸 방 (전화 0.8.8 은 그 방의 최대 시간만큼 남은 출입증이면 다시 안 받음) */
  try {
    if (!H || !H.ok() || fol || !callHw() || (!window.VaultCall && !now && !callP)) return; const t = Date.now(); if (now ? t - prA < 5000 : prV && t - prV < 108e5) return;
    const tk = () => { try { return localStorage.getItem('mnm-call-tk') || ''; } catch (e) { return ''; } }, go1 = () => { try { if (typeof VaultCall.prep !== 'function') return; const a = tk(); Promise.resolve(VaultCall.prep(k)).then(() => { const b = tk(); if (now || !b || a === b) return; const d = new Date().toDateString(); let p = null; try { p = JSON.parse(localStorage.getItem(PR_KEY) || 'null'); } catch (e) { } localStorage.setItem(PR_KEY, JSON.stringify({ d, n: (p && p.d === d ? +p.n || 0 : 0) + 1 })); }).catch(() => { }); } catch (e) { } };
    if (now) prA = t; else { if (window.VaultCall && typeof VaultCall.prep !== 'function') return; prV = t; if (t - prA < 108e5 && prA) return; const d = new Date().toDateString(); let p = null; try { p = JSON.parse(localStorage.getItem(PR_KEY) || 'null'); } catch (e) { } const n = p && p.d === d ? +p.n || 0 : 0; if (n >= 3) return; }   /* 1.24.0 새로 받은 때만 셈 (위의 go1) */
    if (window.VaultCall) go1(); else callMod().then(go1).catch(() => { });
  } catch (e) { }
}
/* 고침 33 [글 남기기]: 그 대화방을 열고 글 쓰는 칸에 커서를 둠. 누른 처리 안에서 바로 커서를 둬야 휴대폰 글자판이 올라옴 */
const callWr = k => { if (!K || !st || !(isG(k) ? groupOf(k) : friendOf(k))) return; if (!host || !host.isConnected) V.open('ch'); if (!K || !root) return; if (!(view.pg === 'room' && view.k === k)) ACT.room(k); const f = () => { const e = root && view.pg === 'room' && view.k === k && q('#txt'); if (e) e.focus(); return !!e; }; if (!f()) setTimeout(f, 300); };
let callP = null, callAt = 0, callQ = Promise.resolve(); const ringM = new Map();   /* 통화 번호 → 그 신호의 번호표 앞부분 */
function callMod() {
  return callP = callP || loadJs('vault-call.js', () => !!window.VaultCall).then(() => VaultCall.attach({ ringStop: 1, hush: hushIn, ...(H.callTell ? { tell: () => H.callTell() } : {}), write: k => callWr(k), quiet: k => !!(K && box) && (dkQ(box.pu) || muted(k) || (!!box.nc[k] && !seeNow())), alive: ms => lAlive(ms), sec: k => !!srOf(k), ringIs: (rid, id) => !!rid && (ringM.get(id) || []).includes(String(rid).slice(0, 16)), ok: callOk, name: k => rmN(k), face: callFace, now: now1,
    max: () => (H.callMax && +H.callMax()) || 180,
    send: async (k, sig, ring, o) => { const k0 = K; if (!k0) throw new Error('x'); if (sig.t === 'oth' && !otM.has(sig.id)) return;   /* 1.22.4 옛 화면이 건 전화에는 안 보냄 */ if (sig.t === 'bye' && dP === k && (outC !== sig.id || (curC && curC.id === sig.id))) { dPn++; dP = ''; }   /* 1.22.3 거는 중에 끊음 → 바로 다시 걸 수 있게 */ await ready(); if (K !== k0) throw new Error('x'); if (sig.t === 'bye' && ring === 2 && outC && outC !== sig.id) { const c = VaultCall.cur ? VaultCall.cur() : callOn() ? curC : null, w = z => (people(z).find(f => f.c !== st.code) || {}).c; if (c && c.id !== sig.id && c.dir !== 'in' && !/^(end|err)$/.test(c.st || '') && w(c.k) && w(c.k) === w(k)) ring = 0; }   /* 1.22.4 같은 사람에게 건 다른 전화가 정말 살아 있을 때만 */   /* 1.22.3 서버는 벨을 사람으로만 멈춤 → 앞 전화의 늦은 끊음이 새 전화의 벨을 멈추지 않게 */ if (sig.t === 'busy') { if (mayC && mayC.id === sig.id) mayC = null; if (secM.get(sig.id) === 0 && !(o && o.sec)) missN(k, sig.id); } else if (!/^(bye|rej|oth)$/.test(sig.t)) {   /* 1.22.4 oth(다른 통화 중)는 아직 받지 않은 전화 */ curC = { k, id: sig.id }; mayC = null; if (sig.t === 'off') outC = sig.id; }
      if (!srOf(k)) { if (sig.t === 'off') { if (!secM.has(sig.id) && !(o && o.sec != null) && !secD.has(k)) throw new Error('전화를 걸지 못했어요 · 다시 걸어 주세요'); secD.set(k, secSet(sig.id, o && o.sec != null ? !!o.sec : secD.get(k) === 1)); } else if (!secM.has(sig.id)) { if (!(o && o.sec != null)) throw new Error('통화를 이어 가지 못했어요'); secSet(sig.id, o.sec); } }
      const sr = sigOn(k), n110 = verOk(1, 10, 0), sc = !srOf(k) && (secM.get(sig.id) === 1 || !!(o && o.sec)); if (sc && (!n110 || (sig.t === 'off' && cvN() !== 1))) throw new Error('지금은 비공개 전화를 걸 수 없어요 · 잠시 뒤 다시 해 주세요');
      /* 1.22.0 일반 대화방 · 친구 전화도 '받음 · 연결 정보'는 적지 않는 빠른 길로 (서버 1.10.0 이고, 상대가 그 길을 안다고 sv 로 알려 준 전화만). 걸기 · 끊기 · 거절은 부재중 전화를 남겨야 하므로 전 그대로 */
      const q = !sr && !sc && !ring && n110 && svM.has(sig.id) && /^(ans|rv|ice|rsq|rst|rsa|hold|oth)$/.test(sig.t);
      const x = { kind: 'room', text: JSON.stringify({ call: sig, ...(n110 ? { sv: 1 } : {}), ...(sig.t === 'off' ? { ot: 1 } : {}), ...(sc ? { sc: 1 } : {}), ...(sr || sc || q ? {} : ownR(k)) }), ring: ring === 2 ? 2 : ring ? 1 : 0, sg: sr || sc || q ? 1 : 0, ...(sc ? { sc: 1 } : {}) };
      if (q) { let done = 0; try { await sendOne(x, k, 0, () => { }); done = 1; } catch (e) { if (isNet(e) || K !== k0) throw e; } if (done && (sig.t !== 'ans' || !st.devs || st.devs.length < 2)) { if (sig.t === 'ans') ct1('ans 보냄 (빠른 길)'); return; } x.sg = 0; x.text = JSON.stringify({ call: sig, sv: 1, ...ownR(k) }); }   /* 받음은 내 다른 기기(옛 앱일 수 있음)도 알아야 하므로 기기가 여럿이면 두 길로. 통화 화면은 같은 신호를 한 번만 씀 */ if (x.ring === 1 && sig.id) { x.rt = b64u(new Uint8Array(await SC.digest('SHA-256', te.encode('rt|' + sig.id)))).slice(0, 16); if (K !== k0) throw new Error('x'); }   /* 1.18.10 같은 전화를 다시 보냈을 때 벨이 두 번 울리지 않게: 전화마다 다른, 뜻 없는 표시 (서버 1.9.4) */
      if (x.ring === 1) rgO = { k, sc, s: sig.id, x: [...(rgO && rgO.s === sig.id ? rgO.x : []), x].slice(-4), at: Date.now(), a: k0 }; else if (rgO && rgO.s === sig.id) rgO = null; const T = !sc && !srOf(k) && /^(off|ans)$/.test(sig.t); if (T) ct1(sig.t + ' 보내기 시작'); const sn = sendOne(x, k, 0, () => { }); callSn = sn.catch(() => { }); await sn; if (T) ct1(sig.t + ' 보냄'); },
    note: async (k, t, o) => { const at = callAt; if (!K || fol) return; if (secN(k, o)) { const a = Math.max(sigA, sigM); if (a && (sigOn(k) || verOk(1, 10, 0))) H.call({ op: 'sigx', r: isG(k) ? k : '', a }).catch(() => { }); return; } await note(k, t, at);   /* 1.18.3 보안 대화방은 통화 줄을 아예 안 그림 (오너 결정) */ if (view.pg === 'room' && view.k === k) paintLog(); else soft(); } })).then(x => { cvSay(); if (VaultCall.srvUp || VaultCall.srvNone) seeing(); return x; }).catch(e => { callP = null; throw e; });
}
/* 1.18.1 상대가 꺼진 앱의 받기 화면에서 [거절]: 서버가 전화 신호 번호로 알려 줌 → 지금 울리는 바로 그 전화만 끝내고, 상대의 다른 기기도 멈추게 끊음 신호를 보냄. 이미 받은 전화는 건드리지 않음 */
let rgO = null;
/* 1.22.1 서로 동시에 걸었을 때: 통화 화면은 번호가 큰 전화를 살리고 다른 쪽은 저절로 받음 → 비공개 전화가 보통 전화로 바뀔 수 있음. 한쪽이 보안이면 늘 비공개 전화를 살림
   내가 보안으로 거는 중에 온 보통 전화 → '통화 중'으로 답함 (1) · 내가 보통으로 거는 중에 온 비공개 전화 → 내 것이 끝날 때까지 들고 있다가 울림 (2) */
const glare = (k, id, sc) => { if (!callOn() || srOf(k) || (curC && curC.id === id) || (dP !== k && VaultCall.st && VaultCall.st() === 'err')) return 0;   /* 1.22.4 못 건 전화의 안내만 떠 있으면 바로 울림 */ const vc = VaultCall.cur && VaultCall.cur(); if (vc && vc.k === k && vc.dir === 'out' && vc.st === 'out' && vc.id !== outA && !vc.sec === !!sc) return sc ? 2 : 1;   /* 1.22.3 신호가 나가기 전([다시 걸기] 포함)에도 지금 거는 전화의 종류로 */
  if (sc && !vc && !curC && !dP && dK === k && secD.get(k) === 0 && VaultCall.st && VaultCall.st() === 'out') return 2; const my = v => secD.get(k) === v && (dP === k || (curC ? curC.k === k && secM.get(curC.id) === v : v === 1 && (VaultCall.cur ? (VaultCall.cur() || {}).k === k : dK === k) && !(VaultCall.st && VaultCall.st() === 'err'))); if (!sc) return my(1) ? 1 : 0; return my(0) && (dP === k || (curC && curC.id === outC && outA !== outC)) ? 2 : 0; };
/* 이 기기가 비공개 전화를 아는지 서버에 알림: 실시간 연결이 막힌 곳에서도 닿게 보통 부름으로. 통화 파일을 불러온 뒤 한 번 */
async function cvSay() { const k0 = K; if (!k0 || cvD === k0.acc || cvN() === 2 || !verOk(1, 10, 1) || !st || st.cached || st.other || st.closed) return; try { await H.call({ op: 'n', cv: cvN() }); if (K === k0) cvD = k0.acc; } catch (e) { } }
/* 다시 걸어도 되지 않는 까닭: 통화 화면이 [다시 걸기]를 감춤 */
const errNo = m => Object.assign(new Error(m), { no: 1 });
/* 거는 곳은 여기 하나. 비공개 전화면 '걸기' 신호부터 보안으로 */
async function dialGo(k, s) {
  if (s && cvN() !== 1) throw errNo('앱을 업데이트하면 비공개 전화를 걸 수 있어요'); if (dP && (callOn() || Date.now() - dPt < 5000)) throw new Error('이미 전화를 걸고 있어요');   /* 1.22.2 잇따라 누르면 뒤의 것이 앞 전화의 보안 여부를 바꾸지 않게 */
  const h = secD.has(k), w = secD.get(k), n = ++dPn; dP = dK = k; dPt = Date.now(); secD.set(k, s ? 1 : 0); if (!callOn()) curC = null;
  try { if (s) await Promise.race([cvSay(), wait(2500)]); return await VaultCall.start(k, { sec: s ? 1 : 0 }); } catch (e) { if (n === dPn) { if (h) secD.set(k, w); else secD.delete(k); } throw e; } finally { if (n === dPn) dP = ''; }   /* 걸리지 않았으면 앞의 전화 것으로 되돌림: 남아 있는 [다시 걸기]가 달라지지 않게 */
}
/* 1.22.4 상대 휴대폰이 다른 통화 중(앱이 꺼져 있어 서버가 알려 줌): 지금 걸고 있는 그 전화일 때만 통화 화면에 넘김. 전화는 끊지 않고 그대로 기다림 */
const otM = new Set();
/* 1.25.0 받는 기기가 벨을 띄웠음(1) · 띄우면 알려 줄 기기들이라 기다려도 됨(0): 전화 파일이 srvUp 을 알 때만 */
function ringUp(id, on) { const g = rgO; if (!g || !id || !g.x.some(y => y.sid === id) || g.a !== K || Date.now() - g.at > 60000 || !callOn() || !VaultCall.srvUp) return; const c = VaultCall.cur && VaultCall.cur(); if (c && (c.id !== g.s || c.st !== 'out')) return; try { VaultCall.srvUp(g.s, on); } catch (e) { } }
/* 고침 33: 상대에게 벨을 울릴 수 있는 기기가 하나도 없음. 전화 파일이 srvNone 을 알 때만 */
function ringNone(id) { const g = rgO; if (!g || !id || !g.x.some(y => y.sid === id) || g.a !== K || Date.now() - g.at > 60000 || g.sc || srOf(g.k) || !callOn() || !VaultCall.srvNone) return; const c = VaultCall.cur && VaultCall.cur(); if (c && (c.id !== g.s || c.st !== 'out')) return; try { VaultCall.srvNone(g.s); } catch (e) { } }
function ringOth(id) { const g = rgO; if (!g || !id || !g.x.some(y => y.sid === id) || g.a !== K || Date.now() - g.at > 60000 || !callOn()) return; const c = VaultCall.cur && VaultCall.cur(); if (c && (c.id !== g.s || c.st !== 'out')) return; VaultCall.signal({ k: g.k, from: '', me: false, at: now1(), sig: { v: 1, t: 'oth', id: g.s }, ...(g.sc || srOf(g.k) ? { sec: 1 } : {}) }).catch(() => { }); }
function ringNo(id) { const g = rgO; if (!g || !id || !g.x.some(y => y.sid === id) || g.a !== K || Date.now() - g.at > 60000 || !callOn()) return; rgO = null; if (VaultCall.srvRej) VaultCall.srvRej(g.s); else VaultCall.signal({ k: g.k, from: '', me: false, at: now1(), sig: { v: 1, t: 'rej', id: g.s } }).catch(() => { }); sendOne({ kind: 'room', text: JSON.stringify({ call: { v: 1, t: 'bye', id: g.s }, ...(g.sc ? { sc: 1 } : ownR(g.k)) }), ring: 2, ...(g.sc ? { sg: 1, sc: 1 } : {}) }, g.k, 0, () => { }).catch(() => { }); }
/* 1.18.2 보안 대화방의 전화는 기록을 남기지 않음 (서버 1.9.2). 신호는 서버 저장소에 안 적히고 45초 안에 버려짐. 휴대폰에도 '음성 통화' 줄을 적지도 그리지도 않음 */
const sigOn = k => srOf(k) && verOk(1, 9, 2);
let sigA = 0, sigR = 0, sigK = null; const sigSeen = new Set(); let sigT = 0;   /* 신호를 마지막으로 받아 온 때 */
async function sigIn(z, k0, ps) { sigT = Date.now(); if (!ps && z.now < sigA - 60000) sigA = 0; for (const m of z.L || []) { if (!ps) sigA = Math.max(sigA, +m.at || 0); sigM = Math.max(sigM, +m.at || 0); if (sigSeen.has(m.id) || (!srOf(m.r) && !verOk(1, 10, 0))) continue; if (sigSeen.size > 300) sigSeen.clear(); sigSeen.add(m.id); try { await receive(Object.assign(m, { sg: 1 }), () => K === k0); } catch (e) { if (ps) sigSeen.delete(m.id); } if (K !== k0) return; } }
/* 1.22.0 서버가 신호를 알리면서 내용도 함께 실어 줌 → 다시 묻지 않고 바로 씀. 못 쓸 때는 0 → 전처럼 물어봄 */
let psQ = Promise.resolve();
function sigPush(m) { if (!m || typeof m !== 'object' || !K || !st || !st.rooms || st.cached || st.other || st.closed || fol || !callAble() || !verOk(1, 10, 0)) return 0; const k0 = K; if (sigK !== k0) return 0; psQ = psQ.then(() => K === k0 ? sigIn({ L: [m] }, k0, 1) : 0).catch(() => { }); return 1; }
/* 1.18.3 휴대폰 받기 화면에서 [받기] 를 누르고 돌아온 때: 잠든 사이 죽은 연결을 기다리지 않고 새 길로 전화 신호를 바로 받아 옴 (보안 대화방의 신호는 45초 뒤 없어짐). 이미 화면에 떠 있으면 할 일이 없음 */
let rpR = 0, ctH = 0; /* 1.24.1 비공개 전화 · 보안 대화방 전화가 오면 그때까지 적은 때를 지우고 1분 동안 안 적음 */ const ctL = [], ctHid = () => { ctL.length = 0; ctH = Date.now() + 60000; }, ct1 = n => { if (Date.now() < ctH) return; ctL.push([Date.now(), n]); if (ctL.length > 40) ctL.shift(); };   /* 받기까지의 단계별 때: 기억에만 둠 (Vault.callT) */
const prSoon = async () => { for (let i = 0; i < 750 && !(H && H.ok() && callHw()); i++) await wait(60); callPrep(1); };
async function ringPull() {
  if (rpR) return; rpR = 1; prSoon().catch(() => { }); try { if (ls && Date.now() - lrx > 3000) ls.mnmEnd();   /* 답(ans)도 새 연결로 감 */
   
    for (const t0 = Date.now(); Date.now() - t0 < 25000 && !callOn();) { if (K && st && st.rooms && !st.cached && !st.other && !st.closed && !fol && callAble() && verOk(1, 9, 2) && (verOk(1, 10, 0) || st.rooms.some(g => g.s))) { const k0 = K; if (sigK !== k0) { sigK = k0; sigA = 0; sigSeen.clear(); } try { const z = await H.call({ op: 'sigs', a: sigA, hq: 1 }); if (K === k0) await sigIn(z, k0); } catch (e) { } await callQ; } if (!callOn()) await wait(K ? 700 : 150); } } finally { rpR = 0; }
}
let sigP = null; function sigGet() { if (sigR) { sigR = 2; return sigP; } return (sigP = sigG1()); }   /* 답 1 = 이번에 제대로 읽음 */
async function sigG1() {
  if (!K || !st || !st.rooms || st.other || st.closed || fol || !callAble()) return 0; sigR = 1; sigL = ls; const k0 = K; if (sigK !== k0) { sigK = k0; sigA = 0; sigSeen.clear(); }
  try { do { sigR = 1; const z = await H.call({ op: 'sigs', a: sigA }); if (K !== k0) return 0; await sigIn(z, k0); if (K !== k0) return 0; } while (sigR === 2); return 1; } catch (e) { return 0; } finally { sigR = 0; }
}
/* 1.22.1 확인 표시가 다른 분의 전화: 울리지 않되, 전화가 왔던 것과 까닭을 남김. 비공개 전화 · 보안 대화방은 줄을 안 남기고 지금 화면에만 알림 */
async function kxCall(k, m, sig, sc) {
  if (kxS.has(sig.id)) return; put1(kxS, sig.id); const k0 = K; if (sc || srOf(k)) { if (now1() - m.at < 45000) toast('확인 표시가 초대 링크와 다른 분의 전화라 울리지 않았어요'); return; }
  await note(k, '📞 못 받은 음성 통화', m.at); if (K !== k0) return; await note(k, '확인 표시가 초대 링크와 달라서 전화를 울리지 않았어요 · 새 초대 링크를 부탁해 주세요', m.at); if (K !== k0) return; if (view.pg === 'room' && view.k === k) paintLog(); else soft();
}
/* 늦게 받은 부재중은 전화가 온 때로 적음 */
function callSig(k, m, me, sig, y, n = 0) {   /* n: 같은 신호를 다시 다룬 횟수 */ if (!callAble() || !sig || typeof sig !== 'object') return; if (!me && blkd(m.f)) return; const sc = !!(m.sg && y && y.sc === 1 && !srOf(k)); if (sig.p && !sc && !srOf(k) && sig.t === 'off') { sig = { ...sig }; delete sig.p; }   /* 1.22.2 보통 전화가 '비공개 전화'인 척해 줄을 안 남기지 못하게 */ if (y && y.sc === 1 && !m.sg && !srOf(k)) return;   /* 1.22.1 비공개 전화 신호가 적는 길로 오면 (서버가 옮겨 담음) 버림: 보통 전화처럼 이름이 뜨고 줄이 남지 않게 */ if (m.sg && !sc && !srOf(k) && /^(off|bye|rej)$/.test(sig.t)) return;   /* 1.22.0 기록을 남겨야 하는 신호가 적지 않는 길로 오면 버림 */ if (!me && y && y.sv === 1 && typeof sig.id === 'string') put1(svM, sig.id); if (!me && y && y.ot === 1 && sig.t === 'off' && typeof sig.id === 'string') put1(otM, sig.id);
  if (!me && sig.t === 'off') {
    if (verOk(1, 10, 1) && m.c !== 1 && (m.sg || (m.cb && m.at > m.cb + 3000))) return;   /* 1.22.1 서버가 '걸기'로 확인하고 센 전화만 울림. 서버가 다시 켜지기 전에 온 글(cb)은 알 수 없으므로 전처럼 */
    if (kxOf(people(k).filter(f => f.ok))) { if (m.sg && seeNow()) H.call({ op: 'sigk', id: m.id }).catch(() => { }); kxCall(k, m, sig, sc).catch(() => { }); return; }
  }   /* 차단한 사람의 전화는 울리지 않음 */
  if (!me && (sc || srOf(k)) && sig.t === 'off') ctHid(); if (!me && !sc && !srOf(k) && /^(off|ans)$/.test(sig.t)) ct1(sig.t + ' 받음'); if (me && sig.t === 'oth') return; if (rgO && rgO.s === sig.id && sig.t !== 'oth') rgO = null;   /* 상대가 답함 · oth 는 아직 답이 아님(뒤에 거절이 올 수 있음) */ if (!n && (m.sg || (verOk(1, 10, 5) && now1() - m.at < 45000)) && !me && sig.t === 'off' && seeNow()) H.call({ op: 'sigk', id: m.id }).catch(() => { });   /* 화면에 띄웠음 → 구글 · 애플 벨이 필요 없음 */ if (!n && fols && !me && sig.t === 'off' && now1() - m.at < 45000 && callOk(k)) toW({ t: 'tc', n: sc ? '비공개 전화' : rmN(k), h: K.acc }); const k0 = K; callQ = callQ.then(callMod).then(async () => {   /* 받은 차례대로 하나씩: '끊음'이 '전화 옴'을 앞지르면 끝난 전화가 울림 */
    if (sig.t === 'off' && !me && m.id) { const h = b64u(new Uint8Array(await SC.digest('SHA-256', te.encode('ring|' + m.id))).slice(0, 12)); if (ringM.size > 20) ringM.clear(); ringM.set(sig.id, [...(ringM.get(sig.id) || []), h].slice(-6)); } if (K !== k0) return; if (sc && sig.t === 'off' && cvN() !== 1) return;   /* 비공개 전화를 모르는 통화 화면이면 이름이 뜨므로 띄우지 않음 */ if (!me && sig.t === 'ans' && typeof sig.id === 'string') outA = sig.id;
    if (!me && sig.t === 'off' && typeof sig.id === 'string' && now1() - m.at < 55000) { const gl = n < 6 ? glare(k, sig.id, sc) : 0;   /* 1.22.4 끝없이 되풀이하지 않게 */ if (gl === 1) { sendOne({ kind: 'room', text: JSON.stringify({ call: { v: 1, t: 'busy', id: sig.id }, ...(verOk(1, 10, 0) ? { sv: 1 } : {}), ...ownR(k) }), ring: 0 }, k, 0, () => { }).catch(() => { }); missN(k, sig.id, m.at); return; } if (gl === 2) { (async () => { const on = () => callOn() && !(VaultCall.st && VaultCall.st() === 'err'); do await wait(200); while (K === k0 && on() && now1() - m.at < 42000); if (K === k0 && !on() && now1() - m.at < 42000) callSig(k, m, me, sig, y, n + 1); })(); return; } }
    callAt = me || now1() - m.at < 45000 ? 0 : m.at; if (sig.t === 'off' && typeof sig.id === 'string') { secSet(sig.id, sc); if (!me) mayC = { k, id: sig.id }; } inC = { k, id: sig.id }; const on0 = callOn() && !(VaultCall.st && VaultCall.st() === 'err'); try { VaultCall.signal({ k, from: m.f, me, at: m.at, sig, ...(sc || srOf(k) ? { sec: 1 } : {}) }).catch(() => { }); if (sig.t === 'off' && mayC && (!on0 || curC)) { if (!on0 && callOn()) curC = mayC; mayC = null; }   /* 1.22.2 통화 중에 온 다른 걸기가 지금 통화의 줄을 바꾸지 않게 */ } finally { callAt = 0; inC = null; } }).catch(() => { }); }
/* 1.24.0 나와의 관계. '' 이면 친구 추가를 할 수 있음 · me 나 · blk 내가 차단 · on 친구 · out 내가 신청 · in 상대가 신청 · kn 상대가 '아는 사이예요' · off 아직 안 들어왔거나 지금 쓸 수 없음
   나를 차단한 사람은 따로 가리지 않음: 단추가 없으면 차단당한 것을 알게 됨 (신청해도 서버가 그 사람에게 알리지 않음) */
/* 1.25.0 같은 대화방 사람을 바로 친구로 추가하는 때인지: 서버가 스위치 값(fa)을 줄 때부터 (2027-01-03 0시, 서버 시계) */
const faOn = () => !!st && st.fa != null;
const relOf = (c, m) => { if (c === st.code) return 'me'; if (blkd(c)) return 'blk'; const f = st.friends.find(x => x.c === c); if (f) return f.st === 'in' && f.kn ? 'kn' : f.st; return (m ? [m] : memOf(c)).some(x => !x.w && x.ok) ? '' : 'off'; };
const relH = (c, name, m, big) => { const v = relOf(c, m), d = st.other || st.cached ? ' disabled' : '', b = (a, t, k) => `<button class="${k}" data-act="${a}" data-v="${esc(c)}" aria-label="${esc(name)}: ${t}"${d}>${t}</button>`;
  if (v === 'in' || v === 'kn') return `<div class="r mrq">${big ? `<span class="g">${v === 'kn' ? '아는 사이라고 해요' : '나에게 친구 요청을 보냈어요'}</span>` : ''}${b('ok', v === 'kn' ? '맞아요' : '허락', 'a')}${b('no', v === 'kn' ? '모르는 분' : '거절', '')}</div>`;
  if (v === 'out') return big ? `<div class="r"><span class="g">허락을 기다리는 중</span>${b('no', '요청 취소', '')}</div>` : '<small class="mrw">허락을 기다리는 중</small>'; if (v === 'blk') return big ? '' : '<small class="mrw">차단함</small>';
  return v ? '' : big ? `<button class="a" data-act="addC" data-v="${esc(c)}"${d}>${faOn() ? '친구 추가' : '친구 요청 보내기'}</button>` : b('addC', '친구 추가', 't'); };
const memT = (g, m) => `${av(m.name, m.c)}<span class="g"><span class="dgn"><b>${esc(m.name)}${m.c === st.code ? ' <small>나</small>' : ''}</b>${m.c === st.code ? '' : dgH(m.c)}</span>${m.c === g.own ? '<small>방장</small>' : ''}${m.c === st.code ? '' : m.w ? '<small>초대함 · 아직 안 들어왔어요</small>' : m.pk && !m.ok ? '<small>지금은 대화방을 쓸 수 없는 상태예요</small>' : seenLine(m.c)}</span>`;
const memA = (g, m) => [m.name, m.c === g.own ? '방장' : '', m.w ? '아직 안 들어왔어요' : m.pk && !m.ok ? '지금은 쓸 수 없는 상태' : seenT(m.c), dgOf(m.c) ? dgOf(m.c) + '촌' : '', { on: '친구', out: '허락을 기다리는 중', in: '나에게 친구 요청을 보냄', kn: '아는 사이라고 함', blk: '차단함' }[relOf(m.c, m)] || ''].filter(Boolean).join(', ') + ' · 정보 보기';
let memV = null, memS = '';
/* 목록만 다시 그림: 적던 찾기 글자 · 굴린 자리 · 초점은 그대로 */
function memD() {
  const g = groupOf(view.k), e = q('#mls'); if (!g || !e) return; const v = (view.mq || '').trim().toLowerCase(), n = g.mem.length, on = g.on != null ? g.on > 1 ? g.on : 0 : 0, mx = Math.floor(+st.roomMax) || 20, sub = `${n}명${on ? ` · ${on}명 온라인` : ''}`, hs = q('header .hd small'); if (hs) hs.textContent = sub;
  const L = v ? g.mem.filter(m => (m.name + ' ' + choA(m.name)).toLowerCase().includes(v)) : g.mem, h = L.map(m => { const x = m.c === st.code ? '' : relH(m.c, m.name, m); return m.pk ? `<div class="rr mr${x.startsWith('<div') ? ' mr2' : ''}"><button class="rw" data-act="friend" data-v="${esc(m.c)}" aria-label="${esc(memA(g, m))}">${memT(g, m)}</button>${x}</div>` : `<div class="rw">${memT(g, m)}</div>`; }).join('') || '<p class="m" style="text-align:center;padding:16px">찾는 이름이 없어요</p>';
  q('#mst').textContent = n < mx ? `${mx}명 중 ${n}명 · ${mx - n}명 더 들어올 수 있어요` : `${mx}명 중 ${n}명 · 자리가 모두 찼어요`; if (h === memS && e.firstChild) return; memS = h;
  const m = q('main'), y = m.scrollTop, a = root.activeElement, k = a && e.contains(a) ? [a.dataset.act, a.dataset.v] : null; e.innerHTML = h; m.scrollTop = y;
  if (k) { const B = [...e.querySelectorAll('button')].filter(b => b.dataset.v === k[1] && !b.disabled), b = B.find(b => b.dataset.act === k[0]) || B[0]; if (b) b.focus({ preventScroll: true }); }
}
const frW = () => new Set(st && st.friends ? st.friends.filter(f => f.st === 'out').map(f => f.c) : []);
/* 새 소식이 왔을 때 (이름 · 입장 · 온라인 · 관계 · 방장이 바뀐 것만 다시 그림) */
function frUp() { if (!K || !st || st.closed || view.pg !== 'friend' || view.rl == null || (relOf(view.c) === view.rl && !!(st.other || st.cached) === view.rd) || q('.dlg')) return; if (dnAt && Date.now() - dnAt < 3000) { dnW = 1; return; } const o = view.rl, y = q('main').scrollTop; paint(); q('main').scrollTop = y; if (o === 'out' && relOf(view.c) === 'on') toast('친구가 됐어요'); }
let memW = null; function memUp() { if (!K || !st || st.closed || view.pg !== 'mem') return; if (dnAt && Date.now() - dnAt < 3000) { dnW = 1; return; }   /* 손가락을 댄 사이에 줄이 밀려 다른 사람이 눌리지 않게 */ if (!groupOf(view.k)) { paint(); return; } const J = memW ? st.friends.filter(f => f.st === 'on' && memW.has(f.c)) : []; memW = frW(); memD(); if (J.length) toast(`${nmL(J.map(f => f.name), 2)}님과 친구가 됐어요`); }
function roomHead() {
  if (isN(view.k)) { const k = view.k, nm = myNm(k), sub = `<small>${busy ? esc(busy) : isMs(k) ? '🔒 자료함과 함께 잠겨요' : '나만 봐요'}</small>`, h = nm + sub, e = q('header'); if (e.dataset.h === h) { pin(); return; } head(nm, 2, `<button class="i" data-act="find" aria-label="글 · 자료 찾기">${ic('find')}</button><button class="i" data-act="info" aria-label="대화방 정보">${ic('dots')}</button>`, sub, roomPic(k)); q('header').dataset.h = h; return; }
  if (callSee(view.k)) callPrep(0, view.k);
  const k = view.k, g = isG(k) && groupOf(k), f = !isG(k) && friendOf(k), pre = roomPic(k), tw = g && g.mem.length === 2 && g.mem.find(m => m.c !== st.code), ln = tw ? tw.w ? '<small class="on x"><i></i>아직 안 들어왔어요</small>' : seenLine(tw.c) : '', nOn = g && !tw ? g.on != null ? g.on > 1 ? g.on : 0 : g.mem.filter(m => m.c !== st.code && isOn(m.c)).length : 0, wb = winOk(k) ? `<button class="i" data-act="winO" data-v="${esc(k)}" aria-label="새 창으로 열기" title="새 창으로 열기">${ic('win')}</button>` : '', sub0 = busy ? `<small>${esc(busy)}</small>` : g ? ln ? srOf(k) ? ln.replace('</small>', '<span class="sm1"> · 🔒 보안</span></small>') : ln : `<small class="pp">${ic('two')}${g.mem.length}명${nOn ? ` · ${nOn}명 온라인` : ''}${srOf(k) ? '<span class="sm1"> · 🔒 보안</span>' : ''}</small>` : f ? seenLine(k) : '', more = `${wb}${callHw() && callSee(k) ? `<button class="i" data-act="call" aria-label="음성 전화 걸기" title="음성 전화 걸기">${ic('tel')}</button>` : ''}<button class="i" data-act="find" aria-label="글 · 자료 찾기">${ic('find')}</button>${g || f ? `<button class="i" data-act="info" aria-label="대화방 정보">${ic('dots')}</button>` : ''}`, sub = !g && !f ? sub0 : `<button class="hsb" data-act="${g ? 'mem' : 'inf1'}" aria-label="${g ? `함께하는 사람 ${g.mem.length}명${nOn ? `, ${nOn}명 온라인` : ''} ${tw ? ' · ' + (tw.w ? '아직 안 들어왔어요' : seenT(tw.c)) : ''} 보기 · 친구 초대` : `${esc(roomName(k))}${seenT(k) ? ', ' + seenT(k) : ''} · 방 정보 보기`}">${sub0}</button>`;
  const h0 = [roomName(k), pre, more].join('|') + '\n', h = h0 + sub, e = q('header'), hd = q('header .hd'); if (e.dataset.h === h) { pin(); return; }
  if (hd && (e.dataset.h || '').startsWith(h0)) { const fo = root.activeElement && root.activeElement.matches('.hsb'); hd.innerHTML = hd.firstElementChild.outerHTML + sub; if (fo) { const b = hd.querySelector('.hsb'); if (b) b.focus({ preventScroll: true }); } e.dataset.h = h; pin(); return; }   /* 접속 글자만 바뀜: 단추와 아래쪽 안내는 그대로 둠 */
  head(roomName(k), 2, more, sub, pre); q('header').dataset.h = h;
}
/* 누른 자리에 바로 귀를 붙임: 미는 도중 목록을 새로 그리면 누른 자리가 화면에서 빠지고, 그 뒤의 움직임은 main 까지 안 올라옴 */
const drg = (m, mv, up) => m.addEventListener('touchstart', e => { const t = e.target, z = x => { if (x.touches.length && x.type === 'touchend') return; t.removeEventListener('touchmove', mv); t.removeEventListener('touchend', z); t.removeEventListener('touchcancel', z); up(x); }; if (e.touches.length !== 1) return; t.addEventListener('touchmove', mv, { passive: false }); t.addEventListener('touchend', z, { passive: true }); t.addEventListener('touchcancel', z, { passive: true }); }, { passive: true });
let swRe = null;   /* 밀어서 연 방 줄: 목록을 새로 그려도 열린 채로 이어 줌 */
/* 고침 23 목록 화면(친구 · 대화방 · 라운지)을 다시 그릴 때 달라진 곳만 바꿈: 통째로 지웠다 그리면 얼굴 그림이 잠깐 사라져 깜박임
   지금 화면이 지난번 그린 그대로일 때만(찾기 · 밀어 연 줄처럼 손댄 것이 있으면 예전처럼 통째로) */
let bdT = null, bdK = '';
const mrS = (x, y) => x.nodeType === y.nodeType && x.nodeName === y.nodeName && (x.nodeType !== 1 || (x.id === y.id && (x.className + '').split(' ')[0] === (y.className + '').split(' ')[0] && x.getAttribute('data-act') === y.getAttribute('data-act') && x.getAttribute('data-v') === y.getAttribute('data-v') && (!/(^| )(av|rp)( |$)/.test(x.className + '') || x.isEqualNode(y)))), mrC = x => x.nodeType === 1 && (x.hasAttribute('data-v') || !!x.className);
function mrg(a, b) {
  let o = a.firstChild; for (const n of [...b.childNodes]) { let m = o; if (m && !mrS(m, n)) { m = null; if (mrC(n)) for (let z = o; z; z = z.nextSibling) if (mrS(z, n)) { m = z; break; } } if (!m) { a.insertBefore(n, o); continue; } if (m === o) o = o.nextSibling; else a.insertBefore(m, o);
    if (m.isEqualNode(n)) continue; if (m.nodeType !== 1) { m.nodeValue = n.nodeValue; continue; } if (/^(INPUT|TEXTAREA|SELECT|CANVAS|VIDEO|AUDIO|IFRAME)$/.test(m.nodeName)) { m.replaceWith(n); continue; }
    for (const x of [...m.attributes]) if (!n.hasAttribute(x.name)) m.removeAttribute(x.name); for (const x of n.attributes) if (m.getAttribute(x.name) !== x.value) m.setAttribute(x.name, x.value); mrg(m, n); }
  while (o) { const z = o.nextSibling; o.remove(); o = z; }
}
function body(h) {
  const z = q('.zv [data-no]'); if (z) z.click(); const w = q('.w'), k = !view.pg && !view.le && /^(fr|ch|lg)$/.test(view.tab) && K && st && !joinRun ? view.tab : ''; if (!k) { bdT = null; w.innerHTML = h; if (swRe) swRe(); return; }
  const t = document.createElement('div'); t.innerHTML = h; const eq = x => x.childNodes.length === w.childNodes.length && [...x.childNodes].every((n, i) => n.isEqualNode(w.childNodes[i])), c = t.cloneNode(true);
  if (!(bdT && bdK === k && eq(t))) { if (bdT && bdK === k && eq(bdT)) mrg(w, t); else w.innerHTML = h; } bdT = c; bdK = k; if (swRe) swRe();
  for (const i of w.querySelectorAll('img')) if (i.complete && !i.naturalWidth && i.getAttribute('src')) i.src = i.getAttribute('src');   /* 못 받은 그림은 다시 받음 */
  const f = q('#flt'); if (f && f.value.trim() !== (view.q || '').trim()) f.value = view.q || '';
}
addEventListener('online', () => { bdT = null; });   /* 끊긴 동안 못 받은 얼굴(배경 그림)은 알 수 없어, 다시 이어지면 한 번은 통째로 그림 */
let lgAt = 0;   /* 라운지에 막 들어온 때: 두 번 빨리 눌러도 '오늘'로 튀지 않게 */
function tabs(on) {
  const n = q('nav'); n.hidden = !on; q('footer').hidden = view.pg !== 'room'; tyBar(); if (!on) return;
  const ch = rooms().reduce((a, x) => a + (muted(x.k) ? calN(x.k) : unseen(x.k) || (umk(x.k) ? 1 : 0)), 0) + st.rooms.filter(g => g.me === 'inv' && !unseen(g.r)).length, fr = st.friends.filter(f => f.st === 'in').length + fnL().length;
  navN = { a: K.acc, ch, fr }; navH(ch, fr);
}
let navN = null, opT = 0;
/* 1.24.0 여는 동안에도 아래 메뉴를 그대로 둠. 숫자는 지난번에 센 것 */
function navO(acc, on) { const n = q('nav'), z = navN && navN.a === acc ? navN : { ch: 0, fr: 0 }, t = view.tab; if (on) view.tab = on; navH(z.ch, z.fr); view.tab = t; n.hidden = false; }
function navH(ch, fr) {
  const n = q('nav'), td = view.tab === 'lg' && !view.pg && !!H.home; if (!td) lgAt = 0; else if (!lgAt) lgAt = Date.now(); const h = (td ? '<button role="tab" data-act="today" aria-selected="false" aria-label="홈으로 (학습 홈)"><span class="tdi" aria-hidden="true">' + LOGO + '</span>홈으로</button>' : '') + [td ? null : ['lg', '라운지로', 0, 'grid'], ['fr', '친구', fr, 'nFr'], ['ch', '대화방', ch, 'nChat'], ['vt', '자료함', 0, 'nBox'], ['me', '내정보', 0, 'nMe']].filter(Boolean).map(([k, t, c, g]) => `<button role="tab" data-act="${k === 'me' ? 'set' : 'tab'}" data-v="${esc(k)}" aria-selected="${view.tab === k}">${ic(g)}${t}${c ? ` <span class="b">${c}</span>` : ''}</button>`).join('');
  if (n.children.length !== 5) { n.innerHTML = h; return; } const x = document.createElement('template'); x.innerHTML = h;
  [...x.content.children].forEach((b, i) => { const o = n.children[i], s = b.getAttribute('aria-selected'); for (const a of ['data-act', 'data-v', 'aria-label']) { const y = b.getAttribute(a); if (y === null) o.removeAttribute(a); else if (o.getAttribute(a) !== y) o.setAttribute(a, y); } if (o.getAttribute('aria-selected') !== s) o.setAttribute('aria-selected', s); if (o.innerHTML !== b.innerHTML) o.innerHTML = b.innerHTML; });
}
function go(v) { if (vrK && v.pg === 'room' && v.k !== vrK) { winOpen(v.k); return; } if (vrK && !v.pg) v = { pg: 'room', k: vrK, tab: 'ch', text: '' }; myGo = v.pg || v.tab !== 'vt' ? '' : myGo; if (v.pg || v.tab !== 'vt') myMk = null; if (/^(room|info|all)$/.test(v.pg || '') && isN(v.k)) { if (!myR(v.k)) v = { tab: 'ch' }; else if (secLk(v.k)) { myGo = v.k; v = { tab: 'vt' }; } } tyEnd(); dftEnd(view); camX(); if (view.pg === 'link') { pairX(); askX(); } if (view.pg === 'mem') view.y = q('main').scrollTop; hush(); stopRec(true); stopCut(); freeUrls(); view = v; paint(); q('main').scrollTop = v.pg === 'room' ? 1e9 : v.pg === 'mem' ? v.y || 0 : 0; }
/* 1.10.0 인터넷 창(사파리 등)으로 열렸는지: 홈 화면에 추가한 앱 · 스토어 앱이 아님. 휴대폰은 이 둘을 따로 저장해서 서로 다른 기기로 보임 */
const tabby = () => { try { return !window.KDP_VKEY && navigator.standalone !== true && !['standalone', 'fullscreen', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`).matches); } catch (e) { return false; } };
const LKB = () => '<button class="a" data-act="linkOn">휴대폰과 연결하기</button>', srv17 = () => verOk(1, 7, 0);
const otherBox = () => hereRun ? `<div class="c"><b>이 기기로 바꾸는 중…</b><p role="status">인터넷이 느리면 몇 초 걸려요. 그대로 기다려 주세요.</p></div>` : !st.other ? '' : srv17() ? `<div class="c"><b>이 기기는 아직 연결되지 않았어요</b>${srv19() ? '<p>쓰던 기기에서 한 번 허용하면 지난 대화까지 이어져요.</p><button class="a" data-act="linkOn">쓰던 기기에서 허용받기</button><button class="t" data-act="here">쓰던 기기가 하나도 없어요</button><small>쓰던 기기를 모두 잃어버렸을 때만 눌러 주세요.' : `<p>쓰고 있는 휴대폰과 연결하면 두 곳에서 함께 쓸 수 있어요. 휴대폰 말고 3대까지 연결돼요.</p>${LKB()}<button data-act="here">이 기기를 중심으로 쓰기</button><small>휴대폰을 바꿨거나 잃어버렸을 때만 눌러 주세요.`} 다른 기기는 모두 끊기고, 친구에게는 '열쇠가 바뀜' 표시가 나와요.</small></div>` : `<div class="c"><b>지금은 다른 기기에서 새 글을 받고 있어요</b><p>이 기기에서 이미 받은 것은 그대로 있어요.</p><button class="a" data-act="here">이 기기에서 받기</button><small>받는 곳을 옮기면 친구에게는 '열쇠가 바뀜' 표시가 나와요.</small></div>`;
/* 다른 기기에서 쓰는 중: 화면은 그대로 두고 한 줄로만 알림 (자세한 말은 내정보 → 다른 기기 연동) */
const phTab = () => tabby() && (/iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));   /* 휴대폰·태블릿의 인터넷 창 */
const otherBar = () => hereRun ? '<div class="obr" role="status">이 기기로 바꾸는 중…</div>' : !st.other ? '' : srv17() ? '<div class="obr"><span class="g">' + (phTab() ? '홈 화면의 말앤말 앱에서 열면 새 글이 보여요' : srv19() ? '쓰던 기기에서 허용하면 여기서도 쓸 수 있어요' : '휴대폰과 연결하면 여기서도 쓸 수 있어요') + '</span><button data-act="linkOn">연결하기</button></div>' : '<div class="obr"><span class="g">' + (phTab() ? '홈 화면의 말앤말 앱에서 열면 새 글이 보여요' : '새 글은 지금 다른 기기로 가요') + '</span><button data-act="here">여기서 받기</button></div>';
/* 이 기기의 열쇠로만 되는 일을 누르면 먼저 이 기기로 바꿀지 물음 */
const NEED = ['newRoom', 'code', 'linkGo', 'reT'], mine1 = async () => { if (st && st.other) { if (srv17()) { ACT.linkOn(); return false; } await ACT.here(); } return !!(K && st && !st.other); };
/* ---------- 라운지 ---------- */
let exC = null, exP = 0;   /* 오늘의 표현: 화면을 열 때 한 번만 물어봄 */
let exU = null, exT = 0, exCut = 0;
const exStop = () => { exCut = Date.now(); window.speechSynthesis.cancel(); };
const exOn = on => { const b = q('#ex .ex1'); if (b) { b.classList.toggle('xon', !!on); b.querySelector('.pl1').setAttribute('aria-label', on ? '멈추기' : '오늘의 표현 듣기'); } };
const exEnd = () => { clearTimeout(exT); exU = null; exP = 0; exOn(0); };
/* 아이폰은 멈춤 바로 뒤에 읽으라고 하면 소리가 안 나고, 읽는 동안 붙잡아 두지 않으면 중간에 끊김 */
const exSay = t => {
  const S = window.speechSynthesis, go = () => {
    const u = exU = new SpeechSynthesisUtterance(t), v = (S.getVoices() || []).find(v => /^en[-_]US/i.test(v.lang)) || (S.getVoices() || []).find(v => /^en/i.test(v.lang)); u.lang = v ? v.lang : 'en-US'; if (v) u.voice = v; u.rate = .95;
    let go1 = 0; const end = () => { if (exU === u) exEnd(); }; u.onstart = () => { go1 = 1; }; u.onend = end; u.onerror = end; exP = 1; exOn(1); if (S.paused) S.resume(); S.speak(u);
    clearTimeout(exT); exT = setTimeout(() => { if (exU !== u) return; if (go1) { exT = setTimeout(() => { if (exU === u) { exStop(); exEnd(); } }, 3000 + t.length * 150); return; } exStop(); exEnd(); toast('소리가 나오지 않았어요 · 한 번 더 눌러 주세요'); }, 4000);
  };
  if (S.speaking || S.pending) { exU = null; exStop(); }
  if (Date.now() - exCut < 250) setTimeout(() => { if (K && q('#ex')) go(); }, 150); else go();
};
const hush = () => { try { if (exP) { exEnd(); if (window.speechSynthesis) exStop(); if (H.exprStop) H.exprStop(); } } catch (e) { } };
/* 제목 옆 작은 비행기 (시안) */
const PLN = '<svg class="pln" viewBox="0 0 24 24" aria-hidden="true"><path d="M21.500 3.200c-1-1-2.600-.8-3.600.2l-3.600 3.600-9.600-2.500-1.700 1.700 7.900 4.200-3.700 3.700-2.900-.4-1.300 1.300 3.900 2 2 3.900 1.300-1.300-.4-2.900 3.700-3.700 4.200 7.900 1.700-1.700-2.500-9.600 3.600-3.600c1-1 1.200-2.600.2-3.600z" fill="currentColor"/></svg>';
const LOGO = '<img class="lgl" src="img/ui/maltong.webp" alt=""><img class="lgd" src="img/ui/maltong-dark.webp" alt="">';   /* 앱 첫 화면과 같은 로고 그림 (이름이 그림 안에 있음) */
const APPINV = () => `<button class="bd b1" data-act="appInv"><img class="kk" src="${esc(KAKAO)}" alt=""><span class="g"><b>카카오톡으로 대화방 초대하기</b></span>${ic('next')}</button>`;
function lounge() {
  const nw = rooms().some(x => muted(x.k) ? calN(x.k) > 0 : unseen(x.k) || isInv(x.k));
  head('라운지', 0, `<button class="sq" data-act="lgFind" aria-label="방 찾기">${ic('find')}</button><button class="sq" data-act="lgBell" aria-label="${nw ? '알림 · 안 읽은 글이 있어요' : '알림'}">${ic('bell')}${nw ? '<i class="ndt"></i>' : ''}</button>`, '함께 대화하고, 최신 소식을 확인하세요'); q('header h1').insertAdjacentHTML('beforeend', PLN);
  const T = [['tab', 'ch', 'chat', '전체 대화'], [H.appInvite || H.invite ? 'invAsk' : 'newRoom', '', 'addF', '친구 초대'], ...(H.drama ? [['drama', '', 'star', '추천 학습']] : []), ['tab', 'vt', 'nBox', '내 자료']], L = sumUp(3);
  body(`<div class="hero1"><b>오늘도 한 걸음</b><span>함께 이야기할 친구를 만나 보세요</span></div>
  <div class="t4">${T.map(([a, v, i, n]) => `<button data-act="${a}"${v ? ` data-v="${esc(v)}"` : ''}>${ic(i)}${n}</button>`).join('')}</div>
  <div class="st1"><h2>최근 활동</h2>${L.length ? `<button class="t" data-act="tab" data-v="ch">더보기${ic('next')}</button>` : ''}</div>
  ${L.length ? `<div class="cs ra">${L.map(x => `<div class="rr"><button class="rw" data-act="room" data-v="${esc(x.k)}">${x.h || `<img class="rp" src="${esc(x.pic)}" alt="">`}<span class="g"><span class="c1"><b>${esc(x.name)}</b>${rmk(x.k)}</span><small class="el">${esc(x.last) || '아직 나눈 글이 없어요'}</small></span><span class="rt"><small>${x.at}</small>${x.n ? `<i class="b" aria-label="안 읽은 글 ${x.n}개">${x.n}</i>` : ''}</span></button></div>`).join('')}</div>` : BAND()}
  <div id="ex">${exH()}</div>${L.length ? APPINV() : ''}`);
  if (H.expr && !exC) { const me = exC = { w: 1 }; Promise.resolve().then(() => H.expr()).catch(() => null).then(x => { if (exC !== me) return; exC = { x }; const e = q('#ex'); if (e) { const w = q('.w'), s = bdT && bdK === 'lg' && bdT.childNodes.length === w.childNodes.length && [...bdT.childNodes].every((n, i) => n.isEqualNode(w.childNodes[i])); e.innerHTML = exH(); if (s) bdT = w.cloneNode(true); } }); }
}
const exH = () => { const x = exC && exC.x; return !x || !x.t ? '' : `<div class="c ex1${exP ? ' xon' : ''}" data-act="exPlay"><div class="r"><span class="exi" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8.500 6l9 6-9 6z" fill="currentColor"/></svg></span><b class="g">오늘의 표현</b>${x.n && x.of ? `<small>${+x.n}/${+x.of}</small>` : ''}</div><div class="r"><span class="g"><b class="ext" lang="${x.lang === 'ja' ? 'ja' : 'en'}">${esc(x.t)}</b><small>${esc(x.ko || '')}</small></span><button class="pl1" aria-label="${exP ? '멈추기' : '오늘의 표현 듣기'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="p1" d="M8 5.500l11 6.500-11 6.500z" fill="currentColor"/><rect class="p2" x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg></button></div><div class="r exb">${x.tag ? x.open ? `<button class="tg1" data-act="exOpen" aria-label="${esc(x.tag)} 열기">${esc(x.tag)}</button>` : `<span class="tg1">${esc(x.tag)}</span>` : ''}<span class="g"></span>${x.next ? `<button class="t exn" data-act="exNext" aria-label="다음 표현">다음${ic('next')}</button>` : ''}</div></div>`; };
/* 길게 눌러서 뜬 창: 누르고 있던 손을 떼는 것은 무시하고, 창이 뜬 뒤에 새로 누른 것만 들음 (자판 · 읽어 주기로 누른 것은 detail 0) */
function armD(d) { let on = !lpF; d.addEventListener('pointerdown', () => { on = true; }, true); d.addEventListener('click', e => { if (on || !e.detail) return; e.preventDefault(); e.stopImmediatePropagation(); }, true); }
/* 말풍선을 길게 눌렀을 때: 그 말풍선 위에 반응, 아래에 할 일 */
function pop(v, o) {
  return new Promise(ok => {
    const me = items.get(v).mine, src = [...root.querySelectorAll('#log .bb')].find(b => b.dataset.v === v), d = document.createElement('div');
    d.className = 'dlg mm'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', o.title); armD(d);
    d.innerHTML = `<div class="mw${me ? ' me' : ''}"><div class="rer" role="group" aria-label="반응">${o.emo.map((x, i) => `<button type="button" data-e="${esc(x[0])}" aria-pressed="${x[1]}"${i >= RE1 && !x[1] ? ' hidden' : ''}>${x[0]}</button>`).join('')}<button type="button" class="rem" aria-label="반응 더 보기">${ic('plus')}</button></div><div class="mb ln${me ? ' me' : ''}"></div><div class="ml">${o.list.map((x, i) => `<button type="button" data-l="${esc(i)}"${x[3] ? ' class="red"' : x[4] ? ' class="sep"' : ''}>${ic(x[2])}<span class="g">${esc(x[1])}</span></button>`).join('')}</div>${o.text ? `<p class="mi">${esc(o.text)}</p>` : ''}</div><button type="button" class="mx" data-no>닫기</button><i class="sfp" aria-hidden="true"></i>`;
    if (src) { const c = src.cloneNode(true); c.removeAttribute('data-lp'); c.setAttribute('aria-hidden', 'true'); c.inert = true; c.querySelectorAll('[data-act]').forEach(b => { b.removeAttribute('data-act'); b.removeAttribute('aria-label'); }); const A = src.querySelectorAll('canvas'); c.querySelectorAll('canvas').forEach((x, i) => { try { x.width = A[i].width; x.height = A[i].height; x.getContext('2d').drawImage(A[i], 0, 0); } catch (e) { } }); d.querySelector('.mb').appendChild(c); }
    const prev = root.activeElement, vv = window.visualViewport, re = () => { if (d.isConnected) requestAnimationFrame(() => { if (d.isConnected) fit(); }); else off(); }, off = () => { removeEventListener('resize', re); if (vv) vv.removeEventListener('resize', re); }, end = x => { off(); d.remove(); if (prev && prev.isConnected) prev.focus(); ok(x); };
    d.onclick = e => { if (!lpF && !e.target.closest('.rer,.ml')) end(null); }; d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    d.querySelector('.rem').onclick = e => { d.querySelectorAll('[data-e]').forEach(b => { b.hidden = false; }); e.currentTarget.hidden = true; fit(); };
    d.querySelectorAll('[data-e]').forEach(b => { b.onclick = () => end('re:' + b.dataset.e); }); d.querySelectorAll('[data-l]').forEach(b => { b.onclick = () => end(o.list[+b.dataset.l][0]); });
    q('.p').appendChild(d); const fit = () => { const box1 = q('.p').getBoundingClientRect(), at = src && src.isConnected && src.getBoundingClientRect(), sf = getComputedStyle(d.querySelector('.sfp')), sT = parseFloat(sf.paddingTop) || 0, sB = parseFloat(sf.paddingBottom) || 0, w = d.querySelector('.mw'), ml = d.querySelector('.ml'); ml.style.maxHeight = ''; const over = w.offsetHeight - (box1.height - 26 - sT - sB); if (over > 0) ml.style.maxHeight = Math.max(150, ml.offsetHeight - over) + 'px'; const top = d.querySelector('.mb').offsetTop, y = at ? at.top - box1.top - top : 80; w.style.top = Math.max(12 + sT, Math.min(y, box1.height - w.offsetHeight - 14 - sB)) + 'px'; if (at && !me) w.style.left = Math.max(10, Math.min(at.left - box1.left, box1.width - w.offsetWidth - 10)) + 'px'; if (at && me) w.style.right = Math.max(12, Math.min(box1.right - at.right, box1.width - w.offsetWidth - 10)) + 'px'; }; fit(); addEventListener('resize', re); if (vv) vv.addEventListener('resize', re); d.querySelector('.ml button').focus({ preventScroll: true });
  });
}
function paint() {
  if (!root || !host.isConnected || !K || !st) return; if (view.pg !== 'room') q('#dnb').hidden = true;
  q('.p').classList.toggle('lgb', view.tab === 'lg' && !view.pg && !st.closed); tabs((!view.pg || view.pg === 'set') && !st.closed); for (const n of [1, 2, 3, 4]) q('.p').classList.toggle('bg' + n, box.bg === n); q('.p').classList.toggle('f1', box.fz === 1); q('.p').classList.toggle('f2', box.fz === 2);
  if (st.closed) { q('footer').hidden = true; head('자료함'); body('<div class="c"><b>이용이 제한된 계정이에요</b><p>문의: help@malnmal.com</p></div>'); return; }
  if (!st.code && !view.pg && view.tab !== 'vt') { head({ fr: '친구', lg: '라운지' }[view.tab] || '대화방'); body('<p class="m" role="status">자료를 확인하는 중…</p>'); return; }
  if (joinRun && !view.pg) { head('대화방'); body(joinRun); return; }
  if (vrK && !view.pg) { if (st.cached) return; const g = isG(vrK) ? groupOf(vrK) : friendOf(vrK); if (!g) { vrEnd(); return; } view = { pg: 'room', k: vrK, tab: 'ch', text: '' }; }
  if (view.pg) { PG[view.pg](); if (view.pg === 'room') puCard(); return; }
  if (view.tab === 'vt') { listVt(); return; }
  if (view.tab !== 'me') invPre(); if (view.tab === 'lg') { lounge(); return; }
  if (view.tab === 'fr') { head('친구', 0, `<button class="sq" data-act="fltOn" aria-label="친구 찾기" aria-expanded="${view.q != null}">${ic('find')}</button>`, '함께 공부하는 친구들이에요'); body(listFr()); if (view.q) flt(); return; }
  if (view.le) { listEd(); return; }
  head('대화방', 0, `${rooms().some(x => !isInv(x.k)) ? '<button class="t" data-act="leOn">편집</button>' : ''}<button class="sq nw" data-act="newRoom" aria-label="방 만들기">${ic('plus')}</button>`, '주제별로 모여, 함께 공부하고 대화해요');
  body(otherBar() + listCh()); if (view.q) flt(); puCard();
}
/* 글자를 적는 중이면 다시 그리지 않음 */
const typing = () => { const a = root && root.activeElement, c = root && q('#fc'); return !!((a && a.matches('input[type=text],input[type=password],textarea')) || (c && c.value)); };
let dnAt = 0, dnW = 0, dnT = 0; const dnC = () => { clearTimeout(dnT); if (!dnAt) return; const r = 3000 - (Date.now() - dnAt); if (r > 0) dnT = setTimeout(dnC, r + 20); else dnUp(); }, held = () => !view.pg && view.tab !== 'vt' && dnAt && Date.now() - dnAt < 3000, dnUp = () => { if (!dnAt) return; dnAt = 0; if (dnW) setTimeout(() => { if (dnW && !dnAt) { dnW = 0; if (view.pg === 'mem') memUp(); else if (view.pg === 'friend') frUp(); else soft(); } }, 60); };   /* 누르는 사이에 다시 그리면 그 누름이 사라져서, 손을 뗀 뒤에 그림 */
function soft() { if (dnAt && Date.now() - dnAt < 3000) { dnW = 1; return; } if (K && root && st && !st.closed && (!view.pg || view.pg === 'set' || view.pg === 'arc' || view.pg === 'mf') && !typing() && !(view.tab === 'vt' && (!VK || K.opn))) paint(); }
/* 공부방 목록: 내가 연 방 + 들어가 있는 방 + 지난 글이 남은 방 */
function rooms() {
  const m = new Map(), add = (k, at) => { if (!m.has(k)) m.set(k, { k, at: at || 0, last: null }); return m.get(k); };
  for (const g of st.rooms) add(g.r, g.at); for (const k of myL()) add(k, box.my[k].at); for (const c in box.open) if (friendOf(c) && (inRoom(c).length || !duoOf(c).length)) add(c, box.open[c]);
  for (const o of items.values()) if (!o.h && !o.sm && !hid(o)) { const x = add(keyOf(o)); if (!x.last || o.at > x.last.at) { x.last = o; x.at = Math.max(x.at, o.at); } }
  for (const b of bigV()) if (isG(b.k) ? groupOf(b.k) : friendOf(b.k)) { const x = add(b.k); x.at = Math.max(x.at, b.at); }   /* 눌러서 받을 것만 온 방도 보이게 */
  for (const g of st.rooms) if (m.has(g.r) && invR(g)) m.delete(g.r);
  return [...m.values()].sort((a, b) => b.at - a.at);
}
/* 1.18.8 초대용 빈 방: 카카오톡이 바로 열리게 미리 만들어 둠. 누가 들어오거나 [만들기]를 누르기 전에는 목록에 안 보임.
   이름을 모르는 빈 방(다른 내 기기가 만들어 둔 것 · 다시 깔기 전의 것)도 같음 */
const invR = g => { const w = box.rooms[g.r] || {}; return g.own === st.code && g.me !== 'inv' && g.mem.length === 1 && !g.s && !srOf(g.r) && (w.li ? w.t === w.li : !w.nv && !w.t && !w.nick) && !inRoom(g.r).some(o => o.kind !== 'sys'); };
const titleIn = o => o.kind === 'sys' || o.kind === 'text' ? titleOf(o) : KIND[o.kind];
/* 목록에 쓰는 때: 오후 5:10 · 어제 · 12.20 */
function tm(t) { const d = new Date(t), n = new Date(), h = d.getHours(); if (d.toDateString() === n.toDateString()) return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`; if (d.toDateString() === new Date(n - DAY).toDateString()) return '어제'; if (n - d < 6 * DAY && n > d) return '일월화수목금토'[d.getDay()] + '요일'; return (d.getFullYear() === n.getFullYear() ? '' : String(d.getFullYear()).slice(2) + '.') + (d.getMonth() + 1) + '.' + d.getDate(); }
/* 그 친구와 둘만 있는 방 (보안 공부방 · 아직 안 들어간 방은 빼고) */
/* 고침 13 같은 사람들과 보안 대화방 새로 만들기: 쓰던 방은 그대로 두고 새 방을 만듦 (보안 여부는 만들 때만 정해짐) */
const sbL = k => isG(k) ? ((groupOf(k) || {}).mem || []).filter(m => m.c !== st.code) : friendOf(k) ? [friendOf(k)] : [];
const sbHas = C => (st.rooms || []).filter(g => g.me !== 'inv' && srOf(g.r) && g.mem.length === C.length + 1 && C.every(c => g.mem.some(m => m.c === c))).map(g => g.r);
const sbOn = k => !vrK && newSrv() && verOk(1, 5, 3) && !srOf(k) && sbL(k).length > 0;
const duoOf = c => (st && st.rooms || []).filter(g => g.me !== 'inv' && !srOf(g.r) && g.mem.length === 2 && g.mem.some(m => m.c === c) && g.mem.some(m => m.c === st.code)).map(g => g.r);
const isInv = k => { const g = isG(k) && groupOf(k); return !!g && g.me === 'inv'; };
/* 카카오 공식 '카카오톡 공유' 단추 그림 (developers.kakao.com, 고치지 않고 그대로) */
const KAKAO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEQAAABFCAMAAADEkbAlAAACHFBMVEUAAAD//wD65AD74wD74QD64QD74QD64QD85AD64gD/7QD74QD/6AD64QD/5wD33QHQtQehhg9+YRRuUhZfQhlQMhtAIx5BJB5/YhTs0wOkiA5DJR08Hh5EJh3XvgaGahNCJR5CJB2HaxPfxgVvUhZwUxbgxwX43wGliQ6lig754AHgxwRkRxhlSBjiyATcwgVRMxvdxAVMLxxNMBzZwAZJKxxKLBxmShiegg/YvwY/Ih7awAWEZxPw1gJMLhx5XRV6XhWIbBNsUBdbPhpiRRmFaBNXORpgQxlFJx3x2AKtkg3UugZjRhh0WBby2QL33gFIKx2KbhLMsgj64QHnzgSwlQxrTheOchHSuAfTuQfkywT12wG+owrOswdSNBtaPRqbgBDbwQWxlgxFKB2RdhGPcxFVOBu7oAo/IR7VuwapjQ2YfBB4WxW8oQrr0gNdPxlpTBf23AHBpwrexQXXvQajhw49Hx7nzQPmzQQ+IB5iRRirjw2miw60mQuvlAxxVBaQdBFhRBm3nAvBpgn02wJ9YBS5nwuymAzNswjEqQnlzASYfRB8XxTHrQjv1QJ3WhWegw/LsAhoSxfhxwReQBlyVhZOMRx2WRVcPxpTNht1WRaAZBRnSxh7XxS0mgy9ogpLLRzpzwOVeRCojA2ZfhC2mwtWOBrz2gKafxCojQ6RdRFfQRnWvAbKrwicgA9ZOxrRtgfdwwWOcxJrTxeZD0SAAAAAD3RSTlMAATiHxd/4/0zUDrMh1iDpfNnaAAAC7UlEQVR4AaTBhQFCUQwDwDytUfbfFnfn5w4npbY+pvxsjt5qwR01WcAUVx6yUDhOVimL5RoHnkJIx14IJbCjQlKgmJCsoAqtogmtoQutYwhtYAptQt7akloPTJYzARSGy6c49pyxbdu2bdu2+ZlrGz9xkwzvrc5NT+0TlN843dY2tnb2Do5Ozo4O9i62NtbQpRdxdbN3pwkPezfXB0U8vbwp4OPrKR3x86eugECpSFCwDy1wDwk1joSF00BEpFEkypGGomMsRzxjKSEu3lIkJoFSEv30I0ERlJQUpBtJpjRbvUhKKqU5pelE0vkAvuJIhjsVmVnZmnDSOyeXqrx8qnwKCqkoiqaquEQYKaWqDNfKWQpUkPSprKqmoga16r6unpoGYaSRqqbmlla0tbS0J8RWVaKDZCfQRUU3esj0OvRS4y+K1PXxWj8CqRiAbX3doGnELhRDw9QkiCL1NIuMoGgUYyaR8SpMaA3VpCASbxaZUvbTiLofKZnB7G2Dc4LIvFlkAbZcXEL+vYhixJs30gSRZdPIyhJWyTWs349sWGOTN+oFkZlFk8gWMDk5WYKlxbuIH7eBAl5xrhJEsGMS2cU1f5NHvIf9ImpWIYoM3EX82LePg2LFIY6USNnx8Um4Fkk8xZw3VWfCSC2vneOCXbj0oeIXNDtfQvVrDX4j+bs1Vqn6QxjBn7wy/Nff5D/l1Lj8y//sFP87+zz6j4rHT6iyhzjylA/wTCdS95jS/oFOBJ7elPT8hW5E/oImoB/BS0p5BUsRvKaxxU1YjmDNiQac38AogrK3tOhxFIwjePfeh7o8PoRKTnKiqCNzrB6QjJxQaPWoDZCOfKS5laKm9kmopCOfbg79+dTzy0T7cdRkKMT0Iy+oSf1aBRniyC5VUyPAT0QKSK68nIE00bS8k/z2HfJ+jA1LB2GjjMymFtI6CCyYhmyeSGJXhSqdJqp036jSkaROl5byzjXVuvmUDzhQPvRBtUEYCoeDqAgAJV5JeYzxaW4AAAAASUVORK5CYII=';
const KKB = `<img class="kkb" src="${esc(KAKAO)}" alt="">`;   /* 단추 글 왼쪽의 작은 그림 */
const BAND = () => `<button class="bd" data-act="${newSrv() ? 'appInv' : 'newRoom'}"><img class="kk" src="${esc(KAKAO)}" alt=""><span class="g"><b>카카오톡 친구를 초대하고<br>함께 공부해요</b></span>${ic('next')}</button>`;
const SORT = [['at', '최근 활동순'], ['name', '이름순'], ['new', '안 읽은 글 먼저']];
/* 열지 못한 자료: 사람 · 까닭별로 한 줄, 세 줄까지. why 가 있는 것 = 손상됐거나 보낸 분을 확인할 수 없어 다시 받아도 열 수 없는 것 → 지울 수 있음 */
const badBox = b => { if (!b.length) return ''; const G = new Map(); for (const x of b) { const t = (x.name || '친구') + ': ' + (x.why || '받지 못했어요 · 잠시 뒤 다시 받아요'); G.set(t, (G.get(t) || 0) + 1); } const L = [...G];
  return `<div class="n nx"><span class="g">아직 열지 못한 자료 ${b.length}개<br>${L.slice(0, 3).map(([t, n]) => esc(t) + (n > 1 ? ` · ${n}개` : '')).join('<br>')}${L.length > 3 ? `<br>외 ${L.length - 3}줄` : ''}</span>${b.some(x => x.why) ? `<button class="i" data-act="badX" aria-label="열 수 없는 자료 지우기">${ic('x')}</button>` : ''}</div>`; };
function listCh() {
  const tot = rooms(), Z = tot.filter(x => inArc(x.k)), all = tot.filter(x => !inArc(x.k)), b = Object.values(bad), I = all.filter(x => isInv(x.k)), M0 = all.filter(x => !isInv(x.k)), Y = M0.filter(x => qui(x.k)), M = M0.filter(x => !qui(x.k)), O = M0.filter(x => isG(x.k) && (groupOf(x.k) || {}).own === st.code), rt = view.rt || (!M0.length && I.length ? 'inv' : 'my'), by = box.sort || 'at';
  const L = (rt === 'inv' ? I : rt === 'own' ? O : M).map(x => Object.assign(x, { n: unseen(x.k), t: roomName(x.k) })).sort((x, y) => pfd(y.k) - pfd(x.k) || (by === 'name' ? x.t.localeCompare(y.t, 'ko') : by === 'new' ? (y.n > 0 || umk(y.k)) - (x.n > 0 || umk(x.k)) || y.at - x.at : y.at - x.at)), band = BAND();
  const vq = st.delreq.filter(d => !items.has(d.id) && vids.has(d.id)).length, U = unr ? tot.map(x => Object.assign(x, { n: unseen(x.k), t: roomName(x.k) })).filter(x => muted(x.k) ? calN(x.k) > 0 : !inArc(x.k) && (x.n > 0 || isInv(x.k))).sort((x, y) => y.at - x.at) : [];
  const top = `${vq ? `<div class="n">자료함에 담은 자료 ${vq}개에 지우기 요청이 왔어요<div class="r" style="margin-top:8px"><button data-act="tab" data-v="vt">자료함 열고 답하기</button></div></div>` : ''}${lost.length ? `<div class="n nx"><span class="g">${esc(lost.slice(0, 3).map(n => `'${n}'`).join(', '))}${lost.length > 3 ? ` 외 ${lost.length - 3}곳` : ''} 대화방이 없어져서 글과 자료도 지워졌어요. 자료함에 다운받은 것은 남아 있지만, 보안 파일은 함께 지워졌어요.</span><button class="i" data-act="lostX" aria-label="안내 닫기">${ic('x')}</button></div>` : ''}
  ${badBox(b)}`;
  if (!tot.length) return `${top}<div class="em"><img src="img/ui/hello.webp" alt=""><p>아직 대화방이 없어요<br>카카오톡으로 친구를 초대해 첫 방을 만들어 보세요</p></div>${band}`;
  if (U.length) return `${top}<div class="lh"><b class="g">새 글이 온 대화방 ${U.length}곳</b><button class="t" data-act="allCh">모두 보기</button></div><div class="cs">${U.map(card).join('')}</div>`;
  const o = SORT.find(x => x[0] === by)[1], ZN = Z.reduce((a, x) => a + (muted(x.k) ? calN(x.k) : 0), 0);
  return `${top}
  ${srch('방 이름 · 친구 이름으로 찾기', view.q)}
  <div class="tb3 tb4" role="group" aria-label="대화방 나누어 보기">${[['my', '참여 중', M.length], ['inv', '초대됨', I.length], ['own', '내 방', 0]].map(([v, n, c]) => `<button data-act="rt" data-v="${esc(v)}" aria-pressed="${rt === v}">${n}${c ? ` <span class="n1">${c}</span>` : ''}</button>`).join('')}<button class="t so1" data-act="sort" aria-label="순서: ${o}">${by === 'at' ? '정렬' : o} ▾</button></div>
  ${rt === 'my' && !view.q ? meRow() : ''}
  ${Z.length && rt === 'my' && (!box.arcH || view.ah || view.q || ZN) ? `<div class="rr arw"><button class="rw" data-act="arcGo"><span class="ari" aria-hidden="true">${ic('nBox')}</span><span class="g"><b>보관함 <span class="n1">${Z.length}</span></b><small class="el">${esc(Z.map(x => roomName(x.k, 1)).join(' · '))}</small></span>${Z.some(x => muted(x.k) && atN(x.k)) ? '<span class="b atb" role="img" aria-label="나를 불렀어요">@</span>' : ''}${ZN ? `<span class="b" aria-label="보관함에 나를 찾은 글 ${ZN}개">${ZN}</span>` : ''}${ic('next')}</button></div>` : ''}
  ${L.length ? `<div class="cs">${L.map(card).join('')}</div>${quiRow(rt === 'my' ? Y : [])}${NONE}` : rt === 'my' && Y.length ? `${quiRow(Y)}${NONE}` : `<div class="em"><p>${rt === 'inv' ? '초대받은 방이 없어요' : rt === 'own' ? '내가 만든 방이 아직 없어요' : '참여 중인 대화방이 없어요'}</p></div>`}`;
}
/* 조용한 방 한 줄: 안 읽은 수는 이 줄에만 흐리게 (전체 숫자에는 안 셈) · 나를 부른 글(@)이 있으면 @ */
function quiRow(Y) {
  if (!Y.length) return ''; const L = Y.map(x => Object.assign(x, { n: unseen(x.k), t: roomName(x.k) })), n = L.reduce((a, x) => a + (x.n || (umk(x.k) ? 1 : 0)), 0), at = !box.atx && L.some(x => atN(x.k));
  return `<div class="rr arw qtw"><button class="rw" data-act="quiGo"><span class="ari" aria-hidden="true">${ic('mute')}</span><span class="g"><b>조용한 방 <span class="n1">${L.length}</span></b><small class="el">${esc(L.map(x => roomName(x.k, 1)).join(' · '))}</small></span>${at ? '<span class="b atb" role="img" aria-label="나를 불렀어요">@</span>' : ''}${n ? `<span class="b mu" aria-label="조용한 방의 안 읽은 글 ${n}개">${n}</span>` : ''}${ic('next')}</button></div><div class="cs qts" hidden>${L.map(card).join('')}</div>`;
}
/* 1.17.0 마지막 글 두 줄: 이 기기에서 푼 글로만 만듦. 보안 대화방은 내용 대신 '🔒 보안 글' */
const TICK1 = '<svg viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l4 4L18 3"/></svg>';
function tickOf(o) { if (!o || !o.mine || o.kind === 'sys') return ''; const T = sentTo(o).filter(t => t.st === 'on'); if (!T.length) return ''; const rd = T.every(t => t.rd); return rd || T.every(t => t.got || t.nr && t.rd) ? `<span class="tk1${rd ? ' on' : ''}"><span class="vh">${rd ? '읽음' : '받음'}</span>${rd ? TICK : TICK1}</span>` : ''; }
function lastOf(x) {
  if (isMs(x.k)) return '<small class="pv">자료함으로 잠가 두었어요</small>'; if (isN(x.k) && !x.last && !dftOf(x.k)) return '<small class="pv">나만 보는 메모와 자료</small>';
  const k = x.k, d = dftOf(k), o = x.last; oqIn(); const nz = outQ.find(y => y.k === k && y.bad && !items.has(y.mid)); if (nz) return `<small class="pv"><b class="dfr">못 보냄:</b> ${esc(srOf(k) ? '🔒 보안 글' : nz.t.replace(/\s+/g, ' ').slice(0, 120))}</small>`; if (d) return `<small class="pv"><b class="dfr">임시:</b> ${esc(srOf(k) ? '🔒 쓰다 만 글' : d.replace(/\s+/g, ' ').slice(0, 120))}</small>`; const tyN = tyNow(k); if (!o) return tyN.length ? '<small class="pv">입력 중…</small>' : ''; if (srOf(k)) return `<small class="pv">${tyN.length ? '입력 중…' : '🔒 보안 글'}</small>`;
  const g = isG(k) && groupOf(k), W = o.kind === 'sys' ? '' : o.mine ? '나' : personOf(o.f) ? nameOf(o.f) : o.name, mo = !!W && isG(k) && (!g || g.mem.length > 2), w = !mo && o.mine && W && isG(k) ? '나: ' : ''; return `${mo ? `<small class="wh">${esc(W)}</small>` : ''}<small class="pv${mo ? ' p1' : ''}">${esc(w + (o.kind === 'sys' || o.kind === 'text' ? (o.text || '').replace(/\s+/g, ' ').slice(0, 120) : titleIn(o)))}</small>`.replace(/^[^]*$/, z => !tyN.length ? z : `${mo ? `<small class="wh">${esc(nameOf(tyN[0]))}</small>` : ''}<small class="pv${mo ? ' p1' : ''}">입력 중…</small>`);   /* 줄 수를 그대로 두어 목록이 튀지 않게 */
}
/* 1.18.9 방 찾기 글: 방 이름 · 설명 · 함께 있는 사람 이름(내가 붙인 이름 · 본래 이름) · 첫소리. 이 기기 안에서만 비교 */
const mateN = k => { if (isN(k)) return []; const g = isG(k) && groupOf(k); return [...new Set((g ? g.mem.filter(m => m.c !== st.code).flatMap(m => [box.nk[m.c], nameOf(m.c), m.name]) : isG(k) ? Object.values((box.rooms[k] || {}).mem || {}) : [nameOf(k), (friendOf(k) || {}).name]).filter(Boolean))]; };
const rmIx = (k, t) => { const s = norm([t, (box.rooms[k] || {}).d, ...mateN(k)].filter(Boolean).join('\n')); return s + '\n' + s.replace(/[^\S\n]+/g, '') + '\n' + choS(s); };
function card(x) {
  const k = x.k, w = box.rooms[k] || {}, g = isG(k) && groupOf(k), mu = muted(k), n = g ? g.mem.length : isG(k) ? 0 : 2, L = view.le, tw = g && n === 2 && !srOf(k) && g.mem.find(m => m.c !== st.code), dup = !!tw && !w.nick && noNm(k) && (duoOf(tw.c).length > 1 || inRoom(tw.c).length > 0), warn = delIn(k).length ? `지우기 요청 ${delIn(k).length}개가 왔어요` : rcvOf(k) || (bigL(k).length ? `받을 ${bigL(k).length > 1 ? '자료 ' + bigL(k).length + '개가' : bigT(bigL(k)[0]) + ' 자료가'} 있어요` : '') || (isInv(k) ? '새로 초대받은 대화방' : '');
  const inn = `${roomPic(k)}${onDot(mateOf(k))}<span class="g"><span class="c1"><b>${esc(x.t)}</b>${isOn(mateOf(k)) ? '<span class="vh">온라인</span>' : ''}${rmk(k)}${n > 2 || dup ? `<small class="cn">${n}</small>` : ''}${mu && !(view.pg === 'arc' && view.qt) ? `<span class="mu1" role="img" aria-label="알림 꺼짐">${ic('mute')}</span>` : ''}<small class="tm1">${pfd(k) ? `<span class="vh">위에 고정함</span>${ic('pinI')}` : ''}${tickOf(x.last)}${x.at && !isMs(k) ? tm(x.at - (st.off || 0)) : ''}</small></span>${warn ? `<small class="el e">${esc(warn)}</small>` : lastOf(x) || `<small class="pp">${n ? ic('two') + n + '명' : '지난 방'}</small>`}</span>`, nb = x.n ? `${atN(k) ? '<span class="b atb" role="img" aria-label="나를 불렀어요">@</span>' : ''}<span class="b${mu ? ' mu' : ''}">${x.n}</span>` : umk(k) ? `<span class="b um${mu ? ' mu' : ''}" role="img" aria-label="안 읽음으로 표시함"></span>` : '';
  if (L) return `<div class="rr le"><button class="rw" data-act="leT" data-v="${esc(k)}" aria-pressed="${L.includes(k)}"><i class="ck1" aria-hidden="true">${ic('check')}</i>${inn}</button>${nb}</div>`;
  return `<div class="rr" data-lp="rmenu" data-v="${esc(k)}" data-n="${esc(rmIx(k, x.t))}" data-t="${esc(norm(x.t + '\n' + (w.d || '')))}" data-w="${esc(mateN(k).join('\n'))}"><button class="rw" data-act="room" data-v="${esc(k)}">${inn}</button>${nb}</div>`;
}
/* 편집: 여러 방을 골라 한꺼번에 */
const leL = () => rooms().filter(x => !isN(x.k) && !isInv(x.k) && !inArc(x.k)).map(x => Object.assign(x, { n: unseen(x.k), t: roomName(x.k) })).sort((x, y) => pfd(y.k) - pfd(x.k) || y.at - x.at);
function listEd() {
  const L = leL(); view.le = view.le.filter(k => L.some(x => x.k === k)); const n = view.le.length, B = (a, i, t, c) => `<button data-act="${a}"${n ? '' : ' disabled'}${c ? ' class="red"' : ''}>${ic(i)}<span>${t}</span></button>`;
  head(n ? n + '개 고름' : '대화방 고르기', 0, `<button class="t" data-act="leA">${n && n === L.length ? '모두 풀기' : '모두'}</button><button class="t" data-act="leX">완료</button>`); body(`<div class="cs">${L.map(card).join('')}</div><div class="leb"><div class="msb">${B('leP', 'pinI', L.filter(x => view.le.includes(x.k)).every(x => pfd(x.k)) && n ? '고정 풀기' : '위에 고정')}${B('leR', 'check', '읽음')}${B('leK', 'nBox', '보관')}${B('leG', 'out', '나가기', 1)}</div></div>`);
}
/* 방을 열지 않고 읽음으로 */
async function seeAll(k) { if (box.um) delete box.um[k]; if (secLk(k)) return false; for (const o of inRoom(k)) if (!o.mine && o.kind !== 'sys' && !hid(o) && !o.sn) { o.sn = 1; if (o.kind === 'text') read(o); else await saveItem(o); } else if (o.kind === 'sys' && !o.sn) { o.sn = 1; await saveItem(o); } return true; }
const PINS = (id, l) => `<input ${PWI()} id="${id}" aria-label="${l}" placeholder="${l}" maxlength="64" data-ac="new-password" autocomplete="${hanOn ? 'off' : 'new-password'}" autocapitalize="off" spellcheck="false">`;
/* '비밀번호 보기' 를 켜면 실제로 들어가는 영문을 보여 줌 */
const kvT = () => PWT && !hanOn ? '' : '한글로 쳐도 같은 자리의 영문으로 들어가요';
function kvSet() { const k = q('#kv'), s = q('#shw'); if (!k) return; const a = root.activeElement, i = a && a.matches('.pwi') ? a : q('#p1'), v = (i && i.value) || '', x = toKeys(v); k.textContent = s && s.checked && x !== v ? '들어가는 글자: ' + x : x !== v ? kvH(v, x) : kvT(); }
const kvH = (v, x) => { const n = [...v.normalize('NFC')].filter(c => /[ㄱ-ㅣ가-힣]/.test(c)).length; return `한글 ${n}글자 · 자음과 모음으로 나누어 모두 ${x.length}자로 들어가요`; };
const PWO = n => `<div class="po"><label class="x"><input type="checkbox" id="shw"><span>비밀번호 보기</span></label>${HANB()}${n ? '' : '<button type="button" class="t ht" data-act="hint">힌트</button>'}</div>`;
const KV = () => '<small id="kv" class="kv">' + kvT() + '</small>', PS = '<div id="ps" class="ps" role="status"></div>', PM = '<div id="pm" class="ps" role="status"></div>', HNT = '<div id="hf" class="hf" hidden><input type="text" id="ph" aria-label="비밀번호 힌트" placeholder="나만 알아볼 힌트 (안 적어도 돼요)" maxlength="40" autocomplete="off"><small>이 기기에만 남아요. 이 기기를 든 사람은 볼 수 있으니 비밀번호를 그대로 적지 마세요.</small></div>', KEEPPW = '<div class="n">종이에 적어 안전한 곳에 두세요. 잊으면 관리자도 찾아 줄 수 없어요.</div>';
/* 자료함만 비밀번호를 물음. 적는 동안에는 다시 그리지 않음 */
const NOWAY = /^(인터넷 연결|서버 연결)/, NET = '보안 대화방의 지난 대화와 자료함은 인터넷에 연결돼 있어야 열려요';
const netUp = () => { view.noNet = 0; view.vg = 0; if (!view.pg && view.tab === 'vt' && !VK) paint(); };
addEventListener('online', () => { if (K && host && host.isConnected && !view.pg && view.tab === 'vt' && !VK && !q('#p1')) netUp(); });
/* 다른 내 기기에 자료함이 있음 (아직 같이 쓰기 전이라도). 끊은 기기의 것은 안 셈 */
const vsOth = () => vsS() && st.devs.some(d => d.id !== st.dv && d.vl);
/* 바이오인증만 쓰는 사람도 열쇠를 새로 맞춰야 할 때: 비밀번호 칸을 먼저 */
const bioPw = () => { if (!K || !K.bio || !bioApi() || !vsS()) return ''; const n = nkOf(); return n && box.nkx !== n.lid ? (K.g > 0 ? 'nk' : 'jn') : K.g > 0 && st.vg.c && st.vg.g === K.g ? 'c' : ''; }, BPT = { nk: '자료함 열쇠가 새로 바뀌었어요. 비밀번호를 한 번 넣으면 다시 맞춰져요.', jn: '다른 내 기기와 자료함을 같이 쓰려면 비밀번호를 한 번 넣어 주세요.', c: '끊은 기기가 있어서 자료함 열쇠를 새로 바꿔요. 비밀번호를 한 번 넣어 주세요.' };
/* 1.26.3 아직 새 판이 아닌 다른 내 기기의 이름 */
const oldN = () => { const m = (st.devs.find(d => d.id === st.dv) || {}).name; return [...new Set(st.devs.filter(d => d.id !== st.dv && !d.vz).map(d => (d.name === m ? '다른 ' : '') + `'${d.name}'`))].join(', '); };
/* 1.26.4 비밀번호 만들기 칸을 열어 둔 사이 다른 내 기기가 자료함을 만들었으면 (적던 중이라도) 안내로 바꿈. 만드는 중이면 그대로 */
const vmOld = () => !!root && !!q('[data-f=vmake]') && !view.mk && !!(nkOf() || vsHas() || vsOth()) && !q('[data-f=vmake] button.a').disabled;
function gateV() {
  const vo = vMe(), off = vo || (K.lid && (lkRow(K.lid) || {}).off), un = vo && K && vsS() && (K.lid || st.vg.g > 0), ot = un && st.devs.some(d => !d.vo); if (un && q('[data-f=vunl]') && (q('#p1').value || root.activeElement === q('#p1'))) return; const sg = [K.vpk ? 1 : 0, bioPw(), nkOf() ? 1 : 0, vsOn() ? 1 : 0, st && st.cached ? 1 : 0, view.mk || 0].join(); const mkO = vmOld(); if (view.vg && q('#p1') && !off && !mkO && (view.vg === sg || q('#p1').value || (q('#p2') && !nkOf() && !vsHas() && !vsOth()) || view.bioRun || K.opn)) { bwUp(); return; } const ov = view.vg && q('[data-f=vopen]'), oe = ov ? ov.querySelector('.e').textContent : '', of = ov && root.activeElement === q('#p1'); view.vg = sg; const bp = bioPw(), bio = !bp && K.bio && bioApi(), lag = !bp && !!(K.vpk && K.g > 0 && nkOf()); head('자료함', 0, '', bio ? '바이오인증이나 비밀번호로 열어요' : K.vpk ? '비밀번호로 잠겨 있어요' : nkOf() || vsHas() || vsOth() ? '내 다른 기기에 자료함이 있어요' : '나만 여는 비밀번호를 만들어 주세요');
  if (un) { body(`<form class="c" data-f="vunl"><b>이 기기의 자료함을 막아 두었어요</b><p>${ot ? '자료함 비밀번호를 넣으면 여기서 풀 수 있어요. 막지 않은 다른 내 기기에서는 [내정보] → [다른 기기 연동] → [자료함 막기 풀기]로 풀 수 있어요.' : '막지 않은 다른 내 기기가 없어서 여기서 풀 수 있어요. 자료함 비밀번호를 넣어 주세요.'}</p>${PWO(1)}<input ${PWI()} id="p1" aria-label="자료함 비밀번호" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false">${KV()}<div class="e" role="alert"></div><button class="a">막기 풀기</button></form>`); return; }
  if (off) { body('<div class="c"><b>' + (vo ? '이 기기의 자료함을 막아 두었어요' : '이 휴대폰의 자료함을 막아 두었어요') + '</b><p>비밀번호를 넣어도 열리지 않아요. 다시 쓰려면 ' + (vo ? '다른 내 기기에서 [내정보] → [다른 기기 연동] → [자료함 막기 풀기]를 눌러 주세요.' : '다른 기기의 웹(malnmal.com)에서 [내정보] → [휴대폰 자료함 막기]로 풀어 주세요.') + '</p></div>'); return; }
  if ((K.lid || lkSrv()) && (navigator.onLine === false || view.noNet)) { body('<div class="c"><b>' + (navigator.onLine === false ? '지금 인터넷이 연결되어 있지 않아요' : '지금 서버에 연결되지 않아요') + '</b><p>' + NET + '</p><button class="a" data-act="net">다시 시도</button></div>'); return; }
  if (K.vpk) body(`${bio ? `<div class="c"><button class="a" data-act="bio">바이오인증으로 열기</button></div>` : bwH()}<form class="c" data-f="vopen"><b>자료함 비밀번호</b>${bp || lag ? `<p class="bpw">${BPT[bp || 'nk']}</p>` : bio && K.g === 0 && vsOn() ? '<p class="bpw">비밀번호로 한 번 열면 다른 내 기기에서도 같은 자료함을 쓸 수 있어요.</p>' : ''}${PWO()}<input ${PWI()} id="p1" aria-label="자료함 비밀번호" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false">${KV()}${K.lid ? `<small>${NET}</small>` : ''}<div class="e" role="alert"></div><button class="a">열기</button></form>${bp ? '<button class="t" data-act="bioN">비밀번호가 기억나지 않아요</button>' : '<button class="t" data-act="forgotV">비밀번호를 잊었어요</button>'}`);
  else if (view.mk) body0();
  else if (nkOf()) body(`<form class="c" data-f="vjoin"><b>쓰던 자료함 비밀번호를 넣으면 같은 자료함이 열려요</b><p>자료함 비밀번호를 한 번 넣은 기기끼리는 자료함을 같이 써요.</p>${PWO(1)}<input ${PWI()} id="p1" aria-label="쓰던 자료함 비밀번호" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false">${KV()}<small>${NET}</small><div class="e" role="alert"></div><button class="a">열기</button></form><button class="t" data-act="fgJ">비밀번호를 잊었어요</button>`);
  else if (vsHas()) body(`<div class="c"><b>쓰던 자료함을 받아 오는 중이에요</b><p>${oldN() ? `먼저 ${esc(oldN())}에서 말앤말을 한 번 열어 주세요. 그 기기가 아직 새 판이 아니라서 자료함을 받아 올 수 없어요. 이제 안 쓰는 기기면 [내정보] → [다른 기기 연동]에서 끊어 주세요.` : '쓰던 기기에서 말앤말 대화방을 한 번 열어 주세요. 그 기기를 이제 안 쓰면 [내정보] → [다른 기기 연동]에서 끊은 뒤 새로 만들 수 있어요.'}</p><button class="a" data-act="net">다시 확인</button></div>`);
  else if (vsOth() && !vsOn()) { const L = oldN(); body(`<div class="c"><b>먼저 ${esc(L || '다른 내 기기')}에서 말앤말을 한 번 열어 주세요</b><p>그 기기가 아직 새 판이 아니라서 자료함을 같이 쓰기 전이에요. 이제 안 쓰는 기기면 [내정보] → [다른 기기 연동]에서 끊어 주세요.</p><button class="a" data-act="net">다시 확인</button></div><button class="t" data-act="mkV">따로 만들기</button>`); }
  else if (vsOth()) body(`<div class="c"><b>쓰던 기기에서 자료함을 비밀번호로 한 번 열어 주세요</b><p>다른 내 기기에 자료함이 있어요. 바이오인증이 아니라 비밀번호로 한 번 열면, 여기서도 그 비밀번호로 같은 자료함이 열려요.</p><button class="a" data-act="net">다시 확인</button></div><button class="t" data-act="mkV">따로 만들기</button>`);
  else body0(); bwNote();
  function body0() { body(`<form class="c" data-f="vmake"><b>자료함 비밀번호 만들기</b><p>대화방에서 다운받은 자료를 비밀번호로 잠가 두는 곳이에요. 다운받은 자료는 대화방에서 빠지고 여기에만 있어요.</p><small>${PWH}</small>${PWO()}${HNT}${PINS('p1', '새 비밀번호')}${PS}${PINS('p2', '한 번 더')}${PM}${KV()}${KEEPPW}<div class="e" role="alert"></div>${bioApi() && bioA !== 'hw' ? `<small id="bwN" class="bwn">${BWN.ok}</small>` : ''}<button class="a">만들기</button></form>`); }
  const k = K, i = q('#p1'); if (!bio) foc1(i); if (ov && q('[data-f=vopen]')) { if (oe) q('[data-f=vopen] .e').textContent = oe; if (of) i.focus(); }   /* 1.26.2 다시 그려도 적혀 있던 까닭과 커서를 그대로 둠 */ if (k.vpk && !k.lid) getA(k.acc).then(a => { if (a && a.pin && i.isConnected) pinInput(i); }).catch(() => { });
  const now9 = !nkOf() && (!(K.g > 0) || !!(st && st.devs && st.devs.length === 1 && st.vg && !st.vg.c));   /* 1.26.2 기기가 한 대뿐이었거나 같이 쓰기 전이면 */
  if (bio && !view.ba && !document.hidden && (now9 || !(st && st.cached && navigator.onLine !== false))) { view.ba = 1; ACT.bio(); }   /* 비밀번호가 필요한 때인지 서버의 답으로 안 뒤에 */
  else if (bio && !view.ba && !view.bt) { const w = view; w.bt = setTimeout(() => { w.bt = 0; if (K !== k || view !== w || VK || w.ba || K.opn || document.hidden || !K.bio || bioPw() || !q('[data-act=bio]') || (q('#p1') || {}).value) return; w.ba = 1; ACT.bio(); }, 2500); }
  bwUp(); bwAsk();
}
/* 짧은 비밀번호로 연 자료함: 새 비밀번호를 정해야 보임 */
function gateN() {
  if (view.vn && q('[data-f=vnew]')) return; view.vn = 1; head('자료함', 0, '', '비밀번호를 새로 정해 주세요');
  body(`<form class="c" data-f="vnew">${K.weak === 4 ? '<b>새 비밀번호를 정해 주세요</b><p>바이오인증으로 열었어요. 자료는 그대로 있어요. ' + (vsS() && st.vg.g > K.g ? '새 비밀번호를 정한 뒤, 다른 내 기기는 쓰던 비밀번호로 먼저 열고 [맞추기]에 새 비밀번호를 넣어 주세요.' : '새 비밀번호를 정하면 다른 내 기기에서도 그 비밀번호로 열려요.') + '</p>' : K.weak === 3 ? '<b>새 비밀번호를 정해 주세요</b><p>복구 번호로 열었어요. 자료는 그대로 있어요. 새 비밀번호를 정하면 쓰던 복구 번호는 더 쓸 수 없어요.</p>' : K.weak === 2 ? '<b>비밀번호를 한 번만 다시 정해 주세요</b><p>이제 한글로 쳐도 영문으로 들어가서, 어느 자판으로도 열 수 있어요. 자료는 그대로 있어요.</p>' : '<b>더 긴 비밀번호로 바꿔 주세요</b><p>자료함을 더 안전하게 지키려고 숫자 6자리 대신 긴 비밀번호를 써요. 한 번만 바꾸면 되고 자료는 그대로 있어요.</p>'}<small>${PWH}</small>${PWO()}${HNT}${PINS('p1', '새 비밀번호')}${PS}${PINS('p2', '한 번 더')}${PM}${KV()}${KEEPPW}<div class="e" role="alert"></div><button class="a">바꾸기</button></form>`); foc1(q('#p1'));
}
/* 비밀번호가 조건에 맞는지 칠 때마다 알려 줌 */
function psSet() {
  const e = q('#ps'), m = q('#pm'), a = q('#p1'), b = q('#p2'); if (!e || !a || !b) return; const put = (x, ok, t) => { if (x.dataset.t === t) return; x.dataset.t = t; x.className = 'ps ' + (ok ? 'ok' : 'no'); x.innerHTML = t ? ic(ok ? 'lock' : 'wrn') + `<span>${esc(t)}</span>` : ''; };
  const v = a.value, had = rawOf.has(toKeys(v)), k = pwOf(v), w = v ? pwBad(k) : ''; if (!had && k !== v) rawOf.delete(k); put(e, !w, !v ? '' : w || '안전한 비밀번호예요');
  const same = toKeys(b.value) === k; put(m, same, !b.value ? '' : same ? '두 비밀번호가 같아요' : '두 비밀번호가 아직 달라요');
}
/* 힌트에 비밀번호가 (여섯 자 넘게) 들어 있으면 막음 */
const hintBad = (h, p) => { const f = x => toKeys(x).toLowerCase().replace(/[^a-z0-9]/g, ''), a = f(h), b = f(p), n = Math.min(6, b.length); if (n) for (let i = 0; i + n <= b.length; i++) if (a.includes(b.slice(i, i + n))) return '힌트에 비밀번호가 들어 있어요 · 다르게 적어 주세요'; return ''; };
const hintSet = async h => { let was = 0; await updA(K.acc, a => { was = !h && a.hint ? 1 : 0; if (h) a.hint = h; else delete a.hint; }); return h == null && was ? ' · 예전 힌트는 지웠어요' : ''; };
const rcOk = () => !!(K && K.lid && verOk(1, 7, 3)), rcId = id => 'r' + id.slice(1), rcHas = () => !!(K && K.lid && (lkRow(K.lid) || {}).rc);
function pinInput(i) { i.placeholder = '숫자 6자리'; i.inputMode = 'numeric'; i.pattern = '[0-9]*'; i.maxLength = 6; const go6 = () => { if (PIN.test(i.value)) { const f = i.form, b = f && f.querySelector('button.a'); if (b && !b.disabled) f.requestSubmit ? f.requestSubmit(b) : b.click(); } }; i.addEventListener('input', go6); go6(); }
/* ---------- 1.15.0 자료함 찾기: 서버에 묻지 않고, 이 기기에 열려 있는 이름표만으로 치는 즉시 거름 ----------
   띄어 쓴 말은 모두 들어 있는 것만. 첫소리(ㅎㅇㄹ)와 치는 중인 글자(공하 → 공항)도 찾음. 자료함이 잠기면 이름표와 함께 사라짐 */
const CH1 = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JU1 = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ', 'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'], JO1 = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const jaS = (t, f) => { let o = ''; for (const c of t) { const n = c.charCodeAt(0) - 44032; o += n >= 0 && n < 11172 ? f(n) : c; } return o; }, choS = t => jaS(t, n => CH1[n / 588 | 0]), jamS = t => jaS(t, n => CH1[n / 588 | 0] + JU1[(n % 588) / 28 | 0] + JO1[n % 28]), norm = t => String(t || '').normalize('NFC').toLowerCase();
const VKI = { '': 'grd', doc: 'doc', image: 'pic', video: 'film', audio: 'wave', text: 'pen' }, VK1 = { doc: ['문서', o => o.kind === 'pdf' || o.kind === 'file'], image: ['이미지', o => o.kind === 'image'], video: ['동영상', o => o.kind === 'video'], audio: ['음성', o => o.kind === 'audio'], text: ['글', o => o.kind === 'text'] };
const VSO = { '': ['최신순', (a, b) => (b.star || 0) - (a.star || 0) || b.at - a.at], old: ['오래된순', (a, b) => a.at - b.at], name: ['이름순', (a, b) => titleOf(a).localeCompare(titleOf(b), 'ko', { numeric: true })], big: ['큰 파일순', (a, b) => (b.size || 0) - (a.size || 0)], who: ['보낸 사람순', (a, b) => whoN(a).localeCompare(whoN(b), 'ko') || b.at - a.at], room: ['대화방순', (a, b) => bundle(keyOf(a)).n.localeCompare(bundle(keyOf(b)).n, 'ko') || b.at - a.at] };
const whoK = o => o.f === 'own' ? 'own' : o.mine ? 'me' : o.f, whoN = o => o.f === 'own' ? '내가 담은 파일' : o.mine ? '나' : personOf(o.f) ? nameOf(o.f) : o.name || '알 수 없음';
const d0 = n => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() - n * 86400000; }, monK = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }, monN = k => `${k.slice(0, 4)}년 ${+k.slice(5)}월`, VDT = { d0: ['오늘', 0], d6: ['최근 7일', 6], d29: ['최근 30일', 29] };
const dtN = v => VDT[v] ? VDT[v][0] : monN(v), dtOk = v => VDT[v] ? (x => o => o.at >= x)(d0(VDT[v][1])) : o => monK(o.at) === v;
/* 이름표: 자료마다 한 번만 만들어 둠. 방 이름이나 사람 이름이 바뀌면 다시 만듦 */
let vIx = new WeakMap(); const ixOf = (o, rn, wn) => { let x = vIx.get(o); if (x && x.rn === rn && x.wn === wn && x.fn === o.fn) return x; const d = new Date(o.at), y = d.getFullYear(), m = d.getMonth() + 1, a = d.getDate(), t = norm(o.kind === 'text' ? o.text : titleOf(o)), n = t + '\n' + norm(rn + '\n' + wn); x = { rn, wn, fn: o.fn, s: n + '\n' + t.replace(/\s+/g, '') + '\n' + KIND[o.kind].toLowerCase() + '\n' + monK(o.at) + '-' + String(a).padStart(2, '0') + `\n${y}년 ${m}월 ${a}일\n${m}월${a}일\n${m}.${a}`, c: choS(n), j: '' }; vIx.set(o, x); return x; };
/* 한 글자씩 칠 때마다 부름 */
function vtFind(L, text) {
  const W = norm(text).split(/\s+/).filter(Boolean); if (!W.length) return L; const R = new Map(), P = new Map(), X = L.map(o => { const k = keyOf(o), p = whoK(o) + '|' + (o.name || ''); if (!R.has(k)) R.set(k, bundle(k).n); if (!P.has(p)) P.set(p, whoN(o)); return ixOf(o, R.get(k), P.get(p)); });
  const T = W.map(w => /^[ㄱ-ㅎ]+$/.test(w) ? [w, 1] : [w, 0]), hit = L.filter((o, i) => T.every(([w, c]) => X[i][c ? 'c' : 's'].includes(w))); if (hit.length || !/[ㄱ-힣]/.test(text)) return hit;
  const J = W.map(jamS); return L.filter((o, i) => { const x = X[i]; if (!x.j) x.j = jamS(x.s); return J.every(w => x.j.includes(w)); });
}
const markT = (t, w) => { const n = norm(t), W = norm(w).split(/\s+/).filter(x => x && n.includes(x)).sort((a, b) => b.length - a.length); if (!W.length || n.length !== t.length) return esc(t); let o = '', i = 0; while (i < t.length) { const m = W.find(x => n.startsWith(x, i)); if (m) { o += '<mark>' + esc(t.slice(i, i + m.length)) + '</mark>'; i += m.length; } else o += esc(t[i++]); } return o; };
const VN = 60; let vtL = [], vtR = [], vtO = null;
const mmss = n => `${n / 60 | 0}:${String(Math.round(n) % 60).padStart(2, '0')}`;
function vtRow(o) {
  const sel = view.sel, d = new Date(o.at), y = d.getFullYear(), day = (y !== new Date().getFullYear() ? y + '.' : '') + (d.getMonth() + 1) + '.' + d.getDate(), k = keyOf(o), w = whoN(o), rn = k === 'own' ? '' : bundle(k).n, info = [vmAway(o) ? (box.vw || {})[o.id] ? '가져오는 중' : '다른 기기에 있어요' : '', w === '나' ? '내가 보냄' : w, rn === w ? '' : rn, day].filter(Boolean).join(' · ');
  if (box.vg) return `<div class="vgc" data-n="${esc(titleOf(o))}"><button data-act="${sel ? 'selOne' : 'item'}"${sel ? '' : ' data-lp="fmenu"'} data-v="${esc(o.id)}"${sel ? ` aria-pressed="${sel.includes(o.id)}"` : ''}>${o.kind === 'image' || o.kind === 'video' ? `<canvas class="kt ${o.kind}" data-tn="${esc(o.id)}" width="120" height="120"></canvas>` : kt(o)}${o.kind === 'video' && o.sec ? `<i class="vs1">${mmss(o.sec)}</i>` : ''}<b>${lk(o)}${markT(titleOf(o), view.q || '')}</b><small>${esc(info)}</small>${sel ? `<span class="ck" aria-hidden="true">${ic('check')}</span>` : ''}</button></div>`;
  return `<div class="rr" data-n="${esc(titleOf(o))}"><button class="rw" data-act="${sel ? 'selOne' : 'item'}"${sel ? '' : ' data-lp="fmenu"'} data-v="${esc(o.id)}"${sel ? ` aria-pressed="${sel.includes(o.id)}"` : ''}>${o.kind === 'image' || o.kind === 'video' ? `<canvas class="kt ${o.kind}" data-tn="${esc(o.id)}" width="120" height="120"></canvas>` : kt(o)}${o.kind === 'video' && o.sec ? `<i class="vs1">${mmss(o.sec)}</i>` : ''}<span class="g"><b>${lk(o)}${markT(titleOf(o), view.q || '')}</b><small>${esc(info)}${o.dr ? ' · <span class="e">지우기 요청이 왔어요</span>' : ''}</small></span>${sel ? `<span class="ck" aria-hidden="true">${ic('check')}</span>` : ''}</button>${sel ? '' : `<button class="i st" data-act="star" data-v="${esc(o.id)}" aria-label="즐겨찾기" aria-pressed="${!!o.star}">${ic('star')}</button><button class="i" data-act="fmenu" data-v="${esc(o.id)}" aria-label="더 보기">${ic('dots')}</button>${o.size ? `<small class="sz1">${mb(o.size)}</small>` : ''}`}</div>`;
}
/* 보이는 만큼만 그림: 수천 개여도 첫 60개만, 아래로 내리면 이어서 */
function vtDraw(keep) {
  const e = q('#vl'); if (!e) return; vtR = vtFind(vtL, view.q || ''); if (!keep) view.vn = VN; const n = Math.min(vtR.length, Math.max(VN, view.vn || VN)); view.vn = n;
  q('#vc').textContent = vtR.length === vtL.length ? `총 ${vtL.length.toLocaleString()}개` : `${vtL.length.toLocaleString()}개 가운데 ${vtR.length.toLocaleString()}개`;
  e.innerHTML = vtR.length ? `<div class="${box.vg ? 'vg2' : 'ls fl2'}">${vtR.slice(0, n).map(vtRow).join('')}</div><i id="vm1"></i>` : '<p class="m" id="none" style="text-align:center;padding:16px">찾는 것이 없어요</p>'; nails(); vtMore();
}
function vtMore() {
  if (vtO) vtO.disconnect(); const m = q('#vm1'); if (!m || view.vn >= vtR.length) return;
  vtO = new IntersectionObserver(E => { if (!E.some(x => x.isIntersecting) || !m.isConnected) return; const b = m.previousElementSibling, n = Math.min(vtR.length, view.vn + VN); b.insertAdjacentHTML('beforeend', vtR.slice(view.vn, n).map(vtRow).join('')); view.vn = n; nails(); vtMore(); }, { root: q('main'), rootMargin: '600px' }); vtO.observe(m);
}
/* 고르는 단추: 이름 · 지금 고른 것 · 있는 것만 개수와 함께 */
const vtBase = () => { const f = box.folders.find(x => x.id === view.folder), U = [...items.values()].filter(o => o.v && !(box.hz && sec(o) && !o.mine)); return f ? U.filter(o => o.folder === f.id) : view.rk ? U.filter(o => !o.folder && keyOf(o) === view.rk) : U; };
const vtF = { fk: o => keyOf(o) === view.fk, fw: o => whoK(o) === view.fw, fl: o => VK1[view.fl][1](o), fd: o => dtOk(view.fd)(o) }, vtCut = no => { const F = Object.keys(vtF).filter(x => x !== no && view[x]), g = view.fd && no !== 'fd' ? dtOk(view.fd) : null; return vtBase().filter(o => F.every(x => x === 'fd' ? g(o) : vtF[x](o))); };
const tally = (L, f) => { const m = new Map(); for (const o of L) m.set(f(o), (m.get(f(o)) || 0) + 1); return m; };
function listVt() {
  if (!VK) { gateV(); myNote(); return; } if (K.weak) { gateN(); return; } if (myNext()) return;
  const f = box.folders.find(x => x.id === view.folder), rk = view.rk, vm = view.vm || '', deep = !!(f || rk), fl = view.fl || '', sel = view.sel, names = l => esc(l.map(titleOf).join(' ')), all = deep || !vm; if (view.sel && !all) view.sel = null;
  const chip = (a, n, on) => `<button data-act="vf" data-v="${esc(a)}" aria-pressed="${!!on}" aria-haspopup="dialog">${esc(on || n)} <span aria-hidden="true">▾</span></button>`;
  const list = () => { const A = vtBase(); if (view.so == null) view.so = VSO[box.vso] ? box.vso : ''; vtL = vtCut().sort(VSO[view.so][1]); const any = view.fk || view.fw || view.fd || fl;
    return `${sel ? `<div class="r"><span class="g" style="padding-left:6px">${sel.length}개 골랐어요</span><button data-act="selMove"${sel.length ? '' : ' disabled'}>옮기기</button><button data-act="selDel"${sel.length ? '' : ' disabled'}>지우기</button></div>` : ''}
  <div class="chs vk vt1" role="group" aria-label="종류">${[['', '전체'], ...Object.keys(VK1).map(k => [k, VK1[k][0]])].map(([v, t]) => `<button data-act="fl" data-v="${esc(v)}" aria-pressed="${fl === v}">${ic(VKI[v])}<span>${t}</span></button>`).join('')}</div>
  ${A.length ? `<div class="chs vk vf" role="group" aria-label="골라 보기">${rk ? '' : chip('fk', '대화방', view.fk && bundle(view.fk).n)}${chip('fw', '보낸 사람', view.fw && vtWn(view.fw))}${chip('fd', '날짜', view.fd && dtN(view.fd))}</div>
  <div class="r vcn"><small class="g" id="vc" role="status"></small>${any ? '<button class="t" data-act="vfX">모두 풀기</button>' : ''}<button class="t" data-act="vf" data-v="so" aria-label="정렬: ${VSO[view.so][0]}">${VSO[view.so][0]} ▾</button><span class="vg1" role="group" aria-label="보는 모양"><button data-act="vg" data-v="0" aria-label="목록으로" aria-pressed="${!box.vg}">${ic('lst')}</button><button data-act="vg" data-v="1" aria-label="바둑판으로" aria-pressed="${!!box.vg}">${ic('grd')}</button></span></div>` : ''}
  ${!deep && nkOf() ? `<form class="c" data-f="vjoin">${K.g > 0 ? `<b>자료함 열쇠가 새로 바뀌었어요</b><p>비밀번호를 한 번 넣으면 다시 맞춰져요. 다른 기기에서 비밀번호를 바꿨으면 새 비밀번호를 넣어 주세요.</p>` : `<b>다른 내 기기의 자료함과 하나로 합칠 수 있어요</b><p>그 기기에서 쓰는 자료함 비밀번호를 넣어 주세요. 이 기기에 있는 자료는 그대로 남고, 다음부터는 그 비밀번호로 열어요.</p>`}${PWO(1)}<input ${PWI()} id="p1" aria-label="다른 기기의 자료함 비밀번호" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false">${KV()}<small>${NET}</small><div class="e" role="alert"></div><button class="a">${K.g > 0 ? '맞추기' : '합치기'}</button><button type="button" class="t" data-act="fgJ">비밀번호를 잊었어요</button></form>` : ''}${box.hz && !deep ? '<div class="c" role="status"><b>오래 쉬었던 기기예요</b><small>그동안 지운 자료를 맞추고 있어요. 다른 내 기기에서 말앤말 대화방을 한 번 열면 보안 파일도 보여요. 그 기기를 이제 안 쓰면 [내정보] → [다른 기기 연동]에서 끊어 주세요.</small></div>' : ''}${box.vfull && !deep ? '<div class="c" role="status"><b>저장 공간이 모자라요</b><small>다른 기기의 자료를 더 받지 못했어요. 쓰던 기기의 자료는 그대로 있어요.</small><button data-act="vfOk">다시 받기</button></div>' : ''}${box.rcx && !deep ? '<div class="c" role="status"><b>복구 번호를 다시 만들어 주세요</b><small>자료함 열쇠가 새것으로 바뀌어서 쓰던 복구 번호로는 더 열 수 없어요. [자료함 보안 설정]에서 만들 수 있어요.</small><button data-act="rcxOk">알겠어요</button></div>' : ''}${K.vbad && !deep ? `<div class="c vbd" role="status"><b>이 기기에서 열리지 않는 자료가 ${K.vbad}개 있어요</b><small>이 자료를 잠근 열쇠가 지금 자료함에 없거나 저장된 내용이 상했어요. 지우지 않고 그대로 두었어요.</small></div>` : ''}${vtL.length ? '<div id="vl"></div>' : A.length ? '<div class="c"><p>고른 조건에 맞는 자료가 없어요.</p></div>' : `<div class="c"><p>${f ? '이 폴더는 비어 있어요.' : '아직 담은 자료가 없어요.'}</p><small>${f ? '자료를 길게 누르거나 [⋯]를 눌러 이 폴더로 옮길 수 있어요.' : '대화방에서 다운받은 자료와 내가 보낸 보안 파일이 여기에 들어와요. 오른쪽 아래 단추로 내 파일도 담을 수 있어요.'}</small></div>`}`; };
  const byRoom = () => { const m = new Map(); for (const o of inVault('')) m.set(keyOf(o), [...(m.get(keyOf(o)) || []), o]); return m.size ? `<div class="ls gp">${[...m].map(([k, l]) => { const x = bundle(k); return `<button class="rw" data-act="rk" data-v="${esc(k)}" data-n="${esc(x.n)} ${names(l)}">${picImg(x.p)}<span class="g"><b>${esc(x.n)}</b><small>${l.length}개</small></span></button>`; }).join('')}</div>${NONE}` : '<div class="c"><p>대화방별로 묶인 자료가 없어요.</p></div>'; };
  const byFd = () => box.folders.length ? `<div class="fos">${box.folders.map(x => `<button class="fo" data-act="fd" data-v="${esc(x.id)}" data-n="${esc(x.name)} ${names(inVault(x.id))}">${FOLDER}<b>${esc(x.name)}</b><small>${inVault(x.id).length}개</small></button>`).join('')}</div>${NONE}` : '<div class="c"><p>아직 만든 폴더가 없어요.</p><small>위의 [＋ 새 폴더]로 만들고, 자료를 길게 눌러 옮겨 보세요.</small></div>';
  head(f ? f.name : rk ? bundle(rk).n : '자료함', deep, sel ? '<button class="t" data-act="selOn">고르기 끝</button>' : deep ? '' : `<button class="sq" data-act="vset" aria-label="보기 · 정리">${ic('gear')}</button>`, deep ? '' : '학습 자료와 파일을 안전하게 관리해요', deep ? '' : `<span class="fdi" aria-hidden="true">${FOLDER}</span>`);
  body(`${f ? '<div class="r"><button class="t" data-act="fdRen">폴더 이름 바꾸기</button><button class="t" data-act="fdDel">폴더 지우기</button></div>' : ''}${deep || sel ? '' : MYB('myOpen')}${srch('이름 · 대화방 · 사람 · 날짜로 찾기', view.q)}
  ${!deep && vm ? `<div class="chs" role="group" aria-label="묶어 보기">${[['', '전체'], ['room', '대화방별'], ['fd', '내 폴더']].map(([v, t]) => `<button data-act="vm" data-v="${esc(v)}" aria-pressed="${vm === v}">${t}</button>`).join('')}</div>` : ''}${all ? list() : vm === 'room' ? byRoom() : `<button class="sm" data-act="fdNew"><span class="g">＋ 새 폴더</span></button>${byFd()}`}${sel ? '' : `<button class="fab" data-act="up" aria-label="내 파일 담기">${ic('cloud')}</button>`}`); if (all) vtDraw(true); else if (view.q) flt();
}
const vtWn = k => { if (k === 'own') return '내가 담은 파일'; if (k === 'me') return '나'; const o = [...items.values()].find(x => x.v && whoK(x) === k); return o ? whoN(o) : '알 수 없음'; };
const sentTo = o => { const s = st.sent.find(x => x.id === o.id); return s ? s.to : []; };
function stat1(t) {
  if (t.st === 'gone') return '거둬들였어요'; if (t.st === 'exp') return '안 받아서 지워졌어요'; if (t.st === 'lost') return '받지 못했어요 (상대가 새로 시작함)';
  if (t.dr) return t.da === 'ok' ? '상대가 지웠어요' : t.da === 'keep' ? '상대가 보관하기로 했어요' : '지우기를 요청했어요';
  return t.rd ? '읽음' : t.got ? '받음' : '보냄';
}
function stat(o) {
  const T = sentTo(o), n = f => T.filter(f).length; if (!T.length) return ''; if (T.length === 1) return stat1(T[0]);
  if (T.some(t => t.dr || t.st === 'gone')) return `지우기 요청 · ${n(t => t.st === 'gone' || t.da === 'ok')}/${T.length} 지움`;
  const nr = n(t => t.nr); if (nr === T.length) return `받음 ${n(t => t.got)}/${T.length}`; return `읽음 ${n(t => t.rd)} · 안 읽음 ${n(t => !t.rd && !t.nr)}${nr ? ` · 표시 끔 ${nr}` : ''}`;
}
/* 1.17.0 둘만의 글: 보냄 → 도착 → 읽음. 앱을 깔았는지 · 지웠는지는 알 수 없으므로 아는 것만 말함 */
const whoT = t => { const p = personOf(t.c), s = seenT(t.c); return `✓ 보냈어요\n${t.got ? `✓ ${t.name}님 기기에 도착했어요 (${when(t.got)})` : `· ${t.name}님 기기에는 아직 도착하지 않았어요`}\n${t.nr ? '· 읽었는지는 알 수 없어요 (나나 상대가 읽음 표시를 껐어요)' : t.rd ? `✓ 읽었어요 (${when(t.rd)})` : '· 아직 안 읽었어요'}${t.got ? '' : `\n\n${p && !p.ok ? '상대가 지금 대화방을 쓸 수 없는 상태예요.' : '상대가 말앤말을 열면 도착해요.'} 휴대폰이 꺼졌는지, 앱을 지웠는지는 알 수 없어요.`}${s ? isOn(t.c) ? '\n지금 온라인이에요' : `\n마지막 접속: ${s.replace(' 접속', '')}` : ''}`; };
const hm = t => { const d = new Date(t), h = d.getHours(); return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + ':' + d.getMinutes().toString().padStart(2, '0'); };
/* 이 공부방에서 답을 기다리는 지우기 요청 (자료함에 담은 것도, 방에서 치운 것도) · 방 맨 위에 붙여 둠 */
const drW = L => { const n = L.filter(o => o.kind === 'text').length; return n === L.length ? '글' : n ? '글 · 자료' : '자료'; }, drS = o => o.kind === 'text' ? '글을' : '자료를';
const delIn = k => [...items.values()].filter(o => !o.mine && o.dr && keyOf(o) === k).sort((a, b) => b.dr - a.dr);
const delBar = k => { const L = delIn(k); if (!L.length) return ''; const w = [...new Set(L.map(o => o.name))]; return `<div class="n" role="alert"><b>${esc(w[0])}님${w.length > 1 ? ` 외 ${w.length - 1}명` : ''}이 ${drW(L)} ${L.length}개를 지워 달라고 했어요</b>${L.slice(0, 3).map(o => `<div class="r" style="margin-top:8px"><span class="g" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(titleOf(o))}</span><button data-act="ansOk" data-v="${esc(o.id)}">지우기</button><button data-act="ansKeep" data-v="${esc(o.id)}">보관하기</button></div>`).join('')}${L.length > 3 ? `<small>그 밖에 ${L.length - 3}개</small>` : ''}${L.length > 1 ? `<div class="r" style="margin-top:8px"><button class="a g" data-act="ansAll" data-v="${esc(k)}">${L.length}개 모두 지우기</button></div>` : ''}</div>`; };
const askBox = o => o.dr && !(view.pg === 'room' && delIn(view.k).slice(0, 3).includes(o)) ? `<div class="n"><b>${esc(o.name)}님이 이 ${drS(o)} 지워 달라고 했어요</b><div class="r" style="margin-top:8px"><button class="a g" data-act="ansOk" data-v="${esc(o.id)}">지우기</button><button class="g" data-act="ansKeep" data-v="${esc(o.id)}">보관하기</button></div></div>` : '';
const TICK = '<svg viewBox="0 0 24 16" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9l4 4L15 3M11 12l1 1L22 3"/></svg>';
/* a: 앞 글 · z: 뒤 글. 같은 사람이 이어 쓴 글은 얼굴을 한 번만, 같은 분에 쓴 글은 시각을 마지막에만 */
const reH = o => { const L = reOf(o); return L.length ? `<div class="res">${L.map(([e, C]) => `<button data-act="reT" data-v="${esc(o.id)}|${esc(e)}" aria-pressed="${C.includes(st.code)}" aria-label="${e} ${C.length}명">${e}${C.length > 1 ? ` <b>${C.length}</b>` : ''}</button>`).join('')}</div><button class="rep" data-act="menu" data-v="${esc(o.id)}" aria-label="반응 더하기">${ic('plus')}</button>` : ''; };
/* 답장: 원래 글은 이 기기에 있는 것을 찾아 보여 줌 */
const qOf = (id, k) => { const z = id && items.get(id); return z && keyOf(z) === k && z.kind !== 'sys' && !z.h && !hid(z) ? z : null; }, qName = z => z.mine ? '나' : personOf(z.f) ? nameOf(z.f) : z.name, qText = z => z.kind === 'text' ? titleOf(z) : KIND[z.kind] + ' ' + (z.fn || '');
const quote = o => { if (!o.q) return ''; const z = qOf(o.q, keyOf(o)); return z ? `<button class="qt" data-act="qGo" data-v="${esc(o.q)}"><b>${esc(qName(z))}</b><small>${esc(qText(z))}</small></button>` : '<span class="qt"><small>원래 글이 없어요</small></span>'; };
function qBar() { caBar(); const e = root && q('#rb'); if (!e) return; if (view.edm) { const o = items.get(view.edm); e.innerHTML = `<div class="qb">${ic('pen')}<span class="g"><b>글 고치기</b><small class="el">${esc(o ? titleOf(o) : '')}</small></span><button class="i" data-act="edX" aria-label="고치기 취소">${ic('x')}</button></div>`; return; } const z = qOf(view.rq, view.k); if (!z) view.rq = ''; e.innerHTML = z ? `<div class="qb">${ic('re')}<span class="g"><b>${esc(qName(z))}에게 답장</b><small class="el">${esc(qText(z))}</small></span><button class="i" data-act="qX" aria-label="답장 취소">${ic('x')}</button></div>` : ''; }
/* ＋ 칸: 좁은 휴대폰에서도 늘 한 줄. 짧은 이름만 보이고 긴 이름은 읽어 주기용 */
let txF = false;   /* 누르기 바로 전에 입력칸에 있었는지 = 키보드가 떠 있었는지 */
const attX = () => { const a = q('#att'), m = q('#emo'), p = q('[data-act=plus]'), g = q('[data-act=emo]'); if (a) a.hidden = true; if (m) m.hidden = true; if (p) p.setAttribute('aria-expanded', 'false'); if (g) g.setAttribute('aria-expanded', 'false'); };
const ATT = k => [['pics', 'pic', '사진', '사진·동영상'], TCH && ['camP', 'camI', '카메라', '카메라'], ['file', 'doc', '파일', '파일'], ['rec', 'wave', '음성', '음성 메시지'], !isN(k) && ['polO', 'poll', '투표', '투표 만들기'], !!navigator.geolocation && ['locS', 'pin', '위치', '지금 위치 보내기'], typeof H.card === 'function' && !srOf(k) && ['cdO', 'card', '공부 카드', '공부 카드 보내기'], trOk(k) && ['trD', 'tr', '번역', '쓴 글 번역'], fxOk(k) && ['fxD', 'fix', '오타', '오타 고치기'], !(st && st.other) && !isN(k) && ['invGo', 'addF', '초대', '친구 초대']].filter(Boolean).map(([a, i, n, l]) => `<button data-act="${a}" aria-label="${l}">${ic(i)}<span>${n}</span></button>`).join('');
/* 번역: 앱이 번역(H.trans)을 넘겨줄 때만 보임. 글이 이 기기 밖으로 나가므로 처음에 허락을 받고, 보안 공부방에서는 쓰지 않음 */
const trOk = k => typeof H.trans === 'function' && !srOf(k) && !isMs(k) && !(st && st.other), fxOk = k => typeof H.fix === 'function' && !srOf(k) && !isMs(k) && !(st && st.other), aiAsk = async (key, n, ro) => { if (box[key]) return true; const a = await ask({ title: n + ro + ' 쓸까요?', text: (n === '번역' ? '번역할' : '고칠') + ' 글만 말앤말 서버와 AI로 보내요. 다른 글과 자료는 보내지 않아요. 보안 대화방에서는 쓸 수 없어요.', ok: n + ' 쓰기' }); if (!a || !box) return false; box[key] = 1; saveBox(); return true; }, trAsk = () => aiAsk('trc', '번역', '을'), fxAsk = () => aiAsk('fxc', '오타 고치기', '를'), sameT = (a, b) => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');
/* 쓴 글을 바꾸는 일: 기다리는 동안 화면을 막지 않음. 그사이 글을 고쳤거나 보냈으면 덮어쓰지 않음 */
async function reText(w, x, say, f, same) {
  if (w.trg) { toast('앞의 것을 하는 중이에요'); return; } const line = t => { const e = q('#trw'); if (e && view === w) { e.textContent = t; e.hidden = !t; } }; w.trg = 1; line(say);
  try { const t = String(await f(x) || '').slice(0, TEXT_MAX).trim(), e = q('#txt'); if (view !== w || !e) return; if (!t) { toast('답이 비어 있어요 · 다시 해 주세요'); return; } if (e.value.trim() !== x) { toast('그사이 글이 바뀌어서 넣지 않았어요'); return; } if (same(x, t)) return; w.text = e.value = t; e.dispatchEvent(new Event('input', { bubbles: true })); toast('보내기 전에 한 번 읽어 보세요'); } catch (e) { if (view === w) toast(errT(e)); } finally { w.trg = 0; line(''); }
}
/* 1.17.1 글에 딸린 것 xt: { pl 투표, cd 공부 카드, lc 위치, at 부른 사람 }. 글과 함께 잠겨서 가므로 서버는 모름. 옛 화면에는 글(text)로 보임 */
function xtOk(x) {
  if (!x || typeof x !== 'object') return null; const z = {}, P = x.pl, C = x.cd, G = x.lc;
  if (P && typeof P === 'object') { const o = (Array.isArray(P.o) ? P.o : []).slice(0, 6).map(t => tx1(t, 60)).filter(Boolean), t = tx1(P.q, 100); if (t && o.length > 1) z.pl = { q: t, o, m: P.m ? 1 : 0, h: P.h ? 1 : 0 }; }
  else if (C && typeof C === 'object') { const w = tx1(C.w, 120); if (w) z.cd = { w, m: tx1(C.m, 200), n: tx1(C.n, 200), l: /^[a-z]{2}(-[A-Z]{2})?$/.test(C.l) ? C.l : '' }; }
  else if (Array.isArray(G) && G.length === 2 && G.every(Number.isFinite) && Math.abs(G[0]) <= 90 && Math.abs(G[1]) <= 180) z.lc = G.map(n => +n.toFixed(5));
  if (Array.isArray(x.at)) { const a = x.at.filter(c => typeof c === 'string' && c.length < 40).slice(0, 50); if (a.length) z.at = a; } if (x.na) z.na = 1;   /* na: 답장이지만 알림은 뺌 */
  return Object.keys(z).length ? z : null;
}
const xtF = x => { const z = xtOk(x); return z ? { xt: z } : {}; }, xtBig = o => !!(o && o.xt && (o.xt.pl || o.xt.cd || o.xt.lc)), xtFw = o => { if (!xtBig(o)) return null; const z = Object.assign({}, o.xt); delete z.at; return z; };
const sayX = (x, t) => outGo({ k: view.k, t, xt: x }), outGo = o => { outQ.push(Object.assign({ i: 'o' + hex(rnd(6)), q: '', mid: oqId(o) }, o)); oqSoon(); outShow(); if (!sending) pumpT(); };
/* 투표: 고른 것은 조용한 글로 모두에게. 사람마다 나중 것이 이김 */
let votQ = Promise.resolve();
function gotVt(m, y) {
  const o = items.get(qid(y.vt)); if (!o) { if (inq.has(y.vt)) throw Object.assign(new Error('x'), { later: 1 }); return 0; } const p = o.xt && o.xt.pl; if (!p || keyOf(o) !== (m.k || m.r || m.f)) return 0;
  const c = [...new Set((Array.isArray(y.c) ? y.c : []).filter(i => Number.isInteger(i) && i >= 0 && i < p.o.length))].slice(0, p.m ? 6 : 1), V = o.pv = o.pv || {}; if (V[m.f] && V[m.f][1] > m.at) return 0; V[m.f] = [c, m.at]; return 1;
}
async function vote(id, i) {
  const o = items.get(id), k0 = K, p = o && o.xt && o.xt.pl; if (!p || !st || st.other || !(i >= 0 && i < p.o.length)) return; const me = st.code, V = o.pv = o.pv || {}, was = V[me], c0 = was ? was[0] : [], on = c0.includes(i), c = p.m ? on ? c0.filter(x => x !== i) : [...c0, i] : on ? [] : [i], my = V[me] = [c, now1()]; paintLog(); saveItem(o).catch(() => { });
  votQ = votQ.catch(() => { }).then(async () => { if (K !== k0 || (o.pv || {})[me] !== my) return; const k = keyOf(o); try { await ready(); await sendOne({ kind: 'room', text: JSON.stringify({ vt: id, c, ...ownR(k) }) }, k, 0, () => { }); } catch (z) { if (K !== k0) return; if (V[me] === my) { if (was) V[me] = was; else delete V[me]; await saveItem(o); paintLog(); } toast('투표를 보내지 못했어요 · ' + errT(z)); } });
}
const pName = c => c === (st && st.code) ? '나' : nameOf(c);
function xtH(o) {
  const x = o.xt; if (x.pl) {
    const p = x.pl, V = Object.entries(o.pv || {}).filter(e => e[1][0].length);
    return `<div class="pol"><b>${ic('poll')}<span>${esc(p.q)}</span></b><small>${p.m ? '여러 개 고를 수 있어요' : '하나만 고를 수 있어요'}${p.h ? ' · 이름 숨김' : ''}</small>${p.o.map((t, i) => { const W = V.filter(e => e[1][0].includes(i)).map(e => e[0]); return `<button class="po" data-act="vote" data-v="${esc(o.id)}:${esc(i)}" aria-pressed="${W.includes(st.code)}" aria-label="${esc(t)} · ${W.length}명"><i style="width:${V.length ? Math.round(W.length / V.length * 100) : 0}%"></i><span>${esc(t)}</span><em>${W.length}</em></button>${!p.h && W.length ? `<small class="pw">${esc(W.map(pName).join(', '))}</small>` : ''}`; }).join('')}<small>${V.length}명이 골랐어요</small></div>`;
  }
  if (x.cd) { const c = x.cd; return `<div class="cdx"><small>공부 카드</small><b>${esc(c.w)}</b>${c.n ? `<small>${esc(c.n)}</small>` : ''}${c.m ? `<span>${esc(c.m)}</span>` : ''}<div class="r"><button data-act="cdP" data-v="${esc(o.id)}">▶ 듣기</button>${typeof H.cardSave === 'function' ? `<button data-act="cdS" data-v="${esc(o.id)}">단어장에 담기</button>` : ''}</div></div>`; }
  return `<div class="cdx"><small>보낸 때의 위치예요</small><b>📍 위치</b>${urlA(mapU(x.lc), 'lk', '지도에서 보기')}</div>`;
}
const mapU = p => `https://www.google.com/maps?q=${p[0]},${p[1]}`;
/* @이름 부르기 */
/* 1.19 나를 부른 이름 찾기: 보내는 이 기기 안에서만 봄. on 부른 것으로 봄 · ask 확실하지 않아 물어봄 · nk 내가 붙인 이름이라 물어봄 */
const NM_S = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국', NM_S2 = /^(남궁|황보|제갈|사공|선우|독고|서문|동방)/;
/* 직함 · 식구 부르는 말: 이것만 떼어 이름으로 보지 않음 (김부장 → 부장 은 아님) */
const NM_T = '선생|선배|후배|과장|대리|부장|팀장|차장|사장|소장|실장|주임|기사|이사|반장|감독|대표|교수|박사|원장|회장|전무|상무|본부장|센터장|점장|간사|조교|코치|언니|오빠|누나|형|동생|엄마|아빠|이모|고모|삼촌|할머니|할아버지|아줌마|아저씨';
/* 이름이지만 보통 낱말로도 자주 쓰는 것 */
const NM_W = new Set('하늘 바다 구름 보리 이슬 노을 단풍 햇살 안개 서리 가을 겨울 여름 나라 사랑 소망 믿음 은혜 지혜 진리 보람 나무 새벽 아침 저녁 이름 소리 노래 미소 시내 우리 자유 평화 기쁨 희망 행복 유리 수지 보배 진주 은하 태양 세상 온유 다운 한결 가람 나래 슬기 아름 모두 지금 정말 하나 이유 지수 정수 소수 민주 주인 지원 지연 수정 미정 예정 고정 지정 인정 정원 공유 이동 진행 유지 동원 시원 주연 연주 이상 성인 우수 재고 보수 성공 이사 전화 주문 연기 주의 주소 문의 회의 공지 정리 준비 자료 사진 시작 확인 완료 내일 오늘 어제 지우 수영 지은 나은 연수 경주 대한 지나 하루 장미 강산 보라 경우 현재 현장 지하 지상 정상 정식 정지 영상 영수 영어 수학 수업 수출 수입 수리 수고 미안 미리 진짜 진심 진정 선수 선물 선정 도움 도서 도로 소식 소개 소영 재미 재료 재현 주말 주차 주방 기사 기록 기준 기본 혜성 유진 원래 원본 민감 상태 상황 상품 서울 서로 서류 동기 동생 동시 승인 승리 신청 신규 태풍 해결 해외 효과 grace hope joy faith mark will may june april august rose sunny summer autumn bill rich art angel jack nick pat rob sue chance dawn iris ivy lily olive ruby pearl daisy max frank grant guy'.split(' '));
const NM_H = `(?:(?:${NM_T})?(?:님|씨|쌤|샘)|${NM_T}|さん|くん|ちゃん|様|先輩|先生)`;
const NM_R = new RegExp(`^ ?(${NM_H})(?![\\p{L}\\p{N}])`, 'u'), NM_P = /^(이)?(에게서|한테서|에게|한테|께서|께|이랑|랑|하고|과|와|이가|가|이는|은|는|이를|을|를|이도|도|이만|만|이의|의|이면|면|이라면|라면|이요|요|이네|네|보다|처럼|부터|까지|이|으로|로)(는|은|도|만|요)?(?![\p{L}\p{N}])/u;
const NM_Q = new RegExp(`^ ?(${NM_H})`);
const nmB = c => !c || !/[\p{L}\p{N}]/u.test(c), nmJ = s => { const c = s.charCodeAt(s.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 > 0; };
const nmN = t => norm(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
/* 한 사람을 부르는 여러 이름: 이름 · 성을 뺀 이름. 괄호 속 · 그림 글자 · 사이 띄움은 떼고 봄 */
const nmK = n => {
  let s = nmN(n).replace(/[([{【][^)\]}】]*[)\]}】]/g, ' ').replace(/[^\p{L}\p{N}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim(); if (/^[가-힣]( ?[가-힣]){1,4}$/.test(s) && s.replace(/ /g, '').length <= 4) s = s.replace(/ /g, ''); s = s.replace(/(.)님$/, '$1').trim();
  const L = [s], T = new RegExp(`(${NM_T})$`), cut = x => { if (T.test(x)) return; if (x.length === 4 && NM_S2.test(x)) L.push(x.slice(2)); else if (x.length === 3 && NM_S.includes(x[0])) L.push(x.slice(1)); };
  if (/^[가-힣]+$/.test(s)) cut(s); else for (const x of s.split(' ')) if (/^[가-힣]{3}$/.test(x) && NM_S.includes(x[0]) && !T.test(x)) { L.push(x); cut(x); } else if (/^[a-z]{3,}$/.test(x)) L.push(x); return [...new Set(L.filter(Boolean))];
};
/* 띄어 쓴 이름('수진 맘' · '김 대리')과 기호가 든 이름을 적힌 그대로. '님 · 씨' 가 붙을 때만 바로 부른 것, 아니면 물어봄 */
const nmW = n => { const a = nmN(n).trim(), b = a.replace(/[([{【][^)\]}】]*[)\]}】]/g, ' ').replace(/[^\p{L}\p{N}\s.'-]/gu, ' ').replace(/\s+/g, ' ').trim(); return [...new Set([a, b])].filter(x => /[^\p{L}\p{N}]/u.test(x) && /[\p{L}\p{N}]/u.test(x)); };
/* P: [{ c, n: [이름들], k: 내가 붙인 이름 }] · ap: @ 목록에서 직접 고른 사람 · free: @ 없는 이름도 볼지 */
function nameHits(P, text, ap, free) {
  const t = nmN(text).replace(/https?:\/\/\S+/g, x => ' '.repeat(x.length)), at = new Map(), out = new Map(), R = { on: 3, ask: 2, nk: 1 };
  const put = (i, len, c, y, a) => { const h = at.get(i); if (!h || len > h.len) at.set(i, { len, a, L: [[c, y]] }); else if (len === h.len) { const z = h.L.find(x => x[0] === c); if (!z) h.L.push([c, y]); else if (R[y] > R[z[1]]) z[1] = y; } };
  /* 화면에 보이는 그대로의 이름(띄어쓰기 · 기호 · 그림 글자까지): '@' 뒤에서는 언제나 부른 것 */
  const raw = (c, n, nk) => { const x = nmN(n).trim(); if (x) for (let i = t.indexOf('@' + x); i >= 0; i = t.indexOf('@' + x, i + 1)) if ((ap && ap[c]) || (nmB(t[i - 1]) && !/[.\w]/.test(t[i - 1] || ''))) put(i + 1, x.length, c, nk ? 'nk' : 'on', 1); };
  const see = (c, n, nk, soft) => { for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + n.length)) {
    const r = t.slice(i + n.length, i + n.length + 14), e0 = nmB(r[0]); if (t[i - 1] === '@') { if (nmB(t[i - 2]) && !/[.\w]/.test(t[i - 2] || '')) put(i, n.length, c, nk ? 'nk' : 'on', 1); continue; } if (!free || t.length > 500 || !nmB(t[i - 1])) continue;
    const st = /(^|[\n.!?~。！？]\s*)$/.test(t.slice(0, i)), one = n.length < 2, h = NM_R.test(r), v = (nmJ(n) ? /^아(?![\p{L}\p{N}])/u : /^야(?![\p{L}\p{N}])/u).test(r), q0 = h ? null : NM_Q.exec(r), hp = !!q0 && NM_P.test(r.slice(q0[0].length)), p = NM_P.exec(r); if (!h && !hp && !v && !e0 && !p) continue; if (!h && !hp && p && p[1] && !nmJ(n) && !v && !e0) continue; if (one && !h && !hp) continue;
    /* 부르는 꼴만 on: 님 · 씨 · 직함이 붙음 · 받침 뒤 '아' · 글머리의 '야' · 글머리에 이름만. 가운데에 이름만 있거나 '는 · 가 · 한테' 가 붙으면 이야기하는 것일 수 있어 물어봄 */
    const y = h || (v && (nmJ(n) || st)) || (e0 && st && !NM_W.has(n)) ? 'on' : 'ask'; put(i, n.length, c, nk ? 'nk' : soft && !h ? 'ask' : y, 0);
  } };
  for (const p of P) { const N = (p.n || []).filter(Boolean), A = new Set(N.flatMap(nmK)); for (const n of N) raw(p.c, n, 0); for (const n of A) see(p.c, n, 0); for (const n of N) for (const x of nmW(n)) if (!A.has(x)) see(p.c, x, 0, 1); if (p.k) { raw(p.c, p.k, 1); for (const n of new Set([...nmK(p.k), ...nmW(p.k)])) see(p.c, n, 1); } }
  for (const h of at.values()) { const pk = h.a && ap ? h.L.filter(x => ap[x[0]]) : [], L = pk.length ? pk : h.L, many = L.length > 1 && !h.a; for (const [c, y0] of L) { const y = many && y0 === 'on' ? 'ask' : y0; if (!out.has(c) || R[y] > R[out.get(c)]) out.set(c, y); } }
  return out;
}
/* 보안 대화방에서는 누구를 불렀는지 서버가 모르게: 두 사람만 만들 수 있는 표(방 · 보낸 이 · 받는 이마다 다름)를 붙임. 그 방에서 '나에게 필요한 글만'을 켠 사람만 자기 표를 서버에 맡겨 두므로, 켜지 않은 사람을 부른 표는 아무 뜻 없는 글자임 */
let tgK = null; const tgM = new Map();
async function pTag(r, from, to, pk) {
  if (tgK !== K) { tgK = K; tgM.clear(); } const id = [r, from, to, pk.slice(0, 48)].join('|'); if (tgM.has(id)) return tgM.get(id); const ss = window.VaultPQ.x25519.getSharedSecret(K.xs, unb64(pk).subarray(0, 32)), ik = await SC.importKey('raw', ss, 'HKDF', false, ['deriveBits']); ss.fill(0);
  const t = b64u(new Uint8Array(await SC.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: await sha(te.encode(TAG + '|al')), info: te.encode([TAG, 'al', r, from, to].join('|')) }, ik, 96))); tgM.set(id, t); return t;
}
const pinPk = c => { const p = box.pins[c]; return p && p.pk && p.pk !== '-' ? p.pk : ''; };
async function alTags(N) { const L = N.filter(srOf).flatMap(k => people(k).filter(f => f.c !== st.code && pinPk(f.c) && !blkd(f.c) && !xaOf(f.c)).map(f => [k, f.c, pinPk(f.c)])).slice(0, 500), me = st.code, o = []; try { if (L.length) await loadPq(); for (const [k, c, pk] of L) { if (!K) return []; o.push(await pTag(k, c, me, pk)); } } catch (e) { } return o; }
/* 서버에 맡긴 알림 설정을 다시 보낼 때인지: 방이나 사람이 바뀜 · 서버가 새로 알림 */
const puSg = () => !alSrv() ? '' : '|' + Object.keys(box.mute).filter(k => isG(k) ? groupOf(k) : friendOf(k)).sort().map(k => k + lvOf(k) + (lvOf(k) === 1 && srOf(k) ? people(k).map(f => f.c + pinPk(f.c).slice(0, 8)).join() : '')).join();
async function alOf(x, k, L) {
  if (!alSrv()) return {}; const z = x.q && !(x.xt && x.xt.na) && qOf(x.q, k), C = [...new Set([z && !z.mine ? z.f : '', ...((x.xt && x.xt.at) || [])])].map(c => L.find(f => f.c === c)).filter(f => f && !blkd(f.c)).slice(0, 10); if (!C.length) return {};
  if (!srOf(k)) return { al: C.map(f => f.c) }; try { return { tg: await Promise.all(C.map(f => pTag(k, st.code, f.c, pinPk(f.c)))) }; } catch (e) { return {}; }
}
/* 지금 쓰는 글로 알림이 갈 사람. at 이름으로 부름 · re 답장 받는 사람 · na 답장 알림을 뺌 · L 입력칸 위에 보일 것 [코드, 켜짐, 물어볼 것]. w.cx 사람이 눌러 바꾼 것 · w.ap @ 목록에서 고른 사람 */
function whoC(w, t) {
  const k = w.k, g = isG(k), on = alOn(k), X = w.cx || {}, P = people(k).filter(f => f.c !== st.code && !blkd(f.c)), H = g ? nameHits(P.map(f => ({ c: f.c, n: [f.name], k: on && box.nk[f.c] !== f.name ? box.nk[f.c] : '' })), t || '', w.ap, on) : new Map(), z = on && qOf(w.rq, k), re = z && !z.mine && P.some(f => f.c === z.f) ? z.f : '';
  /* 줄의 순서는 글에서 찾은 결과로만 (눌러도 자리가 안 바뀌게) */
  const HK = [...H.keys()].sort((a, b) => (H.get(b) === 'on') - (H.get(a) === 'on')), at = HK.filter(c => { const h = H.get(c); return h && (on && c in X ? X[c] : h === 'on'); });
  return { at, re, na: !!re && X[re] === 0, L: on ? [...new Set([re, ...HK])].filter(Boolean).map(c => [c, at.includes(c) || (c === re && X[c] !== 0), c !== re && !(c in X) && H.get(c) !== 'on' ? H.get(c) : '']) : [] };
}
const xtC = C => C.at.length || C.na ? { xt: { ...(C.at.length ? { at: C.at } : {}), ...(C.na ? { na: 1 } : {}) } } : {};
const realN = (k, c) => ((people(k).find(f => f.c === c) || {}).name) || nameOf(c), dfC = new Map();   /* dfC: 쓰다 만 글에서 눌러 고른 것 (앱이 켜져 있는 동안만) */
let caT = 0, caS = ''; function caBar() {
  const e = root && q('#ca'), i = root && q('#txt'); if (!e) return; const L = view.pg === 'room' && i && !view.edm && st && !st.other ? whoC(view, i.value).L : [];
  const on = L.filter(x => x[1]), T = on.slice(0, 10), S = on.length ? nameOf(on[0][0]) + (on.length > 1 ? `님 등 ${on.length}명을 불러요` : '님을 불러요') : ''; if (S !== caS) { caS = S; clearTimeout(caT); caT = setTimeout(() => { const n = root && q('#cal'); if (n && n.textContent !== caS) n.textContent = caS; }, 1000); } if (e.hidden && !L.length) return;
  const h = (on.length > 10 ? `<small>${on.length}명 가운데 앞의 10명만 불러요</small>` : '') + L.filter(x => !x[1] || T.includes(x)).slice(0, 14).map(([c, y, ask]) => `<button type="button" data-act="caT" data-v="${esc(c)}" aria-pressed="${y}">${av('', c)}<span>${ask === 'nk' ? `<b>${esc(box.nk[c])}</b> = ` : ''}<b>${esc(ask ? realN(view.k, c) : nameOf(c))}</b>${ask ? '님을 부른 글인가요?' : y ? '님을 불러요' : '님을 부르지 않아요'}</span>${ask ? '' : ic(y ? 'bell' : 'mute')}</button>`).join('');
  if (e.dataset.h === h) return; e.dataset.h = h; const m = q('main'), lo = m.scrollHeight - m.scrollTop - m.clientHeight < 120; const a = root.activeElement, fc = a && a.dataset && a.dataset.act === 'caT' ? a.dataset.v : ''; e.innerHTML = h; e.hidden = !L.length; if (lo) m.scrollTop = 1e9; if (fc) { const b = [...e.children].find(x => x.dataset.v === fc); if (b) b.focus({ preventScroll: true }); }
}
const atMe = o => !!(o && !o.mine && o.xt && o.xt.at && st && o.xt.at.includes(st.code)), atN = k => !!box && !box.atx && !secLk(k) && inRoom(k).some(o => cme(o) && !o.sn && !o.h && !hid(o));
/* 내 글에 온 답장. '끔'인 방에서는 전처럼 이름으로 부른 것만 셈 */
const rpMe = o => { if (!o || o.mine || !o.q || (o.xt && o.xt.na)) return false; const z = items.get(o.q); return !!z && !!z.mine && keyOf(z) === keyOf(o); }, cme = o => { const k = keyOf(o); return !(muted(k) && xaOf(o.f)) && (atMe(o) || (alSrv() && (isG(k) || muted(k)) && lvOf(k) !== 3 && rpMe(o))); };
/* 알림이 가는 글과 숫자로 세는 글을 같게: 나를 부른 글 · 꼭 알릴 사람의 글 · 내가 글을 쓴 뒤 잠깐 */
let mnM = null; const myAt = k => { if (!mnM || mnM.i !== items || mnM.n !== items.size || Date.now() - mnM.t > 3000) { const m = new Map(); for (const o of items.values()) if (o.mine && o.kind !== 'sys') { const x = keyOf(o); if (!m.has(x)) m.set(x, []); m.get(x).push(o.at); } mnM = { i: items, n: items.size, t: Date.now(), m }; } return mnM.m.get(k) || []; };
const wn = o => { const k = keyOf(o), l = lvOf(k); if (!l || (!box.atx && cme(o))) return true; if (l === 3 || !alSrv() || o.kind === 'sys') return false; if (!srOf(k) && (nlOf(k).p || []).includes(o.f)) return true; const w = awOf() * 60000, q = nlOf(k).w || 0; return !!w && myAt(k).some(t => t >= q && o.at >= t && o.at - t < w); };
const calN = k => !box || secLk(k) ? 0 : inRoom(k).filter(o => !o.mine && !o.sn && !hid(o) && wn(o)).length;
const atH = o => { let h = txL(o.text); if (!o.xt || !o.xt.at) return h; for (const c of o.xt.at) { const n = c === st.code ? st.name : (personOf(c) || {}).name; if (n) h = h.split(/(<[^>]*>)/).map((p, i) => i % 2 ? p : p.split('@' + esc(n)).join(`<b class="at${c === st.code ? ' me' : ''}">@${esc(n)}</b>`)).join(''); } return h; };
/* 나를 찾은 글과 '아직 답하지 않음'(묻거나 부탁한 글인데 그 뒤로 내가 그 방에 쓴 글도, 그 글에 단 반응도 없음 · 30분이 지나고 7일이 안 됨). 낱말 모양만 봄, 밖으로 보내지 않음 */
const ASKQ = /[?？]|(까요|나요|가요|래요|을까|할까|볼까|주세요|주실|줄래|부탁|알려\s*줘|해\s*줘|봐\s*줘)(?![가-힣])/;
function mfL() {
  const my = new Map(), N = now1(), R = []; for (const o of items.values()) if (o.mine && o.kind !== 'sys') { const k = keyOf(o); if (o.at > (my.get(k) || 0)) my.set(k, o.at); }
  for (const o of items.values()) { if (o.mine || o.h || o.kind === 'sys' || N - o.at > 30 * DAY || !(atMe(o) || rpMe(o)) || hid(o)) continue; const k = keyOf(o); if (secLk(k) || !(isG(k) ? groupOf(k) : friendOf(k))) continue; const re = o.re && o.re[st.code] && o.re[st.code][0]; R.push({ o, k, r: !atMe(o), un: !re && !((my.get(k) || 0) > o.at) && !(box.nd || []).includes(o.id) && N - o.at > 1800000 && N - o.at < 7 * DAY && ASKQ.test(o.text || '') }); }
  return R.sort((a, b) => b.o.at - a.o.at).slice(0, 200);
}
const meRow = all => { const L = mfL(), n = L.filter(x => x.un).length; return L.length || all ? `<div class="rr mfw"><button class="rw" data-act="mfOpen"><span class="ari" aria-hidden="true">${ic('bell')}</span><span class="g"><b>나를 찾은 글</b><small class="el">${n ? '아직 답하지 않은 글이 있어요' : '나를 부른 글 · 내 글에 온 답장'}</small></span>${n ? `<span class="b" aria-label="아직 답하지 않은 글 ${n}개">${n}</span>` : ''}${ic('next')}</button></div>` : ''; };
async function lvSet(k, l) {
  if (isN(k)) return;
  const w = qui(k), was = lvOf(k); if (l) box.mute[k] = 1; else delete box.mute[k]; nlPut(k, { l, s: 1 }); await saveBox(); if (!K) return; puSoon(); const m = q('main'), y = m.scrollTop; if (calm() || ['arc', 'info'].includes(view.pg)) { paint(); m.scrollTop = y; } V.badge(true); const t = qui(k) && !w ? " · '조용한 방'으로 옮겼어요" : '';
  toast(l === 0 ? w ? '알림을 켰어요 · 목록으로 돌아왔어요' : '이 방의 알림을 켰어요' : l === 1 ? '나에게 필요한 글만 알려 드릴게요' + t : l === 2 ? '모아서 한 번만 알려 드릴게요' + t : was ? '이 방은 이제 아무것도 알리지 않아요' : t ? '알림을 껐어요' + t : '이 방의 알림을 껐어요');
}
/* 새 글이 잦은 큰 방: 방마다 한 번, 하루에 한 방만 권함. 대화 맨 아래에 한 번 보이고, 글을 쓰는 동안에는 새로 띄우지 않음 */
const sugOk = k => { const g = groupOf(k), d = new Date().toDateString(); if (!alSrv() || !g || g.me === 'inv' || st.other || g.mem.length <= 5 || srOf(k) || lvOf(k) || nlOf(k).s || !puWant() || !puOk() || typing() || (view.text || '').trim() || (box.sgd && box.sgd[0] === d && box.sgd[1] !== k)) return 0; if (inRoom(k).filter(o => !o.mine && o.kind !== 'sys' && now1() - o.at < DAY).length < 20) return 0; if (!box.sgd || box.sgd[0] !== d) { box.sgd = [d, k]; saveBox().catch(() => { }); } return 1; };
const sugBar = k => { if (view.sg == null && alSrv()) view.sg = sugOk(k); return view.sg && !lvOf(k) ? `<div class="n"><b>새 글이 많은 방이에요</b><p>나를 부른 글과 내 글에 온 답장만 알려 드릴까요? 이 방은 '조용한 방'으로 옮겨져요.${awS1()}</p><div class="r"><button class="a g" data-act="sugY" data-v="${esc(k)}">그렇게 해 주세요</button><button class="g" data-act="sugN" data-v="${esc(k)}">모두 받을게요</button></div></div>` : ''; };
/* 전부터 꺼 둔 방 가운데 한 번도 고른 적 없는 방 */
const qaL = () => rooms().filter(x => qui(x.k) && lvOf(x.k) === 3 && isG(x.k) && !srOf(x.k) && !nlOf(x.k).s).map(x => x.k);
const lvRow = k => `<button class="rw lvr" data-act="lvAsk" data-v="${esc(k)}"><span class="g"><span class="c1"><b>${esc(roomName(k, 1))}</b>${rmk(k)}</span><small class="lvv">${LV[lvOf(k)]}</small></span>${ic('next')}</button>`;
/* 방 정보의 알림 칸 */
function lvBox(k) {
  const l = lvOf(k), g = groupOf(k), L = secLk(k) ? [] : inRoom(k), me = L.reduce((a, o) => o.mine && o.kind !== 'sys' && o.at >= (nlOf(k).w || 0) ? Math.max(a, o.at) : a, 0), t = me + awOf() * 60000, p = nlOf(k).p || [];
  return `<button class="rw" data-act="lvAsk" data-v="${esc(k)}"><span class="g"><b>새 글 알림</b><small class="lvv">${LV[l]}</small>${l === 1 || l === 2 ? awOf() ? `<small>${me && t > now1() ? `지금은 ${hm(t - (st.off || 0))}까지 새 글을 모두 알려요` : `내가 글을 쓰면 ${awT()} 동안은 새 글을 모두 알려요`}</small>` : '' : ''}</span>${ic('next')}</button>${(l === 1 || l === 2) && g && g.mem.length > 2 && !srOf(k) ? `<button class="rw" data-act="nfGo" data-v="${esc(k)}"><span class="g"><b>이 사람 글은 꼭 알림</b><small class="lvv">${p.length ? p.length + '명' : '고르기'}</small></span>${ic('next')}</button>` : ''}`;
}
const awBox = () => `<div class="c"><b>내가 글을 쓴 뒤 잠깐 켜기</b><div class="chs chw" role="group" aria-label="내가 글을 쓴 뒤 잠깐 켜기">${[[0, '안 켜기'], [10, '10분'], [30, '30분'], [60, '1시간']].map(([v, n]) => `<button data-act="awS" data-v="${v}" aria-pressed="${awOf() === v}">${n}</button>`).join('')}</div><small>'나에게 필요한 글만'이나 '모아서 한 번'으로 둔 방에 내가 글을 쓰면, 그동안은 그 방의 새 글을 모두 알려 드려요. '끔'으로 둔 방은 그대로 조용해요.</small></div>`;
function atBar() {
  caBar(); const e = root && q('#atl'), i = root && q('#txt'); if (!e || !i) return; const k = view.k, m = isG(k) && !view.edm ? /(?:^|\s)@([^\s@]{0,20})$/.exec(i.value.slice(0, i.selectionStart)) : null, w = m ? m[1].toLowerCase() : '', L = m ? people(k).filter(f => f.c !== st.code && f.name && f.name.toLowerCase().includes(w)) : [];
  if (e.hidden && !L.length) return; e.hidden = !L.length; e.innerHTML = L.slice(0, 30).map(f => `<button data-act="atP" data-v="${esc(f.c)}">${av('', f.c)}<span>${esc(f.name)}</span></button>`).join('');
}
/* 나중에 보내기: 서버가 아니라 이 기기에 잠가 두었다가 그때 보냄. 앱이 닫혀 있으면 다음에 열 때. mid 를 미리 정해 두 번 가지 않게 */
const scL = k => (box && box.sc || []).filter(x => x.k === k), whenT = t => { const d = new Date(t), n = new Date(), z = d.toDateString() === n.toDateString() ? '오늘' : d.toDateString() === new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).toDateString() ? '내일' : `${d.getMonth() + 1}월 ${d.getDate()}일`; return z + ' ' + hm(t); };
const scDel = async i => { if (box && box.sc) { box.sc = box.sc.filter(x => x.i !== i); await saveBox(); } };
async function scTick() {
  if (!K || fol || !st || st.cached || st.other || st.closed || sending || !box.sc || !box.sc.length) return; const D = box.sc.filter(x => x.at <= Date.now() && !outQ.some(y => y.sc === x.i)); if (!D.length) return;
  for (const x of D) { if (!(isG(x.k) ? groupOf(x.k) : friendOf(x.k))) { await scDel(x.i); toast('나온 대화방에 보내려던 글은 보내지 않았어요'); continue; } outQ.push({ i: 'o' + hex(rnd(6)), k: x.k, t: x.t, q: qOf(x.q, x.k) ? x.q : '', xt: x.xt, mid: x.mid, sc: x.i }); } if (view.pg === 'room') paintLog(true); if (outQ.length) pumpT();
}
setInterval(() => { scTick().catch(() => { }); }, 5000);
const scH = k => scL(k).filter(x => !outQ.some(y => y.sc === x.i)).map(x => `<div class="pn sc1"><div class="bb v"><div class="tx">${esc(x.t)}</div></div><div class="mt"><small>${ic('clk')}${whenT(x.at)}에 보내요</small><button class="t" data-act="scN" data-v="${esc(x.i)}">지금 보내기</button><button class="t" data-act="scX" data-v="${esc(x.i)}">취소</button></div></div>`).join('');
/* 방 안 글 찾기: 글은 그대로 두고 찾은 곳만 ∧ ∨ 로 오감 */
/* 1.18.9 방 안 찾기: 글 · 자료 이름(아이폰 · 맥에서 온 이름은 낱자가 풀려 있어 norm 으로 맞춤) · 종류(사진 · PDF · 동영상 …) */
const fqS = o => { const t = norm(o.kind === 'text' ? o.text : [o.fn, o.text, KIND[o.kind], '자료'].filter(Boolean).join('\n')); return t + '\n' + t.replace(/[^\S\n]+/g, ''); };
const fqM = o => { if (!view.q || o.kind === 'sys' || hid(o)) return false; const W = norm(view.q).split(/\s+/).filter(Boolean), s = fqS(o); return W.length > 0 && W.every(w => s.includes(w) || /^[ㄱ-ㅎ]+$/.test(w) && choS(s).includes(w)); }, fqL = () => view.q && !secLk(view.k) ? inRoom(view.k).filter(fqM) : [];
const fndBar = () => { if (!view.q) return ''; const L = fqL(), i = L.findIndex(o => o.id === view.fq); return `<div class="n r fnb"><span class="g" role="status">'${esc(view.q)}' ${L.length}개 찾았어요${L.length ? ` · <b>${i + 1}/${L.length}</b>` : ''}${i >= 0 && L[i].kind !== 'text' ? `<small class="el">${esc(KIND[L[i].kind] + ' · ' + titleOf(L[i]))}</small>` : ''}</span><button class="i" data-act="fqU" aria-label="앞의 것"${i > 0 ? '' : ' disabled'}>${ic('up1')}</button><button class="i" data-act="fqD" aria-label="다음 것"${i >= 0 && i < L.length - 1 ? '' : ' disabled'}>${ic('dn1')}</button><button data-act="findX">찾기 끝</button></div>`; };
function fqTo(d) { const L = fqL(); if (!L.length) { view.fq = ''; paintLog(true); return; } const i = L.findIndex(o => o.id === view.fq), z = L[i < 0 ? L.length - 1 : Math.max(0, Math.min(L.length - 1, i + d))]; view.fq = z.id; const A = inRoom(view.k), n = A.length - A.indexOf(z); if (n > (view.max || LOG_N)) view.max = n + 5; paintLog(true); const b = [...root.querySelectorAll('#log .bb')].find(x => x.dataset.v === z.id); if (b) b.scrollIntoView({ block: 'center' }); }
function bubble(o, a, z) {
  if (o.kind === 'sys') return /^📞 /.test(o.text || '') ? `<small class="day cl">${ic('tel')}${esc(o.text.slice(3))}</small>` : `<small class="day">${esc(o.text)}</small>`; const file = o.kind !== 'text', vd = o.kind === 'video', im = o.kind === 'image' || vd, same = x => !!x && x.kind !== 'sys' && !!x.mine === !!o.mine && (!!o.mine || x.f === o.f) && new Date(x.at).toDateString() === new Date(o.at).toDateString();
  if (hid(o) && !(view.opn || []).includes(o.id)) return `<button class="day blk" data-act="blkS" data-v="${esc(o.id)}">차단한 분의 ${o.kind === 'text' ? '글이에요' : '자료예요'} · 보기</button>`;
  const ct = same(a), last = !same(z) || hm(z.at) !== hm(o.at), s = o.mine ? stat(o) : '', T = o.mine ? sentTo(o) : [], all = T.length > 0 && T.every(x => x.rd && !x.dr && x.st !== 'gone'), sh = !s ? '' : T.length ? `<button class="t rds" data-act="who" data-v="${esc(o.id)}">${all ? `<span class="vh">${s}</span>${TICK}` : s}</button>` : `<span class="rds">${all ? `<span class="vh">${s}</span>${TICK}` : s}</span>`;
  return `<div class="ln${o.mine ? ' me' : ''}${ct ? ' ct' : ''}${view.ms ? ' ms' + (view.ms.includes(o.id) ? ' on' : '') : ''}">${view.ms ? `<button class="mk1" data-act="msT" data-v="${esc(o.id)}" aria-pressed="${view.ms.includes(o.id)}" aria-label="고르기: ${esc(titleOf(o))}">${ic('check')}</button>` : ''}${!o.mine && !ct ? `<small class="wh">${av('', o.f)}<b>${esc(personOf(o.f) ? nameOf(o.f) : o.name)}</b></small>` : ''}<div class="bl"><div class="bb v${file ? ' f' : ''}${view.q && fqM(o) ? ' fq' + (view.fq === o.id ? ' on' : '') : ''}" data-lp="menu" data-v="${esc(o.id)}">${quote(o)}${!file ? xtBig(o) ? xtH(o) : `<div class="tx">${atH(o)}</div>${view.tr && view.tr[o.id] ? `<div class="trx">${esc(view.tr[o.id])}</div>` : ''}` : `<button${im ? ` class="im${vd ? ' vd' : ''}"` : ''} data-act="item" data-v="${esc(o.id)}" aria-label="${esc(KIND[o.kind] + ' ' + o.fn)} 열기">${im ? `<canvas data-th="${esc(o.id)}" width="220" height="150"></canvas>${vd ? `<i class="pl" aria-hidden="true"></i><small class="du">${o.sec ? clock(o.sec) + ' · ' : ''}${mb(o.size)}</small>` : ''}` : `${kt(o)}<span><b>${lk(o)}${esc(o.fn)}</b><br><small>${mb(o.size)}${sec(o) ? '<br>' + SECT(o) : ''}</small></span>`}</button>${!o.v && !o.mine ? `<button class="i" data-act="keep" data-v="${esc(o.id)}" aria-label="${getT(o)}">${ic('down')}</button>` : ''}`}</div>
  <div class="mt">${o.mine ? reH(o) : ''}${last || o.mine || o.v || o.ed || reOf(o).length ? `<small>${hm(o.at)}${o.ed ? ' · 고침' : ''}${o.v ? ' · 자료함에 있어요' : ''}</small>` : ''}${sh}${o.mine ? '' : reH(o)}<button class="t mo" data-act="menu" data-v="${esc(o.id)}" aria-label="더 보기">⋯</button></div></div>${im && sec(o) ? `<small>🔒 ${SECT(o)}</small>` : ''}${askBox(o)}</div>`;
}
/* 읽은 방의 알림은 알림 칸에서도 치움 */
const ntX = k => { if (!puCan()) return; navigator.serviceWorker.getRegistration().then(g => g && g.getNotifications ? g.getNotifications() : []).then(L => L.forEach(x => { if (x.data && x.data.mnm && x.data.r === k) x.close(); })).catch(() => { }); };
function paintLog(force) {
  const e = q('#log'); if (!e || view.pg !== 'room') return; const k = view.k, all = secLk(k) ? [] : inRoom(k), max = view.max || LOG_N, L = all.slice(-max), m = q('main'), top0 = m.scrollTop, low = m.scrollHeight - m.scrollTop - m.clientHeight < 120, first = !view.kn, up = view.up = view.up || new Set();
  /* 위로 올려 보는 동안 온 글: 읽음으로 하지 않고 ↓ 단추에 숫자로 */
  if (!secLk(k)) { const A = inRoom(k); if (first) { if (A.length) view.kn = new Set(A.map(o => o.id)); } else for (const o of A) if (!view.kn.has(o.id)) { view.kn.add(o.id); if (!low && !o.mine && o.kind !== 'sys' && !hid(o)) up.add(o.id); } } if (low || first) up.clear();
  if (seeNow() && !secLk(k)) { const z = all.filter(o => !o.mine).slice(-1)[0], v = z ? z.id : '-'; if (view.nx !== v) { view.nx = v; ntX(k); } }
  const eye = seeNow(); if (!eye && view.away && !secLk(k)) { const o = L.find(o => !o.mine && !o.sn && o.kind !== 'sys' && !hid(o)); if (o) { view.un = o.id; view.away = 0; } }   /* 안 보는 동안 온 첫 글 앞에 '여기부터 안 읽음' */
  const dq = q('#dq'), dh = fndBar() + delBar(k) + holdBar(k) + bigBar(k) + pinBar(k) + markBar(k); if (dq && dq.dataset.h !== dh) { dq.dataset.h = dh; dq.innerHTML = dh; } if (seeNow()) { const N = bigL(k).filter(x => !x.r && !(box.gs || {})[x.id]); if (N.length) { box.gs = box.gs || {}; for (const x of N) box.gs[x.id] = 1; saveBox().then(() => { if (K && !fol) badgeSt(); }).catch(() => { }); } }
  let day = ''; const h = (view.wt = wtTop(k)) + (all.length > max ? '<button class="t day" data-act="older">지난 글 더 보기</button>' : '') + (L.map((o, i) => { const d = new Date(o.at), x = `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]})`, s = x === day ? '' : `<div class="dd"><span>${ic('cal')}${x}</span></div>`; day = x; return s + (o.id === view.un ? '<div class="dd un"><span>여기부터 안 읽음</span></div>' : '') + bubble(o, L[i - 1], L[i + 1]); }).join('') + (!box.lph && L.some(o => o.kind !== 'sys') ? '<small class="day">글을 길게 누르면 반응 · 답장 · 지우기를 할 수 있어요</small>' : '') + (outHtml(k) + scH(k) + sugBar(k)) || (secLk(k) ? `<div class="c"><b>🔒 보안 대화방이에요</b><p>${st.other ? '이 기기에서는 지난 대화를 볼 수 없어요.' : navigator.onLine === false || secOff ? '인터넷에 연결되면 지난 대화가 다시 보여요.' : '지난 대화를 불러오는 중이에요.'}</p></div>` : '') || `<p class="m day">${srOf(k) && linked() ? '보안 대화방의 지난 글은 연결한 기기로 옮기지 않아요. 지금부터 나누는 글이 여기에 보여요.' : '첫 글이나 자료를 보내 보세요. 이 대화방 사람만 볼 수 있어요.'}</p>`);
  if (h !== logKey || force) { logKey = h; e.innerHTML = h; e.querySelectorAll('[data-th]').forEach(x => { const c = thumbs.get(x.dataset.th); if (c) x.replaceWith(c); else thumb(x); }); if (view.ms || view.q || !(low || first)) m.scrollTop = top0; else m.scrollTop = 1e9; }
  /* 글은 방에 보이면 읽음, 사진은 그림이 뜨면 읽음, 음성·동영상·PDF 는 열면 읽음 */
  if (eye) for (const o of L) if (!o.mine && o.kind !== 'sys' && !hid(o) && !up.has(o.id)) { if (o.kind === 'text') { o.sn = 1; read(o); } else { if (!o.sn) { o.sn = 1; saveItem(o).catch(() => { }); } if (o.kind === 'image' && thumbs.has(o.id)) read(o); } }
  dnB();
}
/* 맨 아래로 */
function dnB() { const e = root && q('#dnb'); if (!e) return; const m = q('main'), n = view.pg === 'room' && view.up ? view.up.size : 0, on = view.pg === 'room' && !view.ms && (n > 0 || m.scrollHeight - m.scrollTop - m.clientHeight > 400); if (e.hidden === on) e.hidden = !on; const h = ic('dn') + (n ? `<span class="b">${n}</span>` : ''); if (e.dataset.n !== String(n)) { e.dataset.n = n; e.innerHTML = h; e.setAttribute('aria-label', n ? `맨 아래로 · 새 글 ${n}개` : '맨 아래로'); } }
/* 동영상 첫 장면: 한 번에 하나씩 만들고, 만든 작은 그림은 자료 기록 안에 잠가 둠 */
let shotP = Promise.resolve();
const shot = b => new Promise((ok, no) => {
  const v = document.createElement('video'), u = URL.createObjectURL(b), end = x => { clearTimeout(t); v.onloadeddata = v.onseeked = v.onerror = null; v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); x ? ok(x) : no(new Error('x')); }, t = setTimeout(() => end(), 12000);
  const draw = () => { const r = Math.min(1, 480 / v.videoWidth, 560 / v.videoHeight), c = document.createElement('canvas'); c.width = v.videoWidth * r; c.height = v.videoHeight * r; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(x => end(x), 'image/jpeg', .72); };
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.onerror = () => end(); v.onloadeddata = () => { if (!v.videoWidth) { end(); return; } v.onloadeddata = null; v.onseeked = draw; v.currentTime = Math.min(.1, (v.duration || 1) / 2); };
  v.src = u; if (/iP(hone|ad|od)/.test(navigator.userAgent) || navigator.maxTouchPoints > 1) { const p = v.play(); if (p) p.then(() => v.pause(), () => { }); }   /* 아이폰은 틀어야 첫 장면을 불러옴 (소리 없이) */
});
const firstOf = o => shotP = shotP.catch(() => { }).then(async () => {
  if (!o.th) { const ep = epoch, x = b64(new Uint8Array(await (await shot(await openData(o))).arrayBuffer())); if (ep !== epoch || items.get(o.id) !== o) throw new Error('x'); o.th = x; await saveItem(o); }
  return new Blob([unb64(o.th)], { type: 'image/jpeg' });
});
async function thumb(c) {
  const o = items.get(c.dataset.th), ep = epoch;
  try {
    const b = await createImageBitmap(o.kind === 'video' ? await firstOf(o) : await openData(o)); if (ep !== epoch || !c.isConnected) { b.close(); return; } const m = q('main'), low = m.scrollHeight - m.scrollTop - m.clientHeight < 160;
    const r = Math.min(1, 480 / b.width, 560 / b.height); c.width = b.width * r; c.height = b.height * r; c.style.width = Math.min(240, c.width) + 'px'; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
    if (low) m.scrollTop = 1e9; thumbs.set(o.id, c); if (thumbs.size > 60) thumbs.delete(thumbs.keys().next().value); if (o.kind === 'image' && seeNow()) read(o);
  } catch (e) { }
}
/* 아래 글 쓰는 줄: 모양이 바뀔 때만 다시 그려서, 쓰던 글과 자판이 그대로 있게 */
function paintBar() {
  const e = q('footer'); tyBar(); if (view.pg !== 'room') return;
  if (view.ms) { const n = view.ms.length, m = 'ms' + n; if (barMode === m) return; barMode = m; const B = (a, i, t, c) => `<button data-act="${a}"${n || a === 'msX' ? '' : ' disabled'}${c ? ' class="red"' : ''}>${ic(i)}<span>${t}</span></button>`; e.innerHTML = `<div class="msb"><b role="status">${n}개 고름</b>${srOf(view.k) ? '' : B('msCp', 'copy', '복사') + (st.other ? '' : B('msFw', 'fwd', '전달')) + (st.other ? '' : B('msKp', 'box', '담기')) + (isMs(view.k) ? '' : B('msCap', 'cap', '캡처'))}${B('msDel', 'bin', '삭제', 1)}${B('msX', 'x', '취소')}</div>`; return; }
  const k = view.k, P = people(k), s = sending && !sending.txt ? sending : null;
  const [why, bt] = isN(k) ? ['', ''] : st.other ? hereRun ? ['이 기기로 바꾸는 중…', ''] : srv17() ? [(srv19() ? '쓰던 기기에서 허용하면 여기서도 쓸 수 있어요.' : '휴대폰과 연결하면 여기서도 쓸 수 있어요.'), '<button class="a" data-act="linkOn">연결하기</button>'] : ['새 글은 지금 다른 기기로 가요.', '<button class="a" data-act="here">여기서 이어 쓰기</button>'] : isG(k) && !groupOf(k) ? ['이 대화방에서 나왔어요. 지난 글만 볼 수 있어요.', '<button data-act="clear">대화방 지우기</button>'] : !isG(k) && !P.length ? ['연결이 끊긴 분이에요. 지난 글만 볼 수 있어요.', '<button data-act="clear">대화방 지우기</button>']
    : !P.length ? ['지금은 나만 있어요. 친구를 초대해 주세요.', !st.other ? `<button class="a" data-act="invGo" data-v="${esc(k)}">초대하기</button>` : ''] : !P.some(f => f.ok) ? ['지금은 받을 수 있는 분이 없어요.', ''] : kxOf(P.filter(f => f.ok)) ? [`${kxOf(P.filter(f => f.ok)).name}님의 ${KXH}. 앱을 다시 깔았을 수 있으니 새 초대 링크를 부탁해 주세요.`, `<button data-act="friend" data-v="${esc(kxOf(P.filter(f => f.ok)).c)}">안전 번호 보기</button>${kfOwnL(k).length ? `<button data-act="kfOwn" class="kfb" data-v="${esc(k)}">${isG(k) ? '다른 링크로 들어왔거나 내가 만든 방이에요' : '내가 연결한 친구예요'}</button>` : ''}`] : ['', ''];
  const mode = why && !cut ? why : cut ? 'cut' : rec ? 'rec' : 'on';
  if (mode !== barMode) {
    barMode = mode;
    e.innerHTML = mode === 'cut' ? '<div class="r mid"><span class="g"><b id="cp" role="status"></b><br><small>화면을 켠 채 이 방에 그대로 계세요</small></span><button data-act="cutNo">그만두기</button></div><div class="bar"><i id="cb"></i></div>' : why ? /"kfOwn"/.test(bt) ? `<div class="r mid" style="flex-wrap:wrap"><span class="g m" style="flex:1 0 100%">${esc(why)}</span>${bt}</div>` : `<div class="r mid"><span class="g m">${esc(why)}</span>${bt}</div>` : rec ? '<div class="r mid"><span class="g e" role="status">녹음하고 있어요 (10분까지)</span><button data-act="recNo">취소</button><button class="a" data-act="rec">녹음 마치기</button></div>'
      : `<div id="atl" class="atl" hidden></div><div id="sb" role="status"></div><div id="rb"></div><div id="ca" class="cax" role="group" aria-label="이 글에서 부르는 사람 · 누르면 바뀜" hidden></div><span id="cal" class="vh" role="status"></span><div id="dc" hidden></div><div class="r"><button class="i" data-act="plus" aria-label="더 하기" aria-expanded="false">${ic('plus')}</button><button class="i" data-act="dic" aria-label="말로 쓰기" aria-pressed="false">${ic('mic')}</button><div class="tin"><textarea id="txt" rows="1" maxlength="${TEXT_MAX}" aria-label="보낼 글" placeholder="메시지 입력…"></textarea><button class="i" data-act="emo" aria-label="이모티콘" aria-expanded="false">${ic('smile')}</button></div><button class="i a" data-act="sendTxt" data-lp="sndM" aria-label="보내기" title="길게 누르면 나중에 보내기">${ic('send')}</button></div><div id="emo" hidden></div><div class="trw" id="trw" role="status" hidden></div><div id="att" hidden>${ATT(k)}</div><input type="file" id="file" multiple hidden accept="${TCH ? ACC.replace('image/*,video/*,', '') : ACC}"><input type="file" id="cam1" hidden accept="image/*" capture="environment"><input type="file" id="pics" multiple hidden accept="image/*,video/*">`;
    if (mode === 'on') { const t = q('#txt'); t.value = view.text || ''; if (t.value) t.style.height = Math.min(130, Math.max(42, t.scrollHeight + 2)) + 'px'; }
  }
  if (mode === 'cut') { const p = Math.floor(cut.p * 100); const e = (Date.now() - cut.t0) / 1000, left = cut.p > .02 && e > 5 ? e / cut.p * (1 - cut.p) : 0, s = p ? `동영상 줄이는 중 · ${p}%${left > 90 ? ` · 약 ${Math.ceil(left / 60)}분 남음` : ''}` : '동영상 준비 중'; if (q('#cp').textContent !== s) q('#cp').textContent = s; q('#cb').style.width = p + '%'; }
  if (mode !== 'on') return; qBar(); e.querySelectorAll('.r button,#att button').forEach(b => { b.disabled = !!s && b.dataset.act !== 'sendTxt'; });
  q('#sb').innerHTML = s ? `<small>보내는 중 ${s.i + 1} / ${s.n} · 끝날 때까지 켜 두세요</small><div class="bar"><i style="width:${Math.round((s.i + s.p) / s.n * 100)}%"></i></div>` : '';
}
/* 1.10.0 글은 누르자마자 '보내는 중'으로 보이고, 답을 기다리지 않고 다음 글을 쓸 수 있음. 보내는 것은 쓴 차례대로 하나씩 */
let outQ = [], pumpP = null, oqB = null, oqT = 0;
const oqId = o => lostTx && lostTx.k === o.k && lostTx.t === o.t && Date.now() - lostTx.at < 600000 ? lostTx.id : 'm' + hex(rnd(16));
const oqIn = () => { if (!K || !box || fol || oqB === box) return; oqB = box; let n = 0; for (const x of box.oq || []) if (!items.has(x.mid) && !outQ.some(y => y.mid === x.mid) && (isG(x.k) ? groupOf(x.k) : friendOf(x.k))) { outQ.push(Object.assign({}, x, { i: 'o' + hex(rnd(6)), bad: 1 })); n++; } if (n) setTimeout(() => { if (K) toast(`보내지 못한 글이 ${n}개 있어요 · 그 대화방에서 다시 보낼 수 있어요`); }, 900); };
const oqKeep = () => { clearTimeout(oqT); if (!K || !box || fol) return; oqIn(); const L = outQ.filter(x => x.mid && !x.sc && !srOf(x.k) && !isN(x.k)).slice(-50).map(x => ({ mid: x.mid, k: x.k, t: x.t, q: x.q || '', ...(x.xt ? { xt: x.xt } : {}) })); if (JSON.stringify(L) === JSON.stringify(box.oq || [])) return; if (L.length) box.oq = L; else delete box.oq; saveBox().catch(() => { }); }, oqSoon = () => { clearTimeout(oqT); oqT = setTimeout(oqKeep, 900); };
const outShow = () => { if (view.pg === 'room') { paintLog(true); q('main').scrollTop = 1e9; } }, outHtml = k => (oqIn(), outQ).filter(x => x.k === k && !(x.bad && items.has(x.mid))).map(x => `<div class="pn"><div class="bb v"><div class="tx">${esc(x.t)}</div></div><div class="mt">${x.bad ? `<small class="e">못 보냈어요</small><button class="t" data-act="outRe" data-v="${esc(x.i)}">다시 보내기</button><button class="t" data-act="outX" data-v="${esc(x.i)}">지우기</button>` : '<small>보내는 중…</small>'}</div></div>`).join('');
const pumpT = () => pumpP || (pumpP = pump0().catch(() => { }).finally(() => { pumpP = null; if (K && !sending && outQ.some(x => !x.bad)) pumpT(); }));
async function pump0() {
  const ep = epoch; let any = 0;
  for (let o; K && ep === epoch && !sending && (o = outQ.find(x => !x.bad));) {
    const s = sending = { i: 0, n: 1, p: 0, txt: 1 }; paintBar(); awake(1);
    try { if (st.cached && !isN(o.k)) await ready(); if (ep !== epoch) return; await sendOne({ kind: 'text', text: o.t, q: o.q || '', xt: o.xt, mid: o.mid }, o.k, 0, () => { }); if (ep !== epoch) return; if (o.sc) await scDel(o.sc); outQ = outQ.filter(x => x !== o); if (box.oq) oqKeep(); if (isN(o.k)) continue; any = 1; if (alSrv() && !box.aw1 && awOf() && [1, 2].includes(lvOf(o.k))) { box.aw1 = 1; saveBox().catch(() => { }); toast(`글을 썼으니 ${awT()} 동안은 이 방의 새 글을 모두 알려 드려요`); } }
    catch (e) { if (ep !== epoch) return; toast(errT(e)); const Q = outQ.filter(x => x.k === o.k), w = view, i = q('#txt'); if (Q.length === 1 && !o.xt && !o.sc && w.pg === 'room' && w.k === o.k && !(w.text || '').trim() && i) { outQ = outQ.filter(x => x !== o); w.text = i.value = o.t; w.rq = o.q || ''; w.cx = o.cx; w.ap = o.ap; qBar(); dftSoon(); } else Q.forEach(x => { x.bad = 1; }); oqKeep(); }
    finally { awake(0); if (ep === epoch && sending === s) { sending = null; paintBar(); outShow(); } }
  }
  if (any && K && ep === epoch) refresh();
}
async function sendAll(L, dl) {
  if (sending && sending.txt) { const v = view, k0 = K; while (pumpP && K === k0) await pumpP; if (K !== k0) return []; if (view !== v) return L; }
  if (sending) { toast('앞의 것을 보내는 중이에요'); return L; }
  const k = view.k, ep = epoch, s = sending = { i: 0, n: L.length, p: 0 }; let i = 0; paintBar(); awake(1);
  try { for (; i < L.length; i++) { s.i = i; s.p = 0; paintBar(); if (st.cached && !isN(k)) await ready(); if (ep !== epoch) return []; await sendOne(L[i], k, dl, p => { if (ep === epoch) { s.p = p; paintBar(); } }); if (ep !== epoch) return []; paintLog(true); q('main').scrollTop = 1e9; } return []; }
  catch (e) { if (ep !== epoch) return []; toast(errT(e)); return L.slice(i); }
  finally { awake(0); if (ep === epoch) { sending = null; paintBar(); if (!isN(k)) refresh(); if (outQ.length) pumpT(); } }
}
const OBJ = { image: '사진을', audio: '음성을', video: '동영상을', pdf: 'PDF를', file: '파일을' };
let ofL = 0; /* 1.26.5 보내거나 저장하지 못하고 남은 것이 있었음 (그만두기와 가르기) */
async function offer(L) {
  if (isN(view.k)) { const w = view, left = await sendAll(L, 1), n = L.length - left.length; if (left.length) ofL = 1; if (left.length && K && view === w && !sending && await ask({ title: `${left.length}개를 저장하지 못했어요`, text: '저장 공간이 모자라면 먼저 비운 뒤에 눌러 주세요. 다시 할까요?', ok: '다시 하기', gone: 1 }) && K && view === w) return n + (await offer(left) || 0); return n; }
  const w = view, pu = L.length === 1 && L[0].kind === 'image' ? URL.createObjectURL(L[0].blob) : ''; if (pu) setTimeout(() => URL.revokeObjectURL(pu), 60000); const a = await ask({ ...(pu ? { pic: `<img class="ofi" src="${esc(pu)}" alt="보낼 그림">` } : {}), title: L.length > 1 ? `${L.length}개를 보낼까요?` : OBJ[L[0].kind] + ' 보낼까요?', text: L.map(x => `${x.name} (${mb(x.blob.size)})`).join('\n') + (L.some(x => x.kind === 'file') ? '\n\n⚠️ PPT · 한글 · 워드 · 엑셀 파일은 보안 파일로 보낼 수 없어요. 받는 분이 휴대폰에 저장하고 다른 사람에게 전달할 수 있어요.' : ''), check: '🔒 보안 파일로 보내기', note: '켜면 받는 분은 자료함에만 받을 수 있고, 휴대폰 파일로 저장하거나 다른 사람에게 전달할 수 없어요. 대화방이 없어지면 받은 분의 자료함에서도 함께 사라져요. 보안 파일은 앱 안에서 바로 볼 수 있는 사진 · 음성 · 동영상 · PDF만 돼요.', ok: '보내기', gone: 1 });
  if (!a || view !== w) return 0;
  if (a.on && L.some(x => x.kind === 'file')) {
    const ok = L.filter(x => x.kind !== 'file'), how = await ask({ title: '보안 파일로 보낼 수 없어요', text: L.filter(x => x.kind === 'file').map(x => x.name).join('\n') + '\n\nPPT · 한글 · 워드 · 엑셀 파일은 앱 안에서 열 수 없어서 보안 파일로 보낼 수 없어요. 보안 파일은 사진 · 음성 · 동영상 · PDF만 돼요.', list: [ok.length && ['ok', `나머지 ${ok.length}개만 보안 파일로 보내기`], ['all', '보안 없이 일반 파일로 보내기']].filter(Boolean), gone: 1 });
    if (!how || view !== w) return 0; if (how === 'ok') L = ok; else a.on = false;
  }
  const left = await sendAll(L, !a.on), n = L.length - left.length; if (left.length) ofL = 1; if (left.length && K && view === w && await ask({ title: `${left.length}개를 보내지 못했어요`, text: '다시 보낼까요?', ok: '다시 보내기', gone: 1 })) return n + (await offer(left) || 0); return n;
}
const inviteUrl = () => lkUrl(st.code);
/* 1.20 촌수: 1 바로 이어진 친구(또는 내가 '아는 사이예요'로 표시한 사람) · 2 · 3 은 서버가 숫자만 알려 줌. 사이에 누가 있는지는 서버도 화면에 주지 않음 */
let kwQ = 0; const knOn = () => !!(st && st.kn && st.kin), kwOn = c => !!(box && box.kw && box.kw[c] > 0), memOf = c => st.rooms.flatMap(g => g.mem).filter(m => m.c === c), dgSrv = c => Math.max(0, ...memOf(c).map(m => [2, 3].includes(m.dg) ? m.dg : 0));
const dgOf = c => { if (!knOn() || !c || c === st.code) return 0; if (friendOf(c)) return 1; const n = dgSrv(c); return n && kwOn(c) ? 1 : n; };
const dgH = c => { const n = dgOf(c); return n ? `<span class="dg d${n}" data-act="dgT" data-v="${esc(c)}" role="img" aria-label="${n}촌">${n}</span>` : ''; };
const fcard = f => `<div class="rr" data-n="${esc(f.name)}" data-lp="frMenu" data-v="${esc(f.c)}"><button class="rw" data-act="friend" data-v="${esc(f.c)}">${av('', f.c)}${onDot(f.c)}<span class="g"><span class="dgn"><b>${esc(f.name)}</b>${dgH(f.c)}</span>${(box.pins[f.c] || {}).uv ? '<small class="e">안전 번호가 바뀌었어요 · 확인 안 됨</small>' : f.ok ? seenLine(f.c) : '<small>지금은 자료함을 쓸 수 없는 상태예요</small>'}</span></button><button class="tb" data-act="talk" data-v="${esc(f.c)}" aria-label="대화하기: ${esc(f.name)}">${ic('nChat')}</button></div>`;
const waitF = () => st.friends.filter(f => f.st === 'out').map(f => `<div class="c"><div class="r"><span class="g">${code2(f.c)}<br><small>상대의 허락을 기다리는 중</small></span><button data-act="no" data-v="${esc(f.c)}">요청 취소</button></div></div>`).join('');
/* 첫 글자로 묶기: 한글은 첫소리, 영문은 첫 글자 */
const cho = s => { const c = String(s || '').normalize('NFC').trim()[0] || '#', n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? 'ㄱㄱㄴㄷㄷㄹㅁㅂㅂㅅㅅㅇㅈㅈㅊㅋㅌㅍㅎ'[n / 588 | 0] : /[a-z]/i.test(c) ? c.toUpperCase() : '#'; };
/* 1.22.4 맨 위의 내 줄. 단체방의 온라인 수처럼 숫자에 나도 넣음. on: 1 온라인 · 0 접속 상태 숨김 · -1 인터넷이 없어 모름 */
const meOn = () => !st.seen || (st.prof && st.prof.on === 0) ? 0 : st.cached || st.other || navigator.onLine === false || (!fol && !liveOn() && Date.now() - lrx > 20000) || (!fol && liveOn() && verOk(1, 8, 0) && !(seeS === ls && seeO && Date.now() - seeT < 180000)) ? -1 : 1;   /* 실시간 연결이 없으면 친구에게도 오프라인으로 보임. 딸린 창은 주 창이 이어 줌 */
/* document.hidden 이어도 그림: 앱의 숨김 흉내가 안 풀려 화면은 보이는데 친구에게는 오프라인일 수 있음 */ function meLook() { if (!K || !st || !root || view.tab !== 'fr' || view.pg) return; const e = root.querySelector('.fme'); if (!e && (view.fo === 'off' || !(st.friends || []).some(f => f.st === 'on'))) return; if (!!(e && e.querySelector('.on')) !== meOn() > 0) soft(); } setInterval(meLook, 4000);
const meCard = o => { const p = myProf(); return `<div class="fc fme"><div class="rr"><button class="rw" data-act="me" aria-label="나: 얼굴 · 이름 바꾸기">${av('', st.code)}${o > 0 ? '<span class="od" aria-hidden="true"><i></i></span>' : ''}<span class="g"><b>${esc((p && p.n) || st.name || '이름 없음')}</b>${o > 0 ? '<small class="on"><i></i>나 · 온라인</small>' : `<small>나${o ? '' : ' · 접속 상태 숨김'}</small>`}</span></button></div></div>`; };
/* 1.25.0 같은 대화방에서 나를 바로 친구로 추가한 분들 (서버 1.11.0 · 소리 없이 여기에만) */
const fnL = () => ((st && st.fn) || []).filter(x => friendOf(x.c)), fnH = () => fnL().map(x => { const n = esc(nameOf(x.c)), b = (a, t, k) => `<button class="${k}" data-act="${a}" data-v="${esc(x.c)}" aria-label="${n}: ${t}"${st.other || st.cached ? ' disabled' : ''}>${t}</button>`; return `<div class="c fnc"><b>${n}님이 나를 친구로 추가했어요</b><small>같은 대화방에 있는 분이에요 · ${when(x.at)}</small><div class="r">${b('fnOk', '확인', 'a g')}${b('cut', '친구 끊기', 'g')}${b('block', '차단', 't')}</div></div>`; }).join('');
function listFr() {
  const g = k => st.friends.filter(f => f.st === k), on = g('on').sort((a, b) => a.name.localeCompare(b.name, 'ko')), see = on.filter(f => seenOf(f.c)), up = see.filter(f => isOn(f.c)), mo = meOn(), sw = see.length || mo > 0, fo = sw ? view.fo || '' : '', L = fo === 'on' ? up : fo === 'off' ? see.filter(f => !isOn(f.c)) : on, G = new Map(); for (const f of L) { const c = cho(f.name); G.set(c, [...(G.get(c) || []), f]); }
  return `${g('in').map(f => `<div class="c"><b>${esc(f.name)}${f.kn ? '님이 아는 사이라고 해요' : '님의 친구 요청'}</b><small>${f.kn ? '맞으면 서로 1촌 친구가 되고 둘만의 대화도 할 수 있어요. 모르는 분이라고 해도 그분에게 알리지 않아요.' : `${code2(f.c)} · ${when(f.at)}`}</small><div class="r"><button class="a g" data-act="ok" data-v="${esc(f.c)}">${f.kn ? '맞아요' : '허락'}</button><button class="g" data-act="no" data-v="${esc(f.c)}">${f.kn ? '모르는 분' : '거절'}</button><button class="t" data-act="block" data-v="${esc(f.c)}">차단</button></div></div>`).join('')}${fnH()}
  ${on.length ? `${BAND()}<button class="bd b2" data-act="frPick">${ic('addF')}<span class="g"><b>말앤말 친구를 대화방에 초대하기</b></span>${ic('next')}</button>${view.q != null ? srch('이름으로 찾기', view.q) : ''}<div class="chs f3" role="group" aria-label="친구 나누어 보기">${[['', '전체', on.length + 1], ...(sw ? [['on', '온라인', up.length + (mo > 0 ? 1 : 0)], ['off', '오프라인', see.length - up.length]] : [])].map(([v, n, c]) => `<button data-act="fo" data-v="${esc(v)}" aria-pressed="${fo === v}">${v ? `<i class="dtg${v === 'on' ? '' : ' x'}"></i>` : ''}${n} <span class="n1">${c}</span></button>`).join('')}</div>${fo === 'off' || (fo === 'on' && mo < 1) ? '' : meCard(mo)}${[...G].map(([c, F]) => `<div data-n="${esc(F.map(f => f.name).join(' '))}"><div class="cho">${esc(c)}</div><div class="fc">${F.map(fcard).join('')}</div></div>`).join('')}${NONE}` : `<div class="em"><img src="img/ui/hello.webp" alt=""><p>아직 친구가 없어요<br>카카오톡으로 초대하면 친구가 돼요</p></div>${BAND()}`}${waitF()}`;
}
const picks = i => `<div class="pcs" role="group" aria-label="방 사진"><button type="button" data-act="pic" data-v="-1" aria-pressed="${i === -1 && !view.im}" aria-label="기본">${ltr(view.k, view.k ? rmN(view.k) : view.rn || '')}<small>기본</small></button><label class="pcu${view.im ? ' on' : ''}"><input type="file" id="rimg" accept="image/*" aria-label="내 사진 올리기">${view.im ? `<img src="${esc(view.im)}" alt="고른 사진">` : `<span>${ic('pic')}</span>`}<small>내 사진</small></label>${PICS.map((p, n) => `<button type="button" data-act="pic" data-v="${esc(n)}" aria-pressed="${n === i && !view.im}" aria-label="${PICN[n]}"><img src="${esc(picSrc(n))}" alt=""></button>`).join('')}</div>`;
/* 1.18.7 카카오톡으로 초대: 카카오톡이 먼저 열리고, 돌아오면 이 화면에서 방을 정함 (오너 요청 12-27). 카카오톡을 열기 전에 그려 두므로 돌아온 신호가 필요 없음 */
const invPg = k => { const w = box.rooms[k] || {}; go({ pg: 'inv', k, tab: 'ch', rn: rnT(k), rd: w.d || '', pic: 'pp' in w ? w.pp : -1, im: w.im || '', bk: { tab: view.tab || 'ch' } }); };
/* 이름을 정하지 않은 방에 저절로 보이는 이름(함께하는 사람). 칸이 30자라 길면 '○○ 외 몇 명'으로 줄임. 아무도 없으면 '' */
const autoNm = k => { const g = groupOf(k), L = g ? g.mem.filter(m => m.c !== st.code).map(m => m.name) : []; return [12, 3, 2].map(n => nmL(L, n)).find(x => [...x].length <= 30) || tx1(nmL(L, 2), 30); };
/* 방 맨 위 첫 줄: 누구를 기다리는지 · 누가 들어왔는지. 글과 함께 밀려 올라가고, 모두 들어오면 없어짐 */
const nimE = (L, a) => esc(nmL(L, 12)) + (L.length > 12 ? '' : '님') + a;
const wtTop = k => { const g = isG(k) && groupOf(k), O = g ? g.mem.filter(m => m.c !== st.code) : [], J = O.filter(m => !m.w).map(m => m.name), W = O.filter(m => m.w).map(m => m.name), x = g ? waitK(k) : ''; return W.length || x ? `<div class="n"><b>${W.length ? nimE(W, x ? '과 ' + x + '을 기다리는 중' : '을 기다리는 중') : x + '을 기다리는 중'}</b>${J.length ? `<p>${nimE(J, '은 입장하셨습니다')}</p>` : ''}</div>` : ''; };
const nameIn = () => `<input type="text" id="rn" aria-label="대화방 이름" placeholder="대화방 이름 (비워 둬도 돼요)" maxlength="30" autocomplete="off" value="${esc(view.rn || '')}"><input type="text" id="rd" aria-label="한 줄 설명" placeholder="한 줄 설명 (예: 출장 표현 연습)" maxlength="40" autocomplete="off" value="${esc(view.rd || '')}">`;
/* 1.16.0 친구 고르기: 화면을 거의 다 쓰는 목록 · 찾기(첫소리도) · 정렬. 모두 이 기기 안에서만 */
const FSO = [['at', '최근 대화순'], ['name', '이름순'], ['many', '자주 대화한 순'], ['new', '새로 연결된 순']], choA = s => [...String(s || '').normalize('NFC')].map(c => /[가-힣]/.test(c) ? cho(c) : c).join('');
function pkSort(F) {
  const by = box.fso || 'at', T = {}, N = {}; if (by === 'at' || by === 'many') for (const o of items.values()) { if (o.h || o.kind === 'sys') continue; const k = keyOf(o), g = isG(k) && groupOf(k), W = !isG(k) ? [k] : !o.mine ? [o.f] : g ? g.mem.map(m => m.c) : []; for (const c of W) { T[c] = Math.max(T[c] || 0, o.at); N[c] = (N[c] || 0) + 1; } }
  const nm = (a, b) => a.name.localeCompare(b.name, 'ko'); return [...F].sort((a, b) => (by === 'at' ? (T[b.c] || 0) - (T[a.c] || 0) : by === 'many' ? (N[b.c] || 0) - (N[a.c] || 0) : by === 'new' ? (b.at || 0) - (a.at || 0) : 0) || nm(a, b));
}
const pkTop = () => view.sel.map(c => `<button type="button" data-act="pickOne" data-v="${esc(c)}" aria-label="${esc(nameOf(c))} 빼기">${av('', c)}<i aria-hidden="true">${ic('x')}</i><small>${esc(nameOf(c))}</small></button>`).join('');
const pkUI = (F, go1, lab) => `<div class="pkt"><div class="pks" id="pks"${view.sel.length ? '' : ' hidden'}>${pkTop()}</div>${srch('이름으로 찾기 (ㄱㅁㅇ도 돼요)', view.q)}<div class="chs pkc" role="group" aria-label="순서">${FSO.map(([v, n]) => `<button type="button" data-act="fso" data-v="${esc(v)}" aria-pressed="${(box.fso || 'at') === v}">${n}</button>`).join('')}</div></div>
  <div class="ls pkl">${pkSort(F).map(f => { const b = (mates().get(f.c) || {}).b || ''; return `<button class="rw" data-act="pickOne" data-v="${esc(f.c)}" data-n="${esc(f.name + ' ' + choA(f.name) + ' ' + b)}" aria-pressed="${view.sel.includes(f.c)}"${f.ok ? '' : ' disabled'}>${av('', f.c)}<span class="g"><b>${esc(f.name)}</b>${f.ok ? b ? `<small class="el">${esc(b)}</small>` : '' : '<small>지금은 자료함을 쓸 수 없는 상태예요</small>'}</span><span class="ck" aria-hidden="true">${ic('check')}</span></button>`; }).join('')}</div>${NONE}<div class="pkb"><button class="a" id="pkg" data-act="${go1}" data-l="${esc(lab)}">${lab}</button></div>`;
/* 고를 때마다 전부 다시 그리지 않음 (찾던 글자 · 보던 자리 · 자판이 그대로) */
function pkSet() { const n = view.sel.length, b = q('#pkg'), t = q('#pks'), h = q('header h1'); if (!b) return; root.querySelectorAll('.pkl [data-act=pickOne]').forEach(x => x.setAttribute('aria-pressed', view.sel.includes(x.dataset.v))); t.innerHTML = pkTop(); t.hidden = !n; t.scrollLeft = 1e9; b.textContent = b.dataset.l + (n ? ` (${n}명)` : ''); b.disabled = !n && /^(pickGo|toNext)$/.test(b.dataset.act); if (h && b.dataset.act === 'pkNext') h.textContent = n ? `친구 고르기 (${n}명)` : '친구 고르기'; }
/* 1.17.0 모아 보기: 이 기기에 받아 둔 것만. 링크는 미리 열어 보지 않음 */
const URLR = /https?:\/\/[^\s<>"'\u3131-\u318e\uac00-\ud7a3]+/gi, urlC = u => u.replace(/[.,!?;:)\]}]+$/, ''), urlOk = u => { try { return /^https?:$/.test(new URL(u).protocol); } catch (e) { return false; } }, linksOf = o => o.kind === 'text' ? ((o.text || '').match(URLR) || []).map(urlC).filter(urlOk) : [];
const urlA = (u, c, h) => `<a${c ? ` class="${c}"` : ''} href="${esc(u)}" target="_blank" rel="noopener noreferrer" data-act="url" data-v="${esc(u)}">${h}</a>`;
/* 글은 모두 글자로 바꾼 뒤 http(s) 주소만 누를 수 있게. 미리 열어 보지 않음 */
function txL(t) { let i = 0, h = ''; t = String(t || ''); for (const m of t.matchAll(URLR)) { const u = urlC(m[0]); if (!urlOk(u)) continue; h += esc(t.slice(i, m.index)) + urlA(u, 'lk', esc(u.length > 64 ? u.slice(0, 40) + '…' + u.slice(-16) : u)); i = m.index + u.length; } return h + esc(t.slice(i)); }
const ALL = k => { const A = secLk(k) ? [] : inRoom(k).filter(o => o.kind !== 'sys' && !hid(o)).reverse(); return { img: A.filter(o => /^(image|video)$/.test(o.kind)), file: A.filter(o => /^(audio|pdf|file)$/.test(o.kind)), link: A.flatMap(o => linksOf(o).map(u => ({ o, u }))) }; };
const MYX = '\n그 기기에서 만든 나와의 대화가 있으면 함께 지워져요. 거기에만 있어서 되찾을 수 없어요.';
const MYN = '글과 자료는 이 기기에만 저장돼요. 앱을 지우거나 휴대폰을 잃으면 되찾을 수 없어요.', MYB = act => `<div class="ls">${row(act, '', 'pen', '나와의 대화' + (act === 'myNew' ? ' 만들기' : ''), '나만 보는 메모와 자료')}</div>`;
/* myGo: 자료함을 열면 이어서 열 보안 방 · myMk: 자료함 비밀번호를 만든 뒤 이어서 만들 방의 이름 */
let myGo = '', myMk = null, myIng = 0;
async function myMake(n, s) { const k0 = K, k = 'n' + hex(rnd(16)); box.my = box.my || {}; box.my[k] = { n: n === '나와의 대화' ? '' : n, s: s ? 1 : 0, at: now1() }; await saveBox(); if (K !== k0) return; go({ pg: 'room', k, tab: 'ch', text: '' }); toast('나와의 대화를 만들었어요'); }
function myNote() { const w = root && q('.w'); if (!w || !(myGo || myMk) || view.pg || view.tab !== 'vt' || q('#myw')) return; w.insertAdjacentHTML('afterbegin', `<div class="n" id="myw"><b>${myMk ? '먼저 자료함 비밀번호를 만들어 주세요' : `'${esc(myNm(myGo))}'은 자료함과 함께 잠겨 있어요`}</b><p>${myMk ? '보안으로 만든 나와의 대화는 자료함 비밀번호로 열어요. 비밀번호를 만들면 이어서 만들어 드려요.' : '자료함을 열면 바로 보여요.'}</p></div>`); }
/* 자료함이 열린 뒤 이어서. 참이면 자료함 목록은 그리지 않음 */
function myNext() { const g = myGo, m = myMk; if (!g && !m) return false; myGo = ''; myMk = null; if (g && !myR(g)) return false; const k0 = K; myIng++; Promise.resolve().then(async () => { if (K !== k0 || !VK) return; if (g) go({ pg: 'room', k: g, tab: 'ch', text: '' }); else await myMake(m.n, 1); }).catch(e => toast(errT(e))).finally(() => { myIng--; }); return true; }
/* ---------- 고침 35 다른 앱의 공유 창에서 받은 것 ----------
   앱이 Vault.share({ text, files }) 로 넘김 → 보낼 곳을 고르고 → 그 방을 연 뒤 지금의 확인 창 → 글은 쓰는 칸에. 그 전에는 아무것도 보내지 않음.
   at: 'wait' 열리기를 기다림 · 'pick' 고르는 중 · 'make' 새로 만드는 중 · 'open' 고른 방이 열리기를 기다림 · 'put' 넣는 중 */
let shX = null, shI = 0;
/* 그만두기는 '' (앱이 묶음을 지움), 그 밖에 다 못 보낸 것은 'part' (앱이 두었다가 다시 물음) */
const shAn = x => x.stop === 'x' ? '' : 'part', shOff = (x, v) => { if (!x.stop) x.stop = v; stopCut(); if (x.off) x.off(); }, shFin = (x, v) => { if (shX !== x) return; shEnd(v); if (K && view.pg === 'shs') go({ tab: 'ch' }); };
/* 다시 해도 안 되는 것: 종류 · 크기 · 길이. 그 밖(도구를 못 불러옴 · 메모리 부족 …)은 남은 것으로 셈 */
const shNv = e => { const s = errT(e); return /^(사진 · 음성 · 동영상\(|빈 파일이에요|한 파일은 |이 파일은 보안 파일로|이 휴대폰에서는 동영상을 줄일 수 없어요)/.test(s) || s.startsWith(LONG); }, shNr = e => /초대 링크를 부탁해|^받는 분을 다시/.test(errT(e));
const shEnd = v => { const x = shX; if (!x) return; shX = null; clearInterval(shI); shI = 0; x.done(v); };
const shNm = x => { const F = x.F, n = F.length, c = k => F.filter(f => String(f.type || '').startsWith(k + '/')).length; return [!n ? '' : c('image') === n ? `사진 ${n}장` : c('video') === n ? `동영상 ${n}개` : c('audio') === n ? `음성 ${n}개` : n === 1 ? F[0].name || '파일 1개' : `자료 ${n}개`, x.t && (n ? '글' : x.t.slice(0, 80))].filter(Boolean).join(' · '); };
const shTo = k => isN(k) || (isG(k) ? !!groupOf(k) && !isInv(k) : !!friendOf(k)) && people(k).some(f => f.ok && f.c !== st.code);
function shTick() {
  const x = shX; if (!x) return; if (!host || !host.isConnected || !H.ok()) { shEnd(x.stop ? shAn(x) : x.at === 'put' && (x.F.length || x.to) ? 'part' : /^(wait|open)$/.test(x.at) || !H.ok() ? 'wait' : ''); return; } if (x.at === 'put') { if (x.to && x.z && (K !== x.z || x.ep !== epoch)) shEnd(shAn(x)); else if (x.to) shsUp(x); return; }
  if (!K || !st || !st.rooms || st.closed) { if (x.at !== 'open') x.at = 'wait'; return; } if (root.querySelector('.dlg')) return;
  if (x.at === 'wait') { if (view.run || sending || rec || callOn()) return; if (st.other) { toast('이 기기를 연결한 뒤 보낼 수 있어요'); shEnd('wait'); return; } if (x.to) { shSend(x).catch(e => { if (shX !== x) return; if (K) toast(errT(e) + (isNet(e) ? ' · 대화방을 다시 열면 이어서 보내요' : '')); shFin(x, shAn(x)); }); return; } x.at = 'pick'; go({ pg: 'shr', tab: 'ch', bk: { tab: 'ch' } }); return; }
  const rm = view.pg === 'room', vt = !view.pg && view.tab === 'vt';
  if (x.at === 'pick') { if (view.pg !== 'shr') shEnd(''); return; }
  if (x.at === 'make') { if (rm) { x.k = view.k; shPut(x); } else if (!/^(new|myn)$/.test(view.pg || '') && !(vt && (myMk || myIng)) && !x.busy) shEnd(''); return; }
  if (x.at === 'open') { if (rm && view.k === x.k) shPut(x); else if (!(vt && !VK) && !(vt && (myGo || myIng || K.weak))) shEnd('wait'); }
}
async function shPut(x) {
  const k = x.k, fin = v => { if (shX === x) shEnd(v); }, here = () => shX === x && K && view.pg === 'room' && view.k === k; x.at = 'put'; let n = 0, ep = epoch; const N = x.F.length, end = () => { const v = ep !== epoch ? 'part' : n >= N ? 'sent' : n || ofL ? 'part' : ''; if (v === 'sent' && x.id) shMark(x.id, k, '*').catch(() => { }); fin(v); };   /* 넣는 사이 잠기거나 로그아웃하면 어디까지 넣었는지 모르므로 남은 것으로 침 */
  try {
    for (let i = 0; i < 20 && here() && !(x.F.length ? dropOk() : q('#txt')); i++) await new Promise(f => setTimeout(f, 200));
    if (!here()) { fin(''); return; } if (x.F.length ? !dropOk() : !q('#txt')) { toast('이 대화방에는 아직 보낼 수 없어요 · 상대가 들어온 뒤 다시 공유해 주세요'); fin(''); return; }
    if (N) { ofL = 0; n = await takeF(x.F) || 0; if (!n || !x.t) { end(); return; } }
    const i = here() && q('#txt'); if (!i) { if (N && K && ep === epoch && shTo(k)) { dftAdd(k, x.t); toast(`함께 공유한 글은 '${roomName(k, 1)}' 대화방의 쓰는 칸에 남겨 두었어요`); } end(); return; } const v = (i.value ? i.value + '\n' : '') + x.t; i.value = v.length > TEXT_MAX ? v.slice(0, TEXT_MAX).replace(/[\ud800-\udbff]$/, '') : v; if (v.length > TEXT_MAX) toast(`글이 길어서 앞의 ${TEXT_MAX.toLocaleString()}자까지만 넣었어요 · 나머지는 나누어 공유해 주세요`); i.dispatchEvent(new Event('input', { bubbles: true })); if (!N) i.focus(); if (N) end(); else fin('text');
  } catch (e) { if (K) toast(errT(e)); if (shX === x) { if (N) { ofL = 1; end(); } else fin(''); } }
}
/* ---------- 1.26.6 공유 창에서 고른 곳으로 바로 보내기 ----------
   앱이 Vault.share({ text, files, to: [번호…], id }) 로 부름. 같은 (묶음, 방, 차례)는 적어 두고 한 번만 보냄.
   조각이 하나 이하인 것은 번호를 묶음에서 만들어, 보낸 직후 꺼져도 서버가 두 번째를 막음. 여러 조각은 올리기 전에 번호를 적어 두고, 다시 할 때 서버의 보낸 목록에서 확인함 */
const shD = (id, k) => (((box.shd || {})[id] || {}).d || {})[k] || {}, shNo = k => !shTo(k) || (!isG(k) && !isN(k) && blkd(k));
async function shMark(id, k, i, v) { const A = box.shd = box.shd || {}, n = Date.now(); for (const x in A) if (n - A[x].t > 3 * DAY) delete A[x]; const z = A[id] = A[id] || { t: n, d: {} }; (z.d[k] = z.d[k] || {})[i] = v || 1; await saveBox(); }
const shOk1 = (x, k) => { const d = shD(x.id, k); return d['*'] === 1 || (x.F.every((f, i) => d[i] === 1) && (!x.t || d.t === 1)); };
async function shSend(x) {
  x.at = 'put'; const k0 = K, ep = epoch, live = () => shX === x && ep === epoch && K === k0 && !x.stop; x.no = []; x.st = {}; x.z = K; x.ep = ep; const offP = new Promise(f => { x.off = f; }), by = p => Promise.race([p, offP]); x.s = '보낼 준비를 하는 중'; x.p = 0; go({ pg: 'shs', tab: 'ch', bk: { tab: 'ch' } });
  if (st.cached) await by(ready()); if (live()) await by(sync().catch(e => { if (isNet(e)) throw e; })); if (!live()) { shFin(x, shAn(x)); return; }
  const T = x.to.filter(k => !shNo(k)), L = [], lost = x.to.filter(shNo); for (const k of lost) { x.st[k] = 'no'; x.no.push(`${alive(k) ? roomName(k, 1) : (box.past[k] || {}).n || ((box.pins[k] || {}).name) || '없어진 대화방'} · 지금은 보낼 수 없는 곳이에요`); }
  if (!T.length) { x.to = null; x.at = 'wait'; toast('고른 곳에는 지금 보낼 수 없어요 · 다시 골라 주세요'); return; }
  let net = '', left = 0; const say = (s, p) => { x.s = s; x.p = p || 0; shsUp(x); };
  const tx0 = x.t.length > TEXT_MAX ? x.t.slice(0, TEXT_MAX).replace(/[\ud800-\udbff]$/, '') : x.t; if (tx0 !== x.t) x.no.push(`글 · 길어서 앞의 ${TEXT_MAX.toLocaleString()}자까지만 보내요`);
  for (let i = 0; i < x.F.length; i++) {
    const f = x.F[i]; if (T.every(k => { const d = shD(x.id, k); return d[i] === 1 || d['*'] === 1; })) continue; say(x.F.length > 1 ? `자료를 준비하는 중 · ${i + 1} / ${x.F.length}` : '자료를 준비하는 중');
    try { const y = await prep(f); if (shX === x) shsUp(x); if (!live()) break; if (!y) { left++; continue; } if (!y.blob.size) throw new Error('빈 파일이에요'); if (y.blob.size > maxOf(y)) throw new Error(`한 파일은 ${maxOf(y) / 1048576}MB까지 보낼 수 있어요`); L[i] = y; } catch (e) { if (shX === x) shsUp(x); if (!live()) break; if (!shNv(e)) left++; x.no.push(`${f.name} · ${errT(e)}`); }
  }
  if (tx0) L[x.F.length] = { kind: 'text', text: tx0, t1: 1 };
  while (live() && (sending || pumpP)) await wait(200); if (!live()) { shFin(x, shAn(x)); return; }
  const s = sending = { i: 0, n: 1, p: 0, sh: 1 }, dn = k => { const d = shD(x.id, k); return d['*'] === 1 || d.t === 1 || x.F.some((f, i) => d[i] === 1); }; awake(1); let all = 0, n = 0; for (const k of T) for (let i = 0; i < L.length; i++) if (L[i]) all++;
  try {
    for (const k of T) {
      if (!live() || net) { left++; continue; } const nm = roomName(k, 1); x.st[k] = 'on';
      for (let i = 0; i < L.length; i++) {
        if (!L[i]) continue; n++; const c = L[i].t1 ? 't' : i, d = shD(x.id, k); if (d[c] === 1 || d['*'] === 1) continue; if (!live()) { left++; break; } say(`${nm}에 보내는 중${all > 1 ? ` · ${n} / ${all}` : ''}`);
        try {
          const one = !L[i].blob || Math.ceil(L[i].blob.size / st.part) < 2 || isN(k); let m = '';
          if (one) m = 'm' + hex(await sha(te.encode(`share|${K.acc}|${x.id}|${k}|${c}`))).slice(0, 32); else { const was = qid(d[c]); if (was && (items.has(was) || st.sent.some(y => y.id === was))) { await shMark(x.id, k, c); continue; } m = 'm' + hex(rnd(16)); await shMark(x.id, k, c, m); }
          if (!(one && items.has(m))) { const { t1, ...y } = L[i]; await sendOne({ ...y, mid: m, off: () => !!x.stop }, k, L[i].t1 ? 0 : 1, p => { if (live()) say(x.s, p); }); } if (K !== k0) { if (shX === x) shEnd(shAn(x)); return; } await shMark(x.id, k, c);
        } catch (e) { if (K !== k0) { if (shX === x) shEnd(shAn(x)); return; } if (x.stop) { left++; break; } x.st[k] = 'no'; if (isNet(e)) { left++; net = errT(e); break; } x.no.push(`${nm} · ${errT(e)}`); if (shNv(e)) continue; if (!shNr(e)) left++; break; }
      }
      if (x.st[k] === 'on' && !x.stop) x.st[k] = dn(k) ? 'ok' : 'no';
    }
  } finally { awake(0); if (ep === epoch && sending === s) { sending = null; if (outQ.length) pumpT(); } }
  if (K !== k0 || ep !== epoch || shX !== x) { if (shX === x) shEnd(shAn(x)); return; } refresh(); if (x.stop) { toast(x.stop === 'x' ? '그만뒀어요 · 이미 보낸 것은 그대로 있어요' : '멈췄어요 · 대화방을 다시 열면 이어서 보내요'); shFin(x, shAn(x)); return; }
  const D = T.filter(k => x.st[k] === 'ok'), ans = left ? 'part' : L.some(Boolean) || D.length ? 'sent' : ''; shEnd(ans); if (view.pg === 'shs') { if (T.length === 1 && D.length) go({ pg: 'room', k: T[0], tab: 'ch', text: '' }); else go({ tab: 'ch' }); }
  if (net) toast(net + ' · 대화방을 다시 열면 이어서 보내요'); else if (x.no.length) ask({ title: D.length ? '보내지 못한 것이 있어요' : '보내지 못했어요', text: x.no.slice(0, 12).join('\n'), ok: '확인', no: false }); else if (left) toast('다 보내지 못했어요 · 대화방을 다시 열면 이어서 보내요'); else if (D.length) toast(D.length > 1 ? `${D.length}곳에 보냈어요` : '보냈어요');
}
function shsUp(x) {
  if (view.pg !== 'shs') { if (!x.stop && x.at === 'put') shOff(x, 'p'); return; } const e = q('#shs'); if (!e) return; const p = cut ? cut.p : x.p, s = cut ? `동영상 줄이는 중 · ${Math.floor(cut.p * 100)}%` : x.s + (x.p ? ` · ${Math.floor(x.p * 100)}%` : ''); if (e.textContent !== s) e.textContent = s; q('#shb').style.width = Math.floor(p * 100) + '%';
  for (const b of root.querySelectorAll('[data-sk]')) { const v = { ok: '보냈어요', no: '못 보냈어요', on: '보내는 중' }[(x.st || {})[b.dataset.sk]] || ''; if (b.textContent !== v) b.textContent = v; }
}
/* 아이폰 앱의 공유 창에 이름 목록을 넘김 (그 휴대폰 안에서만). 보안 대화방과 보안 나와의 대화는 넘기지 않음. 바뀔 때만 통째로.
   대화방 잠금을 켰거나 알림에서 이름을 숨긴 분은 처음에 꺼져 있고, 설정에서 켤 수 있음 */
const SHSEC = 0;   /* 1 이면 보안 대화방도 { lock: true } 로 넘김 (오너가 정하면). 보안 나와의 대화는 어느 때도 안 넘김 */
/* 앱이 to 를 읽을 준비가 된 판에서만 (Vault.init 의 shTo: 1). 없으면 목록도 스위치도 없음 */
const shPl = () => { try { if (!H || H.shTo !== 1) return null; const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MnmShare; return p && typeof p.targets === 'function' ? p : null; } catch (e) { return null; } };
const shOn = () => box.shO == null ? !(K.rl || (box.pu && box.pu.nn)) : !!box.shO, shU = new Map(); let shT = 0, shK = '', shV = 0, shQ = Promise.resolve();   /* shV: 늦게 끝난 옛 일을 버림 */
const shPut1 = (L, o, v) => { const q = shQ.then(async () => { if (v !== shV) return 1; const p = shPl(); if (p) await p.targets({ items: L, o }); return 1; }).catch(() => { shK = ''; return 0; }); shQ = q; return q; };
const shClr = () => { clearTimeout(shT); shT = 0; shK = ''; shV++; if (shPl()) shPut1([], '', shV); }, shNow = () => { clearTimeout(shT); shT = 0; return shTg().catch(() => 0); };
const shSoon = () => { if (fol || vrK || shT || !shPl()) return; shT = setTimeout(() => { shT = 0; shTg().catch(() => { }); }, 1200); };
async function shPic(k) {
  let u = ''; if (isN(k)) return ''; const w = isG(k) ? box.rooms[k] || {} : {}, g = isG(k) && groupOf(k), o = !isG(k) ? k : g && g.mem.length === 2 && !w.im && !(w.pp >= 0) ? (g.mem.find(m => m.c !== st.code) || {}).c : '';
  if (w.im && PHOTO.test(w.im)) u = w.im; else if (w.pp >= 0 && PICS[w.pp]) u = picSrc(w.pp); else if (o) { const f = faceOf(o); u = f === 'photo' ? (faces.get(o) || {}).d || '' : `img/ui/role/${FACE.test(f) ? f : FACE0}.webp`; }
  if (!u || u.startsWith('data:image/svg')) return ''; if (u.startsWith('data:')) return u.length <= 80000 ? u : ''; if (shU.has(u)) return shU.get(u);
  let v = ''; try { const r = await fetch(new URL(H.base + u, location.href)); if (r.ok) { const b = new Uint8Array(await r.arrayBuffer()), y = b[0] === 82 && b[1] === 73 && b[8] === 87 && b[9] === 69 ? 'webp' : b[0] === 137 && b[1] === 80 ? 'png' : b[0] === 255 && b[1] === 216 ? 'jpeg' : '';   /* 종류는 내용으로 봄: 앱 안에서는 파일 종류를 안 알려 주는 일이 있음 */ if (y && b.length < 58000) v = `data:image/${y};base64,` + b64(b); } } catch (e) { return ''; } shU.set(u, v); return v;
}
async function shTg() {
  const z = K; if (!z || !st || !box || fol || vrK || !shPl()) return 1; const out = [], on = shOn() && !st.other && !st.closed; if (on && st.cached) return 1; const v = ++shV;   /* 빼는 것은 인터넷이 없어도 바로 */
  if (on) {
    const A = rooms().filter(y => shTo(y.k) && !shNo(y.k) && (SHSEC || !srOf(y.k)) && !isMs(y.k) && !(isG(y.k) && groupOf(y.k).mem.every(m => m.c === st.code || blkd(m.c)))).map(y => [y.k, y.at]); for (const f of st.friends) if (f.st === 'on' && !A.some(y => y[0] === f.c) && !duoOf(f.c).length && !shNo(f.c)) A.push([f.c, 0]);
    A.sort((a, b) => pfd(b[0]) - pfd(a[0]) || b[1] - a[1]); let sz = 0; for (const [k, at] of A.slice(0, 300)) { let p = await shPic(k); if (K !== z || v !== shV) return 1; if (sz + p.length > 6e6) p = ''; sz += p.length; const g = isG(k) && groupOf(k); out.push({ k, n: tx1(rmN(k), 60), kind: isN(k) ? 'me' : g ? 'room' : 'friend', fav: pfd(k) ? 1 : 0, at: Math.round(at) || 0, mem: g ? g.mem.length : isN(k) ? 1 : 2, p, lock: !!srOf(k) }); }
  }
  const s = JSON.stringify(out); if (K !== z || v !== shV) return 1; if (s === shK) return 1; shK = s; return shPut1(out, out.length ? z.acc : '', v);
}
const PG = {
  shs() { const x = shX; if (!x || !x.to) { go({ tab: 'ch' }); return; } head('보내는 중', 1); body(`<div class="n"><b>다른 앱에서 받은 것</b><p>${esc(shNm(x))}</p></div><div class="c"><b id="shs" role="status">${esc(x.s || '보낼 준비를 하는 중')}</b><div class="bar"><i id="shb"></i></div><small>끝날 때까지 이 화면을 켜 두세요 · 나가면 멈췄다가 대화방을 다시 열 때 이어서 보내요</small></div><div class="ls sh1">${x.to.map(k => `<div class="rr"><span class="rw">${alive(k) ? roomPic(k) : ''}<span class="g"><b>${esc(alive(k) ? rmN(k) : '없어진 대화방')}</b></span><small data-sk="${esc(k)}"></small></span></div>`).join('')}</div><button data-act="shsNo">그만두기</button>`); shsUp(x); },
  shr() {
    const x = shX; if (!x) { go({ tab: 'ch' }); return; } const L = rooms().map(y => y.k).filter(shTo); for (const f of st.friends) if (f.st === 'on' && !L.includes(f.c) && !duoOf(f.c).length && shTo(f.c)) L.push(f.c);
    head('어디로 보낼까요?', 1); body(`<div class="n"><b>다른 앱에서 받은 것</b><p>${esc(shNm(x))}</p></div><div class="ls">${row('shNew', '', 'plus', '새로 만들기', '나와의 대화 · 새 대화방')}</div>${L.length ? srch('방 이름 · 친구 이름으로 찾기', view.q) + `<div class="ls shl">${L.map(k => `<div class="rr" data-n="${esc(rmIx(k, rmN(k)))}"><button class="rw" data-act="shGo" data-v="${esc(k)}">${roomPic(k)}<span class="g"><b>${esc(rmN(k))}${rmk(k)}</b>${x.id && shOk1(x, k) ? '<small>이미 보냈어요</small>' : isN(k) ? '<small>나만 봐요</small>' : isG(k) && groupOf(k).mem.length > 2 ? `<small>${groupOf(k).mem.length}명</small>` : ''}</span></button></div>`).join('')}</div>` + NONE : ''}<small class="hint">고르고 확인하기 전에는 아무것도 보내지 않아요.</small>`); if (view.q) flt();
  },
  /* 1.19 이 사람 글은 꼭 알림 */
  nf() { const k = view.k, g = groupOf(k), p = nlOf(k).p || []; if (!g) { go({ tab: 'ch' }); return; } head('이 사람 글은 꼭 알림', 1, '', esc(roomName(k, 1))); body(`<div class="ls">${g.mem.filter(m => m.pk && !blkd(m.c)).map(m => `<label class="tg">${av(m.name, m.c)}<span class="g"><b>${esc(m.name)}</b></span><input type="checkbox" role="switch" class="sw" data-fv="${esc(m.c)}" aria-label="${esc(m.name)}님 글은 꼭 알림"${p.includes(m.c) ? ' checked' : ''}></label>`).join('')}</div><small class="hint">고른 사람의 글은 이 방이 조용해도 알려 드려요. 열 명까지 고를 수 있고, 골랐다는 사실은 그 사람에게 알리지 않아요.</small>`); },
  /* 1.19 나를 찾은 글: 이 기기에 있는 글에서만 찾음 */
  mf() {
    const A = mfL(), U = A.filter(x => x.un), t = view.un1 ? U : A; head('나를 찾은 글', 1); const ago = d => { const m = Math.max(1, Math.floor((now1() - d) / 60000)); return m < 60 ? m + '분' : m < 1440 ? Math.floor(m / 60) + '시간' : Math.floor(m / 1440) + '일'; };
    body(`<div class="tb3" role="group" aria-label="나누어 보기">${[[0, '모두', A.length], [1, '아직 답하지 않음', U.length]].map(([v, n, c]) => `<button data-act="mfT" data-v="${v}" aria-pressed="${!!view.un1 === !!v}">${n}${c ? ` <span class="n1">${c}</span>` : ''}</button>`).join('')}</div>${t.length ? `<div class="ls">${t.map(({ o, k, un, r }) => `<div class="rr mfr"><button class="rw" data-act="mfGo" data-v="${esc(o.id)}">${av('', o.f)}<span class="g"><b>${esc(personOf(o.f) ? nameOf(o.f) : o.name)}</b><small>${esc(roomName(k, 1))} · ${r ? '내 글에 답장' : '나를 부름'} · ${when(o.at)}</small><span class="el">${srOf(k) ? '🔒 보안 글' : esc(titleOf(o))}</span>${un ? `<small class="mfu">${ago(o.at)} 전에 물어본 글이에요 · 아직 답하지 않았어요</small>` : ''}</span></button>${un ? `<button class="t" data-act="mfX" data-v="${esc(o.id)}">답 안 해도 돼요</button>` : ''}</div>`).join('')}</div>` : `<div class="em"><p>${view.un1 ? '답을 기다리는 글이 없어요' : '아직 나를 찾은 글이 없어요'}</p></div>`}<small class="hint">지난 30일 동안 나를 부른 글과 내 글에 온 답장이에요. 이 기기에 있는 글에서만 찾고, 답하지 않았다는 표시는 나에게만 보여요.</small>`);
  },
  /* 보관한 공부방 */
  arc() {
    if (view.qt) {
      const L = rooms().filter(x => qui(x.k)).map(x => Object.assign(x, { n: unseen(x.k), t: roomName(x.k) })); head('조용한 방', 1);
      const Q = qaL().length; body((alSrv() && view.qu ? `<div class="n"><b>나를 부른 글은 알려 드릴게요</b><p>꺼 둔 방 ${view.qu.length}곳에 켰어요. 방마다 다르게 하려면 방을 길게 누르고 [알림 정하기]를 골라 주세요.</p><div class="r"><button class="g" data-act="qaU">되돌리기</button></div></div>` : alSrv() && !box.nq && Q ? `<div class="n"><b>나를 부른 글은 알려 드릴까요?</b><p>지금은 꺼 둔 방 ${Q}곳에서 누가 나를 불러도 알리지 않아요. 켜면 나를 부른 글과 내 글에 온 답장만 알려 드려요.${awS1()}</p><div class="r"><button class="a g" data-act="qaY">알려 주세요</button><button class="g" data-act="qaN">그대로 둘게요</button></div></div>` : '') + (L.length ? `<div class="cs">${L.map(card).join('')}</div>` : '<div class="em"><p>조용한 방이 없어요</p></div>') + `<small class="hint">${alSrv() ? "알림을 줄이거나 끈 방이 저절로 모이는 곳이에요. 전체 숫자에는 나를 부른 글과 꼭 알릴 사람의 글만 세요." : '알림을 끈 방이 저절로 모이는 곳이에요. 새 글이 와도 알리지 않고 전체 숫자에도 세지 않아요.'}${alSrv() || box.atx ? '' : ' 나를 부른 글만 숫자로 알려요.'} 알림을 '모두'로 바꾸면 목록으로 돌아가요.</small>`); return;
    }
    const L = rooms().filter(x => inArc(x.k)).map(x => Object.assign(x, { n: unseen(x.k), t: roomName(x.k) })); head('보관한 대화방', 1, `<button class="i" data-act="arcM" aria-label="보관함 메뉴">${ic('dots')}</button>`);
    body(L.length ? `<div class="cs">${L.map(card).join('')}</div><small class="hint">${box.arcK ? '새 글이 와도 보관함에 그대로 있어요.' : '새 글이 오면 목록으로 돌아가요. 알림을 끈 방은 그대로 있어요.'}</small>` : '<div class="em"><p>보관한 대화방이 없어요</p></div>');
  },
  /* 방 만들기: 친구가 없어도 만들고, 만든 자리에서 카톡으로 초대 */
  new() {
    const F = st.friends.filter(f => f.st === 'on'); if (view.s1) { head('친구 고르기', 1); body(MYB('myNew') + pkUI(F, 'pkNext', '다음')); pkSet(); if (view.q) flt(); return; } head(view.sb ? '보안 대화방 만들기' : '방 만들기', 1);
    const sn = view.sb ? view.sb.no : []; body(`${!view.sb && !F.length ? MYB('myNew') : ''}${view.sb ? `<div class="n"><b>쓰던 방은 그대로 있어요</b><p>새 방에서 새로 시작하고, 지난 대화는 옮겨지지 않아요.${sn.length ? `<br>${esc(nmL(sn))}님은 나와 친구가 아니거나 지금 쓸 수 없어서 함께 초대하지 못해요. 방을 만든 뒤 초대 링크를 보내 주세요.` : ''}</p></div>` : ''}${F.length ? `<div class="c pkm"><div class="r mid"><span class="g"><b>${view.sel.length ? `함께할 친구 ${view.sel.length}명` : '고른 친구가 없어요'}</b><br><small class="el">${view.sel.length ? esc(nmL(view.sel.map(nameOf))) : '만든 뒤 카카오톡으로 초대해요'}</small></span><button type="button" data-act="pkBack">${view.sel.length ? '바꾸기' : '고르기'}</button></div></div>` : ''}<form class="c" data-f="room"><b>방 사진</b>${picks(view.pic)}${view.rnm || view.rn || view.rd ? nameIn() : `<div class="r mid"><span class="g"><b>방 이름</b><br><small>${view.sel.length ? `비워 두면 '${esc(nmL(view.sel.map(nameOf), 12))}'처럼 사람 이름으로 보여요` : '함께하는 친구 이름으로 저절로 정해져요'}</small></span><button type="button" data-act="rnOn">직접 정하기</button></div>`}<label class="tg"><span class="g"><b>하루 뒤 지우기</b><small>글과 자료가 하루 뒤 모두에게서 지워져요</small></span><input type="checkbox" role="switch" class="sw" id="ttl0" aria-label="하루 뒤 지우기"${box.ttl ? ' checked' : ''}></label>${verOk(1, 5, 3) ? `<label class="tg"><span class="g"><b>🔒 보안 대화방</b><small>인터넷에 연결되어 있을 때만 지난 대화가 보여요. 만든 뒤에는 바꿀 수 없어요. ${NOAI}.</small></span><input type="checkbox" role="switch" class="sw" id="sr0" aria-label="보안 대화방"${view.sr ? ' checked' : ''}></label>` : ''}<div class="e" role="alert" hidden></div><button class="a">${view.sel.length ? '만들기' : KKB + '만들고 카카오톡으로 초대하기'}</button><small>방 이름과 설명은 암호화해서 이 방 사람에게만 보여요.</small></form>`);
  },
  /* 고침 34 나와의 대화 만들기: 일반 · 보안은 꼭 직접 고름 */
  myn() {
    head('나와의 대화 만들기', 1); const o = (v, i, n, s) => `<button type="button" class="rw" data-act="myS" data-v="${v}" aria-pressed="${view.sv === v}">${ic(i)}<span class="g"><b>${n}</b><small>${s}</small></span><span class="ck" aria-hidden="true">${ic('check')}</span></button>`;
    body(`<form class="c" data-f="myn"><b>이름</b><input type="text" id="mn" aria-label="나와의 대화 이름" placeholder="나와의 대화" maxlength="30" autocomplete="off" value="${esc(view.mn || '')}"><b>어떻게 둘까요?</b><div class="ls pkl" role="group" aria-label="일반 또는 보안">${o('0', 'pen', '일반', '목록에서 누르면 바로 열려요')}${o('1', 'lockS', '보안', '자료함 비밀번호나 바이오인증으로 열어야 보여요. 목록에는 이름과 자물쇠만 보여요')}</div><small>만든 뒤에는 일반과 보안을 바꿀 수 없어요. 글과 자료는 다른 나와의 대화로 옮길 수 있어요.</small><div class="n"><b>지금은 이 기기에서만 보여요</b><p>${MYN}</p></div><div class="e" role="alert"></div><button class="a" id="mng"${view.sv ? '' : ' disabled'}>만들기</button></form>`);
  },
  edit() { if (!groupOf(view.k)) { go({ tab: 'ch' }); return; } head('대화방 이름 · 사진', 1); body(`<form class="c" data-f="redit"><b>방 사진</b>${picks(view.pic)}${nameIn()}<div class="e" role="alert" hidden></div><button class="a">저장</button><small>${view.rn0 ? (box.rooms[view.k] || {}).nick ? '지금 이름은 내 화면에만 보여요. ' : '지금은 함께하는 사람 이름으로 보여요. ' : ''}이름을 바꾸면 이 방 사람 모두에게 똑같이 보이고, 방 안에 바꿨다는 안내가 남아요. 이름을 비우면 함께하는 사람 이름으로 보여요.</small></form>`); },
  inv() {
    const g = groupOf(view.k); if (!g) { go({ tab: 'ch' }); return; } head('방 만들기', 1);
    body(`<div class="n"><b>초대장을 보냈다면 방을 정해 주세요</b><p>건너뛰어도 친구가 들어오면 바로 이야기할 수 있어요.</p></div><form class="c" data-f="inv"><b>방 사진</b>${picks(view.pic)}${nameIn()}<label class="tg"><span class="g"><b>하루 뒤 지우기</b><small>글과 자료가 하루 뒤 모두에게서 지워져요</small></span><input type="checkbox" role="switch" class="sw" id="ttl0" aria-label="하루 뒤 지우기"${box.ttl || g.x ? ' checked' : ''}></label>${verOk(1, 5, 3) ? `<label class="tg"><span class="g"><b>🔒 보안 대화방</b><small>인터넷에 연결되어 있을 때만 지난 대화가 보여요. ${NOAI}. 고르면 방을 새로 만들어서 초대장을 다시 보내야 하고, 먼저 보낸 초대장은 쓸 수 없어요.</small></span><input type="checkbox" role="switch" class="sw" id="sr0" aria-label="보안 대화방"${view.sr ? ' checked' : ''}></label>` : ''}<div class="e" role="alert" hidden></div><button class="a">만들기</button><button type="button" class="t" data-act="invSk">건너뛰기</button></form>`);
  },
  /* 코드로 친구 연결 (내정보 안) */
  code() {
    head('코드로 친구 연결', 1);
    body(`<div class="c"><b>내 코드</b><div class="r"><span class="code g">${code2(st.code)}</span><button data-act="copy">코드 복사</button></div><button data-act="qr">QR 보여 주기</button><small>친구가 QR을 찍거나 이 코드를 넣어 요청하고, 내가 허락하면 연결돼요.</small></div>
    <form class="c" data-f="add"><b>친구 코드나 초대 링크 넣기</b><input type="text" id="fc" aria-label="친구 코드나 초대 링크" placeholder="ABCDE-12345 또는 받은 링크" maxlength="600" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(view.vf || '')}"><button class="a">${faOn() ? '친구 추가' : '친구 요청 보내기'}</button></form>${waitF()}`);
  },
  room() { if (!view.dfi) { view.dfi = 1; if (!view.text) { view.text = (vrK && vtTake()) || dftOf(view.k); if (view.text) Object.assign(view, dfC.get(view.k)); } } q('header').dataset.h = ''; roomHead(); body('<div id="dq" style="position:sticky;top:0;z-index:2"></div><div class="log" id="log" role="log"></div>'); barMode = ''; paintLog(true); paintBar(); },
  /* 1.18.9 고른 친구를 어느 대화방에 초대할지 */
  toR() {
    const S = view.sel.filter(c => friendOf(c)); if (!S.length) { go(view.bk || { tab: 'fr' }); return; } head('대화방에 초대', 1);
    const mx = Math.floor(+st.roomMax) || 20, R = rooms().filter(x => isG(x.k) && groupOf(x.k) && !isInv(x.k)).map(x => { const g = groupOf(x.k), n = S.filter(c => !g.mem.some(m => m.c === c)).length; return { k: x.k, g, n, no: !n ? '이미 함께 있어요' : g.mem.length + n > mx ? `자리가 모자라요 (한 방은 나까지 ${mx}명)` : '' }; }), L = [...R.filter(x => !x.no), ...R.filter(x => x.no)];
    body(`<div class="c toW"><div class="toA">${S.slice(0, 5).map(c => av('', c)).join('')}</div><span class="g"><b>${esc(nmL(S.map(nameOf), 4))}</b><small>${S.length > 1 ? S.length + '명을 ' : ''}어느 대화방에 초대할까요?</small></span></div>
    <div class="ls">${row('toNew', '', 'plus', '새 대화방 만들기', '고른 친구와 새로 시작해요')}</div>
    ${L.length ? `<div class="tt">내 대화방</div><div class="ls toL">${L.map(x => `<button class="rw" data-act="toGo" data-v="${esc(x.k)}"${x.no ? ' disabled' : ''}>${roomPic(x.k)}<span class="g"><b>${esc(roomName(x.k))}</b><small>${rmk(x.k)}${x.no || `${x.g.mem.length}명${x.n < S.length ? ` · ${S.length - x.n}명은 이미 함께 있어요` : ''}`}</small></span>${x.no ? '' : ic('next')}</button>`).join('')}</div>` : ''}`);
  },
  /* 친구 고르기: 새 방 만들기 · 방에 초대하기 */
  pick() {
    const k = view.k, have = !k ? [] : isG(k) ? (groupOf(k) || { mem: [] }).mem.map(m => m.c) : [k], F = st.friends.filter(f => f.st === 'on' && !have.includes(f.c)), n = view.sel.length;
    head(k ? '친구 초대' : '친구 고르기', 1);
    if (F.length) { body(`${k && !isG(k) ? `<p class="m">${esc(nameOf(k))}님과 고른 친구가 함께하는 새 단체 대화방을 만들어요. 지금 방은 그대로 있어요.</p>` : ''}${pkUI(F, k ? 'pickGo' : 'toNext', !k ? '다음' : isG(k) ? '초대하기' : '대화방 만들기')}`); pkSet(); if (view.q) flt(); return; }
    body(`<div class="c"><p>${k ? '더 초대할 친구가 없어요.' : '연결된 친구가 없어요.'}</p>${k && isG(k) && newSrv() && groupOf(k) && groupOf(k).own === st.code ? `<button class="a" data-act="linkGo" data-v="${esc(k)}">${KKB}카카오톡 · 단톡방에서 초대</button>` : ''}</div>`);
  },
  info() {
    if (isN(view.k)) {
      const k = view.k; head('대화방 정보', 1); body(`<div class="c inf"><div class="rpb">${roomPic(k)}</div><b class="nm">${esc(myNm(k))}</b><small>${isMs(k) ? '🔒 보안 · 자료함 비밀번호나 바이오인증으로 열어야 보이고, 자료함이 잠기면 함께 잠겨요' : '나만 보는 방이에요'}</small><button data-act="nick" data-v="${esc(k)}">이름 바꾸기</button>
      ${inArc(k) ? '' : `<label class="tg"><span class="g"><b>목록 맨 위에 고정</b></span><input type="checkbox" role="switch" class="sw" data-pf="${esc(k)}" aria-label="목록 맨 위에 고정"${pfd(k) ? ' checked' : ''}></label>`}</div>
      <div class="tb3 al3">${(z => [['img', 'pic', '사진 · 영상'], ['file', 'doc', '파일'], ['link', 'fwd', '링크']].map(([v, i, n]) => `<button data-act="all" data-v="${esc(k)}|${esc(v)}">${ic(i)}<span>${n}</span><small>${z[v].length}</small></button>`).join(''))(ALL(k))}</div>
      <div class="n"><b>지금은 이 기기에서만 보여요</b><p>${MYN}</p></div><button class="ob gy" data-act="clear" data-v="${esc(k)}">${ic('trash')}대화 지우기</button><small class="hint">방은 두고 글과 자료만 지워요.</small><button class="ob" data-act="rdel" data-v="${esc(k)}">${ic('bin')}방 지우기</button><small class="hint">글과 자료도 모두 지워져요. 자료함에 담아 둔 것은 그대로 있어요.</small>`); return;
    }
    const k = view.k, g = isG(k) ? groupOf(k) : null, f = g ? null : friendOf(k); if (!g && !f) { go({ pg: 'room', k, tab: 'ch', text: '' }); return; } const own = g && g.own === st.code, dis = st.other ? ' disabled' : '';
    head('대화방 정보', 1);
    body(`<div class="c inf"><div class="rpb">${roomPic(k)}</div><b class="nm">${esc(roomName(k))}${g ? ` <small>${g.mem.length}명</small>` : ''}</b>
    ${g && (box.rooms[k] || {}).d ? `<small>${esc(box.rooms[k].d)}</small>` : ''}${srOf(k) ? '<small>🔒 보안 대화방 · 인터넷에 연결되어 있을 때만 지난 대화가 보여요</small><small>' + NOAI + '</small>' : ''}${g ? `<button data-act="nick" data-v="${esc(k)}">대화방 이름 · 사진 바꾸기</button>` : `<button data-act="friend" data-v="${esc(k)}">친구 정보 · 안전 번호</button>`}${g ? `<button data-act="invite"${dis}>말앤말 친구 초대</button>` : `<button data-act="invite"${dis}>친구를 더 불러 함께 대화하기</button><button data-act="frInv" data-v="${esc(k)}"${dis}>다른 대화방에 초대</button>`}${sbOn(k) ? `<button data-act="secNew" data-v="${esc(k)}"${dis}>🔒 이 ${sbL(k).length > 1 ? '사람들과' : '친구와'} 보안 대화방 새로 만들기</button>` : ''}${own && newSrv() ? `<button data-act="linkGo" data-v="${esc(k)}"${dis}>${KKB}카카오톡 · 단톡방에서 초대</button>${g.lk ? `<button data-act="unlink" data-v="${esc(k)}"${dis}>초대 링크 끊기</button>` : ''}` : ''}
    ${inArc(k) ? '' : `<label class="tg"><span class="g"><b>목록 맨 위에 고정</b></span><input type="checkbox" role="switch" class="sw" data-pf="${esc(k)}" aria-label="목록 맨 위에 고정"${pfd(k) ? ' checked' : ''}></label>`}${alSrv() ? lvBox(k) : `<label class="tg"><span class="g"><b>새 글 알림</b></span><input type="checkbox" role="switch" class="sw" data-mu="${esc(k)}" aria-label="새 글 알림"${muted(k) ? '' : ' checked'}></label>`}${sigOn(k) && callHw() ? `<div class="tgi"><label class="tg"><span class="g"><b>앱을 보고 있을 때만 전화 받기<button type="button" class="i" data-act="ncI" aria-label="앱을 보고 있을 때만 전화 받기 설명">${ic('inf')}</button></b></span><input type="checkbox" role="switch" class="sw" data-nc="${esc(k)}" aria-label="앱을 보고 있을 때만 전화 받기"${box.nc[k] ? ' checked' : ''}></label></div>` : ''}${own ? `<label class="tg"><span class="g"><b>누구나 이름 · 사진 바꾸기</b></span><input type="checkbox" role="switch" class="sw" id="rol" aria-label="누구나 이름 · 사진 바꾸기"${(box.rooms[k] || {}).ol ? '' : ' checked'}${dis}></label>` : ''}<label class="tg${g && !own ? ' no' : ''}"><span class="g"><b>하루 뒤 지우기</b><small>${g ? own ? '방장인 나만 바꿀 수 있어요. ' : '방장만 바꿀 수 있어요. ' : '두 사람 모두 바꿀 수 있어요. '}켜면 전에 나눈 것까지 이 대화방의 글과 자료가 하루 뒤 모두에게서 지워져요. 자료함에 담은 것은 남아요.</small></span><input type="checkbox" role="switch" class="sw" id="ttl" aria-label="하루 뒤 지우기"${ttlOf(k) ? ' checked' : ''}${(g && !own) || st.other ? ' disabled' : ''}></label></div>
    <div class="tb3 al3">${(z => [['img', 'pic', '사진 · 영상'], ['file', 'doc', '파일'], ['link', 'fwd', '링크']].map(([v, i, n]) => `<button data-act="all" data-v="${esc(k)}|${esc(v)}">${ic(i)}<span>${n}</span><small>${z[v].length}</small></button>`).join(''))(ALL(k))}</div>
    ${g ? `<div class="tt">함께하는 사람</div><div class="ls">${g.mem.map(m => { const t = memT(g, m); return m.pk ? `<div class="rr"><button class="rw" data-act="friend" data-v="${esc(m.c)}" aria-label="${esc(m.name)} 정보">${t}</button>${own ? `<button class="t" style="margin-right:8px" data-act="kick" data-v="${esc(m.c)}" aria-label="${esc(m.name)} 내보내기"${dis}>내보내기</button>` : ''}</div>` : `<div class="rw">${t}</div>`; }).join('')}</div>` : ''}
    <button class="ob gy" data-act="clear" data-v="${esc(k)}">${ic('trash')}대화 지우기</button><small class="hint">내 휴대폰에서만 지워져요. 상대에게는 그대로 있어요.</small>
    <button class="ob" data-act="${g ? 'leave' : 'bye'}" data-v="${esc(k)}"${dis}>${ic('out')}대화방 나가기</button><small class="hint">${g ? own ? '나만 나가거나, 모두에게서 방을 지울 수 있어요.' : '다시 들어오려면 초대를 받아야 해요.' : '친구는 그대로 남아요. 다시 대화하려면 친구 화면에서 새로 열면 돼요.'}</small>`);
  },
  mem() {
    const k = view.k, g = groupOf(k); if (!g) { go({ pg: 'room', k, tab: 'ch', text: '' }); return; } if (memV === view && q('#mls')) { if (dnAt && Date.now() - dnAt < 3000) { dnW = 1; return; } memW = frW(); memD(); return; } memW = frW(); memV = view; memS = ''; const own = g.own === st.code, dis = st.other ? ' disabled' : '';
    head('함께하는 사람', 1, '', g.mem.length + '명'); body(`<div class="c"><button class="a" data-act="invite"${dis}>말앤말 친구 초대</button>${own && newSrv() ? `<button data-act="linkGo" data-v="${esc(k)}"${dis}>${KKB}카카오톡 · 단톡방에서 초대</button>` : ''}<small class="hint" id="mst"></small></div>${g.mem.length > 10 ? `<div class="sc">${ic('find')}<input type="text" id="mmq" aria-label="이름으로 찾기" placeholder="이름으로 찾기 (ㄱㅁㅇ도 돼요)" maxlength="30" value="${esc(view.mq || '')}" autocomplete="off"></div>` : ''}<div class="ls" id="mls"></div>`); memD();
  },
  all() {
    const k = view.k, A = ALL(k), t = view.at || 'img', L = A[t], who = o => o.mine ? '나' : personOf(o.f) ? nameOf(o.f) : o.name; head('모아 보기', 1, '', esc(roomName(k)));
    body(`<div class="tb3" role="group" aria-label="모아 보기 나누기">${[['img', '사진 · 영상'], ['file', '파일'], ['link', '링크']].map(([v, n]) => `<button data-act="allT" data-v="${esc(v)}" aria-pressed="${t === v}">${n}${A[v].length ? ` <span class="n1">${A[v].length}</span>` : ''}</button>`).join('')}</div>${!L.length ? `<div class="em"><p>${secLk(k) ? '인터넷에 연결되면 보여요' : { img: '주고받은 사진과 동영상이 없어요', file: '주고받은 파일이 없어요', link: '주고받은 링크가 없어요' }[t]}</p></div>`
      : t === 'img' ? `<div class="gal">${L.map(o => `<button data-act="item" data-v="${esc(o.id)}" aria-label="${esc(KIND[o.kind] + ' ' + who(o) + ' ' + when(o.at))}"><canvas data-tn="${esc(o.id)}" width="120" height="120"></canvas>${o.kind === 'video' ? '<i class="pl" aria-hidden="true"></i>' : ''}${sec(o) ? '<i class="lk2" aria-hidden="true">🔒</i>' : ''}</button>`).join('')}</div>`
        : t === 'file' ? `<div class="ls">${L.map(o => `<button class="rw" data-act="item" data-v="${esc(o.id)}">${kt(o)}<span class="g"><b class="el">${lk(o)}${esc(o.fn || KIND[o.kind])}</b><small>${esc(who(o))} · ${when(o.at)} · ${mb(o.size)}</small></span></button>`).join('')}</div>`
          : `<div class="ls">${L.map(x => urlA(x.u, 'rw', `${ic('fwd')}<span class="g"><b class="lu">${esc(x.u)}</b><small>${esc(who(x.o))} · ${when(x.o.at)}</small></span>`)).join('')}</div>`}<small class="hint">${t === 'link' ? '이 기기에 있는 글 속의 링크만 보여요. 미리 열어 보지 않아요.' : '이 기기에 받아 둔 것만 보여요. 자료함으로 옮긴 것은 자료함에 있어요.'}</small>`); nails();
  },
  item() {
    const o = items.get(view.id); if (!o || (o.h && !o.v)) { go(view.bk || { tab: 'ch' }); return; } head(KIND[o.kind], 1); const chat = view.bk && view.bk.pg === 'room';
    body(`${askBox(o)}<div class="c">${o.kind === 'text' ? '' : `<b>${lk(o)}${esc(o.fn)}</b>`}${sec(o) ? `<small>${SEC}${o.mine ? '' : '<br>대화방이 없어지거나 방에서 나가면 자료함에서도 함께 사라져요'}</small>` : ''}<small>${esc(o.f === 'own' ? o.kind === 'text' ? '내가 담은 글' : '내가 담은 파일' : o.mine ? (isN(o.room) ? '' : '내가 보냄 · ') + roomName(keyOf(o)) : o.name)} · ${when(o.at)}${o.size ? ' · ' + mb(o.size) : ''}</small><div class="v" id="v">${o.kind === 'text' ? `<div class="tx">${esc(o.text)}</div>` : vmAway(o) ? `<p>다른 기기에 있어요</p><button class="a" data-act="vget" data-v="${esc(o.id)}">가져오기</button><small>${(box.vw || {})[o.id] ? '부탁해 두었어요. 자료가 있는 기기에서 말앤말 대화방을 열면 가져와요.' : '자료가 있는 기기에서 말앤말 대화방이 열려 있으면 바로 가져와요.'}</small>` : '<p class="m">여는 중…</p>'}</div></div>
    ${o.v && !VK ? '<div class="c"><p>자료함에 다운받은 자료예요</p></div>' : o.v ? `<div class="c"><div class="r"><span class="g">폴더: ${esc((box.folders.find(f => f.id === o.folder) || { name: bundle(keyOf(o)).n }).name)}</span><button data-act="move" data-v="${esc(o.id)}">옮기기</button></div></div>` : `<button class="a" data-act="keep" data-v="${esc(o.id)}">${getT(o)}</button>`}
    ${o.dl && o.v ? '<div class="c"><button data-act="save">휴대폰에 저장</button><small>저장하면 지워도 휴대폰에 흔적이 남을 수 있어요.</small></div>' : ''}
    <div class="r"><button class="g" data-act="${chat || isN(o.room) ? 'delCh' : 'delVt'}" data-v="${esc(o.id)}">${isN(o.room) ? '지우기' : chat ? '내 대화방에서 지우기' : '자료함에서 지우기'}</button>${o.mine ? '' : `<button class="g" data-act="report" data-v="${esc(o.id)}"${st.other ? ' disabled' : ''}>신고</button>`}</div>`);
    if (o.kind !== 'text' && !vmAway(o)) show(o); read(o);
  },
  friend() {
    view.rl = relOf(view.c); view.rd = !!(st.other || st.cached);
    const f = personOf(view.c), fr = friendOf(view.c); if (!f) { go({ tab: 'fr' }); return; } head(f.name, 1); const p = box.pins[f.c] || {}; if (fr && callAble() && callSee(f.c)) callPrep(0, f.c);
    body(`${p.kx ? `<div class="n"><b>${KXH}</b><p>${esc(f.name)}님이 앱을 다시 깔았을 수 있어요. 새 초대 링크를 받거나, 아래 안전 번호를 맞춰 보고 [숫자가 같아요]를 누르면 다시 보낼 수 있어요.</p></div>` : ''}${p.uv ? `<div class="n"><b>안전 번호가 바뀌었어요 · 확인 안 됨</b><p>${esc(f.name)}님이 앱을 다시 설치했거나 휴대폰을 바꿨어요. 원하면 아래 번호를 다시 맞춰 보세요.</p></div>` : ''}
    <div class="hero">${av(f.name, f.c)}<h2>${esc(f.name)}</h2>${f.p && f.p.b ? `<p>${esc(f.p.b)}</p>` : ''}${fr ? seenLine(f.c) : ''}<small>${fr ? '연결된 친구' : '같은 대화방에 있는 사람'}${dgOf(f.c) ? ` · ${dgOf(f.c)}촌` : ''}</small></div>
    ${fr ? `<button class="a" data-act="talk" data-v="${esc(f.c)}">둘만의 대화방 열기</button>${callAble() && callSee(f.c) ? `<button class="icb" data-act="call" data-v="${esc(f.c)}">${ic('tel')}<span>전화 걸기</span></button>${verOk(1, 10, 0) && cvN() === 1 ? `<button class="icb" data-act="callS" data-v="${esc(f.c)}" aria-describedby="csh">${ic('lock')}<span>비공개 전화 걸기</span></button><small class="hint csh" id="csh">상대 화면에 내 이름이 뜨지 않아요. 못 받은 전화도 대화방에 표시되지 않아요.<br><b>남지 않는 것:</b> 누구와 언제 몇 분 통화했는지<br><b>남는 것:</b> 그날 전화한 횟수(누구와 했는지는 빼고), 휴대폰에 뜬 이름 없는 전화 알림<br><b>막지 못하는 것:</b> 상대의 녹음, 휴대폰 해킹<br>받지 않은 전화도 한 번으로 세요</small>` : ''}` : ''}<button data-act="frInv" data-v="${esc(f.c)}">대화방에 초대</button>` : relH(f.c, f.name, null, 1)}${!fr && dgOf(f.c) && !st.other ? `<button data-act="dgT" data-v="${esc(f.c)}">${kwOn(f.c) ? '아는 사이 표시 지우기' : '아는 사이예요'}</button>` : ''}${alSrv() && (xaOf(f.c) || st.rooms.some(g => g.mem.some(m => m.c === f.c))) ? `<button data-act="xaT" data-v="${esc(f.c)}">${xaOf(f.c) ? '이 사람이 부르면 다시 알리기' : '이 사람이 나를 불러도 알리지 않기'}</button><small class="hint">알림을 줄인 방에만 해당해요. '모두'로 둔 방의 새 글은 그대로 알려요.</small>` : ''}
    <div class="c"><b>안전 번호</b><div class="sn" id="sn"></div><small>만나거나 전화로 두 사람 화면의 숫자가 같은지 맞춰 보세요. 같으면 중간에서 누가 끼어들지 않은 거예요.</small>${p.ver === f.pk ? '<b style="color:var(--ok)">확인한 번호예요</b>' : `<button data-act="verOk" data-v="${esc(f.c)}">숫자가 같아요</button>`}</div>
    <div class="ls">${fr ? row('cut', f.c, 'cut', '친구 끊기', '둘만의 대화방과 글 · 자료가 지워져요', 'red') : ''}${srv17() && !st.other ? row('repU', f.c, 'inf', '신고', '관리자에게 알려요 · 상대에게는 알리지 않아요', 'red') : ''}${row('block', f.c, 'off', '차단', '상대에게는 알리지 않아요', 'red')}</div>`);
    safety(f.c, f.pk).then(a => { const e = q('#sn'); if (e) e.innerHTML = a.map(x => `<span>${x}</span>`).join(''); });
  },
  set() {
    head('내정보', 0, '', '계정과 보안, 앱 설정을 관리해요'); const mp = myProf(); let em = '', rl = ''; try { em = (H.email && H.email()) || ''; rl = (H.role && H.role()) || ''; } catch (e) { } const R = (v, i, t, y) => `<button class="rw" data-act="pg" data-v="${esc(v)}">${ic(i)}<span class="g"><b>${t}</b></span>${y ? `<span class="vv">${esc(y)}</span>` : ic('next')}</button>`;
    body(`<button class="c me1" data-act="me">${av('', st.code)}<span class="g"><b>${esc((mp && mp.n) || st.name || '이름 없음')}${rl ? `<span class="rl">${esc(rl)}</span>` : ''}</b><small class="el">${esc(em)}</small>${mp && mp.b ? `<small>${esc(mp.b)}</small>` : ''}</span>${ic('next')}</button>
    ${H.find ? `<div class="sc mfs">${ic('find')}<input type="text" id="mfi" inputmode="search" enterkeyhint="search" maxlength="30" aria-label="내정보 · 설정 찾기" placeholder="내정보 · 설정 찾기 (예: 로그아웃)" value="${esc(view.mq || '')}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="i" data-act="mfC" aria-label="찾는 말 지우기" hidden>${ic('x')}</button></div><span class="vh" id="mfs" role="status"></span><div class="ls mel" id="mfr" hidden></div>` : ''}
    <div class="ls mel" id="mfl">${R('pw', 'key', '비밀번호 변경')}${R('sec', 'lock', '자료함 보안 설정')}${R('dev', 'dev', '다른 기기 연동')}${R('code', 'addF', '코드로 친구 연결')}${R('noti', 'bell', '알림 설정')}${R('prv', 'two', PRVT())}${verOk(1, 10, 3) && !st.other ? R('use', 'clock', '사용량 보기') : ''}${R('look', 'lang', '언어 / 표시 설정')}${R('about', 'inf', '앱 정보', 'v' + (H.ver || VER))}</div>`); if (view.mq) mfd();
  },
  pw() { head('비밀번호 변경', 1); body(`${K.vpk ? `<form class="c" data-f="pw"><b>자료함 비밀번호 바꾸기</b>${PWO()}${HNT}<input ${PWI()} id="p0" aria-label="지금 비밀번호" placeholder="지금 비밀번호" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false"><small>${PWH}</small>${PINS('p1', '새 비밀번호')}${PS}${PINS('p2', '새 비밀번호 한 번 더')}${PM}${KV()}<div class="e" role="alert"></div><button>바꾸기</button></form><button class="t" data-act="forgotV">지금 비밀번호를 잊었어요</button>` : '<div class="c"><b>자료함 비밀번호</b><small>자료함을 처음 열 때 만들어요. 대화방은 비밀번호 없이 바로 열려요.</small></div>'}`); },
  /* 비밀번호를 잊었을 때: 힌트 → 복구 번호 → 비우고 새로 */
  fgt() {
    if (view.fg && q('[data-act=wipeV]')) return; view.fg = 1; const w = view; head('비밀번호를 잊었어요', 1);
    body(`<div class="c" id="hc" hidden><b>적어 둔 힌트</b><p id="ht"></p></div>${rcOk() && rcHas() ? '<form class="c" data-f="rcopen"><b>복구 번호로 열기</b><p>종이에 적어 둔 24자를 넣으면 자료를 그대로 두고 새 비밀번호를 정할 수 있어요.</p><input type="text" id="rc" aria-label="복구 번호 24자" placeholder="복구 번호 24자" maxlength="40" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false"><div class="e" role="alert"></div><button class="a">열기</button></form>' : `<div class="c"><b>복구 번호가 없어요</b><small>복구 번호는 자료함이 열려 있을 때 [내정보] → [자료함 보안 설정]에서 미리 만들어 두는 번호예요.</small></div>`}
    <div class="c"><b>비우고 새로 만들기</b><p>대화방의 글과 자료는 그대로 있어요. 자료함에만 있던 자료는 지워지고 되돌릴 수 없어요.</p><button data-act="wipeV">자료함 비우고 새로 만들기</button></div>
    <div class="c"><b>문의하기</b><small>비밀번호는 서버에 없어서 관리자도 찾아 드릴 수 없어요. 방법이 궁금하면 help@malnmal.com 으로 물어봐 주세요. 비밀번호나 복구 번호는 메일에 적지 마세요.</small></div>`);
    getA(K.acc).then(a => { if (view === w && a && a.hint && q('#ht')) { q('#ht').textContent = a.hint; q('#hc').hidden = false; } }).catch(() => { });
  },
  /* 새 복구 번호: 이 화면에서 한 번만 보임 */
  rc() { head('복구 번호', 1); body(`<div class="c lk1"><b>종이에 적어 두세요</b><div class="lkc rcn">${(view.code || '').replace(/(.{4})(?=.)/g, '$1 ')}</div><small>이 번호는 지금 한 번만 보여요. 종이를 가진 사람이 이 기기까지 가지면 자료함을 열 수 있으니, 기기와 다른 곳에 두세요.</small><button class="a" data-act="rcDone">다 적었어요</button></div>`); },
  sec() { head('자료함 보안 설정', 1); body(`<small class="hint">${NET}</small>${rcOk() ? `<div class="ls">${row('rcSet', '', 'key', '복구 번호', rcHas() ? '만들어 두었어요 · 누르면 다시 만들거나 지워요' : '없어요 · 비밀번호를 잊었을 때 쓰는 번호예요')}</div>` : ''}${K.lid && bioApi() ? `<div class="ls">${row('bioSet', '', 'lock', '바이오인증으로 자료함 열기', K.bio ? '지문이나 얼굴로 열어요 · 켜져 있어요 (누르면 끌 수 있어요)' : '지문이나 얼굴로 열어요 · 지금은 꺼져 있어요')}${row('roomSet', '', 'lock', '바이오인증으로 대화방 잠그기', K.rl ? '켜져 있어요 · 2분 넘게 떠나 있으면 다시 잠겨요' : '꺼져 있어요 · 대화방은 바로 열려요').replace('<button', `<button id="rl0"${K.rl ? '' : ' hidden'}`)}</div>` : ''}${Object.keys(box.dlw).length ? '<div class="c"><b>자료 받을 곳</b><small>\'다음부터 묻지 않기\'로 정해 둔 대화방이 있어요.</small><button data-act="reask">받을 곳 다시 묻기</button></div>' : ''}<div class="c"><b>차단한 사람</b>${(st.blocked || []).map(b => `<div class="r"><span class="g">${esc(b.name)}</span><button data-act="unblock" data-v="${esc(b.c)}">차단 풀기</button></div>`).join('') || '<small>없어요</small>'}</div>${window.KDP_VKEY ? '<div class="c" id="kpw" hidden><b>이 기기의 열쇠를 두는 곳</b><small id="kp"></small></div>' : ''}${srv17() && !st.other ? `<div class="ls">${row('pg', 'reps', 'inf', '내 신고', '신고한 것이 어떻게 처리되는지 볼 수 있어요')}</div>` : ''}<div class="c"><b>모두 새로 시작</b><small>이 기기의 대화 · 자료 · 열쇠를 모두 지우고 새로 만들어요. 되돌릴 수 없어요.</small><button data-act="reset">새로 시작하기</button></div>`); const w = view, e = root.querySelector('#kp'), rl0 = root.querySelector('#rl0'); if (rl0 && rl0.hidden) chipOn().then(y => { if (y && view === w && rl0.isConnected) rl0.hidden = false; }); if (e) getA(K.acc).then(a => { if (view !== w || !a || !e.isConnected) return; e.textContent = a.cid && a.bk2 ? `${chN()}으로 옮기는 중이에요. 앱을 껐다 켜면 끝나요.` : a.cid ? `${chN()}으로 잠가 두었어요.` : '이 앱의 저장소에 두었어요.'; if (!a.cid) chipOn().then(y => { if (y && e.isConnected) e.textContent += ` ${chN()}을 쓰지 못했어요.`; }); root.querySelector('#kpw').hidden = false; }).catch(() => { }); },
  dev() {
    head('다른 기기 연동', 1); const D = st.devs || [], ph = !linked(), mx = Math.floor(+st.devMax) || 3, lost1 = lkSrv() && st.lk.length ? `<div class="ls">${row('phone', '', 'lock', '휴대폰 자료함 막기', st.lk.every(x => x.off) ? '지금 막혀 있어요' : '휴대폰을 잃어버렸을 때 다른 기기에서도 막을 수 있어요')}</div>` : '', day = t => { const n = Math.floor((Date.now() + (st.off || 0) - t) / DAY); return n < 1 ? '오늘 씀' : n + '일 전에 씀'; };
    if (st.other || !D.length) { body(`${otherBox()}${st.other ? '' : '<div class="c"><b>지금 이 기기에서 쓰고 있어요</b><p>여러 기기를 함께 쓰는 기능은 서버를 새 판으로 바꾸면 켜져요.</p></div>'}${lost1}`); return; }
    const n19 = srv19(), me9 = D.find(d => d.id === st.dv), A = n19 ? (st.asks || []).filter(a => now1() - a.at < 600000) : [];
    body(`${A.map(a => `<div class="c"><b>${esc(a.n)}에서 허용을 기다리고 있어요</b><button class="a" data-act="askRe" data-v="${esc(a.id)}">확인하기</button></div>`).join('')}${n19 ? `<div class="c"><b>${D.length > 1 ? `내 기기 ${D.length}대에서 함께 쓰고 있어요` : '지금은 이 기기에서만 쓰고 있어요'}</b><p>새 기기에서는 로그인만 하세요. 여기에 확인 창이 뜨고, [허용]을 한 번 누르면 지난 대화까지 이어져요. 모두 ${mx + 1}대까지 함께 쓸 수 있어요.</p><button class="t" data-act="devAdd">QR로 연결하기</button></div>` : `<div class="c"><b>${ph ? '이 기기가 중심이에요' : '휴대폰에 연결된 기기예요'}</b><p>${ph ? `PC나 태블릿을 ${mx}대까지 연결해 같은 대화방을 함께 쓸 수 있어요.` : '글을 보내고 받는 것과 읽음 · 지우기가 휴대폰과 함께 맞춰져요. 기기 연결과 끊기는 휴대폰에서 해요.'}</p>${ph && D.length <= mx ? '<button class="a" data-act="devAdd">기기 연결하기</button>' : ''}</div>`}
    <div class="ls">${D.map(d => `<div class="rr"><div class="rw">${ic(/PC|맥|크롬북/.test(d.name) ? 'devP' : /패드|태블릿/.test(d.name) ? 'devT' : 'dev')}<span class="g"><b>${esc(d.name)}${d.id === st.dv ? ' (이 기기)' : ''}</b><small>${d.main ? '중심 기기' : '연결한 기기'} · ${day(d.last)}</small></span></div>${ph && !d.main ? `<button data-act="devX" data-v="${esc(d.id)}" aria-label="${esc(d.name)} 끊기">끊기</button>` : ''}</div>`).join('')}</div>
    ${st.vg && D.length > 1 && (K.g > 0 || D.some(d => d.vo)) ? `<div class="c"><b>기기마다 자료함 막기</b>${D.filter(d => d.id !== st.dv || d.vo).map(d => `<div class="r"><span class="g">${esc(d.name)}${d.vo ? ' · 막아 두었어요' : ''}</span>${d.id === st.dv ? '' : `<button data-act="${d.vo ? 'vOn' : 'vOff'}" data-v="${esc(d.id)}" aria-label="${esc(d.name)} ${d.vo ? '자료함 막기 풀기' : '자료함 막기'}">${d.vo ? '자료함 막기 풀기' : '자료함 막기'}</button>`}</div>`).join('')}<small>막은 기기에서는 비밀번호로 막기를 먼저 풀어야 자료함이 열려요. 대화방은 그대로 열려요. 비밀번호를 아는 사람은 막을 수 없으니, 잃어버린 기기는 연결을 끊고 비밀번호를 바꿔 주세요.</small></div>` : ''}
    ${st.vg && D.length > 1 && D.some(d => !d.vz) ? `<div class="c"><b>자료함을 같이 쓰려면</b><p>${D.filter(d => !d.vz).map(d => esc(d.name)).join(' · ')}: 이 기기를 새 판으로 열어 주세요.</p></div>` : ''}
    ${n19 && ph && D.length > 1 ? '<button data-act="devAll">다른 기기 모두 끊기</button>' : ''}${n19 && !ph && me9 && now1() - me9.at > DAY ? '<button class="t" data-act="devTake">중심 기기를 잃어버렸어요</button>' : ''}
    ${ph && D.length > 1 ? `<div class="c"><b>지난 글 다시 보내기</b><p>연결한 기기에서 지난 글이 안 보이면 눌러 주세요. 이 기기에 있는 글과 사진 · 파일(새것부터 60MB)을 다시 보내요. 이미 있는 것은 겹치지 않아요. 보안 대화방과 보안 파일은 보내지 않아요.</p><button data-act="oldRe"${box.hq ? ' disabled' : ''}>${box.hq ? '보내는 중이에요…' : '다시 보내기'}</button></div>` : ''}${K.miss ? `<div class="c"><b>이 기기에서 열 수 없는 지난 글이 ${K.miss}개 있어요</b><p>${ph ? '글을 여는 열쇠가 이 기기에 남아 있지 않아 되살릴 수 없어요.' : '휴대폰에서 [내정보] → [다른 기기 연동] → [지난 글 다시 보내기]를 누르면 다시 받을 수 있어요.'}</p></div>` : ''}
    ${ph ? '' : `<div class="c"><label class="tg"><span class="g"><b>보안 파일도 이 기기에서 보기</b></span><input type="checkbox" role="switch" class="sw" id="sf" aria-label="보안 파일도 이 기기에서 보기"${box.sf ? ' checked' : ''}></label><small>나만 쓰는 기기에서만 켜 주세요. 끄면 이 기기의 대화방에 있는 보안 파일은 지워지고, 자료함에 담아 둔 것은 남아요.</small></div><button class="t" data-act="devX" data-v="${esc(st.dv)}">이 기기 연결 끊기</button>`}
    <small class="hint">${n19 ? '한 번 허용한 기기는 끊기 전까지 계속 이어져요. 안 쓰거나 잃어버린 기기는 여기서 끊어 주세요. 끊긴 기기에 있던 글과 자료는 지워져요. ' : '연결한 기기를 30일 동안 열지 않으면 저절로 끊기고, 끊긴 기기에 있던 글과 자료는 지워져요. '}${K.g ? '자료함 비밀번호를 한 번 넣은 기기끼리는 자료함을 같이 써요.' : '자료함은 기기마다 따로예요. 연결한 기기의 자료함에 직접 담은 파일은 다른 곳에도 보관해 주세요.'}</small>${lost1}`);
  },
  link() { if (srv19()) { head('이 기기 연결', 1); if (!pairR && !askW) newDev(1); return; } head('휴대폰과 연결', 1); if (!pairR) pairGo(); },
  scan() { head(srv19() ? 'QR로 연결하기' : '기기 연결하기', 1); body(`<div class="c lk1"><b>새 기기에서 말앤말을 열어 주세요</b><p>새 기기에서 같은 계정으로 로그인하고 대화방을 열면 ${srv19() ? '[확인 창이 안 뜨면 QR로 연결하기]' : '[휴대폰과 연결하기]'}가 보여요. 누르면 나오는 그림을 비춰 주세요.</p><video id="cam" playsinline muted aria-label="카메라 화면"></video><p id="cams" class="m" role="status">카메라를 켜는 중…</p></div><form class="c" data-f="pair"><b>번호로 연결하기</b><input type="text" id="pc" aria-label="연결 번호 16자" placeholder="연결 번호 16자" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false"><div class="e" role="alert"></div><button>확인</button></form>`); camGo(); },
  reps() {
    head('내 신고', 1); body('<p class="m" role="status">불러오는 중…</p>'); const w = view;
    H.call({ op: 'reps' }).then(r => { if (view === w) body(r.reps.length ? `<div class="ls">${r.reps.map(x => `<div class="rr"><div class="rw">${ic('inf')}<span class="g"><b>${esc(x.why || x.kind)}</b><small>${esc(x.kind)} · ${when(x.at)}</small></span><span class="vv">${esc(x.st)}</span></div></div>`).join('')}</div><small class="hint">처리한 내용은 자세히 알려 드리지 못할 수 있어요. 궁금한 점은 help@malnmal.com 으로 보내 주세요.</small>` : '<div class="c"><p>아직 신고한 것이 없어요.</p></div>'); }, e => { if (view === w) body(`<div class="c"><p class="e">${esc(errT(e))}</p></div>`); });
  },
  noti() { const A = rooms().filter(y => !isN(y.k)), al = alSrv(), L = al && !view.rmA ? A.filter(y => lvOf(y.k)) : A; head('알림 설정', 1); body(`${puBox()}${al && A.some(y => [1, 2].includes(lvOf(y.k))) ? awBox() : ''}<div class="c"><b>${al ? '나를 부른 글 세기' : '나를 @이름으로 부를 때'}</b><div class="chs"><button data-act="atx" aria-pressed="${!box.atx}">알림을 끈 방도 숫자로 알리기</button></div><small>앱을 열었을 때 대화방 목록에 @ 표시와 숫자가 보여요.</small></div><div class="c"><b>대화방마다</b>${L.map(y => al ? lvRow(y.k) : `<label class="tg"><span class="g"><span class="c1"><b>${esc(roomName(y.k, 1))}</b>${rmk(y.k)}</span></span><input type="checkbox" role="switch" class="sw" data-mu="${esc(y.k)}" aria-label="${esc(roomName(y.k, 1))} 알림"${muted(y.k) ? '' : ' checked'}></label>`).join('') || (al && A.length ? '<small>모든 방의 새 글을 알려 드리고 있어요</small>' : '<small>아직 대화방이 없어요</small>')}${al && L.length < A.length ? '<button data-act="allRm">다른 방 알림 정하기</button>' : ''}</div><small class="hint">${al ? "'모두'가 아닌 방은 목록 맨 아래 '조용한 방'에 모이고, 빨간 숫자에는 나를 부른 글과 꼭 알릴 사람의 글만 세요. '밤에는 끄기'와 '잠깐 끄기' 동안에는 나를 부른 글도 알리지 않아요." : "끈 대화방은 목록 맨 아래 '조용한 방'에 모여요. 빨간 숫자에도 세지 않고, 알림도 오지 않아요."}</small>${SR() ? `<div class="c"><b>말로 쓰기 시작 신호</b><div class="chs" role="group" aria-label="말로 쓰기 시작 신호">${[['snd', '소리'], ['vib', '진동'], ['off', '무음']].map(([v, n]) => `<button data-act="ds" data-v="${esc(v)}" aria-pressed="${(box.ds || 'snd') === v}"${v === 'vib' && !canVib() ? ' disabled' : ''}>${n}</button>`).join('')}</div><small>마이크가 준비되면 알려 줘요.${canVib() ? '' : ' 이 기기의 웹에서는 진동을 울릴 수 없어요.'}</small></div>` : ''}`); },
  prv() {
    head(PRVT(), 1); const p = st.prof || {}, has = verOk(1, 8, 2);
    body(`<div class="c"><label class="tg"><span class="g"><b>읽음 표시</b></span><input type="checkbox" role="switch" class="sw" id="rr1" aria-label="읽음 표시"${p.nr ? '' : ' checked'}${has && !st.other ? '' : ' disabled'}></label><small>${has ? '끄면 내가 읽었는지 상대에게 보이지 않고, 나도 상대가 읽었는지 볼 수 없어요. 끈 동안 읽은 글은 다시 켜도 알려지지 않아요.' : '서버를 새 판으로 바꾸면 쓸 수 있어요.'}</small></div>
    ${now1() >= TY0 ? `<div class="c"><label class="tg"><span class="g"><b>입력 중 표시</b></span><input type="checkbox" role="switch" class="sw" id="ty1" aria-label="입력 중 표시"${st.ty === 0 ? '' : ' checked'}${tySrv() && !st.other ? '' : ' disabled'}></label><small>${tySrv() ? '끄면 내가 입력 중인 것이 상대에게 보이지 않고, 나도 상대가 입력 중인 것을 볼 수 없어요. 접속 상태를 숨기면 입력 중도 보이지 않아요. 글 내용은 어느 때에도 미리 보이지 않아요.' : '서버를 새 판으로 바꾸면 쓸 수 있어요.'}</small></div>` : ''}
    ${faOn() ? `<div class="c"><label class="tg"><span class="g"><b>같은 대화방 사람이 나를 바로 친구로 추가</b></span><input type="checkbox" role="switch" class="sw" id="fa1" aria-label="같은 대화방 사람이 나를 바로 친구로 추가"${st.fa === 0 ? '' : ' checked'}${st.other || st.cached ? ' disabled' : ''}></label><small>켜 두면 같은 대화방 사람이 허락 없이 친구가 되어 1:1 대화와 전화를 하고 내 접속 상태를 볼 수 있어요. 꺼도 내 초대 링크로 들어온 분과는 친구가 돼요. 다시 추가되기를 원하지 않는 분은 차단해 주세요.</small></div>` : ''}
    ${shPl() ? `<div class="c"><label class="tg"><span class="g"><b>공유 창에 친구와 대화방 보이기</b></span><input type="checkbox" role="switch" class="sw" id="sh1" aria-label="공유 창에 친구와 대화방 보이기"${shOn() ? ' checked' : ''}></label><small>다른 앱에서 공유를 누르면 친구와 대화방 이름이 바로 보여요. 휴대폰이 열려 있으면 누구나 볼 수 있는 자리예요. 이름과 사진은 이 휴대폰 안에만 두고, 보안 대화방은 보이지 않아요.</small></div>` : ''}
    <div class="c"><div class="r mid"><span class="g"><b>접속 상태 · ${p.on ? '보임' : '숨김'}</b></span>${H.me ? '<button data-act="me">바꾸기</button>' : ''}</div><small>숨기면 내가 온라인인지, 언제 접속했는지 친구에게 보이지 않고, 나도 친구의 접속 상태를 볼 수 없어요. [내정보]의 얼굴 · 이름 화면에서 바꿔요.</small></div>${st.kn ? `
    <div class="c"><label class="tg"><span class="g"><b>촌수 보이기</b></span><input type="checkbox" role="switch" class="sw" id="kin1" aria-label="촌수 보이기"${st.kin ? ' checked' : ''}${st.other ? ' disabled' : ''}></label><small>친구는 1, 친구의 친구는 2, 한 번 더 건너면 3으로 이름 옆에 보여요. 2와 3은 단체 대화방의 사람 목록에서, 나와 이어진 친구가 5명 이상일 때 보여요. 사이에 누가 있는지는 아무에게도 보이지 않아요.<br>끄면 내 화면에서 숫자가 사라지고, 다른 사람 화면에서도 내 숫자가 사라져요. 나를 거쳐 이어진 다른 사람들의 숫자는 길어야 열흘 뒤에 없어져요.</small></div>` : ''}`);
  },
  poll() { head('투표 만들기', 1); body(`<form class="c" data-f="poll"><label for="pq"><b>무엇을 물어볼까요?</b></label><input type="text" id="pq" maxlength="100" placeholder="예: 이번 주 공부는 언제 할까요?" autocomplete="off"><b>보기</b>${[1, 2, 3, 4, 5, 6].map(i => `<div class="pol2"${i > 3 ? ' hidden' : ''}><input type="text" class="poi" maxlength="60" aria-label="보기 ${i}" placeholder="보기 ${i}${i > 2 ? ' (없어도 돼요)' : ''}" autocomplete="off"></div>`).join('')}<button type="button" class="t" data-act="polA">＋ 보기 더하기</button><label class="tg"><span class="g"><b>여러 개 고르기</b></span><input type="checkbox" role="switch" class="sw" id="pm"></label><label class="tg"><span class="g"><b>고른 사람 이름 숨기기</b><small>화면에 이름이 안 보이고 몇 명인지만 보여요</small></span><input type="checkbox" role="switch" class="sw" id="ph"></label><div class="e" role="alert"></div><button class="a">투표 보내기</button></form>`); },
  look() { let la = ''; try { la = H.lang && H.lang(); } catch (e) { } head('언어 / 표시 설정', 1); body(`${TCH ? '' : `<div class="c"><b>엔터 키 (PC)</b><div class="chs" role="group" aria-label="엔터 키">${[[0, '보내기'], [1, '줄바꿈']].map(([v, n]) => `<button data-act="enK" data-v="${esc(v)}" aria-pressed="${(box.en || 0) === v}">${n}</button>`).join('')}</div><small>${box.en ? '엔터는 줄바꿈, Ctrl(⌘) + 엔터는 보내기예요.' : '엔터는 보내기, Shift + 엔터는 줄바꿈이에요.'}</small></div>`}${pcW() ? `<div class="c"><b>PC에서 대화방을 새 창으로 열기</b><div class="chs" role="group" aria-label="PC에서 대화방을 새 창으로 열기">${[[0, '켜기'], [1, '끄기']].map(([v, n]) => `<button data-act="nwK" data-v="${esc(v)}" aria-pressed="${(box.nw || 0) === v}">${n}</button>`).join('')}</div><small>${box.nw ? '대화방을 이 창에서 열어요.' : '대화방 목록에서 누르면 새 창으로 열어요. 보안 대화방은 이 창에서 열려요.'} 이 기기에만 적용돼요.</small></div>` : ''}<div class="c"><b>글자 크기</b><div class="chs" role="group" aria-label="글자 크기">${[[0, '보통'], [1, '크게'], [2, '아주 크게']].map(([v, n]) => `<button data-act="fz" data-v="${esc(v)}" aria-pressed="${(box.fz || 0) === v}">${n}</button>`).join('')}</div><small>대화방과 자료함 화면에 쓰여요.</small></div><div class="c"><b>대화방 배경</b><div class="chs wr" role="group" aria-label="대화방 배경">${[[0, '기본'], [1, '하늘'], [2, '민트'], [3, '모래'], [4, '무늬 없음']].map(([v, n]) => `<button data-act="bg1" data-v="${esc(v)}" aria-pressed="${(box.bg || 0) === v}">${n}</button>`).join('')}</div><small>이 기기에만 저장돼요.</small></div><div class="c"><b>공부하는 언어${la ? ' · ' + esc(la) : ''}</b><small>공부하는 언어는 앱의 홈 위쪽에서, 어두운 화면은 앱 설정의 [다크모드]에서 바꿔요.</small></div>`); },
  /* 1.22.6 사용량 한계표: 회원은 자기 전화 횟수만, 말앤말 전체의 무료 한도는 오너에게만 (서버가 오너에게만 줌) */
  use() {
    head('사용량 보기', 1); const w = view, L = o => { if (view === w) body(o); };
    if (w.us) { L(useBox(w.us)); return; } L('<p class="m" role="status">불러오는 중…</p>');
    H.call({ op: 'use' }).then(x => { w.us = x; L(useBox(x)); }).catch(e => L(`<div class="c"><b>사용량을 불러오지 못했어요</b><p>${esc(errT(e))}</p><button data-act="useRe">다시 하기</button></div>`));
  },
  about() { head('앱 정보', 1); body(`<div class="c"><b>말앤말</b><small>${H.ver ? `앱 ${esc(H.ver)} · ` : ''}대화방 · 자료함 ${VER}</small>${netL().length ? `<details><summary>연결이 끊긴 기록 ${netL().length}번</summary><small>${netL().reverse().map(x => `${new Date(x[0]).getMonth() + 1}/${new Date(x[0]).getDate()} ${hm(x[0])} · ${esc(String(x[1]))} · ${(x[2] / 1000).toFixed(1)}초 · ${x[3] ? '' : '휴대폰 오프라인 · '}${x[5] ? '다시 이음' : '못 이음'}`).join('<br>')}</small></details>` : ''}${vspH()}</div><div class="c"><b>알아 두세요</b><small>· 글과 자료는 휴대폰에서 암호화해 보내고, 여는 열쇠는 서버에 두지 않아요. 다만 누군가 신고한 자료는 그 하나만 관리자가 확인해요.<br>· 서버에는 누가 누구에게 언제, 얼마나 큰 것을 보냈는지와 누가 같은 대화방에 있는지만 남아요.${alSrv() ? '<br>· 누가 나를 부르면, 보낸 분의 휴대폰이 글 내용 없이 누구에게 알릴지만 서버에 알려 줘요. 누구를 불렀는지는 저장하지 않고, 너무 많이 부르는 것을 막으려고 횟수만 하루 동안 세요. 보안 대화방에서는 누구를 불렀는지 서버도 몰라요.<br>· 방마다 고른 알림 방식과 [이 사람 글은 꼭 알림]으로 고른 사람은 알림을 보내려고 서버에 저장돼요. 빼면 바로 지워요.' : ''}${newSrv() ? '<br>· 내 정보(얼굴·이름·한 줄 소개)와 마지막 접속 시각은 암호화하지 않고 서버에 남아요. 내 정보는 친구와 같은 방 사람에게, 접속 상태는 친구에게만 보여요.' : ''}<br>· 🔒 보안 파일(사진 · 음성 · 동영상 · PDF)은 받은 분의 자료함에서만 열리고, 휴대폰 파일로 저장하거나 다른 사람에게 전달할 수 없어요. 대화방이 없어지거나 방에서 나가면 자료함에 받은 것도 함께 지워져요.${lkSrv() ? '<br>· 자료함을 여는 열쇠는 이 휴대폰과 서버에 반씩 있어요. 서버는 반쪽만으로 내용을 볼 수 없고, 휴대폰을 잃어버리면 다른 기기의 웹에서 자료함을 막을 수 있어요. 대화방에 남은 글과 자료는 막히지 않아요.' : ''}<br>· 대화방을 없애거나 [대화 지우기] · [대화방 나가기]를 누르면 글과 함께 여는 열쇠도 지워요. 그전에 따로 저장했거나 화면을 찍어 둔 것은 지울 수 없어요.<br>· 안 받아 간 자료는 ${Math.floor(+st.keep) || 7}일 뒤 서버에서 지워져요.<br>· 여는 열쇠는 내 기기에만 있어요. 새 휴대폰은 쓰던 기기에서 허용해야 지난 대화까지 이어져요. 쓰던 기기가 하나도 없거나 앱 데이터를 지우면 지난 대화와 자료를 다시 볼 수 없어요.<br>· 화면 캡처나 다른 카메라로 찍는 것은 막을 수 없어요.</small></div>`); }
};
/* 1.18.6 사진 · PDF 한 쪽을 화면 가득: 두 손가락 · 두 번 누르기 · 끌기 · 마우스 바퀴 · 단추로 1배~5배. 그림판 그대로라 길게 눌러 저장하는 메뉴가 없음.
   src 지금 보이는 그림판 · hi 더 또렷한 그림판을 주는 함수 · from 카드에서 누르거나 벌리기 시작한 손가락. 창(dlg)이라 뒤로 가기 · 잠그기 · 화면 바뀜에 함께 닫힘 */
const ZMAX = 5, ZTAP = 2.5, zHi = (w, h) => Math.min(1, 4096 / Math.max(w, h), Math.sqrt(16e6 / (w * h)));
function zoomV(src, nm, hi, from) {
  if (!src.width || src.width < 2 || root.querySelector('.dlg')) return; const d = document.createElement('div'), ac = new AbortController(), P = new Map(), prev = root.activeElement; d.className = 'dlg zv'; d.tabIndex = -1; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', nm + ' 크게 보기');
  d.innerHTML = `<div class="zs v"><canvas role="img"></canvas></div><button class="zx" data-no>닫기</button><div class="zb"><button data-z="-1" aria-label="작게">－</button><button data-z="0">맞춤</button><button data-z="1" aria-label="크게">＋</button></div>`;
  const zs = d.querySelector('.zs'), c = zs.firstChild; c.setAttribute('aria-label', nm); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); q('.p').appendChild(d);
  let W = 1, h = 1, fw = 1, fh = 1, s = 1, x = 0, y = 0, dx = 0, dy = 0, mv = 0, multi = 0, tap = from && from.tap, tL = 0;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v)), put = an => { const w = fw * s, g = fh * s; x = w <= W ? (W - w) / 2 : lim(x, W - w, 0); y = g <= h ? (h - g) / 2 : lim(y, h - g, 0); zs.classList.toggle('an', !!an); c.style.transform = `translate(${x}px,${y}px) scale(${s})`; d.dataset.s = s.toFixed(3); d.querySelector('[data-z="-1"]').setAttribute('aria-disabled', s <= 1); d.querySelector('[data-z="1"]').setAttribute('aria-disabled', s >= ZMAX); };
  const at = (n, px, py, an) => { n = lim(n, 1, ZMAX); x = px - (px - x) * n / s; y = py - (py - y) * n / s; s = n; put(an); };   /* px, py: 그 자리에 있는 것이 그대로 있게 */
  const fit = () => { const b = zs.getBoundingClientRect(); if (!b.width || !b.height) return; const mx = (W / 2 - x) / (fw * s), my = (h / 2 - y) / (fh * s), f = Math.min(b.width / c.width, b.height / c.height, src.width < 400 ? 3 : Infinity); W = b.width; h = b.height; fw = c.width * f; fh = c.height * f; c.style.width = fw + 'px'; c.style.height = fh + 'px'; x = W / 2 - mx * fw * s; y = h / 2 - my * fh * s; put(); };
  const pos = e => { const b = zs.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }, mid2 = () => { const [a, b] = [...P.values()]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1]) || 1]; };
  const down = (id, p) => { if (P.size >= 2) return; P.set(id, p); if (P.size === 1) { mv = multi = 0; dx = p[0]; dy = p[1]; tL = Date.now(); } else multi = 1; }, o = { signal: ac.signal };
  const move = e => { if (!d.isConnected) { bye(); return; } const was = P.get(e.pointerId); if (!was) return; const p = pos(e); if (P.size === 2) { const m0 = mid2(); P.set(e.pointerId, p); const m = mid2(); x += m[0] - m0[0]; y += m[1] - m0[1]; at(s * m[2] / m0[2], m[0], m[1]); return; } P.set(e.pointerId, p); if (Math.hypot(p[0] - dx, p[1] - dy) > 8) mv = 1; if (s > 1) { x += p[0] - was[0]; y += p[1] - was[1]; put(); } };
  const up = e => { if (!P.delete(e.pointerId) || P.size) return; if (e.type === 'pointercancel' || mv || multi || Date.now() - tL > 400) { tap = null; return; } const p = pos(e), n = Date.now(); if (tap && n - tap[0] < 350 && Math.hypot(tap[1] - p[0], tap[2] - p[1]) < 40) { tap = null; at(s > 1.05 ? 1 : ZTAP, p[0], p[1], 1); } else tap = [n, p[0], p[1]]; };
  const bye = () => { ac.abort(); ro.disconnect(); c.width = c.height = 1; if (d.isConnected) d.remove(); }, end = () => { bye(); if (prev && prev.isConnected) prev.focus({ preventScroll: true }); }, ro = new ResizeObserver(() => fit());
  zs.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); d.focus({ preventScroll: true }); try { zs.setPointerCapture(e.pointerId); } catch (z) { } down(e.pointerId, pos(e)); }, o); window.addEventListener('pointermove', move, o); for (const k of ['pointerup', 'pointercancel']) window.addEventListener(k, up, o);
  zs.addEventListener('wheel', e => { e.preventDefault(); const p = pos(e); at(s * Math.exp(-e.deltaY * (e.deltaMode ? 30 : 1) * (e.ctrlKey ? .01 : .002)), p[0], p[1]); }, { passive: false, signal: ac.signal }); for (const k of ['gesturestart', 'gesturechange']) d.addEventListener(k, e => e.preventDefault(), { passive: false, signal: ac.signal });
  d.querySelectorAll('[data-z]').forEach(b => { b.onclick = () => { const v = +b.dataset.z; b.focus({ preventScroll: true }); at(v ? s * (v > 0 ? 1.5 : 1 / 1.5) : 1, W / 2, h / 2, 1); }; }); d.querySelector('[data-no]').onclick = end;
  d.onkeydown = e => { const k = e.key; if (k === 'Escape') { e.stopPropagation(); end(); return; } if (k === '+' || k === '=' || k === '-' || k === '0') { e.preventDefault(); at(k === '0' ? 1 : s * (k === '-' ? 1 / 1.5 : 1.5), W / 2, h / 2, 1); return; } const a = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[k]; if (a) { e.preventDefault(); x += a[0]; y += a[1]; put(1); return; } if (k === 'Tab') { const L = [...d.querySelectorAll('button')], i = L.indexOf(root.activeElement); e.preventDefault(); L[(i + (e.shiftKey ? L.length - 1 : 1)) % L.length].focus(); } };
  fit(); ro.observe(zs); d.querySelector('.zx').focus({ preventScroll: true }); if (from && from.P) for (const [i, e] of from.P) down(i, pos(e));
  if (hi) hi().then(b => { if (!b) return; if (d.isConnected && b.width > c.width) { const w = c.style.width, g = c.style.height; c.width = b.width; c.height = b.height; c.getContext('2d').drawImage(b, 0, 0); c.style.width = w; c.style.height = g; d.dataset.hi = b.width; } b.width = b.height = 1; }).catch(() => { });
}
/* 카드 안의 그림: 누르거나 두 손가락을 벌리면 크게 보기 */
function zoomOn(c, nm, hi) {
  const P = new Map(), off = e => P.delete(e.pointerId), go1 = f => zoomV(c, nm, hi, f); c.classList.add('zo'); c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', nm + ' 크게 보기');
  c.addEventListener('touchstart', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false }); c.addEventListener('pointerdown', e => { if (e.isPrimary) P.clear(); P.set(e.pointerId, e); if (P.size === 2) { const L = [...P]; P.clear(); go1({ P: L }); } }); c.addEventListener('pointermove', e => { if (P.has(e.pointerId)) P.set(e.pointerId, e); }); for (const k of ['pointerup', 'pointercancel']) c.addEventListener(k, off);
  c.onclick = e => { const b = q('.p').getBoundingClientRect(); go1({ tap: e.detail ? [Date.now(), e.clientX - b.left, e.clientY - b.top] : null }); }; c.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go1(); } };
}
async function show(o) {
  const ep = epoch, on = () => ep === epoch && view.pg === 'item' && view.id === o.id && q('#v');
  try {
    if (o.kind === 'file') { const v = on(); if (v) v.innerHTML = '<p>이 파일은 앱 안에서 바로 볼 수 없어요. 휴대폰에 저장한 뒤 PPT · 한글 같은 앱에서 열어 주세요.</p>'; return; }
    const b = await openData(o); let v = on(); if (!v) return;
    if (o.kind === 'audio') { const u = URL.createObjectURL(b); urls.push(u); v.innerHTML = '<audio controls controlsList="nodownload noplaybackrate" preload="metadata"></audio>'; v.insertAdjacentHTML('beforeend', `<div class="chs spd" role="group" aria-label="빠르기">${[1, 1.5, 2].map(n => `<button data-act="spd" data-v="${esc(n)}" aria-pressed="${(box.spd || 1) === n}">${n}×</button>`).join('')}</div>`); const a = v.firstChild, k0 = K, put = t => { if (K !== k0 || !items.has(o.id) || Math.abs((o.ps || 0) - t) < 1) return; o.ps = t; saveItem(o).catch(() => { }); }; a.src = u; a.playbackRate = a.defaultPlaybackRate = box.spd || 1; a.onloadedmetadata = () => { a.playbackRate = box && box.spd || 1; if (o.ps > 1 && !(o.ps > a.duration - 2)) a.currentTime = o.ps; }; a.onpause = () => { if (!a.ended) put(Math.floor(a.currentTime)); }; a.onended = () => put(0); return; }
    if (o.kind === 'video') {
      const u = URL.createObjectURL(b), e = document.createElement('video'); urls.push(u); e.controls = true; e.playsInline = true; e.setAttribute('playsinline', ''); e.preload = 'metadata'; e.setAttribute('controlsList', 'nodownload noplaybackrate noremoteplayback'); e.disablePictureInPicture = true; e.setAttribute('disableremoteplayback', ''); e.setAttribute('aria-label', o.fn); if (o.th) e.poster = 'data:image/jpeg;base64,' + o.th;
      e.oncontextmenu = () => false; e.onerror = () => { if (e.isConnected) v.innerHTML = '<p class="e">이 휴대폰에서는 이 동영상을 열 수 없어요</p>'; }; e.src = u; v.replaceChildren(e); return;
    }
    if (o.kind === 'image') {   /* 그림판에 그려서 길게 눌러 저장하는 메뉴가 없게 */
      const m = await createImageBitmap(b); if (!(v = on())) return;
      const c = document.createElement('canvas'), r = Math.min(1, 2600 / Math.max(m.width, m.height)); c.width = m.width * r; c.height = m.height * r; c.getContext('2d').drawImage(m, 0, 0, c.width, c.height); m.close();
      v.replaceChildren(c); v.insertAdjacentHTML('beforeend', '<small class="zh">누르면 크게 볼 수 있어요</small>');
      zoomOn(c, o.fn, r < 1 ? async () => { const m = await createImageBitmap(b), z = zHi(m.width, m.height), g = document.createElement('canvas'); g.width = m.width * z; g.height = m.height * z; g.getContext('2d').drawImage(m, 0, 0, g.width, g.height); m.close(); return g; } : null); return;
    }
    const base = new URL(H.base + 'lib/pdfjs/', location.href).href, L = await import(base + 'pdf.min.mjs'); L.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    const pdf = await L.getDocument({ data: new Uint8Array(await b.arrayBuffer()), cMapUrl: base + 'cmaps/', cMapPacked: true, isEvalSupported: false, enableXfa: false }).promise;
    if (!(v = on())) { pdf.destroy(); return; } v.innerHTML = `<small style="display:block;text-align:center;margin-bottom:8px">${pdf.numPages}쪽 · 누르면 크게 볼 수 있어요</small>`;
    const W = Math.max(320, v.clientWidth) * Math.min(2, devicePixelRatio || 1), draw = async (c, i) => { const g = await pdf.getPage(i), z = g.getViewport({ scale: 1 }), vp = g.getViewport({ scale: Math.min(4, W / z.width) }); c.width = vp.width; c.height = vp.height; await g.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; g.cleanup(); };
    /* 보이는 쪽만 그림 (쪽이 많아도 메모리를 아낌) */
    const io = new IntersectionObserver(es => { for (const e of es) { const c = e.target; if (e.isIntersecting && !c.dataset.d) { c.dataset.d = 1; draw(c, +c.dataset.p).catch(() => { }); } else if (!e.isIntersecting && c.dataset.d && pdf.numPages > 12) { const h = c.offsetHeight; c.style.height = h + 'px'; c.width = c.height = 1; c.style.width = '100%'; delete c.dataset.d; } } }, { root: q('main'), rootMargin: '800px' });
    for (let i = 1; i <= pdf.numPages; i++) { const c = document.createElement('canvas'); c.dataset.p = i; c.width = 300; c.height = 420; zoomOn(c, i + '쪽', async () => { const g = await pdf.getPage(i), z = g.getViewport({ scale: 1 }), k = Math.min(4096 / Math.max(z.width, z.height), Math.sqrt(16e6 / (z.width * z.height)), W / z.width * 3), vp = g.getViewport({ scale: k }), n = document.createElement('canvas'); n.width = vp.width; n.height = vp.height; await g.render({ canvasContext: n.getContext('2d'), viewport: vp }).promise; return n; }); v.appendChild(c); io.observe(c); }
  } catch (e) { const v = on(); if (v) v.innerHTML = `<p class="e">이 자료를 열 수 없어요</p>`; }
}
/* 잠금 화면 · 처음 만들기 */
/* 1.1.1 비밀번호를 적는 동안 미리 받아 둔 서버 상태 (한 번만 · 1분 안) */
let pre = null;
const ask1 = acc => { if (!pre || pre.acc !== acc || Date.now() - pre.at > 60000) pre = { p: H.call({ op: 'state' }).catch(() => null), at: Date.now(), acc }; };
async function takePre() { const x = pre; pre = null; if (!x || !K || x.acc !== K.acc || Date.now() - x.at > 60000) return undefined; return (await x.p) || undefined; }
/* 1.17.1 창을 닫을 때 저장한 것을 지우는 브라우저 설정: 서버는 이 회원을 아는데 PC 가 비어 있을 때 알려 줌 (설정이 어떤지는 앱이 알 수 없음) */
const isPc = () => { try { return !/Mobi|Android|iPhone|iPad/.test(navigator.userAgent) && matchMedia('(pointer:fine)').matches; } catch (e) { return false; } };
const goneBox = () => isPc() ? `<div class="c gnb"><b>이 PC에서 쓰던 대화가 사라졌나요?</b><p>창을 닫을 때 저장한 것을 지우는 브라우저 설정이나 시크릿 창에서는 대화도 함께 지워져요. 브라우저 설정에서 '창을 닫을 때 사이트 데이터 삭제'를 끄거나 malnmal.com을 예외로 넣은 뒤 다시 연결해 주세요.</p></div>` : '';
function gate(mode, info, solo) {   /* solo: 이 기기의 대화와 열쇠만 지워졌고 연결한 다른 기기도 없음 */
  q('nav').hidden = q('footer').hidden = true; head(title1()); view.gate = mode;
  const li = solo ? '' : mode === 'make' && info && srv19() ? `<div class="c"><b>쓰던 기기가 하나라도 있나요?</b><p>그 기기에서 한 번 허용하면 지난 대화까지 그대로 이어져요.</p><button class="a" data-act="linkOn">쓰던 기기에서 허용받기</button></div>` : mode === 'make' && info && srv17() ? `<div class="c"><b>쓰고 있는 휴대폰과 연결하기</b><p>휴대폰의 대화방을 이 기기에서도 함께 쓸 수 있어요. 지난 글도 옮겨 와요.</p>${LKB()}</div>` : '';
  body(mode === 'open' ? `<form class="c" data-f="open"><b>비밀번호를 한 번만 더 넣어 주세요</b><p>이제 대화방은 비밀번호 없이 바로 열리고, 자료함을 열 때만 물어봐요. 글과 자료는 그대로 있어요.</p>${HANB()}<input ${PWI()} id="p1" aria-label="자료함 비밀번호" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="e" role="alert"></div><button class="a">열기</button></form><button class="t" data-act="forgot">비밀번호를 잊었어요</button>`
    : `${li}<form class="c${li ? ' lkn' : ''}" data-f="make"><b>${info ? '이 기기에서 새로 시작' : '대화방 시작하기'}</b>${solo ? SOLO : info ? NEWDEV + (chLost ? `<p class="e">${THIS()}에 있던 지난 대화가 지워져요.</p>` : '') : '<p>친구끼리 글 · 사진 · 음성 · 동영상 · PDF를 암호화해 주고받는 곳이에요. 여는 열쇠는 서버에 두지 않아요. 다만 누군가 신고한 자료는 그 하나만 관리자가 확인해요.</p>'}<label class="x"><input type="checkbox" id="agree"><span>공부 자료만 주고받고, 불법 자료나 남의 저작물은 보내지 않을게요</span></label><div class="e" role="alert"></div><button class="a">${info ? '새로 시작하기' : '시작하기'}</button></form>${info ? goneBox() : ''}${info && info !== 1 ? `<div class="ls">${row('phone', '', 'lock', '휴대폰 자료함 막기', '휴대폰을 잃어버렸을 때 여기서 막아요')}</div>` : ''}`);
  const i = q('#p1'); if (i) { foc1(i); if (info) pinInput(i); }
}
/* 잠근 공부방 열기 */
let rGate = null;
function gateR(a) {
  loadPq().catch(() => { }); rGate = a; q('nav').hidden = q('footer').hidden = true; head(title1()); view.gate = 'room';
  body(`<div class="c"><b>대화방이 잠겨 있어요</b><button class="a" data-act="rbio">바이오인증으로 열기</button></div><form class="c" data-f="ropen"><b>자료함 비밀번호로 열기</b><small>바이오인증이 안 될 때 써요 · 인터넷이 연결되어 있어야 해요</small>${PWO()}<input ${PWI()} id="p1" aria-label="자료함 비밀번호" maxlength="64" autocomplete="off" autocapitalize="off" spellcheck="false">${KV()}<div class="e" role="alert"></div><button>열기</button></form><button class="t" data-act="forgot">이 기기에서 새로 시작</button>`);
  if (!document.hidden) ACT.rbio();
}
async function gateGo(a, L) { const ep = epoch; if (rGate !== a) return; const live = () => ep === epoch && host && host.isConnected; rGate = null; try { await openRooms(a, L, live); chipF(0); chLost = 0; } catch (e) { if (e.stale) return; if (e.chip && live()) { ask1(a.k); await openE(e, live); return; } if (ep === epoch) rGate = a; throw e; } if (ep !== epoch || !host || !host.isConnected) { lock(); return; } view.gate = ''; await enter(); }
const SOLO = '<div class="n">이 기기에 있던 대화와 열쇠가 지워졌어요. 다시 시작하면 친구와 대화방은 그대로 이어지고, 대화방에 앱을 다시 설치했다는 안내가 나와요. 지난 글과 자료는 돌아오지 않아요.</div>';
const NEWDEV = '<div class="n">휴대폰을 바꿨거나 잃어버렸을 때만 새로 시작해 주세요. 전에 받은 자료는 이 기기로 옮겨지지 않고, 쓰던 다른 기기는 모두 끊겨요. 친구와 대화방은 그대로 이어지고, 대화방에 앱을 다시 설치했다는 안내가 나와요.</div>';
/* 1.9.1 주소에 든 방 초대 링크. 서버에는 lt 칸으로 보냄 (t 칸은 앱이 로그인 표로 늘 덮어씀) · 상태를 묻는 것과 동시에 물어 빨리 보여 줌 */
/* 1.21.0 첫 열쇠 지문(kf): 초대 주소에 방장의 코드 + 공개 열쇠 전체의 지문을 붙여 둠. 들어온 기기가 서버가 준 열쇠와 맞춰 봄.
   지문은 카톡 · QR 로만 가고 서버로는 보내지 않음. 없으면(옛 링크 · 옛 앱) 예전처럼 들어가고 아무 말도 하지 않음 */
const kfM = new Map(), kfH = new Map(), kfFr = () => ((st && st.friends) || []).map(f => f.c), kfIn = (s, t) => { const m = t && /[?&]kf=([A-Za-z0-9_-]{24})(?![A-Za-z0-9_-])/.exec(s); if (m) { if (kfM.size > 50) kfM.clear(); kfM.set(t, m[1]); const h = kfH.get(t); if (K && box && !(h && h.a === K.acc && Date.now() - h.at < 300000)) { if (kfH.size > 50) kfH.clear(); kfH.set(t, { a: K.acc, at: Date.now(), L: Object.keys(box.pins), R: [...new Set([...Object.keys(box.rooms), ...((st && st.rooms) || []).map(g => g.r)])], F: kfFr() }); } } return t; };
/* 링크를 연 그때 이미 알던 사람들: 그 뒤 서버 답으로 막 적힌 사람을 '전부터 알던 사람'으로 치지 않게 */
const kfKnow = t => { const h = kfH.get(t); return h && K && h.a === K.acc ? h.L : Object.keys(box.pins); };
/* 이 기기에서 만들었거나 다른 링크로 들어간 방: 기다리는 다른 링크의 방이 아님 */
const kfRms = t => { const h = kfH.get(t); return h && K && h.a === K.acc && h.R.length ? [...h.R] : st.rooms.map(g => g.r); };   /* 링크를 연 그때 이미 있던 방 */
const kfMade = r => { for (const h of kfH.values()) if (r && !h.R.includes(r)) h.R.push(r); for (const z of box.kfq || []) if (r && z.r !== r && !z.rs.includes(r)) z.rs = [...z.rs, r].slice(-300);
  if (r) for (const p of Object.values(box.pins)) if (p.ko && p.kr === r && !p.km) kfClr(p);   /* 만들었다는 답보다 방이 먼저 보여 멈춘 것 */ };
/* 이 기기에서 내가 연결한 친구 */
const kfPal = c => { for (const h of kfH.values()) if (!h.F.includes(c)) h.F.push(c); for (const z of box.kfq || []) if (z.f && !z.f.includes(c)) z.f = [...z.f, c].slice(-300); };
const kfOf = async (c, pk) => b64u((await sha(te.encode('kf|' + c + '|' + pk))).subarray(0, 18));
const lkUrl = async t => { const k = K, a = st.code, u = 'https://malnmal.com/?vf=' + t; if (!k || !a) return u; if (k.kfc !== a || k.kfp !== k.pk) { k.kf = await kfOf(a, b64u(k.pk)); k.kfc = a; k.kfp = k.pk; } return u + '&kf=' + k.kf; };
/* 1.22.5 서버가 말한 방장(z.o)은 그 사람의 코드와 열쇠가 링크의 확인 표시와 맞을 때만 증명된 것(z.ov). 한번 증명되면 다른 말로 바뀌지 않고, 나중에라도 증명되면 그 사람으로 바로잡음 */
const kfOv = async (z, r, nw) => { const ok = r.o && r.pk && await kfOf(r.o, r.pk) === z.kf; if (ok) { z.o = r.o; z.ov = 1; } else if (!z.ov && (nw || !z.o)) z.o = r.o || ''; };
const kfBad = async (r, t) => { const kf = kfM.get(t); return !!(kf && r.o && r.pk) && await kfOf(r.o, r.pk) !== kf; };
const KXH = '확인 표시가 초대 링크와 달라요', kxOf = L => L.find(f => f.c !== st.code && (box.pins[f.c] || {}).kx);
/* 'ok' 맞음 · 'stop' 처음 만난 사람인데 다름(보내기 멈춤) · 'warn' 전부터 알던 사람인데 다름(알리기만) · '' 볼 것 없음. 맞아도 안전 번호를 '확인한 번호'로 바꾸지 않음 */
async function kfSee(c, kf, had, own) {   /* own(1.22.6): 그 사람 자신의 링크가 확실함(친구 추가). 이미 다른 링크로 멈춰 있던 사람도 자기 링크가 틀린 것을 적어, 남이 확인됐다고 함께 풀리지 않게 */
  const k = K, p = box.pins[c]; if (!kf || c === st.code || !p || !p.pk || p.pk === '-') return ''; const same = await kfOf(c, p.pk) === kf; if (K !== k) return '';
  if (same) { if (p.kx) { kfOff(p, kf); await saveBox(); } return 'ok'; }
  for (const o of p.old) if (await kfOf(c, o) === kf) return 'old';   /* 앱을 다시 깐 것을 이미 알려 줌 */
  if (K !== k || p.ver === p.pk) return ''; if (p.kx) { if (own) { p.kx = kf; p.km = 1; delete p.kr; delete p.ko; await saveBox(); } return 'stop'; } if (had) return 'warn'; p.kx = kf; await saveBox(); return 'stop';
}
const kfSay = (r, c) => { const n = nameOf(c); return ask({ title: n + '님의 ' + KXH, text: n + '님이 앱을 다시 깔았을 수 있어요.\n' + (r === 'stop' ? '새 초대 링크를 부탁해 주세요. 그때까지 이분이 있는 방에는 글을 보내지 않아요.' : '친구 정보에서 안전 번호를 맞춰 보세요.'), ok: '알겠어요', no: false }); };
/* 처음 보는 사람을 적음. 초대 링크에서 받아 둔 확인 표시(kfe, 7일)가 있으면 맞춰 봄 */
async function pin1(c, pk, name) { const e = (box.kfe || {})[c], kf = Array.isArray(e) && Math.abs(Date.now() - e[1]) < 7 * DAY ? e[0] : '', li = e ? null : Object.values(box.kfe || {}).find(x => Array.isArray(x) && x[2] && Math.abs(Date.now() - x[1]) < 7 * DAY), bad = li ? li[0] : kf && await kfOf(c, pk) !== kf ? kf : ''; box.pins[c] = { pk, old: [], ver: '', name, ...(bad ? { kx: bad } : {}) }; if (li) toast(name + '님의 ' + KXH); if (e) delete box.kfe[c]; }
/* 멈춤을 풂. 방 전체를 멈춰 둔 것(kr)이었으면 그 방 때문에 함께 멈춘 사람들도: 표시가 맞는 사람이 나타났으므로 */
const kfClr = p => { p.kx = ''; delete p.kr; delete p.ko; delete p.km; };   /* km(1.22.4): 자기 링크의 확인 표시가 틀려서 멈춘 그 사람 → 같은 방의 다른 사람이 맞았다고 풀지 않음 */
const kfOff = (p, kf) => { const r = p.kr; kfClr(p); if (r) for (const x of Object.values(box.pins)) if (x.kx && x.kr === r && (!x.km || x.kx === kf)) kfClr(x); };
/* 표시가 맞는 사람을 다른 방에서 찾음: 그 링크 때문에 '모르는 방'으로 멈춰 둔 사람들을 풂 */
const kfLoose = kf => { let d = 0; for (const x of Object.values(box.pins)) if (x.kx === kf && x.ko) { kfClr(x); d = 1; } return d; };
const kfMine = async kf => !!(kf && K && st && kf === await kfOf(st.code, b64u(K.pk)));   /* 내가 만든 링크 (서버가 말한 방장이 아니라 이 기기의 내 열쇠로 봄) */
/* 아는 사람이고 확인 표시가 맞으면, 멈춰 둔 것을 풂 (서버에 묻지 않음) → 풀었으면 1 */
async function kfFree(c, kf) { const k = K, p = box.pins[c]; if (!kf || !p || !p.kx || !p.pk || p.pk === '-' || await kfOf(c, p.pk) !== kf || K !== k) return 0; const r0 = p.kr; kfOff(p, kf); await saveBox(); if (K !== k) return 0; if (!r0 || !Object.values(box.pins).some(x => x.kx && x.kr === r0)) toast('확인됐어요. 다시 보낼 수 있어요'); if (view.pg === 'room') paintBar(); return 1; }
/* 1.22.1 방 초대 링크의 확인 표시를 그 방 사람들과 맞춤. 서버가 말하는 방장을 믿지 않음: 표시가 맞는 사람이 방에 있어야 하고, 아무도 없으면 처음 보는 사람 모두에게 보내기를 멈춤
   o: 들어가기 전에 본 방장 · h: 그때 이미 알던 사람들 → [결과, 누구] · null 은 아직 볼 수 없음 */
/* 1.22.3 표시가 맞은 방 하나와 맞은 그 사람만, 기다리는 다른(실패한) 링크로 멈추지 않게. 같은 방의 다른 사람은 맞춰 본 것이 아니므로 친구로 따로 나타나면 그대로 봄 (rh) */
const kfHit = (kf, r, c) => { let d = 0; for (const z of box.kfq || []) if (z.kf !== kf) { if (!(z.rk || []).includes(r)) { z.rk = [...(z.rk || []), r].slice(-50); d = 1; } if (z.o === c && !z.kn) { z.kn = 1; d = 1; } if (!z.h.includes(c)) { z.h = [...z.h, c]; d = 1; } if (!z.rs.includes(r)) { z.rs = [...z.rs, r]; z.rh = [...(z.rh || []), r]; d = 1; } } return d; };
async function kfRoom(g, kf, o, h, ko, ov) {   /* ko: 그 링크의 방인지 모르는 방 · ov: 방장 o 가 증명됨 */
  const k = K; if (await kfMine(kf)) return ['ok', st.code]; if (K !== k) return null; const k1 = ko; if (g.own === st.code) ko = 1;   /* 내 방이라고 하면 풀 단추만 줌 (서버 말이라 그냥 통과시키지는 않음) */ const L = g.mem.filter(m => m.c !== st.code && (box.pins[m.c] || {}).pk && box.pins[m.c].pk !== '-'); if (!kf || !L.length) return null; let hit = '';
  for (const m of L) if (await kfOf(m.c, box.pins[m.c].pk) === kf) { hit = m.c; break; } if (K !== k) return null;
  if (hit) { let d = 0; if (kfHit(kf, g.r, hit)) { await saveBox(); if (K !== k) return null; } for (const m of L) { const p = box.pins[m.c]; if (p.kx && (m.c === hit || (p.kr === g.r && (!p.km || p.kx === kf)))) { kfClr(p); d = 1; } } if (kfLoose(kf)) d = 1; if (d) { await saveBox(); if (K !== k) return null; if (!kxOf(g.mem)) toast('확인됐어요. 다시 보낼 수 있어요'); } return ['ok', hit]; }
  const c0 = [o, g.own].find(c => L.some(m => m.c === c)) || L[0].c; let y = ''; if (h.includes(c0)) { y = await kfSee(c0, kf, 1); if (K !== k) return null; if (y === 'old') return ['old', c0]; }
  let f1 = ''; for (const m of L) { const p = box.pins[m.c]; if (!k1 && p.kx && (p.kx !== kf || (ov && m.c === o)) && p.ver !== p.pk) { if (ov && m.c === o) { p.kx = kf; p.kr = g.r; p.km = 1; if (ko) p.ko = 1; else delete p.ko; f1 = c0; continue; } if ((box.po || verOk(1, 10, 0)) && !(ov && L.some(x => x.c === o))) { p.km = 1; if (p.kx !== kf) { delete p.kr; if (!ko) delete p.ko; } f1 = f1 || m.c; } } if (h.includes(m.c) || p.ver === p.pk) continue; if (!p.kx) { p.kx = kf; p.kr = g.r; if (ko) p.ko = 1; } else if (!ko && p.kx === kf) { if (p.kr || !p.km) p.kr = g.r; delete p.ko; } if (p.kx === kf && ((ov && m.c === o) || (!k1 && (m.c === o || ((box.po || verOk(1, 10, 0)) && !(ov && L.some(x => x.c === o))))))) p.km = 1;   /* 방장을 알려 주는 서버(1.10.0)를 본 적이 있는데 증명된 방장이 없으면 모두. 옛 서버는 정직해도 안 알려 줌 */ f1 = f1 || m.c; if (m.c === c0) f1 = c0; } if (f1) { await saveBox(); return K === k ? ['stop', f1] : null; } return [y, c0];
}
/* 끝난 링크인지: 맞는 사람을 찾았거나, 새로 들어온 바로 그 방에서 다르다고 알렸을 때만. 서버가 말한 방 번호(z.r)는 참고만 함 */
const kfEnd = (z, y, r) => !!y && (/^(ok|old)$/.test(y[0]) || (/^(stop|warn)$/.test(y[0]) && r === z.r && !z.rs.includes(r)));
/* 아직 맞춰 보지 못한 링크들(kfq): 방이 첫 답에 없다가 나중에 와도, 앱이 꺼졌다 켜져도 끝까지 맞춰 봄. 한 시간 안에 까닭 없이 나타난 방과 친구는 서버가 뭐라고 하든 맞춰 봄
   먼저 표시가 맞는 방을 찾음: 있으면 아무도 멈추지 않음. 하나도 안 맞을 때만 멈추고, 맞는 방이 나중에 오면 저절로 풂 */
let kfJ = '', kfR = null;
async function kfPend() { while (kfR) await kfR.catch(() => { }); const p = kfR = kfPen1(); try { await p; } finally { if (kfR === p) kfR = null; } }
async function kfPen1() {
  const k = K, kfL = z => { const hr = Date.now() - z.at < 3600000; return st.rooms.filter(g => g.me !== 'inv' && (g.r === z.r || (!z.rs.includes(g.r) && (hr || (!z.no && g.own === z.o))))); };
  const kfS = z => st.rooms.filter(g => g.me !== 'inv' && (z.rk || []).includes(g.r)).concat(kfL(z));   /* 1.22.4 맞는 사람을 찾을 때만: 다른 링크가 맞은 방도 봄 (두 방장이 같은 방에 있을 수 있음). 멈추는 쪽은 kfL 그대로 */
  if ((box.kfq || []).length > 1) for (const z of [...box.kfq]) { let hit = null; for (const g of kfS(z)) { for (const m of g.mem) { const p = m.c !== st.code && box.pins[m.c]; if (p && p.pk && p.pk !== '-' && await kfOf(m.c, p.pk) === z.kf) { hit = [g.r, m.c]; break; } } if (K !== k) return; if (hit) break; } if (hit && kfHit(z.kf, hit[0], hit[1])) { await saveBox(); if (K !== k) return; } }   /* 1.22.3 먼저 모두 훑어 맞는 방을 찾아 둠 */
  for (const z of [...(box.kfq || [])]) {
    const hr = Date.now() - z.at < 3600000, qt = z.t === kfJ;   /* qt: 지금 들어가는 중 → 멈추기만 하고, 알리기와 지우기는 들어간 뒤에 */
    const L = kfL(z); let end = Date.now() - z.at > 30 * DAY || (z.no && !hr), y1 = null, ht = null;
    if (await kfMine(z.kf)) end = 1; else {
      for (const g of kfS(z)) { for (const m of g.mem) { const p = m.c !== st.code && box.pins[m.c]; if (p && p.pk && p.pk !== '-' && await kfOf(m.c, p.pk) === z.kf) { ht = g; break; } } if (ht) break; } if (K !== k) return;
      if (ht) { await kfRoom(ht, z.kf, z.o, z.h, 0, z.ov); if (K !== k) return; if (!qt) end = 1; }
      else {
        for (const g of L) {
          if ((z.sd || []).includes(g.r)) continue;   /* 한 번 멈춘 방은 다시 멈추지 않음: 그 사이 풀었을 수 있음 */
          const own = g.r === z.r && !z.rs.includes(g.r), x = await kfRoom(g, z.kf, z.o, z.h, own ? 0 : 1, z.ov); if (K !== k) return; if (!x) continue; if (x[0] === 'old') { if (!qt) end = 1; continue; }
          if (x[0] === 'stop') { if (!qt) z.sd = [...(z.sd || []), g.r]; y1 = x; } else if (x[0] === 'warn' && (own || x[1] === z.o) && !z.wn && !y1) y1 = x; if (!qt && kfEnd(z, x, g.r)) end = 1;
        }
        /* 1.22.4 다른 링크가 맞은 방에 이 링크의 방장이라던 사람이 함께 있는데 표시가 다름 */
        for (const g of st.rooms) { const m = z.o && g.me !== 'inv' && (z.rk || []).includes(g.r) && g.mem.find(x => x.c === z.o), p = m && box.pins[z.o]; if (!p || p.kx || z.kn) continue; const had = z.h.includes(z.o), y = await kfSee(z.o, z.kf, had ? 1 : 0); if (K !== k) return; if (y === 'stop') { p.km = 1; p.ko = 1; y1 = y1 || ['stop', z.o]; }   /* 앱을 다시 깐 분일 수도 있어 풀 단추는 줌 */ else if (y === 'warn' && !z.wn && !y1) y1 = ['warn', z.o]; if (y) z.kn = 1; }
        /* 방은 감추고 친구만 보여 줄 때 */
        const old = new Set(st.rooms.filter(g => z.rs.includes(g.r) && !(z.rh || []).includes(g.r)).flatMap(g => g.mem.map(m => m.c))); if (z.f) for (const f of st.friends) { const p = box.pins[f.c]; if (f.st !== 'on' || !p || !p.pk || p.pk === '-' || p.kx || p.ver === p.pk || z.h.includes(f.c) || z.f.includes(f.c) || old.has(f.c) || !(hr || (!z.no && f.c === z.o))) continue; if (await kfOf(f.c, p.pk) === z.kf) continue; if (K !== k) return; p.kx = z.kf; p.ko = 1; y1 = y1 || ['stop', f.c]; }
      }
    }
    if (K !== k) return; if (end) box.kfq = (box.kfq || []).filter(x => x !== z); if (y1 && !qt) z.wn = 1; if (end || y1) { await saveBox(); if (K !== k) return; } if (y1) { if (!qt) toast(nameOf(y1[1]) + '님의 ' + KXH); if (view.pg === 'room') paintBar(); }
  }
}
/* 풀 단추를 보일 사람들: 그 링크의 방인지 몰라서 멈춘 사람 */
const kfOwnL = k => (isG(k) ? ((groupOf(k) || {}).mem || []).map(m => m.c) : [k]).filter(c => { const p = box.pins[c]; return c !== st.code && p && p.kx && p.ko; });
async function kfRe() {
  const k = K, off = () => K !== k || !st || st.cached || st.other || st.closed; if (off()) return;
  for (const z of [...(box.kfq || [])]) if (!z.r) { let r = null; try { r = await H.call({ op: 'peek', lt: z.t }); } catch (e) { } if (off()) return; if (r && gid(r.r)) { z.r = r.r; await kfOv(z, r); if (off()) return; await saveBox(); if (off()) return; } }
  await kfPend();
}
const linkTok = () => kfIn(location.search, (/[?&]vf=(1[A-Za-z0-9]{11})(?![A-Za-z0-9-])/.exec(location.search) || [])[1] || '');
let peekP = null;
const peek1 = (acc, t) => { const x = peekP = { acc, t, at: Date.now(), done: 0 }; x.p = H.call({ op: 'peek', lt: t }).then(r => ({ r }), e => ({ e })).then(r => { x.done = 1; return r; }); return x; };
const INV = '<p class="m" role="status">초대 확인 중…</p>';
/* 1.10.0 초대 링크가 '쓰고 있지 않은 곳'(아이폰은 카톡 링크를 늘 사파리로 엶)에서 열렸을 때: 열쇠는 그대로 두고 들어가기만 하고, 대화는 쓰던 앱에서 이어 가게 함 */
let farT = '', farOn = 0, farI = 0;
const farShow = h => { farOn = 1; if (K) { joinRun = h; view = { tab: 'ch' }; paint(); } else { view.gate = 'far'; q('nav').hidden = q('footer').hidden = true; head('대화방'); body(h); } }, farOk = (k0, ep) => K === k0 && ep === epoch && host && host.isConnected;
const farIn = () => { const w = tabby(); farShow(`<div class="c"><b>대화방에 들어갔어요</b><p>${w ? '이제 <b>홈 화면의 말앤말 앱</b>을 열어 주세요. 대화방 목록에 이 방이 있어요.' : '이제 쓰고 있는 기기에서 대화방을 열어 주세요. 목록에 이 방이 있어요.'}</p>${w ? '<small>초대 링크는 인터넷 창으로 열리지만, 대화는 홈 화면 앱에 모여요.</small>' : ''}</div><button class="t" data-act="farUse">${w ? '홈 화면 앱이 없어요' : '이 기기에서 쓰기'}</button>`); };
async function far(t) {
  const k0 = K, ep = epoch, x = peekP; peekP = null; farT = t; dropVf(); farShow(INV);
  let r = await (x && x.t === t && Date.now() - x.at < 60000 ? x : peek1(K ? K.acc : '', t)).p; peekP = null; if (!farOk(k0, ep) || !farOn) return;
  if (r.e) { farShow(`<div class="c"><b>대화방에 들어가지 못했어요</b><p class="e">${esc(errT(r.e))}</p>${isNet(r.e) ? '<button class="a" data-act="farRe">다시 하기</button>' : ''}</div><button class="t" data-act="farUse">닫기</button>`); return; } r = r.r;
  if (r.r) { farIn(); return; }
  if (await kfBad(r, t)) { if (farOk(k0, ep)) farShow(`<div class="c"><b>${esc(r.name)}님의 ${KXH}</b><p>${esc(r.name)}님이 앱을 다시 깔았을 수 있어요. 새 초대 링크를 부탁해 주세요.</p><p>그래서 이 대화방에는 들어가지 않았어요.</p></div><button class="t" data-act="farUse">닫기</button>`); return; } if (!farOk(k0, ep)) return;
  farShow(`<div class="c"><b>${esc(r.name)}님의 대화방에 들어갈까요?</b><p>지금 ${+r.n}명이 함께하고 있어요. 들어가면 방장 ${esc(r.name)}님과 친구로 연결되거나 친구 요청이 가고, 이 방 사람들에게 내 이름과 얼굴이 보여요.</p><button class="a" data-act="farGo">들어가기</button><small>${tabby() ? '대화는 홈 화면의 말앤말 앱에서 이어져요.' : '대화는 지금 쓰고 있는 기기에서 이어져요.'}</small></div><button class="t" data-act="farUse">들어가지 않기</button>`);
}
async function farGo() {
  const k0 = K, ep = epoch, t = farT; if (!t) return; farShow('<p class="m" role="status">대화방에 들어가는 중…</p>');
  try { await H.call({ op: 'enter', lt: t }); } catch (e) { if (farOk(k0, ep)) farShow(`<div class="c"><b>대화방에 들어가지 못했어요</b><p class="e">${esc(errT(e))}</p><button class="a" data-act="farRe">다시 하기</button></div><button class="t" data-act="farUse">닫기</button>`); return; }
  if (farOk(k0, ep)) farIn();
}
/* 1.18.0 이미 쓰고 있는 회원이 새 기기에서 열었을 때 */
function newDev(ask) { if (!srv19()) { if (ask) pairGo(); else gate('make', farI || 1); return; } if (!ask && phTab()) askTab(); else if (noAsk && !ask) { askShow(`<div class="c"><b>이 기기의 연결이 끊어졌어요</b><p>다시 쓰려면 쓰던 기기에서 한 번 허용하면 돼요.</p><button class="a" data-act="askGo">다시 연결하기</button></div>${askFt()}`); } else askGo(); noAsk = 0; }
let noAsk = 0;
/* 1.19.0 열쇠를 못 꺼낸 횟수. 잠깐 안 되는 것일 수 있어, 세 번 안 되기 전에는 새로 시작하기를 보이지 않음 (누르면 이 기기의 열쇠를 잃음) */
let cfN = 0, cfR = '', chLost = 0;
/* 1.24.1 칩에서 못 꺼낸 횟수: 앱을 켠 한 번에 하나만 셈 ([다시 하기]를 여러 번 눌러도 하나). 저장소가 꽉 차 못 적으면 누른 만큼 셈 */
const chipF = add => { let o = null; try { o = JSON.parse(localStorage.getItem('mnm-cf') || 'null'); if (!add) { if (o) localStorage.removeItem('mnm-cf'); } } catch (e) { } if (!add) { cfR = ''; return cfN = 0; } const p = o && o.r ? o : {}; cfN = Math.max(cfN, +p.n || 0) + (cfR === RUN || p.r === RUN ? 0 : 1); cfR = RUN; try { localStorage.setItem('mnm-cf', JSON.stringify({ n: cfN, r: RUN })); } catch (e) { cfR = ''; } return cfN; };
let stN = 0;   /* 새로 여는 중이면 먼저 열던 것은 잠그지 않고 물러남 */
/* 1.25.0 못 연 까닭 보이기 (여는 화면 · 잠근 대화방이 함께 씀) */
async function openE(e, live) {
  if (e.chip === 'lost') chLost = 1; const n = e.chip && e.chip !== 'none' ? chipF(1) : 0; if (e.chip === 'lost' && !srvV && pre) { await Promise.race([pre.p, wait(3000)]); if (!live()) return; }   /* 서버 판을 알아야 [쓰던 기기에서 허용받기]를 보일 수 있음 */
  clearTimeout(opT); view.gate = ''; q('nav').hidden = true; body(`<div class="c"><p class="e">${esc(errT(e))}</p>${n ? `<p>${dkt() ? '윈도우 비밀번호를 다른 곳에서 바꿨거나 윈도우를 다시 깔면 보관함이 열리지 않을 수 있어요. 컴퓨터를 껐다 켠 뒤 다시 해 보세요.' : '휴대폰을 껐다 켠 뒤 다시 해 보세요.'}</p>` : ''}<button class="a" data-act="retry">다시 하기</button></div>${e.chip === 'lost' && srv19() ? '<div class="c"><small>' + (TCH ? '휴대폰을 새로 바꿨다면' : '컴퓨터를 바꿨거나 다시 깔았다면') + ' 쓰던 기기에서 허용받아 이어서 쓸 수 있어요.</small><button data-act="linkOn">쓰던 기기에서 허용받기</button></div>' : ''}${n > 2 ? `<div class="c"><small>그래도 안 되면 새로 시작할 수 있어요. ${THIS()}의 지난 대화가 지워져요.</small><button class="t" data-act="anew">이 기기에서 새로 시작</button></div>` : ''}`);
}
async function start(force) {
  const my = ++stN; askX(); pairX(); if (dvT) { dvT = 0; dvR = null; }   /* 넘겨받지 않고 그만둠: 적어 둔 연결 번호를 다시 씀 */
  const lt = linkTok(); pz = 0; peekP = null; q('.p').classList.toggle('vr', !!vrK); head(title1()); q('footer').hidden = true; if (lt || vrK) q('nav').hidden = true; else if (navN && !q('nav').hidden) navO(navN.a, /^@me/.test(pend) ? 'me' : ''); body(lt ? INV : ''); clearTimeout(opT); { const e0 = epoch; opT = setTimeout(() => { if (e0 === epoch && !lt && !q('.w').firstChild) body('<p class="m" role="status">여는 중…</p>'); }, 300); }
  try {
    if (vrK && !force && await usedW()) { const y = await folGo(); if (y === 'ok' || y === 'x') return; if (y) { const n = VRNO[y] || VRNO.wait; head('대화방'); body(`<div class="c" role="status"><b>${n[0]}</b><p>${n[1]}</p><button class="a" data-act="retry">다시 하기</button><button data-act="winX">창 닫기</button></div>`); return; } }
    { const e0 = epoch, y = await claim(force === 1); if (e0 !== epoch || !host.isConnected) return; if (!y) { pauseP('다른 창에서 보내는 중이에요'); return; } }
    const acc = await accId(); await purgeLocked(acc); const a = await getA(acc); if (a && a.v >= 2) { ask1(acc); if (lt) peek1(acc, lt); const ep = epoch; let L; if (a.rl && a.cid && !window.KDP_VKEY && !dkt()) throw noChip(); if (a.rl) { if (rlKeep && rlKeep.acc === acc && Date.now() - rlKeep.at < IDLE) L = rlKeep.L.slice(); dropL(); if (!L) { gateR(a); return; } } if (!lt && !vrK) navO(acc, /^@me/.test(pend) ? 'me' : ''); const k1 = await openRooms(a, L, () => my === stN && ep === epoch && host && host.isConnected); chipF(0); chLost = 0; if (my !== stN) { if (K === k1) { K = null; box = null; st = null; } return; } if (ep !== epoch || !host.isConnected) { if (my === stN) lock(); return; } if (my !== stN) return; await enter(); return; }
    if (a) { gate('open', a.pin); ask1(acc); loadPq().catch(() => { }); return; } if (lt) peek1(acc, lt);
    /* 1.1.2 만들기 화면을 바로 보여 주고 서버 확인은 뒤에서 (서버 답을 기다리느라 '여는 중…'이 오래 뜨던 것) */
    const sp = H.call({ op: 'state' }); gate('make', 0);
    let s; try { s = await sp; } catch (e) { return; }   /* 못 물어봐도 만들기에서 다시 알려 줌 */
    if (!host.isConnected || K || view.gate !== 'make') return;
    if (s.closed) { body('<div class="c"><b>이용이 제한된 계정이에요</b><p>문의: help@malnmal.com</p></div>'); return; }
    if (s.reg) { farI = s.lk && s.lk.length ? 2 : 1; if (lt) { await far(lt); return; } if (srv19()) { if (s.dv && !s.nd && !(s.devs || []).some(d => d.id !== s.dv)) gate('make', farI, 1); else newDev(); return; } const c = q('#agree').checked; gate('make', s.lk && s.lk.length ? 2 : 1); q('#agree').checked = c; }
  } catch (e) { if (e.stale || my !== stN) return; await openE(e, () => my === stN && host && host.isConnected); }
}
async function enter() {
  if (K) { const m = /[?&]vf=([A-Za-z0-9-]{10,12})/.exec(location.search); if (m) kfIn(location.search, m[1][0] === '1' ? m[1] : m[1].toUpperCase()); }
  if (!st) st = { friends: [], rooms: [], sent: [], inbox: [], delreq: [], blocked: [], code: '', max: 0, part: 0 };
  const lt = linkTok(); if (lt && K && st.cached && !st.closed && !st.other && linkOk()) { joinRun = INV; paint(); refresh(true); dropVf(); await joinLink(lt); return; }
  if (lt) body(INV); else if (st.cached) { const pk = pend; pend = ''; if (/^@me/.test(pk)) goMe(pk); else if (pk && (isG(pk) ? groupOf(pk) : friendOf(pk))) ACT.room(pk); else { paint(); if (pk) pend = pk; } say2('새로 확인하는 중…'); } else if (view.tab === 'vt' && !VK) paint(); else body('<p class="m" role="status">자료를 확인하는 중…</p>'); await refresh(true); if (pend && K && st && st.code && !st.closed) { const pk = pend; pend = ''; if (/^@me/.test(pk)) goMe(pk); else if (!lt && !view.pg && view.tab === 'ch' && (isG(pk) ? groupOf(pk) : friendOf(pk))) ACT.room(pk); }
  if (K && (box.kfq || []).length) kfRe().catch(() => { });
  if (K && callAble()) { const k0 = K; callMod().then(() => { if (K !== k0) return; fcWeb(1); cvD = ''; cvSay(); if (cvN() === 1 && view.pg === 'friend' && !q('.dlg')) paint(); }).catch(() => { }); } const m = /[?&]vf=([A-Za-z0-9-]{10,12})/.exec(location.search); if (lt && K && st.other) { await far(lt); return; } if (m && K && !st.closed && !st.other) { kfIn(location.search, m[1].toUpperCase()); dropVf(); if (/^1[A-Za-z0-9]{11}$/.test(m[1])) await joinLink(m[1]); else go({ pg: 'code', tab: 'fr', vf: m[1].toUpperCase(), bk: { tab: 'fr' } }); }
}
let joinRun = '';
const dropVf = () => { const u = new URL(location.href); u.searchParams.delete('vf'); u.searchParams.delete('kf'); history.replaceState(history.state, '', u); }, linkOk = () => newSrv() && lkSrv() && !/^1\.[0-4]\.|^1\.5\.0$/.test(st.v);
/* 방 초대 링크로 들어옴: 누구의 방인지 보여 주고 본인이 눌러야 들어감 */
async function joinLink(t) { try { await joinL1(t); } finally { if (kfJ === t) kfJ = ''; } }
async function joinL1(t) {
  const x = peekP, k0 = K; peekP = null; let z = null, kf = '', had0 = 0;
  /* 들어가지 못했다는 창을 띄우기 전에: 그 사이 나타난 방도 맞춰 보게 */
  const free = async n => { kfJ = ''; if (K === k0 && z && !z.r) { if (!n) z.no = 1; await saveBox(); } if (K === k0 && z && st && st.rooms && !st.cached && !st.other) await kfPend(); };
  const drop = async n => { kfJ = ''; if (K !== k0 || !z || (!n && had0)) return; box.kfq = (box.kfq || []).filter(x => x !== z); kfLoose(kf); await saveBox(); };   /* 전에 이미 멈춘 것이 있는 링크는 [취소]로 풀리지 않게 */
  const no = async m => { await free(); return ask({ title: '대화방에 들어가지 못했어요', text: m.replace(/ · /g, '\n'), ok: '닫기', no: false }); }, again = async e => { await free(1); if (await ask({ title: '대화방에 들어가지 못했어요', text: errT(e) + '\n인터넷 연결을 확인하고 다시 눌러 주세요. 초대 링크는 그대로 있어요.', ok: '다시 하기' }) && K === k0) return joinLink(t); }; let r;
  if (!linkOk()) { joinRun = ''; await no('아직 이 초대 링크를 쓸 수 없어요 · 조금 뒤 링크를 다시 눌러 주세요'); return; }
  z = (box.kfq || []).find(x => x.t === t) || null; kf = kfM.get(t) || (z || {}).kf || ''; if (kf && await kfMine(kf)) { if (K !== k0) return; if (z) await drop(1); z = null; kf = ''; } if (K !== k0) return;
  had0 = z && ((z.sd || []).length || z.wn) || Object.values(box.pins).some(p => kf && p.kx === kf) ? 1 : 0; if (kf) { kfJ = t; if (!z) { z = { t, kf, h: kfKnow(t), o: '', at: Date.now(), r: '', rs: kfRms(t), f: (h => h && h.a === K.acc && h.F.length ? [...h.F] : kfFr())(kfH.get(t)), no: 1 }; box.kfq = [...(box.kfq || []), z].slice(-10); await saveBox(); if (K !== k0) return; } }
  try {
    let w = x && x.acc === K.acc && x.t === t && Date.now() - x.at < 60000 ? x : null; if (!w) w = peek1(K.acc, t); peekP = null;
    if (!w.done) { joinRun = INV; paint(); } r = await w.p; if (K !== k0) return; if (r.e && /먼저 만들어/.test(r.e.message)) { w = peek1(K.acc, t); peekP = null; r = await w.p; }
    if (K !== k0) return; joinRun = ''; if (st.other) { await far(t); return; } paint(); if (r.e) throw r.e; r = r.r;
  } catch (e) { joinRun = ''; if (K) await (isNet(e) ? again(e) : no(errT(e))); return; } if (r.r) { if (z) { z.r = r.r; await kfOv(z, r); if (K !== k0) return; await saveBox(); if (K !== k0) return; } if (!groupOf(r.r)) await sync().catch(() => { }); if (K === k0) { if (st.other) farIn(); else { const g = groupOf(r.r), y = (g && z && await kfRoom(g, kf, z.o, z.h, 0, z.ov)) || ['', '']; if (K !== k0) return; if (z && kfEnd(z, y, r.r)) { box.kfq = box.kfq.filter(x => x !== z); saveBox(); } else if (z && y[1]) { z.wn = 1; saveBox(); } kfJ = ''; ACT.room(r.r); if (y[0] === 'stop' || y[0] === 'warn') await kfSay(y[0], y[1]); } } return; }
  if (z) { await kfOv(z, r, 1); if (K !== k0) return; } if (box.pins[r.o]) await kfFree(r.o, kf); if (K !== k0) return; if (kf && !kfKnow(t).includes(r.o) && await kfBad(r, t)) { if (K !== k0) return; await free(); if (K === k0) await ask({ title: r.name + '님의 ' + KXH, text: r.name + '님이 앱을 다시 깔았을 수 있어요.\n새 초대 링크를 부탁해 주세요. 그래서 이 대화방에는 들어가지 않았어요.', ok: '알겠어요', no: false }); return; } if (K !== k0) return;
  if (!await ask({ title: `${r.name}님의 대화방에 들어갈까요?`, text: `지금 ${r.n}명이 함께하고 있어요.\n들어가면 방장 ${r.name}님과 친구로 연결되거나 친구 요청이 가고, 이 방 사람들에게 내 이름과 얼굴이 보여요.`, ok: '들어가기' }) || !K) { await drop(); return; }
  if (K !== k0 || view.run) return; joinRun = '<p class="m" role="status">대화방에 들어가는 중…</p>'; view = { tab: 'ch' }; paint(); let s;
  const had = z ? z.h : kfKnow(t); if (z) { z.at = Date.now(); delete z.no; await saveBox(); if (K !== k0) return; } kfJ = t; let y = ['', '']; try {
  try { s = await H.call({ op: 'enter', lt: t }); } catch (e) { joinRun = ''; if (K !== k0) return; paint(); if (isNet(e)) await again(e); else await no(errT(e)); return; }
  joinRun = ''; if (K !== k0) return; box.rooms[s.made] = box.rooms[s.made] || {}; if (z) z.r = s.made; if (!z || !z.rs.includes(s.made)) kfMade(s.made); if ((box.kfq || []).length) { await saveBox(); if (K !== k0) return; }
  try { await sync(s); } catch (e) { toast(errT(e)); } if (K !== k0) return; if (st.other) { farIn(); return; } const go1 = groupOf(s.made); y = (z && go1 && await kfRoom(go1, kf, z.o, had, 0, z.ov)) || ['', '']; if (K !== k0) return; if (z && kfEnd(z, y, s.made)) { box.kfq = box.kfq.filter(x => x !== z); saveBox(); } else if (z && (box.kfq || []).includes(z)) { kfJ = ''; await kfPend(); if (K !== k0) return; }
  } finally { kfJ = ''; }
  view = { pg: 'room', k: s.made, tab: 'ch', text: '' }; paint(); V.badge(true); if (y[0] === 'stop' || y[0] === 'warn') await kfSay(y[0], y[1]); else toast('대화방에 들어왔어요');
}
/* 초대 링크 보내기: 링크를 먼저 만들어 두고, 고른 바로 그때 카톡을 엶 (늦게 열면 휴대폰이 막음) */
async function linkGo(k) {
  /* 1.10.0 서버에는 한 번만 다녀옴: 갖고 있는 링크는 바로 보여 주고, 없으면 최신 상태 확인을 기다리지 않고 바로 만듦 (만들 때 서버가 최신 상태를 함께 줌) */
  if (linkRun || !st || st.closed) return; let g = groupOf(k), w = box.rooms[k]; if (!g || !w || g.own !== st.code) return;
  if (!g.lk || !w.tok || w.tok.x !== g.lk.x || g.lk.x - Date.now() < DAY) {
    const a = K; linkRun = 1; toast('초대 링크를 만드는 중…'); clearTimeout(tsT); let s;
    try { s = await H.call({ op: 'link', r: k }); } catch (e) { if (K === a) toast(errT(e)); return; } finally { linkRun = 0; } if (!K || K !== a) return;
    keepTok(s, k); g = s.rooms.find(x => x.r === k); w = box.rooms[k]; sync(s).then(() => { if (K === a && !root.querySelector('.dlg')) { if (view.pg === 'room') paintBar(); else if (!view.pg && !typing()) paint(); } }).catch(() => { }); if (!g || !g.lk || !w || !w.tok) { toast('링크를 만들지 못했어요 · 다시 해 주세요'); return; } q('.ts').hidden = true;
  }
  const url = await lkUrl(w.tok.t), out = H.refUrl ? H.refUrl(url) : url, days = Math.max(1, Math.round((g.lk.x - Date.now()) / DAY)), text = '말앤말 대화방에서 같이 공부해요 · 단톡방에 보내면 누구나 이 방에 들어올 수 있어요';
  const how = await ask({ title: '친구를 초대할까요?', text: `단톡방에 보내면 누구나 이 방에 들어올 수 있어요.\n링크로 들어온 분은 나와 친구로 연결돼요.\n${days}일 동안, 이 링크로 ${st.linkMax}명까지 들어올 수 있어요 (한 방은 나까지 ${st.roomMax}명).`, list: [['kakao', '카카오톡으로 보내기'], ['copy', '링크 복사'], ['qr', 'QR 보여 주기']], no: '나중에' }); if (!how) return; inviteAt = Date.now();
  if (how === 'qr') { await showQr('대화방 초대 QR', '친구가 휴대폰 카메라로 비추면 이 대화방으로 들어올 수 있어요.', url); return; }
  if (how === 'kakao') {
    if (!w.kq) { w.kq = 1; saveBox(); if (view.pg === 'room' && view.k === k) { roomHead(); paintLog(); } }
    if (H.invite) { try { if (await H.invite({ url, text, code: w.tok.t }) !== false) return; } catch (e) { } }
    if (navigator.share) { try { await navigator.share({ text, url: out }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  }
  try { await navigator.clipboard.writeText(text + '\n' + out); toast('초대 링크를 복사했어요 · 카톡에 붙여 넣어 주세요'); } catch (e) { toast('링크를 복사하지 못했어요 · QR로 초대해 주세요'); }
}
function keepTok(s, k) { const g = s.rooms.find(x => x.r === k), w = box.rooms[k] = box.rooms[k] || {}; if (s.tok && g && g.lk && w.tok && w.tok.t !== s.tok) { delete w.kh; delete w.kg; delete w.kj; delete w.kq; } if (s.tok && g && g.lk) w.tok = { t: s.tok, x: g.lk.x }; saveBox(); }
/* 라운지에서 바로 초대할 대화방: 아직 아무도 안 들어온 것이 있으면 다시 쓰고, 없을 때만 새로 만듦. 안 되면 '' → 예전처럼 앱 초대 */
let invP = null; const invTok = () => invP || (invP = invTok0().catch(() => '').finally(() => { invP = null; }));
const myRn = () => tx1((((myProf() || {}).n) || st.name || '나') + '님의 대화방', 30), invOk = g => { const w = box.rooms[g.r]; return invR(g) && !!w && !!w.li && !!g.lk && !!w.tok && w.tok.x === g.lk.x && g.lk.x - now1() > 2 * DAY; };
async function invTok0() {
  if (st.cached) await ready(); const old = st.rooms.find(invOk); if (old) { const w = box.rooms[old.r], n = myRn(); if (w.li !== n) { w.t = w.li = n; w.nv = now1(); saveBox(); } return w.tok.t; }
  /* 링크가 끝났거나 아직 아무에게도 안 보낸 빈 방이 있으면 새 방 대신 그 방의 링크만 새로. 보낸 링크가 살아 있으면 끊지 않음 */
  const k0 = K, re = st.rooms.find(g => invR(g) && (!g.lk || ((box.rooms[g.r] || {}).li && !box.rooms[g.r].sn))), s = await H.call(re ? { op: 'link', r: re.r } : { op: 'room', k: hex(rnd(16)), link: 1, x: 0, s: 0, to: [] }), k = re ? re.r : s.made; if (K === k0 && !re) kfMade(k); if (K !== k0 || !k || !s.tok) return '';
  const nm = myRn(); box.rooms[k] = Object.assign(re ? box.rooms[k] || {} : {}, { nick: '', t: nm, d: '', pic: hashN(k, 5), pp: -1, im: '', nv: now1(), li: nm }); delete box.rooms[k].sn; keepTok(s, k); await sync(s); return K === k0 ? s.tok : '';
}
/* 초대 단추가 있는 화면을 열면 미리 준비. 안 되면 조용히 두고 10분 뒤에야 다시 (누를 때는 언제나 바로 함) */
let ipT = 0, ipAt = 0; const ipOk = () => !!K && !!H.appInvite && !!st && !!st.code && !!st.rooms && !st.cached && !st.other && !st.closed && !fol && !vrK && newSrv() && navigator.onLine !== false && !st.rooms.some(invOk);
function invPre() { if (ipT || invP || Date.now() - ipAt < 600000 || !ipOk()) return; ipT = setTimeout(() => { ipT = 0; if (!ipOk() || view.pg || view.run || sending || document.hidden || !['lg', 'fr', 'ch'].includes(view.tab)) return; ipAt = Date.now(); invTok().then(x => { if (x) ipAt = 0; }); }, 700); }
async function showQr(title, text, url) {
  try { await loadJs('vault-qr.js', () => !!window.VaultQR); } catch (e) { toast(errT(e)); return; }
  const p = ask({ title, text, ok: '닫기', no: false }), d = document.createElement('div'); d.className = 'qr'; d.innerHTML = window.VaultQR(url); d.setAttribute('role', 'img'); d.setAttribute('aria-label', title); q('.dlg form p').after(d); await p;
}
/* 내 파일을 자료함에 바로 담기: 서버로 보내지 않고 이 기기에서 잠가 둠 */
async function putOwn(F) {
  const k = K, ep = epoch, fd = view.folder || '', live = () => ep === epoch && K === k && !!VK; let n = 0; say2('담는 중…');
  try {
    for (const f of F) try {
      const x = await prep(f); if (!live()) return; if (!x) continue; if (x.blob.size > maxOf(x)) throw new Error(`한 파일은 ${maxOf(x) / 1048576}MB까지 담을 수 있어요 (${x.name})`);
      const id = 'm' + hex(rnd(16)), fk = rnd(32), key = await aes(fk), P = st.part || 2097152, c = Math.ceil(x.blob.size / P), parts = []; if (!c) throw new Error('빈 파일이에요 (' + x.name + ')');
      for (let i = 0; i < c; i++) parts.push(await seal(key, new Uint8Array(await x.blob.slice(i * P, (i + 1) * P).arrayBuffer()), `part|${id}|${i}|${c}`)); if (!live()) return; const at = Date.now();
      await saveItem({ id, room: '', f: 'own', name: '', at, va: now1(), kind: x.kind, fn: x.name.slice(0, 120), mime: x.mime, text: '', size: x.blob.size, sec: x.sec || 0, n: c, dl: 1, fk: b64(fk), mine: 1, v: 1, h: 1, sn: 1, folder: fd, rd: 1, rs: 1, dr: 0, ex: 0 }, parts); fk.fill(0); n++;
    } catch (e) { if (!live()) return; toast(errT(e)); }
  } finally { if (K === k) say2(''); }
  if (live() && !view.pg && view.tab === 'vt') paint(); if (n && K === k) toast(n > 1 ? `${n}개를 자료함에 담았어요` : '자료함에 담았어요');
}
/* 받을 곳 고르기 (일반 파일만) → { to: 'v' 자료함 · 'p' 휴대폰 · 'b' 둘 다, fd: 폴더, ck: 다시 묻지 않기 } */
function where() {
  return new Promise(ok => {
    const d = document.createElement('div'); d.className = 'dlg bt'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', '어디에 받을까요?');
    d.innerHTML = `<div class="c"><h2 style="font-size:var(--t3,19px)">어디에 받을까요?</h2>${[['v', '자료함에', '앱 안에서만 열려요 · 암호화돼 있어요'], ['p', '휴대폰에', '휴대폰 파일로 저장해요 · 지워도 흔적이 남을 수 있어요'], ['b', '둘 다', '자료함에 두고 휴대폰에도 저장해요']].map(x => `<button type="button" class="wo" data-to="${esc(x[0])}"><b>${x[1]}</b>${x[2] ? `<small>${x[2]}</small>` : ''}</button>`).join('')}
    <label class="r"><span>넣을 폴더</span><select class="g" style="width:auto" aria-label="넣을 폴더"><option value="">받은 대화방</option>${box.folders.map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></label><label class="x"><input type="checkbox" data-ck><span>다음부터 묻지 않기 (이 대화방에서)</span></label>
    <small>휴대폰에 받으면 ${isIos() ? '저장할 폴더를 고를 수 있어요' : '다운로드 폴더에 들어가요'}</small><button type="button" data-no>취소</button></div>`;
    const prev = root.activeElement, end = v => { d.remove(); if (prev && prev.isConnected) prev.focus(); ok(v); }; d.querySelector('[data-no]').onclick = () => end(null); d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    d.querySelectorAll('[data-to]').forEach(b => { b.onclick = () => end({ to: b.dataset.to, fd: d.querySelector('select').value, ck: d.querySelector('[data-ck]').checked }); }); q('.p').appendChild(d); d.querySelector('[data-to]').focus();
  });
}
const txKeep = o => { const at = Date.now(); return saveItem({ id: 'm' + hex(rnd(16)), room: '', f: 'own', name: '', at, va: now1(), kind: 'text', fn: '', mime: '', text: o.text, size: 0, sec: 0, n: 0, dl: 1, mine: 1, v: 1, h: 1, sn: 1, folder: '', rd: 1, rs: 1, dr: 0, ex: 0 }, []); };
async function keepV(v, fd) {
  if (!K.vpk) { go({ tab: 'vt', keep: v, fd, ret: view }); toast('자료함 비밀번호를 먼저 만들어 주세요'); return; }
  const o = items.get(v); if (!o) return;
  if (isN(o.room)) { const k0 = K, at = Date.now(); if (o.kind === 'text') await txKeep(o); else { try { const b = await openData(o), id = 'm' + hex(rnd(16)), f = rnd(32), key = await aes(f), P = st.part || 2097152, n = Math.ceil(b.size / P), parts = []; for (let i = 0; i < n; i++) parts.push(await seal(key, new Uint8Array(await b.slice(i * P, (i + 1) * P).arrayBuffer()), `part|${id}|${i}|${n}`)); if (K !== k0 || !K.vpk) return; await saveItem({ id, room: '', f: 'own', name: '', at, va: now1(), kind: o.kind, fn: o.fn, mime: o.mime, text: '', size: b.size, sec: o.sec || 0, n, dl: 1, fk: b64(f), mine: 1, v: 1, h: 1, sn: 1, folder: fd && box.folders.some(x => x.id === fd) ? fd : '', rd: 1, rs: 1, dr: 0, ex: 0 }, parts); f.fill(0); } catch (e) { if (K === k0) toast(errT(e)); return; } } if (K === k0) toast('자료함에 담았어요 · 여기에도 그대로 있어요'); return; }
  if (cpAble(o)) { if ((box.tb || {})[cpId(v)] > 0) await vdSay([cpId(v)], 1); if (await vCopy(o)) toast('내 자료함에 넣었어요'); return; } o.v = 1; o.va = now1(); if ((box.tb || {})[v] > 0) vdSay([v], 1); if (fd && box.folders.some(f => f.id === fd)) o.folder = fd;
  if (K.lid) { const k = keyOf(o), was = !o.h, bk = view.bk; o.h = 1; keepRef(o); await saveBox(); await saveItem(o); if (was) await note(k, movedT(o)); if (view.pg === 'item' && view.id === v) go(bk || { tab: 'ch' }); } else await saveItem(o);   /* 담는 순간 공부방에서는 빠짐 */
  if (view.pg === 'room') paintLog(); else paint(); toast(sec(o) && !o.mine ? '자료함에 다운받았어요 · 대화방이 없어지면 함께 사라져요' : '자료함에 다운받았어요');
}
/* 휴대폰 파일로 내보내는 길은 여기 하나뿐: 보안 파일은 여기서 막힘 */
async function toPhone(o) {
  if (!o || !o.dl) { toast('보안 파일은 휴대폰에 저장할 수 없어요'); return false; }
  const b = o.kind === 'text' ? new Blob([o.text], { type: 'text/plain;charset=utf-8' }) : await openData(o), nm = (o.fn || '글.txt').replace(/[\/\\:*?"<>|]/g, '_');
  /* 아이폰: 공유 창의 '파일에 저장'에서 폴더를 고름 */
  if (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)) try { const F = new File([b], nm, { type: b.type }); if (navigator.canShare && navigator.canShare({ files: [F] })) { await navigator.share({ files: [F] }); read(o); return true; } } catch (e) { if (e && e.name === 'AbortError') return false; }
  const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = nm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); read(o); return true;
}
/* 글을 적는 중에는 화면을 다시 그리지 않음 */
/* 저절로 하는 확인이 끊기면 (화면을 다시 켠 직후 등) 알림 없이 다시 이음. 오래 안 되면 한 줄로만 알림 */
let rfN = 0, rfT = 0, rfS = 0;
function rfAgain() {
  clearTimeout(rfT); rfN++; if (rfN > 2) { rfS = 1; say2(navigator.onLine === false ? '인터넷이 끊겨 있어요 · 이어지면 바로 새로 받아요' : '서버에 다시 잇는 중…'); }
  rfT = setTimeout(() => { if (K && host && host.isConnected && !document.hidden) refresh(); }, Math.min(20000, 1500 * 2 ** (rfN - 1)));
}
async function refresh(first) {
  const had = st && st.cached, at = pre && pre.at; try { await sync(first ? await takePre() : undefined); if (had) first = false; clearTimeout(rfT); rfN = 0; if (rfS) { rfS = 0; say2(rcvOf()); } } catch (e) { if (!rfS) say2(''); if (first && K && !(st && st.code)) { body(`<div class="c"><p class="e">${esc(errT(e))}</p><button data-act="again">다시 하기</button></div>`); return; } if (K && isNet(e)) { rfAgain(); return; } toast(errT(e)); return; }
  if (!st) return; if (K && !st.closed && view.pg === 'room') { roomHead(); paintLog(); paintBar(); } else if (K && !st.closed && view.pg === 'mem') memUp(); else if (K && !st.closed && view.pg === 'friend') frUp();
  else if (K && !st.closed && !first && held()) dnW = 1; else if (K && (st.closed || first || !view.pg)) { if (first || st.closed || !typing() || (view.tab === 'vt' && !VK && (vmOld() || vMe() || (K.lid && (lkRow(K.lid) || {}).off)))) paint(); }
  if (K && st && !st.closed && !st.other) { badgeSt(); if (verOk(1, 9, 2) && (st.rooms.some(g => g.s) || (verOk(1, 10, 0) && (sigK !== K || sigL !== ls || !liveOn())))) sigGet(); } else V.badge(true);
  if (first !== undefined && at && Date.now() - at > 15000 && K) refresh();   /* 미리 받아 둔 답이 조금 지났으면 한 번 더 확인 */
}
/* 지우기 요청: 누르면 바로 표시를 바꾸고 서버에는 뒤에서 알림. 안 되면 되돌림 */
async function delAsk(v) {
  const k = K, o = items.get(v); if (!k || !o || !st || delRun.has(v)) return; delRun.add(v);
  const T = sentTo(o), was = T.map(x => [x.dr, x.st, x.da]), show = () => { if (K !== k) return; if (view.pg === 'room') paintLog(); else if (!typing()) paint(); };
  T.forEach(x => { if (x.st === 'on' || x.st === 'up') { if (x.got) x.dr = x.dr || Date.now() + (st.off || 0); else x.st = 'gone'; } }); show(); toast('지우기를 요청했어요');
  try { const s = await H.call({ op: 'delreq', id: v }); if (K === k) { await sync(s); show(); } }
  catch (e) { if (K === k) { T.forEach((x, i) => { [x.dr, x.st, x.da] = was[i]; }); show(); toast('지우기 요청을 보내지 못했어요 · ' + errT(e)); } } finally { delRun.delete(v); }
}
const delRun = new Set(), ansd = new Set(), WHY = ['음란물', '아동·청소년 성착취물', '불법 촬영물 및 불법 자료', '욕설·괴롭힘', '광고·사기', '기타'];
/* 서버를 기다리는 일이 0.4초를 넘으면 하는 중이라고 알림 */
async function act(fn, done) { if (view.run) return; view.run = 1; const w = view; let on = 0; const tm = setTimeout(() => { if (K) { on = 1; toast('처리하는 중…'); clearTimeout(tsT); } }, 400); try { await ready(); const r = await fn(); if (r && r.v) await sync(r); if (K) { paint(); const m = typeof done === 'function' ? done() : done; if (m) toast(m); else if (on) q('.ts').hidden = true; } } catch (e) { on = 0; toast(errT(e)); } finally { clearTimeout(tm); w.run = 0; if (on && !done && root) q('.ts').hidden = true; } V.badge(true); }

const EMO = '😀 😄 😂 🤣 😊 😍 😘 😎 🤔 😅 😭 😢 😡 😴 😱 🥳 👍 👎 👌 👏 🙏 💪 🤝 👋 ❤️ 💕 🔥 ✨ 🎉 💯 ✅ ❌ ✈️ 🏗️ ☕ 🍚 📚 📎 ⏰ 🌏'.split(' ');
/* 저절로 다시 그려도 되는 화면 */
const PRVT = () => '읽음 · 접속' + (st.kn ? ' · 촌수' : faOn() ? '' : ' 표시') + (faOn() ? ' · 친구 추가' : '');
const calm = () => !view.pg || ['set', 'sec', 'dev', 'noti', 'look', 'about', 'prv'].includes(view.pg);
const NCT = `켜면\n말앤말을 보고 있을 때만 이 방의 전화가 울려요. 앱을 닫아 두면 벨이 울리지 않고, 전화가 왔었는지 나중에도 알 수 없어요.\n\n끄면\n앱을 닫아 두어도 벨이 울려요. 이때는 휴대폰을 깨우려고 구글이나 애플의 알림을 거쳐요. 누가 걸었는지와 통화 내용은 알려 주지 않지만, 알림이 간 시각은 그 회사가 알 수 있어요.\n\n켜든 끄든\n이 방의 전화는 말앤말 대화방 서버에 기록을 남기지 않아요.`;
const ACT = {
  /* 앱(말앤말) 초대: 앱 첫 화면의 카카오톡 초대를 그대로 씀. 없거나 안 되면 공유 창 → 주소 복사 */
  appInv: async () => {
    if (view.iv) return; const k0 = K, w0 = view; w0.iv = 1; toast('카카오톡을 여는 중…'); clearTimeout(tsT); let tk = ''; try { tk = st && st.code && !st.other && !st.closed && newSrv() ? await invTok() : ''; } finally { w0.iv = 0; tsT = setTimeout(() => { if (root) q('.ts').hidden = true; }, 2500); } if (K !== k0) return; if (tk) { const g = st.rooms.find(g => (box.rooms[g.r] || {}).tok && box.rooms[g.r].tok.t === tk); if (g) { box.rooms[g.r].sn = now1(); saveBox(); invPg(g.r); } } const url = tk ? await lkUrl(tk) : 'https://malnmal.com/', text = tk ? '말앤말 대화방에서 같이 이야기해요' : '말앤말에서 함께 공부해요'; if (tk) inviteAt = Date.now();
    if (H.appInvite) { try { if (await H.appInvite(tk ? { url } : undefined) !== false) return; } catch (e) { } }
    if (navigator.share) { try { await navigator.share({ text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text + '\n' + url); toast('주소를 복사했어요 · 카톡에 붙여 넣어 주세요'); } catch (e) { toast('초대를 열지 못했어요 · 다시 눌러 주세요'); }
  },
  close: () => endThen(() => V.close()), hereW: () => start(pz === 2 ? 1 : 0), retry: () => start(), again: () => enter(),
  han() {
    hanOn = !hanOn; const L = [...root.querySelectorAll('.pwi')], f = hanE && hanE.isConnected ? hanE : L[0];
    root.querySelectorAll('.hb').forEach(b => { b.setAttribute('aria-checked', hanOn); }); L.forEach(e => { const n = pwSwap(e, e === f); if (e === f) hanE = n; }); kvSet(); psSet();
  },
  back: () => go(view.bk || (view.tab === 'vt' && (view.folder || view.rk) ? { tab: 'vt', vm: view.vm } : { tab: view.tab || 'ch' })),
  farGo: () => farGo(), farRe: () => far(farT), farUse: () => { farOn = 0; farT = ''; if (K) { joinRun = ''; paint(); } else newDev(); },
  tab: v => { if (!K || !st) { V.open(v); return; } unr = 0; if (farOn) { farOn = 0; farT = joinRun = ''; } lost = []; go({ tab: v }); refresh(); }, set: () => { if (!K || !st) { V.open('me'); return; } if (view.pg !== 'set') go({ pg: 'set', tab: 'me', bk: view }); },
  /* 친구에게 말 걸기: 이미 둘이 쓰는 방이 있으면 가장 최근 방을 엶 */
  talk: v => { const D = duoOf(v); if (!D.length) return ACT.room(v); const wt = k => st.rooms.some(g => g.r === k && g.mem.some(m => m.c === v && m.w)), L = rooms().filter(x => (x.k === v && inRoom(v).length) || D.includes(x.k)), x = L.find(x => !wt(x.k)) || L[0]; return ACT.room(x ? x.k : D[0]); },   /* 상대가 아직 안 들어온 방은 다른 방이 없을 때만 */
  shsNo: () => { const x = shX; if (x && x.to) { x.s = '그만두는 중'; x.p = 0; x.stop = 'x'; shOff(x, 'x'); if (shX === x) shsUp(x); } },
  shGo: async k => { const x = shX; if (!x || x.at !== 'pick' || !shTo(k)) return; if (x.id && shOk1(x, k)) { toast('이 대화방에는 이미 보냈어요'); return; } if (x.was) { if (await ask({ title: `'${roomName(k, 1)}'에 보낼까요?`, text: shNm(x), ok: '보내기' }) && shX === x && x.at === 'pick' && view.pg === 'shr') { x.to = [k]; x.stop = ''; x.at = 'wait'; shTick(); } return; } x.k = k; x.at = 'open'; go({ pg: 'room', k, tab: 'ch', text: '' }); shTick(); },
  shNew: async () => { const x = shX; if (!x || x.at !== 'pick') return; const a = await ask({ title: '무엇을 만들까요?', list: [['n', '나와의 대화'], ['r', '새 대화방']] }); if (!a || shX !== x || view.pg !== 'shr') return; x.at = 'make'; if (a === 'n') ACT.myNew(); else { ACT.newRoom(); if (view.pg !== 'new') x.at = 'pick'; } },
  myNew: () => go({ pg: 'myn', tab: 'ch', bk: view.pg || view.tab !== 'vt' ? { tab: 'ch' } : view }),
  myS: v => { view.sv = v; root.querySelectorAll('[data-act=myS]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); const b = q('#mng'); if (b) b.disabled = false; },
  myOpen: async () => { const L = myL(), w = view; if (!L.length) { ACT.myNew(); return; } if (L.length === 1) { ACT.room(L[0]); return; } const k = await ask({ title: '나와의 대화', list: [...L.map(k => [k, (isMs(k) ? '🔒 ' : '') + myNm(k)]), ['+', '＋ 새로 만들기']] }); if (!k || !K || view !== w) return; if (k === '+') ACT.myNew(); else ACT.room(k); },
  /* 다른 방의 글 · 자료는 한 벌 더 넣고, 나와의 대화끼리는 옮김 */
  toN: async v => {
    const o = items.get(v), k0 = K, w = view; if (!o || !shOk(o)) return; const fr = keyOf(o), mv = isN(fr), L = myL().filter(k => k !== fr && !(vrK && isMs(k)));
    if (!L.length && vrK) { toast('대화방 목록이 있는 창에서 나와의 대화를 먼저 만들어 주세요'); return; }
    if (!L.length) { if (await ask({ title: mv ? '옮길 다른 나와의 대화가 없어요' : '나와의 대화가 아직 없어요', text: '먼저 하나 만들까요?', ok: '만들기' }) && K === k0 && view === w) ACT.myNew(); return; }
    const k = L.length === 1 && !mv ? L[0] : await ask({ title: mv ? '어디로 옮길까요?' : '어디에 넣을까요?', text: titleOf(o).slice(0, 60), list: L.map(k => [k, (isMs(k) ? '🔒 ' : '') + myNm(k)]) }); if (!k || K !== k0 || !items.has(v)) return;
    try { const x = { kind: o.kind, text: o.text, name: o.fn, mime: o.mime, sec: o.sec, xt: xtFw(o) }; if (o.kind !== 'text') x.blob = await openData(o); if (K !== k0) return; await myPut(k, x, mv ? { at: o.at, ...(o.ed ? { ed: o.ed } : {}) } : null); if (K !== k0) return; if (mv) { await dropItem(v); leave(); } toast(`'${myNm(k)}'에 ${mv ? '옮겼어요' : '넣었어요'}`); } catch (e) { if (K === k0) toast(errT(e)); }
  },
  room: v => { if (isN(v)) { go({ pg: 'room', k: v, tab: 'ch', text: '', ...(view.pg === 'arc' ? { bk: { pg: 'arc', qt: view.qt, tab: 'ch', bk: view.bk } } : {}) }); return; } if (!isG(v) && friendOf(v) && !box.open[v]) { box.open[v] = Date.now(); saveBox(); } if (box.rsf && box.rsf[v] && friendOf(v)) { const at = box.rsf[v]; delete box.rsf[v]; saveBox(); note(v, oldX(), at).then(() => { if (view.pg === 'room' && view.k === v) paintLog(); }).catch(() => { }); } const g = isG(v) && groupOf(v), nw = g && g.me === 'inv' && !st.other, A = secLk(v) ? [] : inRoom(v), i = A.findIndex(o => !o.mine && !o.sn && o.kind !== 'sys' && !hid(o)); if (umk(v)) { delete box.um[v]; saveBox(); } go({ pg: 'room', k: v, tab: 'ch', text: '', ...(view.pg === 'arc' ? { bk: { pg: 'arc', qt: view.qt, tab: 'ch', bk: view.bk } } : {}), ...(i > 0 ? { un: A[i].id, max: Math.max(LOG_N, A.length - i + 5) } : {}) }); const ue = i > 0 && q('#log .un'); if (ue) { const m = q('main'), y = ue.getBoundingClientRect().top - m.getBoundingClientRect().top - (q('#dq') ? q('#dq').offsetHeight : 0) - 12; if (y < 0) m.scrollTop += y; dnB(); } (nw ? (kfMade(v), H.call({ op: 'join', r: v })).catch(() => { }) : Promise.resolve()).then(() => { if (K) refresh(); }); },
  older: () => { const m = q('main'), h = m.scrollHeight; view.max = (view.max || LOG_N) + LOG_N; paintLog(); m.scrollTop = m.scrollHeight - h; },
  info: () => go({ pg: 'info', k: view.k, bk: view }), mem: () => go({ pg: 'mem', k: view.k, bk: view }), inf1: () => ACT.info(), all: v => { const [k, at] = v.split('|'); go({ pg: 'all', k, at, bk: view }); }, allT: v => { view.at = v; paint(); q('main').scrollTop = 0; }, item: v => go({ pg: 'item', id: v, bk: view }), friend: v => go({ pg: 'friend', c: v, bk: view }),
  newRoom: () => { if (!newSrv()) { toast('방 만들기는 지금 준비 중이에요 · 조금 뒤 다시 눌러 주세요'); return; } go({ pg: 'new', tab: 'ch', s1: st.friends.some(f => f.st === 'on') ? 1 : 0, sel: [], pic: -1, im: '', bk: { tab: 'ch' } }); },
  pic: v => { view.pic = +v; view.im = ''; const u = q('.pcu'); if (u && u.classList.contains('on')) { u.classList.remove('on'); u.querySelector('img').outerHTML = `<span>${ic('pic')}</span>`; } root.querySelectorAll('.pcs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); }, linkGo: v => linkGo(v),
  unlink: async v => { if (await ask({ title: '초대 링크를 끊을까요?', text: '보낸 링크로는 더 들어올 수 없어요. 이미 들어온 분은 그대로 있고, 새 링크는 언제든 다시 만들 수 있어요.', ok: '끊기' })) { if (box.rooms[v]) delete box.rooms[v].tok; act(() => H.call({ op: 'unlink', r: v }), '초대 링크를 끊었어요'); } },
  rt: v => { view.rt = v; paint(); }, sort: async () => { const v = await ask({ title: '순서', list: SORT, cur: SORT.some(x => x[0] === box.sort) ? box.sort : 'at' }); if (v) { box.sort = v; await saveBox(); paint(); } },
  lostX: () => { lost = []; paint(); },
  bigGo: v => bigDo(v, 1).catch(e => toast(errT(e))), bigNo: v => bigDo(v, 0).catch(e => toast(errT(e))),
  badX: async () => { const L = Object.keys(bad).filter(id => bad[id].why); if (!L.length || !await ask({ title: `열 수 없는 자료 ${L.length}개를 지울까요?`, text: '손상됐거나 보낸 분을 확인할 수 없는 자료예요. 꼭 필요한 자료면 보낸 분에게 다시 보내 달라고 해 주세요.', ok: '지우기' })) return; for (const id of L) { delete bad[id]; doneQ.add(id); got(id); } paint(); },
  fltOn: () => { view.q = view.q == null ? '' : null; paint(); const e = q('#flt'); if (e) e.focus(); },
  rmenu: async v => {
    if (isN(v)) { const a = await ask({ title: myNm(v), list: [!inArc(v) && ['pfT', pfd(v) ? '위에 고정 풀기' : '위에 고정'], ['arc', inArc(v) ? '보관함에서 꺼내기' : '보관하기'], ['nick', '이름 바꾸기'], ['rdel', '지우기']].filter(Boolean) }); if (a) ACT[a](v); return; }
    const g = isG(v) && groupOf(v), own = g && g.own === st.code && !st.other && newSrv(), dead = isG(v) ? !g : !friendOf(v);
    const a = await ask({ title: roomName(v, 1), list: [!isInv(v) && !inArc(v) && ['pfT', pfd(v) ? '위에 고정 풀기' : '위에 고정'], !isInv(v) && ['umT', unN(v) || umk(v) ? '읽음으로 표시' : '안 읽음으로 표시'], winOk(v) && ['winO', '새 창으로 열기'], alSrv() ? ['lvAsk', '알림 정하기 · ' + LV[lvOf(v)]] : ['mute', muted(v) ? '알림 켜기' : '알림 끄기'], !isInv(v) && ['arc', inArc(v) ? '보관함에서 꺼내기' : '보관하기'], !dead && ['nick', canRn(v) ? '이름 · 사진 바꾸기' : '이름 바꾸기'], !dead && !isInv(v) && (g ? ['invGo', '친구 초대'] : ['frInv', '대화방에 초대']), own && g.lk && ['unlink', '초대 링크 끊기'], !(g && st.other) && ['out', dead ? '대화방 지우기' : '나가기']].filter(Boolean) });
    if (a === 'mute') ACT.mute(v); else if (a === 'out') ACT.rdel(v); else if (a) ACT[a](v);
  },
  code: () => go({ pg: 'code', tab: 'me', bk: { pg: 'set', tab: 'me' } }), fo: v => { view.fo = v; paint(); },
  frMenu: async v => { const a = await ask({ title: nameOf(v), list: [['talk', '대화하기'], ...(callAble() && callSee(v) ? [['call', '전화 걸기'], ...(verOk(1, 10, 0) && cvN() === 1 ? [['callS', '비공개 전화 걸기']] : [])] : []), ['frInv', '대화방에 초대'], ['friend', '친구 정보 · 안전 번호'], ['cut', '친구 끊기'], ['block', '차단']] }); if (a) ACT[a](v); },
  reask: async () => { box.dlw = {}; await saveBox(); paint(); toast('이제 받을 때마다 다시 물어봐요'); },
  vm: v => { view.vm = v; view.sel = null; paint(); }, rk: v => go({ tab: 'vt', rk: v, vm: 'room' }),
  invite: () => go({ pg: 'pick', k: view.k, sel: [], bk: view }),
  /* 1.18.9 말앤말 친구 초대. 창 안에서 고르는 것은 NEED 를 거치지 않으므로 여기서 이 기기인지 봄 */
  invGo: async v => {
    const k = v || view.k, w = view, g = isG(k) && groupOf(k); if (st.closed || (st.other && !await mine1()) || (isG(k) ? !g || g.me === 'inv' : !friendOf(k))) return;
    if (g && g.own === st.code && newSrv()) { const a = await ask({ title: '친구 초대', list: [['app', '말앤말 친구', '이미 연결된 친구를 골라 바로 초대해요', 0, ic('addF')], ['kakao', '카카오톡 · 단톡방 · 링크', '말앤말이 없는 친구에게 초대장을 보내요', 0, KKB]], no: '나중에' }); if (!a || view !== w) return; if (a === 'kakao') { await linkGo(k); return; } }
    go({ pg: 'pick', k, sel: [], bk: w, tab: w.tab });
  },
  frInv: async v => { const w = view; if (!friendOf(v) || (st.other && !await mine1())) return; go({ pg: 'toR', sel: [v], bk: w, tab: w.tab }); },
  frPick: async () => { const w = view; if (st.other && !await mine1()) return; go({ pg: 'pick', sel: [], bk: w, tab: w.tab }); },
  toNext: () => { if (view.sel.length) go({ pg: 'toR', sel: [...view.sel], bk: view, tab: view.tab }); },
  toNew: () => { if (!newSrv()) { toast('방 만들기는 지금 준비 중이에요 · 조금 뒤 다시 눌러 주세요'); return; } go({ pg: 'new', tab: view.tab || 'ch', s1: 0, sel: [...view.sel], pic: -1, im: '', bk: view }); },
  secNew: async v => {
    const k = v || view.k, w = view; if (st.closed || (st.other && !await mine1()) || !sbOn(k) || view !== w) return;
    const L = sbL(k), sel = L.filter(m => friendOf(m.c) && m.ok !== 0 && m.ok !== false).map(m => m.c), no = L.filter(m => !sel.includes(m.c)).map(m => m.name || nameOf(m.c)), old = sbHas(L.map(m => m.c))[0];
    if (old) { const a = await ask({ title: '이미 있어요', text: `${L.length > 1 ? '이 사람들과' : '이 친구와'} 쓰는 보안 대화방이 있어요.`, list: [['open', '그 방 열기'], ['new', '하나 더 만들기']], no: '닫기' }); if (!a || !K || view !== w) return; if (a === 'open') { ACT.room(old); return; } }
    go({ pg: 'new', tab: w.tab || 'ch', s1: 0, sel, sr: 1, sb: { k, no }, pic: -1, im: '', bk: w });
  },
  toGo: async v => {
    const w = view, g = groupOf(v), S = g ? w.sel.filter(c => friendOf(c) && !g.mem.some(m => m.c === c)) : []; if (!S.length) return;
    if (!await ask({ title: `'${roomName(v, 1)}'에 초대할까요?`, text: `${nmL(S.map(nameOf), 4)}님을 초대해요.\n지난 대화는 보이지 않고, 지금부터 쓰는 글이 보여요.`, ok: '초대하기' }) || view !== w) return;
    act(async () => { const s = await H.call({ op: 'inv', r: v, to: S }); view = { pg: 'room', k: v, tab: 'ch', text: '' }; return s; }, '초대했어요');
  },
  /* 라운지 [친구 초대]: 연결된 친구가 있으면 누구를 부를지 먼저 물음 */
  invAsk: async () => { const w = view, a = st.friends.some(f => f.st === 'on') ? await ask({ title: '누구를 초대할까요?', list: [['app', '말앤말 친구', '이미 연결된 친구를 대화방에 초대해요', 0, ic('addF')], ['kakao', '카카오톡 친구', '카카오톡으로 초대장을 보내요', 0, KKB]], no: '나중에' }) : 'kakao'; if (!a || view !== w) return; return a === 'app' ? ACT.frPick() : ACT.appInv(); },
  invSk: () => go({ pg: 'room', k: view.k, tab: 'ch', text: '' }),
  rnOn: () => { view.rnm = 1; paint(); foc1(q('#rn')); },
  pickOne: v => { view.sel = view.sel.includes(v) ? view.sel.filter(x => x !== v) : [...view.sel, v]; if (q('#pkg')) pkSet(); else paint(); },
  fso: async v => { box.fso = v; paint(); q('main').scrollTop = 0; await saveBox(); },
  pkNext: () => { const w = Object.assign({}, view, { s1: 0, q: null }); w.bk = view; go(w); }, pkBack: () => go(Object.assign({}, view, { s1: 1, q: null, bk: { tab: 'ch' } })),
  pfT: async v => { box.pf = box.pf || {}; const on = !pfd(v); if (on) box.pf[v] = now1(); else delete box.pf[v]; await saveBox(); if (!K) return; paint(); toast(on ? '목록 맨 위에 고정했어요' : '고정을 풀었어요'); },
  umT: async v => { if (unN(v) || umk(v)) { if (!await seeAll(v) && K) toast('이 방은 열면 읽음으로 바뀌어요'); } else (box.um = box.um || {})[v] = now1(); if (!K) return; await saveBox(); if (!K) return; paint(); V.badge(true); },
  leOn: () => { unr = 0; view.le = []; view.q = null; paint(); }, leX: () => { view.le = null; paint(); }, leT: v => { const L = view.le; if (!L) return; view.le = L.includes(v) ? L.filter(x => x !== v) : [...L, v]; paint(); }, leA: () => { const L = leL().map(x => x.k); view.le = view.le.length === L.length ? [] : L; paint(); },
  leR: async () => { const L = view.le; let no = 0; for (const k of L) { if (!await seeAll(k)) no++; if (!K) return; } await saveBox(); if (!K) return; if (view.le) view.le = null; paint(); V.badge(true); toast(no ? `읽음으로 바꿨어요 · 보안 대화방 ${no}곳은 열어야 바뀌어요` : '읽음으로 바꿨어요'); },
  leP: async () => { const L = view.le; if (!L || !L.length) return; const off = L.every(pfd); box.pf = box.pf || {}; L.forEach(k => { if (off) delete box.pf[k]; else box.pf[k] = now1(); }); await saveBox(); if (!K) return; if (view.le) view.le = null; paint(); toast(off ? '고정을 풀었어요' : `대화방 ${L.length}개를 목록 맨 위에 고정했어요`); },
  leK: async () => { const L = view.le; box.arc = box.arc || {}; L.forEach(k => { box.arc[k] = now1(); }); await saveBox(); if (!K) return; if (view.le) view.le = null; paint(); toast(`대화방 ${L.length}개를 보관함으로 옮겼어요`); },
  leG: async () => {
    const L = [...view.le], own = L.filter(k => (isG(k) && groupOf(k) || {}).own === st.code).length; if (!await ask({ title: `대화방 ${L.length}개에서 나갈까요?`, text: `${L.slice(0, 5).map(k => '· ' + roomName(k, 1)).join('\n')}${L.length > 5 ? `\n· 그 밖에 ${L.length - 5}개` : ''}\n\n이 휴대폰의 글과 파일이 지워지고 되돌릴 수 없어요. 자료함에 다운받은 것은 남지만, 받은 보안 파일은 자료함에서도 지워져요.${own ? '\n내가 방장인 방은 먼저 들어온 분에게 넘어가요.' : ''}`, ok: '모두 나가기' }) || !K) return;
    act(async () => { let s = null; for (const k of L) { if (isG(k) && groupOf(k)) { s = await H.call({ op: 'leave', r: k, how: 'left' }); await clearRoom(k); } else if (!isG(k) && friendOf(k)) await byeDo(k); else await clearRoom(k, true); if (!K) return null; } if (view.le) view.le = null; return s; }, `대화방 ${L.length}개에서 나왔어요`);
  },
  /* 1.16.0 보관함 */
  arc: async v => { box.arc = box.arc || {}; const on = !inArc(v); if (on) box.arc[v] = Date.now() + (st.off || 0); else delete box.arc[v]; await saveBox(); if (!K) return; paint(); toast(on ? '보관함으로 옮겼어요' : '목록으로 꺼냈어요'); },
  quiGo: () => go({ pg: 'arc', qt: 1, tab: 'ch', bk: { tab: 'ch', ah: view.ah } }),
  mfOpen: () => go({ pg: 'mf', tab: view.tab || 'ch', bk: view }), mfT: v => { view.un1 = +v; paint(); }, mfX: async v => { box.nd = [...(box.nd || []), v].slice(-200); await saveBox(); paint(); }, mfGo: v => { const o = items.get(v), b = view; if (!o) return; ACT.room(keyOf(o)); if (view.pg === 'room') { view.bk = b; ACT.qGo(v); } },
  arcGo: async () => { const f = !box.arcS; go({ pg: 'arc', tab: 'ch', bk: { tab: 'ch', ah: view.ah } }); if (!f) return; box.arcS = 1; await saveBox(); if (!K || view.pg !== 'arc') return; const a = await ask({ pic: `<span class="ari big" aria-hidden="true">${ic('nBox')}</span>`, title: '보관함', text: '새 글이 오면 알림을 켠 방은 목록으로 돌아가고, 알림을 끈 방은 보관함에 그대로 있어요.\n\n보관한 대화방 · 줄을 왼쪽으로 밀어 보관하거나 꺼낼 수 있어요.\n보관함 숨기기 · 목록의 보관함 줄을 왼쪽으로 밀면 숨겨지고, 목록을 아래로 당기면 다시 보여요.', list: [['ok', '알겠어요'], ['keep', box.arcK ? '새 글이 오면 목록으로 돌려보내기' : '새 글이 와도 보관함에 그대로 두기']], no: '닫기' }); if (a === 'keep') ACT.arcK(); },
  arcK: async () => { box.arcK = box.arcK ? 0 : 1; await saveBox(); if (!K) return; paint(); toast(box.arcK ? '새 글이 와도 보관함에 그대로 있어요' : '새 글이 오면 목록으로 돌아가요'); },
  arcH: async () => { box.arcH = box.arcH ? 0 : 1; view.ah = 0; await saveBox(); if (!K) return; paint(); toast(box.arcH ? '보관함 줄을 숨겼어요 · 목록을 아래로 당기면 보여요' : '보관함 줄을 다시 보여요'); },
  arcM: async () => { const a = await ask({ title: '보관함', list: [['arcK', box.arcK ? '새 글이 오면 목록으로 돌려보내기' : '새 글이 와도 보관함에 그대로 두기'], ['arcH', box.arcH ? '보관함 줄 다시 보이기' : '보관함 줄 숨기기']], no: '닫기' }); if (a) ACT[a](); },
  /* 밀어서 [지우기] */
  /* 나가기: 방 → leave · 둘만의 공부방 → bye · 이미 없어진 방 → 남은 글 지우기 */
  myDel: async (k, keep) => {
    const k0 = K; if (secLk(k)) { go({ tab: 'vt' }); myGo = k; paint(); myNote(); toast('자료함을 먼저 열어 주세요'); return; }
    if (!await ask({ title: keep ? '대화를 지울까요?' : `'${myNm(k)}'을 지울까요?`, text: '이 방의 글과 자료가 모두 지워지고 되돌릴 수 없어요. 자료함에 담아 둔 것은 그대로 있어요.', ok: '지우기' }) || K !== k0 || !myR(k)) return; if (secLk(k)) { toast('자료함이 잠겨서 지우지 않았어요'); return; }
    outQ = outQ.filter(x => x.k !== k); for (const o of [...items.values()]) if (o.room === k) { await dropItem(o.id); if (K !== k0) return; } if (keep) { dftX(k); for (const x of ['bm', 'pn']) if (box[x]) delete box[x][k]; } else myForget(k); await saveBox(); await prune([k]); if (K !== k0) return; go(keep ? { pg: 'room', k, tab: 'ch', text: '' } : { tab: 'ch' }); toast('지웠어요');
  },
  rdel: v => (isN(v) ? ACT.myDel : isG(v) && groupOf(v) ? ACT.leave : !isG(v) && friendOf(v) ? ACT.bye : ACT.clear)(v),
  pickGo: () => {
    const { k, sel, bk } = view;
    if (isG(k)) act(async () => { const s = await H.call({ op: 'inv', r: k, to: sel }); view = bk; return s; }, '초대했어요');
    else act(async () => { let s = await H.call({ op: 'room', k: hex(rnd(16)), to: [k, ...sel] }); const r = s.made; kfMade(r); if (box.ttl) s = await H.call({ op: 'ttl', r, on: 1 }); view = { pg: 'room', k: r, tab: 'ch', text: '' }; return s; }, '대화방을 만들고 초대했어요');
  },
  kick: async v => { const k = view.k; if (await ask({ title: nameOf(v) + '님을 내보낼까요?', text: '그분 휴대폰에서 이 대화방의 글과 자료가 지워지고, 자료함에 다운받은 것만 남아요. 받은 보안 파일은 자료함에서도 지워져요. 다시 초대하는 것은 방장만 할 수 있어요.', ok: '내보내기' })) act(() => H.call({ op: 'kick', r: k, c: v }), '내보냈어요'); },
  /* 방원 누구나 모두에게. 방장이 막아 둔 방과 친구 하나와의 옛 대화는 내 화면에만 */
  nick: async v => {
    { const k = v || view.k, k0 = K; if (isN(k)) { const n = await ask({ title: '나와의 대화 이름', text: '비워 두면 \'나와의 대화\'로 보여요.', input: myNm(k), max: 30 }); if (n === null || K !== k0 || !myR(k)) return; const x = tx1(n, 30); box.my[k].n = x === '나와의 대화' ? '' : x; await saveBox(); if (K === k0) paint(); return; } }
    const k = v || view.k, g = isG(k) && groupOf(k), w = isG(k) ? box.rooms[k] : null; if (isG(k) && !w) return;
    if (canRn(k)) { go({ pg: 'edit', k, tab: 'ch', rn: rnT(k) || w.nick || autoNm(k), rn0: rnT(k) ? '' : w.nick || autoNm(k), rd: w.d || '', im: w.im || '', pic: 'pp' in w ? w.pp : /class="rp" src/.test(roomPic(k)) ? w.pic : -1, bk: view.pg ? view : { tab: 'ch' } }); return; }
    const n0 = isG(k) ? rnT(k) || autoNm(k) : tx1(nameOf(k), 30); let n = await ask({ title: '대화방 이름', text: (isG(k) ? '이 방은 방장만 모두의 이름을 바꿀 수 있어요. ' : '') + '내 화면에서만 바뀌어요. 비워 두면 원래 이름으로 보여요.', input: (w ? w.nick : box.nk[k]) || n0, max: 30 }); if (n === null || !K) return; if (n === n0) n = ''; if (w) w.nick = n; else if (n) box.nk[k] = n; else delete box.nk[k]; await saveBox(); paint();
  },
  leave: async v => {
    const g = groupOf(v); if (!g) return; const own = g.own === st.code, inv = g.me === 'inv', two = g.mem.length === 2, o = g.mem.find(m => m.c !== st.code);
    const how = await ask({ mid: 1, pic: roomPic(v), title: '대화방에서 나갈까요?', text: `'${roomName(v, 1)}'\n이 휴대폰의 글과 파일이 지워지고 되돌릴 수 없어요. 자료함에 다운받은 것은 남지만, 받은 보안 파일은 자료함에서도 지워져요.${own ? '\n나만 나가면 방장은 먼저 들어온 분에게 넘어가요.' : ''}${inv ? '\n초대를 거절하면 이 대화방에 다시 초대받지 않아요.' : ''}`, list: [['left', '나가기', '', 1], ['quiet', '조용히 나가기', "'나갔어요' 알림이 뜨지 않아요"], inv && ['ref', '초대 거절하고 나가기'], own && ['end', two && o ? `나와 ${o.name}님 모두에게서 지우기` : '모두에게서 방 지우기', '', 1]].filter(Boolean) });
    if (!how || !K) return; if (how === 'end') { ACT.end(v); return; }
    act(async () => { const s = await H.call({ op: 'leave', r: v, how }); await clearRoom(v); view = { tab: 'ch' }; return s; }, '대화방에서 나왔어요');
  },
  /* 둘만의 공부방 나가기: 서버에는 방이 없으므로(친구 사이의 대화) 내 쪽을 모두 지우고 상대에게 한 줄만 알림 */
  bye: async v => {
    const k = v || view.k, f = friendOf(k); if (!f || !await ask({ mid: 1, pic: roomPic(k), title: '대화방에서 나갈까요?', text: `${f.name}님과의 대화방이에요.\n이 휴대폰의 글과 파일이 지워지고 되돌릴 수 없어요. 자료함에 다운받은 것은 남지만, 받은 보안 파일은 자료함에서도 지워져요.\n친구는 그대로 남아요. ${f.name}님이 새 글을 보내면 대화방이 다시 생겨요.`, list: [['left', '나가기', '', 1]] }) || !K) return;
    await byeDo(k); if (!K) return; go({ tab: 'ch' }); toast('대화방에서 나왔어요');
  },
  end: async v => { const k = v || view.k; if (await ask({ title: '모두에게서 지울까요?', text: '모든 사람의 휴대폰에서 이 대화방의 글과 자료가 지워지고 되돌릴 수 없어요. 각자 자료함에 다운받은 것만 남고, 받은 보안 파일은 자료함에서도 지워져요. 꺼져 있는 휴대폰에서는 다음에 자료함을 열 때 지워져요.', ok: '모두에게서 지우기' })) act(async () => { const s = await H.call({ op: 'end', r: k }); await clearRoom(k); view = { tab: 'ch' }; return s; }, '대화방을 삭제했어요'); },
  /* 대화 지우기: 방은 두고 내 휴대폰의 글과 파일만. 그 방의 여는 열쇠도 새것으로 바꿔 옛 복사본을 못 엶 */
  clear: async v => {
    if (isN(v || view.k)) { await ACT.myDel(v || view.k, 1); return; }
    const k = v || view.k, on = isG(k) ? groupOf(k) : friendOf(k);
    if (!on) { if (!await ask({ title: '이 대화방을 지울까요?', text: '글과 자료가 내 휴대폰에서 지워지고 되돌릴 수 없어요. 자료함에 다운받은 것은 남아요.', ok: '지우기' }) || !K) return; await clearRoom(k, true); go({ tab: 'ch' }); toast('지웠어요'); return; }
    if (!await ask({ title: '대화를 지울까요?', text: '이 대화방의 글과 파일이 내 휴대폰에서 지워지고 되돌릴 수 없어요. 상대에게는 그대로 있어요.\n방은 남아서 새 글은 계속 와요. 자료함에 다운받은 것도 남아요.', ok: '지우기' }) || !K) return;
    toast('지우는 중…'); tellDel(inRoom(k).map(o => o.id).slice(-500)); await emptyRoom(k); if (!K) return; go({ pg: 'room', k, tab: 'ch', text: '' }); toast('대화를 지웠어요');
  },
  addC: v => act(() => { if (!relOf(v) || !['in', 'kn'].includes(relOf(v))) { kfPal(v); return H.call({ op: 'add', c: v }); } kfPal(v); return H.call({ op: 'ok', c: v }); }, () => friendOf(v) ? '친구가 됐어요' : '요청을 보냈어요'),
  menu: async v => {
    const o = items.get(v); if (!o || view.ms) return; const k = keyOf(o), live = !st.other && qid(v) && !!q('#txt'); if (!box.lph) { box.lph = 1; saveBox(); } const T = o.mine ? sentTo(o) : [], can = T.some(t => t.st === 'on' && !t.dr) && !st.other;
    const copy = o.kind === 'text' && !srOf(keyOf(o)), a = await pop(v, { title: KIND[o.kind], text: ((T.length > 1 ? T.map(t => `${t.name}: ${stat1(t).replace('상대가 ', '')}`).join('\n') : '') + reOf(o).map(([e, C]) => `\n${e} ${C.map(c => c === st.code ? '나' : nameOf(c)).join(', ')}`).join('')).trim(), emo: RE.map(e => [e, !!o.re && !!o.re[st.code] && o.re[st.code][0] === e]),
      list: view.pg !== 'room' ? [['delM', '삭제', 'bin', 1]] : [live && ['ans', '답장', 're'], live && edOk(o) && ['edT', '고치기', 'pen'], copy && ['cpT', '복사', 'copy'], shOk(o) && !st.other && ['fw', '전달', 'fwd'], shOk(o) && ['share', '공유', 'shr'], live && ['pinM', (box.pn[k] || {}).id === v ? '고정 해제' : '고정', 'pinI'], qid(v) && ['mark', box.bm[k] === v ? '책갈피 해제' : '책갈피 설정', 'mark'], shOk(o) && (!isN(k) || myL().length > 1) && ['toN', isN(k) ? '옮기기' : '나와의 대화', 'pen'], copy && !st.other && ['toMe', isN(k) ? '자료함에' : '나에게', 'toMe'], !o.v && !copy && ['keep', getT(o), 'down'], !srOf(k) && !isMs(k) && ['capt', '캡처', 'cap'], o.kind === 'text' && trOk(k) && ['trT', '번역하기', 'tr'], !o.mine && !st.other && ['report', '신고', 'warn'], ['delM', '삭제', 'bin', 1], ['msOn', '선택', 'sel', 0, 1]].filter(Boolean) }); if (!a || !items.has(v)) return; if (a.slice(0, 3) !== 're:') { ACT[a](v); return; } if (await mine1()) react(v, a.slice(3));
  },
  delM: async v => {
    const o = items.get(v); if (!o) return; const can = o.mine && !st.other && sentTo(o).some(t => t.st === 'on' && !t.dr); if (!can) { await ACT.delCh(v); return; }
    const a = await ask({ title: '어디에서 지울까요?', list: [['me', '내 쪽에서만', '바로 지워지고, 상대 쪽에는 남아요'], ['all', '상대 쪽에서도', '상대에게 지워 달라고 해요 · 허락하면 지워지고, 결과가 내 글 아래에 보여요']] }); if (!a || !items.has(v)) return;
    if (a === 'all') { await delAsk(v); return; } tellDel([o.id]); if (o.v) { o.h = 1; await saveItem(o); } else await gone([o]); leave(); toast('지웠어요');
  },
  pinM: async v => { const o = items.get(v); if (!o) return; const k = keyOf(o); await pinTo(k, (box.pn[k] || {}).id === v ? '' : v); },
  fw: v => fwd([v]),
  msOn: v => { view.ms = [v]; barMode = ''; paintLog(true); paintBar(); }, msX: () => { view.ms = null; barMode = ''; paintLog(true); paintBar(); },
  msT: v => { const L = view.ms; if (!L) return; view.ms = L.includes(v) ? L.filter(x => x !== v) : [...L, v]; paintLog(true); paintBar(); },
  msCp: async () => { const L = msL().filter(o => o.kind === 'text' && shOk(o)); if (!L.length) { toast('복사할 수 있는 글이 없어요'); return; } try { await navigator.clipboard.writeText(L.map(o => o.text).join('\n')); toast(`글 ${L.length}개를 복사했어요`); ACT.msX(); } catch (e) { toast('복사하지 못했어요'); } },
  msFw: () => fwd(msL().map(o => o.id)), msCap: async () => { const L = msL(); if (!L.length || srOf(view.k)) return; await capOut(L); if (view.ms) ACT.msX(); },
  /* 고른 글은 한 벌 더 담고, 파일은 하나씩 담을 때처럼 자료함으로 옮김 */
  msKp: async () => {
    const L = msL().filter(o => !o.v), k0 = K; if (!L.length || srOf(view.k)) return; if (!K.vpk) { go({ tab: 'vt' }); toast('자료함 비밀번호를 먼저 만들어 주세요'); return; } let n = 0;
    for (const o of L) { if (K !== k0 || !items.has(o.id)) return; if (o.kind === 'text') await txKeep(o); else await keepV(o.id, ''); n++; } if (K !== k0) return; if (view.ms) ACT.msX(); toast(`${n}개를 자료함에 담았어요`);
  },
  msDel: async () => { const L = msL(); if (!L.length || !await ask({ title: `${L.length}개를 지울까요?`, text: isN(view.k) ? '지우면 되돌릴 수 없어요.' : '내 쪽에서만 지워지고 되돌릴 수 없어요. 상대 쪽에는 남아요.', ok: '지우기' }) || !K) return; tellDel(L.map(o => o.id)); for (const o of L) if (o.v) { o.h = 1; await saveItem(o); } await gone(L.filter(o => !o.v)); if (view.ms) ACT.msX(); toast('지웠어요'); },
  /* 공유: 보안 파일과 보안 공부방은 밖으로 못 나감 */
  share: async v => {
    const o = items.get(v); if (!o || !shOk(o)) return;
    if (o.kind !== 'text') { if (navigator.canShare) try { const b = await openData(o), F = new File([b], (o.fn || '파일').replace(/[\/\\:*?"<>|]/g, '_'), { type: b.type }); if (navigator.canShare({ files: [F] })) { await navigator.share({ files: [F] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; } if (await toPhone(o)) toast('휴대폰에 저장했어요'); return; }
    if (navigator.share) try { await navigator.share({ text: o.text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } await ACT.cpT(v);
  },
  /* 나에게: 글을 내 자료함에 한 벌 더 담음 (공부방 글은 그대로) */
  toMe: async v => {
    const o = items.get(v); if (!o || o.kind !== 'text' || srOf(keyOf(o))) return; if (!K.vpk) { go({ tab: 'vt' }); toast('자료함 비밀번호를 먼저 만들어 주세요'); return; }
    await txKeep(o); toast('자료함에 담았어요 · ' + (isN(o.room) ? '여기' : '대화방') + (isN(o.room) ? '에도 그대로 있어요' : ' 글은 그대로 있어요'));
  },
  mark: async v => { const o = items.get(v); if (!o) return; const k = keyOf(o), on = box.bm[k] !== v; if (on) box.bm[k] = v; else delete box.bm[k]; await saveBox(); paintLog(true); toast(on ? '책갈피를 꽂았어요 · 맨 위 줄을 누르면 돌아와요' : '책갈피를 뺐어요'); },
  capt: async v => {
    const o = items.get(v); if (!o || srOf(keyOf(o))) return; const k = keyOf(o), n = await ask({ title: '대화를 그림으로 저장', text: '상대 이름은 \'친구\'로 가려져요. 보안 파일은 그림에 나오지 않아요.', list: [['1', '이 글만'], ['5', '이 글부터 5개'], ['20', '이 글부터 20개']] }); if (!n || !items.has(v) || srOf(k)) return;
    const A = inRoom(k).filter(x => x.kind !== 'sys' && !hid(x)), i = A.indexOf(o); await capOut(A.slice(i, i + +n));
  },
  edT: v => { const o = items.get(v), e = q('#txt'); if (!e || !edOk(o)) return; if (!view.edm) view.tx0 = view.text || ''; view.edm = v; view.rq = ''; view.text = e.value = o.text; qBar(); e.style.height = '42px'; e.style.height = Math.min(130, e.scrollHeight + 2) + 'px'; e.focus(); },
  edX: () => { if (!view.edm) return; view.edm = ''; const e = q('#txt'); view.text = view.tx0 || ''; if (e) { e.value = view.text; e.style.height = '42px'; } qBar(); },
  url: async v => {
    let u; try { u = new URL(v); } catch (e) { return; } if (!/^https?:$/.test(u.protocol)) return; const own = u.protocol === 'https:' && /^(www\.)?malnmal\.com$/.test(u.hostname) && !u.port, vf = own && /[?&]vf=([A-Za-z0-9-]{10,12})(?![A-Za-z0-9-])/.exec(u.search);
    if (vf) { kfIn(u.search, /^1[A-Za-z0-9]{11}$/.test(vf[1]) ? vf[1] : vf[1].toUpperCase()); if (!st || st.closed || st.other) { toast('이 기기를 연결한 뒤 초대 링크를 쓸 수 있어요'); return; } if (/^1[A-Za-z0-9]{11}$/.test(vf[1])) { go({ tab: 'ch' }); await joinLink(vf[1]); } else go({ pg: 'code', tab: 'fr', vf: vf[1].toUpperCase(), bk: { tab: 'fr' } }); return; }
    if (!own && !await ask({ title: '바깥 주소로 가요', text: `${u.hostname}\n\n${v.length > 160 ? v.slice(0, 160) + '…' : v}\n\n아는 곳이 맞을 때만 여세요. 비밀번호나 연결 번호는 넣지 마세요.`, ok: '열기' })) return;
    if (H.openUrl) { H.openUrl(u.href); return; } const a = document.createElement('a'); a.href = u.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.click();
  },
  vote: v => { const [id, i] = v.split(':'); return vote(id, +i); }, atP: c => { const i = q('#txt'), f = people(view.k).find(x => x.c === c); if (!i || !f) return; const n = i.selectionStart, a = i.value.slice(0, n).replace(/@[^\s@]{0,20}$/, '@' + f.name + ' '), t = (a + i.value.slice(n)).slice(0, TEXT_MAX); view.text = i.value = t; view.ap = Object.assign({}, view.ap, { [c]: 1 }); i.focus(); i.setSelectionRange(a.length, a.length); atBar(); dftSoon(); },
  polO: () => { const k = view.k; attX(); go({ pg: 'poll', k, tab: 'ch', bk: { pg: 'room', k, tab: 'ch', text: '' } }); }, polA: () => { const x = root.querySelector('.pol2[hidden]'); if (x) { x.hidden = false; x.querySelector('input').focus(); } if (!root.querySelector('.pol2[hidden]')) q('[data-act=polA]').hidden = true; },
  locS: async () => { attX(); const w = view; if (!await ask({ title: '지금 위치를 보낼까요?', text: '지금 있는 곳을 한 번만 보내요. 계속 따라가지 않아요.\n받은 사람이 지도를 열면 그 위치가 지도 회사(구글)로 전해져요.', ok: '위치 보내기' }) || view !== w) return; toast('위치를 찾는 중이에요…'); let p; try { p = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })); } catch (e) { toast(e && e.code === 1 ? '위치 쓰기가 막혀 있어요 · 휴대폰이나 브라우저 설정에서 허용해 주세요' : '지금 위치를 찾지 못했어요 · 조금 뒤 다시 해 주세요'); return; } if (view !== w) return; const x = xtOk({ lc: [p.coords.latitude, p.coords.longitude] }); if (!x) return; q('.ts').hidden = true; sayX(x, '📍 위치\n' + mapU(x.lc)); },
  cdO: async () => { attX(); const w = view; let L = []; try { L = (await H.card() || []).map(c => xtOk({ cd: c })).filter(Boolean).slice(0, 30); } catch (e) { } if (view !== w || srOf(w.k)) return; if (!L.length) { toast('보낼 카드가 아직 없어요'); return; } const i = await ask({ title: '어떤 카드를 보낼까요?', list: L.map((x, n) => [String(n), x.cd.w, x.cd.m]) }), x = i != null && L[+i]; if (x && view === w) sayX(x, `${x.cd.w}${x.cd.m ? '\n' + x.cd.m : ''}`); },
  cdP: v => { const o = items.get(v), c = o && o.xt && o.xt.cd; if (!c || srOf(keyOf(o))) return; if (typeof H.say === 'function') return H.say({ text: c.w, lang: c.l }); if (!window.speechSynthesis) { toast('이 기기에서는 소리를 낼 수 없어요'); return; } const u = new SpeechSynthesisUtterance(c.w); if (c.l) u.lang = c.l; speechSynthesis.cancel(); speechSynthesis.speak(u); }, cdS: async v => { const o = items.get(v), c = o && o.xt && o.xt.cd; if (!c || typeof H.cardSave !== 'function') return; toast(await H.cardSave(Object.assign({}, c)) === false ? '단어장에 담지 못했어요' : '단어장에 담았어요'); },
  sndM: async () => {
    const w = view, i = q('#txt'), t = (w.text || '').trim(); if (w.pg !== 'room' || w.edm || st.other) return; if (!t) { toast('보낼 글을 먼저 써 주세요 · 길게 누르면 나중에 보낼 수 있어요'); return; } if (isN(w.k)) { ACT.sendTxt(); return; } if (srOf(w.k)) { toast('보안 대화방에서는 나중에 보내기를 쓰지 않아요'); return; } if (scL(w.k).length > 19) { toast('한 대화방에 20개까지 정해 둘 수 있어요'); return; }
    const n = new Date(), m9 = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 9).getTime(), a = await ask({ title: '언제 보낼까요?', text: '이 기기에 두었다가 그때 보내요. 앱이 닫혀 있으면 다음에 앱을 열 때 보내요.', list: [['30', '30분 뒤'], ['60', '1시간 뒤'], ['m', '내일 아침 9시'], ['x', '직접 고르기']] }); if (!a || view !== w) return; let at = a === 'm' ? m9 : Date.now() + a * 60000;
    if (a === 'x') { const z = d => new Date(d - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16), s = await ask({ title: '보낼 날과 시각', input: z(Date.now() + 3600000), min: z(Date.now()), ty: 'datetime-local', ok: '정하기' }); if (!s || view !== w) return; at = new Date(s).getTime(); if (!(at > Date.now())) { toast('지금보다 뒤의 시각을 골라 주세요'); return; } if (at > Date.now() + 365 * DAY) { toast('1년 안의 날을 골라 주세요'); return; } }
    const c = whoC(w, t); box.sc = [...(box.sc || []), { i: hex(rnd(6)), mid: 'm' + hex(rnd(16)), k: w.k, t, q: qOf(w.rq, w.k) ? w.rq : '', at, ...xtC(c) }]; await saveBox(); if (view !== w) return; w.text = ''; w.rq = ''; w.cx = w.ap = null; dfC.delete(w.k); dftPut(w.k, ''); if (i) { i.value = ''; i.style.height = '42px'; } qBar(); outShow(); toast(whenT(at) + '에 보낼게요');
  },
  scX: async v => { await scDel(v); paintLog(true); toast('보내지 않아요'); }, scN: async v => { const x = (box.sc || []).find(y => y.i === v); if (!x) return; x.at = Date.now() - 1; await saveBox(); if (fol) toast('곧 보내요'); else await scTick(); },
  spd: v => { box.spd = +v; saveBox(); const a = root.querySelector('#v audio'); if (a) a.playbackRate = a.defaultPlaybackRate = +v; root.querySelectorAll('[data-act=spd]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v))); }, bg1: v => { box.bg = +v; saveBox(); paint(); }, atx: () => { box.atx = box.atx ? 0 : 1; saveBox(); paint(); V.badge(true); },
  winO: v => winOpen(v || view.k), winX: () => { window.close(); toast('창의 닫기 단추로 닫아 주세요'); },
  oldRe: async () => { if (!many() || linked() || box.hq) return; const k = K; box.hq = { d: [] }; await saveBox(); if (K !== k) return; paint(); toast('지난 글을 보내고 있어요 · 앱을 켜 두세요'); await sendOld(); if (K !== k) return; if (view.pg === 'dev') paint(); if (!box.hq) toast('지난 글을 다시 보냈어요'); },
  nwK: async v => { box.nw = +v; await saveBox(); paint(); },
  enK: async v => { box.en = +v; await saveBox(); if (K) paint(); },
  dnGo: () => { q('main').scrollTop = 1e9; paintLog(); },
  ans: v => { if (view.edm) ACT.edX(); view.rq = v; qBar(); const e = q('#txt'); if (e) e.focus(); }, qX: () => { view.rq = ''; qBar(); },
  qGo: v => { const z = qOf(v, view.k); if (!z) return; const A = inRoom(view.k), n = A.length - A.indexOf(z); if (view.q || n > (view.max || LOG_N)) { view.q = ''; view.max = Math.max(view.max || LOG_N, n + 5); paintLog(true); } const b = [...root.querySelectorAll('#log .bb')].find(x => x.dataset.v === v); if (!b) return; b.scrollIntoView({ block: 'center' }); b.classList.add('hl'); setTimeout(() => b.classList.remove('hl'), 1500); },
  trT: async v => { const o = items.get(v), w = view; if (!o || !trOk(keyOf(o)) || !await trAsk() || view !== w) return; const T = w.tr = w.tr || {}; T[v] = '번역하는 중…'; paintLog(true); try { const t = String(await aiGo(keyOf(o), z => H.trans(o.text, 'ko', z)) || '').slice(0, 6000); if (t && sameT(t, o.text)) { delete T[v]; if (view === w) toast('이미 한국어예요'); } else T[v] = t || '번역하지 못했어요'; } catch (e) { delete T[v]; toast(errT(e)); } if (view === w) paintLog(true); },
  trD: async () => { const w = view, x = (w.text || '').trim(); attX(); if (!x) { toast('번역할 글을 먼저 적어 주세요'); return; } if (!trOk(w.k) || !await trAsk() || view !== w) return; const to = await ask({ title: '어느 말로 바꿀까요?', list: [['en', '영어'], ['ja', '일본어'], ['ko', '한국어']] }); if (!to || view !== w) return; await reText(w, x, '번역하는 중…', t => aiGo(w.k, z => H.trans(t, to, z)), (a, b) => sameT(a, b) && (toast('이미 그 말이에요'), true)); },
  fxD: async () => { const w = view, x = (w.text || '').trim(); attX(); if (!x) { toast('고칠 글을 먼저 적어 주세요'); return; } if (!fxOk(w.k) || !await fxAsk() || view !== w) return; await reText(w, x, '오타를 고치는 중…', t => aiGo(w.k, z => H.fix(t, z)), (a, b) => a === b && (toast('고칠 곳이 없어요'), true)); },
  plus: () => { const e = q('#att'), m = q('#emo'); if (e.hidden) { e.innerHTML = ATT(view.k); if (TCH) q('#txt').blur(); } m.hidden = true; q('[data-act=emo]').setAttribute('aria-expanded', 'false'); e.hidden = !e.hidden; q('[data-act=plus]').setAttribute('aria-expanded', String(!e.hidden)); if (!e.hidden) q('main').scrollTop = 1e9; },
  cpT: async v => { try { await navigator.clipboard.writeText(items.get(v).text || ''); toast('글을 복사했어요'); } catch (e) { toast('복사하지 못했어요'); } },
  today: () => { if (Date.now() - lgAt > 500) ACT.hm(); }, hm: () => endThen(() => { if (H.home) H.home(); else V.close(); }), drama: () => H.drama(), notice: () => H.notice(), lgFind: () => { go({ tab: 'ch', q: '' }); const e = q('#flt'); if (e) e.focus(); }, lgBell: () => { if (rooms().some(x => muted(x.k) ? calN(x.k) > 0 : unseen(x.k) || isInv(x.k))) { unr = 1; go({ tab: 'ch' }); return; } go({ pg: 'noti', tab: 'me', bk: { tab: 'lg' } }); },
  /* 앱이 소리 길(아이폰 무음 등)을 맞춰 틀므로 앱의 play 를 먼저 씀. play 는 시작할 때 끝나므로 다 읽었는지는 따로 살핌 */
  exPlay: () => {
    const x = exC && exC.x; if (!x) return; const m = q('main'), y = m.scrollTop, w = view; [0, 60, 250].forEach(t => setTimeout(() => { if (view === w && Date.now() - touchAt > t - 40 && Math.abs(m.scrollTop - y) > 2) m.scrollTop = y; }, t)); if (exP) { hush(); return; }
    if (!x.play) { if (x.lang !== 'ja' && window.speechSynthesis && window.SpeechSynthesisUtterance) exSay(x.t); return; }
    const S = window.speechSynthesis, t0 = Date.now(), len = 2500 + x.t.length * (x.lang === 'ja' ? 260 : 130); clearTimeout(exT); exP = 1; exOn(1); let said = 0; const me = exU = {}, see = () => { if (exU !== me) return; const on = S && x.lang !== 'ja' && (S.speaking || S.pending); if (on) said = 1; if ((said && !on) || Date.now() - t0 > (said ? 30000 : len)) { exEnd(); return; } exT = setTimeout(see, 250); };
    exT = setTimeout(see, 400); return Promise.resolve(x.play()).catch(() => { if (exU === me) exEnd(); });
  },
  exNext: async () => { const c = exC, x = c && c.x; if (!x || !x.next || c.nx) return; hush(); c.nx = 1; let z = null; try { z = await x.next(); } catch (e) { } c.nx = 0; if (exC !== c) return; if (!z || !z.t) { toast('다음 표현을 가져오지 못했어요'); return; } c.x = z; const e = q('#ex'); if (e) { e.innerHTML = exH(); const b = e.querySelector('.exn'); if (b) b.focus({ preventScroll: true }); } },
  exOpen: () => { const x = exC && exC.x; if (!x || !x.open) return; hush(); x.open(); },
  reT: v => { const i = v.indexOf('|'); react(v.slice(0, i), v.slice(i + 1)); },
  who: async v => { const T = sentTo(items.get(v)); if (T.length === 1 && T[0].st === 'on' && !T[0].dr) { await ask({ title: '어디까지 갔나요?', text: whoT(T[0]), ok: '닫기', no: false }); return; } const row = (t, L) => `${t} ${L.length}명\n${L.map(x => x.name + (x.rd ? ' (' + when(x.rd) + ')' : x.st !== 'on' || x.dr ? ' (' + stat1(x).replace('상대가 ', '') + ')' : '')).join('\n') || '없어요'}`; await ask({ title: '누가 읽었나요?', text: row('읽음', T.filter(t => t.rd)) + '\n\n' + row('안 읽음', T.filter(t => !t.rd && !t.nr)) + (T.some(t => t.nr) ? '\n\n' + row('읽음 표시 끔', T.filter(t => t.nr)) : ''), ok: '닫기', no: false }); },
  keep: async v => {
    const o = items.get(v); if (!o) return; const k = keyOf(o); if (sec(o) || o.kind === 'text') { await keepV(v, ''); return; }
    const c = box.dlw[k] ? { to: box.dlw[k], fd: '' } : await where(); if (!c || !items.has(v)) return; if (c.ck) { box.dlw[k] = c.to; await saveBox(); }
    if (c.to !== 'v' && await toPhone(o) && c.to === 'p') toast('휴대폰에 저장했어요'); if (c.to !== 'p' && K) await keepV(v, c.fd);
  },
  callS: v => ACT.call(v, 1),
  call: async (v0, s1) => {
    const k = v0 || view.k, w0 = view; const sx = s1 === 1; if (!H.callOk || !H.callOk()) { toast(NODIAL); return; } if ((sx || srOf(k)) && !canSec()) { toast(NOSEC); return; } if (callSee(k) && !callIn(k)) { toast('상대가 들어온 뒤에 걸 수 있어요'); return; } { const x = callKx(k); if (x) { toast(KXD(x)); return; } } if (fol) { await rpc(sx ? 'dialS' : 'dial', k); try { if (window.opener) window.opener.focus(); } catch (e) { } toast('대화방 목록이 있는 창에서 전화를 걸고 있어요'); return; } if (!callOk(k)) { toast('지금은 이 대화방에서 전화를 걸 수 없어요'); return; }
    hush(); stopRec(true); try { await callMod(); if (K && (v0 ? view === w0 : view.k === k)) await dialGo(k, sx); } catch (e) { toast(errT(e)); }
  },
  find: async () => { const v = await ask({ title: '이 대화방에서 찾기', text: '글과 자료 이름으로 찾아요.\n사진 · PDF · 동영상 같은 종류로도 돼요.', input: view.q || '', ok: '찾기' }); if (v !== null && view.pg === 'room') { view.q = v; view.fq = ''; if (v) fqTo(0); else paintLog(true); } }, findX: () => { view.q = view.fq = ''; paintLog(true); }, fqU: () => fqTo(-1), fqD: () => fqTo(1),
  move: v => mover([v]), fl: v => { view.fl = v; view.sel = null; view.vn = 0; paint(); }, vfX: () => { view.fk = view.fw = view.fd = view.fl = ''; view.vn = 0; paint(); },
  vg: async v => { box.vg = +v; await saveBox(); if (K) paint(); },
  vf: async v => {
    const w = view; let L, t; if (v === 'so') { t = '어떤 차례로 볼까요?'; L = Object.keys(VSO).map(k => [k || '-', VSO[k][0]]); }
    else { const A = vtCut(v), c = (m, n) => [...m].sort((a, b) => b[1] - a[1]).map(([k, x]) => [k, `${n(k)} (${x})`]); t = { fk: '어느 대화방의 자료를 볼까요?', fw: '누가 보낸 자료를 볼까요?', fd: '언제 자료를 볼까요?' }[v];
      L = [['-', '전체'], ...(v === 'fk' ? c(tally(A, keyOf), k => bundle(k).n) : v === 'fw' ? c(tally(A, whoK), vtWn) : [...Object.keys(VDT).map(k => [k, `${VDT[k][0]} (${A.filter(dtOk(k)).length})`]), ...[...tally(A, o => monK(o.at))].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([k, x]) => [k, `${monN(k)} (${x})`])])]; }
    const a = await ask({ title: t, list: L, no: '닫기', cur: w[v] || '-' }); if (!a || view !== w || !VK) return; w[v] = a === '-' ? '' : a; w.sel = null; w.vn = 0; if (v === 'so') { box.vso = w.so; await saveBox(); } if (view === w && VK) paint();
  }, star: async v => { const o = items.get(v); o.star = o.star ? 0 : 1; await saveItem(o); paint(); },
  fmenu: async v => { const o = items.get(v), can = o.mine && !st.other && sentTo(o).some(t => t.st === 'on' && !t.dr), a = await ask({ title: titleOf(o), list: [['move', '옮기기'], can && ['delAll', '모두에게서 지우기'], ['delVt', '자료함에서 지우기'], ['sel', '여러 개 고르기']].filter(Boolean) }); if (a === 'delAll') { ACT.delAll(v); return; } if (a === 'sel') { view.sel = [v]; paint(); } else if (a && items.has(v)) (a === 'move' ? mover : delVault)([v]); },
  selOn: () => { view.sel = view.sel ? null : []; paint(); }, selOne: v => ACT.pickOne(v),
  selMove: () => mover(view.sel), selDel: () => delVault(view.sel),
  copy: async () => { try { await navigator.clipboard.writeText(code2(st.code)); toast('코드를 복사했어요'); } catch (e) { toast('복사하지 못했어요 · 코드를 직접 알려 주세요'); } },
  qr: async () => showQr('내 코드 QR', '친구가 휴대폰 카메라로 비추면 말앤말이 열리고 내 코드가 채워져요.', await inviteUrl()),
  ok: v => act(() => { kfPal(v); return H.call({ op: 'ok', c: v }); }, '친구가 됐어요'), no: v => { let on = 0, kn = 0; return act(async () => { const at = () => ((st && st.friends) || []).find(x => x.c === v); let f = at(); kn = f && f.kn ? 1 : 0; if (f && f.st === 'out') { try { await sync(); } catch (e) { } f = at(); } if (f && f.st === 'on') { on = 1; return null; } const r = await H.call({ op: 'cut', c: v }); return K ? r : null; }, () => on ? '이미 친구가 됐어요' : kn ? '알겠어요 · 그분에게는 알리지 않아요' : ''); },   /* 1.25.0 누른 뒤 바로 다른 화면으로 가도 취소를 보냄 */
  fnOk: v => act(async () => { await H.call({ op: 'faok', c: v }); return H.call({ op: 'state' }); }),
  cut: async v => { if (await ask({ title: nameOf(v) + '님과 친구를 끊을까요?', text: '둘만의 대화방이 없어지고 그 안의 글과 자료가 두 사람 모두에게서 지워져요. 받은 보안 파일은 자료함에서도 지워져요. 자료함에 다운받은 다른 자료와 함께 있는 단체 대화방은 그대로예요.', ok: '친구 끊기' })) act(async () => { const r = await H.call({ op: 'cut', c: v }); view = { tab: 'fr' }; return r; }, '친구를 끊었어요'); },
  block: async v => { if (await ask({ title: nameOf(v) + '님을 차단할까요?', text: '연결이 끊겨서 둘만의 대화방과 그 안의 글 · 자료와 자료함에 받은 보안 파일이 지워지고, 이분의 친구 요청과 초대는 오지 않아요. 단체 대화방에서 보낸 글은 ' + (srv17() ? '접어서 보여요.' : '더는 보이지 않아요.') + ' 상대에게는 알리지 않아요.', ok: '차단' })) act(async () => { const r = await H.call({ op: 'block', c: v }); view = { tab: 'fr' }; return r; }, '차단했어요').then(() => ACT.blkRm(v)); },
  /* 1.19.0 차단한 분과 둘만 있는 단체 대화방 */
  dgT: async v => {
    const n = dgOf(v), nm = nameOf(v); if (!n) return; if (friendOf(v)) { toast(nm + '님은 나와 바로 이어진 1촌이에요'); return; } if (st.other || kwQ) return; const k0 = K;
    /* 서버의 답이 온 뒤에만 표시를 저장함: 실패했거나 그사이 대화방을 닫았는데 1촌으로 남는 일이 없게 */
    const send = async (on, done, bad) => { if (kwQ) return; kwQ = 1; const v0 = view, tm = setTimeout(() => { if (K === k0) toast('처리하는 중…'); }, 400); try { await ready(); await H.call({ op: 'know', c: v, on }); if (K !== k0) return; box.kw[v] = on ? now1() : -now1(); await saveBox(); if (K !== k0) return; if (view === v0) paint(); else soft(); clearTimeout(tm); toast(done); if (on) refresh().catch(() => { }); } catch (e) { clearTimeout(tm); if (K === k0) toast(bad + errT(e)); } finally { clearTimeout(tm); kwQ = 0; } };
    if (kwOn(v)) { if (await ask({ title: '아는 사이 표시를 지울까요?', text: '내 화면의 숫자가 원래대로 돌아가요. 아직 답하지 않은 물음도 거두어요.', ok: '표시 지우기' }) && K === k0) await send(0, '표시를 지웠어요', '지우지 못했어요 · '); return; }
    if (await ask({ title: `${nm}님은 ${n}촌이에요`, text: `${n === 2 ? '내 친구의 친구예요.' : '친구의 친구를 한 번 더 건너 이어진 분이에요.'} 사이에 누가 있는지는 보이지 않아요.\n\n아는 분이면 내 화면에서는 바로 1촌으로 보여요. ${nm}님에게도 아는 사이인지 물어보고, 맞다고 하면 서로 친구가 돼요.`, ok: '아는 사이예요', no: '닫기' }) && K === k0) await send(1, '1촌으로 표시했어요', '표시하지 못했어요 · ');
  },
  blkRm: async c => { const L = st && !st.other ? st.rooms.filter(g => g.me !== 'inv' && g.mem.length === 2 && g.mem.some(m => m.c === c)).map(g => g.r) : []; if (!K || !L.length || !blkd(c)) return; const a = await ask({ title: '이 대화방에서도 나갈까요?', text: `차단한 분과 둘만 있는 대화방이에요.\n${L.map(k => `'${roomName(k, 1)}'`).join('\n')}\n나가면 이 기기의 글과 파일이 지워지고 되돌릴 수 없어요. 받은 보안 파일은 자료함에서도 지워져요.`, ok: '나가기', no: '그대로 두기' }); if (!a || !K) return; act(async () => { let s = null; for (const k of L) if (groupOf(k)) { s = await H.call({ op: 'leave', r: k, how: 'quiet' }); await clearRoom(k); } if (L.includes(view.k) || (view.bk && L.includes(view.bk.k))) view = { tab: 'ch' }; return s; }, '대화방에서 나왔어요'); },
  unblock: v => act(() => H.call({ op: 'unblock', c: v }), '차단을 풀었어요'),
  kfOwn: async v => {
    const k0 = K; if (!kfOwnL(v).length || !await ask({ ...(isG(v) ? { title: '내가 아는 방이 맞나요?', text: '방금 확인 표시가 다르다고 나온 그 초대 링크의 방이면 누르지 마세요. 다른 링크로 들어왔거나 다른 기기에서 내가 만든 방일 때만 눌러 주세요.\n잘 모르겠으면 [아니에요]를 누르고, 안전 번호를 맞춰 보세요.', ok: '내가 아는 방이에요' } : { title: '내가 연결한 친구가 맞나요?', text: '다른 기기에서 이 친구를 직접 연결했을 때만 눌러 주세요.\n잘 모르겠으면 [아니에요]를 누르고, 안전 번호를 맞춰 보세요.', ok: '내가 연결했어요' }), no: '아니에요' }) || K !== k0) return;
    for (const c of kfOwnL(v)) { const p = box.pins[c]; for (const z of box.kfq || []) if (z.kf === p.kx && !z.h.includes(c)) z.h = [...z.h, c]; kfPal(c); kfClr(p); } if (isG(v)) kfMade(v); await saveBox(); if (K !== k0) return; toast('다시 보낼 수 있어요'); if (view.pg === 'room') paintBar(); else paint();
  },
  verOk: async v => { box.pins[v].ver = box.pins[v].pk; delete box.pins[v].uv; if (box.pins[v].kx) kfClr(box.pins[v]); await saveBox(); paint(); toast('확인한 번호로 표시했어요'); },
  fd: v => go({ tab: 'vt', folder: v, vm: 'fd' }),
  fdNew: async () => { const id = await newFolder(); if (id) go({ tab: 'vt', folder: id, vm: 'fd' }); },
  fdRen: async () => { const f = box.folders.find(x => x.id === view.folder), n = await ask({ title: '폴더 이름 바꾸기', input: f.name, max: 20 }); if (n) { f.name = n; f.u = now1(); box.fq = 1; await saveBox(); vmSoon(); paint(); } },
  fdDel: async () => { if (!await ask({ title: '이 폴더를 지울까요?', text: '안에 든 자료는 지워지지 않고 받은 대화방 묶음으로 돌아가요.', ok: '폴더 지우기' })) return; for (const o of items.values()) if (o.folder === view.folder) { o.folder = ''; await saveItem(o); } box.folders = box.folders.filter(x => x.id !== view.folder); (box.fx = box.fx || {})[view.folder] = now1(); box.fq = 1; await saveBox(); vmSoon(); go({ tab: 'vt', vm: 'fd' }); },
  /* 잃어버린 휴대폰의 자료함 막기 · 풀기 · 비밀번호 바꾸기 (다른 기기의 웹에서도 됨) */
  phone: async () => {
    let s; try { s = await H.call({ op: 'state' }); } catch (e) { toast(errT(e)); return; } if (!host || !host.isConnected) return; const L = s.lk || [], x = L[L.length - 1], here = K && K.lid === (x && x.id); if (!x) { toast('막을 수 있는 자료함이 아직 없어요'); return; }
    const off = L.every(y => y.off), set = r => { if (st && r && r.lk) st.lk = r.lk; if (K) { if (VK && K.lid && (lkRow(K.lid) || {}).off) lockVault(); if (calm()) paint(); } };
    const a = await ask({ title: '휴대폰 자료함', text: off ? '지금 막혀 있어요. 휴대폰에서 비밀번호를 넣어도 자료함이 열리지 않아요.' : (here ? '지금 쓰는 이 기기의 자료함이에요.\n' : '') + '막으면 휴대폰에서 비밀번호를 넣어도 자료함이 열리지 않아요. 휴대폰 안의 자료는 잠긴 채로 남아요.', list: [off ? ['on', '다시 열 수 있게 하기'] : ['off', '지금 막기'], ['chg', '자료함 비밀번호 바꾸기']] }); if (!a) return;
    const pin = (t, m) => ask({ title: t, text: m || '', input: '', pw: 1, max: 64 });
    try {
      if (a === 'off') { if (!await ask({ title: '자료함을 막을까요?', text: '대화방은 막히지 않아요. 이미 열려 있는 자료함 화면은 휴대폰이 인터넷에 연결되어 새로 확인할 때 잠겨요. 풀 때는 자료함 비밀번호가 필요해요.', ok: '막기' })) return; set(await H.call({ op: 'lk', a: 'off' })); toast('자료함을 막았어요'); return; }
      const p0 = await pin('지금 자료함 비밀번호'); if (!p0) return;
      if (a === 'on') { toast('확인하는 중…'); set((await lkCall(x.id, p0, 'on')).r); toast('다시 열 수 있어요'); return; }
      if (off) { toast('먼저 다시 열 수 있게 한 뒤 바꿔 주세요'); return; }
      const p1 = await pin('새 비밀번호', PWH); if (!p1) return; if (pwBad(p1)) { toast(pwBad(p1)); return; } if (await pin('새 비밀번호 한 번 더') !== p1) { toast('두 비밀번호가 서로 달라요'); return; }
      toast('바꾸는 중…'); set(await lkChange(x.id, p0, p1)); toast('비밀번호를 바꿨어요' + (here && K ? (K.weak = 0, await bioRenew(p1)) : ''));
    } catch (e) { toast(errT(e)); }
  },
  bio: async () => {
    const w = view, b = q('[data-act=bio]'); if (w.bioRun || !K || !K.bio) return; w.bioRun = 1; if (b) { b.disabled = true; b.textContent = '확인하는 중…'; }
    try { { const z = sweep1(); await bioUnlock(); await z; } if (K && !VK && view === w) { w.vg = 0; paint(); return; } if (K && VK && view === w) { const { keep, ret, fd } = w; if (keep && items.has(keep)) { go(ret); await keepV(keep, fd); } else { go({ tab: 'vt' }); refresh(); } } }
    catch (e) {
      if (!K || view !== w) return; const m = e && e.message === '' ? '' : errT(e); if (NOWAY.test(m)) { w.noNet = 1; w.vg = 0; paint(); return; }
      if (e.lk === 'off' && st.lk) { const x = lkRow(K.lid); if (x) x.off = 1; } if (!K.bio || e.lk === 'off') { w.vg = 0; const p = q('#p1'); if (p) p.remove(); paint(); } if (m) { const r = q('[data-f=vopen] .e'); if (r) r.textContent = m; else toast(m); }
    } finally { w.bioRun = 0; if (b && b.isConnected) { b.disabled = false; b.textContent = '바이오인증으로 열기'; } }
  },
  bioReg: () => { const f = q('[data-f=vopen]'), b = f && f.querySelector('button.a'); if (!b || b.disabled || !K || K.bio || Date.now() - (view.bwT || 0) < 600) return; view.bwT = Date.now(); view.bw = view.bw ? 0 : 1; bwUp(); if (view.bw) q('#p1').focus(); },
  bioEnr: async () => { await enrGo(); bwAsk(); },
  rbio: async () => {
    const a = rGate, b = q('[data-act=rbio]'), er = q('[data-f=ropen] .e'); if (!a || a.run) return; a.run = 1; if (b) { b.disabled = true; b.textContent = '확인하는 중…'; }
    try { const c = bioApi(); if (!c) throw Object.assign(new Error(''), { code: 'X' }); let L; try { L = unb64(await c.unwrap(a.rl.id, a.rl.w, { title: '대화방 열기' })); } catch (e) { a.nk = e && e.code === 'NO_KEY'; throw new Error(bioErr(e && e.code ? e : { code: 'X' }).replace('비밀번호로', '자료함 비밀번호로')); } await gateGo(a, L); }
    catch (e) { if (er && er.isConnected) er.textContent = e && e.message === '' ? '' : errT(e); } finally { a.run = 0; if (b && b.isConnected) { b.disabled = false; b.textContent = '바이오인증으로 열기'; } }
  },
  roomSet: async () => {
    if (K.rl) { if (await ask({ title: '대화방 잠금을 끌까요?', text: '휴대폰 잠금이 풀려 있으면 누구나 대화방을 열 수 있어요.', ok: '끄기' })) { await roomOff(); toast('대화방 잠금을 껐어요'); if (K) paint(); } return; }
    if (!await chipOn()) { toast(NOCHIP); return; } if (!K) return;
    if (!K.lid || !K.lp) { toast(K.lid ? '자료함을 열어 긴 비밀번호로 먼저 바꿔 주세요' : '자료함 비밀번호를 먼저 만들어 주세요 · 바이오인증이 안 될 때 대신 써요'); return; }
    { const k0 = K, a = await getA(k0.acc); if (K !== k0) return; if (k0.cx) { toast('이 휴대폰에서는 대화방 잠금을 쓸 수 없어요 · ' + chN() + '이 열리지 않은 적이 있어요'); return; } if (k0.b2 || !k0.chip || !a || !a.cid || a.bk2) { toast('앱을 완전히 껐다 켠 뒤 다시 해 주세요'); return; } }   /* 1.25.0 새로 켠 앱에서 칩으로 정말 열린 것을 본 뒤에만: 잠그면 되돌아갈 열쇠가 없음 */
    if (!await bioCan() || !K) return;
    const p = await ask({ title: '바이오인증으로 대화방 잠그기', text: '대화방을 열 때마다 바이오인증을 확인해요. 바이오인증이 안 될 때는 자료함 비밀번호로 열어요.\n지금 자료함 비밀번호를 한 번 넣어 주세요.', input: '', pw: 1, max: 64, ok: '잠그기' }); if (!p || !K) return;
    toast('확인하는 중…'); await roomOn(p); toast('다음부터 대화방도 바이오인증으로 열려요'); if (K && calm()) paint();
  },
  bioSet: async () => {
    if (K.bio) { if (await ask({ title: '바이오인증을 끌까요?', text: '자료함은 비밀번호로만 열려요.', ok: '끄기' })) { await bioOff(); K.bioNo = 1; await updA(K.acc, a => { a.bioNo = 1; }); toast('껐어요'); paint(); } return; }
    if (!await bioCan() || !K) return;
    const p = await ask({ title: '바이오인증으로 자료함 열기', text: '자료함 비밀번호를 한 번 넣어 주세요. 이 휴대폰에 등록된 지문이나 얼굴이면 누구 것이든 열려요.', input: '', pw: 1, max: 64, ok: '켜기' }); if (!p || !K) return;
    if (pwBad(p)) { toast('자료함을 비밀번호로 열어 긴 비밀번호로 먼저 바꿔 주세요'); return; }
    toast('확인하는 중…'); await bioOn(p); toast('다음부터 바이오인증으로 열려요'); if (K && calm()) paint();
  },
  anew: () => gate('make', 1), net: () => netUp(),
  delVt: v => delVault([v]),
  delCh: async v => {
    const o = items.get(v); if (!await ask({ title: isN(o.room) ? '지울까요?' : '내 대화방에서 지울까요?', text: isN(o.room) ? '바로 지워지고 되돌릴 수 없어요.' : o.v ? '대화방에서만 사라지고, 자료함에 다운받은 것은 그대로 있어요.' : '내 쪽에서 바로 지워지고 다시 열 수 없어요.' + (o.mine ? ' 받은 분 쪽에는 그대로 있어요.' : ''), ok: '지우기' })) return;
    tellDel([o.id]); if (o.v) { o.h = 1; await saveItem(o); } else await gone([o]); leave(); toast('지웠어요');
  },
  ansOk: v => answer(items.get(v), true), ansKeep: v => answer(items.get(v), false),
  save: async () => { if (await toPhone(items.get(view.id))) toast('휴대폰에 저장했어요'); },
  report: async v => {
    const o = items.get(v), why = await ask({ title: o.kind === 'text' ? '이 글을 신고할까요?' : '이 자료를 신고할까요?', text: (o.kind === 'text' ? '이 글과' : '이 자료와') + ' 보낸 사람, 보낸 때만 관리자가 봐요. 다른 글과 자료는 그대로 비밀이에요.\n신고한 사람은 상대에게 알리지 않아요.', pick: WHY.map(x => [x, x]), ok: '신고하기' }); if (!why) return;
    toast('신고를 보내는 중…');
    try {
      const b = o.kind === 'text' ? null : await openData(o), r = await H.call({ op: 'rep', id: o.id, why, kind: KIND[o.kind], name: o.fn, mime: o.mime, size: b ? b.size : 0, text: o.kind === 'text' ? o.text : '' });
      for (let i = 0; b && i * r.part < b.size; i++) await H.call({ op: 'repPart', rid: r.rid, i, d: b64(new Uint8Array(await b.slice(i * r.part, (i + 1) * r.part).arrayBuffer())) });
      const f = personOf(o.f); toast('신고했어요 · 관리자가 확인할게요');
      if (f && await ask({ title: f.name + '님을 차단할까요?', text: '차단하면 더는 자료를 보낼 수 없어요.', ok: '차단', no: '그대로 두기' })) act(() => H.call({ op: 'block', c: o.f }), '차단했어요').then(() => ACT.blkRm(o.f));
    } catch (e) { toast('신고하지 못했어요 · ' + errT(e)); }
  },
  ansAll: async v => { const L = delIn(v); if (!L.length || !await ask({ title: `${drW(L)} ${L.length}개를 지울까요?`, text: '내 휴대폰에서 지워지고 다시 열 수 없어요.\n' + L.slice(0, 5).map(o => titleOf(o).slice(0, 40)).join('\n'), ok: '모두 지우기' }) || !K) return; tellDel(L.map(o => o.id), 1); await gone(L); leave(); toast('지웠어요'); V.badge(true); },
  delAll: async v => { if (await ask({ title: '모두에게서 지울까요?', text: '이미 받은 분에게는 \'지우기 요청\'이 가고, 승인한 분 쪽에서만 지워져요. 아직 받지 않은 분에게는 가지 않아요.', ok: '요청 보내기' })) delAsk(v); },
  file: () => { q('#file').click(); q('#att').hidden = true; }, pics: () => { q('#pics').click(); q('#att').hidden = true; }, camP: () => { q('#cam1').click(); q('#att').hidden = true; }, up: () => q('#vfile').click(), pinX: () => { view.pinX = 1; pin(); },
  emo: () => { const e = q('#emo'), b = q('[data-act=emo]'); q('#att').hidden = true; if (!e.firstChild) e.innerHTML = EMO.map(x => `<button type="button" data-act="emoji" data-v="${esc(x)}">${x}</button>`).join(''); e.hidden = !e.hidden; b.setAttribute('aria-expanded', String(!e.hidden)); if (!e.hidden) q('main').scrollTop = 1e9; },
  emoji: v => { const i = q('#txt'); if (!i || i.value.length + v.length > TEXT_MAX) return; const a = i.selectionStart, z = i.selectionEnd; i.value = i.value.slice(0, a) + v + i.value.slice(z); i.selectionStart = i.selectionEnd = a + v.length; view.text = i.value; tyIn(); },
  ncI: () => ask({ title: '앱을 보고 있을 때만 전화 받기', text: NCT, ok: '알겠어요', no: false }),
  /* 누르면 넷 중에서 고름. 모두 → 끔 으로 갈 때는 한 번 물음 */
  lvAsk: async v => {
    const g = groupOf(v), two = !isG(v), big = !!g && g.mem.length > 5, sr = srOf(v), w = awOf() ? `. 내가 글을 쓰면 ${awT()} 동안은 모두 알려요` : '', a = await ask({ title: roomName(v, 1) + ' 알림', cur: String(lvOf(v)), list: [['0', LV[0], '새 글이 올 때마다 알려요'], ['1', LV[1] + (big && !sr ? ' · 권해요' : ''), (sr ? "나를 찾는 글이 오면 '보안 대화방에서 나를 찾는 글이 왔어요'라고만 알려요. 이름은 나오지 않아요" : two ? '내 글에 온 답장만 알려요' : '나를 부른 글과 내 글에 온 답장만 알려요') + w], ['2', LV[2], '새 글이 와도 한 번만 알리고, 말앤말을 열어 볼 때까지 조용해요' + (sr ? '' : two ? '. 내 글에 온 답장은 바로 알려요' : '. 나를 부른 글은 바로 알려요') + w], ['3', LV[3], '이 방은 아무것도 알리지 않아요']].filter(x => !two || sr || x[0] !== '1' || lvOf(v) === 1), no: '닫기' });
    if (!K || a == null || +a === lvOf(v)) return; if (a === '3' && !lvOf(v)) return ACT.mute(v); await lvSet(v, +a);
  },
  xaT: async v => { if (xaOf(v)) delete box.xa[v]; else box.xa[v] = 1; await saveBox(); if (!K) return; puSoon(); paint(); V.badge(true); toast(xaOf(v) ? "알림을 줄인 방에서는 이 사람이 나를 불러도 알리지 않아요 · '모두'로 둔 방은 그대로 알려요" : '이 사람이 나를 부르면 다시 알려 드려요'); }, allRm: () => { view.rmA = 1; paint(); },
  awS: async v => { box.aw = +v; await saveBox(); puSoon(); paint(); },
  caT: v => { const i = q('#txt'); if (!i) return; const x = whoC(view, i.value).L.find(y => y[0] === v); if (!x) return; view.cx = Object.assign({}, view.cx, { [v]: x[1] ? 0 : 1 }); caBar(); dftSoon(); if (txF) i.focus(); },
  nfGo: v => go({ pg: 'nf', k: v, bk: view }),
  sugY: v => lvSet(v, 1).then(() => { view.sg = 0; if (view.pg === 'room') paintLog(true); }), sugN: async v => { nlPut(v, { s: 1 }); view.sg = 0; await saveBox(); if (view.pg === 'room') paintLog(true); },
  qaY: async () => { const L = qaL(); view.qu = L; for (const k of L) nlPut(k, { l: 1, s: 1 }); box.nq = 1; await saveBox(); if (!K) return; puSoon(); paint(); V.badge(true); toast('이제 이 방들에서도 나를 부른 글은 알려 드릴게요'); }, qaN: async () => { box.nq = 1; await saveBox(); if (K) paint(); },
  qaU: async () => { for (const k of view.qu || []) if (muted(k)) nlPut(k, { l: 3, s: 0 }); view.qu = null; delete box.nq; await saveBox(); if (!K) return; puSoon(); paint(); V.badge(true); toast('원래대로 돌렸어요'); },
  mute: async v => {
    if (isN(v)) return;
    if (alSrv()) {
      if (muted(v)) return lvSet(v, 0); if (srOf(v) || !isG(v)) return lvSet(v, 3); const g = groupOf(v), a = await ask({ title: '그래도 나를 부른 글은 알려 드릴까요?', text: '이 방의 다른 글은 조용히 둘게요. 나를 부른 글과 내 글에 온 답장만 알려 드려요.' + awS1() + ' 알림에 글 내용은 나오지 않아요.' + (g && g.mem.length > 5 ? '\n사람이 많은 방에서는 이 방법을 권해요.' : ''), list: [['1', '네, 나를 부른 글은 알려 주세요'], ['3', '아니요, 모두 꺼 주세요']], no: '닫기' });
      if (!K) return; if (a == null) { if (calm()) paint(); return; } return lvSet(v, +a);
    }
    const w = qui(v); if (muted(v)) delete box.mute[v]; else box.mute[v] = 1; await saveBox(); puSoon(); if (calm() || view.pg === 'arc') paint(); V.badge(true); toast(!muted(v) ? w ? '알림을 켰어요 · 목록으로 돌아왔어요' : '이 방의 알림을 켰어요' : qui(v) ? "알림을 껐어요 · '조용한 방'으로 옮겼어요" : '이 방의 알림을 껐어요'); },
  vset: async () => { const v = await ask({ title: '보기 · 정리', list: [['all', '전체 보기'], ['room', '대화방별로 보기'], ['fd', '내 폴더 보기'], ['new', '새 폴더 만들기'], ['sel', '여러 개 고르기']], no: '닫기' }); if (!v || !VK) return; if (v === 'new') ACT.fdNew(); else if (v === 'sel') { view.vm = ''; view.sel = []; paint(); } else ACT.vm(v === 'all' ? '' : v); },
  mfC: () => { const i = q('#mfi'); view.mq = i.value = ''; mfd(); i.focus(); }, mfG: v => { const x = mfR[+v]; if (!x) return; if (x.me === 'me') ACT.me(); else if (x.me) go({ pg: mePg(x.me), tab: 'me', bk: { pg: 'set', tab: 'me', mq: view.mq } }); else endThen(() => { V.close(); x.go(); }); },
  pg: v => go({ pg: v, tab: 'me', bk: { pg: 'set', tab: 'me' } }), useRe: () => go({ pg: 'use', tab: 'me', bk: { pg: 'set', tab: 'me' } }), fz: async v => { box.fz = +v; await saveBox(); paint(); }, me: () => { if (H.me) endThen(() => { V.close(); H.me(); }); else toast('앱 첫 화면의 [내정보]에서 바꿀 수 있어요'); }, cutNo: () => { stopCut(); barMode = ''; paintBar(); toast('동영상 보내기를 취소했어요'); }, recNo: () => { stopRec(true); },
  dic: async () => {
    if (dic) { dicOff(); return; } if (!box.ds) bpMk(); const w = view, i = q('#txt'); if (!i) return; q('#att').hidden = true; q('#emo').hidden = true;
    if (srOf(w.k)) { toast('보안 대화방에서는 말소리가 밖으로 나가지 않게 받아쓰기를 쓰지 않아요'); return; } if (!SR()) { i.focus(); toast(NODIC); return; }
    if (!box.dcy) { if (!await ask({ title: '말로 쓸까요?', text: '휴대폰의 받아쓰기 기능(애플 · 구글)이 말소리를 글로 바꿔요. 소리가 그 회사 서버로 갈 수 있어요.\n말앤말은 소리를 저장하지 않아요.', ok: '말로 쓰기' }) || view !== w || !K) return; box.dcy = 1; saveBox(); } dicGo();
  },
  dicL: () => { box.dcl = box.dcl === 'en-US' ? 'ko-KR' : 'en-US'; saveBox(); dicOff(); dicGo(); },
  rec: async () => { q('#att') && (q('#att').hidden = true); if (rec) { stopRec(false); return; } const w = view; await startRec(); if (rec && view !== w) stopRec(true); paintBar(); },
  sendTxt: () => { dicOff(); const w = view, x = (w.text || '').trim(), e = q('#txt'); if (!x) return; if (w.edm) { const id = w.edm; if (!edOk(items.get(id))) { toast('보낸 지 15분이 지나 고칠 수 없어요'); return; } ACT.edX(); edGo(id, x); return; } tyEnd(); w.text = ''; dftPut(w.k, ''); attX(); q('.ts').hidden = true; if (e) { const up = !TCH || txF || root.activeElement === e; e.value = ''; e.style.height = '42px'; if (up) e.focus(); } { const C = whoC(w, x); outQ.push({ i: 'o' + hex(rnd(6)), mid: oqId({ k: w.k, t: x }), k: w.k, t: x, q: qOf(w.rq, w.k) ? w.rq : '', ...xtC(C), cx: w.cx, ap: w.ap }); w.cx = w.ap = null; dfC.delete(w.k); oqSoon(); } atBar(); w.rq = ''; qBar(); outShow(); if (!sending) pumpT(); },
  outRe: v => { const o = outQ.find(x => x.i === v); if (!o) return; outQ.forEach(x => { if (x.k === o.k) x.bad = 0; }); outShow(); if (!sending) pumpT(); },
  outX: async v => { const z = outQ.find(x => x.i === v); if (z && z.bad && z.sc) await scDel(z.sc); outQ = outQ.filter(x => x.i !== v || !x.bad); oqKeep(); outShow(); },
  linkOn: () => { if (!K) { newDev(1); return; } if (st && st.other) go({ pg: 'link', tab: view.tab || 'ch', bk: { tab: view.tab || 'ch' } }); }, linkGo2: () => pairGo(), linkNo: () => { pairX(); if (srv19()) newDev(1); else gate('make', farI || 1); }, linkQr: () => pairGo(), askGo: () => askGo(), askBk: () => { const id = askW && askOld(); askX(); pairX(); if (id) H.call({ op: 'askGet', id, x: 1 }).catch(() => { }); view.gate = ''; start(); }, askNew: () => { const id = askW && askOld(); askX(); if (id) H.call({ op: 'askGet', id, x: 1 }).catch(() => { }); gate('make', farI || 1); },
  askRe: v => { askSkip.delete(v); askTick(); if (!askR) toast('요청이 끝났어요 · 새 기기에서 다시 해 주세요'); },
  devAll: async () => { await devNow(); if (!K || !st || !await ask({ title: '다른 기기를 모두 끊을까요?', text: '이 기기만 남고 모두 끊겨요. 끊긴 기기를 다음에 열 때 거기에 있는 글과 자료가 지워져요. 이 기기에 있는 것은 그대로예요.' + MYX + onlyT('*', '다른 기기'), ok: '모두 끊기' })) return; act(() => H.call({ op: 'devX', id: 'all' }), '다른 기기를 모두 끊었어요'); },
  devTake: async () => { await devNow(); if (!K || !st) return; const m = (st.devs || []).find(d => d.main); if (!m || !await ask({ title: '중심 기기를 잃어버렸나요?', text: `지금 중심 기기는 '${m.name}'예요. ` + '그 기기의 연결을 끊고 이 기기가 중심이 돼요. 그 기기는 새 글을 더 받지 못하고, 인터넷에 연결해 말앤말을 열면 거기에 있는 글과 자료함이 지워져요. 되돌릴 수 없어요.' + onlyT(m.id, '그 기기', 1), ok: '끊기' })) return; act(() => H.call({ op: 'devTake' }), '잃어버린 기기를 끊었어요'); },
  devAdd: () => go({ pg: 'scan', tab: 'me', bk: { pg: 'dev', tab: 'me', bk: { pg: 'set', tab: 'me' } } }),
  devX: async v => {
    const myT = me => me ? (myL().length ? '\n이 기기의 나와의 대화도 함께 지워져요. 이 기기에만 있어서 되찾을 수 없어요.' : '') : MYX;
    await devNow(); if (!K || !st) return;
    const me = v === st.dv, d = (st.devs || []).find(x => x.id === v); if (!d || !await ask({ title: me ? '이 기기의 연결을 끊을까요?' : `'${d.name}'의 연결을 끊을까요?`, text: (me ? '이 기기에 있는 글과 자료가' : '그 기기를 다음에 열 때 거기에 있는 글과 자료가') + ' 지워져요. 다른 기기에 있는 것은 그대로예요.' + myT(me) + onlyT(v, me ? '이 기기' : '그 기기'), ok: '끊기' })) return;
    if (me) { try { await H.call({ op: 'devX', id: v }); await dropMe('연결을 끊고 이 기기의 자료를 지웠어요'); } catch (e) { toast(errT(e)); } return; } act(() => H.call({ op: 'devX', id: v }), '연결을 끊었어요');
  },
  vOff: async v => { const d = (st.devs || []).find(x => x.id === v); if (!d || !await ask({ title: `'${d.name}'의 자료함을 막을까요?`, text: '그 기기에서만 자료함이 열리지 않아요. 이미 열려 있으면 인터넷에 연결되어 새로 확인할 때 잠겨요. 풀 때는 자료함 비밀번호가 필요해요.\n비밀번호를 아는 사람은 막을 수 없어요. 잃어버린 기기는 연결을 끊고 비밀번호를 바꿔 주세요.', ok: '막기' })) return; act(() => H.call({ op: 'lk', a: 'offd', d: v }), '그 기기의 자료함을 막았어요'); },
  vOn: async v => { if (!K.lid) { toast('이 기기에서 자료함을 한 번 연 뒤에 풀 수 있어요'); return; } const p = await ask({ title: '자료함 비밀번호', text: '', input: '', pw: 1, max: 64 }); if (!p) return; act(async () => (await lkCall(st.vg.g > 0 ? st.vg.lid : K.lid, p, 'ond', { d: v })).r, '다시 열 수 있어요'); },
  mkV: () => { const { keep, ret, fd } = view; go({ tab: 'vt', keep, ret, fd, mk: 1 }); },
  fgJ: async () => {
    const own = !!K.vpk, r = await ask({ title: '비밀번호를 잊었나요?', text: '그 자료함을 쓰는 기기에서 바이오인증이나 복구 번호로 연 뒤 새 비밀번호를 정하면, 여기서도 새 비밀번호로 열려요.' + (own ? '\n이 기기에 있는 자료는 합치지 않아도 그대로 쓸 수 있어요.' : '\n그 자료함을 다시 열 수 없으면 이 기기에 따로 만들 수 있어요.'), list: own ? [['ok', '알겠어요']] : [['ok', '알겠어요'], ['mk', '이 기기에 따로 만들기']], no: '닫기' }); if (r === 'mk' && K && !K.vpk) ACT.mkV();
  },
  /* 비밀번호가 기억나지 않는 사람: 바이오인증으로 연 뒤 새 비밀번호를 만듦. 바이오인증 등록은 새것이 만들어질 때까지 그대로 */
  bioN: async () => {
    const w = view; if (w.bioRun || !K || !K.bio) return; const k = K; w.bioRun = 1; k.opn = 1; try { await bioUnlock(); if (K === k && VK) k.weak = 4; } catch (e) { const m = e && e.message === '' ? '' : errT(e); if (m) toast(m); } finally { w.bioRun = 0; k.opn = 0; }
    if (K === k && view === w) { if (VK) { const { keep, ret, fd } = w; go({ tab: 'vt', keep, ret, fd }); } else if (!K.bio) { w.vg = 0; paint(); } }
  },
  vget: async v => { let r; try { r = await vmAsk(v); } catch (e) { toast(errT(e)); return; } toast(r === 'none' ? '지금은 이 자료가 있는 기기를 찾을 수 없어요 · 그 기기에서 말앤말 대화방을 한 번 열어 주세요' : r === 'full' ? '이 기기에 저장 공간이 모자라요' : '쓰던 기기에 부탁했어요'); if (K) paint(); },
  vfOk: async () => { delete box.vfull; box.va = ''; await saveBox(); vmSoon(1); if (K) paint(); },
  sfOn: async () => { const D = isPc() ? '이 PC' : '이 기기'; if (!await ask({ title: `보안 파일을 ${D}에도 둘까요?`, text: `${D}를 함께 쓰는 사람이 있으면 보안 파일을 볼 수 있어요. 나만 쓰는 기기에서만 켜 주세요. 끄면 ${D}에 있는 보안 파일은 지워져요.`, ok: `${D}에도 두기` }) || !K) { if (K && view.pg === 'dev') paint(); return; } box.sf = 1; await saveBox(); hold.clear(); if (view.pg === 'dev') paint(); toast('보안 파일을 받아 올게요'); refresh(); },
  rcxOk: async () => { delete box.rcx; await saveBox(); if (K) paint(); },
  sfOff: async () => { if (!await ask({ title: '이 기기의 보안 파일을 지울까요?', text: '이 기기의 대화방에 있는 보안 파일이 지워져요. 자료함에 담아 둔 것은 자료함에 남고, 휴대폰에 있는 것도 그대로예요.', ok: '끄고 지우기' }) || !K) { if (K) paint(); return; } delete box.sf; for (const o of [...items.values()]) if (sec(o) && o.n && o.f !== 'own') { if (!o.v) await dropItem(o.id); else if (!o.h) { o.h = 1; await saveItem(o); } } await saveBox(); if (K) paint(); toast('지웠어요'); },
  blkS: v => { view.opn = [...(view.opn || []), v]; paintLog(true); },
  repU: async v => {
    const f = personOf(v); if (!f) return; const why = await ask({ title: f.name + '님을 신고할까요?', text: '누구를 왜 신고했는지만 관리자에게 가요. 대화 내용은 가지 않아요. 글이나 자료를 함께 보내려면 그 글을 길게 눌러 신고해 주세요.', pick: WHY.map(x => [x, x]), ok: '신고하기' }); if (!why) return;
    try { await H.call({ op: 'repU', c: v, why }); toast('신고했어요 · 관리자가 확인할게요'); if (await ask({ title: f.name + '님을 차단할까요?', text: '차단하면 더는 자료를 보낼 수 없어요.', ok: '차단', no: '그대로 두기' })) act(async () => { const r = await H.call({ op: 'block', c: v }); view = { tab: 'fr' }; return r; }, '차단했어요').then(() => ACT.blkRm(v)); } catch (e) { toast('신고하지 못했어요 · ' + errT(e)); }
  },
  here: async () => {
    if (hereRun || !await ask({ title: srv17() ? '이 기기를 중심으로 쓸까요?' : '이 기기에서 다시 쓸까요?', text: (srv17() ? '다른 기기는 모두 연결이 끊기고, 연결해 둔 PC에 있던 자료는 지워져요. ' : '새 글과 자료를 이 기기로 받아요. 다른 기기에서는 받지 못하고, ') + '친구에게는 \'앱을 다시 설치했거나 휴대폰을 바꿨어요\'라고 나와요.', ok: '이 기기에서 쓰기' }) || !K || hereRun) return;
    const k = K; hereRun = 1; const see = () => { if (K !== k) return; if (view.pg === 'room') { barMode = ''; paintBar(); paintLog(true); } else if (!view.pg || view.pg === 'dev') paint(); }; see();
    try { const s = await H.call({ op: 'reg', pk: b64u(k.pk), reset: 1, name: dvName() }); hereRun = 0; if (K !== k) return; if (s.rooms && s.pk === b64u(k.pk)) { st = Object.assign(stOk(s), { off: (s.now || Date.now()) - Date.now() }); see(); toast('이제 이 기기에서 써요'); } await sync(s); see(); }
    catch (e) { hereRun = 0; if (K === k) { see(); toast(errT(e)); } } V.badge(true);
  },
  forgotV: () => { const { keep, ret, fd } = view; go({ pg: 'fgt', tab: view.tab || 'vt', bk: view.pg === 'pw' ? { pg: 'pw', tab: 'me', bk: { pg: 'set', tab: 'me' } } : { tab: 'vt', keep, ret, fd }, keep, ret, fd }); }, wipeV: () => forgotV(),
  hint: async () => {
    const f = q('#hf'); if (!f) { const a = await getA(K ? K.acc : await accId()).catch(() => null); await ask({ title: '비밀번호 힌트', text: (a && a.hint) || '적어 둔 힌트가 없어요. 힌트는 [내정보] → [비밀번호 변경]에서 적을 수 있어요.', ok: '확인', no: false }); return; }
    f.hidden = !f.hidden; if (f.hidden) return; const i = q('#ph'); if (!i.dataset.on) { const a = K && await getA(K.acc).catch(() => null); if (!i.isConnected) return; i.dataset.on = '1'; if (a && a.hint && !i.value && q('#p0')) i.value = a.hint; } foc1(i);
  },
  rcSet: async () => {
    if (!rcOk()) return; const w = view, has = rcHas(), k = K, id = k.lid;
    const a = has ? await ask({ title: '복구 번호', text: '비밀번호를 잊었을 때 자료함을 여는 번호예요.', list: [['new', '새로 만들기', '쓰던 번호는 더 쓸 수 없어요'], ['del', '지우기', '비밀번호를 잊으면 자료함을 열 수 없어요']] }) : await ask({ title: '복구 번호를 만들까요?', text: '비밀번호를 잊어도 자료를 살릴 수 있는 번호예요.\n대신 번호를 적은 종이와 이 기기를 함께 가진 사람도 자료함을 열 수 있어요.', ok: '만들기' }) && 'new'; if (!a || K !== k) return;
    const p = await ask({ title: '지금 자료함 비밀번호', input: '', pw: 1, max: 64 }); if (!p || K !== k || view !== w) return; toast('확인하는 중…');
    try {
      if (a === 'del') { const s = (await lkCall(id, p, 'rdel')).r; if (s.lk) st.lk = s.lk; if (view === w) paint(); toast('복구 번호를 지웠어요'); return; }
      const c = [...rnd(24)].map(x => B32[x & 31]).join(''), S = await lkHalf(id, p); let n; try { n = await lkMake(rcId(id), c, S); } finally { S.fill(0); }
      const s = (await lkCall(id, p, 'rset', { s2: n.s, au2: n.au, w2: n.w })).r; if (K !== k) return; if (s.lk) st.lk = s.lk; if (view !== w) { toast('복구 번호를 보여 드리지 못했어요 · 다시 만들어 주세요'); return; } go({ pg: 'rc', tab: 'me', code: c, bk: { pg: 'sec', tab: 'me', bk: { pg: 'set', tab: 'me' } } });
    } catch (e) { toast(errT(e)); }
  },
  rcDone: async () => { const w = view, c = w.code || '', v = await ask({ title: '잘 적었는지 볼게요', text: '종이에 적은 번호의 마지막 네 글자를 넣어 주세요.', input: '', max: 8, ok: '확인' }); if (v == null || v === false || view !== w) return; if (String(v).toUpperCase().replace(/[^A-Z0-9]/g, '') !== c.slice(-4)) { toast('네 글자가 달라요 · 종이를 다시 확인해 주세요'); return; } w.code = ''; go(w.bk); toast('복구 번호를 만들었어요'); },
  puGo: async () => {
    const old = box.pu; box.pu = Object.assign({}, old, { on: 1 });
    try { await puSet(true); if (!K || !box) return; puDone = K.acc; seeing(); await saveBox(); toast('알림을 켰어요'); } catch (e) { if (!K || !box) return; if (!puOk()) { box.pu = old; await paLate(); } else await saveBox(); toast(errT(e)); }
    if (!K) return; puCard(); if (view.pg === 'noti') paint();
  },
  puLate: () => paLate(),
  puHow: async () => { await ask({ title: '홈 화면에 추가하기', text: '1. 사파리 아래쪽(아이패드는 위쪽)의 공유 단추를 눌러요\n2. [홈 화면에 추가]를 눌러요\n3. 홈 화면에 생긴 말앤말 아이콘으로 열어요\n4. 대화방에서 [알림 받기]를 눌러요', ok: '알겠어요', no: false }); if (K && box) await paLate(); },
  puZ: async v => { box.pu = Object.assign({}, box.pu, { until: +v ? Date.now() + st.off + v * 3600000 : 0 }); try { await puSet(); await saveBox(); paint(); toast(+v ? v + '시간 동안 알림을 껐어요' : '알림을 다시 켰어요'); } catch (e) { toast(errT(e)); } },
  allCh: () => { unr = 0; paint(); },
  ds: async v => { box.ds = v === 'snd' ? '' : v; await saveBox(); if (v === 'snd') bpMk(); paint(); if (v !== 'off') setTimeout(bp, 60); },
  forgot: () => restart(), reset: () => restart()
};
async function newFolder() { const n = await ask({ title: '새 폴더 이름', input: '', max: 20, ok: '만들기' }); if (!n) return ''; const id = 'f' + hex(rnd(6)); box.folders.push({ id, name: n, u: now1() }); box.fq = 1; await saveBox(); vmSoon(); return id; }
async function mover(ids) {
  let to = await ask({ title: '어느 폴더로 옮길까요?', list: [...box.folders.map(f => [f.id, f.name]), ['-', '받은 대화방 묶음으로'], ['+', '+ 새 폴더 만들기']] }); if (!to) return;
  if (to === '+') { to = await newFolder(); if (!to) return; }
  for (const id of ids) { const o = items.get(id); if (o) { o.folder = to === '-' ? '' : to; await saveItem(o); } } view.sel = null; paint(); toast('옮겼어요');
}
/* 자료함에서 지우기: 공부방에도 없으면 완전히 지움 */
async function delVault(ids) {
  const L = ids.map(i => items.get(i)).filter(Boolean), end = L.filter(o => o.h);
  if (!await ask({ title: L.length > 1 ? `${L.length}개를 자료함에서 지울까요?` : '자료함에서 지울까요?', text: (!end.length || L.every(o => !o.h || (o.cp && items.has('m' + o.id.slice(1)))) ? '대화방에는 그대로 남아 있어요.' : (end.length === L.length ? '' : '대화방에도 있는 자료는 대화방에 남아요. 나머지는 ') + '완전히 지워지고 다시 열 수 없어요.') + (vdOn() ? '\n내 모든 기기의 자료함에서 지워져요.' : ''), ok: '지우기' })) return;
  await vdSay(L.map(o => o.id)); for (const o of L) if (!o.h) { o.v = 0; o.folder = ''; await saveItem(o); } await gone(end); view.sel = null; leave(); toast('지웠어요');
}
/* 내 기기에서 완전히 없앰 (지우기 요청이 와 있었으면 승인으로 알림 · 보낸 것이면 서버 목록도 치움) */
async function gone(L) { const S = []; for (const o of L) { if (!st.other) { if (o.dr) { ansd.add(o.id); S.push({ op: 'delans', id: o.id, a: 'ok' }); } if (o.mine && o.f !== 'own' && !o.cp && !isN(o.room)) S.push({ op: 'hide', id: o.id }); } const m = o.dr; await dropItem(o.id); if (m) await goneMark(o); } (async () => { for (const b of S) { try { await H.call(b); } catch (e) { } if (b.op === 'delans') { lastMut = Date.now(); ansd.delete(b.id); } } })(); }
/* 방 통째로: 서버에는 하나하나 알리지 않음 (지우기 요청은 다음에 맞출 때 저절로 승인됨) */
/* 방이 없어지거나 내가 그 방에서 빠지면(dead), 받은 보안 파일은 자료함에 담은 것도 지움. 잠긴 자료함 안의 것은 적어 두었다가 비밀번호를 넣을 때 지움 */
const secGone = o => { const t = box.dead && box.dead[keyOf(o)], w = box.wip && box.wip[keyOf(o)]; return !!w && sec(o) && o.at <= w || !!t && sec(o) && !o.mine && (!!o.room || o.at <= t); };
/* 방은 두고, 내 휴대폰에서 그 방의 글 · 파일 · 보안 파일 · 방 열쇠를 모두 없앰 */
const dropInq = k => { for (const [id, x] of [...inq]) if ((x.m.r || x.m.f) === k) inq.delete(id); };
/* 방과 자료함에 담은 것은 두고, 그 방의 글과 파일만 */
async function emptyRoom(k) { outQ = outQ.filter(x => x.k !== k); dropInq(k); if (box.pn) delete box.pn[k]; if (box.bm) delete box.bm[k]; dftX(k); await saveBox(); for (const o of inRoom(k)) if (o.v) { o.h = 1; await saveItem(o); } else await dropItem(o.id); await prune([k]); }
async function byeDo(k) { if (people(k).some(x => x.ok)) sendOne({ kind: 'room', text: JSON.stringify({ lv: 1 }) }, k, 0, () => { }).catch(() => { }); dropInq(k); await clearRoom(k, true); }
async function wipeRoom(k) {
  (box.wip = box.wip || {})[k] = Date.now() + ((st && st.off) || 0); for (const [id, x] of [...inq]) if ((x.m.r || x.m.f) === k) inq.delete(id);
  for (const o of [...items.values()]) if (keyOf(o) === k && (!o.h || secGone(o))) { if (o.v && !sec(o)) { o.h = 1; await saveItem(o); } else await dropItem(o.id); }
  for (const id in box.vr || {}) if (box.vr[id] === k) { delete box.vr[id]; await dropLocked(id); } await saveBox(); await prune([k]);
}
async function clearRoom(k, dead = true, more) {
  if (box.bm) delete box.bm[k]; if (box.pn) delete box.pn[k]; if (box.pf) delete box.pf[k]; dftX(k);
  outQ = outQ.filter(x => x.k !== k);
  if (dead) { (box.dead = box.dead || {})[k] = Date.now() + ((st && st.off) || 0); await saveBox(); for (const o of [...items.values()]) if (keyOf(o) === k && secGone(o)) await dropItem(o.id); for (const id in box.vr || {}) if (box.vr[id] === k) { delete box.vr[id]; await dropLocked(id); } }
  box.past[k] = { n: rmN(k), p: picOf(k) }; if (box.arc) delete box.arc[k]; for (const x of ['open', 'mute', 'nl', 'nc', 'dlw', 'nk', 'rooms']) if (x !== 'nk' || !friendOf(k)) delete box[x][k]; await saveBox(); for (const o of inRoom(k)) if (o.v) { o.h = 1; await saveItem(o); } else await dropItem(o.id);
  if (!vids.size && ![...items.values()].some(o => keyOf(o) === k)) { delete box.past[k]; await saveBox(); } if (!more) await prune([k]);   /* 방 열쇠도 없앰 */
  if (view.pg === 'item' && !items.has(view.id)) go(view.bk && view.bk.pg !== 'room' ? view.bk : { tab: view.bk ? 'ch' : 'vt' });   /* 보던 보안 파일이 사라짐 */
}
function leave() { if (view.pg === 'item') go(view.bk || { tab: 'vt' }); else if (view.pg === 'room') paintLog(); else paint(); }
/* 상대가 지워 달라고 한 것을 지운 자리에 남기는 표시. 파일 이름이나 내용은 적지 않음 */
const goneMark = async o => { const k = keyOf(o); if (o.mine || !(isG(k) ? groupOf(k) : friendOf(k))) return; await note(k, `🗑 ${nameOf(o.f)}님이 보낸 ${sec(o) ? '보안 파일이' : { text: '글이', image: '사진이', audio: '음성이', video: '동영상이', pdf: 'PDF가' }[o.kind] || '파일이'} 지워졌어요`, o.at).catch(() => { }); };
/* 1.10.4 자료함을 보여 주기 전에 서버에 먼저 물어, 없어진 방의 보안 파일을 지우고 나서 엶 (여는 것과 동시에 물어 시간을 줄임) */
const sweep1 = () => Promise.race([sync().catch(() => { }), wait(15000)]);
async function answer(o, ok) {
  if (!o) return; try { if (!st.other) { const id = o.id; ansd.add(id); H.call({ op: 'delans', id, a: ok ? 'ok' : 'keep' }).then(() => { lastMut = Date.now(); }, () => { }).then(() => ansd.delete(id)); } if (ok) { tellDel([o.id], 1);   /* 답이 못 가면 다음 확인 때 저절로 다시 감 */
       await dropItem(o.id); await goneMark(o); leave(); toast('지웠어요'); } else { o.dr = 0; await saveItem(o); if (view.pg === 'room') paintLog(); else paint(); toast('보관하기로 했어요'); } V.badge(true); } catch (e) { toast(errT(e)); }
}
async function restart() {
  if (!await ask({ title: '대화방과 자료함을 새로 시작할까요?', text: '이 기기의 대화와 자료가 모두 사라지고 되돌릴 수 없어요. 친구 연결은 남고, 친구에게는 \'앱을 다시 설치했거나 휴대폰을 바꿨어요\'라고 나와요.', ok: '모두 지우고 새로 시작' })) return;
  if (await ask({ title: '정말 지울까요?', text: '확인을 위해 \'새로 시작\' 이라고 적어 주세요.', input: '', ok: '지우기' }) !== '새로 시작') { toast('그대로 두었어요'); return; }
  const acc = await accId(); lock(); await wipe(acc); start();
}
function onClick(e) { if (lpF) { lpF = false; e.preventDefault(); return; } if (view.ms && view.pg === 'room') { const l = e.target.closest('.ln.ms'), x = l && l.querySelector('.mk1'); if (x) { e.preventDefault(); ACT.msT(x.dataset.v); return; } } const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; e.preventDefault(); if (winRow(b)) return; const f = ACT[b.dataset.act], x = b.dataset.v, r = K && st && st.other && NEED.includes(b.dataset.act) ? mine1().then(y => { if (y) return f(x); }) : f(x); if (r && r.catch) r.catch(x => toast(errT(x))); }
async function onChange(e) {
  const t = e.target;
  if (t.id === 'rimg') { const f = t.files[0], w = view; t.value = ''; if (!f) return; try { const d = await rImg(f); if (view !== w || !K) return; w.im = d; w.pic = -1; const p = q('.pcu'); p.classList.add('on'); (p.querySelector('img') || p.querySelector('span')).outerHTML = `<img src="${esc(d)}" alt="고른 사진">`; root.querySelectorAll('.pcs button').forEach(b => b.setAttribute('aria-pressed', 'false')); } catch (e) { toast(errT(e)); } return; }
  if (t.id === 'rol') { const k = view.k, w = box.rooms[k], g = groupOf(k); if (!w || !g || g.own !== st.code) return; w.ol = t.checked ? 0 : 1; if (!('pp' in w)) w.pp = -1; w.nv = Math.max(now1(), (w.nv || 0) + 1); w.rq = 1; await saveBox(); await rnNote(k, '', 0, 0, 1); toast(w.ol ? '방장만 바꿀 수 있어요' : '이제 누구나 바꿀 수 있어요'); refresh(); return; }
  if (t.id === 'shw') { for (const x of ['#p0', '#p1', '#p2']) { const e = q(x); if (e) pwFix(e); } kvSet(); return; }
  if (t.id === 'sr0') { view.sr = t.checked ? 1 : 0; return; }
  if (t.id === 'ttl0') { box.ttl = t.checked ? 1 : 0; await saveBox(); return; }
  if (t.id === 'sf') { t.checked ? ACT.sfOn() : ACT.sfOff(); return; }
  if (t.id === 'sh1') { box.shO = t.checked ? 1 : 0; await saveBox(); const y = await shNow(); if (!K) return; toast(!y ? '바꾸지 못했어요 · 앱을 다시 연 뒤 한 번 더 해 주세요' : box.shO ? '공유 창에 보여요' : '공유 창에서 뺐어요'); return; }
  if (t.id === 'ty1') { const on = t.checked ? 1 : 0; t.disabled = true; try { await ready(); if (!on) tyEnd(); await H.call({ op: 'tp', on }); if (!K) return; st.ty = on; if (!on) { tyM.clear(); tyArm(); } toast(on ? '입력 중 표시를 켰어요' : '입력 중 표시를 껐어요'); await refresh(); } catch (z) { toast(errT(z)); } if (K && view.pg === 'prv') paint(); return; }
  if (t.id === 'fa1') { const on = t.checked ? 1 : 0; t.disabled = true; try { await ready(); await H.call({ op: 'fa', on }); if (!K) return; st.fa = on; toast(on ? '같은 대화방 사람은 바로 친구가 돼요' : '이제 허락해야 친구가 돼요'); await refresh(); } catch (z) { toast(errT(z)); } if (K && view.pg === 'prv') paint(); return; }
  if (t.id === 'kin1') { const on = t.checked ? 1 : 0; t.disabled = true; try { await ready(); await H.call({ op: 'kin', on }); if (!K) return; st.kin = on; await refresh(); if (K) toast(on ? '촌수를 보여요' : '촌수를 껐어요'); } catch (z) { toast(errT(z)); } if (K && view.pg === 'prv') paint(); return; }
  if (t.id === 'rr1') { const on = t.checked ? 1 : 0; t.disabled = true; try { await ready(); const x = await H.call({ op: 'rr', on }); if (!K) return; st.prof = x.prof; toast(on ? '읽음 표시를 켰어요' : '읽음 표시를 껐어요'); await refresh(); } catch (z) { toast(errT(z)); } if (K && view.pg === 'prv') paint(); return; }
  if (t.id === 'ttl') { const k = view.k, on = t.checked ? 1 : 0; act(() => H.call(isG(k) ? { op: 'ttl', r: k, on } : { op: 'ttl', c: k, on }), on ? '하루 뒤 지우기를 켰어요' : '하루 뒤 지우기를 껐어요').then(() => { const e = q('#ttl'); if (e && view.k === k) e.checked = ttlOf(k); }); return; }
  if (/^pu[123]$/.test(t.id)) { const on = t.checked; t.disabled = true; try { await puTog(t.id, on); } catch (x) { toast(errT(x)); if (K) paint(); } return; }
  if (/^pn[01]$/.test(t.id)) { const a = mh(q('#pn0').value), b = mh(q('#pn1').value); if (a == null || b == null) return; if (a === b) { toast('시작과 끝을 다르게 정해 주세요'); return; } box.pu = Object.assign({}, box.pu, { night: [a, b] }); await saveBox(); puSoon(); return; }
  if (t.dataset.mu) { ACT.mute(t.dataset.mu); return; }
  if (t.dataset.fv) { const k = view.k, c = t.dataset.fv, p = (nlOf(k).p || []).filter(x => x !== c); if (t.checked && p.length > 9) { t.checked = false; toast('열 명까지 고를 수 있어요'); return; } nlPut(k, { p: t.checked ? [...p, c] : p }); await saveBox(); puSoon(); return; }
  if (t.dataset.pf) { ACT.pfT(t.dataset.pf); return; }
  if (t.dataset.nc) { const k = t.dataset.nc; if (t.checked) box.nc[k] = 1; else delete box.nc[k]; await saveBox(); puSoon(); toast(box.nc[k] ? '앱을 보고 있을 때만 울려요' : '앱을 닫아 두어도 울려요'); return; }
  if (t.id === 'vfile') { const F = [...t.files]; t.value = ''; if (F.length && VK) await putOwn(F); return; }
  if (!['file', 'pics', 'cam1'].includes(t.id)) return; const F = [...t.files]; t.value = ''; await takeF(F);
}
/* 고른 것 · 붙여 넣은 것 · 끌어다 놓은 것: 모두 같은 확인 창을 거쳐 보냄 */
const dropOk = () => !!(K && host && host.isConnected && view.pg === 'room' && !view.ms && !view.edm && barMode === 'on' && !sending && !cut && !root.querySelector('.dlg'));
async function takeF(F) {
  const w = view, L = [];
  for (const f of F) { if (view !== w || !K) return 0; try { const x = await prep(f); if (!x) break; if (x.blob.size > maxOf(x)) throw new Error(`한 파일은 ${maxOf(x) / 1048576}MB까지 보낼 수 있어요 (${x.name})`); L.push(x); } catch (x) { ofL = 1; toast(errT(x)); } }
  return L.length && view === w ? offer(L) : 0;
}
document.addEventListener('paste', e => {
  const t = e.composedPath()[0], D = e.clipboardData; if (!D || !host || !host.isConnected || !K || view.pg !== 'room' || (t && /^(INPUT|TEXTAREA)$/.test(t.tagName) && t.id !== 'txt')) return;
  const F = [...D.items].filter(x => x.kind === 'file').map(x => x.getAsFile()).filter(Boolean); if (!F.length) return; if (!D.getData('text/plain')) e.preventDefault();
  if (!dropOk()) { toast(sending ? '보내는 중이에요 · 끝난 뒤 붙여 넣어 주세요' : '지금은 붙여 넣을 수 없어요'); return; }
  const d = new Date(), z = n => String(n).padStart(2, '0'), nm = `붙여넣은 그림_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
  takeF(F.map((f, i) => /^image\//.test(f.type) && (!f.name || /^image\.\w+$/i.test(f.name)) ? new File([f], nm + (i ? '_' + (i + 1) : '') + '.' + (f.type === 'image/jpeg' ? 'jpg' : f.type.slice(6).replace(/\W.*/, '')), { type: f.type }) : f));
});
async function onSubmit(e) {
  const f = e.target.dataset.f; if (!f) return; e.preventDefault();
  const er = e.target.querySelector('.e'), b = e.target.querySelector('button:not([type=button])'), p1 = q('#p1'), p2 = q('#p2'), bt = b.textContent, bh = b.innerHTML, v1 = p1 ? pwOf(p1.value) : '';
  if (f === 'pair') { const c = pairC(q('#pc').value); if (!c) { er.textContent = '연결 번호 16자를 다시 확인해 주세요'; return; } er.textContent = ''; camX(); await pairOk(c); return; }
  if (f === 'add') { const c = q('#fc').value.trim(), li = (/[?&]vf=(1[A-Za-z0-9]{11})(?![A-Za-z0-9-])/.exec(c) || /^(1[A-Za-z0-9]{11})$/.exec(c) || [])[1]; if (!c) return; if (li) { kfIn(c, li); if (!st.other) { view = { tab: 'ch' }; await joinLink(li); } return; } const fu = /[?&]vf=([A-Za-z][A-Za-z0-9]{9})(?![A-Za-z0-9-])/.exec(c), c1 = (fu ? fu[1] : c).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (fu) kfIn(c, c1); const kf = kfM.get(c1); if (kf && await kfFree(c1, kf)) { view.vf = ''; if (friendOf(c1)) { ACT.friend(c1); return; } } act(async () => { const kn = kfKnow(c1).includes(c1), k0 = K; if (kf && !box.pins[c1]) { box.kfe = Object.fromEntries([...Object.entries(box.kfe || {}).filter(e => Array.isArray(e[1]) && Math.abs(Date.now() - e[1][1]) < 7 * DAY && e[0] !== c1).slice(-49), [c1, [kf, Date.now()]]]); await saveBox(); if (K !== k0) throw new Error('다시 눌러 주세요'); }   /* 답을 못 받아도 맞춰 볼 수 있게 부르기 전에 적음 */ const P0 = Object.keys(box.pins); kfPal(c1); const r = await H.call({ op: 'add', c: fu ? c1 : c }); view.vf = ''; if (K === k0 && kf && r && Array.isArray(r.friends) && !r.friends.some(f => f.c === c1) && (box.kfe || {})[c1]) { box.kfe[c1][2] = 1; for (const f of r.friends) { const p = box.pins[f.c]; if (f.st === 'on' && p && !P0.includes(f.c) && !p.kx && p.ver !== p.pk) { p.kx = kf; toast(f.name + '님의 ' + KXH); } } await saveBox(); }   /* 1.22.2 부탁한 번호가 빠진 답: 정직한 서버에서는 없는 일 → 그 뒤 처음 나타나는 사람은 멈추고 알림 */ if (K === k0 && kf && box.pins[c1]) { const y = await kfSee(c1, kf, kn ? 1 : 0, 1); if (y === 'stop' || y === 'warn') kfSay(y, c1); } return r; }, () => friendOf(c1) ? '친구가 됐어요' : '요청을 보냈어요'); return; }
  if (f === 'myn') { const n = tx1(q('#mn').value, 30), s = view.sv; if (s !== '0' && s !== '1') { er.textContent = '일반과 보안 중에 골라 주세요'; return; } if (s === '1' && !K.vpk) { go({ tab: 'vt' }); myMk = { n }; paint(); myNote(); return; } b.disabled = true; try { await myMake(n, s === '1'); } catch (x) { b.disabled = false; er.textContent = errT(x); } return; }
  if (f === 'poll') { const x = xtOk({ pl: { q: q('#pq').value, o: [...root.querySelectorAll('.poi')].map(i => i.value), m: q('#pm').checked, h: q('#ph').checked } }), k = view.k; if (!x) { er.textContent = tx1(q('#pq').value, 100) ? '보기를 두 개 이상 적어 주세요' : '무엇을 물어볼지 적어 주세요'; return; } go({ pg: 'room', k, tab: 'ch', text: '' }); sayX(x, `📊 투표: ${x.pl.q}\n${x.pl.o.map((t, i) => `${i + 1}. ${t}`).join('\n')}`); return; }
  if (f === 'room') {
    const { sel, pic, sr, im } = view, nm = q('#rn') ? tx1(q('#rn').value, 30) : '', d = q('#rd') ? tx1(q('#rd').value, 40) : ''; let made = ''; if (!nm && !d && !sr && sel.length === 1 && duoOf(sel[0]).length) { ACT.talk(sel[0]); toast('이미 둘이 쓰는 대화방이 있어서 그 방을 열었어요 · 새로 만들려면 [직접 정하기]로 방 이름을 적어 주세요'); return; } b.disabled = true; b.textContent = '만드는 중…';
    await act(async () => { const s = await H.call({ op: 'room', k: hex(rnd(16)), link: 1, x: box.ttl ? 1 : 0, s: sr ? 1 : 0, to: sel }); made = s.made; kfMade(made); box.rooms[made] = { nick: '', t: nm, nt: nm ? 1 : 0, d, pic: pic >= 0 ? pic : hashN(made, 5), pp: pic, im: im || '', nv: now1() }; if (sel.length) box.rooms[made].due = 1; keepTok(s, made); view = { pg: 'room', k: made, tab: 'ch', text: '' }; return s; }, '대화방을 만들었어요');
    if (b.isConnected) { b.disabled = false; b.innerHTML = bh; } if (made && !sel.length && K && view.pg === 'room' && view.k === made) linkGo(made); return;
  }
  if (f === 'inv') {
    const w0 = view, k = view.k, g = groupOf(k), w = box.rooms[k]; if (!g || !w || g.own !== st.code) { go({ tab: 'ch' }); return; }
    const t = tx1(q('#rn').value, 30), d = tx1(q('#rd').value, 40), pp = view.im ? -1 : view.pic, im = view.im || '', on = q('#ttl0').checked ? 1 : 0, sr = !!q('#sr0') && q('#sr0').checked; let made = ''; b.disabled = true; b.textContent = '만드는 중…';
    await act(async () => {
      let s;
      if (sr) {   /* 보안 대화방은 만들 때만 정해지므로 새로 만들고, 아무도 안 들어온 초대용 빈 방은 없앰 */
        s = await H.call({ op: 'room', k: hex(rnd(16)), link: 1, x: on, s: 1, to: [] }); made = s.made; kfMade(made); box.rooms[made] = { nick: '', t, nt: t ? 1 : 0, d, pic: pp >= 0 ? pp : hashN(made, 5), pp, im, nv: now1() }; keepTok(s, made);
        const o = s.rooms.find(x => x.r === k); if (o && o.mem.length === 1 && !inRoom(k).some(x => x.kind !== 'sys')) { s = await H.call({ op: 'end', r: k }); await clearRoom(k); }
      } else {
        const nm = t !== rnT(k), pc = pp !== ('pp' in w ? w.pp : -1) || im !== (w.im || ''); if (nm || pc || d !== (w.d || '')) { Object.assign(w, { t, d, pp, im, nick: '', nv: Math.max(now1(), (w.nv || 0) + 1), rq: 1 }); if (pp >= 0) w.pic = pp; } w.t = t; w.nt = t ? 1 : 0; delete w.li; delete w.sn; await saveBox();   /* 이제 정한 방이라 다음 초대에 다시 쓰지 않음 */
        if (on !== (g.x ? 1 : 0)) s = await H.call({ op: 'ttl', r: k, on });
      }
      if (view === w0) view = { pg: 'room', k: made || k, tab: 'ch', text: '' }; return s;
    }, '대화방을 만들었어요');
    if (b.isConnected) { b.disabled = false; b.innerHTML = bh; } if (!K) return; if (made && view.pg === 'room' && view.k === made) linkGo(made); else if (!made) refresh(); return;
  }
  if (f === 'redit') {
    const k = view.k, w = box.rooms[k]; if (!w || !canRn(k)) { toast('지금은 바꿀 수 없어요'); return; } const v0 = tx1(q('#rn').value, 60), t = view.rn0 && v0 === tx1(view.rn0, 60) ? '' : tx1(v0, 30), d = tx1(q('#rd').value, 40), pp = view.im ? -1 : view.pic, im = view.im || '', nm = t !== rnT(k), pc = im !== (w.im || '') || roomPic(k) !== (() => { const z = [w.pp, w.im, 'pp' in w]; w.pp = pp; w.im = im; const h = roomPic(k); if (z[2]) w.pp = z[0]; else delete w.pp; w.im = z[1]; return h; })();
    const ch = nm || pc || d !== (w.d || ''); if (ch) { Object.assign(w, { t, nt: t ? 1 : 0, d, pp, im, nick: nm ? '' : w.nick || '', nv: Math.max(now1(), (w.nv || 0) + 1), rq: 1 }); if (pp >= 0) w.pic = pp; delete w.li; await saveBox(); await rnNote(k, '내가', nm, pc); if (!K) return; }
    go(view.bk || { tab: 'ch' }); toast(ch ? '바꿨어요' : '바뀐 것이 없어요'); refresh(); return;
  }
  if (f === 'make' && !q('#agree').checked) { er.textContent = '아래 약속에 표시해 주세요'; return; }
  const hi = q('#hf') && !q('#hf').hidden ? tx1(q('#ph').value, 40) : null, hOnly = f === 'pw' && hi != null && K.lid && !p1.value && !p2.value;
  if (hOnly) { const p0 = pwOf(q('#p0').value), m = !p0 ? '지금 비밀번호를 넣어 주세요' : hi ? hintBad(hi, p0) : ''; if (m) { er.textContent = m; return; } }
  else if (f === 'pw' || f === 'vmake' || f === 'vnew') { const m = pwBad(v1); if (m) { er.textContent = m; return; } if (v1 !== pwOf(p2.value)) { er.textContent = '두 비밀번호가 서로 달라요'; return; } if (hi && hintBad(hi, v1)) { er.textContent = hintBad(hi, v1); return; } }
  const rcC = f === 'rcopen' ? q('#rc').value.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''; if (f === 'rcopen' && !/^[A-HJ-NP-Z2-9]{24}$/.test(rcC)) { er.textContent = `복구 번호는 24자예요 (지금 ${rcC.length}자) · 0 · 1 · I · O 는 들어가지 않아요`; return; }
  er.textContent = ''; b.disabled = true; b.textContent = '잠시만요…'; await wait(30);
  try {
    if (hOnly) { const k = K; (await lkHalf(k.lid, pwOf(q('#p0').value))).fill(0); if (K !== k) return; await hintSet(hi); go(view.bk || { tab: 'ch' }); toast(hi ? '힌트를 적어 두었어요' : '힌트를 지웠어요'); return; }
    if (f === 'rcopen') { const k = K, w = view, z = sweep1(), S = await lkHalf(rcId(k.lid), rcC); await openHalf(k, S); await z; if (K !== k || !VK) { if (K && b.isConnected) go({ tab: 'vt' }); return; } K.weak = 3; if (view !== w) return; go({ tab: 'vt', keep: w.keep, ret: w.ret, fd: w.fd }); return; }
    if (f === 'pw') { const m = await rekey(pwOf(q('#p0').value), v1) || '', h2 = K ? await hintSet(hi) : ''; go(view.bk || { tab: 'ch' }); toast('비밀번호를 바꿨어요' + m + h2); return; }
    if (f === 'ropen') {
      const a = rGate; if (!a) return; const S = await lkHalf(a.rl.lid, v1); let L; try { L = await unseal(await rlKey(S), a.rl.f, 'rl|' + a.rl.lid); } finally { S.fill(0); } await gateGo(a, L); const k = K, c = bioApi(); if (!k || !k.rl || !c) return;
      if (a.nk) {   /* 지문이 새로 등록되어 못 쓰게 된 칩 열쇠를 새것으로 */
        const id = 'mnb' + hex(rnd(16)); bioBusy++; try { await c.make(id); const w = await c.wrap(id, b64(k.rl.L), { title: '바이오인증 다시 연결하기' }), old = k.rl.id; await updA(k.acc, y => { if (y.rl) Object.assign(y.rl, { id, w }); }); Object.assign(k.rl, { id, w }); await dropBio({ id: old }); toast('다음부터 다시 바이오인증으로 열려요'); } catch (e) { await dropBio({ id }); } finally { bioBusy--; }
      } return;
    }
    if (f === 'vnew') { const w = view, p = v1, rc0 = rcHas(), m = await relock(p) + (rc0 ? ' · 복구 번호는 [자료함 보안 설정]에서 새로 만들어 주세요' : ''); if (!K || !VK || view !== w) return; await hintSet(hi); const { keep, ret, fd } = w; if (keep && items.has(keep)) { go(ret); await keepV(keep, fd); } else go({ tab: 'vt' }); toast('비밀번호를 바꿨어요' + m); refresh(); await (w.bw ? bioTurn(p) : bioAsk(p)); return; }
    if (f === 'vunl') { const k = K, L = [...new Set([k.lid, st.vg.g > 0 ? st.vg.lid : ''])].filter(Boolean); let r, e0; for (const id of L) try { r = (await lkCall(id, v1, 'ond', { d: st.dv })).r; break; } catch (e) { if (K !== k) return; if (!(e.lk === 'pw' || e.lk === 'gone')) throw e; if (!e0 || e.lk === 'pw') e0 = e; }   /* 1.26.2 이 기기가 쓰던 자물쇠 먼저, 아니면 지금 함께 쓰는 것. 자물쇠마다 한 번씩만 */ if (K !== k) return; if (!r) throw e0; if (r && r.v) await sync(r); if (K !== k) return; go({ tab: 'vt' }); toast('다시 열 수 있어요'); return; }
    if (f === 'vjoin') { const k = K, w = view; rawHit = 0; const y = await vkJoin(v1); rawHit = 0; if (y && K === k && VK && !k.weak) await vkTurn(v1); if (K !== k || view !== w) return; if (!y || !VK) { w.vg = 0; paint(); return; } const { keep, ret, fd } = w; if (keep && items.has(keep)) { go(ret); await keepV(keep, fd); } else { go({ tab: 'vt' }); refresh(); } toast('이제 이 기기에서도 같은 자료함을 써요'); if (!K.weak) await bioAsk(v1); return; }
    if (f === 'vopen' || f === 'vmake') {
      const p = v1, bw = !!(f === 'vopen' && view.bw), z = f === 'vopen' ? sweep1() : 0; await (f === 'vopen' ? unlock : newVault)(p); await z; if (z && K && !VK) { paint(); return; } if (K && VK && K.weak && !b.isConnected && !view.pg && view.tab === 'vt') { paint(); return; } if (!K || !b.isConnected) return; if (f === 'vmake') { K.bioNo = 0; await hintSet(hi); } const { keep, ret, fd } = view; if (K.weak) { go({ tab: 'vt', keep, ret, fd, bw }); return; }
      if (keep && items.has(keep)) { go(ret); await keepV(keep, fd); } else { go({ tab: 'vt' }); refresh(); } await (bw ? bioTurn(p) : bioAsk(p)); return;
    }
    if (f === 'open') await upgrade(v1); else { const re = /새로/.test(bt); const nd = await make(re).then(() => 0, async x => { const a = await accId(); if (/^exists:/.test(x.message)) { lock(); await wipe(a); farI = farI || 1; if (srv19()) { newDev(); return 1; } gate('make', 1); } throw x; }); if (nd) return; }
    await enter();
  } catch (x) { if ((f === 'vopen' || f === 'vmake') && b.isConnected && NOWAY.test(errT(x))) { view.noNet = 1; view.vg = 0; const k = view.keep, r = view.ret; if (k) go(r); else paint(); if (k) toast(navigator.onLine === false ? '자료함은 인터넷이 연결되면 열 수 있어요' : '서버에 다시 연결되면 자료함을 열 수 있어요'); return; }
    if (b.isConnected) { b.disabled = false; b.innerHTML = bh; er.textContent = errT(x); if (f === 'open' || f === 'vopen' || f === 'vjoin' || f === 'vunl' || f === 'ropen') { p1.value = ''; p1.focus(); } } else toast(errT(x)); }
}
/* 오래 떠나 있으면 자료함만 잠금 */
document.addEventListener('visibilitychange', () => visC());
/* 1.26.5 보내거나 줄이는 중에 다른 앱에 다녀오면 화면 켜 두기를 다시 켬 */
document.addEventListener('visibilitychange', () => { if (!document.hidden && (cut || sending)) awake(1); });
document.addEventListener('visibilitychange', () => { const L = root ? [q('main'), q('footer')] : [], h = document.hidden && !!K && !!box && ((view.k && isMs(view.k)) || (view.pg === 'item' && !!(items.get(view.id) || {}).sm)); for (const e of L) if (e) e.style.visibility = h ? 'hidden' : ''; });
/* 앱을 열면 '음성 통화가 왔어요' 알림은 치움 */
const bellX = () => { try { if (navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(g => g && g.getNotifications ? g.getNotifications() : []).then(L => L.forEach(n => { if (n.tag === 'mnm-call') n.close(); })).catch(() => { }); } catch (e) { } };
function visC() {
  const s = seeNow(), was = visW; visW = s; if (!s && !was) return; if (s) bellX(); seeing(); if (!s) { hidAt = Date.now(); tyEnd(); dftEnd(view); oqKeep(); if (view.pg === 'room') view.away = 1; return; } const un0 = view.pg === 'room' && !view.away && view.un; view.away = 0;
  if (host && host.isConnected && K && K.rl && hidAt && Date.now() - hidAt > IDLE && !view.run && !sending && !callOn()) { dlgX(); lock(); start(); return; }
  if (host && host.isConnected && K) { if (hidAt && Date.now() - hidAt > IDLE && !view.run && !callOn()) lockVault(); if (!was && view.pg === 'room') { paintLog(); const e = un0 && q('#log .un'), m = q('main'); if (e) { const y = e.getBoundingClientRect().top - m.getBoundingClientRect().top; if (y < 60) m.scrollTop += y - 60; } V.badge(true); } if (!view.pg || /^(room|mem|friend)$/.test(view.pg) || vmW()) refresh(); } else V.badge();
}

/* 때가 된 것 지우기 (20초마다) · 공부방을 보고 있을 때만 새 글을 물어봄: 20초마다 가볍게, 1분마다 읽음 표시까지. 10분 동안 손대지 않으면 쉼 */
setInterval(async () => {
  if (!host || !host.isConnected || !K || !st) return; const ep = epoch;
  try { if (await purge() && ep === epoch) { if (view.pg === 'room') paintLog(); else if (held()) dnW = 1; else if (!view.pg || (view.pg === 'item' && !items.has(view.id))) paint(); } } catch (e) { }
  if (fol || ep !== epoch || st.closed || st.other || document.hidden || sending || syncing || st.cached || view.run || Date.now() - touchAt > 600000 || (!vmW() && (view.pg ? !/^(room|mem|friend)$/.test(view.pg) : !['ch', 'fr', 'lg'].includes(view.tab)))) return;
  if (++pollN % (liveOn() && (view.pg || view.tab !== 'fr') ? 15 : 3) === 0) { refresh(); return; } if (liveOn()) return; try { const r = await H.call({ op: 'n' }); showN(r); if ((r.n || r.q || r.a) && K) refresh(); } catch (e) { }
}, 20000);
/* 초대한 뒤 10분 동안은 들어오는 분을 빨리 알아챔: 처음 3분은 5초마다, 그 뒤 15초마다 (초대한 방장이 그 방이나 목록을 보고 있을 때만) */
let inviteAt = 0, fastN = 0, nWas = 0, qWas = 0, nAt = 0;
const newLink = () => { const now = Date.now() + st.off, made = Math.max(inviteAt ? inviteAt + st.off : 0, ...st.rooms.filter(g => g.own === st.code && g.lk && !((box.rooms[g.r] || {}).li && !box.rooms[g.r].sn) && (!view.pg || g.r === view.k)).map(g => g.lk.x - (st.linkDays || 7) * DAY)); return now - made; };
setInterval(async () => {
  if (liveOn() || fol) return;   /* 서버가 바로 알려 주므로 묻지 않음 */
  if (!host || !host.isConnected || !K || !st || !st.code || !st.rooms || st.closed || st.other || st.cached || document.hidden || sending || syncing || view.run || joinRun || linkRun || hereRun || !newSrv() || (view.pg ? !['room', 'info', 'mem'].includes(view.pg) || !isG(view.k) : !['ch', 'lg'].includes(view.tab))) return;
  /* 공부방을 보고 있을 때(손댄 지 3분 안)는 5초마다 새 것이 왔는지만 가볍게 물음 */
  const w = newLink(); if ((w > 600000 || w > 180000 && fastN % 3) && !/^(info|mem)$/.test(view.pg || '') && Date.now() - touchAt < 180000) { fastN++; try { const x = K, z = await H.call({ op: 'n', w: Date.now() - nAt > 15000 ? 0 : nWas, q: Date.now() - nAt > 15000 ? 0 : qWas }); if (K !== x) return; showN(z); if (!z.q) qWas = 0; if (z.s && z.s.rooms) { nAt = Date.now(); nWas = z.n; qWas = z.q || 0; await sync(z.s); if (K !== x || st.closed) return; if (view.pg === 'room') { pin(); paintLog(); paintBar(); } else if (!view.pg && !typing()) paint(); badgeSt(); } else if (z.n && (z.n !== nWas || Date.now() - nAt > 15000)) { nAt = Date.now(); nWas = z.n; await refresh(); } else if (!z.n) nWas = 0; } catch (e) { } return; }
  if (w > 600000 || (w > 180000 && ++fastN % 3)) return; const k = view.k, sg = () => { const g = groupOf(k); return g ? g.mem.map(m => m.c).join() : ''; }, a = sg(), v = view; await refresh(); if (K && view === v && v.pg === 'info' && sg() !== a && !typing() && !root.querySelector('.dlg')) paint();
}, 5000);
/* 온라인 표시: 앱을 만지고 있는 동안 2분 30초마다 한 번 (접속 상태를 껐거나 공부방을 안 만든 회원은 안 함) */
let useAt = Date.now(); ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => { useAt = Date.now(); }, { capture: true, passive: true }));
setInterval(() => { if (!H || document.hidden || !isReg || !H.ok() || Date.now() - Math.max(useAt, touchAt) > 180000) return; const p = myProf(); if (p && p.on) V.badge(true); }, 150000);
let pend = '';
/* 1.22.8 앱의 [설정 찾기]에서 [내정보] 안의 화면으로 바로. 여는 길은 [내정보]의 단추와 같음. 모르는 이름 · 지금 쓸 수 없는 화면은 [내정보] */
/* 1.23.2 내정보 · 설정 찾기: 찾는 규칙과 낱말은 앱(H.find)이 줌. 지금 열 수 없는 줄은 뺌 */
let mfR = []; const mfOk = x => x && typeof x === 'object' && typeof x.t === 'string' && (x.me ? x.me === 'me' || !!mePg(x.me) : typeof x.go === 'function');
function mfd() {
  const r = q('#mfr'), l = q('#mfl'), v = (view.mq || '').trim(); if (!r || !l) return; l.hidden = !!v; r.hidden = !v; q('[data-act=mfC]').hidden = !view.mq; mfR = []; const s = q('#mfs'); if (!v) { r.innerHTML = s.textContent = ''; return; }
  let z = null; try { z = H.find(v); } catch (e) { } mfR = (z && Array.isArray(z.L) ? z.L : []).filter(mfOk); const no = String((!mfR.length && z && z.n) || '찾는 설정이 없어요');
  r.innerHTML = mfR.map((x, i) => `<button class="rw" data-act="mfG" data-v="${i}"><span class="g"><b>${esc(x.t)}</b><small>${esc(x.s || '')}</small></span>${ic('next')}</button>`).join('') || `<p class="m">${esc(no)}</p>`; s.textContent = mfR.length ? mfR.length + '개 찾음' : no;
}
const MEPG = { sec: 'sec', pw: 'pw', bell: 'noti', dev: 'dev', code: 'code', seen: 'prv', use: 'use', lang: 'look' }, mePg = n => { const g = Object.hasOwn(MEPG, n) ? MEPG[n] : ''; return g === 'use' && !(verOk(1, 10, 3) && !st.other) ? '' : g; }, goMe = v => { const n = /^@?me:([a-z]{1,12})$/.exec(v || ''), g = n ? mePg(n[1]) : ''; if (g) go({ pg: g, tab: 'me', bk: { pg: 'set', tab: 'me' } }); else ACT.set(); };
function sumUp(max) {
  const A = rooms().filter(x => isG(x.k) ? groupOf(x.k) : friendOf(x.k)), N = A.filter(x => !qui(x.k) || calN(x.k) > 0); return (N.length ? N : A).slice(0, max).map(x => { const o = srOf(x.k) ? null : x.last, w = o && (o.mine ? '나' : o.kind === 'sys' ? '' : personOf(o.f) ? nameOf(o.f) : o.name); return { k: x.k, name: roomName(x.k), pic: (box.rooms[x.k] || {}).im || picSrc(picOf(x.k)), h: K ? roomPic(x.k) : '', last: !o ? (isInv(x.k) ? '새로 초대받은 대화방' : srOf(x.k) ? '🔒 보안 대화방' : '') : (w ? w + ': ' : '') + titleIn(o), at: x.at ? tm(x.at) : '', n: muted(x.k) ? calN(x.k) : unseen(x.k), inv: isInv(x.k), sec: srOf(x.k) ? 1 : 0, day: ttlOf(x.k) ? 1 : 0 }; });
}
async function recent(max) {
  if (!H || !H.ok()) return null; if (K && st && st.rooms) return sumUp(max); const acc = await accId(), a = await getA(acc); if (!a || a.v < 3 || a.rl || K) return null;
  const bk = await openBk(a), kr = JSON.parse(td.decode(await unseal(bk, a.kr, 'kr|' + acc))), mk = await aes(unb64(kr.mk)), b = fixBox(JSON.parse(td.decode(await unseal(mk, a.box, 'box|' + acc)))), s0 = await getA(acc + ':s'), m = new Map(), ids = {}; if (!s0) return null;
  const s = Object.assign(JSON.parse(td.decode(await unseal(mk, s0.e, 'st|' + acc))), { cached: 1 }); for (const k in kr.r) ids[kr.r[k].id] = await aes(unb64(kr.r[k].key));
  await Promise.all((await recs(acc)).map(async r => { if (r.p || !ids[r.r] || (r.x && r.x <= Date.now())) return; try { const o = JSON.parse(td.decode(await unseal(ids[r.r], r.e, 'it|' + r.k))); m.set(o.id, o); } catch (e) { } }));
  if (!H.ok() || await accId() !== acc) return null; if (K) return st && st.rooms ? sumUp(max) : null; const was = [box, st, items]; box = b; st = s; items = m; try { return sumUp(max); } finally { [box, st, items] = was; }
}
const V = window.Vault = {
  ver: VER, tabs: TABS,
  init(h) { H = Object.assign({ base: '', badge() { }, onLocked() { } }, h); lraw = H.call; H.call = b => erOn() && b && b.op !== 'push' ? Promise.reject(L_NET()) : fol ? rpc('call', cl(b)) : callR(kNet, b); const b0 = H.badge; H.badge = n => { b0(n); if (H.ok()) appBdg(n); }; if (!ini) { ini = 1; icon(true); fcInit(); } },
  /* tab: 'ch' 공부방부터 · 'vt' 자료함부터 · 'fr' 친구부터 */
  open(tab) { if (!H.ok()) { H.onLocked(); return; } if (erS) { if (erS.run) return; erS = null; dvR = null; } if (vrK) tab = 'room:' + vrK; pend = ''; let sub = ''; if (/^me:/.test(tab || '')) { sub = tab; tab = 'me'; } if (/^room:/.test(tab || '')) { pend = tab.slice(5); tab = 'ch'; } if (host && host.isConnected) { if (!(K && st) && !sub && !pend && !vrK && !view.pg && TABS.includes(tab)) { if (tab === 'me') pend = '@me'; else { home = tab; view.tab = tab; head(title1()); } if (!q('nav').hidden) navO(navN && navN.a, tab); } if (sub && !K) pend = '@' + sub;   /* 잠겨 있으면 연 뒤에 */ if (sub && K && st && !view.run && !sending) { goMe(sub); return; } if (K && st && !view.run && !sending && TABS.includes(tab) && (view.pg || view.tab !== tab)) tab === 'me' ? ACT.set() : ACT.tab(tab); return; } if (tab === 'me') { pend = '@' + (sub || 'me'); tab = 'lg'; } home = TABS.includes(tab) ? tab : ''; exC = null; view = first1(); mount(); if (!host.isConnected) document.body.appendChild(host); dark(); q('header').setAttribute('tabindex', '-1'); start(); },
  /* 1.24.0 지금 앱을 다시 열면 안 되는지: 보내는 중 · 통화 중 · 녹음 중 · 쓰던 글이 있음. 보통 방에 적다 만 글은 저장되므로 지금 그 방을 보고 있을 때만 */
  busy() { if (!host || !host.isConnected || !K) return !!(host && host.isConnected && root.querySelector('input:is([type=text],[type=password]):focus') && root.activeElement.value); const a = root.activeElement; return !!(busyN() || rec || shX || root.querySelector('.dlg') || callOn() || outQ.some(x => !x.bad) || dftS.size || dfC.size || (view.pg === 'room' && (view.text || '').trim()) || (a && a.matches('input[type=text],input[type=password],textarea') && a.value.trim())); },
  /* 휴대폰의 '뒤로': 안쪽 화면이면 한 칸 뒤로, 아니면 닫기 */
  back() { if (!host || !host.isConnected || (vrK && view.pg === 'room' && !root.querySelector('.dlg [data-no]'))) return; const d = root.querySelector('.dlg [data-no]'); if (d) d.click(); else if (callOn()) endThen(); else if (K && (view.pg || view.folder || view.rk)) ACT.back(); else V.close(); },
  /* force: 로그아웃처럼 보내는 중이라도 꼭 닫아야 할 때 */
  close(force) { if (!force && (view.run || sending)) { toast('보내는 중이에요 · 끝난 뒤 닫아 주세요'); return; } if (force) { shClr(); fcOff(); dropL(); lForget(); puDrop(); } else keepL(); rGate = null; hush(); dftEnd(view); const bq = boxQ; lock(); pz = 0; if (own) bq.catch(() => { }).then(() => { if (!K) { freeW(); sayW('free'); } }); if (host) { if (force) { navN = null; q('nav').hidden = true; } body(''); host.remove(); q('footer').innerHTML = ''; dlgX(); } V.badge(true); },
  /* 라운지의 '최근 활동': 이 기기에 잠가 둔 것만 읽음 (서버에 묻지 않음 · 화면과 저장된 것은 안 바뀜). 공부방을 지문으로 잠갔거나 아직 안 만들었으면 null
     → [{ k, name, pic, last, at, n, inv }] · 눌렀을 때는 Vault.open('room:' + k) */
  callT: () => ctL.map(x => x.slice()),
  /* 고침 35: 다른 앱에서 공유받은 글 · 파일. → 'sent' 모두 보냄 · 'part' 못 보낸 것이 남음(받은 것을 지우지 말 것) · 'text' 글만 넣음 · '' 취소 */
  /* to: 공유 창에서 이미 고른 곳(10곳까지) · id: 묶음 번호 · was: 여러 번 안 되어 직접 고르게 할 때 처음 고른 곳. 답에 'wait'(못 열어서 아직 안 보냄 · 받은 것을 그대로 둘 것)가 더 있음 */
  shareTo: 1,
  share(o) {
    const t = String((o && o.text) || '').trim(), F = Array.from((o && o.files) || []).filter(f => f instanceof Blob && f.size).slice(0, 20).map((f, i) => f instanceof File ? f : new File([f], '공유받은_자료' + (i + 1), { type: f.type })), ks = v => Array.isArray(v) ? [...new Set(v.filter(k => typeof k === 'string' && /^([A-Z][A-Z0-9]{9}|[gn][0-9a-f]{32})$/.test(k)))].slice(0, 10) : [], id = /^[\w.:-]{1,80}$/.test(String((o && o.id) || '')) ? 'i' + o.id : '', bad0 = !!(o && Array.isArray(o.to) && o.to.length && !ks(o.to).length), to = id ? ks(o && o.to) : [], was = id && o && Array.isArray(o.was) ? ks(o.was) : null; if (!t && !F.length) return Promise.resolve(''); if (vrK || fol) return Promise.resolve('wait'); if (!H || !H.ok()) { if (H) H.onLocked(); return Promise.resolve('wait'); } if (bad0) setTimeout(() => toast('고른 곳을 찾을 수 없어요 · 다시 골라 주세요'), 800);
    shEnd(shX && shX.at === 'put' ? 'part' : 'wait'); return new Promise(done => { shX = { t, F, done, at: 'wait', k: '', id, to: to.length ? to : null, was }; if (!host || !host.isConnected) V.open('ch'); shI = setInterval(shTick, 250); shTick(); });
  },
  async recent(max = 3) { try { return await recent(max); } catch (e) { return null; } },
  /* 새 서버가 '바뀐 것이 있다'고 알림 (실시간 연결이 부름) */
  nudge() {
    if (fol) return;
    clearTimeout(ndT); if (!host || !host.isConnected || !K || !st) { ndT = setTimeout(() => V.badge(true), 200); return; }
    ndT = setTimeout(async () => { if (!K || !host.isConnected || !st || st.closed || st.other) return; if (sending || syncing || view.run || joinRun || linkRun || hereRun || st.cached) { ndT = setTimeout(() => V.nudge(), 150); return; }
      const k = view.k, v = view, sg = () => { const g = k && isG(k) && groupOf(k); return g ? g.mem.map(m => m.c).join() : ''; }, a = sg(); try { await refresh(); } catch (e) { } if (K && view === v && v.pg === 'info' && sg() !== a && !typing() && !root.querySelector('.dlg')) paint(); }, 30);
  },
  /* 빨간 숫자: 4분에 한 번만 물어봄 (force 면 바로) */
  async badge(force) { if (vrK && !own) return; if (erOn()) { if (H) H.badge(0); return; } if (!H || !H.ok()) { if (H) { H.badge(0); if (lw) lForget(); } return; } if (!force && Date.now() - lastN < 240000) return; lastN = Date.now(); try { if (!K && gotP) await Promise.race([gotP.catch(() => { }), wait(4000)]); const r = await H.call({ op: 'n' }); keepN(); isReg = r.reg ? 1 : 0; await showN(r); } catch (e) { } },
  /* 로그인 뒤 한가할 때 앱이 부름: 암호 도구와 서버 답을 미리 받아 두어 처음 열기가 빨라짐 (공부방을 쓰는 기기에서만 · 화면과 저장된 것은 안 바뀜) */
  async warm() { try { if (vrK || !H || !H.ok() || K || (host && host.isConnected)) return; const acc = await accId(), a = await getA(acc); if (!a || K) return; loadPq().catch(() => { }); ask1(acc); await pre.p; } catch (e) { } },
  /* 앱에서 내 정보를 저장했을 때: { face, photo, name, bio, online } */
  /* 카카오톡 초대가 간 곳: code = 초대 표, c = { h: [채팅방 지문], g: 단톡방에도 갔는지 }. 적었으면 true (잠겨 있으면 false → 앱이 나중에 다시 부름) */
  sent(code, c) {
    if (!K || !box || !st || !c) return false; const g = st.rooms.find(g => { const w = box.rooms[g.r]; return w && w.tok && w.tok.t === code; }); if (!g) return false;
    const w = box.rooms[g.r], h = [...new Set([...(w.kh || []), ...(Array.isArray(c.h) ? c.h : []).filter(x => /^[\w-]{6,24}$/.test(x))])].slice(0, 60), kg = w.kg || c.g ? 1 : 0;
    if (h.length !== (w.kh || []).length || kg !== (w.kg || 0)) { w.kh = h; if (kg) w.kg = 1; saveBox(); if (root && host && host.isConnected) { if (view.pg === 'room' && view.k === g.r) { roomHead(); paintLog(); } else if (!view.pg && !typing()) paint(); } } return true;
  },
  /* 1.25.0 이 기기에서 지금 로그인한 계정의 대화방 · 자료함 · 알림 기록 · 칩과 바이오인증 열쇠를 지움 (다른 계정은 그대로). 로그아웃하기 전에 부름 → 모두 지워졌으면 true */
  async erase() {
    if (fol || vrK || !H || !String(H.email() || '').trim()) return false; if (await othW()) return false;   /* 다른 창이 대화방을 열어 둠: 그 창이 다시 적으므로 지우지 않음 */
    erS = { e: erMail(), out: 0, run: 1 }; const me = erS, y = await inT(V.erase1(() => erS === me && !!me.run), 12000).catch(() => false);
    if (erS === me) { if (y) { me.run = 0; erOn();   /* 이미 로그아웃한 뒤에 불렀으면 지금 적어 둠 */ } else { erS = null; dvR = null; V.badge(true);   /* 못 지웠으면 숫자와 연결을 되살림 */ } } return y;
  },
  async erase1(live) {
    try {
      const acc = await accId(), a = await getA(acc); if (!live()) return false; if (host && host.isConnected) V.close(true); else { fcOff(); dropL(); lForget(); await inT(puDrop(), 4000).catch(() => { }); if (K) lock(); } await boxQ.catch(() => { }); if (!live()) return false;
      await wipe(acc); if (!live()) return false; await tx(['a'], 'readwrite', t => { t.objectStore('a').delete(acc + ':d'); }, 1); dvR = null; dvT = chLost = 0; pre = null; chipF(0); try { sessionStorage.removeItem('mnm-ask'); localStorage.removeItem('mnm-ask'); } catch (e) { } askId = ''; navN = null;
      if (puCan()) await pdb(o => { o.delete('go'); return o.delete('n'); }).catch(() => { });
      const left = await tx(['a', 'i', 'b'], 'readonly', t => t.objectStore('a').getAllKeys()), n = (await recs(acc)).length, bl = await tx(['b'], 'readonly', t => t.objectStore('b').index('a').count(acc)); lForget(); try { if (localStorage.getItem(L_KEY)) return false; } catch (e) { }
      if (left.some(k => k === acc || String(k).startsWith(acc + ':')) || n || bl) return false;
      const has = async (c, L) => { try { const X = c && c.list && L.some(Boolean) ? await inT(c.list(), 4000) : []; return L.some(id => id && X.includes(id)); } catch (e) { return !!(e && e.message === 'late'); } }; return !(a && (await Promise.all([has(window.KDP_VKEY, [a.cid]), has(bioApi(), [a.bio && a.bio.id, a.rl && a.rl.id])])).some(Boolean));
    } catch (e) { return false; }
  },
  setProfile(p) { if (!H || !H.ok()) return; faceCss(); profK = ''; pushProf(myProf(p), null).then(r => { if (r && K && st && st.prof) { st.prof = r; refresh(); } }).catch(() => { }); }
};
})();
