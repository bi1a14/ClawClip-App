import {
  ASPECTS,
  CAPTION_PRESETS,
  DEFAULT_HOOK_TOP,
  HOOK_SPEC,
  buildCaptionGroups,
  wrapHookLines,
  hexToAssColor,
  getCaptionFontPx,
  getTextFontPx,
  TEXT_POSITIONS,
  clamp,
} from '../shared/captions.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function assTime(seconds) {
  const cs = Math.max(0, Math.round((Number(seconds) || 0) * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${pad2(m)}:${pad2(s)}.${pad2(c)}`;
}

function cleanAssText(text) {
  return String(text ?? '')
    .replace(/\\/g, '/')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function assBgr(hex) {
  // hexToAssColor returns &HAABBGGRR -> override tag wants &HBBGGRR&
  return `&H${hexToAssColor(hex, 0).slice(4)}&`;
}

function captionColors(preset, accent) {
  switch (preset.id) {
    case 'bold-pop':
      return {
        base: '#FFFFFF',
        accent,
        outline: '#000000',
        outlineAlpha: 0,
        shadow: '#000000',
        shadowAlpha: 0x66,
        backAlpha: 0x66,
      };
    case 'clean':
      return {
        base: '#FFFFFF',
        accent,
        outline: '#0B0B10',
        outlineAlpha: 0,
        shadow: '#000000',
        shadowAlpha: 0x80,
        backAlpha: 0x80,
      };
    case 'boxed':
      return {
        base: '#F7F5EF',
        accent,
        outline: '#0B0B10',
        outlineAlpha: 0x1f,
        shadow: '#000000',
        shadowAlpha: 0xff,
        backAlpha: 0xff,
      };
    case 'neon':
      return {
        base: '#FFFFFF',
        accent,
        outline: accent,
        outlineAlpha: 0,
        shadow: accent,
        shadowAlpha: 0x70,
        backAlpha: 0x70,
      };
    case 'minimal':
    default:
      return {
        base: '#F4F1EA',
        accent,
        outline: '#000000',
        outlineAlpha: 0x80,
        shadow: '#000000',
        shadowAlpha: 0x90,
        backAlpha: 0x90,
      };
  }
}

/**
 * Build an ASS subtitle file for a clip, containing the animated captions and/or
 * the hook banner. Times are clip-relative (0 = clip start).
 *
 * @param {{clip: object, words: Array<{word:string,start:number,end:number}>, duration?: number}} params
 * @returns {{content: string, hasCaptions: boolean, hasHook: boolean}}
 */
export function buildAssForClip({ clip, words = [] }) {
  const aspectId = ASPECTS[clip.aspect] ? clip.aspect : '9:16';
  const aspect = ASPECTS[aspectId];
  const W = aspect.width;
  const H = aspect.height;
  const preset = CAPTION_PRESETS[clip.captionPreset] || CAPTION_PRESETS['bold-pop'];
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(clip.accent || '')) ? clip.accent : '#D6FF3F';
  const start = Number(clip.start) || 0;
  const end = Number(clip.end) || start;
  const duration = Math.max(0.1, end - start);
  const colors = captionColors(preset, accent);

  const groups =
    clip.captionsOn === false
      ? []
      : buildCaptionGroups(words, start, end, clip.wordsPerCaption || preset.defaultWords, preset.id);
  const hookLines =
    clip.hookOn !== false && String(clip.hook || '').trim() ? wrapHookLines(clip.hook, aspectId) : [];
  const texts = (Array.isArray(clip.texts) ? clip.texts : []).filter(
    (t) => t && String(t.text || '').trim() && Number(t.end) > Number(t.start)
  );

  const hasCaptions = groups.length > 0;
  const hasHook = hookLines.length > 0;
  const hasTexts = texts.length > 0;
  if (!hasCaptions && !hasHook && !hasTexts) return { content: '', hasCaptions, hasHook, hasTexts };

  const fontPx = getCaptionFontPx(preset.id, aspectId);
  const marginL = Math.round(W * (aspectId === '16:9' ? 0.075 : 0.06));
  const marginV = Math.round(H * (preset.pos[aspectId]?.capBottom ?? 0.12));
  const sideMargin = Math.round(W * 0.06);

  const primary = hexToAssColor(colors.base, 0);
  const secondary = hexToAssColor(accent, 0);
  const outlineColour = hexToAssColor(colors.outline, colors.outlineAlpha);
  const backColour = hexToAssColor(colors.shadow, colors.backAlpha);
  const borderStyle = preset.id === 'boxed' ? 3 : 1;
  const outlineWidth = preset.outline;
  const shadowWidth = preset.shadow;
  const bold = preset.assBold ? -1 : 0;
  const spacing = aspectId === '16:9' ? Math.max(preset.spacing, -0.5) : preset.spacing;

  const hookSpec = HOOK_SPEC[aspectId] || HOOK_SPEC['9:16'];
  const hookPx = hookSpec.px;
  const hookTop = Math.round(H * (DEFAULT_HOOK_TOP[aspectId] ?? 0.07));
  const hookPad = Math.round(hookPx * 0.24);

  const lines = [];
  lines.push('[Script Info]');
  lines.push('Title: ClawClip captions');
  lines.push('ScriptType: v4.00+');
  lines.push('WrapStyle: 2');
  lines.push('ScaledBorderAndShadow: yes');
  lines.push(`PlayResX: ${W}`);
  lines.push(`PlayResY: ${H}`);
  lines.push('Collisions: Normal');
  lines.push('');
  lines.push('[V4+ Styles]');
  lines.push(
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding'
  );
  lines.push(
    `Style: Caption,${preset.assFont},${fontPx},${primary},${secondary},${outlineColour},${backColour},${bold},0,0,0,100,100,${spacing.toFixed(2)},0,${borderStyle},${outlineWidth},${shadowWidth},2,${marginL},${marginL},${marginV},1`
  );
  lines.push(
    `Style: Hook,Arial Black,${hookPx},${hexToAssColor('#0A0A0D', 0)},${hexToAssColor(accent, 0)},${hexToAssColor(accent, 0)},${hexToAssColor('#000000', 0x70)},-1,0,0,0,100,100,0,0,3,${hookPad},${Math.round(hookPx * 0.12)},8,${sideMargin},${sideMargin},${hookTop},1`
  );
  // Text overlays: Text = outline on transparent, TextBox = opaque box (BorderStyle 3).
  lines.push(
    `Style: Text,Arial,72,${hexToAssColor('#FFFFFF', 0)},${hexToAssColor('#FFFFFF', 0)},${hexToAssColor('#000000', 0)},${hexToAssColor('#000000', 0x80)},-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1`
  );
  lines.push(
    `Style: TextBox,Arial,72,${hexToAssColor('#FFFFFF', 0)},${hexToAssColor('#FFFFFF', 0)},${hexToAssColor('#0B0B10', 0)},${hexToAssColor('#000000', 0x80)},-1,0,0,0,100,100,0,0,3,0,0,5,0,0,0,1`
  );
  lines.push('');
  lines.push('[Events]');
  lines.push('Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text');

  // Hook banner (drawn under captions, layer 1).
  if (hasHook) {
    const text = `{\\frz-1.5}${hookLines.map(cleanAssText).join('\\N')}`;
    lines.push(`Dialogue: 1,${assTime(0)},${assTime(duration)},Hook,,0,0,0,,${text}`);
  }

  // Animated captions (layer 2): one event per word so the active word can pop / recolour.
  if (hasCaptions) {
    const baseBgr = assBgr(colors.base);
    const accentBgr = assBgr(accent);
    const prefix = preset.id === 'neon' ? '{\\blur1.4}' : '';
    const pop = preset.id === 'bold-pop' || preset.id === 'neon';
    for (const group of groups) {
      const ws = group.words;
      if (!ws.length) continue;
      for (let i = 0; i < ws.length; i++) {
        const evStartRaw = i === 0 ? group.showStart : Math.max(group.showStart, ws[i].start);
        const evEndRaw = i === ws.length - 1 ? group.showEnd : Math.min(group.showEnd, Math.max(evStartRaw + 0.04, ws[i + 1].start));
        if (evEndRaw - evStartRaw < 0.03) continue;
        const pieces = ws.map((w, j) => {
          const safe = cleanAssText(w.text);
          if (j !== i) return safe;
          const style = pop ? `\\fscx110\\fscy110` : '';
          return `{\\c${accentBgr}${style}}${safe}{\\c${baseBgr}\\fscx100\\fscy100}`;
        });
        const text = `${prefix}${pieces.join(' ')}`;
        lines.push(`Dialogue: 2,${assTime(evStartRaw)},${assTime(evEndRaw)},Caption,,0,0,0,,${text}`);
      }
    }
  }

  // Text overlays (layer 3): free-positioned titles, labels and captions.
  for (const item of texts) {
    const pos = TEXT_POSITIONS[item.position] || TEXT_POSITIONS['bottom-center'];
    const style = ['title', 'kicker'].includes(item.style) ? item.style : 'plain';
    const startRel = clamp(Number(item.start) || 0, 0, duration);
    const endRel = clamp(Number(item.end) || 0, 0, duration);
    if (endRel - startRel < 0.04) continue;
    const basePx = getTextFontPx(item.size, aspectId);
    const fontPx = Math.max(10, Math.round(basePx * (style === 'title' ? 1.85 : style === 'kicker' ? 0.72 : 1)));
    const color = /^#[0-9a-fA-F]{6}$/.test(String(item.color || '')) ? item.color : '#FFFFFF';
    const bg = /^#[0-9a-fA-F]{6}$/.test(String(item.bg || '')) ? item.bg : '#0B0B10';
    const bgOpacity = clamp(Number.isFinite(Number(item.bgOpacity)) ? Number(item.bgOpacity) : 0.55, 0, 1);
    const useBox = bgOpacity > 0.02;
    const boxPad = Math.max(3, Math.round(fontPx * 0.24));
    const outline = Math.max(2, Math.round(fontPx * 0.05));
    const tags = [`\\an${pos.an}`, `\\pos(${Math.round(pos.x * W)},${Math.round(pos.y * H)})`, `\\fs${fontPx}`];
    if (style !== 'plain') tags.push('\\fnArial Black', '\\b1');
    if (style === 'kicker') tags.push(`\\fsp${Math.max(1, Math.round(fontPx * 0.08))}`);
    tags.push(`\\c${assBgr(color)}`);
    if (useBox) {
      const alpha = Math.round((1 - bgOpacity) * 255).toString(16).padStart(2, '0').toUpperCase();
      tags.push(`\\3c${assBgr(bg)}`, `\\3a&H${alpha}&`, `\\bord${boxPad}`, '\\shad0');
    } else {
      tags.push(`\\3c&H000000&`, `\\3a&H28&`, `\\bord${outline}`, `\\shad${Math.max(1, Math.round(outline * 0.6))}`);
    }
    const rawText = style === 'plain' ? String(item.text || '') : String(item.text || '').toUpperCase();
    const body = rawText
      .split('\n')
      .map((line) => cleanAssText(line))
      .filter(Boolean)
      .join('\\N');
    if (!body) continue;
    const styleName = useBox ? 'TextBox' : 'Text';
    lines.push(`Dialogue: 3,${assTime(startRel)},${assTime(endRel)},${styleName},,0,0,0,,{${tags.join('')}}${body}`);
  }

  return { content: lines.join('\n') + '\n', hasCaptions, hasHook, hasTexts };
}
