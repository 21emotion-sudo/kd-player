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
 * 서버가 보내는 것: t=call|bye · at(건 시각 ms) 뿐 (이름은 보내지 않음 · from 이 와도 쓰지 않음)
 * 통화 내용·방 이름·열쇠는 오지 않음. 받기/알림을 누르면 앱이 열리고, 자료함이 잠긴 신호(off)를 받아 통화 화면을 띄움 (45초 안)
 */
public class RingService extends FirebaseMessagingService {
    static final String CH = "ring2";
    static final int ID = 7201;
    static volatile boolean front;   // 앱이 앞에 있는지 (MainActivity 가 바꿈)
    static volatile boolean web;     // 웹(자료함)이 통화를 받을 수 있는지 (MnmCall.web) · 둘 다 참일 때만 웹이 직접 울리므로 여기서는 안 울림

    @Override
    public void onNewToken(String token) { getSharedPreferences("mnm_call", MODE_PRIVATE).edit().putString("fcm", token).apply(); tokAt = System.currentTimeMillis(); }

    /* 벨 점검(BellCheck)용 기록: 앱 저장소에 남기지 않고 앱이 켜져 있는 동안 기억에만 (앱을 닫으면 사라짐) */
    static volatile long rxAt, mxAt, pushAt, tokAt; static volatile String rxT = "", rxDid = "", mxDid = "", pushErr = ""; static volatile boolean pushOk;
    static void forgetOld(Context c) { c.getSharedPreferences("mnm_call", MODE_PRIVATE).edit().remove("rxAt").remove("rxT").remove("rxDid").remove("mxAt").remove("mxDid").remove("pushAt").remove("pushOk").remove("pushErr").remove("tokAt").apply(); }

    /* 벨 점검(BellCheck)용: 마지막으로 받은 신호와 어떻게 했는지 (내용·이름은 없음) */
    private void note(String t, String did) { rxAt = System.currentTimeMillis(); rxT = t == null ? "?" : t; rxDid = did; }

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        if (d == null) return;
        String t = d.get("t");
        if ("bye".equals(t)) { note(t, "벨 멈춤"); cancel(this); return; }
        if ("msg".equals(t)) { msgIn(); return; }
        if (!"call".equals(t)) { note(t, "모르는 신호"); return; }
        long at = 0; try { at = Long.parseLong(d.get("at")); } catch (Exception e) { }
        // 늦은 전화 거르기: FCM 이 45초 넘은 것은 버리므로 여기서는 휴대폰 시계가 틀려도 되게 넉넉히 (90초) · 울리는 시간은 15~45초
        long age = at > 0 ? System.currentTimeMillis() - at : 0;
        if (age > 90000) { note(t, "늦게 도착(" + (age / 1000) + "초)"); return; }
        String nid = d.get("id") == null ? "" : d.get("id");
        if (front && web) {
            // 1.0.19 앱이 앞에 있어도 웹의 서버 연결이 조용히 죽어 있으면 아무도 전화를 모름 → 웹에 'call' 을 알리고,
            //   웹이 3초 안에 web({on:true}) 로 '받았어요' 하지 않으면 벨. 이 답을 아는 웹(web({on:true, ack:1}))일 때만 — 옛 웹은 예전처럼 웹에 맡김
            CallPlugin p = CallPlugin.inst;
            if (!webAck || p == null || !p.ready) { note(t, "앱 화면이 받음"); return; }
            final long sent = System.currentTimeMillis(), ms = Math.max(15000, Math.min(45000, 45000 - Math.max(0, age))) - 3000;
            final Context app = getApplicationContext(); final String id = nid;
            p.callIn(id); note(t, "앱 화면에 알림 · 3초 기다림");
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
                if (webAt >= sent) { rxDid = "앱 화면이 받음(답 옴)"; return; }
                if (CallPlugin.inCall || System.currentTimeMillis() < quietUntil) { rxDid = "답 없음 · 이미 통화/거절"; return; }
                lastId = id; rxDid = "답 없음 → 벨";
                if (otherCall(app)) ringSoft(app, ms); else ring(app, "", ms);
            }, 3000);
            return;
        }
        if (CallPlugin.inCall || System.currentTimeMillis() < quietUntil) { note(t, "방금 받거나 거절함 · 다시 안 띄움"); return; }   // [받기]/[거절] 뒤 늦게 온 같은 전화 신호가 받기 화면을 다시 띄워 '연결하는 중' 화면이 깜박이던 것
        if (!nid.isEmpty() && nid.equals(lastId) && System.currentTimeMillis() < ringEnd) { note(t, "같은 전화 · 다시 안 띄움"); return; }
        IncomingActivity on = IncomingActivity.cur;   // 받기 화면이 이미 떠 있으면(표가 새로 와도) 다시 띄우지 않고 표만 바꿈 · 깜박임
        if (on != null && !on.isFinishing() && System.currentTimeMillis() < ringEnd) { if (!nid.isEmpty()) { lastId = nid; on.getIntent().putExtra("id", nid); ringUp(this, nid, CH); } note(t, "받기 화면 떠 있음 · 표만 바꿈"); return; }   // 1.0.23 (관리) 벨이 울리는 중에 온 새 번호도 울렸음 알림   // 같은 전화 신호가 또 오면 받기 화면을 다시 띄우지 않음 (잠긴 화면 깜박임)
        if (otherCall(this)) { lastId = nid; note(t, "다른 통화 중 · 조용한 알림"); ringSoft(this, Math.max(15000, Math.min(45000, 45000 - Math.max(0, age)))); return; }   // 12-27 휴대폰 전화·카톡 통화 중이면 큰 벨·전체 화면 대신 조용한 알림
        note(t, "벨 울림");
        lastId = nid;   // 통화 id (있으면 받기 화면이 건 사람 사진을 물을 때 씀 · 이름·사진은 FCM 에 없음)
        ring(this, "", Math.max(15000, Math.min(45000, 45000 - Math.max(0, age))));
    }

    static volatile String lastId = ""; static volatile long ringEnd, quietUntil;
    static volatile boolean webAck; static volatile long webAt;   // 1.0.19 웹이 'call' 이벤트에 답할 줄 앎 · 마지막 web({on:true}) 시각
    /* 1.0.22 (관리 · 받기 10~20초 늦음): 위쪽 알림의 [받기] 는 받기 화면(IncomingActivity.answer)을 거치지 않아 ansAt/ansId 가 비어 웹이 저절로 받지 않았음.
       단추 Intent 에 '받기 누름'(mnmAns) 과 전화 id 를 넣고, MainActivity.wake 가 keyOk 를 통과한 뒤에만 CallPlugin.ansFrom 으로 적음 */
    static Intent ansIntent(Context c) {
        return new Intent(c, MainActivity.class).putExtra("mnmCall", 1).putExtra("mnmAns", 1).putExtra("id", lastId == null ? "" : lastId).putExtra("mnmK", key(c)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }
    /* 1.0.23 (관리 · 서버 1.11.0 · 2027-01-10 부터): 벨 알림을 실제로 올린 뒤 서버에 '울렸음' PUT 한 번 → 건 쪽이 상대 휴대폰이 꺼졌는지 알 수 있게.
       주소 · 열쇠는 웹이 ringPic 으로 맡긴 upUrl · picTok. 알림이 막혀 있으면(notify 가 SecurityException 이거나 알림 꺼짐) 보내지 않음. 같은 id 한 번 · 뒤쪽 스레드 · 4초 · 답이 무엇이든 조용히 무시 */
    static volatile String upId = ""; static volatile boolean upHttpTest;   // upHttpTest: 단위 시험의 작은 로컬 서버만
    static void ringUp(Context c, final String id, String ch) {
        try {
            if (id == null || !id.matches("[A-Za-z0-9_-]{4,64}") || id.equals(upId)) return;
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (nm != null && Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) return;
            if (nm != null && Build.VERSION.SDK_INT >= 26) { NotificationChannel k = nm.getNotificationChannel(ch); if (k == null || k.getImportance() == NotificationManager.IMPORTANCE_NONE) return; }   // 관리: '걸려 온 전화' 알림 종류만 꺼 두면 notify 는 조용히 지나감 → 안 보냄
            android.content.SharedPreferences sp = c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE);
            final String u = sp.getString("upUrl", ""), t = sp.getString("picTok", "");
            if (!(u.startsWith("https://") || (upHttpTest && u.startsWith("http://127.0.0.1"))) || t.isEmpty()) return;
            upId = id;
            new Thread(() -> {
                java.net.HttpURLConnection h = null;
                try {
                    h = (java.net.HttpURLConnection) new java.net.URL(u.replace("{id}", java.net.URLEncoder.encode(id, "UTF-8"))).openConnection();
                    h.setConnectTimeout(4000); h.setReadTimeout(4000); h.setRequestMethod("PUT"); h.setDoOutput(true); h.setInstanceFollowRedirects(false);
                    h.setRequestProperty("Authorization", "Bearer " + t); h.setRequestProperty("Content-Type", "application/json");
                    h.getOutputStream().write("{}".getBytes("UTF-8")); h.getResponseCode();
                } catch (Exception e) { } finally { if (h != null) h.disconnect(); }
            }).start();
        } catch (Exception e) { }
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
        Intent open = ansIntent(c);   // 1.0.22 위쪽 알림 [받기]: 이 전화 id + '받기 누름' → 웹이 다시 묻지 않고 바로 받음
        PendingIntent pi = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        // 전체 화면(꺼진·잠긴 화면)과 알림 본문은 가벼운 받기 화면으로 · '받기' 단추는 바로 말앤말
        Intent inc = new Intent(c, IncomingActivity.class).putExtra("ms", ms).putExtra("id", lastId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent pf = PendingIntent.getActivity(c, 4, inc, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent no = new Intent(c, RingOff.class).putExtra("id", lastId);
        PendingIntent px = PendingIntent.getBroadcast(c, 2, no, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        b.setColor(0xFF2F5B93).setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle(from.isEmpty() ? "음성 통화가 왔어요" : from + "님의 음성 통화")
            .setContentText("눌러서 말앤말에서 받기")
            .setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true).setOngoing(true)
            .setContentIntent(pf).setFullScreenIntent(pf, true)
            .addAction(new Notification.Action.Builder(null, "받기", pi).build())
            .addAction(new Notification.Action.Builder(null, "닫기", px).build());
        b.setOnlyAlertOnce(true); ringEnd = System.currentTimeMillis() + ms;
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(ms);
        else b.setSound(tone, AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setPriority(Notification.PRIORITY_MAX).setVibrate(new long[]{ 0, 800, 600, 800, 600 });
        Notification n = b.build(); n.flags |= Notification.FLAG_INSISTENT;   // 받거나 시간이 지날 때까지 벨을 계속
        try { nm.notify(ID, n); ringUp(c, lastId, CH); } catch (SecurityException e) { }
    }

    /* 1.0.12 새 글 알림 (t='msg' · 이름·내용 없음): '새 글이 왔어요' 하나를 덮어쓰며 개수만 셈 · 조용한 기본 알림음 · 누르면 대화방 */
    static final String CHM = "msg1";
    static final int IDM = 7202;
    private void msgIn() {
        SharedPreferences sp = getSharedPreferences("mnm_call", MODE_PRIVATE);
        mxAt = System.currentTimeMillis();
        if (front && web) { mxDid = "앱 화면이 받음"; return; }
        int n = sp.getInt("mxN", 0) + 1;
        sp.edit().putInt("mxN", n).apply(); mxDid = "알림 (" + n + "개째)";
        msgShow(this, n);
    }
    static void msgShow(Context c, int n) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHM) == null) {
            NotificationChannel ch = new NotificationChannel(CHM, "새 글", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("앱이 닫혀 있을 때 대화방에 새 글이 오면 알려요 (이름·내용은 보이지 않아요)");
            ch.setShowBadge(true);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(c, MainActivity.class).putExtra("mnmMsg", 1).putExtra("mnmK", key(c)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, 3, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHM) : new Notification.Builder(c);
        b.setColor(0xFF2F5B93).setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("말앤말 · 새 글이 왔어요")
            .setContentText(n > 1 ? "새 글 " + n + "개 · 눌러서 대화방 열기" : "눌러서 대화방 열기")
            .setNumber(n)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(false)
            .setAutoCancel(true).setContentIntent(pi);
        if (Build.VERSION.SDK_INT >= 26) b.setBadgeIconType(Notification.BADGE_ICON_SMALL);
        else b.setDefaults(Notification.DEFAULT_SOUND);
        try { nm.notify(IDM, b.build()); } catch (SecurityException e) { }
    }
    /* 앱을 열거나 웹이 받을 수 있게 되면 새 글 알림과 개수를 지움 */
    static void msgClear(Context c) {
        c.getSharedPreferences("mnm_call", MODE_PRIVATE).edit().putInt("mxN", 0).apply();
        NotificationManager nm = c.getSystemService(NotificationManager.class); if (nm != null) nm.cancel(IDM);
    }

    static void cancel(Context c) { IncomingActivity.close(); cancel0(c); }
    static void cancel0(Context c) { ringEnd = 0; NotificationManager nm = c.getSystemService(NotificationManager.class); if (nm != null) nm.cancel(ID); }

    static String token(Context c) { SharedPreferences sp = c.getSharedPreferences("mnm_call", MODE_PRIVATE); return sp.getString("fcm", ""); }

    /* 보안 점검: 앱 안에서만 아는 난수. 벨·새 글 알림·벨 점검이 MainActivity 를 열 때 넣고, MainActivity 가 확인 → 다른 앱이 보낸 mnmCall/mnmMsg/mnmCheck 는 따르지 않음 */
    static synchronized String key(android.content.Context c) {
        android.content.SharedPreferences sp = c.getSharedPreferences("mnm_call", android.content.Context.MODE_PRIVATE); String k = sp.getString("nk", "");
        if (k.isEmpty()) { byte[] r = new byte[16]; new java.security.SecureRandom().nextBytes(r); StringBuilder b = new StringBuilder(); for (byte x : r) b.append(String.format("%02x", x)); k = b.toString(); sp.edit().putString("nk", k).apply(); }
        return k;
    }
    static boolean keyOk(android.content.Context c, android.content.Intent i) { String g = i == null ? null : i.getStringExtra("mnmK"); return g != null && java.security.MessageDigest.isEqual(g.getBytes(), key(c).getBytes()); }

    /* 12-27 다른 통화 중인지: 휴대폰 전화(IN_CALL) · 다른 앱 인터넷 전화(IN_COMMUNICATION, 우리 통화가 아닐 때) · 전화 벨이 울리는 중(RINGTONE) · 걸러 받기(CALL_SCREENING). 권한 필요 없음 */
    static boolean otherCall(Context c) {
        try { android.media.AudioManager a = CallPlugin.AM(c); if (a == null) return false; int m = a.getMode();
            return m == android.media.AudioManager.MODE_IN_CALL || m == android.media.AudioManager.MODE_RINGTONE || (m == android.media.AudioManager.MODE_IN_COMMUNICATION && !CallPlugin.inCall) || (Build.VERSION.SDK_INT >= 30 && m == 4 /* MODE_CALL_SCREENING */);
        } catch (Exception e) { return false; }
    }
    static final String CHW = "ringw1";
    /* 다른 통화 중에 온 전화: 소리 없이 짧은 진동 한 번 · 위에 뜨는 알림(받기/닫기) · 전체 화면 받기 화면은 띄우지 않음 (지금 통화를 가리지 않게) */
    static void ringSoft(Context c, long ms) {
        NotificationManager nm = c.getSystemService(NotificationManager.class); if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHW) == null) {
            NotificationChannel ch = new NotificationChannel(CHW, "통화 중에 걸려 온 전화", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("다른 통화 중에 전화가 오면 소리 없이 알려요"); ch.setSound(null, null); ch.enableVibration(true); ch.setVibrationPattern(new long[]{ 0, 250 }); ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        }
        Intent open = ansIntent(c);   // 1.0.22 위쪽 알림 [받기]: 이 전화 id + '받기 누름' → 웹이 다시 묻지 않고 바로 받음
        PendingIntent pi = PendingIntent.getActivity(c, 1, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Intent inc = new Intent(c, IncomingActivity.class).putExtra("ms", ms).putExtra("id", lastId).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
        PendingIntent pf = PendingIntent.getActivity(c, 4, inc, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent px = PendingIntent.getBroadcast(c, 2, new Intent(c, RingOff.class).putExtra("id", lastId), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHW) : new Notification.Builder(c);
        b.setColor(0xFF2F5B93).setSmallIcon(android.R.drawable.sym_call_incoming).setContentTitle("다른 통화 중에 음성 통화가 왔어요").setContentText("지금 통화를 끝내고 받거나, 닫아 주세요")
            .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PUBLIC).setAutoCancel(true).setContentIntent(pf)
            .addAction(new Notification.Action.Builder(null, "받기", pi).build()).addAction(new Notification.Action.Builder(null, "닫기", px).build());
        b.setOnlyAlertOnce(true); ringEnd = System.currentTimeMillis() + ms; if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(ms);
        try { nm.notify(ID, b.build()); ringUp(c, lastId, CHW); } catch (SecurityException e) { }
        IncomingActivity.busyPut(c, lastId);   // 1.0.19 건 사람에게 '통화 중' 알림 (PUT · 같은 id 한 번 · 실패해도 알림은 그대로)
    }
}
