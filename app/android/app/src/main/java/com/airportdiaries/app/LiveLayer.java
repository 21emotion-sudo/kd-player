package com.airportdiaries.app;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

/**
 * 앱 실시간 갱신 (native/live.js 짝). 파일은 filesDir/live/ 아래 (JS 쪽 Filesystem Directory.Data 와 같은 곳).
 *   live/next   – JS 가 새 판을 다 받으면 그 id 를 적음 ("-" = 앱에 든 판으로 돌아감)
 *   live/active – 지금 쓰는 판 id
 *   live/trial  – 새 판 시험 중 (화면이 정상으로 뜨면 JS 가 지움). 지우지 못한 채 두 번 더 열리면 되돌림
 *   live/bad    – 되돌린 판 id (다시 받지 않음)
 * index.html 을 열 때마다 prepare() 를 불러 next → active 를 반영하고, 쓸 판의 폴더(없으면 null)를 돌려줌.
 */
public final class LiveLayer {
    private LiveLayer() {}

    static String read(File f) {
        try { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8).trim(); } catch (IOException e) { return ""; }
    }

    static void write(File f, String s) {
        try (FileOutputStream o = new FileOutputStream(f)) { o.write(s.getBytes(StandardCharsets.UTF_8)); } catch (IOException e) { }
    }

    /** 앱 빌드 번호(versionCode) – MainActivity.onCreate 가 채움 */
    static volatile String build = "";
    /** 앱에 든 판을 만든 시각(live-base.json 의 at) – 이보다 먼저 서명된 판은 받지 않음(옛 판 되돌리기 막기) */
    static volatile long baseAt = 0;

    static boolean okId(String id) { return id.matches("[A-Za-z0-9._\\-]{1,80}"); }

    public static synchronized File prepare(File filesDir) {
        File root = new File(filesDir, "live");
        /* 1.0.20 (관리 검토): 새로 깐 휴대폰은 live 폴더가 없어 'native' 표시 없이 끝났고, 첫 갱신을 받은 뒤 켤 때 표시가 없어 '앱 판이 바뀜'으로 보고
           받은 판을 지워 버렸음(두 번째 갱신에야 바뀜) → 폴더를 만들고 표시를 먼저 써 둠 */
        if (!root.isDirectory()) { if (!build.isEmpty()) { root.mkdirs(); write(new File(root, "native"), build); } return null; }
        /* 1.0.17 앱(스토어 판)이 바뀌면 받아 둔 웹 판을 모두 버리고 앱에 든 판으로 시작 – 잘못된(또는 나쁜) 받은 판이 스토어 업데이트 뒤까지 남지 않게 */
        File nat = new File(root, "native");
        String vc = build;
        if (!vc.isEmpty() && !vc.equals(read(nat))) { wipe(root); root.mkdirs(); write(nat, vc); return null; }
        File next = new File(root, "next"), active = new File(root, "active"), trial = new File(root, "trial"), bad = new File(root, "bad");
        if (next.isFile()) {
            String id = read(next);
            next.delete();
            if (id.equals("-")) { active.delete(); trial.delete(); }
            else if (okId(id) && new File(root, id).isDirectory()) { write(active, id); write(trial, "0"); }
        } else if (trial.isFile()) {
            int n = 0;
            try { n = Integer.parseInt(read(trial)); } catch (NumberFormatException e) { n = 9; }
            if (n >= 1) {
                String id = read(active);
                String old = read(bad);
                write(bad, (old.isEmpty() ? "" : old + "\n") + id);
                active.delete(); trial.delete();
            } else write(trial, String.valueOf(n + 1));
        }
        String id = read(active);
        if (id.isEmpty() || !okId(id)) return null;
        File dir = new File(root, id);
        if (!dir.isDirectory()) return null;
        if (!verify(root, dir, id)) {   // 서명이 없거나 틀림 · 옛 판으로 되돌리기 · 이 앱에 맞지 않음 → 쓰지 않고 bad 에 적음
            String old = read(bad);
            write(bad, (old.isEmpty() ? "" : old + "\n") + id);
            active.delete(); trial.delete(); files = null;
            return null;
        }
        return dir;
    }

    /* 12-27 오너 승인 서명 (native/live.js · app/scripts/sign-live.mjs 와 짝)
       live/<id>/.m.json = 서명한 manifest 글자 그대로 · .m.sig = ECDSA P-256 SHA-256 서명(r||s base64).
       확인: 서명 · id · minNative · 서명 시각(at)이 전에 받은 판보다 늦은지(옛 판 되돌리기 막기). 통과하면 파일별 sha256 표를 기억해 fileFor 가 파일마다 확인 */
    static final String PUB = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAExBEDX1+rhDan8ZEhvsERgojtKZkg1EQzhuRyDF9BTC0WYeHcMGpaIfSAlaNlaASVScTMr/pBF2dIk6INe9x+Og==";
    private static volatile java.util.Map<String, String> files = null;
    private static volatile File filesDir0 = null;

    static boolean verify(File root, File dir, String id) {
        try {
            byte[] text = Files.readAllBytes(new File(dir, ".m.json").toPath());
            byte[] rs = android.util.Base64.decode(read(new File(dir, ".m.sig")), android.util.Base64.DEFAULT);
            if (rs.length != 64) return false;
            java.security.PublicKey k = java.security.KeyFactory.getInstance("EC").generatePublic(new java.security.spec.X509EncodedKeySpec(android.util.Base64.decode(PUB, android.util.Base64.DEFAULT)));
            java.security.Signature v = java.security.Signature.getInstance("SHA256withECDSA");
            v.initVerify(k); v.update(text);
            if (!v.verify(der(rs))) return false;
            org.json.JSONObject m = new org.json.JSONObject(new String(text, StandardCharsets.UTF_8));
            if (!id.equals(m.optString("id"))) return false;
            long nat = 0; try { nat = Long.parseLong(build); } catch (Exception e) { }
            if (nat > 0 && nat < m.optLong("minNative", 0)) return false;
            long at = m.optLong("at", 0), seen = 0;
            File sf = new File(root, "seen");
            try { seen = Long.parseLong(read(sf)); } catch (Exception e) { }
            seen = Math.max(seen, baseAt);
            if (at <= 0 || at < seen) return false;
            if (at > seen) write(sf, String.valueOf(at));
            org.json.JSONObject f = m.getJSONObject("files");
            java.util.HashMap<String, String> map = new java.util.HashMap<>();
            for (java.util.Iterator<String> it = f.keys(); it.hasNext(); ) { String p = it.next(); map.put(p, f.getString(p)); }
            files = map; filesDir0 = dir;
            return true;
        } catch (Throwable e) { return false; }
    }

    /** r||s(각 32바이트) → DER (안드로이드 Signature 가 받는 모양) */
    static byte[] der(byte[] rs) {
        byte[] r = int1(java.util.Arrays.copyOfRange(rs, 0, 32)), s = int1(java.util.Arrays.copyOfRange(rs, 32, 64));
        byte[] o = new byte[6 + r.length + s.length];
        o[0] = 0x30; o[1] = (byte) (4 + r.length + s.length); o[2] = 0x02; o[3] = (byte) r.length;
        System.arraycopy(r, 0, o, 4, r.length); o[4 + r.length] = 0x02; o[5 + r.length] = (byte) s.length;
        System.arraycopy(s, 0, o, 6 + r.length, s.length);
        return o;
    }
    private static byte[] int1(byte[] x) {
        int i = 0; while (i < x.length - 1 && x[i] == 0 && (x[i + 1] & 0x80) == 0) i++;
        byte[] t = java.util.Arrays.copyOfRange(x, i, x.length);
        if ((t[0] & 0x80) != 0) { byte[] u = new byte[t.length + 1]; System.arraycopy(t, 0, u, 1, t.length); return u; }
        return t;
    }

    static String sha256(File f) {
        try {
            java.security.MessageDigest d = java.security.MessageDigest.getInstance("SHA-256");
            try (java.io.InputStream in = new java.io.FileInputStream(f)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) d.update(b, 0, n); }
            StringBuilder sb = new StringBuilder(); for (byte x : d.digest()) sb.append(String.format("%02x", x)); return sb.toString();
        } catch (Exception e) { return ""; }
    }

    static void wipe(File f) {
        File[] k = f.listFiles();
        if (k != null) for (File c : k) { if (c.isDirectory()) wipe(c); c.delete(); }
    }

    /** 요청 경로(/index.html, /native/store.js …)에 맞는 받은 파일. 없거나 이상한 경로면 null */
    public static File fileFor(File dir, String path) {
        if (dir == null || path == null || path.contains("..")) return null;
        String p = path.startsWith("/") ? path.substring(1) : path;
        if (p.isEmpty() || p.startsWith(".")) return null;
        java.util.Map<String, String> map = files;
        if (map == null || filesDir0 == null || !dir.equals(filesDir0)) return null;   // 서명 확인을 통과한 판만
        String h = map.get(p);
        if (h == null) return null;                     // 서명한 목록에 없는 파일은 주지 않음
        File f = new File(dir, p);
        if (!f.isFile()) return null;                   // 앱에 든 것과 같아 받지 않은 파일 → 앱에 든 파일
        return h.equalsIgnoreCase(sha256(f)) ? f : null; // 받은 뒤 바뀐 파일(다른 코드가 고친 것)은 쓰지 않음
    }
}
