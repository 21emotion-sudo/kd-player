# 안드로이드 앱 부탁: 나쁜 와이파이 → LTE 옮기기 (MnmCall.cell)

전화 모듈 0.8.41 부터 씁니다(0.8.42 에서 고침). 앱에 `cell` 이 없으면 전화 모듈은 아무것도 하지 않습니다(지금과 같음).

## 전화 모듈이 하는 일
- 통화 중 2초마다 받는 소리를 잽니다.
- 아래 가운데 하나가 3번(6초) 잇달아 생기면 `MnmCall.cell({ on: true })` 를 부릅니다.
  - 받는 소리가 15% 넘게 빠지거나 왕복이 0.8초를 넘고, **상대가 받은 내 소리도 나쁠 때**(remote-inbound-rtp 빠짐 15% 이상 또는 왕복 0.8초 이상). 상대 쪽만 나쁜 망이면 부르지 않습니다.
  - 소리 묶음이 하나도 안 올 때. 어느 쪽 탓인지 모르므로, 앱이 내 와이파이가 멀쩡하면 `wifiok` 로 답해 주세요.
- 망이 바뀐 직후(online · connection change)와 LTE 로 옮긴 직후 8초는 재지 않습니다.
- 한 통화에 한 번 묻고, 답이 `wifiok` · `nocell` 이면 1분 뒤 한 번 더 물을 수 있습니다(모두 두 번까지).
- 답이 `{ ok: true }` 이면 '와이파이가 약해요 / LTE로 옮겨 볼게요'를 6초 보이고, 서버 연결을 다시 확인한 뒤 새 길로 다시 잇습니다(ICE 다시 시작).
- 통화가 끝나면 `MnmCall.cell({ on: false })` 를 부릅니다. on 이 ok 였을 때만 부릅니다.
- 5초 안에 답이 없거나 오류이면 그만두고 `cell({ on: false })` 를 한 번 부릅니다. 앱이 늦게 묶었을 수 있기 때문입니다. **on 이 아직 진행 중일 때 off 가 와도** 부탁을 거두고 묶지 않게 해 주세요.
- 아이폰 앱에서는 부르지 않습니다.

## 앱이 할 일 (제안)
`cell({ on: true })`
1. 지금 기본 망이 와이파이가 아니면 `{ ok: false, why: 'notwifi' }`.
1-1. 와이파이가 멀쩡하면(VALIDATED 이고 신호 세기가 보통 이상) `{ ok: false, why: 'wifiok' }`. 상대 쪽 망 탓일 수 있어 옮기지 않습니다.
2. `ConnectivityManager.requestNetwork` 로 TRANSPORT_CELLULAR + NET_CAPABILITY_INTERNET 망을 부탁합니다. 권한 CHANGE_NETWORK_STATE 가 필요합니다.
3. 4초 안에 `onAvailable` 이 오면 `bindProcessToNetwork(그 망)` 로 앱의 새 연결이 LTE 로 나가게 하고 `{ ok: true }`.
   - 오지 않거나 `onUnavailable` 이면 부탁을 거두고 `{ ok: false, why: 'nocell' }`. 데이터 꺼짐 · 유심 없음 · 비행기 모드가 여기 해당합니다.
4. 통화 중에 LTE 망을 잃으면(`onLost`) 묶은 것을 풀어(`bindProcessToNetwork(null)`) 와이파이로 돌아가게 합니다. 전화 모듈은 망이 바뀐 것(online / connection change)을 보고 스스로 다시 잇습니다.

`cell({ on: false })`
- `bindProcessToNetwork(null)` 과 `unregisterNetworkCallback` 을 부르고 `{ ok: true }`. 여러 번 불려도 탈이 없어야 합니다.
- 통화 서비스가 끝날 때(end, 앱 종료)에도 같은 정리를 해 주세요. 그래야 LTE 에 묶인 채 남지 않습니다.

## 실기기에서 확인할 것
- 묶은 뒤 웹뷰의 WebRTC 가 새 길을 LTE 로 만드는지 확인합니다. 통화 기록 tl 에 cell 뒤 again 이 찍히고, 연결 뒤 바깥 주소가 통신사 것이어야 합니다.
- 전화 신호용 서버 연결(웹소켓)도 다시 붙어 LTE 로 가는지 확인합니다.
- 통화가 끝난 뒤 앱의 다른 인터넷이 다시 와이파이로 가는지 확인합니다.
- 데이터 사용: 1:1 음성은 1분에 대략 0.2~0.5MB 입니다.
