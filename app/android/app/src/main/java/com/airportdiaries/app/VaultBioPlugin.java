package com.airportdiaries.app;

import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.ByteBuffer;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.regex.Pattern;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * 비밀 자료함 – 바이오인증(지문 · 얼굴)이 있어야만 풀리는 보안 칩 열쇠 (1.0.8 · 자료함 다음 판) · 1.0.19 enroll(등록 화면 바로가기)
 * - Keystore AES-256-GCM · setUserAuthenticationRequired(true) · 매번 확인(시간 0, 생체 강한 등급만)
 *   → 열쇠 자체가 지문·얼굴 확인 없이는 쓰이지 않음 ('맞음/틀림'만 받는 방식 아님 – BiometricPrompt 의 CryptoObject 로 암·복호화)
 * - 화면 잠금 번호·패턴으로는 대신 안 풀림 (BIOMETRIC_STRONG 만, 기기 자격 증명 허용 안 함)
 * - setInvalidatedByBiometricEnrollment(true): 지문·얼굴이 새로 등록되면 열쇠 무효 → NO_KEY (무효 열쇠는 지움)
 * - 별칭 mnm.bk.<id> (KDP_VKEY 의 mnm.vk.* 와 따로 – VaultKey.list 에 안 섞임)
 * 웹: window.KDP_VKEY.bio (native/vaultkey.js) · 잠긴 값 = base64( 판 번호 2 | IV 12 | 암호문+태그 16 )
 */
@CapacitorPlugin(name = "VaultBio")
public class VaultBioPlugin extends Plugin {
    private static final String KS = "AndroidKeyStore";
    private static final String PFX = "mnm.bk.";
    private static final Pattern ID = Pattern.compile("^mnb[0-9a-fA-F]{32}$");
    private static final byte VER = 2;
    private static final int AUTH = BiometricManager.Authenticators.BIOMETRIC_STRONG;

    private static KeyStore ks() throws Exception { KeyStore k = KeyStore.getInstance(KS); k.load(null); return k; }

    private static String alias(PluginCall call) {
        String id = call.getString("id");
        return id != null && ID.matcher(id).matches() ? PFX + id : null;
    }

    private static SecretKey key(String a) throws Exception {
        KeyStore.Entry e = ks().getEntry(a, null);
        return e instanceof KeyStore.SecretKeyEntry ? ((KeyStore.SecretKeyEntry) e).getSecretKey() : null;
    }

    private String why() {
        switch (BiometricManager.from(getContext()).canAuthenticate(AUTH)) {
            case BiometricManager.BIOMETRIC_SUCCESS: return "";
            case BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED: return "NONE_ENROLLED";
            case BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE:
            case BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE: return "NO_HARDWARE";
            default: return "OTHER";
        }
    }

    @PluginMethod
    public void available(PluginCall call) {
        String w;
        try { w = why(); } catch (Exception e) { w = "OTHER"; }
        JSObject r = new JSObject();
        r.put("ok", w.isEmpty());
        r.put("why", w);
        call.resolve(r);
    }

    private void gen(String a, boolean sb) throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(a, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);   // 0초 = 부를 때마다 확인 · 생체만
        else b.setUserAuthenticationValidityDurationSeconds(-1);                                                         // -1 = 부를 때마다 생체 확인
        if (sb && Build.VERSION.SDK_INT >= 28) b.setIsStrongBoxBacked(true);
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        g.init(b.build());
        g.generateKey();
    }

    @PluginMethod
    public void make(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        try {
            JSObject r = new JSObject();
            if (ks().containsAlias(a)) { r.put("existed", true); call.resolve(r); return; }
            String w = why();
            if (!w.isEmpty()) { call.reject("biometric not available", w.equals("NONE_ENROLLED") ? "NONE_ENROLLED" : "NO_HARDWARE"); return; }
            boolean sb = Build.VERSION.SDK_INT >= 28 && getContext().getPackageManager().hasSystemFeature("android.hardware.strongbox_keystore");
            try { gen(a, sb); } catch (Exception e) { if (!sb) throw e; try { ks().deleteEntry(a); } catch (Exception ignored) {} gen(a, false); }
            r.put("existed", false);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("make failed", "MAKE_FAILED");
        }
    }

    private interface Done { void run(Cipher c) throws Exception; }

    /** 지문·얼굴 창을 띄우고, 확인된 Cipher 로만 일을 함 */
    private void prompt(PluginCall call, Cipher c, String title, Done done) {
        final FragmentActivity act = getActivity();
        act.runOnUiThread(() -> {
            BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(title == null || title.isEmpty() ? "바이오인증" : title)   // 1.0.19 오너 12-30 '바이오인증이라는 용어가 낫겠다'
                .setNegativeButtonText("취소")
                .setAllowedAuthenticators(AUTH)
                .setConfirmationRequired(false)
                .build();
            BiometricPrompt bp = new BiometricPrompt(act, ContextCompat.getMainExecutor(act), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult res) {
                    BiometricPrompt.CryptoObject co = res.getCryptoObject();
                    if (co == null || co.getCipher() == null) { call.reject("no crypto", "BIO_FAILED"); return; }
                    try { done.run(co.getCipher()); } catch (Exception e) { call.reject("crypto failed", "BIO_FAILED"); }
                }

                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence msg) {
                    switch (code) {
                        case BiometricPrompt.ERROR_USER_CANCELED:
                        case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
                        case BiometricPrompt.ERROR_CANCELED: call.reject("canceled", "CANCELED"); break;
                        case BiometricPrompt.ERROR_LOCKOUT:
                        case BiometricPrompt.ERROR_LOCKOUT_PERMANENT: call.reject("locked", "BIO_LOCKED"); break;
                        default: call.reject("biometric error", "BIO_FAILED");
                    }
                }
                // onAuthenticationFailed: 한 번 틀림 – 창은 그대로 있고 다시 시도 (여러 번 틀리면 ERROR_LOCKOUT)
            });
            bp.authenticate(info, new BiometricPrompt.CryptoObject(c));
        });
    }

    /** 열쇠를 꺼내 Cipher 를 준비. 새 지문 등록으로 무효면 지우고 NO_KEY */
    private Cipher cipher(PluginCall call, String a, int mode, byte[] iv) {
        try {
            SecretKey k = key(a);
            if (k == null) { call.reject("no key", "NO_KEY"); return null; }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            if (iv == null) c.init(mode, k); else c.init(mode, k, new GCMParameterSpec(128, iv));
            return c;
        } catch (java.security.UnrecoverableEntryException e) {   // 1.0.20 (관리 대조): 잠깐의 고장도 이렇게 올 수 있어 지우지는 않고 NO_KEY 만 → 웹은 비밀번호로 열고 새 바이오 열쇠를 만들 때 옛것을 정리
            call.reject("key unrecoverable", "NO_KEY");
        } catch (KeyPermanentlyInvalidatedException e) {   // 1.0.20: 일부 휴대폰(삼성 등)은 지문 새로 등록 뒤 꺼낼 때 UnrecoverableKey(Entry)Exception 으로 알림 → 같은 무효로 봄 (바이오 열쇠만 · 자료함/대화방은 비밀번호로 열림)
            try { ks().deleteEntry(a); } catch (Exception ignored) {}
            call.reject("key invalidated", "NO_KEY");
        } catch (Exception e) {
            call.reject("cipher failed", "BIO_FAILED");
        }
        return null;
    }

    @PluginMethod
    public void wrap(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        String d = call.getString("data");
        final byte[] plain = d == null ? null : Base64.decode(d, Base64.NO_WRAP);
        if (plain == null || plain.length != 32) { call.reject("data must be 32 bytes", "BAD_DATA"); return; }
        Cipher c = cipher(call, a, Cipher.ENCRYPT_MODE, null);
        if (c == null) { Arrays.fill(plain, (byte) 0); return; }
        prompt(call, c, title(call), ok -> {
            try {
                byte[] ct = ok.doFinal(plain), iv = ok.getIV();
                ByteBuffer out = ByteBuffer.allocate(1 + iv.length + ct.length);
                out.put(VER).put(iv).put(ct);
                JSObject r = new JSObject();
                r.put("value", Base64.encodeToString(out.array(), Base64.NO_WRAP));
                call.resolve(r);
            } finally { Arrays.fill(plain, (byte) 0); }
        });
    }

    @PluginMethod
    public void unwrap(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        String d = call.getString("data");
        final byte[] in = d == null ? null : Base64.decode(d, Base64.NO_WRAP);
        if (in == null || in.length < 1 + 12 + 16 || in[0] != VER) { call.reject("bad data", "BAD_DATA"); return; }
        Cipher c = cipher(call, a, Cipher.DECRYPT_MODE, Arrays.copyOfRange(in, 1, 13));
        if (c == null) return;
        prompt(call, c, title(call), ok -> {
            byte[] plain = null;
            try {
                plain = ok.doFinal(in, 13, in.length - 13);
                JSObject r = new JSObject();
                r.put("value", Base64.encodeToString(plain, Base64.NO_WRAP));
                call.resolve(r);
            } finally { if (plain != null) Arrays.fill(plain, (byte) 0); }
        });
    }

    private static String title(PluginCall call) {
        JSObject o = call.getObject("opts");
        return o != null ? o.getString("title") : null;
    }

    /* 1.0.19 바이오인증 등록 바로가기 (오너 12-30): 휴대폰의 지문·얼굴 등록 화면을 엶. 받는 값 없음(웹이 화면 이름을 정하지 못함).
       열었으면 resolve · 어느 것도 못 열면 NO_SCREEN. 등록 결과는 돌려주지 않음 → 웹이 돌아온 뒤 available() 을 다시 물음.
       AUTH(BIOMETRIC_STRONG) · setInvalidatedByBiometricEnrollment(true) 는 그대로 (새로 등록하면 옛 바이오인증 열쇠는 무효) */
    @PluginMethod
    public void enroll(PluginCall call) {
        android.app.Activity a = getActivity();
        if (a == null) { call.reject("no screen", "NO_SCREEN"); return; }
        java.util.List<android.content.Intent> tries = new java.util.ArrayList<>();
        if (Build.VERSION.SDK_INT >= 30) tries.add(new android.content.Intent(android.provider.Settings.ACTION_BIOMETRIC_ENROLL).putExtra(android.provider.Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED, AUTH));
        if (Build.VERSION.SDK_INT >= 28) tries.add(new android.content.Intent(android.provider.Settings.ACTION_FINGERPRINT_ENROLL));
        tries.add(new android.content.Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS));
        for (android.content.Intent i : tries) {
            try { a.startActivity(i); call.resolve(); return; } catch (android.content.ActivityNotFoundException | SecurityException e) { /* 다음 화면 */ }
        }
        call.reject("no screen", "NO_SCREEN");
    }

    @PluginMethod
    public void drop(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        try { KeyStore k = ks(); if (k.containsAlias(a)) k.deleteEntry(a); call.resolve(); }
        catch (Exception e) { call.reject("drop failed", "DROP_FAILED"); }
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            JSArray ids = new JSArray();
            Enumeration<String> en = ks().aliases();
            while (en.hasMoreElements()) { String s = en.nextElement(); if (s.startsWith(PFX)) ids.put(s.substring(PFX.length())); }
            JSObject r = new JSObject();
            r.put("ids", ids);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("list failed", "LIST_FAILED");
        }
    }
}
