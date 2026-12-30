package com.airportdiaries.app;

import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import androidx.activity.result.ActivityResultLauncher;
import androidx.core.content.ContextCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/* 1.0.20 Capacitor 웹 크롬 클라이언트에서 마이크·카메라 허락만 PermGate 로 (파일 고르기·위치·콘솔 등은 그대로) */
public class MnmChrome extends BridgeWebChromeClient {
    final PermGate gate;
    public MnmChrome(Bridge b, ActivityResultLauncher<String[]> launcher) {
        super(b);
        gate = new PermGate(new PermGate.Env() {
            @Override public boolean has(String p) { return ContextCompat.checkSelfPermission(b.getContext(), p) == PackageManager.PERMISSION_GRANTED; }
            @Override public void ask(String[] ps) { try { launcher.launch(ps); } catch (Exception e) { gate.done(); } }
            @Override public boolean trusted(Uri o) { try { return PermGate.sameOrigin(Uri.parse(b.getAppUrl()), o); } catch (Exception e) { return false; } }
        });
    }
    @Override public void onPermissionRequest(PermissionRequest r) { if (!gate.onRequest(r)) super.onPermissionRequest(r); }
    @Override public void onPermissionRequestCanceled(PermissionRequest r) { gate.canceled(r); super.onPermissionRequestCanceled(r); }
}
