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
export const hasVision = () => spawnSync(visionPython(), ['-c', 'import cv2, onnxruntime, numpy, PIL']).status === 0;

/** Runs one of our Python scripts. A line "ERROR ..." it prints is the message for the person. */
export function runVision(script, args, { timeout = 3600000, quiet = false } = {}) {
  const r = spawnSync(visionPython(), [path.join(here, script), ...args], { encoding: 'utf8', timeout, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'pipe'] });
  if (r.status === 0) return r.stdout;
  const text = `${r.stderr ?? ''}\n${r.error ?? ''}`, said = text.match(/^ERROR (.*)$/m)?.[1];
  if (said) throw new Error(said);
  if (/No module named|ENOENT/.test(text)) throw new Error('OpenCV is not installed; run: node scripts/setup-vision.mjs');
  throw visionError(script, r, text);
}
/** why a script ended without a message of its own, in words */
export function visionError(script, r, text = '') {
  const last = text.replace(/^cut-out: .*$/gm, '').trim().split('\n').filter((l) => l && l !== 'undefined' && l !== 'null').at(-1), err = (m, more) => Object.assign(new Error(`${script} ${m}`), more);
  if (r.error?.code === 'ETIMEDOUT') return err('took too long and was stopped');
  if (r.signal === 'SIGKILL' || r.status === 137 || /MemoryError|bad_alloc|Failed to allocate|Insufficient memory/i.test(text)) return err('was stopped because the memory of the machine ran out. Close other programs, or use a smaller or shorter file', { outOfMemory: true });
  if (r.signal) return err(`was stopped by the system (${r.signal})`);
  return err(`failed: ${last ?? `it ended with code ${r.status} and no message`}`);
}
/** size of a video or picture as it is shown (a phone video that lies on its side is turned) */
export function videoSize(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json', file], { encoding: 'utf8' }), s = r.status === 0 && JSON.parse(r.stdout).streams?.[0];
  if (!s) throw new Error(`${file} cannot be read as a video`);
  const side = (s.side_data_list ?? []).some((x) => Math.abs(Math.round(Number(x.rotation ?? 0))) % 180 === 90); return side ? { width: s.height, height: s.width } : { width: s.width, height: s.height };
}
