package com.airportdiaries.app;

import android.content.Context;
import android.media.AudioManager;
import android.os.Looper;
import androidx.test.core.app.ApplicationProvider;
import com.getcapacitor.JSObject;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.19 통화 뒷정리: 화면이 없어지거나(뒤로 가기·밀어 닫기) 새로 열려도 통화 모드·소리 차례·주기 점검이 남지 않는지 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class CallCleanupTest {
    static class P extends CallPlugin {
        final List<String> ev = new ArrayList<>();
        @Override public Context getContext() { return ApplicationProvider.getApplicationContext(); }
        @Override protected void notifyListeners(String n, JSObject d) { ev.add(n + d.toString()); }
    }
    Context c; AudioManager am;
    @Before public void reset() {
        c = ApplicationProvider.getApplicationContext(); am = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        CallPlugin.owner = null; CallPlugin.inCall = false; CallPlugin.modeMine = false; am.setMode(AudioManager.MODE_NORMAL);
    }
    void idle(int ms) { Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms)); }
    /* 휴대폰 전화가 왔다가 끝남 → 우리 통화가 끝났으면 통화 모드를 다시 잡으면 안 됨 */
    void phoneCallComesAndGoes() { am.setMode(AudioManager.MODE_IN_CALL); idle(2000); am.setMode(AudioManager.MODE_NORMAL); idle(5000); }
    boolean focusGiven() { return Shadows.shadowOf(am).getLastAbandonedAudioFocusRequest() != null; }

    @Test public void normalEnd() {
        P p = new P(); p.load(); p.startAudio();
        assertEquals(AudioManager.MODE_IN_COMMUNICATION, am.getMode()); assertTrue(CallPlugin.inCall);
        p.cleanup(); assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertFalse(CallPlugin.inCall); assertNull(CallPlugin.owner); assertTrue(focusGiven());
        phoneCallComesAndGoes(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void stillInCall_phoneCallEnds_reclaims() {   // 예전 동작 그대로: 우리 통화 중이면 휴대폰 전화가 끝난 뒤 통화 소리를 다시 잡음
        P p = new P(); p.load(); p.startAudio();
        am.setMode(AudioManager.MODE_IN_CALL); idle(2000); am.setMode(AudioManager.MODE_NORMAL); idle(2000);
        assertEquals(AudioManager.MODE_IN_COMMUNICATION, am.getMode()); System.out.println("ev=" + p.ev);
        p.cleanup();
    }
    @Test public void screenGoneDuringCall() {   // 뒤로 가기 · 최근 앱에서 화면만 없어짐 (프로세스는 남음)
        P p = new P(); p.load(); p.startAudio();
        p.handleOnDestroy();
        assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertFalse(CallPlugin.inCall); assertNull(CallPlugin.owner); assertTrue(focusGiven());
        phoneCallComesAndGoes(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void screenGoneWhileHeld() {   // 휴대폰 전화 중(우리 통화는 멈춤)에 화면이 없어지고, 그 뒤 휴대폰 전화가 끝남
        P p = new P(); p.load(); p.startAudio();
        am.setMode(AudioManager.MODE_IN_CALL); idle(2000);
        p.handleOnDestroy(); assertFalse(CallPlugin.inCall); assertFalse(CallPlugin.modeMine);   // 내 통화 모드 요청은 내려놓음 (안드로이드는 휴대폰 전화 모드를 앞세움 · 이 시험 환경은 그걸 흉내 못 내서 다시 IN_CALL 로 둠)
        am.setMode(AudioManager.MODE_IN_CALL); idle(2000);
        am.setMode(AudioManager.MODE_NORMAL); idle(5000); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void newScreenNewCall_oldDestroyKeepsIt() {   // 새 화면이 이미 새 통화 중 → 옛 화면이 없어져도 새 통화는 그대로
        P p1 = new P(); p1.load(); p1.startAudio();
        P p2 = new P(); p2.load(); CallPlugin old = CallPlugin.owner; if (old != null && old != p2) old.cleanup(true); p2.startAudio();
        p1.handleOnDestroy();
        assertEquals(AudioManager.MODE_IN_COMMUNICATION, am.getMode()); assertTrue(CallPlugin.inCall); assertSame(p2, CallPlugin.owner);
        am.setMode(AudioManager.MODE_IN_CALL); idle(2000); am.setMode(AudioManager.MODE_NORMAL); idle(2000);
        assertEquals(AudioManager.MODE_IN_COMMUNICATION, am.getMode());   // p2 가 다시 잡음
        assertTrue(p1.ev.isEmpty());   // 옛 화면은 아무 알림도 안 냄
        p2.cleanup(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void webReload_cleansOwner() {   // 통화 중에 웹 화면이 새로 열림 → 주인 플러그인 뒷정리
        P p = new P(); p.load(); p.startAudio();
        CallPlugin cp = CallPlugin.owner != null ? CallPlugin.owner : CallPlugin.inst; cp.cleanup();
        assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertFalse(CallPlugin.inCall);
    }
    @Test public void swipeAway_taskRemoved() {
        P p = new P(); p.load(); p.startAudio();
        CallService s = Robolectric.setupService(CallService.class); s.onTaskRemoved(null);
        assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertFalse(CallPlugin.inCall); assertNull(CallPlugin.owner); assertTrue(focusGiven());
        phoneCallComesAndGoes(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void oneAudioManagerAcrossScreens() {   // 화면(Activity)마다 AudioManager 가 달라도 통화 설정은 늘 같은 개체로 잡고 풂
        android.app.Activity a1 = Robolectric.buildActivity(android.app.Activity.class).setup().get(), a2 = Robolectric.buildActivity(android.app.Activity.class).setup().get();
        System.out.println("activity AMs differ=" + (a1.getSystemService(Context.AUDIO_SERVICE) != a2.getSystemService(Context.AUDIO_SERVICE)));
        assertSame(CallPlugin.AM(a1), CallPlugin.AM(a2)); assertSame(CallPlugin.AM(a1), CallPlugin.AM(c));
    }
    @Test public void webRendererGone() {   // 웹 화면 프로세스가 죽었을 때 부르는 길
        P p = new P(); p.load(); p.startAudio();
        CallPlugin.endAny(c);
        assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertFalse(CallPlugin.inCall); assertNull(CallPlugin.owner);
        phoneCallComesAndGoes(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void hang_webEndsItself() {   // 알림 [끊기] → 웹이 'hang' 을 받고 스스로 end()
        P p = new P(); p.load(); p.startAudio();
        CallPlugin.hang(c); assertTrue(p.ev.contains("hang{}")); assertTrue(CallPlugin.inCall);   // 웹에 먼저 맡김
        idle(500); p.cleanup(); idle(3000);
        assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertFalse(CallPlugin.inCall);
    }
    @Test public void hang_webSilent_appCleansIn2s() {   // 웹이 멈춰 end() 가 안 옴 → 2초 뒤 앱이 뒷정리
        P p = new P(); p.load(); p.startAudio();
        CallPlugin.hang(c); idle(1500); assertTrue(CallPlugin.inCall);
        idle(1000); assertFalse(CallPlugin.inCall); assertNull(CallPlugin.owner); assertEquals(AudioManager.MODE_NORMAL, am.getMode()); assertTrue(focusGiven());
        phoneCallComesAndGoes(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void hang_thenNewCallWithin2s_survives() {   // [끊기] → 웹이 끊음 → 2초 안에 다시 걸기/받기 → 새 통화는 살아 있어야 함
        for (int ms : new int[]{ 500, 900, 1900 }) {
            P p = new P(); p.load(); p.startAudio();
            CallPlugin.hang(c); idle(100); p.cleanup();
            idle(ms - 100); p.startAudio();
            idle(3000);
            assertTrue("새 통화 " + ms + "ms", CallPlugin.inCall); assertSame(p, CallPlugin.owner); assertEquals(AudioManager.MODE_IN_COMMUNICATION, am.getMode());
            p.cleanup();
        }
    }
    @Test public void hang_noPlugin() {   // 화면이 없는데 알림만 남음 → 바로 뒷정리
        am.setMode(AudioManager.MODE_IN_COMMUNICATION); CallPlugin.modeMine = true; CallPlugin.inCall = true;
        CallPlugin.hang(c); assertFalse(CallPlugin.inCall); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
    }
    @Test public void callNotification_hasHangAction_public_noName() {
        CallService s = Robolectric.buildService(CallService.class, new android.content.Intent().putExtra("name", "홍길동")).create().startCommand(0, 1).get();
        android.app.Notification n = Shadows.shadowOf(s).getLastForegroundNotification();
        assertEquals(android.app.Notification.VISIBILITY_PUBLIC, n.visibility);
        assertEquals(1, n.actions.length); assertEquals("끊기", n.actions[0].title.toString());
        String all = n.extras.toString(); System.out.println("notif=" + n.extras.getCharSequence("android.title") + " / " + n.extras.getCharSequence("android.text"));
        assertFalse(all.contains("홍길동"));
    }
    @Test public void startup_fixesOwnLeftoverOnly() {
        am.setMode(AudioManager.MODE_IN_COMMUNICATION); CallPlugin.modeMine = true;
        new P().load(); assertEquals(AudioManager.MODE_NORMAL, am.getMode());
        am.setMode(AudioManager.MODE_IN_COMMUNICATION); CallPlugin.modeMine = false;   // 다른 앱(카톡 통화 등)이 잡은 모드
        new P().load(); assertEquals(AudioManager.MODE_IN_COMMUNICATION, am.getMode());
    }
}
