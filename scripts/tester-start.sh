#!/bin/bash
# Starts Creative Companion on this Mac only and opens it in the browser.
#
#   npm run tester:start
#
# Stop it with Control-C. Your projects stay saved in the data folder.

cd "$(dirname "$0")/.." || exit 1
PORT="${PORT:-3000}"

if [ ! -f .next/BUILD_ID ]; then
  echo "The app has not been built yet. Run: npm run tester:setup"
  exit 1
fi

echo "Creative Companion is running at http://localhost:$PORT (press Control-C to stop)."
(sleep 3 && open "http://localhost:$PORT") >/dev/null 2>&1 &
# 127.0.0.1 only: other devices on the network cannot reach it.
exec npx next start -H 127.0.0.1 -p "$PORT"
