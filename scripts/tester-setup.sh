#!/bin/bash
# One-time setup of Creative Companion on a tester's Mac.
#
#   npm run tester:setup
#
# Installs the app's packages, asks for the Anthropic API key, installs
# on-device transcription (Whisper, about 1.6 GB) and builds the app.
# Safe to run again: finished steps are skipped.

cd "$(dirname "$0")/.." || exit 1
ok() { printf '  \033[32mdone\033[0m  %s\n' "$1"; }
fail() { printf '  \033[31mstopped\033[0m  %s\n' "$1"; exit 1; }
warn() { printf '  \033[33mskipped\033[0m  %s\n' "$1"; }

echo "Setting up Creative Companion"
echo

[ "$(uname)" = "Darwin" ] || fail "This setup is for a Mac."

# 1. Node.js 22 or later.
if ! command -v node >/dev/null 2>&1; then
  fail "Node.js is not installed. Install the LTS version from https://nodejs.org, then run this again."
fi
major=$(node -p 'process.versions.node.split(".")[0]')
[ "$major" -ge 22 ] || fail "Node.js $(node -v) is too old. Install the LTS version from https://nodejs.org, then run this again."
ok "Node.js $(node -v)"

# 2. The app's packages, exactly as locked.
npm ci --no-audit --no-fund >/tmp/cc-npm.log 2>&1 || fail "Installing packages failed. The details are in /tmp/cc-npm.log."
ok "App packages"

# 3. The Anthropic key, kept in .env.local (never committed).
[ -f .env.local ] || cp .env.example .env.local
if grep -q '^ANTHROPIC_API_KEY=.\+' .env.local; then
  ok "Anthropic key (already set)"
else
  printf '  Paste the Anthropic API key (it will not be shown), then press Return: '
  read -rs key
  echo
  key=$(printf '%s' "$key" | tr -d '[:space:]')
  case "$key" in
    sk-ant-*) ;;
    *) fail "That does not look like an Anthropic key (they start with sk-ant-). Run this again." ;;
  esac
  tmp=$(mktemp)
  grep -v '^ANTHROPIC_API_KEY=' .env.local >"$tmp"
  printf 'ANTHROPIC_API_KEY=%s\n' "$key" >>"$tmp"
  mv "$tmp" .env.local
  chmod 600 .env.local
  ok "Anthropic key saved to .env.local"
fi

# 4. On-device transcription: whisper.cpp, ffmpeg and the Whisper model.
TOOLS="$HOME/.cache/creative-companion"
MODEL="$TOOLS/ggml-large-v3-turbo.bin"
if ! command -v brew >/dev/null 2>&1; then
  warn "Voice notes: Homebrew is needed. Install it from https://brew.sh and run this again. Typed notes work without it."
else
  brew install whisper-cpp ffmpeg >/tmp/cc-brew.log 2>&1 || true
  mkdir -p "$TOOLS"
  if [ ! -s "$MODEL" ]; then
    echo "  Downloading the Whisper model (about 1.6 GB)…"
    curl -L --fail --progress-bar -o "$MODEL.part" \
      https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin && mv "$MODEL.part" "$MODEL"
  fi
  if command -v whisper-cli >/dev/null 2>&1 && command -v ffmpeg >/dev/null 2>&1 && [ -s "$MODEL" ]; then
    ok "Voice notes, transcribed on this Mac"
  else
    warn "Voice notes: transcription did not install (details in /tmp/cc-brew.log). Typed notes work without it."
  fi
fi

# 5. Build the app.
npm run build >/tmp/cc-build.log 2>&1 || fail "Building the app failed. The details are in /tmp/cc-build.log."
ok "App built"

echo
echo "Ready. Start the app any time with:  npm run tester:start"
