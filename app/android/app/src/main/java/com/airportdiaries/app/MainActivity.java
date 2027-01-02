package com.airportdiaries.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ProcessedRoute;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private volatile File liveDir;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 앱 실시간 갱신: 받은 웹 파일이 있으면 그것을, 없으면 앱에 든 파일을 보여 줌 (LiveLayer · native/live.js)
        try { android.content.pm.PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0); LiveLayer.build = String.valueOf(Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode); } catch (Exception e) { }   // 1.0.17 앱이 바뀌면 받은 웹 판 버림
        try (java.io.InputStream in = getAssets().open("public/live-base.json")) { java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(); byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) bo.write(b, 0, n); LiveLayer.baseAt = new org.json.JSONObject(bo.toString("UTF-8")).optLong("at", 0); } catch (Exception e) { }
        final File files = getFilesDir();
        bridgeBuilder.setRouteProcessor((basePath, path) -> {
            if ("/index.html".equals(path)) { liveDir = LiveLayer.prepare(files); RingService.web = false; RingService.webAck = false; MainActivity a0 = cur; if (a0 != null && a0.lockCall && CallPlugin.inCall) a0.runOnUiThread(a0::lockDone); CallPlugin cp = CallPlugin.owner != null ? CallPlugin.owner : CallPlugin.inst; if (CallPlugin.inCall && cp != null) new android.os.Handler(android.os.Looper.getMainLooper()).post(cp::cleanup); }   /* 1.0.19 통화 중 화면이 새로 열리면 통화 표시가 남아 뒤의 전화를 다 넘기던 것 */   // 잠금 화면 위 통화 중 페이지가 새로 열리면(통화 화면이 사라짐) 바로 잠금 뒤로   // 페이지를 열 때마다 새 판 반영 · 웹이 다시 알릴 때까지 휴대폰이 벨을 맡음
            ProcessedRoute r = new ProcessedRoute();
            File f = LiveLayer.fileFor(liveDir, path);
            if (f != null) {
                r.setPath(f.getAbsolutePath());
                r.setAsset(false);
                r.setIgnoreAssetPath(true);
            } else {
                r.setPath(basePath + path);
                r.setAsset(true);
                r.setIgnoreAssetPath(false);
            }
            return r;
        });
        registerPlugin(SttPlugin.class);   // 휴대폰 음성 인식 (native/stt.js)
        registerPlugin(IntentLinkPlugin.class);   // 카카오톡 등 다른 앱 열기 (intent:// · kakaolink://) – 1.0.6
        registerPlugin(VaultKeyPlugin.class);   // 비밀 자료함: 방 열쇠를 보안 칩 열쇠로 잠금 (native/vaultkey.js) – 1.0.7
        registerPlugin(CallPlugin.class);   // 1:1 음성 통화: 통화 중 알림 · 스피커 · 귀에 대면 화면 끄기 (lib/vault-call.js) – 1.0.12
        registerPlugin(ScreenPlugin.class);   // 대화방·자료함이 열려 있는 동안 화면 캡처·최근 앱 미리보기 막기 – 1.0.17
        registerPlugin(BackupPlugin.class);   // 설정 › 휴대폰 백업 켜기/끄기 (기본 꺼짐 · MnmBackupAgent) – 1.0.15
        registerPlugin(GoogleLoginPlugin.class);   // 1.0.19 구글로 로그인 (안드로이드만 · 웹이 isPluginAvailable 로 단추를 보임)
        registerPlugin(VideoPlugin.class);   // 1.0.26 공유 동영상을 휴대폰 칩으로 줄이기 (VideoShrink · 관리 01-02)
        registerPlugin(SharePlugin.class);   // 1.0.24 기능개선 35: 다른 앱의 공유로 받은 것 (ShareActivity · ShareBox)
        registerPlugin(VaultBioPlugin.class);   // 비밀 자료함: 지문·얼굴이 있어야 풀리는 열쇠 (KDP_VKEY.bio) – 1.0.8
        super.onCreate(savedInstanceState);
        /* 1.0.20 마이크 허락 창이 떠 있는 동안 두 번째 요청 · 빈 결과를 허락으로 세던 것 (Capacitor 8.7.1) → MnmChrome · PermGate */
        try { final MnmChrome[] ch = new MnmChrome[1];
            androidx.activity.result.ActivityResultLauncher<String[]> ask = registerForActivityResult(new androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions(), m -> { if (ch[0] != null) ch[0].gate.done(); });
            ch[0] = new MnmChrome(bridge, ask); bridge.getWebView().setWebChromeClient(ch[0]); } catch (Exception e) { }
        try { bridge.getWebView().setBackgroundColor(androidx.core.content.ContextCompat.getColor(this, R.color.splash_bg)); } catch (Exception e) { }   // 1.0.20 다크 모드에서 시작 화면과 웹 화면 사이 밝은 번쩍임 막기 (밝게 #F6F7F9 / 어둡게 #111D2D)
        if (wake(getIntent())) CallPlugin.pendingCall = true;   // 꺼진 앱을 벨로 켬 → 웹이 push() 로 알아감
        if (msgTap(getIntent())) CallPlugin.pendingMsg = true;   // 새 글 알림을 눌러 켬 → push() 답 msg:1
        BellCheck.shortcut(this); BellCheck.maybe(this, getIntent());   // 앱 아이콘 길게 누르기 → '벨 점검'
        fitBars();
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {   // 잠금 화면 위 통화 중에는 뒤로 가기로 앱 안을 못 보게
            @Override public void handleOnBackPressed() {
                if (lockCall && locked()) return;
                setEnabled(false); getOnBackPressedDispatcher().onBackPressed(); setEnabled(true);
            }
        });
    }

    @Override
    public void onStop() { super.onStop(); if (lockCall && !CallPlugin.inCall) lockDone(); }

    /* 1.0.12 화면을 시스템 막대(위 상태줄 · 아래 단추줄) 밖에만 그림.
       안드로이드 15+ 는 앱을 막대 밑까지 그리게 하고, Capacitor 는 WebView 140+ 에서 viewport-fit=cover 면 막대 높이를 웹(env(safe-area-*))에 넘김
       → 웹 쪽에서 아래 여백을 안 둔 곳(재생 막대 등)이 단추줄 밑에 깔림. 여기서 막대·키보드 높이만큼 띄우고 웹에는 0 을 넘겨 겹침도 이중 여백도 없게 함 */
    private void fitBars() {
        final android.view.View root = getWindow().getDecorView();
        try { root.setBackgroundColor(0xFFFAE6D9); } catch (Exception e) { }
        try { androidx.core.view.WindowInsetsControllerCompat w = androidx.core.view.WindowCompat.getInsetsController(getWindow(), root); w.setAppearanceLightStatusBars(true); w.setAppearanceLightNavigationBars(true); } catch (Exception e) { }
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(root, (v, ins) -> {
            int bars = androidx.core.view.WindowInsetsCompat.Type.systemBars() | androidx.core.view.WindowInsetsCompat.Type.displayCutout(), ime = androidx.core.view.WindowInsetsCompat.Type.ime();
            androidx.core.graphics.Insets s = ins.getInsets(bars), k = ins.getInsets(ime);
            boolean kb = ins.isVisible(ime);
            v.setPadding(s.left, s.top, s.right, kb ? Math.max(k.bottom, s.bottom) : s.bottom);
            return new androidx.core.view.WindowInsetsCompat.Builder(ins)
                .setInsets(bars, androidx.core.graphics.Insets.NONE)
                .setInsets(ime, androidx.core.graphics.Insets.NONE).setVisible(ime, false).build();
        });
        root.post(root::requestApplyInsets);
    }

    /* 1.0.12 걸려 온 전화 벨을 눌러 열었으면 잠금 화면 위로 켜고 벨을 멈춤 (통화 화면은 웹이 띄움) */
    private boolean wake(Intent i) {
        if (i == null || i.getIntExtra("mnmCall", 0) != 1) return false; if (!RingService.keyOk(this, i)) { i.removeExtra("mnmCall"); return false; }   // 보안 점검: 다른 앱이 보낸 것은 따르지 않음
        i.removeExtra("mnmCall");
        CallPlugin.ansFrom(i);   // 1.0.22 위쪽 알림 [받기] (keyOk 통과 뒤에만)
        RingService.quietUntil = System.currentTimeMillis() + 45000; RingService.cancel(this);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        CallPlugin.preFocus(this);   // 1.0.22 위쪽 알림 [받기] 도 그 순간부터 다른 앱 소리 멈춤
        lockCall = true; cur = this; showCover();
        final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
        h.postDelayed(() -> { if (CallPlugin.inCall) return; RingService.quietUntil = Math.min(RingService.quietUntil, System.currentTimeMillis() + 2000);   /* 1.0.19 벨을 눌렀는데 통화가 시작 안 됐으면 조용한 시간 끝냄 */ CallPlugin.preRelease(this); if (locked()) lockDone(); else hideCover(); }, 20000);   // 20초 안에 통화가 시작되지 않으면: 잠겨 있으면 잠금 화면으로 돌아감(풀면 앱의 받기 화면) · 아니면 덮개만 걷음
        return true;
    }

    @Override
    protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); BellCheck.maybe(this, intent); if (msgTap(intent)) { CallPlugin p = CallPlugin.inst; if (p != null) p.msgTapped(); else CallPlugin.pendingMsg = true; } if (wake(intent)) { CallPlugin p = CallPlugin.inst; if (p != null && p.ready) p.ringTapped(); else CallPlugin.pendingCall = true; } }

    /* 새 글 알림이 남아 있을 때 앱 아이콘으로 열어도 대화방으로 (알림을 누른 것과 같게) */
    private void unreadOpen() {
        if (getSharedPreferences("mnm_call", MODE_PRIVATE).getInt("mxN", 0) <= 0) return;
        CallPlugin p = CallPlugin.inst; if (p != null && p.ready) p.msgTapped(); else CallPlugin.pendingMsg = true;
    }

    /* 1.0.12 잠금 화면 위 통화: [받기] 로 연 동안만 잠금 화면 위에 뜸. 통화가 끝나면(또는 시작 안 되면) 다시 잠금 뒤로 — 잠긴 휴대폰으로 앱 안을 볼 수 없게 */
    static volatile MainActivity cur; private boolean lockCall; private IncomingView cover;
    private boolean locked() { android.app.KeyguardManager km = getSystemService(android.app.KeyguardManager.class); return km != null && km.isKeyguardLocked(); }
    void lockDone() {
        if (!lockCall) return; lockCall = false; hideCover();
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(false); setTurnScreenOn(false); }
    }
    static void callBegin() { MainActivity a = cur; if (a != null) a.runOnUiThread(a::hideCover); }
    static void callEnd() { MainActivity a = cur; if (a != null) a.runOnUiThread(a::lockDone); }
    private void showCover() {
        if (cover != null) return;
        cover = new IncomingView(this, getString(R.string.app_name), new IncomingView.Act() { @Override public void no() { if (!locked()) hideCover(); } @Override public void yes() { } });
        /* 1.0.22 이번 전화의 이름 · 사진만 씀(받기 화면 없이 위쪽 알림에서 받으면 받기 화면이 안 받아 둠 → 여기서 받음 · 늦게 와도 coverUpdate) */
        String id = RingService.lastId == null ? "" : RingService.lastId;
        if (!id.isEmpty() && id.equals(IncomingActivity.lastFor)) coverFill(); else if (!id.isEmpty()) IncomingActivity.fetch(this, id, null);
        cover.connecting();
        ((android.view.ViewGroup) getWindow().getDecorView()).addView(cover, new android.view.ViewGroup.LayoutParams(-1, -1));
    }
    private void coverFill() {
        if (cover == null) return;
        String n = IncomingActivity.lastName; if (n != null && !n.isEmpty()) cover.setName(n); if (IncomingActivity.lastPic != null) cover.setPhoto(IncomingActivity.lastPic); if (IncomingActivity.lastSec) cover.setPriv(true);
    }
    static void coverUpdate() { MainActivity a = cur; if (a != null) a.runOnUiThread(() -> { String id = RingService.lastId; if (id != null && id.equals(IncomingActivity.lastFor)) a.coverFill(); }); }
    private void hideCover() { if (cover == null) return; try { ((android.view.ViewGroup) cover.getParent()).removeView(cover); } catch (Exception e) { } cover = null; }

    private boolean msgTap(Intent i) { if (i == null || i.getIntExtra("mnmMsg", 0) != 1) return false; if (!RingService.keyOk(this, i)) { i.removeExtra("mnmMsg"); return false; } i.removeExtra("mnmMsg"); RingService.msgClear(this); return true; }

    @Override
    public void onResume() { super.onResume(); top = this;
        if (!lockCall && Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(false); setTurnScreenOn(false); }   // [받기] 로 연 때가 아니면 잠금 화면 위에 뜨지 않음
        if (!countsAsFront(lockCall, locked())) return;   // 잠긴 채 잠깐 깨어난 것(받기 화면 뒤): 앱을 보고 있는 것으로 치지 않음 (잠금이 풀리면 unlockCheck 가 되살림)
        frontOn(); }
    private void frontOn() { RingService.front = true; unreadOpen(); RingService.msgClear(this); CallPlugin p = CallPlugin.inst; if (p != null) p.fgSet(true); }

    /* 1.0.20 (삼성 제보: 앱을 보고 있는데 상대에게 '8분 전 접속'): 잠긴 채 onResume 이 먼저 오고 잠금이 나중에 풀리면
       front 가 false 로 남고, 잠금 풀림 알림(USER_PRESENT)도 front 일 때만 앞으로 쳐서 hidden 흉내가 영영 안 풀렸음
       → 이 화면이 정말 앞(resumed)이고 잠금이 풀렸으면 그때 앞으로 침. 잠긴 채 잠깐 깬 것은 지금처럼 앞으로 치지 않음 */
    static volatile MainActivity top;   // 지금 resumed 인 화면 (onPause 에서 지움)
    void unlockCheck() { if (revive(top == this, isFinishing(), RingService.front, locked())) frontOn(); }
    static boolean revive(boolean isTop, boolean finishing, boolean front, boolean locked) { return isTop && !finishing && !front && !locked; }
    static boolean countsAsFront(boolean lockCall, boolean locked) { return lockCall || !locked; }   // onResume 에서 앞으로 칠지
    static void unlocked() { MainActivity a = top; if (a != null) a.unlockCheck(); }
    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) unlockCheck(); }   // 얼굴·지문으로 풀 때 USER_PRESENT 가 늦는 기기 대비

    @Override
    public void onPause() { if (top == this) top = null; RingService.front = false; CallPlugin p = CallPlugin.inst; if (p != null) p.fgSet(false); super.onPause(); }
}
