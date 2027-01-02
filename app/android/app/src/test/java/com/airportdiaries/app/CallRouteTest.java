package com.airportdiaries.app;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Looper;
import androidx.test.core.app.ApplicationProvider;
import com.getcapacitor.JSObject;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.shadow.api.Shadow;
import org.robolectric.shadows.AudioDeviceInfoBuilder;
import org.robolectric.shadows.ShadowAudioManager;
import static org.junit.Assert.*;

/* 1.0.23 (관리) 통화 기기 고르기: 시작은 1.0.22 와 같음(한 번 지우고 고름) · 1 · 2.5 · 5 · 10초 확인 · 틀리면 지우지 않고 다시 고름 · 길 바뀜은 기록만 · 일반 전화 중 손대지 않음 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class CallRouteTest {
    static class P extends CallPlugin {
        int sets, clears, refuse; AudioDeviceInfo swap;   // swap: SCO 를 고르면 실제로는 이 기기(BLE)가 됨   // refuse: 앞에서 몇 번의 고르기를 '받아들였지만 길은 안 바뀜'으로 흉내
        final List<String> log = new ArrayList<>();
        @Override public Context getContext() { return ApplicationProvider.getApplicationContext(); }
        @Override protected void notifyListeners(String n, JSObject d) { }
        @Override boolean micTaken() { return false; }
        @Override boolean devSet(AudioDeviceInfo d) { sets++; log.add("set " + d.getType()); if (refuse > 0) { refuse--; return true; } if (swap != null && d.getType() == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) return super.devSet(swap); return super.devSet(d); }
        @Override void devClear() { clears++; log.add("clear"); super.devClear(); }
    }
    Context c; AudioManager am; ShadowAudioManager sam;
    AudioDeviceInfo spk = dev(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER), ear = dev(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE), bt = dev(AudioDeviceInfo.TYPE_BLUETOOTH_SCO);
    static AudioDeviceInfo dev(int t) { return AudioDeviceInfoBuilder.newBuilder().setType(t).build(); }
    @Before public void reset() {
        c = ApplicationProvider.getApplicationContext(); am = CallPlugin.AM(c); sam = Shadows.shadowOf(am);
        CallPlugin.owner = null; CallPlugin.inCall = false; CallPlugin.modeMine = false; am.setMode(AudioManager.MODE_NORMAL);
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear)));
    }
    @After public void done() { if (CallPlugin.owner != null) CallPlugin.owner.cleanup(true); }
    void idle(int ms) { Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms)); }
    void devRe(P p) throws Exception { java.lang.reflect.Method m = CallPlugin.class.getDeclaredMethod("devRe"); m.setAccessible(true); m.invoke(p); }
    int cur() { AudioDeviceInfo d = am.getCommunicationDevice(); return d == null ? -1 : d.getType(); }

    @Test public void begin_sameAs1022_clearOnceThenBuds() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        am.setCommunicationDevice(bt);   // 웹뷰가 이미 버즈를 열어 둠
        P p = new P(); p.load(); p.startAudio();
        assertEquals(1, p.clears); assertEquals(1, p.sets); assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, cur());
        idle(1100); assertFalse(p.chkOn());   // 1초 확인에서 맞음 → 멈춤
        assertTrue(CallPlugin.stages, CallPlugin.stages.contains("실제 bt 맞음"));
    }
    @Test public void noDeviceToPick_stillClearsAsBefore() {   // 수화기도 없는 태블릿: 예전처럼 처음 길로
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk)));
        P p = new P(); p.load(); p.startAudio();
        assertEquals(1, p.clears);
    }
    @Test public void budsAddedDuringCall_picked() throws Exception {
        P p = new P(); p.load(); p.startAudio();
        assertEquals(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, cur());
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        devRe(p);
        assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, cur()); assertTrue(p.chkOn());
        idle(1100); assertFalse(p.chkOn()); assertEquals(1, p.clears);
    }
    @Test public void notChanged_retryWithoutClear() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.refuse = 3; p.load(); p.startAudio();   // 처음 고르기 · 2.5초 다시 · 5초 다시 – 셋 다 길이 안 바뀜
        assertEquals(-1, cur()); assertEquals(1, p.sets); assertEquals(1, p.clears);   // 시작의 한 번
        idle(1100); assertEquals(1, p.sets);                               // 1초: 확인만
        idle(1500); assertEquals(2, p.sets);                               // 2.5초: 다시 고름
        idle(2500); assertEquals(3, p.sets);                               // 5초: 다시 고름 (지우지 않음)
        idle(5100); assertFalse(p.chkOn()); assertEquals(3, p.sets);       // 10초: 끝
        assertEquals(1, p.clears);
        assertTrue(CallPlugin.lastPick, CallPlugin.lastPick.endsWith("(안 바뀜 · 지금 길 그대로)"));
    }
    @Test public void refusedOnce_fixedAt2500() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.refuse = 1; p.load(); p.startAudio();
        idle(2600); assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, cur());
        idle(2500); assertFalse(p.chkOn()); assertEquals(1, p.clears);   // 5초 확인에서 맞음 → 멈춤 · 시작 뒤로 지우지 않음
    }
    static class Call extends com.getcapacitor.PluginCall {   // speaker() 를 그대로 부르기 위한 가짜 (답은 버림)
        Call(JSObject d) { super(null, "MnmCall", "t", "speaker", d); }
        @Override public void resolve(JSObject data) { } @Override public void resolve() { }
    }
    @Test public void speakerChosen_keptAndScheduleCancelled() throws Exception {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear)));
        P p = new P(); p.load(); p.startAudio(); assertTrue(p.chkOn());
        p.speaker(new Call(new JSObject().put("on", true)));   // 실제 스피커 버튼
        assertFalse(p.chkOn()); assertEquals(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, cur());
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        devRe(p); idle(11000);
        assertEquals(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, cur()); assertFalse(p.chkOn());
    }
    @Test public void userNonSpeaker_usesSchedule() throws Exception {
        P p = new P(); p.refuse = 1; p.load(); p.startAudio(); idle(11000);
        java.lang.reflect.Field f = CallPlugin.class.getDeclaredField("picked"); f.setAccessible(true); f.set(p, true);
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        int s0 = p.sets; p.refuse = 1; devRe(p); assertTrue(p.chkOn());
        idle(2600); assertEquals(s0 + 2, p.sets); assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, cur());
    }
    @Test public void pathChange_onlyRecorded() {   // 관리: 버즈를 빼서 폰으로 옮긴 소리를 버즈로 끌고 가지 않음 – 기록만
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.load(); p.startAudio(); idle(1100); assertFalse(p.chkOn());
        for (int i = 0; i < 5; i++) p.comChanged(ear);
        assertEquals(1, p.sets); assertEquals(1, p.clears); assertFalse(p.chkOn());
        assertTrue(CallPlugin.stages, CallPlugin.stages.contains("길 earpiece"));
    }
    @Test public void afterCleanup_nothingRuns() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.refuse = 5; p.load(); p.startAudio();
        p.cleanup(); int s = p.sets, k = p.clears;
        idle(12000); assertEquals(s, p.sets); assertEquals(k, p.clears); assertFalse(p.chkOn());
        p.comChanged(ear); assertEquals(s, p.sets);
    }
    @Test public void scoAskedBleCame_countsAsRight() {   // 관리: 같은 버즈가 BLE 로 돌아와도 맞음 · 지우지 않음
        AudioDeviceInfo ble = dev(26);
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt, ble)));
        P p = new P(); p.swap = ble; p.load(); p.startAudio();
        assertEquals(26, cur());
        idle(11000); assertEquals(1, p.clears); assertEquals(1, p.sets); assertFalse(p.chkOn());
        assertFalse(CallPlugin.lastPick, CallPlugin.lastPick.contains("안 바뀜"));
        p.comChanged(ble); assertEquals(1, p.sets);
    }
    @Test public void phoneCall_noTouchThenRealignOnce() throws Exception {   // 관리: 일반 전화 중에는 고르거나 지우지 않음 · 끝나면 한 번 다시
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.refuse = 1; p.load(); p.startAudio();   // 일정이 도는 중
        am.setMode(AudioManager.MODE_IN_CALL);
        int s = p.sets, k = p.clears;
        p.comChanged(ear); idle(11000);
        assertEquals(s, p.sets); assertEquals(k, p.clears); assertFalse(p.chkOn());
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear))); devRe(p);
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt))); devRe(p);   // 일반 전화 중 기기 변화에도 손대지 않음
        idle(400); assertEquals(s, p.sets); assertEquals(k, p.clears);
        am.setMode(AudioManager.MODE_NORMAL); idle(1600);   // holdTick 이 끝난 것을 봄 → 한 번 다시 맞춤
        assertEquals(s + 1, p.sets); assertEquals(k, p.clears); assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, cur());
    }
    @Test public void shortPhoneCall_stillRealigns() {   // 관리: 1.5초 점검보다 짧은 일반 전화도 끝나면 한 번 다시 맞춤
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.load(); p.startAudio(); idle(1100); assertFalse(p.chkOn());
        int s = p.sets, k = p.clears;
        am.setMode(AudioManager.MODE_IN_CALL); p.comChanged(ear);   // 길이 바뀌는 순간 일반 전화를 봄 → held
        am.setMode(AudioManager.MODE_NORMAL); idle(1600);           // 1.5초 안에 끝남 → 점검이 끝난 것을 봄
        assertEquals(s + 1, p.sets); assertEquals(k, p.clears); assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, cur());
    }
}
