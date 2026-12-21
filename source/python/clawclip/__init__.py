"""ClawClip — reusable local video-clipping toolkit for Python.

Everything runs on your machine: faster-whisper transcription, heuristic clip
finding, animated ASS captions and FFmpeg rendering. The algorithms mirror the
ClawClip desktop app (``source/app/server/*.js`` + ``shared/captions.js``), so
clip dicts from a ClawClip project JSON render the same way here.

Quick start::

    from clawclip import make_highlights

    result = make_highlights("talk.mp4", "highlights", count=3, model="small", log=print)
    for clip in result["clips"]:
        print(clip["title"], clip["export"]["file"])

Or step by step::

    from clawclip import transcribe_video, find_clips, render_clip

    transcript = transcribe_video("talk.mp4", model="small")
    clips = find_clips(transcript, duration=600.0, count=3)
    render_clip("talk.mp4", clips[0], transcript["words"], "highlight-1.mp4")

Requires ``ffmpeg``/``ffprobe`` on PATH (or ``CLAWCLIP_FFMPEG`` / ``CLAWCLIP_FFPROBE``)
and, for transcription, the ``faster-whisper`` + ``numpy`` packages.
"""

from .captions import (
    ass_time,
    build_ass_for_clip,
    build_caption_groups,
    get_active_caption,
    get_caption_font_px,
    hex_to_ass_color,
    wrap_hook_lines,
    wrap_text_lines,
)
from .clipfinder import (
    build_sentences,
    create_default_clip,
    default_layout_for,
    generate_clips,
    rank_candidates,
    target_clip_count,
)
from .constants import (
    ACCENT_SWATCHES,
    ASPECTS,
    BROLL_DEFAULT,
    BROLL_POSITION_LIST,
    BROLL_POSITIONS,
    CAPTION_PRESETS,
    DEFAULT_HOOK_TOP,
    EFFECT_LIST,
    EFFECTS,
    HOOK_SPEC,
    LAYOUTS,
    TEXT_DEFAULTS,
    TEXT_POSITION_LIST,
    TEXT_POSITIONS,
    TEXT_STYLE_LIST,
    TEXT_STYLES,
    WATERMARK_DEFAULT,
    WATERMARK_POSITION_LIST,
    WATERMARK_POSITIONS,
    broll_box_pixels,
    get_text_font_px,
)
from .media import extract_audio, make_thumbnail, probe_nvenc, probe_video
from .pipeline import find_clips, make_highlights, slugify_filename, transcribe_video
from .render import (
    asset_kind,
    build_ffmpeg_args,
    build_filter_graph,
    collect_layers,
    effect_filters,
    is_image_asset,
    render_clip,
    safe_asset_name,
)
from .transcribe import transcribe_media, transcribe_wav

__version__ = "1.0.1"

__all__ = [
    # constants
    "ACCENT_SWATCHES",
    "ASPECTS",
    "BROLL_DEFAULT",
    "BROLL_POSITIONS",
    "BROLL_POSITION_LIST",
    "CAPTION_PRESETS",
    "DEFAULT_HOOK_TOP",
    "EFFECTS",
    "EFFECT_LIST",
    "HOOK_SPEC",
    "LAYOUTS",
    "TEXT_DEFAULTS",
    "TEXT_POSITIONS",
    "TEXT_POSITION_LIST",
    "TEXT_STYLES",
    "TEXT_STYLE_LIST",
    "WATERMARK_DEFAULT",
    "WATERMARK_POSITIONS",
    "WATERMARK_POSITION_LIST",
    "broll_box_pixels",
    "get_text_font_px",
    # captions
    "ass_time",
    "build_ass_for_clip",
    "build_caption_groups",
    "get_active_caption",
    "get_caption_font_px",
    "hex_to_ass_color",
    "wrap_hook_lines",
    "wrap_text_lines",
    # clip finding
    "build_sentences",
    "create_default_clip",
    "default_layout_for",
    "generate_clips",
    "rank_candidates",
    "target_clip_count",
    # media + rendering
    "asset_kind",
    "build_ffmpeg_args",
    "build_filter_graph",
    "collect_layers",
    "effect_filters",
    "extract_audio",
    "is_image_asset",
    "make_thumbnail",
    "probe_nvenc",
    "probe_video",
    "render_clip",
    "safe_asset_name",
    # transcription
    "transcribe_media",
    "transcribe_wav",
    # pipeline
    "find_clips",
    "make_highlights",
    "slugify_filename",
    "transcribe_video",
    "__version__",
]
