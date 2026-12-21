import fs from 'node:fs';
import path from 'node:path';
import { LIBRARY_DIR, MEDIA_DIR, ensureDataDirs } from './config.js';
import { readJson, writeJsonAtomic, isValidId, safeRmDir, ensureDir } from './utils.js';

export const DEFAULT_SETTINGS = {
  transcription: {
    model: 'small',
    language: 'auto',
  },
  render: {
    encoder: 'auto',
  },
  storage: {
    autoCleanup: true,
  },
};

export const SETTINGS_OPTIONS = {
  models: ['tiny', 'base', 'small', 'medium', 'large-v3'],
  languages: ['auto', 'en', 'es', 'fr', 'de', 'pt', 'it', 'hi', 'ja', 'ko', 'zh', 'ar', 'ru', 'tr', 'id', 'vi', 'nl', 'pl', 'uk'],
  encoders: ['auto', 'nvenc', 'x264'],
};

const SETTINGS_FILE = path.join(LIBRARY_DIR, 'settings.json');

function sanitizeSettings(input, base = DEFAULT_SETTINGS) {
  const model = String(input?.transcription?.model ?? base.transcription.model);
  const language = String(input?.transcription?.language ?? base.transcription.language);
  const encoder = String(input?.render?.encoder ?? base.render.encoder);
  const autoCleanup = input?.storage?.autoCleanup;
  return {
    transcription: {
      model: SETTINGS_OPTIONS.models.includes(model) ? model : DEFAULT_SETTINGS.transcription.model,
      language: SETTINGS_OPTIONS.languages.includes(language) ? language : DEFAULT_SETTINGS.transcription.language,
    },
    render: {
      encoder: SETTINGS_OPTIONS.encoders.includes(encoder) ? encoder : DEFAULT_SETTINGS.render.encoder,
    },
    storage: {
      autoCleanup: typeof autoCleanup === 'boolean' ? autoCleanup : DEFAULT_SETTINGS.storage.autoCleanup,
    },
  };
}

export function loadSettings() {
  ensureDataDirs();
  const raw = readJson(SETTINGS_FILE, null);
  return sanitizeSettings(raw || DEFAULT_SETTINGS);
}

export function saveSettings(patch) {
  ensureDataDirs();
  const current = loadSettings();
  const merged = {
    transcription: { ...current.transcription, ...(patch?.transcription || {}) },
    render: { ...current.render, ...(patch?.render || {}) },
    storage: { ...current.storage, ...(patch?.storage || {}) },
  };
  const clean = sanitizeSettings(merged);
  writeJsonAtomic(SETTINGS_FILE, clean);
  return clean;
}

export function projectFile(id) {
  return path.join(LIBRARY_DIR, `${id}.json`);
}

export function projectMediaDir(id) {
  return path.join(MEDIA_DIR, id);
}

export function projectMediaPath(id, ...parts) {
  return path.join(MEDIA_DIR, id, ...parts);
}

export function projectMediaUrl(id, relPath) {
  if (!relPath) return null;
  return `/media/${id}/${String(relPath).split(path.sep).map(encodeURIComponent).join('/')}`;
}

export function listProjects() {
  ensureDataDirs();
  let files = [];
  try {
    files = fs.readdirSync(LIBRARY_DIR).filter((f) => f.endsWith('.json') && f !== 'settings.json');
  } catch {
    return [];
  }
  const projects = [];
  for (const file of files) {
    const project = readJson(path.join(LIBRARY_DIR, file), null);
    if (project && project.id) projects.push(project);
  }
  projects.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return projects;
}

export function getProject(id) {
  if (!isValidId(id)) return null;
  return readJson(projectFile(id), null);
}

export function saveProject(project) {
  ensureDataDirs();
  project.updatedAt = new Date().toISOString();
  writeJsonAtomic(projectFile(project.id), project);
  return project;
}

export function updateProject(id, mutator) {
  const project = getProject(id);
  if (!project) return null;
  const result = mutator(project);
  if (result === false) return project;
  return saveProject(project);
}

export function deleteProject(id) {
  if (!isValidId(id)) return false;
  const project = getProject(id);
  if (!project) return false;
  try {
    fs.rmSync(projectFile(id), { force: true });
  } catch {
    /* ignore */
  }
  safeRmDir(projectMediaDir(id));
  return true;
}

export function ensureProjectMediaDir(id) {
  return ensureDir(projectMediaDir(id));
}

export function idleExport() {
  return {
    status: 'idle', // idle | queued | rendering | done | error
    progress: 0,
    file: null,
    error: null,
    renderedAt: null,
    renderMs: null,
    size: null,
    stale: false,
  };
}

/** Fields that change the rendered pixels (and therefore make an export stale). */
export const RENDER_FIELDS = [
  'start',
  'end',
  'aspect',
  'layout',
  'focusX',
  'focusY',
  'zoom',
  'captionsOn',
  'captionPreset',
  'wordsPerCaption',
  'accent',
  'hook',
  'hookOn',
  'effect',
  'texts',
  'broll',
];

export const EDITABLE_CLIP_FIELDS = [
  'title',
  'hook',
  'start',
  'end',
  'aspect',
  'layout',
  'focusX',
  'focusY',
  'zoom',
  'captionsOn',
  'captionPreset',
  'wordsPerCaption',
  'accent',
  'hookOn',
  'effect',
  'texts',
  'broll',
];
