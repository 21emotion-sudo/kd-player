package com.airportdiaries.app;

import android.content.Context;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.os.Looper;
import androidx.media3.common.Effect;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.effect.FrameDropEffect;
import androidx.media3.effect.Presentation;
import androidx.media3.transformer.AudioEncoderSettings;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.EditedMediaItemSequence;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.InAppMp4Muxer;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;
import java.util.ArrayList;
import java.util.List;
import androidx.media3.common.Metadata;
import androidx.media3.container.Mp4OrientationData;
import java.io.File;
import java.util.Set;

/* 1.0.26 동영상을 휴대폰 칩(하드웨어 코덱)으로 줄이기 — 규칙은 웹(lib/vault-video.js shrink)과 같게 (관리 01-02)
   비트레이트 = min(vbps 또는 1.8M, limit×8×0.9/sec − 128k) · 1.1M 보다 낮으면 480p(긴 쪽 854 · 짧은 쪽 480) 아니면 720p(1280 · 720)
   0.3M 보다 낮으면 못 줄임 · 33fps 넘으면 30fps · H.264 + AAC 96k · 원본보다 키우지 않음
   원본이 이미 H.264 이고 720p 이하이며 줄여도 크게 안 작아지면 'small' (웹이 원본 그대로 보내는 길로)
   결과 파일: 캐시/mnm_video/<id>.mp4 · 찍은 곳 · 날짜 · 기기 정보는 지우고 방향만 남김 · 1시간 지난 것은 지움 */
final class VideoShrink {
    static final int DEF_VBPS = 1_800_000, AUDIO_BPS = 96_000;
    static final long KEEP_MS = 3_600_000L;

    static final class Plan {
        int vbps, w, h; boolean fps30; String why = "";
        boolean ok() { return why.isEmpty(); }
    }
    static int even(double v) { return Math.max(2, (int) Math.round(v / 2) * 2); }

    /** 웹과 같은 규칙. W,H: 보이는 방향의 가로 · 세로 · size: 원본 바이트 · avc: 원본이 H.264 · fps: 원본 초당 프레임 (모르면 0) */
    static Plan plan(long limit, double sec, int vbpsMax, int W, int H, long size, boolean avc, boolean audio, double fps) {
        Plan p = new Plan();
        if (W <= 0 || H <= 0 || sec <= 0 || limit <= 0) { p.why = "bad"; return p; }
        int cap = vbpsMax > 0 ? vbpsMax : DEF_VBPS;
        p.vbps = (int) Math.round(Math.min(cap, limit * 8 * 0.9 / sec - 128_000));
        int L = Math.max(W, H), S = Math.min(W, H);
        double k0 = Math.min(1, Math.min(1280.0 / L, 720.0 / S)), k = p.vbps < 1_100_000 ? Math.min(1, Math.min(854.0 / L, 480.0 / S)) : k0;
        p.w = even(W * k); p.h = even(H * k);
        if (p.vbps < 300_000) { p.why = "long"; return p; }
        if (avc && k0 == 1 && (audio ? 128_000 : 0) + p.vbps * 1.25 > size * 8 / sec) { p.why = "small"; return p; }
        p.fps30 = fps > 33;
        return p;
    }

    /** 결과에 남길 정보: 방향(Mp4OrientationData)만 · 찍은 곳 · 날짜 · 기기 이름 · XMP 는 지움 */
    static void strip(Set<Metadata.Entry> s) { s.removeIf(e -> !(e instanceof Mp4OrientationData)); }

    static File dir(Context c) { File d = new File(c.getCacheDir(), "mnm_video"); d.mkdirs(); return d; }
    static boolean okId(String id) { return id != null && id.matches("[A-Za-z0-9_-]{1,80}"); }
    static File out(Context c, String id) { return okId(id) ? new File(dir(c), id + ".mp4") : null; }
    static boolean del(Context c, String id) { File f = out(c, id); return f != null && f.delete(); }
    static int sweep(Context c, long now) {
        int n = 0; File[] fs = dir(c).listFiles(); if (fs == null) return 0;
        for (File f : fs) if (now - f.lastModified() > KEEP_MS && f.delete()) n++;
        return n;
    }

    /** 영상 정보: 보이는 방향의 가로 · 세로, 회전, 길이(초), 초당 프레임, H.264 인지, 소리가 있는지 */
    static final class Info { int W, H, rot; double dur, fps; boolean avc, audio; }
    static Info probe(File f) throws Exception {
        Info n = new Info(); MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            n.W = num(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)); n.H = num(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
            n.rot = num(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)); if (n.rot == 90 || n.rot == 270) { int t = n.W; n.W = n.H; n.H = t; }
            n.dur = num(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)) / 1000.0;
            if (android.os.Build.VERSION.SDK_INT >= 28) { int fc = num(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_FRAME_COUNT)); if (fc > 0 && n.dur > 0) n.fps = fc / n.dur; }
        } finally { try { r.release(); } catch (Exception e) { } }
        MediaExtractor x = new MediaExtractor();
        try {
            x.setDataSource(f.getAbsolutePath());
            for (int i = 0; i < x.getTrackCount(); i++) {
                MediaFormat m = x.getTrackFormat(i); String t = m.getString(MediaFormat.KEY_MIME); if (t == null) continue;
                if (t.startsWith("video/")) { n.avc = MimeTypes.VIDEO_H264.equals(t); if (n.fps <= 0 && m.containsKey(MediaFormat.KEY_FRAME_RATE)) try { n.fps = m.getInteger(MediaFormat.KEY_FRAME_RATE); } catch (Exception e) { try { n.fps = m.getFloat(MediaFormat.KEY_FRAME_RATE); } catch (Exception e2) { } } }
                if (t.startsWith("audio/")) n.audio = true;
            }
        } catch (Exception e) { } finally { x.release(); }
        return n;
    }
    static int num(String s) { try { return s == null ? 0 : (int) Math.round(Double.parseDouble(s)); } catch (Exception e) { return 0; } }

    interface Done { void done(ExportResult res, boolean ok); }
    /** 줄이기 시작 (메인 스레드에서) · 돌아온 Transformer 로 진행을 보고 멈춤 */
    static Transformer run(Context c, File src, File out, Plan p, Done d) {
        List<Effect> fx = new ArrayList<>();
        if (p.fps30) fx.add(FrameDropEffect.createDefaultFrameDropEffect(30f));
        fx.add(Presentation.createForWidthAndHeight(p.w, p.h, Presentation.LAYOUT_SCALE_TO_FIT));
        EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(android.net.Uri.fromFile(src))).setEffects(new Effects(new ArrayList<>(), fx)).build();
        Composition comp = new Composition.Builder(new EditedMediaItemSequence.Builder(item).build()).setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL).build();
        DefaultEncoderFactory enc = new DefaultEncoderFactory.Builder(c)
            .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(p.vbps).build())
            .setRequestedAudioEncoderSettings(new AudioEncoderSettings.Builder().setBitrate(AUDIO_BPS).build())
            .setEnableFallback(true).build();
        Transformer t = new Transformer.Builder(c).setVideoMimeType(MimeTypes.VIDEO_H264).setAudioMimeType(MimeTypes.AUDIO_AAC)
            .setEncoderFactory(enc).setMuxerFactory(new InAppMp4Muxer.Factory(VideoShrink::strip)).setLooper(Looper.getMainLooper())
            .addListener(new Transformer.Listener() {
                @Override public void onCompleted(Composition cc, ExportResult res) { d.done(res, true); }
                @Override public void onError(Composition cc, ExportResult res, ExportException e) { d.done(res, false); }
            }).build();
        out.delete(); t.start(comp, out.getAbsolutePath());
        return t;
    }
}
