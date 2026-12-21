# ClawClip

**Local-first video clipping studio.** Drop in a long video, let ClawClip transcribe it, pick the strongest moments, style them with animated captions and export ready-to-post vertical, square or widescreen MP4s â€” all on your own PC. No accounts, no cloud uploads, no watermarks.

---

## Quick start

1. Double-click **`Start ClawClip.bat`** in this folder.
   - On the first run it installs packages and builds the interface (needs internet once).
   - It then starts the local server and opens `http://127.0.0.1:4317` in your browser. If port 4317 is busy, the next free port is used automatically.
   - Keep the black console window open while you work; close it (or press `Ctrl+C`) to stop ClawClip.
2. Click **Try the demo clip** on the dashboard to see the whole pipeline on a bundled 50-second sample, or **New project** to import your own video.

### Starting from a terminal

```powershell
npm install                 # server packages (once)
npm --prefix client install # interface build tools (once)
npm run build               # build the interface into client/dist
npm start                   # start and open the browser
```

`npm run serve` starts the server without opening a browser. `Start ClawClip.bat --no-open` does the same.
To rebuild the interface after changing files in `client/src`, run `npm run build` again (the server picks up the new build on the next page load).

---

## What you need on the PC

| Piece | Why | Notes |
| --- | --- | --- |
| **Node.js 20+** | Runs the local server | https://nodejs.org |
| **ffmpeg + ffprobe** on `PATH` | Reading videos, thumbnails, waveforms, rendering | A recent build (7+). An NVIDIA GPU with NVENC is used automatically when present; otherwise the CPU (x264) encoder is used. |
| **Python 3.10+** with `faster-whisper` | Local speech recognition | `python -m pip install faster-whisper`. An NVIDIA GPU with CUDA speeds it up a lot; CPU works too (slower). |
| **yt-dlp** on `PATH` | Only for **Paste a link** imports | `python -m pip install -U yt-dlp` or `winget install yt-dlp`. |

Notes:

- **The first transcription with a given model downloads it once** from Hugging Face (for example `small` is about 460 MB). After that, transcription works offline. You can pick a smaller model (`base`, `tiny`) in **Engine settings**.
- Nothing in your library is ever uploaded. The only network traffic is the one-time package install, the one-time speech-model download, and yt-dlp fetching a link you paste.
- `ffmpeg`, `ffprobe`, `yt-dlp` and `python` can be overridden with the `CLAWCLIP_FFMPEG`, `CLAWCLIP_FFPROBE`, `CLAWCLIP_YTDLP` and `CLAWCLIP_PYTHON` environment variables.

---

## How it works

1. **Import** â€” Upload a file (MP4, MOV, MKV, WEBM, M4V or AVI up to 8 GB), paste a video link, or load the bundled demo. You can also drop a video file anywhere on the dashboard.
2. **Read** â€” ClawClip probes the video, grabs a thumbnail and builds an audio waveform for the timeline.
3. **Transcribe** â€” Speech is recognized locally with word-level timestamps (faster-whisper, CUDA float16 when available, CPU int8 fallback). Progress and a live "hearing now" preview are shown while it runs; you can leave the tab and come back.
4. **Find clips** â€” A fast local analysis picks 1â€“6 strong moments (default 2â€“6 depending on video length) with a score, a suggested title, caption and hook. **Find clips** on the workspace header re-picks fresh ones.
5. **Edit** â€” For every clip:
   - **Title & hook** â€” rename the clip and edit the on-screen hook banner (turning it on adds it to the export).
   - **Format** â€” `9:16` (1080Ã—1920), `1:1` (1080Ã—1080) or `16:9` (1920Ã—1080). Changing the format picks a sensible layout.
   - **Layout** â€” *Fill* crops the video to the frame (zoom up to 3Ã— and drag focus X/Y to choose what stays in view), *Blur* puts the whole video over a blurred backdrop, *Fit* keeps the full frame on a dark background.
   - **Captions** â€” on/off, one of five styles (*Bold Pop*, *Neon*, *Clean*, *Boxed*, *Minimal*), the number of words per caption line (2â€“7) and an accent colour (six presets or any custom colour). The active word is highlighted and pops as it is spoken.
   - **Finishing layers (all optional)** â€”
     - **Effects**: *Handheld* (subtle camera shake), *Flash* (pulsing bright flashes), *Vignette*, *Film grain* or *Mono* (black & white). Applied to the footage under captions and overlays.
     - **Text overlays**: up to 10 free-positioned titles, kickers and subtitles per clip with their own start/end, size, text/box colour, box opacity and one of nine frame anchors. Styles: *Subtitle* (outlined), *Big title* (uppercase headline) and *Kicker* (spaced label) â€” enough for the reference video's title-card looks. With box opacity at 0 the text is outlined instead of boxed.
     - **B-roll**: upload images (PNG/JPG/WebP) or videos (MP4/MOV/WebM/MKV) and pin them over a time range as a full-frame cutaway, top/bottom half, middle band or corner card, with *cover* (crop to fill) or *contain* (letterbox) fit. B-roll audio is never used and the main clip's audio keeps playing.
     - **Logo watermark** (project-wide): upload a transparent PNG/logo, pick a corner, opacity and size. It is drawn on every clip of the project; changing it marks exported clips as **Edited**. Image/video assets can be removed again once no clip or watermark uses them.
   - **Timeline** â€” click to seek, drag the lime handles to trim the start and end, or use the clips/transcript tabs to add a new clip from any transcript line or delete one. The `+ Add clip` button adds a clip from the current playhead position.
   - Changes autosave and update the live preview instantly (including effects, text overlays, B-roll and watermark). Editing a clip that was already exported marks it **Edited** (stale): the old file stays available under **View old export** until you re-export. The workspace header also shows a session timer.
6. **Export** â€” **Export clip** renders the selected clip; **Export all** renders every clip that is new or edited. Rendering uses ffmpeg with burned-in captions, hook and text overlays (styled ASS subtitles), the chosen look effect, B-roll and watermark layers, normalised audio (`loudnorm`, AAC 192 kbps) and a fast-start H.264 MP4. A result window shows the finished file playing, its size and render time, with **Download MP4** and **Show in folder**.
7. **Automatic cleanup** â€” once every clip in the project has been exported and is up to date, ClawClip safely removes leftover temporary files (extracted audio, partial transcripts, abandoned uploads, interrupted export scratch folders and orphaned exports). Source videos, project media, uploaded assets and your finished exports are never deleted. A toast confirms what was cleaned.

### Keyboard shortcuts (workspace)

| Key | Action |
| --- | --- |
| `Space` | Play / pause the selected clip |
| `â†` / `â†’` | Nudge the playhead back / forward 1 second |
| `Shift` + `â†` / `â†’` | Nudge 0.1 second |
| `Esc` | Close dialogs / cancel renaming |

---

## Where your files live

Everything is stored under `data/` inside this folder:

```
data/
  library/
    settings.json          engine settings (transcription model, language, encoder)
    <projectId>.json       project metadata: source info, transcript, clips, edits, export status
  media/
    <projectId>/
      source.mp4           the imported video (or a copy of the demo)
      thumb.jpg            dashboard thumbnail
      assets/              uploaded B-roll and watermark files for this project
      exports/.tmp-*/      short-lived per-render scratch folders (auto-removed)
  tmp/
    uploads/               incoming uploads while they are being imported
    <projectId>-audio.wav  extracted audio used for transcription (removed when done)
    <projectId>-transcript.json  temporary word-timed transcript (removed when done)
  media/<projectId>/exports/
    <clipId>.mp4           rendered clips â€” these are your finished videos
```

- **Deleting a project** in ClawClip removes its metadata, media and exported files from this folder.
- **Cleanup** only ever touches temporary scratch data (`tmp/`, `exports/.tmp-*`, abandoned uploads and orphan `.mp4` files whose clip no longer exists). It never deletes `library/`, `source.mp4`, `assets/` or current exports. Manual cleanup in Engine settings keeps temp/upload files younger than 5 minutes and skips export scratch folders while a render is running.
- To move your library (for example to a drive with more space), set the `CLAWCLIP_DATA` environment variable to another folder before starting ClawClip.
- Export files are ordinary H.264/AAC MP4s and can be uploaded anywhere.

---

## Engine settings

Open **Engine settings** from the dashboard sidebar or the gear button in the workspace header:

- **Spoken language** â€” *Auto-detect the spoken language* (right for most videos) or a specific language. Choosing the language speeds transcription up a little and can improve accuracy; the English-only model variant is used automatically when it is cached.
- **Whisper model** â€” `tiny`, `base`, `small` (default), `medium`, `large-v3`. Bigger models are more accurate but slower and need more VRAM/RAM and a larger one-time download. Models marked as already on this PC start instantly; the others download once.
- **Video encoder** â€” *Auto* (prefers NVENC when the PC has it, otherwise x264), *NVIDIA NVENC* (only selectable when detected) or CPU x264. NVENC renders long or high-resolution clips much faster.
- **Storage hygiene** â€” *Clean up after export* (on by default) runs the automatic temp cleanup described above when a project's exports finish; **Clean now** runs the same safe cleanup immediately and reports how much temp data is reclaimable.
- **On this PC / Where files are saved** â€” read-only summary of detected engines (ffmpeg, NVENC, CUDA, cached speech models) and the data folder, with a refresh button.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Project fails with "Local transcription needs Python packages" | Run `python -m pip install faster-whisper` in a terminal, then use **Retry** on the project. |
| Project fails with "speech model could not be downloaded" | Connect to the internet once, or choose a model that is already cached, then **Retry**. |
| Link import fails | Make sure `yt-dlp` is on `PATH` (`yt-dlp --version`), update it (`python -m pip install -U yt-dlp`), and check that the video is public. |
| Rendering is slow or fails on a PC without an NVIDIA GPU | ClawClip already falls back to the CPU encoder; pick **CPU (x264)** in Engine settings if Auto misdetects. |
| The browser opened the wrong address | The console window prints the exact URL (`http://127.0.0.1:4317`, or the next free port if 4317 was busy). |
| A clip shows **Edited** and **View old export** | That clip changed after its last export. Click **Re-export clip** (or **Export all**) to apply the changes. |
| A project says ClawClip closed before it finished | Click **Retry**; completed steps such as the download are reused. |

---

## Project layout

```
Start ClawClip.bat      one-click launcher (installs/builds on first run, then starts)
server/                 Express API: projects, transcription, clip finder, ASS captions, ffmpeg renderer
  index.js              routes, static media, SPA fallback, port selection
  projects.js           project pipeline: upload, yt-dlp download, probe, transcribe, clip, edit, delete
  clipfinder.js         local heuristic clip picker + defaults
  transcribe.js         runs scripts/transcribe.py and parses progress
  ass.js                styled ASS subtitle + hook banner + text overlay generation
  renderer.js           render queue, ffmpeg command building, effects/B-roll/watermark, NVENC/x264, loudnorm, auto-cleanup
  overlays.js           asset validation and text/watermark/B-roll normalisation
  cleanup.js            storage stats and safe temporary-file cleanup
  system.js             capability probes (ffmpeg, NVENC, Python, faster-whisper, yt-dlp)
  store.js              JSON storage helpers and engine settings
shared/                 constants shared by server and interface (formats, layouts, caption presets, accents, effects, text & B-roll positions, watermark)
client/                 React + Vite interface (dark studio UI, lime accent)
  src/components/       Dashboard, ImportModal, Workspace, ClipsPanel, PreviewStage, Inspector, Timeline, ResultModal, SettingsModal, ui
  src/styles/           design tokens and layout CSS
  dist/                 production build served by the server
scripts/
  transcribe.py         faster-whisper worker with word timestamps
  make-demo.py          regenerates assets/demo/demo.mp4 (the bundled 50 s demo)
assets/demo/demo.mp4    bundled demo clip
data/                   your library and exports (created on first run)
```

---

ClawClip v1.0 Â· Local-first Â· Everything stays on this PC.

---

## Desktop app (Windows installer)

This folder is also the backend + UI of the packaged **ClawClip** desktop app.
The packaging workspace (`ClawClip-App\`) wraps it in an Electron window with
bundled FFmpeg, yt-dlp and an embedded Python + faster-whisper under
`source\desktop\`, producing `ClawClip Setup 1.0.1.exe`, `ClawClip-1.0.1-x64.msi`
and a portable `win-unpacked\ClawClip.exe` in `release\`. See the top-level
`README.md` and `source\desktop\` for details. The backend exports
`startServer({ port, portTries, open })` from `server/index.js`, which is what
the Electron shell calls in-process; the embedded Python packages live under
`resources\python` and are not used when running from this folder (system
Python + `faster-whisper` are used instead). In the packaged app your library
lives in `%APPDATA%\ClawClip\data` (override with `CLAWCLIP_DATA`) instead of
`data\` next to the app.


