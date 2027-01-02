package com.airportdiaries.app;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.security.SecureRandom;

/* 1.0.24 기능개선 35: 다른 앱의 '공유'로 받은 것을 앱 안 임시 자리(백업에서 빠지는 noBackupFilesDir/mnm_share)에 둠.
   화면(웹)은 MnmShare.list → read(나누어) → del 로 가져가고 지움. 하루가 지나면 저절로 지움.
   다른 앱이 준 이름 · 종류 · 크기는 믿지 않음: 이름은 마지막 조각만 · 종류는 모양만 맞으면 · 크기는 복사하며 직접 셈 */
final class ShareBox {
    static final int MAX_ITEMS = 20;                   // 한 번 공유에 받는 개수
    static int MAX_KEEP = 50;                          // 가져가지 않고 쌓인 것 (넘으면 오래된 것부터 지움)
    static long MAX_FILE = 100L << 20;                 // 파일 하나 100MB
    static final long MAX_TOTAL = 300L << 20;          // 쌓인 것 모두 300MB
    static final int MAX_TEXT = 100000;                // 글 10만 자
    static long KEEP_MS = 24L * 3600 * 1000;           // 하루
    static final int MAX_READ = 512 * 1024;            // 한 번에 읽는 양
    static final Object LOCK = new Object();
    private static final SecureRandom RND = new SecureRandom();

    static File dir(Context c) { File d = new File(c.getNoBackupFilesDir(), "mnm_share"); d.mkdirs(); return d; }

    static String cleanName(String n) {
        String s = n == null ? "" : n;
        int k = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); if (k >= 0) s = s.substring(k + 1);
        s = s.replaceAll("[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff:*?\"<>|]", "").trim();
        while (s.startsWith(".")) s = s.substring(1);
        if (s.codePointCount(0, s.length()) > 100) s = s.substring(0, s.offsetByCodePoints(0, 100));
        return s.isEmpty() ? "file" : s;
    }
    static String cleanType(String t) {
        String s = t == null ? "" : t.trim().toLowerCase(java.util.Locale.ROOT);
        int k = s.indexOf(';'); if (k >= 0) s = s.substring(0, k).trim();
        return s.matches("[a-z0-9.+-]{1,40}/[a-z0-9.+*-]{1,80}") ? s : "application/octet-stream";
    }
    static String kind(String type) {
        if (type.startsWith("image/")) return "image"; if (type.startsWith("video/")) return "video"; if (type.startsWith("audio/")) return "audio";
        if (type.equals("application/pdf")) return "pdf"; return "file";
    }
    private static String newId() { byte[] b = new byte[12]; RND.nextBytes(b); StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }
    private static boolean okId(String id) { return id != null && id.matches("[0-9a-f]{24}"); }

    /** 파일 하나를 복사해 둠. 너무 크거나 공간이 모자라면 null (반쯤 쓴 것은 지움) */
    static JSONObject addFile(Context c, InputStream in, String name, String type, String batch) throws Exception {
        String id = newId(); File d = dir(c), part = new File(d, id + ".part"), bin = new File(d, id + ".bin");
        long n = 0; boolean ok = false;
        try (FileOutputStream o = new FileOutputStream(part)) {
            byte[] b = new byte[65536]; int r;
            while ((r = in.read(b)) > 0) { n += r; if (n > MAX_FILE) return null; o.write(b, 0, r); }
            o.getFD().sync(); ok = true;
        } finally { if (!ok) part.delete(); }
        String ty = cleanType(type);
        JSONObject m = new JSONObject().put("id", id).put("batch", batch).put("kind", kind(ty)).put("name", cleanName(name)).put("type", ty).put("size", n).put("at", System.currentTimeMillis());
        synchronized (LOCK) {
            if (!part.renameTo(bin)) { part.delete(); return null; }
            writeMeta(d, id, m); trim(c, id);
        }
        return new File(d, id + ".json").exists() ? m : null;
    }
    /** 글 · 주소 */
    static JSONObject addText(Context c, String text, String subject, String batch) throws Exception {
        String t = text == null ? "" : text; if (t.length() > MAX_TEXT) t = t.substring(0, MAX_TEXT);
        String sj = subject == null ? "" : subject; if (sj.length() > 200) sj = sj.substring(0, 200);
        if (t.trim().isEmpty() && sj.trim().isEmpty()) return null;
        String id = newId();
        JSONObject m = new JSONObject().put("id", id).put("batch", batch).put("kind", "text").put("name", "").put("type", "text/plain").put("size", t.length()).put("at", System.currentTimeMillis()).put("text", t).put("subject", sj);
        synchronized (LOCK) { writeMeta(dir(c), id, m); trim(c, id); }
        return m;
    }
    private static void writeMeta(File d, String id, JSONObject m) throws Exception {
        File tmp = new File(d, id + ".jtmp");
        try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(m.toString().getBytes("UTF-8")); o.getFD().sync(); }
        if (!tmp.renameTo(new File(d, id + ".json"))) { tmp.delete(); new File(d, id + ".bin").delete(); }
    }
    private static JSONObject meta(File f) { try { return new JSONObject(new String(java.nio.file.Files.readAllBytes(f.toPath()), "UTF-8")); } catch (Exception e) { return null; } }

    /** 오래된 것 · 고아 파일 지우고, 개수 · 크기 한도를 넘으면 오래된 것부터 지움 (keep = 방금 넣은 것은 남김) */
    static void trim(Context c, String keep) {
        synchronized (LOCK) {
            File d = dir(c); long now = System.currentTimeMillis();
            java.util.List<JSONObject> all = new java.util.ArrayList<>();
            File[] fs = d.listFiles(); if (fs == null) return;
            for (File f : fs) {
                String n = f.getName();
                if (n.endsWith(".json")) { JSONObject m = meta(f); if (m == null || now - m.optLong("at") > KEEP_MS || now < m.optLong("at") - 60000) drop(d, n.substring(0, n.length() - 5)); else all.add(m); }
                else if ((n.endsWith(".part") || n.endsWith(".jtmp")) && now - f.lastModified() > 3600000L) f.delete();
                else if (n.endsWith(".bin") && !new File(d, n.substring(0, n.length() - 4) + ".json").exists() && now - f.lastModified() > 60000L) f.delete();
            }
            all.sort((a, b) -> Long.compare(a.optLong("at"), b.optLong("at")));
            long tot = 0; for (JSONObject m : all) if (!"text".equals(m.optString("kind"))) tot += m.optLong("size");
            for (int i = 0; i < all.size() && (all.size() - i > MAX_KEEP || tot > MAX_TOTAL); i++) {
                JSONObject m = all.get(i); if (m.optString("id").equals(keep)) continue;
                if (!"text".equals(m.optString("kind"))) tot -= m.optLong("size");
                drop(d, m.optString("id")); all.set(i, null);
            }
        }
    }
    private static void drop(File d, String id) { new File(d, id + ".json").delete(); new File(d, id + ".bin").delete(); }

    static JSONArray list(Context c) {
        trim(c, null);
        JSONArray a = new JSONArray(); java.util.List<JSONObject> all = new java.util.ArrayList<>();
        synchronized (LOCK) { File[] fs = dir(c).listFiles(); if (fs != null) for (File f : fs) if (f.getName().endsWith(".json")) { JSONObject m = meta(f); if (m != null) all.add(m); } }
        all.sort((x, y) -> Long.compare(x.optLong("at"), y.optLong("at")));
        for (JSONObject m : all) a.put(m);
        return a;
    }
    /** 나누어 읽기: at 부터 len 바이트 (최대 512KB) */
    static byte[] read(Context c, String id, long at, int len) throws Exception {
        if (!okId(id)) throw new IllegalArgumentException("bad id");
        File f = new File(dir(c), id + ".bin"); if (!f.exists()) throw new java.io.FileNotFoundException("gone");
        len = Math.max(0, Math.min(len <= 0 ? 256 * 1024 : len, MAX_READ));
        try (RandomAccessFile r = new RandomAccessFile(f, "r")) {
            long size = r.length(); if (at < 0 || at > size) throw new IllegalArgumentException("bad offset");
            int n = (int) Math.min(len, size - at); byte[] b = new byte[n]; r.seek(at); r.readFully(b); return b;
        }
    }
    static long size(Context c, String id) { return okId(id) ? new File(dir(c), id + ".bin").length() : -1; }
    static int del(Context c, JSONArray ids) {
        int n = 0; synchronized (LOCK) { File d = dir(c); for (int i = 0; i < ids.length(); i++) { String id = ids.optString(i); if (okId(id) && new File(d, id + ".json").exists()) { drop(d, id); n++; } } }
        return n;
    }
    static void clear(Context c) { synchronized (LOCK) { File[] fs = dir(c).listFiles(); if (fs != null) for (File f : fs) f.delete(); } }
    static String batch() { return newId(); }
}
