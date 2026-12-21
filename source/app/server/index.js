import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PORT,
  UPLOAD_DIR,
  MEDIA_DIR,
  CLIENT_DIST,
  DEMO_VIDEO,
  ensureDataDirs,
} from './config.js';
import { loadSettings, saveSettings, SETTINGS_OPTIONS, getProject, projectMediaDir } from './store.js';
import { getCapabilities } from './system.js';
import { getRenderQueueInfo, enqueueRender, enqueueAll } from './renderer.js';
import { storageStats, cleanupTemp } from './cleanup.js';
import { assetKind } from './overlays.js';
import {
  listProjectSummaries,
  getFullProject,
  createProjectFromUpload,
  createProjectFromUrl,
  createDemoProject,
  retryProject,
  regenerateClips,
  addManualClip,
  patchProjectMeta,
  patchClip,
  deleteClip,
  deleteProjectById,
  projectAssets,
  deleteProjectAsset,
  exportPathFor,
  recoverStuckProjects,
} from './projects.js';
import { newId, ensureDir, safeUnlink, friendlyError } from './utils.js';

// Re-exported for host processes (the Electron shell) that embed this server.
export { killAllChildren, activeChildCount } from './utils.js';

ensureDataDirs();
recoverStuckProjects();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

/* ----------------------------- static media ----------------------------- */

app.use(
  '/media',
  express.static(MEDIA_DIR, {
    index: false,
    acceptRanges: true,
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      if (/\.(mp4|webm|mov|m4v)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Access-Control-Allow-Origin', '*');
    },
  })
);

/* -------------------------------- helpers ------------------------------- */

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${newId(14)}.upload`),
  }),
  limits: { fileSize: 8 * 1024 * 1024 * 1024, files: 1, fields: 12 },
});

function wrap(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

// Optional project assets (B-roll images/videos and watermark logos).
const assetUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      try {
        const project = getProject(req.params.id);
        if (!project) {
          const err = new Error('Project not found.');
          err.status = 404;
          cb(err);
          return;
        }
        cb(null, ensureDir(path.join(projectMediaDir(project.id), 'assets')));
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => {
      const kind = assetKind(file.originalname);
      const ext = path.extname(String(file.originalname || '')).toLowerCase();
      cb(null, `${Date.now()}-${newId(8)}${kind ? ext : '.bin'}`);
    },
  }),
  limits: { fileSize: 200 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!assetKind(file.originalname)) {
      const err = new Error('Use an image (PNG, JPG, WebP) or video (MP4, MOV, WebM, MKV).');
      err.status = 400;
      cb(err);
      return;
    }
    cb(null, true);
  },
});

function launchDetached(cmd, args) {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function revealInFolder(filePath) {
  if (process.platform === 'win32') return launchDetached('explorer.exe', [`/select,${filePath}`]);
  if (process.platform === 'darwin') return launchDetached('open', ['-R', filePath]);
  return launchDetached('xdg-open', [path.dirname(filePath)]);
}

/* --------------------------------- routes -------------------------------- */

app.get('/api/health', (req, res) => {
  res.json({ ok: true, name: 'clawclip', time: new Date().toISOString() });
});

app.get(
  '/api/system',
  wrap(async (req, res) => {
    const capabilities = await getCapabilities();
    res.json({
      capabilities,
      settings: loadSettings(),
      options: SETTINGS_OPTIONS,
      queue: getRenderQueueInfo(),
      demoAvailable: fs.existsSync(DEMO_VIDEO),
      dataDir: capabilities.paths.dataDir,
    });
  })
);

app.get('/api/settings', (req, res) => {
  res.json({ settings: loadSettings(), options: SETTINGS_OPTIONS });
});

app.put('/api/settings', (req, res) => {
  const settings = saveSettings(req.body || {});
  res.json({ settings, options: SETTINGS_OPTIONS });
});

app.get('/api/storage', (req, res) => {
  res.json({ stats: storageStats(), storage: loadSettings().storage, queue: getRenderQueueInfo() });
});

app.post('/api/storage/cleanup', (req, res) => {
  const q = getRenderQueueInfo();
  const active = Boolean(q.active || q.pending.length);
  const result = cleanupTemp({ active });
  res.json({ result, stats: storageStats() });
});

app.get('/api/projects', (req, res) => {
  res.json({ projects: listProjectSummaries() });
});

app.post('/api/projects/upload', (req, res, next) => {
  upload.single('video')(req, res, (err) => {
    if (err) {
      if (req.file) safeUnlink(req.file.path);
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'That file is larger than the 8 GB upload limit.' });
        return;
      }
      res.status(400).json({ error: err.message || 'Upload failed.' });
      return;
    }
    (async () => {
      if (!req.file) {
        res.status(400).json({ error: 'Choose a video file to upload.' });
        return;
      }
      try {
        const project = await createProjectFromUpload(req.file.path, req.file.originalname, {
          name: req.body?.name,
          autoClip: req.body?.autoClip,
        });
        res.status(201).json({ project });
      } catch (e) {
        safeUnlink(req.file.path);
        const status = e.status || 400;
        res.status(status).json({ error: friendlyError(e) });
      }
    })();
  });
});

app.post(
  '/api/projects/url',
  wrap(async (req, res) => {
    const project = await createProjectFromUrl(req.body?.url, {
      name: req.body?.name,
      autoClip: req.body?.autoClip,
    });
    res.status(201).json({ project });
  })
);

app.post(
  '/api/demo',
  wrap(async (req, res) => {
    const project = await createDemoProject();
    res.status(201).json({ project });
  })
);

app.get(
  '/api/projects/:id',
  wrap(async (req, res) => {
    res.json({ project: getFullProject(req.params.id) });
  })
);

app.patch(
  '/api/projects/:id',
  wrap(async (req, res) => {
    const project = patchProjectMeta(req.params.id, req.body || {});
    res.json({ project });
  })
);

app.delete(
  '/api/projects/:id',
  wrap(async (req, res) => {
    res.json(deleteProjectById(req.params.id));
  })
);

app.post(
  '/api/projects/:id/retry',
  wrap(async (req, res) => {
    const project = await retryProject(req.params.id);
    res.json({ project });
  })
);

app.post(
  '/api/projects/:id/find-clips',
  wrap(async (req, res) => {
    const project = regenerateClips(req.params.id, { count: req.body?.count });
    res.json({ project });
  })
);

app.post(
  '/api/projects/:id/clips',
  wrap(async (req, res) => {
    const { clip, project } = addManualClip(req.params.id, req.body || {});
    res.status(201).json({ clip, project });
  })
);

app.patch(
  '/api/projects/:id/clips/:clipId',
  wrap(async (req, res) => {
    const { clip } = patchClip(req.params.id, req.params.clipId, req.body || {});
    res.json({ clip });
  })
);

app.delete(
  '/api/projects/:id/clips/:clipId',
  wrap(async (req, res) => {
    const project = deleteClip(req.params.id, req.params.clipId);
    res.json({ project });
  })
);

app.get(
  '/api/projects/:id/assets',
  wrap(async (req, res) => {
    res.json({ assets: projectAssets(req.params.id) });
  })
);

app.post('/api/projects/:id/assets', (req, res) => {
  const project = getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  assetUpload.single('asset')(req, res, (err) => {
    if (err) {
      if (req.file) safeUnlink(req.file.path);
      const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400);
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'That file is larger than the 200 MB asset limit.'
          : err.message || 'Upload failed.';
      res.status(status).json({ error: message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Choose an image or video to add.' });
      return;
    }
    const name = req.file.filename;
    const kind = assetKind(name);
    res.status(201).json({
      asset: {
        file: name,
        kind,
        size: req.file.size,
        url: `/media/${project.id}/assets/${encodeURIComponent(name)}`,
      },
    });
  });
});

app.delete(
  '/api/projects/:id/assets/:file',
  wrap(async (req, res) => {
    res.json(deleteProjectAsset(req.params.id, req.params.file));
  })
);

app.post(
  '/api/projects/:id/clips/:clipId/render',
  wrap(async (req, res) => {
    const project = getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (!project.clips.some((c) => c.id === req.params.clipId)) {
      res.status(404).json({ error: 'Clip not found.' });
      return;
    }
    const result = enqueueRender(req.params.id, req.params.clipId);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Could not start the export.' });
      return;
    }
    res.json({ ok: true, already: Boolean(result.already), project: getFullProject(req.params.id) });
  })
);

app.post(
  '/api/projects/:id/render-all',
  wrap(async (req, res) => {
    const project = getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const result = enqueueAll(req.params.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Could not start exports.' });
      return;
    }
    res.json({ ok: true, queued: result.queued, total: result.total, project: getFullProject(req.params.id) });
  })
);

app.post(
  '/api/projects/:id/clips/:clipId/reveal',
  wrap(async (req, res) => {
    const project = getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const clip = project.clips.find((c) => c.id === req.params.clipId);
    if (!clip || clip.export?.status !== 'done') {
      res.status(404).json({ error: 'Export the clip first.' });
      return;
    }
    const file = exportPathFor(project.id, clip.id);
    if (!fs.existsSync(file)) {
      res.status(404).json({ error: 'The exported file is missing.' });
      return;
    }
    const opened = revealInFolder(file);
    res.json({ ok: opened });
  })
);

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API route not found.' });
});

/* ------------------------------ client build ----------------------------- */

app.use(express.static(CLIENT_DIST, { index: false, maxAge: 0 }));

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api') || req.path.startsWith('/media')) return next();
  const indexFile = path.join(CLIENT_DIST, 'index.html');
  if (!fs.existsSync(indexFile)) {
    res
      .status(503)
      .type('text/plain')
      .send('ClawClip UI is not built yet. Run "npm run build" (or start with Start ClawClip.bat), then reload.');
    return;
  }
  res.sendFile(indexFile);
});

// Error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON body.' });
    return;
  }
  const status = Number(err?.status) || 500;
  if (status >= 500) console.error('[api] error:', err);
  res.status(status).json({ error: friendlyError(err) });
});

/* --------------------------------- start --------------------------------- */

function openBrowser(url) {
  if (process.platform === 'win32') launchDetached('cmd.exe', ['/c', 'start', '', url]);
  else if (process.platform === 'darwin') launchDetached('open', [url]);
  else launchDetached('xdg-open', [url]);
}

/**
 * Start the local ClawClip server.
 *
 * Callable from another Node process (the desktop shell imports this module
 * and starts the server in-process) as well as from the command line.
 *
 * @param {{port?: number, portTries?: number, open?: boolean}} [options]
 * @returns {Promise<{url: string, port: number, server: import('node:http').Server,
 *                    close: () => Promise<void>, portTries: number}>}
 */
export function startServer(options = {}) {
  const wantOpen =
    options.open !== undefined
      ? Boolean(options.open)
      : (process.argv.includes('--open') || process.env.CLAWCLIP_OPEN === '1') && !process.argv.includes('--no-open');
  const preferredPort = Number(options.port ?? process.env.PORT) || DEFAULT_PORT;
  const maxTries = options.portTries ?? 10;

  return new Promise((resolve, reject) => {
    const tryListen = (port, remainingTries) => {
      const server = app.listen(port, '127.0.0.1');
      server.requestTimeout = 0;
      server.headersTimeout = 0;
      server.keepAliveTimeout = 120000;

      let listening = false;
      server.once('listening', () => {
        listening = true;
        const address = server.address();
        const actualPort = typeof address === 'object' && address ? address.port : port;
        const url = `http://127.0.0.1:${actualPort}`;
        console.log(`\n  ClawClip is running at ${url}`);
        console.log('  Local studio — press Ctrl+C to stop.\n');
        // Warm up engine probes in the background so the first page load is instant.
        getCapabilities().catch((err) => console.warn('[system] capability probe failed:', err.message));
        if (wantOpen) openBrowser(url);
        if (actualPort !== port) console.warn(`[server] Port ${port} was busy, using ${actualPort}.`);
        resolve({
          url,
          port: actualPort,
          server,
          close: () =>
            new Promise((done) => {
              try {
                server.close(() => done());
                server.closeAllConnections?.();
              } catch {
                done();
              }
            }),
        });
      });

      server.on('error', (err) => {
        if (listening) return;
        if (err.code === 'EADDRINUSE' && remainingTries > 0) {
          console.warn(`[server] Port ${port} in use, trying ${port + 1}…`);
          tryListen(port + 1, remainingTries - 1);
        } else {
          reject(err);
        }
      });
    };
    tryListen(preferredPort, maxTries);
  });
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('[server] Failed to start:', err.message);
    process.exit(1);
  });
}
