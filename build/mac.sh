#!/bin/bash
# Builds the Mac zips on Linux/WSL: bash build/mac.sh  (run from the project folder; add --arm64 or --x64 for just one)
set -euo pipefail
SRC=$PWD; W=~/ektu-build; mkdir -p "$W/tools" "$W/app"; cd "$W/tools"
if [ ! -x node/bin/node ]; then
  F=$(curl -fsS https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep linux-x64.tar.xz | tee node.sum | awk '{print $2}')
  curl -fsSO "https://nodejs.org/dist/latest-v24.x/$F"; sha256sum -c node.sum; mkdir -p node; tar xf "$F" -C node --strip-components=1
fi
N=apple-codesign-0.29.0-x86_64-unknown-linux-musl
if [ ! -x $N/rcodesign ]; then
  U=https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/$N.tar.gz
  curl -fsSLO "$U"; curl -fsSL "$U.sha256" | awk -v f=$N.tar.gz '{print $1"  "f}' | sha256sum -c -; tar xf $N.tar.gz
fi
export PATH="$W/tools/node/bin:$PATH" RCODESIGN="$W/tools/$N/rcodesign" ELECTRON_SKIP_BINARY_DOWNLOAD=1
cd "$W/app"; rm -rf dist build; cp -r "$SRC"/{*.js,*.html,package.json,package-lock.json,build} .
npm ci --ignore-scripts --no-audit --no-fund
V=$(node -p "JSON.parse(fs.readFileSync('node_modules/koffi/package.json')).version")
npm i --no-save --force --ignore-scripts --no-audit --no-fund @koromix/koffi-darwin-arm64@$V @koromix/koffi-darwin-x64@$V
npx electron-builder --mac zip ${@:---arm64 --x64}
cp dist/*.zip "$SRC/dist/"
