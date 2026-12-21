// Validation + normalisation for optional finishing layers:
// text overlays, B-roll cutaways and the project watermark.
// Pure Node helpers shared by the API (patch validation) and the renderer.

import fs from 'node:fs';
import path from 'node:path';
import { clamp, round } from '../shared/captions.js';
import {
  EFFECTS,
  TEXT_POSITIONS,
  TEXT_STYLES,
  WATERMARK_POSITIONS,
  WATERMARK_DEFAULT,
  BROLL_POSITIONS,
} from '../shared/captions.js';
import { newId } from './utils.js';

const HEX = /^#[0-9a-fA-F]{6}$/;
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp'];
const VIDEO_EXT = ['.mp4', '.mov', '.webm', '.mkv', '.m4v'];
const SAFE_ASSET = /^[a-z0-9][a-z0-9._-]{0,120}$/i;

export function assetKind(file) {
  const ext = path.extname(String(file || '')).toLowerCase();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return null;
}

export function isImageAsset(file) {
  return assetKind(file) === 'image';
}

/** Basename-only reference to an uploaded project asset (no path traversal). */
export function safeAssetName(name) {
  const base = path.basename(String(name || '').trim());
  return SAFE_ASSET.test(base) && assetKind(base) ? base : null;
}

export function assetsDir(projectDir) {
  return path.join(projectDir, 'assets');
}

export function assetPath(projectDir, file) {
  const name = safeAssetName(file);
  return name ? path.join(assetsDir(projectDir), name) : null;
}

export function assetExists(projectDir, file) {
  const p = assetPath(projectDir, file);
  return Boolean(p && fs.existsSync(p));
}

export function normalizeEffect(value, fallback = 'none') {
  return Object.prototype.hasOwnProperty.call(EFFECTS, value) ? value : fallback;
}

export function sanitizeTexts(input, clip) {
  if (!Array.isArray(input)) return [];
  const start = Number(clip?.start) || 0;
  const end = Number(clip?.end) || start;
  const duration = Math.max(0.1, end - start);
  const out = [];
  for (const raw of input.slice(0, 10)) {
    if (!raw || typeof raw !== 'object') continue;
    const text = String(raw.text ?? '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, 180);
    const tStart = round(clamp(Number.isFinite(Number(raw.start)) ? Number(raw.start) : 0, 0, duration), 2);
    const rawEnd = Number.isFinite(Number(raw.end)) ? Number(raw.end) : tStart + 2.5;
    const tEnd = round(clamp(rawEnd, tStart + 0.2, duration), 2);
    if (tEnd - tStart < 0.15) continue;
    const item = {
      id: /^[a-z0-9]{4,16}$/i.test(String(raw.id || '')) ? String(raw.id) : newId(6),
      text,
      start: tStart,
      end: tEnd,
      position: TEXT_POSITIONS[raw.position] ? raw.position : 'bottom-center',
      style: TEXT_STYLES[raw.style] ? raw.style : 'plain',
      size: round(clamp(Number(raw.size) || 0.055, 0.025, 0.2), 4),
      color: HEX.test(String(raw.color || '')) ? String(raw.color).toUpperCase() : '#FFFFFF',
      bg: HEX.test(String(raw.bg || '')) ? String(raw.bg).toUpperCase() : '#0B0B10',
      bgOpacity: round(clamp(Number.isFinite(Number(raw.bgOpacity)) ? Number(raw.bgOpacity) : 0.55, 0, 1), 2),
    };
    out.push(item);
  }
  return out;
}

export function sanitizeBroll(input, clip, projectDir = null) {
  if (!Array.isArray(input)) return [];
  const start = Number(clip?.start) || 0;
  const end = Number(clip?.end) || start;
  const duration = Math.max(0.1, end - start);
  const out = [];
  for (const raw of input.slice(0, 8)) {
    if (!raw || typeof raw !== 'object') continue;
    const file = safeAssetName(raw.file);
    const kind = file ? assetKind(file) : null;
    if (!file || !kind) continue;
    if (projectDir && !assetExists(projectDir, file)) continue;
    const bStart = round(clamp(Number.isFinite(Number(raw.start)) ? Number(raw.start) : 0, 0, duration), 2);
    const rawEnd = Number.isFinite(Number(raw.end)) ? Number(raw.end) : bStart + 3;
    const bEnd = round(clamp(rawEnd, bStart + 0.2, duration), 2);
    if (bEnd - bStart < 0.15) continue;
    out.push({
      id: /^[a-z0-9]{4,16}$/i.test(String(raw.id || '')) ? String(raw.id) : newId(6),
      file,
      kind,
      start: bStart,
      end: bEnd,
      position: BROLL_POSITIONS[raw.position] ? raw.position : 'full',
      fit: raw.fit === 'contain' ? 'contain' : 'cover',
    });
  }
  return out;
}

export function sanitizeWatermark(input, base = WATERMARK_DEFAULT, projectDir = null) {
  const merged = { ...WATERMARK_DEFAULT, ...(base || {}), ...(input || {}) };
  const file = safeAssetName(merged.file);
  const usable = file && isImageAsset(file) && (!projectDir || assetExists(projectDir, file)) ? file : null;
  const requested = merged.enabled !== false && Boolean(merged.file);
  return {
    enabled: Boolean(requested && usable),
    file: usable,
    corner: WATERMARK_POSITIONS[merged.corner] ? merged.corner : WATERMARK_DEFAULT.corner,
    opacity: round(clamp(Number(merged.opacity ?? WATERMARK_DEFAULT.opacity) || WATERMARK_DEFAULT.opacity, 0.05, 1), 2),
    scale: round(clamp(Number(merged.scale ?? WATERMARK_DEFAULT.scale) || WATERMARK_DEFAULT.scale, 0.04, 0.5), 3),
  };
}

/** Effective watermark for rendering a project (old projects get the default). */
export function projectWatermark(project, projectDir = null) {
  const wm = sanitizeWatermark(project?.watermark || {}, WATERMARK_DEFAULT, projectDir);
  return wm.enabled && wm.file ? wm : null;
}

/** Active text overlays for a clip at a clip-relative time. */
export function activeTexts(clip, relTime) {
  const list = Array.isArray(clip?.texts) ? clip.texts : [];
  const t = Number(relTime) || 0;
  return list.filter((item) => t >= Number(item.start) - 0.001 && t < Number(item.end));
}
