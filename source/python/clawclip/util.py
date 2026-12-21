"""Small runtime helpers shared by the ClawClip Python modules."""

from __future__ import annotations

import os
import secrets
import subprocess
import time
from dataclasses import dataclass
from datetime import datetime, timezone

_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"


def new_id(length: int = 10) -> str:
    """Random lowercase alphanumeric id (same alphabet as the app's ``newId``)."""
    return "".join(secrets.choice(_ID_ALPHABET) for _ in range(length))


def now_iso() -> str:
    """UTC timestamp like JavaScript's ``new Date().toISOString()``."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def find_tool(env_var: str, default: str) -> str:
    """Resolve an external tool: ``$<env_var>`` wins, otherwise the name on PATH."""
    return os.environ.get(env_var) or default


@dataclass
class ProcessResult:
    returncode: int
    stdout: str
    stderr: str


def run_process(
    args: list[str],
    *,
    timeout: float | None = None,
    cwd: str | None = None,
    env: dict[str, str] | None = None,
    on_stdout=None,
    on_stderr=None,
    line_mode: bool = False,
) -> ProcessResult:
    """Run a command and capture its output.

    Raises :class:`FileNotFoundError` when the executable is missing and
    :class:`TimeoutError` when it runs longer than ``timeout`` seconds.
    ``on_stdout`` / ``on_stderr`` receive decoded text chunks (or complete lines
    when ``line_mode=True``).
    """
    merged_env = None
    if env:
        merged_env = {**os.environ, **env}
    if line_mode:
        proc = subprocess.Popen(
            args,
            cwd=cwd,
            env=merged_env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0,
        )
        assert proc.stdout is not None and proc.stderr is not None
        import threading

        out_chunks: list[str] = []
        err_chunks: list[str] = []

        def pump(stream, sink, callback):
            for raw in iter(stream.readline, b""):
                text = raw.decode("utf-8", errors="replace")
                sink.append(text)
                if callback:
                    callback(text)

        threads = [
            threading.Thread(target=pump, args=(proc.stdout, out_chunks, on_stdout), daemon=True),
            threading.Thread(target=pump, args=(proc.stderr, err_chunks, on_stderr), daemon=True),
        ]
        for thread in threads:
            thread.start()
        deadline = time.monotonic() + timeout if timeout else None
        while proc.poll() is None:
            if deadline and time.monotonic() > deadline:
                proc.kill()
                raise TimeoutError(f"Process timed out after {round(timeout)}s: {args[0]}")
            time.sleep(0.02)
        for thread in threads:
            thread.join(timeout=1.0)
        return ProcessResult(proc.returncode, "".join(out_chunks), "".join(err_chunks))

    try:
        completed = subprocess.run(
            args,
            cwd=cwd,
            env=merged_env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as exc:
        raise TimeoutError(f"Process timed out after {round(timeout)}s: {args[0]}") from exc
    stdout = (completed.stdout or b"").decode("utf-8", errors="replace")
    stderr = (completed.stderr or b"").decode("utf-8", errors="replace")
    if on_stdout and stdout:
        on_stdout(stdout)
    if on_stderr and stderr:
        on_stderr(stderr)
    return ProcessResult(completed.returncode, stdout, stderr)


def last_lines(text: str, count: int = 6) -> str:
    lines = [line for line in str(text or "").splitlines() if line.strip()]
    return "\n".join(lines[-count:])


def friendly_error(message: object) -> str:
    """Same wording the ClawClip server uses for the common failure cases."""
    raw = str(message or "Something went wrong")
    if "No such file or directory" in raw or "WinError 2" in raw or "not found" in raw.lower():
        return raw
    if any(key in raw.lower() for key in ("ffprobe", "invalid data found", "moov atom not found", "could not find codec")):
        return "That file could not be read as a video. Try an MP4, MOV, WebM or MKV file."
    return raw if len(raw) <= 400 else raw[:400] + "…"
