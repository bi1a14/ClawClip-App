// Shared caption + layout definitions used by both the Node server (ASS/FFmpeg rendering)
// and the React client (live preview). Pure ESM, no runtime dependencies.

export const ASPECTS = {
  '9:16': {
    id: '9:16',
    width: 1080,
    height: 1920,
    label: '9:16',
    name: 'Vertical',
    use: 'TikTok · Reels · Shorts',
    short: 'Story',
  },
  '1:1': {
    id: '1:1',
    width: 1080,
    height: 1080,
    label: '1:1',
    name: 'Square',
    use: 'Feed posts',
    short: 'Feed',
  },
  '16:9': {
    id: '16:9',
    width: 1920,
    height: 1080,
    label: '16:9',
    name: 'Widescreen',
    use: 'YouTube · X · LinkedIn',
    short: 'Wide',
  },
};

export const LAYOUTS = {
  fill: { id: 'fill', name: 'Fill', blurb: 'Crop to fill the frame' },
  blur: { id: 'blur', name: 'Blur', blurb: 'Video over a blurred backdrop' },
  fit: { id: 'fit', name: 'Fit', blurb: 'Keep the whole frame visible' },
};

export const ACCENT_SWATCHES = [
  { name: 'Volt', value: '#D6FF3F' },
  { name: 'Sunburst', value: '#FFD43B' },
  { name: 'Coral', value: '#FF7A59' },
  { name: 'Aqua', value: '#45E6DF' },
  { name: 'Bubblegum', value: '#FF5CA8' },
  { name: 'Paper', value: '#FFFFFF' },
];

export const CAPTION_PRESETS = {
  'bold-pop': {
    id: 'bold-pop',
    name: 'Bold Pop',
    blurb: 'Chunky caps with a punchy highlight',
    upper: true,
    fontFamily: '"Arial Black", "Arial Bold", Impact, sans-serif',
    assFont: 'Arial Black',
    assBold: true,
    maxChars: 20,
    charStep: 3,
    defaultWords: 4,
    fontScale: 1,
    highlightActive: true,
    outline: 7,
    shadow: 3,
    spacing: -1,
    pos: {
      '9:16': { capBottom: 0.15 },
      '1:1': { capBottom: 0.095 },
      '16:9': { capBottom: 0.052 },
    },
  },
  clean: {
    id: 'clean',
    name: 'Clean',
    blurb: 'Crisp, classic subtitles',
    upper: false,
    fontFamily: '"Segoe UI", "DM Sans", system-ui, sans-serif',
    assFont: 'Segoe UI',
    assBold: true,
    maxChars: 30,
    charStep: 4,
    defaultWords: 5,
    fontScale: 0.86,
    highlightActive: true,
    outline: 4,
    shadow: 2,
    spacing: 0,
    pos: {
      '9:16': { capBottom: 0.13 },
      '1:1': { capBottom: 0.082 },
      '16:9': { capBottom: 0.045 },
    },
  },
  boxed: {
    id: 'boxed',
    name: 'Boxed',
    blurb: 'Captions on a dark card',
    upper: false,
    fontFamily: '"Segoe UI", "DM Sans", system-ui, sans-serif',
    assFont: 'Segoe UI',
    assBold: true,
    maxChars: 24,
    charStep: 3.5,
    defaultWords: 4,
    fontScale: 0.84,
    highlightActive: true,
    outline: 13,
    shadow: 0,
    spacing: 0,
    pos: {
      '9:16': { capBottom: 0.125 },
      '1:1': { capBottom: 0.078 },
      '16:9': { capBottom: 0.04 },
    },
  },
  neon: {
    id: 'neon',
    name: 'Neon',
    blurb: 'Glowing, electric uppercase',
    upper: true,
    fontFamily: '"Arial Black", "Arial Bold", Impact, sans-serif',
    assFont: 'Arial Black',
    assBold: true,
    maxChars: 19,
    charStep: 3,
    defaultWords: 4,
    fontScale: 0.92,
    highlightActive: true,
    outline: 5,
    shadow: 0,
    spacing: 0,
    pos: {
      '9:16': { capBottom: 0.15 },
      '1:1': { capBottom: 0.095 },
      '16:9': { capBottom: 0.052 },
    },
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    blurb: 'Soft, understated lower thirds',
    upper: false,
    fontFamily: '"Segoe UI", "DM Sans", system-ui, sans-serif',
    assFont: 'Segoe UI',
    assBold: false,
    maxChars: 28,
    charStep: 4,
    defaultWords: 5,
    fontScale: 0.8,
    highlightActive: true,
    outline: 2.5,
    shadow: 1.5,
    spacing: 0,
    pos: {
      '9:16': { capBottom: 0.12 },
      '1:1': { capBottom: 0.075 },
      '16:9': { capBottom: 0.038 },
    },
  },
};

export const DEFAULT_HOOK_TOP = {
  '9:16': 0.072,
  '1:1': 0.062,
  '16:9': 0.05,
};

export const HOOK_SPEC = {
  '9:16': { px: 58, chars: 17, marginBottomRatio: 0.08 },
  '1:1': { px: 54, chars: 17, marginBottomRatio: 0.07 },
  '16:9': { px: 58, chars: 26, marginBottomRatio: 0.055 },
};

export const CAPTION_PRESET_LIST = Object.values(CAPTION_PRESETS);

/* ------------------------- optional finishing effects ------------------------ */

export const EFFECTS = {
  none: { id: 'none', name: 'None', blurb: 'Keep the original look' },
  shake: { id: 'shake', name: 'Handheld', blurb: 'Subtle camera shake' },
  flash: { id: 'flash', name: 'Flash', blurb: 'Pulsing bright flashes' },
  vignette: { id: 'vignette', name: 'Vignette', blurb: 'Soft darkened edges' },
  grain: { id: 'grain', name: 'Film grain', blurb: 'Textured filmic noise' },
  mono: { id: 'mono', name: 'Mono', blurb: 'Black & white' },
};

export const EFFECT_LIST = Object.values(EFFECTS);

/* ------------------------------ text overlays ------------------------------ */

export const TEXT_POSITIONS = {
  'top-left': { id: 'top-left', name: 'Top left', an: 7, x: 0.08, y: 0.08 },
  'top-center': { id: 'top-center', name: 'Top centre', an: 8, x: 0.5, y: 0.08 },
  'top-right': { id: 'top-right', name: 'Top right', an: 9, x: 0.92, y: 0.08 },
  'middle-left': { id: 'middle-left', name: 'Middle left', an: 4, x: 0.08, y: 0.5 },
  center: { id: 'center', name: 'Centre', an: 5, x: 0.5, y: 0.5 },
  'middle-right': { id: 'middle-right', name: 'Middle right', an: 6, x: 0.92, y: 0.5 },
  'bottom-left': { id: 'bottom-left', name: 'Bottom left', an: 1, x: 0.08, y: 0.86 },
  'bottom-center': { id: 'bottom-center', name: 'Bottom centre', an: 2, x: 0.5, y: 0.86 },
  'bottom-right': { id: 'bottom-right', name: 'Bottom right', an: 3, x: 0.92, y: 0.86 },
};

export const TEXT_POSITION_LIST = Object.values(TEXT_POSITIONS);

export const TEXT_STYLES = {
  plain: { id: 'plain', name: 'Subtitle', blurb: 'Plain readable overlay' },
  title: { id: 'title', name: 'Big title', blurb: 'Bold uppercase headline' },
  kicker: { id: 'kicker', name: 'Kicker', blurb: 'Small spaced label above a title' },
};

export const TEXT_STYLE_LIST = Object.values(TEXT_STYLES);

export const TEXT_DEFAULTS = {
  position: 'bottom-center',
  style: 'plain',
  size: 0.055,
  color: '#FFFFFF',
  bg: '#0B0B10',
  bgOpacity: 0.55,
  duration: 2.5,
};

/** Font size in output pixels for a text overlay (size is a fraction of frame width). */
export function getTextFontPx(size, aspectId) {
  const aspect = ASPECTS[aspectId] || ASPECTS['9:16'];
  return Math.max(12, Math.round(clamp(Number(size) || TEXT_DEFAULTS.size, 0.02, 0.2) * aspect.width));
}

/* ------------------------------- watermark -------------------------------- */

export const WATERMARK_POSITIONS = {
  'top-left': { id: 'top-left', name: 'Top left', x: 0.05, y: 0.05, an: 7 },
  'top-right': { id: 'top-right', name: 'Top right', x: 0.95, y: 0.05, an: 9 },
  'bottom-left': { id: 'bottom-left', name: 'Bottom left', x: 0.05, y: 0.95, an: 1 },
  'bottom-right': { id: 'bottom-right', name: 'Bottom right', x: 0.95, y: 0.95, an: 3 },
};

export const WATERMARK_POSITION_LIST = Object.values(WATERMARK_POSITIONS);

export const WATERMARK_DEFAULT = {
  enabled: false,
  file: null,
  corner: 'bottom-right',
  opacity: 0.85,
  scale: 0.14,
};

/* --------------------------------- B-roll --------------------------------- */

export const BROLL_POSITIONS = {
  full: { id: 'full', name: 'Full frame', box: { x: 0, y: 0, w: 1, h: 1 } },
  top: { id: 'top', name: 'Top half', box: { x: 0, y: 0, w: 1, h: 0.5 } },
  middle: { id: 'middle', name: 'Middle band', box: { x: 0, y: 0.28, w: 1, h: 0.44 } },
  bottom: { id: 'bottom', name: 'Bottom half', box: { x: 0, y: 0.5, w: 1, h: 0.5 } },
  'corner-tr': { id: 'corner-tr', name: 'Top-right card', box: { x: 0.56, y: 0.06, w: 0.38, h: 0.3 } },
  'corner-bl': { id: 'corner-bl', name: 'Bottom-left card', box: { x: 0.06, y: 0.64, w: 0.38, h: 0.3 } },
};

export const BROLL_POSITION_LIST = Object.values(BROLL_POSITIONS);

export const BROLL_DEFAULT = {
  position: 'full',
  fit: 'cover',
  duration: 3,
};

/** Pixel rectangle for a B-roll position in an output frame. */
export function brollBoxPixels(position, width, height) {
  const spec = BROLL_POSITIONS[position] || BROLL_POSITIONS.full;
  const box = spec.box;
  return {
    x: Math.round(box.x * width),
    y: Math.round(box.y * height),
    w: Math.max(2, Math.round(box.w * width)),
    h: Math.max(2, Math.round(box.h * height)),
  };
}

const SENTENCE_END = /[.!?…]["'”’)\]]*$/;
const CLAUSE_END = /[,;:—–]["'”’)\]]*$/;
const CLOSING_ONLY = /^["'”’)\]\}]+[,.;:!?…]*$/;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function hexToRgb(hex) {
  let h = String(hex || '#D6FF3F').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) h = 'D6FF3F';
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

export function hexToRgba(hex, alpha = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** ASS colour (&HAABBGGRR) from #RRGGBB and alpha 0 (opaque) – 255 (transparent). */
export function hexToAssColor(hex, alpha = 0) {
  const { r, g, b } = hexToRgb(hex);
  const h2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0').toUpperCase();
  return `&H${h2(alpha)}${h2(b)}${h2(g)}${h2(r)}`;
}

export function getCaptionFontPx(presetId, aspectId) {
  const preset = CAPTION_PRESETS[presetId] || CAPTION_PRESETS['bold-pop'];
  const base = aspectId === '16:9' ? 66 : aspectId === '1:1' ? 64 : 68;
  return Math.round(base * preset.fontScale);
}

/**
 * Split transcript words into short, readable caption groups for a clip.
 * Returned times are relative to the start of the clip. Every group gets a
 * display window (showStart/showEnd) that never overlaps the next group.
 */
export function buildCaptionGroups(words, clipStart, clipEnd, maxWords = 4, presetId = 'bold-pop') {
  if (!Array.isArray(words) || !words.length) return [];
  const duration = Math.max(0.1, clipEnd - clipStart);
  const preset = CAPTION_PRESETS[presetId] || CAPTION_PRESETS['bold-pop'];
  const limitWords = clamp(Math.round(Number(maxWords) || preset.defaultWords), 2, 8);
  const maxChars = Math.max(8, Math.round(preset.maxChars + (limitWords - 4) * preset.charStep));

  const items = [];
  for (const raw of words) {
    if (!raw) continue;
    const text = String(raw.word ?? raw.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (/^[♪♫🎵🎶\s]+$/u.test(text)) continue;
    const start = Number(raw.start);
    const end = Number(raw.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= clipStart + 0.015 || start >= clipEnd - 0.015) continue;
    const relStart = clamp(start - clipStart, 0, duration);
    const relEnd = clamp(end - clipStart, 0, duration);
    if (relEnd - relStart < 0.02) continue;
    items.push({ text, start: relStart, end: relEnd });
  }
  if (!items.length) return [];
  items.sort((a, b) => a.start - b.start);

  const rawGroups = [];
  let current = [];
  let currentLen = 0;

  const flush = () => {
    if (!current.length) return;
    rawGroups.push({
      words: current,
      start: current[0].start,
      end: Math.max(current[current.length - 1].end, current[0].start + 0.08),
      text: current.map((w) => w.text).join(' '),
    });
    current = [];
    currentLen = 0;
  };

  for (let i = 0; i < items.length; i++) {
    const w = items[i];
    const prev = current[current.length - 1];
    const next = items[i + 1];
    let breakHere = false;

    if (prev) {
      const gap = w.start - prev.end;
      const nextIsClosing = next && CLOSING_ONLY.test(next.text) && next.start - w.end < 0.25;
      const endsSentence = SENTENCE_END.test(prev.text) && !nextIsClosing;
      const endsClause = CLAUSE_END.test(prev.text) && current.length >= 2 && gap > 0.1 && !nextIsClosing;
      const projected = currentLen + 1 + w.text.length;
      const tooManyWords = current.length >= limitWords;
      const tooLong = projected > maxChars && !(current.length === 0);
      const longPause = gap > 0.68;
      breakHere = endsSentence || endsClause || tooManyWords || tooLong || longPause;
    }

    if (breakHere) flush();
    currentLen = current.length ? currentLen + 1 + w.text.length : w.text.length;
    current.push(w);
  }
  flush();

  // Make sure groups never overlap in time.
  for (let i = 0; i < rawGroups.length; i++) {
    const g = rawGroups[i];
    const prev = rawGroups[i - 1];
    if (prev && g.start < prev.end) {
      // Split the word start difference between the previous end and this start.
      const mid = (prev.end + g.start) / 2;
      prev.end = Math.max(prev.start + 0.05, mid);
      g.start = Math.min(g.end - 0.03, mid);
    }
  }

  // Display windows: hold a caption briefly after the last word, never into the next group.
  const groups = rawGroups.map((g, i) => {
    const next = rawGroups[i + 1];
    const showEnd = next
      ? clamp(next.start, g.end, Math.min(duration, g.end + 0.45))
      : Math.min(duration, g.end + 0.7);
    return {
      ...g,
      showEnd: Math.max(g.end, showEnd),
      showStart: g.start,
    };
  });

  let cursor = 0;
  for (const g of groups) {
    const desired = Math.max(0, g.start - 0.05);
    g.showStart = Math.max(cursor, desired);
    if (g.showEnd <= g.showStart) g.showEnd = Math.min(duration, g.showStart + 0.15);
    cursor = g.showEnd;
  }

  return groups;
}

export function getActiveCaption(groups, relTime) {
  if (!groups || !groups.length) return null;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (relTime >= g.showStart && relTime < g.showEnd) {
      let activeIndex = -1;
      for (let j = 0; j < g.words.length; j++) {
        if (relTime >= g.words[j].start - 0.01) activeIndex = j;
        else break;
      }
      if (relTime >= g.end) activeIndex = g.words.length - 1;
      return { group: g, activeIndex, index: i };
    }
  }
  return null;
}

/** Word-wrap text into balanced lines, used for the hook banner. */
export function wrapTextLines(text, maxChars = 18, maxLines = 3) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) {
      line = word;
    } else if (line.length + 1 + word.length <= maxChars) {
      line += ' ' + word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = kept[maxLines - 1].replace(/\s+\S*$/, '') + '…';
  return kept;
}

export function wrapHookLines(text, aspectId = '9:16') {
  const spec = HOOK_SPEC[aspectId] || HOOK_SPEC['9:16'];
  return wrapTextLines(String(text || '').toUpperCase(), spec.chars, 3);
}

export function formatTime(totalSeconds, opts = {}) {
  const { tenths = false, hours = 'auto' } = opts;
  let s = Number(totalSeconds);
  if (!Number.isFinite(s)) s = 0;
  s = Math.max(0, s);
  const showHours = hours === true || (hours === 'auto' && s >= 3600);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (showHours) {
    const base = `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return tenths ? `${base}.${Math.floor((s % 1) * 10)}` : base;
  }
  const base = `${m}:${String(sec).padStart(2, '0')}`;
  return tenths ? `${base}.${Math.floor((s % 1) * 10)}` : base;
}

export function formatTimePrecise(totalSeconds) {
  const s = Math.max(0, Number(totalSeconds) || 0);
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}

/** Parse "1:23.4", "0:05", "83" or "1:02:03" into seconds. Returns NaN if invalid. */
export function parseTimeInput(input) {
  if (typeof input === 'number') return input;
  const raw = String(input ?? '').trim().replace(',', '.');
  if (!raw) return NaN;
  if (/^\d+(\.\d+)?$/.test(raw)) return Number(raw);
  const parts = raw.split(':');
  if (parts.length < 2 || parts.length > 3) return NaN;
  let seconds = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (i === parts.length - 1) {
      if (!/^\d+(\.\d+)?$/.test(p)) return NaN;
      seconds = seconds * 60 + Number(p);
    } else {
      if (!/^\d+$/.test(p)) return NaN;
      seconds = seconds * 60 + Number(p);
    }
  }
  return seconds;
}

export function formatDurationWords(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? `${m}m ${rest}s` : `${m}m`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function slugifyFilename(name, fallback = 'clip') {
  const slug = String(name || '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 56)
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return slug || fallback;
}

export function scoreTone(score) {
  const n = Number(score) || 0;
  if (n >= 86) return 'high';
  if (n >= 72) return 'mid';
  return 'low';
}
