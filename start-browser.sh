#!/usr/bin/env bash
# Open ON in a browser that can reach the system speech engine.
#
# Chromium-based browsers on Linux ignore speech-dispatcher unless they are
# started with --enable-speech-dispatcher. Firefox works without extra flags.
set -euo pipefail
cd "$(dirname "$0")"

URL="${1:-http://localhost:8080}"

# A running Chromium ignores the flag and just opens a tab in the existing
# process, so warn instead of pretending the voice engine will work.
if pgrep -x brave >/dev/null 2>&1 || pgrep -x brave-browser >/dev/null 2>&1 || pgrep -x chrome >/dev/null 2>&1; then
  echo "A Chromium browser is already running."
  echo "Quit it completely, then run this script again so the speech flag applies."
fi

if command -v brave-browser >/dev/null 2>&1; then
  exec brave-browser --enable-speech-dispatcher "$URL"
elif command -v google-chrome >/dev/null 2>&1; then
  exec google-chrome --enable-speech-dispatcher "$URL"
elif command -v chromium >/dev/null 2>&1; then
  exec chromium --enable-speech-dispatcher "$URL"
elif command -v firefox >/dev/null 2>&1; then
  exec firefox "$URL"
fi

echo "No supported browser found. Open $URL manually in Firefox." >&2
exit 1
