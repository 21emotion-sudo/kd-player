package com.airportdiaries.app;

import android.animation.ValueAnimator;
import android.content.Context;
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
import android.view.MotionEvent;
import android.view.View;
import android.view.animation.LinearInterpolator;
import androidx.core.graphics.PathParser;

/* 1.0.12 받기 화면 그림 (오너 시안 수신화면_시안_20261227): 짙은 남색 바탕 · 왼쪽 보라 번짐 · 아래 파란 물결 빛
   맨 위 말풍선 아이콘 + 앱 이름 · '음성 통화가 왔어요' · 안내 한 줄 · 가운데 유리 느낌 사람 원 + 퍼지는 고리 · 아래 [닫기] 빨강 · [받기] 초록 */
final class IncomingView extends View {
    interface Act { void no(); void yes(); }
    private final Act act; private final String app;
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG), t = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path call = PathParser.createPathFromPathData("M6.62,10.79c1.44,2.83 3.76,5.14 6.59,6.59l2.2,-2.2c0.27,-0.27 0.67,-0.36 1.02,-0.24 1.12,0.37 2.33,0.57 3.57,0.57 0.55,0 1,0.45 1,1V20c0,0.55 -0.45,1 -1,1 -9.39,0 -17,-7.61 -17,-17 0,-0.55 0.45,-1 1,-1h3.5c0.55,0 1,0.45 1,1 0,1.25 0.2,2.45 0.57,3.57 0.11,0.35 0.03,0.74 -0.25,1.02l-2.2,2.2z");
    private final Path end = PathParser.createPathFromPathData("M12,9c-1.6,0 -3.15,0.25 -4.6,0.72v3.1c0,0.39 -0.23,0.74 -0.56,0.9 -0.98,0.49 -1.87,1.12 -2.66,1.85 -0.18,0.18 -0.43,0.28 -0.7,0.28 -0.28,0 -0.53,-0.11 -0.71,-0.29L0.29,13.08c-0.18,-0.17 -0.29,-0.42 -0.29,-0.7 0,-0.28 0.11,-0.53 0.29,-0.71C3.34,8.78 7.46,7 12,7s8.66,1.78 11.71,4.67c0.18,0.18 0.29,0.43 0.29,0.71 0,0.28 -0.11,0.53 -0.29,0.71l-2.48,2.48c-0.18,0.18 -0.43,0.29 -0.71,0.29 -0.27,0 -0.52,-0.11 -0.7,-0.28 -0.79,-0.74 -1.69,-1.36 -2.67,-1.85 -0.33,-0.16 -0.56,-0.5 -0.56,-0.9v-3.1C15.15,9.25 13.6,9 12,9z");
    private float ph;   // 퍼지는 고리 0..1
    private android.graphics.Bitmap pic;   // 건 사람 사진 (있으면 사람 그림 대신 원 안에 잘라 넣음)
    void setPhoto(android.graphics.Bitmap b) { pic = b; invalidate(); }
    private int down = 0;   // 누르는 중: 1 닫기 · 2 받기
    private final ValueAnimator an = ValueAnimator.ofFloat(0, 1);

    IncomingView(Context c, String app, Act act) {
        super(c); this.app = app; this.act = act;
        setLayerType(LAYER_TYPE_SOFTWARE, null);   // 번짐(BlurMaskFilter)
        an.setDuration(2200); an.setRepeatCount(ValueAnimator.INFINITE); an.setInterpolator(new LinearInterpolator());
        an.addUpdateListener(a -> { ph = (float) a.getAnimatedValue(); invalidate(); });
        setContentDescription("음성 통화가 왔어요. 아래 왼쪽 닫기, 오른쪽 받기");
    }
    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); an.start(); }
    @Override protected void onDetachedFromWindow() { an.cancel(); super.onDetachedFromWindow(); }

    private float W, H, bx1, bx2, by, br;

    @Override protected void onDraw(Canvas c) {
        W = getWidth(); H = getHeight(); if (W <= 0 || H <= 0) return;
        float u = Math.min(W, H * 0.5f);   // 기준 너비 (가로가 넓은 화면에서도 비율 유지)
        float cx = W / 2;
        // 바탕: 위 짙은 남색 → 아래 남색
        p.setShader(new LinearGradient(0, 0, 0, H, new int[]{ 0xFF0A1330, 0xFF0D1B44, 0xFF0B1638 }, new float[]{ 0, 0.55f, 1 }, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, W, H, p);
        // 왼쪽 보라 번짐 · 가운데 파란 빛
        p.setShader(new RadialGradient(-0.05f * W, 0.36f * H, 0.75f * W, 0x887A3BC4, 0x007A3BC4, Shader.TileMode.CLAMP)); c.drawRect(0, 0, W, H, p);
        p.setShader(new RadialGradient(0.1f * W, 0.56f * H, 0.8f * W, 0x55246BD8, 0x00246BD8, Shader.TileMode.CLAMP)); c.drawRect(0, 0, W, H, p);
        // 아래 물결: 빛나는 선 + 아래쪽 채움
        Path wave = new Path(); float wy = 0.66f * H;
        wave.moveTo(0, wy); wave.cubicTo(0.30f * W, wy + 0.06f * H, 0.45f * W, wy + 0.08f * H, 0.65f * W, wy - 0.02f * H);
        wave.cubicTo(0.80f * W, wy - 0.08f * H, 0.92f * W, wy - 0.09f * H, W, wy - 0.085f * H);
        Path fill = new Path(wave); fill.lineTo(W, H); fill.lineTo(0, H); fill.close();
        p.setShader(new LinearGradient(0, wy - 0.09f * H, 0, H, new int[]{ 0xFF13265E, 0xFF0B1638 }, null, Shader.TileMode.CLAMP)); c.drawPath(fill, p);
        p.setShader(null); p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(0.03f * u); p.setColor(0x553D7BFF); p.setMaskFilter(new BlurMaskFilter(0.04f * u, BlurMaskFilter.Blur.NORMAL)); c.drawPath(wave, p);
        p.setMaskFilter(null); p.setStrokeWidth(0.006f * u);
        p.setShader(new LinearGradient(0, 0, W, 0, new int[]{ 0x006A5CFF, 0xFF6A7CFF, 0xFF4FA3FF }, new float[]{ 0, 0.45f, 1 }, Shader.TileMode.CLAMP)); c.drawPath(wave, p);
        p.setShader(null); p.setStyle(Paint.Style.FILL);
        // 맨 위: 말풍선 두 개 + 앱 이름
        t.setColor(Color.WHITE); t.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD)); t.setTextAlign(Paint.Align.LEFT); t.setTextSize(0.05f * u);
        float tw = t.measureText(app), ic = 0.085f * u, gap = 0.025f * u, x0 = cx - (ic + gap + tw) / 2, ty = 0.105f * H;
        bubbles(c, x0, ty - ic * 0.62f, ic);
        c.drawText(app, x0 + ic + gap, ty + 0.018f * u, t);
        // 제목 · 안내
        t.setTextAlign(Paint.Align.CENTER); t.setTextSize(0.088f * u); t.setColor(Color.WHITE); c.drawText("음성 통화가 왔어요", cx, 0.225f * H, t);
        t.setTypeface(Typeface.DEFAULT); t.setTextSize(0.042f * u); t.setColor(0xFFA9B2CC); c.drawText("받으면 말앤말이 열리고 통화가 이어져요", cx, 0.275f * H, t);
        // 가운데 사람 원 + 고리 (2겹 고정 + 퍼지는 고리)
        float ay = 0.485f * H, ar = 0.18f * u;
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.004f * u);
        p.setColor(0x333F6FD8); c.drawCircle(cx, ay, ar * 1.55f, p);
        p.setColor(0x553F6FD8); c.drawCircle(cx, ay, ar * 1.28f, p);
        for (int i = 0; i < 2; i++) { float q = (ph + i * 0.5f) % 1f; p.setColor(Color.argb((int) (110 * (1 - q)), 90, 150, 255)); p.setStrokeWidth(0.006f * u * (1 - q) + 0.002f * u); c.drawCircle(cx, ay, ar * (1.05f + 0.75f * q), p); }
        p.setStyle(Paint.Style.FILL);
        p.setColor(0x22356CFF); c.drawCircle(cx, ay, ar * 1.28f, p);
        p.setShader(new LinearGradient(cx - ar, ay - ar, cx + ar, ay + ar, new int[]{ 0xFF6F6FD6, 0xFF3B66C8, 0xFF2A5BB8 }, null, Shader.TileMode.CLAMP)); c.drawCircle(cx, ay, ar, p);
        p.setShader(new RadialGradient(cx - ar * 0.35f, ay - ar * 0.45f, ar * 1.1f, 0x55FFFFFF, 0x00FFFFFF, Shader.TileMode.CLAMP)); c.drawCircle(cx, ay, ar, p);
        p.setShader(null); p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.007f * u); p.setColor(0xCC7FB4FF); c.drawCircle(cx, ay, ar, p); p.setStyle(Paint.Style.FILL);
        if (pic != null) {   // 사진: 원 안을 꽉 채우게 가운데 잘라 넣고 테두리
            float pr = ar * 0.96f, sc = Math.max(2 * pr / pic.getWidth(), 2 * pr / pic.getHeight());
            Matrix m = new Matrix(); m.setScale(sc, sc); m.postTranslate(cx - pic.getWidth() * sc / 2, ay - pic.getHeight() * sc / 2);
            android.graphics.BitmapShader bs = new android.graphics.BitmapShader(pic, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP); bs.setLocalMatrix(m);
            p.setShader(bs); c.drawCircle(cx, ay, pr, p); p.setShader(null);
            p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(0.007f * u); p.setColor(0xCC7FB4FF); c.drawCircle(cx, ay, ar, p); p.setStyle(Paint.Style.FILL);
        } else {
            p.setShader(new LinearGradient(0, ay - ar * 0.5f, 0, ay + ar * 0.55f, 0xFFFFFFFF, 0xFFCFDCF5, Shader.TileMode.CLAMP));
            c.drawCircle(cx, ay - ar * 0.25f, ar * 0.245f, p);
            c.drawRoundRect(new RectF(cx - ar * 0.47f, ay + ar * 0.08f, cx + ar * 0.47f, ay + ar * 0.52f), ar * 0.47f, ar * 0.47f, p);
            p.setShader(null);
        }
        // 아래 단추
        br = 0.117f * u; by = 0.797f * H;
        bx1 = cx - 0.47f * u; bx2 = cx + 0.47f * u;
        button(c, bx1, by, br, 0xFFFF5A5F, 0xFFE0283A, end, down == 1, 0xFFFF4D5A);
        button(c, bx2, by, br, 0xFF2FD679, 0xFF169E4E, call, down == 2, 0xFF22D66F);
        t.setTypeface(Typeface.DEFAULT); t.setTextSize(0.05f * u); t.setColor(Color.WHITE);
        c.drawText("닫기", bx1, by + br + 0.085f * u, t); c.drawText("받기", bx2, by + br + 0.085f * u, t);
    }

    private void button(Canvas c, float x, float y, float r, int top, int bot, Path ico, boolean pr, int glow) {
        p.setColor(glow & 0x66FFFFFF); p.setMaskFilter(new BlurMaskFilter(r * 0.35f, BlurMaskFilter.Blur.NORMAL)); c.drawCircle(x, y, r * 1.02f, p); p.setMaskFilter(null);
        p.setShader(new LinearGradient(0, y - r, 0, y + r, top, bot, Shader.TileMode.CLAMP)); c.drawCircle(x, y, pr ? r * 0.94f : r, p); p.setShader(null);
        p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(r * 0.03f); p.setColor(0x44FFFFFF); c.drawCircle(x, y, pr ? r * 0.94f : r, p); p.setStyle(Paint.Style.FILL);
        Path q = new Path(ico); Matrix m = new Matrix(); float s = r * 1.05f / 24f; m.setScale(s, s); m.postTranslate(x - 12 * s, y - 12 * s); q.transform(m);
        p.setColor(Color.WHITE); c.drawPath(q, p);
    }

    private void bubbles(Canvas c, float x, float y, float s) {
        p.setColor(0xFF2F7BFF);
        RectF a = new RectF(x, y, x + s * 0.78f, y + s * 0.6f); c.drawRoundRect(a, s * 0.18f, s * 0.18f, p);
        Path tl = new Path(); tl.moveTo(x + s * 0.05f, y + s * 0.5f); tl.lineTo(x, y + s * 0.82f); tl.lineTo(x + s * 0.3f, y + s * 0.58f); tl.close(); c.drawPath(tl, p);
        p.setColor(Color.WHITE); for (int i = 0; i < 2; i++) c.drawCircle(x + s * (0.22f + i * 0.16f), y + s * 0.28f, s * 0.045f, p);
        p.setColor(Color.WHITE); c.drawCircle(x + s * 0.72f, y + s * 0.66f, s * 0.32f, p);
        p.setColor(0xFF2F7BFF); for (int i = 0; i < 3; i++) c.drawCircle(x + s * (0.6f + i * 0.12f), y + s * 0.66f, s * 0.04f, p);
    }

    @Override public boolean onTouchEvent(MotionEvent e) {
        float x = e.getX(), y = e.getY(); int hit = Math.hypot(x - bx1, y - by) < br * 1.3f ? 1 : Math.hypot(x - bx2, y - by) < br * 1.3f ? 2 : 0;
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: down = hit; invalidate(); return true;
            case MotionEvent.ACTION_MOVE: if (down != 0 && hit != down) { down = 0; invalidate(); } return true;
            case MotionEvent.ACTION_UP: { int d = down; down = 0; invalidate(); if (d != 0 && d == hit) { performClick(); if (d == 1) act.no(); else act.yes(); } return true; }
            case MotionEvent.ACTION_CANCEL: down = 0; invalidate(); return true;
        }
        return super.onTouchEvent(e);
    }
    @Override public boolean performClick() { return super.performClick(); }
}
