#!/usr/bin/env node
/**
 * Prepares the third-party tools that ship inside the ClawClip desktop app:
 *
 *   vendor/win32-x64/ffmpeg.exe    FFmpeg (Gyan "essentials" build, GPL)
 *   vendor/win32-x64/ffprobe.exe   FFprobe (same build)
 *   vendor/win32-x64/yt-dlp.exe    yt-dlp standalone (for link imports)
 *   vendor/python/                 Python 3.12 embeddable + faster-whisper + numpy
 *
 * Usage (from source/desktop):
 *   node scripts/prepare-vendor.mjs           build vendor/ (downloads only what is missing)
 *   node scripts/prepare-vendor.mjs --check   verify vendor/ is ready for packaging
 *   node scripts/prepare-vendor.mjs --force   rebuild vendor/ from scratch
 *
 * Environment:
 *   CLAWCLIP_VENDOR_CACHE   folder for downloaded archives
 *                           (default: <system temp>/clawclip-vendor-cache)
 *   PYTHON                  Python 3.12 with pip used to populate the embedded
 *                           runtime's site-packages (default: "python")
 *
 * You only need to run this when rebuilding the installer from source; the
 * release installers already contain everything. Nothing here is required to
 * simply run the web app from source/app.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const VENDOR_DIR = path.join(DESKTOP_DIR, 'vendor');
const BIN_DIR = path.join(VENDOR_DIR, 'win32-x64');
const PY_DIR = path.join(VENDOR_DIR, 'python');
const PY_SITE = path.join(PY_DIR, 'Lib', 'site-packages');
const CACHE_DIR = process.env.CLAWCLIP_VENDOR_CACHE || path.join(os.tmpdir(), 'clawclip-vendor-cache');
const PYTHON = process.env.PYTHON || 'python';

const FFMPEG_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
const PYTHON_EMBED_URL = 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip';
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';

// Versions tested with ClawClip 1.0.0. faster-whisper needs ctranslate2 + numpy;
// PyAV, onnxruntime (VAD) and tokenizers come along as dependencies.
const PIP_PACKAGES = [
  'faster-whisper==1.2.1',
  'ctranslate2==4.9.0',
  'onnxruntime==1.32.0',
  'tokenizers==0.23.3',
  'huggingface_hub==2.4.0',
  'numpy==2.5.4',
  'av==19.0.2',
];

const args = new Set(process.argv.slice(2));
const CHECK_ONLY = args.has('--check');
const FORCE = args.has('--force');

function log(msg) {
  console.log(`[vendor] ${msg}`);
}

function fail(msg) {
  console.error(`[vendor] ERROR: ${msg}`);
  process.exit(1);
}

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function run(cmd, cmdArgs, options = {}) {
  const res = spawnSync(cmd, cmdArgs, { encoding: 'utf8', ...options });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error,
  };
}

function checkVendor() {
  const problems = [];
  for (const file of ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe']) {
    const p = path.join(BIN_DIR, file);
    if (!fs.existsSync(p) || fs.statSync(p).size < 1024) problems.push(`missing ${path.relative(DESKTOP_DIR, p)}`);
  }
  const py = path.join(PY_DIR, 'python.exe');
  if (!fs.existsSync(py)) problems.push(`missing ${path.relative(DESKTOP_DIR, py)}`);
  for (const mod of ['faster_whisper', 'numpy', 'ctranslate2', 'onnxruntime', 'av']) {
    const p = path.join(PY_SITE, mod);
    if (!fs.existsSync(p)) problems.push(`missing Python package "${mod}" in vendor/python/Lib/site-packages`);
  }
  return problems;
}

function printStatus() {
  const problems = checkVendor();
  if (problems.length) {
    for (const p of problems) log(`not ready: ${p}`);
    return false;
  }
  const parts = ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe'].map((f) => `${f} ${mb(fs.statSync(path.join(BIN_DIR, f)).size)}`);
  log(`vendor/ is ready: ${parts.join(', ')}, embedded Python ${mb(dirSize(PY_DIR))}`);
  return true;
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(p);
    else if (entry.isFile()) total += fs.statSync(p).size;
  }
  return total;
}

function download(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) {
    log(`using cached ${path.basename(dest)} (${mb(fs.statSync(dest).size)})`);
    return;
  }
  log(`downloading ${url}`);
  const res = spawnSync('curl.exe', ['-fSL', '--retry', '3', '--retry-delay', '2', '-o', dest, url], { stdio: 'inherit' });
  if (res.status !== 0) {
    try {
      fs.rmSync(dest, { force: true });
    } catch {
      /* ignore */
    }
    fail(`download failed (${url}). Check your internet connection and run again.`);
  }
  log(`saved ${path.basename(dest)} (${mb(fs.statSync(dest).size)})`);
}

function extractZip(zipFile, destDir) {
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  // Windows 10+ ships bsdtar, which extracts zip archives quickly.
  const res = run('tar.exe', ['-xf', zipFile, '-C', destDir]);
  if (res.status !== 0) {
    fail(`could not extract ${path.basename(zipFile)}: ${(res.stderr || res.error?.message || '').trim()}`);
  }
}

function findFile(root, name) {
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(p);
      else if (entry.name.toLowerCase() === name.toLowerCase()) return p;
    }
  }
  return null;
}

function buildBinaries() {
  fs.mkdirSync(BIN_DIR, { recursive: true });

  if (FORCE || !fs.existsSync(path.join(BIN_DIR, 'ffmpeg.exe')) || !fs.existsSync(path.join(BIN_DIR, 'ffprobe.exe'))) {
    const zip = path.join(CACHE_DIR, 'ffmpeg-essentials.zip');
    download(FFMPEG_URL, zip);
    const tmp = path.join(CACHE_DIR, 'ffmpeg-extract');
    log('extracting ffmpeg.exe and ffprobe.exe');
    extractZip(zip, tmp);
    for (const name of ['ffmpeg.exe', 'ffprobe.exe']) {
      const found = findFile(tmp, name);
      if (!found) fail(`${name} was not found inside ${path.basename(zip)}`);
      fs.copyFileSync(found, path.join(BIN_DIR, name));
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  } else {
    log('ffmpeg.exe + ffprobe.exe already present');
  }

  const yt = path.join(BIN_DIR, 'yt-dlp.exe');
  if (FORCE || !fs.existsSync(yt)) {
    const cacheFile = path.join(CACHE_DIR, 'yt-dlp.exe');
    download(YTDLP_URL, cacheFile);
    fs.copyFileSync(cacheFile, yt);
  } else {
    log('yt-dlp.exe already present');
  }
}

function buildPython() {
  if (FORCE || !fs.existsSync(path.join(PY_DIR, 'python.exe'))) {
    const zip = path.join(CACHE_DIR, 'python-3.12.10-embed-amd64.zip');
    download(PYTHON_EMBED_URL, zip);
    log('extracting embedded Python 3.12');
    extractZip(zip, PY_DIR);

    // The embeddable distribution disables site-packages by default; turn it on
    // so Lib\site-packages is importable.
    const pth = fs.readdirSync(PY_DIR).find((f) => f.endsWith('._pth'));
    if (!pth) fail('python3xx._pth not found in the embedded Python zip');
    const pthFile = path.join(PY_DIR, pth);
    const patched = fs
      .readFileSync(pthFile, 'utf8')
      .split(/\r?\n/)
      .map((line) => (line.trim() === '#import site' ? 'import site' : line))
      .join('\r\n');
    fs.writeFileSync(pthFile, patched);
  } else {
    log('embedded Python already present');
  }

  const haveAll = PIP_PACKAGES.every((spec) => {
    const name = spec.split('==')[0].toLowerCase().replace(/-/g, '_');
    return fs.existsSync(path.join(PY_SITE, name));
  });
  if (!FORCE && haveAll) {
    log('embedded Python packages already present');
    return;
  }

  log(`installing Python packages into vendor/python/Lib/site-packages (${PIP_PACKAGES.join(', ')})`);
  fs.mkdirSync(PY_SITE, { recursive: true });
  const pipArgs = [
    '-m', 'pip', 'install',
    '--disable-pip-version-check', '--no-warn-script-location',
    '--upgrade', '--only-binary=:all:',
    '--platform', 'win_amd64', '--python-version', '3.12', '--implementation', 'cp', '--abi', 'cp312',
    '--target', PY_SITE,
    ...PIP_PACKAGES,
  ];
  const res = spawnSync(PYTHON, pipArgs, { stdio: 'inherit' });
  if (res.status !== 0) fail('pip install into vendor/python failed (is Python 3.12 with pip installed and on PATH?)');

  // Keep only importable packages + metadata; scripts/bin junk is not needed.
  for (const junk of ['bin', 'Scripts', '__pycache__']) {
    fs.rmSync(path.join(PY_SITE, junk), { recursive: true, force: true });
  }
}

function verify() {
  const checks = [
    [path.join(BIN_DIR, 'ffmpeg.exe'), ['-hide_banner', '-version']],
    [path.join(BIN_DIR, 'ffprobe.exe'), ['-hide_banner', '-version']],
    [path.join(BIN_DIR, 'yt-dlp.exe'), ['--version']],
    [
      path.join(PY_DIR, 'python.exe'),
      ['-c', 'import faster_whisper, numpy, ctranslate2, onnxruntime, av; print("faster-whisper", faster_whisper.__version__, "| numpy", numpy.__version__, "| ctranslate2", ctranslate2.__version__)'],
    ],
  ];
  const versions = {};
  for (const [exe, exeArgs] of checks) {
    const res = run(exe, exeArgs, { timeout: 60000 });
    const first = (res.stdout || res.stderr || '').trim().split(/\r?\n/)[0];
    if (res.status !== 0) fail(`${path.basename(exe)} failed its self-check:\n${res.stderr || res.stdout}`);
    log(`${path.basename(exe)} -> ${first}`);
    versions[path.basename(exe)] = first;
  }
  fs.writeFileSync(
    path.join(VENDOR_DIR, 'VERSIONS.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), checks: versions, pythonPackages: PIP_PACKAGES }, null, 2)
  );
}

if (CHECK_ONLY) {
  if (!printStatus()) {
    fail('vendor/ is incomplete. Run "npm run vendor:build" first.');
  }
  process.exit(0);
}

log(`cache folder: ${CACHE_DIR}`);
log('1/3 FFmpeg + yt-dlp');
buildBinaries();
log('2/3 embedded Python + faster-whisper');
buildPython();
log('3/3 self-check');
verify();
if (!printStatus()) fail('vendor/ is still incomplete after building.');
log('done');
