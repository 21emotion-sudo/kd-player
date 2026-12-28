package com.airportdiaries.app;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/* 1.0.19 '구글로 로그인' (안드로이드만 · 오너 12-28). 웹 화면이 서버에서 받은 웹 클라이언트 번호를 넘김 → 단추를 눌렀을 때의 계정 고르기 창
   → { idToken, name }. 증표는 서버가 확인함 (앱은 그대로 넘기기만). 증표·메일은 로그에 남기지 않음.
   거절: "cancel"(닫음·이미 진행 중) · "none"(휴대폰에 구글 계정 없음) · "fail"(그 밖) */
@CapacitorPlugin(name = "GoogleLogin")
public class GoogleLoginPlugin extends Plugin {
    private PluginCall busy;

    @PluginMethod
    public void signIn(PluginCall call) {
        final String id = call.getString("clientId", "");
        if (id == null || id.length() > 200 || !id.endsWith(".apps.googleusercontent.com")) { call.reject("클라이언트 번호가 맞지 않아요", "fail"); return; }
        final Activity act = getActivity();
        if (act == null) { call.reject("앱 화면이 없어요", "fail"); return; }
        synchronized (this) { if (busy != null) { call.reject("이미 진행 중이에요", "cancel"); return; } busy = call; }
        try {
            GetSignInWithGoogleOption.Builder ob = new GetSignInWithGoogleOption.Builder(id);
            String nonce = call.getString("nonce", null);   // 서버가 nonce 를 주면 증표에 담아 되쓰기를 막음 (없어도 됨)
            if (nonce != null && !nonce.isEmpty() && nonce.length() <= 200) ob.setNonce(nonce);
            GetCredentialRequest req = new GetCredentialRequest.Builder().addCredentialOption(ob.build()).build();
            CredentialManager.create(act).getCredentialAsync(act, req, new CancellationSignal(), ContextCompat.getMainExecutor(act),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse r) {
                        Credential c = r.getCredential();
                        if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                            try {
                                GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(c.getData());
                                String nm = g.getDisplayName();
                                done(null, new JSObject().put("idToken", g.getIdToken()).put("name", nm == null ? "" : nm));
                                return;
                            } catch (Exception e) { /* 아래 fail */ }
                        }
                        done("fail", null);
                    }

                    @Override
                    public void onError(GetCredentialException e) {
                        done(e instanceof GetCredentialCancellationException ? "cancel" : e instanceof NoCredentialException ? "none" : "fail", null);
                    }
                });
        } catch (Throwable e) { done("fail", null); }
    }

    private void done(String code, JSObject ok) {
        PluginCall c;
        synchronized (this) { c = busy; busy = null; }
        if (c == null) return;
        if (code == null) c.resolve(ok);
        else c.reject("cancel".equals(code) ? "로그인을 닫았어요" : "none".equals(code) ? "휴대폰에 구글 계정이 없어요" : "구글 로그인을 하지 못했어요", code);
    }
}
