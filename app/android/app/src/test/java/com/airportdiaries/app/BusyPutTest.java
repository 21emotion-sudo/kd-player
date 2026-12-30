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
            OutputStream o = k.getOutputStream(); o.write(("HTTP/1.1 " + code + " X\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes()); o.flush();
        } catch (Exception e) { } } }); t.setDaemon(true); t.start(); return ss;
    }
    void waitN(int n) throws Exception { for (int i = 0; i < 50; i++) { synchronized (got) { if (got.size() >= n) return; } Thread.sleep(50); } }
    int notes(Context c) { return Shadows.shadowOf(c.getSystemService(NotificationManager.class)).getAllNotifications().size(); }

    @Test public void putOncePerId_404Ok() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        ServerSocket s = srv(404);
        c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putString("rejUrl", "http://127.0.0.1:" + s.getLocalPort() + "/rej/{id}").putString("picTok", "t0k").commit();
        RingService.lastId = "call0001";
        RingService.ringSoft(c, 20000); waitN(1);
        RingService.ringSoft(c, 20000); Thread.sleep(400);
        synchronized (got) { System.out.println("got=" + got); assertEquals(1, got.size()); assertTrue(got.get(0).startsWith("PUT /rej/call0001 {\"id\":\"call0001\"} auth=true")); }
        assertEquals(1, notes(c));   // 404 이어도 알림 유지
        RingService.lastId = "call0002"; RingService.ringSoft(c, 20000); waitN(2);
        synchronized (got) { assertEquals(2, got.size()); assertTrue(got.get(1).startsWith("PUT /rej/call0002")); }
        // 거절(POST)은 그대로 POST
        IncomingActivity.rejPost(c, "call0003", null); waitN(3);
        synchronized (got) { System.out.println("got=" + got); assertTrue(got.get(2).startsWith("POST /rej/call0003")); }
        s.close();
    }

    @Test public void noServerStillNotifies() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putString("rejUrl", "http://127.0.0.1:1/rej/{id}").putString("picTok", "t").commit();
        RingService.lastId = "call0009"; RingService.ringSoft(c, 20000); Thread.sleep(500);
        assertEquals(1, notes(c));
    }
}
