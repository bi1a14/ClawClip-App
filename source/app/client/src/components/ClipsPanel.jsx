import React, { useMemo } from 'react';
import {
  AlertCircle,
  Captions,
  Check,
  FileText,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { formatTime, formatTimePrecise } from '@shared/captions.js';
import { mediaUrl } from '../api.js';
import { Spinner } from './ui.jsx';
import { languageLabel, clipDuration } from '../lib/ui.js';

function buildSegments(transcript) {
  if (!transcript) return [];
  if (Array.isArray(transcript.segments) && transcript.segments.length) return transcript.segments;
  const words = Array.isArray(transcript.words) ? transcript.words : [];
  if (!words.length) return [];
  const out = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({
      start: cur[0].start,
      end: cur[cur.length - 1].end,
      text: cur.map((w) => w.word).join(' '),
    });
    cur = [];
  };
  for (const w of words) {
    cur.push(w);
    if (cur.length >= 14 || /[.!?]$/.test(String(w.word || ''))) flush();
  }
  flush();
  return out;
}

function ExportBadge({ clip }) {
  const e = clip.export || {};
  if (e.status === 'queued' || e.status === 'rendering') {
    return (
      <span className="cc-badge busy">
        <Spinner size={11} /> {e.status === 'queued' ? 'Queued' : `${Math.round((e.progress || 0) * 100)}%`}
      </span>
    );
  }
  if (e.status === 'error') {
    return (
      <span className="cc-badge err">
        <AlertCircle size={12} /> Export failed
      </span>
    );
  }
  if (e.status === 'done' && e.stale) {
    return (
      <span className="cc-badge warn">
        <RefreshCw size={11} /> Edited
      </span>
    );
  }
  if (e.status === 'done') {
    return (
      <span className="cc-badge ok">
        <Check size={12} /> Exported
      </span>
    );
  }
  return <span className="cc-badge muted">Not exported</span>;
}

function ClipCard({ clip, index, selected, onSelect, onDelete }) {
  const dur = clipDuration(clip);
  const onKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(clip.id);
    }
  };
  return (
    <div
      className={`clip-card ${selected ? 'is-selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={() => onSelect(clip.id)}
      onKeyDown={onKeyDown}
      title={clip.rationale || clip.title}
    >
      <div className="cc-thumb">
        {clip.thumbUrl}
        <span className="cc-thumb-grad" />
        <span className="cc-index mono">{String(index + 1).padStart(2, '0')}</span>
        <span className="cc-duration mono">{formatTime(dur)}</span>
        {selected ? (
          <span className="cc-selected-mark" aria-hidden="true">
            <Play size={11} fill="currentColor" strokeWidth={0} />
          </span>
        ) : null}
      </div>

      <div className="cc-body">
        <div className="cc-title-row">
          <h4 title={clip.title}>{clip.title || 'Untitled clip'}</h4>
          <button
            type="button"
            className="icon-btn cc-delete"
            aria-label={`Delete clip ${clip.title || index + 1}`}
            title="Delete clip"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(clip);
            }}
          >
            <Trash2 size={15} />
          </button>
        </div>
        <div className="cc-range mono">
          {formatTimePrecise(clip.start)} <span>→</span> {formatTimePrecise(clip.end)}
        </div>
        <div className="cc-foot">
          <ExportBadge clip={clip} />
          {clip.score != null ? (
            <span className="cc-score" title={(clip.tags || []).join(' · ') || 'Clip score'}>
              <Star size={11} /> {clip.score}
            </span>
          ) : clip.source === 'manual' ? (
            <span className="cc-score manual">Manual cut</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function ClipsPanel({
  project,
  clips,
  selectedId,
  selectedClip,
  time,
  tab,
  onTabChange,
  onSelectClip,
  onDeleteClip,
  onTranscriptJump,
  onClipFromSegment,
}) {
  const thumb = project.thumbUrl || (project.thumb ? `${mediaUrl(project.id, project.thumb)}?v=${project.thumbVer || '1'}` : null);
  const segments = useMemo(() => buildSegments(project.transcript), [project.transcript]);
  const wordsCount = project.transcript?.words?.length || project.transcript?.wordCount || 0;
  const language = project.transcript?.language || project.language;

  const segmentState = (seg) => {
    const inSelected = selectedClip && seg.start < selectedClip.end && seg.end > selectedClip.start;
    const inAnyClip = clips.some((c) => seg.start < c.end && seg.end > c.start);
    const active = time >= seg.start - 0.15 && time <= seg.end + 0.25;
    return { inSelected: Boolean(inSelected), inAnyClip, active };
  };

  return (
    <aside className="clips-panel">
      <div className="panel-tabs" role="tablist" aria-label="Project panel">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'clips'}
          className={`panel-tab ${tab === 'clips' ? 'is-active' : ''}`}
          onClick={() => onTabChange('clips')}
        >
          <Sparkles size={15} /> Clips <em>{clips.length}</em>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'transcript'}
          className={`panel-tab ${tab === 'transcript' ? 'is-active' : ''}`}
          onClick={() => onTabChange('transcript')}
        >
          <FileText size={15} /> Transcript <em>{wordsCount ? wordsCount : ''}</em>
        </button>
      </div>

      {tab === 'clips' ? (
        <div className="clips-scroll">
          {clips.length === 0 ? (
            <div className="panel-empty">
              <Captions size={22} />
              <strong>No clips yet</strong>
              <span>Use “Add clip” or re-run clip finding to create your first short.</span>
            </div>
          ) : (
            <>
              <div className="clips-list">
                {clips.map((clip, i) => (
                  <ClipCard
                    key={clip.id}
                    clip={{ ...clip, thumbUrl: thumb ? <img src={thumb} alt="" draggable="false" loading="lazy" /> : null }}
                    index={i}
                    selected={clip.id === selectedId}
                    onSelect={onSelectClip}
                    onDelete={onDeleteClip}
                  />
                ))}
              </div>
              <div className="clips-foot-note">
                <Sparkles size={13} />
                <span>Clips are picked for strong hooks, useful content and clean endings. Trim freely on the timeline.</span>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="transcript-panel">
          <div className="transcript-meta">
            <span className="tm-chip">
              <Captions size={13} /> {language ? languageLabel(language) : 'No speech'}
            </span>
            {wordsCount ? <span>{wordsCount} words</span> : null}
            {project.transcript?.device ? (
              <span className="tm-device">{project.transcript.device === 'cuda' ? 'CUDA' : 'CPU'}</span>
            ) : null}
          </div>

          {segments.length === 0 ? (
            <div className="panel-empty">
              <FileText size={22} />
              <strong>No transcript for this video</strong>
              <span>
                {project.source?.hasAudio
                  ? 'No speech was detected in the audio. You can still trim clips by hand on the timeline.'
                  : 'This video has no audio track, so there is nothing to transcribe. Trim clips by hand on the timeline.'}
              </span>
            </div>
          ) : (
            <>
              <div className="transcript-list">
                {segments.map((seg, i) => {
                  const st = segmentState(seg);
                  return (
                    <div
                      key={`${i}-${seg.start}`}
                      className={`seg ${st.inSelected ? 'in-clip' : ''} ${!st.inAnyClip ? 'outside' : ''} ${st.active ? 'is-active' : ''}`}
                    >
                      <button
                        type="button"
                        className="seg-time mono"
                        onClick={() => onTranscriptJump(seg)}
                        title="Jump to this moment"
                      >
                        {formatTimePrecise(seg.start)}
                      </button>
                      <button type="button" className="seg-text" onClick={() => onTranscriptJump(seg)}>
                        {seg.text}
                      </button>
                      <button
                        type="button"
                        className="seg-add"
                        onClick={() => onClipFromSegment(seg)}
                        title="Make a new clip starting at this line"
                        aria-label="Make a new clip from this line"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="clips-foot-note">
                <Sparkles size={13} />
                <span>Click a line to jump to it in your clips. Use + to start a brand-new clip at that line.</span>
              </div>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
