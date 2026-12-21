import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clapperboard,
  Download,
  Image as ImageIcon,
  Info,
  Minus,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  ASPECTS,
  CAPTION_PRESETS,
  CAPTION_PRESET_LIST,
  LAYOUTS,
  ACCENT_SWATCHES,
  EFFECTS,
  EFFECT_LIST,
  TEXT_POSITION_LIST,
  TEXT_STYLE_LIST,
  WATERMARK_POSITION_LIST,
  WATERMARK_DEFAULT,
  BROLL_POSITION_LIST,
  clamp,
  hexToRgba,
} from '@shared/captions.js';
import api, { mediaUrl } from '../api.js';
import { Spinner, Toggle } from './ui.jsx';
import {
  downloadName,
  defaultLayoutFor,
  exportedUrl,
  formatBytes,
  isExporting,
} from '../lib/ui.js';

/* ------------------------------- drafts -------------------------------- */

function normalizeText(v) {
  return String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function DraftInput({ value, onCommit, className = '', ...rest }) {
  const [draft, setDraft] = useState(value ?? '');
  const focusedRef = useRef(false);
  const latestRef = useRef(value ?? '');
  latestRef.current = value ?? '';

  useEffect(() => {
    if (!focusedRef.current) setDraft(value ?? '');
  }, [value]);

  return (
    <input
      {...rest}
      className={`input ${className}`}
      value={draft}
      onFocus={(e) => {
        focusedRef.current = true;
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        onCommit(v);
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        const n = normalizeText(draft);
        if (n !== draft) setDraft(n);
        onCommit(n);
        rest.onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          focusedRef.current = false;
          setDraft(latestRef.current);
          onCommit(latestRef.current);
          e.currentTarget.blur();
        }
        rest.onKeyDown?.(e);
      }}
    />
  );
}

function DraftTextarea({ value, onCommit, className = '', ...rest }) {
  const [draft, setDraft] = useState(value ?? '');
  const focusedRef = useRef(false);
  const latestRef = useRef(value ?? '');
  latestRef.current = value ?? '';

  useEffect(() => {
    if (!focusedRef.current) setDraft(value ?? '');
  }, [value]);

  return (
    <textarea
      {...rest}
      className={`input textarea ${className}`}
      value={draft}
      onFocus={(e) => {
        focusedRef.current = true;
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        onCommit(v.replace(/\n/g, ' '));
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        const n = normalizeText(draft);
        if (n !== draft) setDraft(n);
        onCommit(n);
        rest.onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          focusedRef.current = false;
          setDraft(latestRef.current);
          onCommit(latestRef.current);
          e.currentTarget.blur();
        }
        rest.onKeyDown?.(e);
      }}
    />
  );
}

function newLocalId() {
  return Math.random().toString(36).slice(2, 8).padEnd(6, '0');
}

/* ------------------------------ small parts ----------------------------- */

function LayoutGlyph({ id }) {
  const accent = 'var(--accent)';
  if (id === 'fill') {
    return (
      <svg viewBox="0 0 44 30" className="layout-glyph" aria-hidden="true">
        <rect x="2" y="2" width="40" height="26" rx="5" fill={accent} />
        <path d="M10 9V6.5M10 9h2.5M34 21v2.5M34 21h-2.5" stroke="#0b0d04" strokeWidth="2" strokeLinecap="round" />
        <circle cx="22" cy="15" r="5" fill="rgba(11,13,4,.82)" />
        <path d="M20.3 12.6l4.2 2.4-4.2 2.4z" fill={accent} />
      </svg>
    );
  }
  if (id === 'blur') {
    return (
      <svg viewBox="0 0 44 30" className="layout-glyph" aria-hidden="true">
        <defs>
          <linearGradient id="lg-blur" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="rgba(214,255,63,.34)" />
            <stop offset="0.55" stopColor="rgba(255,92,168,.26)" />
            <stop offset="1" stopColor="rgba(69,230,223,.26)" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="40" height="26" rx="5" fill="#1b1e28" />
        <rect x="2" y="2" width="40" height="26" rx="5" fill="url(#lg-blur)" />
        <rect x="11" y="8" width="22" height="14" rx="3" fill="rgba(8,9,12,.78)" stroke={accent} strokeWidth="1.6" />
        <path d="M22 12l3 3-3 3-3-3z" fill={accent} opacity=".9" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 44 30" className="layout-glyph" aria-hidden="true">
      <rect x="2" y="2" width="40" height="26" rx="5" fill="#0c0d11" stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />
      <rect x="12.5" y="6.5" width="19" height="17" rx="2.5" fill="rgba(214,255,63,.16)" stroke={accent} strokeWidth="1.6" />
      <path d="M22 11.5l3.4 3.5-3.4 3.5-3.4-3.5z" fill={accent} opacity=".9" />
    </svg>
  );
}

function AspectGlyph({ id }) {
  const dims = id === '9:16' ? [9, 16] : id === '1:1' ? [12, 12] : [16, 9];
  const [w, h] = dims;
  const scale = 22 / Math.max(w, h);
  const rw = Math.round(w * scale);
  const rh = Math.round(h * scale);
  return (
    <span className="aspect-glyph" aria-hidden="true">
      <span style={{ width: rw, height: rh }} />
    </span>
  );
}

function RangeRow({ label, value, min, max, step, onChange, display, disabled, ends }) {
  const pct = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <div className={`range-row ${disabled ? 'is-disabled' : ''}`}>
      <div className="range-head">
        <span>{label}</span>
        <span className="mono range-val">{display}</span>
      </div>
      <input
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ '--fill': `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
      {ends ? (
        <div className="range-ends">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      ) : null}
    </div>
  );
}

function PresetSwatch({ preset, accent }) {
  const base = {
    fontFamily: preset.fontFamily,
    fontWeight: preset.assBold ? 900 : 500,
    textTransform: preset.upper ? 'uppercase' : 'none',
    letterSpacing: '-0.01em',
  };
  const word = preset.upper ? 'CAPTION' : 'Caption';
  const splitAt = preset.upper ? 3 : 3;
  const a = word.slice(0, splitAt);
  const b = word.slice(splitAt);
  const activeStyle = { color: accent };
  if (preset.id === 'bold-pop') {
    return (
      <span className="ps-text" style={{ ...base, color: '#fff', textShadow: '0 1px 0 #000, 1px 0 0 #000, -1px 0 0 #000, 0 -1px 0 #000' }}>
        {a}
        <span style={{ ...activeStyle, display: 'inline-block', transform: 'scale(1.08)' }}>{b}</span>
      </span>
    );
  }
  if (preset.id === 'clean') {
    return (
      <span className="ps-text" style={{ ...base, color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,.8)' }}>
        {a}
        <span style={activeStyle}>{b}</span>
      </span>
    );
  }
  if (preset.id === 'boxed') {
    return (
      <span
        className="ps-text"
        style={{
          ...base,
          color: '#F7F5EF',
          background: '#0B0B10',
          padding: '2px 6px',
          borderRadius: 3,
          boxShadow: '0 2px 6px rgba(0,0,0,.45)',
        }}
      >
        {a}
        <span style={activeStyle}>{b}</span>
      </span>
    );
  }
  if (preset.id === 'neon') {
    return (
      <span
        className="ps-text"
        style={{
          ...base,
          color: '#fff',
          textShadow: `0 0 6px ${hexToRgba(accent, 0.95)}, 0 0 1px ${hexToRgba(accent, 0.95)}`,
        }}
      >
        {a}
        <span style={{ color: accent, textShadow: `0 0 7px ${hexToRgba(accent, 0.95)}` }}>{b}</span>
      </span>
    );
  }
  return (
    <span className="ps-text" style={{ ...base, color: '#F4F1EA', textShadow: '0 1px 2px rgba(0,0,0,.65)' }}>
      {a}
      <span style={activeStyle}>{b}</span>
    </span>
  );
}

/* -------------------------------- main ---------------------------------- */

export default function Inspector({
  project,
  clip,
  index,
  total,
  onPatch,
  onRender,
  onViewExport,
  onPatchWatermark,
  toast,
}) {
  const exp = clip.export || { status: 'idle', progress: 0, stale: false };
  const exporting = isExporting(clip);
  const done = exp.status === 'done';
  const stale = done && Boolean(exp.stale);
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(clip.accent || '')) ? clip.accent.toUpperCase() : '#D6FF3F';
  const preset = CAPTION_PRESETS[clip.captionPreset] || CAPTION_PRESETS['bold-pop'];
  const layout = LAYOUTS[clip.layout] || LAYOUTS.fill;
  const fillMode = clip.layout === 'fill';
  const captionsOn = clip.captionsOn !== false;
  const hookOn = clip.hookOn !== false;
  const wpc = clamp(Math.round(Number(clip.wordsPerCaption) || preset.defaultWords), 2, 7);
  const isCustomAccent = !ACCENT_SWATCHES.some((s) => s.value.toUpperCase() === accent);
  const doneUrl = done ? exportedUrl(project.id, clip) : null;
  const pct = Math.round(clamp(Number(exp.progress) || 0, 0, 1) * 100);
  const errText = exp.error ? String(exp.error) : 'Export failed. Check the engine and try again.';
  const hookLen = String(clip.hook || '').length;

  /* ---------------------- optional layers + effects ---------------------- */
  const duration = Math.max(0.1, (Number(clip.end) || 0) - (Number(clip.start) || 0));
  const effectId = EFFECTS[clip.effect] ? clip.effect : 'none';
  const texts = Array.isArray(clip.texts) ? clip.texts : [];
  const broll = Array.isArray(clip.broll) ? clip.broll : [];
  const wm = { ...WATERMARK_DEFAULT, ...(project.watermark || {}) };
  const [logoBusy, setLogoBusy] = useState(false);
  const [brollBusy, setBrollBusy] = useState(false);
  const logoInputRef = useRef(null);
  const brollInputRef = useRef(null);

  const addText = () => {
    if (texts.length >= 10) return;
    onPatch({
      texts: [
        ...texts,
        {
          id: newLocalId(),
          text: 'Your title',
          start: 0,
          end: Math.min(duration, 2.5),
          position: 'top-left',
          style: 'title',
          size: 0.06,
          color: '#FFFFFF',
          bg: '#0B0B10',
          bgOpacity: 0,
        },
      ],
    });
  };

  const updateText = (id, patch) => {
    onPatch({ texts: texts.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  };

  const removeText = (id) => {
    onPatch({ texts: texts.filter((t) => t.id !== id) });
  };

  const addBroll = (asset) => {
    if (broll.length >= 8) return;
    onPatch({
      broll: [
        ...broll,
        {
          id: newLocalId(),
          file: asset.file,
          kind: asset.kind,
          start: 0,
          end: Math.min(duration, 3),
          position: 'full',
          fit: 'cover',
        },
      ],
    });
  };

  const updateBroll = (id, patch) => {
    onPatch({ broll: broll.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  };

  const removeBroll = (id) => {
    onPatch({ broll: broll.filter((b) => b.id !== id) });
  };

  const onLogoFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || logoBusy) return;
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) {
      toast?.('Use a PNG, JPG or WebP image for the watermark.', 'error');
      return;
    }
    setLogoBusy(true);
    try {
      const asset = await api.uploadAsset(project.id, file);
      const ok = await onPatchWatermark?.({ file: asset.file, enabled: true });
      if (ok !== false) toast?.('Watermark added — re-export clips to apply it.', 'success');
    } catch (err) {
      toast?.(err.message || 'Could not upload the watermark.', 'error');
    } finally {
      setLogoBusy(false);
    }
  };

  const onBrollFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || brollBusy) return;
    if (!/\.(png|jpe?g|webp|mp4|mov|webm|mkv|m4v)$/i.test(file.name)) {
      toast?.('Use an image (PNG, JPG, WebP) or video (MP4, MOV, WebM, MKV).', 'error');
      return;
    }
    setBrollBusy(true);
    try {
      const asset = await api.uploadAsset(project.id, file);
      addBroll(asset);
      toast?.(`${asset.kind === 'image' ? 'Image' : 'Video'} B-roll added.`, 'success');
    } catch (err) {
      toast?.(err.message || 'Could not upload that B-roll file.', 'error');
    } finally {
      setBrollBusy(false);
    }
  };

  const applyAspect = (id) => {
    if (id === clip.aspect) return;
    onPatch({ aspect: id, layout: defaultLayoutFor(id, project.source) });
  };

  const choosePreset = (id) => {
    if (id === clip.captionPreset) return;
    const p = CAPTION_PRESETS[id];
    onPatch({ captionPreset: id, wordsPerCaption: p.defaultWords });
  };

  return (
    <aside className="inspector">
      <div className="insp-head">
        <div>
          <h2>Clip settings</h2>
          <span className="insp-sub">Changes preview live · autosaved</span>
        </div>
        <span className="insp-count mono">
          Clip {index + 1}/{total}
        </span>
      </div>

      <div className="insp-scroll">
        {/* Title & hook */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Title & hook</span>
          </div>

          <label className="field">
            <span className="field-label-row">
              <span className="field-label">Clip title</span>
              <span className="field-hint">{String(clip.title || '').length}/100</span>
            </span>
            <DraftInput
              value={clip.title || ''}
              onCommit={(v) => onPatch({ title: v.replace(/\n/g, ' ').slice(0, 100) })}
              placeholder="Name this clip"
              maxLength={100}
              spellCheck="false"
              autoComplete="off"
            />
          </label>

          <label className="field">
            <span className="field-label-row">
              <span className="field-label">Hook banner</span>
              <span className="field-hint">{hookLen}/100</span>
            </span>
            <DraftTextarea
              value={clip.hook || ''}
              onCommit={(v) => onPatch({ hook: v.slice(0, 100) })}
              placeholder="e.g. The one mistake everyone makes…"
              rows={2}
              maxLength={100}
              spellCheck="false"
            />
            <span className="field-help">A bold banner pinned to the top of the clip. Keep it punchy.</span>
          </label>

          <div className="switch-row">
            <div className="switch-copy">
              <span className="switch-title">Show hook banner</span>
              <span className="switch-sub">Display the hook for the whole clip.</span>
            </div>
            <Toggle
              checked={hookOn}
              onChange={(v) => onPatch({ hookOn: v })}
              label="Show hook banner"
            />
          </div>
        </section>

        {/* Format */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Format</span>
          </div>

          <div className="aspect-grid" role="group" aria-label="Aspect ratio">
            {Object.values(ASPECTS).map((a) => (
              <button
                key={a.id}
                type="button"
                className={`aspect-btn ${clip.aspect === a.id ? 'is-active' : ''}`}
                onClick={() => applyAspect(a.id)}
                aria-pressed={clip.aspect === a.id}
                title={a.use}
              >
                <AspectGlyph id={a.id} />
                <span className="aspect-label mono">{a.label}</span>
                <span className="aspect-name">{a.name}</span>
              </button>
            ))}
          </div>

          <div className="insp-subhead">
            <span>Layout</span>
            <span className="insp-subhead-note">{layout.blurb}</span>
          </div>
          <div className="layout-grid" role="group" aria-label="Video layout">
            {Object.values(LAYOUTS).map((l) => (
              <button
                key={l.id}
                type="button"
                className={`layout-btn ${clip.layout === l.id ? 'is-active' : ''}`}
                onClick={() => onPatch({ layout: l.id })}
                aria-pressed={clip.layout === l.id}
                title={l.blurb}
              >
                <LayoutGlyph id={l.id} />
                <span>{l.name}</span>
              </button>
            ))}
          </div>

          <div className={`framing-box ${!fillMode ? 'is-disabled' : ''}`}>
            <div className="framing-head">
              <span className="framing-title">Framing</span>
              <button
                type="button"
                className="link-btn"
                disabled={!fillMode}
                onClick={() => onPatch({ zoom: 1, focusX: 0.5, focusY: 0.45 })}
              >
                Reset
              </button>
            </div>
            {!fillMode ? (
              <p className="framing-note">
                <Info size={13} /> Zoom and focus apply to the Fill layout. {clip.layout === 'blur' ? 'Blur' : 'Fit'}{' '}
                always shows the whole frame.
              </p>
            ) : null}
            <RangeRow
              label="Zoom"
              value={clamp(Number(clip.zoom) || 1, 1, 3)}
              min={1}
              max={3}
              step={0.01}
              display={`${(Number(clip.zoom) || 1).toFixed(2)}×`}
              onChange={(v) => onPatch({ zoom: v })}
              disabled={!fillMode}
              ends={['1.0×', '3.0×']}
            />
            <RangeRow
              label="Focus — horizontal"
              value={clamp(Number(clip.focusX ?? 0.5), 0, 1)}
              min={0}
              max={1}
              step={0.01}
              display={`${Math.round(clamp(Number(clip.focusX ?? 0.5), 0, 1) * 100)}%`}
              onChange={(v) => onPatch({ focusX: v })}
              disabled={!fillMode}
              ends={['Left', 'Right']}
            />
            <RangeRow
              label="Focus — vertical"
              value={clamp(Number(clip.focusY ?? 0.45), 0, 1)}
              min={0}
              max={1}
              step={0.01}
              display={`${Math.round(clamp(Number(clip.focusY ?? 0.45), 0, 1) * 100)}%`}
              onChange={(v) => onPatch({ focusY: v })}
              disabled={!fillMode}
              ends={['Top', 'Bottom']}
            />
          </div>
        </section>

        {/* Captions */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Captions</span>
          </div>

          <div className="switch-row">
            <div className="switch-copy">
              <span className="switch-title">Show captions</span>
              <span className="switch-sub">Burned-in, word-by-word highlights.</span>
            </div>
            <Toggle
              checked={captionsOn}
              onChange={(v) => onPatch({ captionsOn: v })}
              label="Show captions"
            />
          </div>

          <div className={`preset-grid ${!captionsOn ? 'is-disabled' : ''}`}>
            {CAPTION_PRESET_LIST.map((p) => {
              const active = p.id === clip.captionPreset;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`preset-card ${active ? 'is-active' : ''}`}
                  onClick={() => choosePreset(p.id)}
                  aria-pressed={active}
                  disabled={!captionsOn}
                  title={p.blurb}
                >
                  <span className="preset-canvas">
                    <PresetSwatch preset={p} accent={accent} />
                  </span>
                  <span className="preset-meta">
                    <span className="preset-name">{p.name}</span>
                    {active ? <Check size={13} /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className={`words-row ${!captionsOn ? 'is-disabled' : ''}`}>
            <div>
              <span className="switch-title">Words per caption</span>
              <span className="switch-sub">2–5 words read best on vertical video.</span>
            </div>
            <div className="stepper" role="group" aria-label="Words per caption">
              <button
                type="button"
                className="stepper-btn"
                onClick={() => onPatch({ wordsPerCaption: clamp(wpc - 1, 2, 7) })}
                disabled={!captionsOn || wpc <= 2}
                aria-label="Fewer words per caption"
              >
                <Minus size={14} />
              </button>
              <span className="stepper-val mono">{wpc}</span>
              <button
                type="button"
                className="stepper-btn"
                onClick={() => onPatch({ wordsPerCaption: clamp(wpc + 1, 2, 7) })}
                disabled={!captionsOn || wpc >= 7}
                aria-label="More words per caption"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        </section>

        {/* Accent */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Accent colour</span>
            <span className="insp-section-meta mono">{accent}</span>
          </div>
          <div className="accent-row" role="group" aria-label="Accent colour">
            {ACCENT_SWATCHES.map((s) => {
              const selected = !isCustomAccent && s.value.toUpperCase() === accent;
              return (
                <button
                  key={s.value}
                  type="button"
                  className={`swatch ${selected ? 'is-active' : ''}`}
                  style={{ background: s.value }}
                  onClick={() => onPatch({ accent: s.value })}
                  aria-label={`${s.name} accent`}
                  aria-pressed={selected}
                  title={`${s.name} ${s.value}`}
                >
                  {selected ? <Check size={15} strokeWidth={3} /> : null}
                </button>
              );
            })}
            <label
              className={`swatch swatch-custom ${isCustomAccent ? 'is-active' : ''}`}
              title="Pick a custom colour"
              style={isCustomAccent ? { background: accent } : undefined}
            >
              <input
                type="color"
                value={accent}
                onChange={(e) => onPatch({ accent: e.target.value.toUpperCase() })}
                aria-label="Custom accent colour"
              />
              {isCustomAccent ? <Check size={15} strokeWidth={3} /> : <Palette size={15} />}
            </label>
          </div>
          <p className="field-help accent-help">
            Used for the active caption word, the hook banner and highlight pops.
          </p>
        </section>

        {/* Effects */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Effects</span>
            <span className="insp-section-meta mono">{EFFECTS[effectId]?.name || 'None'}</span>
          </div>
          <div className="effect-grid" role="group" aria-label="Video effect">
            {EFFECT_LIST.map((e) => (
              <button
                key={e.id}
                type="button"
                className={`effect-btn ${effectId === e.id ? 'is-active' : ''}`}
                onClick={() => onPatch({ effect: e.id })}
                aria-pressed={effectId === e.id}
                title={e.blurb}
              >
                {effectId === e.id ? <Check size={13} /> : <Wand2 size={13} />}
                {e.name}
              </button>
            ))}
          </div>
          <p className="field-help">Optional look baked into the export before captions and overlays.</p>
        </section>

        {/* Text overlays */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Text overlays</span>
            <button
              type="button"
              className="mini-add"
              onClick={addText}
              disabled={texts.length >= 10}
              title="Add a title, label or caption overlay"
            >
              <Plus size={13} /> Add text
            </button>
          </div>
          {texts.length === 0 ? (
            <p className="field-help layer-empty">
              <Type size={13} /> Add a headline or label on top of the clip — great for title cards like a small kicker
              plus a big title.
            </p>
          ) : (
            <div className="layer-list">
              {texts.map((t, i) => {
                const tStart = Number(t.start) || 0;
                const tEnd = Number(t.end) || Math.min(duration, tStart + 2.5);
                return (
                  <div className="layer-card" key={t.id}>
                    <div className="layer-card-head">
                      <span className="layer-tag mono">{i + 1}</span>
                      <span className="layer-title">{TEXT_STYLE_LIST.find((s) => s.id === t.style)?.name || 'Text'}</span>
                      <button
                        type="button"
                        className="icon-btn layer-del"
                        onClick={() => removeText(t.id)}
                        title="Remove text overlay"
                        aria-label="Remove text overlay"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <textarea
                      className="input textarea layer-text"
                      rows={2}
                      value={t.text || ''}
                      maxLength={180}
                      spellCheck="false"
                      placeholder="Type your text… (Enter for a new line)"
                      onChange={(e) => updateText(t.id, { text: e.target.value })}
                      aria-label="Overlay text"
                    />
                    <div className="layer-grid">
                      <label className="mini-field">
                        <span>Style</span>
                        <select
                          className="input select"
                          value={t.style || 'plain'}
                          onChange={(e) => updateText(t.id, { style: e.target.value })}
                        >
                          {TEXT_STYLE_LIST.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="mini-field">
                        <span>Position</span>
                        <select
                          className="input select"
                          value={t.position || 'bottom-center'}
                          onChange={(e) => updateText(t.id, { position: e.target.value })}
                        >
                          {TEXT_POSITION_LIST.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <RangeRow
                      label="Appears"
                      value={clamp(tStart, 0, duration)}
                      min={0}
                      max={duration}
                      step={0.1}
                      display={`${tStart.toFixed(1)}s`}
                      onChange={(v) => updateText(t.id, { start: Math.min(v, tEnd - 0.2) })}
                    />
                    <RangeRow
                      label="Disappears"
                      value={clamp(tEnd, 0, duration)}
                      min={0}
                      max={duration}
                      step={0.1}
                      display={`${tEnd.toFixed(1)}s`}
                      onChange={(v) => updateText(t.id, { end: Math.max(v, tStart + 0.2) })}
                    />
                    <RangeRow
                      label="Size"
                      value={clamp(Number(t.size) || 0.055, 0.025, 0.2)}
                      min={0.025}
                      max={0.2}
                      step={0.005}
                      display={`${Math.round((Number(t.size) || 0.055) * 100)}%`}
                      onChange={(v) => updateText(t.id, { size: v })}
                    />
                    <div className="layer-swatches">
                      <label className="color-chip" title="Text colour">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(t.color || '') ? t.color : '#FFFFFF'}
                          onChange={(e) => updateText(t.id, { color: e.target.value.toUpperCase() })}
                        />
                        <span>Text</span>
                      </label>
                      <label className="color-chip" title="Box / outline colour">
                        <input
                          type="color"
                          value={/^#[0-9a-fA-F]{6}$/.test(t.bg || '') ? t.bg : '#0B0B10'}
                          onChange={(e) => updateText(t.id, { bg: e.target.value.toUpperCase() })}
                        />
                        <span>Box</span>
                      </label>
                      <label className="box-opacity">
                        <span>Box opacity</span>
                        <input
                          type="range"
                          className="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={clamp(Number(t.bgOpacity) || 0, 0, 1)}
                          style={{ '--fill': `${clamp(Number(t.bgOpacity) || 0, 0, 1) * 100}%` }}
                          onChange={(e) => updateText(t.id, { bgOpacity: Number(e.target.value) })}
                          aria-label="Text box opacity"
                        />
                        <em className="mono">{Math.round(clamp(Number(t.bgOpacity) || 0, 0, 1) * 100)}%</em>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* B-roll */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>B-roll</span>
            <button
              type="button"
              className="mini-add"
              onClick={() => brollInputRef.current?.click()}
              disabled={brollBusy || broll.length >= 8}
              title="Upload an image or video to cut to"
            >
              {brollBusy ? <Spinner size={13} /> : <Upload size={13} />} {brollBusy ? 'Uploading…' : 'Add B-roll'}
            </button>
          </div>
          <input
            ref={brollInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm,video/x-matroska"
            hidden
            onChange={onBrollFile}
          />
          {broll.length === 0 ? (
            <p className="field-help layer-empty">
              <ImageIcon size={13} /> Cut to a related image or video while the narration continues — full frame, a
              half-screen band or a corner card. Great for explaining something.
            </p>
          ) : (
            <div className="layer-list">
              {broll.map((b, i) => {
                const bStart = Number(b.start) || 0;
                const bEnd = Number(b.end) || Math.min(duration, bStart + 3);
                return (
                  <div className="layer-card" key={b.id}>
                    <div className="layer-card-head">
                      <span className="broll-thumb">
                        {b.kind === 'image' ? (
                          <img src={mediaUrl(project.id, `assets/${b.file}`)} alt="" />
                        ) : (
                          <video src={mediaUrl(project.id, `assets/${b.file}`)} muted playsInline preload="metadata" />
                        )}
                      </span>
                      <span className="layer-title">
                        {b.kind === 'image' ? 'Image' : 'Video'} B-roll {i + 1}
                      </span>
                      <button
                        type="button"
                        className="icon-btn layer-del"
                        onClick={() => removeBroll(b.id)}
                        title="Remove B-roll layer"
                        aria-label="Remove B-roll layer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="layer-grid">
                      <label className="mini-field">
                        <span>Placement</span>
                        <select
                          className="input select"
                          value={b.position || 'full'}
                          onChange={(e) => updateBroll(b.id, { position: e.target.value })}
                        >
                          {BROLL_POSITION_LIST.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="mini-field">
                        <span>Fit</span>
                        <select
                          className="input select"
                          value={b.fit === 'contain' ? 'contain' : 'cover'}
                          onChange={(e) => updateBroll(b.id, { fit: e.target.value })}
                        >
                          <option value="cover">Fill frame</option>
                          <option value="contain">Show whole image</option>
                        </select>
                      </label>
                    </div>
                    <RangeRow
                      label="Cut in"
                      value={clamp(bStart, 0, duration)}
                      min={0}
                      max={duration}
                      step={0.1}
                      display={`${bStart.toFixed(1)}s`}
                      onChange={(v) => updateBroll(b.id, { start: Math.min(v, bEnd - 0.2) })}
                    />
                    <RangeRow
                      label="Cut out"
                      value={clamp(bEnd, 0, duration)}
                      min={0}
                      max={duration}
                      step={0.1}
                      display={`${bEnd.toFixed(1)}s`}
                      onChange={(v) => updateBroll(b.id, { end: Math.max(v, bStart + 0.2) })}
                    />
                  </div>
                );
              })}
            </div>
          )}
          <p className="field-help">Timings are relative to this clip and repeat the source audio underneath the cutaway.</p>
        </section>

        {/* Watermark */}
        <section className="insp-section">
          <div className="insp-section-title">
            <span>Logo watermark</span>
            <span className="insp-section-meta">Project-wide</span>
          </div>
          <input
            ref={logoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={onLogoFile}
          />
          <div className="wm-row">
            {wm.file ? (
              <span className="wm-preview">
                <img src={mediaUrl(project.id, `assets/${wm.file}`)} alt="" />
              </span>
            ) : (
              <span className="wm-preview is-empty">
                <ImageIcon size={18} />
              </span>
            )}
            <div className="wm-copy">
              <strong>{wm.file ? 'Your logo is uploaded' : 'No logo uploaded yet'}</strong>
              <span>PNG with transparency works best. Appears on every clip when enabled.</span>
            </div>
          </div>
          <div className="wm-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => logoInputRef.current?.click()}
              disabled={logoBusy}
            >
              {logoBusy ? <Spinner size={14} /> : <Upload size={14} />}
              {logoBusy ? 'Uploading…' : wm.file ? 'Replace logo' : 'Upload logo'}
            </button>
            {wm.file ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onPatchWatermark?.({ file: null, enabled: false })}
                disabled={logoBusy}
              >
                <Trash2 size={14} /> Remove
              </button>
            ) : null}
          </div>
          {wm.file ? (
            <>
              <div className="switch-row">
                <div className="switch-copy">
                  <span className="switch-title">Show watermark</span>
                  <span className="switch-sub">Burn the logo into every exported clip.</span>
                </div>
                <Toggle
                  checked={Boolean(wm.enabled)}
                  onChange={(v) => onPatchWatermark?.({ enabled: v })}
                  label="Show watermark"
                />
              </div>
              <div className={`wm-options ${wm.enabled ? '' : 'is-disabled'}`}>
                <div className="insp-subhead">
                  <span>Corner</span>
                  <span className="insp-subhead-note">{WATERMARK_POSITION_LIST.find((c) => c.id === wm.corner)?.name}</span>
                </div>
                <div className="corner-grid" role="group" aria-label="Watermark corner">
                  {WATERMARK_POSITION_LIST.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`corner-btn ${wm.corner === c.id ? 'is-active' : ''}`}
                      onClick={() => onPatchWatermark?.({ corner: c.id })}
                      disabled={!wm.enabled}
                      aria-pressed={wm.corner === c.id}
                      title={c.name}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
                <RangeRow
                  label="Opacity"
                  value={clamp(Number(wm.opacity) || 0.85, 0.05, 1)}
                  min={0.05}
                  max={1}
                  step={0.05}
                  display={`${Math.round(clamp(Number(wm.opacity) || 0.85, 0.05, 1) * 100)}%`}
                  onChange={(v) => onPatchWatermark?.({ opacity: v })}
                  disabled={!wm.enabled}
                />
                <RangeRow
                  label="Size"
                  value={clamp(Number(wm.scale) || 0.14, 0.04, 0.5)}
                  min={0.04}
                  max={0.5}
                  step={0.01}
                  display={`${Math.round(clamp(Number(wm.scale) || 0.14, 0.04, 0.5) * 100)}% wide`}
                  onChange={(v) => onPatchWatermark?.({ scale: v })}
                  disabled={!wm.enabled}
                />
              </div>
            </>
          ) : null}
        </section>
      </div>

      {/* Export footer */}
      <div className="insp-footer">
        {exporting ? (
          <div className="exp-block">
            <div className="exp-progress">
              <div className="progress-track">
                <span style={{ width: `${Math.max(4, pct)}%` }} />
              </div>
              <div className="exp-line">
                <span>
                  <Spinner size={13} /> {exp.status === 'queued' ? 'Queued for export…' : 'Rendering captions & video…'}
                </span>
                <span className="mono">{pct}%</span>
              </div>
            </div>
          </div>
        ) : null}

        {done && !exporting ? (
          <div className={`exp-line ${stale ? 'is-warn' : 'is-ok'}`}>
            {stale ? (
              <>
                <AlertTriangle size={14} />
                <span>Edited since the last export — re-export to apply your changes.</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={14} />
                <span>
                  Exported
                  {exp.size ? ` · ${formatBytes(exp.size)}` : ''}
                  {exp.renderMs ? ` · ${Math.max(1, Math.round(exp.renderMs / 1000))}s render` : ''}
                </span>
              </>
            )}
          </div>
        ) : null}

        {exp.status === 'error' && !exporting ? (
          <div className="exp-line is-err" title={errText}>
            <AlertCircle size={14} />
            <span>{errText}</span>
          </div>
        ) : null}

        {exp.status === 'idle' && !exporting ? (
          <div className="exp-line is-muted">
            <Info size={14} />
            <span>Export burns the captions into an MP4 ready to post.</span>
          </div>
        ) : null}

        <div className="exp-actions">
          {done && !exporting ? (
            <a
              className="btn btn-ghost btn-icon"
              href={doneUrl}
              download={downloadName(clip)}
              title="Download MP4"
              aria-label="Download MP4"
            >
              <Download size={17} />
            </a>
          ) : null}

          {done && !exporting && stale ? (
            <>
              <button type="button" className="btn btn-secondary btn-grow" onClick={onViewExport}>
                <Play size={15} /> View old export
              </button>
              <button type="button" className="btn btn-primary btn-grow" onClick={onRender}>
                <RefreshCw size={15} /> Re-export clip
              </button>
            </>
          ) : null}

          {done && !exporting && !stale ? (
            <>
              <button type="button" className="btn btn-primary btn-grow" onClick={onViewExport}>
                <Play size={15} fill="currentColor" strokeWidth={0} /> View export
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={onRender}
                title="Export this clip again"
                aria-label="Re-export clip"
              >
                <RefreshCw size={15} />
              </button>
            </>
          ) : null}

          {!done && !exporting ? (
            <button type="button" className="btn btn-primary btn-grow" onClick={onRender}>
              {exp.status === 'error' ? (
                <>
                  <RefreshCw size={15} /> Try export again
                </>
              ) : (
                <>
                  <Clapperboard size={16} /> Export clip
                </>
              )}
            </button>
          ) : null}

          {exporting ? (
            <button type="button" className="btn btn-secondary btn-grow" disabled>
              <Spinner size={15} /> {exp.status === 'queued' ? 'Queued…' : 'Exporting…'}
            </button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
