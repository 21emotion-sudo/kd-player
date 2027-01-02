package com.airportdiaries.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import androidx.test.core.app.ApplicationProvider;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.24 기능개선 35: 공유로 받기 – 이름 · 종류 믿지 않기 · 크기 · 개수 한도 · 하루 뒤 지움 · 우리 앱 안쪽 주소 거절 · 나누어 읽기 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class ShareTest {
    Context c;
    public static class Src extends ContentProvider {   // 다른 앱 흉내: 이름은 경로가 섞인 것, 크기는 거짓으로
        static File f; static String name = "../../shared_prefs/evil.xml"; static long lie = 5;
        @Override public boolean onCreate() { return true; }
        @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { MatrixCursor m = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}); m.addRow(new Object[]{name, lie}); return m; }
        static String type = "image/JPEG; x=1";
        @Override public String getType(Uri u) { return type; }
        @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws java.io.FileNotFoundException { return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY); }
        @Override public Uri insert(Uri u, ContentValues v) { return null; }
        @Override public int delete(Uri u, String s, String[] a) { return 0; }
        @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
    }
    @Before public void up() throws Exception {
        c = ApplicationProvider.getApplicationContext(); ShareBox.clear(c);
        ShareBox.MAX_FILE = 100L << 20; ShareBox.MAX_KEEP = 50; ShareBox.KEEP_MS = 24L * 3600 * 1000; ShareBox.MAX_VIDEO = 1L << 30; ShareBox.MAX_SHARE = 1L << 30; ShareBox.READ_MAX = 100L << 20; ShareBox.FREE = File::getUsableSpace; ShareActivity.DUR = (x, u) -> -1L; Src.type = "image/JPEG; x=1";
        Src.f = File.createTempFile("src", ".bin"); try (FileOutputStream o = new FileOutputStream(Src.f)) { byte[] b = new byte[700_000]; for (int i = 0; i < b.length; i++) b[i] = (byte) i; o.write(b); }
        Robolectric.setupContentProvider(Src.class, "com.other.files");
    }
    @After public void down() { ShareBox.clear(c); }

    @Test public void names_and_types_cleaned() {
        assertEquals("evil.xml", ShareBox.cleanName("../../shared_prefs/evil.xml"));
        assertEquals("a.txt", ShareBox.cleanName("..\\..\\.a.txt"));
        assertEquals("file", ShareBox.cleanName("../"));
        assertEquals("abc.pdf", ShareBox.cleanName("a\u202ebc.pdf"));
        assertEquals("image/jpeg", ShareBox.cleanType("Image/JPEG; q=1"));
        assertEquals("application/octet-stream", ShareBox.cleanType("text/html\n<x>"));
        assertEquals("pdf", ShareBox.kind("application/pdf"));
    }
    @Test public void own_and_file_uris_refused() {
        assertFalse(ShareActivity.okUri(c, Uri.parse("file:///data/data/" + c.getPackageName() + "/shared_prefs/x.xml")));
        assertFalse(ShareActivity.okUri(c, Uri.parse("content://" + c.getPackageName() + ".fileprovider/x")));
        assertFalse(ShareActivity.okUri(c, Uri.parse("content:///x")));
        assertTrue(ShareActivity.okUri(c, Uri.parse("content://com.other.files/1")));
    }
    @Test public void take_copies_reads_in_parts_and_deletes() throws Exception {
        ArrayList<Uri> l = new ArrayList<>(); l.add(Uri.parse("content://com.other.files/1"));
        assertEquals(2, ShareActivity.take(c, l, "https://malnmal.com 보세요", "제목", "image/*"));
        JSONArray a = ShareBox.list(c); assertEquals(2, a.length());
        JSONObject f = a.getJSONObject(0).getString("kind").equals("text") ? a.getJSONObject(1) : a.getJSONObject(0);
        JSONObject t = f == a.getJSONObject(0) ? a.getJSONObject(1) : a.getJSONObject(0);
        assertEquals("evil.xml", f.getString("name")); assertEquals("image/jpeg", f.getString("type")); assertEquals("image", f.getString("kind"));
        assertEquals(700_000, f.getLong("size"));   // 다른 앱이 말한 5 가 아니라 직접 센 크기
        assertEquals(f.getString("batch"), t.getString("batch")); assertEquals("https://malnmal.com 보세요", t.getString("text"));
        byte[] p1 = ShareBox.read(c, f.getString("id"), 0, 10_000_000); assertEquals(ShareBox.MAX_READ, p1.length);
        byte[] p2 = ShareBox.read(c, f.getString("id"), 699_990, 100); assertEquals(10, p2.length); assertEquals((byte) 699_990, p2[0]);
        try { ShareBox.read(c, "../shared_prefs/x", 0, 10); fail(); } catch (IllegalArgumentException e) { }
        assertEquals(2, ShareBox.del(c, new JSONArray().put(f.getString("id")).put(t.getString("id")).put("../x")));
        assertEquals(0, ShareBox.list(c).length());
        assertEquals(0, new File(c.getCacheDir(), "mnm_share").list().length);
    }
    @Test public void too_big_skipped_and_nothing_left() throws Exception {
        ShareBox.MAX_FILE = 1000;
        try { ShareBox.addFile(c, new ByteArrayInputStream(new byte[1001]), "x", "image/png", "b"); fail(); } catch (ShareBox.Skip e) { assertEquals("big", e.why); }
        assertEquals(0, new File(c.getCacheDir(), "mnm_share").list().length);
        ArrayList<Uri> l = new ArrayList<>(); l.add(Uri.parse("content://com.other.files/1"));
        Src.lie = -1; assertEquals(0, ShareActivity.take(c, l, null, null, null));   // 크기를 숨겨도 복사하며 셈
    }
    @Test public void count_limit_per_share_and_kept() throws Exception {
        ArrayList<Uri> l = new ArrayList<>(); for (int i = 0; i < 30; i++) l.add(Uri.parse("content://com.other.files/" + i));
        Src.lie = 5; ShareBox.MAX_FILE = 100L << 20;
        assertEquals(ShareBox.MAX_ITEMS, ShareActivity.take(c, l, null, null, null));
        ShareBox.MAX_KEEP = 5; ShareBox.trim(c, null); assertEquals(5, ShareBox.list(c).length());
    }
    @Test public void expires_after_a_day() throws Exception {
        ShareBox.addText(c, "hi", null, "b"); assertEquals(1, ShareBox.list(c).length());
        ShareBox.KEEP_MS = -1; assertEquals(0, ShareBox.list(c).length());
    }
    @Test public void empty_or_wrong_action_ignored() throws Exception {
        assertNull(ShareBox.addText(c, "  ", "", "b"));
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://malnmal.com/"));
        assertEquals(0, ShareActivity.streams(i).size());
    }
    @Test public void recreated_or_from_recents_not_taken_twice() throws Exception {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "hi");
        Robolectric.buildActivity(ShareActivity.class, i).create(new android.os.Bundle()).get();   // 되살아남
        Intent h = new Intent(i).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY);
        Robolectric.buildActivity(ShareActivity.class, h).create().get();                        // 최근 앱에서 다시 엶
        Thread.sleep(300); org.robolectric.shadows.ShadowLooper.idleMainLooper();
        assertEquals(0, ShareBox.list(c).length());
        Robolectric.buildActivity(ShareActivity.class, i).create().get();                        // 처음 공유는 받음
        for (int k = 0; k < 50 && ShareBox.list(c).length() == 0; k++) Thread.sleep(50);
        assertEquals(1, ShareBox.list(c).length());
    }
    @Test public void logout_clears() throws Exception {
        ShareBox.addText(c, "hi", null, "b"); assertEquals(1, ShareBox.list(c).length());
        ShareBox.clear(c); assertEquals(0, ShareBox.list(c).length());
    }
    // 1.0.25 (오너 01-02 '1기가까지' · 관리): 동영상 1GB · 3분 30초 · 자리 · 까닭 알림 · url · 큰 것은 read 안 됨
    @Test public void video_uses_video_limit_others_keep_100mb() throws Exception {
        ShareBox.MAX_FILE = 100_000; ShareBox.MAX_VIDEO = 2_000_000; Src.lie = -1;
        Src.type = "video/mp4"; assertEquals(1, ShareActivity.take(c, uris1(), null, null, null));   // 70만 바이트 동영상은 담김
        Src.type = "application/zip"; assertEquals(0, ShareActivity.take(c, uris1(), null, null, null)); assertEquals("big", ShareActivity.lastWhy);
    }
    @Test public void long_video_not_copied_and_reason_kept() throws Exception {
        Src.type = "video/mp4"; ShareActivity.DUR = (x, u) -> 1_200_001L;
        assertEquals(0, ShareActivity.take(c, uris1(), null, null, null)); assertEquals("long", ShareActivity.lastWhy);
        assertEquals(0, ShareBox.list(c).length());
        assertEquals("long", ShareBox.skipTake(c).getJSONObject(0).getString("why"));   // 하나도 못 담아도 까닭은 실음
        ShareActivity.DUR = (x, u) -> 1_200_000L; assertEquals(1, ShareActivity.take(c, uris1(), null, null, null));
        ShareActivity.DUR = (x, u) -> -1L; assertEquals(1, ShareActivity.take(c, uris1(), null, null, null));   // 길이를 못 읽으면 그대로
    }
    @Test public void space_checked_before_copy() throws Exception {
        Src.lie = 700_000; ShareBox.FREE = f -> 1_000_000L;   // 크기 × 2 + 200MB 보다 적음
        assertEquals(0, ShareActivity.take(c, uris1(), null, null, null)); assertEquals("space", ShareActivity.lastWhy);
    }
    @Test public void skip_reported_once_with_taken_items() throws Exception {
        ShareBox.MAX_SHARE = 1_000_000; Src.lie = -1;   // 두 번째는 이번 공유 한도(1MB)를 넘음
        java.util.ArrayList<Uri> l = new java.util.ArrayList<>(); l.add(Uri.parse("content://com.other.files/a")); l.add(Uri.parse("content://com.other.files/b"));
        assertEquals(1, ShareActivity.take(c, l, null, null, null));
        org.json.JSONArray sk = ShareBox.skipTake(c); assertEquals(1, sk.length()); assertEquals("big", sk.getJSONObject(0).getString("why")); assertEquals("evil.xml", sk.getJSONObject(0).getString("name"));
        assertEquals(0, ShareBox.skipTake(c).length());   // 한 번만
    }
    @Test public void big_file_read_refused_but_file_there() throws Exception {
        ShareBox.READ_MAX = 500_000; assertEquals(1, ShareActivity.take(c, uris1(), null, null, null));
        JSONObject f = ShareBox.list(c).getJSONObject(0);
        try { ShareBox.read(c, f.getString("id"), 0, 10); fail(); } catch (ShareBox.Skip e) { assertEquals("big", e.why); }
        File b = ShareBox.binFile(c, f.getString("id")); assertTrue(b.isFile()); assertEquals(700_000, b.length());
        assertTrue(b.getCanonicalPath().startsWith(c.getCacheDir().getCanonicalPath() + File.separator));   // Capacitor 파일 주소가 여는 곳
        assertNull(ShareBox.binFile(c, "../x"));
    }
    java.util.ArrayList<Uri> uris1() { java.util.ArrayList<Uri> l = new java.util.ArrayList<>(); l.add(Uri.parse("content://com.other.files/1")); return l; }
}
