#!/bin/bash
# Makes a zip of the Lightroom Classic plugin from the committed files.
#
#   npm run plugin:package
#
# The photographer unzips it and adds CreativeCompanion.lrplugin in
# Lightroom Classic: File > Plug-in Manager > Add. See docs/lightroom-plugin.md.

cd "$(dirname "$0")/.." || exit 1

if [ -n "$(git status --porcelain lightroom)" ]; then
  echo "The plugin has uncommitted changes. Commit them first, so the zip matches a commit."
  exit 1
fi

rev=$(git rev-parse --short HEAD)
out="creative-companion-lightroom-$rev.zip"
git archive --format=zip -o "$out" "HEAD:lightroom" || exit 1
echo "Made $out (commit $rev)."
