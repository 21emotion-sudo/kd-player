// 시험용 가짜 서버: 저장소의 공개판 화면 + tools/guide 의 견본 자료. 실제 서버에는 아무것도 보내지 않음
const http = require('http'), fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..'), ROOT = path.join(APP, '..'), FX = path.join(ROOT, 'tools/guide/fixtures');
const MP3 = fs.readFileSync(path.join(FX, 'day001.mp3')), V = JSON.parse(fs.readFileSync(path.join(FX, 'sample-vocab.json'))), KD = JSON.parse(fs.readFileSync(path.join(FX, 'sample-kd.json')));
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const F = (id, name) => ({ id, name, size: MP3.length, mod: 5, mime: 'audio/mpeg' }), EM = 'tester@example.com';
const ME = { email: EM, paid: true, ai: 30, adv: false, plan: 'paid', maxDay: 0, exp: '2027-03-31', role: 'pmc', disc: ['arch'], nd: 1, ndisc: 1, hero: null, lapsed: false, start: '', pace: false, next: '', top: 3, lock: '', voice: '' };
const seen = [];
function api(p, more) {
  seen.push(p.fn); if (more && more[p.fn]) return more[p.fn](p);
  if (p.fn === 'cfg') return { auth: true, gid: 'test-client', gidD: '123-test.apps.googleusercontent.com', v: '5.19.15', kk: '' };
  if (p.fn === 'code') return { member: true };
  if (p.fn === 'login') { if (p.type === 'code' && p.code === '123456') return { t: 'TOK', email: EM, name: '시험' }; throw new Error('코드가 맞지 않습니다'); }
  if (p.fn === 'lib') return { me: ME, at: 1, ask: true, faces: [], ko: [], folders: [{ key: 'continuous', label: '중급', files: [1, 2, 3].map(n => F('D' + n, `Airport_Diaries_Day00${n}_continuous.mp3`)) }, { key: 'compc', label: '모음', files: [] }, { key: 'adv', label: '상급', files: [] }] };
  if (p.fn === 'chunk') return MP3.subarray(+p.s, +p.s + +p.n).toString('base64');
  if (p.fn === 'vocab') return { v: 'guide', free: false, start: '', hero: null, freeWords: 0, freeWdays: 0, freeKd: 30, items: V.items, kd: KD, counts: V.counts, source: V.source };
  if (p.fn === 'ai') return { max: 30, used: 0, left: 30, server: true };
  throw new Error('n/a ' + p.fn);
}
/** fix(파일, 글) → 고친 글 (WEB.md 의 고칠 곳을 넣어 볼 때) */
const serve = (port, fix) => {
  return http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT)) return r.writeHead(403).end();
    fs.readFile(f, (e, d) => e ? r.writeHead(404).end() : r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream' })
      .end(fix && /\.(html|js)$/.test(f) ? fix(p.slice(1), d.toString()) : d));
  }).listen(port, '127.0.0.1');
};
/** 창이 부르는 것을 가로챔: 앱 서버는 가짜로 답하고 그 밖의 바깥 주소는 막음 */
const net = (app, blocked, more) => app.context().route(u => u.hostname !== '127.0.0.1', rt => {
    const rq = rt.request(), u = new URL(rq.url()); if (u.hostname !== 'script.google.com') { blocked.add(u.hostname); return rt.abort(); }
    let p = Object.fromEntries(u.searchParams); if (rq.method() === 'POST') try { p = { ...p, ...JSON.parse(rq.postData() || '{}') }; } catch (e) { }
    let o; try { o = { ok: true, r: api(p, more) }; } catch (e) { o = { ok: false, e: e.message }; } rt.fulfill({ contentType: 'application/json', body: JSON.stringify(o) });
});
const root = process.getuid && process.getuid() === 0;
module.exports = { serve, net, seen, EM, args: [...(root ? ['--no-sandbox'] : []), '--use-fake-device-for-media-stream', APP] };
