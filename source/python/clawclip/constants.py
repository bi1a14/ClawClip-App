"""Shared caption, layout and aspect definitions.

These values mirror ``shared/captions.js`` from the ClawClip web app, so a clip
dict produced by the app (``CLIPWAVE``/``ClawClip`` project JSON) renders
identically when passed to this package.
"""

from __future__ import annotations

import math
from typing import Any

ASPECTS = {
    "9:16": {
        "id": "9:16",
        "width": 1080,
        "height": 1920,
        "label": "9:16",
        "name": "Vertical",
        "use": "TikTok · Reels · Shorts",
        "short": "Story",
    },
    "1:1": {
        "id": "1:1",
        "width": 1080,
        "height": 1080,
        "label": "1:1",
        "name": "Square",
        "use": "Feed posts",
        "short": "Feed",
    },
    "16:9": {
        "id": "16:9",
        "width": 1920,
        "height": 1080,
        "label": "16:9",
        "name": "Widescreen",
        "use": "YouTube · X · LinkedIn",
        "short": "Wide",
    },
}

LAYOUTS = {
    "fill": {"id": "fill", "name": "Fill", "blurb": "Crop to fill the frame"},
    "blur": {"id": "blur", "name": "Blur", "blurb": "Video over a blurred backdrop"},
    "fit": {"id": "fit", "name": "Fit", "blurb": "Keep the whole frame visible"},
}

ACCENT_SWATCHES = [
    {"name": "Volt", "value": "#D6FF3F"},
    {"name": "Sunburst", "value": "#FFD43B"},
    {"name": "Coral", "value": "#FF7A59"},
    {"name": "Aqua", "value": "#45E6DF"},
    {"name": "Bubblegum", "value": "#FF5CA8"},
    {"name": "Paper", "value": "#FFFFFF"},
]

CAPTION_PRESETS = {
    "bold-pop": {
        "id": "bold-pop",
        "name": "Bold Pop",
        "blurb": "Chunky caps with a punchy highlight",
        "upper": True,
        "ass_font": "Arial Black",
        "ass_bold": True,
        "max_chars": 20,
        "char_step": 3,
        "default_words": 4,
        "font_scale": 1,
        "highlight_active": True,
        "outline": 7,
        "shadow": 3,
        "spacing": -1,
        "pos": {
            "9:16": {"cap_bottom": 0.15},
            "1:1": {"cap_bottom": 0.095},
            "16:9": {"cap_bottom": 0.052},
        },
    },
    "clean": {
        "id": "clean",
        "name": "Clean",
        "blurb": "Crisp, classic subtitles",
        "upper": False,
        "ass_font": "Segoe UI",
        "ass_bold": True,
        "max_chars": 30,
        "char_step": 4,
        "default_words": 5,
        "font_scale": 0.86,
        "highlight_active": True,
        "outline": 4,
        "shadow": 2,
        "spacing": 0,
        "pos": {
            "9:16": {"cap_bottom": 0.13},
            "1:1": {"cap_bottom": 0.082},
            "16:9": {"cap_bottom": 0.045},
        },
    },
    "boxed": {
        "id": "boxed",
        "name": "Boxed",
        "blurb": "Captions on a dark card",
        "upper": False,
        "ass_font": "Segoe UI",
        "ass_bold": True,
        "max_chars": 24,
        "char_step": 3.5,
        "default_words": 4,
        "font_scale": 0.84,
        "highlight_active": True,
        "outline": 13,
        "shadow": 0,
        "spacing": 0,
        "pos": {
            "9:16": {"cap_bottom": 0.125},
            "1:1": {"cap_bottom": 0.078},
            "16:9": {"cap_bottom": 0.04},
        },
    },
    "neon": {
        "id": "neon",
        "name": "Neon",
        "blurb": "Glowing, electric uppercase",
        "upper": True,
        "ass_font": "Arial Black",
        "ass_bold": True,
        "max_chars": 19,
        "char_step": 3,
        "default_words": 4,
        "font_scale": 0.92,
        "highlight_active": True,
        "outline": 5,
        "shadow": 0,
        "spacing": 0,
        "pos": {
            "9:16": {"cap_bottom": 0.15},
            "1:1": {"cap_bottom": 0.095},
            "16:9": {"cap_bottom": 0.052},
        },
    },
    "minimal": {
        "id": "minimal",
        "name": "Minimal",
        "blurb": "Soft, understated lower thirds",
        "upper": False,
        "ass_font": "Segoe UI",
        "ass_bold": False,
        "max_chars": 28,
        "char_step": 4,
        "default_words": 5,
        "font_scale": 0.8,
        "highlight_active": True,
        "outline": 2.5,
        "shadow": 1.5,
        "spacing": 0,
        "pos": {
            "9:16": {"cap_bottom": 0.12},
            "1:1": {"cap_bottom": 0.075},
            "16:9": {"cap_bottom": 0.038},
        },
    },
}

DEFAULT_HOOK_TOP = {"9:16": 0.072, "1:1": 0.062, "16:9": 0.05}

HOOK_SPEC = {
    "9:16": {"px": 58, "chars": 17, "margin_bottom_ratio": 0.08},
    "1:1": {"px": 54, "chars": 17, "margin_bottom_ratio": 0.07},
    "16:9": {"px": 58, "chars": 26, "margin_bottom_ratio": 0.055},
}

DEFAULT_ACCENT = "#D6FF3F"

# --------------------------------------------------------------------------- #
# Optional finishing layers (mirror shared/captions.js)                       #
# --------------------------------------------------------------------------- #

EFFECTS = {
    "none": {"id": "none", "name": "None", "blurb": "Keep the original look"},
    "shake": {"id": "shake", "name": "Handheld", "blurb": "Subtle camera shake"},
    "flash": {"id": "flash", "name": "Flash", "blurb": "Pulsing bright flashes"},
    "vignette": {"id": "vignette", "name": "Vignette", "blurb": "Soft darkened edges"},
    "grain": {"id": "grain", "name": "Film grain", "blurb": "Textured filmic noise"},
    "mono": {"id": "mono", "name": "Mono", "blurb": "Black & white"},
}

EFFECT_LIST = list(EFFECTS.values())

TEXT_POSITIONS = {
    "top-left": {"id": "top-left", "name": "Top left", "an": 7, "x": 0.08, "y": 0.08},
    "top-center": {"id": "top-center", "name": "Top centre", "an": 8, "x": 0.5, "y": 0.08},
    "top-right": {"id": "top-right", "name": "Top right", "an": 9, "x": 0.92, "y": 0.08},
    "middle-left": {"id": "middle-left", "name": "Middle left", "an": 4, "x": 0.08, "y": 0.5},
    "center": {"id": "center", "name": "Centre", "an": 5, "x": 0.5, "y": 0.5},
    "middle-right": {"id": "middle-right", "name": "Middle right", "an": 6, "x": 0.92, "y": 0.5},
    "bottom-left": {"id": "bottom-left", "name": "Bottom left", "an": 1, "x": 0.08, "y": 0.86},
    "bottom-center": {"id": "bottom-center", "name": "Bottom centre", "an": 2, "x": 0.5, "y": 0.86},
    "bottom-right": {"id": "bottom-right", "name": "Bottom right", "an": 3, "x": 0.92, "y": 0.86},
}

TEXT_POSITION_LIST = list(TEXT_POSITIONS.values())

TEXT_STYLES = {
    "plain": {"id": "plain", "name": "Subtitle", "blurb": "Plain readable overlay"},
    "title": {"id": "title", "name": "Big title", "blurb": "Bold uppercase headline"},
    "kicker": {"id": "kicker", "name": "Kicker", "blurb": "Small spaced label above a title"},
}

TEXT_STYLE_LIST = list(TEXT_STYLES.values())

TEXT_DEFAULTS = {
    "position": "bottom-center",
    "style": "plain",
    "size": 0.055,
    "color": "#FFFFFF",
    "bg": "#0B0B10",
    "bgOpacity": 0.55,
    "duration": 2.5,
}


def get_text_font_px(size: Any = TEXT_DEFAULTS["size"], aspect_id: str = "9:16") -> int:
    """Font size in output pixels for a text overlay (size is a fraction of frame width)."""
    aspect = ASPECTS.get(aspect_id) or ASPECTS["9:16"]
    number = _num(size)
    if not number:
        number = TEXT_DEFAULTS["size"]
    full = min(0.2, max(0.02, number)) * aspect["width"]
    return max(12, int(math.floor(full + 0.5)))


WATERMARK_POSITIONS = {
    "top-left": {"id": "top-left", "name": "Top left", "x": 0.05, "y": 0.05, "an": 7},
    "top-right": {"id": "top-right", "name": "Top right", "x": 0.95, "y": 0.05, "an": 9},
    "bottom-left": {"id": "bottom-left", "name": "Bottom left", "x": 0.05, "y": 0.95, "an": 1},
    "bottom-right": {"id": "bottom-right", "name": "Bottom right", "x": 0.95, "y": 0.95, "an": 3},
}

WATERMARK_POSITION_LIST = list(WATERMARK_POSITIONS.values())

WATERMARK_DEFAULT = {
    "enabled": False,
    "file": None,
    "corner": "bottom-right",
    "opacity": 0.85,
    "scale": 0.14,
}

BROLL_POSITIONS = {
    "full": {"id": "full", "name": "Full frame", "box": {"x": 0, "y": 0, "w": 1, "h": 1}},
    "top": {"id": "top", "name": "Top half", "box": {"x": 0, "y": 0, "w": 1, "h": 0.5}},
    "middle": {"id": "middle", "name": "Middle band", "box": {"x": 0, "y": 0.28, "w": 1, "h": 0.44}},
    "bottom": {"id": "bottom", "name": "Bottom half", "box": {"x": 0, "y": 0.5, "w": 1, "h": 0.5}},
    "corner-tr": {"id": "corner-tr", "name": "Top-right card", "box": {"x": 0.56, "y": 0.06, "w": 0.38, "h": 0.3}},
    "corner-bl": {"id": "corner-bl", "name": "Bottom-left card", "box": {"x": 0.06, "y": 0.64, "w": 0.38, "h": 0.3}},
}

BROLL_POSITION_LIST = list(BROLL_POSITIONS.values())

BROLL_DEFAULT = {
    "position": "full",
    "fit": "cover",
    "duration": 3,
}


def broll_box_pixels(position: str, width: float, height: float) -> dict[str, int]:
    """Pixel rectangle for a B-roll position in an output frame."""
    spec = BROLL_POSITIONS.get(position) or BROLL_POSITIONS["full"]
    box = spec["box"]
    return {
        "x": int(math.floor(box["x"] * width + 0.5)),
        "y": int(math.floor(box["y"] * height + 0.5)),
        "w": max(2, int(math.floor(box["w"] * width + 0.5))),
        "h": max(2, int(math.floor(box["h"] * height + 0.5))),
    }


def _num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


#: Fields of a clip that change the rendered pixels.
RENDER_FIELDS = (
    "start",
    "end",
    "aspect",
    "layout",
    "focusX",
    "focusY",
    "zoom",
    "captionsOn",
    "captionPreset",
    "wordsPerCaption",
    "accent",
    "hook",
    "hookOn",
    "effect",
    "texts",
    "broll",
)
