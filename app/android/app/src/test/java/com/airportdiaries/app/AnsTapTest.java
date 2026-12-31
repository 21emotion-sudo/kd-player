package com.airportdiaries.app;

import android.content.Context;
import android.content.Intent;
import androidx.test.core.app.ApplicationProvider;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/* 1.0.22 위쪽 알림 [받기]: 이 전화 id 와 '받기 누름'이 Intent 에 실리고, keyOk 를 통과한 Intent 에서만 ansAt/ansId 를 적음 (웹이 바로 받음) */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, application = android.app.Application.class)
public class AnsTapTest {
    Context c;
    @Before public void reset() { c = ApplicationProvider.getApplicationContext(); CallPlugin.ansAt = 0; CallPlugin.ansId = ""; RingService.lastId = ""; }

    @Test public void notifAnswerCarriesIdAndFlag() {
        RingService.lastId = "call_AAAA1";
        Intent i = RingService.ansIntent(c);
        assertEquals(1, i.getIntExtra("mnmCall", 0)); assertEquals(1, i.getIntExtra("mnmAns", 0)); assertEquals("call_AAAA1", i.getStringExtra("id"));
        assertTrue(RingService.keyOk(c, i));
        assertTrue(CallPlugin.ansFrom(i));
        assertEquals("call_AAAA1", CallPlugin.ansId); assertTrue(CallPlugin.ansAt > 0);
        assertFalse(CallPlugin.ansFrom(i));   // 한 번만 (표시를 지움)
    }
    @Test public void badKeyRejected() {   // 다른 앱이 만든 Intent: keyOk 실패 → wake 는 ansFrom 까지 가지 않음
        RingService.lastId = "call_AAAA1";
        Intent i = RingService.ansIntent(c).putExtra("mnmK", "nope");
        assertFalse(RingService.keyOk(c, i));
        assertFalse(RingService.keyOk(c, new Intent(c, MainActivity.class).putExtra("mnmCall", 1).putExtra("mnmAns", 1)));
    }
    @Test public void secondCallIdWins() {   // 두 번째 전화 · '표만 바꿈'으로 알림 쪽 id 가 옛것이어도 지금 울리는 전화 id
        RingService.lastId = "call_OLD01"; Intent old = RingService.ansIntent(c);
        RingService.lastId = "call_NEW02";
        assertTrue(CallPlugin.ansFrom(old)); assertEquals("call_NEW02", CallPlugin.ansId);
        assertEquals("call_NEW02", RingService.ansIntent(c).getStringExtra("id"));
    }
    @Test public void emptyIdNotWritten() {
        RingService.lastId = ""; Intent i = RingService.ansIntent(c);
        assertFalse(CallPlugin.ansFrom(i)); assertEquals(0, CallPlugin.ansAt); assertEquals("", CallPlugin.ansId);
    }
    @Test public void incomingScreenPathUntouched() {   // 받기 화면 [받기] 는 mnmAns 없이 엶 → 이미 적힌 ansAt/ansId 를 덮어쓰지 않음
        CallPlugin.ansAt = 123; CallPlugin.ansId = "call_SCRN1"; RingService.lastId = "call_SCRN1";
        Intent i = new Intent(c, MainActivity.class).putExtra("mnmCall", 1).putExtra("mnmK", RingService.key(c));
        assertFalse(CallPlugin.ansFrom(i)); assertEquals(123, CallPlugin.ansAt); assertEquals("call_SCRN1", CallPlugin.ansId);
    }
}
