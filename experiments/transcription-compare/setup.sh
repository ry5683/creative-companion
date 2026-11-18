#!/bin/bash
# Installs the on-device engines for the transcription comparison.
# Each step is independent: one failing does not stop the others, and the
# comparison skips any engine that is not installed.
#
#   bash experiments/transcription-compare/setup.sh
#
# Downloads about 2.5 GB in total. Run it on a Mac with Apple silicon.

cd "$(dirname "$0")" || exit 1
TOOLS="$HOME/.cache/creative-companion"
mkdir -p "$TOOLS"
ok() { printf '  \033[32mready\033[0m  %s\n' "$1"; }
no() { printf '  \033[31mnot ready\033[0m  %s\n     %s\n' "$1" "$2"; }

echo "Setting up on-device transcription engines in $TOOLS"
echo

# 1. Apple: compile the Swift helper. Needs the Command Line Tools.
if ! command -v swiftc >/dev/null 2>&1; then
  no "Apple" "Install the Command Line Tools first: xcode-select --install, then run this again."
elif swiftc -O apple-dictation.swift -o "$TOOLS/apple-dictation" 2>"$TOOLS/apple-build.log"; then
  ok "Apple (DictationTranscriber)"
else
  no "Apple" "The Swift helper did not compile. The error is in $TOOLS/apple-build.log; paste it to Claude."
fi

# 2. Homebrew packages: whisper.cpp, ffmpeg (Parakeet reads audio with it), uv (installs Parakeet).
if ! command -v brew >/dev/null 2>&1; then
  no "Whisper and Parakeet" "They need Homebrew. Install it from https://brew.sh, then run this again."
else
  brew install whisper-cpp ffmpeg uv >"$TOOLS/brew.log" 2>&1 || true

  # 3. Whisper large-v3-turbo model, about 1.6 GB.
  MODEL="$TOOLS/ggml-large-v3-turbo.bin"
  if [ ! -s "$MODEL" ]; then
    echo "  Downloading the Whisper model (about 1.6 GB)…"
    curl -L --fail --progress-bar -o "$MODEL.part" \
      https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin && mv "$MODEL.part" "$MODEL"
  fi
  if command -v whisper-cli >/dev/null 2>&1 && [ -s "$MODEL" ]; then
    ok "Whisper large-v3-turbo (whisper.cpp)"
  else
    no "Whisper" "Check $TOOLS/brew.log, or run: brew install whisper-cpp"
  fi

  # 4. Parakeet through MLX. Its model downloads on first use (about 1 GB).
  if command -v uv >/dev/null 2>&1; then
    uv tool install --quiet parakeet-mlx >"$TOOLS/parakeet.log" 2>&1 || true
  fi
  if command -v parakeet-mlx >/dev/null 2>&1 || [ -x "$HOME/.local/bin/parakeet-mlx" ]; then
    ok "Parakeet (parakeet-mlx)"
  else
    no "Parakeet" "Check $TOOLS/parakeet.log, or run: uv tool install parakeet-mlx"
  fi
fi

# 5. ElevenLabs is the baseline; it uses the key already in .env.local.
if grep -q '^ELEVENLABS_API_KEY=.\+' ../../.env.local 2>/dev/null; then
  ok "ElevenLabs Scribe v3 (baseline, sends audio to ElevenLabs)"
else
  no "ElevenLabs" "No ELEVENLABS_API_KEY in .env.local; the baseline will be skipped."
fi

echo
echo "Next: record the clips (see README.md), then run: npm run compare:transcription"
