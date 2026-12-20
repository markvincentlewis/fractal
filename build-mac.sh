#!/bin/sh
# Builds Fractal.app for this Mac. Needs Rust and Apple's Command Line Tools.
set -e
cd "$(dirname "$0")"; export MACOSX_DEPLOYMENT_TARGET=14.5
( cd src-tauri && cargo build --release --features tauri/custom-protocol )
A=Fractal.app; C=$A/Contents; P=$C/Info.plist
rm -rf $A; mkdir -p $C/MacOS $C/Resources
cp "${CARGO_TARGET_DIR:-src-tauri/target}/release/fractal" $C/MacOS/Fractal
cp src-tauri/icons/icon.icns $C/Resources/icon.icns; cp THIRD-PARTY.txt $C/Resources/
V=$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -1)
cat > $P <<X
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Fractal</string>
<key>CFBundleName</key><string>Fractal</string>
<key>CFBundleDisplayName</key><string>Fractal</string>
<key>CFBundleIdentifier</key><string>app.fractal.reader</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$V</string>
<key>CFBundleVersion</key><string>$V</string>
<key>LSMinimumSystemVersion</key><string>14.5</string>
<key>LSApplicationCategoryType</key><string>public.app-category.education</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
X
plutil -replace UTExportedTypeDeclarations -json '[{"UTTypeIdentifier":"app.fractal.session","UTTypeDescription":"Fractal session","UTTypeConformsTo":["public.data"],"UTTypeTagSpecification":{"public.filename-extension":["fractal"]}}]' $P
plutil -replace CFBundleDocumentTypes -json '[{"CFBundleTypeName":"Fractal session","CFBundleTypeRole":"Editor","LSHandlerRank":"Owner","LSItemContentTypes":["app.fractal.session"]},{"CFBundleTypeName":"PDF","CFBundleTypeRole":"Viewer","LSHandlerRank":"Alternate","LSItemContentTypes":["com.adobe.pdf"]}]' $P
codesign --force --sign - $A
codesign --verify --strict $A
echo "Built $A, $(du -sh $A | cut -f1)"
