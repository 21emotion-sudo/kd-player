package com.airportdiaries.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;

/* 1.0.12 걸려 온 전화 받기 화면 (가벼운 네이티브 화면). 꺼진/잠긴 화면에서 벨 알림의 전체 화면으로 바로 뜸
   [받기] → (잠금이면 풀기) → 말앤말을 mnmCall=1 로 열어 웹이 통화 화면을 띄움 · [닫기] → 벨만 끔 (상대에게는 '못 받은 전화')
   상대가 끊거나(bye) 벨 시간이 지나면 저절로 닫힘. 이름·내용은 오지 않으므로 보이지 않음 */
public class IncomingActivity extends Activity {
    static volatile IncomingActivity cur;
    private final Handler h = new Handler(Looper.getMainLooper());

    static volatile boolean lastSec; static volatile String lastName = ""; static volatile android.graphics.Bitmap lastPic; static volatile String lastFor = "";   // 1.0.22 lastFor: 위 이름 · 사진이 어느 전화(id) 것인지 – 받기 화면 없이 위쪽 알림에서 받은 때 앞 전화 이름이 나오지 않게   // 이번 전화의 건 사람 (서버 답) · 새 전화가 오면 지움
    static void close() { IncomingActivity a = cur; if (a != null) a.runOnUiThread(a::finish); }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);   // 보안 점검: 받기 화면은 화면 캡처 · 최근 앱 미리보기에 안 담김
        cur = this;
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // 시스템 막대 뒤까지 그림 (막대는 투명 · 밝은 아이콘)
        getWindow().setStatusBarColor(Color.TRANSPARENT); getWindow().setNavigationBarColor(Color.TRANSPARENT);
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        try { androidx.core.view.WindowInsetsControllerCompat w = androidx.core.view.WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()); w.setAppearanceLightStatusBars(false); w.setAppearanceLightNavigationBars(false); } catch (Exception e) { }
        IncomingView v = new IncomingView(this, getString(R.string.app_name), new IncomingView.Act() {
            @Override public void no() { decline(); }
            @Override public void yes() { answer(); }
        });
        // 화면 읽기(TalkBack)에서도 받기·닫기
        androidx.core.view.ViewCompat.addAccessibilityAction(v, "받기", (vv, a) -> { answer(); return true; });
        androidx.core.view.ViewCompat.addAccessibilityAction(v, "거절", (vv, a) -> { decline(); return true; });
        lastName = ""; lastPic = null; lastSec = false; lastFor = "";
        setContentView(v);
        photo(v, getIntent().getStringExtra("id"));
        long ms = getIntent().getLongExtra("ms", 45000);
        h.postDelayed(this::finish, Math.max(5000, ms));
    }

    /* 건 사람 사진: 웹이 맡겨 둔 주소·열쇠로 서버에 물음 (받는 본인 · 벨이 울리는 동안만 서버가 답) · 1.5초 넘거나 없으면 사람 그림 그대로 */
    private void photo(IncomingView v, String id) {
        fetch(this, id, (b, nm40, sec1) -> { if (isFinishing()) return; if (sec1) v.setPriv(true); if (b != null) v.setPhoto(b); if (!nm40.isEmpty()) v.setName(nm40); });
    }
    interface Got { void got(android.graphics.Bitmap b, String nm40, boolean sec); }
    /* 1.0.22 받기 화면과 '연결하는 중' 덮개(MainActivity)가 함께 씀: 서버에서 건 사람 이름 · 사진을 받아 last* 에 두고, 늦게 와도 덮개에 넣음 */
    static void fetch(android.content.Context cx, String id, Got g) {
        android.content.SharedPreferences sp = cx.getSharedPreferences("mnm_call", MODE_PRIVATE);
        final String u = sp.getString("picUrl", ""), t = sp.getString("picTok", "");
        if (id == null || id.isEmpty() || !id.matches("[A-Za-z0-9_-]{4,64}") || u.isEmpty() || t.isEmpty()) return;
        new Thread(() -> {
            java.net.HttpURLConnection c = null;
            try {
                c = (java.net.HttpURLConnection) new java.net.URL(u.replace("{id}", id)).openConnection();
                c.setConnectTimeout(1500); c.setReadTimeout(1500); c.setRequestProperty("Authorization", "Bearer " + t); c.setInstanceFollowRedirects(false);
                if (c.getResponseCode() != 200) return;
                String ct = String.valueOf(c.getContentType());
                java.io.InputStream in = c.getInputStream(); java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) { o.write(buf, 0, n); if (o.size() > 400 * 1024) return; }
                byte[] img = null; String nm = null; boolean sec = false;
                if (ct.startsWith("image/")) img = o.toByteArray();
                else if (ct.startsWith("application/json")) {   // { name, pic: base64 그림 } (둘 다 없어도 됨)
                    org.json.JSONObject j = new org.json.JSONObject(o.toString("UTF-8"));
                    nm = j.optString("name", ""); String pc = j.optString("pic", ""); sec = j.optBoolean("sec", false);
                    if (pc.startsWith("data:")) pc = pc.substring(pc.indexOf(',') + 1);
                    if (!pc.isEmpty()) img = android.util.Base64.decode(pc, android.util.Base64.DEFAULT);
                }
                final android.graphics.Bitmap b = img == null ? null : android.graphics.BitmapFactory.decodeByteArray(img, 0, img.length);
                final String fn = nm == null ? "" : nm.replaceAll("[\\p{Cntrl}]", "").trim();
                final String nm40 = sec && fn.isEmpty() ? "보안 대화방" : fn.length() > 40 ? fn.substring(0, 40) : fn;   /* 1.0.20: sec 이어도 서버가 이름을 주면 그 이름(서버가 비공개 전화를 '비공개 전화'로 줄 때 대비 · 관리 12-31) */   /* 서버 1.9.3: 보안방은 {sec:true, name:"", pic:""} → 이름 자리에 '보안 대화방' · 얼굴 없음 */ final boolean sec1 = sec; lastSec = sec; if (b != null) lastPic = b; if (!nm40.isEmpty()) lastName = nm40;   // 받은 뒤 '연결하는 중' 덮개에도 씀
                lastFor = id;
                new Handler(Looper.getMainLooper()).post(() -> { if (g != null) g.got(b, nm40, sec1); MainActivity.coverUpdate(); });
            } catch (Exception e) { } finally { if (c != null) c.disconnect(); }
        }).start();
    }

    /* 거절: 벨을 끄고, 웹이 맡겨 둔 주소로 서버에 '거절' 을 알림 → 건 사람 화면에 '지금은 받을 수 없어요' */
    private void decline() { RingService.quietUntil = System.currentTimeMillis() + 12000;   /* 1.0.19 거절 뒤 다시 걸면 울리게 (45초 → 12초 · 늦게 온 같은 신호는 막음) */ rejPost(this, getIntent().getStringExtra("id"), null); RingService.cancel(this); finish(); }

    /* 거절을 서버에 알림 (웹이 맡겨 둔 rej 주소 · 기기 열쇠) — 받기 화면 [거절] · 알림 줄 [닫기] 공통. done 은 끝나면 부름 (없어도 됨) */
    static void rejPost(android.content.Context cx, final String id, final Runnable done) { rejSend(cx, id, "POST", done); }

    /* 1.0.19 다른 통화 중(휴대폰 일반 전화 등)에 벨이 오면 같은 rej 주소로 PUT → 건 사람 화면에 '통화 중' (POST 는 거절이라 쓰지 않음).
       같은 id 최대 2번: 첫 PUT 이 2xx(204) 이거나 인터넷 오류였고, 5초 뒤에도 그 전화의 벨이 살아 있고(끊김·거절·시간 지남 아님)
       여전히 다른 통화 중일 때만 한 번 더 (건 쪽 연결이 잠깐 끊겼을 때 대비 · 관리 12-30). 404 등은 다시 안 부름.
       실패해도 조용히 넘김 · 알림은 그대로 · 주소·열쇠는 기록에 안 남김 */
    private static volatile String busyId = "";
    static volatile long busyGapMs = 5000;
    static void busyPut(final android.content.Context cx, final String id) {
        if (id == null || id.isEmpty() || id.equals(busyId)) return;
        busyId = id;
        final android.content.Context ac = cx.getApplicationContext() != null ? cx.getApplicationContext() : cx;
        rejSend(ac, id, "PUT", null, code -> {
            if (!(code < 0 || (code >= 200 && code < 300))) return;
            try { Thread.sleep(busyGapMs); } catch (InterruptedException e) { return; }
            if (id.equals(RingService.lastId) && System.currentTimeMillis() < RingService.ringEnd && RingService.otherCall(ac)) rejSend(ac, id, "PUT", null, null);
        });
    }

    interface Code { void got(int code); }   // 응답 번호 (-1 = 인터넷 오류) · 뒤쪽 스레드에서 부름
    private static void rejSend(android.content.Context cx, final String id, final String method, final Runnable done) { rejSend(cx, id, method, done, null); }
    private static void rejSend(android.content.Context cx, final String id, final String method, final Runnable done, final Code then) {
        android.content.SharedPreferences sp = cx.getSharedPreferences("mnm_call", MODE_PRIVATE);
        final String u = sp.getString("rejUrl", ""), t = sp.getString("picTok", "");
        if (id == null || !id.matches("[A-Za-z0-9_-]{4,64}") || u.isEmpty() || t.isEmpty()) { if (done != null) done.run(); return; }
        new Thread(() -> {
            java.net.HttpURLConnection c = null; int code = -1;
            try {
                c = (java.net.HttpURLConnection) new java.net.URL(u.replace("{id}", id)).openConnection();
                c.setConnectTimeout(4000); c.setReadTimeout(4000); c.setRequestMethod(method); c.setDoOutput(true); c.setInstanceFollowRedirects(false);
                c.setRequestProperty("Authorization", "Bearer " + t); c.setRequestProperty("Content-Type", "application/json");
                byte[] body = ("{\"id\":\"" + id + "\"}").getBytes("UTF-8"); c.setFixedLengthStreamingMode(body.length);   // 끊겨도 몰래 다시 보내지 않게 (보낸 횟수를 정확히)
                c.getOutputStream().write(body); code = c.getResponseCode();
            } catch (Exception e) { code = -1; } finally { if (c != null) c.disconnect(); if (done != null) done.run(); }
            if (then != null) try { then.got(code); } catch (Exception e) { }
        }).start();
    }

    private void answer() {
        RingService.cancel0(this);   // 벨만 끔 (이 화면은 잠금 풀기 뒤에 닫음)
        CallPlugin.preFocus(this);   // 1.0.22 받기를 민 순간부터 다른 앱 소리(유튜브 등) 멈춤
        RingService.quietUntil = System.currentTimeMillis() + 45000; CallPlugin.ansAt = System.currentTimeMillis(); String aid = getIntent().getStringExtra("id"); CallPlugin.ansId = aid == null ? "" : aid;   // 웹이 다시 묻지 않고 바로 받게
        final Intent open = new Intent(this, MainActivity.class).putExtra("mnmCall", 1).putExtra("mnmK", RingService.key(this)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        /* 잠금을 풀지 않고 바로: 말앤말이 잠금 화면 위에 '연결하는 중' 덮개 → 통화 화면만 띄움. 통화가 끝나면 다시 잠금 화면 뒤로 (MainActivity.lockDone) */
        startActivity(open); finish();
    }

    @Override
    protected void onDestroy() { h.removeCallbacksAndMessages(null); if (cur == this) cur = null; super.onDestroy(); }
}
