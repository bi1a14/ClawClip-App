#!/usr/bin/env python3
"""
ClawClip transcription worker.
Runs faster-whisper entirely on this machine and writes word-level timestamps.

Usage:
  python transcribe.py <audio16k.wav> <out.json> [--model small] [--language auto] [--device auto]

Progress is emitted on stdout as lines like:
  @@PROGRESS {"progress": 0.42, "text": "..."}
"""

import argparse
import glob
import json
import os
import site
import sys
import time
import traceback
import wave


def _extra_site_dirs():
    """Site-packages folders of other Python installs on this PC.

    The desktop app ships its own embedded Python without the (very large)
    NVIDIA pip wheels. If the PC already has a Python with CUDA/cuDNN wheels
    installed, we borrow just those DLL folders so GPU transcription still
    works. Nothing here is required: without them faster-whisper falls back to
    CPU automatically.
    """
    dirs = []
    local = os.environ.get("LOCALAPPDATA", "")
    roaming = os.environ.get("APPDATA", "")
    program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
    patterns = []
    if local:
        patterns.append(os.path.join(local, "Programs", "Python", "Python3*", "Lib", "site-packages"))
    if roaming:
        patterns.append(os.path.join(roaming, "Python", "Python3*", "site-packages"))
    patterns.append(os.path.join(program_files, "Python3*", "Lib", "site-packages"))
    patterns.append(r"C:\Python3*\Lib\site-packages")
    for pattern in patterns:
        for d in glob.glob(pattern):
            if os.path.isdir(d) and d not in dirs:
                dirs.append(d)
    return dirs


def _extra_cuda_dirs():
    """Optional explicit CUDA DLL folders (CLAWCLIP_CUDA_DIRS, CUDA toolkit)."""
    dirs = []
    for d in os.environ.get("CLAWCLIP_CUDA_DIRS", "").split(os.pathsep):
        if d and os.path.isdir(d) and d not in dirs:
            dirs.append(d)
    toolkit = os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "NVIDIA GPU Computing Toolkit", "CUDA")
    for d in sorted(glob.glob(os.path.join(toolkit, "v12*", "bin"))):
        if os.path.isdir(d) and d not in dirs:
            dirs.append(d)
    return dirs


def setup_cuda_dlls():
    """Make pip-installed CUDA/cuDNN DLLs visible to ctranslate2 on Windows."""
    dirs = []
    candidates = []
    try:
        candidates += list(site.getsitepackages())
    except Exception:
        pass
    try:
        candidates.append(site.getusersitepackages())
    except Exception:
        pass
    candidates += _extra_site_dirs()
    for sp in candidates:
        for pattern in (os.path.join("nvidia", "*", "bin"), "ctranslate2"):
            for d in glob.glob(os.path.join(sp, pattern)):
                if os.path.isdir(d) and d not in dirs:
                    dirs.append(d)
    for d in _extra_cuda_dirs():
        if d not in dirs:
            dirs.append(d)
    handles = []
    for d in dirs:
        try:
            if hasattr(os, "add_dll_directory"):
                handles.append(os.add_dll_directory(d))
        except Exception:
            pass
    if dirs:
        os.environ["PATH"] = os.pathsep.join(dirs) + os.pathsep + os.environ.get("PATH", "")
    return handles  # keep alive for the lifetime of the process


_DLL_HANDLES = setup_cuda_dlls()

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

try:
    import numpy as np
    from faster_whisper import WhisperModel
except Exception as exc:  # pragma: no cover
    sys.stderr.write(
        "Missing Python packages for transcription. Install them with: "
        "python -m pip install faster-whisper numpy\n"
        f"Details: {exc}\n"
    )
    sys.exit(2)


def emit(kind, payload):
    sys.stdout.write("@@" + kind + " " + json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def read_wav(path):
    with wave.open(path, "rb") as wf:
        channels = wf.getnchannels()
        width = wf.getsampwidth()
        rate = wf.getframerate()
        frames = wf.readframes(wf.getnframes())
    if width != 2 or channels != 1 or rate != 16000:
        raise RuntimeError(
            f"Expected 16 kHz mono 16-bit audio, got {rate} Hz, {channels} channels, {width * 8}-bit"
        )
    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    return audio, len(audio) / float(rate)


def resolve_model(model, language):
    model = (model or "small").strip()
    lang = (language or "auto").strip()
    if lang in ("", "auto"):
        lang = None
    model_name = model
    if lang == "en" and model in ("tiny", "base", "small", "medium"):
        model_name = model + ".en"
    return model_name, model, lang


def load_model(model_name, device, compute_type):
    return WhisperModel(
        model_name,
        device=device,
        compute_type=compute_type,
        local_files_only=False,
        cpu_threads=max(4, min(8, os.cpu_count() or 4)),
        num_workers=1,
    )


def transcribe(model, audio, language, total_duration):
    segments_iter, info = model.transcribe(
        audio,
        language=language,
        task="transcribe",
        beam_size=5,
        best_of=5,
        patience=1.0,
        temperature=[0.0, 0.2, 0.4, 0.6, 0.8, 1.0],
        condition_on_previous_text=True,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={
            "threshold": 0.5,
            "min_speech_duration_ms": 200,
            "min_silence_duration_ms": 320,
            "speech_pad_ms": 180,
        },
    )
    words = []
    segments = []
    last_emit = 0.0
    for seg in segments_iter:
        seg_start = max(0.0, float(seg.start))
        seg_end = max(seg_start, float(seg.end))
        text = (seg.text or "").strip()
        seg_words = []
        for w in (seg.words or []):
            wt = (w.word or "").strip()
            if not wt:
                continue
            ws = max(0.0, float(w.start))
            we = max(ws, float(w.end))
            item = {
                "word": wt,
                "start": round(ws, 3),
                "end": round(we, 3),
                "prob": round(float(getattr(w, "probability", 0.0) or 0.0), 3),
            }
            words.append(item)
            seg_words.append(item)
        if text or seg_words:
            segments.append({
                "start": round(seg_start, 3),
                "end": round(seg_end, 3),
                "text": text or " ".join(w["word"] for w in seg_words),
            })
        now = time.time()
        if seg_end > 0 and (now - last_emit > 0.18 or not text):
            last_emit = now
            emit("PROGRESS", {
                "progress": round(min(0.99, max(0.0, seg_end / max(total_duration, 0.1))), 4),
                "text": text[:120],
            })

    # Keep words ordered and inside the media duration.
    words.sort(key=lambda w: (w["start"], w["end"]))
    segments.sort(key=lambda s: s["start"])
    return words, segments, info


def main():
    parser = argparse.ArgumentParser(description="ClawClip local transcription worker")
    parser.add_argument("audio", help="16 kHz mono WAV file")
    parser.add_argument("out", help="Output JSON file")
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default="auto")
    parser.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    args = parser.parse_args()

    started = time.time()
    audio, total_duration = read_wav(args.audio)
    if total_duration <= 0.05 or len(audio) == 0:
        raise RuntimeError("The audio track is empty or too short to transcribe.")

    model_name, base_model, language = resolve_model(args.model, args.language)
    emit("INFO", {"model": model_name, "requestedDevice": args.device, "duration": round(total_duration, 2)})

    attempts = []
    if args.device in ("auto", "cuda"):
        attempts.append(("cuda", "float16"))
    attempts.append(("cpu", "int8"))

    last_error = None
    result = None
    used_device = None
    used_model = None
    for device, compute_type in attempts:
        model = None
        try:
            emit("PROGRESS", {"progress": 0.0, "text": f"Loading {model_name} on {device.upper()}…"})
            t0 = time.time()
            try:
                model = load_model(model_name, device, compute_type)
            except Exception as load_exc:
                # An English-specific model may not exist for some sizes/network states; retry multilingual on CPU.
                if model_name.endswith(".en") and device == "cpu":
                    raise
                raise load_exc
            emit("INFO", {"loaded": device, "loadSeconds": round(time.time() - t0, 2)})
            words, segments, info = transcribe(model, audio, language, total_duration)
            result = (words, segments, info)
            used_device = device
            used_model = model_name
            break
        except Exception as exc:
            last_error = exc
            sys.stderr.write(f"[transcribe] {device} attempt failed: {exc}\n")
            emit("INFO", {"fallbackFrom": device, "reason": str(exc)[:240]})
            del model
            continue

    if result is None:
        raise RuntimeError(f"Transcription failed: {last_error}")

    words, segments, info = result
    detected_language = getattr(info, "language", None) or language or "en"
    payload = {
        "language": detected_language,
        "languageProbability": round(float(getattr(info, "language_probability", 0.0) or 0.0), 3),
        "duration": round(total_duration, 3),
        "model": used_model or model_name,
        "baseModel": base_model,
        "device": used_device,
        "elapsedSeconds": round(time.time() - started, 2),
        "text": " ".join(s["text"] for s in segments).strip(),
        "segments": segments,
        "words": words,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    tmp_out = args.out + ".tmp"
    with open(tmp_out, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False)
    os.replace(tmp_out, args.out)
    emit("PROGRESS", {"progress": 1.0, "text": "Finished"})
    emit("DONE", {"words": len(words), "segments": len(segments), "device": used_device})


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.stderr.write(str(exc) + "\n")
        traceback.print_exc(file=sys.stderr)
        sys.exit(1)
