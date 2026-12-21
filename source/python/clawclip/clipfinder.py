"""Find the most promising short-form moments in a transcript.

A pure-Python port of ``server/clipfinder.js`` from the ClawClip app: a local,
deterministic heuristic that scores windows of sentences on hook strength, value,
pacing, completeness, length, audio energy and ending punch. No network, no
model — just the transcript (and optionally a waveform) you already have.

    from clawclip import find_clips

    clips = find_clips(transcript, duration=600.0, width=1920, height=1080)
    for clip in clips:
        print(clip["start"], clip["end"], clip["score"], clip["title"])
"""

from __future__ import annotations

import math
import re
from typing import Any, Mapping, Sequence

from .captions import _to_number as to_number
from .captions import clamp, js_round, round_to
from .constants import ASPECTS, CAPTION_PRESETS, DEFAULT_ACCENT
from .util import new_id, now_iso

SENTENCE_END = re.compile(r'[.!?…]["\'”’)\]]*$')
CLOSING_ONLY = re.compile(r'^["\'”’)\]]+[,.;:!?…]*$')
FILLER_START = re.compile(
    r"^(and|so|but|or|because|which|that|then|also|plus|okay|ok|well|yeah|right|um+|uh+|you know)[,:\s]", re.I
)
FILLER_END = re.compile(
    r"\b(and|but|or|so|because|the|a|an|of|to|in|on|with|for|is|are|was|were|that|which|if|when|my|your|our|their|"
    r"his|her|its|this|these|those)$",
    re.I,
)

POWER_WORDS = [
    "secret", "mistake", "mistakes", "truth", "hack", "hacks", "trick", "tricks", "rule", "rules",
    "lesson", "lessons", "reason", "reasons", "never", "always", "actually", "wrong", "stop", "warning",
    "myth", "lie", "nobody", "everyone", "everybody", "viral", "money", "free", "proof", "best", "worst",
    "biggest", "fastest", "easiest", "hidden", "forgot", "forget", "hook", "hooks", "scroll", "scrolling",
    "attention", "change", "changed", "changes", "simple", "easy", "framework", "steps", "results", "result",
    "because", "problem", "solution", "fix", "improve", "better", "growth", "audience", "viewers", "engage",
    "first", "three", "five", "ten", "hundred", "thousand", "million", "percent", "guarantee", "promise",
    "caption", "captions", "subtitle", "subtitles", "viewer", "watch", "watching", "read", "reading",
    "clip", "clips", "video", "videos", "edit", "editing", "highlight", "value", "tip", "tips", "step",
    "focus", "story", "clear", "mistake", "seconds",
]

HOOK_WORDS = [
    "mistake", "mistakes", "secret", "truth", "hack", "trick", "rule", "never", "always", "actually",
    "wrong", "stop", "warning", "myth", "nobody", "everyone", "everybody", "viral", "money", "free",
    "proof", "best", "worst", "biggest", "fastest", "easiest", "forget", "forgot", "hidden", "scroll",
    "attention", "everything", "nothing", "hook", "captions", "viewers", "watch", "read", "first", "seconds",
]

HOOK_QUESTION = re.compile(
    r"^(why|how|what|when|where|who|which|did you|do you|have you|are you|is it|can you|would you|could you|should you)\b",
    re.I,
)
HOOK_POINTER = re.compile(
    r"^(here'?s|here is|this is|listen|stop|imagine|picture this|nobody|everyone|most people|most creators|"
    r"the (biggest|best|worst|one|secret|truth|real|simple|first|last))\b",
    re.I,
)
HOOK_CONDITION = re.compile(r"^(if you|you(?:'re| are)|when you|every time|nobody tells you|most people)\b", re.I)
HOOK_IMPERATIVE = re.compile(
    r"^(ask|make|show|tell|keep|break|use|start|try|look|imagine|picture|take|give|focus|cut|turn|put|add|write|say|"
    r"pick|choose|avoid|don't|do)\b",
    re.I,
)
TOPIC_SHIFT = re.compile(
    r"^(next|finally|instead|second|third|first|another|now|then|lastly|but here'?s|so here'?s|"
    r"the (first|second|third|next|last|final)|number (one|two|three)|on top of that|also|and finally)\b",
    re.I,
)

_RX_WHITESPACE = re.compile(r"\s+")
_RX_SPACE_BEFORE_PUNCT = re.compile(r"\s+([,.;:!?%])")
_RX_SPACE_AFTER_OPEN = re.compile(r"([(\[])\s+")
_RX_TRAILING_JUNK = re.compile(r"[\s,;:.\-–—]+$")


def _idle_export() -> dict[str, Any]:
    return {
        "status": "idle",
        "progress": 0,
        "file": None,
        "error": None,
        "renderedAt": None,
        "renderMs": None,
        "size": None,
        "stale": False,
    }


def collapse(text: Any) -> str:
    return _RX_WHITESPACE.sub(" ", str(text or "")).strip()


def join_words(words: Sequence[Mapping[str, Any]]) -> str:
    joined = " ".join(str(w.get("word") or w.get("text") or "").strip() for w in words)
    text = collapse(" ".join(part for part in joined.split(" ") if part))
    text = _RX_SPACE_BEFORE_PUNCT.sub(r"\1", text)
    return _RX_SPACE_AFTER_OPEN.sub(r"\1", text)


def unique_matches(text: str, word_list: Sequence[str]) -> set[str]:
    lower = text.lower()
    found: set[str] = set()
    for word in word_list:
        if re.search(r"\b" + re.escape(word) + r"\b", lower, re.I):
            found.add(word)
    return found


def cut_at_word(text: str, max_chars: int) -> str:
    clean = collapse(text)
    if len(clean) <= max_chars:
        return clean
    cut = clean[:max_chars]
    last_space = cut.rfind(" ")
    if last_space > max_chars * 0.55:
        cut = cut[:last_space]
    return _RX_TRAILING_JUNK.sub("", cut)


def sentence_word_count(sentence: Mapping[str, Any]) -> int:
    words = sentence.get("words")
    if words:
        return len(words)
    return len([part for part in collapse(sentence.get("text", "")).split(" ") if part])


# --------------------------------------------------------------------------- #
# Sentences from word timestamps                                              #
# --------------------------------------------------------------------------- #


def build_sentences(transcript: Mapping[str, Any] | None) -> list[dict[str, Any]]:
    """Build sentence-like units from word timestamps (falling back to segments)."""
    if not transcript:
        return []
    words = transcript.get("words") or []
    sentences: list[dict[str, Any]] = []

    if words:
        current: list[dict[str, Any]] = []

        def flush() -> None:
            nonlocal current
            if not current:
                return
            text = join_words(current)
            if text:
                first_start = to_number(current[0].get("start")) or 0.0
                last_end = to_number(current[-1].get("end")) or 0.0
                sentences.append(
                    {
                        "start": first_start,
                        "end": max(last_end, first_start + 0.1),
                        "text": text,
                        "words": [
                            {"word": item["word"], "start": item["start"], "end": item["end"]} for item in current
                        ],
                    }
                )
            current = []

        for index, raw in enumerate(words):
            token = str(raw.get("word") or "").strip()
            if not token:
                continue
            item = {
                "word": token,
                "start": to_number(raw.get("start")) or 0.0,
                "end": to_number(raw.get("end")) or 0.0,
            }
            prev = current[-1] if current else None
            if prev is not None and item["start"] - prev["end"] > 0.95:
                flush()
            current.append(item)
            nxt = words[index + 1] if index + 1 < len(words) else None
            next_closes = bool(
                nxt
                and CLOSING_ONLY.match(str(nxt.get("word") or "").strip())
                and ((to_number(nxt.get("start")) or 0.0) - item["end"]) < 0.3
            )
            ends_sentence = bool(SENTENCE_END.search(item["word"])) and not next_closes
            chars = sum(len(entry["word"]) for entry in current)
            if ends_sentence or len(current) >= 44 or chars >= 240:
                flush()
        flush()

    if not sentences and transcript.get("segments"):
        for segment in transcript["segments"]:
            text = collapse(segment.get("text"))
            if not text:
                continue
            seg_start = to_number(segment.get("start")) or 0.0
            seg_end = to_number(segment.get("end")) or 0.0
            sentences.append(
                {
                    "start": seg_start,
                    "end": max(seg_end, seg_start + 0.2),
                    "text": text,
                    "words": [{"word": word, "start": seg_start, "end": seg_end} for word in text.split()],
                }
            )

    return [s for s in sentences if s["end"] > s["start"] and s["text"]]


# --------------------------------------------------------------------------- #
# Scoring                                                                     #
# --------------------------------------------------------------------------- #


def hook_score(first_sentence: Mapping[str, Any]) -> int:
    text = first_sentence.get("text") or ""
    lower = text.lower()
    score = 0
    if HOOK_QUESTION.search(lower):
        score += 9
    if HOOK_POINTER.search(lower):
        score += 7
    if HOOK_CONDITION.search(lower):
        score += 5
    if HOOK_IMPERATIVE.search(lower):
        score += 5
    if (
        TOPIC_SHIFT.search(lower)
        and not HOOK_QUESTION.search(lower)
        and not HOOK_POINTER.search(lower)
        and not HOOK_IMPERATIVE.search(lower)
    ):
        score += 3
    hits = unique_matches(lower, HOOK_WORDS)
    score += min(9, len(hits) * 3)
    if re.search(r"\d", lower):
        score += 4
    if re.search(r"[!?]", text):
        score += 3
    length = len(text)
    if 26 <= length <= 115:
        score += 3
    elif length < 16:
        score -= 3
    return int(clamp(score, 0, 26))


def wave_average(waveform: Sequence[float] | None, start: float, end: float, total_duration: float) -> float:
    if not waveform or not total_duration:
        return 0.0
    n = len(waveform)
    a = int(clamp(math.floor((start / total_duration) * n), 0, n - 1))
    b = int(clamp(math.ceil((end / total_duration) * n), a + 1, n))
    total = 0.0
    count = 0
    for index in range(a, b):
        total += to_number(waveform[index]) or 0.0
        count += 1
    return total / count if count else 0.0


def score_window(
    sentences: Sequence[Mapping[str, Any]],
    i: int,
    j: int,
    total_duration: float,
    waveform: Sequence[float] | None,
    bounds: Mapping[str, float],
) -> dict[str, Any]:
    first = sentences[i]
    last = sentences[j]
    start = first["start"]
    end = last["end"]
    duration = max(0.1, end - start)
    text = " ".join(s["text"] for s in sentences[i : j + 1])
    lower = text.lower()
    word_count = sum(sentence_word_count(s) for s in sentences[i : j + 1])
    tags: list[str] = []

    # 1. Hook (0-26)
    hook = hook_score(first)
    if hook >= 15:
        tags.append("Strong hook")
    elif hook >= 9:
        tags.append("Curious opener")

    # 2. Value / topic signals (0-20)
    power_hits = unique_matches(lower, POWER_WORDS)
    number_hits = len(re.findall(r"\b\d+(?:[.,]\d+)?\b", lower))
    value = int(clamp(len(power_hits) * 3 + min(6, number_hits * 2), 0, 20))
    if len(power_hits) >= 4:
        tags.append("High-value topic")

    # 3. Pacing (0-15)
    density = word_count / duration
    if 2.0 <= density <= 3.8:
        density_score = 15
        tags.append("Tight pacing")
    elif (1.6 <= density < 2.0) or (3.8 < density <= 4.3):
        density_score = 11
    elif (1.1 <= density < 1.6) or (4.3 < density <= 4.8):
        density_score = 6
    else:
        density_score = 2

    # 4. Completeness (0-15)
    last_clean = re.sub(r"[.!?…]+$", "", last["text"]).strip()
    completeness = 4
    if SENTENCE_END.search(last["text"]):
        completeness += 5
    elif re.search(r"[,;:]$", last["text"]):
        completeness += 1
    if last_clean and not FILLER_END.search(last_clean):
        completeness += 4
    if not FILLER_START.match(first["text"]):
        completeness += 2
    else:
        completeness -= 2
    completeness = int(clamp(completeness, 0, 15))

    # 5. Length fit (0-12)
    total = total_duration or 0
    if total > 0 and total <= 22 and duration >= total * 0.62:
        length_score = 12
    elif 22 <= duration <= 38:
        length_score = 12
        tags.append("Sweet-spot length")
    elif 18 <= duration <= 44:
        length_score = 9
    elif bounds["minDur"] <= duration <= bounds["maxDur"]:
        length_score = 5
    else:
        length_score = 3

    # 6. Audio energy (0-10)
    avg_wave = wave_average(waveform, start, end, total)
    energy = js_round(clamp(avg_wave * 15, 0, 10))

    # 7. A short, punchy closing line makes a clip feel complete.
    last_word_count = len([w for w in re.split(r"\s+", last["text"]) if w])
    ending_hits = unique_matches(last["text"], list(dict.fromkeys(HOOK_WORDS + POWER_WORDS)))
    ending_bonus = 3 if last_word_count <= 9 and ending_hits else 0
    if ending_bonus:
        tags.append("Punchy ending")

    # 8. Penalise windows that straddle a clear topic transition ("Next…", "Finally…").
    topic_shifts = 0
    for k in range(i + 1, j + 1):
        if TOPIC_SHIFT.search(sentences[k]["text"]):
            topic_shifts += 1
    shift_penalty = topic_shifts * 8

    raw = hook + value + density_score + completeness + length_score + energy + ending_bonus - shift_penalty
    score = js_round(clamp(raw, 35, 97))
    return {
        "i": i,
        "j": j,
        "start": start,
        "end": end,
        "duration": duration,
        "score": score,
        "raw": raw,
        "tags": tags,
        "avgWave": avg_wave,
        "breakdown": {
            "hook": hook,
            "value": value,
            "pacing": density_score,
            "completeness": completeness,
            "length": length_score,
            "energy": energy,
            "topicShifts": topic_shifts,
        },
    }


def rank_candidates(project: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Development helper: every scored window, best first, with its text."""
    total = to_number((project.get("source") or {}).get("duration")) or 0.0
    sentences = build_sentences(project.get("transcript"))
    bounds = {"minDur": min(13.5, total * 0.74), "maxDur": min(50.0, total * 0.98)}
    out: list[dict[str, Any]] = []
    for i in range(len(sentences)):
        for j in range(i, len(sentences)):
            duration = sentences[j]["end"] - sentences[i]["start"]
            if duration > bounds["maxDur"] + 0.4 and j > i:
                break
            if duration >= bounds["minDur"]:
                candidate = score_window(sentences, i, j, total, project.get("waveform"), bounds)
                candidate["text"] = " ".join(s["text"] for s in sentences[i : j + 1])
                out.append(candidate)
            if duration > bounds["maxDur"]:
                break
    out.sort(key=lambda c: -c["score"])
    return out


# --------------------------------------------------------------------------- #
# Clip creation                                                               #
# --------------------------------------------------------------------------- #


def target_clip_count(duration: float, requested: Any = None) -> int:
    numeric = to_number(requested)
    if numeric is not None and numeric > 0:
        return int(clamp(js_round(numeric), 1, 8))
    total = to_number(duration) or 0.0
    if total < 30:
        return 1
    return int(clamp(max(2, js_round(total / 62)), 2, 6))


def default_layout_for(aspect: str, source: Mapping[str, Any] | None) -> str:
    spec = ASPECTS.get(aspect) or ASPECTS["9:16"]
    target = spec["width"] / spec["height"]
    source = source or {}
    sw = to_number(source.get("width")) or 16
    sh = to_number(source.get("height")) or 9
    src_ratio = sw / sh
    return "fill" if abs(src_ratio - target) / target < 0.08 else "blur"


def create_default_clip(project: Mapping[str, Any] | None, overrides: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """A new clip dict with the app's default look (9:16, Bold Pop, Volt accent)."""
    overrides = dict(overrides or {})
    source = (project or {}).get("source") or {}
    aspect = overrides.get("aspect") or "9:16"
    preset = overrides.get("captionPreset")
    if preset not in CAPTION_PRESETS:
        preset = "bold-pop"
    duration = to_number(source.get("duration")) or 20
    clip = {
        "id": new_id(8),
        "title": "Untitled clip",
        "hook": "",
        "start": 0,
        "end": min(20, duration),
        "score": None,
        "tags": [],
        "aspect": aspect,
        "layout": default_layout_for(aspect, source),
        "focusX": 0.5,
        "focusY": 0.45,
        "zoom": 1,
        "captionsOn": True,
        "captionPreset": preset,
        "wordsPerCaption": CAPTION_PRESETS[preset]["default_words"],
        "accent": DEFAULT_ACCENT,
        "hookOn": False,
        "effect": "none",
        "texts": [],
        "broll": [],
        "source": "manual",
        "export": _idle_export(),
        "createdAt": now_iso(),
    }
    clip.update(overrides)
    return clip


def _make_title(sentences: Sequence[Mapping[str, Any]], i: int, j: int) -> str:
    text = sentences[i]["text"]
    if len(text) < 20 and i + 1 <= j:
        text = f"{text} {sentences[i + 1]['text']}"
    text = collapse(text)
    text = re.sub(r"^(?:and|so|but|now|okay|ok|well|you know|look|listen)[,:]?\s+", "", text, flags=re.I)
    text = re.sub(r"^(?:here'?s|here is|this is)\s+", "", text, flags=re.I).strip()
    text = re.sub(r"[.]+$", "", text)
    text = re.sub(r"[!?]+$", "", text)
    if len(text) > 58:
        text = cut_at_word(text, 56) + "…"
    if not text:
        text = f"Highlight {i + 1}"
    return text[0].upper() + text[1:]


def _make_hook(sentences: Sequence[Mapping[str, Any]], i: int, j: int) -> str:
    hook = sentences[i]["text"]
    if len(hook) < 30 and i + 1 <= j:
        hook = f"{hook} {sentences[i + 1]['text']}"
    if len(hook) > 52:
        hook = re.sub(r"[,;:\-–—]+$", "", cut_at_word(hook, 50)) + "…"
    return hook


def _tags_to_rationale(tags: Sequence[str], score: int) -> str:
    unique: list[str] = []
    for tag in tags:
        if tag not in unique:
            unique.append(tag)
    if not unique:
        unique.append("Well-rounded moment" if score >= 75 else "Complete thought")
    return " · ".join(unique[:3])


def _fallback_clips(project: Mapping[str, Any], count: int) -> list[dict[str, Any]]:
    total = max(0.5, to_number((project.get("source") or {}).get("duration")) or 20)
    n = int(clamp(count or 1, 1, 5))
    slice_len = total / n
    clips: list[dict[str, Any]] = []
    for k in range(n):
        start = round_to(k * slice_len, 2)
        end = round_to(min(total, (k + 1) * slice_len), 2)
        if end - start < 0.4:
            continue
        base = create_default_clip(
            project,
            {
                "title": (project.get("name") or "Highlight") if n == 1 else f"Highlight {k + 1}",
                "hook": "",
                "hookOn": False,
                "start": start,
                "end": end,
                "score": 70,
                "tags": ["No speech detected"],
                "source": "auto",
            },
        )
        base["rationale"] = "No speech detected · evenly split from your video"
        clips.append(base)
    return clips


def generate_clips(project: Mapping[str, Any], count: Any = None) -> list[dict[str, Any]]:
    """Pick the most promising short-form moments from a project's transcript.

    ``project`` needs ``source.duration`` (and ``source.width`` / ``source.height``
    for layout defaults) plus ``transcript`` (words or segments). ``waveform`` is
    optional: a list of 0..1 values; without it the audio-energy term is zero.
    ``count`` overrides the automatic number of clips (1-8).
    """
    total = to_number((project.get("source") or {}).get("duration")) or 0.0
    clip_count = target_clip_count(total, count)
    sentences = build_sentences(project.get("transcript"))
    if total < 0.5:
        return []
    if not sentences:
        return _fallback_clips(project, clip_count)

    bounds = {"minDur": min(13.5, total * 0.74), "maxDur": min(50.0, total * 0.98)}
    if total <= 13:
        bounds["minDur"] = max(
            0.5, min(total * 0.8, sentences[-1]["end"] - sentences[0]["start"] + 0.5)
        )
        bounds["maxDur"] = total

    candidates: list[dict[str, Any]] = []
    for i in range(len(sentences)):
        for j in range(i, len(sentences)):
            duration = sentences[j]["end"] - sentences[i]["start"]
            if duration > bounds["maxDur"] + 0.4 and j > i:
                break
            if duration >= bounds["minDur"] or (j == i and len(sentences) == 1):
                scored = score_window(sentences, i, j, total, project.get("waveform"), bounds)
                if duration <= bounds["maxDur"] + 1.5:
                    candidates.append(scored)
            if duration > bounds["maxDur"]:
                break

    if not candidates:
        return _fallback_clips(project, clip_count)

    ranked = sorted(candidates, key=lambda c: (-c["score"], c["start"]))
    chosen: list[dict[str, Any]] = []
    for candidate in ranked:
        if len(chosen) >= clip_count:
            break
        too_close = False
        for picked in chosen:
            overlap = max(0, min(candidate["end"], picked["end"]) - max(candidate["start"], picked["start"]))
            if overlap > 0.12 * min(candidate["duration"], picked["duration"]):
                too_close = True
                break
        if not too_close:
            chosen.append(candidate)

    if not chosen:
        return _fallback_clips(project, clip_count)
    chosen.sort(key=lambda c: c["start"])

    clips: list[dict[str, Any]] = []
    for index, candidate in enumerate(chosen):
        nxt = chosen[index + 1] if index + 1 < len(chosen) else None
        prev = chosen[index - 1] if index > 0 else None
        start = max(0.0, sentences[candidate["i"]]["start"] - 0.12)
        raw_end = sentences[candidate["j"]]["end"]
        end = min(total, raw_end + 0.32)
        if nxt is not None:
            end = max(raw_end, min(end, nxt["start"] - 0.02))
        if prev is not None:
            start = min(start, sentences[candidate["i"]]["start"])
        if end - start < 0.5:
            end = min(total, start + 0.6)
        start = round_to(start, 2)
        end = round_to(end, 2)
        clips.append(
            create_default_clip(
                project,
                {
                    "title": _make_title(sentences, candidate["i"], candidate["j"]),
                    "hook": _make_hook(sentences, candidate["i"], candidate["j"]),
                    "start": start,
                    "end": end,
                    "score": candidate["score"],
                    "tags": candidate["tags"],
                    "rationale": _tags_to_rationale(candidate["tags"], candidate["score"]),
                    "source": "auto",
                },
            )
        )
    return clips
