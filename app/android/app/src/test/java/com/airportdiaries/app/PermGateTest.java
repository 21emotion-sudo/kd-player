package com.airportdiaries.app;

import android.Manifest;
import android.net.Uri;
import android.webkit.PermissionRequest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.20 마이크 허락: 창이 떠 있는 동안 두 번째 요청 · 빈 결과 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class PermGateTest {
    static final String APP = "https://localhost";
    static class R extends PermissionRequest {
        final Uri o; final String[] res; String got = "";
        R(String origin, String... res) { o = Uri.parse(origin); this.res = res; }
        @Override public Uri getOrigin() { return o; }
        @Override public String[] getResources() { return res; }
        @Override public void grant(String[] r) { got += "grant"; }
        @Override public void deny() { got += "deny"; }
    }
    static class E implements PermGate.Env {
        final Set<String> granted = new HashSet<>(); final List<String[]> asked = new ArrayList<>();
        E() { granted.add(Manifest.permission.MODIFY_AUDIO_SETTINGS); }   // 일반 권한은 늘 있음
        @Override public boolean has(String p) { return granted.contains(p); }
        @Override public void ask(String[] ps) { asked.add(ps); }
        @Override public boolean trusted(Uri o) { return PermGate.sameOrigin(Uri.parse(APP), o); }
    }
    static final String MIC = PermissionRequest.RESOURCE_AUDIO_CAPTURE;

    @Test public void alreadyGranted_noDialog() {
        E e = new E(); e.granted.add(Manifest.permission.RECORD_AUDIO); PermGate g = new PermGate(e);
        R r = new R(APP, MIC); assertTrue(g.onRequest(r));
        assertEquals("grant", r.got); assertTrue(e.asked.isEmpty());
    }
    @Test public void secondRequestWhileDialogOpen_oneDialog_bothAnswered() {
        E e = new E(); PermGate g = new PermGate(e);
        R a = new R(APP, MIC), b = new R(APP, MIC);
        g.onRequest(a); g.onRequest(b);
        assertEquals(1, e.asked.size()); assertEquals("", a.got); assertEquals("", b.got); assertEquals(2, g.waiting());
        e.granted.add(Manifest.permission.RECORD_AUDIO); g.done();
        assertEquals("grant", a.got); assertEquals("grant", b.got); assertEquals(0, g.waiting());
    }
    @Test public void emptyResult_isDeny() {   // 창 결과가 비어 와도(권한은 실제로 없음) 허락으로 세지 않음
        E e = new E(); PermGate g = new PermGate(e);
        R a = new R(APP, MIC), b = new R(APP, MIC); g.onRequest(a); g.onRequest(b);
        g.done();
        assertEquals("deny", a.got); assertEquals("deny", b.got);
    }
    @Test public void userDenied_thenAsksAgainLater() {
        E e = new E(); PermGate g = new PermGate(e);
        R a = new R(APP, MIC); g.onRequest(a); g.done(); assertEquals("deny", a.got);
        R b = new R(APP, MIC); g.onRequest(b); assertEquals(2, e.asked.size());   // 다음 요청은 다시 창
    }
    @Test public void otherOrigin_denied() {
        E e = new E(); e.granted.add(Manifest.permission.RECORD_AUDIO); PermGate g = new PermGate(e);
        R r = new R("https://evil.example", MIC); assertTrue(g.onRequest(r));
        assertEquals("deny", r.got); assertTrue(e.asked.isEmpty());
        R p = new R("https://localhost:8443", MIC); g.onRequest(p); assertEquals("deny", p.got);
        R h = new R("http://localhost", MIC); g.onRequest(h); assertEquals("deny", h.got);
    }
    @Test public void nonMedia_passesThrough() {
        E e = new E(); PermGate g = new PermGate(e);
        R r = new R(APP, PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID); assertFalse(g.onRequest(r)); assertEquals("", r.got);
    }
    @Test public void canceledWhileWaiting_notAnswered() {
        E e = new E(); PermGate g = new PermGate(e);
        R a = new R(APP, MIC), b = new R(APP, MIC); g.onRequest(a); g.onRequest(b); g.canceled(a);
        e.granted.add(Manifest.permission.RECORD_AUDIO); g.done();
        assertEquals("", a.got); assertEquals("grant", b.got);
    }
    @Test public void needList() {
        String[] n = PermGate.need(new String[]{ MIC, PermissionRequest.RESOURCE_VIDEO_CAPTURE });
        assertArrayEquals(new String[]{ Manifest.permission.CAMERA, Manifest.permission.MODIFY_AUDIO_SETTINGS, Manifest.permission.RECORD_AUDIO }, n);
        assertEquals(0, PermGate.need(null).length);
    }
}
