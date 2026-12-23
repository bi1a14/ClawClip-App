import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { BINARIES, DATA_DIR, MEDIA_DIR, ROOT_DIR } from './config.js';
import { runProcess, readJson } from './utils.js';

let cached = null;
let pending = null;

function parseVersionFirstLine(text, regex) {
  const m = String(text || '').match(regex);
  return m ? m[1] : '';
}

async function probeFfmpeg() {
  try {
    const r = await runProcess(BINARIES.ffmpeg, ['-version'], { timeout: 15000 });
    if (r.code !== 0) return { ok: false, version: null, error: 'ffmpeg returned an error' };
    const first = r.stdout.split(/\r?\n/)[0] || '';
    return { ok: true, version: parseVersionFirstLine(first, /ffmpeg version (\S+)/i) || first.slice(0, 32) };
  } catch (err) {
    return { ok: false, version: null, error: err.message };
  }
}

async function probeFfprobe() {
  try {
    const r = await runProcess(BINARIES.ffprobe, ['-version'], { timeout: 15000 });
    if (r.code !== 0) return { ok: false, version: null };
    const first = r.stdout.split(/\r?\n/)[0] || '';
    return { ok: true, version: parseVersionFirstLine(first, /ffprobe version (\S+)/i) || '' };
  } catch (err) {
    return { ok: false, version: null, error: err.message };
  }
}

async function probeYtdlp() {
  try {
    const r = await runProcess(BINARIES.ytdlp, ['--version'], { timeout: 20000 });
    if (r.code !== 0) return { ok: false, version: null, error: (r.stderr || '').trim().slice(0, 200) };
    return { ok: true, version: (r.stdout || '').trim().split(/\r?\n/)[0] || '' };
  } catch (err) {
    return { ok: false, version: null, error: err.message };
  }
}

async function probePython() {
  const code = [
    'import json',
    'info = {}',
    'try:',
    '    import faster_whisper; info["faster_whisper"] = getattr(faster_whisper, "__version__", "ok")',
    'except Exception as e: info["faster_whisper"] = None',
    'try:',
    '    import ctranslate2; info["cuda_devices"] = int(ctranslate2.get_cuda_device_count())',
    'except Exception: info["cuda_devices"] = 0',
    'try:',
    '    import numpy; info["numpy"] = getattr(numpy, "__version__", "ok")',
    'except Exception: info["numpy"] = None',
    'print(json.dumps(info))',
  ].join('\n');
  try {
    const r = await runProcess(BINARIES.python, ['-c', code], { timeout: 30000 });
    if (r.code !== 0) return { ok: false, error: (r.stderr || '').trim().slice(0, 240) };
    const lines = r.stdout.trim().split(/\r?\n/);
    const data = JSON.parse(lines[lines.length - 1] || '{}');
    return {
      ok: Boolean(data.faster_whisper && data.numpy),
      fasterWhisper: data.faster_whisper || null,
      numpy: data.numpy || null,
      cudaDevices: Number(data.cuda_devices) || 0,
    };
  } catch (err) {
    return { ok: false, error: err.message, cudaDevices: 0 };
  }
}

async function probeNvenc(ffmpegOk) {
  if (!ffmpegOk) return false;
  try {
    const r = await runProcess(
      BINARIES.ffmpeg,
      [
        '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=black:s=256x256:r=25:d=0.2',
        '-c:v', 'h264_nvenc', '-pix_fmt', 'yuv420p',
        '-f', 'null', '-',
      ],
      { timeout: 20000 }
    );
    return r.code === 0;
  } catch {
    return false;
  }
}

function findCachedModels() {
  const dirs = [];
  if (process.env.HUGGINGFACE_HUB_CACHE) dirs.push(process.env.HUGGINGFACE_HUB_CACHE);
  if (process.env.HF_HOME) dirs.push(path.join(process.env.HF_HOME, 'hub'));
  dirs.push(path.join(os.homedir(), '.cache', 'huggingface', 'hub'));
  const names = new Set();
  for (const dir of dirs) {
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const m = entry.name.match(/^models--Systran--faster-whisper-(.+)$/);
        if (!m) continue;
        const snapshots = path.join(dir, entry.name, 'snapshots');
        try {
          if (fs.readdirSync(snapshots).length > 0) names.add(m[1]);
        } catch {
          /* no snapshot yet */
        }
      }
    } catch {
      /* cache dir does not exist */
    }
  }
  return [...names].sort();
}

async function runProbes() {
  const [ffmpeg, ffprobe, ytdlp, python] = await Promise.all([
    probeFfmpeg(),
    probeFfprobe(),
    probeYtdlp(),
    probePython(),
  ]);
  const nvenc = await probeNvenc(ffmpeg.ok);
  const pkg = readJson(path.join(ROOT_DIR, 'package.json'), {}) || {};
  const cachedModels = findCachedModels();
  return {
    app: { version: pkg.version || '1.0.1' },
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    ffmpeg,
    ffprobe,
    ytdlp,
    python: {
      ok: Boolean(python.ok),
      fasterWhisper: python.fasterWhisper || null,
      numpy: python.numpy || null,
      cudaDevices: python.cudaDevices || 0,
      error: python.error || null,
    },
    whisper: {
      ok: Boolean(python.ok),
      engine: 'faster-whisper',
      device: python.cudaDevices > 0 ? 'cuda' : 'cpu',
      cudaDevices: python.cudaDevices || 0,
      cachedModels,
    },
    render: {
      nvenc,
      defaultEncoder: nvenc ? 'nvenc' : 'x264',
    },
    paths: {
      dataDir: DATA_DIR,
      mediaDir: MEDIA_DIR,
    },
  };
}

export async function getCapabilities(refresh = false) {
  if (cached && !refresh) return cached;
  if (pending && !refresh) return pending;
  pending = runProbes()
    .then((caps) => {
      cached = caps;
      pending = null;
      return caps;
    })
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
}

export function getCachedCapabilities() {
  return cached;
}
