package com.airportdiaries.app;

import android.os.Handler;
import android.os.Looper;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/* 1.0.26 MnmVideo: 공유로 받은 동영상을 휴대폰 칩으로 줄임 (VideoShrink 규칙 · 관리 01-02)
   shrink({id, limit, sec, vbps?}) → {ok:true, id, url, size, w, h, vbps, ms} | {ok:false, why: busy|gone|bad|long|small|big|notsmaller|stuck|stop|fail}
     ok:false 면 웹이 지금 길(WebCodecs)로 다시 함 · 원본(공유 상자)은 지우지 않음
   진행 'vprog' {id, p} · cancel({id}) → 멈추고 기다리던 shrink 에 why:'stop' · del({id}) → 결과 파일 지움 · 1시간 지난 결과는 앱이 지움 · 한 번에 하나 (겹치면 busy)
   앱이 뒤로 가도 앱 프로세스가 살아 있는 동안은 이어짐 · 30초 동안 진행이 없으면 stuck 으로 멈춤 */
@CapacitorPlugin(name = "MnmVideo")
public class VideoPlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private Transformer tf; private PluginCall cur; private String curId; private long t0, lastMove; private float lastP = -1;

    private static volatile VideoPlugin me;
    /** 1.0.26 통화가 시작되면 줄이기를 멈추고 stop 으로 답함 (통화 소리 시험 전까지 · 관리 01-02) */
    static void callStarted() { VideoPlugin p = me; if (p != null) p.main.post(() -> p.stopNow("stop")); }
    static java.util.function.BooleanSupplier IN_CALL = () -> CallPlugin.inCall;

    @Override public void load() { me = this; try { VideoShrink.sweep(getContext(), System.currentTimeMillis()); } catch (Exception e) { } }

    @PluginMethod
    public void shrink(PluginCall call) {
        String id = call.getString("id", ""); long limit = call.getLong("limit", 0L) == null ? 0 : call.getLong("limit", 0L);
        double sec = call.getDouble("sec", 0.0) == null ? 0 : call.getDouble("sec", 0.0); int vbps = call.getInt("vbps", 0) == null ? 0 : call.getInt("vbps", 0);
        synchronized (this) { if (cur != null) { no(call, "busy"); return; } }
        if (IN_CALL.getAsBoolean()) { no(call, "busy"); return; }   // 통화 중에는 시작하지 않음
        File src = ShareBox.binFile(getContext(), id), dst = VideoShrink.out(getContext(), id);
        if (src == null || dst == null) { no(call, "bad"); return; }
        if (!src.exists()) { no(call, "gone"); return; }
        VideoShrink.sweep(getContext(), System.currentTimeMillis());
        VideoShrink.Info in; try { in = VideoShrink.probe(src); } catch (Exception e) { no(call, "bad"); return; }
        VideoShrink.Plan p = VideoShrink.plan(limit, sec > 0 ? sec : in.dur, vbps, in.W, in.H, src.length(), in.avc, in.audio, in.fps);
        if (!p.ok()) { no(call, p.why); return; }
        synchronized (this) { if (cur != null) { no(call, "busy"); return; } cur = call; curId = id; }
        call.setKeepAlive(true);
        final long lim = limit, srcSize = src.length(); final File out = dst; out.delete();
        main.post(() -> start(src, out, p, lim, srcSize));
    }

    private void start(File src, File out, VideoShrink.Plan p, long limit, long srcSize) {
        try {
            t0 = lastMove = System.currentTimeMillis(); lastP = -1;
            tf = VideoShrink.run(getContext(), src, out, p, (res, ok) -> {
                if (!ok) { out.delete(); end("fail", null); return; }
                long sz = out.length();
                if (sz <= 0) { end("fail", null); out.delete(); return; }
                if (sz > limit) { out.delete(); end("big", null); return; }
                if (sz >= srcSize) { out.delete(); end("notsmaller", null); return; }
                JSObject o = new JSObject().put("ok", true).put("id", curId).put("size", sz).put("w", res.width > 0 ? res.width : p.w).put("h", res.height > 0 ? res.height : p.h).put("vbps", p.vbps).put("ms", System.currentTimeMillis() - t0)
                    .put("url", getBridge().getLocalUrl() + "/_capacitor_file_" + out.getAbsolutePath());
                end(null, o);
            });
            main.postDelayed(tick, 500);
        } catch (Throwable e) { out.delete(); end("fail", null); }
    }

    private final Runnable tick = new Runnable() { @Override public void run() {
        Transformer t = tf; if (t == null) return;
        ProgressHolder ph = new ProgressHolder(); long now = System.currentTimeMillis();
        if (t.getProgress(ph) == Transformer.PROGRESS_STATE_AVAILABLE && ph.progress != lastP) { lastP = ph.progress; lastMove = now; notifyListeners("vprog", new JSObject().put("id", curId).put("p", ph.progress / 100.0)); }
        if (now - lastMove > 30_000) { try { t.cancel(); } catch (Exception e) { } File o = VideoShrink.out(getContext(), curId); if (o != null) o.delete(); end("stuck", null); return; }
        main.postDelayed(this, 500);
    } };

    /** 끝: 기다리던 shrink 에 답하고 비움 (메인 스레드) */
    private void end(String why, JSObject ok) {
        PluginCall c; synchronized (this) { c = cur; cur = null; curId = null; }
        tf = null; main.removeCallbacks(tick);
        if (c == null) return;
        if (ok != null) c.resolve(ok); else no(c, why);
        c.setKeepAlive(false); try { getBridge().releaseCall(c); } catch (Exception e) { }
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id", "");
        main.post(() -> {
            boolean hit; synchronized (this) { hit = cur != null && (id.isEmpty() || id.equals(curId)); }
            if (hit) stopNow("stop");
            call.resolve(new JSObject().put("ok", true).put("n", hit ? 1 : 0));
        });
    }

    @PluginMethod
    public void del(PluginCall call) { call.resolve(new JSObject().put("ok", true).put("n", VideoShrink.del(getContext(), call.getString("id", "")) ? 1 : 0)); }

    /** 지금 것을 멈추고 결과 파일을 지운 뒤 why 로 답함 (메인 스레드) */
    void stopNow(String why) {
        String cid; synchronized (this) { if (cur == null) return; cid = curId; }
        try { if (tf != null) tf.cancel(); } catch (Exception e) { }
        File o = VideoShrink.out(getContext(), cid); if (o != null) o.delete();
        end(why, null);
    }
    @Override protected void handleOnDestroy() { if (me == this) me = null; main.post(() -> stopNow("stop")); }

    private static void no(PluginCall c, String why) { c.resolve(new JSObject().put("ok", false).put("why", why)); }
}
