# 말앤말 데스크탑

계획과 비교: [PLAN.md](PLAN.md) · 화면과 서버에 필요한 것: [WEB.md](WEB.md)

```
npm ci
npm start                               # 공개판(malnmal.com)을 전용 창에
node test/rules.cjs                     # 주소 · 허락 규칙
xvfb-run -a node test/smoke.cjs [사진 폴더]   # 로그인 → 재생 (가짜 서버, playwright 필요, root 가 아닌 사용자로)
node test/unit.cjs                      # 구글 로그인 길 · 열쇠 보관
xvfb-run -a node test/desk.cjs [사진 폴더]    # 구글 · 알림 · 전화 · 열쇠 (WEB.md 의 고칠 곳을 넣은 화면으로)
npm run dist:win                        # 윈도우 설치 파일 (윈도우에서)
npm run dist:store                      # Microsoft Store 묶음 (윈도우에서) · 순서는 STORE.md
```

- 설치 파일은 `.github/workflows/desktop-win.yml` 이 윈도우 기계에서 만들어 7일 동안 보관합니다. 서명이 없어 공개용이 아닙니다.
- `MNM_URL` 은 개발할 때만, 이 컴퓨터 안의 주소만 받습니다. 설치판은 언제나 공개판을 엽니다.
- 설치판은 `file:` 주소를 열 수 없게 잠가 두었습니다. 앱 안의 화면은 글로 읽어서 띄웁니다.
