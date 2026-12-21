import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  FileVideo2,
  Info,
  Link2,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';

import api, { uploadProject } from '../api.js';
import { Modal, ModalClose, Spinner } from './ui.jsx';
import { formatBytes } from '../lib/ui.js';

const ACCEPT_EXTS = ['mp4', 'mov', 'mkv', 'webm', 'm4v', 'avi'];
const MAX_SIZE = 8 * 1024 * 1024 * 1024;

function validateFile(file) {
  if (!file) return 'Choose a video file first.';
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ACCEPT_EXTS.includes(ext)) {
    return 'That file type is not supported. Choose an MP4, MOV, MKV, WEBM, M4V or AVI video.';
  }
  if (file.size === 0) return 'That file is empty. Choose another video.';
  if (file.size > MAX_SIZE) return 'That file is larger than the 8 GB upload limit.';
  return null;
}

function validHttpUrl(value) {
  try {
    const u = new URL(String(value || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function ImportModal({
  open,
  tab = 'upload',
  initialFile = null,
  onClose,
  onCreated,
  onDemo,
  demoBusy = false,
  ytdlpOk = true,
  systemLoaded = false,
}) {
  const [mode, setMode] = useState(tab);
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [finalizing, setFinalizing] = useState(false);
  const [url, setUrl] = useState('');
  const [submittingUrl, setSubmittingUrl] = useState(false);
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const urlInputRef = useRef(null);
  const mockTimerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setMode(tab === 'link' ? 'link' : 'upload');
    setFile(initialFile || null);
    setDrag(false);
    setError('');
    setUploading(false);
    setProgress(0);
    setFinalizing(false);
    setUrl('');
    setSubmittingUrl(false);
    abortRef.current = null;
  }, [open, tab, initialFile]);

  useEffect(
    () => () => {
      if (mockTimerRef.current) clearInterval(mockTimerRef.current);
    },
    []
  );

  const selectFile = useCallback((f) => {
    if (!f) return;
    setError('');
    setFile(f);
  }, []);

  const onDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDrag(false);
    if (uploading) return;
    const f = e.dataTransfer?.files?.[0];
    if (f) selectFile(f);
  };

  const startUpload = async () => {
    if (uploading) return;
    const problem = validateFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setUploading(true);
    setProgress(0);
    setFinalizing(false);

    // While the local server finishes probing, show a gentle "finalizing" bar.
    mockTimerRef.current = setInterval(() => {
      setProgress((p) => (p >= 1 ? Math.min(0.985, p + 0.003) : p));
    }, 220);

    const { promise, abort } = uploadProject(file, {
      onProgress: (p) => {
        if (p >= 0.999) setFinalizing(true);
        setProgress((prev) => Math.max(prev, Math.min(1, p)));
      },
    });
    abortRef.current = abort;
    try {
      const project = await promise;
      setUploading(false);
      setFinalizing(false);
      if (mockTimerRef.current) clearInterval(mockTimerRef.current);
      onCreated?.(project);
    } catch (err) {
      if (mockTimerRef.current) clearInterval(mockTimerRef.current);
      setUploading(false);
      setFinalizing(false);
      setProgress(0);
      abortRef.current = null;
      if (err?.aborted) setError('Upload cancelled. Your video was not imported.');
      else setError(err?.message || 'Upload failed. Make sure ClawClip is still running.');
    }
  };

  const cancelUpload = () => {
    try {
      abortRef.current?.abort();
    } catch {
      /* ignore */
    }
  };

  const startUrlImport = async (e) => {
    e?.preventDefault?.();
    if (submittingUrl) return;
    const value = url.trim();
    if (!value) {
      setError('Paste a video link first.');
      return;
    }
    if (!validHttpUrl(value)) {
      setError('That does not look like a valid http(s) link.');
      return;
    }
    if (!ytdlpOk) {
      setError('Link importing needs yt-dlp, which is not installed. Install it or upload the video file instead.');
      return;
    }
    setError('');
    setSubmittingUrl(true);
    try {
      const { project } = await api.createFromUrl(value);
      onCreated?.(project, 'Link received — downloading the video now.');
    } catch (err) {
      setError(err?.message || 'Could not import that link.');
    } finally {
      setSubmittingUrl(false);
    }
  };

  const busy = uploading || submittingUrl;
  const close = () => {
    if (uploading) {
      cancelUpload();
      return;
    }
    if (submittingUrl) return;
    onClose?.();
  };

  if (!open) return null;

  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);

  return (
    <Modal onClose={close} size="md" labelledBy="import-title">
      <div className="modal-head">
        <div>
          <span className="modal-eyebrow">New project</span>
          <h2 id="import-title" className="modal-title">
            Bring in a video
          </h2>
        </div>
        <ModalClose onClick={close} />
      </div>

      <div className="import-tabs" role="tablist" aria-label="Import method">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'upload'}
          className={`import-tab ${mode === 'upload' ? 'is-active' : ''}`}
          onClick={() => {
            if (uploading) return;
            setMode('upload');
            setError('');
          }}
        >
          <UploadCloud size={16} /> Upload a file
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'link'}
          className={`import-tab ${mode === 'link' ? 'is-active' : ''}`}
          onClick={() => {
            if (uploading) return;
            setMode('link');
            setError('');
            setTimeout(() => urlInputRef.current?.focus(), 30);
          }}
        >
          <Link2 size={16} /> Paste a link
        </button>
      </div>

      <div className="modal-body import-body">
        {mode === 'upload' ? (
          <>
            <div
              className={`dropzone ${drag ? 'is-drag' : ''} ${file ? 'has-file' : ''} ${uploading ? 'is-busy' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (!uploading) setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={onDrop}
              onClick={() => {
                if (!uploading) inputRef.current?.click();
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (!uploading) inputRef.current?.click();
                }
              }}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".mp4,.mov,.mkv,.webm,.m4v,.avi,video/*"
                className="visually-hidden"
                onChange={(e) => {
                  selectFile(e.target.files?.[0] || null);
                  e.target.value = '';
                }}
              />
              {!file ? (
                <>
                  <span className="dropzone-ico">
                    <UploadCloud size={28} />
                  </span>
                  <strong>Drop your video here</strong>
                  <span>or click to browse your PC</span>
                  <small>MP4 · MOV · MKV · WEBM · M4V · AVI — up to 8 GB</small>
                </>
              ) : (
                <>
                  <span className="dropzone-ico file">
                    <FileVideo2 size={26} />
                  </span>
                  <div className="file-meta">
                    <strong title={file.name}>{file.name}</strong>
                    <span>
                      {formatBytes(file.size)} · {uploading ? (finalizing ? 'Finishing upload & reading video…' : 'Uploading to ClawClip…') : 'Ready to import'}
                    </span>
                  </div>
                  {!uploading ? (
                    <button
                      type="button"
                      className="icon-btn file-remove"
                      aria-label="Remove selected file"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFile(null);
                        setError('');
                      }}
                    >
                      <X size={17} />
                    </button>
                  ) : null}
                </>
              )}
            </div>

            {uploading ? (
              <div className="upload-progress" aria-live="polite">
                <div className="progress-track">
                  <span style={{ width: `${pct}%` }} className={pct >= 100 ? 'is-pulsing' : ''} />
                </div>
                <div className="progress-meta">
                  <span>{finalizing || pct >= 100 ? 'Reading video & creating project…' : `Uploading… ${pct}%`}</span>
                  <span className="mono">{pct}%</span>
                </div>
              </div>
            ) : null}

            {!uploading ? (
              <div className="import-hint">
                <ShieldCheck size={16} />
                <span>
                  Your file is copied straight into ClawClip's local library on this PC. Nothing is sent to a cloud
                  service.
                </span>
              </div>
            ) : null}
          </>
        ) : (
          <form className="link-form" onSubmit={startUrlImport}>
            <label className="field">
              <span className="field-label-row">
                <span className="field-label">Video link</span>
                <span className="field-hint">Public links work best</span>
              </span>
              <div className="input-with-icon">
                <Link2 size={17} />
                <input
                  ref={urlInputRef}
                  type="url"
                  className="input"
                  placeholder="https://www.youtube.com/watch?v=…"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    if (error) setError('');
                  }}
                  disabled={submittingUrl}
                  spellCheck="false"
                  autoComplete="off"
                />
              </div>
            </label>

            <div className={`import-hint ${!ytdlpOk && systemLoaded ? 'is-warning' : ''}`}>
              {!ytdlpOk && systemLoaded ? <AlertTriangle size={16} /> : <Info size={16} />}
              <span>
                {!ytdlpOk && systemLoaded
                  ? 'yt-dlp was not found on this PC, so link importing is unavailable. Install it with “python -m pip install -U yt-dlp” or upload the file instead.'
                  : 'ClawClip downloads the video with yt-dlp, then transcribes, clips and exports entirely on this PC. Works with YouTube, TikTok, Instagram, X and many more. Only download content you have the right to use.'}
              </span>
            </div>
          </form>
        )}

        {error ? (
          <div className="inline-error import-error" role="alert">
            <AlertTriangle size={16} />
            <span>{error}</span>
          </div>
        ) : null}
      </div>

      <div className="modal-foot import-foot">
        <button
          type="button"
          className="demo-link"
          onClick={() => onDemo?.()}
          disabled={busy || demoBusy}
        >
          {demoBusy ? <Spinner size={14} /> : <Clapperboard size={15} />}
          {demoBusy ? 'Loading demo…' : 'No footage handy? Try the demo'}
        </button>

        <div className="import-foot-actions">
          {uploading ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={cancelUpload}>
                Cancel upload
              </button>
              <button type="button" className="btn btn-primary" disabled>
                <Spinner size={16} /> Uploading…
              </button>
            </>
          ) : mode === 'upload' ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={startUpload} disabled={!file}>
                <UploadCloud size={16} /> Upload & transcribe
                <ArrowRight size={15} />
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submittingUrl}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={startUrlImport} disabled={submittingUrl || !url.trim()}>
                {submittingUrl ? <Spinner size={16} /> : <Link2 size={16} />}
                {submittingUrl ? 'Starting…' : 'Import from link'}
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
