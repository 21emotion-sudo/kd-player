package com.airportdiaries.app;

import android.app.NotificationManager;
import android.content.Context;
import androidx.test.core.app.ApplicationProvider;
import java.io.*;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class BusyPutTest {
    final List<String> got = new ArrayList<>();
    ServerSocket srv(int code) throws Exception {   // 아주 작은 HTTP 서버 (요청 줄 · Authorization 유무 · 본문만 적음)
        ServerSocket ss = new ServerSocket(0, 50, java.net.InetAddress.getByName("127.0.0.1"));
        Thread t = new Thread(() -> { while (!ss.isClosed()) { try (Socket k = ss.accept()) {
            BufferedReader r = new BufferedReader(new InputStreamReader(k.getInputStream(), "UTF-8"));
            String line = r.readLine(); if (line == null) continue; String[] rq = line.split(" "); int len = 0; boolean auth = false; String h;
            while ((h = r.readLine()) != null && !h.isEmpty()) { String lh = h.toLowerCase(); if (lh.startsWith("content-length:")) len = Integer.parseInt(h.substring(15).trim()); if (lh.startsWith("authorization:")) auth = true; }
            char[] b = new char[len]; int n = 0; while (n < len) { int m = r.read(b, n, len - n); if (m < 0) break; n += m; }
            synchronized (got) { got.add(rq[0] + " " + rq[1] + " " + new String(b, 0, n) + " auth=" + auth); }
            if (code == 0) continue;   // 답 없이 끊음 = 인터넷 오류
            OutputStream o = k.getOutputStream(); o.write(("HTTP/1.1 " + code + " X\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes()); o.flush();
        } catch (Exception e) { } } }); t.setDaemon(true); t.start(); return ss;
    }
    void waitN(int n) throws Exception { for (int i = 0; i < 50; i++) { synchronized (got) { if (got.size() >= n) return; } Thread.sleep(50); } }
    int notes(Context c) { return Shadows.shadowOf(c.getSystemService(NotificationManager.class)).getAllNotifications().size(); }

    void setup(Context c, ServerSocket s, int mode) {
        c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putString("rejUrl", "http://127.0.0.1:" + s.getLocalPort() + "/ring?id={id}").putString("picTok", "t0k").commit();
        ((android.media.AudioManager) c.getSystemService(Context.AUDIO_SERVICE)).setMode(mode);
        IncomingActivity.busyGapMs = 300;
    }
    int n() { synchronized (got) { return got.size(); } }

    @Test public void ok204_retriesOnceWhileRinging() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(204); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        RingService.lastId = "callA001"; RingService.ringSoft(c, 20000); RingService.ringSoft(c, 20000); Thread.sleep(1500);
        synchronized (got) { System.out.println("A got=" + got); assertEquals(2, got.size()); assertTrue(got.get(0).startsWith("PUT /ring?id=callA001 {\"id\":\"callA001\"} auth=true")); assertTrue(got.get(1).startsWith("PUT /ring?id=callA001 {\"id\":\"callA001\"}")); }
        assertEquals(1, notes(c)); s.close();
    }
    @Test public void notFound_noRetry() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(404); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        RingService.lastId = "callB001"; RingService.ringSoft(c, 20000); Thread.sleep(1200);
        System.out.println("B n=" + n()); assertEquals(1, n()); assertEquals(1, notes(c)); s.close();
    }
    @Test public void netError_retries() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(0); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        RingService.lastId = "callC001"; RingService.ringSoft(c, 20000); Thread.sleep(1500);
        System.out.println("C n=" + n()); assertEquals(2, n()); assertEquals(1, notes(c)); s.close();
    }
    @Test public void otherCallEnded_noRetry() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(204); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        RingService.lastId = "callD001"; RingService.ringSoft(c, 20000); Thread.sleep(100);
        ((android.media.AudioManager) c.getSystemService(Context.AUDIO_SERVICE)).setMode(android.media.AudioManager.MODE_NORMAL); Thread.sleep(1200);
        System.out.println("D n=" + n()); assertEquals(1, n()); s.close();
    }
    @Test public void ringStopped_noRetry() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(204); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        RingService.lastId = "callE001"; RingService.ringSoft(c, 20000); Thread.sleep(100); RingService.cancel0(c); Thread.sleep(1200);
        System.out.println("E n=" + n()); assertEquals(1, n()); s.close();
    }
    @Test public void newCall_noRetryForOld() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(404); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        RingService.lastId = "callF001"; RingService.ringSoft(c, 20000); Thread.sleep(400);
        RingService.lastId = "callF002"; RingService.ringSoft(c, 20000); Thread.sleep(800);
        synchronized (got) { System.out.println("F got=" + got); assertEquals(2, got.size()); assertTrue(got.get(1).contains("callF002")); }
        s.close();
    }
    @Test public void rejectStaysPost() throws Exception {
        Context c = ApplicationProvider.getApplicationContext(); ServerSocket s = srv(204); setup(c, s, android.media.AudioManager.MODE_IN_CALL);
        IncomingActivity.rejPost(c, "callG001", null); Thread.sleep(1200);
        synchronized (got) { System.out.println("G got=" + got); assertEquals(1, got.size()); assertTrue(got.get(0).startsWith("POST /ring?id=callG001 {\"id\":\"callG001\"}")); }
        s.close();
    }
    @Test public void noServerStillNotifies() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putString("rejUrl", "http://127.0.0.1:1/ring?id={id}").putString("picTok", "t").commit();
        RingService.lastId = "callH001"; RingService.ringSoft(c, 20000); Thread.sleep(500);
        assertEquals(1, notes(c));
    }
}
