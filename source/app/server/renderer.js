import fs from 'node:fs';
import path from 'node:path';
import { ASPECTS, clamp, brollBoxPixels } from '../shared/captions.js';
import { BINARIES } from './config.js';
import {
  loadSettings,
  getProject,
  updateProject,
  saveProject,
  listProjects,
  projectMediaDir,
  RENDER_FIELDS,
  idleExport,
} from './store.js';
import { buildAssForClip } from './ass.js';
import { getCapabilities } from './system.js';
import { runProcess, ensureDir, safeRmDir, friendlyError, tailLines } from './utils.js';
import { assetPath, isImageAsset, projectWatermark } from './overlays.js';
import { cleanupTemp } from './cleanup.js';

const queue = [];
let activeJob = null;
let pumping = false;

/* -------------------------- optional layer filters ------------------------- */

export function effectFilters(effect, W, H) {
  switch (effect) {
    case 'shake':
      return [
        `crop=${Math.max(2, W - 28)}:${Math.max(2, H - 28)}:x='14+11*sin(t*21)':y='14+9*cos(t*17)'`,
        `scale=${W}:${H}:flags=bicubic`,
      ];
    case 'flash':
      return [`eq=brightness='0.28*max(0,sin(t*9))':eval=frame`];
    case 'vignette':
      return [`vignette=angle=PI/4`];
    case 'grain':
      return [`noise=alls=6:allf=t+u`];
    case 'mono':
      return [`hue=s=0`];
    default:
      return [];
  }
}

/** Resolve the optional B-roll and watermark files for one clip. */
export function collectLayers(project, clip, projectDir, duration) {
  const broll = [];
  for (const item of Array.isArray(clip.broll) ? clip.broll : []) {
    if (!item || !item.file) continue;
    const p = assetPath(projectDir, item.file);
    if (!p || !fs.existsSync(p)) continue;
    const start = clamp(Number(item.start) || 0, 0, duration);
    const end = clamp(Number(item.end) || 0, start, duration);
    if (end - start < 0.1) continue;
    broll.push({
      path: p,
      isImage: isImageAsset(item.file),
      start,
      end,
      position: item.position || 'full',
      fit: item.fit === 'contain' ? 'contain' : 'cover',
    });
  }
  const wm = projectWatermark(project, projectDir);
  let logo = null;
  if (wm) {
    const p = assetPath(projectDir, wm.file);
    if (p && fs.existsSync(p)) {
      logo = { path: p, opacity: wm.opacity, scale: wm.scale, corner: wm.corner };
    }
  }
  return { broll, logo };
}

export function buildFilterGraph(project, clip, hasAss, W, H, layers) {
  const aspectId = ASPECTS[clip.aspect] ? clip.aspect : '9:16';
  const filters = [];
  const layout = ['fill', 'blur', 'fit'].includes(clip.layout) ? clip.layout : 'fill';

  if (layout === 'fill') {
    const zoom = clamp(Number(clip.zoom) || 1, 1, 3);
    const fx = clamp(Number(clip.focusX ?? 0.5), 0, 1).toFixed(4);
    const fy = clamp(Number(clip.focusY ?? 0.45), 0, 1).toFixed(4);
    const sw = Math.max(2, Math.round(W * zoom));
    const sh = Math.max(2, Math.round(H * zoom));
    filters.push(
      `[0:v]scale=${sw}:${sh}:force_original_aspect_ratio=increase:flags=bicubic,crop=${W}:${H}:(in_w-out_w)*${fx}:(in_h-out_h)*${fy}[base]`
    );
  } else if (layout === 'fit') {
    filters.push(
      `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x0B0B10[base]`
    );
  } else {
    const wide = aspectId === '16:9';
    const fgMaxH = Math.round((H * (wide ? 0.92 : 0.8)) / 2) * 2;
    const bgW = wide ? 640 : 360;
    const bgH = Math.round((bgW * H) / W / 2) * 2;
    const yPos = wide ? '0.47' : '0.48';
    filters.push('[0:v]split=2[bgsplit][fgsplit]');
    filters.push(
      `[bgsplit]scale=${bgW}:${bgH}:force_original_aspect_ratio=increase,crop=${bgW}:${bgH},gblur=sigma=10:steps=2,scale=${W}:${H}:flags=bicubic,eq=brightness=-0.14:saturation=1.18[bg]`
    );
    filters.push(
      `[fgsplit]scale=${W}:${fgMaxH}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic[fg]`
    );
    filters.push(`[bg][fg]overlay=x=(W-w)/2:y=(H-h)*${yPos}[base]`);
  }

  let cur = 'base';

  // Optional look effect on the main footage (before overlays/captions).
  const fx = effectFilters(clip.effect, W, H);
  if (fx.length) {
    filters.push(`[${cur}]${fx.join(',')}[fx]`);
    cur = 'fx';
  }

  // Optional B-roll cutaways / cards from the project's uploaded assets.
  layers.broll.forEach((b, i) => {
    const idx = i + 1;
    const len = Math.max(0.1, b.end - b.start);
    const box = brollBoxPixels(b.position, W, H);
    const fit =
      b.fit === 'contain'
        ? `scale=${box.w}:${box.h}:force_original_aspect_ratio=decrease:flags=bicubic,pad=${box.w}:${box.h}:(ow-iw)/2:(oh-ih)/2:color=black@0`
        : `scale=${box.w}:${box.h}:force_original_aspect_ratio=increase:flags=bicubic,crop=${box.w}:${box.h}`;
    filters.push(
      `[${idx}:v]${fit},setsar=1,fps=30,trim=duration=${len.toFixed(3)},setpts=PTS-STARTPTS,tpad=start_duration=${b.start.toFixed(3)}:start_mode=clone[br${i}]`
    );
    filters.push(
      `[${cur}][br${i}]overlay=x=${box.x}:y=${box.y}:eof_action=pass:enable='between(t,${b.start.toFixed(3)},${b.end.toFixed(3)})'[ov${i}]`
    );
    cur = `ov${i}`;
  });

  // Optional project watermark (logo image) in a corner.
  if (layers.logo) {
    const idx = 1 + layers.broll.length;
    const wmW = Math.max(2, Math.round((layers.logo.scale * W) / 2) * 2);
    const m = Math.max(8, Math.round(W * 0.03));
    const positions = {
      'top-left': [`${m}`, `${m}`],
      'top-right': [`W-w-${m}`, `${m}`],
      'bottom-left': [`${m}`, `H-h-${m}`],
      'bottom-right': [`W-w-${m}`, `H-h-${m}`],
    };
    const [px, py] = positions[layers.logo.corner] || positions['bottom-right'];
    filters.push(
      `[${idx}:v]scale=${wmW}:-2:flags=bicubic,format=rgba,colorchannelmixer=aa=${layers.logo.opacity.toFixed(2)}[wmk]`
    );
    filters.push(`[${cur}][wmk]overlay=x=${px}:y=${py}:format=auto:eof_action=pass[wm]`);
    cur = 'wm';
  }

  if (hasAss) filters.push(`[${cur}]ass=filename=captions.ass[vout]`);
  else filters.push(`[${cur}]null[vout]`);
  return filters.join(';');
}

function parseSecondsFromProgress(key, value) {
  if (!Number.isFinite(Number(value))) return null;
  const n = Number(value);
  if (key === 'out_time_us' || key === 'out_time_ms') return n / 1e6;
  if (key === 'out_time') {
    const m = String(value).match(/^(\d+):(\d+):(\d+(?:\.\d+)?)$/);
    if (!m) return null;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return null;
}

async function runFfmpeg({ sourcePath, clip, encoder, workDir, hasAss, hasAudio, duration, onProgress, layers, W, H }) {
  const filterGraph = buildFilterGraph(null, clip, hasAss, W, H, layers);
  const fullGraph = filterGraph + (hasAudio ? ';[0:a]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]' : '');
  const codecArgs =
    encoder === 'nvenc'
      ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'hq', '-cq', '21', '-pix_fmt', 'yuv420p']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p'];
  const extraInputs = [];
  for (const b of layers.broll) {
    const len = Math.max(0.2, b.end - b.start);
    if (b.isImage) {
      extraInputs.push('-loop', '1', '-framerate', '30', '-t', (duration + 0.3).toFixed(3), '-i', b.path);
    } else {
      extraInputs.push('-t', (len + 0.3).toFixed(3), '-i', b.path);
    }
  }
  if (layers.logo) {
    extraInputs.push('-loop', '1', '-framerate', '30', '-t', (duration + 0.3).toFixed(3), '-i', layers.logo.path);
  }
  const args = [
    '-y', '-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
    '-ss', (Number(clip.start) || 0).toFixed(3),
    '-t', duration.toFixed(3),
    '-i', sourcePath,
    ...extraInputs,
    '-filter_complex', fullGraph,
    '-map', '[vout]',
  ];
  if (hasAudio) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
  else args.push('-an');
  args.push(
    ...codecArgs,
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-t', duration.toFixed(3),
    '-movflags', '+faststart',
    'out.mp4'
  );

  let buf = '';
  return runProcess(BINARIES.ffmpeg, args, {
    cwd: workDir,
    timeout: 30 * 60 * 1000,
    maxBuffer: 4 * 1024 * 1024,
    onStdout: (chunk) => {
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const idx = line.indexOf('=');
        if (idx === -1) continue;
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        const seconds = parseSecondsFromProgress(key, value);
        if (seconds !== null && onProgress) onProgress(clamp(seconds / duration, 0, 0.995));
      }
    },
  });
}

async function performRender({ projectId, clipId, onProgress }) {
  const project = getProject(projectId);
  if (!project) throw new Error('Project no longer exists.');
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) throw new Error('Clip no longer exists.');

  const projectDir = projectMediaDir(project.id);
  const sourcePath = path.join(projectDir, project.source.file);
  if (!fs.existsSync(sourcePath)) throw new Error('The source video file is missing from the project folder.');

  const start = Number(clip.start) || 0;
  const end = Number(clip.end) || 0;
  const duration = end - start;
  if (!(duration > 0.25)) throw new Error('This clip is too short to export. Make it at least 0.3 seconds long.');
  if (end > project.source.duration + 0.25) throw new Error('Clip end is past the end of the video.');

  const settings = loadSettings();
  const caps = await getCapabilities().catch(() => null);
  const nvencAvailable = Boolean(caps?.render?.nvenc);
  let encoders;
  if (settings.render.encoder === 'x264') encoders = ['x264'];
  else if (settings.render.encoder === 'nvenc') encoders = nvencAvailable ? ['nvenc', 'x264'] : ['x264'];
  else encoders = nvencAvailable ? ['nvenc', 'x264'] : ['x264'];

  const aspect = ASPECTS[clip.aspect] ? ASPECTS[clip.aspect] : ASPECTS['9:16'];
  const layers = collectLayers(project, clip, projectDir, duration);

  const exportDir = ensureDir(path.join(projectDir, 'exports'));
  const tempDir = path.join(exportDir, `.tmp-${clipId}`);
  safeRmDir(tempDir);
  ensureDir(tempDir);

  const startedAt = Date.now();
  let lastError = null;
  try {
    const ass = buildAssForClip({ clip, words: project.transcript?.words || [] });
    const hasAss = Boolean(ass.content);

    for (let i = 0; i < encoders.length; i++) {
      const encoder = encoders[i];
      const workDir = path.join(tempDir, encoder);
      safeRmDir(workDir);
      ensureDir(workDir);
      if (hasAss) fs.writeFileSync(path.join(workDir, 'captions.ass'), ass.content, 'utf8');
      try {
        const result = await runFfmpeg({
          sourcePath,
          clip, encoder, workDir, hasAss,
          hasAudio: Boolean(project.source.hasAudio),
          duration, onProgress, layers, W: aspect.width, H: aspect.height,
        });
        if (result.code !== 0) {
          throw new Error(tailLines(result.stderr || result.stdout, 6) || `FFmpeg exited with code ${result.code}`);
        }
        const outTmp = path.join(workDir, 'out.mp4');
        if (!fs.existsSync(outTmp) || fs.statSync(outTmp).size < 100) {
          throw new Error('FFmpeg finished without producing a video file.');
        }
        const finalPath = path.join(exportDir, `${clipId}.mp4`);
        try {
          fs.rmSync(finalPath, { force: true });
        } catch {
          /* ignore */
        }
        fs.renameSync(outTmp, finalPath);
        return {
          file: `exports/${clipId}.mp4`,
          size: fs.statSync(finalPath).size,
          renderMs: Date.now() - startedAt,
          renderedAt: new Date().toISOString(),
        };
      } catch (err) {
        lastError = err;
        if (encoder === 'nvenc' && i < encoders.length - 1) {
          console.warn('[render] NVENC failed, retrying with CPU x264:', tailLines(err.message, 2));
          onProgress?.(0);
          continue;
        }
        throw err;
      }
    }
    throw lastError || new Error('Render failed.');
  } finally {
    safeRmDir(tempDir);
  }
}

function takeSnapshot(clip) {
  const snap = {};
  for (const field of RENDER_FIELDS) snap[field] = clip[field];
  return JSON.stringify(snap);
}

async function processJob(job) {
  const { projectId, clipId } = job;
  const project = getProject(projectId);
  const clip = project?.clips?.find((c) => c.id === clipId);
  if (!project || !clip) return;

  const snapshot = takeSnapshot(clip);
  updateProject(projectId, (p) => {
    const c = p.clips?.find((x) => x.id === clipId);
    if (!c) return false;
    c.export = { ...(c.export || idleExport()), status: 'rendering', progress: 0, error: null, stale: false };
    return true;
  });

  let lastWrite = 0;
  const onProgress = (p) => {
    const now = Date.now();
    if (now - lastWrite < 240 && p < 0.995) return;
    lastWrite = now;
    updateProject(projectId, (proj) => {
      const c = proj.clips?.find((x) => x.id === clipId);
      if (!c || c.export?.status !== 'rendering') return false;
      c.export.progress = clamp(p, 0, 0.995);
      return true;
    });
  };

  try {
    const result = await performRender({ projectId, clipId, onProgress });
    updateProject(projectId, (p) => {
      const c = p.clips?.find((x) => x.id === clipId);
      if (!c) return false;
      const stale = takeSnapshot(c) !== snapshot;
      c.export = {
        status: 'done',
        progress: 1,
        file: result.file,
        error: null,
        renderedAt: result.renderedAt,
        renderMs: result.renderMs,
        size: result.size,
        stale,
      };
      return true;
    });
  } catch (err) {
    console.error('[render] failed:', err.message);
    updateProject(projectId, (p) => {
      const c = p.clips?.find((x) => x.id === clipId);
      if (!c) return false;
      c.export = {
        ...(c.export || idleExport()),
        status: 'error',
        progress: 0,
        error: friendlyError(err),
      };
      return true;
    });
  }
}

/* --------------------------- automatic cleanup --------------------------- */

/**
 * Once every clip in a project is exported and up to date, reclaim temp files
 * if the "clean up after export" setting is on. Never runs while jobs are active.
 */
function autoCleanupIfComplete() {
  try {
    if (activeJob || queue.length) return;
    const settings = loadSettings();
    if (!settings.storage?.autoCleanup) return;
    const now = Date.now();
    const complete = listProjects().filter(
      (p) =>
        (p.clips || []).length > 0 &&
        p.clips.every((c) => c.export?.status === 'done' && !c.export?.stale) &&
        !(p.lastCleanup && now - new Date(p.lastCleanup.at).getTime() < 2000)
    );
    if (!complete.length) return;
    const res = cleanupTemp({ active: false });
    for (const p of complete) {
      p.lastCleanup = {
        at: new Date(res.at).toISOString(),
        freedBytes: res.freedBytes,
        removedFiles: res.removedFiles,
      };
      saveProject(p);
    }
    if (res.removedFiles > 0) {
      console.log(`[cleanup] automatic cleanup freed ${res.freedBytes} bytes (${res.removedFiles} files)`);
    }
  } catch (err) {
    console.warn('[cleanup] automatic cleanup skipped:', err.message);
  }
}

/* ---------------------------------- pump ---------------------------------- */

async function pump() {
  if (activeJob || pumping) return;
  pumping = true;
  try {
    while (queue.length) {
      const job = queue.shift();
      activeJob = job;
      try {
        await processJob(job);
      } catch (err) {
        console.error('[render] unexpected job error:', err);
      } finally {
        activeJob = null;
      }
    }
  } finally {
    pumping = false;
  }
  if (!queue.length) autoCleanupIfComplete();
}

export function enqueueRender(projectId, clipId) {
  const project = getProject(projectId);
  if (!project) return { ok: false, error: 'Project not found.' };
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) return { ok: false, error: 'Clip not found.' };
  if (clip.export?.status === 'queued' || clip.export?.status === 'rendering') {
    return { ok: true, already: true };
  }
  if (
    (activeJob && activeJob.projectId === projectId && activeJob.clipId === clipId) ||
    queue.some((j) => j.projectId === projectId && j.clipId === clipId)
  ) {
    return { ok: true, already: true };
  }
  updateProject(projectId, (p) => {
    const c = p.clips.find((x) => x.id === clipId);
    if (!c) return false;
    c.export = { ...(c.export || idleExport()), status: 'queued', progress: 0, error: null };
    return true;
  });
  queue.push({ projectId, clipId });
  setTimeout(() => {
    pump().catch((err) => console.error('[render] pump error:', err));
  }, 10);
  return { ok: true, queued: true };
}

export function enqueueAll(projectId) {
  const project = getProject(projectId);
  if (!project) return { ok: false, error: 'Project not found.', queued: 0 };
  const targets = project.clips.filter((c) => {
    const status = c.export?.status || 'idle';
    if (status === 'queued' || status === 'rendering') return false;
    if (status === 'done' && !c.export?.stale) return false;
    return true;
  });
  let queued = 0;
  for (const clip of targets) {
    const res = enqueueRender(projectId, clip.id);
    if (res.queued) queued++;
  }
  return { ok: true, queued, total: project.clips.length };
}

export function getRenderQueueInfo() {
  return {
    active: activeJob ? { projectId: activeJob.projectId, clipId: activeJob.clipId } : null,
    pending: queue.map((j) => ({ projectId: j.projectId, clipId: j.clipId })),
  };
}

/** On server startup, clear any jobs left in "rendering"/"queued" state from a previous run. */
export function resetStuckRenders() {
  try {
    return { active: activeJob, pending: queue.length };
  } catch {
    return { active: null, pending: 0 };
  }
}
