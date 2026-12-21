// ClawClip desktop shell (Electron main process).
//
// Responsibilities:
//   1. Point the backend at the right folders (user data, bundled ffmpeg/yt-dlp/Python).
//   2. Start the local ClawClip server (source/app/server) in-process on 127.0.0.1.
//   3. Show the studio UI in a native window, with a small desktop menu.
//   4. Handle downloads ("Download MP4") and shut child processes down cleanly on quit.
//
// The backend is a plain Express app with no dependency on Electron, so the same
// code runs from the command line (Start ClawClip.bat / `node server/index.js`).

import { app, BrowserWindow, Menu, dialog, session, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_NAME = 'ClawClip';
const APP_ID = 'com.clawclip.app';

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);

const isPackaged = app.isPackaged;
// Packaged layout:  resources/app (backend)  resources/bin (ffmpeg, ffprobe, yt-dlp)  resources/python (embedded Python)
// Development layout: ../app            desktop/vendor/win32-x64                              desktop/vendor/python
const paths = {
  appDir: isPackaged ? path.join(process.resourcesPath, 'app') : path.resolve(__dirname, '..', 'app'),
  binDir: isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(__dirname, 'vendor', 'win32-x64'),
  pyDir: isPackaged ? path.join(process.resourcesPath, 'python') : path.join(__dirname, 'vendor', 'python'),
  icon: path.join(__dirname, 'build', 'icon.ico'),
};

let mainWindow = null;
let backend = null;
let backendModule = null;
let quitting = false;

/** Folder that holds the user's projects, media and exports. */
function dataDir() {
  return process.env.CLAWCLIP_DATA || path.join(app.getPath('userData'), 'data');
}

/**
 * Configure the environment the backend reads (see source/app/server/config.js).
 * Explicit CLAWCLIP_* variables always win, so power users can point the app at
 * their own ffmpeg / Python / data folder.
 */
function configureRuntime() {
  if (!process.env.CLAWCLIP_DATA) process.env.CLAWCLIP_DATA = path.join(app.getPath('userData'), 'data');

  const binaries = [
    ['CLAWCLIP_FFMPEG', 'ffmpeg.exe'],
    ['CLAWCLIP_FFPROBE', 'ffprobe.exe'],
    ['CLAWCLIP_YTDLP', 'yt-dlp.exe'],
  ];
  for (const [envName, file] of binaries) {
    const candidate = path.join(paths.binDir, file);
    if (!process.env[envName] && fs.existsSync(candidate)) process.env[envName] = candidate;
  }

  const python = path.join(paths.pyDir, 'python.exe');
  if (!process.env.CLAWCLIP_PYTHON && fs.existsSync(python)) process.env.CLAWCLIP_PYTHON = python;

  // Embedded Python writes UTF-8 to pipes; keeps progress/transcript text intact.
  process.env.PYTHONUTF8 = '1';
  process.env.PYTHONIOENCODING = 'utf-8';
}

/* --------------------------------- menu ---------------------------------- */

function openFolder(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* ignore */
  }
  shell.openPath(dir).catch(() => {});
}

function showAbout() {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: `About ${APP_NAME}`,
    message: `${APP_NAME} ${app.getVersion()}`,
    detail: [
      'Your local clipping studio. Turn long videos into captioned short clips — everything stays on this PC.',
      '',
      `Data folder: ${dataDir()}`,
      `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
    ].join('\n'),
    buttons: ['OK'],
    noLink: true,
  });
}

function buildMenu() {
  const devExtras = isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools' }];
  const template = [
    {
      label: '&File',
      submenu: [
        { label: 'Open Data Folder', click: () => openFolder(dataDir()) },
        { label: 'Open Media & Exports Folder', click: () => openFolder(path.join(dataDir(), 'media')) },
        { type: 'separator' },
        { label: 'Exit', accelerator: 'Alt+F4', click: () => app.quit() },
      ],
    },
    {
      label: '&Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: '&View',
      submenu: [
        { role: 'reload' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        ...devExtras,
      ],
    },
    {
      label: '&Help',
      submenu: [
        {
          label: 'Engine Status',
          click: () => {
            if (backend?.url) shell.openExternal(`${backend.url}/api/system`).catch(() => {});
          },
        },
        { type: 'separator' },
        { label: `About ${APP_NAME}`, click: showAbout },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------- downloads -------------------------------- */

function setupDownloads(ses) {
  ses.on('will-download', (event, item) => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const suggested = item.getFilename() || 'clawclip-export.mp4';
    let downloads = app.getPath('downloads');
    try {
      fs.mkdirSync(downloads, { recursive: true });
    } catch {
      downloads = app.getPath('documents');
    }
    const result = dialog.showSaveDialogSync(win, {
      title: 'Save clip',
      defaultPath: path.join(downloads, suggested),
      buttonLabel: 'Save',
      filters: [
        { name: 'MP4 video', extensions: ['mp4'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    if (!result) {
      event.preventDefault();
      return;
    }
    item.setSavePath(result);
  });
  ses.setPermissionRequestHandler((webContents, permission, callback) => callback(false));
}

/* --------------------------------- window --------------------------------- */

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1040,
    minHeight: 660,
    show: false,
    title: APP_NAME,
    backgroundColor: '#09090c',
    icon: fs.existsSync(paths.icon) ? paths.icon : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.show();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const wc = mainWindow.webContents;

  // External links (target=_blank or any window.open) go to the default browser.
  wc.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:\/\//i.test(target) && !target.startsWith(url)) {
      shell.openExternal(target).catch(() => {});
    }
    return { action: 'deny' };
  });

  // Never let the app window navigate away from the local studio.
  wc.on('will-navigate', (event, target) => {
    if (target === url || target.startsWith(`${url}/`) || target.startsWith(`${url}#`)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(target)) shell.openExternal(target).catch(() => {});
  });

  wc.on('render-process-gone', (_event, details) => {
    console.error('[clawclip] renderer gone:', details.reason);
    if (!quitting && mainWindow) mainWindow.reload();
  });

  mainWindow.loadURL(url);
  return mainWindow;
}

/* ------------------------------- lifecycle -------------------------------- */

function shutdown() {
  try {
    backendModule?.killAllChildren?.();
  } catch (err) {
    console.warn('[clawclip] could not stop child processes:', err?.message || err);
  }
  try {
    backend?.close?.();
  } catch {
    /* ignore */
  }
}

async function start() {
  configureRuntime();
  buildMenu();
  setupDownloads(session.defaultSession);

  const entry = path.join(paths.appDir, 'server', 'index.js');
  if (!fs.existsSync(entry)) throw new Error(`ClawClip backend was not found at:\n${entry}`);
  backendModule = await import(pathToFileURL(entry).href);
  if (typeof backendModule.startServer !== 'function') {
    throw new Error('ClawClip backend does not export startServer().');
  }

  backend = await backendModule.startServer({ open: false });
  createWindow(backend.url);
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  // A second launch just focuses the window that is already open.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on('before-quit', () => {
    quitting = true;
    shutdown();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app
    .whenReady()
    .then(start)
    .catch((err) => {
      const detail = String(err?.stack || err?.message || err);
      console.error('[clawclip] failed to start:', detail);
      dialog.showErrorBox(`${APP_NAME} could not start`, detail);
      app.exit(1);
    });
}
