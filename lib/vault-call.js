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
  const VER = '0.2.4', RING = 45000, ICE_WAIT = 3000, GONE = 6000, SDP_MAX = 20000, WARN = 300000;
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

  /* ---------- 화면 ---------- */
  const CSS = `.mnc{position:fixed;inset:0;z-index:2147483000;background:rgba(14,18,28,.96);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:max(48px,env(safe-area-inset-top)) 24px max(40px,env(safe-area-inset-bottom));font:16px/1.5 system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;text-align:center}
.mnc .who{font-size:28px;font-weight:700;margin-top:8vh;word-break:keep-all}.mnc .st{opacity:.8;margin-top:6px;min-height:1.5em}.mnc .lk{font-size:13px;opacity:.75;margin-top:18px}.mnc .sas{font-size:13px;opacity:.75;margin-top:4px;letter-spacing:.08em}
.mnc .bt{display:flex;gap:40px;justify-content:center;flex-wrap:wrap}.mnc button{width:72px;height:72px;border-radius:50%;border:0;font-size:28px;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center}
.mnc .bt label{display:flex;flex-direction:column;align-items:center;gap:8px;font-size:13px;opacity:.95}.mnc .no{background:#e5484d}.mnc .yes{background:#30a46c}.mnc .mu{background:rgba(255,255,255,.18)}.mnc .mu[aria-pressed=true]{background:#fff;color:#111}.mnc .tip{font-size:12px;opacity:.6;margin-top:10px;max-width:22em;word-break:keep-all}`;
  function ui() {
    if (!document.getElementById('mnc-css')) { const s = document.createElement('style'); s.id = 'mnc-css'; s.textContent = CSS; document.head.appendChild(s); }
    const d = document.createElement('div'); d.className = 'mnc'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', '음성 통화');
    d.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) act(b.dataset.c); }); document.body.appendChild(d); return d;
  }
  function paint(c = cur) {
    if (!c || !c.ui) return; const who = nameOf(c.k).replace(/[<>&"]/g, ''), btn = (c2, cls, ic, t, pr) => `<label><button data-c="${c2}" class="${cls}" aria-label="${t}"${pr != null ? ` aria-pressed="${pr}"` : ''}>${ic}</button>${t}</label>`;
    const st = { out: '전화를 거는 중이에요…', in: '음성 통화가 왔어요', conn: '연결하는 중이에요…', talk: clock(c.sec || 0) + (c.warn ? ' · 5분 뒤 끊겨요' : ''), end: c.why || '통화가 끝났어요' }[c.st];
    const bt = c.st === 'in' ? btn('no', 'no', '✕', '거절') + btn('yes', 'yes', '📞', '받기') : c.st === 'end' ? '' : btn('mute', 'mu', c.mute ? '🔇' : '🎙️', c.mute ? '소리 켜기' : '내 소리 끄기', !!c.mute) + btn('bye', 'no', '✕', '끊기');
    c.ui.innerHTML = `<div><div class="who">${who}</div><div class="st" aria-live="polite">${st}</div><div class="lk">🔒 끝-끝 잠금 통화 · 서버는 내용을 들을 수 없어요</div>${c.sas ? `<div class="sas">확인 번호 ${c.sas} · 상대 화면과 같으면 안전해요</div>` : ''}</div><div><div class="bt">${bt}</div>${c.st === 'talk' || c.st === 'conn' ? '<div class="tip">통화 중에는 이 화면을 켜 두세요. 다른 앱으로 가면 소리가 끊길 수 있어요.</div>' : ''}</div>`;
  }

  /* ---------- 통화 ---------- */
  const iceOk = L => Array.isArray(L) && L.length && L.length < 10 && L.every(x => x && (typeof x.urls === 'string' || Array.isArray(x.urls)) && [].concat(x.urls).every(u => /^(stun|turns?):/.test(u)));
  async function iceUrl() {
    const c = window.MNM_CALL; if (!c || typeof c.iceUrl !== 'string' || !(/^https:\/\//.test(c.iceUrl) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(c.iceUrl) && /^(127\.0\.0\.1|localhost)$/.test(location.hostname))) return null;
    if (iceC && iceC.u === c.iceUrl && iceC.x > Date.now()) return iceC.L;
    const ab = new AbortController(), t = setTimeout(() => ab.abort(), 4000);
    try {
      const r = await fetch(c.iceUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: typeof c.token === 'function' ? String(c.token() || '') : '' }), signal: ab.signal });
      const j = await r.json(); if (!j || !j.ok || !j.r) return null; const L = iceOk(j.r.ice) ? j.r.ice : null;
      const mx = +j.r.max; if (mx >= 10 && mx <= 600) MAX_CALL = Math.round(mx) * 60000;
      const ttl = +j.r.ttl || 0, mid = new Date(); mid.setHours(24, 0, 0, 0);   /* 출입증이 없으면 오늘 밤 12시까지 다시 묻지 않음 */
      const day = j.r.lim === 'day' || j.r.lim === 'all';   /* 하루 횟수가 찬 날만 자정까지 · 'off'(열쇠 아직 없음) · 'err'(잠깐 오류)는 ttl 뒤 다시 */
      iceC = { u: c.iceUrl, L, x: !day && ttl >= 120 ? Date.now() + (Math.min(86400, ttl) - 60) * 1000 : mid.getTime() }; return L;
    } catch (e) { return null; } finally { clearTimeout(t); }
  }
  /* 연결 도우미를 못 받아도 통화는 시도함 (같은 망 · 집 와이파이는 대개 직접 이어짐) */
  async function iceList() { try { const L = api && api.ice ? await api.ice() : await iceUrl(); return iceOk(L) ? L : ICE0; } catch (e) { return ICE0; } }
  const gathered = pc => new Promise(ok => { if (pc.iceGatheringState === 'complete') return ok(); const t = setTimeout(ok, ICE_WAIT); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); });
  async function mic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.RTCPeerConnection) throw new Error('이 브라우저에서는 통화할 수 없어요');
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); }
    catch (e) { throw new Error('마이크를 쓸 수 없어요 · 마이크 허용을 확인해 주세요'); }
  }
  async function sasOf(a, b) {
    const fp = s => ((s || '').match(/^a=fingerprint:\S+ (\S+)/m) || [])[1] || ''; const x = [fp(a), fp(b)]; if (!x[0] || !x[1]) return '';
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode('mnm-call|' + x.sort().join('|')))); return String(((d[0] << 16) | (d[1] << 8) | d[2]) % 10000).padStart(4, '0');
  }
  async function pcMake(c) {
    const pc = c.pc = new RTCPeerConnection({ iceServers: await iceList() });
    c.ms.getTracks().forEach(t => pc.addTrack(t, c.ms));
    const au = c.au = document.createElement('audio'); au.autoplay = true; au.setAttribute('playsinline', ''); au.hidden = true; document.body.appendChild(au);
    pc.ontrack = e => { if (cur !== c) return; au.srcObject = e.streams[0] || new MediaStream([e.track]); au.play().catch(() => { }); };
    const look = () => {
      if (cur !== c) return; const s = pc.connectionState || ({ checking: 'connecting', completed: 'connected' }[pc.iceConnectionState] || pc.iceConnectionState);
      if (s === 'connected') { clearTimeout(c.gone); if (c.st !== 'talk') { c.max = MAX_CALL; setTimeout(() => { if (c.pc && c.pc.connectionState !== 'closed') routeOf(c.pc).then(r => { if (r) c.route = last = r; }); }, 1500); c.st = 'talk'; c.t0 = c.t0 || Date.now(); c.sec = 0; c.tick = setInterval(() => { if (cur !== c) return; const ms = Date.now() - c.t0; c.sec = Math.round(ms / 1000); if (ms >= c.max) { send(c, 'bye').catch(() => { }); finish(`한 통화는 ${Math.round(MAX_CALL / 60000)}분까지예요 · 다시 걸어 주세요`); return; } if (ms >= c.max - WARN && !c.warn) c.warn = 1; paint(); }, 1000); paint(); } }
      else if (s === 'failed') finish('연결하지 못했어요 · 인터넷 연결을 확인해 주세요', 1);
      else if (s === 'disconnected') { clearTimeout(c.gone); c.gone = setTimeout(() => { if (cur === c) finish('연결이 끊겼어요', 1); }, GONE); }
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
  function send(c, t, x, ring) { return api.send(c.k, Object.assign({ v: 1, t, id: c.id }, x || {}), ring ? 1 : 0); }

  async function start(k) {
    if (!api) throw new Error('통화를 준비하지 못했어요'); if (cur) throw new Error('이미 통화 중이에요'); if (api.ok && !api.ok(k)) throw new Error('이 대화방에서는 아직 전화를 걸 수 없어요');
    unlock(); const c = cur = { id: hex(16), k, dir: 'out', st: 'out', at: now() }; c.ui = ui(); paint();
    try {
      c.ms = await mic(); if (cur !== c) { c.ms.getTracks().forEach(t => t.stop()); return; } wake(c);
      const pc = await pcMake(c); await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); if (cur !== c) return;
      await send(c, 'off', { sdp: pc.localDescription.sdp, a: c.at }, 1); if (cur !== c) { send(c, 'bye').catch(() => { }); return; }
      c.ring = tone('out'); c.to = setTimeout(() => { if (cur === c && c.st === 'out') { send(c, 'bye').catch(() => { }); finish('받지 않았어요', 0, '📞 음성 통화 · 받지 않음'); } }, RING);
    } catch (e) { if (cur === c) finish(e.message || '전화를 걸지 못했어요', 1); }
  }
  async function answer() {
    const c = cur; if (!c || c.st !== 'in') return; c.st = 'conn'; if (c.ring) c.ring(); c.ring = null; clearTimeout(c.to); paint();
    try {
      c.ms = await mic(); if (cur !== c) { c.ms.getTracks().forEach(t => t.stop()); return; } wake(c);
      const pc = await pcMake(c); await pc.setRemoteDescription({ type: 'offer', sdp: c.off }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc); if (cur !== c) return;
      c.sas = await sasOf(pc.localDescription.sdp, c.off); paint(); await send(c, 'ans', { sdp: pc.localDescription.sdp });
      c.to = setTimeout(() => { if (cur === c && c.st === 'conn') finish('연결하지 못했어요 · 인터넷 연결을 확인해 주세요', 1); }, 20000);
    } catch (e) { if (cur === c) { send(c, 'rej').catch(() => { }); finish(e.message || '받지 못했어요', 1); } }
  }
  function act(a) {
    const c = cur; if (!c) return; unlock();
    if (a === 'yes') answer();
    else if (a === 'no') { send(c, 'rej').catch(() => { }); finish('거절했어요', 0, '📞 음성 통화 · 거절함'); }
    else if (a === 'bye') { send(c, 'bye').catch(() => { }); finish('통화를 끊었어요'); }
    else if (a === 'mute' && c.ms) { c.mute = !c.mute; c.ms.getAudioTracks().forEach(t => { t.enabled = !c.mute; }); paint(); }
  }
  /* 끝내기: why = 화면에 잠깐 보일 말 · line = 대화방에 남길 한 줄 (없으면 통화 시간으로) */
  function finish(why, err, line) {
    const c = cur; if (!c) return; cur = null; c.st = 'end'; c.why = why; if (c.ring) c.ring(); clearTimeout(c.to); clearTimeout(c.gone); clearInterval(c.tick);
    if (c.ms) c.ms.getTracks().forEach(t => t.stop()); if (c.pc) try { c.pc.close(); } catch (e) { } if (c.au) { c.au.srcObject = null; c.au.remove(); } if (c.wl) c.wl.release().catch(() => { });
    const sec = c.t0 ? Math.round((Date.now() - c.t0) / 1000) : 0, L = line === '-' ? '' : line || (sec ? `📞 음성 통화 ${clock(sec)}` : '');
    if (L && api && api.note) api.note(c.k, L).catch(() => { });
    if (c.ui) { const u = c.ui; paint(c); setTimeout(() => u.remove(), err ? 2600 : 1400); }
  }

  /* ---------- 받은 신호 ---------- */
  async function signal(m) {
    if (!api || !m || !m.sig || typeof m.sig !== 'object') return; const s = m.sig, k = m.k; if (s.v !== 1 || !okId(s.id)) return;
    const key = s.id + '|' + s.t + '|' + (m.me ? 1 : 0); if (seen.has(key)) return; seen.set(key, Date.now()); if (seen.size > 200) seen.delete(seen.keys().next().value);
    const c = cur, mine = c && c.id === s.id && c.k === k;
    if (m.me) {   /* 내 다른 기기에서 온 것: 거기서 받았거나 거절했으면 여기 울림을 멈춤 */
      if (mine && c.dir === 'in' && c.st === 'in' && (s.t === 'ans' || s.t === 'rej')) finish(s.t === 'ans' ? '다른 기기에서 받았어요' : '다른 기기에서 거절했어요', 0, s.t === 'rej' ? '📞 음성 통화 · 거절함' : '-');
      return;
    }
    if (s.t === 'off') {
      if (!okSdp(s.sdp)) return; const at = +s.a || m.at || 0, late = now() - (m.at || at) > RING;
      if (late) { if (api.note) api.note(k, `📞 부재중 음성 통화 (${nameOf(k)})`).catch(() => { }); return; }
      if (c) { if (!mine) api.send(k, { v: 1, t: 'busy', id: s.id }, 0).catch(() => { }); return; }
      if (api.ok && !api.ok(k)) return;
      const n = cur = { id: s.id, k, dir: 'in', st: 'in', off: s.sdp, at: m.at || at }; n.ui = ui(); paint(); n.ring = tone('in');
      n.to = setTimeout(() => { if (cur === n && n.st === 'in') finish('받지 못한 전화', 0, `📞 부재중 음성 통화 (${nameOf(k)})`); }, Math.max(5000, RING - (now() - n.at)));
      return;
    }
    if (!mine) return;
    if (s.t === 'ans' && c.dir === 'out' && c.st === 'out' && okSdp(s.sdp)) {
      if (c.ring) c.ring(); c.ring = null; clearTimeout(c.to); c.st = 'conn'; paint();
      try { await c.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp }); c.sas = await sasOf(c.pc.localDescription.sdp, s.sdp); paint(); c.to = setTimeout(() => { if (cur === c && c.st === 'conn') finish('연결하지 못했어요 · 인터넷 연결을 확인해 주세요', 1); }, 20000); }
      catch (e) { send(c, 'bye').catch(() => { }); finish('연결하지 못했어요', 1); }
    }
    else if (s.t === 'rej' && c.dir === 'out') finish(`${nameOf(k)}님이 받지 않았어요`, 0, '📞 음성 통화 · 상대가 거절함');
    else if (s.t === 'busy' && c.dir === 'out') { send(c, 'bye').catch(() => { }); finish(`${nameOf(k)}님이 통화 중이에요`, 0, '📞 음성 통화 · 상대가 통화 중'); }
    else if (s.t === 'bye') finish(c.st === 'in' ? '받지 못한 전화' : '상대가 통화를 끊었어요', 0, c.st === 'in' ? `📞 부재중 음성 통화 (${nameOf(k)})` : '');
  }

  window.VaultCall = {
    ver: VER,
    attach(a) { api = a; },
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
