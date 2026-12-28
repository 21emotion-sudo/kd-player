// 앱 화면에 부탁할 고칠 곳 (WEB.md). 시험할 때만 가짜 서버가 이렇게 고쳐서 내보냄 – 저장소의 화면 파일은 건드리지 않음.
// index.html 쪽은 웹 2.16.2 에 들어감. 화면에 이미 들어갔으면(to 가 있으면) 그냥 지나가고, 자리를 못 찾으면 멈춤.
const P = {
  'lib/vault.js': [
    ['function fgInit() {\n', "function fgInit() {\n  const D = window.KDP_DESKTOP; if (D && D.onFg) { D.onFg(fgSet); D.onOpen(() => { fcGo().catch(() => { }); }); return; }   /* 데스크탑: 창이 보이는지 · 알림을 눌러 열었는지 */\n"],
  ],
  'lib/vault-call.js': [
    ['      n.iceP = iceList();\n', '      if (window.KDP_DESKTOP && KDP_DESKTOP.call) KDP_DESKTOP.call(1);   /* 데스크탑: 창이 숨어 있으면 전화 알림 */\n      n.iceP = iceList();\n'],
    ["if (c.dir === 'in') inEnd = Date.now();", "if (c.dir === 'in') { inEnd = Date.now(); if (window.KDP_DESKTOP && KDP_DESKTOP.call) KDP_DESKTOP.call(0); }"],
    ["c.st = 'conn'; if (c.ring) c.ring(); c.ring = null; clearTimeout(c.to); ph(c, 'mic');", "c.st = 'conn'; if (c.ring) c.ring(); c.ring = null; if (window.KDP_DESKTOP && KDP_DESKTOP.call) KDP_DESKTOP.call(0); clearTimeout(c.to); ph(c, 'mic');"],
  ],
};
module.exports = (name, s) => { s = s.replace(/\r\n/g, '\n');   // 윈도우에서 받은 파일
  for (const [a, b] of P[name] || []) { if (s.includes(b)) continue; const n = s.split(a).length - 1; if (n !== 1) throw new Error(`${name}: 고칠 자리가 ${n}곳 · ${a.slice(0, 60)}`); s = s.replace(a, () => b); } return s; };
module.exports.P = P;
if (require.main === module) for (const f in P) { const r = require('path').join(__dirname, '../..', f); module.exports(f, require('fs').readFileSync(r, 'utf8')); console.log('ok', f, P[f].length); }
