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

    static boolean okId(String id) { return id.matches("[A-Za-z0-9._\\-]{1,80}"); }

    public static synchronized File prepare(File filesDir) {
        File root = new File(filesDir, "live");
        if (!root.isDirectory()) return null;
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
        return dir.isDirectory() ? dir : null;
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
        File f = new File(dir, p);
        return f.isFile() ? f : null;
    }
}
