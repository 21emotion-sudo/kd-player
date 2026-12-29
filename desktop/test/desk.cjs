// 데스크탑에만 있는 것 확인: 구글 로그인 · 창 닫아도 남기 · 새 글과 전화 알림 · 대화방 열쇠. 화면은 WEB.md 의 고칠 곳을 넣은 것(가짜 서버)
const { _electron } = require('playwright'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), a = require('assert/strict');
const { serve, net, EM, args } = require('./fake.cjs'), web = require('./web.cjs'), SHOT = process.argv[2] || '', PORT = 8798, HOME = `http://127.0.0.1:${PORT}/`, wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let raw = false, named = 0, nonce = '', chal = ''; const srv = serve(PORT, (n, s) => raw ? s : web(n, s)), data = fs.mkdtempSync(path.join(os.tmpdir(), 'mnd-')), CODE = '4/0AbCd-efgh_ijkl';
  const more = {
    gcode: p => { a.equal(p.code, CODE); a.equal(p.nonce, nonce); a.match(p.ru, /^http:\/\/127\.0\.0\.1:\d+$/); a.equal(crypto.createHash('sha256').update(p.ver).digest('base64url'), chal); return { cred: 'ID-TOKEN', name: '김시험' }; },
    login: p => { a.deepEqual([p.type, p.cred], ['google', 'ID-TOKEN']); if (!p.name) throw new Error('need:name'); named++; return { t: 'TOK', email: EM, name: p.name }; },
  };
  const boot = async () => { const x = await _electron.launch({ executablePath: require('electron'), args, env: { ...process.env, MNM_URL: HOME, MNM_DATA: data } }); await net(x, new Set(), more);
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
    await pg.evaluate(() => vltLoad()); await notes(); a.deepEqual(await W('close'), [false, false]); await wait(300); a.match((await notes()).join(), /시계 옆에 남아/); step('창을 닫아도 앱은 시계 옆에 남음 · 처음 한 번 알려 줌');
    a.equal(await pg.evaluate(() => document.hidden), false); await pg.evaluate(() => navigator.setAppBadge(2)); await wait(200); a.deepEqual(await notes(), ['새 글이 2개 있어요']);
    await pg.evaluate(() => navigator.setAppBadge(1)); await wait(200); a.deepEqual(await notes(), []); await main(() => global.L.emit('click')); await wait(300); a.equal((await W('isVisible'))[1], true);
    await pg.evaluate(() => navigator.setAppBadge(5)); await wait(200); a.deepEqual(await notes(), []); await pg.evaluate(() => navigator.clearAppBadge()); step('새 글: 숨어 있을 때 늘어나면 알림 · 보고 있으면 없음 · 누르면 창이 열림');
    // 화면이 msg 를 부를 줄 알면(caps) 숫자로는 알리지 않음
    const D = (f, ...v) => pg.evaluate(([f, v]) => { KDP_DESKTOP[f](...v); }, [f, v]); await D('caps', { msg: 1, call: 1 }); await D('msg', { n: 3 }); await wait(200); a.deepEqual(await notes(), []); await W('close'); await wait(200); await notes();
    await pg.evaluate(() => navigator.setAppBadge(7)); await wait(200); a.deepEqual(await notes(), []); await D('msg', { n: 7, sum: 0 }); await wait(150); await D('msg', { n: 9, sum: 1 }); await wait(150); await D('msg', { n: '<b>' }); await wait(200); a.deepEqual(await notes(), ['새 글이 7개 있어요', '안 읽은 글이 9개 모였어요', '새 글이 있어요']); step('화면이 고른 새 글만 알림 (두 번 알리지 않음)');
    // 대화방을 열지 않은 화면의 전화: 창이 보여도 알림 · 누르면 f('call') · call(0) 은 여러 번 와도 됨 · 새 글이 전화 알림을 지우지 않음
    await pg.evaluate(() => { window.OP = []; KDP_DESKTOP.onOpen(k => { OP.push(k); }); }); await W('show'); await D('call', 1); await wait(200); a.deepEqual(await notes(), []); await D('call', 0); await D('call', 0); await main(() => { global.C = []; const c = global.L.constructor.prototype.close; global.L.constructor.prototype.close = function () { global.C.push(this.body); return c.call(this); }; });
    await D('call', 1, { shut: 1 }); await wait(200); a.deepEqual(await notes(), ['음성 통화가 왔어요 · 눌러서 받기']); await main(() => { global.L.emit('click'); }); await wait(200); a.deepEqual(await pg.evaluate(() => OP), ['call']);
    await W('close'); await D('msg', { n: 1 }); await wait(200); a.ok(!(await main(() => global.C)).includes('음성 통화가 왔어요 · 눌러서 받기')); await D('call', 0); await D('call', 0); await wait(200); a.equal((await main(() => global.C)).filter(x => /통화/.test(x)).length, 1); await W('show'); await wait(200); await notes(); step('대화방을 닫아 둔 때의 전화: 창이 보여도 알림 · 끊기면 지움');
    // 전화: 진짜 통화 부품(vault-call.js)에 가짜 상대의 신호를 넣음
    await pg.addScriptTag({ url: 'lib/vault-call.js' });
    const off = id => pg.evaluate(async id => { const s = await navigator.mediaDevices.getUserMedia({ audio: true }), p = window.PP = new RTCPeerConnection(); s.getTracks().forEach(t => p.addTrack(t, s)); await p.setLocalDescription(await p.createOffer()); await new Promise(r => p.iceGatheringState === 'complete' ? r() : (p.onicegatheringstatechange = () => p.iceGatheringState === 'complete' && r()));
      window.SENT = []; VaultCall.attach({ send: async (k, x) => { SENT.push(x); }, name: () => '시험 친구', ok: () => true, note: async () => { }, now: () => Date.now(), ice: async () => [] }); await VaultCall.signal({ k: 'r1', at: Date.now(), sig: { v: 1, id, t: 'off', sdp: p.localDescription.sdp, a: Date.now() } }); }, id);
    const c1 = 'a'.repeat(32), c2 = 'b'.repeat(32); await W('close'); await wait(200); await notes(); await off(c1); await wait(500); a.deepEqual(await notes(), ['음성 통화가 왔어요 · 눌러서 받기']); a.ok(await pg.isVisible('.mnc .yes'));
    await pg.evaluate(id => VaultCall.signal({ k: 'r1', at: Date.now(), sig: { v: 1, id, t: 'bye' } }), c1); await pg.waitForFunction(() => !document.querySelector('.mnc .yes')); step('숨어 있을 때 전화: 이름 없이 알림 · 상대가 끊으면 끝남'); await wait(1800);
    await off(c2); await wait(400); a.equal((await notes()).length, 1); await main(() => global.L.emit('click')); await wait(400); if (SHOT) await pg.screenshot({ path: path.join(SHOT, '5_call.png') }); await pg.click('.mnc .yes');
    await pg.waitForFunction(() => SENT.some(x => x.t === 'ans'), null, { timeout: 15000 }); await pg.evaluate(() => PP.setRemoteDescription({ type: 'answer', sdp: SENT.find(x => x.t === 'ans').sdp })); await pg.waitForFunction(() => PP.connectionState === 'connected', null, { timeout: 15000 }); step('알림을 눌러 창을 열고 [받기] → 소리가 이어짐');
    await W('close'); await wait(500); a.equal(await pg.evaluate(() => PP.connectionState), 'connected'); await pg.evaluate(id => VaultCall.signal({ k: 'r1', at: Date.now(), sig: { v: 1, id, t: 'bye' } }), c2); step('통화 중에 창을 닫아도 끊기지 않음');
    a.deepEqual(errs, []); await app.close(); step('끝내기는 정말 끝남 · 화면 오류 없음');
    // 고치기 전의 화면(지금 공개판)에서도 읽음 표시가 잘못 가지 않는지
    raw = true; app = await boot(); pg = await app.firstWindow(); await pg.waitForFunction(() => typeof AUTH !== 'undefined' && AUTH.t === 'TOK', null, { timeout: 20000 }); if (kv) a.equal(await pg.evaluate(([i, w]) => KDP_VKEY.unwrap(i, w), [id, kv[4]]), 'YWJjZA==');
    await pg.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); }); await pg.reload(); await pg.waitForLoadState(); await wait(300);
    await pg.evaluate(() => { window.VC = 0; document.addEventListener('visibilitychange', () => { window.VC++; }); }); await W('hide'); await wait(200); a.deepEqual(await pg.evaluate(() => [document.hidden, VC]), [true, 1]); await W('show'); await wait(200); a.deepEqual(await pg.evaluate(() => [document.hidden, VC]), [false, 2]); step('지금 공개판 화면: 숨기면 숨은 것으로 앎 · 껐다 켜도 열쇠가 그대로');
    console.log('desk OK ' + n);
  } catch (e) { try { if (SHOT) await app.windows()[0].screenshot({ path: path.join(SHOT, 'fail_desk.png') }); } catch (x) { } console.error('✗', e); process.exitCode = 1; }
  clearTimeout(timer); await app.close().catch(() => { }); srv.close(); try { fs.rmSync(data, { recursive: true, force: true }); } catch (e) { } process.exit();
})();
