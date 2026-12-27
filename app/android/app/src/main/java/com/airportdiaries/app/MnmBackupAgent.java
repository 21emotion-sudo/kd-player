package com.airportdiaries.app;

import android.app.backup.BackupAgent;
import android.app.backup.BackupDataInput;
import android.app.backup.BackupDataOutput;
import android.app.backup.FullBackupDataOutput;
import android.os.ParcelFileDescriptor;
import java.io.IOException;

/* 1.0.15 휴대폰 백업 (구글 백업 · 새 폰으로 옮기기) – 오너 12-27 "기본으로 꺼 주세요, 옵션으로 두세요"
   기본은 아무것도 내보내지 않음. 설정 › 휴대폰 백업을 켰을 때만 안드로이드 기본 방식(전체 백업)으로 내보내고,
   그때도 통화 흔적(mnm_call)과 실시간 갱신 웹 파일(live)은 규칙(xml/backup_rules · xml/data_extraction_rules)으로 뺌.
   자료함 열쇠는 AndroidKeyStore 에 있어 어느 쪽이든 휴대폰 밖으로 나가지 않음.
   안드로이드 12+ 는 allowBackup=false 여도 '기기 간 옮기기'가 되므로, 끄기는 이 에이전트가 맡음 (클라우드·기기 간 모두 onFullBackup 을 거침) */
public class MnmBackupAgent extends BackupAgent {
    static final String PREF = "mnm_backup", ON = "on";

    static boolean on(android.content.Context c) { return c.getSharedPreferences(PREF, MODE_PRIVATE).getBoolean(ON, false); }

    @Override
    public void onFullBackup(FullBackupDataOutput data) throws IOException {
        if (!on(this)) return;           // 기본: 아무것도 쓰지 않음
        super.onFullBackup(data);        // 켰을 때: 규칙 xml 을 따르는 기본 전체 백업
    }

    // 키-값 백업은 쓰지 않음 (fullBackupOnly)
    @Override public void onBackup(ParcelFileDescriptor o, BackupDataOutput d, ParcelFileDescriptor n) { }
    @Override public void onRestore(BackupDataInput d, int v, ParcelFileDescriptor n) { }
}
