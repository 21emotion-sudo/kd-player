package com.airportdiaries.app;

import android.app.NotificationManager;
import android.content.Context;
import androidx.test.core.app.ApplicationProvider;
import java.io.*;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.23 벨을 띄운 뒤 '울렸음' PUT: 주소가 있을 때만 · 같은 전화 한 번 · 알림이 꺼져 있으면 안 보냄 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class RingUpTest {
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
    int n() { synchronized (got) { return got.size(); } }
    Context c;
    @Before public void reset() { c = ApplicationProvider.getApplicationContext(); RingService.upId = ""; RingService.upHttpTest = true; }
    void setUp(ServerSocket s) { c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().putString("upUrl", "http://127.0.0.1:" + s.getLocalPort() + "/ring/up?id={id}").putString("picTok", "t0k").commit(); }

    @Test public void ringSendsUpOnce() throws Exception {
        ServerSocket s = srv(204); setUp(s);
        RingService.lastId = "callU001"; RingService.ring(c, "", 20000); RingService.ring(c, "", 20000); Thread.sleep(1200);
        synchronized (got) { assertEquals(1, got.size()); assertTrue(got.get(0), got.get(0).startsWith("PUT /ring/up?id=callU001 {} auth=true")); }
        s.close();
    }
    @Test public void noUrlNoSend() throws Exception {
        ServerSocket s = srv(204); c.getSharedPreferences("mnm_call", Context.MODE_PRIVATE).edit().remove("upUrl").putString("picTok", "t0k").commit();
        RingService.lastId = "callU002"; RingService.ring(c, "", 20000); Thread.sleep(800);
        assertEquals(0, n()); s.close();
    }
    @Test public void notificationsOffNoSend() throws Exception {
        ServerSocket s = srv(204); setUp(s);
        Shadows.shadowOf(c.getSystemService(NotificationManager.class)).setNotificationsEnabled(false);
        RingService.lastId = "callU003"; RingService.ring(c, "", 20000); Thread.sleep(800);
        assertEquals(0, n()); s.close();
    }
    @Test public void channelOffNoSend() throws Exception {   // 알림 종류 '걸려 온 전화'만 끔 → 벨이 안 울리니 안 보냄
        ServerSocket s = srv(204); setUp(s);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        android.app.NotificationChannel k = new android.app.NotificationChannel(RingService.CH, "걸려 온 전화", NotificationManager.IMPORTANCE_NONE); nm.createNotificationChannel(k);
        RingService.lastId = "callU005"; RingService.ring(c, "", 20000); Thread.sleep(800);
        assertEquals(0, n()); s.close();
    }
    @Test public void serverErrorIgnored() throws Exception {
        ServerSocket s = srv(500); setUp(s);
        RingService.lastId = "callU004"; RingService.ringSoft(c, 20000); Thread.sleep(1000);
        assertEquals(1, n()); s.close();   // 한 번만 · 다시 안 보냄
    }
}
