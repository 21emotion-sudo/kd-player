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
import org.robolectric.shadows.AudioDeviceInfoBuilder;
import org.robolectric.shadows.ShadowAudioManager;
import static org.junit.Assert.*;

/* 1.0.20 통화 소리: ① 웹뷰가 소리 차례를 따로 받아도 '다른 전화'로 오인하지 않음 ② 스피커를 끄면 수화기·이어폰을 직접 고름 ③ state() 에 실제 길 · 통화 음량 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class CallSoundTest {
    static class P extends CallPlugin {
        final List<String> ev = new ArrayList<>(); boolean taken;
        @Override public Context getContext() { return ApplicationProvider.getApplicationContext(); }
        @Override protected void notifyListeners(String n, JSObject d) { ev.add(n + d.toString()); }
        @Override boolean micTaken() { return taken; }
        boolean holdOn() { for (String e : ev) if (e.startsWith("hold") && e.contains("true")) return true; return false; }
    }
    Context c; AudioManager am; ShadowAudioManager sam;
    AudioDeviceInfo spk = dev(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER), ear = dev(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE),
        wired = dev(AudioDeviceInfo.TYPE_WIRED_HEADSET), bt = dev(AudioDeviceInfo.TYPE_BLUETOOTH_SCO);
    static AudioDeviceInfo dev(int t) { return AudioDeviceInfoBuilder.newBuilder().setType(t).build(); }
    @Before public void reset() {
        c = ApplicationProvider.getApplicationContext(); am = CallPlugin.AM(c); sam = Shadows.shadowOf(am);
        CallPlugin.owner = null; CallPlugin.inCall = false; CallPlugin.modeMine = false; am.setMode(AudioManager.MODE_NORMAL);
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear)));
    }
    @After public void done() { if (CallPlugin.owner != null) CallPlugin.owner.cleanup(true); }
    void idle(int ms) { Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms)); }
    void loseFocus() { sam.getLastAudioFocusRequest().listener.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT); }

    @Test public void holdRules() {
        assertFalse("웹뷰가 소리 차례만 가져감", CallPlugin.holdBy(AudioManager.MODE_IN_COMMUNICATION, true, false));
        assertTrue("다른 앱 통화가 마이크를 가져감", CallPlugin.holdBy(AudioManager.MODE_IN_COMMUNICATION, true, true));
        assertFalse("소리 차례는 그대로", CallPlugin.holdBy(AudioManager.MODE_IN_COMMUNICATION, false, true));
        assertTrue("휴대폰 전화", CallPlugin.holdBy(AudioManager.MODE_IN_CALL, false, false));
        assertTrue("통화 선별", CallPlugin.holdBy(4, false, false));
        assertFalse("다른 전화 벨만 울림", CallPlugin.holdBy(AudioManager.MODE_RINGTONE, true, true));
    }
    @Test public void micTakenOnlyOurCall() {   // 1.0.20: 녹음기 앱을 켠 채 통화 – 그 앱의 녹음(MIC)이 막힌 것은 내 마이크가 아님
        int VC = android.media.MediaRecorder.AudioSource.VOICE_COMMUNICATION, MIC = android.media.MediaRecorder.AudioSource.MIC;
        assertFalse("녹음기(MIC)만 막힘", CallPlugin.oursSilenced(new int[]{ VC, MIC }, new boolean[]{ false, true }));
        assertTrue("내 통화(VOICE_COMMUNICATION)가 막힘", CallPlugin.oursSilenced(new int[]{ MIC, VC }, new boolean[]{ false, true }));
        assertFalse("아무것도 안 막힘", CallPlugin.oursSilenced(new int[]{ VC }, new boolean[]{ false }));
        assertFalse("녹음 없음", CallPlugin.oursSilenced(new int[0], new boolean[0]));
        assertFalse("녹음기 켠 채 통화 + 소리 차례 잃음 → 멈추지 않음", CallPlugin.holdBy(AudioManager.MODE_IN_COMMUNICATION, true, CallPlugin.oursSilenced(new int[]{ VC, MIC }, new boolean[]{ false, true })));
    }
    @Test public void webviewTakesFocus_noHold() {   // 제보된 경우: 상대 목소리 <audio> 가 소리 차례를 가져가도 내 마이크를 끄지 않음
        P p = new P(); p.load(); p.startAudio();
        loseFocus(); idle(3000);
        assertFalse(p.holdOn());
    }
    @Test public void otherAppCallTakesMic_hold_thenResume() {
        P p = new P(); p.load(); p.startAudio();
        p.taken = true; loseFocus(); idle(100);
        assertTrue(p.holdOn());
        p.taken = false; idle(3000);
        assertTrue("다른 통화가 끝나면 이어짐", p.ev.get(p.ev.size() - 1).startsWith("hold") && p.ev.get(p.ev.size() - 1).contains("false"));
    }
    @Test public void phoneCall_stillHolds() {
        P p = new P(); p.load(); p.startAudio();
        am.setMode(AudioManager.MODE_IN_CALL); idle(2000);
        assertTrue(p.holdOn());
    }
    @Test public void start_picksEarpieceByDefault() {   // 1.0.22 오너 12-31 '귀에 대는 게 기본': 바깥 기기가 없으면 수화기 (스피커로 이어 나오지 않게)
        P p = new P(); p.load(); p.startAudio();
        assertEquals(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, am.getCommunicationDevice().getType());
        p.cleanup(); assertNull(am.getCommunicationDevice());   // 끝나면 요청 지움
    }
    @Test public void start_tabletWithoutEarpieceUnchanged() {   // 수화기 없는 기기는 예전처럼 고르지 않음
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk)));
        P p = new P(); p.load(); p.startAudio();
        assertNull(am.getCommunicationDevice());
    }
    /* 1.0.21 버즈 · 이어폰이 있으면 고르지 않아도 그것으로 · 없으면 처음 길 그대로 · 빠지면 처음 길로 · 스피커를 고른 동안은 그대로 */
    @Test public void startPicksBudsWhenPresent() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.load(); p.startAudio();
        assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, am.getCommunicationDevice().getType());
        assertEquals("bt", CallPlugin.lastPick);
    }
    @Test public void startPrefersWiredOverBuds() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt, wired)));
        P p = new P(); p.load(); p.startAudio();
        assertEquals(AudioDeviceInfo.TYPE_WIRED_HEADSET, am.getCommunicationDevice().getType());
    }
    @Test public void budsRemovedGoesBackToDefault() throws Exception {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        P p = new P(); p.load(); p.startAudio();
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear)));
        java.lang.reflect.Method m = CallPlugin.class.getDeclaredMethod("devRe"); m.setAccessible(true); m.invoke(p);
        assertEquals(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, am.getCommunicationDevice().getType());   // 1.0.22 빠지면 수화기
    }
    @Test public void speakerChoiceNotOverriddenByBuds() throws Exception {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear)));
        P p = new P(); p.load(); p.startAudio();
        java.lang.reflect.Field f = CallPlugin.class.getDeclaredField("picked"); f.setAccessible(true); f.set(p, true);
        java.lang.reflect.Field g = CallPlugin.class.getDeclaredField("spk"); g.setAccessible(true); g.set(p, true);
        invokeRoute(p, true);
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt)));
        java.lang.reflect.Method m = CallPlugin.class.getDeclaredMethod("devRe"); m.setAccessible(true); m.invoke(p);
        assertEquals(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, am.getCommunicationDevice().getType());
    }
    /* 1.0.22 [받기] 를 민 순간 소리 차례(유튜브 멈춤) → 통화 시작에서 이어받고 놓음 · 통화가 안 되면 놓음 · 통화 중엔 새로 안 잡음 */
    @Test public void preFocusOnAnswerHandedToCall() {
        CallPlugin.preRelease(c);
        CallPlugin.preFocus(c);
        assertTrue(CallPlugin.preReq != null);
        assertEquals(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, sam.getLastAudioFocusRequest().durationHint);
        P p = new P(); p.load(); p.startAudio();
        assertNull(CallPlugin.preReq);
        CallPlugin.preFocus(c); assertNull(CallPlugin.preReq);   // 통화 중
        p.cleanup(); CallPlugin.preFocus(c); assertTrue(CallPlugin.preReq != null);
        CallPlugin.preRelease(c); assertNull(CallPlugin.preReq);
    }
    @Test public void speakerOffPicksEarpiece() {
        P p = new P(); p.load(); p.startAudio();
        assertTrue(invokeRoute(p, true)); assertEquals(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, am.getCommunicationDevice().getType());
        assertTrue(invokeRoute(p, false)); assertEquals(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, am.getCommunicationDevice().getType());
    }
    @Test public void speakerOffPrefersHeadset() {
        sam.setAvailableCommunicationDevices(new ArrayList<>(Arrays.asList(spk, ear, bt, wired)));
        P p = new P(); p.load(); p.startAudio();
        invokeRoute(p, false); assertEquals(AudioDeviceInfo.TYPE_WIRED_HEADSET, am.getCommunicationDevice().getType());
        assertEquals(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, CallPlugin.earPick(Arrays.asList(spk, ear, bt)).getType());
        assertEquals(AudioDeviceInfo.TYPE_BUILTIN_EARPIECE, CallPlugin.earPick(Arrays.asList(spk, ear)).getType());
        assertNull(CallPlugin.earPick(Arrays.asList(spk)));
    }
    @Test public void stateHasRouteAndVolume() {
        P p = new P(); p.load(); p.startAudio(); invokeRoute(p, true);
        am.setStreamVolume(AudioManager.STREAM_VOICE_CALL, 3, 0);
        JSObject o = p.sound(new JSObject());
        assertEquals("speaker", o.getString("route")); assertEquals(Integer.valueOf(3), o.getInteger("vol")); assertTrue(o.getInteger("volMax") > 0);
    }
    @Test public void endClearsChoice() {
        P p = new P(); p.load(); p.startAudio(); invokeRoute(p, false);
        p.cleanup(); assertNull(am.getCommunicationDevice());
    }
    /* speaker() 는 PluginCall 이 필요해서, 같은 일을 하는 route(on, hard=true) 를 직접 부름 */
    /* 1.0.21 begin() 전에 고른 스피커: 2분 안이면 이어 쓰고, 고른 적 없거나 오래됐으면(끝나지 않은 앞 통화) 버림 */
    @Test public void pickBeforeBeginKeptOnlyIfRecent() {
        long now = 1_000_000L;
        org.junit.Assert.assertTrue(CallPlugin.keepPick(true, now - 5_000, now));
        org.junit.Assert.assertFalse(CallPlugin.keepPick(false, now - 5_000, now));
        org.junit.Assert.assertFalse(CallPlugin.keepPick(true, 0, now));
        org.junit.Assert.assertFalse(CallPlugin.keepPick(true, now - CallPlugin.PICK_KEEP_MS, now));
        org.junit.Assert.assertFalse(CallPlugin.keepPick(true, now + 10, now));
    }
    static boolean invokeRoute(CallPlugin p, boolean on) {
        try { java.lang.reflect.Method m = CallPlugin.class.getDeclaredMethod("route", boolean.class, boolean.class); m.setAccessible(true); return (Boolean) m.invoke(p, on, true); }
        catch (Exception e) { throw new RuntimeException(e); }
    }
}
