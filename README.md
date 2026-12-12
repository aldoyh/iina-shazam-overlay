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
- **FFmpeg** (auto-detected from `/opt/homebrew/bin/ffmpeg` or `/usr/local/bin/ffmpeg`; installed via Homebrew if missing)

## Installation

### Option 1: One-Step Setup (Recommended)

Clone or download this repository, then run the installer (or double-click `Install.command` in Finder):

```bash
chmod +x scripts/install_dev.sh Install.command
./scripts/install_dev.sh
```

The installer will:
1. Select the best installed Python 3 binary (preferring 3.12 / 3.11 / 3.13).
2. Create an isolated `.venv/` inside the plugin folder and install `shazamio`.
3. Verify FFmpeg is available (or install it via Homebrew if missing).
4. Symlink the plugin into `~/Library/Application Support/com.colliderli.iina/plugins/iina-shazam-overlay.iinaplugin-dev`.
5. Restart IINA automatically.

### Option 2: Install from `.iinaplugin` Package

Download the packaged `.iinaplugin` archive from Releases, open **IINA → Preferences → Plugins**, install the package, and run `scripts/install_dev.sh` once (or install `shazamio` inside a `.venv/` in the plugin directory).

## Usage

| Shortcut / Menu | Action |
| :--- | :--- |
| **`Ctrl+Alt+S`** | Recognize currently playing audio or live stream |
| **`Ctrl+Alt+H`** | Toggle the Shazam overlay visibility |
| **`Plugins → Refresh Live Polling Settings`** | Reload live polling timer after changing Preferences |

## Preferences

Open **IINA → Preferences → Plugins → Shazam Now Playing**:

| Setting | Default | Description |
| :--- | :--- | :--- |
| **Overlay Position** | `Bottom Left` | Corner anchor (`bottom-left`, `bottom-right`, `top-left`, `top-right`) |
| **Auto-Hide Delay** | `0` s | Seconds before hiding match card (`0` keeps it pinned permanently — default) |
| **Auto-Recognize** | `Off` | Automatically query Shazam 2.5s after opening a file or stream |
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
├── Install.command          # Double-clickable macOS installer launcher
├── scripts/
│   ├── recognize.py         # FFmpeg sampler + ShazamIO recognizer (JSON stdout)
│   └── install_dev.sh       # Automated .venv, dependency check, symlink & restart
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
