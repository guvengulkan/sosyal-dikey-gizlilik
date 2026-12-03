#!/usr/bin/env bash
# Dream Machine + yerel ses köprüsü. Ctrl+C ikisini birlikte kapatır.
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
if grep -q '^TTS_URL=http://127.0.0.1:5174' .env 2>/dev/null; then
  python3 voice/voice_bridge.py &
  BRIDGE=$!
  trap 'kill $BRIDGE 2>/dev/null' EXIT
fi
node server.js "$@"
