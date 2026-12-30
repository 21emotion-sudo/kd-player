// 말앤말 데스크탑(윈도우 · 맥) – 지금 공개판 화면(malnmal.com)을 전용 창에 띄웁니다. 창을 닫아도 시계 옆에 남아 새 글과 전화를 알립니다.
// 화면 코드는 인터넷에서 오므로, 그 코드에 컴퓨터를 만질 힘을 주지 않습니다 (sandbox · contextIsolation · nodeIntegration 끔).
const { app, BrowserWindow, Menu, Notification, Tray, ipcMain, nativeImage, nativeTheme, powerMonitor, safeStorage, session, shell, systemPreferences } = require('electron');
const path = require('path'), fs = require('fs');
const { appUrl, isApp, isRoom, outside, allowed } = require('./rules'), { signIn } = require('./google'), makeKeys = require('./keys');

const DEV = !app.isPackaged, MAC = process.platform === 'darwin';
const HOME = appUrl(DEV ? process.env.MNM_URL : '');   // 다른 주소는 개발할 때만 (설치판은 언제나 공개판)
const bg = () => nativeTheme.shouldUseDarkColors ? '#111D2D' : '#F6F7F9';   // 화면이 그려지기 전의 바탕
// 설치판은 file: 주소로 앱 안 파일을 열지 못하게 잠가 두었으므로(electronFuses) 글로 읽어서 띄움
const OFFLINE = 'data:text/html;charset=utf-8,' + encodeURIComponent(fs.readFileSync(path.join(__dirname, 'offline.html'), 'utf8'));
const pic = (n, scaleFactor) => nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname, n)), { scaleFactor });
let win = null, tray = null, keys = null, quitting = false, locked = false, count = 0, caps = {};
const notes = {};   // 떠 있는 알림: 전화(call)와 그 밖(msg)을 따로 – 새 글이 전화 알림을 밀어내지 않게

app.setPath('userData', path.join(app.getPath('appData'), 'MalNMal' + (DEV ? '-dev' : '')));
if (DEV && process.env.MNM_DATA) app.setPath('userData', process.env.MNM_DATA);
const STORE = !!process.windowsStore;   // Microsoft Store 판: 이름표와 '같이 켜기'를 윈도우가 맡음
if (!STORE) app.setAppUserModelId('com.malnmal.desktop' + (DEV ? '.dev' : ''));
app.enableSandbox();
nativeTheme.themeSource = 'system';

const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function readState() {
  try { const s = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); if (s.width >= 360 && s.height >= 480) return { width: s.width, height: s.height }; } catch (e) { }
  return { width: 480, height: 860 };
}
function saveState() { try { if (win && !win.isMaximized() && !win.isMinimized()) { const [width, height] = win.getSize(); fs.writeFileSync(stateFile(), JSON.stringify({ width, height })); } } catch (e) { } }

/** 밖으로 가는 링크는 이 창이 아니라 PC 의 기본 브라우저 · 메일 앱에서 */
function openOutside(url) { if (outside(url)) shell.openExternal(url).catch(() => { }); }

/* ---------- 알림 · 시계 옆 ---------- */
const optFile = () => path.join(app.getPath('userData'), 'options.json');
let opt = null; const opts = () => { if (!opt) { opt = { note: true, told: false }; try { const o = JSON.parse(fs.readFileSync(optFile(), 'utf8')); for (const k in opt) if (typeof o[k] === 'boolean') opt[k] = o[k]; } catch (e) { } } return opt; };
const setOpt = (k, v) => { opts()[k] = v; try { fs.writeFileSync(optFile(), JSON.stringify(opt)); } catch (e) { } };
/** 사람이 보고 있을 수 있는 창인지 (숨김 · 내려놓음 · 컴퓨터 잠금이면 아님) */
const seen = w => !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && !locked;
const tellFg = w => { if (!w.isDestroyed()) w.webContents.send('mnm-fg', seen(w)); };
function show(kind) {
  if (!win) create(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  if (MAC) app.focus({ steal: true });   // 브라우저에서 구글 로그인을 마치고 돌아올 때 앞으로
  if (kind) win.webContents.send('mnm-open', kind);
}
function say(body, kind) {
  const k = kind === 'call' ? 'call' : 'msg'; hush(k); if (!Notification.isSupported()) return;
  const n = notes[k] = new Notification({ title: '말앤말', body, timeoutType: kind === 'call' ? 'never' : 'default' });
  n.on('click', () => show(kind)); n.on('close', () => { if (notes[k] === n) delete notes[k]; }); n.show();
}
function hush(k) { const n = notes[k]; delete notes[k]; if (n) n.close(); }
/** 새 글 수: 아이콘에 표시. 화면이 msg 를 부를 줄 모르는 옛 판이면(caps.msg 없음) 늘었고 창을 보고 있지 않을 때 알림까지. 이름과 글 내용은 넣지 않음 */
function badge(n) {
  const more = n > count; count = n; app.setBadgeCount(n);
  if (win && process.platform === 'win32') win.setOverlayIcon(n ? pic('dot.png', 2) : null, n ? `새 글 ${n}개` : '');
  if (tray) tray.setToolTip(n ? `말앤말 · 새 글 ${n}개` : '말앤말');
  if (!n) hush('msg');
  if (more && !caps.msg && !seen(win) && opts().note) say(`새 글이 ${n}개 있어요`, 'msg');
}
/** 화면이 '지금 알려도 되는 글'이라고 고른 것 (1시간 끄기 · 밤 · 방마다 고른 알림을 화면이 따름) */
function msg(o) {
  if (seen(win) || !opts().note) return; const n = Number.isInteger(o && o.n) && o.n > 0 ? Math.min(o.n, 9999) : 0;
  say(!n ? '새 글이 있어요' : o.sum === 1 ? `안 읽은 글이 ${n}개 모였어요` : `새 글이 ${n}개 있어요`, 'msg');
}
let calling = false;
/** shut: 대화방을 열지 않은 화면이라 통화 화면이 없음 → 창이 보여도 알림 */
function ring(on, shut) {
  if (on === calling) return; calling = on; if (win) win.flashFrame(on && !win.isFocused());
  if (!on) hush('call'); else if (shut || !seen(win)) say('음성 통화가 왔어요 · 눌러서 받기', 'call');
}
const auto = () => app.getLoginItemSettings(MAC ? {} : { args: ['--hidden'] }).openAtLogin;
function trayMenu() {
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '말앤말 열기', click: () => show() }, { type: 'separator' },
    { label: '새 글 알림', type: 'checkbox', checked: opts().note, click: i => setOpt('note', i.checked) },
    STORE ? { label: '컴퓨터를 켤 때 같이 켜기 (윈도우 설정)', click: () => shell.openExternal('ms-settings:startupapps').catch(() => { }) }
      : { label: '컴퓨터를 켤 때 같이 켜기', type: 'checkbox', enabled: !DEV, checked: !DEV && auto(), click: i => app.setLoginItemSettings(MAC ? { openAtLogin: i.checked } : { openAtLogin: i.checked, args: ['--hidden'] }) },
    { type: 'separator' }, { label: '끝내기', click: () => app.quit() },
  ]));
}
function makeTray() { try { tray = new Tray(pic('tray.png', 2)); tray.setToolTip('말앤말'); if (!MAC) tray.on('click', () => show()); trayMenu(); } catch (e) { tray = null; } }   // 못 만들면 창을 닫을 때 앱도 끝남

/* ---------- 화면이 부르는 것: 이 앱 화면의 맨 위 문서만 ---------- */
const box = {
  available: async () => await safeStorage.isAsyncEncryptionAvailable() && (process.platform !== 'linux' || DEV),
  lock: t => safeStorage.encryptStringAsync(t),
  open: async b => { const r = await safeStorage.decryptStringAsync(b); return typeof r === 'string' ? r : r.result; },
};
const KEY = ['available', 'make', 'wrap', 'unwrap', 'drop', 'list'];
ipcMain.handle('mnm', async (e, f, a, b, c) => {
  const w = BrowserWindow.fromWebContents(e.sender), main = !!w && w === win;
  if (!w || !e.senderFrame || e.senderFrame !== e.sender.mainFrame || !isApp(e.senderFrame.url, HOME)) return { err: 'DENIED' };
  try {
    if (f === 'ready') { tellFg(w); return {}; }
    if (f === 'key' && KEY.includes(a)) return { v: await keys[a](b, c) };
    if (f === 'focus') { if (w.isMinimized()) w.restore(); w.show(); w.focus(); return {}; }
    if (!main) return { err: 'DENIED' };
    if (f === 'badge') { badge(Number.isInteger(a) && a > 0 ? Math.min(a, 9999) : 0); return {}; }
    if (f === 'call') { ring(!!a, !!(b && b.shut)); return {}; }
    if (f === 'caps') { caps = { msg: !!(a && a.msg) }; return {}; }
    if (f === 'msg') { msg(a); return {}; }
    if (f === 'google') { const r = await signIn(a, u => shell.openExternal(u)); if (r.code) show(); return r.e ? { err: r.e } : { v: r }; }
    return { err: 'DENIED' };
  } catch (x) { return { err: /^[A-Z_]{2,20}$/.test(x.code || '') ? x.code : 'FAIL' }; }
});

function guard(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    // 대화방 창은 화면이 연 창 그대로 돌려줌: 화면이 그 창을 기억했다가 다시 누르면 앞으로 가져오고, 글도 서로 주고받음
    if (isRoom(url, HOME)) return { action: 'allow', overrideBrowserWindowOptions: { width: 420, height: 760, minWidth: 320, minHeight: 480, backgroundColor: bg(), autoHideMenuBar: true, title: '말앤말', webPreferences: prefs() } };
    if (isApp(url, HOME)) { setImmediate(() => child(url)); return { action: 'deny' }; }   // 설명서 · 약관
    openOutside(url); return { action: 'deny' };
  });
  wc.on('did-create-window', w => { watch(w); guard(w.webContents); });
  const stop = (e, url) => { if (!isApp(url, HOME)) { e.preventDefault(); openOutside(url); } };
  wc.on('will-navigate', e => stop(e, e.url));
  wc.on('will-redirect', e => { if (e.isMainFrame) stop(e, e.url); });
  wc.on('will-attach-webview', e => e.preventDefault());
  wc.on('context-menu', (e, p) => {
    const t = [];
    if (p.isEditable) t.push({ label: '잘라내기', role: 'cut', enabled: p.editFlags.canCut }, { label: '복사', role: 'copy', enabled: p.editFlags.canCopy }, { label: '붙여넣기', role: 'paste', enabled: p.editFlags.canPaste });
    else if (p.selectionText.trim()) t.push({ label: '복사', role: 'copy' });
    if (t.length) Menu.buildFromTemplate(t).popup();
  });
}
const prefs = () => ({ preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', devTools: DEV });   // 마지막 것: 켤 때 숨어 있어도 전화 벨이 울리게

const watch = w => { for (const k of ['show', 'hide', 'minimize', 'restore']) w.on(k, () => tellFg(w)); };
function child(url) {
  const w = new BrowserWindow({ width: 900, height: 860, backgroundColor: bg(), autoHideMenuBar: true, title: '말앤말', webPreferences: prefs() });
  watch(w); guard(w.webContents); w.loadURL(url).catch(() => { });
}

function create(hidden) {
  win = new BrowserWindow({ ...readState(), minWidth: 360, minHeight: 560, backgroundColor: bg(), autoHideMenuBar: true, title: '말앤말', show: false, webPreferences: prefs() });
  const wc = win.webContents;
  guard(wc); watch(win);
  // 구글은 앱 안에 끼운 화면에서의 로그인을 금지함 → 웹용 단추는 숨김. 화면이 데스크탑용 단추를 그리면(class desk) 보임
  wc.on('dom-ready', () => wc.insertCSS('#gGoogle:not(.desk){display:none!important}').catch(() => { }));
  wc.on('did-start-navigation', e => { if (e.isMainFrame && !e.isSameDocument) { ring(false); caps = {}; } });
  wc.on('did-fail-load', (e, code, desc, url, main) => { if (main && code !== -3) win.loadURL(OFFLINE).catch(() => { }); });
  wc.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit') load(); });
  if (!hidden || !tray) win.once('ready-to-show', () => win.show());
  win.on('focus', () => win.flashFrame(false));
  win.on('close', e => {
    saveState(); if (quitting || !tray) return; e.preventDefault(); win.hide();
    if (!opts().told) { setOpt('told', true); say(MAC ? '창을 닫아도 화면 맨 위 막대에 남아 새 글을 알려 드려요. 완전히 끝내려면 command + Q 를 눌러 주세요.' : '창을 닫아도 시계 옆에 남아 새 글을 알려 드려요. 완전히 끝내려면 시계 옆 그림을 오른쪽 단추로 눌러 주세요.'); }
  });
  if (process.platform === 'win32') win.on('query-session-end', () => { quitting = true; });
  win.on('closed', () => { win = null; });
  load();
}
const load = () => { if (win) win.loadURL(HOME).catch(() => { }); };

function menu() {
  const zoom = [{ label: '크게', role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { label: '작게', role: 'zoomOut' }, { label: '원래 크기', role: 'resetZoom' }];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '말앤말', submenu: [{ label: '처음 화면으로 다시 열기', accelerator: 'CommandOrControl+R', click: load }, { type: 'separator' }, ...(MAC ? [{ label: '말앤말 가리기', role: 'hide' }, { label: '다른 앱 가리기', role: 'hideOthers' }, { type: 'separator' }] : []), { label: '끝내기', role: 'quit' }] },
    { label: '편집', submenu: [{ label: '실행 취소', role: 'undo' }, { label: '잘라내기', role: 'cut' }, { label: '복사', role: 'copy' }, { label: '붙여넣기', role: 'paste' }, { label: '모두 선택', role: 'selectAll' }] },
    { label: '보기', submenu: [...zoom, { type: 'separator' }, { label: '전체 화면', role: 'togglefullscreen' }] },
    ...(MAC ? [{ label: '창', submenu: [{ label: '창 닫기', role: 'close' }, { label: '내려놓기', role: 'minimize' }] }] : []),
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { show(); });
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    const s = session.defaultSession;
    s.setPermissionRequestHandler(async (wc, perm, cb, d) => {
      let ok = allowed(perm, d.requestingUrl || (wc && wc.getURL()) || '', HOME);
      // 맥은 앱에게도 마이크 · 카메라를 따로 물음. 한 번 거절하면 맥의 설정에서만 바꿀 수 있음
      if (ok && MAC && !DEV && perm === 'media') for (const t of d.mediaTypes || []) ok = ok && await systemPreferences.askForMediaAccess(t === 'video' ? 'camera' : 'microphone').catch(() => false);
      cb(ok);
    });
    s.setPermissionCheckHandler((wc, perm, origin) => allowed(perm, origin, HOME));
    keys = makeKeys(path.join(app.getPath('userData'), 'keys'), box);
    for (const [k, v] of [['lock-screen', true], ['unlock-screen', false]]) powerMonitor.on(k, () => { locked = v; BrowserWindow.getAllWindows().forEach(tellFg); });
    // 맥은 '같이 켜기'에 --hidden 을 붙일 수 없어, 로그인할 때 저절로 켜진 것인지 물어봄. 켜질 때 오는 activate 는 창을 부른 것이 아님
    const quiet = process.argv.includes('--hidden') || (MAC && app.getLoginItemSettings().wasOpenedAtLogin), t0 = Date.now();
    menu(); makeTray(); create(quiet);
    app.on('activate', () => { if (!quiet || Date.now() - t0 > 3000) show(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
