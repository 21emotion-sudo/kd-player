package com.airportdiaries.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** '통화 중' 알림을 띄워 두는 앞쪽 서비스 (마이크 종류) – 통화가 끝나면 CallPlugin.end 가 멈춤 – 1.0.12 */
public class CallService extends Service {
    private static final String CH = "call";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String name = intent != null ? intent.getStringExtra("name") : "";
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "통화", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("통화 중임을 알려요");
            nm.createNotificationChannel(ch);
        }
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = open == null ? null : PendingIntent.getActivity(this, 0, open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        // 12-27 보안 점검: 상대 이름은 알림에 넣지 않음 (잠금 화면·안드로이드 알림 기록에 남지 않게)
        b.setColor(0xFF2F5B93).setSmallIcon(android.R.drawable.sym_action_call).setContentTitle("음성 통화 중").setContentText("눌러서 통화 화면으로").setOngoing(true).setCategory(Notification.CATEGORY_CALL);
        if (pi != null) b.setContentIntent(pi);
        /* 1.0.19 [끊기]: 잠금 화면에서도 보이고 눌리게 (알림에 이름이 없으니 공개해도 됨) · 웹이 멈췄을 때도 통화를 끝낼 수 있게 */
        PendingIntent ph = PendingIntent.getBroadcast(this, 7103, new Intent(this, CallHang.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        b.setVisibility(Notification.VISIBILITY_PUBLIC).addAction(new Notification.Action.Builder(null, "끊기", ph).build());
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(7101, b.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            else startForeground(7101, b.build());
        } catch (Exception e) { stopSelf(); }
        return START_NOT_STICKY;
    }

    /* 1.0.19 최근 앱에서 밀어 닫음 → 통화 화면이 없어졌으니 통화 모드·소리 차례·통화 기기를 돌려주고 알림도 내림 (휴대폰 전화 소리가 안 들리던 것 대비) */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        try { CallPlugin.endAny(getApplicationContext()); } catch (Exception e) { }
        stopSelf();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
