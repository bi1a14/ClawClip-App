"""FFmpeg / FFprobe helpers: probe videos, extract audio, make thumbnails.

Tools are resolved from ``CLAWCLIP_FFMPEG`` / ``CLAWCLIP_FFPROBE`` environment
variables when set, otherwise from ``ffmpeg`` / ``ffprobe`` on PATH.
"""

from __future__ import annotations

import json
import os
from typing import Any

from .captions import clamp
from .util import find_tool, run_process


def ffmpeg_exe() -> str:
    return find_tool("CLAWCLIP_FFMPEG", "ffmpeg")


def ffprobe_exe() -> str:
    return find_tool("CLAWCLIP_FFPROBE", "ffprobe")


def parse_fps(value: Any) -> float:
    """Parse FFprobe frame-rate strings like ``30000/1001`` into a float."""
    if not value or not isinstance(value, str):
        return 30.0
    parts = value.split("/")
    try:
        a, b = float(parts[0]), float(parts[1])
        if b == 0:
            raise ValueError
        fps = a / b
        if fps <= 0:
            return 30.0
        return round(fps * 1000) / 1000
    except (ValueError, IndexError):
        try:
            return float(value) or 30.0
        except ValueError:
            return 30.0


def probe_video(file: str, ffprobe: str | None = None) -> dict[str, Any]:
    """Read video metadata with FFprobe (same fields the ClawClip app stores)."""
    exe = ffprobe or ffprobe_exe()
    try:
        result = run_process(
            [exe, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(file)],
            timeout=60,
        )
    except FileNotFoundError as exc:
        raise RuntimeError(f'Could not find "{exe}". Make sure FFmpeg is installed and on your PATH.') from exc
    if result.returncode != 0:
        raise RuntimeError("That file could not be read as a video. Try MP4, MOV, WebM or MKV.")
    try:
        data = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError("Could not read video metadata.") from exc

    streams = data.get("streams") or []
    video = next(
        (s for s in streams if s.get("codec_type") == "video" and (s.get("disposition") or {}).get("attached_pic") != 1),
        None,
    ) or next((s for s in streams if s.get("codec_type") == "video"), None)
    if not video:
        raise RuntimeError("No video track was found in that file.")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    fmt = data.get("format") or {}

    width = int(video.get("width") or 0)
    height = int(video.get("height") or 0)
    rotation = 0
    tags = video.get("tags") or {}
    if tags.get("rotate") is not None:
        rotation = int(float(tags["rotate"] or 0))
    for side_data in video.get("side_data_list") or []:
        if side_data and side_data.get("rotation") is not None:
            rotation = int(float(side_data["rotation"] or rotation))
    if abs(round(rotation)) % 180 == 90:
        width, height = height, width
    if not width or not height:
        raise RuntimeError("Could not determine the video dimensions.")

    try:
        duration = float(fmt.get("duration"))
    except (TypeError, ValueError):
        duration = 0.0
    if duration <= 0:
        try:
            duration = float(video.get("duration"))
        except (TypeError, ValueError):
            duration = 0.0
    if duration <= 0:
        raise RuntimeError("Could not determine the video duration.")
    duration = round(duration * 1000) / 1000

    rate = video.get("avg_frame_rate")
    if not rate or rate == "0/0":
        rate = video.get("r_frame_rate")
    fps = parse_fps(rate)

    try:
        size = int(fmt.get("size"))
    except (TypeError, ValueError):
        size = 0
    if size <= 0:
        try:
            size = os.path.getsize(file)
        except OSError:
            size = 0

    return {
        "duration": duration,
        "width": width,
        "height": height,
        "fps": clamp(fps, 1, 240),
        "hasVideo": True,
        "hasAudio": audio is not None,
        "videoCodec": video.get("codec_name"),
        "audioCodec": audio.get("codec_name") if audio else None,
        "size": size,
        "bitrate": int(fmt["bit_rate"]) if str(fmt.get("bit_rate") or "").isdigit() else None,
        "rotation": rotation,
    }


def make_thumbnail(source: str, out_file: str, duration: float, ffmpeg: str | None = None) -> bool:
    """Grab a JPEG thumbnail (720 px wide) from a representative moment."""
    exe = ffmpeg or ffmpeg_exe()
    first = clamp(duration * 0.2, 0.15, max(0.15, duration - 0.3))
    seeks = [first, min(0.5, max(0.0, duration * 0.05))]
    for seek in seeks:
        try:
            result = run_process(
                [
                    exe, "-y", "-hide_banner", "-loglevel", "error",
                    "-ss", f"{seek:.3f}", "-i", str(source),
                    "-frames:v", "1", "-vf", "scale=720:-2:flags=lanczos", "-q:v", "3", str(out_file),
                ],
                timeout=60,
            )
            if result.returncode == 0 and os.path.exists(out_file) and os.path.getsize(out_file) > 0:
                return True
        except (OSError, TimeoutError):
            continue
    return False


def extract_audio(source: str, out_wav: str, ffmpeg: str | None = None, timeout: float = 20 * 60) -> str:
    """Extract a 16 kHz mono 16-bit PCM WAV track (the input faster-whisper uses here)."""
    exe = ffmpeg or ffmpeg_exe()
    result = run_process(
        [
            exe, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(source), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(out_wav),
        ],
        timeout=timeout,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip().splitlines()[-6:]
        raise RuntimeError("\n".join(detail) or f"FFmpeg exited with code {result.returncode} while extracting audio.")
    return out_wav


def probe_nvenc(ffmpeg: str | None = None) -> bool:
    """Return True when this FFmpeg can encode H.264 with an NVIDIA GPU (NVENC)."""
    exe = ffmpeg or ffmpeg_exe()
    try:
        result = run_process(
            [
                exe, "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=black:s=256x256:r=25:d=0.2",
                "-c:v", "h264_nvenc", "-pix_fmt", "yuv420p", "-f", "null", "-",
            ],
            timeout=20,
        )
        return result.returncode == 0
    except (OSError, TimeoutError):
        return False
