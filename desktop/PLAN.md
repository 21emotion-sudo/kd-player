# 말앤말 데스크탑 계획서

2026-12-28 · 1단계 (조사와 시험판). 가격과 규정은 이날 공식 문서에서 확인했습니다.

## 권하는 방법

**Electron(일렉트론)으로 만들고, 윈도우는 Microsoft Store(마이크로소프트 스토어)로 내보내기**를 권합니다.

- 안드로이드 앱과 PC 크롬이 쓰는 것과 같은 계열의 화면 엔진을 앱에 넣어 갑니다. 전화, 마이크, 소리가 윈도우와 맥에서 같은 엔진으로 움직여, 지금 화면을 거의 고치지 않아도 됩니다.
- 스토어로 내면 서명과 등록이 무료이고, 받을 때 "알 수 없는 앱" 경고가 뜨지 않습니다.
- 대신 설치 파일이 100MB를 넘습니다.

## 세 가지 방법 비교

| 볼 것 | Electron (권함) | Tauri | 지금의 설치형 웹앱 다듬기 |
|---|---|---|---|
| 전화 · 마이크 · 소리 | 엔진이 앱 안에 있어 윈도우와 맥이 같음. 시험판에서 확인 [1] | 윈도우는 Edge 계열, 맥은 Safari 계열이라 두 번 맞춰야 함 [2] | 지금처럼 됨 |
| 창을 닫아도 알림 · 전화 | 시계 옆에 남아 있게 만들면 됨 (2단계) | 같은 방식으로 됨. 서버가 보내는 알림(웹 푸시)은 윈도우 부품에 없음 [3] | 새 글 알림은 됨. 전화를 받는 창은 알림을 눌러야 열림 |
| 대화방 열쇠 보관 | 윈도우 보관함(DPAPI), 맥 키체인을 쓰는 기능이 기본으로 있음 [4] | 따로 붙여야 함 | 브라우저 저장소뿐이라 안전한 보관함을 쓸 수 없음 |
| 자동 갱신 | 스토어가 해 줌. 직접 배포하면 갱신 도구가 있음 [5] | 있음. 갱신 파일 서명이 반드시 필요 [6] | 저절로 됨 |
| 설치 파일 크기 | 큼 (아래 '시험판'에 잰 값) | 작음. 윈도우에 있는 엔진을 빌려 씀 | 거의 없음 |
| 만들기 쉬움 | 쉬움. 지금 화면과 같은 언어 | 새 언어(Rust)가 하나 더 필요 | 가장 쉬움 |
| 웹앱을 접을 수 있나 | 됨 | 됨 | **안 됨.** 웹앱 그 자체라 오너의 뜻과 맞지 않음 |

Electron의 약점은 두 가지입니다. 화면 엔진의 보안 수정을 우리가 따라가야 합니다(최신 세 판만 지원 [7]). 윈도우 보관함은 같은 PC의 **다른 사람**에게서는 지켜 주지만, 같은 사람 계정으로 도는 **다른 프로그램**까지 막아 주지는 않습니다 [4].

## 윈도우에 내보내는 길과 비용

| 길 | 비용 | 받을 때 경고 | 비고 |
|---|---|---|---|
| **Microsoft Store (권함)** | 등록 0원, 서명 0원 [8][9] | 없음 [8] | 사업자는 '회사 계정'. 사업자등록 서류 심사 3~5영업일이 걸릴 수 있음 [9] |
| 소개 페이지에서 직접 받기 + Azure 서명 | 월 약 9.99달러 [8] | 처음 한동안 뜸 [8] | 한국 사업자가 되는지 문서끼리 다름: 5월 문서는 됨 [10], 10월 문서는 목록에 없음 [8] |
| 직접 받기 + 일반 서명 인증서(OV) | 1년 150~300달러 [8] | 처음 한동안 뜸 [8] | 비싼 EV 인증서도 이제 경고를 바로 없애 주지 않음 [11] |
| 서명 없이 직접 받기 | 0원 | 강하게 막음 [8] | 공개용으로는 안 됨 |

- 스토어 규정상 게임이 아닌 PC 앱은 스토어 결제 대신 다른 안전한 결제를 써도 됩니다 [12].
- 만들기와 시험은 GitHub의 윈도우 기계로 하며, 공개 저장소라 무료입니다 [13].
- 맥은 애플 개발자 계정(연 99달러)의 서명이 필요합니다 [14]. 아이폰 앱용 계정이 있으면 함께 씁니다.

## 시험판 0.1.0

지금 공개판 화면을 전용 창에 띄웁니다. 화면 코드에는 컴퓨터를 만지는 힘을 주지 않았고, 허락하는 것은 마이크 · 카메라 · 알림 · 전체 화면 · 복사/붙여넣기 정도입니다. 바깥 링크는 PC의 기본 브라우저로 엽니다.

@@RESULT@@

시험판에서 일부러 뺀 것:

- **구글 로그인 단추**: 구글은 앱 안에 끼운 화면에서의 로그인을 금지합니다 [15]. 지금은 메일 코드로만 로그인합니다. 메일의 [바로 로그인] 단추는 브라우저를 열므로 6자리 코드를 적어야 합니다.
- **위치 보내기**: 막아 두었습니다.
- **즉석 받아쓰기**: 크롬에만 있는 기능이라 꺼 두었습니다. AI 대화는 녹음해서 보내는 길로 갑니다. '소리 내어 따라 말하기'의 채점은 되지 않습니다.
- **창을 닫은 뒤의 알림과 전화**: 창을 닫으면 앱이 꺼집니다.

## 2단계에서 만들 것

1. **앱 화면을 앱 안에 담기.** 시험판은 malnmal.com 첫 화면을 그대로 불러오므로, 첫 화면이 소개 페이지로 바뀌면 멈춥니다. 정식판은 안드로이드 앱처럼 화면을 앱 안에 넣고, 오너가 승인해 서명한 새 화면만 받게 합니다. 이때 주소를 지금과 같게 두어 시험판에 쌓인 기록이 이어지게 합니다.
2. **구글 로그인.** 앱이 PC 브라우저를 열고, 로그인이 끝나면 이 컴퓨터 안의 주소(127.0.0.1)로 돌아오는 구글의 데스크톱 방식입니다 [16].
3. **알림과 전화 받기.** 창을 닫아도 시계 옆에 남습니다. 앱을 완전히 끝냈거나 PC가 꺼져 있으면 울리지 않습니다. 켤 때 자동 실행은 회원이 고르게 합니다.
4. **대화방 열쇠를 윈도우 보관함으로 잠그기.** 화면에는 이미 휴대폰 보안 칩용 연결 자리(`KDP_VKEY`)가 있어, 같은 모양으로 붙일 수 있습니다.
5. **스토어용 묶음과 심사, 그다음 맥.**

### 서버에 필요한 것 (관리 작업 대화방)

- 구글 클라우드에 '데스크톱 앱' 클라이언트 번호를 하나 만들고, 로그인 서버가 받아 주는 번호 목록에 더하기.
- 앱은 PKCE와 일회용 값(nonce)을 써서 구글 증표를 받아 지금의 `login`(type: google)으로 보냅니다. 증표의 받는 이(aud) · 만료 · nonce를 서버가 확인해야 합니다.

### 앱 화면에 필요한 것 (관리 작업 대화방)

데스크탑이면 화면에 `window.KDP_DESKTOP = { v, os }` 가 있습니다. 이때만:

- `renderGoogle()`: 구글 단추를 데스크탑용 로그인으로 잇기 (지금은 숨김).
- 홈 화면 추가 안내와 `lib/vault.js` 의 `tabby()`: 브라우저 탭이 아니라 앱으로 보기.
- 메일 코드 안내: "[바로 로그인] 단추를 누르거나" 를 빼기 (스토어 앱과 같게).
- `lib/vault.js`: 창이 가려져 2분이 지나면 자료함이 잠기므로, 잠긴 채로도 '새 글이 왔어요'와 전화가 왔다는 것만 알려 줄 길.
- '휴대폰' 이라고만 적힌 문구를 '이 기기' 로.

## 웹앱을 접는 순서

**조건 셋이 모두 되기 전에는 시작하지 않습니다:** ① 데스크탑용 공개 ② 아이폰 스토어 앱 공개 ③ 오너의 승인.

| 순서 | 할 일 | 다음으로 넘어가는 기준 |
|---|---|---|
| 1 | '주로 쓰는 기기 넘기기' 를 만들고 시험 계정으로 확인 (아래 설명) | 글 · 자료 · 보안 파일이 빠짐없이 옮겨짐 |
| 2 | 웹앱 안에 "앱으로 옮겨 주세요" 안내와 옮기는 방법. 웹앱은 그대로 씀 | 안내를 시작한 날부터 60일 (제안) |
| 3 | 새 가입과 초대 링크는 앱 받는 곳으로 | 새 회원이 앱으로 문제없이 들어옴 |
| 4 | 웹앱을 다른 주소로 옮겨 두고 첫 화면을 소개 페이지로. **같은 malnmal.com 안의 폴더여야** 브라우저에 있던 기록과 열쇠가 그대로 보임 | 30일 (제안) 동안 옮기지 못한 분의 문의 처리 |
| 5 | 옛 주소를 '자료 꺼내기' 전용으로 | 남은 이용자가 거의 없음, 오너 승인 |
| 6 | 웹앱 닫기 | |

- 4번에서 옛 앱이 브라우저에 심어 둔 부품(`sw.js`)이 소개 페이지 대신 옛 화면을 띄울 수 있습니다. 빈 것으로 바꿔 스스로 물러나게 하고, 되돌릴 판을 준비해 둡니다.
- 3~4번에서 로그인 메일의 [바로 로그인] 링크와 초대 링크가 새 주소로 가게 서버도 함께 바꿉니다.

**끝까지 남길 주소:** `/legal/` · `/join.html` · `/app-live/` · `/.well-known/` · 로그인 메일의 링크 · `/guide/`. 여기에 초대 링크(`/?vf=`, `/?ref=`)와, 스토어 앱이 소리와 새 편을 받아 가는 `/vocab/`, `/ja/` 도 남겨야 합니다.

### 기기 안에만 있는 것을 옮기는 길

| 있는 것 | 옮기는 길 |
|---|---|
| 회원 정보, 구독 | 서버에 있어 로그인하면 이어짐 |
| 재생목록, 연속 공부, 단어장 진도, 화면 설정 | 브라우저에 있는 몫은 '내 기록 옮기기' 를 새로 만들어야 함. 서버에 이미 저장되는 몫은 2단계에서 가림 |
| 받아 둔 다이어리 소리 | 다시 받으면 됨 |
| 대화방 열쇠, 지난 글, 자료함 | 휴대폰을 주로 쓰는 회원: 데스크탑에서 지금의 **[기기 연결하기]** 로 이어짐 |
| 위와 같은 것인데 **PC 웹앱만 쓰는 회원** | **지금은 길이 없음.** 연결한 기기는 '곁에 딸린 기기' 라서, 먼저 쓰던 웹앱이 없어지면 새로 시작해야 하고 전에 받은 자료가 옮겨지지 않음. '주로 쓰는 기기 넘기기' 를 먼저 만들어야 함 |
| 보안 파일 | 연결한 기기에는 기본으로 오지 않음. 넘기기에 함께 넣거나 미리 알려야 함 |

이 표는 앱 코드를 읽고 정리한 것이며, 실제 계정으로 옮겨 보지는 않았습니다.

## 오너가 정하실 것

1. **Electron으로 갈지.** 권함: 예.
2. **윈도우 내보내기를 Microsoft Store로 할지.** 권함: 예. 비용 0원, 회사 계정 등록은 오너가 직접 하셔야 합니다.
3. **PC에서도 결제를 받을지.** 권함: 처음에는 휴대폰에서 구독하고 PC는 같은 계정으로 쓰기. PC 결제는 결제 회사 계약과 수수료가 생기므로 나중에 따로 정합니다.

## 출처

1. 시험판의 자동 확인: `desktop/test/smoke.cjs`
2. Tauri, Webview Versions: https://v2.tauri.app/reference/webview-versions/
3. Microsoft, WebView2 browser features: https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/browser-features
4. Electron, safeStorage: https://www.electronjs.org/docs/latest/api/safe-storage
5. electron-builder, Auto Update: https://www.electron.build/docs/features/auto-update/
6. Tauri, Updater: https://v2.tauri.app/plugin/updater/
7. Electron, Release timelines: https://www.electronjs.org/docs/latest/tutorial/electron-timelines
8. Microsoft, Code signing options (2026-10-29): https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options
9. Microsoft, Open a developer account: https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account
10. Microsoft, Artifact Signing quickstart (2026-05-21): https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart
11. Microsoft, SmartScreen reputation: https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation
12. Microsoft Store Policies 10.8: https://learn.microsoft.com/en-us/windows/apps/publish/store-policies
13. GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
14. Apple, Program enrollment (연 99달러): https://developer.apple.com/help/account/membership/program-enrollment/ · Certificates: https://developer.apple.com/help/account/
15. Google, OAuth 2.0 policies: https://developers.google.com/identity/protocols/oauth2/policies
16. Google, OAuth for desktop apps: https://developers.google.com/identity/protocols/oauth2/native-app
