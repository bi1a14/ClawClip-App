import { ASPECTS, CAPTION_PRESETS, clamp, round } from '../shared/captions.js';
import { idleExport } from './store.js';
import { newId } from './utils.js';

const SENTENCE_END = /[.!?…]["'”’)\]]*$/;
const CLOSING_ONLY = /^["'”’)\]]+[,.;:!?…]*$/;
const FILLER_START = /^(and|so|but|or|because|which|that|then|also|plus|okay|ok|well|yeah|right|um+|uh+|you know)[,:\s]/i;
const FILLER_END = /\b(and|but|or|so|because|the|a|an|of|to|in|on|with|for|is|are|was|were|that|which|if|when|my|your|our|their|his|her|its|this|these|those)$/i;

const POWER_WORDS = [
  'secret', 'mistake', 'mistakes', 'truth', 'hack', 'hacks', 'trick', 'tricks', 'rule', 'rules',
  'lesson', 'lessons', 'reason', 'reasons', 'never', 'always', 'actually', 'wrong', 'stop', 'warning',
  'myth', 'lie', 'nobody', 'everyone', 'everybody', 'viral', 'money', 'free', 'proof', 'best', 'worst',
  'biggest', 'fastest', 'easiest', 'hidden', 'forgot', 'forget', 'hook', 'hooks', 'scroll', 'scrolling',
  'attention', 'change', 'changed', 'changes', 'simple', 'easy', 'framework', 'steps', 'results', 'result',
  'because', 'problem', 'solution', 'fix', 'improve', 'better', 'growth', 'audience', 'viewers', 'engage',
  'first', 'three', 'five', 'ten', 'hundred', 'thousand', 'million', 'percent', 'guarantee', 'promise',
  'caption', 'captions', 'subtitle', 'subtitles', 'viewer', 'watch', 'watching', 'read', 'reading',
  'clip', 'clips', 'video', 'videos', 'edit', 'editing', 'highlight', 'value', 'tip', 'tips', 'step',
  'focus', 'story', 'clear', 'mistake', 'seconds',
];

const HOOK_WORDS = [
  'mistake', 'mistakes', 'secret', 'truth', 'hack', 'trick', 'rule', 'never', 'always', 'actually',
  'wrong', 'stop', 'warning', 'myth', 'nobody', 'everyone', 'everybody', 'viral', 'money', 'free',
  'proof', 'best', 'worst', 'biggest', 'fastest', 'easiest', 'forget', 'forgot', 'hidden', 'scroll',
  'attention', 'everything', 'nothing', 'hook', 'captions', 'viewers', 'watch', 'read', 'first', 'seconds',
];

const HOOK_QUESTION = /^(why|how|what|when|where|who|which|did you|do you|have you|are you|is it|can you|would you|could you|should you)\b/i;
const HOOK_POINTER = /^(here'?s|here is|this is|listen|stop|imagine|picture this|nobody|everyone|most people|most creators|the (biggest|best|worst|one|secret|truth|real|simple|first|last))\b/i;
const HOOK_CONDITION = /^(if you|you(?:'re| are)|when you|every time|nobody tells you|most people)\b/i;
const HOOK_IMPERATIVE = /^(ask|make|show|tell|keep|break|use|start|try|look|imagine|picture|take|give|focus|cut|turn|put|add|write|say|pick|choose|avoid|don't|do)\b/i;
const TOPIC_SHIFT = /^(next|finally|instead|second|third|first|another|now|then|lastly|but here'?s|so here'?s|the (first|second|third|next|last|final)|number (one|two|three)|on top of that|also|and finally)\b/i;

function collapse(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function joinWords(words) {
  return collapse(words.map((w) => String(w.word || w.text || '').trim()).filter(Boolean).join(' '))
    .replace(/\s+([,.;:!?%])/g, '$1')
    .replace(/([(\[])\s+/g, '$1');
}

function uniqueMatches(text, list) {
  const lower = text.toLowerCase();
  const found = new Set();
  for (const word of list) {
    const rx = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (rx.test(lower)) found.add(word);
  }
  return found;
}

function cutAtWord(text, maxChars) {
  const clean = collapse(text);
  if (clean.length <= maxChars) return clean;
  let cut = clean.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > maxChars * 0.55) cut = cut.slice(0, lastSpace);
  return cut.replace(/[\s,;:.\-–—]+$/, '');
}

function sentenceWordCount(s) {
  if (s.words && s.words.length) return s.words.length;
  return collapse(s.text).split(' ').filter(Boolean).length;
}

/** Build sentence-like units from word timestamps (falling back to segments). */
export function buildSentences(transcript) {
  if (!transcript) return [];
  const words = Array.isArray(transcript.words) ? transcript.words : [];
  const sentences = [];

  if (words.length) {
    let current = [];
    const flush = () => {
      if (!current.length) return;
      const text = joinWords(current);
      if (text) {
        sentences.push({
          start: Number(current[0].start) || 0,
          end: Math.max(Number(current[current.length - 1].end) || 0, Number(current[0].start) + 0.1),
          text,
          words: current.map((w) => ({ word: w.word, start: w.start, end: w.end })),
        });
      }
      current = [];
    };

    for (let i = 0; i < words.length; i++) {
      const raw = words[i];
      const token = String(raw.word || '').trim();
      if (!token) continue;
      const w = { word: token, start: Number(raw.start) || 0, end: Number(raw.end) || 0 };
      const prev = current[current.length - 1];
      if (prev && w.start - prev.end > 0.95) flush();
      current.push(w);
      const next = words[i + 1];
      const nextCloses = next && CLOSING_ONLY.test(String(next.word || '').trim()) && (Number(next.start) - w.end) < 0.3;
      const endsSentence = SENTENCE_END.test(w.word) && !nextCloses;
      const chars = current.reduce((n, x) => n + x.word.length, 0);
      if (endsSentence || current.length >= 44 || chars >= 240) flush();
    }
    flush();
  }

  if (!sentences.length && Array.isArray(transcript.segments)) {
    for (const seg of transcript.segments) {
      const text = collapse(seg.text);
      if (!text) continue;
      sentences.push({
        start: Number(seg.start) || 0,
        end: Math.max(Number(seg.end) || 0, (Number(seg.start) || 0) + 0.2),
        text,
        words: text.split(/\s+/).map((word) => ({ word, start: Number(seg.start) || 0, end: Number(seg.end) || 0 })),
      });
    }
  }

  return sentences.filter((s) => s.end > s.start && s.text);
}

function hookScore(firstSentence) {
  const text = firstSentence.text || '';
  const lower = text.toLowerCase();
  let score = 0;
  if (HOOK_QUESTION.test(lower)) score += 9;
  if (HOOK_POINTER.test(lower)) score += 7;
  if (HOOK_CONDITION.test(lower)) score += 5;
  if (HOOK_IMPERATIVE.test(lower)) score += 5;
  if (TOPIC_SHIFT.test(lower) && !HOOK_QUESTION.test(lower) && !HOOK_POINTER.test(lower) && !HOOK_IMPERATIVE.test(lower)) score += 3;
  const hits = uniqueMatches(lower, HOOK_WORDS);
  score += Math.min(9, hits.size * 3);
  if (/\d/.test(lower)) score += 4;
  if (/[!?]/.test(text)) score += 3;
  const len = text.length;
  if (len >= 26 && len <= 115) score += 3;
  else if (len < 16) score -= 3;
  return clamp(score, 0, 26);
}

function waveAverage(waveform, start, end, totalDuration) {
  if (!Array.isArray(waveform) || !waveform.length || !totalDuration) return 0;
  const n = waveform.length;
  const a = clamp(Math.floor((start / totalDuration) * n), 0, n - 1);
  const b = clamp(Math.ceil((end / totalDuration) * n), a + 1, n);
  let sum = 0;
  let count = 0;
  for (let i = a; i < b; i++) {
    sum += Number(waveform[i]) || 0;
    count++;
  }
  return count ? sum / count : 0;
}

function scoreWindow(sentences, i, j, totalDuration, waveform, bounds) {
  const first = sentences[i];
  const last = sentences[j];
  const start = first.start;
  const end = last.end;
  const duration = Math.max(0.1, end - start);
  const text = sentences.slice(i, j + 1).map((s) => s.text).join(' ');
  const lower = text.toLowerCase();
  const wordCount = sentences.slice(i, j + 1).reduce((n, s) => n + sentenceWordCount(s), 0);
  const tags = [];

  // 1. Hook (0-26)
  const hook = hookScore(first);
  if (hook >= 15) tags.push('Strong hook');
  else if (hook >= 9) tags.push('Curious opener');

  // 2. Value / topic signals (0-20)
  const powerHits = uniqueMatches(lower, POWER_WORDS);
  const numberHits = (lower.match(/\b\d+(?:[.,]\d+)?\b/g) || []).length;
  const value = clamp(powerHits.size * 3 + Math.min(6, numberHits * 2), 0, 20);
  if (powerHits.size >= 4) tags.push('High-value topic');

  // 3. Pacing (0-15)
  const density = wordCount / duration;
  let densityScore;
  if (density >= 2.0 && density <= 3.8) {
    densityScore = 15;
    tags.push('Tight pacing');
  } else if ((density >= 1.6 && density < 2.0) || (density > 3.8 && density <= 4.3)) {
    densityScore = 11;
  } else if ((density >= 1.1 && density < 1.6) || (density > 4.3 && density <= 4.8)) {
    densityScore = 6;
  } else densityScore = 2;

  // 4. Completeness (0-15)
  const lastClean = last.text.replace(/[.!?…]+$/, '').trim();
  let completeness = 4;
  if (SENTENCE_END.test(last.text)) completeness += 5;
  else if (/[,;:]$/.test(last.text)) completeness += 1;
  if (lastClean && !FILLER_END.test(lastClean)) completeness += 4;
  if (!FILLER_START.test(first.text)) completeness += 2;
  else completeness -= 2;
  completeness = clamp(completeness, 0, 15);

  // 5. Length fit (0-12)
  const total = totalDuration || 0;
  let lengthScore;
  if (total > 0 && total <= 22 && duration >= total * 0.62) lengthScore = 12;
  else if (duration >= 22 && duration <= 38) {
    lengthScore = 12;
    tags.push('Sweet-spot length');
  } else if (duration >= 18 && duration <= 44) lengthScore = 9;
  else if (duration >= bounds.minDur && duration <= bounds.maxDur) lengthScore = 5;
  else lengthScore = 3;

  // 6. Audio energy (0-10)
  const avgWave = waveAverage(waveform, start, end, total);
  const energy = Math.round(clamp(avgWave * 15, 0, 10));

  // 7. A short, punchy closing line makes a clip feel complete.
  const lastWordCount = last.text.split(/\s+/).filter(Boolean).length;
  const endingHits = uniqueMatches(last.text, [...new Set([...HOOK_WORDS, ...POWER_WORDS])]);
  const endingBonus = lastWordCount <= 9 && endingHits.size > 0 ? 3 : 0;
  if (endingBonus) tags.push('Punchy ending');

  // 8. Penalise windows that straddle a clear topic transition ("Next…", "Finally…").
  let topicShifts = 0;
  for (let k = i + 1; k <= j; k++) {
    if (TOPIC_SHIFT.test(sentences[k].text)) topicShifts++;
  }
  const shiftPenalty = topicShifts * 8;

  const raw = hook + value + densityScore + completeness + lengthScore + energy + endingBonus - shiftPenalty;
  const score = Math.round(clamp(raw, 35, 97));
  return {
    i,
    j,
    start,
    end,
    duration,
    score,
    raw,
    tags,
    avgWave,
    breakdown: { hook, value, pacing: densityScore, completeness, length: lengthScore, energy, topicShifts },
  };
}

/** Development helper: ranked candidates with score breakdowns. */
export function rankCandidates(project) {
  const total = Number(project?.source?.duration) || 0;
  const sentences = buildSentences(project?.transcript);
  const bounds = { minDur: Math.min(13.5, total * 0.74), maxDur: Math.min(50, total * 0.98) };
  const out = [];
  for (let i = 0; i < sentences.length; i++) {
    for (let j = i; j < sentences.length; j++) {
      const dur = sentences[j].end - sentences[i].start;
      if (dur > bounds.maxDur + 0.4 && j > i) break;
      if (dur >= bounds.minDur) {
        const c = scoreWindow(sentences, i, j, total, project.waveform, bounds);
        c.text = sentences.slice(i, j + 1).map((s) => s.text).join(' ');
        out.push(c);
      }
      if (dur > bounds.maxDur) break;
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

export function targetClipCount(duration, requested) {
  if (Number.isFinite(Number(requested)) && Number(requested) > 0) {
    return clamp(Math.round(Number(requested)), 1, 8);
  }
  const total = Number(duration) || 0;
  if (total < 30) return 1;
  return clamp(Math.max(2, Math.round(total / 62)), 2, 6);
}

export function defaultLayoutFor(aspect, source) {
  const target = ASPECTS[aspect]?.width / ASPECTS[aspect]?.height || 9 / 16;
  const sw = Number(source?.width) || 16;
  const sh = Number(source?.height) || 9;
  const srcRatio = sw / sh;
  return Math.abs(srcRatio - target) / target < 0.08 ? 'fill' : 'blur';
}

export function createDefaultClip(project, overrides = {}) {
  const aspect = overrides.aspect || '9:16';
  const preset = Object.prototype.hasOwnProperty.call(CAPTION_PRESETS, overrides.captionPreset)
    ? overrides.captionPreset
    : 'bold-pop';
  return {
    id: newId(8),
    title: 'Untitled clip',
    hook: '',
    start: 0,
    end: Math.min(20, Number(project?.source?.duration) || 20),
    score: null,
    tags: [],
    aspect,
    layout: defaultLayoutFor(aspect, project?.source),
    focusX: 0.5,
    focusY: 0.45,
    zoom: 1,
    captionsOn: true,
    captionPreset: preset,
    wordsPerCaption: CAPTION_PRESETS[preset].defaultWords,
    accent: '#D6FF3F',
    hookOn: false,
    effect: 'none',
    texts: [],
    broll: [],
    source: 'manual',
    export: idleExport(),
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeTitle(sentences, i, j) {
  let text = sentences[i].text;
  if (text.length < 20 && i + 1 <= j) text = `${text} ${sentences[i + 1].text}`;
  text = collapse(text)
    .replace(/^(?:and|so|but|now|okay|ok|well|you know|look|listen)[,:]?\s+/i, '')
    .replace(/^(?:here'?s|here is|this is)\s+/i, '')
    .trim();
  text = text.replace(/[.]+$/, '').replace(/[!?]+$/, '');
  if (text.length > 58) text = cutAtWord(text, 56) + '…';
  if (!text) text = `Highlight ${i + 1}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function makeHook(sentences, i, j) {
  let hook = sentences[i].text;
  if (hook.length < 30 && i + 1 <= j) hook = `${hook} ${sentences[i + 1].text}`;
  if (hook.length > 52) hook = cutAtWord(hook, 50).replace(/[,;:\-–—]+$/, '') + '…';
  return hook;
}

function tagsToRationale(tags, score) {
  const list = [];
  for (const tag of tags) {
    if (!list.includes(tag)) list.push(tag);
  }
  if (!list.length) list.push(score >= 75 ? 'Well-rounded moment' : 'Complete thought');
  return list.slice(0, 3).join(' · ');
}

function fallbackClips(project, count) {
  const total = Math.max(0.5, Number(project?.source?.duration) || 20);
  const n = clamp(count || 1, 1, 5);
  const slice = total / n;
  const clips = [];
  for (let k = 0; k < n; k++) {
    const start = round(k * slice, 2);
    const end = round(Math.min(total, (k + 1) * slice), 2);
    if (end - start < 0.4) continue;
    const base = createDefaultClip(project, {
      title: n === 1 ? project?.name || 'Highlight' : `Highlight ${k + 1}`,
      hook: '',
      hookOn: false,
      start,
      end,
      score: 70,
      tags: ['No speech detected'],
      source: 'auto',
    });
    base.rationale = 'No speech detected · evenly split from your video';
    clips.push(base);
  }
  return clips;
}

/**
 * Pick the most promising short-form moments from a project's transcript.
 * Purely local, deterministic heuristic scoring (hook, value, pacing, energy, length).
 */
export function generateClips(project, options = {}) {
  const total = Number(project?.source?.duration) || 0;
  const count = targetClipCount(total, options.count);
  const sentences = buildSentences(project?.transcript);
  if (total < 0.5) return [];

  if (!sentences.length) return fallbackClips(project, count);

  const bounds = {
    minDur: Math.min(13.5, total * 0.74),
    maxDur: Math.min(50, total * 0.98),
  };
  if (total <= 13) {
    bounds.minDur = Math.max(0.5, Math.min(total * 0.8, sentences[sentences.length - 1].end - sentences[0].start + 0.5));
    bounds.maxDur = total;
  }

  const candidates = [];
  for (let i = 0; i < sentences.length; i++) {
    for (let j = i; j < sentences.length; j++) {
      const dur = sentences[j].end - sentences[i].start;
      if (dur > bounds.maxDur + 0.4 && j > i) break;
      if (dur >= bounds.minDur || (j === i && sentences.length === 1)) {
        const scored = scoreWindow(sentences, i, j, total, project.waveform, bounds);
        if (dur <= bounds.maxDur + 1.5) candidates.push(scored);
      }
      if (dur > bounds.maxDur) break;
    }
  }

  // Edge case: every window was longer than maxDur (e.g. one giant run-on sentence).
  if (!candidates.length) return fallbackClips(project, count);

  const sorted = [...candidates].sort((a, b) => b.score - a.score || a.start - b.start);
  const chosen = [];
  for (const cand of sorted) {
    if (chosen.length >= count) break;
    let tooClose = false;
    for (const picked of chosen) {
      const overlap = Math.max(0, Math.min(cand.end, picked.end) - Math.max(cand.start, picked.start));
      if (overlap > 0.12 * Math.min(cand.duration, picked.duration)) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) chosen.push(cand);
  }

  if (!chosen.length) return fallbackClips(project, count);

  chosen.sort((a, b) => a.start - b.start);

  const clips = chosen.map((cand, idx) => {
    const next = chosen[idx + 1];
    const prev = chosen[idx - 1];
    let start = Math.max(0, sentences[cand.i].start - 0.12);
    const rawEnd = sentences[cand.j].end;
    let end = Math.min(total, rawEnd + 0.32);
    if (next) end = Math.max(rawEnd, Math.min(end, next.start - 0.02));
    if (prev) start = Math.min(start, sentences[cand.i].start);
    if (end - start < 0.5) end = Math.min(total, start + 0.6);
    start = round(start, 2);
    end = round(end, 2);
    return createDefaultClip(project, {
      title: makeTitle(sentences, cand.i, cand.j),
      hook: makeHook(sentences, cand.i, cand.j),
      start,
      end,
      score: cand.score,
      tags: cand.tags,
      rationale: tagsToRationale(cand.tags, cand.score),
      source: 'auto',
    });
  });

  return clips;
}
