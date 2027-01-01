#!/usr/bin/env bash
# Developer install: set up dependencies, link the plugin into IINA, restart IINA.
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REAL_HOME="${HOME}"
if [ ! -d "$REAL_HOME/Library" ] && [ -d "/Users/$(whoami)/Library" ]; then
  REAL_HOME="/Users/$(whoami)"
fi

IINA_PLUGINS_DIR="$REAL_HOME/Library/Application Support/com.colliderli.iina/plugins"
LINK_PATH="$IINA_PLUGINS_DIR/iina-shazam-overlay.iinaplugin-dev"

echo "=== Shazam Now Playing (IINA) dev setup ==="
echo ""
echo "1) Dependencies"
"$PLUGIN_DIR/scripts/setup.sh"

echo ""
echo "2) Linking plugin into IINA"
mkdir -p "$IINA_PLUGINS_DIR"
rm -rf "$LINK_PATH"
ln -s "$PLUGIN_DIR" "$LINK_PATH"
echo "   Linked: $LINK_PATH -> $PLUGIN_DIR"

echo ""
echo "3) Restarting IINA"
if pgrep -x "IINA" >/dev/null 2>&1; then
  osascript -e 'tell application "IINA" to quit' || true
  sleep 1
fi
open -a "IINA" 2>/dev/null || echo "   Open IINA manually when ready."

echo ""
echo "Done. In IINA, press Ctrl+Alt+S on any audio, video or stream to recognize it."
