// 어디까지 이 창에서 열고, 무엇을 허락하는지 (test/rules.cjs 가 확인)
const PUB = 'https://malnmal.com/';
const parse = u => { try { return new URL(u); } catch (e) { return null; } };
/** 개발용 주소는 이 컴퓨터 안(127.0.0.1 · localhost)만 */
function appUrl(dev) { const u = dev && parse(dev); return u && /^https?:$/.test(u.protocol) && ['localhost', '127.0.0.1'].includes(u.hostname) ? u.href : PUB; }
const isApp = (url, home) => { const u = parse(url), h = parse(home); return !!u && !!h && u.origin === h.origin && u.origin !== 'null'; };
/** 대화방 하나를 따로 띄우는 창 (화면의 winOpen: 첫 화면 주소 + ?vr=방). 첫 화면이 소개로 바뀌면 웹앱은 /app/ 에 있음 */
const isRoom = (url, home) => isApp(url, home) && ['/', '/app/'].includes(parse(url).pathname) && /^[0-9A-Za-z]{6,40}$/.test(parse(url).searchParams.get('vr') || '');
/** PC 의 다른 앱에 넘겨도 되는 주소 (file: · 프로그램 실행 주소는 안 됨) */
const outside = url => { const u = parse(url); return !!u && ['https:', 'http:', 'mailto:'].includes(u.protocol); };
// media = 마이크 · 카메라(QR). 위치는 시험판에서 막아 둠
const OK = new Set(['media', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'screen-wake-lock', 'persistent-storage']);
const allowed = (perm, url, home) => OK.has(perm) && isApp(url, home);
module.exports = { PUB, appUrl, isApp, isRoom, outside, allowed };
