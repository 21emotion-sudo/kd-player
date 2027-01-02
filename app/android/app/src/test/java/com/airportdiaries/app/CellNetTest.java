package com.airportdiaries.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import androidx.test.core.app.ApplicationProvider;
import org.junit.Before;
import org.junit.After;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowConnectivityManager;
import org.robolectric.shadows.ShadowLooper;
import org.robolectric.shadows.ShadowNetwork;
import org.robolectric.shadows.ShadowNetworkCapabilities;
import static org.junit.Assert.*;

/* 1.0.26 나쁜 와이파이 → LTE: notwifi · wifiok · 4초 안에 오면 묶음 · 늦게 오면 안 묶음 · 잃으면 풂 · 여러 번 풀어도 됨 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class CellNetTest {
    Context c; ConnectivityManager cm; ShadowConnectivityManager sc; Network wifi;
    final String[] got = {null};
    @Before public void up() {
        c = ApplicationProvider.getApplicationContext(); cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE); sc = Shadows.shadowOf(cm);
        CellNet.off(c); got[0] = null;
    }
    @After public void down() { CellNet.off(c); CellNet.ACTIVE = m -> { Network a = m.getActiveNetwork(); return a == null ? null : m.getNetworkCapabilities(a); }; }
    void active(boolean isWifi, boolean validated, int rssi) {
        NetworkCapabilities nc = ShadowNetworkCapabilities.newInstance();
        Shadows.shadowOf(nc).addTransportType(isWifi ? NetworkCapabilities.TRANSPORT_WIFI : NetworkCapabilities.TRANSPORT_CELLULAR);
        Shadows.shadowOf(nc).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        if (validated) Shadows.shadowOf(nc).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        if (rssi != 0) try { NetworkCapabilities.class.getMethod("setSignalStrength", int.class).invoke(nc, rssi); } catch (Exception e) { throw new RuntimeException(e); }
        CellNet.ACTIVE = m -> nc;
    }
    void on() { CellNet.on(c, (ok, why) -> got[0] = ok + ":" + why); }
    static NetworkCapabilities cellCaps(boolean validated, boolean notRoaming) {
        NetworkCapabilities nc = ShadowNetworkCapabilities.newInstance();
        Shadows.shadowOf(nc).addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR); Shadows.shadowOf(nc).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        if (validated) Shadows.shadowOf(nc).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        if (notRoaming) Shadows.shadowOf(nc).addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING);
        return nc;
    }
    /** 실제 휴대폰처럼: onAvailable 뒤 능력(확인됨 · 로밍 아님) 알림 */
    static void avail(ConnectivityManager.NetworkCallback k, Network n) { k.onAvailable(n); k.onCapabilitiesChanged(n, cellCaps(true, true)); }
    ConnectivityManager.NetworkCallback cbk() { return sc.getNetworkCallbacks().iterator().next(); }

    @Test public void notWifi() { active(false, true, 0); on(); assertEquals("false:notwifi", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty()); }
    @Test public void goodWifiStays() { active(true, true, -55); on(); assertEquals("false:wifiok", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty()); }
    @Test public void weakWifiAsksCellAndBinds() {
        active(true, true, -80); on(); assertNull(got[0]); assertEquals(1, sc.getNetworkCallbacks().size());
        Network cell = ShadowNetwork.newInstance(2); avail(cbk(), cell); ShadowLooper.idleMainLooper();
        assertEquals("true:", got[0]); assertEquals(cell, cm.getBoundNetworkForProcess()); assertTrue(CellNet.isBound());
        ShadowLooper.idleMainLooper(5, java.util.concurrent.TimeUnit.SECONDS); assertEquals("true:", got[0]);   // 4초 시계가 뒤에 답을 바꾸지 않음
        CellNet.off(c); CellNet.off(c); assertNull(cm.getBoundNetworkForProcess()); assertTrue(sc.getNetworkCallbacks().isEmpty());
    }
    @Test public void notValidatedWifiAlsoAsks() { active(true, false, -40); on(); assertEquals(1, sc.getNetworkCallbacks().size()); }
    @Test public void noCellIn4s_requestDropped_lateAvailableIgnored() {
        active(true, false, -60); on(); ConnectivityManager.NetworkCallback k = cbk();
        ShadowLooper.idleMainLooper(4, java.util.concurrent.TimeUnit.SECONDS);
        assertEquals("false:nocell", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty());
        avail(k, ShadowNetwork.newInstance(3)); assertNull(cm.getBoundNetworkForProcess()); assertFalse(CellNet.isBound());
    }
    @Test public void lostUnbinds() {
        active(true, true, -85); on(); Network cell = ShadowNetwork.newInstance(4); ConnectivityManager.NetworkCallback k = cbk(); avail(k, cell);
        assertEquals(cell, cm.getBoundNetworkForProcess()); k.onLost(cell); assertNull(cm.getBoundNetworkForProcess()); assertFalse(CellNet.isBound());
    }
    @Test public void unknownSignalCountsAsGood() { active(true, true, 0); on(); assertEquals("false:wifiok", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty()); }
    @Test public void threshold75() { active(true, true, -75); on(); assertEquals("false:wifiok", got[0]); active(true, true, -76); got[0] = null; on(); assertNull(got[0]); assertEquals(1, sc.getNetworkCallbacks().size()); }
    @Test public void notValidatedCell_waits_thenNocell() {
        active(true, true, -85); on(); ConnectivityManager.NetworkCallback k = cbk(); Network cell = ShadowNetwork.newInstance(8);
        k.onAvailable(cell); k.onCapabilitiesChanged(cell, cellCaps(false, true)); ShadowLooper.idleMainLooper();
        assertNull(got[0]); assertNull(cm.getBoundNetworkForProcess());
        ShadowLooper.idleMainLooper(4, java.util.concurrent.TimeUnit.SECONDS); assertEquals("false:nocell", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty());
        k.onCapabilitiesChanged(cell, cellCaps(true, true)); assertNull(cm.getBoundNetworkForProcess());   // 4초 뒤 확인돼도 안 묶음
    }
    @Test public void validatedLater_within4s_binds() {
        active(true, true, -85); on(); ConnectivityManager.NetworkCallback k = cbk(); Network cell = ShadowNetwork.newInstance(9);
        k.onAvailable(cell); k.onCapabilitiesChanged(cell, cellCaps(false, true)); ShadowLooper.idleMainLooper(2, java.util.concurrent.TimeUnit.SECONDS); assertNull(got[0]);
        k.onCapabilitiesChanged(cell, cellCaps(true, true)); ShadowLooper.idleMainLooper(); assertEquals("true:", got[0]); assertEquals(cell, cm.getBoundNetworkForProcess());
    }
    @Test public void roaming_neverBinds() {
        active(true, true, -85); on(); ConnectivityManager.NetworkCallback k = cbk(); Network cell = ShadowNetwork.newInstance(10);
        k.onAvailable(cell); k.onCapabilitiesChanged(cell, cellCaps(true, false)); ShadowLooper.idleMainLooper(4, java.util.concurrent.TimeUnit.SECONDS);
        assertEquals("false:nocell", got[0]); assertNull(cm.getBoundNetworkForProcess());
    }
    @Test public void losesValidated_afterBind_unbinds() {
        active(true, true, -85); on(); ConnectivityManager.NetworkCallback k = cbk(); Network cell = ShadowNetwork.newInstance(11); avail(k, cell);
        assertEquals(cell, cm.getBoundNetworkForProcess()); k.onCapabilitiesChanged(cell, cellCaps(false, true)); assertNull(cm.getBoundNetworkForProcess()); assertFalse(CellNet.isBound());
    }
    // 전화 모듈 0.8.42: on 을 기다리는 동안 off → 'off' 로 답하고 늦게 와도 묶지 않음 · 두 번째 on (1분 뒤 다시 물음)
    @Test public void offWhileWaiting_answersOff_neverBinds() {
        active(true, false, -80); on(); ConnectivityManager.NetworkCallback k = cbk();
        CellNet.off(c); ShadowLooper.idleMainLooper();
        assertEquals("false:off", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty());
        avail(k, ShadowNetwork.newInstance(5)); assertNull(cm.getBoundNetworkForProcess());
        ShadowLooper.idleMainLooper(5, java.util.concurrent.TimeUnit.SECONDS); assertEquals("false:off", got[0]);   // 4초 시계도 답을 바꾸지 않음
    }
    @Test public void secondAsk_afterWifiok_thenWeak_binds() {
        active(true, true, -55); on(); assertEquals("false:wifiok", got[0]);
        active(true, true, -82); got[0] = null; on(); Network cell = ShadowNetwork.newInstance(6); avail(cbk(), cell); ShadowLooper.idleMainLooper();
        assertEquals("true:", got[0]); assertEquals(cell, cm.getBoundNetworkForProcess());
    }
    @Test public void secondAsk_afterNocell_asksAgain_andAlreadyWhenBound() {
        active(true, false, -60); on(); ShadowLooper.idleMainLooper(4, java.util.concurrent.TimeUnit.SECONDS); assertEquals("false:nocell", got[0]);
        got[0] = null; on(); assertEquals(1, sc.getNetworkCallbacks().size()); Network cell = ShadowNetwork.newInstance(7); avail(cbk(), cell); ShadowLooper.idleMainLooper();
        assertEquals("true:", got[0]);
        got[0] = null; on(); assertEquals("true:already", got[0]); assertEquals(1, sc.getNetworkCallbacks().size());
    }
    @Test public void offWithNothing_isQuiet() { CellNet.off(c); CellNet.off(c); ShadowLooper.idleMainLooper(); assertNull(got[0]); }
    // 전화 모듈 0.8.44+: 통화 중에도 off 가 한 번 올 수 있음 → 묶음만 풀고(통화는 그대로) · 다시 on 하면 또 묶을 수 있음 · 끝날 때 off 는 조용함
    @Test public void offMidCall_unbindsOnly_thenOnAgain_thenEnd() {
        CallPlugin.inCall = true;
        try {
            active(true, true, -85); on(); Network cell = ShadowNetwork.newInstance(12); avail(cbk(), cell); assertEquals(cell, cm.getBoundNetworkForProcess());
            CellNet.off(c); ShadowLooper.idleMainLooper();
            assertNull(cm.getBoundNetworkForProcess()); assertTrue(sc.getNetworkCallbacks().isEmpty()); assertTrue(CallPlugin.inCall); assertEquals("true:", got[0]);   // 이미 답한 on 은 다시 안 부름
            got[0] = null; on(); Network cell2 = ShadowNetwork.newInstance(13); avail(cbk(), cell2); ShadowLooper.idleMainLooper(); assertEquals("true:", got[0]); assertEquals(cell2, cm.getBoundNetworkForProcess());
            CellNet.off(c); CellNet.off(c); ShadowLooper.idleMainLooper(); assertNull(cm.getBoundNetworkForProcess());
        } finally { CallPlugin.inCall = false; }
    }
}
