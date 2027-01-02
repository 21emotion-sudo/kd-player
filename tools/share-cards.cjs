#!/usr/bin/env node
/* 카톡 초대 카드 그림 만들기 (2.10.54, 오너: "공부방 초대문구를 바꿔줘" · "말앤말 초대도 아이콘을 좀 줄여주고")
   카톡 카드는 글 가운데 정렬 설정이 없어서 제목·설명을 그림 안 가운데에 넣음 (2.9.94 공부방 카드와 같은 방식).
   쓰는 법: node tools/share-cards.cjs  →  me-d68b88c2/img/study-card.png · me-d68b88c2/img/invite-card.png · me-d68b88c2/img/call-card.png
   글을 바꾸면 index.html 의 그림 주소 ?v= 숫자도 올려야 카톡이 기억한 예전 그림을 안 씀. */
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..', 'me-d68b88c2');
const LOGO = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'icon-512.png')).toString('base64');
/* 오너: "말앤말로 통일해줘" – 카드 글은 말앤말로 */
const CARDS = [
  { file: 'study-card.png', logo: 250, title: '말앤말 공부방 초대',
    lines: ['링크를 열어 대화방에 참여'] },   /* 오너: "윗줄은 빼줘" */
  { file: 'invite-card.png', logo: 230, title: '말앤말 초대',
    lines: ['상황 맞춤형 드라마(영어·일어)로 업무 능력 향상', '강력한 보안 대화로 안전한 네트워킹']   /* 오너: "보안 보안이 중복돼" */ },
  { file: 'call-card.png', logo: 210, title: '전화했는데 벨이 울리지 않았어요',
    lines: ['말앤말을 열고 알림을 켜 주세요'] },   /* 2.20.17 벨을 울릴 수 없는 상대에게 [카톡으로 알리기] */
];
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
(async () => {
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 800, height: 500 }, deviceScaleFactor: 1 });
  for (const c of CARDS) { if (process.argv[2] && process.argv[2] !== c.file) continue;
    await pg.setContent(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;width:800px;height:500px;background:#fff}
      body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;font-family:'Noto Sans CJK KR','Noto Sans KR',sans-serif;letter-spacing:-.5px}
      img{width:${c.logo}px;height:${c.logo}px;object-fit:contain;margin:-18px 0 -2px}
      h1{margin:0 0 14px;font-size:38px;font-weight:700;color:#222}
      p{margin:0;font-size:${c.lines.some(l => l.length > 22) ? 30 : 34}px;line-height:1.5;color:#777;text-align:center}
    </style></head><body><img src="${LOGO}"><h1>${esc(c.title)}</h1>${c.lines.map(l => `<p>${esc(l)}</p>`).join('')}</body></html>`);
    await pg.waitForTimeout(200);
    await pg.screenshot({ path: path.join(ROOT, 'img', c.file) });
    console.log('만듦', c.file);
  }
  await b.close();
})();
