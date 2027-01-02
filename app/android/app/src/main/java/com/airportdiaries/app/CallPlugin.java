package com.airportdiaries.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.IntentFilter;
import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * 1:1 음성 통화 도우미 (lib/vault-call.js 가 window.Capacitor.Plugins.MnmCall 로 부름) – 1.0.12
 * begin: (앱이 앞에 있을 때 = 걸기·받기를 누른 순간에 부름 · 안드로이드 14 는 뒤에서 마이크 서비스 시작을 막음) 통화용 소리 모드 · '통화 중' 알림(앞쪽 서비스: 화면이 꺼지거나 다른 앱으로 가도 마이크가 끊기지 않게) · 귀에 대면 화면 끄기
 * speaker: 수화기 ↔ 스피커 · end: 모두 되돌림
 * 통화 내용·상대는 여기서 다루지 않음 (알림에는 방 이름만)
 */
@CapacitorPlugin(name = "MnmCall", permissions = { @Permission(alias = "notif", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class CallPlugin extends Plugin {
    static volatile CallPlugin inst;        // MainActivity 가 벨 눌림을 알릴 때
    static volatile boolean pendingMsg;     // 1.0.12 새 글 알림을 눌러 켜졌음 → push() 답에 msg:1 (한 번만)
    static volatile boolean pendingCall;    // 꺼진 앱이 벨을 눌러 켜졌음 → push() 답에 call:1 (한 번만)

    @Override
    public void load() {
        RingService.forgetOld(getContext());   // 예전 판이 앱 저장소에 남긴 벨 점검 기록 지움
        inst = this;
        modeFix(getContext());   // 1.0.19 통화가 없는데 내가 잡은 통화 모드가 남아 있으면 되돌림
        /* 1.0.19 웹 화면 프로세스가 죽음 → 통화 화면이 없어졌으니 소리 설정부터 돌려줌 (앱이 그대로 꺼지는 기존 동작은 그대로: false) */
        try { getBridge().addWebViewListener(new com.getcapacitor.WebViewListener() { @Override public boolean onRenderProcessGone(android.webkit.WebView v, android.webkit.RenderProcessGoneDetail d) { try { endAny(getContext()); } catch (Exception e) { } return false; } }); } catch (Exception e) { }
        // 화면 꺼짐·켜짐도 앞/뒤 신호로 (onPause 가 늦거나 안 오는 기기 대비)
        try {
            scr = new BroadcastReceiver() { @Override public void onReceive(Context c, Intent i) { if (Intent.ACTION_SCREEN_OFF.equals(i.getAction())) fgSet(false); else if (Intent.ACTION_USER_PRESENT.equals(i.getAction())) { MainActivity.unlocked(); if (RingService.front) fgSet(true); } } };   // 1.0.20 잠금 풀림: 화면이 앞이면 front 도 되살림
            IntentFilter f = new IntentFilter(); f.addAction(Intent.ACTION_SCREEN_OFF); f.addAction(Intent.ACTION_USER_PRESENT);
            getContext().registerReceiver(scr, f);
        } catch (Exception e) { }
    }

    /* 1.0.12 앱 앞/뒤: WebView 는 화면을 끄거나 뒤로 가도 document.hidden 이 false 로 남는 일이 많음
       → 'fg' 이벤트 {on} · fg() 로 지금 상태 · 그리고 웹 쪽 document.hidden/visibilityState 도 맞춰 visibilitychange 를 냄
       단 통화 중에는 hidden 흉내를 내지 않음 (자료함이 hidden 이면 연결 다시 잇기를 쉬어 통화 신호가 끊길 수 있음) · 'fg' 이벤트는 그대로 보냄 */
    private BroadcastReceiver scr;
    static volatile boolean fgOn = true, inCall;
    void fgSet(boolean on) {
        if (fgOn == on) return; fgOn = on;
        notifyListeners("fg", new JSObject().put("on", on));
        if (!on && inCall) return;
        final String js = on
            ? "(function(){try{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));}catch(e){}})()"
            : "(function(){try{Object.defineProperty(document,'hidden',{get:function(){return true},configurable:true});Object.defineProperty(document,'visibilityState',{get:function(){return 'hidden'},configurable:true});document.dispatchEvent(new Event('visibilitychange'));}catch(e){}})()";
        try { getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null)); } catch (Exception e) { }
    }

    /* 1.0.12 권한 상태 · 설정 열기 (앱 화면이 설치 직후·라운지에서 안내할 때 씀)
       perm() → { notif, fsi(잠긴 화면에 받기 화면), battery(절전 예외), ring(벨 알림 칸 꺼지지 않음), msg(새 글 칸), all(벨에 꼭 필요한 notif·fsi 둘 다), sdk }
       openPerm({k:'notif'|'fsi'|'battery'|'app'}) → 그 설정 화면으로 (돌아오면 perm() 다시 부르기) · notif 는 아직 안 물었으면 허락 창 */
    @PluginMethod
    public void perm(PluginCall call) {
        Context c = getContext();
        android.app.NotificationManager nm = c.getSystemService(android.app.NotificationManager.class);
        boolean notif = notifOk() && (nm == null || nm.areNotificationsEnabled());
        boolean fsi = Build.VERSION.SDK_INT < 34 || (nm != null && nm.canUseFullScreenIntent());
        PowerManager pm = c.getSystemService(PowerManager.class);
        boolean bat = Build.VERSION.SDK_INT < 23 || (pm != null && pm.isIgnoringBatteryOptimizations(c.getPackageName()));
        boolean ring = true, msg = true;
        if (Build.VERSION.SDK_INT >= 26 && nm != null) {
            android.app.NotificationChannel r = nm.getNotificationChannel(RingService.CH), m = nm.getNotificationChannel(RingService.CHM);
            if (r != null) ring = r.getImportance() >= android.app.NotificationManager.IMPORTANCE_HIGH;
            if (m != null) msg = m.getImportance() != android.app.NotificationManager.IMPORTANCE_NONE;
        }
        call.resolve(new JSObject().put("notif", notif).put("fsi", fsi).put("battery", bat).put("ring", ring).put("msg", msg).put("all", notif && fsi && ring).put("sdk", Build.VERSION.SDK_INT));
    }

    @PluginMethod
    public void openPerm(PluginCall call) {
        String k = call.getString("k", "app"); Context c = getContext(); String pkg = c.getPackageName();
        if ("notif".equals(k) && Build.VERSION.SDK_INT >= 33 && getPermissionState("notif") != PermissionState.GRANTED && !c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).getBoolean("askedNotif", false)) {
            c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putBoolean("askedNotif", true).apply();
            requestPermissionForAlias("notif", call, "permDone"); return;
        }
        Intent i;
        if ("fsi".equals(k) && Build.VERSION.SDK_INT >= 34) i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, android.net.Uri.parse("package:" + pkg));
        else if ("battery".equals(k) && Build.VERSION.SDK_INT >= 23) i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + pkg));   // 삼성: 배터리 → 제한 없음
        else if ("notif".equals(k) && Build.VERSION.SDK_INT >= 26) i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, pkg);
        else i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + pkg));
        try { i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(i); call.resolve(new JSObject().put("ok", true)); }
        catch (Exception e) { call.resolve(new JSObject().put("ok", false)); }
    }

    @PermissionCallback
    private void permDone(PluginCall call) { perm(call); }

    /* 1.0.12 받기 화면의 건 사람 사진: 웹(자료함)이 사진을 물을 주소와 이 기기 전용 열쇠를 맡겨 둠
       ringPic({url:'https://…?id={id}', tok, rej:'https://…(거절 POST)?id={id}'}) · 지우기는 ringPic({}) 또는 off(). 앱이 꺼져 있어도 받기 화면이 이것으로 1.5초 안에 사진을 받아 봄
       주소는 https 만 · 답은 그림(jpeg/png/webp, 256KB 까지) */
    @PluginMethod
    public void ringPic(PluginCall call) {
        String u = call.getString("url", ""), t = call.getString("tok", ""), r = call.getString("rej", ""), up = call.getString("up", "");   // 1.0.23 up: 'https://…/ring/up?id={id}' – 벨을 띄운 뒤 '울렸음' PUT
        SharedPreferences.Editor e = getContext().getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit();
        if (u == null || !u.startsWith("https://") || t == null || t.isEmpty()) e.remove("picUrl").remove("picTok").remove("rejUrl").remove("upUrl"); else { e.putString("picUrl", u).putString("picTok", t); if (r != null && r.startsWith("https://")) e.putString("rejUrl", r); else e.remove("rejUrl"); if (up != null && up.startsWith("https://") && up.contains("{id}")) e.putString("upUrl", up); else e.remove("upUrl"); }
        e.apply(); call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void fg(PluginCall call) { call.resolve(new JSObject().put("on", fgOn)); }

    /* 앱이 이미 켜져 있을 때 벨을 눌러 돌아옴 → 웹에 'ring' (자료함이 받기 화면을 다시 띄움) */
    volatile boolean ready;   // 웹이 push() 를 한 번 부른 뒤 (그 전에는 이벤트 대신 push() 답 msg:1 로)
    void msgTapped() { pendingMsg = false; notifyListeners("msg", new JSObject().put("at", System.currentTimeMillis())); }
    /* 받기 화면에서 [받기] 를 누른 때 · 통화 id — 웹(vault-call 0.4.7)이 전화 신호를 받으면 ans() 로 한 번 물어 바로 받음 */
    static volatile long ansAt; static volatile String ansId = "";
    /* 1.0.22 (관리): 전화로 켜졌는지 묻기만 (pendingCall 을 지우지 않음 – push() 의 한 번만 답하는 규칙은 그대로) */
    @PluginMethod
    public void peek(PluginCall call) { call.resolve(new JSObject().put("call", pendingCall ? 1 : 0).put("ans", ansAt > 0 ? 1 : 0)); }

    /* 1.0.22 (관리 · 오너 12-31 '유튜브 보다 받았는데 연결 중 화면 동안 유튜브 소리가 안 멈춤'): [받기] 를 민 순간 소리 차례를 잡고,
       begin() → startAudio 의 focusOn 이 잡은 뒤에 놓음(틈 없음). 통화가 시작 안 되면 25초 뒤 · 덮개 끝 · cleanup 에서 반드시 놓아 유튜브가 다시 이어지게. 벨이 울리는 동안은 잡지 않음(벨 소리와 부딪힘 방지) */
    static final Object PRE = new Object(); static Object preReq; static final long PRE_MS = 25000;
    static final AudioManager.OnAudioFocusChangeListener preL = f -> { };
    static void preFocus(Context c) {
        if (inCall) return;
        synchronized (PRE) {
            if (preReq != null) return;
            try {
                AudioManager a = AM(c);
                if (Build.VERSION.SDK_INT >= 26) {
                    android.media.AudioFocusRequest r = new android.media.AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                        .setAudioAttributes(new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build())
                        .setOnAudioFocusChangeListener(preL).build();
                    a.requestAudioFocus(r); preReq = r;
                } else { a.requestAudioFocus(preL, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT); preReq = preL; }
            } catch (Exception e) { return; }
        }
        final Context ac = c.getApplicationContext();
        PRE_H.removeCallbacksAndMessages(PRE);   // 다음 판 (관리): 앞 전화의 25초 예약이 새 전화의 것을 일찍 놓지 않게
        PRE_H.postAtTime(() -> preRelease(ac), PRE, android.os.SystemClock.uptimeMillis() + PRE_MS);
    }
    static final android.os.Handler PRE_H = new android.os.Handler(android.os.Looper.getMainLooper());
    static void preRelease(Context c) {
        synchronized (PRE) {
            if (preReq == null) return;
            try { AudioManager a = AM(c); if (Build.VERSION.SDK_INT >= 26 && preReq instanceof android.media.AudioFocusRequest) a.abandonAudioFocusRequest((android.media.AudioFocusRequest) preReq); else a.abandonAudioFocus(preL); } catch (Exception e) { }
            preReq = null;
        }
    }

    /* 1.0.22 위쪽 알림 [받기] 로 연 때만(keyOk 뒤 MainActivity.wake 가 부름): ansAt/ansId 를 적음. id 는 지금 울리는 전화(RingService.lastId) 우선 –
       '표만 바꿈'(받기 화면이 떠 있는 동안 새 id)으로 알림 쪽 id 가 옛것이어도 맞게. id 가 비면 적지 않음(아무 전화나 받지 않게). 받기 화면으로 받은 때는 이 표시가 없어 덮어쓰지 않음 */
    static boolean ansFrom(Intent i) {
        if (i == null || i.getIntExtra("mnmAns", 0) != 1) return false;
        i.removeExtra("mnmAns");
        String cur = RingService.lastId, id = cur != null && !cur.isEmpty() ? cur : i.getStringExtra("id");
        if (id == null || id.isEmpty()) return false;
        ansAt = System.currentTimeMillis(); ansId = id; return true;
    }
    @PluginMethod
    public void ans(PluginCall call) {
        JSObject r = new JSObject().put("at", ansAt).put("id", ansId == null ? "" : ansId); ansAt = 0; ansId = ""; call.resolve(r);
    }

    /* 1.0.19 앱이 앞에 있을 때 온 전화: 웹에 알려 연결을 확인하게 함 (웹은 확인 뒤 web({on:true}) 로 답) */
    void callIn(String id) { notifyListeners("call", new JSObject().put("id", id == null ? "" : id)); }
    void ringTapped() { pendingCall = false; notifyListeners("ring", new JSObject().put("at", System.currentTimeMillis())); }

    private PowerManager.WakeLock near;
    private boolean spk, picked;   // picked: 이번 통화에서 사용자가 스피커 단추로 길을 골랐는지 (1.0.20)
    private long pickedAt;   // 1.0.21 고른 때 – begin() 전에 고른 길을 이어 쓰되, 오래된 것(끝나지 않은 앞 통화)은 버림
    static final long PICK_KEEP_MS = 120000;

    /* 1.0.19 AudioManager 는 앱 전체에서 하나(앱 Context)만 씀: 안드로이드 12+ 는 통화 기기(setCommunicationDevice)·스피커·통화 모드 요청을
       AudioManager 개체마다 따로 기억해서, 화면(Activity)이 바뀐 뒤 다른 개체로 clearCommunicationDevice 를 부르면 옛 요청이 안 풀림
       (프로세스가 죽거나 재부팅해야 풀림 → 통화 뒤 휴대폰 일반 전화 소리가 안 들리던 것의 유력한 원인) */
    static AudioManager AM(Context c) { Context a = c.getApplicationContext(); return (AudioManager) (a != null ? a : c).getSystemService(Context.AUDIO_SERVICE); }
    private AudioManager am() { return AM(getContext()); }

    @PluginMethod
    public void begin(PluginCall call) {
        Context c = getContext();
        CallPlugin old = owner; if (old != null && old != this) old.cleanup(true);   // 1.0.19 없어진 화면이 남긴 통화 뒷정리 (알림 서비스를 다시 띄우기 전에)
        String name = call.getString("name", "");
        /* 안드로이드 13+: '통화 중' 알림이 보이려면 알림 허락이 필요 → 처음 한 번만 물음 (거절해도 통화는 됨) */
        try {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && getActivity() != null) {
                SharedPreferences sp = c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE);
                if (!sp.getBoolean("askedNotif", false)) { sp.edit().putBoolean("askedNotif", true).apply(); getActivity().requestPermissions(new String[]{ Manifest.permission.POST_NOTIFICATIONS }, 7102); }
            }
        } catch (Exception e) { }
        try {
            Intent i = new Intent(c, CallService.class).putExtra("name", name == null ? "" : name.length() > 40 ? name.substring(0, 40) : name);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { /* 알림을 못 띄워도 통화는 계속 */ }
        startAudio();
        RingService.cancel(c); MainActivity.callBegin();
        call.resolve(new JSObject().put("ok", true));
    }

    /* 1.0.12 앱이 꺼져 있을 때 벨: 구글 알림(FCM) 받는 주소 · ask:true 면 알림 허락을 한 번 물음 (안드로이드 13+)
       답: { token, ok, perm, call } — perm: 알림이 보이는지 · call: 벨을 눌러 앱이 켜졌으면 1 (한 번만) */
    @PluginMethod
    public void push(PluginCall call) {
        SharedPreferences sp = getContext().getSharedPreferences("mnm_call", Context.MODE_PRIVATE);
        if (Boolean.TRUE.equals(call.getBoolean("ask", false)) && Build.VERSION.SDK_INT >= 33 && getPermissionState("notif") != PermissionState.GRANTED && !sp.getBoolean("askedNotif", false)) {   // 한 번만 (begin 과 같은 규칙)
            sp.edit().putBoolean("askedNotif", true).apply(); requestPermissionForAlias("notif", call, "pushPerm"); return;
        }
        pushDone(call);
    }

    @PermissionCallback
    private void pushPerm(PluginCall call) { pushDone(call); }

    private boolean notifOk() { return Build.VERSION.SDK_INT < 33 || getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED; }

    private void pushDone(PluginCall call) {
        ready = true; final boolean perm = notifOk(); final int cl = pendingCall ? 1 : 0; pendingCall = false; final int ms = pendingMsg ? 1 : 0; pendingMsg = false;
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                String tk = t.isSuccessful() && t.getResult() != null ? t.getResult() : RingService.token(getContext());
                RingService.pushAt = System.currentTimeMillis(); RingService.pushOk = tk != null && !tk.isEmpty();
                if (tk != null && !tk.isEmpty()) getContext().getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putString("fcm", tk).apply(); else RingService.pushErr = t.getException() == null ? "빈 주소" : t.getException().getClass().getSimpleName();
                call.resolve(new JSObject().put("token", tk == null ? "" : tk).put("ok", tk != null && !tk.isEmpty()).put("perm", perm).put("call", cl).put("msg", ms).put("up", true));   // 1.0.23 up(true · 자료함 1.25.0 약속): 이 앱은 벨을 띄운 뒤 '울렸음'을 알릴 줄 앎 (웹이 벨 주소 등록 때 서버에 표시)
            });
        } catch (Throwable e) { call.resolve(new JSObject().put("token", "").put("ok", false).put("why", "nofcm").put("perm", perm).put("call", cl)); }
    }

    /* 웹이 지금 통화를 받을 수 있는 화면인지 (자료함이 켜져 있음). 앱이 앞에 있어도 이것이 false 면 휴대폰 벨을 울림 */
    @PluginMethod
    public void web(PluginCall call) { RingService.web = Boolean.TRUE.equals(call.getBoolean("on", false)); RingService.webAck = RingService.web && Integer.valueOf(1).equals(call.getInt("ack", 0)); if (RingService.web) RingService.webAt = System.currentTimeMillis();   /* 1.0.19 ack:1 을 줄 때마다 'call' 답 규칙 켬 (옛 웹은 안 줌 → 예전처럼) */ if (RingService.web) RingService.msgClear(getContext()); call.resolve(new JSObject().put("on", RingService.web)); }

    /* 로그아웃: 구글 알림 주소를 지우고 저장한 것도 지움 */
    @PluginMethod
    public void off(PluginCall call) {
        getContext().getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().remove("fcm").remove("picUrl").remove("picTok").remove("rejUrl").remove("upUrl").apply();
        RingService.web = false; RingService.cancel(getContext());
        try { ShareBox.clear(getContext()); } catch (Exception e) { }   // 1.0.24 공유로 받아 둔 것도 지움 (로그아웃 · 계정 지우기)
        try {
            com.google.firebase.messaging.FirebaseMessaging.getInstance().deleteToken().addOnCompleteListener(t -> call.resolve(new JSObject().put("ok", t.isSuccessful())));
        } catch (Throwable e) { call.resolve(new JSObject().put("ok", false).put("why", "nofcm")); }
    }

    /* 1.0.26 나쁜 와이파이 → LTE (CellNet · docs/call-cell-android.md) · {on:true} → {ok, why:notwifi|wifiok|nocell|nobind} · {on:false} → {ok:true} */
    @PluginMethod
    public void cell(PluginCall call) {
        if (!Boolean.TRUE.equals(call.getBoolean("on", false))) { CellNet.off(getContext()); call.resolve(new JSObject().put("ok", true)); return; }
        if (!inCall) { call.resolve(new JSObject().put("ok", false).put("why", "nocall")); return; }   // 통화 중에만
        CellNet.on(getContext(), (ok, why) -> { JSObject o = new JSObject().put("ok", ok); if (!why.isEmpty()) o.put("why", why); call.resolve(o); });
    }

    @PluginMethod
    public void speaker(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", !spk));
        picked = true; pickedAt = System.currentTimeMillis(); chkStop();   // 1.0.23 스피커 버튼은 앞 확인 일정을 취소
        if (on) { spk = route(true, true) || spk; nearSync(); } else { spk = false; userRoute(); }
        call.resolve(sound(new JSObject().put("on", spk)));
    }

    /* 1.0.20 마이크를 다시 연 뒤(웹뷰가 다른 AudioManager 로 스피커를 골라 둘 수 있음) 사용자가 고른 길로 다시 맞춤.
       사용자가 아직 고르지 않았으면 아무것도 바꾸지 않음(처음 길은 그대로) · 지금 실제 길을 돌려줌 */
    @PluginMethod
    public void reroute(PluginCall call) {
        if (inCall && owner == this) { if (picked) { if (spk) { chkStop(); route(true, true); nearSync(); } else userRoute(); } else autoRoute(0); }
        call.resolve(sound(new JSObject().put("on", spk)));
    }

    @PluginMethod
    public void end(PluginCall call) { cleanup(); call.resolve(new JSObject().put("ok", true)); }

    /* 통화 소리 설정: 통화 모드 · 소리 차례 · 다른 통화 점검 시작 · 수화기 · 귀에 대면 화면 끄기 */
    void startAudio() {
        synchronized (MODE) { try { am().setMode(AudioManager.MODE_IN_COMMUNICATION); modeMine = true; } catch (Exception e) { } }
        try { VideoPlugin.callStarted(); } catch (Throwable e) { }   // 1.0.26 동영상 줄이기는 통화가 시작되면 멈춤 (관리 01-02)
        owner = this; inCall = true; hangAt = 0;   // 1.0.19 [끊기] 뒤 2초 안에 새 통화가 시작되면 앞 통화의 2초 정리가 새 통화를 끊지 않게
        focusOn(); preRelease(getContext()); holdWatch(true);   // 1.0.22 내 소리 차례를 잡은 뒤에 [받기] 때 잡아 둔 것을 놓음
        /* 1.0.21 (관리): 거는 중 · 받기 전에 이미 스피커를 골랐으면(2분 안) 그 길을 다시 적용 · 고른 적이 없으면 autoRoute: 바깥 기기 → 수화기(1.0.22 오너 결정) · 없으면 그대로 */
        stageReset();
        if (keepPick(picked, pickedAt, System.currentTimeMillis())) { if (spk) { route(true, true); nearSync(); } else userRoute(); }
        else { spk = false; picked = false; route(false, false); nearOn(); autoRoute(0); }   // 1.0.23 (관리): 잘되는 시작 길은 1.0.22 와 똑같이
        comWatch(true); devWatch(true); volKeys(true);
        AudioSnap.later(getContext());   // 1.0.25 벨 점검용 읽기만 (6초 뒤 · 바꾸는 것 없음)
    }
    static boolean keepPick(boolean picked, long at, long now) { return picked && at > 0 && now - at >= 0 && now - at < PICK_KEEP_MS; }
    /* 1.0.20 거는 중 · 연결 중 · 통화 중 모두 음량 버튼이 '통화 음량'을 바꾸게 (휴대폰 설정값을 앱이 바꾸지는 않음 · 끝나면 되돌림) */
    void volKeys(boolean on) {
        try { android.app.Activity a = getActivity(); if (a != null) a.runOnUiThread(() -> { try { a.setVolumeControlStream(on ? AudioManager.STREAM_VOICE_CALL : AudioManager.USE_DEFAULT_STREAM_TYPE); } catch (Exception e) { } }); } catch (Exception e) { }
    }

    /* 통화 뒷정리 — end() 와, 1.0.19 통화 중에 웹 화면이 새로 열렸을 때(MainActivity) 공통 */
    void cleanup() { cleanup(false); }
    /* dying = 화면이 없어지는 중(handleOnDestroy · 최근 앱에서 밀어 닫기): 없어지는 화면·웹·이벤트는 건드리지 않고 소리 설정만 확실히 돌려줌 */
    void cleanup(boolean dying) {
        try { CellNet.off(getContext()); } catch (Throwable e) { }   // 1.0.26 LTE 에 묶인 채 남지 않게 (통화 끝 · 화면이 없어질 때)
        RingService.quietUntil = Math.min(RingService.quietUntil, System.currentTimeMillis() + 2000);   // 1.0.19 끊고 바로 다시 걸면 울리게 (예전: 받은 뒤 45초 조용)
        boolean mine = owner == null || owner == this;
        if (mine) { inCall = false; owner = null; }
        if (!dying && mine) { try { MainActivity.callEnd(); } catch (Exception e) { } if (!fgOn) { fgOn = true; fgSet(false); } }   // 통화 중 뒤에 있었으면 이제 hidden 흉내를 냄
        if (mine) try { getContext().stopService(new Intent(getContext(), CallService.class)); } catch (Exception e) { }
        hh.removeCallbacks(holdTick); if (!dying) holdWatch(false); else held = false;
        focusOff(); nearOff(); preRelease(getContext());
        devWatch(false); chkStop(); comWatch(false);
        if (mine && !dying) volKeys(false);
        if (mine) { route(false, false); synchronized (MODE) { try { if (!inCall) am().setMode(AudioManager.MODE_NORMAL); } catch (Exception e) { } modeMine = false; } }
        spk = false; picked = false; pickedAt = 0; autoExt = false;
    }

    /* 1.0.19 통화 주인: 통화를 시작한 화면의 플러그인. 화면이 새로 생겨도 옛 화면이 새 통화를 끊지 않게 */
    static volatile CallPlugin owner;
    static final Object MODE = new Object();
    static volatile boolean modeMine;   // 이 프로세스가 MODE_IN_COMMUNICATION 을 잡았음 (프로세스가 죽으면 안드로이드가 모드를 되돌림)
    /* 통화 주인이 있으면 그 뒷정리 · 없으면 내가 잡은 모드·통화 기기만 되돌림 (다른 앱의 통화 모드는 안 건드림) — CallService.onTaskRemoved · MainActivity */
    static void endAny(Context c) {
        CallPlugin p = owner;
        if (p != null) { p.cleanup(true); return; }
        inCall = false; modeFix(c);
    }
    /* 1.0.19 알림 [끊기]: 먼저 웹에 'hang' 이벤트 → 웹이 스스로 끊음(상대에게도 끊김이 감, 웹이 end() 를 부름).
       2초 안에 end() 가 안 오면(웹이 멈춤 등) 앱이 뒷정리 + 웹 화면을 새로 열어 웹 마이크·연결도 멈춤 (웹 JS 가 멈춰도 마이크는 계속 보낼 수 있어서) */
    static volatile long hangAt;
    static volatile long hangWaitMs = 2000;
    static void hang(final Context c) {
        final CallPlugin p = owner; final long at = System.currentTimeMillis(); hangAt = at;
        if (p == null || !inCall) { endAny(c); try { c.stopService(new Intent(c, CallService.class)); } catch (Exception e) { } return; }
        try { p.notifyListeners("hang", new JSObject()); } catch (Exception e) { }
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
            if (hangAt != at || !inCall || owner != p) return;   // 웹이 끊었음 (end → cleanup)
            p.cleanup(true); p.volKeys(false); try { MainActivity.callEnd(); } catch (Exception e) { }   // 1.0.20 2초 대비 길도 음량 버튼 · 잠금 위 표시를 되돌림
            try { com.getcapacitor.Bridge br = p.getBridge(); if (br != null && br.getWebView() != null) br.getWebView().reload(); } catch (Exception e) { }
        }, hangWaitMs);
    }

    static void modeFix(Context c) {
        if (inCall || !modeMine) return;
        try {
            AudioManager a = AM(c);
            synchronized (MODE) { if (!inCall && a.getMode() == AudioManager.MODE_IN_COMMUNICATION) a.setMode(AudioManager.MODE_NORMAL); if (Build.VERSION.SDK_INT >= 31) a.clearCommunicationDevice(); else a.setSpeakerphoneOn(false); modeMine = false; }
        } catch (Exception e) { }
    }

    /* 소리 나갈 곳: 안드로이드 12+ 는 통화 기기를 직접 고르고, 그 전은 스피커폰 켜기/끄기
       1.0.20 hard=true(사용자가 고름): 스피커를 끌 때 clearCommunicationDevice 는 내 AudioManager 의 요청만 지워
       웹뷰가 다른 AudioManager 로 골라 둔 스피커가 남을 수 있음 → 유선·블루투스 이어폰이 있으면 그것, 없으면 수화기를 직접 고름.
       hard=false(통화 시작·끝): 예전처럼 내 요청만 지움 */
    private boolean route(boolean on, boolean hard) {
        AudioManager a = am();
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (on) { for (AudioDeviceInfo d : a.getAvailableCommunicationDevices()) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return setDev(d); return false; }
                if (!hard) { clearDev(); return true; }
                AudioDeviceInfo d = earPick(a.getAvailableCommunicationDevices());
                if (d != null) return setDev(d);
                clearDev(); return true;
            }
            a.setSpeakerphoneOn(on); return true;
        } catch (Exception e) { return false; }
    }
    /* 스피커가 아닐 때 고를 기기: 유선 이어폰 → 블루투스 → 보청기 → 수화기 */
    static AudioDeviceInfo earPick(java.util.List<AudioDeviceInfo> l) {
        int[] order = { AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 26 /* TYPE_BLE_HEADSET */, AudioDeviceInfo.TYPE_HEARING_AID, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE };
        if (l == null) return null;
        for (int t : order) for (AudioDeviceInfo d : l) if (d.getType() == t) return d;
        return null;
    }
    /* 지금 실제로 소리가 나가는 길 · 통화 음량 (작게 들린다는 제보를 가르는 데) */
    JSObject sound(JSObject o) {
        AudioManager a = am(); String r = "?";
        try {
            if (Build.VERSION.SDK_INT >= 31) { AudioDeviceInfo d = a.getCommunicationDevice(); r = d == null ? "none" : kind(d.getType()); }
            else r = a.isSpeakerphoneOn() ? "speaker" : (a.isWiredHeadsetOn() ? "wired" : a.isBluetoothScoOn() ? "bt" : "earpiece");
            o.put("vol", a.getStreamVolume(AudioManager.STREAM_VOICE_CALL)).put("volMax", a.getStreamMaxVolume(AudioManager.STREAM_VOICE_CALL));
        } catch (Exception e) { }
        /* 1.0.21 (관리) 읽기만: 미디어 음량 · 모드 · 지금 나는 소리의 용도별 개수 – 웹뷰가 통화 소리를 '미디어'로 내면 통화 음량 최대여도 작게 들림 → 통화 중 useV 0 이 단서 (useM 은 휴대폰 전체라 참고만) */
        try {
            o.put("mvol", a.getStreamVolume(AudioManager.STREAM_MUSIC)).put("mvolMax", a.getStreamMaxVolume(AudioManager.STREAM_MUSIC)).put("mode", a.getMode());
            if (Build.VERSION.SDK_INT >= 26) {
                int v = 0, m = 0;
                for (android.media.AudioPlaybackConfiguration c : a.getActivePlaybackConfigurations()) {
                    int u = c.getAudioAttributes() == null ? -1 : c.getAudioAttributes().getUsage();
                    if (u == android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION) v++; else if (u == android.media.AudioAttributes.USAGE_MEDIA) m++;
                }
                o.put("useV", v).put("useM", m);
            }
        } catch (Exception e) { }
        return o.put("route", r).put("picked", picked);
    }
    static String kind(int t) {
        switch (t) {
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER: return "speaker";
            case AudioDeviceInfo.TYPE_BUILTIN_EARPIECE: return "earpiece";
            case AudioDeviceInfo.TYPE_WIRED_HEADSET: case AudioDeviceInfo.TYPE_WIRED_HEADPHONES: case AudioDeviceInfo.TYPE_USB_HEADSET: return "wired";
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO: case 26: return "bt";
            case AudioDeviceInfo.TYPE_HEARING_AID: return "hearing";
            default: return "other";
        }
    }
    /* 통화 중 이어폰을 꽂거나 빼면: 사용자가 수화기 쪽을 골라 둔 때만 다시 고름 (스피커를 골랐으면 그대로) */
    private android.media.AudioDeviceCallback devCb;
    private void devWatch(boolean on) {
        try {
            if (Build.VERSION.SDK_INT < 31) return;
            if (devCb != null) { am().unregisterAudioDeviceCallback(devCb); devCb = null; }
            if (!on) return;
            devCb = new android.media.AudioDeviceCallback() {
                @Override public void onAudioDevicesAdded(AudioDeviceInfo[] a) { hh.postDelayed(CallPlugin.this::devRe, 300); }
                @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] a) { hh.postDelayed(CallPlugin.this::devRe, 300); }
            };
            am().registerAudioDeviceCallback(devCb, hh);
        } catch (Exception e) { }
    }
    private void devRe() {
        if (!inCall || owner != this) return;
        if (phoneNow()) { stage("기기 바뀜 · 일반 전화 중 → 나중에"); return; }   // 1.0.23 (관리) 일반 전화가 끝나면 holdCheck 가 한 번 다시 맞춤
        if (picked) { if (!spk) userRoute(); }   // 사용자가 수화기 쪽을 골라 둠: 이어폰 → 블루투스 → 보청기 → 수화기 (스피커를 골랐으면 그대로) · 1.0.23 같은 확인 일정
        else autoRoute(1);   // 1 = 기기 변화: 같은 기기를 이미 고른 중이면(확인 중이거나 맞음) 다시 고르지 않음 (등록 직후 '지금 있는 기기' 알림 포함)
        afterEnd();
    }
    /* 1.0.21 (관리 · 오너 12-31 '버즈로 벨은 울리는데 통화는 폰으로만'): 사용자가 아직 고르지 않았어도 유선 · 블루투스 · 보청기가 있으면 앱이 그것을 고름.
       없으면 수화기(1.0.22 오너 '귀에 대는 게 기본') · 수화기도 없으면(태블릿) 그대로. 앱이 골랐던 기기가 빠지면 내 요청을 지워 처음 길로. 고른 뒤 2초 안에 실제 길이 안 바뀌면 한 번만 다시 – 그래도 안 되면 지금 길 그대로.
       안드로이드 12 아래는 웹뷰(크로미움)가 고르는 대로 둠 */
    static final int[] EXT = { AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO, 26 /* TYPE_BLE_HEADSET */, AudioDeviceInfo.TYPE_HEARING_AID };
    static boolean extType(int t) { for (int x : EXT) if (x == t) return true; return false; }
    static AudioDeviceInfo extPick(java.util.List<AudioDeviceInfo> l) {
        if (l == null) return null;
        for (int t : EXT) for (AudioDeviceInfo d : l) if (d.getType() == t) return d;
        return null;
    }
    private boolean autoExt;   // 이번 통화에서 앱이 스스로 바깥 기기를 골랐음
    static volatile String lastDevs = "", lastPick = "";   // 벨 점검: 지난 통화에서 고를 수 있던 기기 종류 · 앱이 고른 것 (이름 없음)
    private void autoRoute(final int tries) {
        if (!inCall || owner != this || picked || Build.VERSION.SDK_INT < 31) return;
        try {
            AudioManager a = am(); java.util.List<AudioDeviceInfo> l = a.getAvailableCommunicationDevices();
            lastDevs = kinds(l);
            AudioDeviceInfo d = extPick(l); final boolean ext = d != null;
            if (d == null) d = earOnly(l);   // 1.0.22 오너 12-31 '귀에 대는 게 기본': 바깥 기기가 없으면 수화기를 콕 집어 고름 · 수화기 없는 태블릿은 그대로
            if (d != null && tries == 1 && same(d.getType(), reqType)) { AudioDeviceInfo cur = curDev(); if (chkOn() || (cur != null && same(cur.getType(), reqType))) return; }
            if (d != null) {
                final boolean ok = setDev(d); final int want = d.getType(); autoExt = ext;
                if (ext) nearOff(); else nearOn();
                lastPick = kind(want) + (ok ? "" : " (거절됨)"); stage("고름 " + kind(want) + (ok ? "" : " 거절"));
                chkStart(want, false);
            } else if (autoExt) { autoExt = false; chkStop(); clearDev(); lastPick = "빠짐 → 처음 길"; stage("빠짐 → 처음 길"); nearOn(); }
            else { chkStop(); lastPick = "없음 (처음 길 그대로)"; }
        } catch (Exception e) { }
    }
    /* 1.0.23 사용자가 '스피커 아님'을 고른 길(이어폰 → 블루투스 → 보청기 → 수화기)도 같은 확인 일정으로 */
    private void userRoute() {
        route(false, true); nearSync();
        if (Build.VERSION.SDK_INT < 31) return;
        try { AudioDeviceInfo d = earPick(am().getAvailableCommunicationDevices()); if (d != null) { lastPick = kind(d.getType()) + " (사용자)"; stage("고름(사용자) " + kind(d.getType())); chkStart(d.getType(), true); } else chkStop(); } catch (Exception e) { }
    }
    /* 기기 요청은 모두 여기로 (시험이 세어 봄) */
    private int reqType = -1;   // 내가 마지막으로 고른 기기 종류 (지우면 -1)
    boolean setDev(AudioDeviceInfo d) { boolean ok = devSet(d); reqType = ok ? d.getType() : -1; return ok; }
    void clearDev() { reqType = -1; devClear(); }
    boolean devSet(AudioDeviceInfo d) { try { return am().setCommunicationDevice(d); } catch (Exception e) { return false; } }
    void devClear() { try { am().clearCommunicationDevice(); } catch (Exception e) { } }
    AudioDeviceInfo curDev() { try { return am().getCommunicationDevice(); } catch (Exception e) { return null; } }
    /* 1.0.23 (관리) 같은 기기인지는 종류로: 같은 버즈가 블루투스 SCO(7) 로 고르고 BLE(26) 로 돌아올 수 있음 */
    static boolean same(int a, int b) { return a >= 0 && b >= 0 && kind(a).equals(kind(b)); }
    /* 1.0.23 (관리) 휴대폰 일반 전화 중(보류 · MODE_IN_CALL · 통화 선별 4)에는 고르거나 지우지 않음 */
    boolean otherCall() { if (held) return true; try { int m = am().getMode(); return m == AudioManager.MODE_IN_CALL || m == 4; } catch (Exception e) { return false; } }
    /* 1.5초 점검보다 짧은 일반 전화도 끝난 뒤 다시 맞추게: 보이면 바로 held 를 켬 (메인 스레드에서만 – devRe · chkRun · comChanged) */
    private boolean phoneNow() { if (!otherCall()) return false; if (!held) holdCheck(); return true; }
    /* 다른 스레드의 cleanup 과 엇갈려 통화가 끝난 뒤에 고른 것이 남지 않게 */
    private void afterEnd() { if (!inCall && owner == null) { chkStop(); clearDev(); } }
    private void realign() {
        if (!inCall || owner != this) return;
        stage("일반 전화 끝 → 다시 맞춤");
        if (picked) { if (spk) { route(true, true); nearSync(); } else userRoute(); } else autoRoute(0);
    }

    /* 1.0.23 (관리): 고른 뒤 실제 길 확인 – 마지막 기기 변화 뒤 1 · 2.5 · 5 · 10초. 맞으면 멈춤.
       2.5초 · 5초에 틀리면 지우지 않고 한 번 더 고름 · 10초에도 틀리면 '(안 바뀜)'.
       새 기기 변화 · reroute · 스피커 버튼 · cleanup 이 앞 일정을 취소 */
    static final long[] CHK_MS = { 1000, 2500, 5000, 10000 };
    private int chkWant = -1, chkStep; private boolean chkUser; private long chkT0;
    private final Runnable chkR = this::chkRun;
    private void chkStart(int want, boolean user) {
        hh.removeCallbacks(chkR);
        chkWant = want; chkUser = user; chkStep = 0; chkT0 = android.os.SystemClock.uptimeMillis();
        hh.postAtTime(chkR, chkT0 + CHK_MS[0]);
    }
    void chkStop() { hh.removeCallbacks(chkR); chkWant = -1; }
    boolean chkOn() { return chkWant >= 0; }
    private boolean chkLive() { return inCall && owner == this && (chkUser ? picked && !spk : !picked); }
    private void chkRun() {
        if (chkWant < 0) return;
        if (!chkLive()) { chkStop(); afterEnd(); return; }
        if (phoneNow()) { stage("일반 전화 중 → 확인 멈춤"); chkStop(); return; }
        AudioDeviceInfo cur = curDev();
        if (cur != null && same(cur.getType(), chkWant)) { stage("실제 " + kind(chkWant) + " 맞음"); nearSync(); chkWant = -1; afterEnd(); return; }
        long at = CHK_MS[chkStep++];
        stage("실제 " + (cur == null ? "없음" : kind(cur.getType()))); nearSync();   // 관리: 수화기로 들리는 동안 귀에 대면 화면이 꺼지게 (1.0.22 처럼 빨리)
        if (at == 2500 || at == 5000) { AudioDeviceInfo d = devOf(chkWant); if (d != null) { boolean ok = setDev(d); stage("다시 고름" + (ok ? "" : " 거절")); } }   // 지우지 않음 (잘 들리던 버즈를 끊지 않게)
        if (chkStep < CHK_MS.length) hh.postAtTime(chkR, chkT0 + CHK_MS[chkStep]);
        else { lastPick = lastPick.replace(" (안 바뀜 · 지금 길 그대로)", "") + " (안 바뀜 · 지금 길 그대로)"; stage("안 바뀜"); nearSync(); chkWant = -1; }
        afterEnd();
    }
    private AudioDeviceInfo devOf(int type) {
        try { java.util.List<AudioDeviceInfo> l = am().getAvailableCommunicationDevices(); for (AudioDeviceInfo d : l) if (d.getType() == type) return d; for (AudioDeviceInfo d : l) if (same(d.getType(), type)) return d; } catch (Exception e) { }
        return null;
    }
    /* 1.0.23 (관리): 실제 길이 바뀔 때마다 기록 · 화면 끄기 맞춤만 (다시 고르지 않음 – 버즈를 빼서 폰으로 옮긴 소리를 버즈로 끌고 가지 않게) */
    private Object comCb;
    private void comWatch(boolean on) {
        if (Build.VERSION.SDK_INT < 31) return;
        try {
            if (comCb != null) { am().removeOnCommunicationDeviceChangedListener((AudioManager.OnCommunicationDeviceChangedListener) comCb); comCb = null; }
            if (!on) return;
            AudioManager.OnCommunicationDeviceChangedListener cb = this::comChanged;
            am().addOnCommunicationDeviceChangedListener(hh::post, cb); comCb = cb;
        } catch (Throwable e) { comCb = null; }
    }
    void comChanged(AudioDeviceInfo d) {
        if (!inCall || owner != this) return;
        stage("길 " + (d == null ? "없음" : kind(d.getType())));
        nearSync();
        if (phoneNow()) chkStop();   // 일반 전화가 길을 바꾼 것 – 끝난 뒤 holdCheck 가 한 번 다시 맞춤
        afterEnd();
    }
    /* 벨 점검: 지난 통화의 단계 기록 (시각 · 기기 종류 · 결과 · 실제 길 · 이름 없음) */
    static volatile String stages = ""; private static long stageT0;
    static void stageReset() { stageT0 = android.os.SystemClock.uptimeMillis(); stages = ""; }
    static void stage(String w) {
        String x = stages; if (x.length() > 700) return;
        stages = x + (x.isEmpty() ? "" : " · ") + String.format(java.util.Locale.ROOT, "%.1f", (android.os.SystemClock.uptimeMillis() - stageT0) / 1000.0) + "s " + w;
    }
    static AudioDeviceInfo earOnly(java.util.List<AudioDeviceInfo> l) { if (l != null) for (AudioDeviceInfo d : l) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE) return d; return null; }
    static String kinds(java.util.List<AudioDeviceInfo> l) {
        java.util.LinkedHashSet<String> k = new java.util.LinkedHashSet<>(); if (l != null) for (AudioDeviceInfo d : l) k.add(kind(d.getType()));
        return android.text.TextUtils.join(" ", k);
    }
    /* 지금 길이 바깥 기기(이어폰 · 블루투스 · 보청기)면 귀에 대도 화면을 끄지 않음 */
    private boolean extNow() {
        if (Build.VERSION.SDK_INT < 31) return false;
        try { AudioDeviceInfo d = am().getCommunicationDevice(); return d != null && extType(d.getType()); } catch (Exception e) { return false; }
    }
    private void nearSync() { if (spk || extNow()) nearOff(); else nearOn(); }

    /* 수화기로 들을 때 귀에 대면 화면을 꺼서 볼이 단추를 누르지 않게 */
    static final Object NEAR = new Object();
    private void nearOn() {
        synchronized (NEAR) { try {
            if (!inCall) return;   // 끊은 뒤에 잡히지 않게
            if (near == null) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm == null || !pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return;
                near = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "mnm:call"); near.setReferenceCounted(false);
            }
            if (!near.isHeld()) near.acquire(4 * 60 * 60 * 1000L);
        } catch (Exception e) { } }
    }
    private void nearOff() { synchronized (NEAR) { try { if (near != null && near.isHeld()) near.release(); } catch (Exception e) { } } }

    @Override
    protected void handleOnDestroy() {
        try { if (scr != null) getContext().unregisterReceiver(scr); } catch (Exception e) { }
        if (inst == this) inst = null;
        /* 1.0.19 통화 중에 화면이 없어짐(뒤로 가기·밀어 닫기) → 프로세스가 남아도 통화 모드·소리 차례·통화 기기·주기 점검이 남지 않게.
           새 화면이 이미 새 통화를 하고 있으면(owner 가 다른 플러그인) 그 통화는 건드리지 않음 */
        CallPlugin o = owner;
        if (o == this) cleanup(true);
        else { hh.removeCallbacks(holdTick); focusOff(); nearOff(); if (o == null) { try { getContext().stopService(new Intent(getContext(), CallService.class)); } catch (Exception e) { } modeFix(getContext()); } }
    }

    /* 12-27 다른 앱과 소리 나눠 쓰기:
       · 통화를 시작하면 음악·동영상 앱(유튜브·멜론 등)이 잠깐 멈추도록 소리 차례(오디오 포커스)를 받음, 끝나면 돌려줌
       · 통화 중에 휴대폰 전화·카톡 통화 등이 소리를 가져가면 'hold' 알림(on:true) → 웹이 내 마이크를 잠깐 끄고 상대에게 알림. 돌아오면 on:false + 통화 소리 설정을 다시 잡음 */
    private Object focusReq; private boolean held, lostFocus; private final android.os.Handler hh = new android.os.Handler(android.os.Looper.getMainLooper());
    private final AudioManager.OnAudioFocusChangeListener focusL = f -> { lostFocus = f == AudioManager.AUDIOFOCUS_LOSS || f == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT; holdCheck(); };
    private void focusOn() {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                android.media.AudioFocusRequest r = new android.media.AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(new android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build())
                    .setOnAudioFocusChangeListener(focusL, hh).setWillPauseWhenDucked(true).build();
                focusReq = r; am().requestAudioFocus(r);
            } else am().requestAudioFocus(focusL, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        } catch (Exception e) { }
        lostFocus = false;
    }
    private void focusOff() {
        try { if (Build.VERSION.SDK_INT >= 26 && focusReq != null) am().abandonAudioFocusRequest((android.media.AudioFocusRequest) focusReq); else am().abandonAudioFocus(focusL); } catch (Exception e) { }
        focusReq = null; lostFocus = false;
    }
    private final Runnable holdTick = new Runnable() { @Override public void run() { if (!inCall || owner != CallPlugin.this) return; holdCheck(); hh.postDelayed(this, 1500); } };
    private void holdWatch(boolean on) { hh.removeCallbacks(holdTick); if (on) { held = false; hh.postDelayed(holdTick, 1500); } else if (held) { held = false; notifyListeners("hold", new JSObject().put("on", false)); } }
    private void holdCheck() {
        if (!inCall || owner != this) return; int m; try { m = am().getMode(); } catch (Exception e) { return; }
        boolean h = holdBy(m, lostFocus, micTaken());
        if (h == held) return; held = h;
        if (!h) { synchronized (MODE) { if (!inCall || owner != this) { held = false; return; } try { am().setMode(AudioManager.MODE_IN_COMMUNICATION); modeMine = true; } catch (Exception e) { } } focusOn(); realign(); }   // 다른 통화가 끝남 → 통화 소리 다시 (우리 통화가 이미 끝났으면 다시 잡지 않음)
        notifyListeners("hold", new JSObject().put("on", h));
    }
    /* 1.0.20 hold 판단: 소리 차례를 잃은 것만으로는 멈추지 않음 – 웹뷰가 상대 목소리를 <audio> 로 내며 소리 차례를 따로 받아도
       같은 앱인데 LOSS 가 와서 '다른 전화'로 오인 → 내 마이크가 꺼져 상대가 못 들었음.
       멈춤 = 휴대폰 전화(MODE_IN_CALL) · 통화 선별(4) · 또는 소리 차례를 잃었고 다른 앱이 마이크를 가져가 내 녹음이 막힘(카톡 통화 등).
       다른 전화 벨만 울리는 동안(RINGTONE)은 멈추지 않음 */
    static boolean holdBy(int mode, boolean lostFocus, boolean micTaken) {
        if (mode == AudioManager.MODE_IN_CALL || mode == 4 /* MODE_CALL_SCREENING */) return true;
        if (mode == AudioManager.MODE_RINGTONE) return false;
        return lostFocus && micTaken;
    }
    /* 내 앱의 녹음(웹뷰 마이크)이 다른 앱 때문에 막혔는지 (안드로이드 10+)
       1.0.20 (관리 검토 12-31): getActiveRecordingConfigurations 는 기기 전체 녹음이라, 뒤에서 녹음기를 켠 다른 앱이 막힌 것까지 '내 마이크가 막힘'으로
       보면 hold 가 켜져 내 마이크를 끔 → 상대가 못 들음. 웹뷰 통화(WebRTC)의 녹음 소스는 VOICE_COMMUNICATION 이므로 그 녹음이 막힌 것만 셈 */
    boolean micTaken() {
        if (Build.VERSION.SDK_INT < 29) return false;
        try {
            java.util.List<android.media.AudioRecordingConfiguration> L = am().getActiveRecordingConfigurations();
            int[] src = new int[L.size()]; boolean[] sil = new boolean[L.size()];
            for (int i = 0; i < L.size(); i++) { src[i] = L.get(i).getClientAudioSource(); sil[i] = L.get(i).isClientSilenced(); }
            return oursSilenced(src, sil);
        } catch (Exception e) { }
        return false;
    }
    static boolean oursSilenced(int[] src, boolean[] sil) {
        for (int i = 0; i < src.length && i < sil.length; i++) if (sil[i] && src[i] == android.media.MediaRecorder.AudioSource.VOICE_COMMUNICATION) return true;
        return false;
    }
    @PluginMethod
    public void state(PluginCall call) { call.resolve(sound(new JSObject().put("other", RingService.otherCall(getContext())).put("hold", held).put("spk", spk))); }
}
