// Reference outputs from the JavaScript app for the parity tests.
// Usage: node js_reference.mjs <fixture.json>   -> JSON on stdout
//
// Imports the real app modules (source/app/server/*.js) so the Python port can
// be compared against them field by field.

import fs from 'node:fs';
import { generateClips, rankCandidates, buildSentences, defaultLayoutFor } from '../../app/server/clipfinder.js';
import { buildAssForClip } from '../../app/server/ass.js';

const fixture = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const project = fixture.project || fixture;

const clips = generateClips(project);
const clips3 = generateClips(project, { count: 3 });
const ranked = rankCandidates(project).slice(0, 25);
const sentences = buildSentences(project.transcript);

// ASS variants: the generated clips plus hand-made edge cases.
const handMade = [
  {
    id: 'edge-bold-pop-blur-hook',
    start: 1.0, end: 9.5, aspect: '9:16', layout: 'blur', zoom: 1, focusX: 0.5, focusY: 0.45,
    captionsOn: true, captionPreset: 'bold-pop', wordsPerCaption: 4, accent: '#D6FF3F',
    hook: 'The one mistake almost everyone makes', hookOn: true,
  },
  {
    id: 'edge-clean-169', start: 44.0, end: 58.0, aspect: '16:9', layout: 'fill',
    captionsOn: true, captionPreset: 'clean', wordsPerCaption: 5, accent: '#45E6DF',
    hook: 'Three rules for better captions', hookOn: true,
  },
  {
    id: 'edge-boxed-11', start: 62.0, end: 72.0, aspect: '1:1', layout: 'fit',
    captionsOn: true, captionPreset: 'boxed', wordsPerCaption: 4, accent: '#FF5CA8',
    hook: 'Pacing matters more than edits', hookOn: false,
  },
  {
    id: 'edge-neon', start: 20.0, end: 31.0, aspect: '9:16', layout: 'fill',
    captionsOn: true, captionPreset: 'neon', wordsPerCaption: 3, accent: '#FFD43B',
    hook: 'Why most clips fail in three seconds', hookOn: true,
  },
  {
    id: 'edge-minimal-nocaps', start: 30.0, end: 40.0, aspect: '9:16', layout: 'blur',
    captionsOn: false, captionPreset: 'minimal', wordsPerCaption: 5, accent: '#FFFFFF',
    hook: 'No captions here', hookOn: true,
  },
  {
    id: 'edge-nothing', start: 30.0, end: 40.0, aspect: '9:16', layout: 'blur',
    captionsOn: false, captionPreset: 'bold-pop', wordsPerCaption: 4, accent: '#D6FF3F',
    hook: '', hookOn: false,
  },
  {
    id: 'edge-bad-inputs', start: 5.0, end: 18.0, aspect: 'bogus', layout: 'weird',
    captionsOn: undefined, captionPreset: 'unknown', wordsPerCaption: 9, accent: 'red',
    hook: "don't {break} \\\\ ass / syntax\nwith newline", hookOn: undefined,
  },
  {
    id: 'edge-text-overlays', start: 10.0, end: 20.0, aspect: '9:16', layout: 'fill',
    captionsOn: false, captionPreset: 'bold-pop', wordsPerCaption: 4, accent: '#D6FF3F',
    hook: '', hookOn: false, effect: 'vignette',
    texts: [
      { id: 'aaa', text: 'The hidden truth', start: 0.25, end: 3.5, position: 'center', style: 'title',
        size: 0.06, color: '#FFD43B', bg: '#0B0B10', bgOpacity: 0 },
      { id: 'bbb', text: 'Episode 12', start: 0.5, end: 4.0, position: 'top-center', style: 'kicker',
        size: 0.04, color: '#FFFFFF', bg: '#112233', bgOpacity: 0.45 },
      { id: 'ccc', text: 'Two line\nsubtitle {x}', start: 5, end: 9, position: 'bottom-left', style: 'plain',
        size: 0.055, color: 'bad', bg: 'also bad', bgOpacity: 0.8 },
      { id: 'ddd', text: '   ', start: 1, end: 2, position: 'center', style: 'plain', size: 0.05 },
    ],
  },
  {
    id: 'edge-text-169-blur', start: 30.0, end: 38.0, aspect: '16:9', layout: 'blur',
    captionsOn: true, captionPreset: 'clean', wordsPerCaption: 5, accent: '#45E6DF',
    hook: 'A widescreen lower third', hookOn: true, effect: 'mono',
    texts: [
      { id: 'eee', text: 'Full frame title', start: 0, end: 8, position: 'middle-right', style: 'title',
        size: 0.07, color: '#FFFFFF', bg: '#000000', bgOpacity: 0.25 },
    ],
  },
];

const ass = {};
clips.forEach((clip, index) => {
  ass[`generated-${index}`] = buildAssForClip({ clip, words: project.transcript.words });
});
for (const clip of handMade) {
  const out = buildAssForClip({ clip, words: project.transcript.words });
  ass[clip.id] = out;
}

const layouts = {};
for (const aspect of ['9:16', '1:1', '16:9']) {
  for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080], [640, 480], [1000, 1000]]) {
    layouts[`${aspect}-${w}x${h}`] = defaultLayoutFor(aspect, { width: w, height: h });
  }
}

// Filter graphs (renderer.js isn't importable in isolation, so those are
// checked by rendering; here we only export the selected clip list).
process.stdout.write(
  JSON.stringify({
    clips: clips.map(stripClip),
    clips3: clips3.map(stripClip),
    ranked,
    sentences,
    ass,
    layouts,
    handMade,
    clipCount: clips.length,
  })
);

function stripClip(clip) {
  const { id, createdAt, export: _export, ...rest } = clip;
  return { ...rest, idLength: String(id || '').length };
}
