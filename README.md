# ClawClip — Local Video Clipping Studio

[![Windows](https://img.shields.io/badge/Windows-10%2F11-blue?logo=windows)](https://github.com/bi1a14/ClawClip-App)
[![Version 1.0.1](https://img.shields.io/badge/Version-1.0.1-green.svg)](https://github.com/bi1a14/ClawClip-App)
[![Build ClawClip](https://github.com/bi1a14/ClawClip-App/actions/workflows/build.yml/badge.svg)](https://github.com/bi1a14/ClawClip-App/actions/workflows/build.yml)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/License-PolyForm%20Noncommercial%201.0.0-orange.svg)](LICENSE)

**ClawClip** is a **local-first video clipping studio** that turns long videos into captioned short clips directly on your PC. All processing happens locally — no accounts and no cloud uploads of your videos.

> **Version:** `1.0.1` · **Platform:** Windows 10/11 (x64) for the packaged desktop app (the `source/app` web app and `source/python` toolkit also run on Node.js 20+ / Python 3.10+).

---

## Key Features

| Feature | Description |
| --- | --- |
| **Local Transcription** | Word-level speech recognition with `faster-whisper` (CUDA float16 when available, CPU int8 fallback) |
| **Heuristic Clip Finder** | Picks 1–6 strong highlight windows (with score, title, caption, and hook) from the transcript |
| **Video Link Import** | Optional URL import via `yt-dlp`, plus drag-and-drop or file upload |
| **Animated Captions** | 5 presets (*Bold Pop*, *Neon*, *Clean*, *Boxed*, *Minimal*), adjustable words per line and accent color |
| **Formats & Layouts** | Export `9:16` (1080×1920), `1:1` (1080×1080), or `16:9` (1920×1080) with *Fill*, *Blur*, or *Fit* layout |
| **Local B-roll** | Upload images (PNG/JPG/JPEG/WebP) or videos (MP4/MOV/WebM/MKV/M4V) up to 200 MB as cutaways or cards |
| **6 Look Effects** | *None*, *Handheld* (`shake`), *Flash*, *Vignette*, *Film grain*, and *Mono* |
| **Text Overlays** | Up to 10 overlays per clip (*Subtitle*, *Big title*, *Kicker*) with 9 anchor positions |
| **Logo Watermark** | Project-wide image watermark with corner, opacity, and scale controls |
| **Storage Hygiene** | Auto-cleanup removes stale temp files (5+ minutes old) and orphaned exports after exporting finishes |
| **Session Timer** | Tracks time spent on the active project during the current session |

### Supported Formats & Limits

- **Input videos:** MP4, MOV, MKV, WebM, M4V, AVI (up to 8 GB upload limit)
- **Assets (B-roll / watermark):** PNG, JPG, JPEG, WebP images; MP4, MOV, WebM, MKV, M4V videos (up to 200 MB per file; watermarks require an image)
- **Output:** H.264 / AAC MP4 (`loudnorm` audio, fast-start), in `9:16`, `1:1`, or `16:9`
- **Encoders:** NVIDIA NVENC when detected, with automatic CPU (`x264`) fallback

---

## Installation

Download the latest Windows build from the [Releases page](https://github.com/bi1a14/ClawClip-App/releases) (or from workflow artifacts on the [Build ClawClip GitHub Actions page](https://github.com/bi1a14/ClawClip-App/actions/workflows/build.yml)):

- `ClawClip Setup 1.0.1.exe` — NSIS installer (per-user, no admin required; silent install: `/S`)
- `ClawClip-1.0.1-x64.msi` — Windows Installer package (silent install: `msiexec /i "ClawClip-1.0.1-x64.msi" /qn`)
- `ClawClip-1.0.1-win-x64-portable.zip` (or `clawclip-portable` artifact `win-unpacked/`) — portable edition; extract and run `ClawClip.exe` without installing

> **Note:** Desktop builds are currently **unsigned**, so Windows SmartScreen may show an "Unknown publisher" warning when running the installer or executable.

User data for the desktop app is stored in `%APPDATA%\ClawClip\data` (override with `CLAWCLIP_DATA`).

---

## Building from Source

### Prerequisites

- **Windows 10/11 (x64)** for packaging the desktop app and running `prepare-vendor.mjs` (uses `curl.exe` and `tar.exe`)
- **Node.js 20+**
- **Python 3.12+** with `pip` (for `npm run vendor:build`; the standalone `source/python` toolkit supports Python 3.10+)
- For running `source/app` directly without the packaged desktop app: `ffmpeg`, `ffprobe`, Python with `faster-whisper`, and optionally `yt-dlp` on `PATH`

### 1. Clone the Repository

```bash
git clone https://github.com/bi1a14/ClawClip-App.git
cd ClawClip-App
```

### 2. Run the Web App (`source/app`)

```bash
cd source/app
npm install
npm --prefix client install
npm run build        # builds client/dist
npm start            # starts the server on http://127.0.0.1:4317 and opens the browser
```

Other useful scripts in `source/app`:
- `npm run serve` — start the server without opening a browser
- `npm run dev:server` — run the Express backend
- `npm run dev:client` — run the Vite dev server for `client/`

On Windows, you can also double-click `source/app/Start ClawClip.bat`.

> The optional demo clip (`source/app/assets/demo/demo.mp4`) is excluded from git. Run `python source/app/scripts/make-demo.py` if you want to generate it locally.

### 3. Build the Windows Desktop App & Installers (`source/desktop`)

Make sure `source/app` dependencies are installed and `source/app/client/dist` is built (step 2), then:

```powershell
cd source/desktop
npm ci
npm run vendor:build   # downloads ffmpeg, ffprobe, yt-dlp, and embedded Python 3.12 + faster-whisper
npm run dist           # builds portable win-unpacked/, NSIS .exe, and MSI .msi into ../../release/
```

Targeted build scripts in `source/desktop`:
- `npm run vendor:check` — verify `vendor/` is complete
- `npm run pack` — unpacked portable build only (`release/win-unpacked/`)
- `npm run dist:nsis` — NSIS installer only (`release/ClawClip Setup 1.0.1.exe`)
- `npm run dist:msi` — MSI installer only (`release/ClawClip-1.0.1-x64.msi`)
- `npm start` — launch Electron in development mode

### 4. Install the Python Toolkit (`source/python`)

```bash
cd source/python
pip install -r requirements.txt
pip install -e .
clawclip --version
```

---

## Running Tests

### JS / Python Parity Test

Verifies that `source/python/clawclip` produces matching clip picks, scores, sentences, layouts, and ASS subtitle bytes compared to `source/app`:

```bash
node source/python/tests/js_reference.mjs source/python/tests/sample_fixture.json > /tmp/js_reference.json
python3 source/python/tests/test_parity.py source/python/tests/sample_fixture.json /tmp/js_reference.json
```

### Optional Desktop E2E Smoke Test

`source/desktop/scripts/e2e-smoke.mjs` drives Electron via `playwright-core` (install `playwright-core` in a separate scratch folder first) against a sandboxed data/profile directory:

```powershell
node source\desktop\scripts\e2e-smoke.mjs <exe> <appDirOrDash> <dataDir> <profileDir> <outDir> [ffmpegExe]
```

See the header comments in `source/desktop/scripts/e2e-smoke.mjs` for examples.

---

## Repository Structure

```text
ClawClip-App/
├── .github/workflows/
│   └── build.yml               # CI: JS/Python parity tests + Windows desktop/installer builds
├── source/
│   ├── app/                    # Express backend + React/Vite studio UI
│   │   ├── client/             # Frontend (React 19 + Vite)
│   │   ├── server/             # Local API, clip finder, ASS builder, FFmpeg renderer, cleanup
│   │   ├── shared/             # Shared presets, layouts, effects, text/B-roll/watermark specs
│   │   ├── scripts/            # transcribe.py and make-demo.py
│   │   ├── README.md           # Detailed web app guide
│   │   └── Start ClawClip.bat  # One-click Windows launcher
│   ├── desktop/                # Electron shell & Windows packaging
│   │   ├── build/              # App icons and installer sidebar assets
│   │   ├── scripts/            # prepare-vendor.mjs and e2e-smoke.mjs
│   │   ├── vendor/
│   │   │   └── VERSIONS.json   # Tested third-party tool versions (binaries are gitignored)
│   │   ├── electron-builder.yml
│   │   └── main.js
│   └── python/                 # Standalone pure-Python port of the ClawClip engine
│       ├── clawclip/           # transcribe, clipfinder, captions, render, pipeline, CLI
│       ├── tests/              # js_reference.mjs, test_parity.py, sample_fixture.json
│       ├── pyproject.toml
│       ├── requirements.txt
│       └── README.md
├── LICENSE
└── README.md
```

Generated directories excluded from git:
- `release/` — packaged installers and `win-unpacked/`
- `source/desktop/vendor/win32-x64/` and `source/desktop/vendor/python/` — downloaded by `npm run vendor:build`
- `source/app/client/dist/` — built by `npm run build`
- `source/app/assets/demo/` — optional demo video generated by `make-demo.py`
- `data/` — local user projects, media, and exports

---

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/your-change`)
3. Commit your changes
4. Push your branch and open a Pull Request

Please do not commit user videos, local `data/` directories, `release/` builds, or `source/desktop/vendor/` binaries.

---

## License

ClawClip is licensed under the **PolyForm Noncommercial License 1.0.0** (`PolyForm-Noncommercial-1.0.0`). See [LICENSE](LICENSE) for the full terms.

- You may **use, fork, modify, and redistribute** this software for **noncommercial purposes** (personal use, hobby projects, education, research, nonprofits, and government use).
- **Commercial use is not permitted** without separate permission from the project owner.
- Third-party tools downloaded or bundled at build time (such as FFmpeg, `yt-dlp`, Python, and `faster-whisper`) remain under their respective licenses.

Required Notice: Copyright © 2026 ClawClip (https://github.com/bi1a14/ClawClip-App)

---

<div align="center">

**ClawClip v1.0.1** — Turn long videos into captioned clips, locally on your PC.

</div>