import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { BINARIES } from './config.js';
import { execChecked, trackChild, clamp, tailLines } from './utils.js';

function parseFps(value) {
  if (!value || typeof value !== 'string') return 30;
  const [a, b] = value.split('/').map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return Number(value) || 30;
  const fps = a / b;
  if (!Number.isFinite(fps) || fps <= 0) return 30;
  return Math.round(fps * 1000) / 1000;
}

/** Read video metadata with ffprobe. Throws a friendly error if the file is not a readable video. */
export async function probeVideo(file) {
  let stdout;
  try {
    ({ stdout } = await execChecked(
      BINARIES.ffprobe,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
      { timeout: 60000, maxBuffer: 16 * 1024 * 1024 }
    ));
  } catch (err) {
    if (/Could not find/.test(err.message)) throw err;
    throw new Error('That file could not be read as a video. Try MP4, MOV, WebM or MKV.');
  }
  let data;
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new Error('Could not read video metadata.');
  }
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const video = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic === 1)) || streams.find((s) => s.codec_type === 'video');
  if (!video) throw new Error('No video track was found in that file.');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const format = data.format || {};

  let width = Number(video.width) || 0;
  let height = Number(video.height) || 0;
  let rotation = 0;
  if (video.tags && video.tags.rotate !== undefined) rotation = Number(video.tags.rotate) || 0;
  if (Array.isArray(video.side_data_list)) {
    for (const sd of video.side_data_list) {
      if (sd && sd.rotation !== undefined) rotation = Number(sd.rotation) || rotation;
    }
  }
  if (Math.abs(Math.round(rotation)) % 180 === 90) {
    [width, height] = [height, width];
  }
  if (!width || !height) throw new Error('Could not determine the video dimensions.');

  let duration = Number(format.duration);
  if (!Number.isFinite(duration) || duration <= 0) duration = Number(video.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('Could not determine the video duration.');
  duration = Math.round(duration * 1000) / 1000;

  const fps = parseFps(video.avg_frame_rate && video.avg_frame_rate !== '0/0' ? video.avg_frame_rate : video.r_frame_rate);
  let size = Number(format.size);
  if (!Number.isFinite(size) || size <= 0) {
    try {
      size = fs.statSync(file).size;
    } catch {
      size = 0;
    }
  }

  return {
    duration,
    width,
    height,
    fps: clamp(fps, 1, 240),
    hasVideo: true,
    hasAudio: Boolean(audio),
    videoCodec: video.codec_name || null,
    audioCodec: audio ? audio.codec_name || null : null,
    size,
    bitrate: Number(format.bit_rate) || null,
    rotation,
  };
}

export async function makeThumbnail(source, outFile, duration) {
  const seeks = [];
  const first = clamp(duration * 0.2, 0.15, Math.max(0.15, duration - 0.3));
  seeks.push(first);
  seeks.push(Math.min(0.5, Math.max(0, duration * 0.05)));
  let lastErr = null;
  for (const seek of seeks) {
    try {
      await execChecked(
        BINARIES.ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-ss', seek.toFixed(3),
          '-i', source,
          '-frames:v', '1',
          '-vf', 'scale=720:-2:flags=lanczos',
          '-q:v', '3',
          outFile,
        ],
        { timeout: 60000 }
      );
      if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) return true;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) console.warn('[media] thumbnail failed:', tailLines(lastErr.message, 2));
  return false;
}

export async function extractAudio(source, outWav) {
  await execChecked(
    BINARIES.ffmpeg,
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', source,
      '-vn',
      '-ac', '1',
      '-ar', '16000',
      '-c:a', 'pcm_s16le',
      outWav,
    ],
    { timeout: 20 * 60 * 1000 }
  );
  return outWav;
}

/**
 * Compute a compact waveform (0..1 RMS values) from the audio track.
 * Falls back to an array of zeros when there is no audio or decoding fails.
 */
export function computeWaveform(source, duration, buckets = 360) {
  return new Promise((resolve) => {
    const zero = () => new Array(buckets).fill(0);
    let child;
    try {
      child = spawn(
        BINARIES.ffmpeg,
        ['-hide_banner', '-loglevel', 'error', '-i', source, '-vn', '-ac', '1', '-ar', '4000', '-f', 's16le', 'pipe:1'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
    } catch {
      resolve(zero());
      return;
    }
    trackChild(child);
    const chunks = [];
    let total = 0;
    const maxBytes = 220 * 1024 * 1024;
    child.stdout.on('data', (chunk) => {
      if (total < maxBytes) {
        chunks.push(chunk);
        total += chunk.length;
      }
    });
    const finish = () => {
      try {
        const buf = Buffer.concat(chunks);
        const sampleCount = Math.floor(buf.length / 2);
        if (sampleCount < buckets * 2) {
          resolve(zero());
          return;
        }
        const rms = new Array(buckets).fill(0);
        for (let b = 0; b < buckets; b++) {
          const start = Math.floor((b * sampleCount) / buckets);
          const end = Math.max(start + 1, Math.floor(((b + 1) * sampleCount) / buckets));
          let sumSq = 0;
          for (let i = start; i < end; i++) {
            const v = buf.readInt16LE(i * 2) / 32768;
            sumSq += v * v;
          }
          rms[b] = Math.sqrt(sumSq / (end - start));
        }
        const sorted = [...rms].sort((a, b) => a - b);
        const ref = sorted[Math.floor(buckets * 0.95)] || Math.max(...rms);
        if (!Number.isFinite(ref) || ref < 0.0015) {
          resolve(zero());
          return;
        }
        resolve(rms.map((v) => Math.round(clamp(Math.pow(v / ref, 0.85), 0, 1) * 1000) / 1000));
      } catch {
        resolve(zero());
      }
    };
    child.on('error', () => resolve(zero()));
    child.on('close', finish);
  });
}

export async function validateVideoFile(file) {
  const meta = await probeVideo(file);
  return meta;
}

export function safeMediaPart(value) {
  return String(value).replace(/[^a-zA-Z0-9._-]/g, '_');
}
