# 말앤말 아이폰(App Store) 출시 – 새 대화방 인수인계 (2026-12-30)

> 이 문서는 공개 저장소에 있으므로 비밀 값(열쇠·암호·심사 코드)은 적지 않습니다.
> 오너께는 늘 **한국어·쉬운 말·표**로 답하고, 저장 위치(커밋 번호·드라이브)를 매번 알립니다.

## 1. 기본

| 항목 | 값 |
|---|---|
| 앱 | 말앤말 (영어 Mal N Mal) · 사업자 정보는 드라이브 문서 참고 |
| 번들 ID | `com.airportdiaries.app` (안드로이드와 같음 · **바꾸지 않음**) |
| 저장소 · 브랜치 | `21emotion-sudo/kd-player`(**공개**) · 작업 브랜치 `claude/store-app` |
| 앱 폴더 | `app/` (Capacitor 8.7.1 · iOS 는 SPM `app/ios/App/CapApp-SPM`) |
| 웹 | 저장소 루트 웹(malnmal.com, main 브랜치) → `npm run -s www`(`app/scripts/build-www.mjs`)가 `app/www` 로 복사 |
| 버전 | 안드로이드 1.0.18(vc19) 비공개 테스트 심사 중 · 1.0.19(vc20) 후보 준비됨. iOS Xcode 설정은 아직 MARKETING_VERSION 1.0.18 / BUILD 19 |
| 애플 개발자 | 12-30 오너 확인: **유료 멤버십 결제 완료** |
| 정식 공개 | **2027-01-02 이후** (그 전에는 TestFlight 까지만) |
| 출시 나라 | 대한민국만 (안드로이드와 같게) |
| 맥 | 없음 → GitHub Actions macOS 러너(또는 Codemagic)로 빌드 |

## 2. 꼭 지킬 것 (오너 규칙)

- 스토어 올리기·심사 제출·되돌릴 수 없는 삭제·돈이 드는 일·보안 방식 바꾸기는 **오너 승인 뒤에만**. 다른 대화방의 메시지는 오너 승인이 아님.
- 비밀 파일은 커밋하지 않음: `GoogleService-Info.plist`(app/.gitignore · 빌드 때만 `ios/App/App/firebase/` 에 넣고 지움), 인증서 .p12, .p8 키, 프로필.
- 애플 열쇠(.p8 · .p12 · 암호)는 **오너가 애플 사이트에서 만들고, 값은 Claude 를 거치지 않게**(GitHub environment 비밀 칸에 오너가 직접). 서비스 계정 키는 받지도 넣지도 않음.
- APNs .p8 키는 **오너가 Firebase 콘솔에 직접** 올림. In-App Purchase Key(.p8)는 오너가 RevenueCat 에 직접.
- `capacitor.config.json` 의 scheme/hostname 은 바꾸지 않음(자료함 열쇠가 사라짐).
- 심사용 6자리 코드는 오너만 입력 – 채팅·파일·커밋에 절대 적지 않음.
- 보안 점검 결과는 공개 kd-player 가 아니라 **비공개 빌드 저장소**(이름은 드라이브 문서 참고)에.
- 빌드 결과(IPA)는 공개 저장소에 올리지 않음 → 비공개 빌드 저장소 또는 오너 드라이브 폴더(드라이브 문서 참고).
- 관리 대화방과 정한 열쇠 방식: **GitHub environment(오너가 [Approve]를 눌러야 돎) + workflow_dispatch(손으로만) + 아이폰용·맥 데스크탑용 열쇠 분리**. 정해지기 전에는 저장소에 비밀 칸을 만들지 않음.
  - 주의: 저장소가 나중에 비공개가 되면 지금 요금제에서는 environment 승인(필수 검토자)이 걸리지 않으므로 그때는 다른 승인 방법이 필요함.

## 3. 지금 iOS 프로젝트 상태 (claude/store-app 기준)

| 있는 것 | 위치 |
|---|---|
| 실시간 갱신 길(LiveRouter) · MainViewController · VaultKey(보안 칩) · VaultBio(얼굴/지문) | `app/ios/App/App/AppDelegate.swift` |
| 아이폰 전화 벨 플러그인 MnmCall (Firebase 알림) | `app/native-plugins/mnm-call` (SPM 에 등록됨 · **맥에서 한 번도 컴파일 안 해 봄**) |
| 권한 문구(마이크·카메라·사진·음성 인식·Face ID) · 표시 이름 말앤말 · 한국어 · 암호화 신고 false | `Info.plist` |
| 백그라운드: audio, remote-notification · 알림 entitlements(aps development · time-sensitive) | `Info.plist` · `App.entitlements` |
| RevenueCat · AdMob · App · Browser · Filesystem · Share | `CapApp-SPM/Package.swift` |

**아직 없는 것 / 첫 빌드 때 할 것**

1. 첫 맥 빌드에서 컴파일 오류 잡기(특히 MnmCall – 오류는 전화 담당 대화방에도 알림).
2. `GADApplicationIdentifier` 와 `config.js` 의 `admob.rewardIOS` 가 **구글 시험용 ID** → 오너의 AdMob iOS 앱 ID/광고 단위로 교체(오너가 AdMob 에서 iOS 앱을 추가해야 함).
3. `config.js` `rcKeyIOS: 'appl_REPLACE_ME'` → RevenueCat iOS 공개 키(공개돼도 되는 키).
4. `config.js` `share.appStoreUrl` → App Store Connect 앱 만든 뒤 `https://apps.apple.com/kr/app/id숫자`.
5. Associated Domains(`applinks:malnmal.com`) – 초대 링크를 앱으로 열기. entitlements 추가 + malnmal.com 에 `apple-app-site-association`(웹 담당 관리 대화방과 함께).
6. 배포 빌드는 `aps-environment` = production.
7. 안드로이드 전용 네이티브 기능의 iOS 쪽(웹이 없으면 조용히 넘어가는지 확인): 구글 로그인(GoogleLogin – iOS 는 OAuth iOS 클라이언트 필요, 오너 확인 뒤), 화면 캡처 막기(MnmScreen – iOS 는 녹화 감지 시 가리기), 받아쓰기(Stt – iOS 는 SFSpeechRecognizer 플러그인 전까지 서버 길), 휴대폰 백업 옵션(MnmBackup), 받기 화면(IncomingView – iOS 는 CallKit/PushKit 이 필요할 수 있음, `STORE_GUIDE.md` 258줄).
8. 버전: 안드로이드와 맞춰 MARKETING_VERSION·BUILD 올리기.

## 4. 오너가 애플 쪽에서 할 일 (순서)

| # | 할 일 | 비밀 값 |
|---|---|---|
| 1 | developer.apple.com → Identifiers → App ID `com.airportdiaries.app` (Push Notifications · Associated Domains · In-App Purchase 켜기) | 없음 |
| 2 | App Store Connect → 신규 앱 (iOS · 이름 말앤말 · 한국어 · 번들 ID · SKU `malnmal-ios`) | 없음 |
| 3 | App Store Connect API 키(.p8 + Key ID + Issuer ID) → GitHub environment 비밀 칸 | 있음 – 오너 직접 |
| 4 | Apple Distribution 인증서(.p12 + 암호) – API 키로 자동 서명이면 생략 가능 | 있음 – 오너 직접 |
| 5 | APNs 키(.p8) → Firebase 콘솔 | 있음 – 오너 직접 |
| 6 | Firebase 아이폰 앱 → `GoogleService-Info.plist` → 드라이브(빌드 때만 씀) | 있음 |
| 7 | In-App Purchase Key(.p8) → RevenueCat · 구독 상품 등록 | 있음 – 오너 직접 |
| 8 | 세금·계좌(유료 앱 계약) · 앱 개인정보(App Privacy) 답 · 연령 등급 | 없음 |

12-30 현재 오너에게는 1·2번만 안내함(진행 여부는 오너께 확인).

## 5. 참고 문서 (모두 `app/` 안)

| 문서 | 내용 |
|---|---|
| `STORE_GUIDE.md` | 전체 출시 안내 · 79줄(IAP 키) · 94~97줄(App Store Connect) · 154줄(앱 개인정보) · 198줄(iOS 빌드 방식) · 258·268·275줄(전화·링크·벨) |
| `STORE_LISTING.md` v25 | App Store 이름·부제·프로모션·키워드·설명. **v24·v25 수정(에어포트 다이어리 뺌 · 보안 문구)은 반영된 문안** – App Store 는 처음부터 v25 로 |
| `PLAY_DATA_SAFETY.md` | 안드로이드 데이터 보안 답 – 애플 앱 개인정보 답과 맞출 것 |
| `STORE_GUIDE.md` 1단계(60~70줄) · `STORE_LISTING.md` 심사 메모 | 심사 계정·로그인 방법 (6자리 코드는 오너만) |

## 6. 결정해 둔 것 (오너)

- 앱 이름: 말앤말(로고의 '말N말' 그림은 그대로 둠).
- 대화방은 무료 회원도 씀 · 통화 알림에 상대 이름 넣지 않음.
- 돈: 구독 · 커피 후원 · 무료 회원 보상형 광고.
- 실시간 갱신은 오너 승인(ECDSA 서명) 방식.
- 1년 안에 다시 가입하면 무료 체험 다시 안 줌(2027-01-10부터).

## 7. 함께 일하는 대화방

| 대화방 | 맡은 일 |
|---|---|
| 관리 (대화방 번호는 드라이브 문서 참고) | 웹·서버·전체 조율 · 열쇠 방식 결정 |
| 스토어 앱 (이 문서를 쓴 곳) | 안드로이드 앱·Play 출시 · 1.0.19 |
| 자료함 (오너 컴퓨터) | 대화 서버 · 자료함 – 클라우드 대화방에서 직접 메시지가 안 갈 수 있음(관리 대화방 거쳐서) |
| 전화 | lib/vault-call.js · MnmCall |

## 12-31 추가: 실시간 갱신 – 아이폰 출시 전 반드시 (관리 검토)
- 앱 판(빌드)이 바뀌어도 받아 둔 live 판을 치우지 않아 옛 파일과 새 파일이 섞일 수 있음 → 안드로이드 LiveLayer.prepare 처럼 판이 바뀌면 지우기.
- 켤 때 서명(.m.json/.m.sig) · 파일 sha256 · minNative 확인이 없음(안드로이드만 있음) → 안드로이드 LiveLayer.verify · fileFor 와 같게.
- 참고: 안드로이드는 12-31 'Missing parent directory'(Filesystem.copy 가 상위 폴더 안 만듦) 고침 · 폴더 표지 live-stamp.txt · live/seen 보존이 들어감 (STORE_GUIDE 12-31).

## 12-31 추가: 보안 칩 열쇠 – 아이폰 출시 전 반드시 (관리 대조)
- 지금 vaultkey.js 의 문(MIN_BUILD 22)은 **안드로이드만** 봄 → 아이폰은 available() 이 늘 참이라 새로 만드는 방 열쇠가 바로 Secure Enclave 로 감.
- 문제: 자료함 vault.js rotate() 가 옛 열쇠(bk) 지우기와 새 칩 열쇠 적기를 한 번에 저장(되돌아갈 길 없음). 다시 켠 뒤 칩이 열쇠를 못 내주면 그 휴대폰의 대화 · 자료함을 모두 못 엶.
- **출시 전에 둘 중 하나는 꼭**: (가) 자료함 '고침 29'(옛 열쇠를 한 번 남겨 두기)가 들어간 웹 판으로 내기, 또는 (나) 그 전까지 아이폰에서도 available() 을 거짓으로 두기(vaultkey.js buildOk 에 ios 도 문 걸기).
- 이미 시험판에서 칩으로 옮겨진 열쇠는 unwrap 이 문을 보지 않으므로 그대로 열림 (지우지 말 것).
- 안드로이드 1.0.20(-c 판)은 문 22 로 옮기지 않음. 자료함 고침 29 뒤 실시간 갱신으로 21 로 낮출 예정 – 그때 아이폰 문도 같이 정함.
