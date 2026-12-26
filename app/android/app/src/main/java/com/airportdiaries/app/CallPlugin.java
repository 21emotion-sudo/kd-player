package com.airportdiaries.app;

import android.content.Context;
import android.content.Intent;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.PowerManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 1:1 음성 통화 도우미 (lib/vault-call.js 가 window.Capacitor.Plugins.MnmCall 로 부름) – 1.0.12
 * begin: 통화용 소리 모드 · '통화 중' 알림(앞쪽 서비스: 화면이 꺼지거나 다른 앱으로 가도 마이크가 끊기지 않게) · 귀에 대면 화면 끄기
 * speaker: 수화기 ↔ 스피커 · end: 모두 되돌림
 * 통화 내용·상대는 여기서 다루지 않음 (알림에는 방 이름만)
 */
@CapacitorPlugin(name = "MnmCall")
public class CallPlugin extends Plugin {
    private PowerManager.WakeLock near;
    private boolean spk;

    private AudioManager am() { return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE); }

    @PluginMethod
    public void begin(PluginCall call) {
        Context c = getContext();
        String name = call.getString("name", "");
        try {
            Intent i = new Intent(c, CallService.class).putExtra("name", name == null ? "" : name.length() > 40 ? name.substring(0, 40) : name);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception e) { /* 알림을 못 띄워도 통화는 계속 */ }
        try { am().setMode(AudioManager.MODE_IN_COMMUNICATION); } catch (Exception e) { }
        spk = false; route(false); nearOn();
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void speaker(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", !spk));
        spk = route(on) ? on : spk;
        if (spk) nearOff(); else nearOn();
        call.resolve(new JSObject().put("on", spk));
    }

    @PluginMethod
    public void end(PluginCall call) {
        try { getContext().stopService(new Intent(getContext(), CallService.class)); } catch (Exception e) { }
        route(false); nearOff();
        try { am().setMode(AudioManager.MODE_NORMAL); } catch (Exception e) { }
        spk = false;
        call.resolve(new JSObject().put("ok", true));
    }

    /* 소리 나갈 곳: 안드로이드 12+ 는 통화 기기를 직접 고르고, 그 전은 스피커폰 켜기/끄기 */
    private boolean route(boolean on) {
        AudioManager a = am();
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (!on) { a.clearCommunicationDevice(); return true; }
                for (AudioDeviceInfo d : a.getAvailableCommunicationDevices()) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) return a.setCommunicationDevice(d);
                return false;
            }
            a.setSpeakerphoneOn(on); return true;
        } catch (Exception e) { return false; }
    }

    /* 수화기로 들을 때 귀에 대면 화면을 꺼서 볼이 단추를 누르지 않게 */
    private void nearOn() {
        try {
            if (near == null) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm == null || !pm.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return;
                near = pm.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "mnm:call");
            }
            if (!near.isHeld()) near.acquire(4 * 60 * 60 * 1000L);
        } catch (Exception e) { }
    }
    private void nearOff() { try { if (near != null && near.isHeld()) near.release(); } catch (Exception e) { } }

    @Override
    protected void handleOnDestroy() { nearOff(); try { getContext().stopService(new Intent(getContext(), CallService.class)); } catch (Exception e) { } }
}
