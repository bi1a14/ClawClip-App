# ClawClip for Python

A reusable, **pure-Python** port of the ClawClip engine. Everything the desktop
app does to a video can be done from Python, without Node.js or Electron:

| Step | Module | What it does |
| --- | --- | --- |
| Transcribe | `clawclip.transcribe` | Extracts the audio and runs `faster-whisper` (CUDA preferred, CPU fallback) to get word-level timestamps. |
| Find clips | `clawclip.clipfinder` | Builds sentences, scores every candidate window (hooks, numbers, questions, payoff, pacing, loudness), picks the best non-overlapping clips and generates titles/tags/rationale. |
| Captions | `clawclip.captions` | Groups words into captions, lays out the animated ASS subtitle file (active-word pop, accent styling, the hook banner) and free-positioned text overlays (subtitle / big title / kicker, inside or outside a box). |
| Render | `clawclip.render` | Builds the FFmpeg filter graph (9:16 / 1:1 / 16:9, `fill` / `blur` / `fit`, look effects, B-roll cutaways, corner logo watermark, loudness-normalized audio) and renders the MP4 (NVENC with x264 fallback, fast-start). |
| Pipeline | `clawclip.pipeline` | `transcribe_video` → `find_clips` → `render_clip`, or all three in one call with `make_highlights`. |

The algorithms and constants mirror `source/app/server/*.js` and
`source/app/shared/captions.js`. Clip dictionaries use the same camelCase
fields as the app's project JSON, so you can load a ClawClip project file and
re-render its clips in Python, or feed Python-picked clips back into the app.

## Install

```powershell
py -3.12 -m pip install -r source\python\requirements.txt
py -3.12 -m pip install -e source\python
```

This installs the `clawclip` package and a `clawclip` console command and
pulls in `faster-whisper` and `numpy`. Python 3.10+ is required.

External tools:

- **FFmpeg + FFprobe** – required for probing, audio extraction, thumbnails and
  rendering. Put them on `PATH`, or point at them with the environment
  variables below. The ClawClip installer already ships them in
  `resources\bin`; for a source checkout they are in
  `source\desktop\vendor\win32-x64`.
- **CUDA (optional)** – faster-whisper uses CUDA automatically when the CUDA 12
  runtime + cuDNN 9 DLLs are available (`nvidia-cublas-cu12`, `nvidia-cudnn-cu12`
  in site-packages, a CUDA 12 toolkit install, or extra folders listed in
  `CLAWCLIP_CUDA_DIRS`). Without them it falls back to CPU `int8`; set
  `device="cpu"` to force CPU.
- The Whisper model (`small` by default) is downloaded once from Hugging Face
  into the standard cache (`%USERPROFILE%\.cache\huggingface\hub`) on first use.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `CLAWCLIP_FFMPEG` | Full path to `ffmpeg.exe` (default: `ffmpeg` on `PATH`). |
| `CLAWCLIP_FFPROBE` | Full path to `ffprobe.exe` (default: `ffprobe` on `PATH`). |
| `CLAWCLIP_CUDA_DIRS` | Extra folders (separated by `;`) that contain cuBLAS / cuDNN DLLs, searched before the defaults. |

## Quick start (full pipeline)

```python
from clawclip import make_highlights

result = make_highlights(
    r"D:\videos\podcast.mp4",
    r"D:\videos\highlights",
    count=3,              # None = automatic (1-8 depending on length)
    model="small",        # tiny / base / small / medium / large-v3 ...
    language="auto",
    aspect="9:16",        # "9:16" | "1:1" | "16:9"
    layout="blur",        # "fill" | "blur" | "fit"; omit for the automatic choice
    caption_preset="bold-pop",
    accent="#D6FF3F",
    hook_on=True,         # show the title banner on clips that have a hook
    encoder="auto",       # "auto" | "nvenc" | "x264"
    log=print,
)

for clip in result["clips"]:
    print(clip["score"], clip["start"], clip["end"], clip["title"])
    print("  ->", clip["export"]["file"], clip["export"]["size"], "bytes")
```

`make_highlights` returns
`{"source": {...probe info...}, "transcript": {...}, "clips": [...]}` where each
clip is a normal ClawClip clip dict with an added `export` record.

## Step by step

```python
from clawclip import transcribe_video, find_clips, render_clip, build_ass_for_clip

# 1. Transcribe (word-level timestamps). Pass progress=... for updates.
transcript = transcribe_video(r"D:\videos\podcast.mp4", model="small", language="auto")
print(len(transcript["words"]), "words", transcript["language"], transcript["device"])

# 2. Pick highlight clips from the transcript.
clips = find_clips(
    transcript,
    duration=3600.0,          # video length in seconds
    width=1920,
    height=1080,
    count=5,                  # optional: force 1-8 clips
    name="My Podcast",        # used in generated titles
)

# 3. Tweak a clip like the app's inspector would.
clip = dict(clips[0])
clip.update(aspect="9:16", layout="fill", captionPreset="bold-pop", accent="#D6FF3F", hookOn=True)

# 4. Render it.
result = render_clip(r"D:\videos\podcast.mp4", clip, transcript["words"], "clip-1.mp4", encoder="auto")
print(result)
# {'file': '...clip-1.mp4', 'size': 12345678, 'renderMs': 8400, 'renderedAt': '...', 'encoder': 'nvenc'}

# Optional: inspect the generated subtitles without rendering.
ass = build_ass_for_clip(clip, transcript["words"])
```

Progress reporting for renders:

```python
render_clip(src, clip, words, out, on_progress=lambda fraction: print(f"{fraction:.0%}"))
```

## Working with ClawClip project JSON

A project saved by the app (`%APPDATA%\ClawClip\data\library\<id>.json`, or
`data\library\<id>.json` in a source checkout) loads as plain JSON:

```python
import json
from clawclip import render_clip, find_clips

project = json.load(open("library.json", encoding="utf-8"))

# Re-pick clips with the Python engine:
clips = find_clips(project["transcript"], project["source"]["duration"],
                   width=project["source"]["width"], height=project["source"]["height"],
                   waveform=project.get("waveform"), name=project.get("name", "Highlight"))

# Or render one of the project's existing clips exactly as configured in the app
# (including its look effect, text overlays, B-roll cutaways and project watermark):
clip = project["clips"][0]
words = project["transcript"]["words"]
render_clip("media/<projectId>/source.mp4", clip, words, f"{clip['title']}.mp4",
            project=project)  # B-roll / logo files are read from the sibling "assets" folder
```

### Finishing layers

`render_clip` understands the same optional finishing fields the app's
inspector edits, so a project JSON renders with all layers intact:

```python
clip.update(
    effect="vignette",  # none | shake | flash | vignette | grain | mono
    texts=[
        {"text": "EPISODE 12", "style": "kicker", "position": "top-center",
         "start": 0.4, "end": 4.0, "size": 0.04, "bgOpacity": 0.5},
        {"text": "The hidden truth", "style": "title", "position": "center",
         "start": 0.6, "end": 3.8, "size": 0.06, "color": "#FFD43B", "bgOpacity": 0},
    ],
    broll=[
        {"file": "clip.png", "kind": "image", "position": "top", "fit": "cover",
         "start": 5.0, "end": 8.0},
        {"file": "clip.mp4", "kind": "video", "position": "corner-tr", "fit": "contain",
         "start": 11.0, "end": 13.5},
    ],
)
render_clip("media/<projectId>/source.mp4", clip, words, "out.mp4",
            project=project, assets_dir=r"D:\my-assets")
```

- `texts` are clip-relative (seconds from the clip start); `style` is `plain`,
  `title` (big uppercase headline) or `kicker` (small spaced label);
  `position` is one of the nine frame anchors; `bgOpacity: 0` draws outlined
  text, any higher value draws text on a box in colour `bg`.
- `broll` files are resolved by basename inside `assets_dir` (default:
  `<folder of source>/assets`, matching the app's project folder layout).
  Unknown or missing files are skipped. `fit` is `cover` or `contain`.
- The project watermark comes from `project["watermark"]`
  (`{enabled, file, corner, opacity, scale}`) and is drawn in `corner`:
  `top-left`, `top-right`, `bottom-left` or `bottom-right`.
- Lower-level helpers `effect_filters`, `collect_layers`, `build_filter_graph`
  and `build_ffmpeg_args` are exported too; the generated filter graph matches
  the JavaScript renderer string-for-string.

## Command line

```powershell
# Transcribe a video or audio file
python -m clawclip transcribe podcast.mp4 -o transcript.json --model small --language auto

# Show the clips ClawClip would pick from a project JSON (or transcript JSON + --duration)
python -m clawclip clips project.json --count 5 --out clips.json

# Render one clip from a project JSON
python -m clawclip render podcast.mp4 project.json <clipId> out.mp4 --encoder auto

# Transcribe + pick + render in one go
python -m clawclip make podcast.mp4 --out-dir highlights --count 3 --aspect 9:16 --layout blur --hook-on
```

`clawclip --version` prints the package version.

## API reference (short)

- `transcribe_media(media, out_json=None, *, model="small", language="auto", device="auto", ffmpeg=None, progress=None, on_event=None)` – transcribe a video/audio file; writes `out_json` when given. Returns `{words, segments, text, language, languageProbability, model, baseModel, device, duration, elapsedSeconds}`.
- `transcribe_wav(wav_path, *, model, language, device, duration, progress, on_event)` – transcribe an already extracted 16 kHz mono WAV (no FFmpeg needed).
- `find_clips(transcript, duration, *, width=1920, height=1080, count=None, waveform=None, name="Highlight")` – the selected clips, highest score first.
- `rank_candidates(project)` – every scored candidate window (for debugging / custom pickers).
- `generate_clips(project, count=None)` – same selection logic operating on a full project dict.
- `build_ass_for_clip(clip, words)` – `{content, ...}` with the ASS document and layout data.
- `render_clip(source, clip, words=None, out_file=None, *, encoder="auto", has_audio=None, nvenc=None, ffmpeg=None, on_progress=None, work_root=None, keep_work=False, project=None, assets_dir=None)` – render an MP4. `work_root` is the parent folder for the temporary working directory; `keep_work=True` keeps it for debugging. Pass `project` to draw the project watermark and `assets_dir` to point at B-roll / logo assets.
- `probe_video(file)`, `probe_nvenc(ffmpeg=None)`, `make_thumbnail(source, out_file, duration)`, `extract_audio(source, out_wav)` – media helpers.
- `CAPTION_PRESETS`, `ASPECTS`, `LAYOUTS`, `ACCENT_SWATCHES`, `HOOK_SPEC`, `EFFECTS`, `TEXT_POSITIONS`, `TEXT_STYLES`, `TEXT_DEFAULTS`, `WATERMARK_POSITIONS`, `WATERMARK_DEFAULT`, `BROLL_POSITIONS`, `BROLL_DEFAULT` – the same option tables the UI uses, plus `get_text_font_px` and `broll_box_pixels`.

Clip fields understood by `render_clip` / `build_ass_for_clip`: `id`, `start`,
`end`, `title`, `hook`, `hookOn`, `aspect`, `layout`, `zoom`, `focusX`,
`focusY`, `captionsOn`, `captionPreset`, `wordsPerCaption`, `accent`, and the
optional finishing fields `effect`, `texts`, `broll`.

## Parity tests

`tests/test_parity.py` compares this package against the JavaScript engine on
real project fixtures: clip selection, titles, scores, tags, layouts, ranked
candidates, sentences and the generated ASS files (byte-for-byte). It needs
Node.js (to run `tests/js_reference.mjs` against `source/app`) and the fixture
projects created from the app's demo video.

From `source\python`:

```powershell
# 1. Pick two or more project JSON files (a ClawClip project or just its transcript).
#    Copy the project JSON from the app's data folder (or generate one from the demo video).
#    The tests below use demo.json (bundled demo) and big.json (a long project).

# 2. Produce the JS reference outputs (cmd.exe redirection keeps the file UTF-8).
cmd /c "node tests\js_reference.mjs demo.json > demo-js.json"

# 3. Compare the Python port against the JS engine.
python tests\test_parity.py demo.json demo-js.json
python tests\test_parity.py big.json big-js.json
```

Both commands print `OK: ... clips, ... ranked candidates, ... sentences, ... ASS files identical`.

The renderer's FFmpeg arguments are also identical to
`source/app/server/renderer.js`; `render_clip` uses the bundled or `PATH`
FFmpeg/FFprobe binaries.

## Notes

- Everything runs locally; nothing is uploaded. Only the first Whisper model
  download touches the network.
- On Windows, FFmpeg output files may stay locked for a moment after the
  process exits (antivirus / indexing); `render_clip` waits and retries the
  final move automatically.
- The desktop app uses the same algorithms on the same project data, so a
  clip picked or rendered by Python looks the same as one exported from the
  app.
