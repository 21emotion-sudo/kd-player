package com.airportdiaries.app;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.security.SecureRandom;

/* 1.0.24 기능개선 35: 다른 앱의 '공유'로 받은 것 한 묶음을 앱 안 임시 자리(캐시 안 mnm_share/cur · 백업 안 됨)에 둠.
   모양은 관리 01-02 (아이폰과 같음): list → {at, text, items:[{id, name, mime, size}], over} · read({id, off, len}) → {d} · done({at})
   새로 공유하면 앞 묶음을 바꿈 · 하루 지나면 · 로그아웃(MnmCall.off) · clear() 때 지움.
   다른 앱이 준 이름 · 종류 · 크기는 믿지 않음: 이름은 마지막 조각만(120자) · 종류는 모양만 맞으면 · 크기는 복사하며 직접 셈 */
final class ShareBox {
    static final int MAX_ITEMS = 20;                   // 한 번 공유에 받는 개수
    static long MAX_FILE = 100L << 20;                 // 파일 하나 100MB
    static long MAX_TOTAL = 200L << 20;                // 한 묶음 모두 200MB
    static final int MAX_TEXT = 2000;                  // 글 2,000자
    static long KEEP_MS = 24L * 3600 * 1000;           // 하루
    static final int MAX_READ = 786432;                // 한 번에 읽는 양 (3의 배수 → base64 조각을 이어 붙여도 됨)
    static final Object LOCK = new Object();
    private static final SecureRandom RND = new SecureRandom();

    static File root(Context c) { File d = new File(c.getCacheDir(), "mnm_share"); d.mkdirs(); return d; }
    private static File cur(Context c) { return new File(root(c), "cur"); }

    static String cleanName(String n) {
        String s = n == null ? "" : n;
        int k = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); if (k >= 0) s = s.substring(k + 1);
        s = s.replaceAll("[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff:*?\"<>|]", "").trim();
        while (s.startsWith(".")) s = s.substring(1);
        if (s.codePointCount(0, s.length()) > 120) s = s.substring(0, s.offsetByCodePoints(0, 120));
        return s.isEmpty() ? "file" : s;
    }
    static String cleanType(String t) {
        String s = t == null ? "" : t.trim().toLowerCase(java.util.Locale.ROOT);
        int k = s.indexOf(';'); if (k >= 0) s = s.substring(0, k).trim();
        return s.matches("[a-z0-9.+-]{1,40}/[a-z0-9.+-]{1,80}") ? s : "application/octet-stream";
    }
    static String rid() { byte[] b = new byte[9]; RND.nextBytes(b); StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }
    private static boolean okId(String id) { return id != null && id.matches("[0-9a-f]{18}"); }

    /** 받는 중인 묶음 (다 받으면 commit 으로 앞 묶음과 바꿈) */
    static final class Batch {
        final Context c; final File dir; final JSONArray items = new JSONArray(); long total; int over; String text = "";
        Batch(Context c) { this.c = c; dir = new File(root(c), "in-" + rid()); dir.mkdirs(); }
        /** 파일 하나: 개수 · 크기 한도를 넘으면 빼고 over 를 셈 */
        boolean add(InputStream in, String name, String type) {
            if (items.length() >= MAX_ITEMS) { over++; return false; }
            String id = rid(); File f = new File(dir, id); long n = 0; boolean ok = false;
            try (FileOutputStream o = new FileOutputStream(f)) {
                byte[] b = new byte[65536]; int r;
                while ((r = in.read(b)) > 0) { n += r; if (n > MAX_FILE || total + n > MAX_TOTAL) break; o.write(b, 0, r); }
                ok = n <= MAX_FILE && total + n <= MAX_TOTAL;
            } catch (Exception e) { ok = false; n = -1; }
            if (!ok) { f.delete(); if (n > 0) over++; return false; }
            total += n;
            try { items.put(new JSONObject().put("id", id).put("name", cleanName(name)).put("mime", cleanType(type)).put("size", n)); } catch (Exception e) { f.delete(); return false; }
            return true;
        }
        void skip() { over++; }
        void text(String t) { String s = t == null ? "" : t.trim(); if (s.length() > MAX_TEXT) s = s.substring(0, MAX_TEXT); text = s; }
        boolean empty() { return items.length() == 0 && text.isEmpty(); }
        /** 다 받음 → 앞 묶음을 지우고 이것을 지금 묶음으로. 비었으면 버림. 받은 때(at) 를 돌려줌 (0 = 버림) */
        long commit() {
            if (empty()) { drop(); return 0; }
            try {
                long at = System.currentTimeMillis();
                JSONObject m = new JSONObject().put("at", at).put("text", text).put("items", items).put("over", over);
                File tmp = new File(dir, "meta.tmp");
                try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(m.toString().getBytes("UTF-8")); o.getFD().sync(); }
                if (!tmp.renameTo(new File(dir, "meta.json"))) { drop(); return 0; }
                synchronized (LOCK) { File cd = cur(c); rm(cd); if (!dir.renameTo(cd)) { drop(); return 0; } }
                return at;
            } catch (Exception e) { drop(); return 0; }
        }
        void drop() { rm(dir); }
    }

    static Batch begin(Context c) { sweep(c); return new Batch(c); }

    private static JSONObject meta(Context c) {
        File f = new File(cur(c), "meta.json");
        try { return new JSONObject(new String(java.nio.file.Files.readAllBytes(f.toPath()), "UTF-8")); } catch (Exception e) { return null; }
    }
    /** 지금 묶음 (없거나 하루 지났으면 빈 것) */
    static JSONObject list(Context c) {
        synchronized (LOCK) {
            sweep(c);
            JSONObject m = meta(c);
            try {
                if (m == null) return new JSONObject().put("at", 0).put("text", "").put("items", new JSONArray()).put("over", 0);
                return m;
            } catch (Exception e) { return new JSONObject(); }
        }
    }
    /** 나누어 읽기: off 부터 len 바이트 (최대 786432) · 끝이면 짧게 */
    static byte[] read(Context c, String id, long off, int len) throws Exception {
        if (!okId(id)) throw new IllegalArgumentException("bad id");
        synchronized (LOCK) {
            File f = new File(cur(c), id); if (!f.isFile()) throw new java.io.FileNotFoundException("gone");
            len = Math.max(0, Math.min(len <= 0 ? MAX_READ : len, MAX_READ));
            try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
                long size = r.length(); if (off < 0 || off > size) throw new IllegalArgumentException("bad offset");
                int n = (int) Math.min(len, size - off); byte[] b = new byte[n]; r.seek(off); r.readFully(b); return b;
            }
        }
    }
    /** 그때(at) 받은 것만 지움 · 다른 at 이면 그대로 */
    static boolean done(Context c, long at) {
        synchronized (LOCK) { JSONObject m = meta(c); if (m == null || at <= 0 || m.optLong("at") != at) return false; rm(cur(c)); return true; }
    }
    static void clear(Context c) { synchronized (LOCK) { rm(root(c)); } }
    /** 하루 지난 묶음 · 받다 만 것(1시간 넘음) 지움 */
    static void sweep(Context c) {
        synchronized (LOCK) {
            long now = System.currentTimeMillis();
            JSONObject m = meta(c);
            File cd = cur(c);
            if (cd.exists() && (m == null || now - m.optLong("at") > KEEP_MS || m.optLong("at") - now > 60000)) rm(cd);
            File[] fs = root(c).listFiles();
            if (fs != null) for (File f : fs) if (f.getName().startsWith("in-") && now - f.lastModified() > 3600000L) rm(f);
        }
    }
    static void rm(File f) { if (f == null || !f.exists()) return; File[] k = f.listFiles(); if (k != null) for (File x : k) rm(x); f.delete(); }
}
