package com.airportdiaries.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 벨 알림의 '닫기': 벨만 멈춤 (거는 쪽에는 45초 뒤 '응답 없음'으로 끝남) – 1.0.12 */
public class RingOff extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) { RingService.cancel(c); }
}
