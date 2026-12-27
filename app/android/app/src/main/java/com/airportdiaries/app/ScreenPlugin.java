package com.airportdiaries.app;

import android.os.Build;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/* 1.0.17 화면 보호: 대화방·자료함(#vaultHost)이 열려 있는 동안 화면 캡처·녹화를 막고 '최근 앱' 미리보기 그림을 남기지 않음
   (FLAG_SECURE – 미리보기 그림은 휴대폰 안 파일로 남아 포렌식으로 꺼낼 수 있음). native/store.js 가 set({on}) 으로 켜고 끔 */
@CapacitorPlugin(name = "MnmScreen")
public class ScreenPlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            try {
                if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
                if (Build.VERSION.SDK_INT >= 33) getActivity().setRecentsScreenshotEnabled(!on);
            } catch (Throwable e) { }
            call.resolve(new JSObject().put("on", on));
        });
    }
}
