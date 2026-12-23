"""Command line interface: ``python -m clawclip <command>``.

Commands
--------
    transcribe <media> [-o out.json] [--model small] [--language auto] [--device auto]
    clips <project.json> [--count N] [--out clips.json]
    render <video> <project.json> <clipId> <out.mp4> [--encoder auto]
    make <video> --out-dir <dir> [--count N] [--model small] [--preset bold-pop]
         [--aspect 9:16] [--layout fill|blur|fit] [--accent #D6FF3F] [--hook-on]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

from .pipeline import find_clips, make_highlights
from .render import render_clip


def _format_time(seconds: float) -> str:
    seconds = max(0.0, float(seconds or 0))
    hours, rest = divmod(seconds, 3600)
    minutes, secs = divmod(rest, 60)
    if hours >= 1:
        return f"{int(hours)}:{int(minutes):02d}:{int(secs):02d}"
    return f"{int(minutes)}:{int(secs):02d}"


def _load_json(path: str) -> Any:
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def _cmd_transcribe(args: argparse.Namespace) -> int:
    from .transcribe import transcribe_media

    def progress(fraction: float, text: str) -> None:
        sys.stdout.write(f"\r  {int(fraction * 100):3d}%  {text[:70]:<70}")
        sys.stdout.flush()

    transcript = transcribe_media(
        args.media,
        args.out,
        model=args.model,
        language=args.language,
        device=args.device,
        progress=progress,
    )
    print(
        f"\nDone: {len(transcript['words'])} words, {len(transcript['segments'])} segments, "
        f"language={transcript['language']} ({transcript['device']}, {transcript['elapsedSeconds']}s)"
    )
    if args.out:
        print(f"Saved {args.out}")
    else:
        print(transcript["text"][:600])
    return 0


def _cmd_clips(args: argparse.Namespace) -> int:
    data = _load_json(args.project)
    if isinstance(data, dict) and "transcript" in data and "source" in data:
        project = data
    elif args.duration:
        project = {"name": "Video", "source": {"duration": args.duration}, "transcript": data}
    else:
        print("That JSON is a transcript, not a ClawClip project. Pass --duration <seconds>.", file=sys.stderr)
        return 2
    clips = find_clips(
        project["transcript"],
        float(project["source"].get("duration") or 0),
        width=int(project["source"].get("width") or 1920),
        height=int(project["source"].get("height") or 1080),
        count=args.count,
        waveform=project.get("waveform"),
        name=project.get("name") or "Highlight",
    )
    for clip in clips:
        print(f"[{clip['score']:>3}] {_format_time(clip['start'])} – {_format_time(clip['end'])}  {clip['title']}")
        if clip.get("rationale"):
            print(f"      {clip['rationale']}")
    if args.out:
        with open(args.out, "w", encoding="utf-8") as handle:
            json.dump(clips, handle, ensure_ascii=False, indent=2)
        print(f"Saved {len(clips)} clip(s) to {args.out}")
    return 0


def _cmd_render(args: argparse.Namespace) -> int:
    project = _load_json(args.project)
    clip = next((c for c in project.get("clips", []) if c.get("id") == args.clip_id), None)
    if not clip:
        print(f"Clip {args.clip_id} was not found in {args.project}", file=sys.stderr)
        return 2
    words = (project.get("transcript") or {}).get("words") or []
    result = render_clip(args.video, clip, words, args.out, encoder=args.encoder, project=project)
    print(f"Rendered {result['file']} ({result['size'] / 1024 / 1024:.1f} MB, {result['encoder']}, {result['renderMs']} ms)")
    return 0


def _cmd_make(args: argparse.Namespace) -> int:
    result = make_highlights(
        args.video,
        args.out_dir,
        count=args.count,
        model=args.model,
        language=args.language,
        aspect=args.aspect,
        layout=args.layout,
        caption_preset=args.preset,
        accent=args.accent,
        hook_on=args.hook_on,
        encoder=args.encoder,
        log=lambda message: print(message, flush=True) if not message.startswith("  render") else None,
    )
    print(f"\n{len(result['clips'])} clip(s) written to {os.path.abspath(args.out_dir)}:")
    for clip in result["clips"]:
        print(f"  • {clip['title']} -> {clip['export']['file']}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="clawclip", description="ClawClip local video clipping toolkit")
    parser.add_argument("--version", action="version", version="clawclip 1.0.1")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("transcribe", help="transcribe a video/audio file with faster-whisper")
    p.add_argument("media")
    p.add_argument("-o", "--out", help="write transcript JSON here")
    p.add_argument("--model", default="small")
    p.add_argument("--language", default="auto")
    p.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    p.set_defaults(func=_cmd_transcribe)

    p = sub.add_parser("clips", help="pick highlight clips from a ClawClip project JSON")
    p.add_argument("project")
    p.add_argument("--count", type=int, default=None)
    p.add_argument("--duration", type=float, default=None, help="video duration when passing a transcript JSON")
    p.add_argument("--out", help="write the chosen clips as JSON")
    p.set_defaults(func=_cmd_clips)

    p = sub.add_parser("render", help="render one clip from a ClawClip project JSON")
    p.add_argument("video")
    p.add_argument("project")
    p.add_argument("clip_id")
    p.add_argument("out")
    p.add_argument("--encoder", default="auto", choices=["auto", "nvenc", "x264"])
    p.set_defaults(func=_cmd_render)

    p = sub.add_parser("make", help="transcribe a video, pick highlights and render them")
    p.add_argument("video")
    p.add_argument("--out-dir", default="highlights")
    p.add_argument("--count", type=int, default=None)
    p.add_argument("--model", default="small")
    p.add_argument("--language", default="auto")
    p.add_argument("--aspect", default="9:16", choices=["9:16", "1:1", "16:9"])
    p.add_argument("--layout", default=None, choices=["fill", "blur", "fit"])
    p.add_argument("--preset", default="bold-pop")
    p.add_argument("--accent", default="#D6FF3F")
    p.add_argument("--hook-on", action="store_true")
    p.add_argument("--encoder", default="auto", choices=["auto", "nvenc", "x264"])
    p.set_defaults(func=_cmd_make)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args) or 0)


if __name__ == "__main__":
    sys.exit(main())
