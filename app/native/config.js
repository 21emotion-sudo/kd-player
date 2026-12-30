// 스토어 앱 설정 – 계정을 만든 뒤 여기만 채우면 됩니다 (STORE_GUIDE.md 3단계).
export const STORE = {
  // RevenueCat → Project settings → API keys → "Public app-specific API key" (앱에 넣어도 되는 공개 키)
  rcKeyIOS: 'appl_REPLACE_ME',
  rcKeyAndroid: 'goog_REPLACE_ME',

  // 스토어에 등록할 상품 ID (App Store Connect · Play Console 에서 똑같이 만듦)
  // AI 한도 표시 (플레이어 1.35.0 오너 결정): 횟수 대신 대화 시간 – 기본 20번 = 하루 대화 1번 약 5분, 상급 30번 = 1~2번 약 8분 (서버 한도 숫자는 그대로)
  // per: 'month' | 'year' (결제 화면의 월간/연간 선택). 연간 구독은 오너 결정 2026-12-15 (기본 연 99,000 / 상급 연 139,000)
  // 연간에만 붙는 혜택(맞춤 다이어리 요청 등)은 미결정 – 정해지면 desc 에 넣음
  // 2.5.0 영어 3단계 (서버 v5.14.0 부터): 기본 = 중급 B1(continuous)+B2(adv) 전체, 상급 = C1. 'A1' 이라는 말은 쓰지 않음
  subs: [
    { id: 'ad_basic_monthly', plan: 'paid', per: 'month', name: '기본 구독', fallback: '월 9,900원',
      desc: '중급(B1·B2) 다이어리 전체 · 단어장 전체 · AI와 대화 하루 1번 (약 5분)' },
    { id: 'ad_adv_monthly', plan: 'adv', per: 'month', name: '상급 구독', fallback: '월 13,900원',
      desc: '기본 구독 전부 + 상급(C1) 에피소드 전체 · AI와 대화 하루 1~2번 (약 8분)' },
    { id: 'ad_basic_yearly', plan: 'paid', per: 'year', name: '기본 구독 (연간)', fallback: '연 99,000원', save: '2달 무료 효과',
      desc: '중급(B1·B2) 다이어리 전체 · 단어장 전체 · AI와 대화 하루 1번 (약 5분)' },
    { id: 'ad_adv_yearly', plan: 'adv', per: 'year', name: '상급 구독 (연간)', fallback: '연 139,000원', save: '2달 무료 효과',
      desc: '기본 구독 전부 + 상급(C1) 에피소드 전체 · AI와 대화 하루 1~2번 (약 8분)' },
    // 맞춤형 연간 (오너 결정 2026-12-15: 내 시리즈 주 5회·그림 5장, 등급 중급/상급/최상급 선택 – 연 349,000 오너 확정, 처음 안 299,000에서 최상급 원가 반영). '내 시리즈' 기능이 나오기 전까지 hidden: 결제 화면에 안 보임
    // (이미 가진 사람에게만 '이용 중'으로 보임). 혜택 문구(내 시리즈 횟수)는 기능이 나오면 desc 에 넣음
    // 오너 결정 12-19: 나만의 드라마는 맞춤형·맘껏·관리자만 제한 없음 (영구 = 맛보기 3편, 기본·상급·체험 = 잠금). 수준 A1~C2 중 하나 필수.
    // 숨김 유지 – 서버 v5.14.1(맞춤 폴더·수준 저장)과 제작 시작(CUSTOM START) 뒤 관리 세션이 알려 주면 hidden 을 뺌
    { id: 'ad_custom_yearly', plan: 'adv', per: 'year', hidden: true, name: '맞춤형 구독 (연간)', fallback: '연 349,000원',
      desc: '상급 구독 전부 + 내 역할과 내 수준(A1~C2)으로 만드는 나만의 드라마 (한 시즌 20편, 들은 편보다 2편 앞서 준비)' },
  ],
  tips: [
    { id: 'ad_tip_coffee', cups: 1, name: '☕ 커피 한 잔', fallback: '3,300원' },
    { id: 'ad_tip_cake', cups: 2, name: '🍰 커피와 케이크', fallback: '5,500원' },
    { id: 'ad_tip_big', cups: 3, name: '🎁 크게 응원', fallback: '11,000원' },
  ],

  // 말앤말 공유하기 (플레이어 2.4.13 #u2Sh): 앱에서는 웹앱 주소·웹 가입 혜택 대신 스토어 주소를 보냄 (애플 3.1.1/3.1.3 – 앱 밖 결제·혜택으로 이끌지 않기)
  // App Store Connect 에 앱을 만든 뒤 appStoreUrl 에 https://apps.apple.com/kr/app/id숫자 를 넣음. 비어 있으면 아이폰은 개발자 사이트 주소를 보냄
  share: {
    playUrl: 'https://play.google.com/store/apps/details?id=com.airportdiaries.app',
    appStoreUrl: 'https://apps.apple.com/kr/app/id6854028393',
    siteUrl: 'https://malnmal.com/',
    text: '말앤말 – 내 일터가 무대인 영어·일본어 드라마를 매일 듣고 AI와 말해 봐요.',
  },

  // 보상형 광고 (오너 결정 2026-12-15): 무료 회원만, 원할 때만 (광고 보고 AI 1번 더 · 지난 Day 하나 24시간). 구독자·체험 중에는 광고 없음
  // AdMob 계정을 만든 뒤 '보상형' 광고 단위 ID 로 바꾸고 test 를 false 로 (STORE_GUIDE.md 3-4). 지금 값은 Google 공식 테스트 ID
  // 앱 ID(~ 들어간 것)는 android/app/src/main/res/values/strings.xml 의 admob_app_id 와 ios/App/App/Info.plist 의 GADApplicationIdentifier 에 넣음
  ads: {
    on: true,
    test: true,
    rewardIOS: 'ca-app-pub-3940256099942544/1712485313',
    rewardAndroid: 'ca-app-pub-3940256099942544/5224354917',
  },

  // 스토어 등록 정보에도 같은 주소를 넣어야 함 (애플 3.1.2: 앱 안 + 스토어 설명 양쪽)
  termsUrl: 'https://malnmal.com/legal/terms.html',
  ossUrl: 'https://malnmal.com/legal/oss.html',   // 12-25 오픈소스 라이선스 (웹 설정 맨 아래 줄은 앱에서 숨기므로 멤버십 칸에 따로 둠)
  privacyUrl: 'https://malnmal.com/legal/privacy.html',
};
