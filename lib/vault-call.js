/* 말앤말 1:1 음성 통화 (lib/vault-call.js) · 0.1.0
   - 소리는 브라우저 기본 통화 기술(WebRTC)로 기기와 기기 사이에서 잠겨 감 (DTLS-SRTP). 연결 도우미 서버를 거쳐도 내용은 못 들음
   - 걸기·받기 신호(연결 정보와 잠금 지문)는 자료함이 글처럼 받는 사람 공개 열쇠로 싸서 보냄 → 서버가 바꿔치기할 수 없음
   - 이 파일은 자료함(lib/vault.js)을 고치지 않음. 자료함이 VaultCall.attach(api) 로 창구를 넘겨주고, 받은 신호를 VaultCall.signal() 로 넘김
   api = {
     send(k, sig, ring) → Promise   잠가서 보내기 (ring: 앱이 닫힌 상대에게 알림이 가게)
     name(k) → '상대 이름'
     ok(k) → true/false               지금 이 방에서 걸 수 있는지 (1:1 · 친구 확인됨)
     note(k, text) → Promise          이 기기 대화방에만 남는 한 줄 (부재중 전화 · 통화 시간)
     now() → 서버 기준 지금 시각(ms) · ice() → Promise<iceServers> (없으면 아래 설정값 → 그것도 없으면 무료 STUN 만)
   }
   0.2.0 연결 도우미(TURN) 출입증: 앱이 설정값 하나만 두면 됨 (자료함 파일은 그대로)
     window.MNM_CALL = { iceUrl: 'https://api.malnmal.com/turn', token: () => 로그인 열쇠 }
     → POST { t } · 답 { ok, r: { ice: [iceServers], ttl: 초, max?: 분, lim?: 'off'|'day'|'all'|'err' } } · 출입증은 끝나기 1분 전까지 다시 씀
     lim 이 'day'·'all'(하루 횟수 참)이거나 ttl 이 0 이면 그날은 다시 받으러 가지 않음 · 'off'·'err' 는 ttl 뒤 다시 (출입증 한 번 = 하루 횟수 1)
   통화 한 통은 최대 max 분 (기본 180분 · 끝나기 5분 전에 알림) · 오너 결정 2026-12-26 */
(() => {
  if (window.VaultCall) return;
  const VER = '0.5.3', RING = 45000, ICE_WAIT = 3000, ICE_FAST = 2000, GONE = 30000, RE_EVERY = 8000, SDP_MAX = 20000, WARN = 300000;
  let MAX_CALL = 10800000;   /* 서버가 max(분)를 주면 그 값 · 앱 서버 1.4.0 은 180 */
  const ICE0 = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  let api = null, cur = null, ac = null, seen = new Map(), iceC = null, last = '';
  const te = new TextEncoder(), hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const now = () => (api && api.now ? api.now() : Date.now()), nameOf = k => (api && api.name && api.name(k)) || '상대';
  const okId = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v), okSdp = v => typeof v === 'string' && v.length > 20 && v.length < SDP_MAX && /^v=0\r?\n/.test(v);
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  /* ---------- 소리: 울림 · 거는 소리 (화면을 한 번 누른 뒤부터 낼 수 있음 · 아이폰 규칙) ---------- */
  const unlock = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { } };
  ['pointerdown', 'touchend', 'keydown'].forEach(t => document.addEventListener(t, unlock, { capture: true, passive: true }));
  function tone(kind) {
    let on = 1, t = 0; const beep = () => {
      if (!on) return; try { unlock(); if (ac && ac.state === 'running') { const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime, f = kind === 'in' ? [880, 660] : [440, 440];
        o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0, s);
        for (let i = 0; i < 2; i++) { o.frequency.setValueAtTime(f[i], s + i * 0.45); g.gain.linearRampToValueAtTime(kind === 'in' ? 0.25 : 0.12, s + i * 0.45 + 0.02); g.gain.linearRampToValueAtTime(0, s + i * 0.45 + 0.4); }
        o.start(s); o.stop(s + 1); } } catch (e) { }
      if (kind === 'in' && navigator.vibrate) try { navigator.vibrate([400, 200, 400]); } catch (e) { }
      t = setTimeout(beep, kind === 'in' ? 2000 : 3000);
    }; beep(); return () => { on = 0; clearTimeout(t); if (navigator.vibrate) try { navigator.vibrate(0); } catch (e) { } };
  }

  /* ---------- 화면 (오너 시안 2026-12-26: 짙은 파랑 + 아래 공항 그림 · 큰 얼굴 · 방 이름 · 잠금 상자 · 소리 막대) ---------- */
  const BASE = (() => { try { return new URL('../', document.currentScript.src).href; } catch (e) { return ''; } })();
  const SVG = {
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    tel: '<path d="M6.5 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.2 6.2l1.3-2 4 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" fill="currentColor" stroke="none"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    micX: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16"/>',
    spk: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="#f5b83d" stroke="none"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" stroke="#f5b83d"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
  }, ico = (n, cls) => `<svg class="${cls || 'ic'}" viewBox="0 0 24 24" aria-hidden="true">${SVG[n]}</svg>`;
  const CSS = `.mnc{position:fixed;inset:0;z-index:2147483000;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;overflow:hidden;
padding:max(40px,calc(var(--safe-t,env(safe-area-inset-top,0px)) + 24px)) 24px max(24px,calc(var(--safe-b,env(safe-area-inset-bottom,0px)) + 18px));font:16px/1.5 system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;
background:linear-gradient(180deg,#040A22 0%,#081638 50%,#0A1636 100%)}
.mnc>canvas.sky{position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none}.mnc>:not(canvas){position:relative;z-index:1}
.mnc svg{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.mnc .top{display:flex;flex-direction:column;align-items:center;width:100%;max-width:420px}
.mnc .fc{width:112px;height:112px;border-radius:50%;border:4px solid #fff;background:#dfe8f7 center/cover no-repeat;box-shadow:0 8px 30px rgba(0,0,0,.25)}
.mnc .who{font-size:34px;font-weight:800;margin-top:18px;line-height:1.2;word-break:keep-all;max-width:100%;overflow:hidden;text-overflow:ellipsis}.mnc .st{font-size:19px;opacity:.92;margin-top:8px;min-height:1.5em;font-variant-numeric:tabular-nums}
.mnc .pv{display:block;font-size:12.5px;color:#EAF1FF;margin-top:6px;text-shadow:0 1px 3px rgba(0,0,40,.6)}.mnc .lk1.g,.mnc .bx .g{color:#7CF0AE}.mnc .lk1.g{margin-top:6px}.mnc .lk1{font-size:14px;opacity:.9;margin-top:18px;display:flex;align-items:center;gap:6px;justify-content:center}.mnc .lk1 svg,.mnc .bx b svg{width:17px;height:17px;flex:none}
.mnc .bx{margin-top:22px;border:1.5px solid rgba(255,255,255,.35);border-radius:20px;padding:12px 18px;background:rgba(255,255,255,.06);font-size:14px;line-height:1.6;width:100%;box-sizing:border-box}.mnc .bx b{font-size:17px;display:flex;align-items:center;justify-content:center;gap:6px}.mnc .bx span{display:block;opacity:.9}.mnc .sas{letter-spacing:.02em}
.mnc .bars{display:flex;gap:7px;align-items:center;justify-content:center;height:60px;margin-top:26px}.mnc .bars i{width:7px;height:12px;border-radius:4px;background:linear-gradient(180deg,#9cc3ff,#4f8cff);box-shadow:0 0 12px rgba(120,170,255,.8);transition:height .08s linear}
.mnc .bot{width:100%;max-width:420px}.mnc .bt{display:flex;justify-content:space-around;align-items:flex-start}.mnc .bt label{display:flex;flex-direction:column;align-items:center;gap:10px;font-size:15px;font-weight:600;min-width:88px}
.mnc button{width:78px;height:78px;border-radius:50%;border:0;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;-webkit-tap-highlight-color:transparent}.mnc button svg{width:34px;height:34px}.mnc button:active{transform:scale(.95)}
.mnc .no{background:#ef4444;box-shadow:0 6px 18px rgba(239,68,68,.4)}.mnc .yes{background:#22c55e;box-shadow:0 6px 18px rgba(34,197,94,.4)}.mnc .yes svg{width:36px;height:36px}.mnc .mu{background:rgba(255,255,255,.18);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}.mnc .mu[aria-pressed=true]{background:#fff;color:#14408f}
.mnc .tip{font-size:13px;opacity:.85;margin-top:22px;display:flex;gap:8px;align-items:flex-start;justify-content:center;text-align:left;word-break:keep-all}.mnc .tip svg{width:18px;height:18px;flex:none;margin-top:2px}.mnc .help{margin-top:16px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.3);border-radius:16px;padding:12px 16px;font-size:15px;line-height:1.6;text-align:left;word-break:keep-all;width:100%;box-sizing:border-box}.mnc .help .cd{display:block;margin-top:6px;font-size:12px;opacity:.65}.mnc .say{font-size:13px;margin-top:14px;min-height:1.3em;opacity:.9}
@media (max-height:800px){.mnc .fc{width:96px;height:96px}.mnc .who{font-size:30px;margin-top:12px}.mnc .bx{margin-top:14px;padding:10px 14px;font-size:13px;line-height:1.5}.mnc .bx b{font-size:16px}.mnc .bars{margin-top:12px;height:40px}.mnc .tip{margin-top:12px}.mnc .lk1{margin-top:12px}}
@media (max-height:640px){.mnc .fc{width:84px;height:84px}.mnc .who{font-size:28px;margin-top:10px}.mnc .bx{margin-top:14px}.mnc .bars{margin-top:12px;height:44px}.mnc button{width:66px;height:66px}}`;
  function ui() {
    if (!document.getElementById('mnc-css')) { const s = document.createElement('style'); s.id = 'mnc-css'; s.textContent = CSS; document.head.appendChild(s); }
    const d = document.createElement('div'); d.className = 'mnc'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', '음성 통화');
    try { sky(d); } catch (e) { }
    d.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) act(b.dataset.c); }); document.body.appendChild(d); return d;
  }
  /* 0.5.2 오너 시안: 밤 공항 (받기 화면과 같은 그림) · 활주로 불빛 · 물에 비친 빛 · 관제탑 빨간 불 깜박 · 비행기가 천천히 지나감
     움직이지 않는 부분은 한 번만 그려 두고(크기 바뀔 때만 다시), 매번은 비행기 · 탑 불빛만 · 화면이 닫히면 멈춤 */
  function sky(d) {
    const cv = document.createElement('canvas'); cv.className = 'sky'; cv.setAttribute('aria-hidden', 'true'); d._sky = cv; d.prepend(cv);
    const reduce = matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let bg = null, W = 0, H = 0, R = 1, last = 0;
    const rnd = seed => { let x = seed >>> 0 || 1; return () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; };
    const lg = (c, y0, y1, cols, st) => { const g = c.createLinearGradient(0, y0, 0, y1); cols.forEach((k, i) => g.addColorStop(st ? st[i] : i / (cols.length - 1), k)); return g; };
    const geo = () => { const hy = H * 0.74, th = Math.min(H * 0.075, W * 0.17); return { hy, th, x0: W * 0.06, x1: W * 0.76, tx: W * 0.87, sh: th * 2.4 }; };
    function draw0() {
      bg = document.createElement('canvas'); bg.width = W * R; bg.height = H * R; const c = bg.getContext('2d'); c.scale(R, R);
      const { hy, th, x0, x1, tx, sh } = geo(), u = Math.min(W, H);
      c.fillStyle = lg(c, 0, H, ['#040A22', '#081638', '#0A1636'], [0, .5, 1]); c.fillRect(0, 0, W, H);
      let g = c.createRadialGradient(W * 1.05, -H * .05, 0, W * 1.05, -H * .05, Math.max(W, H) * .55); g.addColorStop(0, 'rgba(58,123,255,.33)'); g.addColorStop(1, 'rgba(58,123,255,0)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = lg(c, hy - H * .3, hy, ['rgba(16,42,106,0)', 'rgba(35,83,184,.55)']); c.fillRect(0, hy - H * .3, W, H * .3);
      g = c.createRadialGradient(W * .45, hy, 0, W * .45, hy, W * .6); g.addColorStop(0, 'rgba(77,141,255,.35)'); g.addColorStop(1, 'rgba(77,141,255,0)'); c.fillStyle = g; c.fillRect(0, hy - H * .3, W, H * .3);
      const mount = (base, amp, col, seed) => { const q = rnd(seed), a1 = q() * 6, a2 = q() * 6; c.beginPath(); c.moveTo(0, base); for (let i = 0; i <= 40; i++) { const k = i / 40; c.lineTo(W * k, base - amp * (.45 + .3 * Math.sin(k * 5.3 + a1) + .25 * Math.sin(k * 11.7 + a2))); } c.lineTo(W, base); c.closePath(); c.fillStyle = col; c.fill(); };
      mount(hy, th * 1.5, '#12265E', 3); mount(hy, th * .9, '#0D1C4A', 11);
      const top = hy - th, roof = close => { c.beginPath(); c.moveTo(x0, hy - th * .25); c.bezierCurveTo(x0 + (x1 - x0) * .28, top - th * .1, x0 + (x1 - x0) * .66, top - th * .12, x1, hy - th * .4); if (close) { c.lineTo(x1, hy); c.lineTo(x0, hy); c.closePath(); } };
      roof(1); c.fillStyle = lg(c, top, hy, ['#16306E', '#0B1840']); c.fill();
      c.save(); roof(1); c.clip(); const wq = rnd(9), cw = Math.max(2, W * .011), rh = th * .16;
      for (let row = 0; row < 4; row++) { const yy = hy - th * .1 - (row + 1) * rh * 1.25; for (let x = x0 + cw; x < x1 - cw; x += cw * 1.6) { const k = wq(); if (k < .15) continue; const a = (110 + 145 * k) / 255; c.fillStyle = wq() < .2 ? `rgba(255,214,150,${a})` : `rgba(205,225,255,${a})`; c.fillRect(x, yy, cw, rh); } } c.restore();
      roof(1); c.fillStyle = lg(c, hy - th * .6, hy, ['rgba(77,141,255,0)', 'rgba(77,141,255,.4)']); c.fill();
      roof(0); c.strokeStyle = 'rgba(79,134,255,.45)'; c.lineWidth = Math.max(4, u * .014); c.stroke(); c.strokeStyle = '#B5D2FF'; c.lineWidth = Math.max(1.2, u * .004); c.stroke();
      const sw = Math.max(3, W * .016), cy0 = hy - sh, tw = Math.max(16, W * .06), ch = th * .45;
      c.fillStyle = '#1E3A7E'; c.fillRect(tx - sw / 2, cy0, sw, hy - cy0); c.fillStyle = '#1A3270'; c.fillRect(tx - tw * .38, cy0 - ch * .15, tw * .76, ch * .15);
      c.beginPath(); c.moveTo(tx - tw * .4, cy0 - ch * .15); c.lineTo(tx + tw * .4, cy0 - ch * .15); c.lineTo(tx + tw * .5, cy0 - ch); c.lineTo(tx - tw * .5, cy0 - ch); c.closePath(); c.fillStyle = '#20397A'; c.fill();
      c.fillStyle = '#DDEBFF'; c.fillRect(tx - tw * .44, cy0 - ch * .82, tw * .88, ch * .37); c.fillStyle = '#1A3270'; c.fillRect(tx - tw * .52, cy0 - ch * 1.2, tw * 1.04, ch * .2); c.fillRect(tx - sw * .12, cy0 - ch * 1.75, sw * .24, ch * .55);
      c.fillStyle = '#0A1638'; c.fillRect(0, hy, W, H * .012); const rd = rnd(5); for (let i = 0; i < 46; i++) { const x = W * (i / 46) + rd() * W * .01; c.fillStyle = rd() < .25 ? '#FFD27A' : '#E8F0FF'; c.beginPath(); c.arc(x, hy + H * .006, Math.max(1, u * .0035), 0, 7); c.fill(); }
      const wy = hy + H * .012, wl = H - wy; c.fillStyle = lg(c, wy, H, ['#0E2257', '#07102E']); c.fillRect(0, wy, W, wl); const rq = rnd(21), seg = Math.max(2, wl * .03);
      for (let x = W * .01; x < W; x += W * .011) { const term = x > x0 && x < x1, t2 = Math.abs(x - tx) < W * .02, k = rq(); if (!term && !t2 && k > .18) continue; if (term && k < .3) continue; const len = wl * (t2 ? .75 : term ? .35 + .35 * rq() : .2), wd = W * (.004 + .004 * rq()), warm = rq() < .2, p0 = rq() * 6.28;
        for (let y = 0; y < len; y += seg) { const f = 1 - y / len, a = .66 * f * f, dx = Math.sin(y * .09 + p0) * W * .004 * (.4 + y / len); c.fillStyle = warm ? `rgba(255,210,150,${a})` : `rgba(200,222,255,${a})`; c.fillRect(x + dx, wy + y, wd * (1 + .6 * y / len), seg * .7); } }
      c.fillStyle = lg(c, H * .86, H, ['rgba(10,22,54,0)', 'rgba(10,22,54,.9)']); c.fillRect(0, H * .86, W, H * .14);
    }
    function frame(t) {
      if (!d.isConnected) return; requestAnimationFrame(frame); if (t - last < 40) return; last = t;
      const w = d.clientWidth, h = d.clientHeight, r = Math.min(2, window.devicePixelRatio || 1); if (!w || !h) return;
      if (w !== W || h !== H || r !== R || !bg) { W = w; H = h; R = r; cv.width = W * R; cv.height = H * R; draw0(); }
      const c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(bg, 0, 0); c.scale(R, R);
      const { hy, th, tx, sh } = geo(), u = Math.min(W, H), s = reduce ? 0 : t / 1000;
      const on = reduce || (s % 1.6) < 0.8; c.fillStyle = on ? '#FF4A4A' : 'rgba(255,74,74,.25)'; c.beginPath(); c.arc(tx, hy - sh - th * .45 * 1.8, Math.max(2, u * .007), 0, 7); c.fill();
      if (on) { const g = c.createRadialGradient(tx, hy - sh - th * .81, 0, tx, hy - sh - th * .81, u * .03); g.addColorStop(0, 'rgba(255,74,74,.5)'); g.addColorStop(1, 'rgba(255,74,74,0)'); c.fillStyle = g; c.fillRect(tx - u * .03, hy - sh - th * .81 - u * .03, u * .06, u * .06); }
      const k = reduce ? .3 : (s / 28) % 1, px = -W * .15 + k * W * 1.3, py = hy - th * 2.6 - k * th * 1.2, pw = Math.max(26, W * .085);   // 비행기: 왼쪽 아래에서 오른쪽 위로 천천히
      c.save(); c.translate(px, py); c.rotate(-.12); c.fillStyle = 'rgba(232,240,255,.95)';
      c.beginPath(); c.ellipse(0, 0, pw * .5, pw * .07, 0, 0, 7); c.fill();
      c.beginPath(); c.moveTo(-pw * .05, 0); c.lineTo(-pw * .22, pw * .28); c.lineTo(-pw * .12, pw * .28); c.lineTo(pw * .1, 0); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(-pw * .4, 0); c.lineTo(-pw * .5, -pw * .17); c.lineTo(-pw * .42, -pw * .17); c.lineTo(-pw * .3, 0); c.closePath(); c.fill();
      c.fillStyle = (s % 1) < .15 ? '#FF6A6A' : 'rgba(255,106,106,0)'; c.beginPath(); c.arc(-pw * .17, pw * .27, Math.max(1.2, u * .003), 0, 7); c.fill(); c.restore();
    }
    requestAnimationFrame(frame);
  }
  /* 얼굴: 자료함이 주는 그림 주소만 (https · 같은 곳 · data:image) · 글자로 넣지 않고 style 로만 */
  const faceOf = k => { try { const u = api && api.face ? String(api.face(k) || '') : ''; return /^(https?:|data:image\/(png|jpe?g|webp|gif);)/.test(u) && !/["\\\n]/.test(u) ? u : ''; } catch (e) { return ''; } };
  const esc = t => String(t).replace(/[<>&"]/g, x => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[x]));
  const stOf = c => ({ err: c.why, out: '전화를 거는 중이에요…', in: c.help ? c.why : '음성 통화가 왔어요', conn: '연결하는 중이에요…', talk: clock(c.sec || 0) + (c.re ? ' · 연결을 다시 잇는 중…' : c.warn ? ' · 5분 뒤 끊겨요' : ''), end: c.why || '통화가 끝났어요' }[c.st]);
  function paint(c = cur) {
    if (!c || !c.ui) return; const talk = c.st === 'talk' || c.st === 'conn', shape = [c.st === 'talk' ? 'talk' : c.st, c.mute, c.spk, c.sas, c.say, c.help].join('|');
    if (c.shape === shape) { const e = c.ui.querySelector('.st'); if (e) e.textContent = stOf(c); return; } c.shape = shape;
    const btn = (k, cls, ic, t, pr) => `<label><button data-c="${k}" class="${cls}" aria-label="${t}"${pr != null ? ` aria-pressed="${pr}"` : ''}>${ico(ic)}</button>${t}</label>`;
    const bt = c.st === 'in' ? btn('no', 'no', 'x', '거절') + btn('yes', 'yes', 'tel', c.help ? '다시 받기' : '받기') : c.st === 'err' ? btn('close', 'mu', 'x', '닫기') + btn('retry', 'yes', 'tel', '다시 걸기') : c.st === 'end' ? '' : btn('mute', 'mu', c.mute ? 'micX' : 'mic', '내 소리 끄기', !!c.mute) + btn('spk', 'mu', 'spk', '스피커', !!c.spk) + btn('bye', 'no', 'x', '끊기');
    const lock = talk || (c.st === 'end' && c.t0) ? `<div class="bx">${'<b>' + ico('lock') + '두 사람만 들을 수 있게 잠근 통화</b>'}<span class="g">서버는 녹음 · 저장하지 않아요</span>${c.priv ? `<small class="pv">${PRIV}</small>` : ''}${c.sas ? `<span class="sas">확인 번호 ${c.sas} · 상대 화면과 같으면 안전해요</span>` : ''}</div>` : `<div class="lk1">${ico('lock')}두 사람만 들을 수 있게 잠근 통화</div><div class="lk1 g">서버는 녹음 · 저장하지 않아요</div>${c.priv ? `<small class="pv">${PRIV}</small>` : ''}`;
    c.ui.innerHTML = `<div class="top"><div class="fc"></div><div class="who">${esc(nameOf(c.k))}</div><div class="st" aria-live="polite">${esc(stOf(c))}</div>${lock}${c.help ? `<div class="help" role="alert">${esc(helpOf(c.help))}<small class="cd">확인용 코드: ${esc(c.code || '?')}</small></div>` : ''}${c.st === 'talk' ? '<div class="bars" aria-hidden="true">' + '<i></i>'.repeat(7) + '</div>' : ''}</div>
<div class="bot"><div class="bt">${bt}</div>${c.say ? `<div class="say" role="status">${esc(c.say)}</div>` : ''}${talk ? `<div class="tip">${ico('info')}<span>통화 중에는 이 화면을 켜 두세요.<br>다른 앱으로 가면 소리가 끊길 수 있어요.</span></div>` : ''}</div>`;
    if (c.ui._sky) c.ui.prepend(c.ui._sky);
    const f = faceOf(c.k), fc = c.ui.querySelector('.fc'); if (f && fc) fc.style.backgroundImage = `url("${f}")`;
    if (c.st === 'talk') bars(c);
  }
  /* 소리 막대: 상대 소리와 내 소리 중 큰 쪽 · 화면에만 (아무 데도 보내지 않음) */
  function bars(c) {
    if (c.anim) return; const meter = s => { try { if (!ac || !s || !s.getAudioTracks().length) return null; const a = ac.createAnalyser(); a.fftSize = 256; ac.createMediaStreamSource(s).connect(a); return a; } catch (e) { return null; } };
    c.anim = 1; let A = null, B = null, d = null; const W = [0.55, 0.8, 0.65, 1, 0.65, 0.8, 0.55];
    const step = () => {
      if (cur !== c || c.st !== 'talk') { c.anim = 0; return; } const L = c.ui && c.ui.querySelectorAll('.bars i'); if (!L || !L.length) { c.anim = 0; return; }
      if (!A && c.au && c.au.srcObject) A = meter(c.au.srcObject); if (!B && c.ms && !c.mute) B = meter(c.ms);
      let v = 0; for (const a of [A, B]) { if (!a || (a === B && c.mute)) continue; d = d || new Uint8Array(a.fftSize); a.getByteTimeDomainData(d); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x - 128)); v = Math.max(v, m / 128); }
      const t = Date.now() / 160; L.forEach((e, i) => { e.style.height = Math.round(12 + Math.min(1, v * 2.2) * 48 * W[i] * (0.75 + 0.25 * Math.sin(t + i))) + 'px'; });
      requestAnimationFrame(step);
    }; requestAnimationFrame(step);
  }
  /* 스피커: 소리 나가는 곳을 고를 수 있는 기기(안드로이드 크롬 · PC)만 바꿈. 아이폰 웹은 고를 수 없어 안내만 */
  /* 0.4.2 스토어 앱(안드로이드 1.0.12~): 휴대폰 쪽 통화 도우미 — '통화 중' 알림(화면이 꺼져도 안 끊김) · 스피커 · 귀에 대면 화면 끄기. 예전 앱·웹은 없음 */
  const nat = () => { try { const C = window.Capacitor; return C && C.isNativePlatform && C.isNativePlatform() && C.isPluginAvailable && C.isPluginAvailable('MnmCall') ? C.Plugins.MnmCall : null; } catch (e) { return null; } };
  /* 0.4.3 휴대폰 통화 도우미는 걸기·받기를 누른 순간(앱이 앞에 있을 때) 시작 — 상대가 받을 때 내가 다른 앱에 가 있어도 안 막힘 */
  function natBegin(c) { const N = nat(); if (!N || c.nb) return; c.nb = 1; N.begin({ name: nameOf(c.k) }).catch(() => { }); }
  async function speaker(c) {
    const au = c.au, say = t => { c.say = t; paint(c); clearTimeout(c.sayT); c.sayT = setTimeout(() => { if (c.say === t) { c.say = ''; paint(c); } }, 6000); };
    const N = nat(); if (N) { try { const r = await N.speaker({ on: !c.spk }); c.spk = r && r.on ? 1 : 0; paint(c); } catch (e) { say('스피커로 바꾸지 못했어요'); } return; }
    const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
    /* 0.4.0 아이폰은 고르는 기능이 있어 보여도 실제 소리 길(수화기 ↔ 스피커)은 웹에서 못 바꿈 → 눌린 것처럼 보이지 않게 안내만 */
    if (ios) { say('아이폰은 웹에서 스피커를 바꿀 수 없어요 · 제어 센터의 소리 출력 단추에서 골라 주세요'); return; }
    if (!au || !au.setSinkId || !navigator.mediaDevices.enumerateDevices) { say('이 기기에서는 휴대폰 소리 단추나 제어 센터에서 바꿔 주세요'); return; }
    try {
      const D = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput'), sp = D.find(d => /speaker|스피커/i.test(d.label) && d.deviceId !== 'default');
      if (!c.spk) { if (!sp) { say('따로 고를 스피커가 없어요 · 기기 소리 설정을 확인해 주세요'); return; } await Promise.race([au.setSinkId(sp.deviceId), new Promise((_, n) => setTimeout(() => n(new Error('t')), 3000))]); c.spk = 1; } else { await au.setSinkId(''); c.spk = 0; }
      paint(c);
    } catch (e) { say('스피커로 바꾸지 못했어요'); }
  }

  /* ---------- 통화 ---------- */
  const iceOk = L => Array.isArray(L) && L.length && L.length < 10 && L.every(x => x && (typeof x.urls === 'string' || Array.isArray(x.urls)) && [].concat(x.urls).every(u => /^(stun|turns?):/.test(u)));
  async function iceUrl() {
    const c = window.MNM_CALL; if (!c || typeof c.iceUrl !== 'string' || !(/^https:\/\//.test(c.iceUrl) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(c.iceUrl) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname))) return null;
    if (iceC && iceC.u === c.iceUrl && iceC.x > Date.now()) { limNow = iceC.lim; return iceC.L; }
    const ab = new AbortController(), t = setTimeout(() => ab.abort(), 4000);
    try {
      const r = await fetch(c.iceUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: typeof c.token === 'function' ? String(c.token() || '') : '' }), signal: ab.signal });
      const j = await r.json(); if (!j || !j.ok || !j.r) { limNow = 'http' + r.status + (j && j.e ? ':' + String(j.e).slice(0, 20) : ''); return null; } limNow = String(j.r.lim || 'ok').slice(0, 12); const L = iceOk(j.r.ice) ? j.r.ice : null;
      const mx = +j.r.max; if (mx >= 10 && mx <= 600) MAX_CALL = Math.round(mx) * 60000;
      const ttl = +j.r.ttl || 0, mid = new Date(); mid.setHours(24, 0, 0, 0);   /* 출입증이 없으면 오늘 밤 12시까지 다시 묻지 않음 */
      const day = j.r.lim === 'day' || j.r.lim === 'all';   /* 하루 횟수가 찬 날만 자정까지 · 'off'(열쇠 아직 없음) · 'err'(잠깐 오류)는 ttl 뒤 다시 */
      iceC = { u: c.iceUrl, L, lim: limNow, x: !day && ttl >= 120 ? Date.now() + (Math.min(86400, ttl) - 60) * 1000 : mid.getTime() }; return L;
    } catch (e) { limNow = ab.signal.aborted ? 'slow' : 'net'; return null; } finally { clearTimeout(t); }
  }
  let limNow = '';
  /* 연결 도우미를 못 받아도 통화는 시도함 (같은 망 · 집 와이파이는 대개 직접 이어짐) */
  async function iceList() { limNow = ''; try { const L = api && api.ice ? await api.ice() : await iceUrl(); return iceOk(L) ? L : ICE0; } catch (e) { return ICE0; } }
  const hasRelay = L => L.some(x => [].concat(x.urls).some(u => /^turns?:/.test(u)));
  /* 연결 실패 말: 통화 도우미가 없었으면 그 까닭을 확인용으로 붙임 */
  const failT = c => '연결하지 못했어요 · ' + (c.relay ? '인터넷 연결을 확인해 주세요' : `통화 도우미를 받지 못했어요 (확인용 코드: ${limNow || 'none'})`);
  /* 0.5.3 연결 빨리: 후보를 다 모을 때까지(길면 3초) 기다리던 것 → 중계(relay) 후보가 하나 생기면(중계가 없으면 바깥 주소 후보) 0.25초 뒤 바로 보냄 · 그래도 최대 2초 */
  const gathered = pc => new Promise(ok => {
    if (pc.iceGatheringState === 'complete') return ok(); let done = 0, q = 0; const end = () => { if (done) return; done = 1; clearTimeout(t); clearTimeout(q); ok(); }, t = setTimeout(end, ICE_FAST);
    const want = pc._relay ? 'relay' : 'srflx';
    pc.addEventListener('icecandidate', e => { const x = e.candidate && e.candidate.candidate; if (!x) return end(); if (!q && (x.includes(' typ ' + want) || (want === 'srflx' && x.includes(' typ relay')))) q = setTimeout(end, 250); });
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') end(); });
  });
  async function mic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) throw new Error('이 브라우저에서는 통화할 수 없어요');
    const get = a => navigator.mediaDevices.getUserMedia({ audio: a, video: false });
    try { return await get({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }); }
    catch (e) {
      const nm = e && e.name; if (nm !== 'NotAllowedError' && nm !== 'SecurityError') { try { return await get(true); } catch (z) { } }   /* 기기가 소리 다듬기를 못 하면 그냥 마이크로 한 번 더 */
      const kind = nm === 'NotReadableError' || nm === 'AbortError' ? 'busy' : nm === 'NotFoundError' || nm === 'OverconstrainedError' ? 'none' : 'perm';
      throw Object.assign(new Error({ perm: '마이크 허용이 꺼져 있어요', busy: '다른 앱이 마이크를 쓰고 있어요', none: '마이크를 찾을 수 없어요' }[kind]), { mic: kind, code: String(nm || (e && e.message) || '?').slice(0, 40) });
    }
  }
  /* 0.3.1 마이크를 못 쓸 때: 기기마다 '한 번만 바꾸면 다음부터 묻지 않는' 곳을 알려 줌 (웹은 권한을 스스로 켤 수 없음) */
  function helpOf(kind) {
    if (kind === 'busy') return '전화 · 녹음 · 영상 통화 중인 다른 앱을 끈 뒤 다시 해 주세요.';
    if (kind === 'none') return '이어폰이나 마이크 연결을 확인한 뒤 다시 해 주세요.';
    const ua = navigator.userAgent, ios = /iP(hone|ad|od)/.test(ua) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1), nat = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    if (nat) return '휴대폰 설정 → 애플리케이션 → 말앤말 → 권한 → 마이크 → \'허용\' 으로 바꿔 주세요.';
    const pwa = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    if (ios && pwa) return '홈 화면 앱은 사파리 설정과 따로 마이크 허락을 기억해요. 앱을 완전히 닫았다가 다시 열고, 마이크를 물어보면 \'허용\'을 눌러 주세요. 묻지 않고 또 막히면 사파리 창에서 말앤말을 열어 전화해 주세요. (홈 화면 아이콘을 지우면 이 기기에 둔 자료도 함께 지워질 수 있으니 지우지 마세요)';
    if (ios) return '아이폰 설정 → 앱 → Safari → 마이크 → \'허용\' 으로 한 번만 바꾸면 다음부터 묻지 않아요. 그다음 말앤말을 완전히 닫았다가 다시 열어 주세요. (물어볼 때 \'허용\'을 눌러도 돼요)';
    if (/Android/.test(ua)) return '주소창 옆 자물쇠(설정) → 권한 → 마이크 → \'허용\' 으로 바꿔 주세요.';
    return '주소창 왼쪽 아이콘 → 마이크 → \'허용\' 으로 바꾼 뒤 다시 해 주세요.';
  }
  /* 0.4.0 다시 잇기: 건 쪽이 새 길 찾기(ICE restart) 제안을 보내고, 받은 쪽은 건 쪽에 부탁만 함 (둘이 동시에 내지 않게) */
  const live = pc => pc && (pc.connectionState === 'connected' || /^(connected|completed)$/.test(pc.iceConnectionState));
  function reDone(c) { if (cur !== c || !c.re || !live(c.pc)) return false; c.re = 0; clearInterval(c.reT); clearTimeout(c.gone); paint(); return true; }
  function lost(c) {
    if (cur !== c || c.re) return; c.re = 1; paint();
    let first = 1; const go = () => { if (cur !== c || !c.re) return; if (!first && reDone(c)) return; first = 0; if (c.dir === 'out') reOffer(c); else send(c, 'rsq', { n: (c.n || 0) + 1 }).catch(() => { }); };
    go(); clearInterval(c.reT); c.reT = setInterval(go, RE_EVERY);
    clearTimeout(c.gone); c.gone = setTimeout(() => { if (cur === c && c.re) { send(c, 'bye').catch(() => { }); finish('연결이 끊겼어요 · 다시 걸어 주세요', 1); } }, GONE);
  }
  async function reOffer(c) {
    const pc = c.pc; if (!pc || c.reBusy || pc.signalingState !== 'stable') return; c.reBusy = 1;
    try {
      const L = await iceList(); if (cur !== c) return; if (iceOk(L)) { try { pc.setConfiguration({ iceServers: L }); } catch (e) { } }
      c.n = (c.n || 0) + 1; await pc.setLocalDescription(await pc.createOffer({ iceRestart: true })); await gathered(pc); if (cur !== c) return;
      await send(c, 'rst', { sdp: tune(pc.localDescription.sdp), n: c.n });
    } catch (e) { } finally { c.reBusy = 0; }
  }
  function netChange() { const c = cur; if (c && c.st === 'talk' && c.pc) { lost(c); } }
  window.addEventListener('online', netChange); if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', netChange);
  /* 0.4.1 음질: 보내는 설명서에 '나는 이렇게 받고 싶어요'를 적음 → 상대 기기가 그만큼 좋게 보냄
     목소리 48kbps(기본 약 32) · 빠진 조각 메우기(FEC) 켬 · 조용할 때 끊지 않음(DTX 끔) · 한 소리(모노). 지문 줄은 건드리지 않아 확인 번호는 같음 */
  function tune(sdp) {
    const m = /^a=rtpmap:(\d+) opus\/48000\/2\r?$/m.exec(sdp || ''); if (!m) return sdp; const pt = m[1], want = { maxaveragebitrate: '48000', useinbandfec: '1', usedtx: '0', stereo: '0', 'sprop-stereo': '0', maxplaybackrate: '48000' };
    const re = new RegExp('^a=fmtp:' + pt + ' (.*?)(\\r?)$', 'm');
    if (re.test(sdp)) return sdp.replace(re, (_, p, cr) => { const o = {}; p.split(';').forEach(x => { const [k, v] = x.trim().split('='); if (k) o[k] = v; }); Object.assign(o, want); return 'a=fmtp:' + pt + ' ' + Object.entries(o).map(([k, v]) => k + '=' + v).join(';') + cr; });
    return sdp.replace(m[0], m[0] + '\r\na=fmtp:' + pt + ' ' + Object.entries(want).map(([k, v]) => k + '=' + v).join(';'));
  }
  /* 0.4.1 보내는 쪽 우선순위 · 최대 속도 · 받는 쪽 잠깐 모아 틀기(되는 기기만) */
  function boost(pc) {
    pc.getSenders().forEach(sd => { if (!sd.track || sd.track.kind !== 'audio' || !sd.getParameters) return; try { const P = sd.getParameters(); if (!P.encodings || !P.encodings.length) P.encodings = [{}]; P.encodings.forEach(e => { e.maxBitrate = 64000; e.priority = 'high'; e.networkPriority = 'high'; }); sd.setParameters(P).catch(() => { }); } catch (e) { } });
    pc.getReceivers().forEach(r => { try { if ('jitterBufferTarget' in r) r.jitterBufferTarget = 100; } catch (e) { } });
  }
  /* 0.4.1 통화 상태: 5초마다 빠진 소리 · 늦음 · 흔들림을 재서 이 기기에만 남김 (서버로 안 보냄) */
  async function qOf(c) {
    const pc = c.pc; if (!pc || pc.connectionState === 'closed') return; let lost = 0, got = 0, jit = 0, rtt = 0, kb = 0;
    (await pc.getStats()).forEach(r => {
      if (r.type === 'inbound-rtp' && (r.kind || r.mediaType) === 'audio') { lost += r.packetsLost || 0; got += r.packetsReceived || 0; jit = Math.max(jit, r.jitter || 0); }
      if (r.type === 'candidate-pair' && (r.nominated || r.selected) && r.state === 'succeeded') rtt = r.currentRoundTripTime || rtt;
      if (r.type === 'outbound-rtp' && (r.kind || r.mediaType) === 'audio') kb = r.bytesSent || kb;
    });
    const q = c.q = c.q || { n: 0, loss: 0, rtt: 0, jit: 0 }, d = got + lost - (q.g0 || 0), dl = lost - (q.l0 || 0); q.g0 = got + lost; q.l0 = lost;
    const lp = d > 0 ? Math.max(0, dl) / d * 100 : 0; q.n++; q.loss = Math.max(q.loss, lp); q.rtt = Math.max(q.rtt, rtt * 1000); q.jit = Math.max(q.jit, jit * 1000); q.lossAll = got + lost ? lost / (got + lost) * 100 : 0; q.kbps = c.t0 ? Math.round(kb * 8 / ((Date.now() - c.t0) / 1000) / 1000) : 0;
  }
  /* 0.5.0 보안 대화방 통화는 이 기기에도 품질 기록(mnm-call-q)을 남기지 않음 — 자료함이 api.sec(k) 로 알려 줌 */
  const privOf = (k, m) => { try { return !!((m && m.sec) || (api && api.sec && api.sec(k))); } catch (e) { return true; } };
  /* 0.5.1 보안 대화방 통화에만 작은 안내 (문구: 자료함 회신 12/27 권하는 글) */
  const PRIV = '보안 대화방 통화<br>말앤말 대화방 서버에 통화 기록을 남기지 않아요';
  function qSave(c) {
    if (c.priv) return;
    const q = c.q; if (!q || !q.n) return; try {
      const L = JSON.parse(localStorage.getItem('mnm-call-q') || '[]'); L.unshift({ at: Date.now(), sec: c.sec || 0, route: c.route || '', relay: !!c.relay, loss: +q.lossAll.toFixed(1), lossMax5s: +q.loss.toFixed(1), rttMax: Math.round(q.rtt), jitMax: Math.round(q.jit), sendKbps: q.kbps, re: c.n || 0, ver: VER });
      localStorage.setItem('mnm-call-q', JSON.stringify(L.slice(0, 20)));
    } catch (e) { }
  }
  async function sasOf(a, b) {
    const fp = s => ((s || '').match(/^a=fingerprint:\S+ (\S+)/m) || [])[1] || ''; const x = [fp(a), fp(b)]; if (!x[0] || !x[1]) return '';
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode('mnm-call|' + x.sort().join('|')))); return String(((d[0] << 16) | (d[1] << 8) | d[2]) % 10000).padStart(4, '0');
  }
  async function pcMake(c) {
    const L = await (c.iceP || iceList()); c.iceP = null; c.relay = hasRelay(L); const pc = c.pc = new RTCPeerConnection({ iceServers: L }); pc._relay = c.relay;
    c.ms.getTracks().forEach(t => pc.addTrack(t, c.ms));
    const au = c.au = document.createElement('audio'); au.autoplay = true; au.setAttribute('playsinline', ''); au.hidden = true; document.body.appendChild(au);
    pc.ontrack = e => { if (cur !== c) return; au.srcObject = e.streams[0] || new MediaStream([e.track]); au.play().catch(() => { }); };
    const look = () => {
      if (cur !== c) return; const s = pc.connectionState || ({ checking: 'connecting', completed: 'connected' }[pc.iceConnectionState] || pc.iceConnectionState);
      if (s === 'connected') { clearTimeout(c.gone); clearInterval(c.reT); if (c.re) { c.re = 0; paint(); } if (c.st !== 'talk') { c.max = MAX_CALL; setTimeout(() => { if (c.pc && c.pc.connectionState !== 'closed') routeOf(c.pc).then(r => { if (r) c.route = last = r; }); }, 1500); c.st = 'talk'; boost(pc); c.qT = setInterval(() => { if (cur === c) qOf(c).catch(() => { }); }, 5000); c.t0 = c.t0 || Date.now(); c.sec = 0; c.tick = setInterval(() => { if (cur !== c) return; const ms = Date.now() - c.t0; c.sec = Math.round(ms / 1000); if (ms >= c.max) { send(c, 'bye').catch(() => { }); finish(`한 통화는 ${Math.round(MAX_CALL / 60000)}분까지예요 · 다시 걸어 주세요`); return; } if (ms >= c.max - WARN && !c.warn) c.warn = 1; paint(); }, 1000); paint(); } }
      else if ((s === 'failed' || s === 'disconnected') && c.st === 'talk') lost(c);   /* 0.4.0 통화 중 망이 바뀌면(와이파이 ↔ 데이터) 끊지 않고 다시 이음 */
      else if (s === 'failed') finish(failT(c), 1);
    };
    pc.onconnectionstatechange = look; pc.oniceconnectionstatechange = look; return pc;
  }
  /* 0.2.3 연결 방식만 알아냄: 'direct'(바로) · 'relay'(도우미 거침) · ''(모름). 주소·상대·내용은 보지 않음 */
  async function routeOf(pc) {
    try {
      const R = await pc.getStats(); let pair = null;
      R.forEach(x => { if (x.type === 'transport' && x.selectedCandidatePairId) pair = R.get(x.selectedCandidatePairId) || pair; });
      if (!pair) R.forEach(x => { if (x.type === 'candidate-pair' && x.state === 'succeeded' && (x.selected || x.nominated) && !pair) pair = x; });
      if (!pair) return ''; const t = id => (R.get(id) || {}).candidateType || '', a = t(pair.localCandidateId), b = t(pair.remoteCandidateId);
      return !a && !b ? '' : a === 'relay' || b === 'relay' ? 'relay' : 'direct';
    } catch (e) { return ''; }
  }
  async function wake(c) { try { if (navigator.wakeLock) c.wl = await navigator.wakeLock.request('screen'); } catch (e) { } }
  function send(c, t, x, ring) { return api.send(c.k, Object.assign({ v: 1, t, id: c.id }, x || {}), ring === 2 ? 2 : ring ? 1 : 0); }
  /* 0.4.4 받기 전에 끊으면 '벨 멈춤'(ring 2): 자료함이 api.ringStop 을 알릴 때만 (서버가 꺼진 앱의 벨을 멈춤 · 웹 알림은 안 보냄). 예전 자료함은 2를 '새 글 알림'으로 여기므로 보내지 않음 */
  const byeOut = c => send(c, 'bye', null, c.dir === 'out' && c.st === 'out' && api && api.ringStop ? 2 : 0);   /* 0.4.5 응답 없음(45초)으로 끝날 때도 같은 길 */

  async function start(k) {
    if (!api) throw new Error('통화를 준비하지 못했어요'); if (cur) throw new Error('이미 통화 중이에요'); if (api.ok && !api.ok(k)) throw new Error('이 대화방에서는 아직 전화를 걸 수 없어요');
    unlock(); const c = cur = { id: hex(16), k, dir: 'out', st: 'out', at: now(), priv: privOf(k) }; c.ui = ui(); paint();
    try {
      c.ms = await mic(); if (cur !== c) { c.ms.getTracks().forEach(t => t.stop()); return; } wake(c); natBegin(c);
      const pc = await pcMake(c); await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); if (cur !== c) return;
      await send(c, 'off', { sdp: tune(pc.localDescription.sdp), a: c.at }, 1); if (cur !== c) { send(c, 'bye', null, api && api.ringStop ? 2 : 0).catch(() => { }); return; }
      c.ring = tone('out'); c.to = setTimeout(() => { if (cur === c && c.st === 'out') { byeOut(c).catch(() => { }); finish('받지 않았어요', 0, '📞 응답 없는 음성 통화'); } }, RING);
    } catch (e) {
      if (cur !== c) return; if (!e.mic) { finish(e.message || '전화를 걸지 못했어요', 1); return; }
      /* 마이크 때문이면 화면을 남겨 두고 고치는 곳을 알려 줌 · 신호는 아직 안 보냈음 */
      if (c.ms) c.ms.getTracks().forEach(t => t.stop()); c.ms = null; c.st = 'err'; c.why = e.message; c.help = e.mic; c.code = e.code; paint(); c.to = setTimeout(() => { if (cur === c) finish('', 0, '-'); }, 120000);
    }
  }
  /* 0.4.7 스토어 앱: 꺼진 앱의 받기 화면에서 이미 [받기] 를 눌렀으면 다시 묻지 않고 바로 받음.
     휴대폰이 기억한 '받기 누른 때(at) · 통화 id' 를 한 번만 물어봄 — 60초 안 · id 가 있으면 같은 통화일 때만 */
  function natAns(n) {
    const N = nat(); if (!N || !N.ans) return;
    N.ans().then(v => { if (!v || !v.at || cur !== n || n.st !== 'in') return; if (Date.now() - v.at > 60000) return; if (v.id && v.id !== n.id && !(api && api.ringIs && api.ringIs(v.id, n.id))) return;   /* 0.4.8 FCM id 는 전화마다 새 번호표: 자료함이 그 전화의 것인지 확인 */ n.auto = 1; answer(); }).catch(() => { });
  }
  async function answer() {
    const c = cur; if (!c || c.st !== 'in') return; c.st = 'conn'; if (c.ring) c.ring(); c.ring = null; clearTimeout(c.to); paint();
    try {
      c.ms = await mic(); if (cur !== c) { c.ms.getTracks().forEach(t => t.stop()); return; } wake(c); natBegin(c);
      const pc = await pcMake(c); await pc.setRemoteDescription({ type: 'offer', sdp: c.off }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc); if (cur !== c) return;
      c.sas = await sasOf(pc.localDescription.sdp, c.off); paint(); await send(c, 'ans', { sdp: tune(pc.localDescription.sdp) });
      c.to = setTimeout(() => { if (cur === c && c.st === 'conn') finish(failT(c), 1); }, 20000);
    } catch (e) {
      if (cur !== c) return; if (!e.mic) { send(c, 'rej').catch(() => { }); finish(e.message || '받지 못했어요', 1); return; }
      /* 마이크 때문이면 아직 울리는 중으로 되돌림: 고친 뒤 '받기'를 다시 누르면 됨 */
      if (c.ms) c.ms.getTracks().forEach(t => t.stop()); c.ms = null; if (c.pc) { try { c.pc.close(); } catch (z) { } c.pc = null; } if (c.au) { c.au.remove(); c.au = null; }
      c.st = 'in'; c.why = e.message; c.help = e.mic; c.code = e.code; paint(); c.to = setTimeout(() => { if (cur === c && c.st === 'in') finish('받지 못한 전화', 0, '📞 못 받은 음성 통화'); }, Math.max(5000, RING - (now() - c.at)));
    }
  }
  function act(a) {
    const c = cur; if (!c) return; unlock();
    if (a === 'yes') answer();
    else if (a === 'no') { send(c, 'rej').catch(() => { }); finish('거절했어요', 0, '📞 거절한 음성 통화'); }
    else if (a === 'bye') { byeOut(c).catch(() => { }); finish('통화를 끊었어요'); }
    else if (a === 'mute' && c.ms) { c.mute = !c.mute; c.ms.getAudioTracks().forEach(t => { t.enabled = !c.mute; }); paint(); }
    else if (a === 'spk') speaker(c);
    else if (a === 'close') { c.quiet = 1; finish('', 0, '-'); }
    else if (a === 'retry') { const k = c.k; c.quiet = 1; finish('', 0, '-'); start(k); }
  }
  /* 끝내기: why = 화면에 잠깐 보일 말 · line = 대화방에 남길 한 줄 (없으면 통화 시간으로) */
  function finish(why, err, line) {
    const c = cur; if (!c) return; cur = null; c.st = 'end'; c.why = why; if (c.ring) c.ring(); clearTimeout(c.to); clearTimeout(c.gone); clearInterval(c.tick); clearInterval(c.reT); clearInterval(c.qT); qSave(c); if (c.nb) { const N = nat(); if (N) N.end().catch(() => { }); }
    if (c.ms) c.ms.getTracks().forEach(t => t.stop()); if (c.pc) try { c.pc.close(); } catch (e) { } if (c.au) { c.au.srcObject = null; c.au.remove(); } if (c.wl) c.wl.release().catch(() => { });
    const sec = c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0, L = line === '-' ? '' : line || (sec ? `📞 음성 통화 ${clock(sec)}` : '');
    if (L && api && api.note) api.note(c.k, L).catch(() => { });
    if (c.ui) { const u = c.ui; if (c.quiet) { u.remove(); return; } paint(c); setTimeout(() => u.remove(), err ? 2600 : 1400); }
  }

  /* ---------- 받은 신호 ---------- */
  async function signal(m) {
    if (!api || !m || !m.sig || typeof m.sig !== 'object') return; const s = m.sig, k = m.k; if (s.v !== 1 || !okId(s.id)) return;
    const key = s.id + '|' + s.t + '|' + (+s.n || 0) + '|' + (m.me ? 1 : 0); if (seen.has(key)) return; seen.set(key, Date.now()); if (seen.size > 200) seen.delete(seen.keys().next().value);
    const c = cur, mine = c && c.id === s.id && c.k === k;
    if (m.me) {   /* 내 다른 기기에서 온 것: 거기서 받았거나 거절했으면 여기 울림을 멈춤 */
      if (mine && c.dir === 'in' && c.st === 'in' && (s.t === 'ans' || s.t === 'rej')) finish(s.t === 'ans' ? '다른 기기에서 받았어요' : '다른 기기에서 거절했어요', 0, s.t === 'rej' ? '📞 거절한 음성 통화' : '-');
      return;
    }
    if (s.t === 'off') {
      if (!okSdp(s.sdp)) return; const at = +s.a || m.at || 0, late = now() - (m.at || at) > RING;
      if (late) { if (api.note) api.note(k, '📞 못 받은 음성 통화').catch(() => { }); return; }
      if (c) { if (!mine) api.send(k, { v: 1, t: 'busy', id: s.id }, 0).catch(() => { }); return; }
      if (api.ok && !api.ok(k)) return;
      const n = cur = { id: s.id, k, dir: 'in', st: 'in', off: s.sdp, at: m.at || at, priv: privOf(k, m) }; n.ui = ui(); paint(); n.ring = tone('in');
      n.to = setTimeout(() => { if (cur === n && n.st === 'in') finish('받지 못한 전화', 0, '📞 못 받은 음성 통화'); }, Math.max(5000, RING - (now() - n.at)));
      n.iceP = iceList();   // 0.5.3 벨이 울리는 동안 통화 도우미 출입증을 미리 받아 둠 ([받기] 뒤 기다림 줄임)
      natAns(n);
      return;
    }
    if (!mine) return;
    if (s.t === 'ans' && c.dir === 'out' && c.st === 'out' && okSdp(s.sdp)) {
      if (c.ring) c.ring(); c.ring = null; clearTimeout(c.to); c.st = 'conn'; paint();
      try { await c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }); c.sas = await sasOf(c.pc.localDescription.sdp, s.sdp); paint(); c.to = setTimeout(() => { if (cur === c && c.st === 'conn') finish(failT(c), 1); }, 20000); }
      catch (e) { send(c, 'bye').catch(() => { }); finish('연결하지 못했어요', 1); }
    }
    else if (s.t === 'rej' && c.dir === 'out') finish(`${nameOf(k)}님이 지금은 받을 수 없어요`, 0, '📞 상대가 받을 수 없었던 음성 통화');
    else if (s.t === 'busy' && c.dir === 'out') { send(c, 'bye').catch(() => { }); finish(`${nameOf(k)}님이 통화 중이에요`, 0, '📞 상대가 통화 중이었어요'); }
    else if (s.t === 'rsq' && c.dir === 'out' && c.st === 'talk') lost(c), reOffer(c);
    else if (s.t === 'rst' && c.dir === 'in' && c.pc && okSdp(s.sdp) && +s.n > (c.rn || 0)) {
      c.rn = +s.n; const pc = c.pc;
      try { if (pc.signalingState !== 'stable') await pc.setLocalDescription({ type: 'rollback' }); await pc.setRemoteDescription({ type: 'offer', sdp: s.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc); if (cur === c) await send(c, 'rsa', { sdp: tune(pc.localDescription.sdp), n: c.rn }); setTimeout(() => reDone(c), 2500); } catch (e) { }
    }
    else if (s.t === 'rsa' && c.dir === 'out' && c.pc && okSdp(s.sdp) && +s.n === c.n && c.pc.signalingState === 'have-local-offer') { try { await c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }); setTimeout(() => reDone(c), 1500); } catch (e) { } }
    else if (s.t === 'bye') finish(c.st === 'in' ? '받지 못한 전화' : '상대가 통화를 끊었어요', 0, c.st === 'in' ? '📞 못 받은 음성 통화' : '');
  }

  window.VaultCall = {
    ver: VER,
    /* 최근 통화 상태 기록 (이 기기에만 · 최대 20개) */
    q: () => { try { return JSON.parse(localStorage.getItem('mnm-call-q') || '[]'); } catch (e) { return []; } },
    attach(a) { api = a; },
    /* 0.4.6 꺼진 앱의 받기 화면에서 [거절]: 그 휴대폰은 잠긴 신호를 보낼 수 없어 서버가 알려 줌 → 자료함이 이것으로 넘김. 지금 거는 중인 그 통화(id)에만 */
    srvRej(id) { const c = cur; if (c && id && c.id === id && c.dir === 'out' && c.st === 'out') { send(c, 'bye').catch(() => { }); finish(`${nameOf(c.k)}님이 지금은 받을 수 없어요`, 0, '📞 상대가 받을 수 없었던 음성 통화'); } },
    /* 이 기기에서 통화할 수 있는지 (단추를 보일지 정할 때) */
    able: () => !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    start,
    signal,
    busy: () => !!cur,
    limit: () => Math.round(MAX_CALL / 60000),   /* 한 통화 최대 분 */
    route: () => (cur && cur.route) || last,   /* 지금(또는 마지막) 통화의 연결 방식: 'direct' | 'relay' | '' · 횟수 세기용 */
    end() { const c = cur; if (!c) return; send(c, c.st === 'in' ? 'rej' : 'bye').catch(() => { }); finish('통화를 끊었어요'); }
  };
})();
