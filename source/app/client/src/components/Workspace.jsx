import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  AudioLines,
  Check,
  Clapperboard,
  Download,
  Film,
  Info,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  SkipBack,
  Sparkles,
  Timer,
  TriangleAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { clamp, formatBytes, formatTime, formatTimePrecise } from '@shared/captions.js';

import api from '../api.js';
import { ConfirmDialog, Spinner } from './ui.jsx';
import PreviewStage from './PreviewStage.jsx';
import Timeline from './Timeline.jsx';
import ClipsPanel from './ClipsPanel.jsx';
import Inspector from './Inspector.jsx';
import ResultModal from './ResultModal.jsx';
import {
  RENDER_FIELDS,
  clipDuration,
  exportedUrl,
  formatDurationWords,
  isExporting,
  languageLabel,
  needsExport,
  stageInfo,
  stagePercent,
} from '../lib/ui.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* --------------------------- project name input -------------------------- */

function ProjectNameEditor({ name, onRename, disabled }) {
  const [draft, setDraft] = useState(name || '');
  const focusedRef = useRef(false);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(name || '');
  }, [name]);

  const commit = async () => {
    focusedRef.current = false;
    if (cancelledRef.current) {
      cancelledRef.current = false;
      setDraft(name || '');
      return;
    }
    const clean = draft.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!clean) {
      setDraft(name || '');
      return;
    }
    if (clean === name) {
      if (draft !== clean) setDraft(clean);
      return;
    }
    setDraft(clean);
    try {
      await onRename(clean);
    } catch {
      setDraft(name || '');
    }
  };

  return (
    <input
      className="ws-name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => {
        focusedRef.current = true;
        cancelledRef.current = false;
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelledRef.current = true;
          setDraft(name || '');
          e.currentTarget.blur();
        }
      }}
      maxLength={80}
      spellCheck="false"
      autoComplete="off"
      disabled={disabled}
      aria-label="Project name"
      title="Click to rename this project"
    />
  );
}

/* ----------------------------- processing view --------------------------- */

function ProcessingView({ project, onRetry, retrying, onBack }) {
  const info = stageInfo(project);
  const percent = stagePercent(project);
  const isError = project.stage === 'error';
  const stepIndex = isError ? -1 : Math.min(3, info.step);

  const steps = [
    { label: 'Import', icon: Film },
    { label: 'Read', icon: AudioLines },
    { label: 'Transcribe', icon: AudioLines },
    { label: 'Find clips', icon: Sparkles },
  ];

  const MainIcon = isError
    ? AlertTriangle
    : project.stage === 'transcribing'
      ? AudioLines
      : project.stage === 'clipping'
        ? Sparkles
        : Film;

  return (
    <div className="ws-state">
      <div className={`processing-card ${isError ? 'is-error' : ''}`}>
        <span className="proc-eyebrow">{isError ? 'Processing stopped' : `Step ${Math.min(4, info.step + 1)} of 4`}</span>
        <div className="proc-icon">
          {isError ? <MainIcon size={30} /> : project.stage === 'transcribing' ? (
            <span className="proc-bars" aria-hidden="true">
              {Array.from({ length: 9 }).map((_, i) => (
                <i key={i} style={{ animationDelay: `${i * 0.09}s` }} />
              ))}
            </span>
          ) : (
            <MainIcon size={30} />
          )}
        </div>
        <h2>{info.title}</h2>
        <p className="proc-blurb">
          {isError ? 'ClawClip hit a snag while preparing this project. Your video is safe — retry to pick up where it stopped.' : info.blurb}
        </p>

        {isError ? (
          <div className="proc-error" role="alert">
            <AlertTriangle size={16} />
            <span>{project.error || 'Something went wrong while processing this video.'}</span>
          </div>
        ) : (
          <>
            <div className="proc-progress">
              <div className="progress-track big">
                <span style={{ width: `${Math.max(4, percent)}%` }} />
              </div>
              <div className="proc-progress-meta">
                <span>{info.label}</span>
                <span className="mono">{percent}%</span>
              </div>
            </div>

            {project.stage === 'transcribing' && project.liveText ? (
              <div className="proc-live">
                <span>Hearing now</span>
                <p>“{project.liveText}”</p>
              </div>
            ) : null}

            <div className="proc-steps">
              {steps.map((s, i) => {
                const Icon = s.icon;
                const done = i < stepIndex;
                const active = i === stepIndex;
                return (
                  <div key={s.label} className={`proc-step ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}>
                    <span className="proc-step-dot">
                      {done ? <Check size={13} /> : active ? <Spinner size={13} /> : <Icon size={13} />}
                    </span>
                    {s.label}
                  </div>
                );
              })}
            </div>

            <p className="proc-privacy">
              <ShieldCheck size={14} /> Runs locally on this PC. You can leave this tab and come back.
            </p>
          </>
        )}

        {isError ? (
          <div className="proc-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={onRetry} disabled={retrying}>
              {retrying ? <Spinner size={16} /> : <RefreshCw size={16} />}
              {retrying ? 'Retrying…' : 'Retry processing'}
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={onBack}>
              <ArrowLeft size={16} /> Back to projects
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------- workspace ------------------------------ */

export default function Workspace({
  projectId,
  onBack,
  onOpenSettings,
  onProjectGone,
  refreshProjects,
  toast,
}) {
  const [project, setProjectState] = useState(null);
  const projectRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(null);

  const [selectedId, setSelectedIdState] = useState(null);
  const selectedIdRef = useRef(null);
  const [time, setTimeState] = useState(0);
  const timeRef = useRef(0);
  const [playing, setPlayingState] = useState(false);
  const playingRef = useRef(false);
  const [muted, setMuted] = useState(false);
  const [panelTab, setPanelTab] = useState('clips');

  const [resultClipId, setResultClipId] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [busyAction, setBusyAction] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const lastCleanupSeenRef = useRef(null);

  const previewRef = useRef(null);
  const pendingRef = useRef(new Map());
  const pendingSeekRef = useRef(null);
  const watchedClipRef = useRef(null);
  const selectedClipRef = useRef(null);
  const mutationAtRef = useRef(0);

  const setProjectBoth = useCallback((updater) => {
    const prev = projectRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (next === null && prev === null) return prev;
    projectRef.current = next;
    setProjectState(next);
    return next;
  }, []);

  const updateTime = useCallback((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return;
    timeRef.current = n;
    setTimeState(n);
  }, []);

  const updatePlaying = useCallback((v) => {
    const next = Boolean(v);
    playingRef.current = next;
    setPlayingState(next);
  }, []);

  const selectClipId = useCallback((id) => {
    selectedIdRef.current = id;
    setSelectedIdState(id);
  }, []);

  /* ----------------------------- pending saves --------------------------- */

  const hasPendingWrites = useCallback(() => {
    for (const entry of pendingRef.current.values()) {
      if ((entry.patch && Object.keys(entry.patch).length > 0) || entry.sending > 0) return true;
    }
    return false;
  }, []);

  const flushClipPatch = useCallback(
    async (clipId) => {
      const entry = pendingRef.current.get(clipId);
      if (!entry) return true;
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (!Object.keys(entry.patch).length) return true;
      if (entry.failed) return false;
      if (entry.sending > 0) return true;

      const patch = entry.patch;
      entry.patch = {};
      entry.sending += 1;

      const queueFollowUp = () => {
        if (
          entry.sending === 0 &&
          Object.keys(entry.patch).length > 0 &&
          !entry.failed &&
          !entry.timer &&
          pendingRef.current.get(clipId) === entry
        ) {
          entry.timer = setTimeout(() => {
            entry.timer = null;
            flushClipPatch(clipId).catch(() => {});
          }, 20);
        }
      };

      try {
        const { clip: serverClip } = await api.patchClip(projectId, clipId, patch);
        const cur = projectRef.current?.clips?.find((c) => c.id === clipId);
        if (cur && serverClip) {
          const newer = Object.keys(entry.patch).length > 0;
          if (!newer) {
            const clean = { ...serverClip };
            delete clean.export;
            setProjectBoth((p) => {
              if (!p) return p;
              return { ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...clean } : c)) };
            });
          }
        }
        return true;
      } catch (err) {
        entry.patch = { ...patch, ...entry.patch };
        entry.failed = true;
        toast(
          err?.message ? `Couldn't save clip changes: ${err.message}` : "Couldn't save clip changes. Is ClawClip still running?",
          'error'
        );
        return false;
      } finally {
        entry.sending -= 1;
        queueFollowUp();
      }
    },
    [projectId, setProjectBoth, toast]
  );

  const flushAllPending = useCallback(async () => {
    let ok = true;
    for (const entry of pendingRef.current.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
    }
    let guard = 0;
    while (guard++ < 45) {
      const all = [...pendingRef.current.entries()];
      const sendable = all.filter(
        ([, e]) => Object.keys(e.patch).length > 0 && e.sending === 0 && !e.failed
      );
      if (sendable.length) {
        const results = await Promise.all(sendable.map(([cid]) => flushClipPatch(cid)));
        if (results.some((r) => !r)) ok = false;
        continue;
      }
      if (all.some(([, e]) => e.sending > 0)) {
        await sleep(30);
        continue;
      }
      break;
    }
    for (const entry of pendingRef.current.values()) {
      if (Object.keys(entry.patch).length > 0) ok = false;
    }
    return ok;
  }, [flushClipPatch]);

  const discardPending = useCallback((keepIds = null) => {
    for (const [cid, entry] of [...pendingRef.current.entries()]) {
      if (keepIds && keepIds.has(cid)) continue;
      if (entry.timer) clearTimeout(entry.timer);
      pendingRef.current.delete(cid);
    }
  }, []);

  const applyClipPatch = useCallback(
    (clipId, patch) => {
      const prev = projectRef.current;
      const clip = prev?.clips?.find((c) => c.id === clipId);
      if (!clip) return;
      const changes = {};
      for (const [key, value] of Object.entries(patch || {})) {
        if (key !== 'title' && !RENDER_FIELDS.includes(key)) continue;
        if (clip[key] !== value) changes[key] = value;
      }
      if (!Object.keys(changes).length) return;

      mutationAtRef.current = Date.now();
      const renderTouched = Object.keys(changes).some((k) => RENDER_FIELDS.includes(k));
      setProjectBoth((p) => {
        if (!p) return p;
        return {
          ...p,
          clips: p.clips.map((c) => {
            if (c.id !== clipId) return c;
            const next = { ...c, ...changes };
            if (renderTouched && c.export?.status === 'done') {
              next.export = { ...c.export, stale: true };
            }
            return next;
          }),
        };
      });

      const entry = pendingRef.current.get(clipId) || {
        patch: {},
        sending: 0,
        timer: null,
        failed: false,
      };
      Object.assign(entry.patch, changes);
      entry.failed = false;
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => {
        entry.timer = null;
        flushClipPatch(clipId).catch(() => {});
      }, 420);
      pendingRef.current.set(clipId, entry);
    },
    [flushClipPatch, setProjectBoth]
  );

  /* ------------------------------- session timer -------------------------- */

  useEffect(() => {
    const startedAt = Date.now();
    const id = setInterval(() => {
      if (!document.hidden) setSessionSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  /* -------------------------------- loading ------------------------------- */

  const loadProject = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    try {
      const { project: fresh } = await api.getProject(projectId);
      projectRef.current = fresh;
      setProjectState(fresh);
      setLoading(false);
    } catch (err) {
      if (err?.status === 404) setNotFound(true);
      else setLoadError(err?.message || 'Could not open this project.');
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadProject();
  }, [loadProject]);

  /* Flush any pending edits if the workspace unmounts. */
  useEffect(
    () => () => {
      for (const [cid, entry] of pendingRef.current) {
        if (entry.timer) clearTimeout(entry.timer);
        if (Object.keys(entry.patch).length > 0 && entry.sending === 0 && !entry.failed) {
          const patch = entry.patch;
          entry.patch = {};
          api.patchClip(projectId, cid, patch).catch(() => {});
        }
      }
    },
    [projectId]
  );

  const clips = project?.clips || [];
  const selectedClip = clips.find((c) => c.id === selectedId) || null;
  selectedClipRef.current = selectedClip;

  /* Keep a valid selection whenever clips change. */
  useEffect(() => {
    if (!project) return;
    const list = project.clips || [];
    if (!list.length) {
      if (selectedIdRef.current) {
        selectClipId(null);
        updatePlaying(false);
      }
      return;
    }
    if (!list.some((c) => c.id === selectedIdRef.current)) {
      pendingSeekRef.current = null;
      updatePlaying(false);
      selectClipId(list[0].id);
    }
  }, [project, selectClipId, updatePlaying]);

  /* Whenever the selected clip changes, park preview + playhead on it. */
  useEffect(() => {
    if (!selectedId) return;
    const clip = projectRef.current?.clips?.find((c) => c.id === selectedId);
    if (!clip) return;
    const pending = pendingSeekRef.current;
    pendingSeekRef.current = null;
    const target = clamp(
      pending != null ? pending : clip.start,
      clip.start,
      Math.max(clip.start, clip.end - 0.04)
    );
    updatePlaying(false);
    updateTime(target);
    previewRef.current?.seek(target);
  }, [selectedId, updateTime, updatePlaying]);

  /* ------------------------------- polling -------------------------------- */

  const checkWatched = useCallback(
    (freshProject) => {
      const cid = watchedClipRef.current;
      if (!cid) return;
      const clip = freshProject?.clips?.find((c) => c.id === cid);
      if (!clip) {
        watchedClipRef.current = null;
        return;
      }
      const exp = clip.export || {};
      if (exp.status === 'done' && !exp.stale) {
        watchedClipRef.current = null;
        setResultClipId(cid);
        toast('Export finished — your clip is ready to review.', 'success');
      } else if (exp.status === 'done' && exp.stale) {
        watchedClipRef.current = null;
        toast('Export finished, but the clip changed while rendering. Re-export to include your latest edits.', 'info');
      } else if (exp.status === 'error') {
        watchedClipRef.current = null;
        toast(`Export failed: ${exp.error || 'Unknown render error.'}`, 'error');
      }
    },
    [toast]
  );

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const tick = async () => {
      if (cancelled || inFlight || document.hidden) return;
      if (hasPendingWrites()) return;
      inFlight = true;
      const startedAt = Date.now();
      try {
        const { project: fresh } = await api.getProject(projectId);
        if (cancelled || hasPendingWrites()) return;
        if (mutationAtRef.current && mutationAtRef.current >= startedAt) return;
        setProjectBoth((prev) => (prev ? fresh : prev));
        checkWatched(fresh);
      } catch (err) {
        if (err?.status === 404) setNotFound(true);
      } finally {
        inFlight = false;
      }
    };
    const timer = setInterval(tick, 850);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [projectId, hasPendingWrites, setProjectBoth, checkWatched]);

  /* ----------------------------- interactions ----------------------------- */

  const handleSelectClip = useCallback(
    (clipId) => {
      const clip = projectRef.current?.clips?.find((c) => c.id === clipId);
      if (!clip) return;
      if (clipId === selectedIdRef.current) {
        updatePlaying(false);
        updateTime(clip.start);
        previewRef.current?.seek(clip.start);
        return;
      }
      pendingSeekRef.current = clip.start;
      updatePlaying(false);
      selectClipId(clipId);
    },
    [selectClipId, updatePlaying, updateTime]
  );

  const handleSelectAt = useCallback(
    (clipId, t) => {
      const clip = projectRef.current?.clips?.find((c) => c.id === clipId);
      if (!clip) return;
      const target = clamp(Number(t) || 0, clip.start, Math.max(clip.start, clip.end - 0.04));
      if (playingRef.current) updatePlaying(false);
      if (clipId !== selectedIdRef.current) {
        pendingSeekRef.current = target;
        selectClipId(clipId);
        return;
      }
      updateTime(target);
      previewRef.current?.seek(target);
    },
    [selectClipId, updatePlaying, updateTime]
  );

  const togglePlay = useCallback(() => {
    const clip = selectedClipRef.current;
    if (!clip) return;
    if (playingRef.current) {
      updatePlaying(false);
      return;
    }
    const t = timeRef.current;
    if (t < clip.start - 0.001 || t >= clip.end - 0.06) {
      updateTime(clip.start);
      previewRef.current?.seek(clip.start);
    }
    updatePlaying(true);
  }, [updatePlaying, updateTime]);

  const restartClip = useCallback(() => {
    const clip = selectedClipRef.current;
    if (!clip) return;
    updatePlaying(false);
    updateTime(clip.start);
    previewRef.current?.seek(clip.start);
  }, [updatePlaying, updateTime]);

  /* Keyboard shortcuts: Space = play/pause, ←/→ = nudge playhead. */
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (el && el.closest && el.closest('button, a, [role="button"]')) return;
      if (document.querySelector('.modal-backdrop')) return;
      const clip = selectedClipRef.current;
      if (!clip) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = (e.shiftKey ? 0.1 : 1) * (e.key === 'ArrowLeft' ? -1 : 1);
        const target = clamp(timeRef.current + delta, clip.start, Math.max(clip.start, clip.end - 0.04));
        updatePlaying(false);
        updateTime(target);
        previewRef.current?.seek(target);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, updatePlaying, updateTime]);

  /* ------------------------------- actions -------------------------------- */

  const patchWatermark = useCallback(
    async (patch) => {
      try {
        const { project: fresh } = await api.patchProject(projectId, { watermark: patch });
        mutationAtRef.current = Date.now();
        if (fresh) {
          setProjectBoth((prev) => {
            if (!prev) return prev;
            const merged = { ...prev, watermark: fresh.watermark };
            merged.clips = (prev.clips || []).map((c) => {
              const fc = (fresh.clips || []).find((x) => x.id === c.id);
              return fc ? { ...c, export: fc.export } : c;
            });
            return merged;
          });
        }
        refreshProjects?.();
        return true;
      } catch (err) {
        toast(err.message || 'Could not save watermark settings.', 'error');
        return false;
      }
    },
    [projectId, refreshProjects, setProjectBoth, toast]
  );

  const cleanupAt = project?.lastCleanup?.at || null;
  useEffect(() => {
    if (!cleanupAt) return;
    if (lastCleanupSeenRef.current === null) {
      lastCleanupSeenRef.current = cleanupAt;
      return;
    }
    if (lastCleanupSeenRef.current !== cleanupAt) {
      lastCleanupSeenRef.current = cleanupAt;
      const freed = project?.lastCleanup?.freedBytes || 0;
      toast(
        freed > 0
          ? `All clips exported — cleaned ${formatBytes(freed)} of temporary files.`
          : 'All clips exported — temporary storage is already clean.',
        'success'
      );
    }
  }, [cleanupAt, project?.lastCleanup?.freedBytes, toast]);

  const renameProject = useCallback(
    async (name) => {
      try {
        const { project: serverProject } = await api.renameProject(projectId, name);
        mutationAtRef.current = Date.now();
        setProjectBoth((p) => (p ? { ...p, name: serverProject?.name || name } : p));
        refreshProjects?.();
      } catch (err) {
        toast(err.message || 'Could not rename the project.', 'error');
        throw err;
      }
    },
    [projectId, refreshProjects, setProjectBoth, toast]
  );

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      const { project: fresh } = await api.retryProject(projectId);
      mutationAtRef.current = Date.now();
      watchedClipRef.current = null;
      setResultClipId(null);
      setProjectBoth(fresh);
      refreshProjects?.();
      toast('Picking up where it stopped…', 'info');
    } catch (err) {
      toast(err.message || 'Could not retry processing.', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const executeRefind = useCallback(async () => {
    if (busyAction === 'refind') return;
    setBusyAction('refind');
    // Old clips are about to be replaced, so pending edits to them are obsolete.
    discardPending();
    watchedClipRef.current = null;
    try {
      const { project: fresh } = await api.findClips(projectId);
      mutationAtRef.current = Date.now();
      updatePlaying(false);
      setResultClipId(null);
      pendingSeekRef.current = null;
      setProjectBoth(fresh);
      const first = fresh.clips?.[0]?.id || null;
      selectClipId(first);
      setPanelTab('clips');
      refreshProjects?.();
      if (fresh.clips?.length) toast('Fresh clips picked — your old clips were replaced.', 'success');
      else toast('No clips could be picked automatically. Add one manually with the timeline.', 'info');
    } catch (err) {
      toast(err.message || 'Could not find clips right now.', 'error');
    } finally {
      setBusyAction(null);
      setConfirmBusy(false);
      setConfirm(null);
    }
  }, [busyAction, discardPending, projectId, refreshProjects, selectClipId, setProjectBoth, toast, updatePlaying]);

  const askRefind = () => {
    if (busyAction) return;
    const list = projectRef.current?.clips || [];
    if (!list.length) {
      executeRefind();
      return;
    }
    setConfirmBusy(false);
    setConfirm({ type: 'refind' });
  };

  const handleAddClip = useCallback(
    async (startOverride) => {
      if (busyAction) return;
      const proj = projectRef.current;
      if (!proj || proj.stage !== 'ready') return;
      setBusyAction('add');
      try {
        const ok = await flushAllPending();
        if (!ok) {
          toast("Your latest edits couldn't be saved, so the new clip wasn't added. Try again.", 'error');
          return;
        }
        const total = Number(proj.source?.duration) || 0;
        const startRaw = startOverride != null ? startOverride : timeRef.current;
        const start = clamp(Number(startRaw) || 0, 0, Math.max(0, total - 0.6));
        const duration = Math.min(20, Math.max(2, total - start));
        const res = await api.addClip(projectId, {
          start: Math.round(start * 100) / 100,
          duration: Math.round(duration * 100) / 100,
        });
        mutationAtRef.current = Date.now();
        updatePlaying(false);
        const firstId = res.project?.clips?.[0]?.id || null;
        setProjectBoth(res.project);
        pendingSeekRef.current = res.clip?.start ?? start;
        selectClipId(res.clip?.id || firstId);
        setPanelTab('clips');
        refreshProjects?.();
        toast('Clip added — drag its edges on the timeline to fine-tune.', 'success');
      } catch (err) {
        toast(err.message || 'Could not add a new clip.', 'error');
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, flushAllPending, projectId, refreshProjects, selectClipId, setProjectBoth, toast, updatePlaying]
  );

  const executeDeleteClip = async () => {
    const clip = confirm?.type === 'delete-clip' ? confirm.clip : null;
    if (!clip) return;
    setConfirmBusy(true);

    const entry = pendingRef.current.get(clip.id);
    if (entry?.timer) clearTimeout(entry.timer);
    pendingRef.current.delete(clip.id);
    if (watchedClipRef.current === clip.id) watchedClipRef.current = null;

    const prevProject = projectRef.current;
    try {
      const { project: fresh } = await api.deleteClip(projectId, clip.id);
      mutationAtRef.current = Date.now();
      updatePlaying(false);
      setProjectBoth(fresh);
      setConfirm(null);
      refreshProjects?.();
      if (!(fresh.clips || []).length) {
        selectClipId(null);
      } else if (clip.id === selectedIdRef.current || !fresh.clips.some((c) => c.id === selectedIdRef.current)) {
        const oldIdx = Math.max(0, prevProject?.clips?.findIndex((c) => c.id === clip.id) ?? 0);
        const next = fresh.clips[Math.min(oldIdx, fresh.clips.length - 1)];
        pendingSeekRef.current = next.start;
        selectClipId(next.id);
      }
      toast('Clip deleted.', 'info');
    } catch (err) {
      toast(err.message || 'Could not delete the clip.', 'error');
    } finally {
      setConfirmBusy(false);
    }
  };

  const startRender = useCallback(
    async (clipId, { watch = true } = {}) => {
      if (busyAction) return;
      const proj = projectRef.current;
      const clip = proj?.clips?.find((c) => c.id === clipId);
      if (!clip) return;
      if (isExporting(clip)) {
        if (watch) watchedClipRef.current = clipId;
        toast('That clip is already exporting — hang tight.', 'info');
        return;
      }
      setBusyAction(`render-${clipId}`);
      try {
        const ok = await flushAllPending();
        if (!ok) {
          toast("Your latest edits couldn't be saved, so the export didn't start. Try again.", 'error');
          return;
        }
        const res = await api.renderClip(projectId, clipId);
        mutationAtRef.current = Date.now();
        const fresh = res.project;
        if (fresh) {
          if (!hasPendingWrites()) {
            setProjectBoth(fresh);
          } else {
            const fc = fresh.clips?.find((c) => c.id === clipId);
            if (fc) {
              setProjectBoth((p) =>
                p
                  ? { ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, export: fc.export } : c)) }
                  : p
              );
            }
          }
        }
        if (watch) {
          watchedClipRef.current = clipId;
          const fc = fresh?.clips?.find((c) => c.id === clipId);
          if (fc?.export?.status === 'done' && !fc.export?.stale) {
            watchedClipRef.current = null;
            setResultClipId(clipId);
            toast('Export finished — your clip is ready to review.', 'success');
          } else if (fc?.export?.status === 'error') {
            watchedClipRef.current = null;
            toast(`Export failed: ${fc.export.error || 'Unknown render error.'}`, 'error');
          } else {
            toast(
              res.already
                ? 'That clip is already exporting — hang tight.'
                : 'Export started — we’ll open the result as soon as it’s ready.',
              'info'
            );
          }
        }
        refreshProjects?.();
      } catch (err) {
        toast(err.message || 'Could not start the export.', 'error');
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, flushAllPending, hasPendingWrites, projectId, refreshProjects, setProjectBoth, toast]
  );

  const handleRenderAll = useCallback(async () => {
    if (busyAction) return;
    const proj = projectRef.current;
    if (!proj) return;
    if ((proj.clips || []).some(isExporting)) return;
    setBusyAction('render-all');
    try {
      const ok = await flushAllPending();
      if (!ok) {
        toast("Your latest edits couldn't be saved, so the exports didn't start. Try again.", 'error');
        return;
      }
      const res = await api.renderAll(projectId);
      mutationAtRef.current = Date.now();
      const fresh = res.project;
      if (fresh) {
        if (!hasPendingWrites()) {
          setProjectBoth(fresh);
        } else {
          setProjectBoth((p) =>
            p
              ? {
                  ...p,
                  clips: p.clips.map((c) => {
                    const fc = fresh.clips?.find((x) => x.id === c.id);
                    return fc ? { ...c, export: fc.export } : c;
                  }),
                }
              : p
          );
        }
      }
      watchedClipRef.current = null;
      if (res.queued > 0) {
        toast(`Exporting ${res.queued} clip${res.queued === 1 ? '' : 's'} — files are saved as they finish.`, 'info');
      } else {
        toast('Every clip is already exported and up to date.', 'info');
      }
      refreshProjects?.();
    } catch (err) {
      toast(err.message || 'Could not start the exports.', 'error');
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, flushAllPending, hasPendingWrites, projectId, refreshProjects, setProjectBoth, toast]);

  const handleTranscriptJump = useCallback(
    (seg) => {
      const clipsNow = projectRef.current?.clips || [];
      if (!clipsNow.length) return;
      const hit =
        clipsNow.find((c) => seg.start >= c.start - 0.06 && seg.start < c.end - 0.04) ||
        clipsNow.find((c) => seg.start < c.end && seg.end > c.start);
      if (hit) {
        handleSelectAt(hit.id, clamp(seg.start + 0.02, hit.start, hit.end - 0.04));
        return;
      }
      const sel = selectedClipRef.current;
      if (sel) {
        handleSelectAt(sel.id, seg.start);
        toast('That line is outside your clips. Use + to make a new clip from it.', 'info');
      }
    },
    [handleSelectAt, toast]
  );

  const handleClipFromSegment = useCallback(
    (seg) => {
      handleAddClip(seg.start);
    },
    [handleAddClip]
  );

  const handleShowFolder = async (clip) => {
    try {
      const res = await api.revealExport(projectId, clip.id);
      if (res && res.ok === false) toast('Could not open the folder automatically. The file is in data/media/exports.', 'info');
    } catch (err) {
      toast(err.message || 'Could not open the export folder.', 'error');
    }
  };

  /* ------------------------------- derived -------------------------------- */

  const isReady = project?.stage === 'ready';
  const activeExports = useMemo(() => clips.filter(isExporting), [clips]);
  const exportable = useMemo(() => clips.filter(needsExport), [clips]);
  const allUpToDate = isReady && clips.length > 0 && exportable.length === 0 && activeExports.length === 0;

  const resultClip = resultClipId ? clips.find((c) => c.id === resultClipId) || null : null;

  useEffect(() => {
    if (!resultClipId) {
      return;
    }
    if (!project) return;
    const c = (project.clips || []).find((x) => x.id === resultClipId);
    if (!c || c.export?.status !== 'done') setResultClipId(null);
  }, [resultClipId, project]);

  const sourceSummary = project?.source
    ? `${formatDurationWords(project.source.duration || 0)} source · ${project.source.width}×${project.source.height}${
        project.transcript?.language ? ` · ${languageLabel(project.transcript.language)}` : ''
      }`
    : '';

  const elapsed = selectedClip ? clamp(time - selectedClip.start, 0, clipDuration(selectedClip)) : 0;

  /* --------------------------------- render ------------------------------- */

  return (
    <div className="workspace">
      <header className="ws-header">
        <div className="ws-head-left">
          <button type="button" className="icon-btn ws-back" onClick={onBack} title="Back to projects" aria-label="Back to projects">
            <ArrowLeft size={19} />
          </button>
          <button type="button" className="ws-brand" onClick={onBack} title="ClawClip projects" aria-label="ClawClip projects">
            <span className="ws-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 64 64" width="26" height="26">
                <rect width="64" height="64" rx="16" fill="currentColor" />
                <path d="M21 22l22 20M43 22L21 42" stroke="#0A0A0D" strokeWidth="6" strokeLinecap="round" />
                <circle cx="17" cy="19" r="5.5" fill="none" stroke="#0A0A0D" strokeWidth="4.5" />
                <circle cx="17" cy="45" r="5.5" fill="none" stroke="#0A0A0D" strokeWidth="4.5" />
              </svg>
            </span>
          </button>
          <span className="ws-divider" aria-hidden="true" />
          <div className="ws-title-wrap">
            {project ? (
              <ProjectNameEditor name={project.name} onRename={renameProject} disabled={loading} />
            ) : (
              <span className="ws-name-skeleton" />
            )}
            <span className="ws-sub">
              {loading ? 'Opening project…' : notFound ? 'Project not found' : sourceSummary || 'Local project'}
            </span>
          </div>
        </div>

        <div className="ws-head-actions">
          {isReady ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm ws-action"
                onClick={askRefind}
                disabled={Boolean(busyAction)}
                title="Replace clips with fresh auto-picked moments"
              >
                {busyAction === 'refind' ? <Spinner size={15} /> : <Sparkles size={15} />}
                <span>{clips.length ? 'Find clips' : 'Auto-pick clips'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm ws-action"
                onClick={() => handleAddClip()}
                disabled={Boolean(busyAction)}
                title="Add a 20 second clip starting at the playhead"
              >
                {busyAction === 'add' ? <Spinner size={15} /> : <Plus size={16} />}
                <span>Add clip</span>
              </button>
              {clips.length > 0 && activeExports.length > 0 ? (
                <button type="button" className="btn btn-primary btn-sm ws-action" disabled title="Exports in progress">
                  <Spinner size={15} />
                  <span>Exporting {activeExports.length}…</span>
                </button>
              ) : clips.length > 0 && allUpToDate ? (
                <button type="button" className="btn btn-secondary btn-sm ws-action" disabled title="Every clip is exported and up to date">
                  <Check size={15} />
                  <span>All exported</span>
                </button>
              ) : clips.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm ws-action"
                  onClick={handleRenderAll}
                  disabled={Boolean(busyAction)}
                  title="Export every clip that isn't up to date"
                >
                  {busyAction === 'render-all' ? <Spinner size={15} /> : <Download size={15} />}
                  <span>Export all</span>
                  <em className="btn-count">{exportable.length}</em>
                </button>
              ) : null}
            </>
          ) : null}
          <span className="ws-timer mono" title="Time on this project this session (timer)">
            <Timer size={14} />
            {formatTime(sessionSeconds)}
          </span>
          <button type="button" className="icon-btn ws-settings" onClick={onOpenSettings} title="Engine settings" aria-label="Engine settings">
            <Settings2 size={18} />
          </button>
        </div>
      </header>

      {loading ? (
        <div className="ws-state">
          <div className="ws-loading">
            <Spinner size={26} />
            <span>Opening project…</span>
          </div>
        </div>
      ) : notFound ? (
        <div className="ws-state">
          <div className="state-card">
            <span className="state-ico">
              <TriangleAlert size={28} />
            </span>
            <h2>Project not found</h2>
            <p>This project may have been deleted or moved. Head back to your studio to open another one.</p>
            <button type="button" className="btn btn-primary" onClick={onBack}>
              <ArrowLeft size={16} /> Back to projects
            </button>
          </div>
        </div>
      ) : loadError ? (
        <div className="ws-state">
          <div className="state-card">
            <span className="state-ico">
              <AlertTriangle size={28} />
            </span>
            <h2>Couldn't open this project</h2>
            <p>{loadError}</p>
            <div className="state-actions">
              <button type="button" className="btn btn-primary" onClick={loadProject}>
                <RefreshCw size={15} /> Try again
              </button>
              <button type="button" className="btn btn-secondary" onClick={onBack}>
                Back to projects
              </button>
            </div>
          </div>
        </div>
      ) : project && project.stage !== 'ready' ? (
        <ProcessingView project={project} onRetry={handleRetry} retrying={retrying} onBack={onBack} />
      ) : project && clips.length === 0 ? (
        <div className="ws-state">
          <div className="state-card empty-clips">
            <span className="state-ico lime">
              <Clapperboard size={28} />
            </span>
            <h2>No clips in this project yet</h2>
            <p>
              Auto-picking didn't produce any clips from this video. Let ClawClip try again, or make a manual cut and
              trim it on the timeline.
            </p>
            <div className="state-actions">
              <button type="button" className="btn btn-primary" onClick={() => executeRefind()} disabled={Boolean(busyAction)}>
                {busyAction === 'refind' ? <Spinner size={15} /> : <Sparkles size={16} />}
                {busyAction === 'refind' ? 'Finding clips…' : 'Auto-pick clips'}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => handleAddClip()} disabled={Boolean(busyAction)}>
                <Plus size={16} /> Add a clip at 0:00
              </button>
            </div>
          </div>
        </div>
      ) : !project || !selectedClip ? (
        <div className="ws-state">
          <div className="ws-loading">
            <Spinner size={26} />
            <span>Preparing the editor…</span>
          </div>
        </div>
      ) : (
        <div className="workspace-body">
          <ClipsPanel
            project={project}
            clips={clips}
            selectedId={selectedId}
            selectedClip={selectedClip}
            time={time}
            tab={panelTab}
            onTabChange={setPanelTab}
            onSelectClip={handleSelectClip}
            onDeleteClip={(clip) => {
              setConfirmBusy(false);
              setConfirm({ type: 'delete-clip', clip });
            }}
            onTranscriptJump={handleTranscriptJump}
            onClipFromSegment={handleClipFromSegment}
          />

          <section className="center-col">
            <div className="stage-card">
              <PreviewStage
                ref={previewRef}
                project={project}
                clip={selectedClip}
                playing={playing}
                muted={muted}
                time={time}
                onTime={updateTime}
                onPlayingChange={updatePlaying}
                onTogglePlay={togglePlay}
              />

              <div className="transport">
                <div className="transport-left">
                  <button
                    type="button"
                    className="icon-btn tp-restart"
                    onClick={restartClip}
                    title="Back to clip start"
                    aria-label="Back to clip start"
                  >
                    <SkipBack size={18} />
                  </button>
                  <button
                    type="button"
                    className="tp-play"
                    onClick={togglePlay}
                    title={playing ? 'Pause (Space)' : 'Play (Space)'}
                    aria-label={playing ? 'Pause preview' : 'Play preview'}
                  >
                    {playing ? (
                      <Pause size={19} fill="currentColor" strokeWidth={0} />
                    ) : (
                      <Play size={19} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />
                    )}
                  </button>
                  <div className="tp-time mono" aria-live="off">
                    <strong>{formatTime(elapsed, { tenths: true })}</strong>
                    <span>/ {formatTime(clipDuration(selectedClip), { tenths: true })}</span>
                  </div>
                </div>

                <div className="transport-center">
                  <span className="tp-clip-title" title={selectedClip.title}>
                    {selectedClip.title || 'Untitled clip'}
                  </span>
                  <span className="tp-clip-range mono">
                    {formatTimePrecise(selectedClip.start)} → {formatTimePrecise(selectedClip.end)}
                  </span>
                </div>

                <div className="transport-right">
                  <span className="tp-chip" title="Preview loops inside this clip">
                    Loop
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setMuted((m) => !m)}
                    title={muted ? 'Unmute preview' : 'Mute preview'}
                    aria-label={muted ? 'Unmute preview' : 'Mute preview'}
                  >
                    {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                </div>
              </div>
            </div>

            <Timeline
              project={project}
              clips={clips}
              selectedId={selectedId}
              time={time}
              onSelectAt={handleSelectAt}
              onSeek={(t) => handleSelectAt(selectedIdRef.current, t)}
              onPatchClip={(clipId, patch) => applyClipPatch(clipId, patch)}
              onCommit={flushAllPending}
            />
          </section>

          <Inspector
            key={selectedClip.id}
            project={project}
            clip={selectedClip}
            index={clips.findIndex((c) => c.id === selectedClip.id)}
            total={clips.length}
            busy={Boolean(busyAction)}
            onPatch={(patch) => applyClipPatch(selectedClip.id, patch)}
            onRender={() => startRender(selectedClip.id, { watch: true })}
            onViewExport={() => {
              if (selectedClip.export?.status === 'done') setResultClipId(selectedClip.id);
            }}
            onPatchWatermark={patchWatermark}
            toast={toast}
          />
        </div>
      )}

      {resultClip && project ? (
        <ResultModal
          project={project}
          clip={resultClip}
          onClose={() => setResultClipId(null)}
          onShowFolder={() => handleShowFolder(resultClip)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.type === 'refind' ? 'Replace clips with fresh picks?' : 'Delete this clip?'}
        message={
          confirm?.type === 'refind'
            ? 'ClawClip will replace all current clips — and remove their exported files — with new auto-picked moments. Edits to the current clips will be lost.'
            : confirm?.clip
              ? `“${confirm.clip.title || 'Untitled clip'}” and its exported video will be permanently removed from this PC.`
              : ''
        }
        confirmLabel={
          confirm?.type === 'refind'
            ? busyAction === 'refind'
              ? 'Finding clips…'
              : 'Replace clips'
            : confirmBusy
              ? 'Deleting…'
              : 'Delete clip'
        }
        danger={confirm?.type !== 'refind'}
        busy={confirmBusy || busyAction === 'refind'}
        onConfirm={() => {
          if (confirm?.type === 'refind') executeRefind();
          else executeDeleteClip();
        }}
        onCancel={() => {
          if (!confirmBusy && busyAction !== 'refind') setConfirm(null);
        }}
      />
    </div>
  );
}
