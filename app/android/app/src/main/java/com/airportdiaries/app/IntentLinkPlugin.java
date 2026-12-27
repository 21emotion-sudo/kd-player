package com.airportdiaries.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 앱 안 화면(WebView)에서 다른 앱을 여는 주소 처리 (1.0.6 · 웹판 2.9.65 카톡 초대).
 * - intent://…#Intent;…;end  → Intent.parseUri 로 열기 (카카오 공유가 카카오톡을 여는 방식)
 * - kakaolink:// · kakaotalk:// · market:// → 그 앱 열기
 * - 앱이 없으면: browser_fallback_url(http/https) → 그것을 브라우저로, 없으면 Play 스토어의 그 앱 페이지
 * Capacitor 기본 처리는 intent:// 를 ACTION_VIEW 로 열다가 실패하면 아무것도 안 함 → 그래서 따로 둠.
 * 웹에서 확인: Capacitor.isPluginAvailable('IntentLink')
 */
@CapacitorPlugin(name = "IntentLink")
public class IntentLinkPlugin extends Plugin {
    private static final int KAKAO_REQ = 7301;
    private static final int KAKAO_TASK_FLAGS = Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
        | Intent.FLAG_ACTIVITY_MULTIPLE_TASK | Intent.FLAG_ACTIVITY_NEW_DOCUMENT;

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String s = url.getScheme();
        if (s == null) return null;
        s = s.toLowerCase();
        if (s.equals("intent")) {
            Intent i;
            try {
                i = Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME);
            } catch (Exception e) {
                return true;
            }
            // 보안: 다른 앱의 내부 화면을 직접 부르지 못하게 – 브라우저에서 여는 것과 같은 범위만
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            i.setComponent(null);
            i.setSelector(null);
            // 1.0.17 우리 앱 파일 접근 권한을 남에게 넘기는 플래그를 떼어 냄 (intent:// 주소에 넣어 오는 경우)
            i.setFlags(i.getFlags() & ~(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION));
            // 1.0.18 카톡 공유: 카카오 SDK 가 launchFlags=0x14008000(새 작업·비우기)을 붙여 카톡이 따로 떠서 보낸 뒤 말앤말로 안 돌아옴
            //   → 그 플래그를 떼고 우리 작업 안에서 엶(보낸 뒤 카톡 공유 화면이 닫히면 말앤말이 다시 보임). 카톡이 채팅방으로 넘어가 버리면 앱에서 막을 수 없음
            boolean kakao = "kakaolink".equalsIgnoreCase(i.getScheme());
            if (kakao) i.setFlags(i.getFlags() & ~KAKAO_TASK_FLAGS);
            try {
                if (kakao) getActivity().startActivityForResult(i, KAKAO_REQ); else getActivity().startActivity(i);
            } catch (ActivityNotFoundException e) {
                String fb = i.getStringExtra("browser_fallback_url");
                if (fb != null && (fb.startsWith("https://") || fb.startsWith("http://"))) view(Uri.parse(fb));
                else if (i.getPackage() != null) store(i.getPackage());
            }
            return true;
        }
        if (s.equals("kakaolink") || s.equals("kakaotalk") || s.equals("market")) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, url);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                if (s.equals("kakaolink")) getActivity().startActivityForResult(i, KAKAO_REQ); else getActivity().startActivity(i);
            } catch (ActivityNotFoundException e) {
                if (s.startsWith("kakao")) store("com.kakao.talk");
                else if (s.equals("market")) view(Uri.parse("https://play.google.com/store/apps/" + (url.getEncodedSchemeSpecificPart() + "").replaceFirst("^//", "")));
            }
            return true;
        }
        return null;   // 나머지는 Capacitor 기본 처리
    }

    private void store(String pkg) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + Uri.encode(pkg))));
        } catch (ActivityNotFoundException e) {
            view(Uri.parse("https://play.google.com/store/apps/details?id=" + Uri.encode(pkg)));
        }
    }

    private void view(Uri u) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException ignored) {
        }
    }
}
