import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  Database,
  Film,
  Languages,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Video,
  Zap,
} from 'lucide-react';

import api from '../api.js';
import { formatBytes } from '@shared/captions.js';
import { Modal, ModalClose, Spinner, Toggle } from './ui.jsx';
import { ENCODERS, LANGUAGES, MODELS, isEngineReady } from '../lib/ui.js';

function SelectField({ label, hint, value, onChange, options, disabled, icon: Icon }) {
  return (
    <label className="field">
      <span className="field-label-row">
        <span className="field-label">
          {Icon ? <Icon size={14} className="field-ico" /> : null}
          {label}
        </span>
        {hint ? <span className="field-hint">{hint}</span> : null}
      </span>
      <span className="select-wrap">
        <select className="input select" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown size={16} className="select-chevron" />
      </span>
    </label>
  );
}

export default function SettingsModal({ open, system, onClose, onSave, onRefreshSystem, toast }) {
  const caps = system?.capabilities;
  const defaults = system?.settings || {
    transcription: { model: 'small', language: 'auto' },
    render: { encoder: 'auto' },
    storage: { autoCleanup: true },
  };
  const options = system?.options || { models: [], languages: [], encoders: [] };

  const [model, setModel] = useState(defaults.transcription.model);
  const [language, setLanguage] = useState(defaults.transcription.language);
  const [encoder, setEncoder] = useState(defaults.render.encoder);
  const [autoCleanup, setAutoCleanup] = useState(defaults.storage?.autoCleanup !== false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [storage, setStorage] = useState(null);
  const [cleaning, setCleaning] = useState(false);

  useEffect(() => {
    if (!open) return;
    const s = system?.settings || defaults;
    setModel(s.transcription.model);
    setLanguage(s.transcription.language);
    setEncoder(s.render.encoder);
    setAutoCleanup(s.storage?.autoCleanup !== false);
    setError('');
    setCopied(false);
    setStorage(null);
    let cancelled = false;
    api
      .getStorage()
      .then((res) => {
        if (!cancelled) setStorage(res.stats || null);
      })
      .catch(() => {
        /* stats are optional */
      });
    return () => {
      cancelled = true;
    };
  }, [open, system]);

  if (!open) return null;

  const cachedModels = caps?.whisper?.cachedModels || [];
  const cuda = caps?.whisper?.device === 'cuda';
  const nvenc = Boolean(caps?.render?.nvenc);
  const defaultAutoCleanup = (defaults.storage?.autoCleanup ?? true) !== false;
  const dirty =
    model !== defaults.transcription.model ||
    language !== defaults.transcription.language ||
    encoder !== defaults.render.encoder ||
    autoCleanup !== defaultAutoCleanup;

  const cleanNow = async () => {
    if (cleaning) return;
    setCleaning(true);
    try {
      const res = await api.cleanupStorage();
      setStorage(res.stats || null);
      const r = res.result || {};
      if (r.freedBytes > 0) {
        toast?.(`Cleaned ${formatBytes(r.freedBytes)} of temporary files.`, 'success');
      } else {
        toast?.('Nothing to clean — no temporary files found.', 'info');
      }
    } catch (err) {
      toast?.(err?.message || 'Could not clean temporary files.', 'error');
    } finally {
      setCleaning(false);
    }
  };

  const modelList = (options.models?.length ? options.models : MODELS.map((m) => m.id)).map((id) => {
    const info = MODELS.find((m) => m.id === id);
    return { value: id, label: `${info?.name || id}${info?.blurb ? ` — ${info.blurb}` : ''}` };
  });

  const langCodes = options.languages?.length ? options.languages : Object.keys(LANGUAGES);
  const languageList = langCodes.map((code) => ({
    value: code,
    label: code === 'auto' ? 'Auto-detect the spoken language' : LANGUAGES[code] || code.toUpperCase(),
  }));

  const encoderList = ENCODERS.filter((e) => options.encoders?.includes(e.id) || !options.encoders).map((e) => ({
    value: e.id,
    label: `${e.name}${e.id === 'nvenc' && !nvenc ? ' — not available on this PC' : e.id === 'auto' ? ` — ${nvenc ? 'prefers NVENC' : 'uses x264'}` : ''}`,
    disabled: e.id === 'nvenc' && !nvenc,
  }));

  const selectedEncoder = ENCODERS.find((e) => e.id === encoder);
  const selectedModel = MODELS.find((m) => m.id === model);
  const modelCached = cachedModels.includes(model) || (language === 'en' && cachedModels.includes(`${model}.en`));

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onSave({
        transcription: { model, language },
        render: { encoder: encoder === 'nvenc' && !nvenc ? 'auto' : encoder },
        storage: { autoCleanup },
      });
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshSystem?.();
      toast?.('Engine check refreshed.', 'success');
    } catch (err) {
      toast?.(err?.message || 'Could not refresh the engine check.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const copyDataDir = async () => {
    const dir = caps?.paths?.dataDir || system?.dataDir || '';
    if (!dir) return;
    try {
      await navigator.clipboard.writeText(dir);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast?.('Could not copy the folder path.', 'error');
    }
  };

  const ready = isEngineReady(system);
  const items = [
    {
      name: 'FFmpeg + FFprobe',
      detail: caps?.ffmpeg?.ok ? `v${caps.ffmpeg.version || 'ready'} — reading, captions & encoding` : 'Not found on PATH',
      ok: Boolean(caps?.ffmpeg?.ok && caps?.ffprobe?.ok),
      icon: Film,
    },
    {
      name: 'faster-whisper',
      detail: caps?.whisper?.ok
        ? `${cuda ? `CUDA (${caps.whisper.cudaDevices} GPU${caps.whisper.cudaDevices === 1 ? '' : 's'})` : 'CPU'} · v${caps.python?.fasterWhisper || 'ready'}`
        : 'Python package not installed',
      ok: Boolean(caps?.whisper?.ok),
      icon: Sparkles,
    },
    {
      name: 'GPU rendering',
      detail: nvenc ? 'NVIDIA NVENC available' : 'CPU x264 will be used',
      ok: nvenc,
      neutral: !nvenc,
      icon: Zap,
    },
    {
      name: 'yt-dlp',
      detail: caps?.ytdlp?.ok ? `v${caps.ytdlp.version || 'ready'} — optional, for link imports` : 'Not found — upload files instead',
      ok: Boolean(caps?.ytdlp?.ok),
      neutral: true,
      icon: Video,
    },
  ];

  return (
    <Modal onClose={saving ? () => {} : onClose} size="lg" labelledBy="settings-title">
      <div className="modal-head">
        <div>
          <span className="modal-eyebrow">Engine</span>
          <h2 id="settings-title" className="modal-title">
            Local engine settings
          </h2>
          <p className="modal-sub">
            Choose how ClawClip listens to your videos and exports clips. Everything runs on this PC.
          </p>
        </div>
        <ModalClose onClick={saving ? () => {} : onClose} />
      </div>

      <div className="modal-body settings-body">
        <div className="settings-grid">
          <section className="settings-card">
            <div className="settings-card-head">
              <span className="settings-ico lime">
                <Sparkles size={17} />
              </span>
              <div>
                <h3>Transcription</h3>
                <p>Used the next time a video is transcribed.</p>
              </div>
            </div>

            <SelectField
              label="Whisper model"
              hint={modelCached ? 'Cached on this PC' : 'Downloads on first use'}
              value={model}
              onChange={setModel}
              options={modelList}
              icon={Cpu}
            />
            <p className="field-help">
              {selectedModel
                ? `${selectedModel.blurb}. `
                : ''}
              {modelCached
                ? 'This model is already cached, so transcription can start offline.'
                : 'The first transcription with this model needs internet to download it once. Larger models are slower but more accurate.'}
            </p>

            <SelectField
              label="Spoken language"
              hint="Auto-detect works for most videos"
              value={language}
              onChange={setLanguage}
              options={languageList}
              icon={Languages}
            />
            <p className="field-help">
              Picking the language can improve accuracy and speed. “Auto-detect” lets Whisper figure it out from the
              audio.
            </p>
          </section>

          <section className="settings-card">
            <div className="settings-card-head">
              <span className="settings-ico pink">
                <SlidersHorizontal size={17} />
              </span>
              <div>
                <h3>Rendering</h3>
                <p>Controls how exported MP4s are encoded.</p>
              </div>
            </div>

            <SelectField
              label="Video encoder"
              hint={nvenc ? 'NVENC detected' : 'NVENC not available'}
              value={encoder}
              onChange={setEncoder}
              options={encoderList}
              icon={Video}
            />
            <p className="field-help">
              {selectedEncoder?.blurb}
              {encoder === 'nvenc' && !nvenc ? ' NVENC is not available on this PC, so x264 will be used.' : ''}
              {' '}Auto is recommended: ClawClip tries NVENC first and seamlessly falls back to CPU x264 if needed.
            </p>

            <div className="settings-tip">
              <Zap size={16} />
              <div>
                <strong>About render speed</strong>
                <span>
                  Captions are animated word by word and burned in with FFmpeg. NVENC exports are usually much faster
                  on NVIDIA graphics cards like yours; CPU x264 is slower but works everywhere.
                </span>
              </div>
            </div>
          </section>
        </div>

        <section className="settings-card storage-card">
          <div className="storage-head">
            <div className="settings-card-head">
              <span className="settings-ico blue">
                <Database size={17} />
              </span>
              <div>
                <h3>Storage hygiene</h3>
                <p>Keep the library lean — temporary audio, transcripts and aborted renders are cleaned up after every clip is exported. Source videos, assets and final exports are never touched.</p>
              </div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={cleanNow} disabled={cleaning}>
              {cleaning ? <Spinner size={14} /> : <Trash2 size={14} />}
              {cleaning ? 'Cleaning…' : 'Clean now'}
            </button>
          </div>

          <div className="storage-stats">
            <div className="storage-stat">
              <span className="storage-stat-label">Reclaimable temp</span>
              <strong className="mono">
                {storage ? formatBytes(storage.reclaimableBytes || 0) : '—'}
              </strong>
              <em>
                {storage
                  ? `${storage.staleTmpFiles || 0} temp · ${storage.orphanFiles || 0} orphan · ${storage.exportTmpDirs || 0} aborted`
                  : 'Measuring…'}
              </em>
            </div>
            <div className="storage-stat">
              <span className="storage-stat-label">Temp folder</span>
              <strong className="mono">{storage ? formatBytes(storage.tempBytes || 0) : '—'}</strong>
              <em>{storage ? `${storage.tempFiles || 0} file${storage.tempFiles === 1 ? '' : 's'} in data/tmp` : ' '}</em>
            </div>
            <div className="storage-stat">
              <span className="storage-stat-label">Last cleanup</span>
              <strong className="mono">
                {storage?.lastCleanup?.at
                  ? formatBytes(storage.lastCleanup.freedBytes || 0)
                  : 'Not yet'}
              </strong>
              <em>
                {storage?.lastCleanup?.at
                  ? `${new Date(storage.lastCleanup.at).toLocaleString()}`
                  : 'Runs after a full export'}
              </em>
            </div>
          </div>

          <div className="switch-row">
            <div className="switch-copy">
              <span className="switch-title">Clean up automatically after export</span>
              <span className="switch-sub">Runs once every clip in a project has an up-to-date export.</span>
            </div>
            <Toggle checked={autoCleanup} onChange={setAutoCleanup} label="Clean up automatically after export" />
          </div>
        </section>

        <section className="settings-card engine-status-card">
          <div className="engine-status-head">
            <div className="settings-card-head">
              <span className={`settings-ico ${ready ? 'lime' : 'amber'}`}>
                <Settings2 size={17} />
              </span>
              <div>
                <h3>Engine check</h3>
                <p>
                  {ready
                    ? `Everything needed for local clipping is ready${caps?.node ? ` · Node ${caps.node}` : ''}.`
                    : 'Some local tools are missing. See details below.'}
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={refresh} disabled={refreshing}>
              {refreshing ? <Spinner size={14} /> : <RefreshCw size={14} />}
              {refreshing ? 'Checking…' : 'Re-check'}
            </button>
          </div>

          <div className="engine-status-grid">
            {items.map((it) => {
              const Icon = it.icon;
              return (
                <div key={it.name} className={`engine-status-item ${it.ok ? 'ok' : it.neutral ? 'neutral' : 'bad'}`}>
                  <span className="esi-ico">
                    <Icon size={16} />
                  </span>
                  <div>
                    <strong>
                      {it.name}
                      {it.ok ? <Check size={13} className="esi-check" /> : null}
                    </strong>
                    <span>{it.detail}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="data-row">
            <span className="data-ico">
              <Database size={16} />
            </span>
            <div className="data-copy">
              <span>Local library folder</span>
              <code title={caps?.paths?.dataDir}>{caps?.paths?.dataDir || system?.dataDir || '—'}</code>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={copyDataDir}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy path'}
            </button>
          </div>
        </section>

        {error ? (
          <div className="inline-error" role="alert">
            <AlertTriangle size={16} /> {error}
          </div>
        ) : null}
      </div>

      <div className="modal-foot">
        <span className="modal-foot-note">Changes apply to new transcriptions and exports.</span>
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !dirty}>
          {saving ? <Spinner size={15} /> : <Check size={16} />}
          {saving ? 'Saving…' : dirty ? 'Save settings' : 'Saved'}
        </button>
      </div>
    </Modal>
  );
}
