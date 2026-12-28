# Microsoft Store 에 내기

2026-12-28 오너 결정: 윈도우는 Microsoft Store 로 냅니다. 등록과 서명은 0원입니다 [1][2]. **공개는 2027-01-02 뒤, 오너가 [Publish now] 를 누를 때**입니다.

## 순서

| | 할 일 | 누가 |
|---|---|---|
| 1 | 회사 계정 등록과 서류 심사 | 오너 |
| 2 | 앱 이름 예약 ([New product] → [MSIX or PWA app]). 예약은 3개월 동안 유지 [3] | 오너 |
| 3 | [Product management] → [Product identity] 의 세 값을 `electron-builder.yml` 의 `appx` 에 넣고 묶음을 다시 만듦 | 데스크탑 작업 대화방 |
| 4 | 구글 로그인 · 전화 알림에 필요한 화면과 서버 ([WEB.md](WEB.md)) | 관리 · 자료함 작업 대화방 |
| 5 | 가정용 윈도우 10 · 11 에서 실제 계정으로 확인 | 오너 + 데스크탑 작업 대화방 |
| 6 | 소개 글, 사진, 심사용 시험 계정을 넣고 제출. 공개는 [Don't publish this submission until I select Publish now] [4] | 오너 |

- 계정 종류를 개인으로 만들면 회사로 바꿀 수 없습니다 [1].
- 한국 회사가 되는지, 사업자등록증을 그대로 받아 주는지는 공식 문서에서 확인하지 못했습니다. 문서에는 '정부가 발급한 사업자 등록' 서류를 받는다고만 되어 있습니다 [1].

## 심사에 적을 글 (Submission options)

**runFullTrust 를 쓰는 까닭** (반드시 적어야 함 [4])

> MalNMal is a desktop app built with Electron and packaged as MSIX. Electron apps are Win32 processes, so runFullTrust is required for the app to start. The app uses it only to show its own window, stay in the notification area so the user can receive new-message and voice-call notifications, open links in the default browser, and protect chat keys with Windows data protection (DPAPI). It does not install services or drivers, change system settings, or read files other than those the user selects.

**Notes for certification** (심사용 시험 계정이 꼭 필요함 [5])

메일 주소와 심사 코드는 **오너가 파트너 센터에 직접** 적습니다. 저장소와 대화창에는 적지 않습니다. 아래 글의 `[ ]` 두 곳만 채웁니다.

> The app needs an internet connection and a sign-in. Please use this review account. No access to an email inbox is needed.
>
> 1. Start the app. In the email box, type: [review email]
> 2. Click the button "코드 받기" (Get code).
> 3. In the 6-digit code box, type the fixed review code: [review code]. Do not wait for an email.
> 4. Click "확인" (OK). If a short introduction appears, click "건너뛰기" (Skip).
>
> Closing the window keeps the app in the notification area (next to the clock) so that it can notify the user of new messages and voice calls. To quit, right-click the icon there and choose "끝내기" (Quit).
>
> Nothing is sold inside the desktop app. Subscriptions are purchased only in the mobile app.

## 스토어 소개 글 (초안)

> 말앤말은 하루 한 편, 이어지는 이야기로 영어를 듣고 말하는 앱입니다. 다이어리를 듣고, 대본을 따라 말하고, AI와 이야기해 봅니다. 친구와는 잠긴 대화방에서 글을 나누고 전화할 수 있습니다.
>
> 창을 닫아도 시계 옆에 남아 새 글을 알려 드립니다. 무료 회원으로 바로 시작할 수 있습니다. 구독은 휴대폰 앱에서 합니다.

- 개인정보처리방침 주소: 지금 `legal/` 의 것 (반드시 필요 [5])
- 사진: png, 1366×768 이상, 1장 이상 (4장 권함) [6]. 실제 화면이 정해진 뒤 견본 자료로 찍음
- 앱 그림: 300×300 [6]

## 출처 (2026-12-28 확인)

1. https://learn.microsoft.com/en-us/windows/apps/publish/partner-center/open-a-developer-account
2. https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements
3. https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/reserve-your-apps-name
4. https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/manage-submission-options
5. https://learn.microsoft.com/en-us/windows/apps/publish/store-policies (10.3.1 · 10.5.1)
6. https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images
