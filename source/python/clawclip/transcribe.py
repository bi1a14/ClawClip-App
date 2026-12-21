"""Local speech-to-text with faster-whisper (word-level timestamps).

Nothing leaves the PC: the model runs on the local GPU (CUDA, when the NVIDIA
libraries are available) or falls back to CPU automatically. Models are read
from / downloaded to the standard Hugging Face cache (``~/.cache/huggingface``).

Command line (worker-compatible with the desktop app's transcription process)::

    python -m clawclip.transcribe audio16k.wav out.json --model small --language auto --device auto

Progress is emitted on stdout as ``@@PROGRESS {...}`` / ``@@INFO {...}`` /
``@@DONE {...}`` lines. For everyday use prefer :func:`transcribe_media`, which
extracts the audio for you with FFmpeg::

    from clawclip import transcribe_media

    transcript = transcribe_media("talk.mp4", model="small")
    print(transcript["language"], len(transcript["words"]))
"""

from __future__ import annotations

import glob
import json
import os
import shutil
import site
import sys
import tempfile
import time
import traceback
import wave
from typing import Any, Callable

from .util import find_tool

USAGE = "python -m clawclip.transcribe <audio16k.wav> <out.json> [--model small] [--language auto] [--device auto]"

_DLL_HANDLES: list[Any] | None = None
_RUNTIME_READY = False
np = None  # populated lazily by _ensure_runtime()
WhisperModel = None  # populated lazily by _ensure_runtime()


# --------------------------------------------------------------------------- #
# Runtime setup (CUDA DLLs + lazy imports)                                    #
# --------------------------------------------------------------------------- #


def _extra_site_dirs() -> list[str]:
    """Site-packages folders of Python installs on this PC (to borrow CUDA DLLs)."""
    dirs: list[str] = []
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
        for directory in glob.glob(pattern):
            if os.path.isdir(directory) and directory not in dirs:
                dirs.append(directory)
    return dirs


def _extra_cuda_dirs() -> list[str]:
    """Explicit CUDA DLL folders (``CLAWCLIP_CUDA_DIRS`` and the CUDA 12 toolkit)."""
    dirs: list[str] = []
    for directory in os.environ.get("CLAWCLIP_CUDA_DIRS", "").split(os.pathsep):
        if directory and os.path.isdir(directory) and directory not in dirs:
            dirs.append(directory)
    toolkit = os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"), "NVIDIA GPU Computing Toolkit", "CUDA")
    for directory in sorted(glob.glob(os.path.join(toolkit, "v12*", "bin"))):
        if os.path.isdir(directory) and directory not in dirs:
            dirs.append(directory)
    return dirs


def setup_cuda_dlls() -> list[Any]:
    """Make pip-installed CUDA/cuDNN DLLs visible to ctranslate2 on Windows."""
    dirs: list[str] = []
    candidates: list[str] = []
    try:
        candidates += list(site.getsitepackages())
    except Exception:
        pass
    try:
        candidates.append(site.getusersitepackages())
    except Exception:
        pass
    candidates += _extra_site_dirs()
    for site_dir in candidates:
        for pattern in (os.path.join("nvidia", "*", "bin"), "ctranslate2"):
            for directory in glob.glob(os.path.join(site_dir, pattern)):
                if os.path.isdir(directory) and directory not in dirs:
                    dirs.append(directory)
    for directory in _extra_cuda_dirs():
        if directory not in dirs:
            dirs.append(directory)
    handles: list[Any] = []
    for directory in dirs:
        try:
            if hasattr(os, "add_dll_directory"):
                handles.append(os.add_dll_directory(directory))
        except Exception:
            pass
    if dirs:
        os.environ["PATH"] = os.pathsep.join(dirs) + os.pathsep + os.environ.get("PATH", "")
    return handles  # keep alive for the lifetime of the process


def _ensure_runtime() -> None:
    global _DLL_HANDLES, _RUNTIME_READY, np, WhisperModel
    if _RUNTIME_READY:
        return
    _DLL_HANDLES = setup_cuda_dlls()
    try:
        import numpy as _np
        from faster_whisper import WhisperModel as _WhisperModel
    except Exception as exc:  # pragma: no cover - depends on the environment
        raise RuntimeError(
            "Missing Python packages for transcription. Install them with: "
            "python -m pip install faster-whisper numpy\n"
            f"Details: {exc}"
        ) from exc
    np = _np
    WhisperModel = _WhisperModel
    _RUNTIME_READY = True


# --------------------------------------------------------------------------- #
# Audio + model helpers                                                       #
# --------------------------------------------------------------------------- #


def read_wav(path: str):
    """Read a 16 kHz mono 16-bit WAV file into (float32 numpy array, seconds)."""
    _ensure_runtime()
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


def resolve_model(model: str | None, language: str | None) -> tuple[str, str, str | None]:
    """Pick the model name (``small`` + ``en`` -> ``small.en``) and language code."""
    model = (model or "small").strip()
    lang = (language or "auto").strip()
    if lang in ("", "auto"):
        lang = None
    model_name = model
    if lang == "en" and model in ("tiny", "base", "small", "medium"):
        model_name = model + ".en"
    return model_name, model, lang


def _load_model(model_name: str, device: str, compute_type: str):
    return WhisperModel(
        model_name,
        device=device,
        compute_type=compute_type,
        local_files_only=False,
        cpu_threads=max(4, min(8, os.cpu_count() or 4)),
        num_workers=1,
    )


def _run_transcribe(model, audio, language: str | None, total_duration: float, emit) -> tuple[list, list, Any]:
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
    words: list[dict[str, Any]] = []
    segments: list[dict[str, Any]] = []
    last_emit = 0.0
    for seg in segments_iter:
        seg_start = max(0.0, float(seg.start))
        seg_end = max(seg_start, float(seg.end))
        text = (seg.text or "").strip()
        seg_words = []
        for w in seg.words or []:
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
            segments.append(
                {
                    "start": round(seg_start, 3),
                    "end": round(seg_end, 3),
                    "text": text or " ".join(w["word"] for w in seg_words),
                }
            )
        now = time.time()
        if seg_end > 0 and (now - last_emit > 0.18 or not text):
            last_emit = now
            emit(
                "PROGRESS",
                {
                    "progress": round(min(0.99, max(0.0, seg_end / max(total_duration, 0.1))), 4),
                    "text": text[:120],
                },
            )
    words.sort(key=lambda w: (w["start"], w["end"]))
    segments.sort(key=lambda s: s["start"])
    return words, segments, info


# --------------------------------------------------------------------------- #
# Public API                                                                  #
# --------------------------------------------------------------------------- #


def transcribe_wav(
    wav_path: str,
    *,
    model: str = "small",
    language: str = "auto",
    device: str = "auto",
    progress: Callable[[float, str], None] | None = None,
    on_event: Callable[[str, dict], None] | None = None,
) -> dict[str, Any]:
    """Transcribe a 16 kHz mono 16-bit WAV file into word-level timestamps.

    Returns a dict with ``language``, ``languageProbability``, ``duration``,
    ``model``, ``baseModel``, ``device`` (``"cuda"`` or ``"cpu"``),
    ``elapsedSeconds``, ``text``, ``segments`` and ``words``
    (``[{"word", "start", "end", "prob"}, ...]``, times in seconds).
    """
    _ensure_runtime()
    started = time.time()

    def emit(kind: str, payload: dict) -> None:
        if on_event:
            on_event(kind, payload)
        if kind == "PROGRESS" and progress:
            progress(float(payload.get("progress", 0.0)), str(payload.get("text", "")))

    audio, total_duration = read_wav(wav_path)
    if total_duration <= 0.05 or len(audio) == 0:
        raise RuntimeError("The audio track is empty or too short to transcribe.")

    model_name, base_model, lang = resolve_model(model, language)
    emit("INFO", {"model": model_name, "requestedDevice": device, "duration": round(total_duration, 2)})

    attempts: list[tuple[str, str]] = []
    if device in ("auto", "cuda"):
        attempts.append(("cuda", "float16"))
    attempts.append(("cpu", "int8"))

    last_error: Exception | None = None
    result = None
    used_device = None
    used_model = None
    for device_name, compute_type in attempts:
        whisper = None
        try:
            emit("PROGRESS", {"progress": 0.0, "text": f"Loading {model_name} on {device_name.upper()}…"})
            t0 = time.time()
            whisper = _load_model(model_name, device_name, compute_type)
            emit("INFO", {"loaded": device_name, "loadSeconds": round(time.time() - t0, 2)})
            words, segments, info = _run_transcribe(whisper, audio, lang, total_duration, emit)
            result = (words, segments, info)
            used_device = device_name
            used_model = model_name
            break
        except Exception as exc:  # noqa: BLE001 - CUDA is optional; CPU is the fallback
            last_error = exc
            sys.stderr.write(f"[transcribe] {device_name} attempt failed: {exc}\n")
            emit("INFO", {"fallbackFrom": device_name, "reason": str(exc)[:240]})
            whisper = None
            continue
    if result is None:
        raise RuntimeError(f"Transcription failed: {last_error}")

    words, segments, info = result
    detected_language = getattr(info, "language", None) or lang or "en"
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
    emit("PROGRESS", {"progress": 1.0, "text": "Finished"})
    emit("DONE", {"words": len(words), "segments": len(segments), "device": used_device})
    return payload


def write_transcript_json(path: str, payload: dict[str, Any]) -> None:
    """Atomically write a transcript payload as JSON (UTF-8)."""
    directory = os.path.dirname(os.path.abspath(path))
    if directory:
        os.makedirs(directory, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False)
    os.replace(tmp, path)


def transcribe_media(
    media_path: str,
    out_json: str | None = None,
    *,
    model: str = "small",
    language: str = "auto",
    device: str = "auto",
    ffmpeg: str | None = None,
    progress: Callable[[float, str], None] | None = None,
    on_event: Callable[[str, dict], None] | None = None,
) -> dict[str, Any]:
    """Transcribe any audio/video file: extracts 16 kHz mono audio, then runs faster-whisper.

    ``progress(fraction, text)`` is called as segments come in. When ``out_json``
    is given the transcript is also written there.
    """
    from .media import extract_audio

    suffix = os.path.splitext(str(media_path))[1].lower()
    temp_dir = None
    wav_path = str(media_path)
    try:
        if suffix != ".wav":
            temp_dir = tempfile.mkdtemp(prefix="clawclip-audio-")
            wav_path = os.path.join(temp_dir, "audio16k.wav")
            extract_audio(str(media_path), wav_path, ffmpeg=ffmpeg or find_tool("CLAWCLIP_FFMPEG", "ffmpeg"))
        transcript = transcribe_wav(
            wav_path, model=model, language=language, device=device, progress=progress, on_event=on_event
        )
    finally:
        if temp_dir:
            shutil.rmtree(temp_dir, ignore_errors=True)
    if out_json:
        write_transcript_json(out_json, transcript)
    return transcript


# --------------------------------------------------------------------------- #
# CLI (worker protocol)                                                       #
# --------------------------------------------------------------------------- #


def _emit_line(kind: str, payload: dict) -> None:
    sys.stdout.write("@@" + kind + " " + json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main(argv: list[str] | None = None) -> int:
    import argparse

    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    parser = argparse.ArgumentParser(
        prog="python -m clawclip.transcribe", description="ClawClip local transcription worker (faster-whisper)"
    )
    parser.add_argument("audio", help="16 kHz mono WAV file")
    parser.add_argument("out", help="Output JSON file")
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default="auto")
    parser.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    args = parser.parse_args(argv)
    try:
        transcript = transcribe_wav(
            args.audio, model=args.model, language=args.language, device=args.device, on_event=_emit_line
        )
        write_transcript_json(args.out, transcript)
        return 0
    except Exception as exc:  # noqa: BLE001 - CLI boundary
        sys.stderr.write(str(exc) + "\n")
        traceback.print_exc(file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
