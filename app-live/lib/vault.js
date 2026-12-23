/* 말N말 자료함 1단계 – 화면과 암호 (lib/vault.js) · 서버는 Vault.gs · 암호 도구는 lib/vault-pq.js
   쓰는 법: Vault.init({ call, ok, email, onLocked, base, badge, invite, refUrl }) 한 번 → Vault.open() · Vault.badge()
     call(body) → 서버 fn 'vault' 를 POST 로 부르고 결과를 돌려줌 (index.html 의 gsPost('vault', body))
     ok() → 자료함을 쓸 수 있는 회원인지 · email() → 로그인한 이메일 · onLocked() → 못 쓰는 회원이 눌렀을 때
     base → 'lib/' 앞에 붙일 경로 · badge(n) → 빨간 숫자 바꾸기
   비밀번호·비밀 열쇠·풀린 내용은 이 파일 밖(서버·localStorage·로그)으로 나가지 않음. 하나뿐인 예외 = 받은 사람이 누른 '신고' */
(() => {
'use strict';
const VER = '1.5.1', ITER = 600000, DBN = 'mnm-vault', TAG = 'malnmal-vault-v1', IDLE = 120000, TEXT_MAX = 5000, PIN = /^\d{6}$/, DAY = 86400000, LOG_N = 80;
const te = new TextEncoder(), td = new TextDecoder(), SC = crypto.subtle;
let H = null, root = null, host = null, K = null, box = null, st = null, items = new Map(), view = { tab: 'ch' }, busy = '', hidAt = 0, lastN = 0, urls = [], rec = null, syncing = null, chg = {}, bad = {}, epoch = 0, sending = null, touchAt = 0, pollN = 0, thumbs = new Map(), logKey = '', barMode = '', rdT = 0, lost = [], home = '', VK = null, vids = new Set();   /* home: 어느 단추로 열었는지 ch 공부방 · vt 자료함 · VK: 자료함 열쇠 (비밀번호를 넣었을 때만) · vids: 잠긴 자료함에만 있는 자료 번호 */
const first1 = () => ({ tab: home || 'ch' }), title1 = () => ({ vt: '자료함', fr: '친구' }[home] || '공부방');

/* ---------- 작은 도구 ---------- */
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const hex = u => [...u].map(b => b.toString(16).padStart(2, '0')).join('');
function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
const b64u = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64(s) { s = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
function cat(...a) { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; }
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sha = async (u, a) => new Uint8Array(await SC.digest(a || 'SHA-256', u));
const wait = ms => new Promise(r => setTimeout(r, ms));
const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
const code2 = c => c.slice(0, 5) + '-' + c.slice(5);
function when(t) { const d = new Date(t), n = new Date(), hm = d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0'); return d.toDateString() === n.toDateString() ? '오늘 ' + hm : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm; }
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
async function tx(stores, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => { const t = d.transaction(stores, mode); let out; const q = fn(t); if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(new Error('휴대폰에 저장하지 못했어요 · 저장 공간을 확인해 주세요')); });
}
const accId = async () => hex(await sha(te.encode('mnm:' + String(H.email() || '').trim().toLowerCase()))).slice(0, 24);
const getA = k => tx(['a'], 'readonly', t => t.objectStore('a').get(k));
const putA = v => tx(['a'], 'readwrite', t => { t.objectStore('a').put(v); });
/* 읽고 고쳐 쓰기를 한 번에 (비밀번호 틀린 횟수와 방 정보가 서로 덮어쓰지 않게) */
function updA(acc, fn) { return tx(['a'], 'readwrite', t => { const o = t.objectStore('a'), q = o.get(acc); q.onsuccess = () => { if (q.result) { fn(q.result); o.put(q.result); } }; }); }
function wipe(acc) { return tx(['a', 'i', 'b'], 'readwrite', t => { t.objectStore('a').delete(acc); t.objectStore('a').delete(acc + ':n'); for (const s of ['i', 'b']) { const q = t.objectStore(s).index('a').openKeyCursor(acc); q.onsuccess = () => { const c = q.result; if (c) { t.objectStore(s).delete(c.primaryKey); c.continue(); } }; } }); }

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
async function sealV(vpk, d, k) { const { x25519 } = window.VaultPQ, e = rnd(32), eph = x25519.getPublicKey(e), ss = x25519.getSharedSecret(e, vpk); e.fill(0); return cat(eph, await seal(await vKey(ss, eph, vpk), d, 'vt|' + k)); }
async function unsealV(xs, vpk, u, k) { const eph = u.subarray(0, 32); return unseal(await vKey(window.VaultPQ.x25519.getSharedSecret(xs, eph), eph, vpk), u.subarray(32), 'vt|' + k); }
async function lockWith(a, pw, xs) { a.salt = rnd(16); a.it = ITER; a.pin = PIN.test(pw) ? 1 : 0; a.mk = await seal(await kek(pw, a.salt, ITER), xs, 'vk|' + a.k); a.fails = 0; a.until = 0; return a; }
async function make(reset) {
  await loadPq();
  const { kem, x25519 } = window.VaultPQ, acc = await accId(), mk = await devKey(), xs = rnd(32), kp = kem.keygen(), pk = cat(x25519.getPublicKey(xs), kp.publicKey);
  const b0 = { pins: {}, folders: [], rooms: {}, open: {} }, a = { k: acc, v: 2, rk: mk, sec: await seal(mk, cat(xs, kp.secretKey), 'sec|' + acc), pk: b64u(pk), box: await seal(mk, te.encode(JSON.stringify(b0)), 'box|' + acc) };
  await wipe(acc); await putA(a);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  K = { acc, mk, xs, ks: kp.secretKey, pk, vpk: null }; box = b0; items = new Map(); vids = new Set(); VK = null;
  st = await H.call({ op: 'reg', pk: a.pk, reset: reset ? 1 : 0 });
}
const recs = acc => tx(['i'], 'readonly', t => t.objectStore('i').index('a').getAll(acc));
const fixBox = b => { b.rooms = b.rooms || {}; b.open = b.open || {}; delete b.sent; return b; };
/* 공부방 열기 (비밀번호 없음) */
async function openRooms(a) {
  await loadPq(); const acc = a.k, mk = a.rk, s = await unseal(mk, a.sec, 'sec|' + acc), b = fixBox(JSON.parse(td.decode(await unseal(mk, a.box, 'box|' + acc)))), m = new Map(), v = new Set();
  for (const r of await recs(acc)) { if (r.p) { v.add(r.k.slice(acc.length + 1)); continue; } try { const o = JSON.parse(td.decode(await unseal(mk, r.e, 'it|' + r.k))); m.set(o.id, o); } catch (e) { } }
  K = { acc, mk, xs: s.slice(0, 32), ks: s.slice(32), pk: unb64(a.pk), vpk: a.vpk || null }; s.fill(0); box = b; items = m; vids = v; VK = null;
}
/* 비밀번호 확인 → 잠긴 열쇠. 맞는지 보기 전에 먼저 한 번 센 것으로 적음 (확인 중에 앱을 꺼서 세기를 피하지 못하게) */
async function checkPin(pw, tag) {
  const acc = await accId(); let a = null, left = 0;
  await updA(acc, x => { left = (x.until || 0) - Date.now(); if (left > 0) return; x.fails = (x.fails || 0) + 1; x.until = x.fails >= 5 ? Date.now() + Math.min(3600000, 30000 * 2 ** (x.fails - 5)) : 0; a = x; });
  if (left > 0) throw new Error(`여러 번 틀려서 잠시 잠겼어요 · ${left > 60000 ? Math.ceil(left / 60000) + '분' : Math.ceil(left / 1000) + '초'} 뒤에 다시 해 주세요`);
  if (!a || !a.mk) throw new Error('이 기기에는 자료함이 없어요');
  let raw; try { raw = await unseal(await kek(pw, a.salt, a.it), a.mk, tag + acc); } catch (e) { throw new Error(a.fails >= 5 ? '비밀번호가 달라요 · 여러 번 틀려서 잠시 잠겨요' : `비밀번호가 달라요 (${a.fails}번째 · 5번 틀리면 잠시 잠겨요)`); }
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
async function newVault(pw) {
  const k = K, xs = rnd(32), vpk = window.VaultPQ.x25519.getPublicKey(xs), w = await lockWith({ k: k.acc }, pw, xs); if (K !== k) return;
  await updA(k.acc, a => { Object.assign(a, w, { vpk }); }); k.vpk = vpk; VK = { xs };
  for (const o of [...items.values()]) if (o.v && o.h) await saveItem(o);
}
async function loadVault(xs) {
  const k = K, m = []; if (!k) return; for (const r of await recs(k.acc)) if (r.p) try { m.push(JSON.parse(td.decode(await unsealV(xs, k.vpk, r.e, r.k)))); } catch (e) { }
  if (K !== k) { xs.fill(0); return; } VK = { xs }; for (const o of m) { items.set(o.id, o); vids.delete(o.id); }
}
async function unlock(pw) { await loadVault((await checkPin(pw, 'vk|')).raw); }
function lockVault() {
  if (!VK) return; VK.xs.fill(0); VK = null;
  for (const o of [...items.values()]) if (o.v && o.h) { items.delete(o.id); thumbs.delete(o.id); vids.add(o.id); }
  root.querySelectorAll('.dlg [data-no]').forEach(d => d.click());
  if (view.pg === 'item' ? !items.has(view.id) || !(view.bk && view.bk.pg) : !view.pg && view.tab === 'vt') go({ tab: 'vt' });
}
async function rekey(oldPw, pw) { let c; try { c = await checkPin(oldPw, 'vk|'); } catch (e) { throw new Error(/^비밀번호가/.test(e.message) ? '지금 ' + e.message : e.message); } const w = await lockWith({ k: K.acc }, pw, c.raw); c.raw.fill(0); await updA(K.acc, a => { Object.assign(a, w); }); }
/* 자료함 비밀번호를 잊었을 때: 자료함에만 있는 자료를 버리고 비밀번호를 새로 만듦. 공부방은 그대로 */
async function forgotV() {
  if (!await ask({ title: '자료함을 비우고 새로 만들까요?', text: '자료함에만 있는 자료는 모두 지워지고 되돌릴 수 없어요. 공부방의 글과 자료는 그대로 있어요.', ok: '비우고 새로 만들기' })) return;
  if (await ask({ title: '정말 비울까요?', text: '확인을 위해 \'비우기\' 라고 적어 주세요.', input: '', ok: '비우기' }) !== '비우기' || !K) { toast('그대로 두었어요'); return; }
  const acc = K.acc; for (const o of [...items.values()]) if (o.v && !o.h) { o.v = 0; o.folder = ''; await saveItem(o); }
  await tx(['i', 'b'], 'readwrite', t => { for (const id of vids) { const k = acc + ':' + id; t.objectStore('i').delete(k); t.objectStore('b').delete(IDBKeyRange.bound(k + ':', k + ':\uffff')); } });
  await updA(acc, a => { for (const x of ['mk', 'salt', 'it', 'pin', 'vpk', 'fails', 'until']) delete a[x]; }); vids = new Set(); K.vpk = null; box.folders = []; await saveBox(); go({ tab: 'vt' });
}
/* 받았지만 아직 안 본 글·자료 수 */
const localN = () => [...items.values()].filter(o => !o.mine && !o.h && !o.sn).length;
const keepN = () => { if (K) putA({ k: K.acc + ':n', n: localN() }).catch(() => { }); };
async function showN(n) { let m = 0; try { m = K ? localN() : ((await getA(await accId() + ':n')) || {}).n || 0; } catch (e) { } H.badge(n + m); }
function lock() {
  keepN();
  epoch++; stopRec(true); freeUrls(); if (K) { K.xs.fill(0); K.ks.fill(0); } if (VK) VK.xs.fill(0); VK = null; vids = new Set();
  K = null; box = null; st = null; items = new Map(); chg = {}; bad = {}; busy = ''; sending = null; thumbs = new Map(); logKey = barMode = ''; lost = []; clearTimeout(rdT); view = first1();
}
let boxQ = Promise.resolve();
function saveBox() { const k = K, b = te.encode(JSON.stringify(box)); return (boxQ = boxQ.catch(() => { }).then(async () => { const e = await seal(k.mk, b, 'box|' + k.acc); await updA(k.acc, a => { a.box = e; }); })); }
/* parts 가 없으면 이미 있는 것을 고치는 것: 그 사이 지워졌으면 되살리지 않음. x = 하루 뒤 지울 때 (잠겨 있어도 지울 수 있게 시각만 그대로 적음) */
async function saveItem(o, parts) {
  const acc = K.acc, ep = epoch, k = acc + ':' + o.id, x = o.v ? 0 : o.ex || 0, p = o.v && o.h && K.vpk ? 1 : 0, d = te.encode(JSON.stringify(o)), e = p ? await sealV(K.vpk, d, k) : await seal(K.mk, d, 'it|' + k); if (ep !== epoch || (!parts && !items.has(o.id))) return;
  await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').put({ k, a: acc, e, x, p }); (parts || []).forEach((d, i) => t.objectStore('b').put({ k: k + ':' + i, a: acc, d })); });
  if (ep !== epoch) return; if (p && !VK) { items.delete(o.id); thumbs.delete(o.id); vids.add(o.id); } else items.set(o.id, o);
}
/* 지우기 = 파일 열쇠가 든 기록과 암호문을 함께 없앰 */
async function dropItem(id) { const o = items.get(id); if (!o) return; const k = K.acc + ':' + id; await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').delete(k); for (let i = 0; i < o.n; i++) t.objectStore('b').delete(k + ':' + i); }); items.delete(id); thumbs.delete(id); }
/* 하루 뒤 지우기: 자료함에 담은 것은 공부방에서만 빠짐 */
async function purge() { let n = 0; for (const o of [...items.values()]) if (o.ex && o.ex <= Date.now() && !o.h) { n++; if (o.v) { o.h = 1; await saveItem(o); } else await dropItem(o.id); } return n; }
/* 잠긴 채로도 때가 지난 것은 없앰 */
function purgeLocked(acc) { return tx(['i', 'b'], 'readwrite', t => { const q = t.objectStore('i').index('a').openCursor(acc), n = Date.now(); q.onsuccess = () => { const c = q.result; if (!c) return; const v = c.value; if (v.x && v.x <= n) { t.objectStore('b').delete(IDBKeyRange.bound(v.k + ':', v.k + ':\uffff')); c.delete(); } c.continue(); }; }); }
/* 공부방 안의 알림 줄 (내 기기에만) */
const note = (k, text) => saveItem({ id: 's' + hex(rnd(16)), room: isG(k) ? k : '', f: isG(k) ? '' : k, name: '', kind: 'sys', text, at: Date.now(), size: 0, n: 0, mine: 0, v: 0, h: 0, sn: 1, rd: 1, rs: 1, dr: 0, ex: ttlOf(k) ? Date.now() + DAY : 0 }, []);

/* ---------- 서버와 맞추기 ---------- */
/* s0: 방금 받은 상태가 있으면 다시 묻지 않음 */
async function sync(s0) { if (syncing) { if (!s0) return syncing; await syncing.catch(() => { }); } return (syncing = sync0(s0).finally(() => { syncing = null; })); }
async function sync0(s0) {
  const ep = epoch, live = () => ep === epoch && !!K;
  let s = s0 || await H.call({ op: 'state' }); if (!live()) return;
  const fresh = !s.closed && !s.reg; if (fresh) s = await H.call({ op: 'reg', pk: b64u(K.pk) });
  if (!live()) return; if (!s.closed && !s.rooms) throw new Error('자료함을 새로 바꾸는 중이에요 · 조금 뒤 다시 열어 주세요');
  st = s; if (s.closed) return;
  if (s.pk !== b64u(K.pk)) { st.other = 1; return; }
  chg = {}; let dirty = false;
  const who = new Map(), notes = [], dead = [], burn = [];
  for (const f of s.friends) if (f.st === 'on') who.set(f.c, f);
  for (const g of s.rooms) for (const m of g.mem) if (m.pk && !who.has(m.c)) who.set(m.c, m);
  for (const f of who.values()) {
    const p = box.pins[f.c]; if (!p) { box.pins[f.c] = { pk: f.pk, old: [], ver: '', name: f.name }; dirty = true; continue; }
    if (p.pk !== f.pk) chg[f.c] = 1; if (p.name !== f.name) { p.name = f.name; dirty = true; }
  }
  const TT = x => x ? '하루 뒤 지우기를 켰어요 · 이 공부방의 글과 자료는 모두 하루 뒤 지워져요' : '하루 뒤 지우기를 껐어요';
  for (const f of s.friends) if (f.st === 'on') { const p = box.pins[f.c]; if ((p.x || 0) !== f.x) { p.x = f.x; dirty = true; if (f.x) burn.push([f.c, f.x]); if (box.open[f.c] || inRoom(f.c).length) notes.push([f.c, TT(f.x)]); } }
  for (const c in box.pins) { const p = box.pins[c], on = s.friends.some(f => f.c === c && f.st === 'on') ? 1 : 0; if (p.fr === on || (!on && !p.fr)) continue; if (!on && fresh) continue; if (!on) dead.push(c); p.fr = on; dirty = true; }
  /* 누가 들어오고 나갔는지 꼭 보이게 (모르는 사람이 몰래 끼지 못하게) */
  for (const g of s.rooms) {
    const now = {}, w = box.rooms[g.r]; g.mem.forEach(m => { if (m.c !== s.code) now[m.c] = m.name; });
    if (w && w.on) {
      for (const c in now) if (!(c in w.mem)) notes.push([g.r, now[c] + '님이 들어왔어요']);
      for (const c in w.mem) if (!(c in now) && g.left[c] !== 'quiet') notes.push([g.r, w.mem[c] + ({ kick: '님을 방장이 내보냈어요', ref: '님이 초대를 거절했어요' }[g.left[c]] || '님이 나갔어요')]);
      if (w.x !== g.x) { notes.push([g.r, TT(g.x)]); if (g.x) burn.push([g.r, g.x]); } if (w.own !== g.own) notes.push([g.r, g.own === s.code ? '이제 내가 방장이에요' : (now[g.own] || '다른 분') + '님이 방장이 되었어요']);
    }
    const o = { nick: w ? w.nick : '', mem: now, x: g.x, own: g.own, at: g.at, on: 1 }; if (JSON.stringify(o) !== JSON.stringify(w)) { box.rooms[g.r] = o; dirty = true; }
  }
  if (!fresh) for (const k in box.rooms) if (!s.rooms.some(g => g.r === k)) dead.push(k);
  for (const m of s.inbox) if (m.pk && !box.pins[m.f]) { box.pins[m.f] = { pk: m.pk, old: [], ver: '', name: m.name }; dirty = true; }
  /* 없어진 방: 그 방의 글·자료를 모두 지움 (자료함에 담은 것만 남음) */
  for (const k of dead) { const name = roomName(k), n = inRoom(k).length || box.open[k] || isG(k); await clearRoom(k); if (!live()) return; delete box.rooms[k]; dirty = true; if (n) lost.push(name); if (['room', 'info', 'pick', 'item'].includes(view.pg) && (view.k === k || (view.bk && view.bk.k === k))) { stopRec(true); view = { tab: 'ch' }; paint(); } }
  /* 하루 뒤 지우기를 켜면 전에 나눈 것도 켠 때부터 하루 뒤 */
  for (const [k, at] of burn) for (const o of inRoom(k)) if (!o.ex) { o.ex = Math.max(o.at, at) + DAY; await saveItem(o); if (!live()) return; }
  for (const [k, t] of notes) { await note(k, t); if (!live()) return; }
  if (dirty) await saveBox();
  await purge();
  if (early) { early = false; try { paint(); } catch (e) { } }   /* 1.1.1 목록부터 먼저 보여 주고 새 자료는 이어서 받음 */
  for (const m of s.inbox) {
    if (!live()) return;
    try { if (!items.has(m.id) && !vids.has(m.id)) { say2('받는 중…'); await receive(m, live); } if (!live()) return; await H.call({ op: 'got', id: m.id }); delete bad[m.id]; }
    catch (e) { bad[m.id] = { f: m.f, name: m.name, why: e.vault || '' }; }
  }
  if (!live()) return; await purge();   /* 늦게 받은 것 중 이미 하루가 지난 것 */
  for (const d of s.delreq) {
    if (!live()) return; const o = items.get(d.id); if (!o && vids.has(d.id)) continue;   /* 잠긴 자료함 안의 것은 자료함을 연 뒤 물어봄 */
    if (!o) { try { await H.call({ op: 'delans', id: d.id, a: 'ok' }); } catch (e) { } }
    else if (!o.dr) { o.dr = d.at; await saveItem(o); }
  }
  if (!live()) return; try { await flushRead(); } catch (e) { }
  say2('');
}
/* 읽음은 모아서 한 번에 알림 */
function read(o) { if (o.mine || o.rd || o.kind === 'sys') return; o.rd = Date.now(); saveItem(o).catch(() => { }); clearTimeout(rdT); rdT = setTimeout(() => flushRead().catch(() => { }), 500); }
async function flushRead() {
  if (!K || !st || st.other || st.closed) return; const ep = epoch, L = [...items.values()].filter(o => !o.mine && o.rd && !o.rs).slice(0, 200); if (!L.length) return;
  await H.call({ op: 'read', ids: L.map(o => o.id) }); for (const o of L) { if (ep !== epoch) return; o.rs = 1; await saveItem(o); }
}
async function receive(m, live) {
  const p = box.pins[m.f]; if (!p) throw Object.assign(new Error('x'), { vault: '보낸 분을 확인할 수 없어요' });
  let fk = null; for (const pk of [p.pk, ...p.old]) { try { fk = await unwrapFrom(m.w, unb64(pk), m.f, st.code, m.id); break; } catch (e) { } }
  if (!fk) throw Object.assign(new Error('x'), { vault: chg[m.f] ? '보낸 분의 열쇠가 바뀌었어요 · 친구 화면에서 확인하면 받을 수 있어요' : '보낸 분을 확인할 수 없어 열지 않았어요' });
  const key = await aes(fk), x = JSON.parse(td.decode(await unseal(key, unb64(m.m), 'meta|' + m.id)));
  if (x.id !== m.id || x.n !== m.n || (x.room || '') !== m.r || !/^(text|image|audio|pdf)$/.test(x.kind)) throw Object.assign(new Error('x'), { vault: '자료가 손상되어 열지 않았어요' });
  const ex = x.ex ? m.at + DAY : ttlOf(m.r || m.f) ? Math.max(m.at, ttlOf(m.r || m.f)) + DAY : 0; if (ex && ex <= Date.now()) return;   /* 이미 하루가 지난 것은 저장도 표시도 하지 않음 */
  const parts = [];
  for (let i = 0; i < m.n; i++) { const d = unb64((await H.call({ op: 'get', id: m.id, i })).d); await unseal(key, d, `part|${m.id}|${i}|${m.n}`); if (!live()) return; parts.push(d); }
  await saveItem({ id: m.id, room: m.r, f: m.f, name: m.name, at: m.at, kind: x.kind, fn: String(x.name || '').slice(0, 120), mime: String(x.mime || ''), text: String(x.text || ''), size: +x.size || 0, n: m.n, dl: x.dl ? 1 : 0, fk: b64(fk), mine: 0, v: 0, h: 0, sn: 0, folder: '', rd: 0, rs: 0, dr: 0, ex }, parts);
}
async function openData(o) {
  const key = await aes(unb64(o.fk)), k = K.acc + ':' + o.id, out = [];
  for (let i = 0; i < o.n; i++) { const r = await tx(['b'], 'readonly', t => t.objectStore('b').get(k + ':' + i)); if (!r) throw new Error('휴대폰에서 자료를 찾을 수 없어요'); out.push(await unseal(key, r.d, `part|${o.id}|${i}|${o.n}`)); }
  return new Blob(out, { type: o.mime });
}

/* ---------- 보내기 ---------- */
async function sendOne(x, k, dl, prog) {
  const id = 'm' + hex(rnd(16)), fk = rnd(32), key = await aes(fk), P = st.part, size = x.blob ? x.blob.size : 0, n = Math.ceil(size / P);
  if (size > st.max) throw new Error(`한 파일은 ${st.max / 1048576}MB까지 보낼 수 있어요 (${x.name})`);
  const room = isG(k) ? k : '', ex = ttlOf(k) ? 1 : 0, L = people(k).filter(f => f.ok), acc = K, parts = []; if (!L.length || L.some(f => chg[f.c])) throw new Error('받는 분을 다시 확인해 주세요');
  const meta = { v: 1, id, kind: x.kind, name: x.name || '', mime: x.mime || '', text: x.text || '', size, n, dl: dl ? 1 : 0, room, ex };
  const m = b64u(await seal(key, te.encode(JSON.stringify(meta)), 'meta|' + id)), keys = [];
  for (const f of L) keys.push({ c: f.c, kv: f.kv, w: await wrapFor(fk, unb64(box.pins[f.c].pk), st.code, f.c, id) });
  let res = await H.call({ op: 'new', id, r: room, x: ex, n, size, m, dl: dl ? 1 : 0, keys });
  for (let i = 0; i < n; i++) {
    const u = await seal(key, new Uint8Array(await x.blob.slice(i * P, (i + 1) * P).arrayBuffer()), `part|${id}|${i}|${n}`), d = b64u(u); parts.push(u);
    for (let t = 0; ; t++) { try { await H.call({ op: 'part', id, i, d }); break; } catch (e) { if (t >= 2) throw e; await wait(1500 * (t + 1)); } }
    prog((i + 1) / n);
  }
  if (n) res = await H.call({ op: 'done', id });
  if (K !== acc) return;
  await saveItem({ id, room, f: room ? st.code : k, name: st.name || '', at: res.at, kind: x.kind, fn: x.name || '', mime: x.mime || '', text: x.text || '', size, n, dl: dl ? 1 : 0, fk: b64(fk), mine: 1, v: 0, h: 0, sn: 1, folder: '', rd: 1, rs: 1, dr: 0, ex: ex ? res.at + DAY : 0 }, parts); fk.fill(0);
}
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', weba: 'audio/webm' };
async function prep(f) {
  let mime = (f.type || '').split(';')[0].toLowerCase(), name = f.name || '자료'; const ext = (/\.(\w+)$/.exec(name) || [])[1];
  if (!mime || mime === 'application/octet-stream') mime = EXT[String(ext).toLowerCase()] || '';
  if (/^video\//.test(mime)) throw new Error('동영상은 아직 보낼 수 없어요 · 다음 단계에 열려요');
  if (mime === 'application/pdf') return { kind: 'pdf', name, mime, blob: f };
  if (/^audio\//.test(mime)) return { kind: 'audio', name, mime, blob: f };
  if (!/^image\//.test(mime) || /svg/.test(mime)) throw new Error('사진 · 음성 · PDF만 보낼 수 있어요 (' + name + ')');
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
function stopRec(drop) { if (!rec) return; rec.drop = drop; clearTimeout(rec.timer); try { rec.r.stop(); } catch (e) { rec.s.getTracks().forEach(t => t.stop()); rec = null; } }

/* ---------- 화면 ---------- */
const CSS = `:host{all:initial}
*{box-sizing:border-box;margin:0}
[hidden]{display:none!important}
.p{--bg:#fdeee7;--card:#fff;--ink:#3d2c25;--mute:#6b5a52;--line:#f3e6dd;--ac:#b4432a;--acT:#fff;--soft:#ffe7da;--btn:#f8efe9;--red:#c0342b;--sh:0 3px 10px rgba(140,90,60,.1);--ok:#2f7a5b;--warn:#7a4d00;--warnB:#fff6dc;--gr:linear-gradient(180deg,#f4633f,#e2432a);--gs:0 3px 8px rgba(226,67,42,.28);--tex:none;--o:#fff0e8;--oi:#ef5a2f;--y:#fff6dc;--yi:#c98600;--u:#e9f2ff;--ui:#2f7ee8;
 position:fixed;inset:0;z-index:500;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);letter-spacing:-.2px;font:16px/1.5 'Pretendard Variable',Pretendard,-apple-system,system-ui,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
.p.dk{--bg:#1f1916;--card:#2e2622;--ink:#f6e8de;--mute:#cdb8ac;--line:#43362f;--ac:#ff9f7c;--acT:#2a1610;--soft:#4a3128;--btn:#3c312b;--red:#ff9a90;--sh:none;--ok:#7fcfa9;--warn:#f0c674;--warnB:#3a2f18;--gr:linear-gradient(180deg,#ff9f7c,#f07f56);--gs:none;--tex:none;--o:#4a3128;--oi:#ff9f7c;--y:#443618;--yi:#f0c674;--u:#26364e;--ui:#8fbcff;color-scheme:dark}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:var(--card);border-radius:14px;padding:10px 14px;min-height:46px;font-weight:600}
.c button:not(.a):not(.t),.n button:not(.a){background:var(--btn)}
button.a,.c button.a,.n button.a{background:var(--gr);color:var(--acT);font-weight:900;border-radius:16px;box-shadow:var(--gs)}button.a:active{transform:translateY(2px);box-shadow:none}button.a:disabled{box-shadow:none}
button.i{flex:none;width:44px;min-height:44px;padding:0;background:none;display:grid;place-items:center;border-radius:50%}
button:active{filter:brightness(.94)}
.ic{width:24px;height:24px;flex:none;display:block;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
button.t{border:0;background:none;color:var(--ac);padding:8px;font-weight:600}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
header{display:flex;align-items:center;gap:2px;padding:calc(6px + env(safe-area-inset-top,0px)) 6px 6px 16px;background:none}header:has(>[data-act=back]){padding-left:4px}header .pl{min-height:38px;padding:6px 14px;border-radius:19px;font-size:15px;background:var(--card);color:var(--ac);box-shadow:var(--sh);margin-right:4px;white-space:nowrap}
header h1{flex:1;font-size:23px;font-weight:900;letter-spacing:-.6px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
nav{display:flex;border-top:1px solid var(--line);background:var(--card);padding:0 8px env(safe-area-inset-bottom,0px)}
nav button{flex:1;position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;border-radius:0;background:none;padding:8px 4px 6px;min-height:58px;font-size:13px;color:var(--mute)}
nav button[aria-selected=true]{color:var(--ac);font-weight:700}nav .b{position:absolute;top:4px;left:calc(50% + 6px)}
#pin{border-radius:14px;font-size:13px;line-height:1.45;padding:8px 14px;margin:0 12px;text-align:center}
.log{display:flex;flex-direction:column;gap:12px}.ln{display:flex;flex-direction:column;align-items:flex-start;gap:4px;max-width:84%}.ln.me{align-self:flex-end;align-items:flex-end}
.bb{background:var(--card);border-radius:6px 20px 20px 20px;padding:10px 13px;max-width:100%}.me .bb{background:var(--soft);border-radius:20px 6px 20px 20px}
.bb.f{padding:0;overflow:hidden}.bb.f>button{border:0;border-radius:0;background:none;display:flex;gap:10px;align-items:center;text-align:left;padding:12px;width:100%}.bb.f>button.im{padding:0}.bb.f canvas{display:block;max-width:100%;max-height:300px;margin:0;border-radius:0}
.mt{display:flex;align-items:center;gap:4px;flex-wrap:wrap}.me .mt{justify-content:flex-end}.mt button.t{min-width:44px;padding:4px 8px}.day{align-self:center;text-align:center;font-size:13px;background:rgba(120,110,100,.1);border-radius:14px;padding:4px 12px;max-width:92%}
footer{background:var(--card);padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px))}
footer>div{max-width:680px;margin:0 auto}#sb:not(:empty){padding-bottom:8px}footer .r{flex-wrap:nowrap;align-items:flex-end}footer .r.mid{align-items:center}footer textarea{flex:1;min-width:0;min-height:44px;height:44px;max-height:130px;padding:10px 16px;border-radius:22px}footer button{flex:none;padding:10px 12px;background:var(--btn)}footer button.i{background:none}footer button.i.a{background:var(--ac)}footer .r{gap:4px}
.fos{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:10px}.fo{box-shadow:var(--sh);display:flex;flex-direction:column;align-items:center;gap:2px;padding:12px 6px;border-radius:16px;min-width:0}.fo svg{width:44px;height:44px;color:var(--ac)}.fo b{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.el{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
main{flex:1;overflow:auto;padding:12px 12px calc(24px + env(safe-area-inset-bottom,0px));-webkit-overflow-scrolling:touch}
.w{max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
.c{background:var(--card);border-radius:20px;box-shadow:var(--sh);padding:16px;display:flex;flex-direction:column;gap:10px}
.ls{background:var(--card);border-radius:20px;box-shadow:var(--sh);overflow:hidden}.ls>*+*{border-top:1px solid var(--line)}
.rr{display:flex;align-items:center}.rw{display:flex;gap:12px;align-items:center;width:100%;border-radius:0;background:none;padding:12px 16px;min-height:64px;text-align:left;font-weight:400}.rr .rw{flex:1;min-width:0}.rr>.i{color:var(--mute);margin-right:6px}
.rw .g{flex:1;min-width:0}.rw b{display:block;font-size:16.5px;letter-spacing:-.3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rw small{display:block;line-height:1.4}.rw b small{display:inline;font-weight:600}.rw>.ic{color:var(--mute)}.rw.red,.rw.red>.ic{color:var(--red)}.rw.red b{font-weight:600}
.rw .e{min-height:0}.rw .sd{flex:none;text-align:right}.rw .sd .b{margin-top:3px}
.ck{flex:none;width:26px;height:26px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;color:var(--acT)}.ck .ic{width:16px;height:16px;stroke-width:3;opacity:0}[aria-pressed=true]>.ck{background:var(--ac);border-color:var(--ac)}[aria-pressed=true]>.ck .ic{opacity:1}
.av{flex:none;position:relative;width:46px;height:46px;border-radius:17px;display:grid;place-items:center;font-weight:700;font-size:18px;color:#3a2e28}.av.g2{background:none!important}.av.g2 i{position:absolute;width:31px;height:31px;border-radius:12px;display:grid;place-items:center;font-style:normal;font-size:13px}.av.g2 i:first-child{left:0;top:0}.av.g2 i:last-child{right:0;bottom:0;box-shadow:0 0 0 2px var(--card)}
.hero{display:flex;flex-direction:column;align-items:center;gap:2px;padding:14px 12px 8px;text-align:center}.hero .av{zoom:1.75;margin-bottom:5px}.hero h2{font-size:22px;letter-spacing:-.6px;line-height:1.35}
.qk{display:flex;gap:10px}.qk button{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 6px 12px;border-radius:20px;box-shadow:var(--sh);font-size:14.5px}.qk .ic{color:var(--ac)}
.hint{padding:0 8px;margin-top:-2px;line-height:1.5;font-size:13px}.tt{font-size:14px;font-weight:700;color:var(--mute);padding:6px 8px 0}
input.sw{appearance:none;-webkit-appearance:none;flex:none;width:52px;height:32px;border-radius:16px;background:#cfc9c2;position:relative;cursor:pointer;transition:background .15s}input.sw::after{content:"";position:absolute;left:3px;top:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:left .15s}input.sw:checked{background:var(--ac)}input.sw:checked::after{left:23px}input.sw:disabled{opacity:.5}
.em{display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:56px 20px 20px;color:var(--mute)}.em .ic{width:46px;height:46px;stroke-width:1.4}.em button{padding:12px 24px}
.r{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.r>.g{flex:1;min-width:0}
.it{display:flex;gap:12px;align-items:center;text-align:left;width:100%;border-radius:18px;box-shadow:var(--sh);padding:12px 14px;font-weight:400}
.it .g{flex:1;min-width:0}.it b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k{flex:none;min-width:44px;padding:4px 8px;border-radius:9px;background:var(--soft);color:var(--ac);font-size:13px;font-weight:700;text-align:center}
small,.m{color:var(--mute);font-size:14px}
.e{color:var(--ac);font-weight:600;min-height:1.5em}
.n{background:var(--warnB);color:var(--warn);border-radius:12px;padding:10px 12px;font-size:15px}
.b{display:inline-block;background:#c62f2f;color:#fff;border-radius:10px;padding:0 7px;font-size:13px;font-weight:700}
input[type=text],input[type=password],textarea,select{width:100%;border:0;border-radius:14px;background:var(--btn);padding:12px 14px;font-size:16px}
textarea{resize:none}
label.x{display:flex;gap:10px;align-items:center;min-height:44px}label.x input{width:22px;height:22px;flex:none;accent-color:var(--ac)}
.code{font:700 26px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;text-align:center}
.sn{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;font:600 18px ui-monospace,Menlo,Consolas,monospace;text-align:center}
.qr{align-self:center;background:#fff;padding:10px;border-radius:12px}.qr svg{display:block;width:190px;height:190px}
.v{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.v canvas{display:block;max-width:100%;height:auto;margin:0 auto 10px;border-radius:8px;background:#fff}.v.z{overflow:auto}.v.z canvas{max-width:none}
.v audio{width:100%}
.tx{white-space:pre-wrap;font-size:17px}
.it[aria-pressed=true]{background:var(--soft)}
.dlg{position:absolute;inset:0;background:rgba(30,18,12,.5);display:flex;align-items:center;justify-content:center;padding:18px;z-index:2}
.dlg .c{border-radius:24px;padding:20px;width:100%;max-width:420px;max-height:90%;overflow:auto;gap:12px}
.bar{height:8px;border-radius:4px;background:var(--soft);overflow:hidden}.bar i{display:block;height:100%;background:var(--ac)}
.ts{position:absolute;left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom,0px));margin:auto;max-width:420px;background:#2b2825;color:#fff;border-radius:16px;padding:13px 16px;font-size:15px;text-align:center;z-index:3}
footer button.i.a{background:var(--gr);box-shadow:none}footer,nav{box-shadow:0 -3px 12px rgba(140,90,60,.08);border-top:0}nav{border-radius:22px 22px 0 0}nav button[aria-selected=true]{font-weight:900}
header .i{background:var(--card);box-shadow:var(--sh);width:42px;min-height:42px;margin-left:6px}header .i[data-act=back]{margin:0 8px 0 6px}
.c,.ls,.qk button,.it{border-radius:22px}.rw b{font-weight:800}.hero h2{font-weight:900}.tt{color:var(--ink);font-size:16px;font-weight:900}
.rw>.ic{width:42px;height:42px;padding:10px;border-radius:14px;background:var(--o);color:var(--oi)}.rw.red>.ic{background:var(--o);color:var(--red)}
.qk .ic{width:46px;height:46px;padding:11px;border-radius:15px;background:var(--o);color:var(--oi)}.qk button:nth-child(2) .ic{background:var(--u);color:var(--ui)}.qk button:nth-child(3) .ic{background:var(--y);color:var(--yi)}.qk button{font-weight:800}
.hint,.w>small{color:var(--mute)}.day{background:rgba(255,255,255,.7)}.dk .day{background:rgba(255,255,255,.08)}
input.sw:checked{background:#ef5a2f}.em img{width:132px;height:132px;object-fit:contain}
.hd{flex:1;min-width:0}.hd small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13.5px;line-height:1.35}header .pl{background:var(--gr);color:var(--acT);font-weight:800;box-shadow:var(--gs)}
.cs{display:flex;flex-direction:column;gap:10px}.cs>.rr{background:var(--card);border-radius:22px;box-shadow:var(--sh);overflow:hidden}.cs .rw{padding:12px 14px}.cs .av{width:58px;height:58px;font-size:22px}
.mm{display:flex!important;align-items:center;gap:4px}.mm .ic{width:16px;height:16px}.av.pc{overflow:hidden}.av.pc img{width:100%;height:100%;object-fit:cover}
.rw>.b{flex:none;min-width:26px;height:26px;border-radius:13px;line-height:26px;text-align:center;background:#d8401f}.cs .rw>.ic{width:22px;height:22px;padding:0;background:none;color:var(--mute)}
.ls .av,.hero .av:not(.pc){border-radius:50%}
.fos{grid-template-columns:repeat(2,minmax(0,1fr))}.fo{border-radius:22px;padding:14px 6px 12px}.fo svg{color:#f5ac1c}.fo[data-act=fdNew] svg{color:#ef5a2f}
.chs{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:4px 2px}.chs button{flex:none;min-height:40px;padding:6px 16px;border-radius:20px;font-size:14.5px;font-weight:700;box-shadow:var(--sh)}.chs [aria-pressed=true]{background:#d8481f;color:#fff}
.kt{flex:none;width:46px;height:46px;border-radius:14px;display:grid;place-items:center;font-size:13px;font-weight:900;background:var(--o);color:var(--ac)}.kt.audio{background:var(--y);color:var(--warn)}.kt.image{background:var(--u);color:#1f62bd}.dk .kt.image{color:var(--ui)}.kt.text{background:var(--btn);color:var(--mute)}
.rr>.i{margin:0 2px 0 -6px}.rr>.i:last-child{margin-right:6px}.st[aria-pressed=true]{color:#f5a300}.st[aria-pressed=true] .ic{fill:currentColor}
.ob{display:flex;align-items:center;justify-content:center;gap:8px;border:1.5px solid var(--red);color:var(--red);border-radius:18px;font-weight:800;min-height:52px}.ob .ic{width:22px;height:22px}
.bb{box-shadow:var(--sh)}.bb.f:not(:has(.im)){display:flex;align-items:center}.bb.f>button.i{width:46px;padding:0;display:grid;color:var(--ac);margin-right:4px}
#pin{border-radius:20px}footer button.i.a .ic{fill:currentColor;stroke-width:1.5}
header{padding:calc(10px + env(safe-area-inset-top,0px)) 16px 8px 20px}header:has(>[data-act=back]){padding-left:8px}header h1{font-size:25px;line-height:1.25}header:has(>[data-act=back]) h1{font-size:19px}.hd small{font-size:13.5px;color:var(--mute)}
header .i,header .i[data-act=back]{background:none;box-shadow:none;margin:0;width:44px}header .bk{display:flex;align-items:center;gap:2px;background:none;padding:8px 10px 8px 4px;font-weight:600;font-size:15px}header .bk .ic{width:22px;height:22px}header .pl{border-radius:21px;min-height:42px;padding:6px 16px;margin:0}
main{padding-left:16px;padding-right:16px}nav{border-radius:0;border-top:1px solid var(--line);box-shadow:none;background:var(--bar);padding:0 4px env(safe-area-inset-bottom,0px)}nav button{font-size:12.5px;color:var(--ink);font-weight:600}nav button[aria-selected=true]{color:#d8401f}.dk nav button[aria-selected=true]{color:var(--ac)}nav button[aria-selected=true] .ic{fill:currentColor}.p{--bar:#fffaf7}.p.dk{--bar:#28201c}footer{background:var(--bar);box-shadow:none;border-top:1px solid var(--line)}
.cs{gap:9px}.cs .rw b{font-size:17.5px}.mm{font-size:14px;margin-top:1px}.av.pc{background:linear-gradient(160deg,#bfe1fb,#e8f5ff);font-size:32px!important;border-radius:14px}.dk .av.pc{background:linear-gradient(160deg,#2c4258,#23313f)}.cs .rr:nth-child(3n+2) .pc{background:linear-gradient(160deg,#ffd9b0,#fff0dc)}.cs .rr:nth-child(3n) .pc{background:linear-gradient(160deg,#cfc6f5,#eeeaff)}.dk .cs .pc{background:#3c312b!important}
.qk .ic,.qk button:nth-child(n) .ic{background:none;color:#e2432a;width:32px;height:32px;padding:0;stroke-width:2}.dk .qk button:nth-child(n) .ic{color:var(--ac)}.qk{gap:9px}.qk button{padding:13px 4px 11px;gap:5px;border-radius:16px}
.chs{gap:7px;padding:2px 0}.chs button{display:flex;align-items:center;gap:4px;min-height:38px;padding:5px 13px}.chs .ic{width:17px;height:17px}.chs [aria-pressed=true]{background:var(--gr)}
.kt{background:#fde3e0;color:#d2321f;font-size:14px}.kt .ic{width:24px;height:24px;stroke-width:2.2}.kt.audio{background:#ffe9d6;color:#e2632a}.kt.image{background:#e3f0ff;color:#2f7ee8}.dk .kt{background:#4a2a26;color:#ffab9f}.dk .kt.audio{background:#49331f;color:#ffb98a}.dk .kt.image{background:#26364e;color:#8fbcff}
.tg{display:flex;align-items:center;gap:12px;padding:4px 6px;cursor:pointer}.tg .g{flex:1;min-width:0}.tg b,.tg small{display:block}.tg b{font-size:16.5px;font-weight:800}
.lh{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 16px}.lh b{font-weight:800}.lh .g{flex:1}.lq{padding:8px 12px}.fl .rw{min-height:58px;padding:7px 14px}.fl .av{width:42px;height:42px;font-size:17px}.fl .i{color:var(--mute);margin:0!important}
.inf{gap:12px}.inf .nm{font-size:18px;font-weight:800}.c.inf>button:not(.a):not(.t){background:var(--card);border:1.5px solid var(--line);border-radius:16px;min-height:52px;font-weight:700;box-shadow:0 2px 5px rgba(140,90,60,.07)}.tk{display:flex;gap:12px;align-items:flex-start;padding:6px 4px;cursor:pointer}.tk input{width:24px;height:24px;flex:none;margin:1px 0 0;accent-color:#e2432a}.tk .g{flex:1}.tk b,.tk small{display:block}.tk b{font-size:17px;font-weight:800}.tk small{margin-top:4px;line-height:1.5}
#pin{font-size:12.5px;font-weight:600;padding:7px 10px;margin:0 16px}.mt button.t[data-act=menu]{color:var(--mute)}.bb.f:has(.im){position:relative}.bb.f:has(.im)>button.i{position:absolute;right:8px;bottom:8px;width:44px;padding:0;display:grid;justify-items:center;border-radius:50%;background:rgba(255,255,255,.94);color:#b4432a}.bb.f canvas{border-radius:16px}
@media print{.p{display:none}}`;
const q = s => root.querySelector(s);
let tsT = 0;
function toast(m) { if (!root) return; const e = q('.ts'); e.textContent = m; e.hidden = false; clearTimeout(tsT); tsT = setTimeout(() => { e.hidden = true; }, 3500); }
function say2(m) { busy = m; const e = root && q('#busy'); if (e) e.textContent = m; }
const errT = e => String((e && e.message) || e).replace(/^(exists|key|mem|auth):/, '');
function freeUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }
function ask(o) {
  return new Promise(ok => {
    const d = document.createElement('div'); d.className = 'dlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', o.title);
    d.innerHTML = `<form class="c"><h2 style="font-size:18px">${esc(o.title)}</h2>${o.text ? `<p style="white-space:pre-line">${esc(o.text)}</p>` : ''}${o.input != null ? `<input type="text" aria-label="${esc(o.title)}" maxlength="${o.max || 40}" value="${esc(o.input)}">` : ''}${(o.pick || []).map(x => `<label class="x"><input type="radio" name="p" value="${esc(x[0])}" required><span>${esc(x[1])}</span></label>`).join('')}${(o.list || []).map((x, i) => `<button type="button" data-l="${i}">${esc(x[1])}</button>`).join('')}${o.check ? `<label class="x"><input type="checkbox" data-ck><span>${esc(o.check)}</span></label><small>${esc(o.note || '')}</small>` : ''}<div class="r"><button type="button" class="g" data-no${o.no === false ? ' hidden' : ''}>${esc(o.no || '취소')}</button>${o.list ? '' : `<button class="a g">${esc(o.ok || '확인')}</button>`}</div></form>`;
    const prev = root.activeElement, end = v => { d.remove(); if (prev && prev.isConnected) prev.focus(); ok(v); };
    d.querySelector('[data-no]').onclick = () => end(null); d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    d.querySelectorAll('[data-l]').forEach(b => { b.onclick = () => end(o.list[+b.dataset.l][0]); });
    d.querySelector('form').onsubmit = e => { e.preventDefault(); if (o.list) return; if (o.check) { end({ on: d.querySelector('[data-ck]').checked }); return; } const p = d.querySelector('input[name=p]:checked'), i = d.querySelector('input[type=text]'); end(p ? p.value : i ? i.value.trim() : true); };
    q('.p').appendChild(d); (d.querySelector('input') || d.querySelector('button.a') || d.querySelector('button')).focus();
  });
}
const KIND = { text: '글', image: '사진', audio: '음성', pdf: 'PDF' };
const titleOf = o => o.kind === 'text' ? (o.text || '').replace(/\s+/g, ' ').slice(0, 60) : o.fn || o.name || KIND[o.kind];
/* 공부방 열쇠말 k: 둘만의 방 = 친구 코드 (대문자로 시작), 여럿이 있는 방 = 'g…' */
const isG = k => k[0] === 'g', keyOf = o => o.room || o.f;
const friendOf = c => st && st.friends.find(x => x.c === c && x.st === 'on');
const groupOf = k => st && st.rooms.find(x => x.r === k);
const people = k => { if (!isG(k)) return [friendOf(k)].filter(Boolean); const g = groupOf(k); return g ? g.mem.filter(m => m.pk) : []; };
const personOf = c => friendOf(c) || (st && st.rooms.flatMap(g => g.mem).find(m => m.pk && m.c === c));
const nameOf = c => { const f = personOf(c); return (f && f.name) || (box && box.pins[c] && box.pins[c].name) || code2(c); };
const ttlOf = k => { const x = isG(k) ? groupOf(k) : friendOf(k); return (x && x.x) || 0; };
function roomName(k) { if (!isG(k)) return nameOf(k); const g = groupOf(k), b = box.rooms[k] || {}, L = g ? g.mem.filter(m => m.c !== st.code).map(m => m.name) : Object.values(b.mem || {}); return b.nick || L.join(', ') || '나만 있는 공부방'; }
const inRoom = k => [...items.values()].filter(o => keyOf(o) === k && !o.h).sort((a, b) => a.at - b.at);
const unseen = k => inRoom(k).filter(o => !o.mine && (!o.sn || o.dr)).length;
const inVault = f => [...items.values()].filter(o => o.v && (o.folder || '') === f).sort((a, b) => (b.va || b.at) - (a.va || a.at));
const FOLDER = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.6a2.5 2.5 0 0 1 1.8.8L12.5 6.5h6A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>';
const IC = {
  arr: '<path d="M20 12H4.500M11 5l-7 7 7 7"/>', find: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4 4"/>', home: '<path d="M4.500 11L12 4.500 19.500 11v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z"/><path d="M12 13.500v3"/>', me: '<circle cx="12" cy="8" r="3.800"/><path d="M4.500 20c.5-4 3.500-6 7.500-6s7 2 7.500 6z"/>', doc: '<path d="M7 3.500h7l4 4v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM8.500 11h6M8.500 15h6"/>', wave: '<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4"/>', pic: '<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9" cy="10" r="1.500"/><path d="M5 17l5-4 3 2.500 3-3 4 4"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>', more: '<path d="M5 7h14M5 12h14M5 17h14"/>',
  chat: '<path d="M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.4-.3-3.4-.7L4 19.5l1.300-3.600C4.500 14.600 4 13.100 4 11.500 4 7.400 7.600 4 12 4s8 3.400 8 7.500z"/>', box: '<path d="M3.500 7.500A2 2 0 0 1 5.500 5.500h3.700l2 2.300h7.300a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  ppl: '<circle cx="9" cy="8.500" r="3.300"/><path d="M3 19c.4-3.300 2.800-5.200 6-5.200s5.600 1.900 6 5.200M15.500 5.600a3.300 3.300 0 0 1 0 5.800M17.500 14.300c2 .7 3.200 2.300 3.500 4.700"/>', add: '<circle cx="10" cy="8.500" r="3.500"/><path d="M3.500 19.500c.4-3.500 3-5.500 6.500-5.500 1.500 0 2.800.3 3.900 1M18 14v6M15 17h6"/>',
  lock: '<path d="M12 3.500l7 2.500v5.500c0 4.300-2.900 7.600-7 9-4.100-1.400-7-4.700-7-9V6z"/><path d="M9 12l2.200 2.200L15.200 10"/>', pen: '<path d="M4.500 19.500l.8-3.800L15.800 5.200a1.800 1.800 0 0 1 2.600 0l.4.4a1.800 1.800 0 0 1 0 2.600L8.300 18.700z"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>',
  bin: '<path d="M5 7h14M10 4h4M7 7l.8 12h8.400L17 7M10.300 11v5M13.700 11v5"/>', out: '<path d="M13 4.500H6.500a1.500 1.500 0 0 0-1.500 1.500v12a1.500 1.500 0 0 0 1.500 1.500H13M10 12h10M16.500 8.500L20 12l-3.500 3.500"/>', send: '<path d="M5 5.500L19.500 12 5 18.500 7.500 12z"/>', down: '<path d="M12 4.500v10M7.500 10.500L12 15l4.500-4.500M5 16v3h14v-3"/>', star: '<path d="M12 4l2.500 5.100 5.600.8-4 4 .9 5.600-5-2.700-5 2.700.9-5.600-4-4 5.600-.8z"/>', dots: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="3"/>', next: '<path d="M9.500 6l6 6-6 6"/>', qr: '<path d="M4.500 4.500h5.500v5.500H4.500zM14 4.500h5.500v5.500H14zM4.500 14h5.500v5.500H4.500zM14 14h2.500v2.500M19.500 14v5.500H17"/>', copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2.500"/><path d="M15.500 8.500V7A2.500 2.500 0 0 0 13 4.500H7A2.500 2.500 0 0 0 4.500 7v6A2.500 2.500 0 0 0 7 15.500h1.500"/>', off: '<circle cx="12" cy="12" r="8"/><path d="M6.500 6.500l11 11"/>', cut: '<path d="M9 15l6-6M11 6.500l1.500-1.500a4.200 4.200 0 0 1 6 6L17 12.500M13 17.500L11.500 19a4.200 4.200 0 0 1-6-6L7 11.500"/>'
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
/* 이름 첫 글자 그림: 색은 코드로 정해서 늘 같음 */
const HUE = ['#f6c3b0', '#bfe0cb', '#bcd4f0', '#e3c8ea', '#f5dc9a', '#b5dedd'], hue = c => HUE[[...String(c)].reduce((a, x) => (a * 31 + x.charCodeAt(0)) >>> 0, 7) % HUE.length], ch1 = n => esc([...String(n || '?').trim()][0] || '?');
const av = (n, c) => `<span class="av" aria-hidden="true" style="background:${hue(c)}">${ch1(n)}</span>`;
const PIC = ['✈️', '🚄', '👷', '🏨', '🌏', '📚', '🎧', '☕'];
const avR = k => `<span class="av pc" aria-hidden="true">${PIC[[...k].reduce((a, x) => (a * 31 + x.charCodeAt(0)) >>> 0, 7) % PIC.length]}</span>`;
/* 자료 종류 그림 */
const kt = o => `<span class="kt ${o.kind}">${o.kind === 'audio' ? ic('wave') : o.kind === 'image' ? ic('pic') : KIND[o.kind]}</span>`;
const row = (act, v, icon, t, sub, cls, dis) => `<button class="rw ${cls || ''}" data-act="${act}"${v ? ` data-v="${v}"` : ''}${dis || ''}>${ic(icon)}<span class="g"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
function mount() {
  if (host) return;
  host = document.createElement('div'); host.id = 'vaultHost'; root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><div class="p" role="dialog" aria-modal="true" aria-label="자료함"><header></header><div id="pin" class="n" role="note" hidden></div><main><div class="w"></div></main><footer hidden></footer><nav role="tablist" hidden></nav><div class="ts" role="status" hidden></div></div>`;
  document.body.appendChild(host); dark(); dkO.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); root.addEventListener('change', onChange);
  root.addEventListener('contextmenu', e => { if (e.target.closest('.v')) e.preventDefault(); });
  /* 앱의 단축키(재생·넘기기)가 자료함 안에서 눌리지 않게 */
  ['keydown', 'keyup', 'keypress'].forEach(t => host.addEventListener(t, e => e.stopPropagation()));
  root.addEventListener('input', e => { if (e.target.id === 'frq') { view.q = e.target.value.trim(); root.querySelectorAll('.fl [data-n]').forEach(x => { x.hidden = !x.dataset.n.includes(view.q); }); } if (e.target.id === 'txt') { view.text = e.target.value; e.target.style.height = '44px'; e.target.style.height = Math.min(130, e.target.scrollHeight + 2) + 'px'; } });
  ['pointerdown', 'keydown'].forEach(t => root.addEventListener(t, () => { touchAt = Date.now(); }, true));
}
const dark = () => { if (root) q('.p').classList.toggle('dk', document.documentElement.classList.contains('dark')); };
const dkO = new MutationObserver(dark);
/* 공부방 맨 위에 늘 보이는 안내 */
function pin() { const e = q('#pin'), on = K && view.pg === 'room' && !!st && !st.closed; e.hidden = !on; if (on) e.textContent = ttlOf(view.k) ? '👉 하루 뒤 모두 사라져요 · 남길 자료는 다운받아 주세요' : '👉 공부방이 없어지면 다운받지 않은 자료도 사라져요'; }
function head(t, back, more, sub) { pin(); q('header').innerHTML = `${back === 2 ? `<button class="i" data-act="back" aria-label="뒤로">${ic('arr')}</button>` : back ? `<button class="bk" data-act="back">${ic('back')}뒤로</button>` : ''}<div class="hd"><h1>${esc(t)}</h1>${sub ? `<small>${sub}</small>` : ''}</div><span id="busy" class="m" role="status">${esc(busy)}</span>${more || ''}${K && st && !st.closed ? '' : `<button class="i" data-act="close" aria-label="닫기">${ic('x')}</button>`}`; }
function body(h) { q('.w').innerHTML = h; }
function tabs(on) {
  const n = q('nav'); n.hidden = !on; q('footer').hidden = view.pg !== 'room'; if (!on) return;
  const ch = rooms().reduce((a, x) => a + unseen(x.k), 0) + st.rooms.filter(g => g.me === 'inv' && !unseen(g.r)).length, fr = st.friends.filter(f => f.st === 'in').length + st.friends.filter(f => chg[f.c]).length;
  n.innerHTML = [['', '오늘', 0, 'home'], ['ch', '공부방', ch, 'chat'], ['vt', '자료함', 0, 'box'], ['fr', '친구', fr, 'me'], ['me', '내정보', 0, 'ppl']].map(([k, t, c, g]) => `<button role="tab" data-act="${k ? k === 'me' ? 'set' : 'tab' : 'close'}" data-v="${k}" aria-selected="${view.tab === k}">${ic(g)}${t}${c ? ` <span class="b">${c}</span>` : ''}</button>`).join('');
}
function go(v) { stopRec(true); freeUrls(); view = v; paint(); q('main').scrollTop = v.pg === 'room' ? 1e9 : 0; }
const otherBox = () => st.other ? `<div class="c"><b>다른 기기에서 자료함을 새로 시작했어요</b><p>한 기기에서만 새 글과 자료를 받을 수 있어요. 이 기기에서 이미 받은 것은 그대로 있습니다.</p><button class="a" data-act="here">이 기기에서 다시 쓰기</button><small>다시 쓰면 다른 기기에서는 새 글과 자료를 받지 못하고, 친구에게는 '열쇠가 바뀜' 표시가 나옵니다.</small></div>` : '';
function paint() {
  if (!root || !host.isConnected || !K) return;
  tabs((!view.pg || view.pg === 'set') && !st.closed);
  if (st.closed) { q('footer').hidden = true; head('자료함'); body('<div class="c"><b>관리자가 이 자료함을 닫았어요</b><p>궁금한 점은 관리자에게 문의해 주세요.</p></div>'); return; }
  if (!st.code && !view.pg && view.tab !== 'vt') { head(view.tab === 'fr' ? '친구' : '공부방'); body('<p class="m" role="status">자료를 확인하는 중…</p>'); return; }
  if (view.pg) { PG[view.pg](); return; }
  if (view.tab === 'vt') { listVt(); return; }
  head(view.tab === 'fr' ? '친구' : '공부방', 0, view.tab !== 'fr' && !st.other && st.friends.some(f => f.st === 'on') ? '<button class="pl" data-act="newRoom">+ 새 공부방</button>' : '', view.tab === 'fr' ? '함께 공부하는 친구들을 관리해요' : '내가 만들고, 함께 공부하는 공간이에요'); body(otherBox() + (view.tab === 'fr' ? (st.other ? '' : listFr()) : listCh()));
}
/* 공부방 목록: 내가 연 방 + 들어가 있는 방 + 지난 글이 남은 방 */
function rooms() {
  const m = new Map(), add = (k, at) => { if (!m.has(k)) m.set(k, { k, at: at || 0, last: null }); return m.get(k); };
  for (const g of st.rooms) add(g.r, g.at); for (const c in box.open) if (friendOf(c)) add(c, box.open[c]);
  for (const o of items.values()) if (!o.h) { const x = add(keyOf(o)); if (!x.last || o.at > x.last.at) { x.last = o; x.at = Math.max(x.at, o.at); } }
  return [...m.values()].sort((a, b) => b.at - a.at);
}
const titleIn = o => o.kind === 'sys' || o.kind === 'text' ? titleOf(o) : KIND[o.kind];
function listCh() {
  const L = rooms(), b = Object.values(bad), F = st.friends.some(f => f.st === 'on');
  return `
  ${lost.map(n => `<div class="n">'${esc(n)}' 공부방이 없어져서 글과 자료도 모두 지워졌어요. 자료함에 다운받은 것은 남아 있어요.</div>`).join('')}
  ${b.length ? `<div class="n">아직 열지 못한 자료 ${b.length}개<br>${b.map(x => esc((x.name || '친구') + ': ' + (x.why || '받지 못했어요 · 잠시 뒤 다시 받아요'))).join('<br>')}</div>` : ''}
  ${L.length ? `<div class="cs">${L.map(x => { const n = unseen(x.k), o = x.last, g = isG(x.k) && groupOf(x.k); return `<div class="rr"><button class="rw" data-act="room" data-v="${x.k}">${avR(x.k)}<span class="g"><b>${esc(roomName(x.k))}</b><small class="mm">${ic('ppl')}${g ? g.mem.length : 2}명${o ? ' · ' + when(o.at) : ''}</small>${!(g && g.me === 'inv') && !people(x.k).some(f => chg[f.c]) ? '' : `<small class="el">${g && g.me === 'inv' ? '<span class="e">새로 초대받은 공부방</span> ' : ''}${people(x.k).some(f => chg[f.c]) ? '<span class="e">열쇠가 바뀐 분이 있어요</span>' : ''}</small>`}</span>${n ? `<span class="b">${n}</span>` : g && g.me === 'inv' ? '' : ic('next')}</button>${g && g.me === 'inv' && !st.other ? `<button class="i" data-act="leave" data-v="${x.k}" aria-label="${esc(roomName(x.k))} 나오기">${ic('out')}</button>` : ''}</div>`; }).join('')}</div>`
    : F ? `<div class="em"><img src="img/ui/talk.webp" alt=""><p>아직 공부방이 없어요.<br>[+ 새 공부방]에서 친구를 골라 만들어 보세요.</p></div>` : `<div class="em"><img src="img/ui/hello.webp" alt=""><p>먼저 친구를 연결해 주세요.<br>그다음 공부방을 만들 수 있어요.</p><button class="a" data-act="tab" data-v="fr">친구 연결하기</button></div>`}`;
}
const PINS = (id, l, a) => `<input type="password" id="${id}" aria-label="${l}" placeholder="${l}" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="${a}">`;
/* 자료함만 비밀번호를 물음. 적는 동안에는 다시 그리지 않음 */
function gateV() {
  if (view.vg && q('#p1')) return; view.vg = 1; head('자료함', 0, '', '비밀번호로 잠겨 있어요');
  if (K.vpk) body(`<form class="c" data-f="vopen"><b>자료함 비밀번호</b><input type="password" id="p1" aria-label="자료함 비밀번호" autocomplete="off"><div class="e" role="alert"></div><button class="a">열기</button></form><button class="t" data-act="forgotV">비밀번호를 잊었어요</button>`);
  else body(`<form class="c" data-f="vmake"><b>자료함 비밀번호 만들기</b><p>공부방에서 다운받은 자료를 비밀번호로 잠가 두는 곳이에요.</p>${PINS('p1', '숫자 6자리', 'new-password')}${PINS('p2', '한 번 더', 'new-password')}<div class="n">비밀번호를 잊으면 관리자도 찾아 줄 수 없고, 자료함에 담은 자료를 다시 볼 수 없어요.</div><div class="e" role="alert"></div><button class="a">만들기</button></form>`);
  const k = K, i = q('#p1'); i.focus(); if (k.vpk) getA(k.acc).then(a => { if (a && a.pin && i.isConnected) pinInput(i); }).catch(() => { });
}
function pinInput(i) { i.placeholder = '숫자 6자리'; i.inputMode = 'numeric'; i.pattern = '[0-9]*'; i.maxLength = 6; const go6 = () => { if (PIN.test(i.value)) { const f = i.form, b = f && f.querySelector('button.a'); if (b && !b.disabled) f.requestSubmit ? f.requestSubmit(b) : b.click(); } }; i.addEventListener('input', go6); go6(); }
function listVt() {
  if (!VK) { gateV(); return; }
  const f = box.folders.find(x => x.id === view.folder), A = inVault(f ? f.id : ''), fl = view.fl || '', L = A.filter(o => !fl || o.kind === fl).sort((a, b) => (b.star || 0) - (a.star || 0)), sel = view.sel;
  head(f ? f.name : '자료함', !!f, sel ? '<button class="t" data-act="selOn">고르기 끝</button>' : '', f ? '' : '공부에 필요한 자료를 모아두는 공간이에요');
  body(`${otherBox()}${f ? '<div class="r"><button class="t" data-act="fdRen">폴더 이름 바꾸기</button><button class="t" data-act="fdDel">폴더 없애기</button></div>'
    : `<div class="fos">${box.folders.map(x => `<button class="fo" data-act="fd" data-v="${x.id}">${FOLDER}<b>${esc(x.name)}</b><small>${inVault(x.id).length}개</small></button>`).join('')}<button class="fo" data-act="fdNew"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg><b>새 폴더</b></button></div>`}
  ${sel ? `<div class="r"><span class="g">${sel.length}개 골랐어요</span><button data-act="selMove"${sel.length ? '' : ' disabled'}>옮기기</button><button data-act="selDel"${sel.length ? '' : ' disabled'}>지우기</button></div>` : ''}
  <div class="chs" role="group" aria-label="종류">${[['', '전체'], ['pdf', '문서', 'doc'], ['audio', '음성', 'wave'], ['image', '이미지', 'pic']].map(([v, t, g]) => `<button data-act="fl" data-v="${v}" aria-pressed="${fl === v}">${g ? ic(g) : ''}${t}</button>`).join('')}</div>
  ${L.length ? '<div class="ls">' : ''}${L.map(o => `<div class="rr"><button class="rw" data-act="${sel ? 'selOne' : 'item'}" data-v="${o.id}"${sel ? ` aria-pressed="${sel.includes(o.id)}"` : ''}>${kt(o)}<span class="g"><b>${esc(titleOf(o))}</b><small>${o.size ? mb(o.size) + ' · ' : ''}${when(o.at)}${o.dr ? ' · <span class="e">지우기 요청이 왔어요</span>' : ''}</small></span>${sel ? `<span class="ck" aria-hidden="true">${ic('check')}</span>` : ''}</button>${sel ? '' : `<button class="i st" data-act="star" data-v="${o.id}" aria-label="즐겨찾기" aria-pressed="${!!o.star}">${ic('star')}</button><button class="i" data-act="fmenu" data-v="${o.id}" aria-label="더 보기">${ic('dots')}</button>`}</div>`).join('')}${L.length ? '</div>' : ''}${L.length ? ''
    : fl && A.length ? '<div class="c"><p>이 종류의 자료가 없어요.</p></div>' : `<div class="c"><p>${f ? '이 폴더는 비어 있어요.' : box.folders.length ? '폴더에 넣지 않은 자료가 없어요.' : '아직 다운받은 자료가 없어요.'}</p><small>${f ? '자료를 열거나 [⋯]를 눌러 이 폴더로 옮길 수 있어요.' : '공부방에서 [자료함에 다운받기]를 누르면 여기에 들어와요. 앱 안에서만 열려요.'}</small></div>`}`);
}
const sentTo = o => { const s = st.sent.find(x => x.id === o.id); return s ? s.to : []; };
function stat1(t) {
  if (t.st === 'gone') return '거둬들였어요'; if (t.st === 'exp') return '안 받아서 지워졌어요'; if (t.st === 'lost') return '받지 못했어요 (상대가 새로 시작함)';
  if (t.dr) return t.da === 'ok' ? '상대가 지웠어요' : t.da === 'keep' ? '상대가 보관하기로 했어요' : '지우기를 요청했어요';
  return t.rd ? '읽음' : t.got ? '받음' : '보냄';
}
function stat(o) {
  const T = sentTo(o), n = f => T.filter(f).length; if (!T.length) return ''; if (T.length === 1) return stat1(T[0]);
  if (T.some(t => t.dr || t.st === 'gone')) return `지우기 요청 · ${n(t => t.st === 'gone' || t.da === 'ok')}/${T.length} 지움`;
  return `읽음 ${n(t => t.rd)} · 안읽음 ${n(t => !t.rd)}`;
}
const hm = t => { const d = new Date(t); return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0'); };
const askBox = o => o.dr ? `<div class="n"><b>${esc(o.name)}님이 이 자료를 지워 달라고 했어요</b><div class="r" style="margin-top:8px"><button class="a g" data-act="ansOk" data-v="${o.id}">지우기</button><button class="g" data-act="ansKeep" data-v="${o.id}">보관하기</button></div></div>` : '';
function bubble(o) {
  if (o.kind === 'sys') return `<small class="day">${esc(o.text)}</small>`; const file = o.kind !== 'text', im = o.kind === 'image';
  return `<div class="ln${o.mine ? ' me' : ''}">${o.room && !o.mine ? `<small><b>${esc(o.name)}</b></small>` : ''}<div class="bb v${file ? ' f' : ''}">${!file ? `<div class="tx">${esc(o.text)}</div>` : `<button${im ? ' class="im"' : ''} data-act="item" data-v="${o.id}" aria-label="${esc(KIND[o.kind] + ' ' + o.fn)} 열기">${im ? `<canvas data-th="${o.id}" width="220" height="150"></canvas>` : `${kt(o)}<span><b>${esc(o.fn)}</b><br><small>${mb(o.size)}</small></span>`}</button>${!o.v && !o.mine ? `<button class="i" data-act="keep" data-v="${o.id}" aria-label="자료함에 다운받기">${ic('down')}</button>` : ''}`}</div>${askBox(o)}
  <div class="mt"><small>${hm(o.at)}${o.mine && !(o.room && sentTo(o).length) ? ' · ' + stat(o) : ''}${o.v ? ' · 자료함에 있어요' : ''}</small>${o.mine && o.room && sentTo(o).length ? `<button class="t" data-act="who" data-v="${o.id}">${stat(o)}</button>` : ''}<button class="t" data-act="menu" data-v="${o.id}" aria-label="더 보기">⋯</button></div></div>`;
}
function paintLog(force) {
  const e = q('#log'); if (!e || view.pg !== 'room') return; const k = view.k, all = inRoom(k).filter(o => !view.q || (o.kind !== 'sys' && titleOf(o).concat(o.text || '').toLowerCase().includes(view.q.toLowerCase()))), max = view.max || LOG_N, L = all.slice(-max), m = q('main'), low = m.scrollHeight - m.scrollTop - m.clientHeight < 120;
  let day = ''; const h = (view.q ? `<div class="n r"><span class="g">'${esc(view.q)}' ${all.length}개 찾았어요</span><button data-act="findX">찾기 끝</button></div>` : '') + (all.length > max ? '<button class="t day" data-act="older">지난 글 더 보기</button>' : '') + (L.map(o => { const d = new Date(o.at), x = `${d.getMonth() + 1}월 ${d.getDate()}일`, s = x === day ? '' : `<small class="day">${x}</small>`; day = x; return s + bubble(o); }).join('') || '<p class="m day">첫 글이나 자료를 보내 보세요. 이 공부방 사람만 볼 수 있어요.</p>');
  if (h !== logKey || force) { logKey = h; e.innerHTML = h; e.querySelectorAll('[data-th]').forEach(x => { const c = thumbs.get(x.dataset.th); if (c) x.replaceWith(c); else thumb(x); }); if (low || force) m.scrollTop = 1e9; }
  /* 글은 방에 보이면 읽음, 사진은 그림이 뜨면 읽음, 음성·PDF 는 열면 읽음 */
  for (const o of L) if (!o.mine && o.kind !== 'sys') { if (o.kind === 'text') { o.sn = 1; read(o); } else if (!o.sn) { o.sn = 1; saveItem(o).catch(() => { }); } }
}
async function thumb(c) {
  const o = items.get(c.dataset.th), ep = epoch;
  try {
    const b = await createImageBitmap(await openData(o)); if (ep !== epoch || !c.isConnected) { b.close(); return; } const m = q('main'), low = m.scrollHeight - m.scrollTop - m.clientHeight < 160;
    const r = Math.min(1, 480 / b.width, 560 / b.height); c.width = b.width * r; c.height = b.height * r; c.style.width = Math.min(240, c.width) + 'px'; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close();
    if (low) m.scrollTop = 1e9; thumbs.set(o.id, c); if (thumbs.size > 60) thumbs.delete(thumbs.keys().next().value); read(o);
  } catch (e) { }
}
/* 아래 글 쓰는 줄: 모양이 바뀔 때만 다시 그려서, 쓰던 글과 자판이 그대로 있게 */
function paintBar() {
  const e = q('footer'); if (view.pg !== 'room') return; const k = view.k, P = people(k), c = P.find(f => chg[f.c]), s = sending;
  const [why, bt] = st.other ? ['이 기기에서는 지금 보낼 수 없어요.', ''] : isG(k) && !groupOf(k) ? ['이 공부방에서 나왔어요. 지난 글만 볼 수 있어요.', '<button data-act="clear">공부방 지우기</button>'] : !isG(k) && !P.length ? ['연결이 끊긴 분이에요. 지난 글만 볼 수 있어요.', '<button data-act="clear">공부방 지우기</button>']
    : c ? [nameOf(c.c) + '님의 열쇠가 바뀌었어요. 확인하면 다시 보낼 수 있어요.', `<button class="a" data-act="friend" data-v="${c.c}">확인하기</button>`] : !P.length ? ['지금은 나만 있어요. 공부방 정보에서 친구를 초대해 주세요.', ''] : !P.some(f => f.ok) ? ['지금은 받을 수 있는 분이 없어요.', ''] : ['', ''];
  const mode = why ? why : rec ? 'rec' : 'on';
  if (mode !== barMode) {
    barMode = mode;
    e.innerHTML = why ? `<div class="r mid"><span class="g m">${esc(why)}</span>${bt}</div>` : rec ? '<div class="r mid"><span class="g e" role="status">녹음하고 있어요 (10분까지)</span><button data-act="recNo">취소</button><button class="a" data-act="rec">녹음 마치기</button></div>'
      : `<div id="sb" role="status"></div><div class="r"><button class="i" data-act="file" aria-label="파일 보내기">${ic('plus')}</button><button class="i" data-act="rec" aria-label="목소리 녹음"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="display:block"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button><textarea id="txt" rows="1" maxlength="${TEXT_MAX}" aria-label="보낼 글" placeholder="글 쓰기"></textarea><button class="i a" data-act="sendTxt" aria-label="보내기">${ic('send')}</button></div><input type="file" id="file" multiple hidden accept="image/*,audio/*,application/pdf,.pdf,.m4a,.mp3,.wav">`;
    if (mode === 'on') q('#txt').value = view.text || '';
  }
  if (mode !== 'on') return; e.querySelectorAll('.r button').forEach(b => { b.disabled = !!s; });
  q('#sb').innerHTML = s ? `<small>보내는 중 ${s.i + 1} / ${s.n} · 끝날 때까지 켜 두세요</small><div class="bar"><i style="width:${Math.round((s.i + s.p) / s.n * 100)}%"></i></div>` : '';
}
async function sendAll(L, dl) {
  if (sending) { toast('앞의 것을 보내는 중이에요'); return L; }
  const k = view.k, ep = epoch, s = sending = { i: 0, n: L.length, p: 0 }; let i = 0; paintBar();
  try { for (; i < L.length; i++) { s.i = i; s.p = 0; paintBar(); await sendOne(L[i], k, dl, p => { if (ep === epoch) { s.p = p; paintBar(); } }); if (ep !== epoch) return []; paintLog(true); } return []; }
  catch (e) { if (ep !== epoch) return []; toast(errT(e)); return L.slice(i); }
  finally { if (ep === epoch) { sending = null; paintBar(); refresh(); } }
}
const OBJ = { image: '사진을', audio: '음성을', pdf: 'PDF를' };
async function offer(L) {
  const w = view, a = await ask({ title: L.length > 1 ? `${L.length}개를 보낼까요?` : OBJ[L[0].kind] + ' 보낼까요?', text: L.map(x => `${x.name} (${mb(x.blob.size)})`).join('\n'), check: '휴대폰에 저장 허용', note: '끄면 받은 분도 앱 안에서만 볼 수 있어요. 켜면 받은 분 휴대폰에 파일이 남아, 나중에 지워도 흔적이 남을 수 있어요.', ok: '보내기' });
  if (!a || view !== w) return; const left = await sendAll(L, a.on); if (left.length && K && view === w && await ask({ title: `${left.length}개를 보내지 못했어요`, text: '다시 보낼까요?', ok: '다시 보내기' })) offer(left);
}
const inviteUrl = () => 'https://malnmal.com/?vf=' + st.code;
function listFr() {
  const g = k => st.friends.filter(f => f.st === k);
  return `${g('in').map(f => `<div class="c"><b>${esc(f.name)}님의 친구 요청</b><small>${code2(f.c)} · ${when(f.at)}</small><div class="r"><button class="a g" data-act="ok" data-v="${f.c}">허락</button><button class="g" data-act="no" data-v="${f.c}">거절</button><button class="t" data-act="block" data-v="${f.c}">차단</button></div></div>`).join('')}
  <div class="qk"><button data-act="kakao">${ic('add')}친구 초대</button><button data-act="qr">${ic('qr')}QR 초대</button><button data-act="safe">${ic('lock')}안전 번호</button></div>
  <label class="tg"><span class="g"><b>하루 뒤 지우기</b><small>새 공부방의 글과 자료가 하루 뒤 지워져요</small></span><input type="checkbox" role="switch" class="sw" id="ttl0" aria-label="새 공부방은 하루 뒤 지우기"${box.ttl ? ' checked' : ''}></label>
  ${g('on').length ? `<div class="ls fl"><div class="lh"><b>친구 목록</b><small>${g('on').length}명</small><span class="g"></span><button class="i" data-act="frq" aria-label="친구 찾기" aria-expanded="${view.q != null}">${ic('find')}</button></div>${view.q != null ? `<div class="lq"><input type="text" id="frq" aria-label="찾을 이름" placeholder="이름으로 찾기" value="${esc(view.q)}"></div>` : ''}` : ''}${g('on').map(f => `<div class="rr" data-n="${esc(f.name)}"${view.q && !f.name.includes(view.q) ? ' hidden' : ''}><button class="rw" data-act="friend" data-v="${f.c}">${av(f.name, f.c)}<span class="g"><b>${esc(f.name)}</b>${chg[f.c] ? '<small class="e">열쇠가 바뀌었어요 · 눌러서 확인</small>' : f.ok ? '' : '<small>지금은 자료함을 쓸 수 없는 상태예요</small>'}</span></button><button class="i" data-act="room" data-v="${f.c}" aria-label="공부방 열기: ${esc(f.name)}">${ic('chat')}</button><button class="i" data-act="friend" data-v="${f.c}" aria-label="친구 정보: ${esc(f.name)}">${ic('dots')}</button></div>`).join('')}${g('on').length ? '</div>' : ''}
  ${g('out').map(f => `<div class="c"><div class="r"><span class="g">${code2(f.c)}<br><small>상대의 허락을 기다리는 중</small></span><button data-act="no" data-v="${f.c}">요청 취소</button></div></div>`).join('')}
  <div class="c"><b>내 코드</b><div class="r"><span class="code g">${code2(st.code)}</span><button data-act="copy">코드 복사</button></div><small>친구가 초대 링크를 열거나 이 코드를 넣어 요청하고, 내가 허락하면 연결돼요.</small></div>
  <form class="c" data-f="add"><b>친구 코드 넣기</b><input type="text" id="fc" aria-label="친구 코드" placeholder="ABCDE-12345" maxlength="14" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(view.vf || '')}"><button class="a">허락하고 요청 보내기</button></form>`;
}
const PG = {
  room() { head(roomName(view.k), 2, `<button class="i" data-act="find" aria-label="글 찾기">${ic('find')}</button>` + ((isG(view.k) ? groupOf(view.k) : friendOf(view.k)) ? `<button class="i" data-act="info" aria-label="공부방 정보">${ic('dots')}</button>` : '')); body('<div class="log" id="log" role="log"></div>'); barMode = ''; paintLog(true); paintBar(); },
  /* 친구 고르기: 새 방 만들기 · 방에 초대하기 */
  pick() {
    const k = view.k, have = !k ? [] : isG(k) ? (groupOf(k) || { mem: [] }).mem.map(m => m.c) : [k], F = st.friends.filter(f => f.st === 'on' && !have.includes(f.c)), n = view.sel.length;
    head(k ? '친구 초대' : '새 공부방', 1);
    body(F.length ? `<p class="m">${!k ? '함께 공부할 친구를 골라 주세요. 한 명이면 둘만의 공부방, 두 명 이상이면 단체 공부방이 돼요.' : isG(k) ? '초대할 친구를 골라 주세요. 들어온 뒤에 보낸 것부터 볼 수 있어요.' : esc(nameOf(k)) + '님과 고른 친구가 함께하는 새 단체 공부방을 만들어요. 지금 공부방은 둘만의 방으로 그대로 있어요.'}</p><div class="ls">${F.map(f => `<button class="rw" data-act="pickOne" data-v="${f.c}" aria-pressed="${view.sel.includes(f.c)}"${f.ok ? '' : ' disabled'}>${av(f.name, f.c)}<span class="g"><b>${esc(f.name)}</b>${f.ok ? '' : '<small>지금은 자료함을 쓸 수 없는 상태예요</small>'}</span><span class="ck" aria-hidden="true">${ic('check')}</span></button>`).join('')}</div><button class="a" data-act="pickGo"${n ? '' : ' disabled'}>${k && isG(k) ? '초대하기' : '공부방 만들기'}${n ? ` (${n}명)` : ''}</button>${!k && n < 2 ? '' : '<small>초대하면 바로 들어와요. 원하지 않는 친구는 언제든 나올 수 있어요.</small>'}`
      : `<div class="c"><p>${k ? '더 초대할 친구가 없어요.' : '연결된 친구가 없어요.'}</p><button class="a" data-act="tab" data-v="fr">친구 연결하기</button></div>`);
  },
  info() {
    const k = view.k, g = isG(k) ? groupOf(k) : null, f = g ? null : friendOf(k); if (!g && !f) { go({ pg: 'room', k, tab: 'ch', text: '' }); return; } const own = g && g.own === st.code, dis = st.other ? ' disabled' : '';
    head('공부방 정보', 1);
    body(`<div class="c inf"><b class="nm">${esc(roomName(k))}${g ? ` <small>${g.mem.length}명</small>` : ''}</b>
    ${g ? '<button data-act="nick">공부방 이름 바꾸기</button>' : `<button data-act="friend" data-v="${k}">친구 정보 · 안전 번호</button>`}<button data-act="invite"${dis}>친구 초대</button>
    <label class="tk"><input type="checkbox" id="ttl" aria-label="하루 뒤 지우기"${ttlOf(k) ? ' checked' : ''}${(g && !own) || st.other ? ' disabled' : ''}><span class="g"><b>하루 뒤 지우기</b><small>${g ? own ? '방장인 나만 바꿀 수 있어요. ' : '방장만 바꿀 수 있어요. ' : '두 사람 모두 바꿀 수 있어요. '}켜면 전에 나눈 것까지 이 공부방의 글과 자료가 하루 뒤 모두에게서 지워져요. 다운받은 것은 남아요.</small></span></label></div>
    ${g ? `<div class="tt">함께하는 사람</div><div class="ls">${g.mem.map(m => { const t = `${av(m.name, m.c)}<span class="g"><b>${esc(m.name)}${m.c === st.code ? ' <small>나</small>' : ''}</b>${m.c === g.own ? '<small>방장</small>' : ''}</span>`; return m.pk ? `<div class="rr"><button class="rw" data-act="friend" data-v="${m.c}" aria-label="${esc(m.name)} 정보">${t}</button>${own ? `<button class="t" style="margin-right:8px" data-act="kick" data-v="${m.c}" aria-label="${esc(m.name)} 내보내기"${dis}>내보내기</button>` : ''}</div>` : `<div class="rw">${t}</div>`; }).join('')}</div>` : ''}
    ${g ? `<button class="ob" data-act="leave" data-v="${k}"${dis}>${ic('out')}공부방 나오기</button>${own ? `<button class="ob" data-act="end"${dis}>${ic('bin')}공부방 없애기</button><small class="hint">없애면 모든 사람에게서 글과 자료가 사라져요.</small>` : ''}` : `<button class="ob" data-act="clear">${ic('bin')}공부방 비우기</button><small class="hint">비우면 내 휴대폰에서만 지워져요.</small>`}`);
  },
  item() {
    const o = items.get(view.id); if (!o || (o.h && !o.v)) { go(view.bk || { tab: 'ch' }); return; } head(KIND[o.kind], 1); const chat = view.bk && view.bk.pg === 'room';
    body(`${askBox(o)}<div class="c"><b>${esc(o.kind === 'text' ? '글' : o.fn)}</b><small>${esc(o.mine ? '내가 보냄 · ' + roomName(keyOf(o)) : o.name)} · ${when(o.at)}${o.size ? ' · ' + mb(o.size) : ''}</small><div class="v" id="v">${o.kind === 'text' ? `<div class="tx">${esc(o.text)}</div>` : '<p class="m">여는 중…</p>'}</div></div>
    ${o.v && !VK ? '<div class="c"><p>자료함에 다운받은 자료예요</p></div>' : o.v ? `<div class="c"><div class="r"><span class="g">폴더: ${esc((box.folders.find(f => f.id === o.folder) || { name: '없음' }).name)}</span><button data-act="move" data-v="${o.id}">옮기기</button></div></div>` : `<button class="a" data-act="keep" data-v="${o.id}">자료함에 다운받기</button>`}
    ${o.dl ? '<div class="c"><button data-act="save">휴대폰에 저장</button><small>저장하면 지워도 휴대폰에 흔적이 남을 수 있어요.</small></div>' : ''}
    <div class="r"><button class="g" data-act="${chat ? 'delCh' : 'delVt'}" data-v="${o.id}">${chat ? '내 공부방에서 지우기' : '자료함에서 지우기'}</button>${o.mine ? '' : `<button class="g" data-act="report" data-v="${o.id}"${st.other ? ' disabled' : ''}>신고</button>`}</div>`);
    if (o.kind !== 'text') show(o); read(o);
  },
  friend() {
    const f = personOf(view.c), fr = friendOf(view.c); if (!f) { go({ tab: 'fr' }); return; } head(f.name, 1); const p = box.pins[f.c] || {};
    body(`${chg[f.c] ? `<div class="n"><b>${esc(f.name)}님의 열쇠가 바뀌었어요</b><p>휴대폰을 바꾸거나 자료함을 새로 시작하면 바뀝니다. 본인에게 직접 물어보고, 아래 안전 번호가 서로 같은지 확인한 뒤 눌러 주세요.</p><button class="a" data-act="keyOk" data-v="${f.c}">확인했어요 · 새 열쇠 쓰기</button></div>` : ''}
    <div class="hero">${av(f.name, f.c)}<h2>${esc(f.name)}</h2><small>${fr ? '연결된 친구' : '같은 공부방에 있는 사람'}</small></div>
    ${fr ? `<button class="a" data-act="room" data-v="${f.c}">둘만의 공부방 열기</button>` : st.friends.some(x => x.c === f.c) ? '' : `<button class="a" data-act="addC" data-v="${f.c}">친구 요청 보내기</button>`}
    <div class="c"><b>안전 번호</b><div class="sn" id="sn"></div><small>만나거나 전화로 두 사람 화면의 숫자가 같은지 맞춰 보세요. 같으면 중간에서 누가 끼어들지 않은 것입니다.</small>${chg[f.c] ? '' : p.ver === f.pk ? '<b style="color:var(--ok)">확인한 번호예요</b>' : `<button data-act="verOk" data-v="${f.c}">숫자가 같아요</button>`}</div>
    <div class="ls">${fr ? row('cut', f.c, 'cut', '연결 끊기', '둘만의 공부방과 글 · 자료가 지워져요', 'red') : ''}${row('block', f.c, 'off', '차단', '상대에게는 알리지 않아요', 'red')}</div>`);
    safety(f.c, f.pk).then(a => { const e = q('#sn'); if (e) e.innerHTML = a.map(x => `<span>${x}</span>`).join(''); });
  },
  set() {
    head('내정보', 0, '', '비밀번호와 보관 안내를 관리해요');
    body(`${K.vpk ? `<form class="c" data-f="pw"><b>자료함 비밀번호 바꾸기</b><input type="password" id="p0" aria-label="지금 비밀번호" placeholder="지금 비밀번호" autocomplete="off"><input type="password" id="p1" aria-label="새 비밀번호" placeholder="새 비밀번호 (숫자 6자리)" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"><input type="password" id="p2" aria-label="새 비밀번호 한 번 더" placeholder="새 비밀번호 한 번 더" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password"><div class="e" role="alert"></div><button>바꾸기</button></form>` : '<div class="c"><b>자료함 비밀번호</b><small>자료함을 처음 열 때 만들어요. 공부방은 비밀번호 없이 바로 열려요.</small></div>'}
    <div class="c"><b>차단한 사람</b>${(st.blocked || []).map(b => `<div class="r"><span class="g">${esc(b.name)}</span><button data-act="unblock" data-v="${b.c}">차단 풀기</button></div>`).join('') || '<small>없어요</small>'}</div>
    <div class="c"><b>알아 두세요</b><small>· 공부방은 비밀번호 없이 열려요. 잠금이 풀린 휴대폰을 다른 사람이 보면 글과 자료가 보일 수 있으니 휴대폰 잠금을 꼭 켜 두세요.<br>· 글과 자료는 휴대폰에서 암호화해 보내서, 말N말 서버와 관리자도 내용을 볼 수 없어요. 누가 누구에게 언제 얼마 크기를 보냈는지, 누가 같은 공부방에 있는지만 남아요.<br>· 신고한 자료는 그 하나만 풀린 채로 관리자에게 가요.<br>· 안 받아 간 자료는 ${st.keep || 7}일 뒤 서버에서 지워져요.<br>· 열쇠는 이 기기에만 있어요. 앱 데이터를 지우거나 휴대폰을 바꾸면 대화와 받은 자료를 다시 볼 수 없어요.<br>· 화면 캡처나 다른 카메라로 찍는 것은 막을 수 없어요.</small></div>
    <div class="c"><b>모두 새로 시작</b><small>이 기기의 대화 · 자료 · 열쇠를 모두 지우고 새로 만들어요. 되돌릴 수 없어요.</small><button data-act="reset">새로 시작하기</button></div>`);
  }
};
async function show(o) {
  const ep = epoch, on = () => ep === epoch && view.pg === 'item' && view.id === o.id && q('#v');
  try {
    const b = await openData(o); let v = on(); if (!v) return;
    if (o.kind === 'audio') { const u = URL.createObjectURL(b); urls.push(u); v.innerHTML = '<audio controls controlsList="nodownload noplaybackrate" preload="metadata"></audio>'; v.firstChild.src = u; return; }
    if (o.kind === 'image') {   /* 그림판에 그려서 길게 눌러 저장하는 메뉴가 없게 */
      const m = await createImageBitmap(b); if (!(v = on())) return;
      const c = document.createElement('canvas'), r = Math.min(1, 2600 / Math.max(m.width, m.height)); c.width = m.width * r; c.height = m.height * r; c.getContext('2d').drawImage(m, 0, 0, c.width, c.height); m.close();
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', o.fn); v.replaceChildren(c); c.onclick = () => v.classList.toggle('z'); return;
    }
    const base = new URL(H.base + 'lib/pdfjs/', location.href).href, L = await import(base + 'pdf.min.mjs'); L.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
    const pdf = await L.getDocument({ data: new Uint8Array(await b.arrayBuffer()), cMapUrl: base + 'cmaps/', cMapPacked: true, isEvalSupported: false, enableXfa: false }).promise;
    if (!(v = on())) { pdf.destroy(); return; } v.innerHTML = `<small>${pdf.numPages}쪽 · 누르면 크게 볼 수 있어요</small>`;
    const W = Math.max(320, v.clientWidth) * Math.min(2, devicePixelRatio || 1), draw = async (c, i) => { const g = await pdf.getPage(i), z = g.getViewport({ scale: 1 }), vp = g.getViewport({ scale: Math.min(4, W / z.width) }); c.width = vp.width; c.height = vp.height; await g.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; g.cleanup(); };
    /* 보이는 쪽만 그림 (쪽이 많아도 메모리를 아낌) */
    const io = new IntersectionObserver(es => { for (const e of es) { const c = e.target; if (e.isIntersecting && !c.dataset.d) { c.dataset.d = 1; draw(c, +c.dataset.p).catch(() => { }); } else if (!e.isIntersecting && c.dataset.d && pdf.numPages > 12) { const h = c.offsetHeight; c.style.height = h + 'px'; c.width = c.height = 1; c.style.width = '100%'; delete c.dataset.d; } } }, { root: q('main'), rootMargin: '800px' });
    for (let i = 1; i <= pdf.numPages; i++) { const c = document.createElement('canvas'); c.dataset.p = i; c.width = 300; c.height = 420; c.setAttribute('role', 'img'); c.setAttribute('aria-label', i + '쪽'); c.onclick = () => v.classList.toggle('z'); v.appendChild(c); io.observe(c); }
  } catch (e) { const v = on(); if (v) v.innerHTML = `<p class="e">이 자료를 열 수 없어요</p>`; }
}
/* 잠금 화면 · 처음 만들기 */
/* 1.1.1 비밀번호를 적는 동안 미리 받아 둔 서버 상태 (한 번만 · 1분 안) */
let pre = null, early = false;
async function takePre() { const x = pre; pre = null; if (!x || !K || x.acc !== K.acc || Date.now() - x.at > 60000) return undefined; return (await x.p) || undefined; }
function gate(mode, info) {
  q('nav').hidden = q('footer').hidden = true; head(title1()); view.gate = mode;
  body(mode === 'open' ? `<form class="c" data-f="open"><b>비밀번호를 한 번만 더 넣어 주세요</b><p>이제 공부방은 비밀번호 없이 바로 열리고, 자료함을 열 때만 물어봐요. 글과 자료는 그대로 있어요.</p><input type="password" id="p1" aria-label="자료함 비밀번호" autocomplete="off"><div class="e" role="alert"></div><button class="a">열기</button></form><button class="t" data-act="forgot">비밀번호를 잊었어요</button>`
    : `<form class="c" data-f="make"><b>${info ? '이 기기에서 새로 시작' : '공부방 시작하기'}</b>${info ? NEWDEV : '<p>친구끼리 글 · 사진 · 음성 · PDF를 암호화해 주고받는 곳이에요. 말N말 서버와 관리자도 내용을 볼 수 없어요.</p>'}<label class="x"><input type="checkbox" id="agree"><span>공부 자료만 주고받고, 불법 자료나 남의 저작물은 보내지 않을게요</span></label><div class="e" role="alert"></div><button class="a">${info ? '새로 시작하기' : '시작하기'}</button></form>`);
  const i = q('#p1'); if (i) { i.focus(); if (info) pinInput(i); }
}
const NEWDEV = '<div class="n">이미 만든 공부방이 있어요 (다른 기기이거나, 이 기기의 데이터가 지워졌어요). 여기서 새로 시작하면 전에 받은 자료는 이 기기로 옮겨지지 않고, 아직 받지 않은 자료는 사라지며, 친구에게 \'열쇠가 바뀜\' 표시가 나옵니다.</div>';
async function start() {
  head(title1()); q('nav').hidden = q('footer').hidden = true; body('<p class="m" role="status">여는 중…</p>');
  try {
    const acc = await accId(); await purgeLocked(acc); const a = await getA(acc); if (a && a.v >= 2) { pre = { p: H.call({ op: 'state' }).catch(() => null), at: Date.now(), acc }; const ep = epoch; await openRooms(a); if (ep !== epoch || !host.isConnected) { lock(); return; } await enter(); return; }
    if (a) { gate('open', a.pin); pre = { p: H.call({ op: 'state' }).catch(() => null), at: Date.now(), acc }; loadPq().catch(() => { }); return; }
    /* 1.1.2 만들기 화면을 바로 보여 주고 서버 확인은 뒤에서 (서버 답을 기다리느라 '여는 중…'이 오래 뜨던 것) */
    const sp = H.call({ op: 'state' }); gate('make', 0);
    let s; try { s = await sp; } catch (e) { return; }   /* 못 물어봐도 만들기에서 다시 알려 줌 */
    if (!host.isConnected || K || view.gate !== 'make') return;
    if (s.closed) { body('<div class="c"><b>관리자가 이 자료함을 닫았어요</b><p>궁금한 점은 관리자에게 문의해 주세요.</p></div>'); return; }
    if (s.reg) { const c = q('#agree').checked; gate('make', 1); q('#agree').checked = c; }
  } catch (e) { body(`<div class="c"><p class="e">${esc(errT(e))}</p><button data-act="retry">다시 하기</button></div>`); }
}
async function enter() {
  if (!st) st = { friends: [], rooms: [], sent: [], inbox: [], delreq: [], blocked: [], code: '', max: 0, part: 0 };
  if (view.tab === 'vt' && !VK) paint(); else body('<p class="m" role="status">자료를 확인하는 중…</p>'); await refresh(true);
  const m = /[?&]vf=([A-Za-z0-9-]{10,12})/.exec(location.search); if (m && K && !st.closed && !st.other) { const u = new URL(location.href); u.searchParams.delete('vf'); history.replaceState(history.state, '', u); go({ tab: 'fr', vf: m[1].toUpperCase() }); }
}
/* 글을 적는 중에는 화면을 다시 그리지 않음 */
async function refresh(first) {
  try { if (first) early = true; await sync(first ? await takePre() : undefined); early = false; } catch (e) { say2(''); if (first && K && !st.code) { body(`<div class="c"><p class="e">${esc(errT(e))}</p><button data-act="again">다시 하기</button></div>`); return; } toast(errT(e)); } early = false;
  if (K && !st.closed && view.pg === 'room') { const h = q('header h1'); if (h) h.textContent = roomName(view.k); pin(); paintLog(); paintBar(); }
  else if (K && (st.closed || first || !view.pg)) { const c = q('#fc'); if (first || !(c && (c.value || root.activeElement === c))) paint(); }   /* 친구 코드 칸을 눌렀거나 적은 글이 있으면 다시 그리지 않음 */
  V.badge(true);
}
async function act(fn, done) { if (view.run) return; view.run = 1; const w = view; try { const r = await fn(); if (r && r.v) await sync(r); if (K) { paint(); if (done) toast(done); } } catch (e) { toast(errT(e)); } finally { w.run = 0; } V.badge(true); }

const ACT = {
  close: () => V.close(), retry: () => start(), again: () => enter(),
  back: () => go(view.bk || (view.tab === 'vt' && view.folder ? { tab: 'vt' } : { tab: view.tab || 'ch' })),
  tab: v => { lost = []; go({ tab: v }); refresh(); }, set: () => { if (view.pg !== 'set') go({ pg: 'set', tab: 'me', bk: view }); },
  room: v => { if (!isG(v) && friendOf(v) && !box.open[v]) { box.open[v] = Date.now(); saveBox(); } const g = isG(v) && groupOf(v), nw = g && g.me === 'inv' && !st.other; go({ pg: 'room', k: v, tab: 'ch', text: '' }); (nw ? H.call({ op: 'join', r: v }).catch(() => { }) : Promise.resolve()).then(() => { if (K) refresh(); }); },
  older: () => { const m = q('main'), h = m.scrollHeight; view.max = (view.max || LOG_N) + LOG_N; paintLog(); m.scrollTop = m.scrollHeight - h; },
  info: () => go({ pg: 'info', k: view.k, bk: view }), item: v => go({ pg: 'item', id: v, bk: view }), friend: v => go({ pg: 'friend', c: v, bk: view }),
  newRoom: () => go({ pg: 'pick', k: '', sel: [], bk: view }), invite: () => go({ pg: 'pick', k: view.k, sel: [], bk: view }),
  pickOne: v => { view.sel = view.sel.includes(v) ? view.sel.filter(x => x !== v) : [...view.sel, v]; paint(); },
  pickGo: () => {
    const { k, sel, bk } = view; if (!k && sel.length === 1) { const c = sel[0], on = box.ttl && !box.open[c] && !ttlOf(c) && !inRoom(c).length; ACT.room(c); if (on) act(() => H.call({ op: 'ttl', c, on: 1 }), '하루 뒤 지우기를 켠 공부방이에요'); return; }
    if (k && isG(k)) act(async () => { const s = await H.call({ op: 'inv', r: k, to: sel }); view = bk; return s; }, '초대했어요');
    else act(async () => { let s = await H.call({ op: 'room', to: k ? [k, ...sel] : sel }); const r = s.made; if (box.ttl) s = await H.call({ op: 'ttl', r, on: 1 }); view = { pg: 'room', k: r, tab: 'ch', text: '' }; return s; }, '공부방을 만들고 초대했어요');
  },
  kick: async v => { const k = view.k; if (await ask({ title: nameOf(v) + '님을 내보낼까요?', text: '그분 휴대폰에서 이 공부방의 글과 자료가 지워지고, 자료함에 다운받은 것만 남아요. 다시 초대하는 것은 방장만 할 수 있어요.', ok: '내보내기' })) act(() => H.call({ op: 'kick', r: k, c: v }), '내보냈어요'); },
  nick: async () => { const k = view.k, n = await ask({ title: '공부방 이름', text: '비워 두면 사람 이름으로 보여요.', input: box.rooms[k].nick || '', max: 30 }); if (n === null || !box.rooms[k]) return; box.rooms[k].nick = n; await saveBox(); paint(); },
  leave: async v => {
    const g = groupOf(v); if (!g) return; const how = await ask({ title: `'${roomName(v)}'에서 나올까요?`, text: '이 공부방의 글과 자료가 내 휴대폰에서 모두 지워져요. 자료함에 다운받은 것만 남아요.\n조용히 나오면 알림은 뜨지 않지만 사람 목록에서는 빠져요.' + (g.me === 'inv' ? '\n초대를 거절하면 이 공부방에 다시 초대받지 않아요.' : '') + (g.own === st.code ? '\n방장은 먼저 들어온 분에게 넘어가요.' : ''), list: [['quiet', '조용히 나오기'], g.me === 'inv' && ['ref', '초대 거절하고 나오기'], ['left', '나오기']].filter(Boolean) }); if (!how) return;
    act(async () => { const s = await H.call({ op: 'leave', r: v, how }); delete box.rooms[v]; await clearRoom(v); view = { tab: 'ch' }; return s; }, '공부방에서 나왔어요');
  },
  end: async () => { const k = view.k; if (await ask({ title: '공부방을 없앨까요?', text: '모든 사람의 휴대폰에서 이 공부방의 글과 자료가 지워지고 되돌릴 수 없어요. 각자 자료함에 다운받은 것만 남아요. 꺼져 있는 휴대폰에서는 다음에 자료함을 열 때 지워져요.', ok: '없애기' })) act(async () => { const s = await H.call({ op: 'end', r: k }); delete box.rooms[k]; await clearRoom(k); view = { tab: 'ch' }; return s; }, '공부방을 없앴어요'); },
  clear: async () => { const k = view.k; if (!await ask({ title: isG(k) || !friendOf(k) ? '이 공부방을 지울까요?' : '공부방을 비울까요?', text: '글과 자료가 내 휴대폰에서 지워지고 되돌릴 수 없어요. 자료함에 다운받은 것은 남아요.', ok: '지우기' })) return; if (isG(k)) delete box.rooms[k]; await clearRoom(k); go({ tab: 'ch' }); toast('지웠어요'); },
  addC: v => act(() => H.call({ op: 'add', c: v }), '요청을 보냈어요'),
  menu: async v => {
    const o = items.get(v), T = o.mine ? sentTo(o) : [], can = T.some(t => t.st === 'on' && !t.dr) && !st.other;
    const a = await ask({ title: KIND[o.kind], text: T.length > 1 ? T.map(t => `${t.name}: ${stat1(t).replace('상대가 ', '')}`).join('\n') : '', list: [!o.v && ['keep', '자료함에 다운받기'], can && ['delAll', '모두에게서 지우기'], ['delCh', '내 공부방에서 지우기'], !o.mine && !st.other && ['report', '신고']].filter(Boolean) }); if (a && items.has(v)) ACT[a](v);
  },
  who: async v => { const T = sentTo(items.get(v)), row = (t, L) => `${t} ${L.length}명\n${L.map(x => x.name + (x.rd ? ' (' + when(x.rd) + ')' : x.st !== 'on' || x.dr ? ' (' + stat1(x).replace('상대가 ', '') + ')' : '')).join('\n') || '없어요'}`; await ask({ title: '누가 읽었나요?', text: row('읽음', T.filter(t => t.rd)) + '\n\n' + row('안읽음', T.filter(t => !t.rd)), ok: '닫기', no: false }); },
  keep: async v => { if (!K.vpk) { go({ tab: 'vt', keep: v, ret: view }); toast('자료함 비밀번호를 먼저 만들어 주세요'); return; } const o = items.get(v); o.v = 1; o.va = Date.now(); await saveItem(o); if (view.pg === 'room') paintLog(); else paint(); toast('자료함에 다운받았어요'); },
  find: async () => { const v = await ask({ title: '이 공부방에서 찾기', input: view.q || '', ok: '찾기' }); if (v !== null && view.pg === 'room') { view.q = v; paintLog(true); } }, findX: () => { view.q = ''; paintLog(true); },
  frq: () => { view.q = view.q == null ? '' : null; paint(); const e = q('#frq'); if (e) e.focus(); },
  safe: async () => { const F = st.friends.filter(f => f.st === 'on'); if (!F.length) { toast('친구를 연결하면 서로 안전 번호를 맞춰 볼 수 있어요'); return; } const c = F.length === 1 ? F[0].c : await ask({ title: '누구와 안전 번호를 맞춰 볼까요?', list: F.map(f => [f.c, f.name]) }); if (c) ACT.friend(c); },
  move: v => mover([v]), fl: v => { view.fl = v; view.sel = null; paint(); }, star: async v => { const o = items.get(v); o.star = o.star ? 0 : 1; await saveItem(o); paint(); },
  fmenu: async v => { const a = await ask({ title: titleOf(items.get(v)), list: [['move', '옮기기'], ['delVt', '자료함에서 지우기'], ['sel', '여러 개 고르기']] }); if (a === 'sel') { view.sel = [v]; paint(); } else if (a && items.has(v)) (a === 'move' ? mover : delVault)([v]); },
  selOn: () => { view.sel = view.sel ? null : []; paint(); }, selOne: v => ACT.pickOne(v),
  selMove: () => mover(view.sel), selDel: () => delVault(view.sel),
  copy: async () => { try { await navigator.clipboard.writeText(code2(st.code)); toast('코드를 복사했어요'); } catch (e) { toast('복사하지 못했어요 · 코드를 직접 알려 주세요'); } },
  /* 카톡으로 초대: 앱이 준 invite(o) → 휴대폰 공유 창 → 링크 복사 순서로. 링크에는 내 코드만 들어 있고, 연결은 내가 허락해야 됨 */
  kakao: async () => {
    const url = inviteUrl(), out = H.refUrl ? H.refUrl(url) : url, text = '말N말 공부방에서 같이 공부해요 · 링크를 열고 친구 요청을 보내 주세요';
    if (H.invite) { try { if (await H.invite({ url, text, code: code2(st.code) }) !== false) return; } catch (e) { } }
    if (navigator.share) { try { await navigator.share({ text, url: out }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text + '\n' + out); toast('초대 링크를 복사했어요 · 카톡에 붙여 넣어 주세요'); } catch (e) { toast('카톡을 열지 못했어요 · 코드를 직접 알려 주세요'); }
  },
  qr: async () => {
    try { await loadJs('vault-qr.js', () => !!window.VaultQR); } catch (e) { toast(errT(e)); return; }
    const p = ask({ title: '내 자료함 QR', text: '친구가 휴대폰 카메라로 비추면 말N말이 열리고 내 코드가 채워져요.', ok: '닫기', no: false }), d = document.createElement('div'); d.className = 'qr'; d.innerHTML = window.VaultQR(inviteUrl()); d.setAttribute('role', 'img'); d.setAttribute('aria-label', '내 자료함 QR'); q('.dlg form p').after(d); await p;
  },
  ok: v => act(() => H.call({ op: 'ok', c: v }), '연결됐어요'), no: v => act(() => H.call({ op: 'cut', c: v })),
  cut: async v => { if (await ask({ title: nameOf(v) + '님과 연결을 끊을까요?', text: '둘만의 공부방이 없어지고 그 안의 글과 자료가 두 사람 모두에게서 지워져요. 자료함에 다운받은 것과 함께 있는 단체 공부방은 그대로예요.', ok: '연결 끊기' })) act(async () => { const r = await H.call({ op: 'cut', c: v }); view = { tab: 'fr' }; return r; }, '연결을 끊었어요'); },
  block: async v => { if (await ask({ title: nameOf(v) + '님을 차단할까요?', text: '연결이 끊겨서 둘만의 공부방과 그 안의 글 · 자료가 지워지고, 이분의 친구 요청 · 초대 · 단체 공부방에서 보낸 글도 더는 보이지 않아요. 상대에게는 알리지 않아요.', ok: '차단' })) act(async () => { const r = await H.call({ op: 'block', c: v }); view = { tab: 'fr' }; return r; }, '차단했어요'); },
  unblock: v => act(() => H.call({ op: 'unblock', c: v }), '차단을 풀었어요'),
  verOk: async v => { box.pins[v].ver = box.pins[v].pk; await saveBox(); paint(); toast('확인한 번호로 표시했어요'); },
  keyOk: async v => { const f = personOf(v), p = box.pins[v]; p.old = [p.pk, ...p.old].slice(0, 5); p.pk = f.pk; p.ver = ''; delete chg[v]; await saveBox(); paint(); refresh(); },
  fd: v => go({ tab: 'vt', folder: v }),
  fdNew: async () => { const id = await newFolder(); if (id) go({ tab: 'vt', folder: id }); },
  fdRen: async () => { const f = box.folders.find(x => x.id === view.folder), n = await ask({ title: '폴더 이름 바꾸기', input: f.name, max: 20 }); if (n) { f.name = n; await saveBox(); paint(); } },
  fdDel: async () => { if (!await ask({ title: '이 폴더를 없앨까요?', text: '안에 든 자료는 지워지지 않고 폴더 밖으로 나와요.', ok: '없애기' })) return; for (const o of items.values()) if (o.folder === view.folder) { o.folder = ''; await saveItem(o); } box.folders = box.folders.filter(x => x.id !== view.folder); await saveBox(); go({ tab: 'vt' }); },
  delVt: v => delVault([v]),
  delCh: async v => {
    const o = items.get(v); if (!await ask({ title: '내 공부방에서 지울까요?', text: o.v ? '공부방에서만 사라지고, 자료함에 다운받은 것은 그대로 있어요.' : '내 쪽에서 바로 지워지고 다시 열 수 없어요.' + (o.mine ? ' 받은 분 쪽에는 그대로 있어요.' : ''), ok: '지우기' })) return;
    if (o.v) { o.h = 1; await saveItem(o); } else await gone([o]); leave(); toast('지웠어요');
  },
  ansOk: v => answer(items.get(v), true), ansKeep: v => answer(items.get(v), false),
  save: async () => { const o = items.get(view.id); try { const b = o.kind === 'text' ? new Blob([o.text], { type: 'text/plain;charset=utf-8' }) : await openData(o), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = (o.fn || '글.txt').replace(/[\/\\:*?"<>|]/g, '_'); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { toast(errT(e)); } },
  report: async v => {
    const o = items.get(v), why = await ask({ title: '이 자료를 신고할까요?', text: '이 자료 하나만 풀린 채로 관리자에게 가요. 다른 자료는 그대로 비밀이에요.', pick: ['불법 촬영물이나 음란물', '괴롭힘 · 협박', '저작권 침해', '광고 · 사기', '그 밖의 문제'].map(x => [x, x]), ok: '신고하기' }); if (!why) return;
    toast('신고를 보내는 중…');
    try {
      const b = o.kind === 'text' ? null : await openData(o), r = await H.call({ op: 'rep', id: o.id, why, kind: KIND[o.kind], name: o.fn, mime: o.mime, size: b ? b.size : 0, text: o.kind === 'text' ? o.text : '' });
      for (let i = 0; b && i * r.part < b.size; i++) await H.call({ op: 'repPart', rid: r.rid, i, d: b64(new Uint8Array(await b.slice(i * r.part, (i + 1) * r.part).arrayBuffer())) });
      const f = personOf(o.f); toast('신고했어요 · 관리자가 확인할게요');
      if (f && await ask({ title: f.name + '님을 차단할까요?', text: '차단하면 더는 자료를 보낼 수 없어요.', ok: '차단', no: '그대로 두기' })) act(() => H.call({ op: 'block', c: o.f }), '차단했어요');
    } catch (e) { toast('신고하지 못했어요 · ' + errT(e)); }
  },
  delAll: async v => { if (await ask({ title: '모두에게서 지울까요?', text: '이미 받은 분에게는 \'지우기 요청\'이 가고, 승인한 분 쪽에서만 지워져요. 아직 받지 않은 분에게는 가지 않아요.', ok: '요청 보내기' })) act(() => H.call({ op: 'delreq', id: v }), '지우기를 요청했어요'); },
  file: () => q('#file').click(), recNo: () => { stopRec(true); },
  rec: async () => { if (rec) { stopRec(false); return; } const w = view; await startRec(); if (rec && view !== w) stopRec(true); paintBar(); },
  sendTxt: async () => { const w = view, t = (w.text || '').trim(), set = x => { w.text = x; const e = view === w && q('#txt'); if (e) { e.value = x; e.style.height = '44px'; } }; if (!t || sending) return; set(''); if ((await sendAll([{ kind: 'text', text: t }], 0)).length && !w.text) set(t); },
  here: async () => { if (await ask({ title: '이 기기에서 다시 쓸까요?', text: '다른 기기에서는 새 자료를 받지 못하게 돼요.', ok: '이 기기에서 쓰기' })) act(() => H.call({ op: 'reg', pk: b64u(K.pk), reset: 1 })); },
  forgotV: () => forgotV(), forgot: () => restart(), reset: () => restart()
};
async function newFolder() { const n = await ask({ title: '새 폴더 이름', input: '', max: 20, ok: '만들기' }); if (!n) return ''; const id = 'f' + hex(rnd(6)); box.folders.push({ id, name: n }); await saveBox(); return id; }
async function mover(ids) {
  let to = await ask({ title: '어느 폴더로 옮길까요?', list: [...box.folders.map(f => [f.id, f.name]), ['-', '폴더 밖으로'], ['+', '+ 새 폴더 만들기']] }); if (!to) return;
  if (to === '+') { to = await newFolder(); if (!to) return; }
  for (const id of ids) { const o = items.get(id); if (o) { o.folder = to === '-' ? '' : to; await saveItem(o); } } view.sel = null; paint(); toast('옮겼어요');
}
/* 자료함에서 지우기: 공부방에도 없으면 완전히 지움 */
async function delVault(ids) {
  const L = ids.map(i => items.get(i)).filter(Boolean), end = L.filter(o => o.h);
  if (!await ask({ title: L.length > 1 ? `${L.length}개를 자료함에서 지울까요?` : '자료함에서 지울까요?', text: !end.length ? '공부방에는 그대로 남아 있어요.' : (end.length === L.length ? '' : '공부방에도 있는 자료는 공부방에 남아요. 나머지는 ') + '완전히 지워지고 다시 열 수 없어요.', ok: '지우기' })) return;
  for (const o of L) if (!o.h) { o.v = 0; o.folder = ''; await saveItem(o); } await gone(end); view.sel = null; leave(); toast('지웠어요');
}
/* 내 기기에서 완전히 없앰 (지우기 요청이 와 있었으면 승인으로 알림 · 보낸 것이면 서버 목록도 치움) */
async function gone(L) { for (const o of L) { try { if (!st.other) { if (o.dr) await H.call({ op: 'delans', id: o.id, a: 'ok' }); if (o.mine) await H.call({ op: 'hide', id: o.id }); } } catch (e) { } await dropItem(o.id); } }
/* 방 통째로: 서버에는 하나하나 알리지 않음 (지우기 요청은 다음에 맞출 때 저절로 승인됨) */
async function clearRoom(k) { delete box.open[k]; await saveBox(); for (const o of inRoom(k)) if (o.v) { o.h = 1; await saveItem(o); } else await dropItem(o.id); }
function leave() { if (view.pg === 'item') go(view.bk || { tab: 'vt' }); else if (view.pg === 'room') paintLog(); else paint(); }
async function answer(o, ok) {
  if (!o) return; try { if (!st.other) await H.call({ op: 'delans', id: o.id, a: ok ? 'ok' : 'keep' }); if (ok) { await dropItem(o.id); leave(); toast('지웠어요'); } else { o.dr = 0; await saveItem(o); if (view.pg === 'room') paintLog(); else paint(); toast('보관하기로 했어요'); } V.badge(true); } catch (e) { toast(errT(e)); }
}
async function restart() {
  if (!await ask({ title: '공부방과 자료함을 새로 시작할까요?', text: '이 기기의 대화와 자료가 모두 사라지고 되돌릴 수 없어요. 친구 연결은 남지만, 친구에게 \'열쇠가 바뀜\' 표시가 나와요.', ok: '모두 지우고 새로 시작' })) return;
  if (await ask({ title: '정말 지울까요?', text: '확인을 위해 \'새로 시작\' 이라고 적어 주세요.', input: '', ok: '지우기' }) !== '새로 시작') { toast('그대로 두었어요'); return; }
  const acc = await accId(); lock(); await wipe(acc); start();
}
function onClick(e) { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; e.preventDefault(); const r = ACT[b.dataset.act](b.dataset.v); if (r && r.catch) r.catch(x => toast(errT(x))); }
async function onChange(e) {
  const t = e.target;
  if (t.id === 'ttl0') { box.ttl = t.checked ? 1 : 0; await saveBox(); toast(box.ttl ? '새로 만드는 공부방은 하루 뒤 지우기로 시작해요' : '새 공부방은 지우지 않고 시작해요'); return; }
  if (t.id === 'ttl') { const k = view.k, on = t.checked ? 1 : 0; act(() => H.call(isG(k) ? { op: 'ttl', r: k, on } : { op: 'ttl', c: k, on }), on ? '하루 뒤 지우기를 켰어요' : '하루 뒤 지우기를 껐어요').then(() => { const e = q('#ttl'); if (e && view.k === k) e.checked = ttlOf(k); }); return; }
  if (t.id !== 'file') return; const w = view, L = [];
  for (const f of [...t.files]) { try { const x = await prep(f); if (x.blob.size > st.max) throw new Error(`한 파일은 ${st.max / 1048576}MB까지 보낼 수 있어요 (${x.name})`); L.push(x); } catch (x) { toast(errT(x)); } }
  t.value = ''; if (L.length && view === w) offer(L);
}
async function onSubmit(e) {
  const f = e.target.dataset.f; if (!f) return; e.preventDefault();
  const er = e.target.querySelector('.e'), b = e.target.querySelector('button:not([type=button])'), p1 = q('#p1'), p2 = q('#p2'), bt = b.textContent;
  if (f === 'add') { const c = q('#fc').value.trim(); if (!c) return; act(async () => { const r = await H.call({ op: 'add', c }); view.vf = ''; return r; }, '요청을 보냈어요'); return; }
  if (f === 'make' && !q('#agree').checked) { er.textContent = '아래 약속에 표시해 주세요'; return; }
  if (f === 'pw' || f === 'vmake') { if (!PIN.test(p1.value)) { er.textContent = '비밀번호는 숫자 6자리로 해 주세요'; return; } if (p1.value !== p2.value) { er.textContent = '두 비밀번호가 서로 달라요'; return; } }
  er.textContent = ''; b.disabled = true; b.textContent = '잠시만요…'; await wait(30);
  try {
    if (f === 'pw') { await rekey(q('#p0').value, p1.value); go(view.bk || { tab: 'ch' }); toast('비밀번호를 바꿨어요'); return; }
    if (f === 'vopen' || f === 'vmake') {
      await (f === 'vopen' ? unlock : newVault)(p1.value); if (!K || !b.isConnected) return; const { keep, ret } = view;
      if (keep && items.has(keep)) { go(ret); await ACT.keep(keep); } else { go({ tab: 'vt' }); refresh(); } return;
    }
    if (f === 'open') await upgrade(p1.value); else { const re = /새로/.test(bt); await make(re).catch(async x => { const a = await accId(); if (/^exists:/.test(x.message)) { lock(); await wipe(a); gate('make', 1); } throw x; }); }
    await enter();
  } catch (x) { if (b.isConnected) { b.disabled = false; b.textContent = bt; er.textContent = errT(x); if (f === 'open' || f === 'vopen') { p1.value = ''; p1.focus(); } } else toast(errT(x)); }
}
/* 오래 떠나 있으면 자료함만 잠금 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hidAt = Date.now(); return; }
  if (host && host.isConnected && K) { if (hidAt && Date.now() - hidAt > IDLE && !view.run) lockVault(); if (!view.pg || view.pg === 'room') refresh(); } else V.badge();
});

/* 때가 된 것 지우기 (20초마다) · 공부방을 보고 있을 때만 새 글을 물어봄: 20초마다 가볍게, 1분마다 읽음 표시까지. 10분 동안 손대지 않으면 쉼 */
setInterval(async () => {
  if (!host || !host.isConnected || !K || !st) return; const ep = epoch;
  try { if (await purge() && ep === epoch) { if (view.pg === 'room') paintLog(); else if (!view.pg || (view.pg === 'item' && !items.has(view.id))) paint(); } } catch (e) { }
  if (ep !== epoch || st.closed || st.other || document.hidden || sending || syncing || view.run || Date.now() - touchAt > 600000 || (view.pg ? view.pg !== 'room' : view.tab !== 'ch')) return;
  if (++pollN % 3 === 0) { refresh(); return; } try { const r = await H.call({ op: 'n' }); showN(r.n || 0); if (r.n && K) refresh(); } catch (e) { }
}, 20000);
const V = window.Vault = {
  ver: VER,
  init(h) { H = Object.assign({ base: '', badge() { }, onLocked() { } }, h); },
  /* tab: 'ch' 공부방부터 · 'vt' 자료함부터 · 'fr' 친구부터 */
  open(tab) { if (!H.ok()) { H.onLocked(); return; } if (host && host.isConnected) return; home = ['ch', 'vt', 'fr'].includes(tab) ? tab : ''; view = first1(); mount(); if (!host.isConnected) document.body.appendChild(host); dark(); q('header').setAttribute('tabindex', '-1'); start(); },
  /* 휴대폰의 '뒤로': 안쪽 화면이면 한 칸 뒤로, 아니면 닫기 */
  back() { if (!host || !host.isConnected) return; const d = root.querySelector('.dlg [data-no]'); if (d) d.click(); else if (K && (view.pg || view.folder)) ACT.back(); else V.close(); },
  /* force: 로그아웃처럼 보내는 중이라도 꼭 닫아야 할 때 */
  close(force) { if (!force && (view.run || sending)) { toast('보내는 중이에요 · 끝난 뒤 닫아 주세요'); return; } lock(); if (host) { body(''); host.remove(); q('footer').innerHTML = ''; root.querySelectorAll('.dlg').forEach(d => d.remove()); } V.badge(true); },
  /* 빨간 숫자: 4분에 한 번만 물어봄 (force 면 바로) */
  async badge(force) { if (!H || !H.ok()) { if (H) H.badge(0); return; } if (!force && Date.now() - lastN < 240000) return; lastN = Date.now(); try { const r = await H.call({ op: 'n' }); keepN(); await showN(r.n || 0); } catch (e) { } }
};
})();
