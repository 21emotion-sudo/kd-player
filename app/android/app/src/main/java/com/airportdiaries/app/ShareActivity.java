package com.airportdiaries.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;

/* 1.0.24 기능개선 35: 다른 앱의 '공유 → 말앤말'. 보이지 않는 창에서 받은 것을 ShareBox 에 복사만 하고 닫은 뒤 앱을 앞으로 가져옴 (새 공유는 앞 묶음을 바꿈).
   앱(MainActivity)에는 공유 내용을 넘기지 않음 → 벨 · 초대 링크로 여는 길과 섞이지 않음. 화면은 MnmShare 로 물어 가져감.
   다른 앱의 주소는 content:// 만, 우리 앱 안쪽(우리 패키지의 제공자)을 가리키는 것은 받지 않음 */
public class ShareActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final Intent in = getIntent();
        String act = in == null ? null : in.getAction();
        /* 화면 돌림 · 되살아남(b != null) · 최근 앱에서 다시 연 것은 이미 처리한 인텐트 → 두 번 받지 않음 */
        if (b != null || in == null || (in.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
            || (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act))) { finish(); return; }
        final ArrayList<Uri> uris = streams(in);
        final CharSequence text = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        final String subject = in.getStringExtra(Intent.EXTRA_SUBJECT), type = in.getType();
        new Thread(() -> {
            long at = take(this, uris, text, subject, type);
            runOnUiThread(() -> {
                if (at > 0) {
                    SharePlugin.ping();
                    try { startActivity(new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
                } else android.widget.Toast.makeText(this, "가져올 수 있는 것이 없습니다", android.widget.Toast.LENGTH_SHORT).show();
                finish();
            });
        }, "mnm-share").start();
    }

    static ArrayList<Uri> streams(Intent in) {
        LinkedHashSet<Uri> s = new LinkedHashSet<>();
        try {
            if (Intent.ACTION_SEND_MULTIPLE.equals(in.getAction())) { ArrayList<Uri> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (l != null) s.addAll(l); }
            else { Uri u = in.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) s.add(u); }
        } catch (Exception e) { }
        ClipData cd = in.getClipData();
        if (cd != null) for (int i = 0; i < cd.getItemCount(); i++) { Uri u = cd.getItemAt(i).getUri(); if (u != null) s.add(u); }
        s.remove(null);
        return new ArrayList<>(s);
    }

    /** content:// 이고 우리 앱의 제공자가 아닌 것만 */
    static boolean okUri(android.content.Context c, Uri u) {
        if (u == null || !"content".equalsIgnoreCase(u.getScheme())) return false;
        String au = u.getAuthority(); if (au == null || au.isEmpty()) return false;
        String me = c.getPackageName();
        for (String a : au.split(";")) {
            if (a.equals(me) || a.startsWith(me + ".")) return false;
            try { android.content.pm.ProviderInfo p = c.getPackageManager().resolveContentProvider(a, 0); if (p != null && me.equals(p.packageName)) return false; } catch (Exception e) { }
        }
        return true;
    }

    /** 받아서 지금 묶음으로 둠 · 받은 때(at) 를 돌려줌 (0 = 받은 것 없음) */
    static long take(android.content.Context c, ArrayList<Uri> uris, CharSequence text, String subject, String type) {
        ShareBox.Batch bt = ShareBox.begin(c);
        boolean single = uris.size() == 1;
        for (Uri u : uris) {
            if (!okUri(c, u)) continue;
            if (bt.items.length() >= ShareBox.MAX_ITEMS) { bt.skip(); continue; }
            String name = null; long sz = -1;
            try (Cursor q = c.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                if (q != null && q.moveToFirst()) { int i = q.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (i >= 0) name = q.getString(i); int j = q.getColumnIndex(OpenableColumns.SIZE); if (j >= 0 && !q.isNull(j)) sz = q.getLong(j); }
            } catch (Exception e) { }
            if (sz > ShareBox.MAX_FILE || (sz > 0 && bt.total + sz > ShareBox.MAX_TOTAL)) { bt.skip(); continue; }   // 알려 준 크기가 이미 넘으면 열지도 않음 (복사하면서도 다시 셈)
            String ty = null; try { ty = c.getContentResolver().getType(u); } catch (Exception e) { }
            if (ty == null && single) ty = type;
            try (InputStream is = c.getContentResolver().openInputStream(u)) { if (is != null) bt.add(is, name, ty); } catch (Exception | OutOfMemoryError e) { }
        }
        String t = text == null ? "" : text.toString();
        if (t.trim().isEmpty() && subject != null) t = subject;
        bt.text(t);
        return bt.commit();
    }
}
