// 시험판 확인: 이 저장소의 공개판 화면 + 가짜 서버(tools/guide 의 견본 자료)로 로그인 → 다이어리 재생까지. 실제 서버에는 아무것도 보내지 않음.
//   xvfb-run -a node test/smoke.cjs [사진 폴더]
const { _electron } = require('playwright'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert/strict');
const APP = path.join(__dirname, '..'), ROOT = path.join(APP, '..'), FX = path.join(ROOT, 'tools/guide/fixtures'), SHOT = process.argv[2] || '', PORT = 8797;
const MP3 = fs.readFileSync(path.join(FX, 'day001.mp3')), V = JSON.parse(fs.readFileSync(path.join(FX, 'sample-vocab.json'))), KD = JSON.parse(fs.readFileSync(path.join(FX, 'sample-kd.json')));
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const F = (id, name) => ({ id, name, size: MP3.length, mod: 5, mime: 'audio/mpeg' }), EM = 'tester@example.com';
const ME = { email: EM, paid: true, ai: 30, adv: false, plan: 'paid', maxDay: 0, exp: '2027-03-31', role: 'pmc', disc: ['arch'], nd: 1, ndisc: 1, hero: null, lapsed: false, start: '', pace: false, next: '', top: 3, lock: '', voice: '' };
const seen = [];
function api(p) {
  seen.push(p.fn);
  if (p.fn === 'cfg') return { auth: true, gid: 'test-client', v: '5.19.15', kk: '' };
  if (p.fn === 'code') return { member: true };
  if (p.fn === 'login') { if (p.type === 'code' && p.code === '123456') return { t: 'TOK', email: EM, name: '시험' }; throw new Error('코드가 맞지 않습니다'); }
  if (p.fn === 'lib') return { me: ME, at: 1, ask: true, faces: [], ko: [], folders: [{ key: 'continuous', label: '중급', files: [1, 2, 3].map(n => F('D' + n, `Airport_Diaries_Day00${n}_continuous.mp3`)) }, { key: 'compc', label: '모음', files: [] }, { key: 'adv', label: '상급', files: [] }] };
  if (p.fn === 'chunk') return MP3.subarray(+p.s, +p.s + +p.n).toString('base64');
  if (p.fn === 'vocab') return { v: 'guide', free: false, start: '', hero: null, freeWords: 0, freeWdays: 0, freeKd: 30, items: V.items, kd: KD, counts: V.counts, source: V.source };
  if (p.fn === 'ai') return { max: 30, used: 0, left: 30, server: true };
  throw new Error('n/a ' + p.fn);
}
(async () => {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT)) return r.writeHead(403).end();
    fs.readFile(f, (e, d) => e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' }).end(d));
  }).listen(PORT, '127.0.0.1');
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mnm-')), HOME = `http://127.0.0.1:${PORT}/`, blocked = new Set();
  const boot = () => _electron.launch({ executablePath: require('electron'), args: [...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : []), '--use-fake-device-for-media-stream', APP], env: { ...process.env, MNM_URL: HOME, MNM_DATA: data } });
  let app = await boot(); const ok = [], step = s => { ok.push(s); console.log('  ✓ ' + s); };
  const net = async a => a.context().route(u => u.hostname !== '127.0.0.1', rt => {
    const rq = rt.request(), u = new URL(rq.url()); if (u.hostname !== 'script.google.com') { blocked.add(u.hostname); return rt.abort(); }
    let p = Object.fromEntries(u.searchParams); if (rq.method() === 'POST') try { p = { ...p, ...JSON.parse(rq.postData() || '{}') }; } catch (e) { }
    let o; try { o = { ok: true, r: api(p) }; } catch (e) { o = { ok: false, e: e.message }; } rt.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
  });
  const timer = setTimeout(() => { console.error('✗ 90초 넘음'); process.exit(1); }, 90000);
  try {
    await net(app); let pg = await app.firstWindow(); const errs = []; pg.on('pageerror', e => errs.push(e.message));
    await pg.reload(); const snap = async n => { if (SHOT) await pg.screenshot({ path: path.join(SHOT, n + '.png') }); };
    await pg.evaluate(() => { localStorage.setItem('kdp.tut', '1'); localStorage.setItem('kdp.pn0102', '1'); localStorage.setItem('kdp.pn0110', '1'); });
    await pg.waitForSelector('#gate.show #gEmail', { timeout: 20000 }); await pg.waitForTimeout(800); await snap('1_login'); step('로그인 화면');
    assert.deepEqual(await pg.evaluate(() => [typeof require, typeof process, !!window.KDP_DESKTOP, typeof (window.SpeechRecognition || window.webkitSpeechRecognition), getComputedStyle(document.querySelector('#gGoogle')).display]), ['undefined', 'undefined', true, 'undefined', 'none']); step('화면 코드에 컴퓨터 기능 없음 · 구글 단추 숨김');
    await pg.fill('#gEmail', EM); await pg.click('#gSend'); await pg.waitForSelector('#gCodeRow', { state: 'visible' });
    await pg.fill('#gCode', '000000'); await pg.click('#gOk'); await pg.waitForFunction(() => /맞지/.test(document.querySelector('#gate').textContent)); step('틀린 코드는 거절');
    await pg.fill('#gCode', '123456'); await pg.click('#gOk'); await pg.waitForFunction(() => !document.querySelector('#gate').classList.contains('show')); step('메일 코드로 로그인');
    await pg.waitForFunction(() => LIB && !syncing, null, { timeout: 20000 }); await pg.waitForTimeout(800);
    await pg.getByText('건너뛰기', { exact: true }).first().click(); await pg.waitForTimeout(1500); await snap('2_home'); step('처음 설정 건너뛰고 첫 화면');
    await pg.evaluate(() => { setMode('diary'); return openTrack(fileById('D1'), { play: false }); }); await pg.waitForTimeout(500); await pg.click('#bPlay');
    await pg.waitForFunction(() => !au.paused && au.currentTime > 2 && document.querySelectorAll('#lyrIn .b').length > 3, null, { timeout: 20000 }); await snap('3_diary'); step('다이어리 소리 재생 · 대본 표시');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize()); const t0 = await pg.evaluate(() => au.currentTime); /* 문장 사이에는 따라 말하는 쉼이 있어 잠깐 멈춤 → 앞으로 나아가는지만 봄 */ await pg.waitForFunction(t => au.currentTime > t + 3, t0, { timeout: 15000, polling: 250 });
    assert.ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized() || process.platform === 'linux')); step('창을 내려도 계속 재생');
    const rtc = await pg.evaluate(async () => { const s = await navigator.mediaDevices.getUserMedia({ audio: true }), a = new RTCPeerConnection(), b = new RTCPeerConnection(); a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate); b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate);
      const got = new Promise(r => { b.ontrack = () => r(1); }); s.getTracks().forEach(t => a.addTrack(t, s)); await a.setLocalDescription(await a.createOffer()); await b.setRemoteDescription(a.localDescription); await b.setLocalDescription(await b.createAnswer()); await a.setRemoteDescription(b.localDescription); await got;
      for (let i = 0; i < 40 && b.connectionState !== 'connected'; i++) await new Promise(r => setTimeout(r, 100)); const mr = new MediaRecorder(s), n = await new Promise(r => { mr.ondataavailable = e => r(e.data.size); mr.start(); setTimeout(() => mr.stop(), 600); }); const st = b.connectionState; s.getTracks().forEach(t => t.stop()); a.close(); b.close(); return [st, n > 0]; });
    assert.deepEqual(rtc, ['connected', true]); step('마이크 · 녹음 · 전화 부품(가짜 마이크, 앱 안에서 양쪽 연결)');
    const geo = await pg.evaluate(() => new Promise(r => navigator.geolocation.getCurrentPosition(() => r('ok'), e => r(e.code)))); assert.equal(geo, 1); step('위치는 막힘');
    await app.evaluate(({ shell }) => { global.__o = []; shell.openExternal = u => { global.__o.push(u); return Promise.resolve(); }; });
    await pg.evaluate(() => { window.open('https://example.com/a'); window.open('file:///etc/passwd'); location.href = 'https://example.com/b'; }); await new Promise(r => setTimeout(r, 800));
    assert.deepEqual(await app.evaluate(() => global.__o), ['https://example.com/a', 'https://example.com/b']); assert.ok(pg.url().startsWith(HOME)); step('바깥 링크는 기본 브라우저로 · file: 은 막힘');
    if (process.platform === 'win32') { const v = await app.evaluate(async ({ safeStorage, Notification }) => { const e = await safeStorage.encryptStringAsync('열쇠'), d = await safeStorage.decryptStringAsync(e); return [await safeStorage.isAsyncEncryptionAvailable(), (d.result || d) === '열쇠', !e.toString('utf8').includes('열쇠'), Notification.isSupported()]; }); assert.deepEqual(v, [true, true, true, true]); step('윈도우 보관함으로 잠그고 풀기 · 윈도우 알림 쓸 수 있음'); }
    await app.close(); app = await boot(); await net(app); pg = await app.firstWindow(); await pg.waitForFunction(() => typeof AUTH !== 'undefined' && AUTH.t === 'TOK' && !document.querySelector('#gate').classList.contains('show'), null, { timeout: 20000 }); step('껐다 켜도 로그인 유지');
    assert.deepEqual(errs, []); step('화면 오류 없음');
    console.log(`smoke OK ${ok.length} · 막은 바깥 주소: ${[...blocked].join(', ') || '없음'}`);
  } catch (e) { try { const pg = app.windows()[0]; if (SHOT) await pg.screenshot({ path: path.join(SHOT, 'fail.png') }); console.error(await pg.evaluate(() => JSON.stringify({ lib: !!LIB, sync: !!syncing, mode: MODE, p: au.paused, t: au.currentTime, rs: au.readyState, err: au.error && au.error.message, b: document.querySelectorAll('#lyrIn .b').length, cur: !!cur }))); } catch (x) { }
    console.error('✗', e.message, '\n부른 서버 기능:', seen.join(',')); process.exitCode = 1; }
  clearTimeout(timer); await app.close().catch(() => { }); srv.close(); try { fs.rmSync(data, { recursive: true, force: true }); } catch (e) { } process.exit();
})();
