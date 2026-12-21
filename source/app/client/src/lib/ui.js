import {
  ASPECTS,
  formatTime,
  formatTimePrecise,
  formatDurationWords,
  formatBytes,
  slugifyFilename,
} from '@shared/captions.js';
import { mediaUrl } from '../api.js';

/** Fields that change rendered pixels (must match server/store.js RENDER_FIELDS). */
export const RENDER_FIELDS = [
  'start',
  'end',
  'aspect',
  'layout',
  'focusX',
  'focusY',
  'zoom',
  'captionsOn',
  'captionPreset',
  'wordsPerCaption',
  'accent',
  'hook',
  'hookOn',
  'effect',
  'texts',
  'broll',
];

export const LANGUAGES = {
  auto: 'Auto-detect',
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  it: 'Italian',
  hi: 'Hindi',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  ar: 'Arabic',
  ru: 'Russian',
  tr: 'Turkish',
  id: 'Indonesian',
  vi: 'Vietnamese',
  nl: 'Dutch',
  pl: 'Polish',
  uk: 'Ukrainian',
};

export const LANGUAGE_NAMES = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  pt: 'Portuguese',
  it: 'Italian',
  hi: 'Hindi',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  ar: 'Arabic',
  ru: 'Russian',
  tr: 'Turkish',
  id: 'Indonesian',
  vi: 'Vietnamese',
  nl: 'Dutch',
  pl: 'Polish',
  uk: 'Ukrainian',
};

export const MODELS = [
  { id: 'tiny', name: 'Tiny', blurb: 'Fastest · light accuracy' },
  { id: 'base', name: 'Base', blurb: 'Fast · decent accuracy' },
  { id: 'small', name: 'Small', blurb: 'Balanced · recommended' },
  { id: 'medium', name: 'Medium', blurb: 'More accurate · slower' },
  { id: 'large-v3', name: 'Large v3', blurb: 'Best accuracy · heavy download' },
];

export const ENCODERS = [
  { id: 'auto', name: 'Auto', blurb: 'Use GPU encoding when available, otherwise CPU.' },
  { id: 'nvenc', name: 'NVIDIA NVENC', blurb: 'Fast GPU encoding on supported NVIDIA graphics cards.' },
  { id: 'x264', name: 'x264 (CPU)', blurb: 'Reliable CPU encoding. Works on every machine, a little slower.' },
];

export function languageLabel(code) {
  if (!code) return 'Auto';
  const key = String(code).toLowerCase().split('-')[0];
  return LANGUAGE_NAMES[key] || String(code).toUpperCase();
}

export function clipDuration(clip) {
  return Math.max(0, (Number(clip?.end) || 0) - (Number(clip?.start) || 0));
}

export function isExporting(clip) {
  const s = clip?.export?.status;
  return s === 'queued' || s === 'rendering';
}

export function needsExport(clip) {
  if (isExporting(clip)) return false;
  return !(clip?.export?.status === 'done' && !clip?.export?.stale);
}

export function exportedUrl(projectId, clip) {
  if (clip?.export?.status !== 'done') return null;
  const rel = clip.export.file || `exports/${clip.id}.mp4`;
  const url = mediaUrl(projectId, rel);
  return `${url}?v=${encodeURIComponent(clip.export.renderedAt || '1')}`;
}

export function downloadName(clip) {
  return `${slugifyFilename(clip?.title || 'clip', 'clip')}.mp4`;
}

export function defaultLayoutFor(aspect, source) {
  const target = ASPECTS[aspect] ? ASPECTS[aspect].width / ASPECTS[aspect].height : 9 / 16;
  const sw = Number(source?.width) || 16;
  const sh = Number(source?.height) || 9;
  const srcRatio = sw / sh;
  return Math.abs(srcRatio - target) / target < 0.08 ? 'fill' : 'blur';
}

export function timeAgo(iso) {
  const t = new Date(iso || 0).getTime();
  if (!Number.isFinite(t) || t <= 0) return 'just now';
  const diff = Math.max(0, Date.now() - t);
  const sec = Math.round(diff / 1000);
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${Math.max(1, min)}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${Math.max(1, hr)}h ago`;
  const days = Math.round(hr / 24);
  if (days < 7) return `${days}d ago`;
  try {
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return `${days}d ago`;
  }
}

export function friendlyDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s === 0) return '0s';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m}m ${rest}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export const STAGE_INFO = {
  downloading: {
    step: 0,
    label: 'Downloading',
    title: 'Fetching your video',
    blurb: 'ClawClip is pulling the video from the link. Long videos can take a minute.',
  },
  preparing: {
    step: 1,
    label: 'Preparing',
    title: 'Reading your video',
    blurb: 'Measuring the video, grabbing a thumbnail and building the audio waveform.',
  },
  transcribing: {
    step: 2,
    label: 'Transcribing',
    title: 'Listening on this PC',
    blurb: 'Local speech recognition is turning the soundtrack into word-timed captions. Nothing leaves your computer.',
  },
  clipping: {
    step: 3,
    label: 'Finding clips',
    title: 'Finding the best moments',
    blurb: 'Scoring hooks, pacing, value and payoff to pull out ready-to-edit clips.',
  },
  ready: {
    step: 4,
    label: 'Ready',
    title: 'Ready to edit',
    blurb: 'Your clips are ready.',
  },
};

export function stageInfo(project) {
  if (project?.stage === 'error') {
    return {
      step: 0,
      label: 'Needs attention',
      title: 'Processing stopped',
      blurb: project.error || 'Something went wrong while preparing this project.',
    };
  }
  return STAGE_INFO[project?.stage] || STAGE_INFO.preparing;
}

export function stagePercent(project) {
  const p = Number(project?.progress) || 0;
  return Math.round(Math.max(0, Math.min(1, p)) * 100);
}

export function missingCapabilities(system) {
  const caps = system?.capabilities;
  if (!caps) return [];
  const missing = [];
  if (!caps.ffmpeg?.ok) missing.push('FFmpeg');
  if (!caps.ffprobe?.ok) missing.push('FFprobe');
  if (!caps.whisper?.ok) missing.push('faster-whisper (Python)');
  if (!caps.ytdlp?.ok) missing.push('yt-dlp (link import)');
  return missing;
}

export function isEngineReady(system) {
  const caps = system?.capabilities;
  return Boolean(caps?.ffmpeg?.ok && caps?.ffprobe?.ok && caps?.whisper?.ok);
}

export { formatTime, formatTimePrecise, formatDurationWords, formatBytes, slugifyFilename };
