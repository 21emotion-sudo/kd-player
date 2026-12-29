package com.airportdiaries.app;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import androidx.test.core.app.ApplicationProvider;
import java.io.FileOutputStream;
import java.lang.reflect.Field;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowLooper;

@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 35, manifest = Config.NONE, application = android.app.Application.class)
public class IncomingShotTest {
    static String out = System.getProperty("shotDir", "/tmp");
    final int[] res = new int[2]; // 1 no, 2 yes

    IncomingView mk() {
        return new IncomingView(ApplicationProvider.getApplicationContext(), "말앤말", new IncomingView.Act() {
            public void no() { res[0]++; } public void yes() { res[1]++; } });
    }
    void lay(View v, int w, int h) { v.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)); v.layout(0, 0, w, h); }
    void shot(View v, String name) throws Exception {
        Bitmap b = Bitmap.createBitmap(v.getWidth(), v.getHeight(), Bitmap.Config.ARGB_8888); v.draw(new Canvas(b));
        try (FileOutputStream f = new FileOutputStream(out + "/" + name + ".png")) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
    }
    float f(View v, String n) throws Exception { Field x = IncomingView.class.getDeclaredField(n); x.setAccessible(true); return x.getFloat(v); }
    void ev(View v, int a, float x, float y) { long t = SystemClock.uptimeMillis(); MotionEvent e = MotionEvent.obtain(t, t, a, x, y, 0); v.dispatchTouchEvent(e); e.recycle(); }

    void run(String tag, int w, int h) throws Exception {
        float d = ApplicationProvider.getApplicationContext().getResources().getDisplayMetrics().density;
        IncomingView v = mk(); lay(v, w, h); shot(v, tag + "_1_basic");
        float bx2 = f(v, "bx2"), bx1 = f(v, "bx1"), by = f(v, "by");
        // tap = hint only
        ev(v, MotionEvent.ACTION_DOWN, bx2, by); ev(v, MotionEvent.ACTION_UP, bx2, by); shot(v, tag + "_2_tap_hint");
        System.out.println(tag + " tap -> no=" + res[0] + " yes=" + res[1]);
        // half drag
        ev(v, MotionEvent.ACTION_DOWN, bx2, by); ev(v, MotionEvent.ACTION_MOVE, bx2, by - 40 * d); shot(v, tag + "_3_drag_half");
        ev(v, MotionEvent.ACTION_UP, bx2, by - 40 * d); System.out.println(tag + " half -> no=" + res[0] + " yes=" + res[1]);
        ShadowLooper.idleMainLooper(500, java.util.concurrent.TimeUnit.MILLISECONDS);
        // sideways escape
        ev(v, MotionEvent.ACTION_DOWN, bx1, by); ev(v, MotionEvent.ACTION_MOVE, bx1 + 120 * d, by - 100 * d); ev(v, MotionEvent.ACTION_UP, bx1 + 120 * d, by - 100 * d);
        System.out.println(tag + " sideways -> no=" + res[0] + " yes=" + res[1]);
        // start outside
        ev(v, MotionEvent.ACTION_DOWN, w / 2f, by - 200 * d); ev(v, MotionEvent.ACTION_MOVE, w / 2f, by - 400 * d); ev(v, MotionEvent.ACTION_UP, w / 2f, by - 400 * d);
        // full drag accept
        ev(v, MotionEvent.ACTION_DOWN, bx2, by); ev(v, MotionEvent.ACTION_MOVE, bx2, by - 60 * d); ev(v, MotionEvent.ACTION_MOVE, bx2, by - 130 * d); shot(v, tag + "_4_drag_full");
        ev(v, MotionEvent.ACTION_UP, bx2, by - 130 * d); System.out.println(tag + " full yes -> no=" + res[0] + " yes=" + res[1]);
        ev(v, MotionEvent.ACTION_DOWN, bx1, by); ev(v, MotionEvent.ACTION_MOVE, bx1, by - 130 * d); ev(v, MotionEvent.ACTION_UP, bx1, by - 130 * d);
        System.out.println(tag + " full no -> no=" + res[0] + " yes=" + res[1]);
        res[0] = res[1] = 0;
    }

    @Test @Config(qualifiers = "w411dp-h891dp-port-xxhdpi") public void port() throws Exception { run("port", 1233, 2673); }
    @Test @Config(qualifiers = "w891dp-h411dp-land-xxhdpi") public void land() throws Exception { run("land", 2673, 1233); }
    @Test @Config(qualifiers = "w320dp-h568dp-port-xhdpi") public void small() throws Exception { run("small", 640, 1136); }
    @Test @Config(qualifiers = "w568dp-h320dp-land-xhdpi") public void smallLand() throws Exception { run("smallland", 1136, 640); }
}
