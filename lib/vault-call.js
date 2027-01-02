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
   통화 한 통은 최대 max 분 (기본 180분 · 끝나기 5분 전에 알림) · 오너 결정 2026-12-26
   0.7.0 '연결하는 중'에 갇히지 않게 (오너 2026-12-28 · 상황 228가지 모의시험):
     - 단계마다 지키는 눈(guard): 마이크 · 신호 보내기 · 잇기 중 어디서든 답이 없으면 다시 해 보고, 안 되면 까닭을 알리고 끝냄 (await 가 안 끝나도 갇히지 않음)
     - 서버 연결이 조용히 죽은 때(와이파이 ↔ 데이터 · 앱이 쉬다 깸)를 바로 확인: api.alive(ms) → Promise<true|false> (자료함이 주면). 없으면 예전 자료함의 '화면이 다시 보임' 확인을 부름
     - 늦게 찾은 길(후보)을 뒤따라 보냄('ice') · 이어지지 않으면 새 길로 다시(ICE restart) · 받은 신호('ans')를 상대가 못 들었으면 다시 보냄
     - 신호 덧붙임(예전 판은 모르는 것을 그냥 넘김): off.tr · ans.tr = 뒤따라 보내기를 앎 · rv.c / ice.c = 길 목록 · bye.w = 끊은 까닭 */
/* 0.8.0 (오너 2026-12-30: 연결 빨리 · 무료/유료 권고안):
     - 받는 쪽이 벨이 울리는 동안 연결을 미리 준비(pre): 상대 설명서에서 길(a=candidate)을 빼고 넣어, 받기 전에는 건 쪽으로 아무것도 안 나감. [받기] 뒤 상대 길을 넣고 바로 답함
       마이크가 이미 허용된 기기는 마이크를 여는 것과 답을 동시에 (실패하면 상대에게 bye.w='mic' · 내 화면은 도움말)
     - 한 통화 시간: 건 쪽만 api.max(k)(분)와 출입증 max 중 작은 값 · 30분 이하면 1분 전 알림 · off.mx 로 받는 쪽도 앎
     - 보안 전화: start(k, { sec: 1 }) · off.p=1 · 모든 신호 api.send(…, { sec: 1 }) · 받은 쪽은 ans.p=1 로 답함(옛 판은 p 가 없어 건 쪽이 바로 끊음) · 대화방에 줄을 남기지 않음 */
(() => {
  if (window.VaultCall) return;
  const VER = '0.8.46', RING = 45000, RING_OUT = 52000 /* 건 쪽은 7초 더 기다림: 끝날 무렵 받아서 앱이 켜지는 중인 상대를 놓치지 않게 */, ICE_FAST = 2000, GONE = 26000, RE_EVERY = 4500, SDP_MAX = 20000, WARN = 300000;
  let MAX_CALL = 10800000;   /* 서버가 max(분)를 주면 그 값 · 앱 서버 1.4.0 은 180 */
  const ICE0 = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  let api = null, cur = null, ac = null, seen = new Map(), iceC = null, last = '';
  const te = new TextEncoder(), hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
  const now = () => (api && api.now ? api.now() : Date.now()), nameOf = k => (api && api.name && api.name(k)) || '상대';
  const okId = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v), okSdp = v => typeof v === 'string' && v.length > 20 && v.length < SDP_MAX && /^v=0\r?\n/.test(v) && (v.match(/^m=/gm) || []).length === 1 && /^m=audio /m.test(v) && !!fpOf(v);   /* 0.8.2 검토 11 · 7: 소리 줄 하나 · 잠금 지문이 온전해야 */
  /* 0.8.2 검토 7: 잠금 지문 줄을 모두 봄 · 모두 같고 sha-256 + 32쌍일 때만 그 값, 아니면 '' (지문 줄이 둘이면 번호는 같은데 다른 열쇠로 이어질 수 있던 것) */
  function fpOf(s) { const L = String(s || '').match(/^a=fingerprint:[^\r\n]*/gm) || []; if (!L.length) return ''; let v = ''; for (const l of L) { const m = /^a=fingerprint:sha-256 ((?:[0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})\s*$/.exec(l); if (!m) return ''; const x = m[1].toUpperCase(); if (v && v !== x) return ''; v = x; } return v; }
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  /* ---------- 소리: 울림 · 거는 소리 (화면을 한 번 누른 뒤부터 낼 수 있음 · 아이폰 규칙) ---------- */
  /* 0.8.24 아이폰: 소리 장치가 'running' 인데도 소리가 안 나는 일(다른 앱 · 화면 가려짐 · 지난 통화 뒤) → 통화가 없을 때 누르면 옛 장치를 닫고 새로 만듦 · 울리는 동안 시간이 멈추면 한 번 더 새로 */
  let acOld = 0, acN = 0; const acNew = () => { const o = ac; ac = null; acOld = 0; try { if (o && o.state !== 'closed') o.close().catch(() => { }); } catch (e) { } ac = new (window.AudioContext || window.webkitAudioContext)(); acN++; if (cur) { meterOff(cur); cur.mReset = 1; } };
  document.addEventListener('visibilitychange', () => { if (document.hidden && !cur) acOld = 1; });
  const unlock = () => { try { if (ac && acOld && IOS && !cur) acNew(); ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running' && ac.state !== 'closed') return ac.resume().catch(() => { }); } catch (e) { } return Promise.resolve(); };   /* 0.8.11 'interrupted'(전화 · 화면 잠금 뒤)도 깨움 · 깨우기 약속을 돌려줌 */
  ['pointerdown', 'touchend', 'keydown'].forEach(t => document.addEventListener(t, unlock, { capture: true, passive: true }));
  function tone(kind, c) {
    const hush = () => { try { return kind === 'in' && !!c && !!api && typeof api.hush === 'function' && api.hush(c.k, c.id) === true; } catch (e) { return false; } };   /* 0.8.36 자료함 1.26.4: 아이폰 진짜 전화 화면이 울리는 동안은 소리 · 떨림 없음 (울릴 때마다 물음) */
    let on = 1, t = 0, first = 1, ct = -1, stall = 0, cut = null; const beep = async () => {
      if (!on) return; if (hush()) { t = setTimeout(beep, 2000); return; } if (first) { first = 0; await Promise.race([unlock(), nap(400)]); if (!on) return; }   /* 0.8.11 쉬던 소리 장치가 깨어난 뒤 첫 소리 (첫 벨이 2초 빠지던 것) */ try { unlock(); if (IOS && ac && ac.state === 'running') { if (ct >= 0 && ac.currentTime <= ct + 0.05) { if (!stall++) { acNew(); try { ac.resume().catch(() => { }); } catch (e) { } } } ct = ac.currentTime; }   /* 0.8.24 울리는 동안 시간이 멈춤 → 한 번 새로 */
        if (ac && ac.state === 'running') { const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime, f = kind === 'in' ? [880, 660] : [440, 440];
        o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0, s);
        for (let i = 0; i < 2; i++) { o.frequency.setValueAtTime(f[i], s + i * 0.45); g.gain.linearRampToValueAtTime(kind === 'in' ? 0.25 : 0.25, s + i * 0.45 + 0.02); g.gain.linearRampToValueAtTime(0, s + i * 0.45 + 0.4); }
        o.start(s); o.stop(s + 1); cut = () => { try { const n = ac.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(g.gain.value, n); g.gain.linearRampToValueAtTime(0, n + 0.04); o.stop(n + 0.05); } catch (e) { } };   /* 0.8.39 '딱' 없이 0.04초에 줄여 멈춤 */ } } catch (e) { }
      if (kind === 'in' && navigator.vibrate) try { navigator.vibrate([400, 200, 400]); } catch (e) { }
      t = setTimeout(beep, kind === 'in' ? 2000 : 3000);
    }; beep(); return () => { on = 0; clearTimeout(t); if (cut) cut(); if (navigator.vibrate) try { navigator.vibrate(0); } catch (e) { } };
  }
  /* 0.8.33 상대가 받았을 때 거는 쪽에만 짧은 '연결음' 두 번(0.3초 · 1320Hz) + 짧은 떨림 · 한 통화에 한 번 · 첫 말을 막지 않게 0.7초 넘게 늦으면 내지 않음 (오너 01-01: 받은 줄 모름) */
  function ansTone(c) {
    if (c.dir !== 'out' || c.anT) return; c.anT = 1; const t0 = Date.now(); try { if (!c.held && navigator.vibrate) navigator.vibrate(40); } catch (e) { }
    unlock().then(() => { try {
      if (cur !== c || c.st !== 'talk' || c.held || !ac || ac.state !== 'running' || Date.now() - t0 > 700) return; const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + 0.02;
      o.connect(g); g.connect(ac.destination); o.frequency.value = 1320; g.gain.setValueAtTime(0, s);
      for (const [a, b] of [[0, 0.09], [0.15, 0.28]]) { g.gain.setValueAtTime(0, s + a); g.gain.linearRampToValueAtTime(0.16, s + a + 0.01); g.gain.setValueAtTime(0.16, s + b - 0.03); g.gain.linearRampToValueAtTime(0, s + b); }
      o.start(s); o.stop(s + 0.3); c.anO = () => { try { const n = ac.currentTime; g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(0, n); o.stop(n + 0.01); } catch (z) { } }; tmN(c, 'anT');
    } catch (e) { } });
  }

  /* ---------- 화면 (오너 시안 2026-12-26: 짙은 파랑 + 아래 공항 그림 · 큰 얼굴 · 방 이름 · 잠금 상자 · 소리 막대) ---------- */
  const BASE = (() => { try { return new URL('../', document.currentScript.src).href; } catch (e) { return ''; } })();
  const SVG = {
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    tel: '<path d="M6.5 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.2 6.2l1.3-2 4 1.5v3a2 2 0 0 1-2 2A16.5 16.5 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" fill="currentColor" stroke="none"/>',
    go: '<path d="M5 12h13M13 6l6 6-6 6"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
    micX: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16"/>',
    spk: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="#F0D58A" stroke="none"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" stroke="#F0D58A"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    chat: '<path d="M4 5.5h16v10H10l-4.5 3.5V15.5H4z"/>',
    pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'
  }, ico = (n, cls) => `<svg class="${cls || 'ic'}" viewBox="0 0 24 24" aria-hidden="true">${SVG[n]}</svg>`;
  const CSS = `.mnc{position:fixed;inset:0;z-index:2147483000;color:#EEF2F7;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;overflow:hidden;
padding:max(40px,calc(var(--safe-t,env(safe-area-inset-top,0px)) + 24px)) 24px max(24px,calc(var(--safe-b,env(safe-area-inset-bottom,0px)) + 18px));font:16px/1.5 'Pretendard Variable',Pretendard,system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;
background:#14283F}
.mnc svg{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.mnc .top{display:flex;flex-direction:column;align-items:center;width:100%;max-width:420px}
.mnc .fc.lk{display:flex;align-items:center;justify-content:center;background:#203B56}.mnc .fc.lk svg{width:48%;height:48%}.mnc .fc{width:112px;height:112px;border-radius:50%;border:4px solid #314B64;background:#E8EFF7 center/cover no-repeat;color:#2F5B93}
.mnc .who{font-size:34px;font-weight:800;margin-top:18px;line-height:1.2;word-break:keep-all;max-width:100%;overflow:hidden;text-overflow:ellipsis}.mnc .st{word-break:keep-all;font-size:19px;color:#EEF2F7;margin-top:8px;min-height:1.5em;font-variant-numeric:tabular-nums}
.mnc .pv{display:block;font-size:13px;color:#C3CCD7;margin-top:6px}.mnc .lk1.g,.mnc .bx .g{color:#9ADFC4}.mnc .lk1.g{margin-top:6px}.mnc .lk1{font-size:15px;color:#EEF2F7;margin-top:18px;display:flex;align-items:center;gap:6px;justify-content:center}.mnc .lk1 svg,.mnc .bx b svg{width:17px;height:17px;flex:none}
.mnc .bx{margin-top:22px;border:1px solid #314B64;border-radius:16px;padding:12px 18px;background:#203B56;font-size:13px;line-height:1.6;width:100%;box-sizing:border-box}.mnc .bx b{font-size:17px;display:flex;align-items:center;justify-content:center;gap:6px}.mnc .bx span{display:block;color:#C3CCD7}.mnc .sas{letter-spacing:.02em}
.mnc .bars{display:flex;gap:7px;align-items:center;justify-content:center;height:60px;margin-top:26px}.mnc .bars i{width:7px;height:12px;border-radius:4px;background:#8FBBEE;transition:height .08s linear}
.mnc .bot{width:100%;max-width:420px}.mnc .bt{display:flex;justify-content:space-around;align-items:flex-start}.mnc .bt label{display:flex;flex-direction:column;align-items:center;gap:10px;font-size:15px;font-weight:600;min-width:88px}.mnc .st.n2 b,.mnc .st.n2 small{display:block;word-break:keep-all;white-space:nowrap}.mnc .st.n2 b{font-size:15px;font-weight:700}.mnc .st.n2 small{font-size:14px;color:#C3CCD7;margin-top:4px}.mnc .bt.b3 label{min-width:0;flex:1 1 0;font-size:14px;text-align:center;word-break:keep-all;line-height:1.3}
.mnc button{width:78px;height:78px;border-radius:50%;border:0;color:#FFFFFF;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;-webkit-tap-highlight-color:transparent}.mnc button svg{width:34px;height:34px}.mnc button:active{transform:scale(.95)}
.mnc .no{background:#C34848}.mnc .yes{background:#267A64}.mnc .yes svg{width:36px;height:36px}.mnc .mu{background:#314B64}.mnc .mu[aria-pressed=true]{background:#FFFFFF;color:#172B43}
.mnc .tip{font-size:13px;color:#C3CCD7;margin-top:22px;display:flex;gap:8px;align-items:flex-start;justify-content:center;text-align:left;word-break:keep-all}.mnc .tip svg{width:18px;height:18px;flex:none;margin-top:2px}.mnc .help{margin-top:16px;background:#203B56;border:1px solid #314B64;border-radius:14px;padding:12px 16px;font-size:15px;line-height:1.6;text-align:left;word-break:keep-all;width:100%;box-sizing:border-box}.mnc .help .cd{display:block;margin-top:6px;font-size:11px;color:#C3CCD7}.mnc .say{display:block;text-align:center;font-size:13px;margin-top:14px;min-height:1.3em;color:#EEF2F7;word-break:keep-all}
/* 0.8.1 밀어서 받기 · 거절 (주머니에서 잘못 눌림 막기) */
.mnc .sl{touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;position:relative;transition:transform .22s cubic-bezier(.2,.9,.3,1.2)}.mnc .sl.dr{transition:none}.mnc .sl:active{transform:none}
.mnc .bt.in label{position:relative}.mnc .ar{display:flex;flex-direction:column;align-items:center;height:22px;margin-bottom:-4px;color:#C3CCD7}.mnc .ar svg{width:20px;height:20px;animation:mncup 1.4s ease-in-out infinite}
@keyframes mncup{0%,100%{transform:translateY(4px);opacity:.35}50%{transform:translateY(-4px);opacity:1}}@media (prefers-reduced-motion:reduce){.mnc .ar svg{animation:none}.mnc .sl{transition:none}}
.mnc{overscroll-behavior:contain}.mnc .bt.in{touch-action:none}
@media (max-height:800px){.mnc .fc{width:96px;height:96px}.mnc .who{font-size:30px;margin-top:12px}.mnc .bx{margin-top:14px;padding:10px 14px;font-size:13px;line-height:1.5}.mnc .bx b{font-size:17px}.mnc .bars{margin-top:12px;height:40px}.mnc .tip{margin-top:12px}.mnc .lk1{margin-top:12px}}
@media (max-height:620px) and (orientation:portrait){.mnc{padding-top:max(20px,calc(var(--safe-t,env(safe-area-inset-top,0px)) + 12px))}.mnc .fc{width:76px;height:76px;border-width:3px}.mnc .who{font-size:26px;margin-top:8px}.mnc .st{margin-top:4px}.mnc .lk1{margin-top:8px}.mnc .bx{margin-top:10px;padding:8px 12px}.mnc .bars{margin-top:8px;height:28px}.mnc .tip{margin-top:10px}.mnc .say{margin-top:8px}.mnc .bt label{gap:6px}.mnc button{width:68px;height:68px}}   /* 0.8.13 아주 낮은 화면(320×568): 아래 안내가 넘치던 것 */
@media (orientation:landscape) and (max-height:520px){.mnc{flex-direction:row;justify-content:space-evenly;align-items:center;padding:max(12px,env(safe-area-inset-top,0px)) max(20px,env(safe-area-inset-right,0px)) max(12px,env(safe-area-inset-bottom,0px)) max(20px,env(safe-area-inset-left,0px))}.mnc .top{max-width:52%;overflow:hidden}.mnc .bot{max-width:44%}.mnc .fc{width:60px;height:60px;border-width:3px}.mnc .who{font-size:22px;margin-top:6px}.mnc .lk1{font-size:13px;margin-top:6px}.mnc .pv{font-size:12px;margin-top:2px}.mnc .bx{margin-top:8px;padding:8px 12px;font-size:12px;line-height:1.45}.mnc .bx b{font-size:14px}.mnc .bars{margin-top:6px;height:28px}.mnc .help{margin-top:8px;padding:8px 12px;font-size:13px}.mnc .tip{margin-top:10px;font-size:12px}.mnc button{width:62px;height:62px}.mnc .bt label{min-width:76px;gap:6px;font-size:14px}.mnc .say{margin-top:8px}}   /* 0.8.1 가로 화면: 왼쪽 글 · 오른쪽 단추 (잘리던 것) */
/* 0.8.9 통화 화면 잠금 (휴대폰 웹 · 홈 화면 앱): 귀 · 볼에 눌려도 아무것도 안 눌림 */
.mnl{position:fixed;inset:0;z-index:2147483001;background:#0E1C2D;color:#C3CCD7;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;overscroll-behavior:contain;font:16px/1.5 'Pretendard Variable',Pretendard,system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;padding:24px;box-sizing:border-box;text-align:center}
.mnl .t{font-size:40px;font-weight:300;color:#8FA3B8;font-variant-numeric:tabular-nums;line-height:1.25;word-break:keep-all}.mnl .s{font-size:14px;color:#C3CCD7;word-break:keep-all;max-width:420px}.mnl .q{font-size:13px;color:#8FA3B8;font-variant-numeric:tabular-nums;min-height:1.2em}.mnl .tr{position:relative;box-sizing:border-box;margin-top:36px;width:min(280px,80vw);height:60px;border-radius:30px;background:#14283F;border:1px solid #314B64;display:flex;align-items:center;justify-content:center}
.mnl .tr>span{font-size:15px;color:#C3CCD7;padding-left:44px}.mnl .kn{position:absolute;box-sizing:border-box;margin:0;min-width:0;min-height:0;max-height:none;left:4px;top:calc(50% - 25px);width:50px;height:50px;border-radius:25px;border:0;padding:0;background:#EEF2F7;color:#172B43;display:flex;align-items:center;justify-content:center;touch-action:none;transition:transform .2s ease}.mnl .kn.dr{transition:none}.mnl .kn svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
@media (prefers-reduced-motion:reduce){.mnl .kn{transition:none}}
@media (max-height:640px){.mnc .fc{width:84px;height:84px}.mnc .who{font-size:28px;margin-top:10px}.mnc .bx{margin-top:14px}.mnc .bars{margin-top:12px;height:44px}.mnc button{width:66px;height:66px}}`;
  function ui() {
    if (!document.getElementById('mnc-css')) { const s = document.createElement('style'); s.id = 'mnc-css'; s.textContent = CSS; document.head.appendChild(s); }
    const d = document.createElement('div'); d.className = 'mnc'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', '음성 통화');
    if (BASE) d.style.setProperty('--mncbg', `url("${BASE}img/ui/home-sky.webp")`);
    d.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (!b) return; if (b.classList.contains('sl')) { if (Date.now() - slDone < 600) return; if (e.detail !== 0 && slPt !== 'mouse') { slHint(b); return; } } act(b.dataset.c); });   /* 0.8.1 벨 단추: 손가락은 밀어야 · 마우스 · 글쇠판 · 화면 읽어 주기(detail 0)는 바로 */
    d.addEventListener('pointerdown', e => { const c = cur; if (c && e.isPrimary && e.target.closest && e.target.closest('button') && !(e.width > 70 || e.height > 70)) c.touchAt = Date.now(); }, { capture: true, passive: true });   /* 0.8.12 단추를 손가락 끝으로 누른 것만 '쓰는 중'으로 셈 (빈 곳에 닿는 귀 · 볼이 잠금을 계속 미루던 것) */
    d.addEventListener('keydown', () => { if (cur) cur.touchAt = Date.now(); }, { capture: true, passive: true });
    slide(d); document.body.appendChild(d); return d;
  }
  /* 0.8.1 밀어서 받기 · 거절: 단추에서 시작한 손가락 하나로 위로 SL px 넘게 밀고 떼야 실행 · 옆으로 크게 벗어남 · 두 손가락 · 취소면 제자리 */
  let slPt = '', slDone = 0;
  const slDist = () => (window.innerHeight || 700) < 640 ? 64 : 90;
  function slHint(b) { const c = cur; if (!c || c.st !== 'in') return; c.say = c.sayOth = b.dataset.c === 'no' ? '위로 밀어서 거절해 주세요' : '위로 밀어서 받아 주세요'; paint(); }
  function slide(d) {
    let g = null; const P = new Set();
    const back = () => { if (!g) return; const b = g.b; g = null; b.classList.remove('dr'); b.style.transform = ''; };
    d.addEventListener('pointerdown', e => {
      slPt = e.pointerType || ''; if (e.isPrimary) { back(); P.clear(); } P.add(e.pointerId); if (P.size > 1) { back(); return; }   /* 0.8.4 손 뗌 신호를 잃어도 다음 누름은 새로 셈 */ const b = e.target.closest('button.sl'); if (!b || e.pointerType === 'mouse') return;
      unlock(); g = { b, id: e.pointerId, x: e.clientX, y: e.clientY, dy: 0, w: innerWidth, h: innerHeight }; b.classList.add('dr'); try { b.setPointerCapture(e.pointerId); } catch (x) { } e.preventDefault();   /* 손을 댄 때 소리길을 미리 엶 (아이폰) */
    });
    d.addEventListener('pointermove', e => {
      if (!g || e.pointerId !== g.id) return; if (!g.b.isConnected || g.w !== innerWidth || g.h !== innerHeight) { back(); return; }   /* 0.8.4 누른 채 화면이 돌면 취소 */ const dx = e.clientX - g.x, dy = g.y - e.clientY;
      if (Math.abs(dx) > 70 || dy < -40) { back(); return; } g.dy = Math.max(0, dy); g.b.style.transform = `translateY(${-Math.min(g.dy, slDist() + 24)}px)`; e.preventDefault();
    }, { passive: false });
    const up = e => {
      P.delete(e.pointerId); if (!g || e.pointerId !== g.id) return; const b = g.b, ok = e.type === 'pointerup' && g.dy >= slDist() && b.isConnected && g.w === innerWidth && g.h === innerHeight; back();
      if (ok) { slDone = Date.now(); unlock(); act(b.dataset.c); } else if (e.type === 'pointerup') { slDone = Date.now(); slHint(b); }
    };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up); d.addEventListener('lostpointercapture', e => { if (g && e.pointerId === g.id) { P.delete(e.pointerId); back(); } });
    d.addEventListener('touchmove', e => { if (e.target.closest && e.target.closest('.bt.in')) e.preventDefault(); }, { passive: false });   /* 뒤 화면 스크롤 · 당겨서 새로고침 막기 */
  }
  /* 얼굴: 자료함이 주는 그림 주소만 (https · 같은 곳 · data:image) · 글자로 넣지 않고 style 로만 */
  const faceOf = k => { try { const u = api && api.face ? String(api.face(k) || '') : ''; return /^(https?:|data:image\/(png|jpe?g|webp|gif);)/.test(u) && !/["\\\n]/.test(u) ? u : ''; } catch (e) { return ''; } };
  const esc = t => String(t).replace(/[<>&"]/g, x => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[x]));
  const brk = t => esc(t).split(' · ').join('<br>');   /* 0.8.37 오너 01-02: 전화 화면 글은 문장마다 줄을 바꿈 */
  const setBr = (e, x) => { if (e && e.dataset.t !== x) { e.dataset.t = x; e.innerHTML = brk(x); } };
  const MICW = '마이크를 여는 중이에요 · 물어보면 허용을 눌러 주세요';
  const stOf = c => ({ err: c.why, out: c.micW && (c.micAsk || c.micSlow) ? MICW : c.slow ? '전화를 거는 중이에요 · 인터넷이 느려 조금 더 걸려요' : '전화를 거는 중이에요…', in: c.help ? c.why : '음성 통화가 왔어요', conn: c.micW && (c.micAsk || c.micSlow) ? MICW : c.slow ? '연결하는 중이에요 · 조금 더 걸리고 있어요' : '연결하는 중이에요…', talk: clock(c.sec || 0) + (c.re ? ' · 연결을 다시 잇는 중…' : c.warn ? ` · ${c.wN || 5}분 뒤 끊겨요` : c.cell && c.cellMv ? ' · LTE 사용 중' : ''),   /* 0.8.44 LTE 로 옮겼으면 통화 내내 작게 표시 */ end: c.why || '통화가 끝났어요' }[c.st]);
  function paint(c = cur) {
    if (!c || !c.ui) return; if ((c.st === 'err' || c.st === 'end') && c.say) c.say = ''; if (c.sayOth && c.st !== 'out' && c.st !== 'in') { if (c.say === c.sayOth) c.say = ''; c.sayOth = ''; }   /* 0.8.7 '다른 통화 중' 안내는 벨 · 거는 중에만 (받은 뒤 남던 것) */   /* 0.7.1 '화면을 켜 두세요' 같은 말이 끝난 화면에 남지 않게 */ const talk = c.st === 'talk' || c.st === 'conn', shape = [c.st === 'talk' ? 'talk' : c.st, c.mute, c.spk, c.sas, c.say, c.help, c.micX, c.auX, c.micAsk, c.micSlow, c.micW].join('|');
    if (c.shape === shape) { stSet(c); lockSync(c); return; } c.shape = shape;
    const btn = (k, cls, ic, t, pr) => `<label><button data-c="${k}" class="${cls}" aria-label="${t}"${pr != null ? ` aria-pressed="${pr}"` : ''}>${ico(ic)}</button>${t}</label>`;
    const sb = (k, cls, ic, t) => `<label><span class="ar" aria-hidden="true">${ico('up')}</span><button data-c="${k}" class="${cls} sl" aria-label="${t}">${ico(ic)}</button>${t}</label>`;   /* 0.8.1 밀어 올리는 단추 */
    const nb3 = c.st === 'end' && c.again && c.noRing, bt = nb3 ? (api && typeof api.tell === 'function' ? btn('tell', 'yes', 'chat', '카톡으로 알리기') : '') + (api && typeof api.write === 'function' ? btn('write', 'yes', 'pen', '글 남기기') : '') + btn('close', 'mu', 'x', '닫기')   /* 0.8.37 고침 33: 벨 울릴 기기가 없음 → 다시 걸기 없음 */ : c.st === 'in' ? sb('no', 'no', 'x', '거절') + sb('yes', 'yes', 'tel', c.help ? '다시 받기' : '받기') : c.st === 'err' || (c.st === 'end' && c.again) ? btn('close', 'mu', 'x', '닫기') + (c.noRe || (c.dir === 'in' && c.priv) ? '' : btn('retry', 'yes', 'tel', '다시 걸기'))   /* 0.8.2 검토 4: 받은 보안 전화는 다시 걸기 없음 (거는 화면에 이름이 보이므로) */ : c.st === 'end' ? '' : (c.mute ? btn('mute', 'mu', 'micX', '내 소리 켜기') : btn('mute', 'mu', 'mic', '내 소리 끄기')) + (c.micX === 2 ? btn('micre', 'yes', 'mic', '마이크 다시 켜기') : c.auX ? btn('auon', 'yes', 'spk', '소리 켜기') : btn('spk', 'mu', 'spk', '스피커', !!c.spk)) + btn('bye', 'no', 'x', '끊기');
    const lock = talk || (c.st === 'end' && c.t0) ? `<div class="bx">${'<b>' + ico('lock') + '두 사람만 들을 수 있게 잠근 통화</b>'}<span class="g">말앤말 서버는 녹음 · 저장하지 않아요</span>${c.priv ? `<small class="pv">${PRIV}</small>` : ''}${c.sas ? `<span class="sas">확인 번호 ${c.sas} · 상대 화면과 같으면 안전해요</span>` : ''}</div>` : `<div class="lk1">${ico('lock')}두 사람만 들을 수 있게 잠근 통화</div><div class="lk1 g">말앤말 서버는 녹음 · 저장하지 않아요</div>${c.priv ? `<small class="pv">${PRIV}</small>` : ''}`;
    c.ui.innerHTML = `<div class="top">${hideOf(c) ? `<div class="fc lk" aria-hidden="true">${ico('lock')}</div>` : '<div class="fc"></div>'}<div class="who">${esc(whoOf(c))}</div><div class="st${nb3 ? ' n2' : ''}">${c.st === 'talk' ? '<span></span><span aria-live="polite"></span>' : nb3 ? `<span aria-live="polite">${esc(stOf(c)).split(' · ').map((t, i) => i ? `<small>${t}</small>` : `<b>${t}</b>`).join('')}</span>` : `<span aria-live="polite" data-t="${esc(stOf(c))}">${brk(stOf(c))}</span>`}</div>${lock}${c.help ? `<div class="help" role="alert">${brk(helpOf(c.help))}<small class="cd">확인용 코드: ${esc(c.code || '?')}</small></div>` : ''}${c.st === 'talk' ? '<div class="bars" aria-hidden="true">' + '<i></i>'.repeat(7) + '</div>' : ''}</div>
<div class="bot"><div class="bt${c.st === 'in' ? ' in' : ''}${nb3 ? ' b3' : ''}">${bt}</div>${c.say ? `<div class="say" role="status">${brk(c.say)}</div>` : ''}${talk ? `<div class="tip">${ico('info')}<span>${nat() ? '다른 앱을 써도 통화는 이어져요.<br>위 알림을 누르면 이 화면으로 돌아와요.' : '통화 중에는 이 화면을 켜 두세요.<br>다른 앱으로 가면 소리가 끊길 수 있어요.' + (IOS ? '<br>\'오디오 녹음\' 창이 뜨면 [취소]를 눌러 주세요.' : '')}</span></div>` : ''}</div>`;
    const f = hideOf(c) ? '' : faceOf(c.k), fc = c.ui.querySelector('.fc'); if (f && fc) fc.style.backgroundImage = `url("${f}")`;
    if (c.st === 'talk') bars(c);
    stSet(c); lockSync(c);
  }
  /* 소리 막대: 상대 소리와 내 소리 중 큰 쪽 · 화면에만 (아무 데도 보내지 않음) */
  /* 0.8.9 통화가 끝나면 소리 막대의 마이크 · 상대 소리 연결을 끊고, 잠시 뒤 소리 장치를 쉬게 함 (닫지 않음: 다음 벨은 unlock() 이 다시 깨움)
     · 아이폰 소리 쓰임새(audioSession)가 'auto' 가 아니면 되돌림 · 끊은 뒤 휴대폰 일반 전화에서 내 소리가 안 들린다는 제보 */
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  /* 0.8.9 통화 화면 잠금: 휴대폰 웹 · 홈 화면 앱에서만 (스토어 앱은 귀에 대면 화면이 꺼지고 PC 는 필요 없음)
     통화가 이어지고 5초 동안 손가락으로 안 누르면 검은 덮개 · 덮개가 모든 누름을 받음 · 손잡이를 옆으로 끝까지 밀어야 열림 (두 손가락 · 넓은 접촉 · 짧은 누름은 무시)
     안내(say) · 1분 전 알림 · 다시 잇는 중 · 마이크 문제일 때는 잠그지 않음 · 화면 읽어 주기 · 글쇠판은 손잡이를 눌러 열 수 있음 */
  const lockable = () => { try { return !nat() && !window.KDP_DESKTOP && navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } };
  const LOCK_MS = 5000;
  function stSet(c) { if (!c.ui || (c.st === 'end' && c.again && c.noRing)) return; const L = c.ui.querySelectorAll('.st>span'), t = stOf(c), i = c.st === 'talk' ? t.indexOf(' · ') : 0, v = c.st !== 'talk' ? [t] : i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i)]; L.forEach((e, j) => setBr(e, v[j] || '')); }   /* 0.8.12 시계는 읽어 주는 칸 밖 · 안내만 읽음 */
  function lockSync(c) {
    if (!c) return; if (c.lkEnd) { lockText(c); return; }   /* 0.8.12 잠긴 채 끊기면 끝난 글을 덮개에 두고 밀어야 열림 ([다시 걸기]가 귀에 눌리지 않게) */ const want = cur === c && c.st === 'talk' && !c.micX && !c.auX && (!!c.lk || (!c.say && !c.re && !c.help && lockable()));   /* 0.8.11 안내는 새로 잠그는 것만 막음 · 잠긴 채 안내가 오면 덮개 안에 보임 · 마이크 문제만 풂 */
    if (!want) { lockOff(c); c.touchAt = 0; return; } if (!c.touchAt) c.touchAt = Date.now();
    if (!c.lk && Date.now() - c.touchAt >= LOCK_MS) lockOn(c); if (c.lk) lockText(c);
    if (!c.lkT) c.lkT = setInterval(() => { if (cur !== c) { clearInterval(c.lkT); c.lkT = 0; return; } lockSync(c); }, 1000);
  }
  const LK0 = '통화 중 · 귀에 눌려도 아무것도 눌리지 않게 잠갔어요';
  function lockText(c) { const d = c.lk; if (!d) return; const set = (q, v) => { const e = d.querySelector(q); if (e && e.textContent !== v) e.textContent = v; }; set('.t', clock(c.sec || 0)); setBr(d.querySelector('.s'), c.st === 'end' ? (c.why || '') : c.say || (c.re ? '연결을 다시 잇는 중이에요…' : c.warn ? `${c.wN || 5}분 뒤 통화가 끝나요` : LK0)); set('.q', c.sas ? `확인 번호 ${c.sas}` : ''); }   /* 0.8.11 시간 · 안내 · 확인 번호 (글자로만) */
  function lockOff(c) { if (c && c.lk) { c.lk.remove(); c.lk = null; } if (c && c.st === 'end' && c.lkT) { clearInterval(c.lkT); c.lkT = 0; } }
  function lockOn(c) {
    const d = document.createElement('div'); d.className = 'mnl'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', '잠긴 통화 화면');
    d.innerHTML = `<div class="t" aria-hidden="true"></div><div class="s" role="status"></div><div class="q"></div><div class="tr"><button class="kn" aria-label="통화 화면 열기">${ico('go')}</button><span aria-hidden="true">밀어서 열기</span></div>`;
    const kn = d.querySelector('.kn'), tr = d.querySelector('.tr'); let g = null, touch = 0; const P = new Set();
    const open = () => { if (c.lk !== d) return; c.touchAt = Date.now(); lockOff(c); };
    const back = () => { if (!g) return; g = null; kn.classList.remove('dr'); kn.style.transform = ''; };
    d.addEventListener('pointerdown', e => { if (e.isPrimary) { back(); P.clear(); } P.add(e.pointerId); if (e.pointerType !== 'mouse') touch = Date.now(); if (P.size > 1 || !e.isPrimary || e.target !== kn && !kn.contains(e.target)) { back(); e.preventDefault(); return; }
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, w: innerWidth, h: innerHeight, dx: 0 }; kn.classList.add('dr'); try { kn.setPointerCapture(e.pointerId); } catch (x) { } e.preventDefault(); }, { passive: false });
    d.addEventListener('pointermove', e => { if (!g || e.pointerId !== g.id) return; if (P.size > 1 || g.w !== innerWidth || g.h !== innerHeight || Math.abs(e.clientY - g.y) > 60) { back(); return; } g.dx = Math.max(0, e.clientX - g.x); kn.style.transform = `translateX(${Math.min(g.dx, tr.clientWidth - 58)}px)`; e.preventDefault(); }, { passive: false });
    const up = e => { P.delete(e.pointerId); if (!g || e.pointerId !== g.id) return; const ok = e.type === 'pointerup' && Math.abs(e.clientY - g.y) <= 60 && g.dx >= (tr.clientWidth - 58) * 0.85 && g.w === innerWidth && g.h === innerHeight; back(); if (ok) open(); };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up); d.addEventListener('lostpointercapture', e => { if (g && e.pointerId === g.id) { P.delete(e.pointerId); back(); } });
    ['touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup', 'contextmenu', 'wheel'].forEach(t => d.addEventListener(t, e => { e.stopPropagation(); if (e.cancelable && t !== 'touchstart') e.preventDefault(); }, { passive: false }));
    d.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); if ((e.target === kn || kn.contains(e.target)) && Date.now() - touch > 700) open(); });   /* 글쇠판 · 화면 읽어 주기(손가락 누름 없이 온 누름)만 바로 엶 */
    d.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); kn.focus(); } });
    document.body.appendChild(d); c.lk = d; lockText(c); try { kn.focus({ preventScroll: true }); } catch (e) { }
    if (c.ui) c.ui.setAttribute('aria-hidden', 'true'); const ob = new MutationObserver(() => { if (!d.isConnected) { if (c.ui) c.ui.removeAttribute('aria-hidden'); ob.disconnect(); } }); ob.observe(document.body, { childList: true });
  }
  function meterOff(c) { const L = c.mt || []; c.mt = []; L.forEach(n => { try { n.disconnect(); } catch (e) { } }); }
  function audioRest() { setTimeout(() => { if (cur) return; try { if (ac) acOld = 1; if (ac && ac.state === 'running') { const a = ac; a.suspend().then(() => { if (cur && ac === a) a.resume().catch(() => { }); }, () => { }); }   /* 0.8.24 쉬게 하는 사이 다시 걸면 깨움 · 다음에 누르면 아이폰은 새로 만듦 */ } catch (e) { } try { const a = navigator.audioSession; if (a && a.type && a.type !== 'auto') a.type = 'auto'; } catch (e) { } }, 1500); }
  function bars(c) {
    if (c.anim) return; const meter = s => { try { if (!ac || !s || !s.getAudioTracks().length) return null; const a = ac.createAnalyser(); a.fftSize = 256; const n = ac.createMediaStreamSource(s); n.connect(a); (c.mt = c.mt || []).push(n, a); return a; } catch (e) { return null; } };   /* 0.8.9 끝날 때 끊을 수 있게 모아 둠 */
    c.anim = 1; let A = null, B = null, d = null; const W = [0.55, 0.8, 0.65, 1, 0.65, 0.8, 0.55];
    const step = () => {
      if (cur !== c || c.st !== 'talk') { c.anim = 0; meterOff(c); return; } const L = c.ui && c.ui.querySelectorAll('.bars i'); if (!L || !L.length) { c.anim = 0; return; }
      if (c.mReset) { c.mReset = 0; A = B = null; }   /* 0.8.9 마이크를 바꿔 끼움 */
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
  /* 0.5.8 보안 대화방: 휴대폰 '통화 중' 알림에는 이름 대신 '보안 대화방 통화' · 휴대폰 받기 화면에서 받은(잠긴 화면일 수 있는) 통화는 웹 통화 화면도 이름·얼굴을 가림 */
  const hideOf = c => !!(c && c.priv && (c.auto || c.dir === 'in')),   /* 0.8.0 자료함 부탁: 받는 쪽은 보안 전화(보안 대화방 포함)면 벨부터 끝까지 이름 · 얼굴 대신 '비공개 전화' */ whoOf = c => hideOf(c) ? '비공개 전화' : nameOf(c.k);
  function natBegin(c) { const N = nat(); if (!N || c.nb) return; c.nb = 1; holdHook(); try { localStorage.setItem(NBK, String(Date.now())); } catch (e) { } c.nbP = N.begin({ name: '' })   /* 0.6.2 오너: '통화 중' 알림에는 어느 대화방이든 상대 이름을 넣지 않음 (잠금 화면·알림 기록) */.catch(() => { }).then(() => { c.nbDone = 1; tm(c, 'nb'); if (cur === c && c.spkWant) { c.spkWant = 0; Promise.resolve(N.speaker({ on: true })).then(r => { if (cur !== c) return; c.spk = r && r.route ? (r.route === 'speaker' ? 1 : 0) : r && r.on ? 1 : 0; paint(c); }, () => { }); } }); }   /* 0.8.26 begin() 이 끝나기 전에 [스피커]를 켰으면 끝난 뒤 한 번 다시 켬 (begin 이 되돌리던 것) · 누른 적 없으면 그대로 */
  /* 0.8.9 휴대폰 통화 도우미 되돌리기: begin 이 끝난 뒤에 end · 실패하면 두 번 더 · 성공하면 표시(시각만)를 지움
     앱 1.0.18 은 통화 중 화면이 없어지면 소리 설정을 되돌리지 않음 → 다음에 켜질 때 표시가 남아 있으면 한 번 되돌림 (아래 natLeft) */
  const NBK = 'mnm-call-nb';
  function natEnd(c) { const N = nat(); if (!N) return; const P = Promise.race([(c && c.nbP) || Promise.resolve(), nap(1000)]); if (c) { c.nb = 0; c.nbP = null; } P.then(async () => {   /* 0.8.11 begin 이 답하지 않아도 1초 뒤 end */ for (let i = 0; i < 3; i++) { if (cur && cur.nb) return; try { await N.end(); if (!(cur && cur.nb)) try { localStorage.removeItem(NBK); } catch (e) { } return; } catch (e) { await nap(700); } } }); }
  /* 0.8.9 스토어 앱 1.0.19 '음성 통화 중' 알림의 [끊기] → 'hang': [끊기] · [거절]과 똑같이 끝냄 (상대에게 끊김 신호 + 바로 N.end · 앱은 2초 안에 end 가 없으면 스스로 정리) */
  let hangHooked = 0;
  function hangHook() { if (hangHooked) return; const N = nat(); if (!N || !N.addListener) return; hangHooked = 1; try { N.addListener('hang', () => { const c = cur; if (!c) { natEnd(null); return; } act(c.st === 'in' ? 'no' : c.st === 'err' || c.st === 'end' ? 'close' : 'bye'); }); } catch (e) { } }
  function natLeft() { hangHook(); natLeft1(); }
  async function phoneBusy() { const N = nat(); if (!N || !N.state) return false; try { const v = await Promise.race([N.state(), nap(500)]); return !!(v && (v.other || v.hold)); } catch (e) { return false; } }   /* 0.8.17 되돌리기는 어느 앱이든 other 나 hold 면 미룸 (일반 전화 중에 end 가 돌지 않게) */
  function natLeft1() { setTimeout(async () => { try { const N = nat(); if (!N || !localStorage.getItem(NBK)) return; if (cur || document.hidden || await phoneBusy() || cur) { natLeft1(); return; } await N.end(); if (!cur) localStorage.removeItem(NBK); } catch (e) { } }, 20000); }   /* 0.8.11 통화 중 · 화면이 가려짐 · 휴대폰이 다른 통화 중이면 20초 뒤 다시 봄 (늦은 신호 하나로 건너뛰지 않음) */
  async function speaker(c) {
    const au = c.au, say = t => { c.say = t; paint(c); clearTimeout(c.sayT); c.sayT = setTimeout(() => { if (c.say === t) { c.say = c.held ? HOLDT : c.peerHold ? PHOLD : ''; paint(c); } }, 6000); };   /* 0.8.18 보류 안내로 되돌림 */
    const N = nat(); if (N) { try { const r = await N.speaker({ on: !c.spk }); c.spk = r && r.route ? (r.route === 'speaker' ? 1 : 0) : r && r.on ? 1 : 0; if (!c.nbDone) c.spkWant = c.spk ? 1 : 0; paint(c); } catch (e) { say('스피커로 바꾸지 못했어요'); } return; }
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
  /* 0.8.8 출입증을 이 기기에 보관: 앱을 새로 열어도 다시 씀 · 회원(MNM_CALL.who, 없으면 로그인 이메일)의 해시로 묶어 회원이 바뀌거나 로그아웃(token 빔)이면 쓰지 않고 지움
     · 남은 시간이 이 통화의 최대 시간 + 1분보다 길 때만 씀 (통화 중에 표가 끝나 중계가 끊기지 않게) · 같은 때 여러 번 받으러 가지 않음 */
  const TKS = 'mnm-call-tk';
  const iceDrop = () => { iceC = null; try { localStorage.removeItem(TKS); } catch (e) { } };
  async function tkOwner(c) { let w = ''; try { w = typeof c.who === 'function' ? String(c.who() || '') : String(localStorage.getItem('kdp.em') || ''); } catch (e) { } w = w.trim().toLowerCase(); return w ? (await shaHex('mnm-call-tk|' + w)).slice(0, 24) : ''; }
  let iceF = null;
  /* 0.8.43 출입증 요청이 1.5초를 넘으면 어디서 늦었는지 기록 (이름 찾기 · 연결 · 보안 연결 · 서버 답) · 다른 주소의 서버는 Timing-Allow-Origin 을 보내야 단계 값이 나옴 (없으면 0) */
  function ttRec(u, el, p0) {
    if (el < 1500) return; let t = 'turnT:' + el;
    try { const E = performance.getEntriesByName(u).filter(x => p0 == null || x.startTime >= p0 - 5), e = E[E.length - 1]; if (e) { const d = x => Math.max(0, Math.round(x)); t += '/d' + d(e.domainLookupEnd - e.domainLookupStart) + '/c' + d(e.connectEnd - e.connectStart) + '/s' + d(e.secureConnectionStart ? e.connectEnd - e.secureConnectionStart : 0) + '/w' + d(e.responseStart - e.requestStart) + '/q' + d(e.requestStart - e.startTime); } } catch (z) { }
    ttLast = t; const c = cur; if (c) tmN(c, t);
    try { const L = JSON.parse(localStorage.getItem('mnm-call-tt') || '[]').filter(x => typeof x === 'string'); L.push(t); localStorage.setItem('mnm-call-tt', JSON.stringify(L.slice(-5))); } catch (z) { }   /* 0.8.45 걸린 시간 숫자만 5개 (날짜 · 시각 · 방 · 사람 없음 · 예전에 시각이 든 줄은 지움) */
  }
  let ttLast = '';
  async function iceUrl(need, to) {
    const c = window.MNM_CALL; if (!c || typeof c.iceUrl !== 'string' || !(/^https:\/\//.test(c.iceUrl) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(c.iceUrl) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname))) return null;
    const tok = typeof c.token === 'function' ? String(c.token() || '') : '', o = tok ? await tkOwner(c) : '';
    if (!tok || !o) { if (iceC && iceC.o) iceDrop(); else try { localStorage.removeItem(TKS); } catch (e) { } }   /* 로그아웃 · 회원을 모름: 보관한 표를 쓰지 않음 */
    if (!iceC && o) { try { const z = JSON.parse(localStorage.getItem(TKS) || 'null'); if (z && z.o === o && z.u === c.iceUrl && z.x > Date.now() && (iceOk(z.L) ? hasRelay(z.L) && z.e > Date.now() : z.L === null && (z.lim === 'day' || z.lim === 'all'))) { iceC = z; if (z.mx >= 10 && z.mx <= 600) MAX_CALL = Math.round(z.mx) * 60000; } else if (z) localStorage.removeItem(TKS); } catch (e) { } }
    if (iceC && iceC.o && iceC.o !== o) iceDrop();   /* 다른 계정 */
    const ok = z => z && z.u === c.iceUrl && z.x > Date.now() && (!z.L || !z.e || z.e - Date.now() >= (need || 0) + 60000);
    if (ok(iceC)) { limNow = iceC.lim; return iceC.L; }
    if (iceF) { const L = await iceF; if (ok(iceC)) { limNow = iceC.lim; return iceC.L; } return L; }   /* 받으러 간 것이 있으면 그것을 기다림 */
    iceF = iceGet(c, tok, o, to); try { return await iceF; } finally { iceF = null; }
  }
  async function iceGet(c, tok, o, to) {
    const ab = new AbortController(), t = setTimeout(() => ab.abort(), to || 8000);
    try {
      const f0 = Date.now(), p0 = performance.now(); let r, j; try { r = await fetch(c.iceUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: tok }), signal: ab.signal }); j = await r.json(); } finally { ttRec(c.iceUrl, Date.now() - f0, p0); }   /* 0.8.46 본문까지 읽은 뒤 · 이번 요청의 단계 시간만 */ if (!j || !j.ok || !j.r) { limNow = 'http' + r.status + (j && j.e ? ':' + String(j.e).slice(0, 20) : ''); return null; } limNow = String(j.r.lim || 'ok').slice(0, 12); const L = iceOk(j.r.ice) ? j.r.ice : null;
      const mx = +j.r.max; if (mx >= 10 && mx <= 600) MAX_CALL = Math.round(mx) * 60000;
      const ttl = +j.r.ttl || 0, mid = new Date(); mid.setHours(24, 0, 0, 0);   /* 출입증이 없으면 오늘 밤 12시까지 다시 묻지 않음 */
      const day = j.r.lim === 'day' || j.r.lim === 'all';   /* 하루 횟수가 찬 날만 자정까지 · 'off'(열쇠 아직 없음) · 'err'(잠깐 오류)는 ttl 뒤 다시 */
      iceC = { o, u: c.iceUrl, L, lim: limNow, x: !day && ttl >= 120 ? Date.now() + (Math.min(86400, ttl) - 60) * 1000 : mid.getTime(), e: ttl >= 120 ? Date.now() + Math.min(86400, ttl) * 1000 : 0, mx: mx >= 10 && mx <= 600 ? Math.round(mx) : 0 };
      if (o && (L ? hasRelay(L) && iceC.e : day)) try { localStorage.setItem(TKS, JSON.stringify(iceC)); } catch (e) { }   /* 중계가 든 표와 '오늘 횟수 끝'만 보관 (잠깐 오류는 앱을 새로 열면 다시 받음) */
      return L;
    } catch (e) { limNow = ab.signal.aborted ? 'slow' : 'net'; return null; } finally { clearTimeout(t); }
  }
  let limNow = '', prepP = null, prepN = 0, prepT = 0;
  function prepGo(k) {
    if (prepP) return prepP; if (Date.now() < prepT || (api && api.ice)) return Promise.resolve(false);
    prepP = (async () => { const need = typeof k === 'string' && k ? capOf({ dir: 'out', k }) : MAX_CALL, L = await iceUrl(need), ok = iceOk(L) && hasRelay(L); if (ok) prepN = 0; else if (limNow !== 'day' && limNow !== 'all') { prepN++; prepT = Date.now() + Math.min(600000, 30000 * 2 ** (prepN - 1)); } return ok; })().catch(() => false).finally(() => { prepP = null; });
    return prepP;
  }
  /* 연결 도우미를 못 받아도 통화는 시도함 (같은 망 · 집 와이파이는 대개 직접 이어짐) */
  async function iceList(need, to) { limNow = ''; try { const L = api && api.ice ? await api.ice() : await iceUrl(need, to); return iceOk(L) ? L : ICE0; } catch (e) { return ICE0; } }
  const needOf = c => c.dir === 'in' ? (c.mx ? Math.min(MAX_CALL, c.mx) : MAX_CALL) : capOf(c);   /* 0.8.8 이 통화에 필요한 표 길이 */
  const hasRelay = L => L.some(x => [].concat(x.urls).some(u => /^turns?:/.test(u)));
  /* 연결 실패 말: 까닭을 아는 대로 알려 줌 · 통화 도우미가 없었으면 그 까닭을 확인용으로 붙임 */
  const failT = c => c.relay && !c.tErr ? '연결하지 못했어요 · 인터넷 연결을 확인해 주세요' : limNow === 'day' ? '오늘 통화 도우미를 쓸 수 있는 횟수가 끝났어요 · 둘 다 와이파이에서 다시 걸어 주세요' : limNow === 'all' ? '오늘은 통화가 많아 연결하지 못했어요 · 둘 다 와이파이에서 다시 걸어 주세요' : `연결하지 못했어요 · 통화 도우미를 받지 못했어요 (확인용 코드: ${c.tErr ? 'T4' : tCode(limNow)})`;
  const BLK = '이 인터넷에서는 전화가 막혀 있어요 · 다른 와이파이나 데이터로 바꿔 주세요', WHY = { max: '통화 시간 한도가 다 되어 통화가 끝났어요', mic: '상대 휴대폰에서 마이크가 열리지 않았어요 · 잠시 뒤 다시 걸어 주세요', blk: '상대 쪽 인터넷에서 전화가 막혀 있어요 · 상대가 인터넷을 바꾼 뒤 다시 걸어 주세요', net: '연결하지 못했어요 · 인터넷이 불안정해요', relay: '상대 쪽에서 통화 도우미에 닿지 못해 비공개 전화를 잇지 못했어요 · 잠시 뒤 다시 걸어 주세요' };
  /* 0.5.3 연결 빨리: 후보를 다 모을 때까지(길면 3초) 기다리던 것 → 중계(relay) 후보가 하나 생기면(중계가 없으면 바깥 주소 후보) 0.25초 뒤 바로 보냄 · 그래도 최대 2초
     0.7.0 fast(상대가 뒤따라 보내기를 앎): 하나 생기면 바로 · 나머지는 'ice' 로 뒤따라 보냄. 모르면: 2초가 지나도 바깥에서 닿을 길이 하나도 없으면(느린 망) 2.5초 더 */
  const gathered = (pc, fast, rw) => new Promise(ok => {
    if (pc.iceGatheringState === 'complete') return ok(); let done = 0, q = 0, any = 0, t = 0; const end = () => { if (done) return; done = 1; clearTimeout(t); clearTimeout(q); ok(); };
    const want = pc._relay ? 'relay' : 'srflx', see = x => { if (/ typ (relay|srflx)/.test(x)) any = 1; if (!q && (x.includes(' typ ' + want) || (want === 'srflx' && x.includes(' typ relay')))) q = setTimeout(end, fast || pc._prv ? 0 : 250); };   /* 0.8.8 비공개: 중계 길 하나면 바로 (중계만 쓰므로 더 기다려도 나을 길이 없음) */
    t = setTimeout(() => { if (any || fast || rw) end(); else t = setTimeout(end, 2500); }, rw || (fast ? 900 : ICE_FAST));   /* 0.8.46 rw: 첫 중계 후보를 이만큼까지 기다림 */
    pc.addEventListener('icecandidate', e => { const x = e.candidate && e.candidate.candidate; if (!x) return end(); see(x); });
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') end(); });
  });
  /* 0.7.0 뒤따라 보내기: 설명서(SDP)를 보낸 뒤에 찾은 길. sdpOf 로 읽는 순간까지 찾은 길은 설명서 안에 들어 있음 */
  const sdpOf = c => { c.lc = []; const t = tune(c.pc.localDescription.sdp); return c.priv ? t.split('\r\n').filter(l => !/^a=candidate:/.test(l) || / typ relay( |$)/.test(l)).join('\r\n') : t; };   /* 0.8.2 검토 2: 보안은 중계 길만 내보냄 */
  function iceOut(c) { if (!c.tr || c.icT || !c.lc.length) return; c.icT = setTimeout(() => { c.icT = 0; if (cur !== c || (live(c.pc) && !(Date.now() - (c.cellNeg || 0) < 10000)) || !c.lc.length) return;   /* 0.8.46 LTE 로 옮기는 협상 10초 동안은 옛 길이 살아 있어도 새 후보를 보냄 */ send(c, 'ice', { n: (c.icN = (c.icN || 0) + 1), c: c.lc.splice(0, 12) }).catch(() => { }); }, 150); }
  function iceIn(c, L) { if (Array.isArray(L)) L.slice(0, 20).forEach(x => { if (typeof x === 'string' && x.length < 400 && /^candidate:/.test(x) && c.rc.length < 60) { c.rc.push(x); if (/ typ relay/.test(x)) c.rcR = 1; } }); const pc = c.pc; if (!pc || !pc.remoteDescription || c.st === 'in') return;   /* 0.8.0 벨이 울리는 동안(미리 준비)은 쌓아만 둠 */ c.rc.splice(0).forEach(x => pc.addIceCandidate({ candidate: x, sdpMLineIndex: 0, sdpMid: '0' }).catch(() => { })); }
  /* 0.7.3 윈도우 앱 '전화가 왔어요' 알림: 알림을 끈 방이면 띄우지 않음 (vault.js 1.20.0~ 이 quiet 를 줌 · 없으면 예전처럼) · 지우기(call(0))는 늘 함 */
  function deskRing(k) { try { if (!window.KDP_DESKTOP || !KDP_DESKTOP.call) return; if (api && api.quiet && api.quiet(k)) return; KDP_DESKTOP.call(1); } catch (e) { } }
  let micOk = 0;
  /* 0.7.1 회원 화면에는 영어 오류 이름 대신 짧은 코드:
     M1 허용 꺼짐(NotAllowedError · SecurityError) · M2 다른 앱이 씀(NotReadableError · AbortError) · M3 마이크 없음(NotFoundError · OverconstrainedError) · M4 답 없음(MicLate) · M9 그 밖
     T0 도우미 주소 없음(none) · T1 꺼 둠(off) · T2 서버 오류(err) · T3 그 밖 · T4 출입증 거절(401 · 403) */
  const MCODE = { NotAllowedError: 'M1', SecurityError: 'M1', NotReadableError: 'M2', AbortError: 'M2', NotFoundError: 'M3', OverconstrainedError: 'M3', MicLate: 'M4' };
  const tCode = x => ({ none: 'T0', '': 'T0', off: 'T1', err: 'T2' }[x || ''] || 'T3');
  /* 0.7.1 서버 연결이 바로 끊기면 'Failed to fetch' 같은 영어가 그대로 보이던 것 → 한글이 없는 말은 바꿈 */
  const noRe = e => !!(e && (e.no || /업데이트|새로 받|구독 회원 전용|오늘 걸 수 있는|번을 다 썼|옛 판/.test(String(e.message || ''))));
  const korOf = (e, d) => { const m = String((e && e.message) || ''); return !m ? d : /[가-힣]/.test(m) ? m : '서버에 닿지 않아요 · 인터넷을 확인하고 다시 걸어 주세요'; };
  const MICI = "목소리를 상대에게 보내려고 마이크를 써요. 휴대폰이 '녹음'이라고 물어도 말앤말은 녹음하거나 저장하지 않아요.", MIK = 'mnm-call-mi';
  async function permOf() { try { const p = await Promise.race([navigator.permissions.query({ name: 'microphone' }), nap(300)]); return (p && p.state) || ''; } catch (e) { return ''; } }
  /* 0.8.14 허락을 물을 수 있을 때: 우리 안내를 먼저 보이고(처음 한 번은 1.2초 먼저), 화면에 '마이크 허용을 기다리고 있어요' */
  async function mic(c) {
    if (!c) return mic1(c);
    c.micW = (c.micW || 0) + 1; if (c.micSlow) paint(c); tmN(c, 'micA'); try { const m = await mic1(c); tmN(c, 'micO'); return m; } catch (e) { tmN(c, 'micX:' + String(e && (e.code || e.name) || 'x').slice(0, 20)); throw e; } finally { c.micW--; if (cur === c && c.micSlow && !c.micW) paint(c); }
  }
  async function mic1(c) {
    const ps = micOk ? 'granted' : await permOf(), ask = !micOk && ps !== 'granted' && ps !== 'denied';
    if (!c || !ask) return mic0(ps);
    const sb = c.say, so = c.sayOth; c.micAsk = 1; c.say = MICI; paint(c); let first = 0; try { first = !localStorage.getItem(MIK); } catch (e) { }
    try { if (first) { await nap(300); if (cur !== c) throw new Error('끝남'); }   /* 0.8.18 1.2초 → 0.3초 (첫 통화가 1초 넘게 늦던 것) · 0.8.21 되살림: 느린 망 늦음은 판과 무관했음(번갈아 112통화씩) */ const m = await mic0(ps); try { localStorage.setItem(MIK, '1'); } catch (e) { } return m; }
    finally { c.micAsk = 0; if (c.say === MICI) c.say = sb === MICI || (sb && sb === so && c.sayOth !== so) ? '' : sb || ''; if (cur === c) paint(c); }   /* 0.8.16 그 사이 지워진 '다른 통화 중' 글은 되돌리지 않음 */
  }
  async function mic0(ps) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) throw new Error('이 브라우저에서는 통화할 수 없어요');
    /* 0.7.0 마이크가 끝내 안 열리는 때(앱이 쉬다 깬 뒤 첫 부름에 답이 없는 일): 이미 허용된 기기면 4초, 물어보는 중일 수 있으면 6초 뒤 한 번 더 불러 먼저 열린 것을 씀 (물어보는 창이 떠 있어도 한 번 누르면 둘 다 풀림) · 10초(물어보는 중이면 40초 · 이 창에서 한 번 열렸던 기기는 20초)까지 */
    const get = a => new Promise((ok, no) => {
      let done = 0, left = 0, er = null, t1 = 0, t2 = 0; const end = (f, v) => { if (done) { if (v && v.getTracks) v.getTracks().forEach(t => t.stop()); return; } done = 1; clearTimeout(t1); clearTimeout(t2); f(v); };
      const go = () => { if (done) return; left++; navigator.mediaDevices.getUserMedia({ audio: a, video: false }).then(v => { micOk = 1; end(ok, v); }, e => { er = er || e; if (!--left) end(no, er); }); }, late = () => end(no, Object.assign(new Error('mic late'), { name: 'MicLate' }));
      const set = (a, b) => { if (done) return; clearTimeout(t1); clearTimeout(t2); t1 = setTimeout(go, a); t2 = setTimeout(late, b); };
      let was = 0; try { was = !!localStorage.getItem(MIK); } catch (e) { } const k = micOk; go(); if (k) set(4000, 20000); else set(was ? 3000 : 6000, 40000);   /* 0.8.18 이 기기에서 전에 열린 적 있으면 3초 뒤 다시 부름 */ try { navigator.permissions.query({ name: 'microphone' }).then(p => { if (p.state === 'granted') set(4000, 10000); }).catch(() => { }); } catch (e) { }
    });
    try { return await get({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }); }
    catch (e) {
      const nm = e && e.name; if (nm !== 'NotAllowedError' && nm !== 'SecurityError' && nm !== 'MicLate') { try { return await get(true); } catch (z) { } }   /* 기기가 소리 다듬기를 못 하면 그냥 마이크로 한 번 더 */
      const kind = nm === 'MicLate' ? 'late' : nm === 'NotReadableError' || nm === 'AbortError' ? 'busy' : nm === 'NotFoundError' || nm === 'OverconstrainedError' ? 'none' : 'perm';
      throw Object.assign(new Error({ perm: '마이크 허용이 꺼져 있어요', busy: '다른 앱이 마이크를 쓰고 있어요', none: '마이크를 찾을 수 없어요', late: '마이크가 열리지 않아요' }[kind]), { mic: kind, code: MCODE[nm] || 'M9' });
    }
  }
  /* 0.7.0 통화 중 마이크가 끊기면(이어폰을 뽑음 · 다른 앱이 가져감) 다시 켬: 그대로 두면 상대에게 내 소리가 안 감 */
  /* 0.8.9 통화 중 마이크가 멈춤: 'ended' 이거나 'mute' 가 4초 넘게 안 풀림 (아이폰 '오디오 녹음 중단' [확인] 등)
     → 화면에 알리고 다시 켜 봄 · 안 되면 [마이크 다시 켜기] 단추 · 화면이 가려져 있거나(다른 전화) 휴대폰이 다른 통화 · 보류 중이면 기다렸다가 봄 */
  const MIC1 = '마이크가 멈췄어요 · 다시 켜는 중이에요', MIC2 = '마이크가 멈췄어요 · 아래 [마이크 다시 켜기]를 눌러 주세요';
  const micOn = c => cur === c && (c.st === 'talk' || c.st === 'conn');
  const micBad = c => { const k = c.ms && c.ms.getAudioTracks()[0]; return !k || k.readyState === 'ended' || k.muted || !!c.txBad; };   /* 0.8.22 txBad: 마이크는 멀쩡해도 보내는 줄에 끼우지 못함 */
  const txRe = c => setTimeout(async () => { if (cur !== c || !c.tx || !c.ms) return; const k = c.ms.getAudioTracks()[0]; if (!k || c.tx.sender.track === k) return; try { await c.tx.sender.replaceTrack(k); } catch (e) { if (cur === c && c.tx.sender.track !== k) { c.txBad = 1; micFix(c); } } }, 1000);   /* 0.8.22 끼우기 실패: 1초 뒤 한 번 더 · 또 안 되면 마이크를 새로 열어 끼움 */
  const micGone = c => { const k = c.ms && c.ms.getAudioTracks()[0]; return !k || k.readyState === 'ended'; };
  async function micOther() { const N = nat(); if (!N || !N.state) return false; try { const v = await Promise.race([N.state(), nap(500)]); return !!(v && (newApp(v) ? v.hold : v.other)); } catch (e) { return false; } }   /* 0.8.15 새 앱(1.0.20~)은 hold 를 믿고 옛 앱은 other 만 */
  /* 0.8.11 마이크 받기에 한도 (저절로 8초 · 누른 때 20초: 허락 창) · 늦게 온 것은 끔 */
  async function gum(ms) { let late = 0; const P = navigator.mediaDevices.getUserMedia({ audio: true, video: false }); P.then(m => { if (late) m.getTracks().forEach(t => { try { t.stop(); } catch (e) { } }); }, () => { }); return Promise.race([P.then(m => m, () => null), nap(ms).then(() => { late = 1; return null; })]); }
  /* 새 마이크를 받아 바꿔 끼움 · 그 사이 통화가 끝났거나 다른 길이 이미 바꿨으면 새 것을 끄고 지금 상태로 답함 · 받은 트랙은 끼우기 전에 msOld 에 넣어 끝날 때 꼭 꺼짐 */
  async function micNew(c, hand) {
    const was = c.ms, m = await gum(hand ? 20000 : 8000); if (!m) return false; const n = m.getAudioTracks()[0], drop = () => m.getTracks().forEach(t => { try { t.stop(); } catch (e) { } }), now = () => micOn(c) && !micBad(c);
    if (!n || !micOn(c) || c.ms !== was) { drop(); return now(); } (c.msOld = c.msOld || []).push(n); n.enabled = !c.mute && !c.held;
    const sd = c.pc && c.pc.getSenders().find(x => !x.track || x.track.kind === 'audio'); try { if (sd) await sd.replaceTrack(n); c.txBad = 0; } catch (e) { drop(); return false; }
    if (!micOn(c) || c.ms !== was) { drop(); return now(); }
    c.ms = m; if (was) was.getTracks().forEach(t => { try { t.stop(); } catch (e) { } }); meterOff(c); c.mReset = 1; micSet(c); micKeep(c); reroute(c); if (iosWeb()) { if (c.au && c.rs && c.au.srcObject === c.rs) { c.au.srcObject = null; c.au.srcObject = c.rs; } auOn(c); } await nap(800);   /* 0.8.18 아이폰: 마이크를 다시 연 직후 한 번 다시 붙임 */ if (!micOn(c) || c.ms !== m) return now(); return !(n.muted || n.readyState === 'ended');
  }
  async function micFix(c, hand) {
    if (!micOn(c) || c.micBusy || !c.ms) return; c.micBusy = 1;
    try {
      if (!hand) {
        if (c.held || (document.hidden && !micGone(c))) { c.micWait = 1; return; }
        if (await micOther()) { c.micWait = 1; clearTimeout(c.mwT); c.mwT = setTimeout(() => { if (cur === c && c.micWait) micFix(c); }, 3000); return; }
        if (!micBad(c)) { micClear(c); return; }
      }
      c.micWait = 0;
      if (!c.micX) { c.micX = 1; c.say = MIC1; paint(c); }
      const N = hand ? 1 : 3;
      for (let i = 0; i < N && micOn(c); i++) { if (!hand && !micBad(c)) { micClear(c); return; } const t0 = Date.now(); if (await micNew(c, hand)) { micClear(c); return; } if (Date.now() - t0 > 7000) break; if (!hand && i < N - 1) await nap(1500); }   /* 받기가 답하지 않았으면 더 기다리지 않고 단추 */
      if (micOn(c) && !micBad(c)) { micClear(c); return; }   /* 그 사이 원래 마이크가 돌아옴 */
      if (micOn(c)) { clearTimeout(c.muT); if (document.hidden) c.micWait = 1; c.micX = 2; c.say = MIC2; paint(c); }
    } finally { c.micBusy = 0; }
  }
  function micClear(c) { c.micWait = 0; if (!c.micX) return; c.micX = 0; if (c.say === MIC1 || c.say === MIC2) c.say = ''; paint(c); }
  document.addEventListener('visibilitychange', () => { const c = cur; if (!document.hidden && c && c.micWait) setTimeout(() => { if (cur === c && micBad(c)) micFix(c); else if (cur === c) c.micWait = 0; }, 1500); });
  /* 0.8.11 'ended' 도 같은 길(micFix) 하나로: 따로 돌던 되풀이가 단추와 겹쳐 마이크를 하나 더 열고 남기던 것 */
  function micKeep(c) {
    const k = c.ms && c.ms.getAudioTracks()[0]; if (!k) return; const mine = () => cur === c && !!c.ms && c.ms.getAudioTracks()[0] === k;
    const muted = () => { clearTimeout(c.muT); c.muT = setTimeout(() => { if (mine() && k.muted) micFix(c); }, 4000); };
    k.addEventListener('mute', muted);
    k.addEventListener('unmute', () => { clearTimeout(c.muT); if (mine() && c.micX) micClear(c); });
    k.addEventListener('ended', () => { if (mine()) setTimeout(() => { if (mine()) micFix(c); }, 500); });
    if (k.muted) muted();   /* 처음부터 꺼진 채 온 트랙 */
  }
  /* 0.3.1 마이크를 못 쓸 때: 기기마다 '한 번만 바꾸면 다음부터 묻지 않는' 곳을 알려 줌 (웹은 권한을 스스로 켤 수 없음) */
  function helpOf(kind) {
    if (kind === 'busy') return '전화 · 녹음 · 영상 통화 중인 다른 앱을 끈 뒤 다시 해 주세요.';
    if (kind === 'late') return '앱을 완전히 닫았다가 다시 연 뒤 해 주세요. 마이크를 물어보는 창이 떠 있으면 \'허용\'을 눌러 주세요.';
    if (kind === 'none') return '이어폰이나 마이크 연결을 확인한 뒤 다시 해 주세요.';
    const ua = navigator.userAgent, ios = /iP(hone|ad|od)/.test(ua) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1), nat = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    if (nat) return '휴대폰 설정 → 애플리케이션 → 말앤말 → 권한 → 마이크 → \'허용\'으로 바꿔 주세요.';
    const pwa = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    if (ios && pwa) return '홈 화면 앱은 사파리 설정과 따로 마이크 허락을 기억해요. 앱을 완전히 닫았다가 다시 열고, 마이크를 물어보면 \'허용\'을 눌러 주세요. 묻지 않고 또 막히면 사파리 창에서 말앤말을 열어 전화해 주세요. (홈 화면 아이콘을 지우면 이 기기에 둔 자료도 함께 지워질 수 있으니 지우지 마세요)';
    if (ios) return '아이폰 설정 → 앱 → Safari → 마이크 → \'허용\'으로 한 번만 바꾸면 다음부터 묻지 않아요. 그다음 말앤말을 완전히 닫았다가 다시 열어 주세요. (물어볼 때 \'허용\'을 눌러도 돼요)';
    if (/Android/.test(ua)) return '주소창 옆 자물쇠(설정) → 권한 → 마이크 → \'허용\'으로 바꿔 주세요.';
    return '주소창 왼쪽 아이콘 → 마이크 → \'허용\'으로 바꾼 뒤 다시 해 주세요.';
  }
  /* 0.4.0 다시 잇기: 건 쪽이 새 길 찾기(ICE restart) 제안을 보내고, 받은 쪽은 건 쪽에 부탁만 함 (둘이 동시에 내지 않게) */
  const live = pc => pc && (pc.connectionState === 'connected' || /^(connected|completed)$/.test(pc.iceConnectionState));
  /* 0.7.0 끊김과 되살아남을 '소리 조각이 실제로 들어오는지'로도 봄: 망이 바뀌거나 승강기에 타면 3초 만에 알아챔(브라우저가 알려 주기까지는 6~7초) · 한쪽만 이어진 것을 다 이어졌다고 여기지 않음 */
  function rxSee(c, t) {
    const pc = c.pc; if (!pc || t - (c.rxQ || 0) < 900) return; c.rxQ = t;
    pc.getStats().then(R => { if (cur !== c || c.pc !== pc) return; let n = 0; R.forEach(r => { if (r.type === 'inbound-rtp' && (r.kind || r.mediaType) === 'audio') n += r.packetsReceived || 0; }); if (n === c.rx) return; c.rx = n; c.rxAt = Date.now(); if (c.say === NORX) { c.say = ''; paint(c); } if (c.dumb) { c.dumb = 0; if (c.say === DUMB) c.say = ''; paint(c); } }).catch(() => { });
  }
  const NORX = '상대 소리가 아직 들어오지 않아요 · 연결을 확인하는 중이에요', DUMB = '상대 소리가 들어오지 않아요 · 상대가 다른 앱을 쓰는 중일 수 있어요', reOff = c => { c.re = 0; clearInterval(c.reT); clearTimeout(c.gone); };
  /* 0.8.14 상대 소리가 실제로 재생되는지 봄: 멈춰 있으면 다시 재생 · 두 번 안 되면 [소리 켜기] (아이폰은 마이크가 열리기 전 재생을 막을 수 있음) */
  const AUXT = '상대 소리가 막혔어요 · 아래 [소리 켜기]를 눌러 주세요', AUXF = '소리를 켜지 못했어요 · 휴대폰 소리 설정을 확인한 뒤 다시 눌러 주세요';
  const msLive = c => !!(c.ms && c.ms.getAudioTracks().some(t => t.readyState === 'live'));
  function auOn(c, force) { const au = c && c.au; if (cur !== c || !au || !c.rs || c.st === 'in' || (!force && !msLive(c))) return; if (au.srcObject !== c.rs) { if (c.am == null) c.am = msLive(c) ? 1 : 0; au.autoplay = true; au.srcObject = c.rs; } auPlay(c); }   /* 0.8.15 아이폰 웹: 소리 요소 · 상대 스트림 · 마이크가 모두 있을 때만 붙이고 재생 */
  function auPlay(c) { const au = c && c.au; if (cur !== c || !au || !au.srcObject || c.st === 'in') return; if (!au.isConnected) document.body.appendChild(au); if (!au.paused) { if (c.auX) { c.auX = 0; if (c.say === AUXT || c.say === AUXF) c.say = ''; paint(c); } return; }
    const ok = () => { if (cur === c && c.auX) { c.auX = 0; if (c.say === AUXT || c.say === AUXF) c.say = ''; paint(c); } }; au.play().then(ok, er => (c.pErr = (er && er.name) || 'x', setTimeout(() => { if (cur !== c || c.au !== au || !au.paused) return; au.play().then(ok, () => { if (cur === c && c.au === au && au.paused && /^(talk|conn)$/.test(c.st) && !c.auX) { c.auX = 1; if (!c.say || c.say === NORX) c.say = AUXT; paint(c); } }); }, 700))); }
  function reDone(c) { if (cur !== c || !c.re || !live(c.pc) || Date.now() - (c.rxAt || 0) > 1500) return false; reOff(c); paint(); auOn(c); auPlay(c); return true; }
  /* 길은 살아 있는데 소리만 안 옴 = 상대 마이크가 멈춘 것(휴대폰 전화를 받는 중 등): 끊지 않고 알려만 줌 */
  const dumb = c => { reOff(c); c.dumb = 1; c.say = DUMB; paint(c); };
  function goneT(c) { clearTimeout(c.gone); c.gone = setTimeout(() => { if (cur !== c || !c.re) return; if (live(c.pc)) { dumb(c); return; } send(c, 'bye', { w: 'net' }).catch(() => { }); finish('연결이 끊겼어요 · 다시 걸어 주세요', 1, null, c.dir === 'out'); }, GONE); }
  function lost(c) {
    if (cur !== c || c.re) return; c.re = 1; c.reAt0 = Date.now(); paint(); kick(1); let n = 0;
    const go = () => { if (cur !== c || !c.re || reDone(c)) return; if (n >= 1 && c.cell && !c.cellBk && !live(c.pc) && Date.now() - (c.cellAt || 0) >= 8000) { n++; cellBack(c, 'lost'); return; }   /* 0.8.46 LTE 에 적어도 8초는 줌 */   /* 0.8.45 LTE 인 채 첫 다시 잇기(4.5초)에도 소리가 안 오고 길도 죽었을 때만 와이파이로 */ if (n >= 2 && live(c.pc)) { dumb(c); return; } if (n++) kick(); again(c); };
    go(); clearInterval(c.reT); c.reT = setInterval(go, RE_EVERY);
    goneT(c);
  }
  /* 새 길로 다시: 건 쪽이 제안하고, 받은 쪽은 부탁만 함 */
  function again(c, f) { tmN(c, 'again'); if (c.dir === 'out') reOffer(c); else send(c, 'rsq', Object.assign({ n: (c.rqN = Math.max(c.rqN || 0, c.n || 0) + 1) }, f ? { f: 1 } : {})).catch(() => { }); }   /* 0.8.44 f: 받은 쪽이 LTE 로 옮김 · 길이 살아 있어도 새로 */
  /* 0.7.0 다시 이을 때는 지금 쓸 수 있는 출입증으로 (늦게 왔거나, 틀렸다고(401) 한 것은 버리고 새로 받음) */
  async function fresh(c, ms) { if (c.tErr) { iceDrop(); c.tErr = 0; } const L = await Promise.race([iceList(needOf(c)), nap(ms)]), pc = c.pc; if (cur !== c || !pc || !iceOk(L) || !hasRelay(L)) return; c.relay = pc._relay = true; try { pc.setConfiguration(cfgOf(c, L)); } catch (e) { } }
  /* 0.7.0 앞 제안에 답이 안 온 채(have-local-offer)면 그 뒤로는 영영 다시 못 하던 것 → 되돌리고(rollback) 새로 · 되돌리지 못하는 기기는 같은 제안을 새 번호로 다시 보냄 · 보내기는 끝을 기다리지 않음(죽은 연결에 매달리지 않게) */
  async function reOffer(c) {
    const pc = c.pc; if (!pc || c.reBusy || pc.signalingState === 'closed') return; c.reBusy = Date.now();
    try {
      await fresh(c, 3000); if (cur !== c) return;
      let old = 0; if (pc.signalingState === 'have-local-offer') { try { await pc.setLocalDescription({ type: 'rollback' }); } catch (e) { old = 1; } } if (cur !== c) return; if (!old && pc.signalingState !== 'stable') return;
      c.n = (c.n || 0) + 1; c.stale = 0; if (!old) { await pc.setLocalDescription(await pc.createOffer({ iceRestart: true })); await gathered(pc, c.tr, c.priv && Date.now() - (c.cellNeg || 0) < 10000 ? 2000 : 0); }   /* 0.8.46 비공개 + LTE 협상: 중계 후보 없이 제안이 나가지 않게 2초까지 */ if (cur !== c) return;
      c.roAt = Date.now(); send(c, 'rst', { sdp: sdpOf(c), n: c.n }).catch(() => { }); iceOut(c);
    } catch (e) { } finally { c.reBusy = 0; }
  }
  /* 0.7.0 망이 바뀌면(와이파이 ↔ 데이터) 통화 중만이 아니라 벨이 울릴 때 · 잇는 중에도: 서버 연결을 바로 확인하고, 앞서 알린 길은 못 쓰므로 새 길로 */
  let ncT = 0;
  function netChange() {
    const c = cur; if (!c || c.st === 'err') return; clearTimeout(ncT); ncT = setTimeout(() => {
      if (cur !== c) return; c.ncAt = Date.now(); kick(1); if (c.st === 'talk' && c.pc) lost(c); else if (c.st === 'conn' && c.pc && c.pc.remoteDescription && (c.dir === 'out' || c.sdpOut)) again(c); else if (c.st === 'in' && c.dir === 'in') preRe(c); else c.stale = 1;   /* 0.8.2 검토 12 */
    }, 400);
  }
  window.addEventListener('online', netChange); if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', netChange);
  /* 0.7.0 서버 연결이 살아 있는지 바로 확인 — 죽은 연결은 산 것처럼 보여(와이파이 ↔ 데이터 · 앱이 쉬다 깸) 전화 신호가 안 나가고 안 들어옴 */
  const nap = ms => new Promise(r => setTimeout(r, ms));
  let kickAt = 0, kickT = 0;
  function kick(hard) {   /* 답: 이번에 확인했으면 true */
    try {
      if (api && api.alive) { const c = cur; Promise.resolve(api.alive(hard ? 1500 : 2500)).then(v => { if (c && cur === c) c.srvX = v === false ? c.srvX || Date.now() : 0; }).catch(() => { }); return true; }
      if (document.visibilityState !== 'visible') return false; const w = (hard ? 1000 : 3000) - (Date.now() - kickAt);
      if (w > 0) { if (hard && !kickT) kickT = setTimeout(() => { kickT = 0; if (cur) kick(1); }, w); return false; }   /* 급한 확인은 버리지 않고 조금 뒤에 꼭 함 */
      kickAt = Date.now(); document.dispatchEvent(new Event('visibilitychange')); return true;   /* 예전 자료함: 이때 연결을 4초 안에 확인하고 죽었으면 새로 이음 */
    } catch (e) { return false; }
  }
  /* ---------- 0.7.0 지키는 눈 ----------
     통화마다 0.5초에 한 번: 지금 단계(ph)와 걸린 시간을 보고 할 일을 함. 화면이 얼었다 깬 동안(타이머가 멈춘 때)은 세지 않음 */
  const NORING = '아직 받지 않아요 · 상대가 다른 통화 중이거나 휴대폰이 꺼져 있을 수도 있어요';
  const NONEW = '상대에게 벨을 울릴 수 없는 것 같아요 · 조금만 더 기다려 볼게요';
  const CELLW = '와이파이가 약해요 · LTE로 옮겨 볼게요';
  const RINGT = '벨이 울리고 있어요', NOREACH = '상대 휴대폰에 벨이 울리지 않은 것 같아요 · 꺼져 있거나 인터넷이 끊겼을 수 있어요'   /* 0.8.34 막 거절 · 소식 유실일 수도 있어 단정하지 않음 */;
  const sayRing = (c, t) => { if (c.oth || (c.say && c.say !== c.sayOth)) return; c.say = c.sayOth = t; paint(c); };   /* 0.8.32 '다른 통화 중' · 다른 안내가 먼저 */
  const tm = (c, n) => { if (c.priv) return; const L = c.tl = c.tl || []; if (L.length < 40 && !L.some(x => x[0] === n)) L.push([n, Date.now() - (c.t00 || (c.t00 = Date.now()))]); };   /* 0.8.28 단계별 때(통화 시작부터 ms) · 이름 · 주소 · 방 번호 없음 · 비공개 전화는 남기지 않음 */
  const tmN = (c, n) => { if (c.priv) return; const L = c.tl = c.tl || []; if (L.length < 40) L.push([n, Date.now() - (c.t00 || (c.t00 = Date.now()))]); };   /* 0.8.29 되풀이되는 일(다시 찾기 · 길 상태)은 매번 */
  const ph = (c, p) => { tm(c, p); c.ph = p; c.ph0 = c.ph1 = Date.now(); c.act = 0; const w = c.slow || c.micSlow; c.slow = c.micSlow = 0; if (w) paint(c); };   /* 0.8.17 마이크 글도 다음 단계에서 지움 */
  const slow = c => { if (!c.slow) { c.slow = 1; paint(c); } };
  function guard(c) { let at = Date.now(); c.gT = setInterval(() => { if (cur !== c) { clearInterval(c.gT); return; } const t = Date.now(), gap = t - at; at = t; if (gap > 4000) { c.ph0 += gap - 500; c.px = (c.px || t) + gap; if (c.rxAt) c.rxAt = t; kick(1); } try { step(c, t - c.ph0, t); } catch (e) { } }, 500); }
  const every = (c, el, from, gap) => { if (el < from) return false; const n = 1 + Math.floor((el - from) / gap); if (n <= c.act) return false; c.act = n; return true; };
  /* 0.8.41 나쁜 와이파이 → LTE: 통화 중 2초마다 받는 소리를 재고, 3번(6초) 잇달아 나쁘면 앱에 LTE 길을 부탁 → 되면 새 길로 다시 이음 · 한 통화에 한 번 · 앱이 cell 을 모르면(옛 앱 · 웹 · 아이폰) 아무것도 안 함 */
  const canCell = () => { const N = nat(); return !!(N && typeof N.cell === 'function' && !natIos()); };
  async function wq(c) {
    if (c.wqBusy || !c.pc || !canCell()) return; c.wqBusy = 1;
    try {
      const r = await c.pc.getStats(); let rx = null, ls = null, rtt = null, pid = null, ofl = null, ort = null; const P = {};
      r.forEach(x => { if (x.type === 'inbound-rtp' && (x.kind || x.mediaType) === 'audio') { rx = x.packetsReceived || 0; ls = x.packetsLost || 0; } else if (x.type === 'remote-inbound-rtp' && (x.kind || x.mediaType) === 'audio') { ofl = x.fractionLost; ort = x.roundTripTime; } else if (x.type === 'transport' && x.selectedCandidatePairId) pid = x.selectedCandidatePairId; else if (x.type === 'candidate-pair') P[x.id] = x; });
      const cp = (pid && P[pid]) || Object.values(P).find(x => x.nominated && x.state === 'succeeded'); if (cp && cp.currentRoundTripTime != null) rtt = cp.currentRoundTripTime;
      if (cp) { const lid = cp.localCandidateId || cp.id; if (c.cell && !c.cellMv && lid && lid !== c.cellPid) { c.cellMv = 1; tmN(c, 'cellMv'); paint(c); } c.wqPid = lid; }   /* 0.8.46 LTE 를 잡은 뒤 실제로 고른 길(내 후보)이 바뀌었는지 */
      if (cur !== c || c.st !== 'talk' || rx == null) return;
      const q0 = c.wq0; c.wq0 = [rx, ls]; if (!q0) return;
      if (Date.now() - (c.cellAt || 0) < 8000) { c.wqBad = 0; return; }   /* 옮긴 · 돌아온 직후 8초는 쉼 */
      if (Date.now() - (c.ncAt || 0) < 8000 && c.re && live(c.pc)) return;   /* 0.8.46 망이 바뀐 직후엔 길이 살아 있는 채 다시 잇는 동안만 쉼 · 셈은 그대로 둠 (죽은 와이파이면 바로 셈) */
      const dr = rx - q0[0], dl = Math.max(0, ls - q0[1]), loss = dr + dl > 0 ? dl / (dr + dl) : 1;
      const outBad = (ofl != null && ofl >= 0.15) || (ort != null && ort >= 0.8) || (rtt != null && rtt >= 0.8);   /* 0.8.42 상대가 받은 내 소리도 나쁠 때만 = 내 쪽 망 탓일 때 (상대만 나쁜 망이면 옮기지 않음) */
      const z = dr === 0 && !c.dumb && !c.peerHold && !c.held && !(c.re && live(c.pc) && Date.now() - (c.reAt0 || 0) < 8000);   /* 0.8.44 상대 마이크 멈춤 · 보류 · 다시 잇기 첫 8초의 '묶음 0개'는 세지 않음 */
      const bad = dr === 0 ? z : (loss >= 0.15 || (rtt != null && rtt >= 0.8)) && outBad;   /* 묶음이 아예 안 오면 어느 쪽인지 모름 → 앱이 와이파이 상태를 보고 wifiok 로 답함 */
      c.wqBad = bad ? (c.wqBad || 0) + 1 : 0; if (bad) tmN(c, 'wq:' + Math.round(loss * 100) + '/' + (rtt == null ? '-' : Math.round(rtt * 1000)));
      if (c.wqBad >= 3) { if (c.cell) cellBack(c, 'bad'); else cellGo(c); }
    } catch (e) { } finally { c.wqBusy = 0; }
  }
  async function cellGo(c) {
    if (c.cellTry || cur !== c) return; c.cellTry = 1; const N = nat(); cellHook(); tm(c, 'cellAsk'); let v = null; const rn0 = c.rn || 0;   /* 0.8.45 rn0 는 부르기 전에 */
    try { v = await Promise.race([N.cell({ on: true }), nap(5000)]); } catch (e) { }
    if (cur !== c || c.st === 'end') { if (v && v.ok) cellOff(); return; }
    if (!(v && v.ok)) { const why = (v && v.why) || 'x'; tmN(c, 'cellNo:' + why); if (!v || why === 'x' || !v.why) cellOff();   /* 0.8.42 시간 넘김 · 오류: 앱이 늦게 묶었을 수 있으니 놓기를 한 번 */
      c.cellN = (c.cellN || 0) + 1; if (c.cellN < 2 && /^(wifiok|nocell)$/.test(why)) setTimeout(() => { if (cur === c && c.st === 'talk' && !c.cell) { c.cellTry = 0; c.wqBad = 0; c.wq0 = null; } }, 60000);   /* 0.8.42 와이파이가 멀쩡했거나 LTE 가 없었으면 1분 뒤 한 번 더 물을 수 있음 */
      return; }
    c.cell = 1; c.cellAt = c.cellNeg = Date.now(); c.cellPid = c.wqPid || ''; c.cellMv = 0; tm(c, 'cell'); if (c.re) goneT(c);   /* 0.8.46 끊기 타이머 새로 · 고른 길이 바뀌면 'LTE 사용 중' */ if (!c.say) { c.say = CELLW; paint(c); setTimeout(() => { if (cur === c && c.say === CELLW) { c.say = ''; paint(c); } }, 6000); }
    kick(1); if (c.st === 'talk' && c.pc) { again(c, 1); if (c.dir === 'in') { let k = 0; const rq = () => { if (cur !== c || !c.cell || c.cellBk || (c.rn || 0) !== rn0 || ++k > 3) return; again(c, 1); setTimeout(rq, 3000); }; setTimeout(rq, 3000);   /* 0.8.45 새 제안이 올 때까지 3초마다 3번까지 */
      const ck = () => { if (cur !== c || !c.cell || c.cellBk || (c.rn || 0) !== rn0) return; if (c.re) { setTimeout(ck, 3000); return; } cellBack(c, 'old'); }; setTimeout(ck, 12000); } }   /* 0.8.45 옛 판 판단은 12초 · 다시 잇는 중에는 미룸 */   /* 새 길(LTE 포함)로 다시: 건 쪽은 새 제안, 받은 쪽은 표시(f) 단 부탁 · 7초 안에 새 제안이 없으면(건 쪽이 옛 판) LTE 를 놓고 와이파이 그대로 */
  }
  /* 0.8.44 LTE 에서 돌아오기: 옮긴 뒤에도 나쁘거나(8초 쉰 뒤 6초) 끊김 · 옛 판 상대 → 놓고 와이파이로 다시 이음 (한 통화에 한 번) */
  function cellBack(c, w) { if (!c.cell || c.cellBk || cur !== c) return; c.cellBk = 1; c.cell = 0; c.cellMv = 0; c.cellAt = Date.now(); c.wqBad = 0; tm(c, 'cellBack'); tmN(c, 'cellBack:' + w); paint(c); const P = w === 'app' ? Promise.resolve() : cellOff(); if (w === 'old') return; Promise.race([P, nap(1500)]).then(() => { if (cur === c && c.st === 'talk' && c.pc) { kick(1); again(c, 1); } }); }   /* 0.8.46 놓기를 기다린 뒤(1.5초까지) 서버 연결 확인 · 다시 이음 */
  function cellOff() { const N = nat(); if (N && typeof N.cell === 'function') { try { return Promise.resolve(N.cell({ on: false })).catch(() => { }); } catch (e) { } } return Promise.resolve(); }
  let cellHooked = 0;
  function cellHook() { if (cellHooked) return; const N = nat(); if (!N || !N.addListener || !canCell()) return; cellHooked = 1; try { N.addListener('cell', v => { const c = cur; if (c && v && v.on === false && c.cell) cellBack(c, 'app'); }); } catch (e) { } }   /* 0.8.46 앱이 스스로 LTE 를 놓았을 때 (이벤트 'cell' · {on:false}) */
  function step(c, el, t) {
    /* 받은 쪽: 건 쪽이 받았다는 답(rv)이 없으면 '받음'을 다시 보냄 (같은 번호 → 이미 받았으면 rv 만 다시 옴) */
    if (c.dir === 'in' && c.ansX && c.hA && c.rvd !== 1 && (c.ansN || 0) < 4 && t - c.ansAt > 3000) { c.ansN = (c.ansN || 0) + 1; c.ansAt = t; send(c, 'ans', c.ansX).catch(() => { }); }
    if (nat() && /^(talk|conn|out)$/.test(c.st) && t - (c.hlAt || 0) >= 1500) { c.hlAt = t; holdLook(c); }
    if (c.st === 'talk' && (!c.cellTry || (c.cell && !c.cellBk)) && t - (c.wqAt || 0) >= 2000) { c.wqAt = t; wq(c); }   /* 0.8.44 LTE 로 옮긴 뒤에도 재서 더 나쁘면 돌아감 */
    if (c.st === 'talk') { if (c.au && t - (c.apAt || 0) >= 1000) { c.apAt = t; if (c.auX && !c.au.paused) { c.auX = 0; if (c.say === AUXT || c.say === AUXF) c.say = ''; paint(c); } else if (lateAu() && !c.au.srcObject) auOn(c, c.t0 && t - c.t0 > 3000 && (!msLive(c) || c.micX === 2));   /* 0.8.17 마이크를 끝내 못 열어도 3초 뒤엔 상대 소리를 붙임 */ else if (c.au.paused && c.au.srcObject) auPlay(c); }   /* 0.8.16 [소리 켜기]가 보여도 다시 해 보기는 이어 감 · 저절로 살아나면 단추를 거둠 */ if (!c.lgAt) c.lgAt = t - 3000; if (t - c.lgAt >= 5000) { c.lgAt = t; lgTake(c); }   /* 0.8.28 첫 줄은 통화 2초 뒤 (소리가 나오기 전이라 세기가 없던 것) */ rxSee(c, t); if (c.re) reDone(c); else if (!c.dumb && c.rx && t - c.rxAt > 3000) lost(c); else if (!c.rx && !c.noRx && c.t0 && t - c.t0 > 5000) { c.noRx = 1; if (!c.say) { c.say = NORX; paint(c); } } return; }   /* 0.8.18 처음부터 상대 소리 조각이 하나도 안 옴 (상대가 소리를 끈 것은 조각이 계속 오므로 다름) */
    if (c.st === 'err') return;
    if (/^(make|off|conn)$/.test(c.ph) && t - c.ph1 > 60000) { dead(c, failT(c)); return; }
    if (c.ph === 'mic') { if (el > 2500) { if (c.micW) { if (!c.micSlow) { c.micSlow = 1; paint(c); } } else slow(c); } }   /* 0.8.17 실제로 마이크를 기다리는 동안만 마이크 글 · 미리 준비를 기다리는 것은 예전 글 */   /* 0.8.15 마이크를 기다리는 것은 '인터넷이 느려'가 아님 */
    else if (c.ph === 'make') { if (el > 2500) slow(c); if (el > (c.priv ? 20000 : 14000)) dead(c, '통화를 준비하지 못했어요 · 앱을 완전히 닫았다가 다시 열어 주세요'); }
    /* 신호 보내기: 서버의 '받았어요'가 없으면 연결을 확인하고, 9초에 한 번 더 보냄(상대는 같은 전화로 알고 넘김) */
    else if (c.ph === 'off') { if (el > 2500) slow(c); if (every(c, el, 1500, 4700)) kick(1); if (el > 9000 && c.offGo) { const f = c.offGo; c.offGo = null; f(); } if (el > 18000) dead(c, '서버에 닿지 않아요 · 인터넷을 확인하고 다시 걸어 주세요'); }
    /* 벨이 울리는 동안: 상대가 받았다는 신호를 놓치지 않게 서버 연결을 자주 확인 · 연결이 12초 넘게 안 살아나면 알리고 끝냄 */
    else if (c.ph === 'ring') { if (c.dir === 'out' && c.st === 'out' && !c.oth) { if (c.upW && !c.upR && !c.upX && t - c.upW > 15000) { c.upX = 1; sayRing(c, NOREACH); } else if (el > 15000 && !c.nrS && !c.upR && !c.upW) { c.nrS = 1; if (!c.say || c.say === c.sayOth) { c.say = c.sayOth = NORING; paint(c); } } }   /* 0.8.32 서버가 '기다려도 됨'(0)만 주고 15초 안에 '울렸음'(1)이 없으면 닿지 않은 것 · 아무것도 안 오면 예전 15초 안내 */   /* 0.8.28 답 없이 15초 → 안내 (울리는지 알 수 없어 잘라 말하지 않음 · '다른 통화 중'이 먼저) */ if (t - (c.kAt || c.ph0) >= (el < 15000 ? 3500 : 5000) && kick()) c.kAt = t; if (c.srvX && t - c.srvX > 12000) dead(c, '인터넷이 끊겨 상대에게 닿지 않아요 · 확인하고 다시 걸어 주세요'); }
    else if (c.ph === 'conn') {
      if (c.waitMic && c.micW && t - (c.wmAt || t) > 2500 && !c.micSlow) { c.micSlow = 1; paint(c); }   /* 0.8.29 길은 이어졌는데 마이크를 기다림 → '마이크를 여는 중' (예전엔 '연결하는 중'만) */
      if (live(c.pc)) return; if (el > 3500) slow(c); const n = Math.floor(el / 1500); if (n > (c.kn || 0)) { c.kn = n; if (n === 1 || n % 3 === 0) kick(n < 4); }
      const pc = c.pc, up = !!pc && /^(connected|completed)$/.test(pc.iceConnectionState);
      /* 이어지지 않으면 새 길로: 6.5초 · 그 뒤 5초마다, 또는 길 찾기가 실패로 끝나면 바로 */
      if (pc && pc.remoteDescription && (c.dir === 'out' || c.rvd) && !up && (c.icF ? t - (c.reAt || 0) > 2500 : t - (c.reAt || c.ph0) > (c.reAt ? 5000 : 6500))) { c.icF = 0; c.reAt = t; again(c); }
      /* 끝내기(오래 붙잡지 않음): 이 인터넷이 전화를 막으면 9초 · 둘 다 도우미가 없으면 11초 · 그 밖에는 15초. 망이 바뀌었거나 상대가 이제 막 들은 때는 그때부터 다시 셈 · 길은 찾았고 잠그는 중이면 20초 */
      const e2 = t - Math.max(c.ph0, c.rvAt || 0, c.ncAt || 0), blk = c.relay && !c.sawR && !c.tErr && (c.dir === 'out' || c.rvd === 1), none = !c.relay && c.off2 && !/ typ relay/.test(c.off2) && !c.rcR;
      if (e2 <= (up ? 20000 : blk ? 9000 : none ? 11000 : 15000) && el <= 30000) return;
      if (blk) dead(c, BLK, 'blk'); else if (!none && t - Math.max(c.px || 0, c.ph0) > 10000) dead(c, c.dir === 'in' && !c.rvd && !c.sawR ? '인터넷이 끊겼거나 약해요 · 확인하고 다시 걸어 주세요' : '상대 휴대폰에서 답이 없어요 · 다시 걸어 주세요'); else dead(c, failT(c));
    }
  }
  function dead(c, why, w) { if (cur !== c) return; send(c, 'bye', { w: w || 'net' }, c.dir === 'out' && c.st === 'out' && api && api.ringStop ? 2 : 0).catch(() => { }); finish(why, 1, null, c.dir === 'out'); }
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
    pc.getReceivers().forEach(r => { try { if ('jitterBufferTarget' in r) r.jitterBufferTarget = 40; } catch (e) { } });   /* 0.8.37 100 → 40ms: 좋은 망에서 늦음 약 40ms 줄고 끊김은 그대로(모의시험장 6가지 망 두 번씩) · 나쁜 망에서는 브라우저가 알아서 늘림 */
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
  const secRoom = k => /^g/.test(String(k || ''));   /* 0.8.1 자료함: 보안 대화방은 k 가 g 로 시작 · 그 밖의 보안 전화만 pcall (api.sec 는 걸기 전에 이미 true 라 쓰지 않음) */
  const privOf = (k, m) => { try { return !!((m && m.sec) || (api && api.sec && api.sec(k))); } catch (e) { return true; } };
  /* 0.5.1 보안 대화방 통화에만 작은 안내 (문구: 자료함 회신 12/27 권하는 글) */
  const PRIV = '비공개 전화<br>누구와 언제 몇 분 통화했는지 남기지 않아요';   /* 0.8.3 오너 결정 (관리방 12-30): 이름 '비공개 전화' · 하루 횟수는 서버가 셈(상대는 빼고) */
  function qSave(c) {
    if (c.priv) return;
    const q = c.q; if (!q || !q.n) return; try {
      const L = JSON.parse(localStorage.getItem('mnm-call-q') || '[]'); L.unshift({ day: new Date().toISOString().slice(0, 10),   /* 0.5.9 보안 점검: 정확한 통화 시각은 남기지 않음 */ sec: c.sec || 0, route: c.route || '', relay: !!c.relay, loss: +q.lossAll.toFixed(1), lossMax5s: +q.loss.toFixed(1), rttMax: Math.round(q.rtt), jitMax: Math.round(q.jit), sendKbps: q.kbps, re: c.n || 0, ver: VER });
      localStorage.setItem('mnm-call-q', JSON.stringify(L.slice(0, 20)));
    } catch (e) { }
  }
  const SKEW = 120000;
  function seenOff(id) {
    if (!id) return true; let L = []; try { L = JSON.parse(sessionStorage.getItem('mnm-call-seen') || '[]'); } catch (e) { }
    const t = Date.now(); L = L.filter(x => x && t - x[1] < 2 * RING + SKEW); if (L.some(x => x[0] === id)) return true;
    L.push([id, t]); try { sessionStorage.setItem('mnm-call-seen', JSON.stringify(L.slice(-50))); } catch (e) { } return false;
  }
  /* 0.6.0 보안 점검 2: 확인 번호에 '먼저 묶어 두기(commitment)'. 건 쪽이 난수 rA 의 지문(h)만 offer 에 넣고, 받은 쪽은 난수 rB 를 answer 에 넣고,
     건 쪽은 answer 를 받은 뒤에야 rA 를 보냄(rv). 확인 번호 = 두 지문 + rA + rB. 가운데서 가로채는 쪽이 번호를 맞추려고 열쇠를 여러 번 바꿔 보는 길을 막음.
     옛 판과 통화할 때(h 나 r 이 없음)는 예전 번호 그대로 */
  const okR = v => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v), okH = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
  const shaHex = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
  async function sas2(a, b, rA, rB) {
    const fp = fpOf; const x = [fp(a), fp(b)]; if (!x[0] || !x[1]) return '';
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode('mnm-call2|' + x.sort().join('|') + '|' + rA + '|' + rB))); return String(((d[0] << 16) | (d[1] << 8) | d[2]) % 10000).padStart(4, '0');
  }
  async function sasOf(a, b) {
    const fp = fpOf; const x = [fp(a), fp(b)]; if (!x[0] || !x[1]) return '';
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode('mnm-call|' + x.sort().join('|')))); return String(((d[0] << 16) | (d[1] << 8) | d[2]) % 10000).padStart(4, '0');
  }
  const cfgOf = (c, L) => c.priv ? { iceServers: L, iceTransportPolicy: 'relay' } : { iceServers: L };   /* 0.8.2 검토 2: 보안은 출입증과 상관없이 늘 중계만 */
  async function iceFor(c) {
    /* 0.7.0 출입증을 오래 기다리지 않음(건 쪽 4초 · 받은 쪽 2.5초): 늦게 오면 그때 새 길로 다시 이음. 보안 대화방은 주소가 드러나지 않게 끝까지(8초) 기다림 */
    const t0 = Date.now(), P = c.iceP || c.iceQ || iceList(needOf(c)); c.iceP = null; c.iceQ = P; P.then(z => { if (!c.priv && c.iceQ === P && !(iceOk(z) && hasRelay(z))) c.iceQ = null; }, () => { if (!c.priv && c.iceQ === P) c.iceQ = null; });   /* 0.8.4 중계 없는 출입증은 다시 쓰지 않음 · 0.8.5 일반만 (비공개는 어차피 한 번 더 받으므로 처음부터 다시 기다리지 않게) */   /* 0.8.2 같은 통화 안에서는 받는 중인 출입증을 다시 씀 (미리 준비를 놓고 예전 길로 갈 때 처음부터 다시 기다리지 않게) */ let L = await (c.priv ? P : Promise.race([P, nap(c.dir === 'out' ? 4000 : 2500)])); if (cur !== c) throw new Error('끝남');
    if (c.priv && !(iceOk(L) && hasRelay(L))) { iceDrop(); L = await iceList(needOf(c), Math.max(3000, Math.min(8000, 13000 - (Date.now() - t0)))); if (cur !== c) throw new Error('끝남');   /* 0.8.22 다시 받기 시간을 줄임 (두 번 다 답이 없을 때 상대가 15초 넘게 기다리던 것) · 0.8.23 첫 요청이 쓴 시간을 뺀 나머지(3~8초) · 0.8.24 여기 들어온 뒤 기다린 시간만 셈 (벨 · 허락 창 시간은 빼고) */ if (!(iceOk(L) && hasRelay(L))) { const e = new Error(limNow === 'day' ? '오늘 통화 도우미를 쓸 수 있는 횟수가 끝나 비공개 전화를 이을 수 없어요' : limNow === 'all' ? '오늘은 통화가 많아 비공개 전화를 이을 수 없어요 · 잠시 뒤 다시 걸어 주세요' : '통화 도우미에 닿지 못해 비공개 전화를 이을 수 없어요 · 잠시 뒤 다시 걸어 주세요'); e.relay = 1; throw e; } c.iceQ = Promise.resolve(L); }   /* 0.8.2 검토 2: 보안은 중계 출입증이 없으면 한 번 더 받고, 그래도 없으면 직접 연결로 내려가지 않고 끝냄 */
    if (!L) { L = ICE0; P.then(z => { if (cur !== c || !c.pc || c.st === 'talk' || !hasRelay(z)) return; if (c.st === 'in' && c.dir === 'in') { c.iceP = Promise.resolve(z); preRe(c); return; } c.relay = c.pc._relay = true; try { c.pc.setConfiguration(cfgOf(c, z)); } catch (e) { } if (c.st === 'conn' && c.pc.remoteDescription && (c.dir === 'out' || c.sdpOut)) again(c); else c.stale = 1; }); }   /* 0.8.2 검토 12: 답을 보내기 전이면 stale · 벨 중이면 다시 준비 */
    tm(c, L === ICE0 ? 'tk0' : 'tk'); return L;
  }
  function pcNew(c, L) {
    c.relay = hasRelay(L); c.lc = []; c.rc = c.rc || []; const pc = c.pc = new RTCPeerConnection(cfgOf(c, L)); pc._prv = !!c.priv;   /* 0.5.9 보안 점검: 보안 대화방은 통화 도우미(TURN)만 써서 받기 전에도 상대에게 내 IP 주소가 가지 않게 */ pc._relay = c.relay;
    pc.addEventListener('icecandidate', e => { const x = e.candidate && e.candidate.candidate; if (x && cur === c) { if (/ typ relay/.test(x)) c.sawR = 1; else if (c.priv) return; c.lc.push(x); if (c.sdpOut) iceOut(c); } });
    pc.addEventListener('icecandidateerror', e => { if (cur === c && (e.errorCode === 401 || e.errorCode === 403) && !c.sawR) c.tErr = e.errorCode; });   /* 출입증이 틀리거나 지남 → 다시 이을 때 새로 받음 */
    const au = c.au = document.createElement('audio'); au.autoplay = true; au.setAttribute('playsinline', ''); au.hidden = true; if (c.st !== 'in') document.body.appendChild(au);   /* 0.8.2 검토 1: 벨 중(미리 준비)에는 소리 요소를 붙이지 않음 · [받기] 뒤 ansGo 에서 붙이고 재생 */
    pc.ontrack = e => { if (cur !== c) return; try { const tr = e.track, f = () => { if (cur === c && !tr.muted) tm(c, 'rx1'); }; tr.addEventListener('unmute', f); } catch (z) { } c.rs = e.streams[0] || new MediaStream([e.track]);   /* 0.8.39 rx1 = 상대 소리 묶음이 처음 닿은 때 */ if (lateAu()) { auOn(c); return; } if (c.am == null) c.am = msLive(c) ? 1 : 0; au.srcObject = c.rs; if (c.st !== 'in') auPlay(c); };   /* 0.8.15 아이폰 웹: 상대 소리는 마이크가 열린 뒤에 붙임 (0.8.0 부터 받는 쪽이 마이크 전에 재생하던 것) · 다른 기기는 그대로 */
    const look = () => {
      if (cur !== c) return; const s = pc.connectionState || ({ checking: 'connecting', completed: 'connected' }[pc.iceConnectionState] || pc.iceConnectionState); if (s !== c.lkS) { c.lkS = s; tmN(c, 'pc:' + s); }
      if (s === 'connected') { if (c.st !== 'talk' && c.dir === 'in' && !c.ms) { if (!c.waitMic) { c.waitMic = 1; c.wmAt = Date.now(); tm(c, 'waitMic'); } return; }   /* 0.8.0 답을 먼저 보낸 받는 쪽: 마이크가 열려야 '통화'로 (내 소리가 아직 안 가는데 통화처럼 보이지 않게) */ if (c.st !== 'talk') { capSet(c); setTimeout(() => { if (c.pc && c.pc.connectionState !== 'closed') routeOf(c.pc).then(r => { if (r) c.route = last = r; }); }, 1500); c.st = 'talk'; ph(c, 'talk'); auOn(c); auPlay(c); setTimeout(() => { if (cur !== c) return; if (micGone(c)) micFix(c); else if (micBad(c)) setTimeout(() => { if (cur === c && micBad(c)) micFix(c); }, 4000); }, 1500);   /* 0.8.11 거는 중에 마이크가 죽었으면 */ if (c.ring) c.ring(); c.ring = null; ansTone(c); if (nat()) { const rr = () => { if (cur === c && c.st === 'talk' && !c.held && !/^(bt|wired|hearing)$/.test(c.route2 || '')) reroute(c); }; Promise.resolve(c.nbP).then(() => nap(300)).then(() => Promise.race([holdLook(c), nap(900)])).then(rr, () => { }); }   /* 0.8.35 맞추기 직전 상태를 한 번 봄(벨 동안 시작된 휴대폰 전화 멈춤을 먼저 알기) */   /* 0.8.35 한 번만(3초 뒤 두 번째는 뺌: 버즈를 뺀 직후 다시 끌려가지 않게) · 휴대폰 전화로 멈춤 · 보청기 건너뜀 */   /* 0.8.33 받았을 때 소리 길 다시 맞춤(벨 동안 버즈 길이 끊겼을 때) · begin 이 끝난 뒤에만(옛 앱에서 begin 전 reroute 금지) · 첫 마이크 뒤 맞춤(rr1)이 버즈를 찾았으면 건너뜀 */ clearTimeout(c.to); boost(pc); c.qT = setInterval(() => { if (cur === c) qOf(c).catch(() => { }); }, 5000); c.t0 = c.t0 || Date.now(); c.sec = 0; c.tick = setInterval(() => { if (cur !== c) return; const ms = Date.now() - c.t0; c.sec = Math.round(ms / 1000); if (ms >= c.max || (c.dir === 'in' && c.mx && ms >= c.mx + 30000)) { send(c, 'bye', { w: 'max' }).catch(() => { });   /* 0.8.18 받는 쪽도 상대가 알린 한도 + 30초에 끊음 */ finish(`한 통화는 ${Math.round((c.dir === 'in' && c.mx ? Math.min(c.max, c.mx) : c.max) / 60000)}분까지예요 · 다시 걸어 주세요`); return; } c.wN = Math.max(1, Math.min(Math.round(c.wb / 60000), Math.ceil((c.wmax - ms) / 60000)));   /* 0.8.12 남은 분 */ if (ms >= c.wmax - c.wb && !c.warn) { c.warn = 1; c.say = c.wsay; setTimeout(() => { if (cur === c && c.say === c.wsay) { c.say = ''; paint(c); } }, 10000); }   /* 0.8.11 안내는 10초 · 시간 줄에는 'N분 뒤 끊겨요'가 남음 */  paint(); }, 1000); paint(); } }
      else if ((s === 'failed' || s === 'disconnected') && c.st === 'talk') lost(c);   /* 0.4.0 통화 중 망이 바뀌면(와이파이 ↔ 데이터) 끊지 않고 다시 이음 */
      else if (s === 'failed') c.icF = 1;   /* 0.7.0 바로 끝내지 않고 지키는 눈이 새 길로 다시 해 봄 */
    };
    pc.onconnectionstatechange = look; pc.oniceconnectionstatechange = look; c.look = look; return pc;
  }
  async function pcMake(c) { const L = await iceFor(c); const pc = pcNew(c, L); c.ms.getTracks().forEach(t => pc.addTrack(t, c.ms)); return pc; }
  /* 0.8.0 한 통화 시간: 건 쪽은 출입증 max 와 api.max(k)(회원 등급) 중 작은 값으로 끊음 · 받는 쪽은 자기 등급으로 끊지 않고(출입증 max), 건 쪽이 알려 준 한도(off.mx)로 알림만
     끝나기 전 알림: 한도가 30분 이하면 1분 전, 아니면 5분 전 */
  function capOf(c) { let m = MAX_CALL; if (c.dir === 'out' && api && api.max) { try { const x = +api.max(c.k); if (x >= 1 && x <= 600) m = Math.min(m, Math.round(x * 60000)); } catch (e) { } } return m; }
  function capSet(c) {
    c.max = capOf(c); if (c.dir === 'out' && c.cap0) c.max = Math.min(c.max, c.cap0);   /* 0.8.22 벨 사이 한도가 바뀌어도 상대에게 알린 한도를 그 통화의 한도로 씀 (받는 쪽만 먼저 끊던 것) */
    c.wmax = c.dir === 'in' && c.mx ? Math.min(c.max, c.mx) : c.max; c.wb = c.wmax <= 1800000 ? 60000 : WARN; c.wN = Math.round(c.wb / 60000);
    const mn = Math.round(c.wmax / 60000), free = c.dir === 'out' && c.max < MAX_CALL && c.max <= 1800000;
    c.wsay = `${c.wN}분 뒤 통화가 끝나요 · ` + (free ? `무료 회원은 한 번에 ${mn}분까지예요` : `이 통화는 한 번에 ${mn}분까지예요`);
  }
  /* ---------- 0.8.0 받는 쪽 미리 준비 ----------
     벨이 울리는 동안 연결을 만들어 둠: 상대 설명서에서 길(a=candidate)·주소를 빼고 넣으므로 브라우저가 상대에게 확인 신호를 보내지 않음
     (받기 전에 내 인터넷 주소와 '벨이 울리는 중'이 상대에게 드러나지 않게). 내 길 모으기(통화 도우미 · 바깥 주소 확인)만 미리 함 */
  const noCand = sdp => String(sdp).split(/\r?\n/).filter(l => l && !/^a=(candidate|end-of-candidates)/.test(l)).map(l => /^c=IN IP4 /.test(l) ? 'c=IN IP4 0.0.0.0' : /^c=IN IP6 /.test(l) ? 'c=IN IP6 ::' : /^m=audio \d+ /.test(l) ? l.replace(/^m=audio \d+ /, 'm=audio 9 ') : /^a=rtcp:\d+/.test(l) ? 'a=rtcp:9 IN IP4 0.0.0.0' : l).join('\r\n') + '\r\n';
  const candOf = sdp => (String(sdp).match(/^a=candidate:[^\r\n]+/gm) || []).map(x => x.slice(2)).slice(0, 30);
  function pre(c) {
    if (!window.RTCPeerConnection) return null;
    const P = (async () => {
      try {
        const L = await iceFor(c); if (cur !== c || !/^(in|conn)$/.test(c.st) || c.preP !== P) return null;   /* [받기]를 먼저 눌렀어도 이어서 씀 */
        const pc = pcNew(c, L); c.pc = pc; const want = pc._relay ? 'relay' : 'srflx';
        pc.addEventListener('icecandidate', e => { const x = e.candidate && e.candidate.candidate; if (x && (x.includes(' typ ' + want) || x.includes(' typ relay'))) c.preGot = 1; });
        await pc.setRemoteDescription({ type: 'offer', sdp: noCand(c.off) }); c.tx = pc.getTransceivers().find(t => t.receiver && t.receiver.track && t.receiver.track.kind === 'audio'); if (!c.tx) throw new Error('no audio'); c.tx.direction = 'sendrecv'; await pc.setLocalDescription(await pc.createAnswer());   /* 상대 설명서가 만든 소리 줄을 그대로 씀(트랙 없이 sendrecv · 마이크가 열리면 replaceTrack) */
        if (cur !== c || !/^(in|conn)$/.test(c.st) || c.pc !== pc || c.preP !== P) { try { pc.close(); } catch (z) { } if (c.pc === pc) c.pc = null; return null; } c.preOk = 1; return pc;
      } catch (e) { if (cur === c && /^(in|conn)$/.test(c.st) && c.preP === P && c.pc) { try { c.pc.close(); } catch (z) { } c.pc = null; if (c.au) { c.au.remove(); c.au = null; } } return null; }
    })();
    return P;
  }
  /* 벨이 울리는 동안 망이 바뀌면 미리 만든 것은 버리고 다시 */
  function preRe(c) { if (c.pc) { try { c.pc.close(); } catch (e) { } c.pc = null; } if (c.au) { c.au.remove(); c.au = null; } c.preOk = 0; c.preGot = 0; c.stale = 0; c.iceQ = null; c.iceP = c.iceP || iceList(needOf(c)); c.preP = pre(c); }
  /* 마이크가 이미 허용된 것을 아는 기기만 마이크와 답을 동시에 */
  async function micKnown() { if (micOk) return true; try { const p = await Promise.race([navigator.permissions.query({ name: 'microphone' }), nap(300)]); return !!(p && p.state === 'granted'); } catch (e) { return false; } }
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
  async function wake(c) { try { if (!navigator.wakeLock || (c.wl && !c.wl.released)) return; const w = await navigator.wakeLock.request('screen'); if (cur !== c || (c.wl && !c.wl.released)) w.release().catch(() => { }); else c.wl = w; } catch (e) { } }
  document.addEventListener('visibilitychange', () => { const c = cur; if (!document.hidden && c && c.ms && /^(out|conn|talk)$/.test(c.st)) wake(c); });   /* 0.8.12 다른 앱에 다녀오면 화면 켜 두기를 다시 청함 */
  async function rvIn(c, r) {   /* 받은 쪽: 건 쪽이 처음에 묶어 둔 난수가 맞는지 보고 확인 번호를 냄. 다르면 누가 가로챈 것이므로 끊음 */
    if ((await shaHex('mnm-rv|' + r)) !== c.hA) { send(c, 'bye').catch(() => { }); finish('확인 번호가 맞지 않아 통화를 끊었어요 · 다시 걸어 주세요', 1); return; }
    c.sas = await sas2(c.off, c.pc.localDescription.sdp, r, c.rB); paint();
  }
  function send(c, t, x, ring) { const r = ring === 2 ? 2 : ring ? 1 : 0, sig = Object.assign({ v: 1, t, id: c.id }, x || {}); return api.send(c.k, sig, r, { sec: c.priv ? 1 : 0 }); }   /* 0.8.4 늘 넷째 값을 줌 (0 이면 일반 · 옛 화면은 넷째 값을 안 봄) */   /* 0.8.0 보안 전화(보안 대화방 포함): 자료함이 서버에 저장하지 않는 길로 */
  /* 0.4.4 받기 전에 끊으면 '벨 멈춤'(ring 2): 자료함이 api.ringStop 을 알릴 때만 (서버가 꺼진 앱의 벨을 멈춤 · 웹 알림은 안 보냄). 예전 자료함은 2를 '새 글 알림'으로 여기므로 보내지 않음 */
  const byeOut = c => send(c, 'bye', null, c.dir === 'out' && c.st === 'out' && api && api.ringStop ? 2 : 0);   /* 0.4.5 응답 없음(45초)으로 끝날 때도 같은 길 */

  async function start(k, o) {
    if (!api) throw new Error('통화를 준비하지 못했어요'); if (cur && cur.st === 'err') { cur.quiet = 1; finish('', 0, '-'); } if (cur) throw new Error('이미 통화 중이에요'); if (api.ok && !api.ok(k)) throw new Error('이 대화방에서는 아직 전화를 걸 수 없어요');
    /* 0.6.5 거는 쪽 예외: 인터넷이 끊김 · 휴대폰 전화나 다른 앱 통화 중이면 걸기 전에 알려 줌 (걸어도 소리가 엉키거나 이어지지 않음) */
    if (navigator.onLine === false) throw new Error('인터넷이 끊겨 있어요 · 연결한 뒤 걸어 주세요');
    { const N = nat(); if (N && N.state) { let v = null; try { v = await Promise.race([N.state(), nap(800)]); } catch (e) { } if (v && v.other) throw new Error('지금 휴대폰 전화나 다른 앱 통화 중이에요 · 끝낸 뒤 걸어 주세요'); } }
    if (cur) throw new Error('이미 통화 중이에요');
    unlock(); const sx = !!(o && o.sec), c = cur = { t00: Date.now(), id: hex(16), k, dir: 'out', st: 'out', at: now(), priv: sx || (secRoom(k) && privOf(k)), pcall: sx && !secRoom(k), rc: [] };   /* 0.8.2 검토 8 · 9: api.sec(k) 는 진짜 보안 대화방(g…)일 때만 */   /* 0.8.0 보안 전화: pcall = 일반 대화방에서 건 보안 전화 */ endUi(); c.ui = ui(); ph(c, 'mic'); guard(c); kick(1); c.iceP = iceList(needOf(c));   /* 0.7.0 출입증은 마이크와 함께 받음 · 서버 연결도 지금 확인 */ paint(); quiet1(); if (iosWeb()) { c.say = c.sayOth = '상대가 받을 때까지 이 화면을 켜 두세요'; paint(); }   /* 0.8.11 이어지면 지움 (남아서 잠금을 막던 것) */   /* 0.6.5 아이폰 웹은 다른 앱으로 가면 앱이 멈춰 상대가 받아도 이어지지 않음 */
    try {
      c.ms = await mic(c); if (cur !== c) { c.ms.getTracks().forEach(t => t.stop()); return; } micSet(c); micKeep(c); wake(c); natBegin(c); rr1(c); ph(c, 'make');   /* 0.8.4 마이크가 열리기 전에 누른 '내 소리 끄기'를 따름 */
      const pc = await pcMake(c); await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); if (cur !== c) return;   /* 0.8.40 0.8.39 의 '첫 길만 담아 먼저 보내기'는 되돌림 (벨 중 망 바뀜 · 흔들리는 망에서 늦어짐, 관리방 되풀이 시험) */
      c.rA = hex(16); const h = await shaHex('mnm-rv|' + c.rA); if (cur !== c) return; ph(c, 'off'); c.cap0 = capOf(c); c.offX = Object.assign({ sdp: sdpOf(c), a: c.at, h, tr: 1, mx: Math.round(c.cap0 / 60000) }, c.priv ? { p: 1 } : {}); await new Promise((ok, no) => { let n = 0; const go = () => { n++; send(c, 'off', c.offX, 1).then(ok, e => { if (!--n) no(e); }); }; c.offGo = go; go(); }); c.offGo = null; if (cur !== c) { send(c, 'bye', null, api && api.ringStop ? 2 : 0).catch(() => { }); return; }
      if (c.st !== 'out') return;   /* 0.7.0 서버의 '받았어요'보다 상대가 먼저 받은 때: 통화 중에 거는 소리가 계속 나던 것 */
      ph(c, 'ring'); if (!c.oth) c.ring = tone('out'); c.to = setTimeout(() => { if (cur === c && c.st === 'out') { byeOut(c).catch(() => { }); if (c.oth) finish(`${nameOf(k)}님이 다른 통화 중이라 받지 못했어요`, 0, '📞 상대가 다른 통화 중이었어요'); else finish('받지 않았어요 · 다른 통화 중이거나 휴대폰이 꺼져 있었을 수도 있어요', 0, '📞 응답 없는 음성 통화'); } }, RING_OUT);
    } catch (e) {
      if (cur !== c || c.st !== 'out') return;   /* 0.7.0 이미 상대가 받았으면, 늦게 온 '보내지 못함'이 통화를 끊지 않게 */ if (!e.mic) { if (noRe(e)) c.noRe = 1; finish(korOf(e, '전화를 걸지 못했어요'), 1, null, 1); return; }   /* 0.8.1 업데이트 · 구독 · 오늘 횟수 때문이면 [다시 걸기] 없음 */
      /* 마이크 때문이면 화면을 남겨 두고 고치는 곳을 알려 줌 · 신호는 아직 안 보냈음 */
      if (c.ms) c.ms.getTracks().forEach(t => t.stop()); c.ms = null; c.st = 'err'; c.why = e.message; c.help = e.mic; c.code = e.code; paint(); c.to = setTimeout(() => { if (cur === c) finish('', 0, '-'); }, 120000);
    }
  }
  /* 0.4.7 스토어 앱: 꺼진 앱의 받기 화면에서 이미 [받기] 를 눌렀으면 다시 묻지 않고 바로 받음.
     휴대폰이 기억한 '받기 누른 때(at) · 통화 id' 를 한 번만 물어봄 — 60초 안 · id 가 있으면 같은 통화일 때만 */
  /* 0.5.6 앱이 켜진 채(화면만 꺼짐) 전화가 오면 웹이 먼저 받기 화면을 띄워 natAns 가 이미 한 번 '아직 안 받음'으로 끝남 → 휴대폰 받기 화면에서 [받기] 를 누르면 오는 'ring' 알림 때 다시 물어 바로 받음 */
  let natHooked = 0, rPress = 0, pUsed = 0; const inRec = [];
  /* 0.8.30 휴대폰을 쓰는 중이면 위쪽 작은 알림의 [받기] 가 번호표(ansAt) 없이 앱만 염 → 'ring' 알림 · KDP_RING 을 '받기를 누름'으로 씀 (좁은 조건에서만) */
  const pressAt = () => Math.max(rPress, (window.KDP_RING && +window.KDP_RING.at) || 0);
  const inSeen = (id, at, k) => { inRec.push([id, +at || 0, k, 0]); while (inRec.length > 12) inRec.shift(); };   /* 0.8.31 [번호, 온 때, 방, 끝난 때] */
  const inDone = id => { const x = inRec.find(y => y[0] === id); if (x && !x[3]) x[3] = now(); };
  /* 0.8.36 아이폰 앱 */
  const natIos = () => { if (!nat()) return false; try { if (window.Capacitor && Capacitor.getPlatform) return Capacitor.getPlatform() === 'ios'; } catch (e) { } return IOS; };
  let audOn = 0; const audW = [];
  const audWait = ms => audOn ? Promise.resolve(1) : new Promise(r => { const f = () => { clearTimeout(t); r(1); }; const t = setTimeout(() => { const i = audW.indexOf(f); if (i >= 0) audW.splice(i, 1); r(0); }, ms); audW.push(f); });   /* 아이폰이 통화 소리 길을 열 때까지(최대 ms) */
  function natHook() { if (natHooked) return; const N = nat(); if (!N || !N.addListener) return; natHooked = 1; try { N.addListener('audio', v => { audOn = v && v.on ? 1 : 0; if (audOn) audW.splice(0).forEach(f => f()); }); } catch (e) { } try { N.addListener('ring', () => { rPress = Date.now(); const c = cur; if (c && c.dir === 'in' && c.st === 'in') natAns(c); }); } catch (e) { } }
  /* 0.5.7 앱을 내려 둔(뒤에 있던) 채 [받기] → 'ring' 알림이 앱 화면이 다시 보이기 전에 와서, 숨은 화면에서 마이크를 열다 실패하던 것: 화면이 보일 때까지 (최대 8초) 기다렸다 받음 */
  function whenSeen(f) {
    if (document.visibilityState === 'visible') { f(); return; }
    let done = 0; const go = () => { if (done) return; done = 1; document.removeEventListener('visibilitychange', on); clearTimeout(t); setTimeout(f, 150); };
    const on = () => { if (document.visibilityState === 'visible') go(); }; document.addEventListener('visibilitychange', on); const t = setTimeout(go, 8000);
  }
  let glare = '', holdHooked = 0;
  function micSet(c) { if (c && c.ms) c.ms.getAudioTracks().forEach(t => { t.enabled = !c.mute && !c.held; }); }
  /* 0.6.3 앱 안 소리(드라마·영어 듣기 등)를 멈춤: 통화 소리 · 벨 말고 다른 audio/video */
  /* 0.6.4 드라마 다이어리는 문장 사이 쉬는 틈(소리 없음 · 타이머)에 있으면 audio 가 이미 멈춘 것처럼 보여 다음 문장이 이어 나오던 것:
     앱이 주는 멈춤(KDP_QUIET, 없으면 드라마 플레이어의 pause())을 먼저 부름 */
  const lateAu = () => iosWeb() || !!nat() || /Android/i.test(navigator.userAgent);   /* 0.8.26 안드로이드(앱 · 브라우저)도 상대 소리는 마이크가 열린 뒤에 붙임: 크롬은 마이크가 없을 때 소리를 '미디어'로 열어 통화 음량 버튼이 안 먹고 작게 들림 */
  const iosWeb = () => !nat() && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  /* 0.6.5 음성 인식(AI 대화 · 따라 말하기 · 통역)이 마이크를 잡고 있으면 통화 마이크와 부딪힘: 만들어진 인식기를 기억해 두었다가 벨·걸기 때 멈춤 */
  const recs = new Set();
  (function () { ['SpeechRecognition', 'webkitSpeechRecognition'].forEach(n => { const R0 = window[n]; if (typeof R0 !== 'function' || R0.__mnc) return; try { const W = function (...a) { const r = new R0(...a); recs.add(r); if (recs.size > 20) recs.delete(recs.values().next().value); return r; }; W.prototype = R0.prototype; W.__mnc = 1; window[n] = W; } catch (e) { } }); })();
  function recStop() { recs.forEach(r => { try { r.abort ? r.abort() : r.stop(); } catch (e) { } }); }
  function quiet1() { recStop(); try { if (typeof window.KDP_QUIET === 'function') window.KDP_QUIET('call'); else if (typeof window.pause === 'function' && document.getElementById('au')) window.pause(); } catch (e) { } try { document.querySelectorAll('audio,video').forEach(e => { if (e.closest && e.closest('.mnc')) return; if (cur && e === cur.au) return; if (!e.paused) { try { e.pause(); } catch (x) { } } }); } catch (e) { } try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) { } }
  /* 0.6.3 통화 중 휴대폰 전화·카톡 통화를 받으면(네이티브 'hold') 내 마이크를 잠깐 끄고 상대에게 알림 · 돌아오면 다시 켬 */
  function holdTx(c) { const n = c.hn = (c.hn || 0) + 1, on = c.held ? 1 : 0, go = i => { if (cur === c && c.hn === n) send(c, 'hold', { on, n }).catch(() => { if (i < 5) setTimeout(() => go(i + 1), 3000); }); }; go(0); }   /* 0.8.12 보내기 실패 때 3초마다 다시 (다섯 번까지) */
  /* 0.8.15 휴대폰의 '다른 통화' 판단: 새 앱(답에 route · picked 가 있음, 1.0.20~)은 hold 를 그대로 믿고, 옛 앱(~1.0.19)은 other 와 hold 가 함께 참일 때만 믿음
     옛 앱의 hold 는 소리 차례를 잃기만 해도 켜지고(웹뷰가 상대 소리를 낼 때) 통화 끝까지 남아, 통화 중 1.5초마다 다시 봄 · 두 번 이어질 때 멈춤 */
  const PHOLD = '상대가 잠시 다른 전화를 받고 있어요 · 끊지 말고 기다려 주세요';
  const newApp = v => !!v && ('route' in v || 'picked' in v);
  const HOLDT = '다른 전화를 받는 동안 이 통화는 잠시 멈췄어요 · 끝나면 다시 이어져요', VOLT = '통화 소리가 작게 되어 있어요 · 소리 키우기 버튼을 눌러 주세요';
  function holdSet(c, on) { if (cur !== c || !!c.held === on) return; c.held = on; micSet(c); lg(c, { held: on ? 1 : 0 }); if (!on) setTimeout(() => { if (cur === c && micBad(c)) micFix(c); }, 1500); holdTx(c); if (on) c.say = HOLDT; else if (c.say === HOLDT) c.say = ''; paint(c); }
  async function holdLook(c) {
    const N = nat(); if (!N || !N.state || c.hlBusy) return; c.hlBusy = 1; let v = null; try { v = await Promise.race([N.state(), nap(800)]); } catch (e) { } c.hlBusy = 0; if (cur !== c || !v) return; c.ak = 'mvol' in v ? '1.0.21~' : ('route' in v ? '1.0.20~' : 'old');   /* 0.8.33 앱 종류 */
    if (c.st === 'out') { if (v.route) { if (c.route2 && c.route2 !== v.route) tmN(c, 'rt:' + v.route); c.route2 = v.route; }   /* 0.8.39 거는 동안 소리 길이 바뀌면 기록 */ c.mv = v.mvol != null ? `${v.mvol}/${v.mvolMax}` : ''; c.uv = v.useV != null ? v.useV : ''; c.um = v.useM != null ? v.useM : ''; c.md = v.mode != null ? v.mode : ''; return; }   /* 0.8.33 거는 중엔 적기만 (멈춤 판단은 conn · talk 에서만) */
    if (!/^(talk|conn)$/.test(c.st)) return;
    routeSet(c, v); c.vol = v.vol; c.volMax = v.volMax; c.mv = v.mvol != null ? `${v.mvol}/${v.mvolMax}` : ''; c.uv = v.useV != null ? v.useV : ''; c.um = v.useM != null ? v.useM : ''; c.md = v.mode != null ? v.mode : '';   /* 0.8.26 1.0.21~ 미디어 음량 · 쓰임새 · 소리 방식 (없으면 빈칸) */
    if (newApp(v)) { c.hlY = c.hlN = 0; holdSet(c, !!v.hold); }
    else if (v.other && v.hold) { c.hlN = 0; const n = Date.now(); if (!c.hlY || n - (c.hlYt || 0) >= 1000) { c.hlY = (c.hlY || 0) + 1; c.hlYt = n; } if (c.hlY >= 2) holdSet(c, true); }   /* 0.8.17 옛 앱: 벨(other 참 · hold 거짓)만으로는 멈추지 않음 · 일반 전화를 받으면 둘 다 참 */ else { c.hlY = 0; c.hlN = (c.hlN || 0) + 1; if (c.hlN >= 2) holdSet(c, false); }
    if (!c.volW && c.st === 'talk' && v.volMax > 0 && typeof v.vol === 'number' && v.vol / v.volMax <= 0.25 && !c.say) { c.volW = 1; c.say = VOLT; paint(c); setTimeout(() => { if (cur === c && c.say === VOLT) { c.say = ''; paint(c); } }, 8000); }   /* 통화당 한 번 */
  }
  function routeSet(c, v) { if (!v || !v.route) return; const sp = v.route === 'speaker' ? 1 : 0; c.route2 = v.route; if (c.spk !== sp) { c.spk = sp; paint(c); } }
  function rr1(c) { tm(c, 'mic1'); if (c.rr1 || !nat()) return; c.rr1 = 1; Promise.resolve(c.nbP).then(() => { if (cur === c && c.ms) reroute(c); }, () => { }); }   /* 0.8.27 첫 마이크가 살아난 뒤 소리 길 한 번 다시 맞춤 (begin 이 끝난 뒤 · 1.0.21~ 이어폰 있으면 그것) */
  function reroute(c) { const N = nat(); if (!N || typeof N.reroute !== 'function') return; try { Promise.resolve(N.reroute()).then(v => { if (cur === c) routeSet(c, v); }, () => { }); } catch (e) { } }   /* 0.8.15 마이크를 다시 연 뒤 소리 길 다시 맞춤 (1.0.20~ · 없으면 건너뜀) */
  /* 기록 (이 기기에만 · 마지막 통화 하나 · 비공개 전화 · 보안방은 남기지 않음 · 기기 시간대 날짜만): 다른 통화 판단 · 내 마이크 · 상대 소리 재생 · 받은 소리 세기 · 음량 */
  function lg(c, o) { if (c.priv) return; (c.lg = c.lg || []).push([Math.round((Date.now() - c.at) / 1000)].concat(o)); if (c.lg.length > 80) c.lg.shift(); }
  async function lgTake(c) { if (c.priv) return; try { const k = c.ms && c.ms.getAudioTracks()[0], au = c.au; let e = null, rl = null, pk = null, by = null, te = null, tl = null; if (c.pc) (await c.pc.getStats()).forEach(x => { if (x.type === 'inbound-rtp' && x.kind === 'audio') { if (x.totalAudioEnergy != null) e = x.totalAudioEnergy; if (x.audioLevel != null) rl = x.audioLevel; if (x.packetsReceived != null) pk = x.packetsReceived; if (x.bytesReceived != null) by = x.bytesReceived; } if (x.type === 'media-source' && x.kind === 'audio') { if (x.totalAudioEnergy != null) te = x.totalAudioEnergy; if (x.audioLevel != null) tl = x.audioLevel; } }); let de = ''; if (e != null) { de = +(e - (c.lgE || 0)).toFixed(7); c.lgE = e; } else if (rl != null) de = 'L' + rl.toFixed(3); if (typeof de === 'number' && de > 0.0005) tm(c, 'rx5');   /* 0.8.39 기록 시점의 첫 소리(5초 간격) · 진짜 첫 묶음은 rx1 */   /* 0.8.25 값이 없으면 0 이 아니라 빈칸 (아이폰 등) */
    let dp = '', db = ''; if (pk != null) { dp = pk - (c.lgP || 0); c.lgP = pk; } if (by != null) { db = by - (c.lgB || 0); c.lgB = by; }   /* 0.8.25 받은 조각 수 · 바이트 (5초 사이 늘어난 만큼) */
    if (de === 0 && dp > 0) { const n = Date.now(); if (!c.rx0S) c.rx0S = n; else if (n - c.rx0S >= 10000 && !c.rx0L) { c.rx0L = 1; lg(c, { rx0: 1 }); } } else c.rx0S = 0;   /* 0.8.26 조각은 오는데 세기가 10초 넘게 0 → 한 줄만 (고치지는 않음: 상대가 조용한 것과 못 가림) */
    let tx = ''; if (te != null) { tx = +(te - (c.lgT || 0)).toFixed(7); c.lgT = te; } else if (tl != null) tx = 'L' + tl.toFixed(3);   /* 0.8.20 보내는 소리 세기 (받는 쪽 rx 와 짝) */
    if (!c.lgS && k && k.getSettings) { c.lgS = 1; const g = k.getSettings(); lg(c, { agc: g.autoGainControl == null ? '' : g.autoGainControl ? 1 : 0, ec: g.echoCancellation == null ? '' : g.echoCancellation ? 1 : 0, ns: g.noiseSuppression == null ? '' : g.noiseSuppression ? 1 : 0, sr: g.sampleRate || '', ch: g.channelCount || '' }); }   /* 0.8.20 마이크 설정 한 번 (기기 이름은 적지 않음) */
    lg(c, { held: c.held ? 1 : 0, ph: c.peerHold ? 1 : 0, en: k ? (k.enabled ? 1 : 0) : -1, mu: k ? (k.muted ? 1 : 0) : -1, ap: au ? (au.paused ? 1 : 0) : -1, pe: c.pErr || '', rx: de, pk: dp, by: db, tx, acn: acN, am: c.am == null ? '' : c.am, mv: c.mv || '', uv: c.uv == null ? '' : c.uv, um: c.um == null ? '' : c.um, md: c.md == null ? '' : c.md, ...((c.lgN = (c.lgN || 0) + 1) > 1 ? {} : { b0: 1 }), vol: c.vol == null ? '' : `${c.vol}/${c.volMax}`, rt: c.route2 || '' }); } catch (e) { } }
  function lgSave(c) { if (c.priv) return; try { if (c.lg && c.lg.length) localStorage.setItem('mnm-call-lg', JSON.stringify({ day: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), dir: c.dir, ios: iosWeb() ? 1 : 0, app: nat() ? 1 : 0, ak: c.ak || '', rt: c.route2 || '', v: VER, lg: c.lg, tl: c.tl || [] })); } catch (e) { } }
  function holdHook() { if (holdHooked) return; const N = nat(); if (!N || !N.addListener) return; holdHooked = 1; try { N.addListener('hold', v => { const c = cur; if (!c || (c.st !== 'talk' && c.st !== 'conn')) return; lg(c, { hev: v && v.on ? 1 : 0 }); holdLook(c); }); } catch (e) { } }   /* 0.8.15 알림만 믿지 않고 휴대폰 상태로 판단 */
  function natAns(n) {
    const N = nat(); if (!N || !N.ans) return;
    n.naP = (n.naP || Promise.resolve()).then(() => N.ans()).then(v => { if (cur !== n || n.st !== 'in') return;   /* 0.8.31 ans() 는 한 번 읽으면 지워짐 → 차례대로 묻고, 번호표를 한 번이라도 봤으면 기억 */
      if (v && v.at && v.id && Date.now() - v.at <= 60000) { if (v.id !== n.id && !(api && api.ringIs && api.ringIs(v.id, n.id))) { n.tkBad = 1; pUsed = Math.max(pUsed, pressAt()); return; }   /* 0.5.9 보안 점검: 번호표가 다르면 받지 않음 */   /* 0.4.8 FCM id 는 전화마다 새 번호표: 자료함이 그 전화의 것인지 확인 */
        if (n.auto) return; n.auto = 1; tm(n, 'auto'); const p = pressAt(); if (p && Date.now() - p < 45000) pUsed = Math.max(pUsed, p); if (+v.ck === 1 && natIos()) { n.ckA = 1; tm(n, 'ck'); answer(); return; }   /* 0.8.36 아이폰 전화 화면에서 받음(번호표가 이 전화 것일 때만): 잠긴 화면이어도 화면이 보이기를 기다리지 않음 */ whenSeen(() => { if (cur === n && n.st === 'in') answer(); }); return; }
      if (v && v.id && v.at) { n.tkBad = 1; pUsed = Math.max(pUsed, pressAt()); return; }   /* 번호표가 있는데 오래됨 → 받지 않고 그 누름도 씀 (0.8.31 보안: 다음 물음의 빈 답으로 받던 것) */
      /* 0.8.30 번호표가 없음(옛 앱 · 위쪽 알림 [받기]): 누른 지 45초 안 · 이 전화가 누르기 전에 왔음 · 그 사이 다른 전화 없음 · 한 번 누름은 한 번만 */
      const p = pressAt(); if (n.tkBad || !p || p <= pUsed || Date.now() - p > 45000 || n.auto) return;
      const pS = p + (now() - Date.now()); if (!(n.at <= pS + 250)) return; if (inRec.some(x => x[0] !== n.id && x[1] > pS - 45000 && x[1] <= pS + 250 && !(x[2] === n.k && x[3] && x[3] <= n.at))) return;   /* 0.8.31 같은 방에서 이번 전화 전에 이미 끝난 전화(끊고 다시 걸기)는 세지 않음 · 다른 방은 막음 */   /* 시계 차 여유는 0.25초만: 놓치면 지금처럼 받기 화면 (안전한 쪽) */
      pUsed = p; try { if (window.KDP_RING) window.KDP_RING.at = 0; } catch (e) { } n.auto = 1; tm(n, 'autoR'); whenSeen(() => { if (cur === n && n.st === 'in') answer(); }); }).catch(() => { });
  }
  async function answer() {
    const c = cur; if (!c || c.st !== 'in') return; if (!c.auto) tm(c, 'hand'); c.st = 'conn'; c.help = ''; if (c.ring) c.ring(); c.ring = null; if (window.KDP_DESKTOP && KDP_DESKTOP.call) KDP_DESKTOP.call(0); clearTimeout(c.to); ph(c, 'mic'); if (!c.gT) guard(c); kick(1); paint();
    /* 0.8.0 미리 준비가 끝났고 마이크가 이미 허용된 기기: 답을 먼저 보내고 마이크는 동시에 엶 */
    tm(c, c.preP ? 'ansW' : 'ansN'); let pk = c.preP ? await Promise.race([c.preP, nap(c.priv ? 8000 : 3000)]) : null; if (cur !== c) return; tm(c, pk ? 'pre' : 'preX');   /* 0.8.2 검토 5: 미리 준비를 끝없이 기다리지 않음 */
    if (!pk && c.preP) { c.preP = null; c.preOk = 0; if (c.pc) { try { c.pc.close(); } catch (e) { } c.pc = null; } if (c.au) { c.au.remove(); c.au = null; } }
    let oth = 0; { const N = nat(); if (N && N.state) { try { const v = await Promise.race([N.state(), nap(300)]); oth = !!(v && v.other); } catch (e) { } } } if (cur !== c) return;   /* 0.8.2 검토 6: 휴대폰이 다른 통화 중이면 빠른 길을 쓰지 않음 */
    const fast = !!(pk && !oth && c.preOk && c.pc === pk && await micKnown()); if (cur !== c) return; tm(c, fast ? 'fast' : 'norm');
    if (pk && !(c.preOk && c.pc === pk)) { try { pk.close(); } catch (e) { } }
    if (fast) {
      const mp = (async () => { try { return await mic(c); } catch (e) { if (!c.auto || c.micTry) throw e; c.micTry = 1; if (c.ckA) { tm(c, 'micCk'); await audWait(6000); await nap(300); } else await nap(800); return await mic(c); } })();   /* 0.8.36 아이폰 전화 화면에서 받았는데 마이크가 안 열리면: 아이폰이 통화 소리 길을 연 뒤(audio on · 최대 6초) 한 번 더 */
      try { natBegin(c); wake(c); await ansGo(c, pk); } catch (e) { mp.then(v => v.getTracks().forEach(t => t.stop()), () => { }); if (cur !== c) return; (e.relay ? send(c, 'bye', { w: 'relay' }) : send(c, 'rej')).catch(() => { }); finish(korOf(e, '받지 못했어요'), 1); return; }
      let ms = null; try { ms = await mp; } catch (e) {
        if (cur !== c) return; send(c, 'bye', { w: 'mic' }).catch(() => { }); c.ansX = null; c.sdpOut = 0; if (api && api.note && !c.pcall) api.note(c.k, '📞 못 받은 음성 통화', c.priv ? { sec: 1 } : undefined).catch(() => { });   /* 0.8.2 검토 6 · 13 */
        /* 상대에게는 까닭을 알리고 끝냄 · 내 화면에는 고치는 곳(도움말)을 남김 */
        try { c.pc.close(); } catch (z) { } c.pc = null; if (c.au) { c.au.remove(); c.au = null; } if (c.nb) natEnd(c);
        c.st = 'err'; ph(c, 'err'); c.why = e.message || '마이크가 열리지 않아요'; c.help = e.mic || 'perm'; c.code = e.code || 'M9'; paint(); c.to = setTimeout(() => { if (cur === c) finish('', 0, '-'); }, 120000); return;
      }
      if (cur !== c) { ms.getTracks().forEach(t => t.stop()); return; } c.ms = ms; micSet(c); micKeep(c); rr1(c); try { await c.tx.sender.replaceTrack(ms.getAudioTracks()[0]); } catch (e) { txRe(c); } auOn(c); auPlay(c);   /* 0.8.18 마이크 끼우기 실패는 고치는 길로 */ if (c.waitMic && cur === c) { c.waitMic = 0; c.look(); } return;
    }
    try {
      try { c.ms = await mic(c); } catch (e) { if (!c.auto || c.micTry) throw e; c.micTry = 1; if (c.ckA) { tm(c, 'micCk'); await audWait(6000); await nap(300); } else await new Promise(r => setTimeout(r, 800)); c.ms = await mic(c); }   /* 0.5.7 바로 받기는 마이크 한 번 더 */
      if (cur !== c) { c.ms.getTracks().forEach(t => t.stop()); return; } micSet(c); micKeep(c); wake(c); natBegin(c); rr1(c); ph(c, 'make');   /* 0.8.4 마이크가 열리기 전에 누른 '내 소리 끄기'를 따름 */
      if (pk && c.preOk && c.pc === pk) { try { await c.tx.sender.replaceTrack(c.ms.getAudioTracks()[0]); } catch (e) { txRe(c); } auOn(c); await ansGo(c, pk); }   /* 0.8.0 미리 준비한 것에 마이크만 넣음 */
      else {
        if (c.pc) { try { c.pc.close(); } catch (z) { } c.pc = null; } if (c.au) { c.au.remove(); c.au = null; }
        const pc = await pcMake(c); c.off2 = c.off; await pc.setRemoteDescription({ type: 'offer', sdp: c.off }); iceIn(c); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc, c.tr); if (cur !== c) return;
        await ansSend(c, pc);
      }
    } catch (e) {
      if (cur !== c) return; if (!e.mic) { (e.relay ? send(c, 'bye', { w: 'relay' }) : send(c, 'rej')).catch(() => { }); finish(korOf(e, '받지 못했어요'), 1); return; }
      /* 마이크 때문이면 아직 울리는 중으로 되돌림: 고친 뒤 '받기'를 다시 누르면 됨 */
      if (c.ms) c.ms.getTracks().forEach(t => t.stop()); c.ms = null; if (c.pc) { try { c.pc.close(); } catch (z) { } c.pc = null; } if (c.au) { c.au.remove(); c.au = null; } c.preOk = 0; c.preP = null;
      c.st = 'in'; ph(c, 'in'); deskRing(c.k); c.why = e.message; c.help = e.mic; c.code = e.code; paint(); c.to = setTimeout(() => { if (cur === c && c.st === 'in') finish('받지 못한 전화', 0, '📞 못 받은 음성 통화'); }, Math.max(5000, RING - (now() - c.at)));
    }
  }
  /* 0.8.0 미리 준비한 연결로 답하기: 빼 두었던 상대 길을 넣고, 길이 하나라도 모였으면 기다리지 않고 바로 보냄 */
  async function ansGo(c, pc) { tm(c, 'ansS');
    c.off2 = c.off; c.rc = candOf(c.off).concat(c.rc || []); iceIn(c); if (c.au && !lateAu()) { if (!c.au.isConnected) document.body.appendChild(c.au); c.au.play().catch(() => { }); }
    if (!c.preGot && pc.iceGatheringState !== 'complete') await gathered(pc, c.tr); if (cur !== c) throw new Error('끝남');
    await ansSend(c, pc);
  }
  async function ansSend(c, pc) { tm(c, 'ansS');
    if (c.hA) { c.rB = hex(16); c.sas = ''; if (c.rv) await rvIn(c, c.rv); } else c.sas = await sasOf(pc.localDescription.sdp, c.off); if (cur !== c) return; paint(); ph(c, 'conn'); c.ansAt = Date.now();
    c.ansX = Object.assign({ sdp: sdpOf(c), tr: 1 }, c.rB ? { r: c.rB } : {}, c.pAsk ? { p: 1 } : {}); c.sdpOut = 1; send(c, 'ans', c.ansX).catch(() => { }); iceOut(c);   /* 0.7.0 보내기가 끝나길 기다리지 않음: 안 닿았으면 지키는 눈이 다시 보냄 · 0.8.0 p = 보안 전화를 앎 */
    if (c.stale) { c.stale = 0; again(c); }
  }
  function act(a) {
    const c = cur; if (!c) return; unlock();
    if (a === 'yes') answer();
    else if (a === 'no') { send(c, 'rej').catch(() => { }); finish('거절했어요', 0, '📞 거절한 음성 통화'); }
    else if (a === 'bye') { byeOut(c).catch(() => { }); finish('통화를 끊었어요'); }
    else if (a === 'mute') { c.mute = !c.mute; if (c.ms) micSet(c); paint(); }   /* 0.8.2 검토 14: 마이크가 열리기 전에 눌러도 열릴 때 따름 */
    else if (a === 'spk') speaker(c);
    else if (a === 'micre') micFix(c, 1);
    else if (a === 'auon') { const au = c.au; if (au) { if (!au.isConnected) document.body.appendChild(au); au.play().then(() => { if (cur === c) { c.auX = 0; if (c.say === AUXT || c.say === AUXF) c.say = ''; paint(c); } }, () => { if (cur !== c) return; if (c.auX && au.paused) c.say = AUXF; else if (c.say === AUXF) c.say = ''; paint(c); }   /* 0.8.22 그 사이 소리가 살아났으면 실패 글을 적지 않음 */); } }   /* 0.8.14 누른 손길로 상대 소리 재생 · 0.8.18 또 안 되면 한마디 */   /* 0.8.9 누른 손길로 다시 켬 (허락 창이 떠도 됨) */
    else if (a === 'close') { c.quiet = 1; finish('', 0, '-'); }
    else if (a === 'retry') { const k = c.k, o = c.pcall ? { sec: 1 } : undefined; c.quiet = 1; finish('', 0, '-'); start(k, o).catch(() => { }); }
  }
  /* 끝내기: why = 화면에 잠깐 보일 말 · line = 대화방에 남길 한 줄 (없으면 통화 시간으로) */
  /* 0.7.0 건 쪽이 인터넷 때문에 못 이었으면 화면을 20초 남겨 [다시 걸기] 를 바로 누를 수 있게 (통화는 이미 끝났으므로 그 사이 온 전화도 받을 수 있음) */
  let inEnd = 0, endU = null; function endUi() { if (endU) { endU.remove(); endU = null; } }
  function finish(why, err, line, redo) {
    const c = cur; if (!c) return; cur = null; if (c.dir === 'in') inDone(c.id); c.st = 'end'; c.why = why; if (c.anO) { c.anO(); c.anO = null; } if (c.cell) { c.cell = 0; cellOff(); }   /* 0.8.41 끝나면 LTE 길 놓음 */ if (c.ring) c.ring();   /* 0.8.39 끊은 뒤 연결음 꼬리 멈춤 */ clearTimeout(c.to); clearTimeout(c.gone); clearInterval(c.tick); clearInterval(c.reT); clearInterval(c.qT); clearInterval(c.gT); clearTimeout(c.icT); qSave(c); if (c.nb || c.dir === 'in') natEnd(c); if (c.dir === 'in') { inEnd = Date.now(); if (window.KDP_DESKTOP && KDP_DESKTOP.call) KDP_DESKTOP.call(0); }
    if (c.ms) c.ms.getTracks().forEach(t => t.stop()); (c.msOld || []).forEach(t => { try { t.stop(); } catch (e) { } }); if (c.pc) try { c.pc.close(); } catch (e) { } if (c.au) { c.au.srcObject = null; c.au.remove(); } if (c.wl) c.wl.release().catch(() => { }); lgSave(c); meterOff(c); c.lkEnd = !!(redo && c.lk && !c.quiet); if (!c.lkEnd) lockOff(c); audioRest();
    const sec = c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0, L = line === '-' ? '' : line || (sec ? `📞 음성 통화 ${clock(sec)}` : '');
    if (L && api && api.note && !c.pcall) api.note(c.k, L, c.priv ? { sec: 1 } : undefined).catch(() => { });   /* 0.8.0 보안 전화는 대화방에 줄을 남기지 않음 (보안 대화방은 예전처럼 자료함이 가림) */
    if (c.ui) { const u = c.ui; if (c.quiet) { u.remove(); return; } if (redo) c.again = 1; paint(c); if (!redo) { setTimeout(() => u.remove(), err ? 3600 : 1400); return; }
      endUi(); const h = { remove() { u.remove(); lockOff(c); } }, off = () => { if (endU === h) endU = null; h.remove(); }; endU = h;   /* 새 전화가 오면 덮개도 함께 사라짐 */ setTimeout(off, c.noRing ? 60000 : 20000); u.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (!b) return; const w = b.dataset.c; if (w === 'tell') { try { api.tell(c.k); } catch (z) { } }   /* 0.8.37 누른 처리 안에서 기다림 없이 (아이폰 카카오톡) */ off(); if (w === 'write') { try { api.write(c.k); } catch (z) { } }   /* 통화 화면을 치운 뒤 */ if (w === 'retry') start(c.k, c.pcall ? { sec: 1 } : undefined).catch(() => { }); }); }
  }

  /* ---------- 받은 신호 ---------- */
  async function signal(m) {
    if (!api || !m || !m.sig || typeof m.sig !== 'object') return; const s = m.sig, k = m.k; if (s.v !== 1 || !okId(s.id)) return;
    const key = s.id + '|' + s.t + '|' + (+s.n || 0) + '|' + (m.me ? 1 : 0); if (seen.has(key)) { const c = cur; if (s.t === 'ans' && !m.me && c && c.id === s.id && c.rvX) send(c, 'rv', c.rvX).catch(() => { }); return; }   /* 0.7.0 '받음'이 또 왔으면 내 답(rv)을 상대가 못 들은 것 */ seen.set(key, Date.now()); if (seen.size > 200) seen.delete(seen.keys().next().value);
    const c = cur, mine = c && c.id === s.id && c.k === k; if (mine && !m.me) c.px = Date.now();
    if (m.me) {   /* 내 다른 기기에서 온 것: 거기서 받았거나 거절했으면 여기 울림을 멈춤 */
      if (mine && c.dir === 'in' && c.st === 'in' && (s.t === 'ans' || s.t === 'rej')) finish(s.t === 'ans' ? '다른 기기에서 받았어요' : '다른 기기에서 거절했어요', 0, s.t === 'rej' ? '📞 거절한 음성 통화' : '-');
      return;
    }
    if (s.t === 'off') {
      /* 0.5.9 보안 점검: 신선도는 서버 시각(m.at)만이 아니라 암호 안 시각(s.a)으로도 봄 · 본 전화 번호는 잠깐(2분) 이 창 저장소에도 둠 · 받을 수 없는 방이면 부재중도 안 적음 */
      if (!okSdp(s.sdp) || seenOff(s.id)) return; if (s.p === 1 && !okH(s.h)) return;   /* 0.8.2 검토 10: 보안 전화인데 확인 번호 묶음이 없으면 받지 않음 */ const sa = +s.a || 0, at = sa || m.at || 0, late = now() - (m.at || at) > RING + (s.tr ? 5000 : 0) || (sa && (now() - sa > RING + 5000 + SKEW || sa - now() > SKEW));
      if (api.ok && !api.ok(k)) return;
      if (seen.has(s.id + '|ans|0|1') || seen.has(s.id + '|rej|0|1')) return;   /* 0.7.0 차례가 뒤바뀌어 옴: 이미 다른 기기에서 받음 */
      if (late || seen.has(s.id + '|bye|0|0')) { if (api.note && s.p !== 1) api.note(k, '📞 못 받은 음성 통화').catch(() => { }); return; }
      /* 0.6.3 둘이 동시에 서로 걸었을 때: 둘 다 '통화 중'으로 끝나던 것 → 번호가 작은 쪽이 자기 걸기를 거두고 상대 전화를 바로 받음 */
      const inSec = s.p === 1 || !!m.sec || (secRoom(k) && privOf(k)), gy = c && (!!c.priv === inSec ? s.id < c.id : inSec);   /* 옛 판은 p 를 안 보내므로 보안방이면 방으로도 봄 */   /* 0.8.2 검토 3: 동시에 걸면 보안 여부가 먼저 · 같은 종류일 때만 번호로 */
      if (c && c.dir === 'out' && c.st === 'out' && c.k === k && !mine && gy && (!api.ok || api.ok(k))) { const old = c; old.quiet = 1; send(old, 'bye').catch(() => { }); finish('', 0, '-'); if (cur === old) return; glare = s.id; }
      else if (c && c.dir === 'out' && c.st === 'out' && c.k === k && !mine) return;   /* 번호가 큰 쪽이 거두고 내 전화를 받음 → 여기선 기다림 */
      else if (c && c.st === 'err') { c.quiet = 1; finish('', 0, '-'); }   /* 0.7.0 마이크 안내만 떠 있을 때 온 전화는 받음 ('통화 중'으로 돌려보내던 것) */
      else if (c) { inSeen(s.id, m.at || at, k); if (!mine) api.send(k, { v: 1, t: 'busy', id: s.id }, 0, { sec: s.p === 1 || m.sec ? 1 : 0 }).catch(() => { }); return; }
      const inEnd0 = inEnd;   /* 0.7.0 앱(1.0.18까지)은 [받기]·[거절] 뒤 45초 동안 새 전화에도 벨을 안 울림 → 그동안은 여기 벨을 끄지 않음 */
      inSeen(s.id, m.at || at, k); const rp = !!m.sec || (secRoom(k) && privOf(k)), n = cur = { id: s.id, k, t00: Date.now(), dir: 'in', st: 'in', off: s.sdp, at: m.at || at, priv: rp || s.p === 1, pcall: (s.p === 1 || !!m.sec) && !secRoom(k), pAsk: s.p === 1, mx: +s.mx >= 1 && +s.mx <= 600 ? Math.round(+s.mx) * 60000 : 0, hA: okH(s.h) ? s.h : '', tr: s.tr ? 1 : 0, rc: [] }; endUi(); n.ui = ui(); paint(); n.ring = tone('in', n);   /* 0.8.38 아이폰 앱도 벨은 늘 만듦 (서버에 아직 아이폰 전화 푸시가 없어 전화 화면이 안 뜰 수 있음) · 끄는 일은 api.hush 로만 */
      n.to = setTimeout(() => { if (cur === n && n.st === 'in') finish('받지 못한 전화', 0, '📞 못 받은 음성 통화'); }, Math.max(5000, RING - (now() - n.at)));
      deskRing(k);   /* 0.7.2 윈도우 앱: 이름 없는 '전화가 왔어요' 알림 */
      n.iceP = iceList(needOf(n)); n.preP = pre(n);   /* 0.8.0 벨이 울리는 동안 미리 준비 */
      /* 0.5.5 안드로이드 앱: 화면이 꺼졌거나 앱이 뒤에 있으면 휴대폰(네이티브)이 벨을 울리므로 여기 '띵동' 은 멈춤 (두 소리가 겹치던 것) */
      { const N = nat(); if (N && N.fg) N.fg().then(v => { if (v && v.on === false && cur === n && n.st === 'in' && n.ring && Date.now() - inEnd0 > 50000) { n.ring(); n.ring = null; } }).catch(() => { }); }   // 0.5.3 벨이 울리는 동안 통화 도우미 출입증을 미리 받아 둠 ([받기] 뒤 기다림 줄임)
      quiet1();   /* 0.6.3 앱 안에서 듣던 드라마·영어 소리를 멈춤 */
      { const N = nat(); if (N && N.state) N.state().then(v => { if (v && v.other && cur === n && n.st === 'in') { if (n.ring) { n.ring(); n.ring = null; } n.say = n.sayOth = '지금 다른 통화 중이에요 · 끝내고 받을 수 있어요'; paint(); if (!n.auto && !n.othX) { n.othX = 1; api.send(k, { v: 1, t: 'oth', id: n.id }, 0, { sec: s.p === 1 || m.sec ? 1 : 0 }).catch(() => { }); } } }).catch(() => { }); }   /* 0.8.6 건 쪽에도 '다른 통화 중'을 알림 (끊지 않음 · 바로 이어 받는 때는 안 보냄) */   /* 0.6.3 휴대폰 전화·카톡 통화 중이면 앱 벨을 울리지 않음 */
      if (glare === s.id) { glare = ''; n.auto = 1; answer(); return; }
      natHook(); natAns(n); if (nat()) n.pT = setInterval(() => { if (cur !== n || n.st !== 'in') { clearInterval(n.pT); return; } const p = pressAt(); if (p && p !== n.pSeen && p > pUsed && !n.tkBad) { n.pSeen = p; natAns(n); } }, 500);   /* 0.8.30 index.html 이 받은 [받기] 누름(KDP_RING)을 벨 중에 0.5초마다 봄 */
      return;
    }
    if (!mine) return;
    if (s.t === 'ans' && c.dir === 'out' && c.st === 'out' && okSdp(s.sdp)) {
      if (s.p === 1 && !okR(s.r)) { send(c, 'bye').catch(() => { }); finish('확인 번호를 만들 수 없어 통화를 끊었어요 · 다시 걸어 주세요', 1); return; }   /* 0.8.2 검토 10 */
      if (c.pcall && s.p !== 1) { send(c, 'bye', { w: 'old' }).catch(() => { }); finish('상대 앱이 아직 옛 판이라 비공개 전화를 받을 수 없어요 · 상대가 앱을 새로 받은 뒤 걸어 주세요', 1); return; }   /* 0.8.0 옛 판은 보안 전화를 모름 */
      if (c.ring) c.ring(); c.ring = null; clearTimeout(c.to); c.st = 'conn'; ph(c, 'conn'); c.tr = s.tr ? 1 : 0; c.off2 = s.sdp; paint();
      try {
        const rv = c.rA && okR(s.r) ? Object.assign({ r: c.rA }, c.tr && c.lc.length ? { c: c.lc.splice(0, 12) } : {}) : null; if (rv) { c.rvX = { r: c.rA }; send(c, 'rv', rv).catch(() => { }); } c.sdpOut = 1; c.fp = fpOf(s.sdp);
        await c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }); iceIn(c); iceOut(c); c.sas = rv ? await sas2(c.pc.localDescription.sdp, s.sdp, c.rA, s.r) : await sasOf(c.pc.localDescription.sdp, s.sdp); paint();
        if (c.stale && cur === c && c.st === 'conn') { c.reAt = Date.now(); reOffer(c); }   /* 벨이 울리는 동안 망이 바뀌었거나 출입증이 늦게 온 때 */
      }
      catch (e) { if (cur !== c) return; send(c, 'bye', { w: 'net' }).catch(() => { }); finish('연결하지 못했어요 · 다시 걸어 주세요', 1, null, 1); }
    }
    else if (s.t === 'rej' && c.dir === 'out') finish(`${nameOf(k)}님이 지금은 받을 수 없어요`, 0, '📞 상대가 받을 수 없었던 음성 통화');
    else if (s.t === 'oth' && c.dir === 'out' && c.st === 'out') { if (c.oth) return; c.oth = 1; if (c.ring) { c.ring(); c.ring = null; } c.say = c.sayOth = `${nameOf(k)}님이 다른 통화 중이에요 · 통화를 마치면 받을 수 있어요`; paint(); }   /* 0.8.6 상대가 휴대폰 전화 등 다른 통화 중: 신호음만 멈추고 기다림 */
    else if (s.t === 'busy' && c.dir === 'out') { send(c, 'bye').catch(() => { }); finish(`${nameOf(k)}님이 통화 중이에요`, 0, '📞 상대가 통화 중이었어요'); }
    else if (s.t === 'ice') iceIn(c, s.c);
    else if (s.t === 'rsq' && c.dir === 'out' && (c.st === 'talk' || c.st === 'conn')) { if (Date.now() - (c.roAt || 0) < 1500) { if (+s.f && !c.fT) c.fT = setTimeout(() => { c.fT = 0; if (cur === c && /^(talk|conn)$/.test(c.st)) { c.reAt = Date.now(); reOffer(c); } }, 1500 - (Date.now() - (c.roAt || 0))); return; }   /* 방금 새 제안을 보냄: 밀려 있던 부탁이 한꺼번에 와도 한 번만 · 0.8.45 LTE 표시(f) 부탁은 버리지 않고 남은 시간 뒤 한 번 */ if (c.st === 'talk' && !c.re && !+s.f) lost(c); else { c.reAt = Date.now(); reOffer(c); } }   /* 0.8.44 f 가 있으면 reDone 을 건너뛰고 바로 새 제안 */
    /* 0.7.0 다시 이을 때 잠금 지문이 바뀌면 따르지 않음: 확인 번호를 맞춰 본 뒤에 바꿔치기하지 못하게 */
    else if (s.t === 'rst' && c.dir === 'in' && c.st !== 'in' && c.sdpOut && c.pc && okSdp(s.sdp) && +s.n > (c.rn || 0) && fpOf(s.sdp) === fpOf(c.off)) {
      c.rn = +s.n; const pc = c.pc; c.off2 = s.sdp; c.rvd = c.rvd || 2;
      try { await fresh(c, 1200); if (cur !== c || c.rn !== +s.n) return; if (pc.signalingState !== 'stable') await pc.setLocalDescription({ type: 'rollback' }); await pc.setRemoteDescription({ type: 'offer', sdp: s.sdp }); iceIn(c); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc, c.tr); if (cur === c && c.rn === +s.n) { send(c, 'rsa', { sdp: sdpOf(c), n: c.rn }).catch(() => { }); iceOut(c); } setTimeout(() => reDone(c), 2500); } catch (e) { }
    }
    else if (s.t === 'rsa' && c.dir === 'out' && c.pc && okSdp(s.sdp) && +s.n === c.n && c.pc.signalingState === 'have-local-offer' && (!c.fp || fpOf(s.sdp) === c.fp)) { try { c.off2 = s.sdp; await c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }); iceIn(c); iceOut(c); setTimeout(() => reDone(c), 1500); } catch (e) { } }
    else if (s.t === 'hold' && (c.st === 'talk' || c.st === 'conn')) { if (+s.n <= (c.phN || 0)) return; c.phN = +s.n || 0; c.peerHold = !!s.on;   /* 0.8.12 늦게 온 옛 순서는 무시 */ c.say = c.peerHold ? PHOLD : c.say === PHOLD ? '' : c.say; paint(); }
    else if (s.t === 'rv' && c.dir === 'in') { if (c.rvd !== 1) { c.rvAt = Date.now(); tm(c, 'rv'); } c.rvd = 1; if (s.c) iceIn(c, s.c); if (!c.hA || !okR(s.r) || c.sas) return; if (c.rB && c.pc && c.pc.localDescription) await rvIn(c, s.r); else c.rv = s.r; }
    else if (s.t === 'bye') { const w = c.st !== 'in' && typeof s.w === 'string' && Object.prototype.hasOwnProperty.call(WHY, s.w) && WHY[s.w]; finish(c.st === 'in' ? '받지 못한 전화' : w || '상대가 통화를 끊었어요', w ? 1 : 0, c.st === 'in' ? '📞 못 받은 음성 통화' : '', w && c.dir === 'out'); }
  }

  window.VaultCall = {
    ver: VER, st: () => (cur ? cur.st : ''),
    srvNone: id => { const c = cur; if (!c || c.id !== id || c.dir !== 'out' || c.st !== 'out' || c.upR || c.oth || c.noneAt) return; c.noneAt = Date.now(); tm(c, 'none'); if (!c.say || c.say === c.sayOth) { c.say = c.sayOth = NONEW; paint(c); }
      setTimeout(() => { if (cur !== c || c.st !== 'out' || c.upR || c.oth) return; c.noRing = 1; c.noRe = 1; tm(c, 'noneX'); byeOut(c).catch(() => { }); finish('지금은 상대에게 벨을 울릴 수 없어요 · 앱이 없거나 알림이 꺼져 있을 수 있어요', 0, '📞 응답 없는 음성 통화', 1); }, 6000); },   /* 0.8.39 바로 끝내지 않고 6초 기다림: 그 사이 srvUp(1) · 받음 · 다른 통화 중이 오면 그대로 이어 감 (상대 줄이 잠깐 끊겨 잘못 온 소식) */   /* 0.8.37 고침 33: 서버가 '벨 울릴 기기 없음'(upn) → 바로 끝내고 알림 · 벨이 이미 울렸거나 다른 통화 중이면 무시 */
    srvUp: (id, v) => { const c = cur; if (!c || c.id !== id || c.dir !== 'out' || c.st !== 'out') return; if (+v === 1) { if (c.upR) return; c.upR = 1; tm(c, 'up1'); sayRing(c, RINGT); if (c.say === RINGT || c.upX) { if (c.upX && !c.oth) { c.say = c.sayOth = RINGT; paint(c); } } } else if (+v === 0 && !c.upW) { c.upW = Date.now(); tm(c, 'up0'); } },   /* 0.8.32 자료함 1.25.0: 1 = 상대 휴대폰이 벨을 띄움 · 0 = 띄우면 알려 줄 휴대폰 (다른 번호 · 받은 뒤 · 끝난 뒤는 버림) */   /* 0.8.1 자료함: 지금 상태 */
    cur: () => (cur ? { k: cur.k, id: cur.id, st: cur.st, dir: cur.dir, sec: cur.priv ? 1 : 0 } : null),   /* 0.8.3 지금 화면에 있는 통화 (없으면 null) */
    /* 최근 통화 상태 기록 (이 기기에만 · 최대 20개) */
    lg: () => { try { return JSON.parse(localStorage.getItem('mnm-call-lg') || 'null'); } catch (e) { return null; } },   /* 0.8.15 마지막 통화 기록 (이 기기에만) */
    q: () => { try { return JSON.parse(localStorage.getItem('mnm-call-q') || '[]'); } catch (e) { return []; } },
    attach(a) { api = a; natHook(); },   /* 0.8.30 첫 전화 전에 누른 [받기] 도 잡도록 처음부터 들음 */
    /* 0.4.6 꺼진 앱의 받기 화면에서 [거절]: 그 휴대폰은 잠긴 신호를 보낼 수 없어 서버가 알려 줌 → 자료함이 이것으로 넘김. 지금 거는 중인 그 통화(id)에만 */
    srvRej(id) { const c = cur; if (c && id && c.id === id && c.dir === 'out' && c.st === 'out') { send(c, 'bye').catch(() => { }); finish(`${nameOf(c.k)}님이 지금은 받을 수 없어요`, 0, '📞 상대가 받을 수 없었던 음성 통화'); } },
    /* 이 기기에서 통화할 수 있는지 (단추를 보일지 정할 때) */
    able: () => !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    start,   /* start(k, { sec: 1 }) = 보안 전화 */
    signal,
    busy: () => !!cur,
    /* 0.8.8 prep(k): 쓸 수 있는 출입증이 없을 때만 미리 받아 둠 (보안방을 열 때 · 앱을 열 때 불러도 됨). 여러 번 불러도 한 번만 · 마이크와 연결은 건드리지 않음
       · 실패하면 30초 · 1분 · 2분 … 최대 10분 쉼 (하루 횟수를 헛되이 쓰지 않게) · 답: true(준비됨) / false */
    prep: k => prepGo(k),
    tt: () => { try { return JSON.parse(localStorage.getItem('mnm-call-tt') || '[]').filter(x => typeof x === 'string'); } catch (e) { return []; } },   /* 0.8.43 늦었던 출입증 요청의 단계별 시간 */
    limit: k => { const c = { dir: 'out', k }; return Math.round(capOf(c) / 60000); },   /* 한 통화 최대 분 */
    route: () => (cur && cur.route) || last,   /* 지금(또는 마지막) 통화의 연결 방식: 'direct' | 'relay' | '' · 횟수 세기용 */
    end() { const c = cur; if (!c) return; send(c, c.st === 'in' ? 'rej' : 'bye').catch(() => { }); finish('통화를 끊었어요'); }
  };
  natLeft();
})();
