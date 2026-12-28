# 설치 파일이 진짜로 깔리고 켜지고 지워지는지 (윈도우 전용). 켜기 전에 이 앱의 인터넷을 막아 실제 서버에는 가지 않음.
$ErrorActionPreference = 'Stop'
$setup = (Get-ChildItem dist/MalNMal-Setup-*.exe)[0].FullName
Start-Process $setup -ArgumentList '/S' -Wait
$exe = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter MalNMal.exe | Select-Object -First 1
if (-not $exe) { throw '설치된 앱이 없음' }
"설치됨: $([math]::Round((Get-ChildItem $exe.Directory -Recurse | Measure-Object Length -Sum).Sum/1MB))MB"
New-NetFirewallRule -DisplayName mnm-test -Direction Outbound -Program $exe.FullName -Action Block | Out-Null
$p = Start-Process $exe.FullName -PassThru
Start-Sleep 12
if ($p.HasExited) { throw '앱이 바로 꺼짐' }
$p.Refresh(); "창 제목: $($p.MainWindowTitle)"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $m = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($m).CopyFromScreen(0, 0, 0, 0, $m.Size); $m.Save("$PWD\shots\installed.png")
if ($p.MainWindowTitle -notlike '*인터넷 연결 안 됨*') { throw '인터넷이 없을 때의 안내 화면이 뜨지 않음' }
$p.CloseMainWindow() | Out-Null; Start-Sleep 3; $p.Refresh()
if ($p.HasExited) { throw '창을 닫으니 앱이 꺼짐 (시계 옆에 남아야 함)' }
$again = Start-Process $exe.FullName -PassThru; Start-Sleep 5; $p.Refresh()
if (-not $again.HasExited -or -not $p.MainWindowTitle) { throw '다시 켰을 때 남아 있던 창이 열리지 않음' }
'창 닫기 → 시계 옆 → 다시 열기 OK'
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if (-not (Test-Path $run)) { New-Item $run -Force | Out-Null }
New-ItemProperty $run -Name com.malnmal.desktop -Value "`"$($exe.FullName)`" --hidden" -Force | Out-Null
Get-Process MalNMal | Stop-Process -Force; Start-Sleep 2
$un = Get-ChildItem $exe.Directory -Filter 'Uninstall*.exe' | Select-Object -First 1
Start-Process $un.FullName -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 20 -and (Test-Path $exe.FullName); $i++) { Start-Sleep 1 }
if (Test-Path $exe.FullName) { throw '지워지지 않음' }
if ((Get-ItemProperty $run).'com.malnmal.desktop') { throw '같이 켜기 설정이 남음' }
'설치 · 켜기 · 지우기 OK'
