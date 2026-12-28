// 말앤말 데스크탑 시험판 – 지금 공개판 화면(malnmal.com)을 전용 창에 띄웁니다.
// 화면 코드는 인터넷에서 오므로, 그 코드에 컴퓨터를 만질 힘을 주지 않습니다 (sandbox · contextIsolation · nodeIntegration 끔).
const { app, BrowserWindow, Menu, session, shell, nativeTheme } = require('electron');
const path = require('path'), fs = require('fs');
const { appUrl, isApp, outside, allowed } = require('./rules');

const DEV = !app.isPackaged;
const HOME = appUrl(DEV ? process.env.MNM_URL : '');   // 다른 주소는 개발할 때만 (설치판은 언제나 공개판)
const BG = '#fae6d9';
// 설치판은 file: 주소로 앱 안 파일을 열지 못하게 잠가 두었으므로(electronFuses) 글로 읽어서 띄움
const OFFLINE = 'data:text/html;charset=utf-8,' + encodeURIComponent(fs.readFileSync(path.join(__dirname, 'offline.html'), 'utf8'));
let win = null;

app.setPath('userData', path.join(app.getPath('appData'), 'MalNMal' + (DEV ? '-dev' : '')));
if (DEV && process.env.MNM_DATA) app.setPath('userData', process.env.MNM_DATA);
app.setAppUserModelId('com.malnmal.desktop' + (DEV ? '.dev' : ''));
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

function guard(wc) {
  wc.setWindowOpenHandler(({ url }) => {
    if (isApp(url, HOME)) { setImmediate(() => child(url)); return { action: 'deny' }; }   // 설명서 · 약관
    openOutside(url); return { action: 'deny' };
  });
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
const prefs = () => ({ preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false, backgroundThrottling: false, devTools: DEV });

function child(url) {
  const w = new BrowserWindow({ width: 900, height: 860, backgroundColor: BG, autoHideMenuBar: true, title: '말앤말', webPreferences: prefs() });
  guard(w.webContents); w.loadURL(url).catch(() => { });
}

function create() {
  win = new BrowserWindow({ ...readState(), minWidth: 360, minHeight: 560, backgroundColor: BG, autoHideMenuBar: true, title: '말앤말', show: false, webPreferences: prefs() });
  const wc = win.webContents;
  guard(wc);
  // 구글은 앱 안에 끼운 화면에서의 로그인을 금지함 → 단추를 숨기고 메일 인증코드만 (2단계에서 PC 브라우저를 여는 방식으로)
  wc.on('dom-ready', () => wc.insertCSS('#gGoogle{display:none!important}').catch(() => { }));
  wc.on('did-fail-load', (e, code, desc, url, main) => { if (main && code !== -3) win.loadURL(OFFLINE).catch(() => { }); });
  wc.on('render-process-gone', (e, d) => { if (d.reason !== 'clean-exit') load(); });
  win.once('ready-to-show', () => win.show());
  win.on('close', saveState);
  win.on('closed', () => { win = null; });
  load();
}
const load = () => { if (win) win.loadURL(HOME).catch(() => { }); };

function menu() {
  const zoom = [{ label: '크게', role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { label: '작게', role: 'zoomOut' }, { label: '원래 크기', role: 'resetZoom' }];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '말앤말', submenu: [{ label: '처음 화면으로 다시 열기', accelerator: 'CommandOrControl+R', click: load }, { type: 'separator' }, { label: '끝내기', role: 'quit' }] },
    { label: '편집', submenu: [{ label: '실행 취소', role: 'undo' }, { label: '잘라내기', role: 'cut' }, { label: '복사', role: 'copy' }, { label: '붙여넣기', role: 'paste' }, { label: '모두 선택', role: 'selectAll' }] },
    { label: '보기', submenu: [...zoom, { type: 'separator' }, { label: '전체 화면', role: 'togglefullscreen' }] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(() => {
    const s = session.defaultSession;
    s.setPermissionRequestHandler((wc, perm, cb, d) => cb(allowed(perm, d.requestingUrl || (wc && wc.getURL()) || '', HOME)));
    s.setPermissionCheckHandler((wc, perm, origin) => allowed(perm, origin, HOME));
    menu(); create();
    app.on('activate', () => { if (!win) create(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
