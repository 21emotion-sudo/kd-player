# 스토어 묶음이 진짜로 깔리고 켜지는지 (윈도우 전용). 서명 전이라 '개발자 모드'로 풀어서 등록함. 인터넷은 막음.
$ErrorActionPreference = 'Stop'
$pkg = (Get-ChildItem dist/MalNMal-Store-*.appx)[0].FullName
$dir = Join-Path $env:RUNNER_TEMP 'mnm-store'
Copy-Item $pkg "$dir.zip"; Expand-Archive "$dir.zip" $dir
[xml]$m = Get-Content "$dir/AppxManifest.xml" -Encoding UTF8
"이름: $($m.Package.Properties.DisplayName) · 판: $($m.Package.Identity.Version) · 기능: $(($m.Package.Capabilities.ChildNodes | ForEach-Object Name) -join ', ')"
if ($m.Package.Properties.DisplayName -ne '말앤말') { throw '이름이 깨짐' }
reg add 'HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock' /t REG_DWORD /f /v AllowDevelopmentWithoutDevLicense /d 1 | Out-Null
powershell -NoProfile -Command "Add-AppxPackage -Register '$dir\AppxManifest.xml'"
if ($LASTEXITCODE) { throw '등록되지 않음' }
$fam = powershell -NoProfile -Command "(Get-AppxPackage MalNMal.NotReservedYet).PackageFamilyName"
if (-not $fam) { throw '깔린 앱을 찾지 못함' }
$exe = "$dir\app\MalNMal.exe"
New-NetFirewallRule -DisplayName mnm-store -Direction Outbound -Program $exe -Action Block | Out-Null
Start-Process "shell:AppsFolder\$fam!MalNMal"; Start-Sleep 12
$p = Get-Process MalNMal | Where-Object MainWindowTitle | Select-Object -First 1
if (-not $p) { throw '창이 뜨지 않음' }
"창 제목: $($p.MainWindowTitle)"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save("$PWD\shots\store.png")
if ($p.MainWindowTitle -notlike '*인터넷 연결 안 됨*') { throw '안내 화면이 뜨지 않음' }
$p.CloseMainWindow() | Out-Null; Start-Sleep 3
if (-not (Get-Process MalNMal -ErrorAction SilentlyContinue)) { throw '창을 닫으니 앱이 꺼짐' }
Get-Process MalNMal | Stop-Process -Force; Start-Sleep 2
powershell -NoProfile -Command "Get-AppxPackage MalNMal.NotReservedYet | Remove-AppxPackage"
'스토어 묶음 OK'
