package com.airportdiaries.app;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * 휴대폰 음성 인식 (오너 12-21 ②: "마이크 받아들이는 속도" – 말하는 동안 글자가 뜨고, 끝나면 글만 서버로 보냄).
 * 웹의 SpeechRecognition 대신 쓰도록 native/stt.js 가 window.SpeechRecognition 을 이 플러그인으로 채움.
 * 이벤트 'stt': {type: start|speech|partial|final|error|end, text?, error?} – 한 번 듣기마다 end 는 꼭 한 번.
 */
@CapacitorPlugin(name = "Stt", permissions = { @Permission(alias = "mic", strings = { Manifest.permission.RECORD_AUDIO }) })
public class SttPlugin extends Plugin {

    private SpeechRecognizer sr;
    private int gen = 0;          // 지금 듣기 번호 – 앞선 듣기의 늦은 콜백은 버림
    private boolean ended = true; // 지금 듣기에 end 를 보냈는지

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("mic") != PermissionState.GRANTED) {
            requestPermissionForAlias("mic", call, "micPerm");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void micPerm(PluginCall call) {
        if (getPermissionState("mic") == PermissionState.GRANTED) doStart(call);
        else call.reject("not-allowed", "not-allowed");
    }

    private void doStart(PluginCall call) {
        final String lang = call.getString("lang", "en-US");
        getActivity().runOnUiThread(() -> {
            try {
                finish("aborted");   // 앞선 듣기가 남아 있으면 끝냄
                kill();
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) { call.reject("service-not-allowed", "service-not-allowed"); return; }
                final int id = ++gen;
                ended = false;
                sr = SpeechRecognizer.createSpeechRecognizer(getActivity());
                sr.setRecognitionListener(new Listener(id));
                Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
                it.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                it.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
                sr.startListening(it);
                call.resolve();
            } catch (Exception e) {
                ended = true;
                call.reject("aborted", "aborted");
            }
        });
    }

    /** 말을 다 했으니 지금까지로 끝내기 (최종 글자가 옴) */
    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> { try { if (sr != null) sr.stopListening(); } catch (Exception e) { } });
        call.resolve();
    }

    /** 버리고 끝내기 (글자 없이 end) */
    @PluginMethod
    public void abort(PluginCall call) {
        getActivity().runOnUiThread(() -> { finish("aborted"); kill(); });
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        try { kill(); } catch (Exception e) { }
        super.handleOnDestroy();
    }

    private void kill() {
        if (sr != null) {
            try { sr.cancel(); } catch (Exception e) { }
            try { sr.destroy(); } catch (Exception e) { }
            sr = null;
        }
    }

    private void emit(String type, String text, String error) {
        JSObject d = new JSObject();
        d.put("type", type);
        if (text != null) d.put("text", text);
        if (error != null) d.put("error", error);
        notifyListeners("stt", d);
    }

    /** error(있으면) 다음 end 를 한 번만 보냄 */
    private void finish(String error) {
        if (ended) return;
        ended = true;
        gen++;
        if (error != null) emit("error", null, error);
        emit("end", null, null);
    }

    static String errName(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
            case SpeechRecognizer.ERROR_NO_MATCH: return "no-speech";
            case SpeechRecognizer.ERROR_AUDIO: return "audio-capture";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "not-allowed";
            case SpeechRecognizer.ERROR_CLIENT:
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "aborted";
            case 12: case 13: return "language-not-supported";   // ERROR_LANGUAGE_NOT_SUPPORTED · ERROR_LANGUAGE_UNAVAILABLE (API 31)
            default: return "network";                            // 1·2·4·10·11 네트워크·서버
        }
    }

    private static String first(Bundle b) {
        if (b == null) return null;
        ArrayList<String> m = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return m != null && !m.isEmpty() ? m.get(0) : null;
    }

    private class Listener implements RecognitionListener {
        private final int id;
        Listener(int id) { this.id = id; }
        private boolean live() { return id == gen && !ended; }

        @Override public void onReadyForSpeech(Bundle p) { if (live()) emit("start", null, null); }
        @Override public void onBeginningOfSpeech() { if (live()) emit("speech", null, null); }
        @Override public void onRmsChanged(float db) { }
        @Override public void onBufferReceived(byte[] b) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int t, Bundle p) { }

        @Override public void onPartialResults(Bundle b) {
            String t = first(b);
            if (live() && t != null && !t.isEmpty()) emit("partial", t, null);
        }

        @Override public void onResults(Bundle b) {
            if (!live()) return;
            String t = first(b);
            if (t != null && !t.isEmpty()) { emit("final", t, null); finish(null); }
            else finish("no-speech");
        }

        @Override public void onError(int code) {
            if (live()) finish(errName(code));
        }
    }
}
