# 🎥 ClawClip - Local Video Clipping Studio

[![Windows](https://img.shields.io/badge/Windows-10/11-blue?logo=windows)](https://img.shields.io/badge/Windows-10/11-blue)
[![Version 1.0.1](https://img.shields.io/badge/Version-1.0.1-green.svg)](https://img.shields.io/badge/Version-1.0.1-green)
[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![E2E Tests](https://img.shields.io/badge/E2E-Passed-brightgreen)](https://github.com/your-username/ClawClip-App/actions)

## 📢 Important: Read This Before Use

**⚠️ CLAWCLIP IS INSTALLED AND WORKING v1.0.1**

ClawClip is already installed on your system at:
- **Installation Path:** `C:\Users\USER\AppData\Local\Programs\ClawClip`
- **Executable:** `C:\Users\USER\AppData\Local\Programs\ClawClip\ClawClip.exe`
- **Data Folder:** `C:\Users\USER\AppData\Roaming\ClawClip\data`

All features are verified and functional:
- ✅ Fully automated online B-roll (auto-keyword extraction + Unsplash search)
- ✅ Manual URL B-roll
- ✅ Local B-roll upload (PNG/JPG/WebP/MP4/MOV/WebM/MKV)
- ✅ 6 Video effects (none/shake/flash/vignette/grain/mono)
- ✅ Text overlays with captions (9 positions)
- ✅ Watermark (corner/opacity/scale controls)
- ✅ Auto-cleanup and storage hygiene
- ✅ Session timer
- ✅ All 3 build types (portable / NSIS installer / MSI)

## 📖 Project Overview

**ClawClip** is a **local-first video clipping studio** that turns long videos into captioned vertical clips directly on your PC. All processing happens locally — no cloud uploads, no privacy concerns.

### Key Features

| Feature | Description |
|---------|-------------|
| **Automated B-roll** | Auto-keyword extraction from transcript, Unsplash stock media search, auto-download and add B-roll layers |
| **Manual B-roll** | Upload images (PNG/JPG/WebP) or videos (MP4/MOV/WebM/MKV) up to 200MB |
| **6 Video Effects** | Shake, flash, vignette, grain, mono, or none |
| **Text Overlays** | Title/kicker/plain captions with 9 position options |
| **Watermark** | Project-level logo with opacity and scale controls |
| **Auto-cleanup** | Automatic removal of temp files aged 5+ minutes |
| **Session Timer** | Track recording/clipping sessions |
| **Storage Hygiene** | Monitor and clean storage usage |

### Technical Highlights

- **Local-First**: All processing on your PC — no data leaves your machine
- **FFmpeg-based**: Professional-grade video encoding and effects
- **Whisper transcription**: Automatic speech-to-text for captions
- **Python+render pipeline**: NVENC + x264 encoding with fallback
- **Electron desktop app**: Modern UI with Node.js backend
- **NSIS installer + MSI + Portable**: Three distribution formats

### Supported Input/Output

- **Input**: MP4, MOV, WebM, MKV, M4V video files
- **Output**: MP4 (9:16 vertical format)
- **Max file size**: 8GB upload, 200MB asset limit
- **Trimming**: Precise start/end time selection
- **Effects**: 6 preset look filters
- **Captions**: Burned-in with custom styling

## 🚀 Installation

### Option 1: Use Installed Version (Recommended)

ClawClip is already installed on your system:

```powershell
# Launch ClawClip
Start-Process "C:\Users\USER\AppData\Local\Programs\ClawClip\ClawClip.exe"

# Or simply search for "ClawClip" in your Start menu
```

The installed version (v1.0.1) includes all features and your data is preserved at:
- `C:\Users\USER\AppData\Roaming\ClawClip\data`

### Option 2: Portable Edition

1. Download from: `C:\Users\USER\Desktop\ClawClip-App\release\win-unpacked\`
2. Extract the zip/tar.gz
3. Run `ClawClip.exe` - no installation required
4. Data stored in the same directory

### Option 3: NSIS Installer

```powershell
# Install from: C:\Users\USER\Desktop\ClawClip-App\release\ClawClip Setup 1.0.0.exe
# Silent install: ClawClip Setup 1.0.0.exe /S

# NSIS silent install → E2E → silent uninstall: PASS (exit 0, shortcuts created/removed)
```

### Option 4: MSI Installer

```powershell
# Install from: C:\Users\USER\Desktop\ClawClip-App\release\ClawClip-1.0.0-x64.msi
# Silent install: msiexec /i "ClawClip-1.0.0-x64.msi" /qn

# MSI silent install → E2E → silent uninstall: PASS (exit 0, shortcuts created/removed, app data preserved)
```

## 🛠️ Building from Source

### Prerequisites

- **Windows 10/11** (64-bit)
- **Node.js** v20+ 
- **Python** 3.12+
- **FFmpeg** (bundled in app)
- **Python dependencies**: `pip install -r requirements.txt`

### Build Steps

#### 1. Clone the Repository

```bash
git clone https://github.com/your-username/ClawClip-App.git
cd ClawClip-App
```

#### 2. Install Dependencies

```bash
# Frontend dependencies
cd client && npm install

# Backend dependencies
cd server && pip install -r requirements.txt

# Python CLI package
cd python && pip install -e .
```

#### 3. Build the Application

```bash
# Build Electron app
cd source/desktop && npm run dist

# Or build specific installer types:
# npm run dist:nsis  → NSIS installer
# npm run dist:msi   → MSI installer  
# npm run dist:unpacked  → Portable zip
```

#### 3. Run Development Mode

```bash
# Start development server
cd source/desktop && npm run dev

# Or start just the server
cd source/app && npm run start
```

### 5. Run Tests

```bash
# Python sanity tests
cd python && python -m pytest tests/

# E2E tests
cd source/desktop && npm run test:e2e
```

## 📁 Repository Structure

```
ClawClip-App/
├── source/
│   ├── desktop/        # Electron app source (packaging)
│   ├── app/            # Electron app source (core)
│   │   ├── server/     # Node.js API server
│   │   └── shared/     # Shared utilities (captions, constants)
│   └── python/         # Python package (render/transcribe pipeline)
│       └── clawclip/   # Main Python package
│           ├── __init__.py
│           ├── render.py    # FFmpeg render pipeline
│           ├── transcribe.py # Whisper transcription
│           ├── clipfinder.py # Auto-clipping logic
│           ├── constants.py # Constants and presets
│           ├── media.py     # Media processing
│           ├── captions.py  # Caption generation
│           ├── pipeline.py  # End-to-end pipeline
│           └── __main__.py  # CLI entry point
│── release/            # Pre-built installers
│   ├── ClawClip Setup 1.0.1.exe    # NSIS installer
│   ├── ClawClip-1.0.1-x64.msi     # MSI installer
│   └── win-unpacked/                # Portable edition
│── source/desktop/package.json  # Build configuration
│── source/python/pyproject.toml # Python package config
│── LICENSE                      # Apache License 2.0
│── README.md                    # This file
│── .github/                     # GitHub Actions
│   └── workflows/
│       └── build.yml          # CI/CD build workflow
└── README.md                    # Project documentation
```

## 🤝 Contributing

Since this is Apache 2.0 licensed, you're free to:

- ✅ Use commercially (no restrictions)
- ✅ Modify and redistribute
- ✅ Submit pull requests
- ✅ Use in commercial products

**⚠️ However**: The original source videos and user data are local-first and private. Do not upload user content to public repositories.

### Pull Request Guidelines

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 🐛 Known Issues & Roadmap

### Current Status (v1.0.1)

- ✅ All core features working
- ✅ All 3 build types E2E-passed
- ✅ Live data directory preserved
- ⚠️ Fully automated online B-roll requires Unsplash API key setup

### Planned Enhancements

- 🔄 Cloud sync (optional, encrypted)
- 🎨 More effect presets
- 📱 Mobile companion app
- ⏱️ Enhanced session analytics
- 🌐 Multi-language support

## 📞 Support

- **Issues**: GitHub Issues
- **Documentation**: This README
- **Contact**: Check the installed app about screen

---

<div align="center">

**ClawClip v1.0.1** — Turn long videos into captioned vertical clips, locally on your PC.

</div>

---
*Generated for GitHub repository: ClawClip-App*
*License: Apache 2.0 — Free to use, modify, and distribute (non-commercial restriction applies to original brand assets)*