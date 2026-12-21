"""Parity tests: the Python package must agree with the JavaScript app.

Usage:
    python tests/test_parity.py <fixture.json> <js_reference.json>

``js_reference.json`` is produced by ``node tests/js_reference.mjs fixture.json``
which calls the real ``source/app`` modules. Any difference in clip picks,
scores, titles or the generated ASS subtitle bytes is reported as a failure.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from clawclip import build_ass_for_clip, default_layout_for, generate_clips, rank_candidates  # noqa: E402
from clawclip.clipfinder import build_sentences  # noqa: E402

failures: list[str] = []


def check(label: str, actual, expected) -> None:
    if actual != expected:
        failures.append(f"{label}\n  js:     {expected!r}\n  python: {actual!r}")


def compare_ass(key: str, actual: dict, expected: dict) -> None:
    if actual["content"] != expected["content"]:
        a_lines = actual["content"].splitlines()
        e_lines = expected["content"].splitlines()
        detail = []
        for line_no in range(max(len(a_lines), len(e_lines))):
            a = a_lines[line_no] if line_no < len(a_lines) else "<missing>"
            e = e_lines[line_no] if line_no < len(e_lines) else "<missing>"
            if a != e:
                detail.append(f"    line {line_no + 1}:\n      js:     {e}\n      python: {a}")
                if len(detail) >= 4:
                    break
        failures.append(f"ass[{key}] differs:\n" + "\n".join(detail))
    check(f"ass[{key}].hasCaptions", actual["hasCaptions"], expected["hasCaptions"])
    check(f"ass[{key}].hasHook", actual["hasHook"], expected["hasHook"])
    check(f"ass[{key}].hasTexts", actual.get("hasTexts", False), expected.get("hasTexts", False))


def strip_clip(clip: dict) -> dict:
    out = {}
    for key, value in clip.items():
        if key in ("id", "createdAt", "export"):
            continue
        out[key] = value
    return out


def main() -> int:
    fixture = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    reference = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    project = fixture.get("project", fixture)

    clips = generate_clips(project)
    check("clip count", len(clips), reference["clipCount"])
    for index, expected in enumerate(reference["clips"]):
        actual = strip_clip(clips[index]) if index < len(clips) else None
        if actual is None:
            failures.append(f"clip {index}: missing in Python output")
            continue
        for key, value in expected.items():
            if key == "idLength":
                continue
            check(f"clip[{index}].{key}", actual.get(key), value)
        check(f"clip[{index}] extra keys", sorted(actual.keys()), sorted(k for k in expected if k != "idLength"))

    clips3 = generate_clips(project, count=3)
    check("clip count (count=3)", len(clips3), len(reference["clips3"]))
    for index, expected in enumerate(reference["clips3"]):
        actual = strip_clip(clips3[index]) if index < len(clips3) else None
        if actual is None:
            failures.append(f"clips3 {index}: missing in Python output")
            continue
        for key, value in expected.items():
            if key == "idLength":
                continue
            check(f"clips3[{index}].{key}", actual.get(key), value)

    ranked = rank_candidates(project)
    check("ranked >= top list", len(ranked) >= len(reference["ranked"]), True)
    for index, expected in enumerate(reference["ranked"]):
        actual = ranked[index] if index < len(ranked) else None
        if actual is None:
            failures.append(f"ranked {index}: missing in Python output")
            continue
        for key, value in expected.items():
            got = actual.get(key)
            if isinstance(value, float) or isinstance(got, float):
                if value is None or got is None or abs(float(got) - float(value)) > 1e-9:
                    failures.append(f"ranked[{index}].{key}: js={value!r} python={got!r}")
            else:
                check(f"ranked[{index}].{key}", got, value)

    sentences = build_sentences(project["transcript"])
    check("sentence count", len(sentences), len(reference["sentences"]))
    for index, expected in enumerate(reference["sentences"]):
        actual = sentences[index] if index < len(sentences) else None
        if actual is None:
            failures.append(f"sentence {index}: missing")
            continue
        check(f"sentence[{index}].text", actual["text"], expected["text"])
        check(f"sentence[{index}].start", actual["start"], expected["start"])
        check(f"sentence[{index}].end", actual["end"], expected["end"])
        check(f"sentence[{index}].words", actual["words"], expected["words"])

    # ASS output must be byte-identical for every clip (generated + edge cases).
    words = project["transcript"]["words"]
    expected_ass = reference["ass"]
    for index, clip in enumerate(clips):
        actual = build_ass_for_clip(clip, words)
        expected = expected_ass[f"generated-{index}"]
        compare_ass(f"generated-{index}", actual, expected)
    for clip in reference["handMade"]:
        key = clip["id"]
        actual = build_ass_for_clip(clip, words)
        expected = expected_ass[key]
        compare_ass(key, actual, expected)

    for key, expected in reference["layouts"].items():
        aspect, dims = key.split("-")
        w, h = (int(x) for x in dims.split("x"))
        check(f"layout[{key}]", default_layout_for(aspect, {"width": w, "height": h}), expected)

    if failures:
        print(f"FAILED: {len(failures)} mismatch(es) for {sys.argv[1]}")
        for failure in failures[:12]:
            print(" - " + failure)
        return 1
    print(
        f"OK: {len(clips)} clips, {len(ranked)} ranked candidates, {len(sentences)} sentences, "
        f"{len(expected_ass)} ASS files identical for {sys.argv[1]}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
