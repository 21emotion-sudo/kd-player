// 데스크탑에만 있는 것 확인: 구글 로그인 · 창 닫아도 남기 · 새 글과 전화 알림 · 대화방 열쇠. 화면은 지금 공개판 그대로, 서버만 가짜
const { _electron } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), a = require('assert/strict');
const { serve, net, EM, args } = require('./fake.cjs'), SHOT = process.argv[2] || '', PORT = 8798, HOME = `http://127.0.0.1:${PORT}/`, wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let raw = false, named = 0, nonce = '', chal = ''; const srv = serve(PORT, (n, s) => raw && n === 'lib/vault.js' ? 'window.Vault = { init() { }, badge() { }, open() { }, warm() { } };' : s), data = fs.mkdtempSync(path.join(os.tmpdir(), 'mnd-')), CODE = '4/0AbCd-efgh_ijkl';
  // 가짜 대화방 서버: 숫자 묻기(n)에만 답하고, 새 글 · 전화 소식을 밀어 줌
  const L = { n: 0, ws: null, ops: [] }; const live = x => x.context().routeWebSocket(/^ws:\/\/127\.0\.0\.1:9\//, ws => { L.ws = ws; ws.onMessage(t => { if (t === 'ping') return ws.send('pong'); const m = JSON.parse(t); if (m.b && m.b.op === 'see') L.see = m.b; if (!m.i) return; L.ops.push(m.b.op); ws.send(JSON.stringify(m.b.op === 'n' ? { i: m.i, ok: true, r: { n: L.n, k: {}, reg: 1, v: '1.9.6' } } : { i: m.i, ok: false, e: '시험에 없음' })); }); });
  const more = {
    vault: p => { if (p.op === 'where') return { u: 'ws://127.0.0.1:9', k: 'KEY', l: 3600000 }; throw new Error('새 판으로 옮겼어요'); },
    gcode: p => { a.equal(p.code, CODE); a.equal(p.nonce, nonce); a.match(p.ru, /^http:\/\/127\.0\.0\.1:\d+$/); a.equal(crypto.createHash('sha256').update(p.ver).digest('base64url'), chal); return { cred: 'ID-TOKEN', name: '김시험' }; },
    login: p => { a.deepEqual([p.type, p.cred], ['google', 'ID-TOKEN']); if (!p.name) throw new Error('need:name'); named++; return { t: 'TOK', email: EM, name: p.name }; },
  };
  const boot = async () => { const x = await _electron.launch({ executablePath: require('electron'), args, env: { ...process.env, MNM_URL: HOME, MNM_DATA: data } }); await net(x, new Set(), more); await live(x);
    await x.evaluate(({ Notification, shell }) => { global.N = []; global.U = []; Notification.isSupported = () => true; Notification.prototype.show = function () { global.N.push(this.body); global.L = this; }; shell.openExternal = async u => { global.U.push(u); }; }); return x; };
  let app = await boot(), n = 0; const step = s => { n++; console.log('  ✓ ' + s); };
  const main = f => app.evaluate(f), notes = () => main(() => global.N.splice(0)), W = f => app.evaluate(({ BrowserWindow }, f) => { const w = BrowserWindow.getAllWindows()[0]; w[f](); return [w.isDestroyed(), !w.isDestroyed() && w.isVisible()]; }, f);
  const timer = setTimeout(() => { console.error('✗ 80초 넘음'); process.exit(1); }, 80000);
  try {
    let pg = await app.firstWindow(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); await pg.reload();
    await pg.evaluate(() => { for (const k of ['kdp.tut', 'kdp.pn0102', 'kdp.pn0110']) localStorage.setItem(k, '1'); });
    // 구글
    await pg.waitForSelector('#gNatBtn', { state: 'visible', timeout: 20000 }); await wait(500); if (SHOT) await pg.screenshot({ path: path.join(SHOT, '4_google.png') });
    const press = async () => { await pg.click('#gNatBtn'); for (let i = 0; i < 50; i++) { const L = await main(() => global.U.splice(0)); if (L.length) return new URL(L[0]).searchParams; await wait(100); } throw new Error('브라우저를 열지 않음'); };
    let q = await press(); await fetch(`${q.get('redirect_uri')}/?error=access_denied&state=${q.get('state')}`); await wait(300); a.ok(await pg.isVisible('#gNatBtn')); step('구글 창에서 취소하면 로그인 화면 그대로');
    const q0 = await press(); q = await press(); await a.rejects(fetch(`${q0.get('redirect_uri')}/?code=${CODE}&state=${q0.get('state')}`)); a.equal(named, 0);   // 다시 누르면 앞의 것은 닫힘
    nonce = q.get('nonce'); chal = q.get('code_challenge'); a.equal(q.get('client_id'), '123-test.apps.googleusercontent.com'); a.equal((await fetch(`${q.get('redirect_uri')}/?code=${CODE}&state=${q.get('state')}`)).status, 200);
    await pg.waitForSelector('#gApply', { state: 'visible' }); a.equal(await pg.inputValue('#gName'), '김시험'); await pg.click('#gApply'); await pg.waitForFunction(() => !document.querySelector('#gate').classList.contains('show')); a.equal(named, 1); step('구글 로그인 → 처음 온 분 실명 → 들어감');
    await pg.waitForFunction(() => LIB && !syncing, null, { timeout: 20000 }); await wait(800); await pg.getByText('건너뛰기', { exact: true }).first().click();
    // 열쇠
    const id = 'mnv' + crypto.randomBytes(16).toString('hex');
    const kv = await pg.evaluate(async id => { const V = window.KDP_VKEY; if (!await V.available()) return null; await V.make(id); const w = await V.wrap(id, 'YWJjZA=='); let c = '', d = ''; try { await V.unwrap('mnv' + '0'.repeat(32), w); } catch (e) { c = e.code; } try { await V.make('../../x'); } catch (e) { d = e.code; } return [await V.unwrap(id, w), (await V.list()).includes(id), c, d, w]; }, id);
    if (kv) { a.deepEqual(kv.slice(0, 4), ['YWJjZA==', true, 'NO_KEY', 'BAD_ID']); const f = fs.readFileSync(path.join(data, 'keys', id)); a.ok(f.length > 44); step('대화방 열쇠를 보관함으로 잠그고 풀기' + (process.platform === 'win32' ? ' (윈도우 보관함)' : '')); } else { a.notEqual(process.platform, 'win32'); console.log('  – 이 기계에는 보관함이 없어 열쇠는 unit.cjs 로만 봄'); }
    // 창 닫기 · 새 글
    await pg.evaluate(() => vltLoad()); await notes(); a.deepEqual(await W('close'), [false, false]); await wait(300); a.match((await notes()).join(), process.platform === 'darwin' ? /맨 위 막대에 남아/ : /시계 옆에 남아/); step('창을 닫아도 앱은 시계 옆에 남음 · 처음 한 번 알려 줌');
    a.equal(await pg.evaluate(() => document.hidden), false);
    // 진짜 자료함 화면(대화방은 닫힌 채) + 가짜 대화방 서버
    for (let i = 0; i < 100 && !(L.ws && L.ops.includes('n')); i++) { if (i % 20 === 0) await pg.evaluate(() => { Vault.badge(true); }); await wait(100); } a.ok(L.ws, '대화방 서버에 이어지지 않음'); await wait(300); await notes(); const push = o => L.ws.send(JSON.stringify(o));
    L.n = 2; push({ push: 'new' }); await wait(700); a.deepEqual(await notes(), ['새 글이 2개 있어요']); push({ push: 'new' }); await wait(700); a.deepEqual(await notes(), []); step('새 글 소식 → 화면 → 알림 한 번 (숫자가 그대로면 없음)');
    push({ push: 'call', on: 1, r: 'r1' }); await wait(500); a.deepEqual(await notes(), ['음성 통화가 왔어요 · 눌러서 받기']); push({ push: 'call', on: 0, r: 'r1' }); await wait(300); a.match(String(L.see && L.see.dv), /^[^.]+\..+$/); a.equal(L.see.v, 0);
    // 옴과 끊김이 함께 옴 → 알림이 남지 않음 · 두 사람이 함께 걸면 한 사람이 끊어도 알림이 남음
    await main(() => { global.C = []; const p = global.L.constructor.prototype, c = p.close; p.close = function () { global.C.push(this.body); return c.call(this); }; }); const shut = () => main(() => global.C.splice(0).filter(x => /통화/.test(x)).length);
    push({ push: 'call', on: 1, r: 'r2' }); push({ push: 'call', on: 0, r: 'r2' }); await wait(500); a.equal((await notes()).length, await shut());
    push({ push: 'call', on: 1, r: 'r3' }); await wait(300); push({ push: 'call', on: 1, r: 'r4' }); await wait(300); a.ok((await notes()).length >= 1); await shut(); push({ push: 'call', on: 0, r: 'r3' }); await wait(300); a.equal(await shut(), 0); push({ push: 'call', on: 0, r: 'r4' }); await wait(300); a.equal(await shut(), 1); step('전화 소식: 옴과 끊김이 함께 와도 남지 않음 · 두 사람 중 하나만 끊으면 그대로');
    const w1 = L.ws; await w1.close(); for (let i = 0; i < 80 && L.ws === w1; i++) await wait(100); a.notEqual(L.ws, w1); await wait(400); await notes(); L.n = 3; push({ push: 'new' }); await wait(700); a.deepEqual(await notes(), ['새 글이 3개 있어요']); step('대화방을 닫아 둔 때의 전화 소식 · 숨은 동안 끊긴 연결도 다시 이음');
    await W('show'); await wait(200);
    // 앱과의 약속 하나씩: 화면이 고른 글만, 숫자로는 알리지 않음
    const D = (f, ...v) => pg.evaluate(([f, v]) => { KDP_DESKTOP[f](...v); }, [f, v]); await D('caps', { msg: 1, call: 1 }); await D('msg', { n: 3 }); await wait(200); a.deepEqual(await notes(), []); await W('close'); await wait(200); await notes();
    await pg.evaluate(() => navigator.setAppBadge(7)); await wait(200); a.deepEqual(await notes(), []); await D('msg', { n: 7, sum: 0 }); await wait(150); await D('msg', { n: 9, sum: 1 }); await wait(150); await D('msg', { n: '<b>' }); await wait(200); a.deepEqual(await notes(), ['새 글이 7개 있어요', '안 읽은 글이 9개 모였어요', '새 글이 있어요']); step('화면이 고른 새 글만 알림 (두 번 알리지 않음)');
    // 대화방을 열지 않은 화면의 전화: 창이 보여도 알림 · 누르면 f('call') · call(0) 은 여러 번 와도 됨 · 새 글이 전화 알림을 지우지 않음
    await pg.evaluate(() => { window.OP = []; KDP_DESKTOP.onOpen(k => { OP.push(k); }); }); await W('show'); await D('call', 1); await wait(200); a.deepEqual(await notes(), []); await D('call', 0); await D('call', 0); await main(() => { global.C = []; });
    await D('call', 1, { shut: 1 }); await wait(200); a.deepEqual(await notes(), ['음성 통화가 왔어요 · 눌러서 받기']); await main(() => { global.L.emit('click'); }); await wait(200); a.deepEqual(await pg.evaluate(() => OP), ['call']);
    await W('close'); await D('msg', { n: 1 }); await wait(200); a.ok(!(await main(() => global.C)).includes('음성 통화가 왔어요 · 눌러서 받기')); await D('call', 0); await D('call', 0); await wait(200); a.equal((await main(() => global.C)).filter(x => /통화/.test(x)).length, 1); await W('show'); await wait(200); await notes(); step('대화방을 닫아 둔 때의 전화: 창이 보여도 알림 · 끊기면 지움');
    // 대화방 창: 화면의 winOpen 과 같은 부름
    const wins = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => [w.isVisible(), w.isMinimized(), /[?&]vr=/.test(w.webContents.getURL()), w.id])), open = k => pg.evaluate(k => { const u = new URL(location.href); u.searchParams.set('vr', k); const w = window.open(u.href, 'mnm' + k, 'popup,width=420,height=760'); (window.RW = window.RW || {})[k] = w; return !!w && !w.closed; }, k);
    a.equal((await wins()).length, 1); const p1 = app.waitForEvent('window'); a.ok(await open('room000001')); const rp = await p1; await rp.waitForFunction(() => typeof AUTH !== 'undefined' && document.readyState === 'complete', null, { timeout: 20000 }); a.ok(await open('room000002')); a.ok(await open('room000001')); await wait(800); a.equal((await wins()).length, 3);
    a.deepEqual(await rp.evaluate(async () => [typeof require, !!window.KDP_DESKTOP, !!window.opener, await KDP_DESKTOP.google('123-test.apps.googleusercontent.com').catch(e => e.code), document.hidden]), ['undefined', true, true, 'DENIED', false]); await main(() => { global.U.length = 0; }); await rp.evaluate(() => { window.open('https://example.com/r'); window.open('file:///etc/passwd'); location.href = 'https://example.com/s'; }); await wait(400); a.deepEqual(await main(() => global.U.splice(0)), ['https://example.com/r', 'https://example.com/s']); a.match(rp.url(), /vr=room000001/); step('대화방 창: 방마다 하나 · 같은 안전 설정 · 바깥 링크는 브라우저로');
    await main(({ BrowserWindow }) => { const L = BrowserWindow.getAllWindows(); global.MAIN = L.find(w => !/[?&]vr=/.test(w.webContents.getURL())); global.MAIN.close(); }); await wait(300); a.deepEqual((await wins()).filter(x => !x[2]).map(x => x[0]), [false]); a.equal(await rp.evaluate(() => document.hidden), false); await rp.evaluate(() => window.opener.focus()); await wait(400); a.deepEqual((await wins()).filter(x => !x[2]).map(x => x[0]), [true]); step('큰 창만 숨겨도 대화방 창은 그대로 · 대화방 창이 큰 창을 불러냄');
    await pg.evaluate(() => RW.room000002.close()); await rp.evaluate(() => window.close()).catch(() => { }); await wait(500); a.equal((await wins()).length, 1); a.deepEqual(await pg.evaluate(() => [RW.room000001.closed, RW.room000002.closed]), [true, true]); await open('room000003'); await wait(500); a.equal((await wins()).length, 2); await main(({ BrowserWindow }) => { BrowserWindow.getAllWindows().forEach(w => { if (/[?&]vr=/.test(w.webContents.getURL())) w.close(); }); }); await wait(300); a.equal((await wins()).length, 1); await notes(); step('대화방 창은 닫으면 정말 닫히고 다시 열림');
    // 전화: 진짜 통화 부품(vault-call.js)에 가짜 상대의 신호를 넣음
    await pg.addScriptTag({ url: 'lib/vault-call.js' });
    const off = id => pg.evaluate(async id => { const s = await navigator.mediaDevices.getUserMedia({ audio: true }), p = window.PP = new RTCPeerConnection(); s.getTracks().forEach(t => p.addTrack(t, s)); await p.setLocalDescription(await p.createOffer()); await new Promise(r => p.iceGatheringState === 'complete' ? r() : (p.onicegatheringstatechange = () => p.iceGatheringState === 'complete' && r()));
      window.SENT = []; VaultCall.attach({ send: async (k, x) => { SENT.push(x); }, name: () => '시험 친구', ok: () => true, note: async () => { }, now: () => Date.now(), ice: async () => [] }); await VaultCall.signal({ k: 'r1', at: Date.now(), sig: { v: 1, id, t: 'off', sdp: p.localDescription.sdp, a: Date.now() } }); }, id);
    const c1 = 'a'.repeat(32), c2 = 'b'.repeat(32); await W('close'); await wait(200); await notes(); await off(c1); await wait(500); a.deepEqual(await notes(), ['음성 통화가 왔어요 · 눌러서 받기']); a.ok(await pg.isVisible('.mnc .yes'));
    await pg.evaluate(id => VaultCall.signal({ k: 'r1', at: Date.now(), sig: { v: 1, id, t: 'bye' } }), c1); await pg.waitForFunction(() => !document.querySelector('.mnc .yes')); step('숨어 있을 때 전화: 이름 없이 알림 · 상대가 끊으면 끝남'); await wait(1800);
    await off(c2); await wait(400); a.equal((await notes()).length, 1); await main(() => global.L.emit('click')); await wait(400); if (SHOT) await pg.screenshot({ path: path.join(SHOT, '5_call.png') }); await pg.click('.mnc .yes');
    await pg.waitForFunction(() => SENT.some(x => x.t === 'ans'), null, { timeout: 15000 }); await pg.evaluate(() => PP.setRemoteDescription({ type: 'answer', sdp: SENT.find(x => x.t === 'ans').sdp })); await pg.waitForFunction(() => PP.connectionState === 'connected', null, { timeout: 15000 }); step('알림을 눌러 창을 열고 [받기] → 소리가 이어짐');
    await W('close'); await wait(500); a.equal(await pg.evaluate(() => PP.connectionState), 'connected'); await pg.evaluate(id => VaultCall.signal({ k: 'r1', at: Date.now(), sig: { v: 1, id, t: 'bye' } }), c2); step('통화 중에 창을 닫아도 끊기지 않음');
    await open('room000004'); await wait(600); a.equal((await wins()).length, 2); a.deepEqual(errs, []); await app.close(); step('대화방 창이 떠 있어도 끝내기는 정말 끝남 · 화면 오류 없음');
    // 고치기 전의 화면(지금 공개판)에서도 읽음 표시가 잘못 가지 않는지
    raw = true; app = await boot(); pg = await app.firstWindow(); await pg.waitForFunction(() => typeof AUTH !== 'undefined' && AUTH.t === 'TOK', null, { timeout: 20000 }); if (kv) a.equal(await pg.evaluate(([i, w]) => KDP_VKEY.unwrap(i, w), [id, kv[4]]), 'YWJjZA==');
    await pg.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); }); await pg.reload(); await pg.waitForLoadState(); await wait(300);
    await pg.evaluate(() => { window.VC = 0; document.addEventListener('visibilitychange', () => { window.VC++; }); }); await W('hide'); await wait(200); a.deepEqual(await pg.evaluate(() => [document.hidden, VC]), [true, 1]); await W('show'); await wait(200); a.deepEqual(await pg.evaluate(() => [document.hidden, VC]), [false, 2]); step('자료함이 옛 판인 화면: 숨기면 숨은 것으로 앎 · 껐다 켜도 열쇠가 그대로');
    a.equal(await pg.evaluate(async () => { await vltLoad(); return !!Vault.tabs; }), false); await pg.evaluate(() => navigator.clearAppBadge()); await wait(100);   // 새로 열기 전에 진짜 화면이 남긴 숫자를 지움
    await notes(); await W('hide'); await wait(200); await notes();
    await pg.evaluate(() => navigator.setAppBadge(2)); await wait(200); a.deepEqual(await notes(), ['새 글이 2개 있어요']);
    await pg.evaluate(() => navigator.setAppBadge(1)); await wait(200); a.deepEqual(await notes(), []); await main(() => global.L.emit('click')); await wait(300); a.equal((await W('isVisible'))[1], true);
    await pg.evaluate(() => navigator.setAppBadge(5)); await wait(200); a.deepEqual(await notes(), []); await pg.evaluate(() => navigator.clearAppBadge()); step('자료함이 옛 판인 화면: 숫자가 숨어 있을 때 늘어나면 알림 · 보고 있으면 없음 · 누르면 창이 열림');
    console.log('desk OK ' + n);
  } catch (e) { try { if (SHOT) await app.windows()[0].screenshot({ path: path.join(SHOT, 'fail_desk.png') }); } catch (x) { } console.error('✗', e); process.exitCode = 1; }
  clearTimeout(timer); await app.close().catch(() => { }); srv.close(); try { fs.rmSync(data, { recursive: true, force: true }); } catch (e) { } process.exit();
})();
