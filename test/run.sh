#!/bin/sh
# Tests the app against stand-in model services: test/run.sh <scratch folder> <node command> [session from the first Fractal]
cd "$(dirname "$0")/.." || exit 1
D=$1; rm -rf "$D"; mkdir -p "$D"; [ -n "$3" ] && cp "$3" "$D/old-app.fractal"
SHOTS=$D $2 test/services.js > "$D/port" & N=$!; trap 'kill $N 2>/dev/null' EXIT
until [ -s "$D/port" ]; do sleep .05; done
FRACTAL_DATA=$D FRACTAL_TEST=test/page.js FRACTAL_MOCK=http://127.0.0.1:$(cat "$D/port") "${CARGO_TARGET_DIR:-src-tauri/target}/${TARGET:+$TARGET/}selftest/fractal" & A=$!
( sleep 240; kill $A 2>/dev/null ) & W=$!
wait $A; R=$?; kill $W 2>/dev/null; exit $R
