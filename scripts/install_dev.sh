#!/usr/bin/env bash
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REAL_HOME="${HOME}"
if [ ! -d "$REAL_HOME/Library" ] && [ -d "/Users/$(whoami)/Library" ]; then
  REAL_HOME="/Users/$(whoami)"
fi

IINA_PLUGINS_DIR="$REAL_HOME/Library/Application Support/com.colliderli.iina/plugins"
LINK_PATH="$IINA_PLUGINS_DIR/iina-shazam-overlay.iinaplugin-dev"
VENV_DIR="$PLUGIN_DIR/.venv"

echo "=== Shazam Now Playing (IINA) Setup ==="
echo ""

# 1. Pick the best Python 3 binary (prefer 3.12/3.11/3.13 over 3.15/3.9 for wheel compatibility)
PYTHON_BIN=""
for candidate in \
  /usr/local/bin/python3.12 \
  /opt/homebrew/bin/python3.12 \
  /usr/local/bin/python3.11 \
  /opt/homebrew/bin/python3.11 \
  /usr/local/bin/python3.13 \
  /opt/homebrew/bin/python3.13 \
  /usr/local/bin/python3 \
  /opt/homebrew/bin/python3 \
  "$(command -v python3 || true)"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then
    VER="$("$candidate" -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")' 2>/dev/null || echo "")"
    if [ -n "$VER" ]; then
      PYTHON_BIN="$candidate"
      echo "1) Using Python $VER ($PYTHON_BIN)"
      break
    fi
  fi
done

if [ -z "$PYTHON_BIN" ]; then
  echo "ERROR: Python 3 not found. Install it with: brew install python@3.12"
  exit 1
fi

# 2. Create isolated virtualenv inside the plugin folder & install shazamio
echo "2) Setting up isolated virtualenv & installing shazamio..."
if [ ! -x "$VENV_DIR/bin/python3" ]; then
  "$PYTHON_BIN" -m venv "$VENV_DIR"
fi

"$VENV_DIR/bin/python3" -m pip install --upgrade pip --quiet
"$VENV_DIR/bin/python3" -m pip install shazamio --quiet
"$VENV_DIR/bin/python3" -c "import shazamio; print('   shazamio ready!')"

# 3. Verify FFmpeg
echo "3) Checking FFmpeg..."
if [ -x /opt/homebrew/bin/ffmpeg ]; then
  echo "   Found FFmpeg at /opt/homebrew/bin/ffmpeg"
elif [ -x /usr/local/bin/ffmpeg ]; then
  echo "   Found FFmpeg at /usr/local/bin/ffmpeg"
elif command -v ffmpeg >/dev/null 2>&1; then
  echo "   Found FFmpeg at $(command -v ffmpeg)"
else
  echo "   FFmpeg not found. Installing via Homebrew..."
  if [ -x /opt/homebrew/bin/brew ]; then
    /opt/homebrew/bin/brew install ffmpeg
  elif [ -x /usr/local/bin/brew ]; then
    /usr/local/bin/brew install ffmpeg
  else
    echo "   WARNING: Homebrew not found. Please install FFmpeg manually."
  fi
fi

# 4. Symlink into IINA plugins folder
echo "4) Linking plugin into IINA..."
mkdir -p "$IINA_PLUGINS_DIR"
rm -rf "$LINK_PATH"
ln -s "$PLUGIN_DIR" "$LINK_PATH"
echo "   Linked: $LINK_PATH -> $PLUGIN_DIR"

# 5. Restart IINA if running (or open it)
echo "5) Opening / restarting IINA..."
if pgrep -x "IINA" >/dev/null 2>&1; then
  osascript -e 'tell application "IINA" to quit' || true
  sleep 1
fi
open -a "IINA" 2>/dev/null || echo "   Open IINA manually when ready."

echo ""
echo "Setup complete! In IINA, press Ctrl+Alt+S on any audio/video/stream to recognize it."
