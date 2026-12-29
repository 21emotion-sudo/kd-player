# 애플 서명 (맥 · 아이폰) — 초안

2026-12-30 · **아직 아무 열쇠도 만들지 않았습니다.** 아래는 유료 멤버십이 확인되고, 나눠 줄 날이 정해지고, 오너가 승인한 뒤에 합니다. 열쇠와 비밀번호의 값은 대화창, 저장소, 실행 기록, 화면 사진 어디에도 남기지 않습니다.

## 확인한 것

| 물음 | 답 | 근거 |
|---|---|---|
| 맥을 스토어 밖에서 나눠 줄 때의 인증서 | Developer ID Application. **계정 주인(Account Holder)만** 만들 수 있음. 다섯 개까지 | [1][2] |
| 공증에 API 키를 쓸 수 있나 | 됨. **팀 키**로 함. 애플 문서는 개인 키로는 공증을 못 한다고 하고, 도구 설명서는 된다고 해 서로 다름 | [3][4] |
| 아이폰 앱을 올리는 데 필요한 가장 작은 권한 | Developer | [5] |
| 공증에 필요한 가장 작은 권한 | **문서에 없음.** Developer 로 만들어 보고, 안 되면 그때 올림 | – |
| API 키의 범위 | 팀 키는 권한과 상관없이 **모든 앱**에 닿음. 파일(.p8)은 **한 번만** 받을 수 있음 | [4] |
| 인증서가 새면 | 취소(revoke)하면 그 인증서로 서명한 앱을 새로 깔 수 없게 됨 | [6] |
| 인증서의 기간 | 읽은 문서에 없음. 만든 뒤 화면에 나오는 날짜를 적어 둠. 끝나도 이미 깔린 앱은 켜지지만 새 판은 새 인증서로 서명해야 함 | [6] |
| 비밀 칸(environment)의 승인 단추 | 무료 · Pro · Team 요금제에서는 **공개 저장소에서만** 됨. 비공개로 바꾸기 전에 다시 정해야 함 | [7] |

## 필요한 것 세 묶음

**지금 필요한 것은 유료 멤버십 확인 하나뿐입니다.** 나머지는 모두 나눠 줄 날이 정해지고 오너가 승인한 뒤입니다.

### 함께 쓰는 것
| 무엇 | 언제 | 누가 · 어디에 |
|---|---|---|
| 유료 멤버십 확인 | **지금** | 오너가 화면으로 확인 |
| App Store Connect API 키 | 나중 | 오너가 만들어 GitHub 비밀 칸에 |

API 키는 하나를 함께 쓸 수도 있지만 **둘(`malnmal-ios`, `malnmal-mac`)로 나누기를 권합니다.** 하나를 취소해도 다른 쪽 일이 멈추지 않습니다. 팀 키는 어차피 모든 앱에 닿으므로 [4], 나눈다고 범위가 줄지는 않습니다. 권한은 App Manager 까지 필요 없어 보입니다. 올리기는 Developer 로 되고 [5], 공증은 문서에 없어 Developer 로 먼저 해 봅니다.

### 아이폰용 (`ios-release` 칸 · 앱 작업 대화방이 맡음)
| 무엇 | 언제 | 누가 · 어디에 |
|---|---|---|
| Apple Distribution 인증서 | 나중 | 오너가 만들어 GitHub 비밀 칸에 |
| 프로비저닝 프로필 | 나중 | 아래 참고 |
| 푸시 알림 키 | 나중 | 오너가 Firebase 에 직접 |
| 앱 내 구입 키 | 나중 | 오너가 RevenueCat 에 직접 |
| GoogleService-Info.plist | 나중 | 비밀 칸에 두고 빌드 때만 넣었다가 지움 |

프로필을 API 키로 자동 관리하면 손이 덜 가지만, 그 키에 인증서와 프로필을 다루는 더 큰 권한이 필요할 수 있습니다. 어떤 권한이면 되는지는 읽은 문서에 없었습니다. **키의 권한을 작게 두려면 프로필을 오너가 화면에서 한 번 만들어 넣는 쪽**이 낫습니다.

### 맥용 (`mac-release` 칸 · 데스크탑 대화방이 맡음)
| 비밀 이름 | 무엇 | 언제 |
|---|---|---|
| `CSC_LINK` · `CSC_KEY_PASSWORD` | Developer ID Application 인증서 묶음과 비밀번호 | 나중 |
| `APPLE_API_KEY_P8` · `APPLE_API_KEY_ID` · `APPLE_API_ISSUER` | 공증에 쓰는 API 키 | 나중 |

이름은 electron-builder 26.18.0 의 코드가 읽는 것입니다. `APPLE_API_KEY` 만은 값이 아니라 파일 위치를 받으므로, 실행 때 `APPLE_API_KEY_P8` 을 임시 파일로 풀고 끝나면 지웁니다.

### 두 칸의 잠금
- 오너가 [Approve] 를 눌러야 실행 · 정해진 브랜치만 · `workflow_dispatch` 로만 · `contents: read` · 외부 액션은 커밋 번호로 고정. 시험용 `desktop-mac.yml` 에는 비밀 값을 넣지 않습니다.
- 서명한 앱 파일은 공개 저장소의 실행 결과(artifact)로 두지 않습니다. 아이폰은 곧바로 App Store Connect 로 올리고, 맥은 둘 곳을 나눠 주기 전에 정합니다.

## 맥이 없는 문제
애플의 안내는 맥의 '키체인 접근'으로 인증서 신청 파일(CSR)을 만들라고 합니다 [8]. 오너께 맥이 없다면, 같은 일을 하는 **작은 도구 파일**을 데스크탑 대화방이 만들어 드립니다. 오너의 PC 안에서만 움직이고 인터넷에는 아무것도 보내지 않습니다. 아직 만들지 않았고, 만들면 시험용 인증서로 먼저 확인합니다.

---

# 오너께 드릴 안내 · 맥용 (초안)

> 약 30분. **PC에서 혼자 계실 때** 하세요. 나오는 값과 파일은 대화창에 올리지 마시고, 사진도 찍지 마세요.

### 1. 신청 파일 만들기
1. 보내 드린 **[말앤말 서명 도구]** 파일을 엽니다.
2. 비밀번호를 정해 두 번 적습니다. 다른 곳에서 쓰지 않는 긴 것으로 하고, 쓰시는 비밀번호 보관함에 적어 두세요.
3. **[신청 파일 만들기]** 를 누르면 파일 두 개가 저장됩니다. `신청.csr` 은 애플에 올릴 것, `열쇠` 파일은 **아무에게도 주지 않을 것**입니다.

### 2. 애플에서 인증서 받기 (계정 주인으로 로그인)
1. https://developer.apple.com/account → **Certificates, Identifiers & Profiles** → **Certificates** → **[+]**
2. **Software** 에서 **Developer ID Application** 을 고르고 **[Continue]**. 비슷한 이름의 *Developer ID Installer* 가 아닙니다.
3. `신청.csr` 을 올리고 **[Continue]** → **[Download]**
4. 서명 도구에서 받은 파일(.cer)과 `열쇠` 파일을 고르고 **[묶음 만들기]** 를 누릅니다. 긴 글자가 나오면 창을 그대로 둡니다.

### 3. 애플 API 키 만들기
1. https://appstoreconnect.apple.com → **사용자 및 액세스(Users and Access)** → **통합(Integrations)** → 왼쪽 **App Store Connect API**
2. 처음이면 **[Request Access]** 를 누르고 약관에 동의합니다.
3. **팀 키(Team Keys)** 에서 **[+]** → 이름 `malnmal-mac`, 권한 **Developer** → **[Generate]**
4. 키 파일(.p8)을 받습니다. **한 번만** 받을 수 있습니다. 이 화면의 **Issuer ID** 와 **Key ID** 는 다음 순서에서 씁니다.

### 4. GitHub 비밀 칸에 넣기
1. 저장소 → **Settings** → **Environments** → **mac-release** (칸은 관리 대화방이 순서를 따로 안내)
2. **[Add environment secret]** 을 다섯 번 눌러 넣습니다.

| 이름 (Name) | 값 (Value) |
|---|---|
| `CSC_LINK` | 서명 도구의 긴 글자 |
| `CSC_KEY_PASSWORD` | 1번에서 정한 비밀번호 |
| `APPLE_API_KEY_P8` | .p8 파일을 메모장으로 열어 전체 복사 |
| `APPLE_API_KEY_ID` | Key ID |
| `APPLE_API_ISSUER` | Issuer ID |

아이폰용 안내는 앱 작업 대화방이 이어서 적습니다. 1번의 도구와 3번의 순서는 같고, 2번에서 고르는 이름이 **Apple Distribution**, 3번의 키 이름이 `malnmal-ios` 입니다.

### 5. 뒷정리
1. `열쇠` 파일과 .p8 파일은 USB 하나에 옮겨 두고, PC의 내려받기 폴더와 휴지통에서 지웁니다.
2. "다 넣었어"라고만 알려 주세요. 값은 저도 볼 필요가 없습니다.

**잘못해서 값이 밖에 보였다면** 바로 말씀해 주세요. API 키는 App Store Connect 에서 취소하고 새로 만들면 됩니다. 인증서 취소는 이미 나눠 준 앱에 영향이 있으니, 누르시기 전에 먼저 상의해 주세요.

---

[1] https://developer.apple.com/help/account/certificates/create-developer-id-certificates/
[2] https://developer.apple.com/support/developer-id/
[3] https://developer.apple.com/documentation/technotes/tn3147-migrating-to-the-latest-notarization-tool · 도구 설명서 https://keith.github.io/xcode-man-pages/notarytool.1.html
[4] https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api
[5] https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds
[6] https://developer.apple.com/support/certificates/
[7] https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
[8] https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request
