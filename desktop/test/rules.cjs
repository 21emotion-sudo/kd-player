// 주소 · 허락 규칙 확인: node test/rules.cjs
const a = require('assert/strict'), { PUB, appUrl, isApp, isRoom, outside, allowed } = require('../src/rules');
a.equal(appUrl(''), PUB); a.equal(appUrl('https://evil.example/'), PUB); a.equal(appUrl('http://localhost.evil.example/'), PUB); a.equal(appUrl('file:///etc/passwd'), PUB);
a.equal(appUrl('http://localhost:8795/'), 'http://localhost:8795/');
a.ok(isApp('https://malnmal.com/legal/terms.html', PUB));
for (const u of ['http://malnmal.com/', 'https://malnmal.com.evil.example/', 'https://malnmal.com@evil.example/', 'https://x.malnmal.com/', 'javascript:alert(1)', 'data:text/html,x', 'about:blank', '']) a.ok(!isApp(u, PUB), u);
a.ok(isRoom('https://malnmal.com/?vr=abc123XYZ', PUB)); a.ok(isRoom('https://malnmal.com/app/?vr=abc123XYZ', PUB)); a.ok(isRoom('https://malnmal.com/?a=1&vr=1ABCDEFGHIJK', PUB));
for (const u of [PUB, 'https://malnmal.com/?vr=', 'https://malnmal.com/?vr=a%2Fb12345', 'https://malnmal.com/legal/?vr=abc123XYZ', 'https://evil.example/?vr=abc123XYZ', 'about:blank']) a.ok(!isRoom(u, PUB), u);
for (const u of ['https://example.com/', 'mailto:a@example.com']) a.ok(outside(u), u);
for (const u of ['file:///C:/Windows/System32/calc.exe', 'ms-settings:', 'javascript:alert(1)', 'kakaotalk://x', '\\\\server\\x']) a.ok(!outside(u), u);
a.ok(allowed('media', PUB, PUB)); a.ok(!allowed('media', 'https://evil.example/', PUB)); a.ok(!allowed('geolocation', PUB, PUB)); a.ok(!allowed('openExternal', PUB, PUB)); a.ok(!allowed('hid', PUB, PUB));
console.log('rules OK');
