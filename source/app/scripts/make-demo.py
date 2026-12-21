#!/usr/bin/env python3
"""
Builds assets/demo/demo.mp4 — a short, colorful, narrated demo used by the
"Try the demo" button. Uses Windows' built-in speech synthesizer + Pillow +
FFmpeg, so it only needs to be run when regenerating the bundled demo asset.

Usage: python scripts/make-demo.py
"""

import math
import os
import shutil
import subprocess
import sys
import tempfile
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "assets", "demo")
OUT_FILE = os.path.join(OUT_DIR, "demo.mp4")
W, H = 1280, 720
FPS = 30
FONT_DIR = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts")

F_BLACK = os.path.join(FONT_DIR, "ariblk.ttf")
F_BOLD = os.path.join(FONT_DIR, "segoeuib.ttf")
F_SEMI = os.path.join(FONT_DIR, "seguisb.ttf")
F_REG = os.path.join(FONT_DIR, "segoeui.ttf")
F_COND = os.path.join(FONT_DIR, "bahnschrift.ttf")

CHAPTERS = [
    {
        "eyebrow": "STEP 01  ·  THE HOOK",
        "heading": [("Hook them in", "light"), ("3 seconds.", "accent")],
        "bullets": ["Ask a bold question", "Make a surprising claim", "Show the result first"],
        "palette": {
            "c1": (18, 9, 52), "c2": (86, 44, 255),
            "blob1": (214, 255, 63), "blob2": (255, 92, 168),
            "accent": (214, 255, 63),
        },
        "lines": [
            "Here is the one mistake almost everyone makes when editing short videos.",
            "You spend hours cutting the perfect clip, but you forget the first three seconds.",
            "The hook is everything.",
            "Ask a bold question, make a surprising claim, or show the result before you explain it.",
            "Do that, and people stop scrolling.",
        ],
    },
    {
        "eyebrow": "STEP 02  ·  THE CAPTIONS",
        "heading": [("Captions people", "light"), ("can actually read.", "accent")],
        "bullets": ["Cut sentences into 3–4 word chunks", "Highlight the word that matters", "Leave time to read it"],
        "palette": {
            "c1": (4, 28, 46), "c2": (12, 118, 148),
            "blob1": (255, 212, 59), "blob2": (69, 230, 223),
            "accent": (255, 212, 59),
        },
        "lines": [
            "Next, look at your captions.",
            "Most creators write full sentences and expect viewers to read them while also watching the video.",
            "Instead, break every caption into three or four punchy words, and highlight the word that matters.",
            "Keep it on screen long enough to read, then move on.",
        ],
    },
    {
        "eyebrow": "STEP 03  ·  THE CALL TO ACTION",
        "heading": [("End with a", "light"), ("clear CTA.", "accent")],
        "bullets": ["Tell them exactly what to do", "“Follow for part two” beats “Thanks”", "End strong, every time"],
        "palette": {
            "c1": (34, 8, 30), "c2": (186, 28, 96),
            "blob1": (69, 230, 223), "blob2": (255, 128, 86),
            "accent": (69, 230, 223),
        },
        "lines": [
            "Finally, end with a clear call to action.",
            "Tell people exactly what to do next.",
            "Not just thanks for watching, but follow for part two.",
            "Do these three things, and your next clip will hit different.",
        ],
    },
]


def font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def hex_to_rgb(c):
    return tuple(int(v) for v in c)


def synthesize_voice(build_dir):
    """Synthesize each chapter with Windows SAPI and return paths to the wav files."""
    ps_lines = [
        "Add-Type -AssemblyName System.Speech",
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
        "try { $s.SelectVoice('Microsoft Zira Desktop') } catch {}",
        "$s.Rate = 1",
    ]
    wavs = []
    for i, ch in enumerate(CHAPTERS):
        out = os.path.join(build_dir, f"voice_{i}.wav")
        text = " ".join(ch["lines"]).replace("’", "'")
        ps_lines.append(f"$s.SetOutputToWaveFile('{out}')")
        ps_lines.append("$s.Speak(@'")
        ps_lines.append(text)
        ps_lines.append("'@)")
        wavs.append(out)
    ps_lines.append("$s.Dispose()")
    ps1 = os.path.join(build_dir, "speak.ps1")
    with open(ps1, "w", encoding="utf-8-sig") as fh:
        fh.write("\n".join(ps_lines))
    subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    return wavs


def build_audio(build_dir, wavs):
    """Concatenate voices with small gaps; return (combined_wav_path, chapter start/end times)."""
    lead, gap, tail = 0.18, 0.28, 0.45
    params = None
    chunks = []
    ranges = []
    cursor = 0.0
    for i, path in enumerate(wavs):
        with wave.open(path, "rb") as wf:
            p = (wf.getnchannels(), wf.getsampwidth(), wf.getframerate())
            if params is None:
                params = p
            frames = wf.readframes(wf.getnframes())
            dur = wf.getnframes() / float(wf.getframerate())
        if p != params:
            raise RuntimeError("Voice wav formats differ between chapters")
        channels, width, rate = params
        silence_unit = b"\x00" * (channels * width)
        if i == 0:
            chunks.append(silence_unit * int(rate * lead))
            cursor += lead
        start = cursor
        chunks.append(frames)
        cursor += dur
        end = cursor
        # Extend the last second? Keep the chapter's end at its voice end.
        ranges.append((start, end))
        chunks.append(silence_unit * int(rate * (gap if i < len(wavs) - 1 else tail)))
        cursor += gap if i < len(wavs) - 1 else tail
    combined = os.path.join(build_dir, "voice_all.wav")
    with wave.open(combined, "wb") as wf:
        wf.setnchannels(params[0])
        wf.setsampwidth(params[1])
        wf.setframerate(params[2])
        wf.writeframes(b"".join(chunks))
    return combined, ranges, cursor


def make_background(palette, t, gw=320, gh=180):
    yy, xx = np.mgrid[0:gh, 0:gw].astype(np.float32)
    nx = xx / (gw - 1)
    ny = yy / (gh - 1)
    p = np.clip(0.68 * nx + 0.32 * ny + 0.06 * np.sin(t * 0.25 + nx * 2.2), 0, 1)[..., None]
    c1 = np.array(palette["c1"], dtype=np.float32)
    c2 = np.array(palette["c2"], dtype=np.float32)
    arr = c1 + (c2 - c1) * p

    blobs = [
        (0.16 + 0.05 * math.sin(t * 0.33), 0.2 + 0.06 * math.cos(t * 0.27), 0.48, palette["blob1"], 0.55),
        (0.86 + 0.05 * math.cos(t * 0.24 + 1), 0.7 + 0.07 * math.sin(t * 0.3 + 2), 0.52, palette["blob2"], 0.42),
        (0.55 + 0.08 * math.sin(t * 0.18 + 3), 0.05 + 0.05 * math.cos(t * 0.22), 0.36, palette["blob1"], 0.16),
    ]
    for cx, cy, rad, color, strength in blobs:
        d2 = (nx - cx) ** 2 + ((ny - cy) * 0.62) ** 2
        g = np.exp(-d2 / (2 * rad * rad)) * strength
        arr = arr + (np.array(color, dtype=np.float32) - arr) * np.clip(g, 0, 0.9)[..., None]

    # Vignette
    v = np.clip(1.0 - 0.36 * (((nx - 0.5) * 2) ** 2 + ((ny - 0.5) * 2) ** 2), 0.55, 1.0)
    arr *= v[..., None]
    arr = np.clip(arr, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB").resize((W, H), Image.BICUBIC)


def ease_out(x):
    x = max(0.0, min(1.0, x))
    return 1 - (1 - x) ** 3


def draw_frame(ch_idx, ch, t_local, t_chapter_dur, bg):
    W_, H_ = W, H
    accent = ch["palette"]["accent"]
    overlay = Image.new("RGBA", (W_, H_), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # subtle dark scrim on the left so text always has contrast
    for x in range(0, 760, 4):
        a = int(110 * (1 - x / 760.0) ** 1.4)
        d.rectangle([x, 0, x + 4, H_], fill=(5, 5, 12, a))

    # decorative grid dots
    for gx in range(40, W_, 56):
        for gy in range(40, H_, 56):
            d.ellipse([gx, gy, gx + 2, gy + 2], fill=(255, 255, 255, 16))

    # giant chapter number (right side, behind everything)
    num_font = font(F_BLACK, 420)
    num_text = f"0{ch_idx + 1}"
    bbox = d.textbbox((0, 0), num_text, font=num_font)
    nw = bbox[2] - bbox[0]
    d.text((W_ - nw - 22 + 14 * math.sin(t_local * 0.35), 110 + 10 * math.cos(t_local * 0.3)), num_text, font=num_font, fill=(255, 255, 255, 26))

    # top-left brand pill
    pill_font = font(F_COND, 22)
    pill_label = "CLAWCLIP DEMO"
    pb = d.textbbox((0, 0), pill_label, font=pill_font)
    pw = pb[2] - pb[0] + 52
    d.rounded_rectangle([72, 46, 72 + pw, 88], radius=21, fill=(*accent, 255))
    d.ellipse([88, 60, 102, 74], fill=(10, 10, 15, 255))
    d.text((112, 55), pill_label, font=pill_font, fill=(10, 10, 15, 255))

    # top-right chapter counter
    tag_font = font(F_COND, 22)
    d.text((W_ - 72, 54), f"CHAPTER 0{ch_idx + 1} / 03", font=tag_font, fill=(255, 255, 255, 190), anchor="ra")

    # Chapter 1 opens crisp and fully formed (frame 0 is the video's very first
    # frame, so a fade-in here would leave the opening preview looking black).
    # Chapters 2 & 3 still ease in softly.
    intro = 1.0 if ch_idx == 0 else ease_out(t_local / 0.55)

    # eyebrow
    eb_font = font(F_BOLD, 22)
    eb_y = 158 + int(10 * (1 - intro))
    d.text((80, eb_y), ch["eyebrow"], font=eb_font, fill=(*accent, int(255 * intro)))

    # heading (two lines, supports accent colour on a line)
    h_font = font(F_BLACK, 76)
    y = 200 + int(18 * (1 - intro))
    for text, role in ch["heading"]:
        col = accent if role == "accent" else (248, 246, 240)
        alpha = int(255 * intro)
        d.text((74, y + 5), text, font=h_font, fill=(0, 0, 0, int(110 * intro)))
        d.text((72, y), text, font=h_font, fill=(*col, alpha))
        y += 92
    y += 16

    # bullets appear sequentially
    appear_fracs = [0.14, 0.34, 0.55]
    b_font = font(F_SEMI, 30)
    for i, bullet in enumerate(ch["bullets"]):
        appear_at = t_chapter_dur * appear_fracs[i]
        p = ease_out((t_local - appear_at) / 0.5)
        if p <= 0:
            continue
        alpha = int(255 * p)
        slide = int(34 * (1 - p))
        x0 = 72 + slide
        y0 = y + i * 74
        # measure and draw card
        tb = d.textbbox((0, 0), bullet, font=b_font)
        tw = tb[2] - tb[0]
        d.rounded_rectangle([x0, y0, x0 + tw + 92, y0 + 60], radius=18, fill=(8, 8, 16, int(168 * p)), outline=(255, 255, 255, int(42 * p)), width=2)
        d.rounded_rectangle([x0 + 12, y0 + 12, x0 + 48, y0 + 48], radius=12, fill=(*accent, alpha))
        d.text((x0 + 30, y0 + 28), str(i + 1), font=font(F_BOLD, 22), fill=(10, 10, 15, alpha), anchor="mm")
        d.text((x0 + 66, y0 + 12), bullet, font=b_font, fill=(248, 246, 240, alpha))

    # bottom bar
    d.line([(72, H_ - 78), (W_ - 72, H_ - 78)], fill=(255, 255, 255, 46), width=2)
    foot_font = font(F_REG, 21)
    d.text((72, H_ - 58), "Turn long videos into short, captioned clips — right on your PC.", font=foot_font, fill=(255, 255, 255, 190))

    # animated equalizer bars bottom-right
    bars = 18
    bx = W_ - 74 - bars * 16
    for i in range(bars):
        hgt = 10 + 26 * abs(math.sin(t_local * 2.3 + i * 0.72)) * (0.65 + 0.35 * math.sin(t_local * 0.7 + i))
        hgt = max(6, int(hgt))
        d.rounded_rectangle([bx + i * 16, H_ - 36 - hgt, bx + i * 16 + 8, H_ - 36], radius=4, fill=(*accent, 220))

    # chapter progress pips top-centre-ish
    for i in range(3):
        cx = W_ / 2 - 28 + i * 28
        active = i == ch_idx
        col = (*accent, 255) if active else ((255, 255, 255, 150) if i < ch_idx else (255, 255, 255, 60))
        w = 34 if active else 14
        d.rounded_rectangle([cx - w / 2, 54, cx + w / 2, 62], radius=4, fill=col)

    out = Image.alpha_composite(bg.convert("RGBA"), overlay).convert("RGB")
    # short fade-in from black at the start of chapters 2 & 3 only
    if ch_idx > 0:
        fade = min(1.0, t_local / 0.28)
        if fade < 1:
            out = Image.blend(Image.new("RGB", (W_, H_), (6, 6, 10)), out, fade)
    return out


def render(build_dir, audio_file, ranges, total_duration):
    os.makedirs(OUT_DIR, exist_ok=True)
    tmp_out = os.path.join(build_dir, "demo.mp4")
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", audio_file,
        "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2",
        "-shortest", "-movflags", "+faststart", tmp_out,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    total_frames = int(round(total_duration * FPS))
    for f in range(total_frames):
        t = f / FPS
        # Before the narration starts (lead-in silence) show chapter 1, never a
        # blank frame; later gaps stay on the chapter that just played.
        ch_idx = 0
        for i, (s, e) in enumerate(ranges):
            if s <= t < (ranges[i + 1][0] if i + 1 < len(ranges) else total_duration):
                ch_idx = i
                break
        s, e = ranges[ch_idx]
        ch = CHAPTERS[ch_idx]
        t_local = t - s
        t_chapter = max(0.5, e - s)
        bg = make_background(ch["palette"], t)
        frame = draw_frame(ch_idx, ch, t_local, t_chapter, bg)
        proc.stdin.write(frame.tobytes())
        if f % 150 == 0:
            print(f"  frame {f}/{total_frames}", flush=True)
    proc.stdin.close()
    err = proc.stderr.read().decode("utf-8", "replace")
    code = proc.wait()
    if code != 0:
        raise RuntimeError(f"ffmpeg failed: {err}")
    shutil.copyfile(tmp_out, OUT_FILE)
    print(f"Wrote {OUT_FILE} ({os.path.getsize(OUT_FILE) / 1024 / 1024:.2f} MB)")


def main():
    build_dir = os.path.join(tempfile.gettempdir(), "clawclip-demo-build")
    os.makedirs(build_dir, exist_ok=True)
    print("Synthesizing narration with Windows SAPI…")
    wavs = synthesize_voice(build_dir)
    audio_file, ranges, total = build_audio(build_dir, wavs)
    print(f"Total duration: {total:.2f}s; chapters: " + ", ".join(f"{s:.1f}-{e:.1f}" for s, e in ranges))
    render(build_dir, audio_file, ranges, total)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Demo generation failed: {exc}", file=sys.stderr)
        sys.exit(1)
