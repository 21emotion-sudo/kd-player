package com.airportdiaries.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 벨 알림의 '닫기': 벨을 멈추고 받기 화면 [거절] 과 같이 서버에 거절을 알림 (rej 주소가 있을 때) – 1.0.12 */
public class RingOff extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) { RingService.quietUntil = System.currentTimeMillis() + 12000;   /* 1.0.19 45초 → 12초 */ RingService.cancel(c); final PendingResult pr = goAsync(); IncomingActivity.rejPost(c, i.getStringExtra("id"), pr::finish); }
}
