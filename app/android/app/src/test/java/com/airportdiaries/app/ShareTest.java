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
        @Override public String getType(Uri u) { return "image/JPEG; x=1"; }
        @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws java.io.FileNotFoundException { return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY); }
        @Override public Uri insert(Uri u, ContentValues v) { return null; }
        @Override public int delete(Uri u, String s, String[] a) { return 0; }
        @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
    }
    @Before public void up() throws Exception {
        c = ApplicationProvider.getApplicationContext(); ShareBox.clear(c);
        ShareBox.MAX_FILE = 100L << 20; ShareBox.MAX_TOTAL = 200L << 20; ShareBox.KEEP_MS = 24L * 3600 * 1000; Src.lie = 5; Src.name = "../../shared_prefs/evil.xml";
        Src.f = File.createTempFile("src", ".bin"); try (FileOutputStream o = new FileOutputStream(Src.f)) { byte[] b = new byte[1_000_000]; for (int i = 0; i < b.length; i++) b[i] = (byte) i; o.write(b); }
        Robolectric.setupContentProvider(Src.class, "com.other.files");
    }
    @After public void down() { ShareBox.clear(c); }
    ArrayList<Uri> uris(int n) { ArrayList<Uri> l = new ArrayList<>(); for (int i = 0; i < n; i++) l.add(Uri.parse("content://com.other.files/" + i)); return l; }

    @Test public void names_and_types_cleaned() {
        assertEquals("evil.xml", ShareBox.cleanName("../../shared_prefs/evil.xml"));
        assertEquals("a.txt", ShareBox.cleanName("..\\..\\.a.txt"));
        assertEquals("file", ShareBox.cleanName("../"));
        assertEquals("abc.pdf", ShareBox.cleanName("a\u202ebc.pdf"));
        assertEquals(120, ShareBox.cleanName(new String(new char[300]).replace('\0', '가')).length());
        assertEquals("image/jpeg", ShareBox.cleanType("Image/JPEG; q=1"));
        assertEquals("application/octet-stream", ShareBox.cleanType("text/html\n<x>"));
    }
    @Test public void own_and_file_uris_refused() {
        assertFalse(ShareActivity.okUri(c, Uri.parse("file:///data/data/" + c.getPackageName() + "/shared_prefs/x.xml")));
        assertFalse(ShareActivity.okUri(c, Uri.parse("content://" + c.getPackageName() + ".fileprovider/x")));
        assertFalse(ShareActivity.okUri(c, Uri.parse("content:///x")));
        assertTrue(ShareActivity.okUri(c, Uri.parse("content://com.other.files/1")));
    }
    @Test public void take_list_read_done() throws Exception {
        long at = ShareActivity.take(c, uris(1), "https://malnmal.com 보세요", "제목", "image/*");
        assertTrue(at > 0);
        JSONObject m = ShareBox.list(c); assertEquals(at, m.getLong("at")); assertEquals("https://malnmal.com 보세요", m.getString("text")); assertEquals(0, m.getInt("over"));
        JSONObject f = m.getJSONArray("items").getJSONObject(0);
        assertEquals("evil.xml", f.getString("name")); assertEquals("image/jpeg", f.getString("mime"));
        assertEquals(1_000_000, f.getLong("size"));   // 다른 앱이 말한 5 가 아니라 직접 센 크기
        byte[] p1 = ShareBox.read(c, f.getString("id"), 0, 10_000_000); assertEquals(786432, p1.length);
        byte[] p2 = ShareBox.read(c, f.getString("id"), 786432, 786432); assertEquals(1_000_000 - 786432, p2.length); assertEquals((byte) 786432, p2[0]);
        try { ShareBox.read(c, "../shared_prefs/x", 0, 10); fail(); } catch (IllegalArgumentException e) { }
        assertFalse(ShareBox.done(c, at - 1)); assertEquals(at, ShareBox.list(c).getLong("at"));   // 다른 at 이면 안 지움
        assertTrue(ShareBox.done(c, at)); assertEquals(0, ShareBox.list(c).getLong("at"));
        try { ShareBox.read(c, f.getString("id"), 0, 10); fail(); } catch (java.io.FileNotFoundException e) { }
        assertEquals(0, new File(c.getCacheDir(), "mnm_share").list().length);
    }
    @Test public void text_only_and_limit() throws Exception {
        String big = new String(new char[5000]).replace('\0', 'a');
        long at = ShareActivity.take(c, new ArrayList<>(), big, null, "text/plain");
        JSONObject m = ShareBox.list(c); assertEquals(at, m.getLong("at")); assertEquals(2000, m.getString("text").length()); assertEquals(0, m.getJSONArray("items").length());
        assertEquals(0, ShareActivity.take(c, new ArrayList<>(), "   ", null, "text/plain"));   // 빈 것은 앞 묶음을 지우지 않음
        assertEquals(at, ShareBox.list(c).getLong("at"));
    }
    @Test public void new_share_replaces_old() throws Exception {
        long a1 = ShareActivity.take(c, uris(1), null, null, null);
        Thread.sleep(5);
        long a2 = ShareActivity.take(c, uris(2), null, null, null);
        JSONObject m = ShareBox.list(c); assertEquals(a2, m.getLong("at")); assertEquals(2, m.getJSONArray("items").length());
        assertFalse(ShareBox.done(c, a1)); assertEquals(1, new File(c.getCacheDir(), "mnm_share").list().length);
    }
    @Test public void size_and_count_limits_counted_as_over() throws Exception {
        Src.lie = -1; ShareBox.MAX_FILE = 1000;   // 크기를 숨겨도 복사하며 셈
        assertEquals(0, ShareActivity.take(c, uris(1), null, null, null));
        ShareBox.MAX_FILE = 100L << 20; ShareBox.MAX_TOTAL = 2_500_000;   // 100만 바이트 두 개까지
        long at = ShareActivity.take(c, uris(4), null, null, null);
        JSONObject m = ShareBox.list(c); assertEquals(at, m.getLong("at")); assertEquals(2, m.getJSONArray("items").length()); assertEquals(2, m.getInt("over"));
        ShareBox.MAX_TOTAL = 200L << 20; Src.lie = 5;
        at = ShareActivity.take(c, uris(25), null, null, null);
        m = ShareBox.list(c); assertEquals(ShareBox.MAX_ITEMS, m.getJSONArray("items").length()); assertEquals(5, m.getInt("over"));
    }
    @Test public void expires_after_a_day_and_clear() throws Exception {
        ShareActivity.take(c, new ArrayList<>(), "hi", null, null); assertTrue(ShareBox.list(c).getLong("at") > 0);
        ShareBox.KEEP_MS = -1; assertEquals(0, ShareBox.list(c).getLong("at"));
        ShareBox.KEEP_MS = 24L * 3600 * 1000; ShareActivity.take(c, new ArrayList<>(), "hi", null, null);
        ShareBox.clear(c); assertEquals(0, ShareBox.list(c).getLong("at"));
    }
    @Test public void wrong_action_ignored() {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://malnmal.com/"));
        assertEquals(0, ShareActivity.streams(i).size());
    }
}
