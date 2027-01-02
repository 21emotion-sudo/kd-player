package com.airportdiaries.app;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* 1.0.24 기능개선 35: 공유로 받은 묶음 (ShareBox) — 관리 01-02 모양 (아이폰과 같음)
   list() → {at, text, items:[{id, name, mime, size}], over} · read({id, off, len}) → {d} (len ≤ 786432 · 끝이면 짧게)
   done({at}) → {ok} 그때 받은 것만 지움 · clear() 모두 지움 · 알림 'share' {} (앱이 켜진 채 새로 받았을 때) */
@CapacitorPlugin(name = "MnmShare")
public class SharePlugin extends Plugin {
    static volatile SharePlugin inst;
    @Override public void load() { inst = this; new Thread(() -> ShareBox.sweep(getContext()), "mnm-share-sweep").start(); }
    static void ping() { SharePlugin p = inst; if (p != null) try { p.notifyListeners("share", new JSObject(), false); } catch (Exception e) { } }

    @PluginMethod
    public void list(PluginCall call) {
        getBridge().execute(() -> { try { call.resolve(JSObject.fromJSONObject(ShareBox.list(getContext()))); } catch (Exception e) { call.reject("list"); } });
    }
    @PluginMethod
    public void read(PluginCall call) {
        final String id = call.getString("id", ""); final long off = call.getLong("off", 0L); final int len = call.getInt("len", ShareBox.MAX_READ);
        getBridge().execute(() -> {
            try { call.resolve(new JSObject().put("d", Base64.encodeToString(ShareBox.read(getContext(), id, off, len), Base64.NO_WRAP))); }
            catch (java.io.FileNotFoundException e) { call.reject("gone"); }
            catch (Exception e) { call.reject("bad"); }
        });
    }
    @PluginMethod
    public void done(PluginCall call) {
        final long at = call.getLong("at", 0L);
        getBridge().execute(() -> call.resolve(new JSObject().put("ok", ShareBox.done(getContext(), at))));
    }
    @PluginMethod
    public void clear(PluginCall call) { getBridge().execute(() -> { ShareBox.clear(getContext()); call.resolve(); }); }
}
