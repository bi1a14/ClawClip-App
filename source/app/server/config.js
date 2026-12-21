import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.CLAWCLIP_DATA
  ? path.resolve(process.env.CLAWCLIP_DATA)
  : path.join(ROOT_DIR, 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const LIBRARY_DIR = path.join(DATA_DIR, 'library');
export const TMP_DIR = path.join(DATA_DIR, 'tmp');
export const UPLOAD_DIR = path.join(TMP_DIR, 'uploads');
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');
export const CLIENT_DIST = path.join(ROOT_DIR, 'client', 'dist');
export const ASSETS_DIR = path.join(ROOT_DIR, 'assets');
export const DEMO_VIDEO = path.join(ASSETS_DIR, 'demo', 'demo.mp4');

export const DEFAULT_PORT = 4317;

export function ensureDataDirs() {
  for (const dir of [DATA_DIR, MEDIA_DIR, LIBRARY_DIR, TMP_DIR, UPLOAD_DIR, EXPORT_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const BINARIES = {
  ffmpeg: process.env.CLAWCLIP_FFMPEG || 'ffmpeg',
  ffprobe: process.env.CLAWCLIP_FFPROBE || 'ffprobe',
  ytdlp: process.env.CLAWCLIP_YTDLP || 'yt-dlp',
  python: process.env.CLAWCLIP_PYTHON || 'python',
  node: process.execPath,
};
