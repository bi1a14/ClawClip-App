"""High-level helpers that chain transcribe -> find clips -> render."""

from __future__ import annotations

import os
import re
from typing import Any, Callable, Mapping

from .clipfinder import default_layout_for, generate_clips
from .constants import CAPTION_PRESETS, DEFAULT_ACCENT
from .media import probe_video
from .render import render_clip
from .transcribe import transcribe_media


def slugify_filename(name: str, fallback: str = "clip") -> str:
    """Turn a clip title into a safe, friendly file name (same rules as the app)."""
    slug = str(name or "")
    slug = re.sub(r"[^\w\s-]", "", slug, flags=re.UNICODE)
    slug = re.sub(r"[\s_]+", "-", slug.strip())
    slug = re.sub(r"-+", "-", slug)[:56].strip("-").lower()
    return slug or fallback


def transcribe_video(
    video_path: str,
    *,
    model: str = "small",
    language: str = "auto",
    device: str = "auto",
    ffmpeg: str | None = None,
    progress: Callable[[float, str], None] | None = None,
    on_event: Callable[[str, dict], None] | None = None,
) -> dict[str, Any]:
    """Transcribe a video file (extracts the audio track automatically)."""
    return transcribe_media(
        video_path, model=model, language=language, device=device, ffmpeg=ffmpeg, progress=progress, on_event=on_event
    )


def find_clips(
    transcript: Mapping[str, Any] | None,
    duration: float,
    *,
    width: int = 1920,
    height: int = 1080,
    count: int | None = None,
    waveform: list[float] | None = None,
    name: str = "Highlight",
) -> list[dict[str, Any]]:
    """Pick the best short clips from a transcript. ``count`` forces 1-8 clips."""
    project = {
        "name": name,
        "source": {"duration": duration, "width": width, "height": height},
        "transcript": transcript,
        "waveform": waveform,
    }
    return generate_clips(project, count=count)


def make_highlights(
    video_path: str,
    out_dir: str,
    *,
    count: int | None = None,
    model: str = "small",
    language: str = "auto",
    device: str = "auto",
    aspect: str = "9:16",
    layout: str | None = None,
    caption_preset: str = "bold-pop",
    accent: str = DEFAULT_ACCENT,
    hook_on: bool = False,
    encoder: str = "auto",
    log: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """Full pipeline: transcribe a video, pick highlights and render them to MP4 files.

    Returns ``{"source": <probe metadata>, "transcript": <transcript>, "clips": [<clip + export info>]}``.
    """
    say = log or (lambda _message: None)
    meta = probe_video(video_path)
    say(f"Video: {meta['duration']:.1f}s, {meta['width']}x{meta['height']}, audio={meta['hasAudio']}")

    if meta["hasAudio"] and meta["duration"] >= 0.35:
        say(f"Transcribing with faster-whisper ({model})…")
        transcript = transcribe_video(
            video_path,
            model=model,
            language=language,
            device=device,
            progress=lambda fraction, text: say(f"  {int(fraction * 100):3d}%  {text}") if text else None,
        )
        say(f"Transcript: {len(transcript['words'])} words, language={transcript['language']}, device={transcript['device']}")
    else:
        transcript = {"language": "en", "words": [], "segments": [], "text": ""}

    stem = os.path.splitext(os.path.basename(video_path))[0]
    clips = find_clips(
        transcript,
        meta["duration"],
        width=meta["width"],
        height=meta["height"],
        count=count,
        name=stem or "Highlight",
    )
    say(f"Found {len(clips)} clip(s)")

    os.makedirs(out_dir, exist_ok=True)
    preset = caption_preset if caption_preset in CAPTION_PRESETS else "bold-pop"
    results: list[dict[str, Any]] = []
    for index, clip in enumerate(clips):
        clip = dict(clip)
        clip["aspect"] = aspect
        clip["layout"] = layout or default_layout_for(aspect, meta)
        clip["captionPreset"] = preset
        clip["wordsPerCaption"] = clip.get("wordsPerCaption") or CAPTION_PRESETS[preset]["default_words"]
        clip["accent"] = accent
        clip["hookOn"] = bool(hook_on and clip.get("hook"))
        filename = f"{index + 1:02d}-{slugify_filename(clip.get('title'), 'clip')}.mp4"
        out_file = os.path.join(out_dir, filename)
        say(
            f"Rendering {index + 1}/{len(clips)}: {clip['title']} "
            f"[{clip['start']:.1f}s – {clip['end']:.1f}s, score {clip['score']}]"
        )
        rendered = render_clip(
            video_path,
            clip,
            transcript.get("words", []),
            out_file,
            encoder=encoder,
            has_audio=meta["hasAudio"],
            on_progress=lambda fraction: say(f"  render {int(fraction * 100):3d}%") if fraction in (0.0,) else None,
        )
        clip["export"] = {
            "status": "done",
            "progress": 1,
            "file": rendered["file"],
            "size": rendered["size"],
            "renderMs": rendered["renderMs"],
            "renderedAt": rendered["renderedAt"],
            "stale": False,
            "encoder": rendered["encoder"],
        }
        results.append(clip)
        say(f"  -> {rendered['file']} ({rendered['size'] / 1024 / 1024:.1f} MB, {rendered['encoder']})")

    return {"source": meta, "transcript": transcript, "clips": results}
