"""Caption grouping and ASS subtitle generation.

A pure-Python port of ``shared/captions.js`` + ``server/ass.js`` from the
ClawClip app: split a transcript's words into short caption groups, then build
an ASS subtitle file with one event per word (so the active word can pop and
recolour) plus an optional tilted hook banner. Feed the result to FFmpeg's
``ass`` filter, or use :func:`clawclip.render.render_clip` which does it for you.

    from clawclip import build_ass_for_clip

    ass = build_ass_for_clip(clip, transcript["words"])
    open("captions.ass", "w", encoding="utf-8").write(ass["content"])
"""

from __future__ import annotations

import math
import re
from typing import Any, Mapping, Sequence

from .constants import (
    ASPECTS,
    CAPTION_PRESETS,
    DEFAULT_ACCENT,
    DEFAULT_HOOK_TOP,
    HOOK_SPEC,
    TEXT_POSITIONS,
    get_text_font_px,
)

SENTENCE_END = re.compile(r'[.!?…]["\'”’)\]]*$')
CLAUSE_END = re.compile(r'[,;:—–]["\'”’)\]]*$')
CLOSING_ONLY = re.compile(r'^["\'”’)\]\}]+[,.;:!?…]*$')
MUSIC_ONLY = re.compile(r"^[♪♫🎵🎶\s]+$")


# --------------------------------------------------------------------------- #
# Small numeric helpers that match JavaScript semantics                       #
# --------------------------------------------------------------------------- #


def clamp(value: float, low: float, high: float) -> float:
    """JavaScript-style ``Math.min(max, Math.max(min, value))``."""
    return min(high, max(low, value))


def js_round(value: float) -> int:
    """JavaScript ``Math.round`` (rounds .5 toward +infinity)."""
    return int(math.floor(value + 0.5))


def round_to(value: float, digits: int = 2) -> float:
    """Round half-up to ``digits`` decimals, like the app's ``round()`` helper."""
    factor = 10**digits
    return js_round(value * factor) / factor


def _to_number(value: Any):
    """Return a float for numbers/numeric strings, or None (like NaN)."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        number = float(value)
        return number if math.isfinite(number) else None
    try:
        number = float(str(value).strip())
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


# --------------------------------------------------------------------------- #
# Colours and font sizes                                                      #
# --------------------------------------------------------------------------- #


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    """``#RRGGBB`` or ``#RGB`` to an ``(r, g, b)`` tuple (falls back to the default accent)."""
    text = str(hex_color or DEFAULT_ACCENT).replace("#", "", 1).strip()
    if len(text) == 3:
        text = "".join(ch + ch for ch in text)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", text):
        text = DEFAULT_ACCENT.lstrip("#")
    return int(text[0:2], 16), int(text[2:4], 16), int(text[4:6], 16)


def hex_to_ass_color(hex_color: str, alpha: int = 0) -> str:
    """ASS colour ``&HAABBGGRR`` from ``#RRGGBB``; alpha 0 = opaque, 255 = transparent."""
    r, g, b = hex_to_rgb(hex_color)
    a = int(clamp(alpha, 0, 255))
    return f"&H{a:02X}{b:02X}{g:02X}{r:02X}"


def get_caption_font_px(preset_id: str = "bold-pop", aspect_id: str = "9:16") -> int:
    preset = CAPTION_PRESETS.get(preset_id) or CAPTION_PRESETS["bold-pop"]
    base = 66 if aspect_id == "16:9" else 64 if aspect_id == "1:1" else 68
    return js_round(base * preset["font_scale"])


# --------------------------------------------------------------------------- #
# Caption grouping                                                            #
# --------------------------------------------------------------------------- #


def build_caption_groups(
    words: Sequence[Any],
    clip_start: float,
    clip_end: float,
    max_words: int | None = 4,
    preset_id: str = "bold-pop",
) -> list[dict[str, Any]]:
    """Split transcript words into short, readable caption groups for a clip.

    ``words`` is a list of dicts with ``word``, ``start`` and ``end`` (seconds,
    absolute in the source video) — exactly what :func:`clawclip.transcribe`
    returns. Returned group times are **relative to the clip start**. Every
    group has ``words``, ``start``, ``end``, ``text``, ``showStart`` and
    ``showEnd`` (display window, never overlapping the next group).
    """
    if not words:
        return []
    duration = max(0.1, clip_end - clip_start)
    preset = CAPTION_PRESETS.get(preset_id) or CAPTION_PRESETS["bold-pop"]

    numeric_max = _to_number(max_words)
    word_target = numeric_max if numeric_max not in (None, 0) else preset["default_words"]
    limit_words = int(clamp(js_round(word_target), 2, 8))
    max_chars = max(8, js_round(preset["max_chars"] + (limit_words - 4) * preset["char_step"]))

    items: list[dict[str, Any]] = []
    for raw in words:
        if not raw:
            continue
        if isinstance(raw, Mapping):
            raw_text = raw.get("word", raw.get("text", ""))
            raw_start, raw_end = raw.get("start"), raw.get("end")
        else:  # objects with attributes, e.g. faster-whisper Word
            raw_text = getattr(raw, "word", None) or getattr(raw, "text", "")
            raw_start, raw_end = getattr(raw, "start", None), getattr(raw, "end", None)
        text = re.sub(r"\s+", " ", str(raw_text if raw_text is not None else "")).strip()
        if not text:
            continue
        if MUSIC_ONLY.match(text):
            continue
        start, end = _to_number(raw_start), _to_number(raw_end)
        if start is None or end is None:
            continue
        if end <= clip_start + 0.015 or start >= clip_end - 0.015:
            continue
        rel_start = clamp(start - clip_start, 0, duration)
        rel_end = clamp(end - clip_start, 0, duration)
        if rel_end - rel_start < 0.02:
            continue
        items.append({"text": text, "start": rel_start, "end": rel_end})
    if not items:
        return []
    items.sort(key=lambda item: item["start"])

    raw_groups: list[dict[str, Any]] = []
    current: list[dict[str, Any]] = []
    current_len = 0

    def flush() -> None:
        nonlocal current, current_len
        if not current:
            return
        raw_groups.append(
            {
                "words": list(current),
                "start": current[0]["start"],
                "end": max(current[-1]["end"], current[0]["start"] + 0.08),
                "text": " ".join(word["text"] for word in current),
            }
        )
        current = []
        current_len = 0

    for index, word in enumerate(items):
        prev = current[-1] if current else None
        nxt = items[index + 1] if index + 1 < len(items) else None
        break_here = False
        if prev is not None:
            gap = word["start"] - prev["end"]
            next_is_closing = bool(
                nxt and CLOSING_ONLY.match(nxt["text"]) and nxt["start"] - word["end"] < 0.25
            )
            ends_sentence = bool(SENTENCE_END.search(prev["text"])) and not next_is_closing
            ends_clause = (
                bool(CLAUSE_END.search(prev["text"])) and len(current) >= 2 and gap > 0.1 and not next_is_closing
            )
            projected = current_len + 1 + len(word["text"])
            too_many_words = len(current) >= limit_words
            too_long = projected > max_chars and len(current) != 0
            long_pause = gap > 0.68
            break_here = ends_sentence or ends_clause or too_many_words or too_long or long_pause

        if break_here:
            flush()
        current_len = current_len + 1 + len(word["text"]) if current else len(word["text"])
        current.append(word)
    flush()

    # Make sure groups never overlap in time.
    for index, group in enumerate(raw_groups):
        prev_group = raw_groups[index - 1] if index > 0 else None
        if prev_group is not None and group["start"] < prev_group["end"]:
            mid = (prev_group["end"] + group["start"]) / 2
            prev_group["end"] = max(prev_group["start"] + 0.05, mid)
            group["start"] = min(group["end"] - 0.03, mid)

    # Display windows: hold a caption briefly after the last word, never into the next group.
    groups: list[dict[str, Any]] = []
    for index, group in enumerate(raw_groups):
        nxt_group = raw_groups[index + 1] if index + 1 < len(raw_groups) else None
        if nxt_group is not None:
            show_end = clamp(nxt_group["start"], group["end"], min(duration, group["end"] + 0.45))
        else:
            show_end = min(duration, group["end"] + 0.7)
        groups.append(
            {
                "words": group["words"],
                "start": group["start"],
                "end": group["end"],
                "text": group["text"],
                "showEnd": max(group["end"], show_end),
                "showStart": group["start"],
            }
        )

    cursor = 0.0
    for group in groups:
        desired = max(0.0, group["start"] - 0.05)
        group["showStart"] = max(cursor, desired)
        if group["showEnd"] <= group["showStart"]:
            group["showEnd"] = min(duration, group["showStart"] + 0.15)
        cursor = group["showEnd"]
    return groups


def get_active_caption(groups: Sequence[Mapping[str, Any]], rel_time: float) -> dict[str, Any] | None:
    """Return ``{group, activeIndex, index}`` for a time (seconds relative to clip start)."""
    for index, group in enumerate(groups or []):
        if group["showStart"] <= rel_time < group["showEnd"]:
            active_index = -1
            for j, word in enumerate(group["words"]):
                if rel_time >= word["start"] - 0.01:
                    active_index = j
                else:
                    break
            if rel_time >= group["end"]:
                active_index = len(group["words"]) - 1
            return {"group": group, "activeIndex": active_index, "index": index}
    return None


# --------------------------------------------------------------------------- #
# Hook banner wrapping                                                        #
# --------------------------------------------------------------------------- #


def wrap_text_lines(text: str, max_chars: int = 18, max_lines: int = 3) -> list[str]:
    """Greedy word-wrap used for the hook banner."""
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if not clean:
        return []
    lines: list[str] = []
    line = ""
    for word in clean.split(" "):
        if not line:
            line = word
        elif len(line) + 1 + len(word) <= max_chars:
            line += " " + word
        else:
            lines.append(line)
            line = word
    if line:
        lines.append(line)
    if len(lines) <= max_lines:
        return lines
    kept = lines[:max_lines]
    kept[max_lines - 1] = re.sub(r"\s+\S*$", "", kept[max_lines - 1]) + "…"
    return kept


def wrap_hook_lines(text: str, aspect_id: str = "9:16") -> list[str]:
    spec = HOOK_SPEC.get(aspect_id) or HOOK_SPEC["9:16"]
    return wrap_text_lines(str(text or "").upper(), spec["chars"], 3)


# --------------------------------------------------------------------------- #
# ASS subtitle file                                                           #
# --------------------------------------------------------------------------- #


def ass_time(seconds: float) -> str:
    """Format seconds as an ASS timestamp ``H:MM:SS.cc``."""
    cs = max(0, js_round((float(seconds) or 0.0) * 100))
    hours = cs // 360000
    minutes = (cs % 360000) // 6000
    secs = (cs % 6000) // 100
    centis = cs % 100
    return f"{hours}:{minutes:02d}:{secs:02d}.{centis:02d}"


def _clean_ass_text(text: Any) -> str:
    return (
        str("" if text is None else text)
        .replace("\\", "/")
        .replace("{", "(")
        .replace("}", ")")
        .replace("\r\n", " ")
        .replace("\r", " ")
        .replace("\n", " ")
        .strip()
    )


def _ass_bgr(hex_color: str) -> str:
    # hex_to_ass_color returns &HAABBGGRR -> override tag wants &HBBGGRR&
    return f"&H{hex_to_ass_color(hex_color, 0)[4:]}&"


def _caption_colors(preset_id: str, accent: str) -> dict[str, Any]:
    if preset_id == "bold-pop":
        return {"base": "#FFFFFF", "accent": accent, "outline": "#000000", "outlineAlpha": 0,
                "shadow": "#000000", "shadowAlpha": 0x66, "backAlpha": 0x66}
    if preset_id == "clean":
        return {"base": "#FFFFFF", "accent": accent, "outline": "#0B0B10", "outlineAlpha": 0,
                "shadow": "#000000", "shadowAlpha": 0x80, "backAlpha": 0x80}
    if preset_id == "boxed":
        return {"base": "#F7F5EF", "accent": accent, "outline": "#0B0B10", "outlineAlpha": 0x1F,
                "shadow": "#000000", "shadowAlpha": 0xFF, "backAlpha": 0xFF}
    if preset_id == "neon":
        return {"base": "#FFFFFF", "accent": accent, "outline": accent, "outlineAlpha": 0,
                "shadow": accent, "shadowAlpha": 0x70, "backAlpha": 0x70}
    return {"base": "#F4F1EA", "accent": accent, "outline": "#000000", "outlineAlpha": 0x80,
            "shadow": "#000000", "shadowAlpha": 0x90, "backAlpha": 0x90}


def _fmt_style_number(value: Any) -> str:
    """Format a preset number the way JavaScript template strings do."""
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return repr(value)
    return str(value)


def build_ass_for_clip(clip: Mapping[str, Any], words: Sequence[Any] | None = None) -> dict[str, Any]:
    """Build an ASS subtitle file for a clip: animated captions and/or hook banner.

    ``clip`` uses the app's clip fields (camelCase): ``aspect``, ``layout``,
    ``start``, ``end``, ``captionsOn``, ``captionPreset``, ``wordsPerCaption``,
    ``accent``, ``hook`` and ``hookOn``. Event times are relative to the clip
    start, so the file is meant to be used with FFmpeg's ``-ss <clip start>``.

    Returns ``{"content": str, "hasCaptions": bool, "hasHook": bool}``.
    """
    words = words or []
    aspect_id = clip.get("aspect") if clip.get("aspect") in ASPECTS else "9:16"
    aspect = ASPECTS[aspect_id]
    width, height = aspect["width"], aspect["height"]
    preset = CAPTION_PRESETS.get(clip.get("captionPreset") or "") or CAPTION_PRESETS["bold-pop"]
    raw_accent = str(clip.get("accent") or "")
    accent = raw_accent if re.fullmatch(r"#[0-9a-fA-F]{6}", raw_accent) else DEFAULT_ACCENT
    start = _to_number(clip.get("start")) or 0.0
    end = _to_number(clip.get("end"))
    end = start if end is None else end
    duration = max(0.1, end - start)
    colors = _caption_colors(preset["id"], accent)

    if clip.get("captionsOn") is False:
        groups: list[dict[str, Any]] = []
    else:
        groups = build_caption_groups(
            words, start, end, clip.get("wordsPerCaption") or preset["default_words"], preset["id"]
        )
    hook_text = str(clip.get("hook") or "").strip()
    hook_lines = wrap_hook_lines(clip.get("hook"), aspect_id) if clip.get("hookOn") is not False and hook_text else []
    raw_texts = clip.get("texts") if isinstance(clip.get("texts"), (list, tuple)) else []
    texts = []
    for item in raw_texts:
        if not isinstance(item, Mapping):
            continue
        if not str(item.get("text") or "").strip():
            continue
        t_start = _to_number(item.get("start"))
        t_end = _to_number(item.get("end"))
        if t_start is not None and t_end is not None and t_end > t_start:
            texts.append(item)

    has_captions = len(groups) > 0
    has_hook = len(hook_lines) > 0
    has_texts = len(texts) > 0
    if not has_captions and not has_hook and not has_texts:
        return {"content": "", "hasCaptions": has_captions, "hasHook": has_hook, "hasTexts": has_texts}

    font_px = get_caption_font_px(preset["id"], aspect_id)
    margin_l = js_round(width * (0.075 if aspect_id == "16:9" else 0.06))
    margin_v = js_round(height * (preset["pos"].get(aspect_id, {}).get("cap_bottom", 0.12)))
    side_margin = js_round(width * 0.06)

    primary = hex_to_ass_color(colors["base"], 0)
    secondary = hex_to_ass_color(accent, 0)
    outline_colour = hex_to_ass_color(colors["outline"], colors["outlineAlpha"])
    back_colour = hex_to_ass_color(colors["shadow"], colors["backAlpha"])
    border_style = 3 if preset["id"] == "boxed" else 1
    outline_width = preset["outline"]
    shadow_width = preset["shadow"]
    bold = -1 if preset["ass_bold"] else 0
    spacing = max(preset["spacing"], -0.5) if aspect_id == "16:9" else preset["spacing"]

    hook_spec = HOOK_SPEC.get(aspect_id) or HOOK_SPEC["9:16"]
    hook_px = hook_spec["px"]
    hook_top = js_round(height * DEFAULT_HOOK_TOP.get(aspect_id, 0.07))
    hook_pad = js_round(hook_px * 0.24)

    lines: list[str] = []
    lines.append("[Script Info]")
    lines.append("Title: ClawClip captions")
    lines.append("ScriptType: v4.00+")
    lines.append("WrapStyle: 2")
    lines.append("ScaledBorderAndShadow: yes")
    lines.append(f"PlayResX: {width}")
    lines.append(f"PlayResY: {height}")
    lines.append("Collisions: Normal")
    lines.append("")
    lines.append("[V4+ Styles]")
    lines.append(
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
        "MarginR, MarginV, Encoding"
    )
    lines.append(
        f"Style: Caption,{preset['ass_font']},{font_px},{primary},{secondary},{outline_colour},{back_colour},{bold},"
        f"0,0,0,100,100,{spacing:.2f},0,{border_style},{_fmt_style_number(outline_width)},"
        f"{_fmt_style_number(shadow_width)},2,{margin_l},{margin_l},{margin_v},1"
    )
    lines.append(
        f"Style: Hook,Arial Black,{hook_px},{hex_to_ass_color('#0A0A0D', 0)},{hex_to_ass_color(accent, 0)},"
        f"{hex_to_ass_color(accent, 0)},{hex_to_ass_color('#000000', 0x70)},-1,0,0,0,100,100,0,0,3,{hook_pad},"
        f"{js_round(hook_px * 0.12)},8,{side_margin},{side_margin},{hook_top},1"
    )
    # Text overlays: Text = outline on transparent, TextBox = opaque box (BorderStyle 3).
    lines.append(
        f"Style: Text,Arial,72,{hex_to_ass_color('#FFFFFF', 0)},{hex_to_ass_color('#FFFFFF', 0)},"
        f"{hex_to_ass_color('#000000', 0)},{hex_to_ass_color('#000000', 0x80)},-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1"
    )
    lines.append(
        f"Style: TextBox,Arial,72,{hex_to_ass_color('#FFFFFF', 0)},{hex_to_ass_color('#FFFFFF', 0)},"
        f"{hex_to_ass_color('#0B0B10', 0)},{hex_to_ass_color('#000000', 0x80)},-1,0,0,0,100,100,0,0,3,0,0,5,0,0,0,1"
    )
    lines.append("")
    lines.append("[Events]")
    lines.append("Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text")

    # Hook banner (drawn under captions, layer 1).
    if has_hook:
        text = "{\\frz-1.5}" + "\\N".join(_clean_ass_text(line) for line in hook_lines)
        lines.append(f"Dialogue: 1,{ass_time(0)},{ass_time(duration)},Hook,,0,0,0,,{text}")

    # Animated captions (layer 2): one event per word so the active word can pop / recolour.
    if has_captions:
        base_bgr = _ass_bgr(colors["base"])
        accent_bgr = _ass_bgr(accent)
        prefix = "{\\blur1.4}" if preset["id"] == "neon" else ""
        pop = preset["id"] in ("bold-pop", "neon")
        for group in groups:
            group_words = group["words"]
            if not group_words:
                continue
            for i, _word in enumerate(group_words):
                ev_start = group["showStart"] if i == 0 else max(group["showStart"], group_words[i]["start"])
                ev_end = (
                    group["showEnd"]
                    if i == len(group_words) - 1
                    else min(group["showEnd"], max(ev_start + 0.04, group_words[i + 1]["start"]))
                )
                if ev_end - ev_start < 0.03:
                    continue
                pieces = []
                for j, item in enumerate(group_words):
                    safe = _clean_ass_text(item["text"])
                    if j != i:
                        pieces.append(safe)
                    else:
                        style = "\\fscx110\\fscy110" if pop else ""
                        pieces.append(f"{{\\c{accent_bgr}{style}}}{safe}{{\\c{base_bgr}\\fscx100\\fscy100}}")
                text = prefix + " ".join(pieces)
                lines.append(f"Dialogue: 2,{ass_time(ev_start)},{ass_time(ev_end)},Caption,,0,0,0,,{text}")

    # Text overlays (layer 3): free-positioned titles, labels and captions.
    for item in texts:
        pos = TEXT_POSITIONS.get(item.get("position")) or TEXT_POSITIONS["bottom-center"]
        style = item.get("style") if item.get("style") in ("title", "kicker") else "plain"
        start_rel = clamp(_to_number(item.get("start")) or 0.0, 0, duration)
        end_rel = clamp(_to_number(item.get("end")) or 0.0, 0, duration)
        if end_rel - start_rel < 0.04:
            continue
        base_px = get_text_font_px(item.get("size"), aspect_id)
        factor = 1.85 if style == "title" else 0.72 if style == "kicker" else 1
        font_px = max(10, js_round(base_px * factor))
        raw_color = str(item.get("color") or "")
        color = raw_color if re.fullmatch(r"#[0-9a-fA-F]{6}", raw_color) else "#FFFFFF"
        raw_bg = str(item.get("bg") or "")
        bg = raw_bg if re.fullmatch(r"#[0-9a-fA-F]{6}", raw_bg) else "#0B0B10"
        bg_number = _to_number(item.get("bgOpacity"))
        bg_opacity = clamp(0.55 if bg_number is None else bg_number, 0, 1)
        use_box = bg_opacity > 0.02
        box_pad = max(3, js_round(font_px * 0.24))
        outline = max(2, js_round(font_px * 0.05))
        tags = [f"\\an{pos['an']}", f"\\pos({js_round(pos['x'] * width)},{js_round(pos['y'] * height)})", f"\\fs{font_px}"]
        if style != "plain":
            tags += ["\\fnArial Black", "\\b1"]
        if style == "kicker":
            tags.append(f"\\fsp{max(1, js_round(font_px * 0.08))}")
        tags.append(f"\\c{_ass_bgr(color)}")
        if use_box:
            alpha = f"{js_round((1 - bg_opacity) * 255):02X}"
            tags += [f"\\3c{_ass_bgr(bg)}", f"\\3a&H{alpha}&", f"\\bord{box_pad}", "\\shad0"]
        else:
            tags += ["\\3c&H000000&", "\\3a&H28&", f"\\bord{outline}", f"\\shad{max(1, js_round(outline * 0.6))}"]
        raw_text = str(item.get("text") or "")
        if style != "plain":
            raw_text = raw_text.upper()
        body = "\\N".join(_clean_ass_text(line) for line in raw_text.split("\n") if _clean_ass_text(line))
        if not body:
            continue
        style_name = "TextBox" if use_box else "Text"
        lines.append(
            f"Dialogue: 3,{ass_time(start_rel)},{ass_time(end_rel)},{style_name},,0,0,0,,"
            f"{{{''.join(tags)}}}{body}"
        )

    return {"content": "\n".join(lines) + "\n", "hasCaptions": has_captions, "hasHook": has_hook, "hasTexts": has_texts}
