package com.airportdiaries.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 1.0.19 '음성 통화 중' 알림의 [끊기]: 웹에 'hang' → 2초 안에 웹이 끊지 않으면 앱이 뒷정리 (CallPlugin.hang) */
public class CallHang extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) { CallPlugin.hang(c.getApplicationContext()); }
}
