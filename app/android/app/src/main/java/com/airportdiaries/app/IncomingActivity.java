package com.airportdiaries.app;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/* 1.0.12 걸려 온 전화 받기 화면 (가벼운 네이티브 화면). 꺼진/잠긴 화면에서 벨 알림의 전체 화면으로 바로 뜸
   [받기] → (잠금이면 풀기) → 말앤말을 mnmCall=1 로 열어 웹이 통화 화면을 띄움 · [닫기] → 벨만 끔 (상대에게는 '못 받은 전화')
   상대가 끊거나(bye) 벨 시간이 지나면 저절로 닫힘. 이름·내용은 오지 않으므로 보이지 않음 */
public class IncomingActivity extends Activity {
    static volatile IncomingActivity cur;
    private final Handler h = new Handler(Looper.getMainLooper());

    static void close() { IncomingActivity a = cur; if (a != null) a.runOnUiThread(a::finish); }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        cur = this;
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
        else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        float d = getResources().getDisplayMetrics().density;
        LinearLayout v = new LinearLayout(this); v.setOrientation(LinearLayout.VERTICAL); v.setGravity(Gravity.CENTER_HORIZONTAL);
        v.setBackgroundColor(0xFF2B2420); v.setPadding((int) (24 * d), (int) (120 * d), (int) (24 * d), (int) (80 * d));
        TextView app = new TextView(this); app.setText(getString(R.string.app_name)); app.setTextColor(0xFFE8D5C8); app.setTextSize(18); app.setGravity(Gravity.CENTER);
        TextView t = new TextView(this); t.setText("음성 통화가 왔어요"); t.setTextColor(Color.WHITE); t.setTextSize(30); t.setGravity(Gravity.CENTER); t.setPadding(0, (int) (16 * d), 0, 0);
        TextView s = new TextView(this); s.setText("받으면 말앤말이 열리고 통화가 이어져요"); s.setTextColor(0xFFBFAFA4); s.setTextSize(15); s.setGravity(Gravity.CENTER); s.setPadding(0, (int) (10 * d), 0, 0);
        View sp = new View(this);
        LinearLayout row = new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL); row.setGravity(Gravity.CENTER);
        Button no = btn("닫기", 0xFFD9534F, d), yes = btn("받기", 0xFF2E9E5B, d);
        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(0, (int) (64 * d), 1); bl.setMargins((int) (12 * d), 0, (int) (12 * d), 0);
        row.addView(no, bl); row.addView(yes, new LinearLayout.LayoutParams(bl));
        v.addView(app); v.addView(t); v.addView(s);
        v.addView(sp, new LinearLayout.LayoutParams(1, 0, 1));
        v.addView(row, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(v);
        no.setOnClickListener(x -> { RingService.cancel(this); finish(); });
        yes.setOnClickListener(x -> answer());
        long ms = getIntent().getLongExtra("ms", 45000);
        h.postDelayed(this::finish, Math.max(5000, ms));
    }

    private Button btn(String txt, int col, float d) {
        Button b = new Button(this); b.setText(txt); b.setTextColor(Color.WHITE); b.setTextSize(20); b.setAllCaps(false);
        GradientDrawable g = new GradientDrawable(); g.setColor(col); g.setCornerRadius(32 * d); b.setBackground(g);
        return b;
    }

    private void answer() {
        RingService.cancel0(this);   // 벨만 끔 (이 화면은 잠금 풀기 뒤에 닫음)
        final Intent open = new Intent(this, MainActivity.class).putExtra("mnmCall", 1).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        KeyguardManager km = getSystemService(KeyguardManager.class);
        if (Build.VERSION.SDK_INT >= 26 && km != null && km.isKeyguardLocked()) {
            km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() { startActivity(open); finish(); }
                @Override public void onDismissCancelled() { }   // 잠금 풀기를 그만두면 받기 화면에 그대로 머묾
            });
        } else { startActivity(open); finish(); }
    }

    @Override
    protected void onDestroy() { h.removeCallbacksAndMessages(null); if (cur == this) cur = null; super.onDestroy(); }
}
