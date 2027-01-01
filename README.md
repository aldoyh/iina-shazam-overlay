# Shazam Now Playing for IINA

Arabic translation available in `README.ar.md` (ترجمة عربية متوفرة)

![Shazam Now Playing for IINA](banner.jpeg "Shazam Now Playing for IINA")

Recognize any local audio/video file or live stream played in **[IINA](https://iina.io/)** using the free, open-source **[ShazamIO](https://github.com/shazamio/ShazamIO)** library (no paid API key required), and display a frosted-glass **Now Playing** overlay directly inside the player's visual area.

## Features

- **Free Shazam Recognition**: Uses `shazamio` to fingerprint a short audio clip and fetch track title, artist, album, release year, genre, high-resolution cover art, and direct Shazam / Apple Music links.
- **Local Files & Live Streams**: Automatically uses playback offset sampling (`-ss <time-pos>`) for local/VOD files and direct reconnect-enabled capture (no seeking) for live HTTP, HLS, and Icecast radio streams.
- **Click-Through Glass Overlay**: Animated macOS-style frosted card with live listening equalizer bars, album art fade-in, red live-stream badge, and clickable action buttons (`data-clickable`) so normal video controls keep working everywhere else.
- **Zero-Pollution Setup**: Creates an isolated plugin-local Python `.venv` (preferring Python 3.12/3.11/3.13 for wheel compatibility) to avoid Homebrew PEP 668 conflicts.
- **Auto-Reexec Guard**: Even if invoked by a different Python version (e.g., Homebrew 3.15 or system 3.9), `scripts/recognize.py` automatically switches into the plugin's `.venv/bin/python3`.
- **Configurable Preferences Panel**: Customize overlay position, auto-hide delay, auto-recognize on load, live-stream polling interval, sample length, and optional binary path overrides right inside IINA Preferences.

## Prerequisites

- **macOS** with **[IINA](https://iina.io/)** (Plugin System enabled in `Preferences → Plugins`)
- **Python 3** (3.11–3.13 recommended; automatically picked by the installer)
- **FFmpeg** (auto-detected from `PATH`, `/opt/homebrew/bin` or `/usr/local/bin`. If it's missing, the plugin asks before installing it with Homebrew, and does nothing without your yes. You can also install it yourself with `brew install ffmpeg`, or set its path in Preferences)

Python dependencies install automatically on first run into a plugin-local `.venv` (pinned in `requirements.txt`). Nothing is installed globally, and FFmpeg is never installed without asking.

## Installation

### Option 1: Install in IINA (recommended)

1. Download `iina-shazam-overlay.iinaplgz` from the [latest release](https://github.com/aldoyh/iina-shazam-overlay/releases/latest).
2. Open it with IINA. It installs to `~/Library/Application Support/com.colliderli.iina/plugins/`.
3. Enable it in **IINA → Preferences → Plugins** if it isn't already on.

Or, in IINA's plugin settings, enter `aldoyh/iina-shazam-overlay` as a GitHub repository. IINA then keeps the plugin updated.

On first launch the plugin creates its `.venv` and installs `shazamio`. This takes about a minute. Until it finishes, recognition shows "Preparing Shazam".

### Option 2: Developer install from source

```bash
git clone https://github.com/aldoyh/iina-shazam-overlay.git
cd iina-shazam-overlay
./scripts/install_dev.sh
```

`install_dev.sh` runs `scripts/setup.sh` (idempotent: creates `.venv`, installs the pinned requirements, and reports a missing FFmpeg), links the folder into IINA, and restarts IINA. You can also run `./scripts/setup.sh` on its own.

## Usage

| Shortcut / Menu | Action |
| :--- | :--- |
| **`Ctrl+Alt+S`** | Recognize currently playing audio or live stream |
| **`Ctrl+Alt+H`** | Toggle the Shazam overlay visibility |
| **`Plugins → Keep Shazam Monitoring On`** | Checkmark on/off. When on, it recognizes every file or stream you open and polls live streams. It stays on across files and IINA restarts until you turn it off here or in Preferences. |
| **`Plugins → Refresh Live Polling Settings`** | Reload live polling timer after changing Preferences |

## Preferences

Open **IINA → Preferences → Plugins → Shazam Now Playing**:

| Setting | Default | Description |
| :--- | :--- | :--- |
| **Overlay Position** | `Bottom Left` | Corner anchor (`bottom-left`, `bottom-right`, `top-left`, `top-right`) |
| **Auto-Hide Delay** | `0` s | Seconds before hiding match card (`0` keeps it pinned permanently — default) |
| **Auto-Recognize** | `Off` | Automatically query Shazam 2.5s after opening a file or stream |
| **Keep monitoring on** | Off | Stays on across files, streams and restarts until you turn it off. Uses a 30 s poll when no interval is set. |
| **Live Stream Polling** | `0` s | Interval for re-checking live streams (`0` = off, minimum `15` s) |
| **Audio Sample Duration** | `12` s | Clip length sent to Shazam (clamped `6–14` s; Shazam rejects ≥15 s) |
| **Python 3 Binary Path** | Auto | Optional override (defaults to `.venv/bin/python3`) |
| **FFmpeg Binary Path** | Auto | Optional override (defaults to Homebrew/system FFmpeg) |

## Project Structure

```text
iina-shazam-overlay/
├── Info.json                # Plugin manifest, permissions, and default preferences
├── main.js                  # Entry script, overlay bridge, shortcuts, and exec logic
├── overlay.html             # Click-through frosted-glass Now Playing WebView
├── prefs.html               # Native-styled preferences panel WebView
├── requirements.txt         # Pinned Python dependencies (shazamio)
├── Install.command          # Double-clickable macOS developer install launcher
├── scripts/
│   ├── setup.sh             # Idempotent .venv + dependency setup (runs on first launch)
│   ├── recognize.py         # FFmpeg sampler + ShazamIO recognizer (JSON stdout)
│   └── install_dev.sh       # Developer install: setup, symlink into IINA, restart
├── tests/
│   └── monitoring.test.js   # Self-check for monitoring behaviour (node tests/monitoring.test.js)
├── .gitignore
├── LICENSE
└── README.md
```

## Troubleshooting

- **Overlay shows a permission or missing dependency message**: Re-run `./scripts/install_dev.sh` and confirm `shazamio ready!` prints cleanly.
- **No match on live streams**: Wait for clear vocals or instrumentation (avoid ads/station IDs) and press `Ctrl+Alt+S` again.
- **Debugging**: Enable logging in IINA (`Preferences → Advanced → Enable logging`) and open **`Window → Log Viewer`**, filtering for `Shazam Now Playing`.

## License

Released under the [MIT License](LICENSE).

---

Made with Love in Bahrain by Hasan AlDoy and Claude
