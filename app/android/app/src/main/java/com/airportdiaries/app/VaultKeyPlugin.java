package com.airportdiaries.app;

import android.content.pm.PackageManager;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.security.keystore.StrongBoxUnavailableException;
import android.util.Base64;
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
 * 비밀 자료함 – 방 열쇠를 휴대폰 보안 칩(Android Keystore) 열쇠로 한 번 더 잠그기 (1.0.7 · 자료함 1.9.0)
 * - 칩 안 AES-256-GCM 열쇠: 방마다 하나 (별칭 mnm.vk.<id>). 밖으로 꺼낼 수 없음. StrongBox 가 있으면 StrongBox, 없으면 TEE.
 * - Keystore 열쇠는 기기 밖으로 나가지 않음 → 자동 백업·다른 기기로 옮겨지지 않음 (잠긴 값만 백업돼도 열 수 없음).
 * - 인터넷 필요 없음. 열쇠 값과 wrap/unwrap 내용은 기록(log)에 남기지 않음.
 * - 부르는 곳: Capacitor 브리지는 앱 화면 주소(https://localhost)에서만 열림 (addWebMessageListener 허용 주소 규칙). 다른 사이트는 외부 브라우저로 열림.
 * 웹: Capacitor.registerPlugin('VaultKey') – available · make · wrap · unwrap · drop · list (native/vaultkey.js → window.KDP_VKEY)
 * 잠긴 값 형식: base64( 1바이트 판 번호 1 | 12바이트 IV | 암호문+16바이트 태그 )
 */
@CapacitorPlugin(name = "VaultKey")
public class VaultKeyPlugin extends Plugin {
    private static final String KS = "AndroidKeyStore";
    private static final String PFX = "mnm.vk.";
    private static final Pattern ID = Pattern.compile("^[A-Za-z0-9]{1,40}$");
    private static final byte VER = 1;

    private static KeyStore ks() throws Exception {
        KeyStore k = KeyStore.getInstance(KS);
        k.load(null);
        return k;
    }

    private static String alias(PluginCall call) {
        String id = call.getString("id");
        if (id == null || !ID.matcher(id).matches()) return null;
        return PFX + id;
    }

    private static SecretKey key(String a) throws Exception {
        KeyStore.Entry e = ks().getEntry(a, null);
        return e instanceof KeyStore.SecretKeyEntry ? ((KeyStore.SecretKeyEntry) e).getSecretKey() : null;
    }

    private boolean strongBox() {
        return Build.VERSION.SDK_INT >= 28 && getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE);
    }

    private void gen(String a, boolean sb) throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(a, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true);
        if (sb && Build.VERSION.SDK_INT >= 28) b.setIsStrongBoxBacked(true);
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        g.init(b.build());
        g.generateKey();
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        boolean ok;
        try { ks(); ok = true; } catch (Exception e) { ok = false; }
        r.put("value", ok);
        r.put("strongBox", ok && strongBox());
        call.resolve(r);
    }

    /** 칩 안에 새 열쇠. 같은 id 열쇠가 이미 있으면 그대로 두고 existed=true (방을 잠근 열쇠를 실수로 바꾸지 않게) */
    @PluginMethod
    public void make(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        try {
            JSObject r = new JSObject();
            if (ks().containsAlias(a)) { r.put("existed", true); r.put("strongBox", false); call.resolve(r); return; }
            boolean sb = false;
            if (strongBox()) {
                try { gen(a, true); sb = true; }
                catch (StrongBoxUnavailableException e) { gen(a, false); }
                catch (Exception e) { try { ks().deleteEntry(a); } catch (Exception ignored) {} gen(a, false); }
            } else gen(a, false);
            r.put("existed", false);
            r.put("strongBox", sb);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("make failed", "MAKE_FAILED");
        }
    }

    @PluginMethod
    public void wrap(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        byte[] plain = null;
        try {
            String d = call.getString("data");
            plain = d == null ? null : Base64.decode(d, Base64.NO_WRAP);
            if (plain == null || plain.length != 32) { call.reject("data must be 32 bytes", "BAD_DATA"); return; }
            SecretKey k = key(a);
            if (k == null) { call.reject("no key", "NO_KEY"); return; }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, k);
            byte[] iv = c.getIV(), ct = c.doFinal(plain);
            ByteBuffer out = ByteBuffer.allocate(1 + iv.length + ct.length);
            out.put(VER).put(iv).put(ct);
            JSObject r = new JSObject();
            r.put("value", Base64.encodeToString(out.array(), Base64.NO_WRAP));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("wrap failed", "WRAP_FAILED");
        } finally {
            if (plain != null) Arrays.fill(plain, (byte) 0);
        }
    }

    @PluginMethod
    public void unwrap(PluginCall call) {
        String a = alias(call);
        if (a == null) { call.reject("bad id", "BAD_ID"); return; }
        byte[] plain = null;
        try {
            String d = call.getString("data");
            byte[] in = d == null ? null : Base64.decode(d, Base64.NO_WRAP);
            if (in == null || in.length < 1 + 12 + 16 || in[0] != VER) { call.reject("bad data", "BAD_DATA"); return; }
            SecretKey k = key(a);
            if (k == null) { call.reject("no key", "NO_KEY"); return; }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, k, new GCMParameterSpec(128, in, 1, 12));
            plain = c.doFinal(in, 13, in.length - 13);
            JSObject r = new JSObject();
            r.put("value", Base64.encodeToString(plain, Base64.NO_WRAP));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("unwrap failed", "UNWRAP_FAILED");
        } finally {
            if (plain != null) Arrays.fill(plain, (byte) 0);
        }
    }

    /** 열쇠를 칩에서 완전히 없앰. 없는 id 여도 오류 없이 끝남 */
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
