#!/usr/bin/env bash
# Idempotent setup for Shazam Now Playing: creates <plugin>/.venv and installs
# the pinned dependencies from requirements.txt. Safe to run on every launch;
# it returns immediately when the environment already matches requirements.txt.
set -euo pipefail

PLUGIN_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VENV="$PLUGIN_DIR/.venv"
PY="$VENV/bin/python3"
REQ="$PLUGIN_DIR/requirements.txt"
STAMP="$VENV/.requirements"

say() { echo "[shazam-setup] $*"; }

# Prefer 3.11-3.13 (wheel availability); accept 3.9-3.13 from any common location.
find_python() {
  local name dir bin v
  for name in python3.12 python3.11 python3.13 python3; do
    for dir in "" /opt/homebrew/bin /usr/local/bin; do
      bin="${dir:+$dir/}$name"
      command -v "$bin" >/dev/null 2>&1 || continue
      v="$("$bin" -c 'import sys; print("%d.%d" % sys.version_info[:2])' 2>/dev/null)" || continue
      case "$v" in
        3.9|3.1[0-3]) echo "$bin"; return 0 ;;
      esac
    done
  done
  return 1
}

# Nothing to do when the venv exists, imports shazamio and matches requirements.txt.
if [ -x "$PY" ] && [ -f "$STAMP" ] && cmp -s "$REQ" "$STAMP" \
  && "$PY" -c 'import shazamio' >/dev/null 2>&1; then
  say "dependencies already installed"
else
  PYBIN="$(find_python)" || {
    say "ERROR: Python 3.9-3.13 not found. Install one, e.g.: brew install python@3.12"
    exit 1
  }
  say "using $("$PYBIN" -c 'import sys; print(sys.version.split()[0])') ($PYBIN)"

  if [ ! -x "$PY" ]; then
    rm -rf "$VENV"
    "$PYBIN" -m venv "$VENV"
  fi
  say "installing dependencies (first run can take a minute)..."
  "$PY" -m pip install --quiet --disable-pip-version-check --upgrade pip
  "$PY" -m pip install --quiet --disable-pip-version-check -r "$REQ"
  "$PY" -c 'import shazamio' >/dev/null
  cp "$REQ" "$STAMP"
  say "dependencies installed"
fi

# FFmpeg is needed to sample audio. Report it, but do not install anything silently.
if ! command -v ffmpeg >/dev/null 2>&1 && [ ! -x /opt/homebrew/bin/ffmpeg ] && [ ! -x /usr/local/bin/ffmpeg ]; then
  say "WARNING: FFmpeg not found. Install it with: brew install ffmpeg (or set its path in plugin Preferences)"
fi

say "ready"
