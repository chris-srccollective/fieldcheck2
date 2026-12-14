#!/usr/bin/env bash
# Builds the single-page browser preview into dist-preview/ (inlined into one HTML file).
set -euo pipefail
cd "$(dirname "$0")/.."
cp package.json /tmp/fc-package.json.bak
trap 'cp /tmp/fc-package.json.bak package.json' EXIT
node -e 'const f="package.json",p=require("./"+f);p.main="preview/index.ts";require("fs").writeFileSync(f,JSON.stringify(p,null,2)+"\n")'
rm -rf dist-preview
FC_PREVIEW=1 EXPO_OFFLINE=1 CI=1 npx expo export --platform web --output-dir dist-preview --clear
node scripts/inline-preview.mjs dist-preview
