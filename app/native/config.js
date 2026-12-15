// 스토어 앱 설정 – 계정을 만든 뒤 여기만 채우면 됩니다 (STORE_GUIDE.md 3단계).
export const STORE = {
  // RevenueCat → Project settings → API keys → "Public app-specific API key" (앱에 넣어도 되는 공개 키)
  rcKeyIOS: 'appl_REPLACE_ME',
  rcKeyAndroid: 'goog_REPLACE_ME',

  // 스토어에 등록할 상품 ID (App Store Connect · Play Console 에서 똑같이 만듦)
  // per: 'month' | 'year' (결제 화면의 월간/연간 선택). 연간 구독은 오너 결정 2026-12-15 (기본 연 99,000 / 상급 연 139,000)
  // 연간에만 붙는 혜택(맞춤 다이어리 요청 등)은 미결정 – 정해지면 desc 에 넣음
  subs: [
    { id: 'ad_basic_monthly', plan: 'paid', per: 'month', name: '기본 구독', fallback: '월 9,900원',
      desc: '다이어리 전체 · 단어장 전체 · AI 질문·회화 하루 20번' },
    { id: 'ad_adv_monthly', plan: 'adv', per: 'month', name: '상급 구독', fallback: '월 13,900원',
      desc: '기본 구독 전부 + 상급(같은 이야기, 높은 수준 영어) 전체 · AI 하루 30번' },
    { id: 'ad_basic_yearly', plan: 'paid', per: 'year', name: '기본 구독 (연간)', fallback: '연 99,000원', save: '2달 무료 효과',
      desc: '다이어리 전체 · 단어장 전체 · AI 질문·회화 하루 20번' },
    { id: 'ad_adv_yearly', plan: 'adv', per: 'year', name: '상급 구독 (연간)', fallback: '연 139,000원', save: '2달 무료 효과',
      desc: '기본 구독 전부 + 상급(같은 이야기, 높은 수준 영어) 전체 · AI 하루 30번' },
    // 맞춤형 연간 (오너 결정 2026-12-15: 내 시리즈 주 5회·그림 5장, 등급 중급/상급/최상급 선택 – 연 349,000 오너 확정, 처음 안 299,000에서 최상급 원가 반영). '내 시리즈' 기능이 나오기 전까지 hidden: 결제 화면에 안 보임
    // (이미 가진 사람에게만 '이용 중'으로 보임). 혜택 문구(내 시리즈 횟수)는 기능이 나오면 desc 에 넣음
    { id: 'ad_custom_yearly', plan: 'adv', per: 'year', hidden: true, name: '맞춤형 (연간)', fallback: '연 349,000원',
      desc: '상급 구독 전부' },
  ],
  tips: [
    { id: 'ad_tip_coffee', cups: 1, name: '☕ 커피 한 잔', fallback: '3,300원' },
    { id: 'ad_tip_cake', cups: 2, name: '🍰 커피와 케이크', fallback: '5,500원' },
    { id: 'ad_tip_big', cups: 3, name: '🎁 크게 응원', fallback: '11,000원' },
  ],

  // 스토어 등록 정보에도 같은 주소를 넣어야 함 (애플 3.1.2: 앱 안 + 스토어 설명 양쪽)
  termsUrl: 'https://21emotion-sudo.github.io/kd-player/legal/terms.html',
  privacyUrl: 'https://21emotion-sudo.github.io/kd-player/legal/privacy.html',
};
