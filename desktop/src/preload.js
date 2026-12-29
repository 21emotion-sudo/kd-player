// 화면에 넘기는 것 (WEB.md 의 약속): 데스크탑 표 · 구글 로그인 · 알림 · 대화방 열쇠. 파일이나 프로그램을 만지는 기능은 없음
const { contextBridge, ipcRenderer } = require('electron');
if (/^https?:$/.test(location.protocol)) {
  const on = { fg: null, open: null }, ask = (f, ...a) => ipcRenderer.invoke('mnm', f, ...a);
  for (const k of ['fg', 'open']) ipcRenderer.on('mnm-' + k, (e, v) => { if (on[k]) on[k](v); });
  contextBridge.executeInMainWorld({
    args: [{ v: '0.2.2', os: process.platform }, ask, (k, f) => { on[k] = f; }],
    func: (info, ask, listen) => {
      const call = async (...a) => { const r = await ask(...a); if (r && r.err) throw Object.assign(new Error(r.err), { code: r.err }); return r && r.v; }, run = (...a) => { call(...a).catch(() => { }); };
      let fg = true, fgCb = null, openCb = null, opened = '';
      // 창을 숨겨도 엔진은 '보이는 창'이라고 답함(전화를 받으려고 쉬지 않게 해 둠) → 화면이 읽음 표시를 하지 않게 바로잡음.
      // 화면이 onFg 로 직접 듣기 시작하면 hidden 은 건드리지 않음 (숨어 있어도 서버 연결을 다시 잇도록)
      const sync = () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      const hid = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden').get, vis = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState').get;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hid.call(document) || (!fg && !fgCb) });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => !fg && !fgCb ? 'hidden' : vis.call(document) });
      listen('fg', v => { if (fg === !!v) return; fg = !!v; if (fgCb) try { fgCb(fg); } catch (e) { } if (fg || !fgCb) sync(); });
      listen('open', k => { if (openCb) openCb(k); else opened = k; });
      // 다른 창이 부르는 focus() 는 이 엔진에서 숨거나 내려놓은 창을 꺼내지 못함 → 앱이 꺼내 줌 (대화방 창의 [전화] → 큰 창)
      window.focus = () => run('focus');
      // 화면이 아이콘에 숫자를 올리면 창 아이콘 · 알림으로
      Object.defineProperty(navigator, 'setAppBadge', { configurable: true, value: async n => { run('badge', n === undefined ? 1 : Math.max(0, Math.min(9999, n | 0))); } });
      Object.defineProperty(navigator, 'clearAppBadge', { configurable: true, value: async () => { run('badge', 0); } });
      const fix = (k, v) => Object.defineProperty(window, k, { value: Object.freeze(v), enumerable: true });
      fix('KDP_DESKTOP', { ...info, google: id => call('google', String(id)), call: (on, o) => run('call', on ? 1 : 0, { shut: o && o.shut ? 1 : 0 }), caps: o => run('caps', { msg: o && o.msg ? 1 : 0 }), msg: o => run('msg', { n: o ? o.n | 0 : 0, sum: o && o.sum ? 1 : 0 }), onFg: f => { fgCb = f; f(fg); }, onOpen: f => { openCb = f; if (opened) { const k = opened; opened = ''; f(k); } } });
      fix('KDP_VKEY', Object.fromEntries(['available', 'make', 'wrap', 'unwrap', 'drop', 'list'].map(k => [k, (...a) => call('key', k, ...a.slice(0, 2).map(String))])));
      // 크롬의 받아쓰기는 이 앱에서 동작하지 않음(구글 열쇠가 없음) → 없는 것으로 보여야 화면이 '녹음해서 보내기'로 넘어감
      for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) try { Object.defineProperty(window, k, { value: undefined, configurable: true, writable: true }); } catch (e) { }
    }
  });
  ask('ready').catch(() => { });
}
