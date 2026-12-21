import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { clamp, formatTime, formatTimePrecise } from '@shared/captions.js';

function round2(v) {
  return Math.round(v * 100) / 100;
}

function tickStep(duration) {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  for (const s of steps) {
    if (duration / s <= 6.5) return s;
  }
  return 3600;
}

const WaveBars = memo(function WaveBars({ bars, fill, className = '' }) {
  return (
    <svg
      className={`tl-wave-svg ${className}`}
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill={fill} rx="1.2" />
      ))}
    </svg>
  );
});

export default function Timeline({
  project,
  clips,
  selectedId,
  time,
  onSelectAt,
  onSeek,
  onPatchClip,
  onCommit,
}) {
  const trackRef = useRef(null);
  const wrapRef = useRef(null);
  const duration = Math.max(0.1, Number(project.source?.duration) || 0.1);
  const selected = clips.find((c) => c.id === selectedId) || null;
  const [drag, setDrag] = useState(null);
  const dragRef = useRef(null);

  const latest = useRef({});
  latest.current = { clips, selectedId, selected, duration, onSelectAt, onSeek, onPatchClip, onCommit };

  const timeFromX = (clientX) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1) * latest.current.duration;
  };

  const pickClipAt = (t) => {
    const { clips: cs, selectedId: sel, selected: selClip } = latest.current;
    if (selClip && t >= selClip.start && t <= selClip.end) return selClip;
    const found = cs.find((c) => t >= c.start && t < c.end);
    if (found) return found;
    // At the very end of the video, pick whichever clip ends there.
    return cs.find((c) => Math.abs(c.end - t) < 0.06 && c.id === sel) || null;
  };

  const beginPlayhead = (clientX) => {
    const t = timeFromX(clientX);
    const owner = pickClipAt(t);
    const clip = owner || latest.current.selected || latest.current.clips[0];
    if (!clip) return;
    dragRef.current = { type: 'playhead', clipId: clip.id };
    setDrag({ type: 'playhead', clipId: clip.id });
    latest.current.onSelectAt(clip.id, t);
  };

  const beginResize = (e, clip, type) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      type,
      clipId: clip.id,
      start: Number(clip.start) || 0,
      end: Number(clip.end) || 0,
    };
    setDrag({ type, clipId: clip.id });
    latest.current.onSelectAt(clip.id, type === 'end' ? Math.max(clip.start, clip.end - 0.05) : clip.start);
  };

  const handleMove = (clientX) => {
    const d = dragRef.current;
    if (!d) return;
    const { duration: dur, clips: cs, onPatchClip: patch, onSeek: seek, onSelectAt: selectAt } = latest.current;
    const t = timeFromX(clientX);

    if (d.type === 'playhead') {
      selectAt(d.clipId, t);
      return;
    }
    const clip = cs.find((c) => c.id === d.clipId);
    if (!clip) return;
    if (d.type === 'start') {
      const maxStart = round2(Math.max(0, d.end - 0.3));
      const nextStart = clamp(round2(t), 0, maxStart);
      if (Math.abs(nextStart - clip.start) > 0.004) {
        patch(clip.id, { start: nextStart });
        seek(nextStart);
      }
    } else if (d.type === 'end') {
      const maxEnd = round2(dur);
      const minEnd = round2(Math.min(maxEnd, d.start + 0.3));
      const nextEnd = clamp(round2(t), minEnd, maxEnd);
      if (Math.abs(nextEnd - clip.end) > 0.004) {
        patch(clip.id, { end: nextEnd });
        seek(Math.max(d.start, nextEnd - 0.05));
      }
    }
  };

  useEffect(() => {
    if (!drag) return undefined;
    const move = (ev) => {
      ev.preventDefault();
      handleMove(ev.clientX);
    };
    const up = () => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (d && (d.type === 'start' || d.type === 'end')) latest.current.onCommit?.();
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.type, drag?.clipId]);

  const bars = useMemo(() => {
    const wave = Array.isArray(project.waveform) && project.waveform.length ? project.waveform : null;
    const n = wave ? wave.length : 96;
    const step = 1000 / n;
    const out = [];
    for (let i = 0; i < n; i++) {
      const v = wave ? clamp(Number(wave[i]) || 0, 0, 1) : 0.06 + 0.04 * Math.abs(Math.sin(i * 0.9));
      const h = Math.max(2.5, v * 92);
      out.push({ x: i * step + step * 0.16, y: 50 - h / 2, w: Math.max(0.8, step * 0.68), h });
    }
    return out;
  }, [project.waveform]);

  const ticks = useMemo(() => {
    const step = tickStep(duration);
    const out = [];
    for (let t = 0; t < duration - step * 0.25; t += step) out.push(t);
    if (!out.length || out[0] !== 0) out.unshift(0);
    if (duration - out[out.length - 1] > step * 0.25) {
      // Drop the previous regular tick when the total-duration label would crowd it.
      if (out.length > 1 && duration - out[out.length - 1] < step * 0.6) out.pop();
      out.push(duration);
    }
    return out;
  }, [duration]);

  const progressPct = clamp((Number(time) || 0) / duration, 0, 1) * 100;
  const playheadPct = progressPct;
  const resizing = drag && (drag.type === 'start' || drag.type === 'end');

  let tip = null;
  if (resizing && selected) {
    const value = drag.type === 'start' ? selected.start : selected.end;
    tip = { pct: clamp(value / duration, 0, 1) * 100, value };
  }

  return (
    <div className={`timeline ${drag ? 'is-dragging' : ''} drag-${drag?.type || 'none'}`} ref={wrapRef}>
      <div className="timeline-head">
        <span className="timeline-title">Timeline</span>
        <span className="timeline-hint">Click to seek · drag the lime handles to trim the selected clip</span>
      </div>

      <div className="tl-ruler" aria-hidden="true">
        {ticks.map((t, i) => (
          <span
            key={`${t}-${i}`}
            className={`tl-tick mono ${i === 0 ? 'is-first' : ''} ${i === ticks.length - 1 ? 'is-last' : ''}`}
            style={{ left: `${clamp(t / duration, 0, 1) * 100}%` }}
          >
            {formatTime(t)}
          </span>
        ))}
      </div>

      <div
        className="tl-track"
        ref={trackRef}
        onPointerDown={(e) => {
          if (e.button !== undefined && e.button !== 0) return;
          e.preventDefault();
          beginPlayhead(e.clientX);
        }}
        role="slider"
        aria-label="Timeline playhead"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(Number(time) || 0)}
        tabIndex={-1}
      >
        <div className="tl-wave">
          <WaveBars bars={bars} fill="rgba(255,255,255,0.2)" />
          <div className="tl-wave-progress" style={{ clipPath: `inset(0 ${100 - progressPct}% 0 0)` }}>
            <WaveBars bars={bars} fill="rgba(214,255,63,0.72)" />
          </div>
        </div>

        <div className="tl-clips-layer">
          {clips.map((clip, i) => {
            const isSel = clip.id === selectedId;
            const left = clamp(clip.start / duration, 0, 1) * 100;
            const width = Math.max(0.5, clamp((clip.end - clip.start) / duration, 0, 1) * 100);
            return (
              <div
                key={clip.id}
                className={`tl-clip ${isSel ? 'is-selected' : ''}`}
                style={{ left: `${left}%`, width: `${width}%` }}
              >
                <span className="tl-clip-label">
                  <b className="mono">{String(i + 1).padStart(2, '0')}</b>
                  <span>{clip.title || 'Clip'}</span>
                </span>
              </div>
            );
          })}
        </div>

        {selected ? (
          <>
            <button
              type="button"
              className={`tl-handle tl-handle-start ${drag?.type === 'start' ? 'is-active' : ''}`}
              style={{ left: `${clamp(selected.start / duration, 0, 1) * 100}%` }}
              onPointerDown={(e) => beginResize(e, selected, 'start')}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Trim clip start (${formatTimePrecise(selected.start)})`}
              title="Drag to trim the start"
            >
              <GripVertical size={12} />
            </button>
            <button
              type="button"
              className={`tl-handle tl-handle-end ${drag?.type === 'end' ? 'is-active' : ''}`}
              style={{ left: `${clamp(selected.end / duration, 0, 1) * 100}%` }}
              onPointerDown={(e) => beginResize(e, selected, 'end')}
              onClick={(e) => e.stopPropagation()}
              aria-label={`Trim clip end (${formatTimePrecise(selected.end)})`}
              title="Drag to trim the end"
            >
              <GripVertical size={12} />
            </button>
          </>
        ) : null}

        <div className="tl-playhead" style={{ left: `${playheadPct}%` }} aria-hidden="true">
          <span className="tl-playhead-knob" />
          <span className="tl-playhead-line" />
        </div>

        {tip ? (
          <div className="tl-tip mono" style={{ left: `${tip.pct}%` }}>
            {formatTimePrecise(tip.value)}
          </div>
        ) : null}
      </div>
    </div>
  );
}
