package com.airportdiaries.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.text.TextUtils;
import android.view.MotionEvent;
import android.view.View;
import java.io.InputStream;

/* [받기] 뒤 잠깐 보이는 '연결하는 중' 덮개 — 웹 통화 화면(vault-call)과 같은 모양: 파란 하늘 사진(앱에 든 img/ui/home-sky.webp) · 얼굴 · 이름 · 상태 · 잠금 안내
   불투명 (뒤의 앱 화면이 비치지 않게) · 단추 없음 · 누르면 아무 일 없음(잠긴 화면에서 앱 안을 못 보게) */
public class ConnectView extends View {
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG), t = new Paint(Paint.ANTI_ALIAS_FLAG);
    private Bitmap sky, pic; private String name = "말앤말 친구"; private boolean priv; private float ph; private final float dp;
    private int pl, pt, pr, pb;

    public ConnectView(Context c) {
        super(c); dp = c.getResources().getDisplayMetrics().density; setClickable(true);
        try (InputStream in = c.getAssets().open("public/img/ui/home-sky.webp")) { sky = BitmapFactory.decodeStream(in); } catch (Exception e) { sky = null; }
        setOnApplyWindowInsetsListener((v, w) -> { pl = w.getSystemWindowInsetLeft(); pt = w.getSystemWindowInsetTop(); pr = w.getSystemWindowInsetRight(); pb = w.getSystemWindowInsetBottom(); invalidate(); return w; });
        setContentDescription("연결하는 중이에요");
    }
    void setName(String n) { if (n != null && !n.isEmpty()) { name = n; setContentDescription(n + "님과 연결하는 중이에요"); } invalidate(); }
    void setPhoto(Bitmap b) { pic = b; invalidate(); }
    void setPriv(boolean on) { priv = on; invalidate(); }

    @Override protected void onDraw(Canvas c) {
        float W = getWidth(), H = getHeight(); if (W <= 0 || H <= 0) return;
        p.setShader(null); p.setAlpha(255); c.drawColor(0xFF14408F);
        if (sky != null) {   // CSS: 82% 100% / auto 58%
            float sh = H * 0.58f, sw = sh * sky.getWidth() / sky.getHeight(), x = (W - sw) * 0.82f, y = H - sh;
            c.drawBitmap(sky, null, new RectF(x, y, x + sw, H), p);
        }
        p.setShader(new LinearGradient(0, 0, 0, H, new int[]{ 0xFF0B2B6F, 0xFF123A86, 0xFF14408F, 0xC714408F, 0x6B14408F, 0x800E3070, 0xEB0A2258 }, new float[]{ 0, .30f, .44f, .54f, .68f, .82f, 1 }, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, W, H, p); p.setShader(null);
        float cx = W / 2, top = pt + Math.max(40 * dp, 24 * dp), r = 52 * dp, cy = top + r;
        p.setColor(0x40000000); c.drawCircle(cx, cy + 4 * dp, r + 6 * dp, p);
        p.setColor(Color.WHITE); c.drawCircle(cx, cy, r + 4 * dp, p);
        if (pic != null) {
            BitmapShader bs = new BitmapShader(pic, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP); float s = Math.max(2 * r / pic.getWidth(), 2 * r / pic.getHeight());
            Matrix m = new Matrix(); m.setScale(s, s); m.postTranslate(cx - pic.getWidth() * s / 2, cy - pic.getHeight() * s / 2); bs.setLocalMatrix(m); p.setShader(bs); c.drawCircle(cx, cy, r, p); p.setShader(null);
        } else { p.setColor(0xFFDFE8F7); c.drawCircle(cx, cy, r, p); }
        t.setTextAlign(Paint.Align.CENTER); t.setColor(Color.WHITE);
        t.setTypeface(Typeface.DEFAULT_BOLD); t.setTextSize(30 * dp); float y = cy + r + 50 * dp;
        c.drawText(TextUtils.ellipsize(name, new android.text.TextPaint(t), W - 48 * dp, TextUtils.TruncateAt.END).toString(), cx, y, t);
        t.setTypeface(Typeface.DEFAULT); t.setTextSize(18 * dp); t.setAlpha(235); y += 36 * dp; c.drawText("연결하는 중이에요…", cx, y, t);
        t.setTextSize(14 * dp); t.setAlpha(230); y += 44 * dp; c.drawText("🔒 두 사람만 들을 수 있게 잠근 통화", cx, y, t);
        t.setColor(0xFF7CF0AE); y += 24 * dp; c.drawText("서버는 녹음 · 저장하지 않아요", cx, y, t);
        if (priv) { t.setColor(0xFFEAF1FF); t.setTextSize(12.5f * dp); y += 24 * dp; c.drawText("보안 대화방 통화", cx, y, t); y += 18 * dp; c.drawText("말앤말 대화방 서버에 통화 기록을 남기지 않아요", cx, y, t); }
        // 아래: 파란 막대 일곱 개가 천천히 오르내림 (웹 통화 화면의 소리 막대 자리)
        float by = H - pb - Math.max(120 * dp, H * 0.2f); ph += 0.04f;
        for (int i = 0; i < 7; i++) { float h = (10 + 14 * (float) Math.abs(Math.sin(ph * 3 + i * 0.6))) * dp, x = cx + (i - 3) * 14 * dp;
            p.setColor(0xFF7FAEFF); c.drawRoundRect(new RectF(x - 3.5f * dp, by - h / 2, x + 3.5f * dp, by + h / 2), 4 * dp, 4 * dp, p); }
        postInvalidateDelayed(50);
    }
    @Override public boolean onTouchEvent(MotionEvent e) { if (e.getActionMasked() == MotionEvent.ACTION_UP) performClick(); return true; }
    @Override public boolean performClick() { super.performClick(); return true; }
}
