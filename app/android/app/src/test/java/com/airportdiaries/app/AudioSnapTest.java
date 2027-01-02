package com.airportdiaries.app;

import android.content.Context;
import android.media.AudioManager;
import androidx.test.core.app.ApplicationProvider;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.25 벨 점검 소리 줄: 읽기만 · 모드를 바꾸지 않음 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class AudioSnapTest {
    @Test public void readsWithoutChangingMode() {
        Context c = ApplicationProvider.getApplicationContext();
        AudioManager a = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        a.setMode(AudioManager.MODE_NORMAL);
        String s = AudioSnap.read(c);
        assertTrue(s, s.startsWith("모드 0") && s.contains("재생 통화용 0"));
        assertEquals(AudioManager.MODE_NORMAL, a.getMode());
        a.setMode(AudioManager.MODE_IN_COMMUNICATION);
        assertTrue(AudioSnap.read(c).startsWith("모드 통화(3)"));
        assertEquals("통화용(VOICE_COMMUNICATION)", AudioSnap.src(7));
    }
}
