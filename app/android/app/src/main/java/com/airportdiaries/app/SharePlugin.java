package com.airportdiaries.app;

import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;

/* 1.0.24 기능개선 35: 공유로 받은 것 (ShareBox) 을 화면이 묻고 · 나누어 읽고 · 지움.
   list() → {items:[{id, batch, kind:image|video|audio|pdf|file|text, name, type, size, at, text?, subject?}]}
   read({id, at, len}) → {data(base64), at, n, size, eof}   (len 최대 512KB · 1.0.25 100MB 넘는 파일은 reject 'big' → url)
   1.0.25 list 항목에 url(같은 주소 /_capacitor_file_/… · 파일만) · 답에 skip:[{why:big|long|space|count, name}] (지난 공유에서 못 담은 것, 한 번만)
   del({ids:[…]}) → {n} · clear() · 알림 'shared' {n} (앱이 켜져 있을 때 새로 받으면 · 화면이 늦게 붙어도 한 번은 받음)
   01-02 관리: 웹 2.20.17 이 이 모양에 맞춤 (read 393,216 바이트씩 · 마지막 batch 만 쓰고 모두 del · 로그아웃 · 계정 지우기 때 clear). MnmCall.off 안에서도 clear */
@CapacitorPlugin(name = "MnmShare")
public class SharePlugin extends Plugin {
    static volatile SharePlugin inst;
    @Override public void load() { inst = this; new Thread(() -> ShareBox.trim(getContext(), null), "mnm-share-trim").start(); }
    static void ping(int n) { SharePlugin p = inst; if (p != null) try { p.notifyListeners("shared", new JSObject().put("n", n), true); } catch (Exception e) { } }

    @PluginMethod
    public void list(PluginCall call) {
        getBridge().execute(() -> {
            try {
                JSArray a = new JSArray(); JSONArray l = ShareBox.list(getContext()); String base = getBridge().getLocalUrl();
                for (int i = 0; i < l.length(); i++) {
                    org.json.JSONObject m = l.getJSONObject(i);
                    if (!"text".equals(m.optString("kind"))) { java.io.File f = ShareBox.binFile(getContext(), m.optString("id")); if (f != null && f.isFile() && base != null) m.put("url", base + "/_capacitor_file_" + f.getAbsolutePath()); }   // 1.0.25 큰 동영상은 이 주소로 (같은 주소 · 앱 안 그 파일만)
                    a.put(m);
                }
                call.resolve(new JSObject().put("items", a).put("skip", new JSArray(ShareBox.skipTake(getContext()).toString())));
            }
            catch (Exception e) { call.reject("list"); }
        });
    }
    @PluginMethod
    public void read(PluginCall call) {
        final String id = call.getString("id", ""); final long at = call.getLong("at", 0L); final int len = call.getInt("len", 256 * 1024);
        getBridge().execute(() -> {
            try {
                long size = ShareBox.size(getContext(), id);
                byte[] b = ShareBox.read(getContext(), id, at, len);
                call.resolve(new JSObject().put("data", Base64.encodeToString(b, Base64.NO_WRAP)).put("at", at).put("n", b.length).put("size", size).put("eof", at + b.length >= size));
            } catch (java.io.FileNotFoundException e) { call.reject("gone"); }
            catch (ShareBox.Skip e) { call.reject("big"); }   // 1.0.25 100MB 넘는 것은 url 로
            catch (Exception e) { call.reject("bad"); }
        });
    }
    @PluginMethod
    public void del(PluginCall call) {
        JSArray ids = call.getArray("ids"); final JSONArray l = ids == null ? new JSONArray() : ids;
        getBridge().execute(() -> call.resolve(new JSObject().put("n", ShareBox.del(getContext(), l))));
    }
    @PluginMethod
    public void clear(PluginCall call) { getBridge().execute(() -> { ShareBox.clear(getContext()); call.resolve(); }); }
}
