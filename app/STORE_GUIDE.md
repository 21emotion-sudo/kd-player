# AD플레이어 (Airport Diaries) – 앱스토어·플레이스토어 출시 안내서

이 문서는 **계정 만들기 → 상품 등록 → 결제 연결 → 서버 반영 → 심사 제출** 순서대로 따라 하는 안내서입니다.
☐ 를 하나씩 채우면 됩니다. "🧑 직접" = 본인이 해야 하는 일, "🤖 Claude" = 세션에 맡기면 되는 일.

| 항목 | 정한 값 |
|---|---|
| 앱 이름 (스토어) | AD플레이어 – Airport Diaries 영어 (같은 이름이 이미 있으면 뒤 설명을 바꿔 등록) |
| 홈 화면 이름 | AD플레이어 (영어 설정 기기: AD Player) |
| 앱 ID (번들 ID · 패키지 이름) | `com.airportdiaries.app` — **첫 업로드 뒤에는 못 바꿉니다.** 바꾸려면 그 전에 말씀해 주세요 |
| 기본 구독 | `ad_basic_monthly` · 월 9,900원 · 자동 갱신 |
| 상급 구독 | `ad_adv_monthly` · 월 13,900원 · 자동 갱신 |
| 후원 (일시 결제) | `ad_tip_coffee` 3,300원 (커피 1잔) · `ad_tip_cake` 5,500원 (2잔) · `ad_tip_big` 11,000원 (3잔) |
| 무료 이용 | 가입한 날부터 **5일 무료 체험**(모든 기능), 끝나면 잠김 → 구독 (서버 v5.1). 체험은 자동 결제로 넘어가지 않음 |
| 광고 | 없음 |
| 추가 분야(월 3,000원) | 1차 출시에서는 앱에서 팔지 않음 (앱에는 "추가 분야는 준비 중") |
| 웹판(GitHub Pages) | 그대로 운영 – 웹 가입은 지금처럼 관리자 승인 |

---

## 1단계 – 계정 만들기 (🧑 직접, 오늘 시작)

### 1-1. Apple Developer Program (연 US$99)
☐ developer.apple.com → Account → **Enroll**
- **개인**으로 등록하면 스토어 판매자 이름이 본인 실명으로 보입니다.
- **사업자**(상호 표시)로 하려면 D-U-N-S 번호가 필요합니다(무료, 1~2주). 사업자등록이 있으면 사업자 등록을 권합니다.
- 승인까지 보통 1~2일(사업자는 더 걸림). Apple ID 2단계 인증이 켜져 있어야 합니다.

☐ 승인 뒤 App Store Connect → **비즈니스(Agreements, Tax, and Banking)**
- **유료 앱 계약(Paid Apps Agreement)** 동의
- 은행 계좌(원화 수령 가능 계좌), 세금 양식(미국 W-8BEN: 한국 거주자, 조세조약 혜택 체크)
- ☐ **App Store Small Business Program** 신청 → 수수료 30% → **15%** (연 매출 100만 달러 이하)

### 1-2. Google Play Console (1회 US$25)
☐ play.google.com/console → 개발자 계정 만들기 (개인 또는 조직)
- 신원 확인(신분증), 연락처 인증
- **개인 계정은 첫 앱 출시 전에 비공개 테스트(테스터 12명 이상, 14일 연속)** 를 거쳐야 프로덕션 출시가 열립니다 → 가족·지인 12명 Gmail 주소를 미리 모아 두세요. 조직 계정은 이 조건이 없습니다.

☐ **결제 프로필(판매자 계정)** 만들기 → 은행 계좌 등록. 구독 수수료는 처음부터 15%.

### 1-3. 사업자 관련 (🧑 직접, 세무사 확인 권장)
☐ 사업자등록 (간이/일반 – 앱 판매·구독 수입이 생기므로)
☐ 통신판매업 신고 (구청 또는 정부24) – 신고번호를 이용약관·스토어 정보에 적음
☐ 스토어 매출과 후원은 모두 **매출**로 신고 (애플·구글이 보내 주는 정산서 기준)

### 1-4. 그 밖에
☐ 문의용 메일 주소 하나 (예: airportdiaries.help@gmail.com) – 스토어·약관·개인정보처리방침에 공개됨
☐ 심사용 메일 주소 하나 (예: review.airportdiaries@gmail.com) – 심사관이 로그인할 계정 (4단계)

---

## 2단계 – 결제 관리 서비스 RevenueCat (🧑 직접 가입, 설정은 같이)

App Store·Google Play 결제를 한곳에서 확인해 주는 서비스입니다. 월 매출이 일정 금액(현재 US$2,500)을 넘기 전까지 무료입니다.

☐ app.revenuecat.com 가입 → 프로젝트 "Airport Diaries" 만들기
☐ **Apps** 에 iOS 앱(번들 ID `com.airportdiaries.app`)과 Android 앱(패키지 `com.airportdiaries.app`) 추가
  - iOS: App Store Connect의 **In-App Purchase Key**(.p8)를 올림 (App Store Connect → 사용자 및 액세스 → 통합 → 앱 내 구입)
  - Android: Google Cloud 서비스 계정 JSON 을 올림 (RevenueCat 안내 화면을 그대로 따라 하면 됨 – 권한 반영까지 최대 36시간)
☐ **Products** 에 위 5개 상품 ID 를 양쪽 스토어에서 가져오기 (3단계 뒤)
☐ **Entitlements**: `basic` (ad_basic_monthly, ad_adv_monthly), `adv` (ad_adv_monthly) – 참고용
☐ **API keys** 에서 두 가지를 복사해 Claude 세션에 알려 주기
  - Public app-specific key: iOS(`appl_…`), Android(`goog_…`) → 앱(`app/native/config.js`)에 들어감 (공개돼도 되는 키)
  - **Secret API key**(`sk_…`) → **채팅에 붙여 넣지 말고** Apps Script 의 스크립트 속성 `RC_API_KEY` 에 직접 넣기
☐ **Integrations → Webhooks**: URL = `https://script.google.com/macros/s/AKfycbzMlKBwzCpurXVkelyCOqehYEasSj-Ks_ulijYesPGcEVwKRQm9NqRdNucFWEevro49vw/exec?fn=rc&k=<RC_HOOK_KEY>`
  (`RC_HOOK_KEY` 는 본인이 정한 긴 문자열. Authorization 칸은 비움) → "Send test event" 로 확인

---

## 3단계 – 스토어에 앱과 상품 만들기 (🧑 직접, 화면은 같이 보며)

### App Store Connect
☐ 앱 → ＋ 신규 앱: 플랫폼 iOS, 이름 "AD플레이어 – Airport Diaries 영어", 기본 언어 한국어, 번들 ID `com.airportdiaries.app` (먼저 developer.apple.com → Identifiers 에서 등록, In-App Purchase 기능 켬)
☐ 수익화 → **구독**: 구독 그룹 "Airport Diaries 멤버십" 하나에 두 상품
  - `ad_adv_monthly` 상급 구독 (1개월, ₩13,900) – 그룹 안 순위 **1위**(높은 등급)
  - `ad_basic_monthly` 기본 구독 (1개월, ₩9,900) – 순위 2위
  - 각각 표시 이름·설명(한국어), 심사용 스크린샷(설정 › 멤버십 화면) 필요
☐ 수익화 → **앱 내 구입**: 유형 **소모품(Consumable)** 3개 `ad_tip_coffee` ₩3,300 · `ad_tip_cake` ₩5,500 · `ad_tip_big` ₩11,000
  - 표시 이름에 "후원" "응원" 사용 (“기부” 금지)
☐ 가격이 정확히 이 금액으로 없으면 가장 가까운 가격대를 고르고 알려 주세요 → 앱 문구를 맞춤

### Google Play Console
☐ 앱 만들기: 이름, 기본 언어 한국어, 앱(게임 아님), 무료
☐ 수익 창출 → 제품 → **구독**: `ad_basic_monthly`, `ad_adv_monthly` 각각 기본 요금제 `monthly` (1개월 자동 갱신, ₩9,900 / ₩13,900)
☐ 수익 창출 → 제품 → **인앱 상품**: `ad_tip_coffee`, `ad_tip_cake`, `ad_tip_big` (가격 동일)
☐ 앱 콘텐츠: 개인정보처리방침 URL, 광고 없음, 데이터 보안 양식(아래 5단계), 콘텐츠 등급 설문, 타겟 연령(만 14세 이상 권장)
  - 인앱 상품은 결제 기능이 들어간 앱(AAB)을 한 번 올려야 만들 수 있습니다 → 🤖 Claude 가 내부 테스트용 AAB 를 먼저 만들어 드림

---

## 4단계 – 서버(Apps Script) 반영 (🧑 붙여 넣기 · 🤖 Claude 준비)

Claude 가 준비한 것: `app/server/Store.gs`(새 파일), `app/server/apply-store-hooks.py`(Code.gs 에 `// [store]` 줄 9개 추가)

☐ Apps Script 편집기 → 파일 ＋ → 스크립트 → 이름 `Store` → `Store.gs` 내용 붙여 넣기
☐ Code.gs 를 Claude 가 만든 "Code_vX_store.gs" 로 바꾸기 (그때의 최신 서버 버전에 맞춰 만들어 드림)
☐ 프로젝트 설정 ⚙ → 스크립트 속성 추가: `RC_HOOK_KEY`, `RC_API_KEY`, `REVIEW_EMAIL`, `REVIEW_CODE`
☐ 배포 → 배포 관리 → ✏ → 새 버전 → 배포 (주소는 그대로)

서버가 바뀌면 이렇게 동작합니다.
- 스토어 앱에서 가입 → 승인 없이 **5일 무료 체험 바로 시작** (웹 가입은 지금처럼 승인)
- 체험·구독이 끝난 사람도 앱에서 구독·구매 복원·후원·계정 삭제는 할 수 있음 (화면 아래 "구독하기" 줄)
- 구독 결제·갱신 → 명단의 등급(유료/상급)·만료일 자동 변경, 해지하면 만료일 뒤 무료로
- 후원 → 명단 Q열 "커피 응원" 잔 수 증가 → 앱 설정에 **☕ 커피 N잔 응원**
- 영구 회원·관리자는 구독이 필요 없고, **후원은 가능**
- 명단 R열 "스토어": 마지막 결제 상태 (예: `iOS 상급 갱신 ~2027-02-12`)
- 앱 안 잠금 안내에서 "관리자에게 문의" 대신 "설정 › 멤버십 · 후원에서 구독"
- 심사 계정: `REVIEW_EMAIL` 로 인증코드 요청 후 `REVIEW_CODE` 입력하면 로그인

---

## 5단계 – 심사 준비 (🤖 Claude 초안 · 🧑 확인)

☐ 개인정보처리방침·이용약관 (`legal/privacy.html`, `legal/terms.html` 초안 있음) → 노란 칸(운영자 정보·연락처·시행일) 채우고 웹에 올림
☐ 스크린샷: iPhone 6.9" (1320×2868) 3~10장, Android 폰 2~8장 → 🤖 Claude 가 실제 화면으로 만들어 드림
☐ 설명문(한국어·영어), 키워드, 지원 URL
☐ **애플 "앱 개인정보" (App Privacy)**: 수집함 – 이메일(앱 기능·계정), 구매 내역(앱 기능), 사용자 콘텐츠(AI 질문·음성, 앱 기능, 추적 없음) · 추적 안 함
☐ **구글 데이터 보안**: 위와 같은 내용, 전송 중 암호화 예, 삭제 요청 가능 예(앱 안 계정 삭제)
☐ 심사 메모(App Review Information)에 적을 것
  - 데모 계정: REVIEW_EMAIL / "인증코드 받기 → 코드 칸에 REVIEW_CODE 입력"
  - "구독·후원은 설정(오른쪽 위 ⚙) › 멤버십 · 후원 에 있습니다. 후원은 기능을 열지 않는 소모성 팁입니다."
  - "AI 질문은 Google Gemini 로 답을 만들며, 처음 쓸 때 데이터 전송 안내를 보여 줍니다."
☐ 연령 등급 설문, 수출 규정(암호화: 표준 HTTPS만 → 면제, Info.plist 에 이미 표시)

### 심사에서 자주 걸리는 점 (이미 반영한 것 ✅ / 남은 것 ☐)
- ✅ 앱 안에서 다른 결제 방법·계좌·"관리자에게 문의" 안내 없음
- ✅ 구매 복원 버튼, 구독 관리 버튼, 자동 갱신 안내, 약관·개인정보 링크
- ✅ 앱 안 계정 삭제
- ✅ Google 로그인 버튼은 앱에서 숨김 (Apple 로그인 의무 피함 · 앱 내장 화면에서 Google 로그인이 막힘) → 앱은 이메일 인증코드 로그인
- ✅ 승인 대기 없이 바로 사용 (심사관도 바로 써 볼 수 있음)
- ✅ 심사 계정은 잠기지 않음 (서버 v5.2+는 항상 영구, v5.1은 로그인할 때마다 5일 체험 새로 시작). 영구로 다뤄져도 앱은 심사 계정에만 구독 버튼을 그대로 보여 줘서 심사관이 결제를 눌러 볼 수 있음
- 참고: 5일 체험을 서버가 아니라 스토어의 "무료 체험(첫 구독 할인)"으로 바꾸는 방법도 있음 – 그러면 체험 뒤 자동 결제, 카드 등록 필요. 지금은 서버 체험 유지
- ✅ 화면이 꺼져도 오디오 계속 재생 (iOS 백그라운드 오디오 설정)
- ✅ AI 질문 첫 사용 때 "질문·음성이 Google Gemini 로 전송됩니다" 동의 창 (애플 5.1.2)
- ☐ 잠금화면·이어폰 버튼으로 재생 제어 (웹판의 Media Session 이 앱에서도 되는지 실기기 확인)
- ☐ "웹사이트를 감쌌을 뿐"(4.2) 지적 대비: 오프라인 저장·백그라운드 재생·따라 말하기 간격을 설명문과 심사 메모에 강조

---

## 6단계 – 빌드와 테스트 (🤖 Claude)

| 무엇 | 어디서 | 상태 |
|---|---|---|
| Android 디버그 APK (결제 키 없이 화면 확인용) | 이 클라우드 환경 | ✅ 만들어 봄 |
| Android 출시용 AAB (서명 키 필요) | 이 클라우드 환경 | 계정 생기면 – 서명 키는 본인이 보관 |
| iOS 빌드 → TestFlight | Mac 이 없으므로 **GitHub Actions(macOS)** 또는 Codemagic | 애플 계정 생기면 – App Store Connect API 키 필요 |

앱 다시 만들기 (app/ 폴더):
```
npm ci
npm run android:debug          # www 만들기 + 동기화 + APK
npx cap sync ios               # iOS 프로젝트 갱신 (Mac/클라우드 빌드에서 열기)
```
웹판이 바뀌면 `npm run www` 가 최신 index.html 을 가져와 앱용으로 고칩니다. 고칠 곳의 기준 문장이 바뀌어 멈추면 `scripts/build-www.mjs` 의 PATCHES 를 맞춥니다.

---

## 순서 요약 (대략적인 기간)
1. 오늘: 애플·구글 개발자 계정 신청, RevenueCat 가입, 문의·심사용 메일 만들기
2. 계정 승인 뒤(1~3일): 유료 앱 계약·은행·세금 → 앱·상품 등록 → RevenueCat 연결
3. Claude: 키 넣은 빌드 → Android 내부 테스트 · iOS TestFlight 로 실제 결제(샌드박스) 시험
4. 서버에 Store.gs 반영
5. Android: 비공개 테스트 12명·14일(개인 계정) → 프로덕션 신청 / iOS: 심사 제출(보통 1~3일)
6. 출시 당일: PRE_LAUNCH 비우기 · 영구 테스터 정리 (7단계)

---

## 7단계 – 정식 출시 당일 (🧑 직접 · ⚠️ 빼먹지 말 것)
Claude 는 출시 절차를 안내할 때 이 두 가지를 먼저 짚어 드립니다.

- [ ] **정식 출시 날 Code.gs 의 `PRE_LAUNCH` 를 `''` 로 바꿉니다.**
  - 지금 값: `'(앱 출시 전까지 무료 배포/테스트 예정)'` (앱 안에서는 이미 안 보이고, 웹판 잠금 문구에만 나옴)
  - 바꾼 뒤 배포 → 배포 관리 → ✏ → 새 버전 → 배포. 그래야 웹판 잠금 문구에서도 이 줄이 빠집니다.
  - 배포가 끝나면 체험이 끝난 계정으로 열어 이 줄이 보이지 않는지 확인합니다.
- [ ] **테스트 기간에 `영구` 로 등록한 테스터를 그대로 둘지, 유료로 바꿀지 정합니다** (명단 K열 등급).
