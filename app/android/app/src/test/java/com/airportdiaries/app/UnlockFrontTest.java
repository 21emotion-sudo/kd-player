package com.airportdiaries.app;

import org.junit.Test;
import static org.junit.Assert.*;

/* 1.0.20 삼성 제보: 잠긴 채 onResume → 잠금 풀림 뒤에도 앱이 '뒤'로 남아 상대에게 '몇 분 전 접속'
   (앱 화면 전체는 시험 환경에 웹뷰가 없어 띄울 수 없어, 앞/뒤를 정하는 규칙과 그 순서를 시험) */
public class UnlockFrontTest {
    /* 화면 한 개의 상태를 흉내: MainActivity 의 onResume · onPause · 잠금 풀림(USER_PRESENT · 창 초점)과 같은 순서 */
    static class Sim {
        boolean isTop, front, locked, lockCall, finishing;
        void resume() { isTop = true; if (MainActivity.countsAsFront(lockCall, locked)) front = true; }
        void pause() { isTop = false; front = false; }
        void unlock() { locked = false; if (MainActivity.revive(isTop, finishing, front, locked)) front = true; }
        void focus() { if (MainActivity.revive(isTop, finishing, front, locked)) front = true; }
    }
    @Test public void resumedWhileLocked_thenUnlocked_becomesFront() {   // 제보된 경우
        Sim s = new Sim(); s.locked = true; s.resume();
        assertFalse("잠긴 채 깨어난 것은 앞이 아님", s.front);
        s.unlock(); assertTrue("잠금이 풀리면 앞", s.front);
    }
    @Test public void unlockedByFace_focusArrivesFirst() {   // 얼굴 인식: 잠금은 풀렸는데 USER_PRESENT 가 늦음 → 창 초점으로
        Sim s = new Sim(); s.locked = true; s.resume(); s.locked = false; s.focus();
        assertTrue(s.front);
    }
    @Test public void stillLocked_staysBack() {
        Sim s = new Sim(); s.locked = true; s.resume(); s.focus();
        assertFalse(s.front);
    }
    @Test public void otherAppOnTop_unlock_staysBack() {   // 다른 앱을 보던 중 잠금 풀림 → 앞으로 치면 안 됨
        Sim s = new Sim(); s.resume(); assertTrue(s.front); s.pause(); s.locked = true; s.unlock();
        assertFalse(s.front);
    }
    @Test public void finishing_staysBack() {
        Sim s = new Sim(); s.locked = true; s.resume(); s.finishing = true; s.unlock();
        assertFalse(s.front);
    }
    @Test public void callOverLockScreen_isFront() {   // [받기] 로 잠금 화면 위에 연 통화 화면은 지금처럼 앞
        Sim s = new Sim(); s.locked = true; s.lockCall = true; s.resume();
        assertTrue(s.front);
    }
    @Test public void rules() {
        assertTrue(MainActivity.revive(true, false, false, false));
        assertFalse(MainActivity.revive(false, false, false, false));
        assertFalse(MainActivity.revive(true, true, false, false));
        assertFalse(MainActivity.revive(true, false, true, false));   // 이미 앞이면 다시 하지 않음
        assertFalse(MainActivity.revive(true, false, false, true));
        assertTrue(MainActivity.countsAsFront(false, false)); assertFalse(MainActivity.countsAsFront(false, true)); assertTrue(MainActivity.countsAsFront(true, true));
    }
}
