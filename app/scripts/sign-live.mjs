// 12-27 앱 실시간 갱신 – 오너 승인 서명 (app-live.yml 의 'publish' 단계, 오너가 GitHub 에서 [Approve] 를 눌러야 돌아감)
// 쓰는 법: LIVE_SIGN_KEY='-----BEGIN PRIVATE KEY-----…' node app/scripts/sign-live.mjs app-live
//   manifest.json 에 서명 시각(at)을 넣어 다시 쓰고, 그 글자 그대로를 ECDSA P-256 · SHA-256 으로 서명해 manifest.sig(r||s base64)에 둠.
//   공개 열쇠가 앱(native/live.js LIVE_PUB · LiveLayer.java PUB)과 맞지 않으면 멈춤.
import { readFileSync, writeFileSync } from 'fs';
import { createPrivateKey, createPublicKey, sign } from 'crypto';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
const dir = process.argv[2] || 'app-live', pem = process.env.LIVE_SIGN_KEY || '';
if (!pem.includes('PRIVATE KEY')) { console.error('✗ LIVE_SIGN_KEY 가 없음 → 서명하지 않음'); process.exit(2); }
const key = createPrivateKey(pem);
const pub = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
const live = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'live.js'), 'utf8');
if (!live.includes(`LIVE_PUB = '${pub}'`)) { console.error('✗ 서명 열쇠가 앱에 박힌 공개 열쇠와 다름'); process.exit(3); }
const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
m.at = Date.now();
const text = JSON.stringify(m);
writeFileSync(join(dir, 'manifest.json'), text);
writeFileSync(join(dir, 'manifest.sig'), sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64'));
console.log('서명함', m.id, 'at', new Date(m.at).toISOString());
