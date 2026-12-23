/* 말N말 비밀 자료함 1단계 – 화면과 암호 (lib/vault.js) · 서버는 Vault.gs · 암호 도구는 lib/vault-pq.js
   쓰는 법: Vault.init({ call, ok, email, onLocked, base, badge }) 한 번 → Vault.open() · Vault.badge()
     call(body) → 서버 fn 'vault' 를 POST 로 부르고 결과를 돌려줌 (index.html 의 gsPost('vault', body))
     ok() → 자료함을 쓸 수 있는 회원인지 · email() → 로그인한 이메일 · onLocked() → 못 쓰는 회원이 눌렀을 때
     base → 'lib/' 앞에 붙일 경로 · badge(n) → 빨간 숫자 바꾸기
   비밀번호·비밀 열쇠·풀린 내용은 이 파일 밖(서버·localStorage·로그)으로 나가지 않음. 하나뿐인 예외 = 받은 사람이 누른 '신고' */
(() => {
'use strict';
const VER = '1.0.0', ITER = 600000, DBN = 'mnm-vault', TAG = 'malnmal-vault-v1', IDLE = 120000, TEXT_MAX = 5000, PW_MIN = 8;
const te = new TextEncoder(), td = new TextDecoder(), SC = crypto.subtle;
let H = null, root = null, host = null, K = null, box = null, st = null, items = new Map(), view = { tab: 'in', folder: '' }, busy = '', hidAt = 0, lastN = 0, urls = [], rec = null, syncing = null, chg = {}, bad = {}, epoch = 0;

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
function wipe(acc) { return tx(['a', 'i', 'b'], 'readwrite', t => { t.objectStore('a').delete(acc); for (const s of ['i', 'b']) { const q = t.objectStore(s).index('a').openKeyCursor(acc); q.onsuccess = () => { const c = q.result; if (c) { t.objectStore(s).delete(c.primaryKey); c.continue(); } }; } }); }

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
async function make(pw, reset) {
  await loadPq();
  const { kem, x25519 } = window.VaultPQ, acc = await accId(), salt = rnd(16), mkRaw = rnd(32), xs = rnd(32), kp = kem.keygen(), pk = cat(x25519.getPublicKey(xs), kp.publicKey);
  const mk = await aes(mkRaw), a = { k: acc, v: 1, salt, it: ITER, mk: await seal(await kek(pw, salt, ITER), mkRaw, 'mk|' + acc), sec: await seal(mk, cat(xs, kp.secretKey), 'sec|' + acc), pk: b64u(pk), fails: 0, until: 0 };
  a.box = await seal(mk, te.encode(JSON.stringify({ pins: {}, folders: [], sent: {} })), 'box|' + acc); mkRaw.fill(0);
  await wipe(acc); await putA(a);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  K = { acc, mk, xs, ks: kp.secretKey, pk }; box = { pins: {}, folders: [], sent: {} }; items = new Map();
  st = await H.call({ op: 'reg', pk: a.pk, reset: reset ? 1 : 0 });
}
async function unlock(pw) {
  const acc = await accId(), a = await getA(acc); if (!a) throw new Error('이 기기에는 자료함이 없어요');
  const left = a.until - Date.now(); if (left > 0) throw new Error(`여러 번 틀려서 잠시 잠겼어요 · ${left > 60000 ? Math.ceil(left / 60000) + '분' : Math.ceil(left / 1000) + '초'} 뒤에 다시 해 주세요`);
  /* 맞는지 보기 전에 먼저 한 번 센 것으로 적음 (확인 중에 앱을 꺼서 세기를 피하지 못하게) */
  a.fails++; a.until = a.fails >= 5 ? Date.now() + Math.min(3600000, 30000 * 2 ** (a.fails - 5)) : 0; await putA(a);
  let raw; try { raw = await unseal(await kek(pw, a.salt, a.it), a.mk, 'mk|' + acc); } catch (e) { throw new Error(a.fails >= 5 ? '비밀번호가 달라요 · 여러 번 틀려서 잠시 잠겨요' : `비밀번호가 달라요 (${a.fails}번째 · 5번 틀리면 잠시 잠겨요)`); }
  a.fails = 0; a.until = 0; await putA(a); await loadPq();
  const mk = await aes(raw); raw.fill(0);
  const s = await unseal(mk, a.sec, 'sec|' + acc);
  K = { acc, mk, xs: s.slice(0, 32), ks: s.slice(32), pk: unb64(a.pk) }; s.fill(0);
  box = JSON.parse(td.decode(await unseal(mk, a.box, 'box|' + acc))); items = new Map();
  const rs = await tx(['i'], 'readonly', t => t.objectStore('i').index('a').getAll(acc));
  for (const r of rs) try { const o = JSON.parse(td.decode(await unseal(mk, r.e, 'it|' + r.k))); items.set(o.id, o); } catch (e) { }
}
async function rekey(oldPw, pw) {
  const a = await getA(K.acc); let raw; try { raw = await unseal(await kek(oldPw, a.salt, a.it), a.mk, 'mk|' + K.acc); } catch (e) { throw new Error('지금 비밀번호가 달라요'); }
  a.salt = rnd(16); a.it = ITER; a.mk = await seal(await kek(pw, a.salt, ITER), raw, 'mk|' + K.acc); raw.fill(0); await putA(a);
}
function lock() {
  epoch++; stopRec(true); freeUrls(); if (K) { K.xs.fill(0); K.ks.fill(0); }
  K = null; box = null; st = null; items = new Map(); chg = {}; bad = {}; busy = ''; view = { tab: 'in', folder: '' };
}
let boxQ = Promise.resolve();
function saveBox() { const k = K, b = te.encode(JSON.stringify(box)); return (boxQ = boxQ.catch(() => { }).then(async () => { const a = await getA(k.acc); if (!a) return; a.box = await seal(k.mk, b, 'box|' + k.acc); await putA(a); })); }
async function saveItem(o, parts) {
  const k = K.acc + ':' + o.id, e = await seal(K.mk, te.encode(JSON.stringify(o)), 'it|' + k), acc = K.acc;
  await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').put({ k, a: acc, e }); (parts || []).forEach((d, i) => t.objectStore('b').put({ k: k + ':' + i, a: acc, d })); });
  items.set(o.id, o);
}
/* 지우기 = 파일 열쇠가 든 기록과 암호문을 함께 없앰 */
async function dropItem(id) { const o = items.get(id); if (!o) return; const k = K.acc + ':' + id; await tx(['i', 'b'], 'readwrite', t => { t.objectStore('i').delete(k); for (let i = 0; i < o.n; i++) t.objectStore('b').delete(k + ':' + i); }); items.delete(id); }

/* ---------- 서버와 맞추기 ---------- */
/* s0: 방금 받은 상태가 있으면 다시 묻지 않음 */
async function sync(s0) { if (syncing) { if (!s0) return syncing; await syncing.catch(() => { }); } return (syncing = sync0(s0).finally(() => { syncing = null; })); }
async function sync0(s0) {
  const ep = epoch, live = () => ep === epoch && !!K;
  let s = s0 || await H.call({ op: 'state' }); if (!live()) return;
  if (!s.closed && !s.reg) s = await H.call({ op: 'reg', pk: b64u(K.pk) });
  if (!live()) return; st = s; if (s.closed) return;
  if (s.pk !== b64u(K.pk)) { st.other = 1; return; }
  chg = {}; let dirty = false;
  for (const f of s.friends) {
    if (f.st !== 'on') continue; const p = box.pins[f.c];
    if (!p) { box.pins[f.c] = { pk: f.pk, old: [], ver: '' }; dirty = true; } else if (p.pk !== f.pk) chg[f.c] = 1;
  }
  if (dirty) await saveBox();
  for (const m of s.inbox) {
    if (!live()) return;
    try { if (!items.has(m.id)) { say2('받는 중…'); await receive(m, live); } if (!live()) return; await H.call({ op: 'got', id: m.id }); delete bad[m.id]; }
    catch (e) { bad[m.id] = { f: m.f, name: m.name, why: e.vault || '' }; }
  }
  for (const d of s.delreq) {
    if (!live()) return; const o = items.get(d.id);
    if (!o) { try { await H.call({ op: 'delans', id: d.id, a: 'ok' }); } catch (e) { } }
    else if (!o.dr) { o.dr = d.at; await saveItem(o); }
  }
  for (const o of items.values()) if (o.rd && !o.rs) { if (!live()) return; try { await H.call({ op: 'read', id: o.id }); o.rs = 1; await saveItem(o); } catch (e) { } }
  say2('');
}
async function receive(m, live) {
  const p = box.pins[m.f]; if (!p) throw Object.assign(new Error('x'), { vault: '연결된 친구가 아니에요' });
  let fk = null; for (const pk of [p.pk, ...p.old]) { try { fk = await unwrapFrom(m.w, unb64(pk), m.f, st.code, m.id); break; } catch (e) { } }
  if (!fk) throw Object.assign(new Error('x'), { vault: chg[m.f] ? '보낸 분의 열쇠가 바뀌었어요 · 친구 화면에서 확인하면 받을 수 있어요' : '보낸 분을 확인할 수 없어 열지 않았어요' });
  const key = await aes(fk), x = JSON.parse(td.decode(await unseal(key, unb64(m.m), 'meta|' + m.id)));
  if (x.id !== m.id || x.n !== m.n || !/^(text|image|audio|pdf)$/.test(x.kind)) throw Object.assign(new Error('x'), { vault: '자료가 손상되어 열지 않았어요' });
  const parts = [];
  for (let i = 0; i < m.n; i++) { const d = unb64((await H.call({ op: 'get', id: m.id, i })).d); await unseal(key, d, `part|${m.id}|${i}|${m.n}`); if (!live()) return; parts.push(d); }
  await saveItem({ id: m.id, f: m.f, name: m.name, at: m.at, kind: x.kind, fn: String(x.name || '').slice(0, 120), mime: String(x.mime || ''), text: String(x.text || ''), size: +x.size || 0, n: m.n, dl: x.dl ? 1 : 0, fk: b64(fk), folder: '', rd: 0, rs: 0, dr: 0 }, parts);
}
async function openData(o) {
  const key = await aes(unb64(o.fk)), k = K.acc + ':' + o.id, out = [];
  for (let i = 0; i < o.n; i++) { const r = await tx(['b'], 'readonly', t => t.objectStore('b').get(k + ':' + i)); if (!r) throw new Error('휴대폰에서 자료를 찾을 수 없어요'); out.push(await unseal(key, r.d, `part|${o.id}|${i}|${o.n}`)); }
  return new Blob(out, { type: o.mime });
}

/* ---------- 보내기 ---------- */
async function sendOne(x, codes, dl, prog) {
  const id = 'm' + hex(rnd(16)), fk = rnd(32), key = await aes(fk), P = st.part, size = x.blob ? x.blob.size : 0, n = Math.ceil(size / P);
  if (size > st.max) throw new Error(`한 파일은 ${st.max / 1048576}MB까지 보낼 수 있어요 (${x.name})`);
  const meta = { v: 1, id, kind: x.kind, name: x.name || '', mime: x.mime || '', text: x.text || '', size, n, dl: dl ? 1 : 0 };
  const m = b64u(await seal(key, te.encode(JSON.stringify(meta)), 'meta|' + id)), keys = [];
  for (const c of codes) { const f = st.friends.find(q => q.c === c); if (!f || chg[c]) throw new Error('받는 분을 다시 확인해 주세요'); keys.push({ c, kv: f.kv, w: await wrapFor(fk, unb64(box.pins[c].pk), st.code, c, id) }); }
  await H.call({ op: 'new', id, n, size, m, dl: dl ? 1 : 0, keys });
  for (let i = 0; i < n; i++) {
    const d = b64u(await seal(key, new Uint8Array(await x.blob.slice(i * P, (i + 1) * P).arrayBuffer()), `part|${id}|${i}|${n}`));
    for (let t = 0; ; t++) { try { await H.call({ op: 'part', id, i, d }); break; } catch (e) { if (t >= 2) throw e; await wait(1500 * (t + 1)); } }
    prog((i + 1) / n);
  }
  if (n) await H.call({ op: 'done', id });
  fk.fill(0); box.sent[id] = { kind: x.kind, name: x.name || '', text: (x.text || '').slice(0, 200), size, dl: dl ? 1 : 0 }; await saveBox();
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
  rec = { r, s, at: Date.now(), drop: false }; const me = rec;
  r.ondataavailable = e => { if (e.data.size) d.push(e.data); };
  r.onstop = () => { s.getTracks().forEach(t => t.stop()); if (rec === me) rec = null; if (!me.drop && K && view.files) { const m = (r.mimeType || 'audio/mp4').split(';')[0], b = new Blob(d, { type: m }); if (b.size) view.files.push({ kind: 'audio', name: `녹음_${new Date().toTimeString().slice(0, 5).replace(':', '')}.${/mp4/.test(m) ? 'm4a' : 'weba'}`, mime: m, blob: b }); } paint(); };
  r.start(1000); me.timer = setTimeout(() => stopRec(false), 600000);
}
function stopRec(drop) { if (!rec) return; rec.drop = drop; clearTimeout(rec.timer); try { rec.r.stop(); } catch (e) { rec.s.getTracks().forEach(t => t.stop()); rec = null; } }

/* ---------- 화면 ---------- */
const CSS = `:host{all:initial}
*{box-sizing:border-box;margin:0}
[hidden]{display:none!important}
.p{--bg:#fbf1ea;--card:#fff;--ink:#3d2c25;--mute:#806a5e;--line:#efd9cb;--ac:#b94e36;--acT:#fff;--soft:#fbe3d8;--ok:#2f7a5b;--warn:#8a5a00;--warnB:#fff3d6;
 position:fixed;inset:0;z-index:500;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
.p.dk{--bg:#1b1613;--card:#2a221e;--ink:#f3e9e2;--mute:#b9a89d;--line:#47392f;--ac:#ee9a82;--acT:#2a1610;--soft:#3b2a23;--ok:#7fcfa9;--warn:#f0c674;--warnB:#3a2f18;color-scheme:dark}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:10px 14px;min-height:44px}
button.a{background:var(--ac);color:var(--acT);border-color:var(--ac);font-weight:700}
button.t{border:0;background:none;color:var(--ac);padding:8px;font-weight:600}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid var(--ac);outline-offset:2px}
header{display:flex;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) 12px 8px;border-bottom:1px solid var(--line)}
header h1{flex:1;font-size:18px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
nav{display:flex;gap:4px;padding:8px 12px 0}
nav button{flex:1;border-radius:12px 12px 0 0;border:0;border-bottom:3px solid transparent;background:none;padding:8px 4px}
nav button[aria-selected=true]{border-bottom-color:var(--ac);font-weight:700}
main{flex:1;overflow:auto;padding:12px 12px calc(24px + env(safe-area-inset-bottom,0px));-webkit-overflow-scrolling:touch}
.w{max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
.c{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:8px}
.r{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.r>.g{flex:1;min-width:0}
.it{display:flex;gap:10px;align-items:center;text-align:left;width:100%;border-radius:16px;padding:12px}
.it .g{flex:1;min-width:0}.it b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k{flex:none;min-width:44px;padding:4px 8px;border-radius:8px;background:var(--soft);font-size:13px;font-weight:700;text-align:center}
small,.m{color:var(--mute);font-size:14px}
.e{color:var(--ac);font-weight:600;min-height:1.5em}
.n{background:var(--warnB);color:var(--warn);border-radius:12px;padding:10px 12px;font-size:15px}
.b{display:inline-block;background:#c62f2f;color:#fff;border-radius:10px;padding:0 7px;font-size:13px;font-weight:700}
input[type=text],input[type=password],textarea,select{width:100%;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:11px 12px;font-size:16px}
textarea{min-height:110px;resize:vertical}
label.x{display:flex;gap:10px;align-items:center;min-height:44px}label.x input{width:22px;height:22px;flex:none;accent-color:var(--ac)}
.code{font:700 26px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;text-align:center}
.sn{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;font:600 18px ui-monospace,Menlo,Consolas,monospace;text-align:center}
.qr{align-self:center;background:#fff;padding:10px;border-radius:12px}.qr svg{display:block;width:190px;height:190px}
.v{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.v canvas{display:block;max-width:100%;height:auto;margin:0 auto 10px;border-radius:8px;background:#fff}.v.z{overflow:auto}.v.z canvas{max-width:none}
.v audio{width:100%}
.tx{white-space:pre-wrap;font-size:17px}
.fd{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px}.fd button{flex:none;padding:6px 14px}.fd button[aria-pressed=true]{background:var(--soft);border-color:var(--ac);font-weight:700}
.dlg{position:absolute;inset:0;background:rgba(30,18,12,.5);display:flex;align-items:center;justify-content:center;padding:18px;z-index:2}
.dlg .c{width:100%;max-width:420px;max-height:90%;overflow:auto;gap:12px}
.bar{height:8px;border-radius:4px;background:var(--soft);overflow:hidden}.bar i{display:block;height:100%;background:var(--ac)}
.ts{position:absolute;left:16px;right:16px;bottom:calc(20px + env(safe-area-inset-bottom,0px));margin:auto;max-width:420px;background:#3d2c25;color:#fff;border-radius:12px;padding:12px 14px;text-align:center;z-index:3}
@media print{.p{display:none}}`;
const q = s => root.querySelector(s);
let tsT = 0;
function toast(m) { if (!root) return; const e = q('.ts'); e.textContent = m; e.hidden = false; clearTimeout(tsT); tsT = setTimeout(() => { e.hidden = true; }, 3500); }
function say2(m) { busy = m; const e = root && q('#busy'); if (e) e.textContent = m; }
const errT = e => String((e && e.message) || e).replace(/^(exists|key|auth):/, '');
function freeUrls() { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; }
function ask(o) {
  return new Promise(ok => {
    const d = document.createElement('div'); d.className = 'dlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', o.title);
    d.innerHTML = `<form class="c"><h2 style="font-size:18px">${esc(o.title)}</h2>${o.text ? `<p style="white-space:pre-line">${esc(o.text)}</p>` : ''}${o.input != null ? `<input type="text" aria-label="${esc(o.title)}" maxlength="${o.max || 40}" value="${esc(o.input)}">` : ''}${(o.pick || []).map(x => `<label class="x"><input type="radio" name="p" value="${esc(x[0])}" required><span>${esc(x[1])}</span></label>`).join('')}<div class="r"><button type="button" class="g" data-no${o.no === false ? ' hidden' : ''}>${esc(o.no || '취소')}</button><button class="a g">${esc(o.ok || '확인')}</button></div></form>`;
    const prev = root.activeElement, end = v => { d.remove(); if (prev && prev.isConnected) prev.focus(); ok(v); };
    d.querySelector('[data-no]').onclick = () => end(null); d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); end(null); } };
    d.querySelector('form').onsubmit = e => { e.preventDefault(); const p = d.querySelector('input[name=p]:checked'), i = d.querySelector('input[type=text]'); end(p ? p.value : i ? i.value.trim() : true); };
    q('.p').appendChild(d); (d.querySelector('input') || d.querySelector('button.a')).focus();
  });
}
const KIND = { text: '글', image: '사진', audio: '음성', pdf: 'PDF' };
const titleOf = o => o.kind === 'text' ? (o.text || '').replace(/\s+/g, ' ').slice(0, 60) : o.fn || o.name || KIND[o.kind];
const nameOf = c => { const f = st && st.friends.find(x => x.c === c); return (f && f.name) || code2(c); };
function mount() {
  if (host) return;
  host = document.createElement('div'); host.id = 'vaultHost'; root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><div class="p" role="dialog" aria-modal="true" aria-label="비밀 자료함"><header></header><nav role="tablist" hidden></nav><main><div class="w"></div></main><div class="ts" role="status" hidden></div></div>`;
  document.body.appendChild(host); dark(); dkO.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); root.addEventListener('change', onChange);
  root.addEventListener('contextmenu', e => { if (e.target.closest('.v')) e.preventDefault(); });
  /* 앱의 단축키(재생·넘기기)가 자료함 안에서 눌리지 않게 */
  ['keydown', 'keyup', 'keypress'].forEach(t => host.addEventListener(t, e => e.stopPropagation()));
  root.addEventListener('input', e => { if (e.target.id === 'txt') view.text = e.target.value; });
}
const dark = () => { if (root) q('.p').classList.toggle('dk', document.documentElement.classList.contains('dark')); };
const dkO = new MutationObserver(dark);
function head(t, back) { q('header').innerHTML = `${back ? '<button class="t" data-act="back" aria-label="뒤로">‹ 뒤로</button>' : ''}<h1>${esc(t)}</h1><span id="busy" class="m" role="status">${esc(busy)}</span>${!back && K ? '<button class="t" data-act="set">관리</button>' : ''}<button data-act="close">닫기</button>`; }
function body(h) { q('.w').innerHTML = h; }
function tabs(on) {
  const n = q('nav'); n.hidden = !on; if (!on) return;
  const inN = [...items.values()].filter(o => !o.rd || o.dr).length, fr = st ? st.friends.filter(f => f.st === 'in').length : 0, cg = Object.keys(chg).length;
  n.innerHTML = [['in', '받은 자료', inN], ['out', '보낸 자료', 0], ['fr', '친구', fr + cg]].map(([k, t, c]) => `<button role="tab" data-act="tab" data-v="${k}" aria-selected="${view.tab === k}">${t}${c ? ` <span class="b">${c}</span>` : ''}</button>`).join('');
}
function go(v) { stopRec(true); freeUrls(); view = v; paint(); q('main').scrollTop = 0; }
function paint() {
  if (!root || !host.isConnected) return;
  if (!K) return;
  const main = !view.pg; tabs(main && !st.closed && !st.other);
  if (st.closed) { head('비밀 자료함'); body('<div class="c"><b>관리자가 이 자료함을 닫았어요</b><p>궁금한 점은 관리자에게 문의해 주세요.</p></div>'); return; }
  if (st.other && main) { head('비밀 자료함'); body(`<div class="c"><b>다른 기기에서 자료함을 새로 시작했어요</b><p>자료함은 한 기기에서만 새 자료를 받을 수 있어요. 이 기기에서 이미 받은 자료는 그대로 있습니다.</p><button class="a" data-act="here">이 기기에서 다시 쓰기</button><small>다시 쓰면 다른 기기에서는 새 자료를 받지 못하고, 친구에게는 '열쇠가 바뀜' 표시가 나옵니다.</small></div>${listIn()}`); return; }
  if (!view.pg) { head('비밀 자료함'); body(view.tab === 'in' ? listIn() : view.tab === 'out' ? listOut() : listFr()); return; }
  PG[view.pg]();
}
function listIn() {
  const all = [...items.values()].sort((a, b) => b.at - a.at), L = all.filter(o => !view.folder || o.folder === view.folder), b = Object.values(bad);
  return `${st.other ? '' : '<button class="a" data-act="send">자료 보내기</button>'}${b.length ? `<div class="n">아직 열지 못한 자료 ${b.length}개<br>${b.map(x => esc((x.name || '친구') + ': ' + (x.why || '받지 못했어요 · 잠시 뒤 다시 받아요'))).join('<br>')}</div>` : ''}
  <div class="fd" role="group" aria-label="폴더"><button data-act="fd" data-v="" aria-pressed="${!view.folder}">전체</button>${box.folders.map(f => `<button data-act="fd" data-v="${f.id}" aria-pressed="${view.folder === f.id}">${esc(f.name)}</button>`).join('')}<button data-act="fdNew">+ 폴더</button></div>
  ${view.folder ? '<div class="r"><button class="t" data-act="fdRen">폴더 이름 바꾸기</button><button class="t" data-act="fdDel">폴더 없애기</button></div>' : ''}
  ${L.map(o => `<button class="it" data-act="item" data-v="${o.id}"><span class="k">${KIND[o.kind]}</span><span class="g"><b>${esc(titleOf(o))}</b><small>${esc(o.name)} · ${when(o.at)}${o.size ? ' · ' + mb(o.size) : ''}${o.dr ? ' · <span class="e">지우기 요청이 왔어요</span>' : ''}</small></span>${o.rd ? '' : '<span class="b">새 자료</span>'}</button>`).join('') || `<div class="c"><p>${view.folder ? '이 폴더는 비어 있어요.' : '아직 받은 자료가 없어요.'}</p>${view.folder || st.friends.length ? '' : '<p class="m">먼저 \'친구\'에서 내 코드를 알려 주고 연결해 주세요.</p>'}</div>`}`;
}
function stat(t) {
  if (t.st === 'gone') return '거둬들임'; if (t.st === 'exp') return '안 받아서 지워짐'; if (t.st === 'lost') return '받지 못함 (새로 시작함)';
  if (t.dr) return t.da === 'ok' ? '지웠어요' : t.da === 'keep' ? '보관하기로 했어요' : '지우기 요청함';
  return t.rd ? '읽음 ' + when(t.rd) : t.got ? '받음 ' + when(t.got) : '보냄';
}
function listOut() {
  return `<button class="a" data-act="send">자료 보내기</button>${st.sent.slice().sort((a, b) => b.at - a.at).map(s => { const x = box.sent[s.id] || { kind: '', name: '다른 기기에서 보낸 자료' }, can = s.to.some(t => t.st === 'on' && !t.dr);
    return `<div class="c"><div class="r"><span class="k">${KIND[x.kind] || '자료'}</span><div class="g"><b>${esc(x.kind === 'text' ? x.text.slice(0, 60) : x.name)}</b><br><small>${when(s.at)}${x.size ? ' · ' + mb(x.size) : ''}${x.dl ? ' · 내려받기 허용' : ''}</small></div></div>${s.to.map(t => `<div class="r"><span class="g">${esc(t.name)}</span><small>${esc(stat(t))}</small></div>`).join('')}<div class="r">${can ? `<button data-act="delAll" data-v="${s.id}">모두에게서 지우기</button>` : ''}<button class="t" data-act="hide" data-v="${s.id}">내 목록에서 지우기</button></div></div>`; }).join('') || '<div class="c"><p>아직 보낸 자료가 없어요.</p></div>'}`;
}
function listFr() {
  const g = k => st.friends.filter(f => f.st === k);
  return `<div class="c"><b>내 자료함 코드</b><div class="code">${code2(st.code)}</div><div class="r"><button class="g" data-act="copy">코드 복사</button><button class="g" data-act="qr">QR 보기</button></div><small>친구가 이 코드를 넣어 요청하고, 내가 허락하면 연결돼요.</small></div>
  <form class="c" data-f="add"><b>친구 코드 넣기</b><input type="text" id="fc" aria-label="친구 코드" placeholder="ABCDE-12345" maxlength="14" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(view.vf || '')}"><button class="a">허락하고 요청 보내기</button></form>
  ${g('in').map(f => `<div class="c"><b>${esc(f.name)}님의 친구 요청</b><small>${code2(f.c)} · ${when(f.at)}</small><div class="r"><button class="a g" data-act="ok" data-v="${f.c}">허락</button><button class="g" data-act="no" data-v="${f.c}">거절</button><button class="t" data-act="block" data-v="${f.c}">차단</button></div></div>`).join('')}
  ${g('on').map(f => `<button class="it" data-act="friend" data-v="${f.c}"><span class="g"><b>${esc(f.name)}</b><small>${chg[f.c] ? '<span class="e">열쇠가 바뀌었어요 · 눌러서 확인</span>' : f.ok ? (box.pins[f.c] || {}).ver === f.pk ? '안전 번호 확인함' : '연결됨' : '지금은 자료함을 쓸 수 없는 상태예요'}</small></span></button>`).join('')}
  ${g('out').map(f => `<div class="c"><div class="r"><span class="g">${code2(f.c)}<br><small>상대의 허락을 기다리는 중</small></span><button data-act="no" data-v="${f.c}">요청 취소</button></div></div>`).join('')}
  ${st.friends.length ? '' : '<p class="m">아직 연결된 친구가 없어요.</p>'}`;
}
const PG = {
  send() {
    head('자료 보내기', 1); const F = st.friends.filter(f => f.st === 'on');
    if (!F.length) { body('<div class="c"><p>연결된 친구가 없어요. 먼저 친구를 연결해 주세요.</p><button class="a" data-act="tab" data-v="fr">친구 연결하기</button></div>'); return; }
    body(`<div class="c"><b>받는 사람</b>${F.map(f => `<label class="x"><input type="checkbox" data-to="${f.c}"${view.to.includes(f.c) ? ' checked' : ''}${chg[f.c] || !f.ok ? ' disabled' : ''}><span>${esc(f.name)}${chg[f.c] ? ' <small>(열쇠가 바뀜 · 친구 화면에서 확인)</small>' : f.ok ? '' : ' <small>(지금은 받을 수 없음)</small>'}</span></label>`).join('')}</div>
    <div class="c"><b>글</b><textarea id="txt" maxlength="${TEXT_MAX}" aria-label="보낼 글" placeholder="보낼 글을 적어 주세요 (없어도 돼요)">${esc(view.text)}</textarea></div>
    <div class="c"><b>사진 · 음성 · PDF</b>${view.files.map((x, i) => `<div class="r"><span class="k">${KIND[x.kind]}</span><span class="g">${esc(x.name)} <small>${mb(x.blob.size)}</small></span><button class="t" data-act="rm" data-v="${i}" aria-label="${esc(x.name)} 빼기">빼기</button></div>`).join('')}<div class="r"><button class="g" data-act="file">파일 고르기</button><button class="g" data-act="rec">${rec ? '녹음 마치기' : '목소리 녹음'}</button></div>${rec ? '<small class="e" role="status">녹음하고 있어요 (10분까지)</small>' : ''}<input type="file" id="file" multiple hidden accept="image/*,audio/*,application/pdf,.pdf,.m4a,.mp3,.wav"><small>한 파일 ${st.max / 1048576}MB까지 · 사진 속 위치 정보는 빼고 보내요 (움직이는 사진 제외)</small></div>
    <div class="c"><label class="x"><input type="checkbox" id="dl"${view.dl ? ' checked' : ''}><span>내려받기 허용</span></label><small>끄면 앱 안에서만 볼 수 있어요. 켜면 받은 분의 휴대폰에 파일이 남아, 나중에 지워도 흔적이 남을 수 있어요. 화면 캡처는 어느 쪽이든 막을 수 없어요.</small></div>
    <button class="a" data-act="doSend"${rec || view.run ? ' disabled' : ''}>암호화해서 보내기</button><div id="prog" role="status"></div>`);
  },
  item() {
    const o = items.get(view.id); if (!o) { go({ tab: 'in', folder: view.folder }); return; } head(KIND[o.kind], 1);
    body(`${o.dr ? `<div class="n"><b>${esc(o.name)}님이 이 자료를 지워 달라고 했어요</b><div class="r" style="margin-top:8px"><button class="a g" data-act="ansOk">지우기</button><button class="g" data-act="ansKeep">보관하기</button></div></div>` : ''}<div class="c"><b>${esc(o.kind === 'text' ? o.name + '님의 글' : o.fn)}</b><small>${esc(o.name)} · ${when(o.at)}${o.size ? ' · ' + mb(o.size) : ''}</small><div class="v" id="v">${o.kind === 'text' ? `<div class="tx">${esc(o.text)}</div>` : '<p class="m">여는 중…</p>'}</div></div>
    ${o.dl ? `<div class="c"><button data-act="save">내려받기</button><small>내려받으면 지워도 휴대폰에 흔적이 남을 수 있어요.</small></div>` : ''}
    <div class="c"><label for="mv">폴더</label><select id="mv"><option value="">폴더 없음</option>${box.folders.map(f => `<option value="${f.id}"${o.folder === f.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>
    <div class="r"><button class="g" data-act="del">내 쪽에서 지우기</button><button class="g" data-act="report"${st.other ? ' disabled' : ''}>신고</button></div>`);
    if (o.kind !== 'text') show(o);
    if (!o.rd) { o.rd = Date.now(); saveItem(o).then(() => st && !st.other ? H.call({ op: 'read', id: o.id }) : Promise.reject()).then(() => { o.rs = 1; return K && items.has(o.id) && saveItem(o); }).catch(() => { }); }
  },
  friend() {
    const f = st.friends.find(x => x.c === view.c && x.st === 'on'); if (!f) { go({ tab: 'fr', folder: '' }); return; } head(f.name, 1); const p = box.pins[f.c] || {};
    body(`${chg[f.c] ? `<div class="n"><b>${esc(f.name)}님의 열쇠가 바뀌었어요</b><p>휴대폰을 바꾸거나 자료함을 새로 시작하면 바뀝니다. 본인에게 직접 물어보고, 아래 안전 번호가 서로 같은지 확인한 뒤 눌러 주세요.</p><button class="a" data-act="keyOk" data-v="${f.c}">확인했어요 · 새 열쇠 쓰기</button></div>` : ''}
    <div class="c"><b>안전 번호</b><div class="sn" id="sn"></div><small>만나거나 전화로 두 사람 화면의 숫자가 같은지 맞춰 보세요. 같으면 중간에서 누가 끼어들지 않은 것입니다.</small>${chg[f.c] ? '' : p.ver === f.pk ? '<b style="color:var(--ok)">확인한 번호예요</b>' : `<button data-act="verOk" data-v="${f.c}">숫자가 같아요</button>`}</div>
    <div class="r"><button class="g" data-act="cut" data-v="${f.c}">연결 끊기</button><button class="g" data-act="block" data-v="${f.c}">차단</button></div>`);
    safety(f.c, f.pk).then(a => { const e = q('#sn'); if (e) e.innerHTML = a.map(x => `<span>${x}</span>`).join(''); });
  },
  set() {
    head('자료함 관리', 1);
    body(`<form class="c" data-f="pw"><b>자료함 비밀번호 바꾸기</b><input type="password" id="p0" aria-label="지금 비밀번호" placeholder="지금 비밀번호" autocomplete="off"><input type="password" id="p1" aria-label="새 비밀번호" placeholder="새 비밀번호 (${PW_MIN}자 이상)" autocomplete="new-password"><input type="password" id="p2" aria-label="새 비밀번호 한 번 더" placeholder="새 비밀번호 한 번 더" autocomplete="new-password"><div class="e" role="alert"></div><button>바꾸기</button></form>
    <div class="c"><b>차단한 사람</b>${(st.blocked || []).map(b => `<div class="r"><span class="g">${esc(b.name)}</span><button data-act="unblock" data-v="${b.c}">차단 풀기</button></div>`).join('') || '<small>없어요</small>'}</div>
    <div class="c"><b>알아 두세요</b><small>· 자료는 휴대폰에서 암호화해 보내서, 말N말 서버와 관리자도 내용을 볼 수 없어요. 누가 누구에게 언제 얼마 크기를 보냈는지만 남아요.<br>· 신고한 자료는 그 하나만 풀린 채로 관리자에게 가요.<br>· 안 받아 간 자료는 ${st.keep || 7}일 뒤 서버에서 지워져요.<br>· 열쇠는 이 기기에만 있어요. 앱 데이터를 지우거나 휴대폰을 바꾸면 받은 자료를 다시 볼 수 없어요.<br>· 화면 캡처나 다른 카메라로 찍는 것은 막을 수 없어요.</small></div>
    <div class="c"><b>자료함 새로 시작</b><small>이 기기의 받은 자료와 열쇠를 모두 지우고 새로 만들어요. 되돌릴 수 없어요.</small><button data-act="reset">새로 시작하기</button></div>`);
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
function gate(mode, info) {
  q('nav').hidden = true; head('비밀 자료함'); view.gate = mode;
  const mk = `<input type="password" id="p1" aria-label="자료함 비밀번호" placeholder="비밀번호 (${PW_MIN}자 이상)" autocomplete="new-password"><input type="password" id="p2" aria-label="비밀번호 한 번 더" placeholder="한 번 더" autocomplete="new-password">`;
  body(mode === 'open' ? `<form class="c" data-f="open"><b>자료함 비밀번호</b><input type="password" id="p1" aria-label="자료함 비밀번호" autocomplete="off"><div class="e" role="alert"></div><button class="a">열기</button></form><button class="t" data-act="forgot">비밀번호를 잊었어요</button>`
    : `<form class="c" data-f="make"><b>${info ? '이 기기에서 자료함 새로 시작' : '비밀 자료함 만들기'}</b>${info ? '<div class="n">이미 만든 자료함이 있어요 (다른 기기이거나, 이 기기의 데이터가 지워졌어요). 여기서 새로 시작하면 전에 받은 자료는 이 기기로 옮겨지지 않고, 아직 받지 않은 자료는 사라지며, 친구에게 \'열쇠가 바뀜\' 표시가 나옵니다.</div>' : '<p>친구끼리 글 · 사진 · 음성 · PDF를 암호화해 주고받는 곳이에요. 말N말 서버와 관리자도 내용을 볼 수 없어요.</p>'}${mk}<div class="n">비밀번호를 잊으면 관리자도 찾아 줄 수 없고, 받은 자료를 다시 볼 수 없어요.</div><label class="x"><input type="checkbox" id="agree"><span>공부 자료만 주고받고, 불법 자료나 남의 저작물은 보내지 않을게요</span></label><div class="e" role="alert"></div><button class="a">${info ? '새로 시작하기' : '만들기'}</button></form>`);
  const i = q('#p1'); if (i) i.focus();
}
async function start() {
  head('비밀 자료함'); q('nav').hidden = true; body('<p class="m" role="status">여는 중…</p>');
  try {
    const a = await getA(await accId()); if (a) { gate('open'); return; }
    const s = await H.call({ op: 'state' }); if (!host.isConnected) return;
    if (s.closed) { body('<div class="c"><b>관리자가 이 자료함을 닫았어요</b><p>궁금한 점은 관리자에게 문의해 주세요.</p></div>'); return; }
    gate('make', s.reg ? 1 : 0);
  } catch (e) { body(`<div class="c"><p class="e">${esc(errT(e))}</p><button data-act="retry">다시 하기</button></div>`); }
}
async function enter() {
  if (!st) st = { friends: [], sent: [], inbox: [], delreq: [], blocked: [], code: '', max: 0, part: 0 };
  body('<p class="m" role="status">자료를 확인하는 중…</p>'); await refresh(true);
  const m = /[?&]vf=([A-Za-z0-9-]{10,12})/.exec(location.search); if (m && K && !st.closed && !st.other) { const u = new URL(location.href); u.searchParams.delete('vf'); history.replaceState(history.state, '', u); go({ tab: 'fr', folder: '', vf: m[1].toUpperCase() }); }
}
/* 글을 적는 중에는 화면을 다시 그리지 않음 */
async function refresh(first) {
  try { await sync(); } catch (e) { say2(''); if (first && K && !st.code) { body(`<div class="c"><p class="e">${esc(errT(e))}</p><button data-act="again">다시 하기</button></div>`); return; } toast(errT(e)); }
  if (K && (first || !view.pg)) { const a = root.activeElement; if (first || !(a && a.id === 'fc' && a.value)) paint(); }
  V.badge(true);
}
async function act(fn, done) { if (view.run) return; view.run = 1; const w = view; try { const r = await fn(); if (r && r.code) await sync(r); if (K) { paint(); if (done) toast(done); } } catch (e) { toast(errT(e)); } finally { w.run = 0; } V.badge(true); }

const ACT = {
  close: () => V.close(), retry: () => start(), again: () => enter(),
  back: async () => { if (view.pg === 'send' && !view.run && (view.text || view.files.length) && !await ask({ title: '보내지 않고 나갈까요?', text: '적은 글과 고른 파일이 사라져요.', ok: '나가기' })) return; if (view.run) { toast('보내는 중이에요'); return; } go({ tab: view.tab, folder: view.folder }); },
  tab: v => { go({ tab: v, folder: '' }); refresh(); }, set: () => go({ pg: 'set', tab: view.tab, folder: view.folder }),
  item: v => go({ pg: 'item', id: v, tab: 'in', folder: view.folder }), friend: v => go({ pg: 'friend', c: v, tab: 'fr', folder: '' }),
  send: () => go({ pg: 'send', tab: view.tab, folder: '', to: [], text: '', files: [], dl: 0 }),
  copy: async () => { try { await navigator.clipboard.writeText(code2(st.code)); toast('코드를 복사했어요'); } catch (e) { toast('복사하지 못했어요 · 코드를 직접 알려 주세요'); } },
  qr: async () => {
    try { await loadJs('vault-qr.js', () => !!window.VaultQR); } catch (e) { toast(errT(e)); return; }
    const p = ask({ title: '내 자료함 QR', text: '친구가 휴대폰 카메라로 비추면 말N말이 열리고 내 코드가 채워져요.', ok: '닫기', no: false }), d = document.createElement('div'); d.className = 'qr'; d.innerHTML = window.VaultQR('https://malnmal.com/?vf=' + st.code); d.setAttribute('role', 'img'); d.setAttribute('aria-label', '내 자료함 QR'); q('.dlg form p').after(d); await p;
  },
  ok: v => act(() => H.call({ op: 'ok', c: v }), '연결됐어요'), no: v => act(() => H.call({ op: 'cut', c: v })),
  cut: async v => { if (await ask({ title: nameOf(v) + '님과 연결을 끊을까요?', text: '서로 새 자료를 보낼 수 없고, 아직 받지 않은 자료는 사라져요. 이미 받은 자료는 남아요.', ok: '연결 끊기' })) act(async () => { const r = await H.call({ op: 'cut', c: v }); view = { tab: 'fr', folder: '' }; return r; }, '연결을 끊었어요'); },
  block: async v => { if (await ask({ title: nameOf(v) + '님을 차단할까요?', text: '연결이 끊기고, 이분의 친구 요청이 더는 보이지 않아요. 상대에게는 알리지 않아요.', ok: '차단' })) act(async () => { const r = await H.call({ op: 'block', c: v }); view = { tab: 'fr', folder: '' }; return r; }, '차단했어요'); },
  unblock: v => act(() => H.call({ op: 'unblock', c: v }), '차단을 풀었어요'),
  verOk: async v => { box.pins[v].ver = box.pins[v].pk; await saveBox(); paint(); toast('확인한 번호로 표시했어요'); },
  keyOk: async v => { const f = st.friends.find(x => x.c === v), p = box.pins[v]; p.old = [p.pk, ...p.old].slice(0, 5); p.pk = f.pk; p.ver = ''; delete chg[v]; await saveBox(); paint(); refresh(); },
  fd: v => go({ tab: 'in', folder: v }),
  fdNew: async () => { const n = await ask({ title: '새 폴더 이름', input: '', max: 20, ok: '만들기' }); if (!n) return; const id = 'f' + hex(rnd(6)); box.folders.push({ id, name: n }); await saveBox(); go({ tab: 'in', folder: id }); },
  fdRen: async () => { const f = box.folders.find(x => x.id === view.folder), n = await ask({ title: '폴더 이름 바꾸기', input: f.name, max: 20 }); if (n) { f.name = n; await saveBox(); paint(); } },
  fdDel: async () => { if (!await ask({ title: '이 폴더를 없앨까요?', text: '안에 든 자료는 지워지지 않고 \'전체\'에 남아요.', ok: '없애기' })) return; for (const o of items.values()) if (o.folder === view.folder) { o.folder = ''; await saveItem(o); } box.folders = box.folders.filter(x => x.id !== view.folder); await saveBox(); go({ tab: 'in', folder: '' }); },
  del: async () => { const o = items.get(view.id); if (!await ask({ title: '이 자료를 지울까요?', text: '내 쪽에서 바로 지워지고 다시 열 수 없어요.', ok: '지우기' })) return; await answer(o, true); },
  ansOk: () => answer(items.get(view.id), true), ansKeep: () => answer(items.get(view.id), false),
  save: async () => { const o = items.get(view.id); try { const b = o.kind === 'text' ? new Blob([o.text], { type: 'text/plain;charset=utf-8' }) : await openData(o), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = (o.fn || '글.txt').replace(/[\/\\:*?"<>|]/g, '_'); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } catch (e) { toast(errT(e)); } },
  report: async () => {
    const o = items.get(view.id), why = await ask({ title: '이 자료를 신고할까요?', text: '이 자료 하나만 풀린 채로 관리자에게 가요. 다른 자료는 그대로 비밀이에요.', pick: ['불법 촬영물이나 음란물', '괴롭힘 · 협박', '저작권 침해', '광고 · 사기', '그 밖의 문제'].map(x => [x, x]), ok: '신고하기' }); if (!why) return;
    toast('신고를 보내는 중…');
    try {
      const b = o.kind === 'text' ? null : await openData(o), r = await H.call({ op: 'rep', id: o.id, why, kind: KIND[o.kind], name: o.fn, mime: o.mime, size: b ? b.size : 0, text: o.kind === 'text' ? o.text : '' });
      for (let i = 0; b && i * r.part < b.size; i++) await H.call({ op: 'repPart', rid: r.rid, i, d: b64(new Uint8Array(await b.slice(i * r.part, (i + 1) * r.part).arrayBuffer())) });
      const f = st.friends.find(x => x.c === o.f && x.st === 'on'); toast('신고했어요 · 관리자가 확인할게요');
      if (f && await ask({ title: f.name + '님을 차단할까요?', text: '차단하면 더는 자료를 보낼 수 없어요.', ok: '차단', no: '그대로 두기' })) act(() => H.call({ op: 'block', c: o.f }), '차단했어요');
    } catch (e) { toast('신고하지 못했어요 · ' + errT(e)); }
  },
  delAll: async v => { if (await ask({ title: '모두에게서 지울까요?', text: '이미 받은 분에게는 \'지우기 요청\'이 가고, 승인한 분 쪽에서만 지워져요. 아직 받지 않은 분에게는 가지 않아요.', ok: '요청 보내기' })) act(() => H.call({ op: 'delreq', id: v }), '지우기를 요청했어요'); },
  hide: async v => { if (await ask({ title: '내 목록에서 지울까요?', text: '받은 분의 자료는 그대로 있고, 이 자료의 읽음 표시와 지우기 요청은 더 이상 할 수 없어요.', ok: '지우기' })) act(async () => { await H.call({ op: 'hide', id: v }); delete box.sent[v]; await saveBox(); await sync(); }); },
  file: () => q('#file').click(), rm: v => { view.files.splice(+v, 1); paint(); },
  rec: async () => { if (rec) { stopRec(false); return; } try { await startRec(); paint(); } catch (e) { toast(errT(e)); } },
  doSend: async () => {
    const w = view, to = w.to.slice(), L = w.files.slice(), t = w.text.trim(); if (w.run) return;
    if (!w.to.length) { toast('받는 사람을 골라 주세요'); return; } if (!t && !L.length) { toast('보낼 글이나 파일을 넣어 주세요'); return; }
    if (t) L.unshift({ kind: 'text', text: t }); w.run = 1; paint(); const N = L.length, ep = epoch;
    const bar = (i, p) => { const e = q('#prog'); if (e) e.innerHTML = `<div class="c"><span>보내는 중 ${i + 1} / ${N}</span><div class="bar"><i style="width:${Math.round((i + p) / N * 100)}%"></i></div><small>끝날 때까지 이 화면을 켜 두세요.</small></div>`; };
    try {
      for (let i = 0; i < N; i++) { bar(i, 0); await sendOne(L[i], to, w.dl, p => bar(i, p)); if (ep !== epoch) return; if (L[i].kind === 'text') w.text = ''; else w.files.shift(); }
      go({ tab: 'out', folder: '' }); toast('보냈어요'); refresh();
    } catch (e) { if (ep !== epoch) return; w.run = 0; if (/^key:/.test(e.message)) try { await sync(); } catch (x) { } paint(); toast(errT(e)); }
  },
  here: async () => { if (await ask({ title: '이 기기에서 다시 쓸까요?', text: '다른 기기에서는 새 자료를 받지 못하게 돼요.', ok: '이 기기에서 쓰기' })) act(() => H.call({ op: 'reg', pk: b64u(K.pk), reset: 1 })); },
  forgot: () => restart(), reset: () => restart()
};
async function answer(o, ok) {
  try { if (o.dr && !st.other) await H.call({ op: 'delans', id: o.id, a: ok ? 'ok' : 'keep' }); if (ok) { await dropItem(o.id); go({ tab: 'in', folder: view.folder }); toast('지웠어요'); } else { o.dr = 0; await saveItem(o); paint(); toast('보관하기로 했어요'); } V.badge(true); } catch (e) { toast(errT(e)); }
}
async function restart() {
  if (!await ask({ title: '자료함을 새로 시작할까요?', text: '이 기기에 받은 자료가 모두 사라지고 되돌릴 수 없어요. 친구 연결은 남지만, 친구에게 \'열쇠가 바뀜\' 표시가 나와요.', ok: '모두 지우고 새로 시작' })) return;
  if (await ask({ title: '정말 지울까요?', text: '확인을 위해 \'새로 시작\' 이라고 적어 주세요.', input: '', ok: '지우기' }) !== '새로 시작') { toast('그대로 두었어요'); return; }
  const acc = await accId(); lock(); await wipe(acc); start();
}
function onClick(e) { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; e.preventDefault(); const r = ACT[b.dataset.act](b.dataset.v); if (r && r.catch) r.catch(x => toast(errT(x))); }
async function onChange(e) {
  const t = e.target;
  if (t.dataset.to) { view.to = view.to.filter(c => c !== t.dataset.to); if (t.checked) view.to.push(t.dataset.to); }
  else if (t.id === 'dl') view.dl = t.checked ? 1 : 0;
  else if (t.id === 'mv') { const o = items.get(view.id); o.folder = t.value; await saveItem(o); toast('옮겼어요'); }
  else if (t.id === 'file') { const w = view; for (const f of [...t.files]) { try { const x = await prep(f); if (x.blob.size > st.max) throw new Error(`한 파일은 ${st.max / 1048576}MB까지 보낼 수 있어요 (${x.name})`); if (view !== w) return; w.files.push(x); } catch (x) { toast(errT(x)); } } if (view === w) paint(); }
}
async function onSubmit(e) {
  const f = e.target.dataset.f; if (!f) return; e.preventDefault();
  const er = e.target.querySelector('.e'), b = e.target.querySelector('button:not([type=button])'), p1 = q('#p1'), p2 = q('#p2'), bt = b.textContent;
  if (f === 'add') { const c = q('#fc').value.trim(); if (!c) return; act(async () => { const r = await H.call({ op: 'add', c }); view.vf = ''; return r; }, '요청을 보냈어요'); return; }
  if (f !== 'open') { if (p1.value.length < PW_MIN) { er.textContent = `비밀번호는 ${PW_MIN}자 이상으로 해 주세요`; return; } if (p1.value !== p2.value) { er.textContent = '두 비밀번호가 서로 달라요'; return; } if (f === 'make' && !q('#agree').checked) { er.textContent = '아래 약속에 표시해 주세요'; return; } }
  er.textContent = ''; b.disabled = true; b.textContent = '잠시만요…'; await wait(30);
  try {
    if (f === 'pw') { await rekey(q('#p0').value, p1.value); go({ tab: view.tab, folder: '' }); toast('비밀번호를 바꿨어요'); return; }
    if (f === 'open') await unlock(p1.value); else { const re = /새로/.test(bt); await make(p1.value, re).catch(async x => { const a = await accId(); if (/^exists:/.test(x.message)) { lock(); await wipe(a); gate('make', 1); } throw x; }); }
    await enter();
  } catch (x) { if (b.isConnected) { b.disabled = false; b.textContent = bt; er.textContent = errT(x); if (f === 'open') { p1.value = ''; p1.focus(); } } else toast(errT(x)); }
}
/* 오래 떠나 있으면 잠금 */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hidAt = Date.now(); return; }
  if (host && host.isConnected && K) { if (hidAt && Date.now() - hidAt > IDLE && !view.run) { lock(); start(); } else if (!view.pg) refresh(); } else V.badge();
});

const V = window.Vault = {
  ver: VER,
  init(h) { H = Object.assign({ base: '', badge() { }, onLocked() { } }, h); },
  open() { if (!H.ok()) { H.onLocked(); return; } if (host && host.isConnected) return; mount(); if (!host.isConnected) document.body.appendChild(host); dark(); q('header').setAttribute('tabindex', '-1'); start(); },
  close() { if (view.run) { toast('보내는 중이에요 · 끝난 뒤 닫아 주세요'); return; } lock(); if (host) { body(''); host.remove(); root.querySelectorAll('.dlg').forEach(d => d.remove()); } V.badge(true); },
  /* 빨간 숫자: 4분에 한 번만 물어봄 (force 면 바로) */
  async badge(force) { if (!H || !H.ok()) { if (H) H.badge(0); return; } if (!force && Date.now() - lastN < 240000) return; lastN = Date.now(); try { const r = await H.call({ op: 'n' }); H.badge(r.n || 0); } catch (e) { } }
};
})();
