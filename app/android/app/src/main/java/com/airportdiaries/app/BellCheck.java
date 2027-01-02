package com.airportdiaries.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import java.text.SimpleDateFormat;
import java.util.Collections;
import java.util.Date;
import java.util.Locale;

/* 1.0.12 '벨 점검': 앱 아이콘을 길게 눌러 엶. 꺼진 앱 벨이 안 올 때 휴대폰 쪽 어디가 막혔는지 오너가 직접 봄
   보여 주는 것: 알림 허락 · 벨 알림 칸 · 절전 예외 · 화면 위 전화 허락 · 벨 주소 받음 여부와 시각 · 마지막 받은 신호와 처리. 주소 값·이름은 보이지 않음 */
final class BellCheck {
    private BellCheck() { }

    static void shortcut(Context c) {
        if (Build.VERSION.SDK_INT < 25) return;
        try {
            ShortcutManager sm = c.getSystemService(ShortcutManager.class); if (sm == null) return;
            Intent i = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).putExtra("mnmCheck", 1).putExtra("mnmK", RingService.key(c));
            ShortcutInfo s = new ShortcutInfo.Builder(c, "bell").setShortLabel("벨 점검").setLongLabel("전화 벨 점검").setIcon(Icon.createWithResource(c, R.mipmap.ic_launcher)).setIntent(i).build();
            sm.setDynamicShortcuts(Collections.singletonList(s));
        } catch (Throwable e) { }
    }

    static void maybe(Activity a, Intent i) {
        if (i != null && i.getIntExtra("mnmBench", 0) == 1) { i.removeExtra("mnmBench"); if (RingService.keyOk(a, i)) a.getWindow().getDecorView().postDelayed(() -> VideoBenchActivity.web(a), 600); return; }   // 1.0.26 동영상 견주기 2단계
        if (i == null || i.getIntExtra("mnmCheck", 0) != 1) return; if (!RingService.keyOk(a, i)) { i.removeExtra("mnmCheck"); return; }
        i.removeExtra("mnmCheck");
        a.getWindow().getDecorView().post(() -> {
            // 자료함 1.18.3: 받기까지 단계별 때 (Vault.callT() · 시각 · 단계 이름만, 개인 정보 없음)
            try {
                android.webkit.WebView w = a instanceof com.getcapacitor.BridgeActivity && ((com.getcapacitor.BridgeActivity) a).getBridge() != null ? ((com.getcapacitor.BridgeActivity) a).getBridge().getWebView() : null;
                /* 1.0.20 '마지막 통화 소리': 웹 전화가 남긴 마지막 보통 전화 기록(localStorage mnm-call-lg · 비공개 전화 없음)을 열 때 바로 읽어 요약 – 파일로 남기지 않음 */
                if (w != null) { read(a, w, "(function(){if(!/^https?:$/.test(location.protocol)||document.readyState==='loading')return '{\"w\":1}';var o={};try{o.t=window.Vault&&Vault.callT?Vault.callT():null}catch(e){}try{var j=JSON.parse(localStorage.getItem('mnm-call-lg')||'null');if(j&&j.lg){var a=j.lg.map(function(x){return x&&x[1]}).filter(function(x){return x&&typeof x==='object'}),rx=a.map(function(x){return +x.rx}).filter(function(n){return isFinite(n)&&n>=0}).sort(function(p,q){return p-q});var L=function(k){for(var i=a.length-1;i>=0;i--)if(a[i][k]!=null&&a[i][k]!=='')return a[i][k];return '-'};o.c=(j.day||'?')+' '+(j.dir||'?')+' · 전화 '+(j.v||'?')+' · 받은 소리 가운데 '+(rx.length?rx[rx.length>>1]:'-')+' / 최대 '+(rx.length?rx[rx.length-1]:'-')+' · 보낸 소리 '+(function(){var t=a.map(function(x){return x.tx}).filter(function(n){return typeof n==='number'&&isFinite(n)&&n>=0}).sort(function(p,q){return p-q});if(t.length)return '가운데 '+t[t.length>>1]+' / 최대 '+t[t.length-1];var l=L('tx');return l}())+' · 마이크 '+(function(){for(var i=0;i<a.length;i++)if('agc' in a[i]){var m=a[i],f=function(v){return v===''||v==null?'-':v};return 'agc '+f(m.agc)+' ec '+f(m.ec)+' ns '+f(m.ns)+' sr '+f(m.sr)+' ch '+f(m.ch)}return '-'}())+' · 음량 '+L('vol')+' · 미디어 음량 '+L('mv')+' · 통화 소리 수 '+L('uv')+' · 소리길 '+L('rt')+' · 멈춤 '+(a.some(function(x){return x.held})?'있음':'없음')}}catch(e){}return JSON.stringify(o)})()", 0); return; }
            } catch (Throwable e) { }
            show(a, null);
        });
    }

    private static String at(long t) { return t <= 0 ? "없음" : new SimpleDateFormat("M/d HH:mm:ss", Locale.KOREA).format(new Date(t)); }
    private static String rd(java.io.File f) { try { return f.isFile() ? new String(java.nio.file.Files.readAllBytes(f.toPath()), "UTF-8").trim() : ""; } catch (Throwable e) { return ""; } }
    private static String ok(boolean b) { return b ? "✔" : "✖"; }

    /* 1.0.20 (관리 대조): 꺼진 앱에서 벨 점검을 열면 onCreate 직후라 웹뷰가 아직 빈 문서 → 300ms 마다 최대 5초 다시 읽음.
       그래도 못 읽으면 '아직 못 읽음' (기록이 정말 없는 '없음'과 구분) · 화면이 닫혔으면 그만둠 · 창은 한 번만 */
    static void read(final Activity a, final android.webkit.WebView w, final String js, final int n) {
        if (a.isFinishing() || a.isDestroyed()) return;
        try {
            w.evaluateJavascript(js, v -> {
                if (a.isFinishing() || a.isDestroyed()) return;
                String ct = null, cl = null; boolean wait = false;
                try { String t = v == null ? null : new org.json.JSONTokener(v).nextValue().toString(); org.json.JSONObject o = new org.json.JSONObject(t);
                    wait = o.optInt("w", 0) == 1; ct = o.has("t") && !o.isNull("t") ? String.valueOf(o.get("t")) : null; cl = o.optString("c", null); } catch (Throwable e) { wait = true; }
                if (wait && n < 16) { w.postDelayed(() -> read(a, w, js, n + 1), 300); return; }
                show(a, ct, wait ? "아직 못 읽음 · 앱을 연 뒤 다시 눌러 주세요" : cl);
            });
        } catch (Throwable e) { show(a, null, "아직 못 읽음 · 앱을 연 뒤 다시 눌러 주세요"); }
    }
    static void show(Activity a) { show(a, null, null); }
    static void show(Activity a, String ct) { show(a, ct, null); }
    static void show(Activity a, String ct, String cl) {
        SharedPreferences sp = a.getSharedPreferences("mnm_call", Context.MODE_PRIVATE);
        NotificationManager nm = a.getSystemService(NotificationManager.class);
        boolean perm = Build.VERSION.SDK_INT < 33 || a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        boolean all = nm == null || nm.areNotificationsEnabled();
        String ch = "아직 안 만들어짐 (벨 시험을 누르면 만들어짐)";
        if (Build.VERSION.SDK_INT >= 26 && nm != null) { NotificationChannel c = nm.getNotificationChannel(RingService.CH); if (c != null) ch = c.getImportance() >= NotificationManager.IMPORTANCE_HIGH ? "✔ 켜짐" : c.getImportance() == NotificationManager.IMPORTANCE_NONE ? "✖ 꺼짐" : "△ 소리·팝업 약함"; }
        PowerManager pm = a.getSystemService(PowerManager.class);
        boolean bat = Build.VERSION.SDK_INT < 23 || (pm != null && pm.isIgnoringBatteryOptimizations(a.getPackageName()));
        boolean fs = Build.VERSION.SDK_INT < 34 || (nm != null && nm.canUseFullScreenIntent());
        String tok = RingService.token(a);
        boolean pushOk = RingService.pushOk;
        StringBuilder b = new StringBuilder();
        try { android.content.pm.PackageInfo pi = a.getPackageManager().getPackageInfo(a.getPackageName(), 0); b.append("앱 판: ").append(pi.versionName).append(" (").append(Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode).append(")\n"); } catch (Throwable e) { }   // 1.0.23 (관리) 옛 앱인지 바로 보이게
        b.append(ok(perm && all)).append(" 알림 허락\n");
        b.append("   전화 벨 알림 칸: ").append(ch).append('\n');
        b.append(ok(bat)).append(" 절전 예외 ").append(bat ? "" : "(권장: 제한 없음)").append('\n');
        try { int f = nm == null ? NotificationManager.INTERRUPTION_FILTER_ALL : nm.getCurrentInterruptionFilter(); boolean dnd = f != NotificationManager.INTERRUPTION_FILTER_ALL && f != NotificationManager.INTERRUPTION_FILTER_UNKNOWN; b.append(ok(!dnd)).append(" 방해 금지 모드 ").append(dnd ? "(켜져 있어요 · 벨이 안 울릴 수 있어요 → 설정에서 말앤말 시험 전화를 예외로)" : "꺼짐").append('\n'); } catch (Throwable e) { }   // 12-27
        b.append(ok(fs)).append(" 잠긴 화면에 전화 띄우기 ").append(fs ? "" : "(꺼져 있으면 잠긴 화면에 받기 화면이 안 떠요 → 아래 '전화 화면 허용')").append('\n');
        b.append(ok(!tok.isEmpty())).append(" 벨 주소 받음 ").append(tok.isEmpty() ? "" : "(" + tok.length() + "자)").append('\n');
        b.append("   앱이 주소를 서버에 건넨 마지막 때: ").append(at(RingService.pushAt)).append(pushOk ? "" : RingService.pushAt > 0 ? " · 실패 " + RingService.pushErr : "").append('\n');
        b.append("   주소가 새로 바뀐 때: ").append(at(RingService.tokAt)).append('\n');
        b.append("마지막 받은 신호: ").append(at(RingService.rxAt));
        if (RingService.rxAt > 0) b.append(" · ").append(RingService.rxT).append(" → ").append(RingService.rxDid);
        b.append("\n마지막 새 글 신호: ").append(at(RingService.mxAt));
        if (RingService.mxAt > 0) b.append(" → ").append(RingService.mxDid);
        if (Build.VERSION.SDK_INT >= 26 && nm != null) { NotificationChannel m = nm.getNotificationChannel(RingService.CHM); if (m != null && m.getImportance() == NotificationManager.IMPORTANCE_NONE) b.append("\n✖ 새 글 알림 칸이 꺼져 있어요"); }
        try {   // 실시간 갱신 상태: 지금 쓰는 웹 판 · 다음에 열 때 바뀔 판 · 되돌린 판
            java.io.File L = new java.io.File(a.getFilesDir(), "live");
            String act = rd(new java.io.File(L, "active")), nx = rd(new java.io.File(L, "next")), bd = rd(new java.io.File(L, "bad"));
            b.append("\n웹 판: ").append(act.isEmpty() ? "앱에 든 판" : act);
            if (!nx.isEmpty() && !nx.equals(act)) b.append(" · 다음에 열 때 ").append(nx.equals("-") ? "앱에 든 판" : nx);
            if (!bd.isEmpty()) b.append(" · 되돌린 판 ").append(bd.replace('\n', ','));
            String ls = rd(new java.io.File(L, "last"));   // 1.0.16 store.js 가 남긴 마지막 확인 결과 (시각 · ok/skip/err)
            b.append("\n   마지막 새 판 확인: ").append(ls.isEmpty() ? "없음" : ls.replace('\n', ' '));
        } catch (Throwable e) { }
        b.append("\n마지막 통화 소리: ").append(cl == null || cl.isEmpty() ? "없음" : cl);   // 1.0.20
        try {   // 1.0.21 통화 기기 (종류만 · 이름 없음): 지금 고를 수 있는 것 · 지난 통화에서 앱이 고른 것
            if (Build.VERSION.SDK_INT >= 31) { android.media.AudioManager am = (android.media.AudioManager) a.getApplicationContext().getSystemService(android.content.Context.AUDIO_SERVICE);
                b.append("\n통화 기기 (지금): ").append(CallPlugin.kinds(am.getAvailableCommunicationDevices())); }
            if (!CallPlugin.lastPick.isEmpty()) b.append("\n지난 통화 기기: ").append(CallPlugin.lastDevs).append(" → ").append(CallPlugin.lastPick);
            if (!CallPlugin.stages.isEmpty()) b.append("\n   단계: ").append(CallPlugin.stages);   // 1.0.23
            if (!AudioSnap.last.isEmpty()) b.append("\n   소리 (시작 6초 뒤): ").append(AudioSnap.last);   // 1.0.25 (관리) 녹음 원 · 기기 AEC/NS · 재생 용도
        } catch (Throwable e) { }
        if (ct != null && !ct.isEmpty() && !"null".equals(ct)) { String t = ct.length() > 900 ? ct.substring(0, 900) + "…" : ct; b.append("\n받기까지 단계별 때: ").append(t); }
        b.append("\n\n([닫기]를 길게 누르면 동영상 견주기)");   // 1.0.26
        b.append("\n\n받은 신호가 '없음'이면 서버에서 휴대폰까지 오지 않은 것이고, 있는데 울리지 않았으면 휴대폰 설정 문제예요.");
        final AlertDialog dlg = new AlertDialog.Builder(a).setTitle("전화 벨 점검 (" + Build.MANUFACTURER + " · 안드로이드 " + Build.VERSION.RELEASE + ")").setMessage(b.toString())
            .setPositiveButton("벨 시험 (5초)", (d, w) -> RingService.ring(a, "", 5000))
            .setNeutralButton(fs ? "알림 설정" : "전화 화면 허용", (d, w) -> {
                try {
                    Intent i = !fs ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:" + a.getPackageName()))
                        : Build.VERSION.SDK_INT >= 26 ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, a.getPackageName())
                        : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + a.getPackageName()));
                    a.startActivity(i);
                } catch (Throwable e) { }
            })
            .setNegativeButton("닫기", null).create();
        dlg.setOnShowListener(x -> { try { dlg.getButton(AlertDialog.BUTTON_NEGATIVE).setOnLongClickListener(v -> { dlg.dismiss(); a.startActivity(new Intent(a, VideoBenchActivity.class)); return true; }); } catch (Throwable e) { } });   // 1.0.26 숨은 줄: 동영상 견주기
        dlg.show();
    }
}
