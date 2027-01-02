package com.airportdiaries.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Locale;

/* 1.0.26 벨 점검 숨은 줄 [동영상 견주기] (관리 01-02): 같은 영상을 ① 휴대폰 칩(VideoShrink) ② 웹(lib/vault-video.js VaultVideo.shrink, 고치지 않고 부르기만)으로
   차례로 줄여 시간 · 크기 · 가로×세로 · 방향 · 길이 차이를 견줌. limit 62914560 (60MB). 영상 이름은 어디에도 보이지 않음 · 끝나면 시험 파일을 지움
   벨 점검 창에서 [닫기]를 길게 누르면 열림 · 통화 중에는 안 함 */
public class VideoBenchActivity extends Activity {
    static final long LIMIT = 62_914_560L;
    static volatile String nat = "", srcLine = "";   // 칩 결과 · 원본 정보 (웹 결과와 함께 보임)
    static volatile double natMs, srcDur; static volatile boolean srcPortrait;
    private final Handler main = new Handler(Looper.getMainLooper());
    private AlertDialog dlg; private Transformer tf; private long t0;

    static File dir(android.content.Context c) { File d = new File(c.getCacheDir(), "mnm_bench"); d.mkdirs(); return d; }
    static void wipe(android.content.Context c) { File[] fs = dir(c).listFiles(); if (fs != null) for (File f : fs) f.delete(); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (b != null) return;
        if (CallPlugin.inCall) { toast("통화 중에는 견주기를 할 수 없어요"); finish(); return; }
        try { startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).setType("video/*").addCategory(Intent.CATEGORY_OPENABLE), 7); } catch (Exception e) { finish(); }
    }

    @Override protected void onActivityResult(int rq, int rs, Intent data) {
        super.onActivityResult(rq, rs, data);
        Uri u = rs == RESULT_OK && data != null ? data.getData() : null;
        if (u == null) { finish(); return; }
        dlg = new AlertDialog.Builder(this).setTitle("동영상 견주기 (1/2 휴대폰 칩)").setMessage("영상을 읽는 중…").setCancelable(false)
            .setNegativeButton("멈춤", (d, w) -> { try { if (tf != null) tf.cancel(); } catch (Exception e) { } wipe(this); finish(); }).show();
        wipe(this); final File src = new File(dir(this), "src.mp4");
        new Thread(() -> {
            long c0 = System.currentTimeMillis(); boolean ok = false;
            try (InputStream in = getContentResolver().openInputStream(u); FileOutputStream o = new FileOutputStream(src)) { byte[] buf = new byte[1 << 16]; int n; while ((n = in.read(buf)) > 0) o.write(buf, 0, n); ok = true; } catch (Exception e) { }
            final boolean ok2 = ok; final long cms = System.currentTimeMillis() - c0;
            main.post(() -> { if (!ok2) { toast("영상을 읽지 못했어요"); wipe(this); finish(); return; } nativeRun(src, cms); });
        }).start();
    }

    private void nativeRun(File src, long copyMs) {
        VideoShrink.Info in; try { in = VideoShrink.probe(src); } catch (Exception e) { toast("영상 정보를 읽지 못했어요"); wipe(this); finish(); return; }
        srcDur = in.dur; srcPortrait = in.H > in.W;
        srcLine = String.format(Locale.KOREA, "원본: %s · %d×%d %s · %.1f초 · %.0ffps · %s\n   (파일 복사 %.1f초)", mb(src.length()), in.W, in.H, in.H > in.W ? "세로" : "가로", in.dur, in.fps, in.avc ? "H.264" : "H.264 아님", copyMs / 1000.0);
        VideoShrink.Plan p = VideoShrink.plan(LIMIT, in.dur, 0, in.W, in.H, src.length(), in.avc, in.audio, in.fps);
        if (!p.ok()) { nat = "휴대폰 칩: 안 줄임 (" + p.why + ")"; natMs = 0; toWeb(); return; }
        final File out = new File(dir(this), "chip.mp4");
        t0 = System.currentTimeMillis();
        try {
            tf = VideoShrink.run(this, src, out, p, (res, ok) -> {
                main.removeCallbacksAndMessages(null); tf = null;
                natMs = System.currentTimeMillis() - t0;
                if (!ok || out.length() <= 0) nat = String.format(Locale.KOREA, "휴대폰 칩: 실패 (%.1f초)", natMs / 1000);
                else nat = "휴대폰 칩: " + line(natMs, out.length(), out, p.vbps);
                out.delete(); toWeb();
            });
        } catch (Throwable e) { nat = "휴대폰 칩: 시작 못 함"; toWeb(); return; }
        main.postDelayed(new Runnable() { @Override public void run() {
            Transformer t = tf; if (t == null) return; ProgressHolder ph = new ProgressHolder();
            if (t.getProgress(ph) == Transformer.PROGRESS_STATE_AVAILABLE && dlg != null) dlg.setMessage("휴대폰 칩으로 줄이는 중… " + ph.progress + "%");
            main.postDelayed(this, 500);
        } }, 500);
    }

    private String line(double ms, long size, File f, int vbps) {
        try {
            VideoShrink.Info o = VideoShrink.probe(f); boolean por = o.H > o.W;
            return String.format(Locale.KOREA, "%.1f초 · %s · %d×%d %s %s · 길이 차이 %+.2f초 · %.2fM", ms / 1000, mb(size), o.W, o.H, por ? "세로" : "가로", por == srcPortrait ? "✔" : "✖", o.dur - srcDur, vbps / 1e6);
        } catch (Exception e) { return String.format(Locale.KOREA, "%.1f초 · %s", ms / 1000, mb(size)); }
    }

    /** 2단계: 앱 화면으로 돌아가 웹 줄이기 (BellCheck.maybe → VideoBenchActivity.web) */
    private void toWeb() {
        if (dlg != null) try { dlg.dismiss(); } catch (Exception e) { }
        startActivity(new Intent(this, MainActivity.class).setAction(Intent.ACTION_VIEW).putExtra("mnmBench", 1).putExtra("mnmK", RingService.key(this)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        finish();
    }

    static void web(Activity a) {
        File src = new File(dir(a), "src.mp4");
        WebView w = null; String base = null;
        try { com.getcapacitor.Bridge br = ((com.getcapacitor.BridgeActivity) a).getBridge(); w = br.getWebView(); base = br.getLocalUrl(); } catch (Throwable e) { }
        if (w == null || !src.isFile() || CallPlugin.inCall) { show(a, "웹: 할 수 없음" + (CallPlugin.inCall ? " (통화 중)" : "")); return; }
        String url = base + "/_capacitor_file_" + src.getAbsolutePath();
        String js = "(function(){window.__mnmB=null;window.__mnmBp=0;var U=" + org.json.JSONObject.quote(url) + ",L=" + LIMIT + ",S=" + srcDur + ";(async function(){try{"
            + "if(!window.VaultVideo){await new Promise(function(ok,no){var s=document.createElement('script');s.src=new URL('lib/vault-video.js',location.href).href;s.onload=ok;s.onerror=function(){no(new Error('도구를 못 불러옴'))};document.head.appendChild(s)})}"
            + "var b=await(await fetch(U,{cache:'no-store'})).blob(),f=new File([b],'v.mp4',{type:'video/mp4'}),t0=performance.now(),sec=(await VaultVideo.seconds(f))||S;"
            + "var r=await VaultVideo.shrink(f,{limit:L,sec:sec,prog:function(p){window.__mnmBp=p},hold:function(){}}),ms=Math.round(performance.now()-t0);"
            + "if(!r||r==='stop'){window.__mnmB=JSON.stringify({ok:0,ms:ms,why:String(r)});return}"
            + "var o={ok:1,ms:ms,size:r.blob.size,how:r.how},u=URL.createObjectURL(r.blob),v=document.createElement('video');v.muted=true;v.preload='metadata';"
            + "await new Promise(function(ok){v.onloadedmetadata=ok;v.onerror=ok;setTimeout(ok,5000);v.src=u});o.w=v.videoWidth;o.h=v.videoHeight;o.dur=v.duration;URL.revokeObjectURL(u);window.__mnmB=JSON.stringify(o)"
            + "}catch(e){window.__mnmB=JSON.stringify({ok:0,why:String(e&&e.message||e)})}})();return 1})()";
        final WebView wv = w; final Handler h = new Handler(Looper.getMainLooper()); final long w0 = System.currentTimeMillis();
        final AlertDialog d = new AlertDialog.Builder(a).setTitle("동영상 견주기 (2/2 웹)").setMessage("웹으로 줄이는 중…").setCancelable(false)
            .setNegativeButton("멈춤", (x, y) -> { h.removeCallbacksAndMessages(null); wipe(a); }).show();
        wv.evaluateJavascript(js, null);
        h.postDelayed(new Runnable() { @Override public void run() {
            wv.evaluateJavascript("JSON.stringify([window.__mnmB,window.__mnmBp])", v -> {
                String r = null; double p = 0;
                try { org.json.JSONArray j = new org.json.JSONArray(new org.json.JSONTokener(v).nextValue().toString()); r = j.isNull(0) ? null : j.getString(0); p = j.optDouble(1, 0); } catch (Exception e) { }
                if (r == null && System.currentTimeMillis() - w0 < 20 * 60_000) { d.setMessage(String.format(Locale.KOREA, "웹으로 줄이는 중… %.0f%%", p * 100)); h.postDelayed(this, 1000); return; }
                try { d.dismiss(); } catch (Exception e) { }
                show(a, webLine(r));
            });
        } }, 1000);
    }

    private static String webLine(String r) {
        if (r == null) return "웹: 20분 안에 끝나지 않음";
        try {
            org.json.JSONObject o = new org.json.JSONObject(r);
            if (o.optInt("ok") != 1) return "웹: 안 됨 (" + o.optString("why") + ")";
            double ms = o.optDouble("ms"); int w = o.optInt("w"), h = o.optInt("h"); boolean por = h > w;
            String s = String.format(Locale.KOREA, "웹: %.1f초 · %s · %d×%d %s %s · 길이 차이 %+.2f초 · %s", ms / 1000, mb(o.optLong("size")), w, h, por ? "세로" : "가로", por == srcPortrait ? "✔" : "✖", o.optDouble("dur") - srcDur, "copy".equals(o.optString("how")) ? "원본 그대로" : "다시 만듦");
            if (natMs > 0 && ms > 0) s += String.format(Locale.KOREA, "\n→ 휴대폰 칩이 웹보다 %.1f배 빠름", ms / natMs);
            return s;
        } catch (Exception e) { return "웹: 결과를 못 읽음"; }
    }

    private static void show(Activity a, String webLine) {
        wipe(a);
        new AlertDialog.Builder(a).setTitle("동영상 견주기 결과").setMessage(srcLine + "\n\n" + nat + "\n\n" + webLine + "\n\n(60MB 한도 · 이 화면을 사진으로 찍어 보내 주세요)").setPositiveButton("닫기", null).show();
    }

    private static String mb(long b) { return String.format(Locale.KOREA, "%.1fMB", b / 1048576.0); }
    private void toast(String s) { android.widget.Toast.makeText(getApplicationContext(), s, android.widget.Toast.LENGTH_LONG).show(); }
}
