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
    ConnectivityManager.NetworkCallback cbk() { return sc.getNetworkCallbacks().iterator().next(); }

    @Test public void notWifi() { active(false, true, 0); on(); assertEquals("false:notwifi", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty()); }
    @Test public void goodWifiStays() { active(true, true, -55); on(); assertEquals("false:wifiok", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty()); }
    @Test public void weakWifiAsksCellAndBinds() {
        active(true, true, -80); on(); assertNull(got[0]); assertEquals(1, sc.getNetworkCallbacks().size());
        Network cell = ShadowNetwork.newInstance(2); cbk().onAvailable(cell); ShadowLooper.idleMainLooper();
        assertEquals("true:", got[0]); assertEquals(cell, cm.getBoundNetworkForProcess()); assertTrue(CellNet.isBound());
        ShadowLooper.idleMainLooper(5, java.util.concurrent.TimeUnit.SECONDS); assertEquals("true:", got[0]);   // 4초 시계가 뒤에 답을 바꾸지 않음
        CellNet.off(c); CellNet.off(c); assertNull(cm.getBoundNetworkForProcess()); assertTrue(sc.getNetworkCallbacks().isEmpty());
    }
    @Test public void notValidatedWifiAlsoAsks() { active(true, false, -40); on(); assertEquals(1, sc.getNetworkCallbacks().size()); }
    @Test public void noCellIn4s_requestDropped_lateAvailableIgnored() {
        active(true, false, 0); on(); ConnectivityManager.NetworkCallback k = cbk();
        ShadowLooper.idleMainLooper(4, java.util.concurrent.TimeUnit.SECONDS);
        assertEquals("false:nocell", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty());
        k.onAvailable(ShadowNetwork.newInstance(3)); assertNull(cm.getBoundNetworkForProcess()); assertFalse(CellNet.isBound());
    }
    @Test public void lostUnbinds() {
        active(true, true, -85); on(); Network cell = ShadowNetwork.newInstance(4); ConnectivityManager.NetworkCallback k = cbk(); k.onAvailable(cell);
        assertEquals(cell, cm.getBoundNetworkForProcess()); k.onLost(cell); assertNull(cm.getBoundNetworkForProcess()); assertFalse(CellNet.isBound());
    }
    @Test public void unknownSignalNotCountedAsGood() { active(true, true, 0); on(); assertEquals(1, sc.getNetworkCallbacks().size()); }
    // 전화 모듈 0.8.42: on 을 기다리는 동안 off → 'off' 로 답하고 늦게 와도 묶지 않음 · 두 번째 on (1분 뒤 다시 물음)
    @Test public void offWhileWaiting_answersOff_neverBinds() {
        active(true, false, -80); on(); ConnectivityManager.NetworkCallback k = cbk();
        CellNet.off(c); ShadowLooper.idleMainLooper();
        assertEquals("false:off", got[0]); assertTrue(sc.getNetworkCallbacks().isEmpty());
        k.onAvailable(ShadowNetwork.newInstance(5)); assertNull(cm.getBoundNetworkForProcess());
        ShadowLooper.idleMainLooper(5, java.util.concurrent.TimeUnit.SECONDS); assertEquals("false:off", got[0]);   // 4초 시계도 답을 바꾸지 않음
    }
    @Test public void secondAsk_afterWifiok_thenWeak_binds() {
        active(true, true, -55); on(); assertEquals("false:wifiok", got[0]);
        active(true, true, -82); got[0] = null; on(); Network cell = ShadowNetwork.newInstance(6); cbk().onAvailable(cell); ShadowLooper.idleMainLooper();
        assertEquals("true:", got[0]); assertEquals(cell, cm.getBoundNetworkForProcess());
    }
    @Test public void secondAsk_afterNocell_asksAgain_andAlreadyWhenBound() {
        active(true, false, 0); on(); ShadowLooper.idleMainLooper(4, java.util.concurrent.TimeUnit.SECONDS); assertEquals("false:nocell", got[0]);
        got[0] = null; on(); assertEquals(1, sc.getNetworkCallbacks().size()); Network cell = ShadowNetwork.newInstance(7); cbk().onAvailable(cell); ShadowLooper.idleMainLooper();
        assertEquals("true:", got[0]);
        got[0] = null; on(); assertEquals("true:already", got[0]); assertEquals(1, sc.getNetworkCallbacks().size());
    }
    @Test public void offWithNothing_isQuiet() { CellNet.off(c); CellNet.off(c); ShadowLooper.idleMainLooper(); assertNull(got[0]); }
}
