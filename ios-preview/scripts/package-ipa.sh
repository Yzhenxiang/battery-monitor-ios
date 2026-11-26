#!/bin/bash
set -euo pipefail
project_dir="$(cd "$(dirname "$0")/.." && pwd)"
build_dir="$project_dir/.build/device"
output_dir="$project_dir/交付"
app_name="BatteryPreview.app"
product="$build_dir/Build/Products/Release-iphoneos/$app_name"

bash "$project_dir/scripts/prepare-web.sh"
xcodebuild -quiet -project "$project_dir/BatteryPreview.xcodeproj" -scheme BatteryPreview \
  -configuration Release -destination 'generic/platform=iOS' -derivedDataPath "$build_dir" \
  CODE_SIGNING_ALLOWED=NO build

version="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$product/Info.plist")"
executable="$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$product/Info.plist")"
build="$(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' "$product/Info.plist")"
archive="$output_dir/电池监测_${version}-build${build}_待签名.ipa"
staging="$(mktemp -d "$project_dir/.build/打包.XXXXXX")"
trap 'rm -rf "$staging"' EXIT
mkdir -p "$staging/Payload" "$output_dir"
/usr/bin/ditto "$product" "$staging/Payload/$app_name"
# 删除构建路径和调试符号后再生成待重签的应用包。
/usr/bin/strip -S -x "$staging/Payload/$app_name/$executable"
/usr/bin/codesign --force --sign - "$staging/Payload/$app_name"
/usr/bin/codesign --verify --strict "$staging/Payload/$app_name"
test -f "$staging/Payload/$app_name/Web/index.html"
test ! -e "$staging/Payload/$app_name/embedded.mobileprovision"
(cd "$staging" && /usr/bin/zip -q -r "$staging/preview.ipa" Payload)
mv "$staging/preview.ipa" "$archive"
(cd "$output_dir" && /usr/bin/shasum -a 256 "$(basename "$archive")" > 校验-SHA256.txt)
printf '%s\n' "$archive"
