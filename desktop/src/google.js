// 구글 로그인: PC 의 기본 브라우저에서 로그인하고, 끝나면 이 컴퓨터 안의 주소(127.0.0.1)로 돌아옴 (구글의 데스크톱 앱 방식 · PKCE).
// 앱은 일회용 code 까지만 받음. 구글 증표로 바꾸는 일은 로그인 서버가 하므로 비밀 값이 앱에 들어가지 않음 (WEB.md)
const http = require('http'), crypto = require('crypto');
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth', WAIT = 5 * 60000;
const okId = v => typeof v === 'string' && /^[\w-]{6,100}\.apps\.googleusercontent\.com$/.test(v);
const rnd = () => crypto.randomBytes(32).toString('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const page = t => `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>말앤말</title><style>body{background:#F6F7F9;color:#172B43}@media(prefers-color-scheme:dark){body{background:#111D2D;color:#EEF2F7}}</style><body style="margin:0;min-height:100vh;display:grid;place-items:center;font:18px/1.6 'Malgun Gothic','Apple SD Gothic Neo',sans-serif;text-align:center"><p>${t}</p></body></html>`;
let stop = null;
/** → { code, ver, nonce, ru } 또는 { e: 'cancel' | 'fail' }. 다시 누르면 앞의 것은 cancel */
function signIn(clientId, open, wait = WAIT) {
  if (stop) stop({ e: 'cancel' });
  if (!okId(clientId)) return Promise.resolve({ e: 'fail' });
  return new Promise(done => {
    const ver = rnd(), state = rnd(), nonce = rnd(); let ru = '', host = '', fin = 0, t = 0;
    const end = r => { if (fin) return; fin = 1; clearTimeout(t); if (stop === end) stop = null; srv.close(); setTimeout(() => srv.closeAllConnections(), 500); done(r); };
    const srv = http.createServer((q, r) => {
      const say = (n, m) => r.writeHead(n, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' }).end(page(m));
      let u; try { u = new URL(q.url, ru); } catch (e) { return say(400, '잘못된 주소예요.'); }
      // 다른 곳에서 보낸 것은 무시하고 계속 기다림
      if (q.method !== 'GET' || q.headers.host !== host || u.pathname !== '/' || !same(u.searchParams.get('state') || '', state)) return say(404, '이 창은 닫아도 돼요.');
      const code = u.searchParams.get('code') || '', err = u.searchParams.get('error');
      if (err || !/^[\w\-./~%+=]{10,1000}$/.test(code)) { say(200, '로그인하지 않았어요.<br>이 창을 닫고 말앤말에서 다시 눌러 주세요.'); return end({ e: err === 'access_denied' ? 'cancel' : 'fail' }); }
      say(200, '구글 확인이 끝났어요.<br>이 창을 닫고 말앤말로 돌아가 주세요.'); end({ code, ver, nonce, ru });
    });
    stop = end; srv.on('error', () => end({ e: 'fail' }));
    srv.listen(0, '127.0.0.1', () => {
      if (fin) return srv.close();
      host = '127.0.0.1:' + srv.address().port; ru = 'http://' + host; t = setTimeout(() => end({ e: 'cancel' }), wait);
      const u = new URL(AUTH); u.search = new URLSearchParams({ client_id: clientId, redirect_uri: ru, response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: crypto.createHash('sha256').update(ver).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account', hl: 'ko' });
      Promise.resolve().then(() => open(u.href)).catch(() => end({ e: 'fail' }));
    });
  });
}
module.exports = { signIn, okId };
