import fs from 'node:fs';
import path from 'node:path';
import {
  DATA_DIR,
  TMP_DIR,
  MEDIA_DIR,
  DEMO_VIDEO,
  BINARIES,
  ensureDataDirs,
} from './config.js';
import {
  getProject,
  saveProject,
  updateProject,
  deleteProject as removeProject,
  listProjects,
  loadSettings,
  idleExport,
  RENDER_FIELDS,
  projectMediaDir,
  ensureProjectMediaDir,
} from './store.js';
import {
  probeVideo,
  makeThumbnail,
  extractAudio,
  computeWaveform,
} from './media.js';
import { transcribeAudio } from './transcribe.js';
import { generateClips, createDefaultClip } from './clipfinder.js';
import { ASPECTS, CAPTION_PRESETS, EFFECTS, clamp, round, WATERMARK_DEFAULT } from '../shared/captions.js';
import {
  assetKind,
  isImageAsset,
  normalizeEffect,
  safeAssetName,
  sanitizeTexts,
  sanitizeBroll,
  sanitizeWatermark,
  assetsDir,
  assetPath,
  assetExists,
} from './overlays.js';
import {
  newId,
  ensureDir,
  safeRmDir,
  safeUnlink,
  readJson,
  runProcess,
  friendlyError,
  tailLines,
  isValidId,
} from './utils.js';

const busy = new Map(); // projectId -> 'downloading' | 'preparing'

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function now() {
  return new Date().toISOString();
}

function cleanProjectName(name, fallback = 'Untitled project') {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return n || fallback;
}

function nameFromFilename(filename) {
  const base = path.basename(String(filename || 'video')).replace(/\.[^.]+$/, '');
  const pretty = base.replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleanProjectName(pretty, 'New project').slice(0, 70);
}

function baseProject(id, name, overrides = {}) {
  const ts = now();
  return {
    id,
    name: cleanProjectName(name),
    createdAt: ts,
    updatedAt: ts,
    stage: 'preparing',
    progress: 0,
    error: null,
    autoClip: true,
    source: null,
    sourceUrl: null,
    thumb: null,
    thumbVer: null,
    waveform: [],
    language: null,
    transcript: null,
    clips: [],
    watermark: { ...WATERMARK_DEFAULT },
    timing: null,
    lastCleanup: null,
    ...overrides,
  };
}

export function publicSummary(project) {
  const clips = Array.isArray(project.clips) ? project.clips : [];
  return {
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    stage: project.stage,
    progress: project.progress || 0,
    error: project.error || null,
    autoClip: project.autoClip,
    sourceUrl: project.sourceUrl || null,
    source: project.source
      ? {
          originalName: project.source.originalName || null,
          duration: project.source.duration || 0,
          width: project.source.width || 0,
          height: project.source.height || 0,
          hasAudio: Boolean(project.source.hasAudio),
          size: project.source.size || 0,
        }
      : null,
    thumbUrl: project.thumb ? `/media/${project.id}/${project.thumb}?v=${project.thumbVer || '1'}` : null,
    clipCount: clips.length,
    exportedCount: clips.filter((c) => c.export?.status === 'done' && !c.export?.stale).length,
    renderingCount: clips.filter((c) => c.export?.status === 'queued' || c.export?.status === 'rendering').length,
  };
}

export function listProjectSummaries() {
  return listProjects().map(publicSummary);
}

export function getFullProject(id) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  return project;
}

function sourceFilePath(project, file = null) {
  return path.join(projectMediaDir(project.id), file || project.source?.file || '');
}

function setProjectState(id, patch) {
  return updateProject(id, (p) => {
    Object.assign(p, patch);
    return true;
  });
}

function resetExportsOnClips(project) {
  for (const clip of project.clips || []) clip.export = idleExport();
}

/* ------------------------------------------------------------------ */
/* Creating projects                                                   */
/* ------------------------------------------------------------------ */

export async function createProjectFromUpload(tempFile, originalName, options = {}) {
  ensureDataDirs();
  const id = newId(10);
  const dir = ensureProjectMediaDir(id);
  const extMatch = String(originalName || '').toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  const ext = extMatch ? `.${extMatch[1]}` : '.mp4';
  const destName = `source${ext}`;
  fs.renameSync(tempFile, path.join(dir, destName));
  let meta;
  try {
    meta = await probeVideo(path.join(dir, destName));
  } catch (err) {
    safeRmDir(dir);
    throw err;
  }
  const project = baseProject(id, options.name || nameFromFilename(originalName), {
    autoClip: options.autoClip !== false && options.autoClip !== 'false',
    source: {
      file: destName,
      originalName: String(originalName || destName),
      ...meta,
    },
  });
  saveProject(project);
  kickoffPrepare(id);
  return project;
}

export async function createProjectFromUrl(rawUrl, options = {}) {
  ensureDataDirs();
  let url;
  try {
    url = new URL(String(rawUrl || '').trim());
  } catch {
    throw httpError(400, 'That does not look like a valid link.');
  }
  if (!/^https?:$/.test(url.protocol)) throw httpError(400, 'Only http and https links are supported.');
  if (String(rawUrl).length > 2048) throw httpError(400, 'That link is too long.');
  const id = newId(10);
  ensureProjectMediaDir(id);
  const project = baseProject(id, options.name || 'Imported video', {
    autoClip: options.autoClip !== false && options.autoClip !== 'false',
    stage: 'downloading',
    progress: 0,
    sourceUrl: url.toString(),
    source: null,
  });
  saveProject(project);
  kickoffDownload(id, url.toString());
  return project;
}

export async function createDemoProject() {
  ensureDataDirs();
  if (!fs.existsSync(DEMO_VIDEO)) throw httpError(500, 'The demo video is missing from the app assets.');
  const id = newId(10);
  const dir = ensureProjectMediaDir(id);
  fs.copyFileSync(DEMO_VIDEO, path.join(dir, 'source.mp4'));
  const meta = await probeVideo(path.join(dir, 'source.mp4'));
  const project = baseProject(id, 'Demo · Why clips go viral', {
    autoClip: true,
    source: {
      file: 'source.mp4',
      originalName: 'clawclip-demo.mp4',
      ...meta,
    },
  });
  saveProject(project);
  kickoffPrepare(id);
  return project;
}

/* ------------------------------------------------------------------ */
/* Background pipeline: download → probe → thumbnail → transcribe → clip */
/* ------------------------------------------------------------------ */

function kickoffPrepare(id, options = {}) {
  prepareProject(id, options).catch((err) => console.error('[pipeline] unhandled:', err));
}

function kickoffDownload(id, url) {
  downloadProject(id, url).catch((err) => console.error('[pipeline] download unhandled:', err));
}

async function downloadProject(id, url) {
  if (busy.has(id)) return;
  busy.set(id, 'downloading');
  const project = getProject(id);
  if (!project) {
    busy.delete(id);
    return;
  }
  const dir = ensureProjectMediaDir(id);
  // Clean any partial files from a previous attempt.
  try {
    for (const f of fs.readdirSync(dir)) {
      if (f.startsWith('source.') || f.endsWith('.part') || f.endsWith('.ytdl')) safeUnlink(path.join(dir, f));
    }
  } catch {
    /* ignore */
  }

  const template = path.join(dir, 'source.%(ext)s');
  const args = [
    '--no-playlist',
    '--newline',
    '--no-warnings',
    '--restrict-filenames',
    '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b[height<=1080]/b',
    '--merge-output-format', 'mp4',
    '--recode-video', 'mp4',
    '--socket-timeout', '25',
    '--retries', '3',
    '-o', template,
    '--', url,
  ];

  let lineBuf = '';
  let lastPct = -1;
  let lastWrite = 0;
  const handleOutput = (chunk) => {
    lineBuf += chunk;
    const lines = lineBuf.split(/\r?\n/);
    lineBuf = lines.pop() ?? '';
    for (const line of lines) {
      const m = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
      if (m) {
        const pct = clamp(Number(m[1]) / 100, 0, 1);
        const t = Date.now();
        if (pct - lastPct > 0.005 || t - lastWrite > 500) {
          lastPct = pct;
          lastWrite = t;
          updateProject(id, (p) => {
            if (p.stage !== 'downloading') return false;
            p.progress = pct * 0.92;
            return true;
          });
        }
      } else if (/\[Merger\]|\[VideoRemuxer\]|\[VideoConvertor\]/.test(line)) {
        updateProject(id, (p) => {
          if (p.stage !== 'downloading') return false;
          p.progress = Math.max(p.progress || 0, 0.95);
          return true;
        });
      }
    }
  };

  try {
    const result = await runProcess(BINARIES.ytdlp, args, {
      timeout: 45 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024,
      onStdout: handleOutput,
      onStderr: handleOutput,
    });
    if (result.code !== 0) {
      const raw = `${result.stderr || ''}\n${result.stdout || ''}`;
      const errLine = raw.split(/\r?\n/).reverse().find((l) => /ERROR:/i.test(l));
      let message = errLine ? errLine.replace(/^.*ERROR:\s*/i, '').trim() : tailLines(raw, 4) || 'yt-dlp failed';
      if (/not found|ENOENT|Could not find/i.test(result.stderr || '') || result.code === 127) {
        message = 'URL importing needs yt-dlp. Install it with: python -m pip install -U yt-dlp';
      } else if (/Sign in|confirm you.re not a bot|cookies/i.test(message)) {
        message = 'This site asked for a sign-in or bot check. Try downloading the video and uploading the file instead.';
      } else if (/Unsupported URL/i.test(message)) {
        message = 'That link is not supported by the importer. Try uploading the video file instead.';
      }
      updateProject(id, (p) => {
        p.stage = 'error';
        p.progress = 0;
        p.error = `Download failed: ${message}`.slice(0, 400);
        return true;
      });
      return;
    }
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('source.') && !f.endsWith('.part') && !f.endsWith('.ytdl') && f !== 'source.tmp');
    if (!files.length) throw new Error('The download finished but no video file was found.');
    let chosen = files.find((f) => /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(f)) || files[0];
    const chosenPath = path.join(dir, chosen);
    const meta = await probeVideo(chosenPath);
    updateProject(id, (p) => {
      p.source = {
        file: chosen,
        originalName: chosen,
        ...meta,
      };
      p.stage = 'preparing';
      p.progress = 0.02;
      p.error = null;
      return true;
    });
  } catch (err) {
    updateProject(id, (p) => {
      p.stage = 'error';
      p.progress = 0;
      p.error = friendlyError(err);
      return true;
    });
  } finally {
    if (busy.get(id) === 'downloading') busy.delete(id);
  }

  // Continue with the normal preparation pipeline if the download succeeded.
  const after = getProject(id);
  if (after && after.stage !== 'error' && after.source?.file) {
    kickoffPrepare(id);
  }
}

async function prepareProject(id, options = {}) {
  if (busy.get(id) === 'preparing') return;
  busy.set(id, 'preparing');
  const wavPath = path.join(TMP_DIR, `${id}-audio.wav`);
  const jsonPath = path.join(TMP_DIR, `${id}-transcript.json`);
  let currentStage = 'preparing';

  const setProgress = (stage, progress, extra = {}) => {
    currentStage = stage;
    updateProject(id, (p) => {
      p.stage = stage;
      p.progress = clamp(progress, 0, 1);
      Object.assign(p, extra);
      return true;
    });
  };

  try {
    let project = getProject(id);
    if (!project) return;
    let dir = ensureProjectMediaDir(id);
    let sourcePath = sourceFilePath(project, project.source?.file);
    if (!project.source?.file || !fs.existsSync(sourcePath)) {
      throw new Error('The source video file could not be found.');
    }

    setProgress('preparing', 0.03, { error: null });
    const meta = await probeVideo(sourcePath);
    updateProject(id, (p) => {
      p.source = { ...(p.source || {}), ...meta, file: p.source.file };
      p.stage = 'preparing';
      p.progress = 0.06;
      p.error = null;
      return true;
    });
    project = getProject(id);

    // Thumbnail + waveform in parallel.
    const thumbPath = path.join(dir, 'thumb.jpg');
    const [thumbOk, waveform] = await Promise.all([
      makeThumbnail(sourcePath, thumbPath, meta.duration).catch(() => false),
      meta.hasAudio
        ? computeWaveform(sourcePath, meta.duration).catch(() => new Array(360).fill(0))
        : Promise.resolve(new Array(360).fill(0)),
    ]);
    updateProject(id, (p) => {
      p.thumb = thumbOk ? 'thumb.jpg' : null;
      if (thumbOk) p.thumbVer = String(Date.now());
      p.waveform = waveform;
      p.progress = 0.09;
      return true;
    });

    const reuse = Boolean(options.reuseTranscript && project.transcript && (project.transcript.words?.length || project.transcript.segments?.length));
    if (meta.hasAudio && meta.duration >= 0.35 && !reuse) {
      setProgress('transcribing', 0.1);
      await extractAudio(sourcePath, wavPath);
      const settings = loadSettings();
      let lastProgress = 0.1;
      let lastWrite = 0;
      const transcript = await transcribeAudio(wavPath, jsonPath, {
        model: settings.transcription.model,
        language: settings.transcription.language,
        onProgress: (p, text) => {
          const overall = 0.1 + clamp(p, 0, 1) * 0.76;
          const t = Date.now();
          if (overall - lastProgress > 0.004 || t - lastWrite > 350 || p >= 0.999) {
            lastProgress = overall;
            lastWrite = t;
            const version = String(Date.now());
            updateProject(id, (proj) => {
              if (proj.stage !== 'transcribing') return false;
              proj.progress = overall;
              proj.transcribingDevice = proj.transcribingDevice || undefined;
              // Store the latest snippet so the UI can show live caption progress.
              proj.liveText = text || proj.liveText || '';
              proj.liveTextVersion = version;
              return true;
            });
          }
        },
      });
      project = updateProject(id, (p) => {
        p.transcript = {
          language: transcript.language,
          languageProbability: transcript.languageProbability,
          model: transcript.model,
          device: transcript.device,
          text: transcript.text,
          words: transcript.words,
          segments: transcript.segments,
          wordCount: transcript.words.length,
          transcribedAt: now(),
        };
        p.language = transcript.language;
        p.liveText = '';
        p.progress = 0.87;
        return true;
      });
    } else if (!meta.hasAudio) {
      updateProject(id, (p) => {
        p.transcript = null;
        p.progress = 0.87;
        return true;
      });
    } else {
      updateProject(id, (p) => {
        p.progress = 0.87;
        return true;
      });
    }

    setProgress('clipping', 0.9);
    project = getProject(id);
    if (project.autoClip) {
      const clips = generateClips(project);
      for (const clip of clips) clip.export = idleExport();
      updateProject(id, (p) => {
        p.clips = clips;
        return true;
      });
    }
    updateProject(id, (p) => {
      p.stage = 'ready';
      p.progress = 1;
      p.error = null;
      p.liveText = '';
      return true;
    });
  } catch (err) {
    console.error(`[pipeline] ${id} failed at ${currentStage}:`, err.message);
    updateProject(id, (p) => {
      p.stage = 'error';
      p.progress = 0;
      p.error = friendlyError(err);
      p.liveText = '';
      return true;
    });
  } finally {
    busy.delete(id);
    safeUnlink(wavPath);
    safeUnlink(jsonPath);
  }
}

/* ------------------------------------------------------------------ */
/* User actions                                                        */
/* ------------------------------------------------------------------ */

export async function retryProject(id) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  if (busy.has(id)) return project;
  const sourceExists = Boolean(project.source?.file && fs.existsSync(sourceFilePath(project)));
  if (!sourceExists && project.sourceUrl) {
    updateProject(id, (p) => {
      p.stage = 'downloading';
      p.progress = 0;
      p.error = null;
      return true;
    });
    kickoffDownload(id, project.sourceUrl);
    return getProject(id);
  }
  if (!sourceExists) throw httpError(400, 'The source video is missing. Delete this project and import the video again.');
  const hasTranscript = Boolean(project.transcript && (project.transcript.words?.length || project.transcript.segments?.length));
  updateProject(id, (p) => {
    p.stage = 'preparing';
    p.progress = 0.02;
    p.error = null;
    return true;
  });
  kickoffPrepare(id, { reuseTranscript: hasTranscript });
  return getProject(id);
}

export function regenerateClips(id, options = {}) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  if (busy.has(id) || ['downloading', 'preparing', 'transcribing', 'clipping'].includes(project.stage)) {
    throw httpError(409, 'Hold on — this project is still processing.');
  }
  if (!project.source?.file) throw httpError(400, 'This project has no video yet.');
  const clips = generateClips(project, { count: options.count });
  clips.forEach((c) => ensureDir(path.join(projectMediaDir(id), 'exports')));
  // Remove old exported files that belonged to replaced clips.
  const expDir = path.join(projectMediaDir(id), 'exports');
  try {
    for (const f of fs.readdirSync(expDir)) {
      if (f.endsWith('.mp4') || f.startsWith('.tmp-')) safeRmDir(path.join(expDir, f));
    }
  } catch {
    /* ignore */
  }
  updateProject(id, (p) => {
    p.clips = clips;
    return true;
  });
  return getProject(id);
}

export function addManualClip(id, options = {}) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  if (!project.source?.file) throw httpError(400, 'This project has no video yet.');
  const total = Number(project.source.duration) || 0;
  if (total < 0.6) throw httpError(400, 'This video is too short to clip.');
  const len = clamp(Number(options.duration) || 20, 2, Math.max(2, total));
  let start = Number(options.start);
  if (!Number.isFinite(start)) start = 0;
  start = clamp(start, 0, Math.max(0, total - 0.6));
  let end = clamp(start + len, start + Math.min(1, total), total);
  if (end - start < 0.6) {
    end = total;
    start = Math.max(0, total - Math.min(len, total));
  }
  start = round(start, 2);
  end = round(end, 2);
  const clip = createDefaultClip(project, {
    title: `Clip ${String((project.clips?.length || 0) + 1).padStart(2, '0')}`,
    start,
    end,
    hook: '',
    hookOn: false,
    source: 'manual',
  });
  updateProject(id, (p) => {
    p.clips.push(clip);
    return true;
  });
  return { clip, project: getProject(id) };
}

export function patchProjectMeta(id, patch = {}) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  let watermarkChanged = false;
  let nextWatermark = null;
  if (patch.watermark !== undefined) {
    if (patch.watermark !== null && typeof patch.watermark !== 'object') {
      throw httpError(400, 'Watermark settings must be an object.');
    }
    const current = sanitizeWatermark(project.watermark || {}, WATERMARK_DEFAULT, projectMediaDir(id));
    nextWatermark = sanitizeWatermark(patch.watermark || {}, current, projectMediaDir(id));
    watermarkChanged = JSON.stringify(current) !== JSON.stringify(nextWatermark);
  }
  updateProject(id, (p) => {
    if (typeof patch.name === 'string') p.name = cleanProjectName(patch.name, p.name);
    if (typeof patch.autoClip === 'boolean') p.autoClip = patch.autoClip;
    if (nextWatermark) {
      p.watermark = nextWatermark;
      if (watermarkChanged) {
        for (const clip of p.clips || []) {
          if (clip.export?.status === 'done') clip.export = { ...clip.export, stale: true };
        }
      }
    }
    return true;
  });
  return getProject(id);
}

export function projectAssets(id) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  const dir = ensureDir(assetsDir(projectMediaDir(id)));
  const files = [];
  for (const name of fs.readdirSync(dir)) {
    const kind = assetKind(name);
    if (!kind) continue;
    try {
      const st = fs.statSync(path.join(dir, name));
      if (st.isFile()) files.push({ file: name, kind, size: st.size, uploadedAt: st.mtime.toISOString() });
    } catch {
      /* ignore */
    }
  }
  return files;
}

export function deleteProjectAsset(id, rawName) {
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  const name = safeAssetName(rawName);
  if (!name) throw httpError(400, 'Invalid asset name.');
  const dir = projectMediaDir(id);
  if (!assetExists(dir, name)) throw httpError(404, 'Asset not found.');
  if (project.watermark?.file === name) {
    throw httpError(409, 'This image is used as the project watermark. Turn the watermark off or replace it first.');
  }
  for (const clip of project.clips || []) {
    if ((clip.broll || []).some((b) => b.file === name)) {
      throw httpError(409, 'This asset is still used by a clip B-roll layer. Remove it there first.');
    }
  }
  safeUnlink(assetPath(dir, name));
  return { ok: true, file: name };
}

const CLIP_ENUMS = {
  aspect: Object.keys(ASPECTS),
  layout: ['fill', 'blur', 'fit'],
  captionPreset: Object.keys(CAPTION_PRESETS),
};

export function patchClip(projectId, clipId, patch = {}) {
  const project = getProject(projectId);
  if (!project) throw httpError(404, 'Project not found.');
  const idx = project.clips.findIndex((c) => c.id === clipId);
  if (idx === -1) throw httpError(404, 'Clip not found.');
  const current = project.clips[idx];
  const next = { ...current };
  const total = Number(project.source?.duration) || 0;

  if (typeof patch.title === 'string') next.title = patch.title.replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled clip';
  if (typeof patch.hook === 'string') next.hook = patch.hook.replace(/\s+/g, ' ').trim().slice(0, 100);
  if (patch.start !== undefined) {
    const v = Number(patch.start);
    if (!Number.isFinite(v)) throw httpError(400, 'Start time must be a number.');
    next.start = round(clamp(v, 0, Math.max(0, total - 0.3)), 2);
  }
  if (patch.end !== undefined) {
    const v = Number(patch.end);
    if (!Number.isFinite(v)) throw httpError(400, 'End time must be a number.');
    next.end = round(clamp(v, 0.1, total || v), 2);
  }
  if (next.end - next.start < 0.3) throw httpError(400, 'A clip must be at least 0.3 seconds long.');
  if (total && next.end > total + 0.01) next.end = round(total, 2);

  for (const [key, allowed] of Object.entries(CLIP_ENUMS)) {
    if (patch[key] !== undefined) {
      if (!allowed.includes(patch[key])) throw httpError(400, `Invalid ${key}.`);
      next[key] = patch[key];
    }
  }
  if (patch.wordsPerCaption !== undefined) {
    const v = Math.round(Number(patch.wordsPerCaption));
    if (!Number.isFinite(v)) throw httpError(400, 'Words per caption must be a number.');
    next.wordsPerCaption = clamp(v, 2, 7);
  }
  if (patch.zoom !== undefined) {
    const v = Number(patch.zoom);
    if (!Number.isFinite(v)) throw httpError(400, 'Zoom must be a number.');
    next.zoom = round(clamp(v, 1, 3), 3);
  }
  if (patch.focusX !== undefined) {
    const v = Number(patch.focusX);
    if (!Number.isFinite(v)) throw httpError(400, 'Focus X must be a number.');
    next.focusX = round(clamp(v, 0, 1), 4);
  }
  if (patch.focusY !== undefined) {
    const v = Number(patch.focusY);
    if (!Number.isFinite(v)) throw httpError(400, 'Focus Y must be a number.');
    next.focusY = round(clamp(v, 0, 1), 4);
  }
  if (patch.accent !== undefined) {
    if (!/^#[0-9a-fA-F]{6}$/.test(String(patch.accent))) throw httpError(400, 'Accent must be a hex colour.');
    next.accent = String(patch.accent).toUpperCase();
  }
  for (const key of ['captionsOn', 'hookOn']) {
    if (patch[key] !== undefined) next[key] = Boolean(patch[key]);
  }
  if (patch.effect !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(EFFECTS, patch.effect)) throw httpError(400, 'Invalid effect.');
    next.effect = normalizeEffect(patch.effect);
  }
  if (patch.texts !== undefined) {
    if (!Array.isArray(patch.texts)) throw httpError(400, 'Text overlays must be a list.');
    next.texts = sanitizeTexts(patch.texts, next);
  }
  if (patch.broll !== undefined) {
    if (!Array.isArray(patch.broll)) throw httpError(400, 'B-roll layers must be a list.');
    next.broll = sanitizeBroll(patch.broll, next, projectMediaDir(projectId));
  }

  const renderChanged = RENDER_FIELDS.some((field) => JSON.stringify(current[field]) !== JSON.stringify(next[field]));
  if (renderChanged) {
    const exp = { ...(current.export || idleExport()) };
    if (exp.status === 'done') exp.stale = true;
    next.export = exp;
    next.updatedAt = now();
  }
  updateProject(projectId, (p) => {
    const i = p.clips.findIndex((c) => c.id === clipId);
    if (i === -1) return false;
    p.clips[i] = next;
    return true;
  });
  return { clip: next, project: getProject(projectId) };
}

export function deleteClip(projectId, clipId) {
  const project = getProject(projectId);
  if (!project) throw httpError(404, 'Project not found.');
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) throw httpError(404, 'Clip not found.');
  updateProject(projectId, (p) => {
    p.clips = p.clips.filter((c) => c.id !== clipId);
    return true;
  });
  safeUnlink(path.join(projectMediaDir(projectId), 'exports', `${clipId}.mp4`));
  return getProject(projectId);
}

export function deleteProjectById(id) {
  if (!isValidId(id)) throw httpError(404, 'Project not found.');
  const project = getProject(id);
  if (!project) throw httpError(404, 'Project not found.');
  removeProject(id);
  busy.delete(id);
  safeUnlink(path.join(TMP_DIR, `${id}-audio.wav`));
  safeUnlink(path.join(TMP_DIR, `${id}-transcript.json`));
  return { ok: true };
}

export function exportPathFor(projectId, clipId) {
  return path.join(projectMediaDir(projectId), 'exports', `${clipId}.mp4`);
}

export function isBusy(projectId) {
  return busy.has(projectId);
}

/** Called at startup: turn interrupted jobs into friendly, retryable errors. */
export function recoverStuckProjects() {
  for (const project of listProjects()) {
    let changed = false;
    if (['downloading', 'preparing', 'transcribing', 'clipping'].includes(project.stage)) {
      project.stage = 'error';
      project.progress = 0;
      project.error = 'ClawClip closed before this project finished processing. Click Retry to pick up where it stopped.';
      project.liveText = '';
      changed = true;
    }
    for (const clip of project.clips || []) {
      if (clip.export && (clip.export.status === 'queued' || clip.export.status === 'rendering')) {
        clip.export.status = 'idle';
        clip.export.progress = 0;
        clip.export.error = null;
        changed = true;
      }
    }
    if (changed) saveProject(project);
  }
}
