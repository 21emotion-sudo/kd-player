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
        final File files = getFilesDir();
        bridgeBuilder.setRouteProcessor((basePath, path) -> {
            if ("/index.html".equals(path)) { liveDir = LiveLayer.prepare(files); RingService.web = false; }   // 페이지를 열 때마다 새 판 반영 · 웹이 다시 알릴 때까지 휴대폰이 벨을 맡음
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
        registerPlugin(VaultBioPlugin.class);   // 비밀 자료함: 지문·얼굴이 있어야 풀리는 열쇠 (KDP_VKEY.bio) – 1.0.8
        super.onCreate(savedInstanceState);
        if (wake(getIntent())) CallPlugin.pendingCall = true;   // 꺼진 앱을 벨로 켬 → 웹이 push() 로 알아감
        if (msgTap(getIntent())) CallPlugin.pendingMsg = true;   // 새 글 알림을 눌러 켬 → push() 답 msg:1
        BellCheck.shortcut(this); BellCheck.maybe(this, getIntent());   // 앱 아이콘 길게 누르기 → '벨 점검'
    }

    /* 1.0.12 걸려 온 전화 벨을 눌러 열었으면 잠금 화면 위로 켜고 벨을 멈춤 (통화 화면은 웹이 띄움) */
    private boolean wake(Intent i) {
        if (i == null || i.getIntExtra("mnmCall", 0) != 1) return false;
        i.removeExtra("mnmCall");
        RingService.cancel(this);
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        return true;
    }

    @Override
    protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); BellCheck.maybe(this, intent); if (msgTap(intent)) { CallPlugin p = CallPlugin.inst; if (p != null) p.msgTapped(); else CallPlugin.pendingMsg = true; } if (wake(intent)) { CallPlugin p = CallPlugin.inst; if (p != null) p.ringTapped(); else CallPlugin.pendingCall = true; } }

    private boolean msgTap(Intent i) { if (i == null || i.getIntExtra("mnmMsg", 0) != 1) return false; i.removeExtra("mnmMsg"); RingService.msgClear(this); return true; }

    @Override
    public void onResume() { super.onResume(); RingService.front = true; RingService.msgClear(this); CallPlugin p = CallPlugin.inst; if (p != null) p.fgSet(true); }

    @Override
    public void onPause() { RingService.front = false; CallPlugin p = CallPlugin.inst; if (p != null) p.fgSet(false); super.onPause(); }
}
