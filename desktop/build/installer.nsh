; 앱을 지울 때 '컴퓨터를 켤 때 같이 켜기' 도 지움 (새 판으로 바꿀 때는 그대로)
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.malnmal.desktop"
  ${endIf}
!macroend
