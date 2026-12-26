package com.airportdiaries.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * 앱이 꺼져 있거나 뒤에 있을 때 걸려 온 전화 벨 (구글 알림 FCM 'data' 메시지 t=call) – 1.0.12
 * 서버가 보내는 것: t=call · id(통화 번호 32자) · at(건 시각 ms) · from(보낸 사람 표시 이름, 웹 알림과 같은 수준 · 없어도 됨)
 * 통화 내용·방 이름·열쇠는 오지 않음. 받기/알림을 누르면 앱이 열리고, 자료함이 잠긴 신호(off)를 받아 통화 화면을 띄움 (45초 안)
 */
public class RingService extends FirebaseMessagingService {
    static final String CH = "ring2";
    static final int ID = 7201;
    static volatile boolean front;   // 앱이 앞에 있으면 웹이 직접 울리므로 여기서는 안 울림 (MainActivity 가 바꿈)

    @Override
    public void onNewToken(String token) { getSharedPreferences("mnm_call", MODE_PRIVATE).edit().putString("fcm", token).apply(); }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        if (d == null) return;
        String t = d.get("t");
        if ("bye".equals(t)) { cancel(this); return; }
        if (!"call".equals(t) || front) return;
        long at = 0; try { at = Long.parseLong(d.get("at")); } catch (Exception e) { }
        long left = 45000 - (System.currentTimeMillis() - at);
        if (at > 0 && left < 3000) return;   // 이미 늦은 전화는 울리지 않음 (앱을 열면 '못 받은 음성 통화'로 남음)
        String from = d.get("from"); if (from != null && from.length() > 30) from = from.substring(0, 30);
        ring(this, from == null ? "" : from, at > 0 ? Math.min(left, 45000) : 45000);
    }

    static void ring(Context c, String from, long ms) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        Uri tone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CH) == null) {
            NotificationChannel ch = new NotificationChannel(CH, "걸려 온 전화", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("앱이 꺼져 있을 때 전화가 오면 벨을 울려요");
            ch.setSound(tone, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            ch.enableVibration(true); ch.setVibrationPattern(new long[]{ 0, 800, 600, 800, 600 });
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(c, MainActivity.class).putExtra("mnmCall", 1).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent no = new Intent(c, RingOff.class);
        PendingIntent px = PendingIntent.getBroadcast(c, 2, no, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle(from.isEmpty() ? "음성 통화가 왔어요" : from + "님의 음성 통화")
            .setContentText("눌러서 말앤말에서 받기")
            .setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true).setOngoing(true)
            .setContentIntent(pi).setFullScreenIntent(pi, true)
            .addAction(new Notification.Action.Builder(null, "받기", pi).build())
            .addAction(new Notification.Action.Builder(null, "닫기", px).build());
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(ms);
        else b.setSound(tone, AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setPriority(Notification.PRIORITY_MAX).setVibrate(new long[]{ 0, 800, 600, 800, 600 });
        Notification n = b.build(); n.flags |= Notification.FLAG_INSISTENT;   // 받거나 시간이 지날 때까지 벨을 계속
        try { nm.notify(ID, n); } catch (SecurityException e) { }
    }

    static void cancel(Context c) { NotificationManager nm = c.getSystemService(NotificationManager.class); if (nm != null) nm.cancel(ID); }

    static String token(Context c) { SharedPreferences sp = c.getSharedPreferences("mnm_call", MODE_PRIVATE); return sp.getString("fcm", ""); }
}
