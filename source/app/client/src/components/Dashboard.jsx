import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  AudioLines,
  Captions,
  Check,
  CheckCircle2,
  Clapperboard,
  Film,
  FolderOpen,
  LayoutGrid,
  Link2,
  Plus,
  Rocket,
  Scissors,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  UploadCloud,
  Wand2,
  Zap,
} from 'lucide-react';

import { Brand, ConfirmDialog, Spinner } from './ui.jsx';
import {
  formatTime,
  formatDurationWords,
  timeAgo,
  missingCapabilities,
  isEngineReady,
  stagePercent,
  STAGE_INFO,
} from '../lib/ui.js';

const STAGE_LABELS = {
  downloading: 'Downloading',
  preparing: 'Preparing',
  transcribing: 'Transcribing',
  clipping: 'Finding clips',
  error: 'Needs attention',
  ready: 'Ready',
};

function isVideoFile(file) {
  if (!file) return false;
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  return ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi'].includes(ext) || String(file.type).startsWith('video/');
}

function EngineCard({ system, systemError, onOpenSettings }) {
  const ready = isEngineReady(system);
  const missing = missingCapabilities(system);
  const caps = system?.capabilities;

  let title = 'Checking engine…';
  let sub = 'Looking for FFmpeg and local AI';
  let tone = 'checking';
  if (systemError) {
    title = 'Server unreachable';
    sub = 'Restart ClawClip and try again';
    tone = 'err';
  } else if (system && ready) {
    title = 'Engine ready';
    const gpu = caps?.render?.nvenc;
    const cuda = caps?.whisper?.device === 'cuda';
    sub = `${gpu ? 'NVENC GPU' : 'x264 CPU'} render · ${cuda ? 'CUDA' : 'CPU'} transcription`;
    tone = 'ok';
  } else if (system && !ready) {
    title = 'Setup needs attention';
    sub = missing.length ? `Missing: ${missing.join(', ')}` : 'Something needs a look';
    tone = 'warn';
  }

  return (
    <div className={`engine-card engine-${tone}`}>
      <div className="engine-top">
        <span className="engine-dot">
          {tone === 'checking' ? <Spinner size={12} /> : tone === 'ok' ? <Zap size={12} /> : <AlertTriangle size={12} />}
        </span>
        <div className="engine-copy">
          <strong>{title}</strong>
          <span>{sub}</span>
        </div>
      </div>
      <button type="button" className="engine-link" onClick={onOpenSettings}>
        <Settings2 size={13} /> Engine settings
      </button>
    </div>
  );
}

function Sidebar({ projects, system, systemError, onOpenSettings, onHome }) {
  const readyCount = useMemo(
    () => projects.filter((p) => p.stage === 'ready' && p.clipCount > 0).length,
    [projects]
  );
  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <Brand size={36} onClick={onHome} />
      </div>

      <nav className="side-nav" aria-label="Main">
        <span className="side-label">Studio</span>
        <button type="button" className="side-item is-active" onClick={onHome}>
          <LayoutGrid size={17} />
          <span>Projects</span>
          {projects.length > 0 ? <em>{projects.length}</em> : null}
        </button>
        <button type="button" className="side-item" onClick={() => onOpenSettings()}>
          <Settings2 size={17} />
          <span>Engine settings</span>
        </button>
      </nav>

      <div className="side-note">
        <div className="side-note-art" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <strong>Your footage stays here.</strong>
        <p>
          Transcription, clipping and export all run on this PC. No accounts, no cloud renders, no watermarks.
        </p>
        {readyCount > 0 ? (
          <div className="side-note-stat">
            <CheckCircle2 size={14} /> {readyCount} project{readyCount === 1 ? '' : 's'} ready to post
          </div>
        ) : null}
      </div>

      <div className="sidebar-foot">
        <EngineCard system={system} systemError={systemError} onOpenSettings={onOpenSettings} />
        <span className="side-version">ClawClip v1.0.1 · Local-first</span>
      </div>
    </aside>
  );
}

function HeroArt() {
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="hero-glow hero-glow-a" />
      <div className="hero-glow hero-glow-b" />
      <div className="hero-grid" />

      <div className="hero-phone">
        <div className="hero-phone-notch" />
        <div className="hero-phone-screen">
          <span className="hero-phone-tag">EP. 12 · CLIPPING TIPS</span>
          <div className="hero-phone-copy">
            <span className="hp-small">The one mistake</span>
            <span className="hp-big">
              EVERYONE <em>MAKES</em>
            </span>
            <span className="hp-small">when editing shorts</span>
          </div>
          <div className="hero-cap">
            <span>THE HOOK</span> <b>IS EVERYTHING</b>
          </div>
          <div className="hero-phone-progress">
            <span style={{ width: '38%' }} />
          </div>
        </div>
      </div>

      <div className="hero-chip hero-chip-a">
        <span className="chip-ico lime">
          <Wand2 size={15} />
        </span>
        <div>
          <small>Hook detected</small>
          <strong>First 3 seconds</strong>
        </div>
      </div>

      <div className="hero-chip hero-chip-b">
        <span className="chip-ico pink">
          <Captions size={15} />
        </span>
        <div>
          <small>Captions</small>
          <strong>Word-by-word pop</strong>
        </div>
      </div>

      <div className="hero-chip hero-chip-c">
        <span className="chip-ico blue">
          <Rocket size={15} />
        </span>
        <div>
          <small>Export</small>
          <strong>1080 × 1920 · 30fps</strong>
        </div>
      </div>

      <div className="hero-mini-timeline">
        <span className="hmt-wave">
          {Array.from({ length: 28 }).map((_, i) => (
            <i key={i} style={{ height: `${18 + Math.abs(Math.sin(i * 1.7)) * 70}%` }} />
          ))}
        </span>
        <span className="hmt-clip" />
      </div>
    </div>
  );
}

function StepCard({ n, icon: Icon, title, text, accent }) {
  return (
    <div className={`step-card step-${accent}`}>
      <div className="step-top">
        <span className="step-ico">
          <Icon size={19} />
        </span>
        <span className="step-n mono">0{n}</span>
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

function EmptyHero({ onOpenImport, onDemo, demoBusy, system, systemError, onOpenSettings }) {
  const missing = missingCapabilities(system);
  const engineDown = Boolean(system) && !isEngineReady(system);
  return (
    <div className="dash-empty">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="eyebrow-dot" /> Local video clipping studio
          </span>
          <h1>
            Long videos in.
            <br />
            <span className="hero-grad">Clips that stop</span>
            <br />
            the scroll out.
          </h1>
          <p className="hero-lead">
            ClawClip listens to your video on this PC, finds the moments worth posting, and burns in punchy,
            word-by-word captions. Ready for TikTok, Reels and Shorts in a couple of clicks.
          </p>
          <div className="hero-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => onOpenImport('upload')}>
              <Upload size={18} /> Import a video
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={onDemo} disabled={demoBusy}>
              {demoBusy ? <Spinner size={17} /> : <Clapperboard size={18} />}
              {demoBusy ? 'Loading demo…' : 'Try the demo'}
            </button>
          </div>
          <div className="hero-trust">
            <span>
              <Check size={14} /> 100% on your PC
            </span>
            <span>
              <Check size={14} /> Auto captions
            </span>
            <span>
              <Check size={14} /> 9:16 · 1:1 · 16:9
            </span>
          </div>
        </div>
        <div className="hero-visual">
          <HeroArt />
        </div>
      </section>

      {engineDown ? (
        <div className="engine-warning">
          <AlertTriangle size={18} />
          <div>
            <strong>Some local tools need attention</strong>
            <span>
              {missing.length
                ? `ClawClip couldn't find: ${missing.join(', ')}. Check the engine setup before importing.`
                : 'The engine check reported a problem. Open engine settings for details.'}
            </span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSettings}>
            <Settings2 size={15} /> View engine
          </button>
        </div>
      ) : null}

      <section className="steps">
        <div className="steps-head">
          <h2>From raw footage to ready-to-post in three steps</h2>
          <span>No timeline gymnastics. No editing degree.</span>
        </div>
        <div className="steps-grid">
          <StepCard
            n={1}
            icon={UploadCloud}
            accent="lime"
            title="Drop in a long video"
            text="Upload a file from your PC or paste a video link. A podcast, stream, vlog, lesson or the bundled demo clip."
          />
          <StepCard
            n={2}
            icon={AudioLines}
            accent="pink"
            title="Local AI writes the captions"
            text="faster-whisper listens on your GPU or CPU, word by word. Then ClawClip scores hooks, pacing and payoff to pick clips."
          />
          <StepCard
            n={3}
            icon={Scissors}
            accent="blue"
            title="Make it yours and export"
            text="Pick a clip, tweak the hook, captions and framing live in the preview, then export a captioned MP4 ready to post."
          />
        </div>
      </section>

      <section className="feature-strip">
        <div className="feature-item">
          <span className="feature-ico">
            <AudioLines size={17} />
          </span>
          <div>
            <strong>Word-timed captions</strong>
            <span>Five styles with active-word highlights and hook banners.</span>
          </div>
        </div>
        <div className="feature-item">
          <span className="feature-ico">
            <Sparkles size={17} />
          </span>
          <div>
            <strong>Smart clip picking</strong>
            <span>Strong openers, tight pacing and complete thoughts, found automatically.</span>
          </div>
        </div>
        <div className="feature-item">
          <span className="feature-ico">
            <Zap size={17} />
          </span>
          <div>
            <strong>Fast local renders</strong>
            <span>GPU-accelerated exports in vertical, square or widescreen.</span>
          </div>
        </div>
      </section>
    </div>
  );
}

function stageBadge(project) {
  if (project.stage === 'ready') {
    return { cls: 'badge badge-ready', text: 'Ready', icon: Check };
  }
  if (project.stage === 'error') {
    return { cls: 'badge badge-error', text: 'Needs attention', icon: AlertTriangle };
  }
  return {
    cls: 'badge badge-working',
    text: `${STAGE_LABELS[project.stage] || 'Processing'} ${stagePercent(project)}%`,
    icon: Spinner,
  };
}

function ProjectCard({ project, index, onOpen, onAskDelete }) {
  const badge = stageBadge(project);
  const BadgeIcon = badge.icon;
  const working = project.stage !== 'ready' && project.stage !== 'error';
  const duration = project.source?.duration || 0;

  const onKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(project.id);
    }
  };

  let meta = '';
  if (project.stage === 'ready') {
    const clipWord = project.clipCount === 1 ? 'clip' : 'clips';
    meta = `${project.clipCount} ${clipWord} · ${project.exportedCount} exported`;
  } else if (project.stage === 'error') {
    meta = 'Processing stopped';
  } else {
    const info = STAGE_INFO[project.stage];
    meta = `${info?.label || 'Processing'}…`;
  }

  return (
    <article
      className={`project-card ${working ? 'is-working' : ''} ${project.stage === 'error' ? 'is-error' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(project.id)}
      onKeyDown={onKeyDown}
      aria-label={`Open project ${project.name}`}
      style={{ '--i': index }}
    >
      <div className="pc-thumb">
        {project.thumbUrl ? (
          <img src={project.thumbUrl} alt="" loading="lazy" draggable="false" />
        ) : (
          <div className="pc-thumb-fallback">
            {working ? <Spinner size={26} /> : <Film size={30} />}
            <span>{project.name}</span>
          </div>
        )}
        <div className="pc-shade" />
        <span className={badge.cls}>
          <BadgeIcon size={13} className={working ? 'spin' : ''} />
          {badge.text}
        </span>
        {duration > 0 ? <span className="pc-duration mono">{formatTime(duration)}</span> : null}
        <button
          type="button"
          className="pc-delete"
          aria-label={`Delete project ${project.name}`}
          title="Delete project"
          onClick={(e) => {
            e.stopPropagation();
            onAskDelete(project);
          }}
        >
          <Trash2 size={16} />
        </button>
        {working ? (
          <div className="pc-progress">
            <span style={{ width: `${Math.max(4, stagePercent(project))}%` }} />
          </div>
        ) : null}
      </div>

      <div className="pc-body">
        <div className="pc-title-row">
          <h3>{project.name}</h3>
          <span className="pc-arrow">
            <ArrowRight size={17} />
          </span>
        </div>
        <div className="pc-meta">
          <span>{meta}</span>
          <i />
          <span>{timeAgo(project.createdAt)}</span>
        </div>
        {project.stage === 'error' && project.error ? <p className="pc-error">{project.error}</p> : null}
        {project.stage === 'ready' && project.clipCount > 0 ? (
          <div className="pc-foot">
            {project.renderingCount > 0 ? (
              <span className="pc-pill pc-pill-work">
                <Spinner size={11} /> Exporting {project.renderingCount}
              </span>
            ) : project.exportedCount > 0 ? (
              <span className="pc-pill pc-pill-ok">
                <Check size={12} /> {project.exportedCount} ready to post
              </span>
            ) : (
              <span className="pc-pill">Open to edit & export</span>
            )}
            {project.source ? (
              <span className="pc-dims mono">
                {project.source.width}×{project.source.height}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function Dashboard({
  projects,
  projectsLoaded,
  projectsError,
  system,
  systemError,
  demoBusy,
  onOpenProject,
  onOpenImport,
  onOpenSettings,
  onDemo,
  onDeleteProject,
  onRefresh,
}) {
  const [dragOver, setDragOver] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const dragDepth = useRef(0);

  const hasProjects = projects.length > 0;

  const onDragEnter = useCallback((e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  }, []);

  const onDragOver = useCallback((e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDragLeave = useCallback((e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  }, []);

  const onDrop = useCallback(
    (e) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragOver(false);
      const file = e.dataTransfer.files[0];
      if (!isVideoFile(file)) {
        onOpenImport('upload', null);
        return;
      }
      onOpenImport('upload', file);
    },
    [onOpenImport]
  );

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await onDeleteProject(deleteTarget.id);
      setDeleteTarget(null);
    } catch {
      /* toast handled at app level if needed */
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="dashboard"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <Sidebar
        projects={projects}
        system={system}
        systemError={systemError}
        onOpenSettings={onOpenSettings}
        onHome={() => {
          if (window.location.hash && window.location.hash !== '#/') window.location.hash = '#/';
        }}
      />

      <main className="dash-main">
        {!projectsLoaded ? (
          <div className="dash-loading">
            <Spinner size={26} />
            <span>Loading your studio…</span>
          </div>
        ) : !hasProjects ? (
          <>
            {projectsError ? (
              <div className="inline-error">
                <AlertTriangle size={16} /> {projectsError}
                <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh}>
                  Try again
                </button>
              </div>
            ) : null}
            <EmptyHero
              onOpenImport={onOpenImport}
              onDemo={onDemo}
              demoBusy={demoBusy}
              system={system}
              systemError={systemError}
              onOpenSettings={onOpenSettings}
            />
          </>
        ) : (
          <div className="dash-projects">
            <header className="dash-top">
              <div>
                <span className="eyebrow">
                  <span className="eyebrow-dot" /> Your studio
                </span>
                <h1>Projects</h1>
                <p>
                  {projects.length} project{projects.length === 1 ? '' : 's'} on this PC. Pick up where you left off,
                  or drop in something new.
                </p>
              </div>
              <div className="dash-top-actions">
                <button type="button" className="btn btn-secondary" onClick={() => onOpenImport('link')}>
                  <Link2 size={16} /> Paste a link
                </button>
                <button type="button" className="btn btn-primary" onClick={() => onOpenImport('upload')}>
                  <Plus size={17} /> New project
                </button>
              </div>
            </header>

            <div className="drop-strip" onClick={() => onOpenImport('upload')} role="button" tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenImport('upload');
                }
              }}
            >
              <span className="drop-strip-ico">
                <UploadCloud size={20} />
              </span>
              <div className="drop-strip-copy">
                <strong>Drop a video anywhere to import</strong>
                <span>MP4, MOV, MKV, WEBM, M4V or AVI up to 8 GB — or click to browse.</span>
              </div>
              <span className="drop-strip-demo">
                No footage handy?{' '}
                <button
                  type="button"
                  className="link-btn"
                  disabled={demoBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDemo();
                  }}
                >
                  {demoBusy ? 'Loading demo…' : 'Try the demo clip'}
                </button>
              </span>
            </div>

            {projectsError ? (
              <div className="inline-error">
                <AlertTriangle size={16} /> {projectsError}
              </div>
            ) : null}

            <div className="project-grid">
              {projects.map((p, i) => (
                <ProjectCard
                  key={p.id}
                  project={p}
                  index={i}
                  onOpen={onOpenProject}
                  onAskDelete={(proj) => setDeleteTarget(proj)}
                />
              ))}
            </div>
          </div>
        )}
      </main>

      {dragOver ? (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">
            <UploadCloud size={42} />
            <strong>Drop to import</strong>
            <span>We'll open the import window with your video ready to go.</span>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete this project?"
        message={
          deleteTarget
            ? `“${deleteTarget.name}”, its clips and any exported videos will be permanently removed from this PC. This can't be undone.`
            : ''
        }
        confirmLabel={deleting ? 'Deleting…' : 'Delete project'}
        danger
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}
