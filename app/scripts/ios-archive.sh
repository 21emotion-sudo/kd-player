#!/bin/bash
# 아이폰용 보관판(App.xcarchive) 만들기 – 맥에서만. ios-check.yml(연습)과 ios-testflight.yml(진짜)이 같이 씀.
#   bash scripts/ios-archive.sh <결과 폴더> [GoogleService-Info.plist 경로]      (app/ 폴더에서 · www 와 cap sync 가 끝난 뒤)
# 애플 열쇠를 쓰지 않음. 서명 없이 컴파일한 뒤 권한(entitlements)만 담은 임시 서명을 붙임.
# 진짜 서명은 뒤의 exportArchive 가 하며, 임시 서명에 담긴 권한을 이어받음.
set -euo pipefail
OUT="$1"; GPLIST="${2:-}"
ARC="$OUT/App.xcarchive"; LOG="$OUT/archive.log"
mkdir -p "$OUT"

xcodebuild archive -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$ARC" -derivedDataPath "$OUT/dd" CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO > "$LOG" 2>&1 \
  || { grep -E 'error:|duplicate symbol|\*\* ARCHIVE' "$LOG" || tail -40 "$LOG"
       grep -E 'error:|duplicate symbol' "$LOG" | sort -u | head -8 | sed 's/^/::error::/' || true; exit 1; }

APP="$ARC/Products/Applications/App.app"
test -f "$APP/PrivacyInfo.xcprivacy" || { echo "✗ PrivacyInfo.xcprivacy 가 앱에 없음"; exit 1; }
test -f "$APP/public/index.html" || { echo "✗ 웹 화면이 앱에 없음"; exit 1; }

if [ -n "$GPLIST" ]; then
  [ "$(/usr/libexec/PlistBuddy -c 'Print :BUNDLE_ID' "$GPLIST")" = com.airportdiaries.app ] || { echo "✗ GoogleService-Info.plist 가 이 앱 것이 아님"; exit 1; }
  mkdir -p "$APP/firebase"; cp "$GPLIST" "$APP/firebase/GoogleService-Info.plist"
fi

ENT="$OUT/dist.entitlements"
cp ios/App/App/App.entitlements "$ENT"
/usr/libexec/PlistBuddy -c 'Set :aps-environment production' "$ENT"
if [ -d "$APP/Frameworks" ]; then
  find "$APP/Frameworks" -mindepth 1 -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -print0 | xargs -0 -n1 codesign --force --sign -
fi
# 공유 확장: 앱보다 먼저 서명 (안쪽부터)
EXT="$APP/PlugIns/Share.appex"
test -d "$EXT" || { echo "✗ 공유 확장이 앱에 없음"; exit 1; }
codesign --force --sign - --entitlements ios/App/Share/Share.entitlements --generate-entitlement-der "$EXT"
codesign --force --sign - --entitlements "$ENT" --generate-entitlement-der "$APP"
codesign -d --entitlements - --xml "$APP" 2>/dev/null > "$OUT/signed.plist"
[ "$(/usr/libexec/PlistBuddy -c 'Print :aps-environment' "$OUT/signed.plist")" = production ] || { echo "✗ 알림 권한이 담기지 않음"; exit 1; }
for X in "$APP" "$EXT"; do
  codesign -d --entitlements - --xml "$X" 2>/dev/null > "$OUT/x.plist"
  [ "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.security.application-groups:0' "$OUT/x.plist")" = group.com.airportdiaries.app ] || { echo "✗ 함께 쓰는 자리 권한이 없음: $X"; exit 1; }
done
for K in CFBundleShortVersionString CFBundleVersion; do
  [ "$(/usr/libexec/PlistBuddy -c "Print :$K" "$APP/Info.plist")" = "$(/usr/libexec/PlistBuddy -c "Print :$K" "$EXT/Info.plist")" ] || { echo "✗ 앱과 공유 확장의 판 번호가 다름"; exit 1; }
done
echo "✓ 보관판 완성: $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Info.plist") ($(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$APP/Info.plist"))"
