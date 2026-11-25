#!/bin/bash
# Copies the Creative Companion script into DaVinci Resolve's Scripts menu for
# this Mac user. Restart Resolve, then: Workspace > Scripts > Creative Companion.
#
#   npm run resolve:install

cd "$(dirname "$0")/.." || exit 1
dest="$HOME/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility"
mkdir -p "$dest" || exit 1
cp "resolve/Creative Companion.py" "$dest/" || exit 1
echo "Installed to: $dest"
echo "Restart DaVinci Resolve Studio, then choose Workspace > Scripts > Creative Companion."
