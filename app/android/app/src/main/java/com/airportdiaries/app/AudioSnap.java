package com.airportdiaries.app;

import android.content.Context;
import android.media.AudioManager;
import android.os.Build;

/* 1.0.25 (관리 01-02) 벨 점검 한 줄 – 읽기만: 통화 시작 6초 뒤 우리 앱 녹음의 녹음 원 · 기기 AEC/NS 켜짐 · 지금 나는 소리의 용도 · 모드.
   소리 길 · 모드는 아무것도 바꾸지 않음. 이름 · 주소 같은 개인 정보 없음 */
final class AudioSnap {
    static volatile String last = "";
    static void later(Context c) {
        final Context ap = c.getApplicationContext();
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> { if (CallPlugin.inCall) try { last = read(ap); } catch (Throwable e) { } }, 6000);
    }
    static String src(int s) { switch (s) { case 1: return "마이크(일반)"; case 6: return "음성 인식"; case 7: return "통화용(VOICE_COMMUNICATION)"; case 9: return "원음"; default: return "원 " + s; } }
    static String read(Context c) {
        AudioManager a = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        StringBuilder b = new StringBuilder();
        b.append("모드 ").append(a.getMode() == AudioManager.MODE_IN_COMMUNICATION ? "통화(3)" : String.valueOf(a.getMode()));
        if (Build.VERSION.SDK_INT >= 24) {
            for (android.media.AudioRecordingConfiguration r : a.getActiveRecordingConfigurations()) {
                if (Build.VERSION.SDK_INT >= 29 && r.isClientSilenced()) continue;
                b.append(" · 녹음 ").append(src(r.getClientAudioSource()));
                if (Build.VERSION.SDK_INT >= 29) {
                    boolean aec = false, ns = false;
                    for (android.media.audiofx.AudioEffect.Descriptor d : r.getEffects()) {
                        if (android.media.audiofx.AudioEffect.EFFECT_TYPE_AEC.equals(d.type)) aec = true;
                        if (android.media.audiofx.AudioEffect.EFFECT_TYPE_NS.equals(d.type)) ns = true;
                    }
                    b.append(" (기기 AEC ").append(aec ? "켜짐" : "없음").append(" · NS ").append(ns ? "켜짐" : "없음").append(')');
                }
                break;   // 우리 앱 것 하나만 (다른 앱 녹음은 안드로이드가 보여 주지 않음)
            }
        }
        if (Build.VERSION.SDK_INT >= 26) {
            int v = 0, m = 0;
            for (android.media.AudioPlaybackConfiguration p : a.getActivePlaybackConfigurations()) {
                int u = p.getAudioAttributes() == null ? -1 : p.getAudioAttributes().getUsage();
                if (u == android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION) v++; else if (u == android.media.AudioAttributes.USAGE_MEDIA) m++;
            }
            b.append(" · 재생 통화용 ").append(v).append(" · 미디어용 ").append(m);
        }
        return b.toString();
    }
}
