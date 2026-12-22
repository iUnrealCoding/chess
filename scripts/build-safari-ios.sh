#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PROJECT_ROOT="$ROOT/build/SafariProject"
DERIVED="$ROOT/build/DerivedData"
OUTPUT="$ROOT/build/ipa"
rm -rf "$PROJECT_ROOT" "$DERIVED" "$OUTPUT"
mkdir -p "$PROJECT_ROOT" "$OUTPUT"

# macos-15 currently includes multiple Xcode versions. Select the newest installed
# full Xcode so xcrun can resolve Apple's Safari Web Extension packager.
if [[ -d "/Applications/Xcode_26.3.app/Contents/Developer" ]]; then
  export DEVELOPER_DIR="/Applications/Xcode_26.3.app/Contents/Developer"
fi
PACKAGER=""
if xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
  PACKAGER="safari-web-extension-packager"
elif xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  PACKAGER="safari-web-extension-converter"
else
  echo "Apple's Safari Web Extension packager is unavailable in the selected Xcode." >&2
  xcodebuild -version >&2
  exit 1
fi
xcrun "$PACKAGER" "$ROOT/build/safari-extension" \
  --project-location "$PROJECT_ROOT" \
  --app-name "Humanized Chess" \
  --bundle-identifier "com.iunrealcoding.humanizedchess" \
  --ios-only --copy-resources --swift --no-open --no-prompt --force

PROJECT="$(find "$PROJECT_ROOT" -maxdepth 3 -name '*.xcodeproj' -print -quit)"
if [[ -z "$PROJECT" ]]; then echo "Safari packager did not create an Xcode project." >&2; exit 1; fi

# Safari's converter can emit an app target identifier based on the display name,
# while the embedded extension keeps the explicit reverse-DNS identifier. Align
# the containing app identifier so iOS accepts the embedded extension bundle.
PBXPROJ="$PROJECT/project.pbxproj"
if grep -q 'com.iunrealcoding.Humanized-Chess' "$PBXPROJ"; then
  sed -i '' 's/com\.iunrealcoding\.Humanized-Chess/com.iunrealcoding.humanizedchess/g' "$PBXPROJ"
fi

SCHEME="$(xcodebuild -list -json -project "$PROJECT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s).project;const a=p.schemes??[];const x=a.find(v=>!v.toLowerCase().includes("extension"))??a[0];if(!x)process.exit(2);process.stdout.write(x);});')"
echo "Building scheme: $SCHEME"
xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -sdk iphoneos \
  -destination "generic/platform=iOS" -derivedDataPath "$DERIVED" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  IPHONEOS_DEPLOYMENT_TARGET=17.0 build

APP="$(find "$DERIVED/Build/Products/Release-iphoneos" -maxdepth 1 -name '*.app' -print -quit)"
if [[ -z "$APP" ]]; then echo "Xcode did not produce an iOS app bundle." >&2; exit 1; fi
APPEX="$(find "$APP/PlugIns" -maxdepth 1 -name '*.appex' -print -quit 2>/dev/null || true)"
if [[ -z "$APPEX" ]]; then echo "Built iOS app does not contain an embedded Safari extension." >&2; exit 1; fi
if find "$APP" -name _CodeSignature -type d -print -quit | grep -q .; then echo "Expected an unsigned app, but a code signature exists." >&2; exit 1; fi
if [[ -e "$APP/embedded.mobileprovision" ]]; then echo "Expected no provisioning profile in the unsigned IPA." >&2; exit 1; fi

mkdir -p "$OUTPUT/Payload"
ditto "$APP" "$OUTPUT/Payload/$(basename "$APP")"
(
  cd "$OUTPUT"
  /usr/bin/zip -qry "$ROOT/Humanized-Chess-iOS-unsigned.ipa" Payload
)
rm -rf "$OUTPUT"
unzip -l "$ROOT/Humanized-Chess-iOS-unsigned.ipa" | grep -E 'Payload/[^/]+\.app/PlugIns/.*\.appex/Info.plist'
echo "Created unsigned iOS device IPA: $ROOT/Humanized-Chess-iOS-unsigned.ipa"
echo "This IPA must be re-signed by your sideloading tool before iOS can install it."
