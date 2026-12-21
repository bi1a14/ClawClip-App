import React from 'react';
import {
  AlertTriangle,
  Captions,
  CheckCircle2,
  Clock,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  MonitorPlay,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ASPECTS, CAPTION_PRESETS, LAYOUTS } from '@shared/captions.js';
import { Modal, ModalClose } from './ui.jsx';
import { clipDuration, downloadName, exportedUrl, formatBytes } from '../lib/ui.js';

function formatWhen(iso) {
  const d = new Date(iso || 0);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return d.toLocaleString();
  }
}

export default function ResultModal({ project, clip, onClose, onShowFolder }) {
  if (!clip || !project) return null;
  const exp = clip.export || {};
  const url = exportedUrl(project.id, clip);
  if (!url) return null;

  const aspect = ASPECTS[clip.aspect] || ASPECTS['9:16'];
  const preset = CAPTION_PRESETS[clip.captionPreset] || CAPTION_PRESETS['bold-pop'];
  const layout = LAYOUTS[clip.layout] || LAYOUTS.fill;
  const dur = clipDuration(clip);
  const stale = Boolean(exp.stale);
  const aspectClass = `aspect-${(ASPECTS[clip.aspect] ? clip.aspect : '9:16').replace(':', '-')}`;

  return (
    <Modal onClose={onClose} size="xl" labelledBy="result-title" className="result-modal">
      <div className="modal-head">
        <div>
          <span className="modal-eyebrow">
            <span className="eyebrow-dot" /> Export ready
          </span>
          <h2 id="result-title" className="modal-title">
            Your clip is ready to post
          </h2>
        </div>
        <ModalClose onClick={onClose} />
      </div>

      <div className="modal-body result-body">
        <div className={`result-video-wrap ${aspectClass}`}>
          <div className="result-video-frame">
            <video
              key={`${clip.id}-${exp.renderedAt || 'v'}`}
              src={url}
              controls
              playsInline
              autoPlay
              preload="metadata"
            />
          </div>
        </div>

        <div className="result-side">
          <span className="result-kicker">
            <CheckCircle2 size={15} /> Finished export
          </span>
          <h3>{clip.title || 'Untitled clip'}</h3>

          <div className="result-chips">
            <span className="r-chip mono">
              <MonitorPlay size={13} /> {aspect.width}×{aspect.height}
            </span>
            <span className="r-chip mono">
              <Clock size={13} /> {dur.toFixed(1)}s
            </span>
            <span className="r-chip">{layout.name} layout</span>
            {clip.captionsOn !== false ? (
              <span className="r-chip">
                <Captions size={13} /> {preset.name}
              </span>
            ) : (
              <span className="r-chip">No captions</span>
            )}
          </div>

          {stale ? (
            <div className="result-stale">
              <AlertTriangle size={16} />
              <span>
                You've changed this clip's settings since this file was rendered. Re-export it to include your latest
                edits.
              </span>
            </div>
          ) : null}

          <dl className="result-stats">
            <div>
              <dt>
                <HardDrive size={14} /> File size
              </dt>
              <dd className="mono">{exp.size ? formatBytes(exp.size) : '—'}</dd>
            </div>
            <div>
              <dt>
                <Sparkles size={14} /> Render time
              </dt>
              <dd className="mono">{exp.renderMs ? `${Math.max(1, Math.round(exp.renderMs / 1000))}s` : '—'}</dd>
            </div>
            <div>
              <dt>
                <Film size={14} /> Format
              </dt>
              <dd className="mono">MP4 · H.264 · AAC</dd>
            </div>
            <div>
              <dt>
                <Clock size={14} /> Exported
              </dt>
              <dd>{formatWhen(exp.renderedAt)}</dd>
            </div>
          </dl>

          <div className="result-actions">
            <a className="btn btn-primary btn-lg btn-grow" href={url} download={downloadName(clip)}>
              <Download size={18} /> Download MP4
            </a>
            <button type="button" className="btn btn-secondary btn-lg" onClick={onShowFolder}>
              <FolderOpen size={17} /> Show in folder
            </button>
          </div>

          <p className="result-note">
            <ShieldCheck size={15} />
            <span>
              No watermark. The file is saved on this PC in <code>data/media/{project.id}/exports/</code>.
            </span>
          </p>
        </div>
      </div>
    </Modal>
  );
}
