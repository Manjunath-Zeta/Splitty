#!/bin/bash
set -euo pipefail

team_id=${1:?Pass the Apple development team ID.}
device_id=${2:-}
root="$(cd "$(dirname "$0")/.." && pwd)"
work="${SPLITTY_DEV_WORKSPACE:-${TMPDIR:-/tmp}/SplittyWalletDev}"
mkdir -p "$work"/{components,lib,store,constants}

cp "$root/components/WalletScreen.tsx" "$work/components/"
cp "$root/lib/walletMath.ts" "$work/lib/"
cp "$root/store/useWallet.ts" "$work/store/"
cp "$root/constants/Colors.ts" "$work/constants/"
if [ ! -e "$work/icon.png" ]; then
    cp "${SPLITTY_DEV_ICON:-$root/assets/icon.png}" "$work/icon.png"
fi

if [ ! -e "$work/package.json" ]; then
    cp "$root/package.json" "$root/package-lock.json" "$work/"
fi
cd "$work"
node -e "const fs = require('node:fs'); const pkg = require('./package.json'); pkg.main = 'index.js'; fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2));"
cat > index.js <<'JS'
import React from 'react';
import { registerRootComponent } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import WalletScreen from './components/WalletScreen';

function SplittyDev() {
    return <SafeAreaProvider><WalletScreen /></SafeAreaProvider>;
}

registerRootComponent(SplittyDev);
JS
cat > app.json <<'JSON'
{
  "expo": {
    "name": "Splitty Dev",
    "slug": "splitty-wallet-dev",
    "scheme": "splitty-dev",
    "version": "1.0.0",
    "icon": "./icon.png",
    "newArchEnabled": true,
    "userInterfaceStyle": "automatic",
    "ios": {
      "bundleIdentifier": "com.manjunath.splitty.dev",
      "buildNumber": "5",
      "supportsTablet": true
    },
    "updates": { "enabled": false }
  }
}
JSON

if [ ! -d node_modules ]; then npm ci --no-audit --no-fund; fi
if [ ! -d ios ]; then CI=1 ./node_modules/.bin/expo prebuild --platform ios --no-install; fi
if [ ! -d ios/SplittyDev.xcworkspace ]; then (cd ios && pod install); fi

/usr/libexec/PlistBuddy -c 'Set :CFBundleVersion 5' ios/SplittyDev/Info.plist
./node_modules/.bin/tsc --noEmit --strict --skipLibCheck --jsx react-jsx --moduleResolution bundler \
    --module esnext --target es2022 --allowSyntheticDefaultImports components/WalletScreen.tsx
ENTRY_FILE=./index.js xcodebuild -workspace ios/SplittyDev.xcworkspace -scheme SplittyDev -configuration Release \
    -destination 'generic/platform=iOS' -derivedDataPath "$work/build" \
    -allowProvisioningUpdates -jobs 4 "DEVELOPMENT_TEAM=$team_id" CODE_SIGN_STYLE=Automatic build

app="$work/build/Build/Products/Release-iphoneos/SplittyDev.app"
codesign --verify --strict "$app"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")" = com.manjunath.splitty.dev
test "$(/usr/libexec/PlistBuddy -c 'Print :EXUpdatesEnabled' "$app/Expo.plist")" = false
if [ -n "$device_id" ]; then
    xcrun devicectl device install app --device "$device_id" "$app"
    xcrun devicectl device info apps --device "$device_id" --filter 'bundleIdentifier BEGINSWITH "com.manjunath.splitty."'
fi
