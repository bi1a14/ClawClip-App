import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

/**
 * Every child process (ffmpeg, ffprobe, yt-dlp, python) started through this
 * module is tracked so the host app can stop them all cleanly on quit.
 */
const activeChildren = new Set();

export function trackChild(child) {
  if (!child) return child;
  activeChildren.add(child);
  child.once('close', () => activeChildren.delete(child));
  child.once('error', () => activeChildren.delete(child));
  return child;
}

/** Kill every tracked child process immediately (used when the desktop app quits). */
export function killAllChildren() {
  for (const child of [...activeChildren]) {
    try {
      child.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
  activeChildren.clear();
}

export function activeChildCount() {
  return activeChildren.size;
}

export function newId(length = 10) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, digits = 2) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function safeUnlink(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    /* ignore */
  }
}

export function safeRmDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

export function writeJsonAtomic(file, data) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function isValidId(id) {
  return typeof id === 'string' && /^[a-z0-9]{4,40}$/i.test(id);
}

/** Run a binary and resolve with stdout/stderr. Rejects with a useful Error on failure. */
export function runProcess(cmd, args, options = {}) {
  const {
    cwd,
    env,
    timeout = 0,
    maxBuffer = 32 * 1024 * 1024,
    onStdout,
    onStderr,
    stdin,
  } = options;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd,
        env: env ? { ...process.env, ...env } : process.env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(err);
      return;
    }
    trackChild(child);
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;
    let timer = null;

    if (timeout > 0) {
      timer = setTimeout(() => {
        if (settled) return;
        try {
          child.kill('SIGKILL');
        } catch {
          /* ignore */
        }
        settled = true;
        reject(new Error(`Process timed out after ${Math.round(timeout / 1000)}s: ${cmd}`));
      }, timeout);
    }

    child.stdout.on('data', (chunk) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes <= maxBuffer) stdout += chunk.toString('utf8');
      if (onStdout) onStdout(chunk.toString('utf8'));
    });
    child.stderr.on('data', (chunk) => {
      stderrBytes += chunk.length;
      if (stderrBytes <= maxBuffer) stderr += chunk.toString('utf8');
      if (onStderr) onStderr(chunk.toString('utf8'));
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (err && err.code === 'ENOENT') {
        reject(new Error(`Could not find "${cmd}". Make sure it is installed and on your PATH.`));
      } else reject(err);
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });

    if (stdin !== undefined && stdin !== null) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

/** Spawn a command and reject when the exit code is non-zero. */
export async function execChecked(cmd, args, options = {}) {
  const result = await runProcess(cmd, args, options);
  if (result.code !== 0) {
    const tail = (result.stderr || result.stdout || '').trim().split(/\r?\n/).slice(-8).join('\n');
    const err = new Error(tail || `${cmd} exited with code ${result.code}`);
    err.code = result.code;
    err.stderr = result.stderr;
    err.stdout = result.stdout;
    throw err;
  }
  return result;
}

export function tailLines(text, count = 5) {
  return String(text || '').trim().split(/\r?\n/).filter(Boolean).slice(-count).join('\n');
}

export function friendlyError(err) {
  const raw = String(err?.message || err || 'Something went wrong');
  if (/ENOENT|Could not find/.test(raw)) return raw;
  if (/ffprobe|Invalid data found|moov atom not found|could not find codec/i.test(raw)) {
    return 'That file could not be read as a video. Try an MP4, MOV, WebM or MKV file.';
  }
  return raw.length > 400 ? raw.slice(0, 400) + '…' : raw;
}
