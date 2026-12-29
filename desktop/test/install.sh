#!/bin/bash
# 맥 설치 파일이 진짜로 열리고 켜지는지. 켜기 전에 말앤말 주소를 모두 막아 실제 서버에는 가지 않음 (GitHub 의 맥 기계에서만 돌림).
set -euo pipefail
[ "${CI:-}" = true ] || { echo '이 기계의 hosts 를 바꾸므로 CI 에서만 돌립니다'; exit 1; }
for h in malnmal.com www.malnmal.com api.malnmal.com room.malnmal.com; do echo "0.0.0.0 $h" | sudo tee -a /etc/hosts >/dev/null; echo ":: $h" | sudo tee -a /etc/hosts >/dev/null; done
sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder || true
if curl -s -m 5 -o /dev/null https://malnmal.com/; then echo '✗ 주소가 막히지 않음'; exit 1; fi
M=$(mktemp -d); hdiutil attach -nobrowse -readonly -mountpoint "$M" dist/MalNMal-Mac-*.dmg >/dev/null
A=/Applications/MalNMal.app; ditto "$M/MalNMal.app" "$A"; hdiutil detach "$M" >/dev/null
echo "설치됨: $(du -sm "$A" | cut -f1)MB · $(lipo -archs "$A/Contents/MacOS/MalNMal")"
codesign --verify --deep --strict "$A"; codesign -d --entitlements - --xml "$A" 2>/dev/null | grep -q audio-input
P="$A/Contents/Info.plist"; /usr/libexec/PlistBuddy -c 'Print :NSMicrophoneUsageDescription' -c 'Print :CFBundleDisplayName' -c 'Print :CFBundleShortVersionString' "$P"
n() { pgrep -f "$A/Contents/MacOS/MalNMal" | wc -l | tr -d ' '; }
open "$A"; sleep 12; [ "$(n)" = 1 ] || { echo '✗ 앱이 바로 꺼짐'; exit 1; }
screencapture -x shots/installed.png || true
open "$A"; sleep 2; [ "$(n)" = 1 ] || { echo '✗ 두 번 켜짐'; exit 1; }
kill -TERM "$(pgrep -f "$A/Contents/MacOS/MalNMal")"; for i in $(seq 1 20); do [ "$(n)" = 0 ] && break; sleep 0.5; done
[ "$(n)" = 0 ] || { echo '✗ 끝나지 않음'; exit 1; }
rm -rf "$A"; echo '맥 설치 · 켜기 · 끝내기 OK'
