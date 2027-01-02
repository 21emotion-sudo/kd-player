package com.airportdiaries.app;

import android.content.Context;
import androidx.media3.common.Metadata;
import androidx.media3.container.MdtaMetadataEntry;
import androidx.media3.container.Mp4LocationData;
import androidx.media3.container.Mp4OrientationData;
import androidx.media3.container.Mp4TimestampData;
import androidx.media3.container.XmpData;
import androidx.test.core.app.ApplicationProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.26 동영상 줄이기 규칙 = 웹 lib/vault-video.js (관리 01-02) · 정보 지우기 · 결과 파일 정리 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class VideoShrinkTest {
    static final long MB = 1_000_000L, LIMIT = 60 * 1024 * 1024L;

    @Test public void shortHd_720p_cap18() {   // 1분 1080p 세로 → 720×1280, 1.8M
        VideoShrink.Plan p = VideoShrink.plan(LIMIT, 60, 0, 1080, 1920, 150 * MB, true, true, 30);
        assertTrue(p.ok()); assertEquals(1_800_000, p.vbps); assertEquals(720, p.w); assertEquals(1280, p.h); assertFalse(p.fps30);
    }
    @Test public void vbpsFromWeb_used() { VideoShrink.Plan p = VideoShrink.plan(LIMIT, 60, 1_200_000, 1920, 1080, 150 * MB, true, true, 30); assertEquals(1_200_000, p.vbps); assertEquals(1280, p.w); assertEquals(720, p.h); }
    @Test public void long_lowRate_480p() {   // 10분: 60MiB×8×0.9/600 − 128k ≈ 627k → 480p
        VideoShrink.Plan p = VideoShrink.plan(LIMIT, 600, 0, 1920, 1080, 900 * MB, false, true, 60);
        assertTrue(p.ok()); assertEquals(Math.round(LIMIT * 8 * 0.9 / 600 - 128_000), p.vbps); assertEquals(854, p.w); assertEquals(480, p.h); assertTrue(p.fps30);
    }
    @Test public void tooLong_refused() { assertEquals("long", VideoShrink.plan(LIMIT, 3600, 0, 1920, 1080, 2000 * MB, false, true, 30).why); }
    @Test public void smallAvc_keepOriginal() {   // 이미 작은 H.264 720p: 줄여도 안 작아짐 → small (웹이 원본 그대로)
        assertEquals("small", VideoShrink.plan(LIMIT, 60, 0, 1280, 720, 10 * MB, true, true, 30).why);
        assertTrue(VideoShrink.plan(LIMIT, 60, 0, 1280, 720, 10 * MB, false, true, 30).ok());   // HEVC 등은 줄임
        assertTrue(VideoShrink.plan(LIMIT, 60, 0, 1280, 720, 40 * MB, true, true, 30).ok());    // 큰 H.264 는 줄임
    }
    @Test public void neverUpscale_evenSizes() {
        VideoShrink.Plan p = VideoShrink.plan(LIMIT, 30, 0, 641, 359, 30 * MB, false, false, 25); assertEquals(642, p.w); assertEquals(360, p.h);
        assertEquals("bad", VideoShrink.plan(LIMIT, 0, 0, 640, 360, MB, false, false, 0).why);
    }
    @Test public void strip_keepsOnlyOrientation() {
        Set<Metadata.Entry> s = new HashSet<>();
        s.add(new Mp4OrientationData(90)); s.add(new Mp4LocationData(37.5f, 127.0f)); s.add(new Mp4TimestampData(1, 2));
        s.add(new XmpData(new byte[] {1})); s.add(new MdtaMetadataEntry("com.android.model", new byte[] {1}, 1));
        VideoShrink.strip(s); assertEquals(1, s.size()); assertTrue(s.iterator().next() instanceof Mp4OrientationData);
    }
    @Test public void files_delSweepClear() throws Exception {
        Context c = ApplicationProvider.getApplicationContext();
        assertNull(VideoShrink.out(c, "../x")); File a = VideoShrink.out(c, "a1"), b = VideoShrink.out(c, "b2");
        try (FileOutputStream o = new FileOutputStream(a)) { o.write(1); } try (FileOutputStream o = new FileOutputStream(b)) { o.write(1); }
        a.setLastModified(System.currentTimeMillis() - VideoShrink.KEEP_MS - 1000);
        assertEquals(1, VideoShrink.sweep(c, System.currentTimeMillis())); assertFalse(a.exists()); assertTrue(b.exists());
        assertTrue(VideoShrink.del(c, "b2")); assertFalse(VideoShrink.del(c, "b2"));
        try (FileOutputStream o = new FileOutputStream(b)) { o.write(1); } ShareBox.clear(c); assertFalse(b.exists());   // 로그아웃 때 함께 지움
    }
}
