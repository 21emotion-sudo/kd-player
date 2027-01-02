package com.airportdiaries.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

/* 1.0.26 (관리 · 전화 대화방 01-02, 오너 "좋은 망을 골라서 들어갈 수 있어?" → "응 그렇게 제안하고 준비해줘")
   통화 중 와이파이가 나쁘면 LTE 로 옮기기: MnmCall.cell({on}) — docs/call-cell-android.md (claude/call-1to1 52236c4e)
   on:true  → 기본 망이 와이파이가 아니면 notwifi · 내 와이파이가 멀쩡하면 wifiok(상대 쪽 문제일 수 있음 → 옮기지 않음)
              · CELLULAR+INTERNET 을 부탁해 4초 안에 오면 bindProcessToNetwork 뒤 ok · 아니면 부탁을 거두고 nocell
   on:false · 통화 정리(cleanup) · 화면이 없어질 때 → 묶음을 풀고 부탁을 거둠 (여러 번 불려도 괜찮음)
   '멀쩡한 와이파이' 기준: 인터넷 확인됨(NET_CAPABILITY_VALIDATED) 이고 신호가 -67 dBm 이상 (신호를 모르면 멀쩡하다고 보지 않음)
     -67 dBm = 음성 · 영상 통화에 흔히 권하는 와이파이 신호 하한 */
final class CellNet {
    static final int GOOD_RSSI = -67;
    static final long WAIT_MS = 4000;
    interface Done { void done(boolean ok, String why); }

    private static ConnectivityManager.NetworkCallback cb;
    private static Network bound;
    private static int gen;          // 늦게 온 onAvailable 을 가려냄
    private static Done pend;        // 0.8.42: 답을 기다리는 on (그 사이 off 가 오면 'off' 로 답하고 묶지 않음)
    static volatile String last = "";   // 벨 점검 · 기록용: 마지막 결과

    /** 지금 기본 망의 능력 (시험에서 바꿈) */
    static java.util.function.Function<ConnectivityManager, NetworkCapabilities> ACTIVE = m -> { Network a = m.getActiveNetwork(); return a == null ? null : m.getNetworkCapabilities(a); };
    static ConnectivityManager cm(Context c) { return (ConnectivityManager) c.getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE); }

    /** 내 와이파이가 멀쩡한가 (인터넷 확인됨 + 신호 -67 dBm 이상) */
    static boolean wifiGood(Context c, NetworkCapabilities nc) {
        if (nc == null || !nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) return false;
        int rssi = rssi(c, nc);
        return rssi != Integer.MIN_VALUE && rssi >= GOOD_RSSI;
    }
    @SuppressWarnings("deprecation")
    static int rssi(Context c, NetworkCapabilities nc) {
        if (Build.VERSION.SDK_INT >= 29) { int s = nc.getSignalStrength(); if (s != NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED) return s; }
        try { android.net.wifi.WifiManager w = (android.net.wifi.WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE); int r = w.getConnectionInfo().getRssi(); if (r > -127 && r < 0) return r; } catch (Throwable e) { }
        return Integer.MIN_VALUE;
    }

    static synchronized void on(Context c, Done d) {
        final Context ap = c.getApplicationContext(); final ConnectivityManager m = cm(ap);
        if (bound != null) { d.done(true, "already"); return; }
        NetworkCapabilities nc = null; try { nc = ACTIVE.apply(m); } catch (Throwable e) { }
        if (nc == null || !nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) { last = "notwifi"; d.done(false, "notwifi"); return; }
        if (wifiGood(ap, nc)) { last = "wifiok " + rssi(ap, nc) + "dBm"; d.done(false, "wifiok"); return; }
        drop(m);
        final int g = ++gen; final boolean[] answered = {false};
        final Handler h = new Handler(Looper.getMainLooper());
        pend = d;
        cb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) {
                synchronized (CellNet.class) {
                    if (g != gen || answered[0]) { if (g != gen) try { m.unregisterNetworkCallback(this); } catch (Throwable e) { } return; }   // 4초 뒤 늦게 옴 → 묶지 않음
                    answered[0] = true; pend = null;
                    boolean ok = false; try { ok = m.bindProcessToNetwork(n); } catch (Throwable e) { }
                    if (ok) { bound = n; last = "cell"; } else { drop(m); last = "nobind"; }
                    final boolean ok2 = ok; h.post(() -> d.done(ok2, ok2 ? "" : "nobind"));
                }
            }
            @Override public void onLost(Network n) { synchronized (CellNet.class) { if (n.equals(bound)) { try { m.bindProcessToNetwork(null); } catch (Throwable e) { } bound = null; last = "lost"; } } }   // LTE 를 잃으면 풀어 와이파이로
            @Override public void onUnavailable() { synchronized (CellNet.class) { if (g != gen || answered[0]) return; answered[0] = true; pend = null; drop(m); last = "nocell"; h.post(() -> d.done(false, "nocell")); } }
        };
        try {
            NetworkRequest rq = new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build();
            m.requestNetwork(rq, cb);
        } catch (Throwable e) { cb = null; pend = null; last = "noreq"; d.done(false, "nocell"); return; }
        h.postDelayed(() -> { synchronized (CellNet.class) { if (g != gen || answered[0]) return; answered[0] = true; pend = null; drop(m); last = "nocell(4s)"; } d.done(false, "nocell"); }, WAIT_MS);
    }

    /** 풀기: 묶음 풀고 부탁 거둠 · 여러 번 불려도 괜찮음 */
    static synchronized void off(Context c) {
        ++gen; drop(cm(c));
        final Done p = pend; pend = null;
        if (p != null) { last = "off"; new Handler(Looper.getMainLooper()).post(() -> p.done(false, "off")); }   // 0.8.42 기다리던 on 에 답 (묶지 않음)
    }
    private static void drop(ConnectivityManager m) {
        if (bound != null) { try { m.bindProcessToNetwork(null); } catch (Throwable e) { } bound = null; }
        if (cb != null) { try { m.unregisterNetworkCallback(cb); } catch (Throwable e) { } cb = null; }
    }
    static synchronized boolean isBound() { return bound != null; }
}
