// 스토어 앱 설정 – 계정을 만든 뒤 여기만 채우면 됩니다 (STORE_GUIDE.md 3단계).
export const STORE = {
  // RevenueCat → Project settings → API keys → "Public app-specific API key" (앱에 넣어도 되는 공개 키)
  rcKeyIOS: 'appl_REPLACE_ME',
  rcKeyAndroid: 'goog_REPLACE_ME',

  // 스토어에 등록할 상품 ID (App Store Connect · Play Console 에서 똑같이 만듦)
  subs: [
    { id: 'ad_basic_monthly', plan: 'paid', name: '기본 구독', fallback: '월 9,900원',
      desc: '다이어리 전체 · 단어장 전체 · 주인공 이름 · AI 질문 하루 30번' },
    { id: 'ad_adv_monthly', plan: 'adv', name: '상급 구독', fallback: '월 13,900원',
      desc: '기본 구독 전부 + 상급판(같은 이야기, 높은 수준 영어) 전체' },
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
