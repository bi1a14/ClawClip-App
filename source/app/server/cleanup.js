// Storage hygiene: remove temporary/intermediate files after exports finish
// without ever touching the source library, project sources or finished exports.

import fs from 'node:fs';
import path from 'node:path';
import { TMP_DIR, UPLOAD_DIR } from './config.js';
import { listProjects, projectMediaDir } from './store.js';
import { ensureDir, safeRmDir, safeUnlink } from './utils.js';

// Temp audio/transcripts and uploads younger than this may belong to an
// in-flight pipeline/upload, so cleanup leaves them alone.
const TMP_AGE_MS = 5 * 60 * 1000;

function dirSize(dir) {
  let total = 0;
  let files = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { total, files };
  }
  for (const entry of entries) {
    const p = path.join(dir, entry.name);
    try {
      if (entry.isDirectory()) {
        const sub = dirSize(p);
        total += sub.total;
        files += sub.files;
      } else {
        total += fs.statSync(p).size;
        files += 1;
      }
    } catch {
      /* ignore */
    }
  }
  return { total, files };
}

function removePath(p) {
  let info = { total: 0, files: 0 };
  try {
    const st = fs.statSync(p);
    if (st.isDirectory()) info = dirSize(p);
    else info = { total: st.size, files: 1 };
  } catch {
    return { bytes: 0, files: 0 };
  }
  safeRmDir(p);
  safeUnlink(p);
  return { bytes: info.total, files: info.files };
}

function listProjectTemp(project) {
  const expDir = path.join(projectMediaDir(project.id), 'exports');
  let tmpBytes = 0;
  let tmpDirs = 0;
  let orphanBytes = 0;
  let orphanFiles = 0;
  const keep = new Set((project.clips || []).map((c) => `${c.id}.mp4`));
  try {
    for (const name of fs.readdirSync(expDir)) {
      const p = path.join(expDir, name);
      if (name.startsWith('.tmp-')) {
        const size = dirSize(p);
        tmpBytes += size.total;
        tmpDirs += 1;
      } else if (name.endsWith('.mp4') && !keep.has(name)) {
        try {
          orphanBytes += fs.statSync(p).size;
          orphanFiles += 1;
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* exports dir missing */
  }
  return { tmpBytes, tmpDirs, orphanBytes, orphanFiles };
}

/** Read-only overview of reclaimable temporary storage. */
export function storageStats() {
  ensureDir(TMP_DIR);
  ensureDir(UPLOAD_DIR);
  const now = Date.now();
  let tempBytes = 0;
  let tempFiles = 0;
  let staleTmpBytes = 0;
  let staleTmpFiles = 0;
  try {
    for (const entry of fs.readdirSync(TMP_DIR, { withFileTypes: true })) {
      if (entry.name === 'uploads') continue;
      const p = path.join(TMP_DIR, entry.name);
      const size = entry.isDirectory() ? dirSize(p) : { total: (() => { try { return fs.statSync(p).size; } catch { return 0; } })(), files: 1 };
      tempBytes += size.total;
      tempFiles += size.files;
      try {
        if (now - fs.statSync(p).mtimeMs >= TMP_AGE_MS) {
          staleTmpBytes += size.total;
          staleTmpFiles += size.files;
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }

  let uploadBytes = 0;
  let uploadFiles = 0;
  let staleUploadBytes = 0;
  try {
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      const p = path.join(UPLOAD_DIR, name);
      try {
        const st = fs.statSync(p);
        if (!st.isFile()) continue;
        uploadBytes += st.size;
        uploadFiles += 1;
        if (now - st.mtimeMs >= TMP_AGE_MS) staleUploadBytes += st.size;
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }

  let exportTmpBytes = 0;
  let exportTmpDirs = 0;
  let orphanBytes = 0;
  let orphanFiles = 0;
  const projects = listProjects();
  for (const project of projects) {
    const info = listProjectTemp(project);
    exportTmpBytes += info.tmpBytes;
    exportTmpDirs += info.tmpDirs;
    orphanBytes += info.orphanBytes;
    orphanFiles += info.orphanFiles;
  }

  const lastCleanup = projects
    .map((p) => p.lastCleanup)
    .filter(Boolean)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;

  return {
    tempBytes,
    tempFiles,
    staleTmpBytes,
    staleTmpFiles,
    uploadBytes,
    uploadFiles,
    staleUploadBytes,
    exportTmpBytes,
    exportTmpDirs,
    orphanBytes,
    orphanFiles,
    reclaimableBytes: staleTmpBytes + staleUploadBytes + exportTmpBytes + orphanBytes,
    lastCleanup,
  };
}

/**
 * Delete temporary/intermediate files only. Source videos, project JSON,
 * thumbnails, assets and finished exports are never removed.
 * `active` = a render/pipeline is running, so export temp dirs are skipped.
 */
export function cleanupTemp({ active = false } = {}) {
  const now = Date.now();
  let freedBytes = 0;
  let removedFiles = 0;
  const removed = [];

  ensureDir(TMP_DIR);
  ensureDir(UPLOAD_DIR);

  // 1. Stale temp audio/transcript artefacts in data/tmp (old enough to be leftovers).
  try {
    for (const entry of fs.readdirSync(TMP_DIR, { withFileTypes: true })) {
      if (entry.name === 'uploads') continue;
      const p = path.join(TMP_DIR, entry.name);
      try {
        if (now - fs.statSync(p).mtimeMs < TMP_AGE_MS) continue;
      } catch {
        continue;
      }
      const res = removePath(p);
      freedBytes += res.bytes;
      removedFiles += res.files;
      if (res.files) removed.push(`tmp/${entry.name}`);
    }
  } catch {
    /* ignore */
  }

  // 2. Abandoned uploads that never became a project.
  try {
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      const p = path.join(UPLOAD_DIR, name);
      try {
        const st = fs.statSync(p);
        if (!st.isFile() || now - st.mtimeMs < TMP_AGE_MS) continue;
      } catch {
        continue;
      }
      const res = removePath(p);
      freedBytes += res.bytes;
      removedFiles += res.files;
      if (res.files) removed.push(`tmp/uploads/${name}`);
    }
  } catch {
    /* ignore */
  }

  // 3. Per-project export intermediates + orphaned exports (never current exports).
  for (const project of listProjects()) {
    const expDir = path.join(projectMediaDir(project.id), 'exports');
    if (!fs.existsSync(expDir)) continue;
    const keep = new Set((project.clips || []).map((c) => `${c.id}.mp4`));
    let names = [];
    try {
      names = fs.readdirSync(expDir);
    } catch {
      continue;
    }
    for (const name of names) {
      const p = path.join(expDir, name);
      if (name.startsWith('.tmp-')) {
        if (active) continue;
        const res = removePath(p);
        freedBytes += res.bytes;
        removedFiles += res.files;
        if (res.files) removed.push(`media/${project.id}/exports/${name}`);
      } else if (name.endsWith('.mp4') && !keep.has(name)) {
        const res = removePath(p);
        freedBytes += res.bytes;
        removedFiles += res.files;
        if (res.files) removed.push(`media/${project.id}/exports/${name}`);
      }
    }
  }

  return {
    ok: true,
    at: now,
    active: Boolean(active),
    freedBytes,
    removedFiles,
    removed: removed.slice(0, 30),
  };
}
