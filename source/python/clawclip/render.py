"""Render a clip with FFmpeg: cropped/blurred framing, loudness-normalised audio,
burned-in animated captions and optional finishing layers (look effects, text
overlays, B-roll cutaways and a project watermark).

The filter graph and encoder settings mirror what the ClawClip app uses
(``server/renderer.js``), so a clip rendered here looks identical to an export
from the desktop app.

    from clawclip import render_clip

    render_clip(
        "talk.mp4",
        {"start": 12.5, "end": 34.0, "aspect": "9:16", "layout": "blur",
         "captionPreset": "bold-pop", "accent": "#D6FF3F",
         "hook": "The one mistake almost everyone makes", "hookOn": True,
         "effect": "vignette",
         "texts": [{"text": "THE BIG IDEA", "style": "title", "start": 0.5, "end": 4.0}]},
        words=transcript["words"],
        out_file="clip.mp4",
    )

B-roll / watermark images are looked up in ``assets_dir`` (default:
``<folder of source>/assets``) by filename. A project-level watermark comes
from ``project["watermark"]`` (the project JSON saved by the app) and can be
passed with ``project=...``.
"""

from __future__ import annotations

import os
import re
import shutil
import tempfile
import time
from typing import Any, Callable, Mapping, Sequence

from .captions import _to_number as to_number
from .captions import clamp, js_round, round_to
from .captions import build_ass_for_clip
from .constants import (
    ASPECTS,
    WATERMARK_DEFAULT,
    WATERMARK_POSITIONS,
    broll_box_pixels,
)
from .media import ffmpeg_exe, probe_nvenc, probe_video
from .util import last_lines, now_iso, run_process

IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp")
VIDEO_EXT = (".mp4", ".mov", ".webm", ".mkv", ".m4v")
_SAFE_ASSET_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,120}$", re.I)


# --------------------------------------------------------------------------- #
# Optional layers (mirror server/overlays.js + server/renderer.js)            #
# --------------------------------------------------------------------------- #


def asset_kind(file: Any) -> str | None:
    """``"image"``, ``"video"`` or ``None`` for an asset filename."""
    ext = os.path.splitext(str(file or ""))[1].lower()
    if ext in IMAGE_EXT:
        return "image"
    if ext in VIDEO_EXT:
        return "video"
    return None


def is_image_asset(file: Any) -> bool:
    return asset_kind(file) == "image"


def safe_asset_name(name: Any) -> str | None:
    """Basename-only reference to an uploaded project asset (no path traversal)."""
    base = str(name or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
    if _SAFE_ASSET_RE.match(base) and asset_kind(base):
        return base
    return None


def effect_filters(effect: Any, width: int, height: int) -> list[str]:
    """FFmpeg filters for one optional look preset (applied before overlays)."""
    if effect == "shake":
        return [
            f"crop={max(2, width - 28)}:{max(2, height - 28)}:x='14+11*sin(t*21)':y='14+9*cos(t*17)'",
            f"scale={width}:{height}:flags=bicubic",
        ]
    if effect == "flash":
        return ["eq=brightness='0.28*max(0,sin(t*9))':eval=frame"]
    if effect == "vignette":
        return ["vignette=angle=PI/4"]
    if effect == "grain":
        return ["noise=alls=6:allf=t+u"]
    if effect == "mono":
        return ["hue=s=0"]
    return []


def _project_watermark(project: Mapping[str, Any] | None, assets_dir: str | None) -> dict[str, Any] | None:
    """Effective project watermark (same normalisation as projectWatermark())."""
    if not isinstance(project, Mapping):
        return None
    raw = project.get("watermark") if isinstance(project.get("watermark"), Mapping) else {}
    merged = {**WATERMARK_DEFAULT, **raw}
    file = safe_asset_name(merged.get("file"))
    usable = None
    if file and is_image_asset(file):
        candidate = os.path.join(assets_dir, file) if assets_dir else file
        if os.path.isfile(candidate):
            usable = file
    requested = merged.get("enabled") is not False and bool(merged.get("file"))
    if not (requested and usable):
        return None
    opacity_raw = to_number(merged.get("opacity"))
    opacity_raw = opacity_raw if opacity_raw else WATERMARK_DEFAULT["opacity"]
    scale_raw = to_number(merged.get("scale"))
    scale_raw = scale_raw if scale_raw else WATERMARK_DEFAULT["scale"]
    corner = merged.get("corner") if merged.get("corner") in WATERMARK_POSITIONS else WATERMARK_DEFAULT["corner"]
    return {
        "path": os.path.join(assets_dir, usable) if assets_dir else usable,
        "corner": corner,
        "opacity": round_to(clamp(opacity_raw, 0.05, 1), 2),
        "scale": round_to(clamp(scale_raw, 0.04, 0.5), 3),
    }


def collect_layers(
    project: Mapping[str, Any] | None,
    clip: Mapping[str, Any],
    assets_dir: str | None,
    duration: float,
) -> dict[str, Any]:
    """Resolve the optional B-roll and watermark files for one clip."""
    broll: list[dict[str, Any]] = []
    raw_broll = clip.get("broll") if isinstance(clip.get("broll"), (list, tuple)) else []
    for item in raw_broll:
        if not isinstance(item, Mapping) or not item.get("file"):
            continue
        name = safe_asset_name(item.get("file"))
        if not name or not assets_dir:
            continue
        path = os.path.join(assets_dir, name)
        if not os.path.isfile(path):
            continue
        start = clamp(to_number(item.get("start")) or 0.0, 0, duration)
        end = clamp(to_number(item.get("end")) or 0.0, start, duration)
        if end - start < 0.1:
            continue
        broll.append(
            {
                "path": path,
                "isImage": is_image_asset(name),
                "start": start,
                "end": end,
                "position": item.get("position") or "full",
                "fit": "contain" if item.get("fit") == "contain" else "cover",
            }
        )
    return {"broll": broll, "logo": _project_watermark(project, assets_dir)}


def build_filter_graph(
    clip: Mapping[str, Any],
    has_ass: bool,
    *,
    layers: Mapping[str, Any] | None = None,
    project: Mapping[str, Any] | None = None,
    assets_dir: str | None = None,
) -> str:
    """Build the FFmpeg ``-filter_complex`` graph for a clip's framing, optional
    effect, B-roll, watermark and captions."""
    aspect_id = clip.get("aspect") if clip.get("aspect") in ASPECTS else "9:16"
    spec = ASPECTS[aspect_id]
    width, height = spec["width"], spec["height"]
    if layers is None:
        start = to_number(clip.get("start")) or 0.0
        end_raw = to_number(clip.get("end"))
        duration = max(0.1, (start if end_raw is None else end_raw) - start)
        layers = collect_layers(project, clip, assets_dir, duration)
    filters: list[str] = []
    layout = clip.get("layout") if clip.get("layout") in ("fill", "blur", "fit") else "fill"

    if layout == "fill":
        zoom = clamp(to_number(clip.get("zoom")) or 1.0, 1, 3)
        fx_raw = clip.get("focusX")
        fy_raw = clip.get("focusY")
        fx = clamp(0.5 if fx_raw is None else to_number(fx_raw) or 0.0, 0, 1)
        fy = clamp(0.45 if fy_raw is None else to_number(fy_raw) or 0.0, 0, 1)
        sw = max(2, round(width * zoom))
        sh = max(2, round(height * zoom))
        filters.append(
            f"[0:v]scale={sw}:{sh}:force_original_aspect_ratio=increase:flags=bicubic,"
            f"crop={width}:{height}:(in_w-out_w)*{fx:.4f}:(in_h-out_h)*{fy:.4f}[base]"
        )
    elif layout == "fit":
        filters.append(
            f"[0:v]scale={width}:{height}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x0B0B10[base]"
        )
    else:  # blur
        wide = aspect_id == "16:9"
        fg_max_h = round((height * (0.92 if wide else 0.8)) / 2) * 2
        bg_w = 640 if wide else 360
        bg_h = round((bg_w * height) / width / 2) * 2
        y_pos = "0.47" if wide else "0.48"
        filters.append("[0:v]split=2[bgsplit][fgsplit]")
        filters.append(
            f"[bgsplit]scale={bg_w}:{bg_h}:force_original_aspect_ratio=increase,crop={bg_w}:{bg_h},"
            f"gblur=sigma=10:steps=2,scale={width}:{height}:flags=bicubic,"
            f"eq=brightness=-0.14:saturation=1.18[bg]"
        )
        filters.append(
            f"[fgsplit]scale={width}:{fg_max_h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic[fg]"
        )
        filters.append(f"[bg][fg]overlay=x=(W-w)/2:y=(H-h)*{y_pos}[base]")

    current = "base"

    # Optional look effect on the main footage (before overlays/captions).
    fx = effect_filters(clip.get("effect"), width, height)
    if fx:
        filters.append(f"[{current}]{','.join(fx)}[fx]")
        current = "fx"

    # Optional B-roll cutaways / cards from the project's uploaded assets.
    broll_layers = list(layers.get("broll") or [])
    for index, item in enumerate(broll_layers):
        input_index = index + 1
        length = max(0.1, item["end"] - item["start"])
        box = broll_box_pixels(item.get("position"), width, height)
        if item.get("fit") == "contain":
            fit = (
                f"scale={box['w']}:{box['h']}:force_original_aspect_ratio=decrease:flags=bicubic,"
                f"pad={box['w']}:{box['h']}:(ow-iw)/2:(oh-ih)/2:color=black@0"
            )
        else:
            fit = (
                f"scale={box['w']}:{box['h']}:force_original_aspect_ratio=increase:flags=bicubic,"
                f"crop={box['w']}:{box['h']}"
            )
        filters.append(
            f"[{input_index}:v]{fit},setsar=1,fps=30,trim=duration={length:.3f},setpts=PTS-STARTPTS,"
            f"tpad=start_duration={item['start']:.3f}:start_mode=clone[br{index}]"
        )
        filters.append(
            f"[{current}][br{index}]overlay=x={box['x']}:y={box['y']}:eof_action=pass:"
            f"enable='between(t,{item['start']:.3f},{item['end']:.3f})'[ov{index}]"
        )
        current = f"ov{index}"

    # Optional project watermark (logo image) in a corner.
    logo = layers.get("logo")
    if logo:
        input_index = 1 + len(broll_layers)
        wm_w = max(2, js_round(logo["scale"] * width / 2) * 2)
        margin = max(8, js_round(width * 0.03))
        positions = {
            "top-left": (f"{margin}", f"{margin}"),
            "top-right": (f"W-w-{margin}", f"{margin}"),
            "bottom-left": (f"{margin}", f"H-h-{margin}"),
            "bottom-right": (f"W-w-{margin}", f"H-h-{margin}"),
        }
        px, py = positions.get(logo.get("corner"), positions["bottom-right"])
        filters.append(
            f"[{input_index}:v]scale={wm_w}:-2:flags=bicubic,format=rgba,"
            f"colorchannelmixer=aa={logo['opacity']:.2f}[wmk]"
        )
        filters.append(f"[{current}][wmk]overlay=x={px}:y={py}:format=auto:eof_action=pass[wm]")
        current = "wm"

    if has_ass:
        filters.append(f"[{current}]ass=filename=captions.ass[vout]")
    else:
        filters.append(f"[{current}]null[vout]")
    return ";".join(filters)


def _parse_seconds_from_progress(key: str, value: str) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if key in ("out_time_us", "out_time_ms"):
        return number / 1e6
    if key == "out_time":
        parts = value.strip().split(":")
        if len(parts) != 3:
            return None
        try:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
        except ValueError:
            return None
    return None


def _extra_inputs(layers: Mapping[str, Any], duration: float) -> list[str]:
    """Input arguments for B-roll and watermark files (after the main ``-i``)."""
    extra: list[str] = []
    for item in layers.get("broll") or []:
        length = max(0.2, item["end"] - item["start"])
        if item.get("isImage"):
            extra += ["-loop", "1", "-framerate", "30", "-t", f"{duration + 0.3:.3f}", "-i", item["path"]]
        else:
            extra += ["-t", f"{length + 0.3:.3f}", "-i", item["path"]]
    logo = layers.get("logo")
    if logo:
        extra += ["-loop", "1", "-framerate", "30", "-t", f"{duration + 0.3:.3f}", "-i", logo["path"]]
    return extra


def build_ffmpeg_args(
    source: str,
    clip: Mapping[str, Any],
    duration: float,
    *,
    encoder: str = "nvenc",
    has_ass: bool = True,
    has_audio: bool = True,
    project: Mapping[str, Any] | None = None,
    assets_dir: str | None = None,
    layers: Mapping[str, Any] | None = None,
) -> list[str]:
    """FFmpeg arguments used for one render attempt (output is ``out.mp4`` in the cwd)."""
    if layers is None:
        resolved_dir = assets_dir
        if resolved_dir is None:
            resolved_dir = os.path.join(os.path.dirname(os.path.abspath(str(source))), "assets")
        layers = collect_layers(project, clip, resolved_dir, duration)
    filter_graph = build_filter_graph(clip, has_ass, layers=layers)
    full_graph = filter_graph + (
        ";[0:a]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]" if has_audio else ""
    )
    if encoder == "nvenc":
        codec_args = ["-c:v", "h264_nvenc", "-preset", "p4", "-tune", "hq", "-cq", "21", "-pix_fmt", "yuv420p"]
    else:
        codec_args = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p"]
    start = to_number(clip.get("start")) or 0.0
    args = [
        "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
        "-ss", f"{start:.3f}",
        "-t", f"{duration:.3f}",
        "-i", str(source),
        *_extra_inputs(layers, duration),
        "-filter_complex", full_graph,
        "-map", "[vout]",
    ]
    if has_audio:
        args += ["-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000"]
    else:
        args += ["-an"]
    args += codec_args
    args += [
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-t", f"{duration:.3f}",
        "-movflags", "+faststart",
        "out.mp4",
    ]
    return args


def _replace_with_retry(src: str, dst: str, attempts: int = 40, delay: float = 0.05) -> None:
    """Move ``src`` over ``dst``, retrying briefly if Windows reports the file is busy.

    Right after FFmpeg exits, antivirus / indexer scanners on Windows often keep a
    short-lived handle on the freshly written MP4; a plain ``os.replace`` fails
    with PermissionError (WinError 32 / 5) unless we wait a moment.
    """
    for attempt in range(attempts):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if attempt == attempts - 1:
                raise
            time.sleep(delay)


def _run_ffmpeg(
    command: list[str],
    work_dir: str,
    duration: float,
    on_progress: Callable[[float], None] | None,
    timeout: float = 30 * 60,
) -> None:
    buffer = {"text": ""}

    def handle_stdout(chunk: str) -> None:
        buffer["text"] += chunk
        lines = buffer["text"].splitlines()
        buffer["text"] = lines.pop() if lines else ""
        for line in lines:
            if "=" not in line:
                continue
            key, _, value = line.partition("=")
            seconds = _parse_seconds_from_progress(key.strip(), value.strip())
            if seconds is not None and on_progress and duration > 0:
                on_progress(clamp(seconds / duration, 0, 0.995))

    result = run_process(command, cwd=work_dir, timeout=timeout, on_stdout=handle_stdout)
    if result.returncode != 0:
        detail = last_lines(result.stderr or result.stdout, 6)
        raise RuntimeError(detail or f"FFmpeg exited with code {result.returncode}")


def render_clip(
    source: str,
    clip: Mapping[str, Any],
    words: Sequence[Any] | None = None,
    out_file: str | None = None,
    *,
    encoder: str = "auto",
    has_audio: bool | None = None,
    nvenc: bool | None = None,
    ffmpeg: str | None = None,
    on_progress: Callable[[float], None] | None = None,
    work_root: str | None = None,
    keep_work: bool = False,
    project: Mapping[str, Any] | None = None,
    assets_dir: str | None = None,
) -> dict[str, Any]:
    """Render one clip to an MP4 (H.264 + AAC, 48 kHz, fast-start).

    Parameters
    ----------
    source: path to the original video.
    clip: clip dict with ``start``, ``end`` and the look fields (``aspect``,
        ``layout``, ``zoom``, ``focusX``, ``focusY``, ``captionsOn``,
        ``captionPreset``, ``wordsPerCaption``, ``accent``, ``hook``, ``hookOn``,
        plus the optional finishing fields ``effect``, ``texts`` and ``broll``).
        This is the same shape the ClawClip app stores in its project JSON.
    words: transcript words (absolute times in the source video).
    out_file: destination MP4. Defaults to ``clip_<id>.mp4`` next to the source.
    encoder: ``"auto"`` (NVENC if available, else x264), ``"nvenc"`` or ``"x264"``.
    has_audio: whether the source has an audio track (probed when omitted).
    nvenc: whether NVENC is usable (probed when omitted).
    on_progress: called with a 0..1 progress value while FFmpeg runs.
    project: optional project dict; its ``watermark`` adds the corner logo.
    assets_dir: folder holding B-roll and watermark files. Defaults to the
        ``assets`` folder next to the source video (as in the desktop app).

    Returns ``{"file", "size", "renderMs", "renderedAt", "encoder"}``.
    """
    exe = ffmpeg or ffmpeg_exe()
    start = to_number(clip.get("start")) or 0.0
    end = to_number(clip.get("end")) or 0.0
    duration = end - start
    if not duration > 0.25:
        raise ValueError("This clip is too short to export. Make it at least 0.3 seconds long.")

    if has_audio is None:
        has_audio = bool(probe_video(source)["hasAudio"])
    if nvenc is None:
        nvenc = probe_nvenc(exe) if encoder in ("auto", "nvenc") else False

    if encoder == "x264":
        encoders = ["x264"]
    elif encoder == "nvenc":
        encoders = ["nvenc", "x264"] if nvenc else ["x264"]
    else:
        encoders = ["nvenc", "x264"] if nvenc else ["x264"]

    if out_file is None:
        clip_id = clip.get("id") or "clip"
        out_file = os.path.join(os.path.dirname(os.path.abspath(source)), f"clip_{clip_id}.mp4")
    out_file = os.path.abspath(out_file)
    os.makedirs(os.path.dirname(out_file), exist_ok=True)
    if assets_dir is None:
        assets_dir = os.path.join(os.path.dirname(os.path.abspath(str(source))), "assets")
    layers = collect_layers(project, clip, assets_dir, duration)

    if work_root:
        os.makedirs(work_root, exist_ok=True)
    temp_dir = tempfile.mkdtemp(prefix=f"clawclip-{clip.get('id') or 'clip'}-", dir=work_root)
    started_at = time.time()
    last_error: Exception | None = None
    try:
        ass = build_ass_for_clip(clip, words or [])
        has_ass = bool(ass["content"])
        for index, name in enumerate(encoders):
            work_dir = os.path.join(temp_dir, name)
            shutil.rmtree(work_dir, ignore_errors=True)
            os.makedirs(work_dir, exist_ok=True)
            if has_ass:
                with open(os.path.join(work_dir, "captions.ass"), "w", encoding="utf-8", newline="\n") as handle:
                    handle.write(ass["content"])
            try:
                args = build_ffmpeg_args(
                    source,
                    clip,
                    duration,
                    encoder=name,
                    has_ass=has_ass,
                    has_audio=has_audio,
                    layers=layers,
                )
                _run_ffmpeg([exe, *args], work_dir, duration, on_progress)
                out_tmp = os.path.join(work_dir, "out.mp4")
                if not os.path.exists(out_tmp) or os.path.getsize(out_tmp) < 100:
                    raise RuntimeError("FFmpeg finished without producing a video file.")
                _replace_with_retry(out_tmp, out_file)
                return {
                    "file": out_file,
                    "size": os.path.getsize(out_file),
                    "renderMs": int((time.time() - started_at) * 1000),
                    "renderedAt": now_iso(),
                    "encoder": name,
                }
            except Exception as exc:  # noqa: BLE001 - retry NVENC failures with x264
                last_error = exc
                if name == "nvenc" and index < len(encoders) - 1:
                    if on_progress:
                        on_progress(0.0)
                    continue
                raise
        raise last_error or RuntimeError("Render failed.")
    finally:
        if not keep_work:
            shutil.rmtree(temp_dir, ignore_errors=True)


__all__ = [
    "asset_kind",
    "build_ffmpeg_args",
    "build_filter_graph",
    "collect_layers",
    "effect_filters",
    "is_image_asset",
    "render_clip",
    "safe_asset_name",
]
