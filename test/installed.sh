#!/bin/sh
# Opens a session with the finished app, as double-clicking would, and checks that it was read.
# test/installed.sh <app or program>
cd "$(dirname "$0")/.." || exit 1
F="$PWD/test/data/first-fractal.fractal"
if [ "$(uname)" = Darwin ]; then
  set_="$HOME/Library/Application Support/app.fractal.reader/settings.json"; open -n -a "$1" "$F"
else
  set_="$(cygpath -u "$APPDATA")/app.fractal.reader/settings.json"; "$1" "$(cygpath -w "$F")" &
fi
i=0; until grep -q first-fractal "$set_" 2>/dev/null; do i=$((i+1)); [ $i -gt 300 ] && { echo "FAIL  the session was not opened"; exit 1; }; sleep .1; done
echo "ok    the finished app opened a session"
if [ "$(uname)" = Darwin ]; then pkill -x Fractal; else taskkill //F //IM fractal.exe >/dev/null; fi
