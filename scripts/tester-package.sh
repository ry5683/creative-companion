#!/bin/bash
# Makes a zip of the committed app to hand to a tester.
#
#   npm run tester:package
#
# Only committed files go in, so the zip never contains .env.local (API
# keys), the data/ folder (your projects) or node_modules. The tester unzips
# it and runs: npm run tester:setup

cd "$(dirname "$0")/.." || exit 1

if [ -n "$(git status --porcelain)" ]; then
  echo "There are uncommitted changes. Commit or stash them first, so the zip matches a commit."
  exit 1
fi

rev=$(git rev-parse --short HEAD)
out="creative-companion-$rev.zip"
git archive --format=zip --prefix=creative-companion/ -o "$out" HEAD || exit 1

if unzip -l "$out" | grep -qE '\.env\.local|/data/|node_modules/'; then
  rm -f "$out"
  echo "Stopped: the zip would have contained keys, data or packages."
  exit 1
fi

echo "Made $out (commit $rev). Send it to the tester; send the API key separately."
