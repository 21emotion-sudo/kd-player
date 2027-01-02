// 앱 실시간 갱신 (live layer) – 2026-12-20
// 웹판이 바뀌면 GitHub Actions(app-live.yml)가 앱용 www 를 다시 만들어 공개판의 app-live/ 에 올린다.
// 앱은 켜질 때 app-live/manifest.json 을 보고, 앱에 들어 있는 파일(live-base.json)과 sha256 이 다른 파일만 받아
// live/<id>/ 에 저장한 뒤 live/next 에 id 를 적는다. 다음 실행 때 네이티브(MainActivity · MainViewController)가
// next → active 로 바꾸고, 파일 요청마다 live/<active>/<경로> 가 있으면 그 파일을, 없으면 앱에 든 파일을 준다.
// 새 판으로 처음 켠 뒤 화면이 정상으로 뜬 것을 확인하지 못한 채 두 번 실행되면 네이티브가 앱에 든 판으로 되돌리고 live/bad 에 적는다.
// HTML·JS·CSS·그림 같은 웹 자원만 바뀐다 (WebView 가 실행 – Google Play 기기·네트워크 남용 정책의 WebView JavaScript 예외, Apple 3.3.1(B)).
// 새 네이티브 기능이 필요한 판은 manifest.minNative 를 올려서 그보다 낮은 앱 빌드에는 보내지 않는다 (그때는 새 AAB).

export const LIVE_WEB = 'https://malnmal.com/app-live/';
const MAX_FILE = 25 * 1024 * 1024, MAX_TOTAL = 80 * 1024 * 1024;
// 12-27 오너 승인 서명: app-live.yml 이 오너가 승인한 뒤에만 manifest.json 에 서명(manifest.sig = ECDSA P-256 · SHA-256 · r||s base64).
// 공개 열쇠는 앱에 박혀 있고(LiveLayer.java 와 같은 값), 앱 빌드 SIG_FROM(versionCode) 이상은 네이티브가 서명 없는 판을 쓰지 않음
export const LIVE_PUB = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAExBEDX1+rhDan8ZEhvsERgojtKZkg1EQzhuRyDF9BTC0WYeHcMGpaIfSAlaNlaASVScTMr/pBF2dIk6INe9x+Og==';
export const SIG_FROM = 18;
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function liveVerify(text, sigB64) {
  try {
    const k = await crypto.subtle.importKey('spki', unb64(LIVE_PUB), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, unb64(String(sigB64 || '').trim()), new TextEncoder().encode(text));
  } catch (e) { return false; }
}

const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
export async function sha256(buf) { return hex(await crypto.subtle.digest('SHA-256', buf)); }
function b64(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

// fs: { read(path) → string|null, write(path, string), writeBin(path, ArrayBuffer), copy(from, to), list(dir) → [names], rm(path) }
// net: { json(url), bin(url) → ArrayBuffer }
// base: 앱에 든 live-base.json, build: 앱 빌드 번호(versionCode)
export async function liveUpdate({ fs, net, base, build, log = () => { } }) {
  const t0 = Date.now(), mText = net.text ? await net.text(LIVE_WEB + 'manifest.json?t=' + t0) : null;
  const m = mText != null ? JSON.parse(mText) : await net.json(LIVE_WEB + 'manifest.json?t=' + t0);
  if (!m || !m.files || !m.id) return { skip: 'no manifest' };
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(String(m.id))) return { skip: 'bad id' };
  let sig = null; if (mText != null) { try { sig = await net.text(LIVE_WEB + 'manifest.sig?t=' + t0); } catch (e) { sig = null; } }
  if (sig != null && !(await liveVerify(mText, sig))) return { skip: 'bad sig ' + m.id };
  if (sig == null && (+build || 0) >= SIG_FROM) return { skip: 'no sig ' + m.id };   // 서명 안 된 판(오너 승인 전) → 이 앱은 쓰지 않음
  if ((+build || 0) < (+m.minNative || 0)) return { skip: 'native ' + build + ' < ' + m.minNative };
  if (+base.at && +m.at && +m.at < +base.at) return { skip: 'older ' + m.id };   // 12-31 앱에 묶인 판보다 먼저 서명된 공개판은 받지 않음 (받아도 네이티브가 버림 · [업데이트]만 헛되이 뜸)
  const active = ((await fs.read('live/active')) || '').trim();
  const next = ((await fs.read('live/next')) || '').trim();
  const bad = ((await fs.read('live/bad')) || '').split('\n').map(s => s.trim()).filter(Boolean);
  if (m.id === active || m.id === next) return { skip: 'have ' + m.id };
  if (bad.includes(m.id)) return { skip: 'bad ' + m.id };
  if (m.id === base.id) {   // 앱에 든 판과 같음 → 덮어쓴 것을 치우고 앱 판으로
    if (active) { await fs.write('live/next', '-'); }
    return { done: 'builtin' };
  }
  let have = {};
  if (active) { try { have = JSON.parse((await fs.read('live/' + active + '/.files.json')) || '{}'); } catch (e) { have = {}; } }
  const dir = 'live/' + m.id, got = {};
  let total = 0, n = 0;
  for (const [p, h] of Object.entries(m.files)) {
    if (!/^[A-Za-z0-9_\-./@]+$/.test(p) || p.includes('..') || p.startsWith('/')) continue;
    if (base.files && base.files[p] === h) continue;               // 앱에 든 것과 같음
    if (have[p] === h) {   // 12-31 옮기기가 안 되거나(상위 폴더 등) 옮긴 것이 틀리면(1.0.20: 내용 확인) 새로 받음
      try { await fs.copy('live/' + active + '/' + p, dir + '/' + p); if (!fs.readBin || (await sha256(await fs.readBin(dir + '/' + p))) === h) { got[p] = h; continue; } } catch (e) { }
    }
    const buf = await net.bin(LIVE_WEB + p + '?h=' + h.slice(0, 12));
    if (buf.byteLength > MAX_FILE) throw new Error('too big ' + p);
    if ((await sha256(buf)) !== h) throw new Error('sha ' + p);     // 올리는 중이거나 캐시가 낡음 → 다음에 다시
    total += buf.byteLength; if (total > MAX_TOTAL) throw new Error('too much');
    await fs.writeBin(dir + '/' + p, buf); got[p] = h; n++;
  }
  await fs.write(dir + '/.files.json', JSON.stringify(got));
  if (mText != null && sig != null) { await fs.write(dir + '/.m.json', mText); await fs.write(dir + '/.m.sig', sig.trim()); }   // 네이티브(LiveLayer)가 켤 때 다시 확인
  await fs.write('live/next', m.id);
  // 지난 판 정리 (지금 쓰는 판과 새 판만 남김)
  try { for (const d of await fs.list('live')) if (d !== m.id && d !== active && !/^(next|active|trial|bad|last|native|seen)$/.test(d)) await fs.rm('live/' + d); } catch (e) { }
  log('live ' + m.id + ' ready: ' + n + ' new, ' + Object.keys(got).length + ' files');
  return { done: m.id, files: Object.keys(got).length, downloaded: n };
}

// 새 판으로 켠 뒤 화면이 제대로 떴으면 네이티브의 '시험 중' 표시를 지움
export async function liveConfirm(fs) { await fs.rm('live/trial'); }

// Capacitor Filesystem 어댑터 – Android: Directory.Data(= filesDir), iOS: Directory.Library(= Library/) – 네이티브 쪽과 같은 곳
export function capFs(Filesystem, Directory, platform) {
  const directory = platform === 'ios' ? Directory.Library : Directory.Data;
  return {
    async read(path) { try { return (await Filesystem.readFile({ path, directory, encoding: 'utf8' })).data; } catch (e) { return null; } },
    async write(path, data) { await Filesystem.writeFile({ path, directory, data, encoding: 'utf8', recursive: true }); },
    async writeBin(path, buf) { await Filesystem.writeFile({ path, directory, data: b64(buf), recursive: true }); },
    async readBin(path) { const d = (await Filesystem.readFile({ path, directory })).data; if (typeof d !== 'string') return await d.arrayBuffer(); return Uint8Array.from(atob(d), c => c.charCodeAt(0)).buffer; },
    async copy(from, to) { const i = to.lastIndexOf('/'); if (i > 0) { try { await Filesystem.mkdir({ path: to.slice(0, i), directory, recursive: true }); } catch (e) { } } await Filesystem.copy({ from, to, directory, toDirectory: directory }); },   // 12-31 Filesystem.copy 는 상위 폴더를 만들지 않음 ('Missing parent directory')
    async list(dir) { try { return (await Filesystem.readdir({ path: dir, directory })).files.map(f => typeof f === 'string' ? f : f.name); } catch (e) { return []; } },
    async rm(path) { try { await Filesystem.rmdir({ path, directory, recursive: true }); } catch (e) { try { await Filesystem.deleteFile({ path, directory }); } catch (e2) { } } },
  };
}
export const fetchNet = {
  async json(u) { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.json(); },
  async text(u) { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.text(); },
  async bin(u) { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status + ' ' + u); return r.arrayBuffer(); },
};
