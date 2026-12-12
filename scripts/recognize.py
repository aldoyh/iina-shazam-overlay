#!/usr/bin/env python3
"""
Shazam Now Playing helper for IINA.
Captures a short audio sample from a local file or live stream via FFmpeg
and identifies it using the free ShazamIO library (no API key required).
Outputs exactly one JSON object on stdout.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
from typing import Optional, Tuple


def emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False), flush=True)


def _maybe_reexec_into_venv() -> None:
    """If invoked by system/Homebrew Python instead of the plugin .venv, re-exec into .venv."""
    if os.environ.get("IINA_SHAZAM_IN_VENV") == "1":
        return
    plugin_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    venv_python = os.path.join(plugin_dir, ".venv", "bin", "python3")
    if os.path.isfile(venv_python) and os.access(venv_python, os.X_OK):
        cur_prefix = os.path.realpath(sys.prefix)
        venv_prefix = os.path.realpath(os.path.join(plugin_dir, ".venv"))
        if cur_prefix != venv_prefix:
            os.environ["IINA_SHAZAM_IN_VENV"] = "1"
            os.execv(venv_python, [venv_python, *sys.argv])


_maybe_reexec_into_venv()


def find_ffmpeg(explicit_path: str = "") -> Optional[str]:
    if explicit_path and os.path.isfile(explicit_path) and os.access(explicit_path, os.X_OK):
        return explicit_path
    found = shutil.which("ffmpeg")
    if found:
        return found
    for candidate in (
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def capture_sample(
    ffmpeg_bin: str,
    input_target: str,
    output_wav: str,
    duration: int,
    start: int = 0,
    is_stream: bool = False,
) -> tuple[bool, str]:
    cmd = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-y"]

    if is_stream:
        cmd.extend(["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "2"])
    elif start > 0:
        cmd.extend(["-ss", str(start)])

    cmd.extend([
        "-i", input_target,
        "-t", str(duration),
        "-vn",
        "-ac", "1",
        "-ar", "44100",
        "-f", "wav",
        output_wav,
    ])

    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=max(25, duration + 18),
        )
        if proc.returncode != 0 or not os.path.isfile(output_wav) or os.path.getsize(output_wav) < 1024:
            return False, (proc.stderr or "FFmpeg failed to capture audio snippet.").strip()
        return True, ""
    except subprocess.TimeoutExpired:
        return False, "Timed out while capturing audio from stream/file."
    except Exception as exc:
        return False, str(exc)


def _get(obj, *keys, default=None):
    """Safely read nested attributes or dict keys across ShazamIO versions."""
    cur = obj
    for key in keys:
        if cur is None:
            return default
        if isinstance(cur, dict):
            cur = cur.get(key)
        else:
            cur = getattr(cur, key, None)
    return default if cur is None else cur


def parse_shazam_response(out) -> dict | None:
    track = _get(out, "track")
    if not track:
        return None

    title = _get(track, "title")
    artist = _get(track, "subtitle") or _get(track, "artist")
    if not title:
        return None

    cover_art = (
        _get(track, "images", "coverarthq")
        or _get(track, "images", "coverart")
        or _get(track, "artwork")
        or _get(track, "coverart")
        or ""
    )
    shazam_url = _get(track, "url") or _get(track, "share", "href") or ""
    genre = _get(track, "genres", "primary") or _get(track, "genre") or ""
    album = ""
    year = ""
    label = ""
    isrc = _get(track, "isrc") or ""

    sections = _get(track, "sections") or []
    for section in sections:
        metadata = _get(section, "metadata") or []
        for item in metadata:
            m_title = str(_get(item, "title") or "").lower()
            m_text = str(_get(item, "text") or "").strip()
            if not m_text:
                continue
            if m_title == "album" and not album:
                album = m_text
            elif m_title == "released" and not year:
                year = m_text
            elif m_title == "label" and not label:
                label = m_text

    # Handle newer TrackInfo dataclass metadata fields if present
    if not album:
        album = str(_get(track, "album") or "")
    if not year:
        year = str(_get(track, "released") or _get(track, "year") or "")
    if not label:
        label = str(_get(track, "label") or "")

    apple_music_url = ""
    hub_options = _get(track, "hub", "options") or []
    for opt in hub_options:
        actions = _get(opt, "actions") or []
        for act in actions:
            uri = str(_get(act, "uri") or "")
            if "music.apple.com" in uri:
                apple_music_url = uri
                break

    return {
        "title": str(title),
        "artist": str(artist or ""),
        "album": album,
        "year": year,
        "genre": str(genre),
        "label": label,
        "isrc": str(isrc),
        "coverArt": str(cover_art),
        "shazamUrl": str(shazam_url),
        "appleMusicUrl": apple_music_url,
    }


async def recognize_wav(wav_path: str) -> dict:
    from shazamio import Shazam

    async with Shazam() as shazam:
        out = await shazam.recognize(wav_path)
    return parse_shazam_response(out)


def main() -> int:
    parser = argparse.ArgumentParser(description="Recognize audio via ShazamIO")
    parser.add_argument("--input", required=True, help="Local media file path or stream URL")
    parser.add_argument("--duration", type=int, default=12, help="Sample length in seconds (6-14)")
    parser.add_argument("--start", type=int, default=0, help="Start offset for local files")
    parser.add_argument("--stream", action="store_true", help="Treat input as live/network stream")
    parser.add_argument("--ffmpeg", default="", help="Optional explicit FFmpeg binary path")
    args = parser.parse_args()

    duration = min(14, max(6, args.duration))

    try:
        import shazamio  # noqa: F401
    except ImportError:
        emit({
            "ok": False,
            "errorCode": "missing_shazamio",
            "errorTitle": "ShazamIO Not Installed",
            "error": "Python package 'shazamio' is required for free Shazam recognition.",
            "hint": "Run: pip3 install shazamio",
        })
        return 0

    ffmpeg_bin = find_ffmpeg(args.ffmpeg)
    if not ffmpeg_bin:
        emit({
            "ok": False,
            "errorCode": "missing_ffmpeg",
            "errorTitle": "FFmpeg Not Found",
            "error": "FFmpeg is required to sample audio from files and live streams.",
            "hint": "Run: brew install ffmpeg (or set path in plugin Preferences)",
        })
        return 0

    fd, tmp_wav = tempfile.mkstemp(prefix="iina_shazam_", suffix=".wav")
    os.close(fd)

    try:
        ok, err_msg = capture_sample(
            ffmpeg_bin=ffmpeg_bin,
            input_target=args.input,
            output_wav=tmp_wav,
            duration=duration,
            start=args.start,
            is_stream=args.stream,
        )
        if not ok:
            emit({
                "ok": False,
                "errorCode": "capture_failed",
                "errorTitle": "Audio Capture Failed",
                "error": err_msg[:240],
            })
            return 0

        try:
            track = asyncio.run(recognize_wav(tmp_wav))
        except Exception as exc:
            emit({
                "ok": False,
                "errorCode": "api_error",
                "errorTitle": "Shazam API Error",
                "error": str(exc)[:240],
            })
            return 0

        if not track:
            emit({"ok": True, "matched": False, "track": None})
            return 0

        emit({"ok": True, "matched": True, "track": track})
        return 0
    finally:
        try:
            if os.path.exists(tmp_wav):
                os.remove(tmp_wav)
        except OSError:
            pass


if __name__ == "__main__":
    sys.exit(main())
