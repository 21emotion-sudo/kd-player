package com.airportdiaries.app;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.text.TextUtils;
import android.text.TextPaint;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.animation.LinearInterpolator;
import androidx.core.graphics.Insets;
import androidx.core.graphics.PathParser;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/* 1.0.12 받기 화면 2안 (오너 시안 확정 문구 2026-12-27) — 세로·가로
   세로: 앱 이름 · [사진 | 이름 / 소리 막대 '음성 통화가 왔어요'] · '🔒 두 사람만 들을 수 있게 잠근 통화' 칸 · 초록 칸 '서버는 녹음 · 저장하지 않아요' · 밤 공항 그림 · [거절] [받기]
   가로: 왼쪽 사진·이름·안내·잠금 칸 | 오른쪽 [거절][받기] · 가로 초록 칸 · 공항 그림
   공항 그림은 실제 공항으로 알아볼 수 없는 일반 그림을 여기서 직접 그림. 이름·사진은 서버 답으로만 (없으면 '말앤말 친구' + 사람 그림) */
final class IncomingView extends View {
    interface Act { void no(); void yes(); }
    private final Act act; private final String app;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); private final TextPaint t = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Path call = PathParser.createPathFromPathData("M6.62,10.79c1.44,2.83 3.76,5.14 6.59,6.59l2.2,-2.2c0.27,-0.27 0.67,-0.36 1.02,-0.24 1.12,0.37 2.33,0.57 3.57,0.57 0.55,0 1,0.45 1,1V20c0,0.55 -0.45,1 -1,1 -9.39,0 -17,-7.61 -17,-17 0,-0.55 0.45,-1 1,-1h3.5c0.55,0 1,0.45 1,1 0,1.25 0.2,2.45 0.57,3.57 0.11,0.35 0.03,0.74 -0.25,1.02l-2.2,2.2z");
    private final Path end = PathParser.createPathFromPathData("M12,9c-1.6,0 -3.15,0.25 -4.6,0.72v3.1c0,0.39 -0.23,0.74 -0.56,0.9 -0.98,0.49 -1.87,1.12 -2.66,1.85 -0.18,0.18 -0.43,0.28 -0.7,0.28 -0.28,0 -0.53,-0.11 -0.71,-0.29L0.29,13.08c-0.18,-0.17 -0.29,-0.42 -0.29,-0.7 0,-0.28 0.11,-0.53 0.29,-0.71C3.34,8.78 7.46,7 12,7s8.66,1.78 11.71,4.67c0.18,0.18 0.29,0.43 0.29,0.71 0,0.28 -0.11,0.53 -0.29,0.71l-2.48,2.48c-0.18,0.18 -0.43,0.29 -0.71,0.29 -0.27,0 -0.52,-0.11 -0.7,-0.28 -0.79,-0.74 -1.69,-1.36 -2.67,-1.85 -0.33,-0.16 -0.56,-0.5 -0.56,-0.9v-3.1C15.15,9.25 13.6,9 12,9z");
    private final Path plane = PathParser.createPathFromPathData("M21,16v-2l-8,-5V3.5C13,2.67 12.33,2 11.5,2S10,2.67 10,3.5V9l-8,5v2l8,-2.5V19l-2,1.5V22l3.5,-1 3.5,1v-1.5L13,19v-5.5l8,2.5z");
    private float ph; private boolean conn;   // conn: [받기] 뒤 '연결하는 중' 덮개 (단추 없음 · 누르면 닫힘)
    private Bitmap pic; private String name = "말앤말 친구";
    private int pt, pb, pl, pr;
    private final ValueAnimator an = ValueAnimator.ofFloat(0, 1);

    IncomingView(Context c, String app, Act act) {
        super(c); this.app = app; this.act = act;
        setLayerType(LAYER_TYPE_SOFTWARE, null);
        an.setDuration(6000); an.setRepeatCount(ValueAnimator.INFINITE); an.setInterpolator(new LinearInterpolator());
        an.addUpdateListener(a -> { ph = (float) a.getAnimatedValue(); invalidate(); });
        ViewCompat.setOnApplyWindowInsetsListener(this, (v, ins) -> { Insets s = ins.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()); pt = s.top; pb = s.bottom; pl = s.left; pr = s.right; invalidate(); return ins; });
        upd();
    }
    void setPhoto(Bitmap b) { pic = b; invalidate(); }
    private boolean priv; static final String PRIV = "보안 대화방 통화 · 말앤말 대화방 서버에 통화 기록을 남기지 않아요";
    void setPriv(boolean on) { priv = on; invalidate(); }
    void connecting() { conn = true; setContentDescription(name + "님과 연결하는 중이에요"); invalidate(); }
    void setName(String n) { if (n != null && !n.trim().isEmpty()) { name = n.trim(); upd(); invalidate(); } }
    private void upd() { setContentDescription(name + "님의 음성 통화가 왔어요. 두 사람만 들을 수 있게 잠근 통화, 말앤말 서버는 녹음·저장하지 않아요. 아래 왼쪽 거절, 오른쪽 받기. 단추를 위로 밀어서 골라요"); }
    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); an.start(); ViewCompat.requestApplyInsets(this); }
    @Override protected void onDetachedFromWindow() { an.cancel(); super.onDetachedFromWindow(); }

    private float bx1, bx2, by, br;

    @Override protected void onDraw(Canvas c) {
        float W = getWidth(), H = getHeight(); if (W <= 0 || H <= 0) return;
        c.drawColor(0xFF040A22); p.setColor(Color.BLACK); p.setAlpha(255);   // 불투명 바탕 · 앞 그림(점 세 개)의 투명도가 남아 바탕이 비치던 것
        // 바탕 + 오른쪽 위 파란 빛 곡선
        p.setShader(new LinearGradient(0, 0, 0, H, new int[]{ 0xFF040A22, 0xFF081638, 0xFF0A1636 }, new float[]{ 0, 0.5f, 1 }, Shader.TileMode.CLAMP)); c.drawRect(0, 0, W, H, p);
        p.setShader(new RadialGradient(W * 1.05f, -0.05f * H, 0.9f * Math.max(W, H) * 0.6f, 0x553A7BFF, 0x003A7BFF, Shader.TileMode.CLAMP)); c.drawRect(0, 0, W, H, p); p.setShader(null);
        float L = pl, T = pt, R = W - pr, B = H - pb, w = R - L, h = B - T;
        Path arc = new Path(); arc.moveTo(L + 0.45f * w, T - 0.02f * h); arc.cubicTo(L + 0.75f * w, T + 0.02f * h, L + 0.92f * w, T + 0.10f * h, R + 0.02f * w, T + 0.22f * h);
        glowLine(c, arc, Math.min(w, h) * 0.006f, 0xFF5B8CFF, 0x664F86FF);
        boolean land = w > h * 1.1f; float u = land ? h : Math.min(w, h * 0.55f);
        t.setTypeface(Typeface.DEFAULT); t.setTextAlign(Paint.Align.CENTER); t.setColor(0xFF8E9AB8); t.setTextSize(0.034f * u);
        c.drawText(app, L + w / 2, T + 0.05f * u, t);
        if (!land) {
            float cy = T + 0.20f * h, cr = 0.12f * u, cx = L + 0.06f * w + cr;
            face(c, cx, cy, cr, u);
            float lx = cx + cr + 0.05f * u; p.setColor(0x55FFFFFF); c.drawRect(lx, cy - cr * 0.8f, lx + Math.max(1, 0.003f * u), cy + cr * 0.8f, p);
            nameBlock(c, lx + 0.045f * u, cy, R - 0.05f * w - (lx + 0.045f * u), u);
            float bxL = L + 0.06f * w, bxR = R - 0.06f * w, bh = 0.11f * u;
            lockBox(c, new RectF(bxL, T + 0.31f * h, bxR, T + 0.31f * h + bh), u);
            greenBox(c, new RectF(bxL, T + 0.31f * h + bh + 0.03f * u, bxR, T + 0.31f * h + 2 * bh + 0.03f * u), u);
            float sTop = T + 0.31f * h + 2 * bh + 0.07f * u;
            br = 0.115f * u; by = B - br - 0.11f * u;
            airport(c, L, sTop, R, by - br - 0.04f * u, u);
            bx1 = L + 0.27f * w; bx2 = R - 0.27f * w;
        } else {
            float colR = L + 0.60f * w, cr = 0.12f * u, cx = L + 0.05f * w + cr, cy = T + 0.20f * h;
            face(c, cx, cy, cr, u);
            nameBlock(c, cx + cr + 0.05f * u, cy, colR - (cx + cr + 0.05f * u), u);
            lockBox(c, new RectF(L + 0.05f * w, T + 0.37f * h, colR, T + 0.37f * h + 0.11f * u), u);
            p.setColor(0x55FFFFFF); c.drawRect(colR + 0.03f * w, T + 0.08f * h, colR + 0.03f * w + Math.max(1, 0.003f * u), T + 0.5f * h, p);
            br = 0.10f * u; by = T + 0.34f * h;   /* 1.0.19 밀어 올릴 자리 (0.24 → 0.34) */ bx1 = colR + 0.03f * w + (R - colR - 0.03f * w) * 0.3f; bx2 = colR + 0.03f * w + (R - colR - 0.03f * w) * 0.72f;
            greenBox(c, new RectF(L + 0.05f * w, T + 0.55f * h, R - 0.05f * w, T + 0.55f * h + 0.1f * u), u);
            airport(c, L, T + 0.55f * h + 0.14f * u, R, B, u);
        }
        if (conn) {   // 받은 뒤: 단추 대신 '연결하는 중' + 점 세 개
            t.setTypeface(Typeface.DEFAULT); t.setTextAlign(Paint.Align.CENTER); t.setTextSize(0.05f * u); t.setColor(Color.WHITE);
            c.drawText("연결하는 중이에요", (bx1 + bx2) / 2, by, t);
            for (int i = 0; i < 3; i++) { float k = (float) Math.abs(Math.sin((ph * 18 - i * 0.33f) * Math.PI)); p.setColor(Color.argb((int) (90 + 165 * k), 120, 200, 255)); c.drawCircle((bx1 + bx2) / 2 + (i - 1) * 0.04f * u, by + 0.06f * u, 0.009f * u, p); }
        } else {
        float d1 = drag == 1 ? dy : 0, d2 = drag == 2 ? dy : 0, th = thr();
        if (drag != 1) arrows(c, bx1, by, th); if (drag != 2) arrows(c, bx2, by, th);
        if (drag != 0) { p.setColor(0x22FFFFFF); float gx = drag == 1 ? bx1 : bx2; c.drawCircle(gx, by, br, p); }   // 처음 자리
        if (hint != null && System.currentTimeMillis() < hintUntil) {   // 그냥 눌렀을 때: '위로 밀어서 …'
            t.setTypeface(Typeface.DEFAULT); t.setTextAlign(Paint.Align.CENTER); t.setColor(Color.WHITE); t.setTextSize(0.044f * u); float tw = t.measureText(hint), hx = Math.max(L + tw / 2 + dp(16), Math.min(R - tw / 2 - dp(16), (bx1 + bx2) / 2)), hy = Math.max(T + dp(28), by - br - th * 0.55f);
            p.setColor(0xE6101E46); c.drawRoundRect(new RectF(hx - tw / 2 - dp(14), hy - t.getTextSize() * 1.05f, hx + tw / 2 + dp(14), hy + t.getTextSize() * 0.55f), dp(18), dp(18), p);
            c.drawText(hint, hx, hy, t);
        }
        button(c, bx1, by + d1, br, 0xFFFF5A5F, 0xFFD8283A, end, drag == 1 && armed);
        button(c, bx2, by + d2, br, 0xFF2FD679, 0xFF15994B, call, drag == 2 && armed);
        t.setTypeface(Typeface.DEFAULT); t.setTextAlign(Paint.Align.CENTER); t.setTextSize(0.046f * u); t.setColor(Color.WHITE);
        c.drawText("거절", bx1, by + br + 0.07f * u, t); c.drawText("받기", bx2, by + br + 0.07f * u, t);
        }
    }

    private void glowLine(Canvas c, Path path, float sw, int core, int glow) {
        p.setStyle(Paint.Style.STROKE); p.setShader(null);
        p.setStrokeWidth(sw * 5); p.setColor(glow); p.setMaskFilter(new BlurMaskFilter(sw * 6, BlurMaskFilter.Blur.NORMAL)); c.drawPath(path, p);
        p.setMaskFilter(null); p.setStrokeWidth(sw); p.setColor(core); c.drawPath(path, p); p.setStyle(Paint.Style.FILL);
    }

    private void face(Canvas c, float cx, float cy, float r, float u) {
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.004f * u);
        float q = (ph * 3) % 1f; p.setColor(Color.argb((int) (120 * (1 - q)), 90, 150, 255)); c.drawCircle(cx, cy, r * (1.05f + 0.45f * q), p);
        p.setColor(0x664F86FF); c.drawCircle(cx, cy, r * 1.08f, p); p.setStyle(Paint.Style.FILL);
        if (pic != null) {
            float sc = Math.max(2 * r / pic.getWidth(), 2 * r / pic.getHeight()); Matrix m = new Matrix(); m.setScale(sc, sc); m.postTranslate(cx - pic.getWidth() * sc / 2, cy - pic.getHeight() * sc / 2);
            BitmapShader bs = new BitmapShader(pic, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP); bs.setLocalMatrix(m); p.setShader(bs); c.drawCircle(cx, cy, r, p); p.setShader(null);
        } else {
            p.setShader(new LinearGradient(cx - r, cy - r, cx + r, cy + r, 0xFF5D6CD0, 0xFF2A5BB8, Shader.TileMode.CLAMP)); c.drawCircle(cx, cy, r, p);
            p.setShader(new LinearGradient(0, cy - r * 0.5f, 0, cy + r * 0.55f, 0xFFFFFFFF, 0xFFCFDCF5, Shader.TileMode.CLAMP));
            c.drawCircle(cx, cy - r * 0.25f, r * 0.26f, p); c.drawRoundRect(new RectF(cx - r * 0.5f, cy + r * 0.1f, cx + r * 0.5f, cy + r * 0.56f), r * 0.5f, r * 0.5f, p); p.setShader(null);
        }
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.006f * u); p.setColor(0xCC9CC2FF); c.drawCircle(cx, cy, r, p); p.setStyle(Paint.Style.FILL);
    }

    private void nameBlock(Canvas c, float x, float cy, float maxW, float u) {
        t.setTextAlign(Paint.Align.LEFT); t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); t.setColor(Color.WHITE); t.setTextSize(0.075f * u);
        while (t.measureText(name) > maxW && t.getTextSize() > 0.05f * u) t.setTextSize(t.getTextSize() * 0.94f);
        c.drawText(TextUtils.ellipsize(name, t, maxW, TextUtils.TruncateAt.END).toString(), x, cy - 0.01f * u, t);
        float bh = 0.04f * u, bw = 0.009f * u, y0 = cy + 0.065f * u;   // 소리 막대 (살짝 움직임)
        p.setColor(0xFF5B9BFF);
        for (int i = 0; i < 4; i++) { float k = 0.45f + 0.55f * (float) Math.abs(Math.sin((ph * 12 + i * 0.7f) * Math.PI)); float hh = bh * k; c.drawRoundRect(new RectF(x + i * bw * 1.9f, y0 - hh, x + i * bw * 1.9f + bw, y0), bw / 2, bw / 2, p); }
        t.setTypeface(Typeface.DEFAULT); t.setTextSize(0.042f * u); t.setColor(0xFFC9D3EA);
        c.drawText(TextUtils.ellipsize("음성 통화가 왔어요", t, maxW - 0.06f * u, TextUtils.TruncateAt.END).toString(), x + 0.06f * u, y0, t);
    }

    private void glowBox(Canvas c, RectF r, float u, int fill, int edge, int glow) {
        float rr = r.height() * 0.32f;
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.012f * u); p.setColor(glow); p.setMaskFilter(new BlurMaskFilter(0.014f * u, BlurMaskFilter.Blur.NORMAL)); c.drawRoundRect(r, rr, rr, p); p.setMaskFilter(null);
        p.setStyle(Paint.Style.FILL); p.setColor(fill); c.drawRoundRect(r, rr, rr, p);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.0035f * u); p.setColor(edge); c.drawRoundRect(r, rr, rr, p); p.setStyle(Paint.Style.FILL);
    }

    /* 칸 안: 아이콘 + 글을 가운데로 */
    private float centerRow(RectF r, float u, String txt, float icoW) {
        t.setTextAlign(Paint.Align.LEFT); t.setTypeface(Typeface.DEFAULT); t.setTextSize(Math.min(0.044f * u, r.height() * 0.42f));
        float tw = t.measureText(txt), gap = r.height() * 0.22f, all = icoW + gap + tw;
        return Math.max(r.left + r.height() * 0.3f, r.centerX() - all / 2);
    }

    private void lockBox(Canvas c, RectF r, float u) {
        glowBox(c, r, u, 0xCC0B1B4A, 0xAA6FA2FF, 0x553D7BFF);
        String txt = "두 사람만 들을 수 있게 잠근 통화"; float s = r.height() * 0.42f, x0 = centerRow(r, u, txt, s * 0.84f), x = x0 + s * 0.42f, y = r.centerY();
        p.setStyle(Paint.Style.STROKE); p.setColor(0xFFFFC93C); p.setStrokeWidth(s * 0.13f); c.drawArc(new RectF(x - s * 0.28f, y - s * 0.62f, x + s * 0.28f, y - s * 0.05f), 180, 180, false, p);
        p.setStyle(Paint.Style.FILL); c.drawRoundRect(new RectF(x - s * 0.42f, y - s * 0.22f, x + s * 0.42f, y + s * 0.45f), s * 0.1f, s * 0.1f, p);
        p.setColor(0xFF8A5A00); c.drawCircle(x, y + s * 0.08f, s * 0.08f, p);
        t.setColor(0xFFEFF3FF); c.drawText(txt, x0 + s * 0.84f + r.height() * 0.22f, y + t.getTextSize() * 0.36f, t);
    }

    private void greenBox(Canvas c, RectF r, float u) {
        if (priv) { t.setTextAlign(Paint.Align.CENTER); t.setTypeface(Typeface.DEFAULT); t.setColor(0xFFDDE7FF); t.setTextSize(Math.min(0.032f * u, r.height() * 0.3f));   // 보안 대화방 전화: 칸 아래 작은 안내
            String[] ln = PRIV.split(" · "); for (int i = 0; i < ln.length; i++) c.drawText(TextUtils.ellipsize(ln[i], t, r.width(), TextUtils.TruncateAt.END).toString(), r.centerX(), r.bottom + r.height() * 0.42f + i * t.getTextSize() * 1.3f, t); }
        glowBox(c, r, u, 0xCC0A1F3A, 0xCC3EDB86, 0x5532D27A);
        String a = "말앤말 서버는 ", g = "녹음 · 저장하지 않아요"; float s = r.height() * 0.42f;   // 보안 점검: '서버' 범위를 말앤말 서버로 좁힘
        float ts = Math.min(0.044f * u, r.height() * 0.42f), icoW = s * 1.2f, gap = r.height() * 0.22f;
        t.setTypeface(Typeface.DEFAULT); t.setTextSize(ts); float aw = t.measureText(a);
        t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); float gw = t.measureText(g);
        float room = r.width() - r.height() * 0.6f - icoW - gap; if (aw + gw > room && room > 0) { ts *= room / (aw + gw); t.setTextSize(ts); gw = t.measureText(g); t.setTypeface(Typeface.DEFAULT); aw = t.measureText(a); t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); }   // 좁은 화면이면 글자를 줄여 칸 안에
        float x0 = Math.max(r.left + r.height() * 0.3f, r.centerX() - (icoW + gap + aw + gw) / 2), x = x0 + s * 0.45f, y = r.centerY() - s * 0.1f;
        p.setStyle(Paint.Style.STROKE); p.setColor(0xFFE6ECF8); p.setStrokeWidth(s * 0.1f);   // 구름 + ✕
        Path cl = new Path(); cl.moveTo(x - s * 0.5f, y + s * 0.35f); cl.lineTo(x + s * 0.62f, y + s * 0.35f);
        cl.arcTo(new RectF(x + s * 0.32f, y - s * 0.05f, x + s * 0.82f, y + s * 0.35f), 90, -180); cl.arcTo(new RectF(x - s * 0.22f, y - s * 0.48f, x + s * 0.5f, y + s * 0.24f), -20, -160);
        cl.arcTo(new RectF(x - s * 0.62f, y - s * 0.1f, x - s * 0.2f, y + s * 0.35f), -90, -180); c.drawPath(cl, p);
        p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeWidth(s * 0.11f);
        c.drawLine(x + s * 0.02f, y + s * 0.0f, x + s * 0.26f, y + s * 0.24f, p); c.drawLine(x + s * 0.26f, y + s * 0.0f, x + s * 0.02f, y + s * 0.24f, p);
        p.setStrokeCap(Paint.Cap.BUTT); p.setStyle(Paint.Style.FILL);
        float tx = x0 + icoW + gap, ty = r.centerY() + t.getTextSize() * 0.36f;
        t.setTextAlign(Paint.Align.LEFT); t.setTypeface(Typeface.DEFAULT); t.setColor(0xFFEFF3FF); c.drawText(a, tx, ty, t);
        t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); t.setColor(0xFF9DF25A); c.drawText(g, tx + aw, ty, t); t.setTypeface(Typeface.DEFAULT);
    }

    /* 밤 공항 (시안 분위기 · 일반 그림): 푸른 지평선 빛 · 먼 산 · 낮고 긴 아치 지붕 터미널(차가운 흰 불빛 창) · 관제탑 · 활주로 불빛 · 물에 일렁이는 불빛 · 작은 비행기 */
    private void airport(Canvas c, float l, float tp, float r, float b, float u) {
        float w = r - l, h = b - tp; if (h < 20) return;
        c.save(); c.clipRect(l, tp, r, b);
        float hy = tp + h * 0.56f;
        p.setShader(new LinearGradient(0, tp, 0, hy, new int[]{ 0x00050C26, 0x66102A6A, 0xCC2353B8 }, new float[]{ 0, 0.55f, 1 }, Shader.TileMode.CLAMP)); c.drawRect(l, tp, r, hy, p);
        p.setShader(new RadialGradient(l + w * 0.5f, hy, Math.min(w * 0.55f, (hy - tp) * 1.2f), 0x664D8DFF, 0x004D8DFF, Shader.TileMode.CLAMP)); c.drawRect(l, tp, r, hy, p); p.setShader(null);
        // 먼 산 두 겹
        mount(c, l, r, hy, h * 0.20f, 0xFF12265E, 3); mount(c, l, r, hy, h * 0.12f, 0xFF0D1C4A, 11);
        // 터미널: 낮고 긴 아치 (얇은 지붕 · 촘촘한 불빛 창)
        float x0 = l + w * 0.12f, x1 = l + w * 0.82f, th = h * 0.13f, top = hy - th;
        Path roof = new Path(); roof.moveTo(x0, hy - th * 0.25f); roof.cubicTo(x0 + (x1 - x0) * 0.28f, top - th * 0.1f, x0 + (x1 - x0) * 0.66f, top - th * 0.12f, x1, hy - th * 0.4f); roof.lineTo(x1, hy); roof.lineTo(x0, hy); roof.close();
        p.setShader(new LinearGradient(0, top, 0, hy, 0xFF16306E, 0xFF0B1840, Shader.TileMode.CLAMP)); c.drawPath(roof, p); p.setShader(null);
        c.save(); c.clipPath(roof);
        java.util.Random wq = new java.util.Random(9); float cwid = w * 0.0065f, rowsH = th * 0.16f;
        for (int row = 0; row < 4; row++) { float yy = hy - th * 0.1f - (row + 1) * rowsH * 1.25f;
            for (float x = x0 + cwid; x < x1 - cwid; x += cwid * 1.6f) { float k = wq.nextFloat(); if (k < 0.15f) continue; int a = (int) (110 + 145 * k); p.setColor(wq.nextInt(5) == 0 ? Color.argb(a, 255, 214, 150) : Color.argb(a, 205, 225, 255)); c.drawRect(x, yy, x + cwid, yy + rowsH, p); } }
        c.restore();
        p.setShader(new LinearGradient(0, hy - th * 0.6f, 0, hy, 0x004D8DFF, 0x664D8DFF, Shader.TileMode.CLAMP)); c.drawPath(roof, p); p.setShader(null);
        Path edge = new Path(); edge.moveTo(x0, hy - th * 0.25f); edge.cubicTo(x0 + (x1 - x0) * 0.28f, top - th * 0.1f, x0 + (x1 - x0) * 0.66f, top - th * 0.12f, x1, hy - th * 0.4f);
        glowLine(c, edge, 0.0035f * u, 0xFFB5D2FF, 0x664F86FF);
        // 관제탑
        float tx = l + w * 0.87f, sh = h * 0.30f, sw = w * 0.012f, cy0 = hy - sh, cw = w * 0.045f, ch = h * 0.05f;
        p.setShader(new LinearGradient(tx - sw, 0, tx + sw, 0, 0xFF1E3A7E, 0xFF0F214F, Shader.TileMode.CLAMP)); c.drawRect(tx - sw / 2, cy0, tx + sw / 2, hy, p); p.setShader(null);
        p.setColor(0xFF1A3270); c.drawRect(tx - cw * 0.38f, cy0 - ch * 0.15f, tx + cw * 0.38f, cy0, p);
        Path cab = new Path(); cab.moveTo(tx - cw * 0.4f, cy0 - ch * 0.15f); cab.lineTo(tx + cw * 0.4f, cy0 - ch * 0.15f); cab.lineTo(tx + cw * 0.5f, cy0 - ch); cab.lineTo(tx - cw * 0.5f, cy0 - ch); cab.close();
        p.setColor(0xFF20397A); c.drawPath(cab, p);
        p.setColor(0xFFDDEBFF); p.setMaskFilter(new BlurMaskFilter(0.004f * u, BlurMaskFilter.Blur.SOLID)); c.drawRect(tx - cw * 0.44f, cy0 - ch * 0.82f, tx + cw * 0.44f, cy0 - ch * 0.45f, p); p.setMaskFilter(null);
        p.setColor(0xFF1A3270); c.drawRect(tx - cw * 0.52f, cy0 - ch * 1.2f, tx + cw * 0.52f, cy0 - ch, p); c.drawRect(tx - sw * 0.12f, cy0 - ch * 1.75f, tx + sw * 0.12f, cy0 - ch * 1.2f, p);
        boolean on = (ph * 12) % 1f < 0.45f; p.setColor(on ? 0xFFFF4A4A : 0x40FF4A4A); if (on) p.setMaskFilter(new BlurMaskFilter(0.005f * u, BlurMaskFilter.Blur.SOLID)); c.drawCircle(tx, cy0 - ch * 1.8f, 0.0045f * u, p); p.setMaskFilter(null);
        // 땅 · 활주로 불빛
        p.setColor(0xFF0A1638); c.drawRect(l, hy, r, hy + h * 0.02f, p);
        java.util.Random rd = new java.util.Random(5);
        for (int i = 0; i < 70; i++) { float x = l + w * (i / 70f) + rd.nextFloat() * w * 0.008f; int col = rd.nextInt(4) == 0 ? 0xFFFFD27A : 0xFFE8F0FF; p.setColor(col); c.drawCircle(x, hy + h * 0.01f, 0.002f * u, p); }
        // 물: 불빛이 세로로 길게 비치고 좌우로 일렁임
        float wy = hy + h * 0.02f, wl = b - wy;
        p.setShader(new LinearGradient(0, wy, 0, b, 0xFF0E2257, 0xFF07102E, Shader.TileMode.CLAMP)); c.drawRect(l, wy, r, b, p); p.setShader(null);
        java.util.Random rq = new java.util.Random(21); float seg = Math.max(2, wl * 0.03f);
        for (float x = l + w * 0.01f; x < r; x += w * 0.0075f) {
            boolean term = x > x0 && x < x1, tw2 = Math.abs(x - tx) < w * 0.012f; float k = rq.nextFloat();
            if (!term && !tw2 && k > 0.18f) continue; if (term && k < 0.3f) continue;
            float len = wl * (tw2 ? 0.75f : term ? 0.35f + 0.35f * rq.nextFloat() : 0.2f), wd = w * (0.0025f + 0.003f * rq.nextFloat()); boolean warm = rq.nextInt(5) == 0; float ph0 = rq.nextFloat() * 6.28f;
            for (float y = 0; y < len; y += seg) { float f = 1f - y / len; int a = (int) (170 * f * f);
                float dx = (float) Math.sin(y * 0.09f + ph * 6.283f * 4 + ph0) * w * 0.003f * (0.4f + y / len);
                p.setColor(warm ? Color.argb(a, 255, 210, 150) : Color.argb(a, 200, 222, 255)); c.drawRect(x + dx, wy + y, x + dx + wd * (1 + 0.6f * y / len), wy + y + seg * 0.7f, p); }
        }
        // 작은 비행기: 왼쪽 위로 갔다가 돌아서 오른쪽 아래로 (왔다 갔다) · 깜박이는 불빛
        boolean back = ph >= 0.5f; float q = back ? 2f - 2f * ph : 2f * ph;
        float px = l + w * (1.05f - 1.25f * q), py = tp + h * (0.30f - 0.12f * q), ps = 0.04f * u;
        Path pl2 = new Path(plane); Matrix m = new Matrix(); m.setScale(ps / 24f, ps / 24f); m.postRotate(back ? 102 : -78, 0, 0); m.postTranslate(px, py); pl2.transform(m);
        p.setColor(0xCCC9D8FF); c.drawPath(pl2, p);
        if ((ph * 20) % 1f < 0.3f) { p.setColor(0xFFFF5050); c.drawCircle(px + ps * 0.1f, py - ps * 0.05f, 0.004f * u, p); }
        p.setShader(new LinearGradient(0, b - h * 0.22f, 0, b, 0x000A1636, 0xFF0A1636, Shader.TileMode.CLAMP)); c.drawRect(l, b - h * 0.22f, r, b, p); p.setShader(null);
        p.setShader(new LinearGradient(0, tp, 0, tp + h * 0.15f, 0xFF0A1636, 0x000A1636, Shader.TileMode.CLAMP)); c.drawRect(l, tp, r, tp + h * 0.15f, p); p.setShader(null);
        c.restore();
    }

    private void mount(Canvas c, float l, float r, float base, float amp, int col, int seed) {
        Path m = new Path(); m.moveTo(l, base); float w = r - l; java.util.Random q = new java.util.Random(seed);
        float a1 = q.nextFloat() * 6, a2 = q.nextFloat() * 6;
        for (int i = 0; i <= 40; i++) { float x = l + w * i / 40f, k = i / 40f; float y = base - amp * (0.45f + 0.3f * (float) Math.sin(k * 5.3f + a1) + 0.25f * (float) Math.sin(k * 11.7f + a2)); m.lineTo(x, y); }
        m.lineTo(r, base); m.close(); p.setColor(col); c.drawPath(m, p);
    }

    /* 단추 위 작은 화살표 두 개 (위로 밀기) · 움직임 줄이기(애니메이션 끔)면 an 이 돌지 않아 가만히 있음 */
    private void arrows(Canvas c, float x, float y, float th) {
        float s = Math.min(br * 0.28f, dp(9)), gap = Math.min(dp(14), th * 0.18f), bob = (float) Math.sin(ph * Math.PI * 2 * 8) * dp(2.5f);
        p.setStyle(Paint.Style.STROKE); p.setStrokeCap(Paint.Cap.ROUND); p.setStrokeJoin(Paint.Join.ROUND); p.setStrokeWidth(dp(2.2f));
        for (int i = 0; i < 2; i++) { float ay = y - br - dp(10) - i * gap - bob; p.setColor(i == 0 ? 0xCCFFFFFF : 0x77FFFFFF);
            Path a = new Path(); a.moveTo(x - s, ay + s * 0.55f); a.lineTo(x, ay - s * 0.45f); a.lineTo(x + s, ay + s * 0.55f); c.drawPath(a, p); }
        p.setStrokeCap(Paint.Cap.BUTT); p.setStrokeJoin(Paint.Join.MITER); p.setStyle(Paint.Style.FILL);
    }

    private void button(Canvas c, float x, float y, float r, int top, int bot, Path ico, boolean pr) {
        p.setColor((bot & 0x00FFFFFF) | 0x66000000); p.setMaskFilter(new BlurMaskFilter(r * 0.35f, BlurMaskFilter.Blur.NORMAL)); c.drawCircle(x, y, r * 1.02f, p); p.setMaskFilter(null);
        float rr = pr ? r * 0.94f : r;
        p.setShader(new LinearGradient(0, y - r, 0, y + r, top, bot, Shader.TileMode.CLAMP)); c.drawCircle(x, y, rr, p); p.setShader(null);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(r * 0.03f); p.setColor(0x44FFFFFF); c.drawCircle(x, y, rr, p); p.setStyle(Paint.Style.FILL);
        Path q = new Path(ico); Matrix m = new Matrix(); float s = r * 1.05f / 24f; m.setScale(s, s); m.postTranslate(x - 12 * s, y - 12 * s); q.transform(m);
        p.setColor(Color.WHITE); c.drawPath(q, p);
    }

    /* 1.0.19 밀어서 받기 · 밀어서 거절 (오너 12-30: 주머니에서 잘못 눌리지 않게) — 앱 안 받기 화면(vault-call 0.8.0)과 같은 규칙
       단추에서 시작해 위로 약 90dp(가로·작은 화면은 위쪽 여유의 80%까지만) 밀고 떼면 실행 · 못 미치면 제자리로 · 그냥 누르면 안내 글만
       두 손가락 · 옆으로 크게 벗어남 · 단추 밖에서 시작 · ACTION_CANCEL 은 취소. 화면 읽기(TalkBack)는 IncomingActivity 의 받기·거절 동작 그대로 */
    private int drag = 0, pid = -1; private boolean track, armed; private float sx, sy, dy; private String hint; private long hintUntil; private ValueAnimator back;
    private float dp(float v) { return v * getResources().getDisplayMetrics().density; }
    private float thr() { return Math.min(dp(90), Math.max(dp(48), (by - pt - br * 1.1f) * 0.9f)); }
    private void settle() {   // 놓친 밀기: 단추를 제자리로
        track = false; armed = false; pid = -1;
        if (back != null) back.cancel();
        if (drag == 0 || dy == 0 || !(android.os.Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())) { drag = 0; dy = 0; invalidate(); return; }
        back = ValueAnimator.ofFloat(dy, 0); back.setDuration(160);
        back.addUpdateListener(a -> { dy = (float) a.getAnimatedValue(); if (dy == 0) drag = 0; invalidate(); });
        back.start();
    }
    private void tell(int d) {
        hint = d == 2 ? "위로 밀어서 받아 주세요" : "위로 밀어서 거절해 주세요"; hintUntil = System.currentTimeMillis() + 2200;
        announceForAccessibility(hint); invalidate(); postInvalidateDelayed(2300);
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        if (conn) { if (e.getActionMasked() == MotionEvent.ACTION_UP) { performClick(); act.no(); } return true; }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                float x = e.getX(), y = e.getY(); int hit = Math.hypot(x - bx1, y - by) < br * 1.3f ? 1 : Math.hypot(x - bx2, y - by) < br * 1.3f ? 2 : 0;
                if (back != null) back.cancel();
                drag = hit; dy = 0; armed = false; track = hit != 0; if (track) hint = null; pid = e.getPointerId(0); sx = x; sy = y; invalidate(); return true;
            }
            case MotionEvent.ACTION_POINTER_DOWN: if (track) settle(); return true;   // 두 손가락 이상 → 취소
            case MotionEvent.ACTION_MOVE: {
                if (!track) return true;
                int i = e.findPointerIndex(pid); if (i < 0 || e.getPointerCount() > 1) { settle(); return true; }
                float x = e.getX(i), y = e.getY(i), th = thr();
                if (Math.abs(x - sx) > Math.max(br * 1.2f, dp(64))) { settle(); return true; }   // 옆으로 크게 벗어남 → 취소
                dy = Math.max(Math.max(-(th + dp(20)), pt + br * 1.05f - by), Math.min(0, y - sy));   // 단추가 화면 위로 나가지 않게
                boolean now = -dy >= th; if (now && !armed) performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); armed = now;
                invalidate(); return true;
            }
            case MotionEvent.ACTION_UP: {
                if (!track) return true;
                int d = drag; boolean go = armed, tap = -dy < dp(12);
                if (go) { track = false; armed = false; pid = -1; invalidate(); performClick(); if (d == 1) act.no(); else act.yes(); }
                else { settle(); if (tap) tell(d); }
                return true;
            }
            case MotionEvent.ACTION_CANCEL: if (track) settle(); return true;
        }
        return super.onTouchEvent(e);
    }
    @Override public boolean performClick() { return super.performClick(); }
}
