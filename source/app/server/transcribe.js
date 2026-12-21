import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BINARIES, ROOT_DIR } from './config.js';
import { runProcess, readJson, tailLines, friendlyError } from './utils.js';

const SCRIPT = path.join(ROOT_DIR, 'scripts', 'transcribe.py');

/**
 * Transcribe a 16k mono wav file using the local faster-whisper worker.
 * @param {string} wavFile
 * @param {string} outJson
 * @param {{model?: string, language?: string, onProgress?: (p: number, text?: string) => void}} options
 */
export async function transcribeAudio(wavFile, outJson, options = {}) {
  const { model = 'small', language = 'auto', onProgress } = options;
  const args = [SCRIPT, wavFile, outJson, '--model', model, '--language', language, '--device', 'auto'];
  let lineBuffer = '';
  let lastText = '';
  const handleChunk = (chunk) => {
    lineBuffer += chunk;
    const lines = lineBuffer.split(/\r?\n/);
    lineBuffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('@@')) continue;
      const space = line.indexOf(' ');
      const kind = space === -1 ? line.slice(2) : line.slice(2, space);
      const payloadText = space === -1 ? '' : line.slice(space + 1);
      if (kind === 'PROGRESS') {
        try {
          const data = JSON.parse(payloadText);
          if (typeof data.text === 'string' && data.text) lastText = data.text;
          if (typeof data.progress === 'number' && onProgress) onProgress(data.progress, data.text || lastText);
        } catch {
          /* ignore malformed progress line */
        }
      } else if (kind === 'INFO') {
        try {
          const data = JSON.parse(payloadText);
          if (data.fallbackFrom) console.warn(`[transcribe] ${data.fallbackFrom} failed, falling back to CPU`);
        } catch {
          /* ignore */
        }
      }
    }
  };

  let result;
  try {
    result = await runProcess(BINARIES.python, args, {
      timeout: Number(process.env.CLAWCLIP_TRANSCRIBE_TIMEOUT_MS) || 2 * 60 * 60 * 1000,
      onStdout: handleChunk,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (err) {
    throw new Error(friendlyError(err));
  }

  if (result.code !== 0) {
    const detail = tailLines(result.stderr || result.stdout, 6);
    if (/No module named|Missing Python packages/i.test(result.stderr || '')) {
      throw new Error('Local transcription needs Python packages. Run: python -m pip install faster-whisper numpy');
    }
    if (/Connection|offline|LocalEntryNotFound|Cannot find the requested files|huggingface|HFValidation|MaxRetry/i.test(result.stderr || '')) {
      throw new Error('The speech model could not be downloaded. Connect to the internet once, or pick a model that is already cached.');
    }
    throw new Error(detail || `Transcription worker exited with code ${result.code}`);
  }

  const data = readJson(outJson, null);
  if (!data) throw new Error('Transcription finished but no transcript was written.');
  const duration = Number(data.duration) || 0;
  const words = (Array.isArray(data.words) ? data.words : [])
    .map((w) => ({
      word: String(w.word || '').trim(),
      start: Math.max(0, Math.min(duration || Infinity, Number(w.start) || 0)),
      end: Math.max(0, Math.min(duration || Infinity, Number(w.end) || 0)),
      prob: Number(w.prob) || 0,
    }))
    .filter((w) => w.word && w.end >= w.start);
  const segments = (Array.isArray(data.segments) ? data.segments : []).map((s) => ({
    start: Number(s.start) || 0,
    end: Number(s.end) || 0,
    text: String(s.text || '').trim(),
  }));
  return {
    language: data.language || 'en',
    languageProbability: Number(data.languageProbability) || 0,
    model: data.model || model,
    device: data.device || 'cpu',
    elapsedSeconds: Number(data.elapsedSeconds) || 0,
    text: String(data.text || ''),
    words,
    segments,
  };
}
