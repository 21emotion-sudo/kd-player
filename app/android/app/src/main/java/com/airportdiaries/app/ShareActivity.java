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

/* 1.0.24 기능개선 35: 다른 앱의 '공유 → 말앤말'. 보이지 않는 창에서 받은 것을 ShareBox 에 복사만 하고 닫은 뒤 앱을 앞으로 가져옴.
   앱(MainActivity)에는 공유 내용을 넘기지 않음 → 벨 · 초대 링크로 여는 길과 섞이지 않음. 화면은 MnmShare 로 물어 가져감.
   다른 앱의 주소는 content:// 만, 우리 앱 안쪽(우리 패키지의 제공자)을 가리키는 것은 받지 않음 */
public class ShareActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final Intent in = getIntent();
        String act = in == null ? null : in.getAction();
        /* 화면 돌림 · 되살아남(b != null) · 최근 앱에서 다시 연 것은 이미 처리한 인텐트 → 두 번 받지 않음 (manifest configChanges 로 돌려도 다시 만들어지지 않음) */
        if (b != null || in == null || (in.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
            || (!Intent.ACTION_SEND.equals(act) && !Intent.ACTION_SEND_MULTIPLE.equals(act))) { finish(); return; }
        final ArrayList<Uri> uris = streams(in);
        final CharSequence text = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        final String subject = in.getStringExtra(Intent.EXTRA_SUBJECT), type = in.getType();
        new Thread(() -> {
            int got = take(this, uris, text, subject, type);
            runOnUiThread(() -> {
                if (got > 0 || !lastWhy.isEmpty()) {   // 못 담은 까닭만 있어도 화면이 list() 로 알림 (관리 01-02)
                    SharePlugin.ping(got);
                    try { startActivity(new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
                }
                if (got == 0) android.widget.Toast.makeText(this, whyText(lastWhy), android.widget.Toast.LENGTH_LONG).show();   // 옛 화면은 skip 을 모름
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

    /** 1.0.25 동영상 길이(ms) · 못 읽으면 -1 (시험에서 바꿈) */
    static java.util.function.BiFunction<android.content.Context, Uri, Long> DUR = (c, u) -> {
        android.media.MediaMetadataRetriever r = new android.media.MediaMetadataRetriever();
        try { r.setDataSource(c, u); String d = r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION); return d == null ? -1L : Long.parseLong(d.trim()); }
        catch (Throwable e) { return -1L; } finally { try { r.release(); } catch (Throwable e) { } }
    };
    static volatile String lastWhy = "";
    private static void skip(org.json.JSONArray sk, String why, String name) { try { sk.put(new org.json.JSONObject().put("why", why).put("name", ShareBox.cleanName(name))); } catch (Exception e) { } }

    static int take(android.content.Context c, ArrayList<Uri> uris, CharSequence text, String subject, String type) {
        String batch = ShareBox.batch(); int got = 0; long used = 0;
        boolean single = uris.size() == 1;
        org.json.JSONArray sk = new org.json.JSONArray();
        java.io.File dir = ShareBox.dir(c);
        for (Uri u : uris) {
            if (!okUri(c, u)) continue;
            String name = null; long sz = -1;
            try (Cursor q = c.getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                if (q != null && q.moveToFirst()) { int i = q.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (i >= 0) name = q.getString(i); int j = q.getColumnIndex(OpenableColumns.SIZE); if (j >= 0 && !q.isNull(j)) sz = q.getLong(j); }
            } catch (Exception e) { }
            if (got >= ShareBox.MAX_ITEMS) { skip(sk, "count", name); continue; }
            String ty = null; try { ty = c.getContentResolver().getType(u); } catch (Exception e) { }
            if (ty == null && single) ty = type;
            long room = ShareBox.MAX_SHARE - used;
            if (sz > ShareBox.limitFor(ty) || sz > room) { skip(sk, "big", name); continue; }   // 알려 준 크기가 이미 넘으면 열지도 않음 (복사하면서도 다시 셈)
            if (sz > 0 && ShareBox.FREE.applyAsLong(dir) < sz * 2 + ShareBox.KEEP_FREE) { skip(sk, "space", name); continue; }   // 관리: 화면이 한 벌 더 만들 자리까지
            if ("video".equals(ShareBox.kind(ShareBox.cleanType(ty)))) { long d = DUR.apply(c, u); if (d > ShareBox.MAX_LEN_MS) { skip(sk, "long", name); continue; } }   // 길이를 못 읽으면 그대로 담음
            try (InputStream is = c.getContentResolver().openInputStream(u)) {
                if (is != null) { org.json.JSONObject m = ShareBox.addFile(c, is, name, ty, batch, room); used += m.optLong("size"); got++; }
            } catch (ShareBox.Skip e) { skip(sk, e.why, name); }
            catch (Exception | OutOfMemoryError e) { }
        }
        if (text != null || subject != null) {
            try { if (ShareBox.addText(c, text == null ? null : text.toString(), subject, batch) != null) got++; } catch (Exception e) { }
        }
        lastWhy = sk.length() > 0 ? sk.optJSONObject(0).optString("why") : "";
        ShareBox.skipSet(c, sk);   // 관리 01-02: 하나도 못 담았어도 까닭은 list() 에 실음
        return got;
    }
    /** 하나도 못 담았을 때 알림 */
    static String whyText(String w) {
        switch (w == null ? "" : w) {
            case "long": return "동영상이 너무 길어요 (3분까지 보낼 수 있어요)";
            case "big": return "파일이 너무 커요 (동영상 1GB · 그 밖의 파일 100MB까지)";
            case "space": return "휴대폰 저장 공간이 모자라요";
            case "count": return "한 번에 20개까지 보낼 수 있어요";
            default: return "가져올 수 있는 것이 없습니다";
        }
    }
}
