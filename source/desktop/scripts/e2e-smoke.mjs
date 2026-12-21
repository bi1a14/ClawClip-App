// End-to-end smoke test for the ClawClip desktop app (dev Electron, portable
// win-unpacked\ClawClip.exe or an installed copy).
//
// This is an optional QA tool, not needed to build or run the app. It drives
// the real UI through Electron using Playwright's _electron API, so install
// playwright-core in any scratch folder first:
//
//   npm install playwright-core            (in a scratch folder)
//   node e2e-smoke.mjs <exe> <appDirOrDash> <dataDir> <profileDir> <outDir> [ffmpegExe]
//
// Examples (PowerShell):
//   # development Electron (uses source\desktop)
//   node scripts\e2e-smoke.mjs ..\desktop\node_modules\electron\dist\electron.exe ..\desktop `
//        C:\temp\e2e\data C:\temp\e2e\profile C:\temp\e2e\out
//   # packaged portable app
//   node scripts\e2e-smoke.mjs ..\..\release\win-unpacked\ClawClip.exe - `
//        C:\temp\e2e\data C:\temp\e2e\profile C:\temp\e2e\out
//
// dataDir and profileDir are throw-away sandbox folders (passed via
// CLAWCLIP_DATA and --user-data-dir), so the test never touches your real
// library. It runs: dashboard -> "Try the demo" -> transcription -> clip
// finding -> Export clip -> Download MP4 (native save dialog stubbed to outDir)
// -> reload persistence, and checks /api/system, console/page errors and the
// main-process log.
// End-to-end test for the ClawClip desktop app (dev Electron or packaged EXE).
//
// Usage:
//   node e2e-smoke.mjs <exe> <appDirOrDash> <dataDir> <profileDir> <outDir> [ffmpegExe]
//
// Drives the real UI with Playwright: dashboard -> "Try the demo" -> wait for
// transcription & clip finding -> select clip -> Export clip -> wait for done ->
// Download MP4 (with the native save dialog stubbed to a known path).
// Also checks /api/system, console errors, page errors and main-process stderr.

import fs from 'node:fs';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';

const [, , exePath, appArg, dataDir, profileDir, outDir, ffmpegExe] = process.argv;
if (!exePath || !dataDir || !profileDir || !outDir) {
  console.error('usage: node e2e-smoke.mjs <exe> <appDirOrDash> <dataDir> <profileDir> <outDir> [ffmpegExe]');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(profileDir, { recursive: true });

const failures = [];
const notes = [];
function check(cond, label, detail = '') {
  if (cond) console.log(`  PASS  ${label}`);
  else {
    console.log(`  FAIL  ${label}${detail ? ` -- ${detail}` : ''}`);
    failures.push(`${label}${detail ? `: ${detail}` : ''}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function log(...a) {
  console.log(...a);
}

const args = [];
if (appArg && appArg !== '-') args.push(appArg);
args.push(`--user-data-dir=${profileDir}`);

const env = { ...process.env, CLAWCLIP_DATA: dataDir };
delete env.ELECTRON_RUN_AS_NODE;

log('launching', exePath, args.join(' '));
const app = await electron.launch({
  executablePath: exePath,
  args,
  cwd: appArg && appArg !== '-' ? appArg : path.dirname(exePath),
  env,
  timeout: 90000,
});

const mainLog = [];
const child = app.process();
child.stderr?.on('data', (d) => mainLog.push(String(d)));
child.stdout?.on('data', (d) => mainLog.push(String(d)));

const consoleErrors = [];
const pageErrors = [];
const page = await app.firstWindow({ timeout: 90000 });
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => pageErrors.push(String(e)));

async function poll(fn, timeoutMs, intervalMs = 1000, label = 'condition') {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try {
      last = await fn();
      if (last) return last;
    } catch (err) {
      last = `error: ${err.message}`;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out waiting for ${label} (last=${JSON.stringify(last)})`);
}

let exitCode = 0;
try {
  // ---------------------------------------------------------------- dashboard
  log('\n[1] Dashboard');
  const url = await poll(
    () => (page.url().startsWith('http://127.0.0.1:') ? page.url() : null),
    30000,
    250,
    'app URL'
  );
  notes.push(`app url: ${url}`);
  check(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url), 'loads local studio URL', url);
  await page.waitForSelector('.brand-name', { timeout: 30000 });
  const brand = (await page.locator('.brand-name').first().innerText()).trim();
  check(brand === 'ClawClip', 'brand shows ClawClip', brand);
  const title = await page.title();
  check(/ClawClip/.test(title), 'window title mentions ClawClip', title);
  await page.waitForSelector('button:has-text("Try the demo")', { timeout: 30000 });
  check(true, 'dashboard rendered with "Try the demo" button');
  const bodyText = await page.evaluate(() => document.body.innerText);
  check(!/clipwave/i.test(bodyText), 'no leftover "Clipwave" text in dashboard');

  // ---------------------------------------------------------------- /api/system
  log('\n[2] Engine capabilities (/api/system)');
  const sys = await (await fetch(`${url}api/system`)).json();
  const caps = sys.capabilities;
  notes.push(`ffmpeg=${caps.ffmpeg.version} ffprobe=${caps.ffprobe.version} ytdlp=${caps.ytdlp.version}`);
  notes.push(`python: fasterWhisper=${caps.python.fasterWhisper} numpy=${caps.python.numpy} cudaDevices=${caps.python.cudaDevices}`);
  notes.push(`whisper: device=${caps.whisper.device} cached=${caps.whisper.cachedModels.join(',')} | nvenc=${caps.render.nvenc}`);
  check(caps.ffmpeg.ok === true, 'ffmpeg detected', JSON.stringify(caps.ffmpeg));
  check(caps.ffprobe.ok === true, 'ffprobe detected', JSON.stringify(caps.ffprobe));
  check(caps.ytdlp.ok === true, 'yt-dlp detected', JSON.stringify(caps.ytdlp));
  check(caps.python.ok === true, 'embedded Python + faster-whisper + numpy importable', JSON.stringify(caps.python));
  check(caps.whisper.ok === true, 'whisper engine ready');
  check(caps.whisper.cachedModels.includes('small'), 'whisper "small" model cached on this PC', caps.whisper.cachedModels.join(','));
  check(path.resolve(sys.dataDir).toLowerCase() === path.resolve(dataDir).toLowerCase(), 'uses sandbox CLAWCLIP_DATA', sys.dataDir);
  check(sys.demoAvailable === true, 'bundled demo video present');
  check(caps.paths.dataDir === sys.dataDir, 'capabilities paths.dataDir consistent');

  await page.screenshot({ path: path.join(outDir, '01-dashboard.png') });

  // ---------------------------------------------------------------- demo import + pipeline
  log('\n[3] "Try the demo" -> transcription -> clip finding');
  const t0 = Date.now();
  await page.click('button:has-text("Try the demo")');
  const project = await poll(
    async () => {
      const list = await (await fetch(`${url}api/projects`)).json();
      return list.projects && list.projects.length ? list.projects[0] : null;
    },
    30000,
    500,
    'demo project to appear'
  );
  const pid = project.id;
  notes.push(`project id: ${pid}`);
  let lastStage = '';
  const full = await poll(
    async () => {
      const res = await (await fetch(`${url}api/projects/${pid}`)).json();
      const p = res.project;
      if (p.stage !== lastStage) {
        lastStage = p.stage;
        log(`    stage -> ${p.stage} (${Math.round((Date.now() - t0) / 1000)}s)`);
      }
      if (p.stage === 'error') throw new Error(`project pipeline failed: ${p.error}`);
      return p.stage === 'ready' && p.clips.length > 0 ? p : null;
    },
    300000,
    1000,
    'demo project ready'
  );
  const readySeconds = Math.round((Date.now() - t0) / 1000);
  notes.push(`demo pipeline ready in ${readySeconds}s; transcript words=${full.transcript?.words?.length}; clips=${full.clips.length}; language=${full.transcript?.language}`);
  check(full.clips.length >= 1, 'demo produced clips', String(full.clips.length));
  check((full.transcript?.words?.length || 0) > 50, 'transcript has words', String(full.transcript?.words?.length));

  // UI should reflect the ready project (it polls the backend).
  await page.waitForSelector('.clip-card', { timeout: 30000 });
  check(true, 'clip cards visible in the UI');
  await page.screenshot({ path: path.join(outDir, '02-workspace-ready.png') });

  // ---------------------------------------------------------------- export through the UI
  log('\n[4] Export first clip through the UI');
  await page.locator('.clip-card').first().click();
  await page.waitForSelector('button:has-text("Export clip")', { timeout: 15000 });
  const tRender = Date.now();
  await page.click('button:has-text("Export clip")');
  const rendered = await poll(
    async () => {
      const res = await (await fetch(`${url}api/projects/${pid}`)).json();
      const clip = res.project.clips[0];
      const st = clip.export?.status;
      if (st === 'error') throw new Error(`render failed: ${clip.export.error}`);
      return st === 'done' ? clip : null;
    },
    240000,
    1000,
    'clip export to finish'
  );
  const exportFile = path.join(dataDir, 'media', pid, 'exports', `${rendered.id}.mp4`);
  notes.push(`export done in ${Math.round((Date.now() - tRender) / 1000)}s: ${exportFile} (${rendered.export.size} bytes, renderMs=${rendered.export.renderMs})`);
  check(fs.existsSync(exportFile) && fs.statSync(exportFile).size > 100000, 'export MP4 exists on disk with content', exportFile);
  check(fs.statSync(exportFile).size === rendered.export.size, 'export size matches project state');

  // The result window opens automatically when an export finishes.
  const resultLink = '.result-actions a[download]';
  await page.waitForSelector(resultLink, { state: 'visible', timeout: 30000 });
  const resultText = (await page.locator(resultLink).innerText()).trim();
  check(/Download MP4/i.test(resultText), 'result window shows "Download MP4"', resultText);
  await page.screenshot({ path: path.join(outDir, '03-result-modal.png') });

  // ---------------------------------------------------------------- download through Electron
  log('\n[5] Download MP4 (Electron will-download + save dialog stub)');
  const savePath = path.join(outDir, 'downloaded-clip.mp4');
  try {
    fs.rmSync(savePath, { force: true });
  } catch {
    /* ignore */
  }
  const stub = await app.evaluate(({ dialog }, p) => {
    try {
      dialog.showSaveDialogSync = () => p;
      return typeof dialog.showSaveDialogSync === 'function';
    } catch (err) {
      return `stub failed: ${err.message}`;
    }
  }, savePath);
  notes.push(`dialog stub: ${stub}`);
  check(stub === true, 'stubbed dialog.showSaveDialogSync in main process');
  await page.click(resultLink);
  // Wait until the whole file has been written (the copy is asynchronous).
  const downloaded = await poll(
    () => (fs.existsSync(savePath) && fs.statSync(savePath).size === rendered.export.size ? rendered.export.size : null),
    30000,
    300,
    'downloaded file'
  );
  check(downloaded === rendered.export.size, 'downloaded MP4 matches export size', `downloaded=${downloaded} export=${rendered.export.size}`);

  // Close the result window; the inspector should show the exported state.
  await page.keyboard.press('Escape');
  await page.waitForSelector('.result-actions', { state: 'detached', timeout: 10000 });
  await page.waitForSelector('a[title="Download MP4"]', { state: 'attached', timeout: 15000 });
  check(true, 'inspector shows the exported clip state');
  await page.screenshot({ path: path.join(outDir, '04-workspace-exported.png') });

  // Validate the downloaded MP4 with ffprobe/ffmpeg when available.
  if (ffmpegExe && fs.existsSync(ffmpegExe)) {
    const { spawnSync } = await import('node:child_process');
    const dir = path.dirname(ffmpegExe);
    const probe = path.join(dir, 'ffprobe.exe');
    const pr = spawnSync(probe, ['-v', 'error', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'json', savePath], { encoding: 'utf8' });
    const info = pr.status === 0 ? JSON.parse(pr.stdout) : null;
    notes.push(`downloaded probe: ${pr.stdout ? pr.stdout.replace(/\s+/g, ' ').slice(0, 220) : pr.stderr}`);
    check(pr.status === 0 && info && info.streams.some((s) => s.codec_name === 'h264') && info.streams.some((s) => s.codec_name === 'aac'), 'downloaded MP4 has H.264 + AAC streams');
    const dec = spawnSync(ffmpegExe, ['-v', 'error', '-i', savePath, '-f', 'null', '-'], { encoding: 'utf8' });
    check(dec.status === 0 && !dec.stderr.trim(), 'downloaded MP4 decodes cleanly', dec.stderr.slice(0, 200));
  }

  // ---------------------------------------------------------------- reload persistence
  log('\n[6] Reload and verify state persists');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.clip-card', { timeout: 30000 });
  check(true, 'clips still listed after reload');
  // Re-open the project from the dashboard (reload lands on the dashboard).
  await page.locator('.clip-card').first().waitFor({ state: 'visible' }).catch(() => {});
  const caps2 = await (await fetch(`${url}api/system`)).json();
  check(caps2.capabilities.ffmpeg.ok === true, 'server still healthy after reload');

  // ---------------------------------------------------------------- error logs
  log('\n[7] Console / main-process logs');
  check(pageErrors.length === 0, 'no uncaught page errors', pageErrors.join(' | '));
  check(consoleErrors.length === 0, 'no console errors', consoleErrors.slice(0, 3).join(' | '));
  const mainText = mainLog.join('');
  const badMain = mainText.split(/\r?\n/).filter((l) => /error|unhandled|failed/i.test(l) && !/DevTools|Autofill|GPU|gpu_|fontconfig/i.test(l));
  check(badMain.length === 0, 'no errors in main process / backend logs', badMain.slice(0, 4).join(' | '));

  // single-instance lock: second launch should exit quickly and leave us running.
  log('\n[8] App version');
  const ver = await app.evaluate(({ app: a }) => ({ version: a.getVersion(), name: a.getName(), userData: a.getPath('userData'), packaged: a.isPackaged }));
  notes.push(`app: ${JSON.stringify(ver)}`);
  check(ver.version === '1.0.0', 'app version 1.0.0', ver.version);
  check(ver.name === 'ClawClip', 'app name ClawClip', ver.name);
  check(path.resolve(ver.userData).toLowerCase() === path.resolve(profileDir).toLowerCase(), 'userData respects --user-data-dir', ver.userData);
} catch (err) {
  console.error('\nE2E ERROR:', err.message);
  failures.push(`exception: ${err.message}`);
  try {
    await page.screenshot({ path: path.join(outDir, '99-error.png') });
  } catch {
    /* ignore */
  }
  console.error('main log tail:\n' + mainLog.join('').split(/\r?\n/).slice(-15).join('\n'));
} finally {
  try {
    await app.close();
  } catch {
    /* ignore */
  }
}

console.log('\n================ E2E SUMMARY ================');
for (const n of notes) console.log('  ' + n);
if (failures.length) {
  console.log(`  RESULT: FAILED (${failures.length})`);
  for (const f of failures) console.log('   - ' + f);
  exitCode = 1;
} else {
  console.log('  RESULT: ALL CHECKS PASSED');
}
fs.writeFileSync(path.join(outDir, 'e2e-result.json'), JSON.stringify({ ok: failures.length === 0, notes, failures, mainLogTail: mainLog.join('').split(/\r?\n/).slice(-40) }, null, 2));
process.exit(exitCode);
