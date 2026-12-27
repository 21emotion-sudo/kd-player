package com.airportdiaries.app;

import android.app.backup.BackupManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* 1.0.15 설정 › 휴대폰 백업 켜기/끄기 (기본 꺼짐) – native/store.js 가 부름. get() → {on} · set({on}) → {on} */
@CapacitorPlugin(name = "MnmBackup")
public class BackupPlugin extends Plugin {
    @PluginMethod
    public void get(PluginCall call) { call.resolve(new JSObject().put("on", MnmBackupAgent.on(getContext()))); }

    @PluginMethod
    public void set(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getContext().getSharedPreferences(MnmBackupAgent.PREF, android.content.Context.MODE_PRIVATE).edit().putBoolean(MnmBackupAgent.ON, on).commit();
        try { new BackupManager(getContext()).dataChanged(); } catch (Exception e) { }   // 다음 백업 때 바뀐 설정대로 (끄면 빈 백업)
        call.resolve(new JSObject().put("on", on));
    }
}
