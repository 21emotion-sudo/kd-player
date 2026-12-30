package com.airportdiaries.app;

import android.Manifest;
import android.net.Uri;
import android.webkit.PermissionRequest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/* 1.0.20 웹 화면의 마이크·카메라 허락 (getUserMedia → onPermissionRequest)
   Capacitor 8.7.1 BridgeWebChromeClient 는 허락 창이 떠 있는 동안 두 번째 요청이 오면 앞 요청의 답 자리를 덮어써
   앞 요청은 답을 못 받고, 창 결과가 비어 오면(Map 이 비면) 허락한 것으로 셀 수 있음.
   여기서는 ① 이미 허락돼 있으면 창 없이 바로 허락 ② 창이 떠 있는 동안 온 요청은 모아 두었다가 한꺼번에
   ③ 허락 여부는 창이 돌려준 값이 아니라 휴대폰의 실제 권한 상태로 정함 (빈 결과 = 실제로 없음 = 거절) */
final class PermGate {
    interface Env {
        boolean has(String perm);          // 지금 휴대폰 권한이 있는지
        void ask(String[] perms);          // 허락 창 띄우기 (끝나면 done())
        boolean trusted(Uri origin);       // 앱 자기 주소에서 온 요청인지 (남의 iframe 은 거절)
    }
    private static final class Req { final PermissionRequest r; final String[] need; Req(PermissionRequest r, String[] n) { this.r = r; need = n; } }
    private final Env env;
    private final List<Req> wait = new ArrayList<>();
    PermGate(Env env) { this.env = env; }

    static String[] need(String[] res) {
        Set<String> s = new LinkedHashSet<>();
        List<String> l = res == null ? new ArrayList<>() : Arrays.asList(res);
        if (l.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) s.add(Manifest.permission.CAMERA);
        if (l.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) { s.add(Manifest.permission.MODIFY_AUDIO_SETTINGS); s.add(Manifest.permission.RECORD_AUDIO); }
        return s.toArray(new String[0]);
    }
    private boolean all(String[] ps) { for (String p : ps) if (!env.has(p)) return false; return true; }

    /** 마이크·카메라 요청이면 여기서 처리하고 true · 그 밖의 요청은 false (원래 처리로) */
    boolean onRequest(PermissionRequest r) {
        String[] need = need(r.getResources());
        if (need.length == 0) return false;
        if (!env.trusted(r.getOrigin())) { r.deny(); return true; }
        if (all(need)) { r.grant(r.getResources()); return true; }
        wait.add(new Req(r, need));
        if (wait.size() == 1) env.ask(need);   // 창이 이미 떠 있으면 다시 띄우지 않고 기다림
        return true;
    }
    /** 허락 창이 닫힘 (결과 값은 보지 않음) */
    void done() {
        List<Req> l = new ArrayList<>(wait); wait.clear();
        for (Req q : l) { try { if (all(q.need)) q.r.grant(q.r.getResources()); else q.r.deny(); } catch (Exception e) { } }
    }
    /** 웹 쪽이 요청을 거둠 (화면 이동 등) */
    void canceled(PermissionRequest r) { for (int i = wait.size() - 1; i >= 0; i--) if (wait.get(i).r == r) wait.remove(i); }
    int waiting() { return wait.size(); }

    static boolean sameOrigin(Uri app, Uri o) {
        if (app == null || o == null || o.getHost() == null || app.getHost() == null) return false;
        return app.getScheme().equals(o.getScheme()) && app.getHost().equals(o.getHost()) && port(app) == port(o);
    }
    private static int port(Uri u) { return u.getPort() != -1 ? u.getPort() : "https".equals(u.getScheme()) ? 443 : "http".equals(u.getScheme()) ? 80 : -1; }
}
