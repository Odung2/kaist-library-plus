#!/bin/sh
# Builds the Chrome Web Store upload: dist/kaist-library-plus-<version>.zip
# Only the files the extension runs are packed (no store/, docs or git data).
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/^ *"version": "\(.*\)",*$/\1/p' manifest.json)
out="dist/kaist-library-plus-$version.zip"
mkdir -p dist
rm -f "$out"
zip -r -X -q "$out" \
  manifest.json background.js blocked.js bridge.js clicker-guard.js clicker.js content.js kaibook.js launch.js \
  ui.css icons app LICENSE \
  -x '*.DS_Store'
echo "$out"
