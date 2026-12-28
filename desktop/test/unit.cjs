// 구글 로그인 길과 열쇠 보관 확인 (화면 없이): node test/unit.cjs
const a = require('assert/strict'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { signIn, okId } = require('../src/google'), ID = '123-abc.apps.googleusercontent.com';
const get = (u, h = {}, method = 'GET') => new Promise((ok, no) => http.request(u, { headers: h, method }, r => { let b = ''; r.on('data', d => b += d).on('end', () => ok({ s: r.statusCode, b })); }).on('error', no).end());
(async () => {
  a.ok(okId(ID)); for (const x of ['', 'x', ID + '/', 'a b.apps.googleusercontent.com', null]) a.ok(!okId(x));
  a.deepEqual(await signIn('나쁜 번호', () => a.fail()), { e: 'fail' });
  let u; const open = x => { u = new URL(x); }, until = async () => { u = null; for (let i = 0; i < 100 && !u; i++) await new Promise(r => setTimeout(r, 10)); return u.searchParams; };
  let p = signIn(ID, open), q = await until(); const ru = q.get('redirect_uri');
  a.equal(u.origin, 'https://accounts.google.com'); a.match(ru, /^http:\/\/127\.0\.0\.1:\d+$/); a.equal(q.get('code_challenge_method'), 'S256'); a.equal(q.get('client_id'), ID);
  const st = q.get('state'), C = '4/0AbCdEf-ghij_klmn';
  a.equal((await get(`${ru}/?code=${C}&state=wrong`)).s, 404); a.equal((await get(`${ru}/?code=${C}`)).s, 404); a.equal((await get(`${ru}/x?code=${C}&state=${st}`)).s, 404);
  a.equal((await get(`${ru}/?code=${C}&state=${st}`, { host: 'evil.example' })).s, 404); a.equal((await get(`${ru}/?code=${C}&state=${st}`, {}, 'POST')).s, 404);
  const ok = await get(`${ru}/?code=${encodeURIComponent(C)}&state=${st}`); a.equal(ok.s, 200); a.ok(!ok.b.includes(C)); const r = await p;
  a.deepEqual([r.code, r.ru, r.nonce], [C, ru, q.get('nonce')]); a.equal(crypto.createHash('sha256').update(r.ver).digest('base64url'), q.get('code_challenge')); a.ok(r.ver.length >= 43);
  await new Promise(x => setTimeout(x, 600)); await a.rejects(get(ru));   // 끝나면 닫힘
  p = signIn(ID, open); q = await until(); await get(`${q.get('redirect_uri')}/?error=access_denied&state=${q.get('state')}`); a.deepEqual(await p, { e: 'cancel' });
  p = signIn(ID, open); await until(); const p2 = signIn(ID, open, 300); a.deepEqual(await p, { e: 'cancel' }); a.deepEqual(await p2, { e: 'cancel' });   // 다시 누름 · 시간 넘음
  a.deepEqual(await signIn(ID, () => Promise.reject(new Error('x'))), { e: 'fail' });
  console.log('google OK');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mnk-')), M = crypto.randomBytes(32), x = b => Buffer.from(b.map((v, i) => v ^ M[i % 32])); let on = true;
  const box = { available: async () => on, lock: async t => x(Buffer.from(t)), open: async b => x(b).toString() }, k = require('../src/keys')(path.join(dir, 'keys'), box), id = 'mnv' + 'ab'.repeat(16), id2 = 'mnv' + 'cd'.repeat(16), T = crypto.randomBytes(32).toString('base64');
  a.deepEqual(await k.list(), []); await a.rejects(k.wrap(id, T), { code: 'NO_KEY' }); await k.make(id); await k.make(id2); await a.rejects(k.make(id));
  const w = await k.wrap(id, T); a.equal(await k.unwrap(id, w), T); a.notEqual(await k.wrap(id, T), w); await a.rejects(k.unwrap(id2, w)); const bad = Buffer.from(w, 'base64'); bad[20] ^= 1; await a.rejects(k.unwrap(id, bad.toString('base64')));
  a.deepEqual((await k.list()).sort(), [id, id2].sort()); for (const v of ['../x', 'mnv..', 'mnb' + 'ab'.repeat(16), '', null]) { await a.rejects(k.make(v), { code: 'BAD_ID' }); await a.rejects(k.drop(v), { code: 'BAD_ID' }); }
  // 보관함이 풀지 못하거나 꺼져 있으면: '잃어버림(NO_KEY)'이라고 하지 않고, 열쇠 파일을 지우거나 새로 만들지 않음
  const was = fs.readFileSync(path.join(dir, 'keys', id)), op = box.open; for (const f of [async () => { throw new Error('dpapi'); }, async () => '', async () => 'AAAA']) { box.open = f; await a.rejects(k.unwrap(id, w), e => e.code !== 'NO_KEY'); await a.rejects(k.wrap(id, T), e => e.code !== 'NO_KEY'); }
  a.deepEqual(fs.readFileSync(path.join(dir, 'keys', id)), was); a.equal((await k.list()).length, 2); box.open = op; a.equal(await k.unwrap(id, w), T);
  await k.drop(id); await k.drop(id); await a.rejects(k.unwrap(id, w), { code: 'NO_KEY' }); on = false; a.equal(await k.available(), false); await a.rejects(k.make(id));
  fs.rmSync(dir, { recursive: true }); console.log('keys OK');
})().catch(e => { console.error('✗', e); process.exit(1); });
