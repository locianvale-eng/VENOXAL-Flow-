// The Python with OpenCV and ONNX Runtime for tracking and cut-outs. Install: node scripts/setup-vision.mjs (part of npm run setup:jobs).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const VISION_REQUIREMENTS = path.resolve(here, '../requirements-vision.txt');
export const VISIONENV = path.join(os.homedir(), '.venoxal/visionenv');
const venvPy = path.join(VISIONENV, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python3');
export const visionPython = (env = process.env) => env.VISION_PYTHON || (fs.existsSync(venvPy) ? venvPy : process.platform === 'win32' ? 'python' : 'python3');
export const hasVision = () => spawnSync(visionPython(), ['-c', 'import cv2, onnxruntime, numpy']).status === 0;

/** Runs one of our Python scripts. A line "ERROR ..." it prints is the message for the person. */
export function runVision(script, args, { timeout = 3600000, quiet = false } = {}) {
  const r = spawnSync(visionPython(), [path.join(here, script), ...args], { encoding: 'utf8', timeout, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'pipe'] });
  if (r.status === 0) return r.stdout;
  const text = `${r.stderr ?? ''}\n${r.error ?? ''}`, said = text.match(/^ERROR (.*)$/m)?.[1];
  if (said) throw new Error(said);
  if (/No module named|ENOENT/.test(text)) throw new Error('OpenCV is not installed; run: node scripts/setup-vision.mjs');
  throw new Error(`${script} failed: ${text.trim().split('\n').filter(Boolean).at(-1) ?? 'no output'}`);
}
/** size of a video or picture as it is shown (a phone video that lies on its side is turned) */
export function videoSize(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json', file], { encoding: 'utf8' }), s = r.status === 0 && JSON.parse(r.stdout).streams?.[0];
  if (!s) throw new Error(`${file} cannot be read as a video`);
  const side = (s.side_data_list ?? []).some((x) => Math.abs(Math.round(Number(x.rotation ?? 0))) % 180 === 90); return side ? { width: s.height, height: s.width } : { width: s.width, height: s.height };
}
