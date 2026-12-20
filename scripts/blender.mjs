#!/usr/bin/env node
// Real Blender (bpy) render of a 3D scene spec -> mp4 (or PNG sequence with --alpha). Same spec as the in-app 3D scene ("type":"3d").
//   node scripts/blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 24] [--alpha]
// Needs bpy:  python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy   (or set BLENDER_PYTHON=/path/to/python)
// Slow on CPU (about 2 s/frame at 360x640, 12 samples): use the in-app "3d" type for drafts, Blender for the final hero shot.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export function blenderPython() {
  const c = [process.env.BLENDER_PYTHON, path.join(os.homedir(), '.venoxal/bpyenv/bin/python'), 'python3'].filter(Boolean);
  for (const p of c) if (spawnSync(p, ['-c', 'import bpy'], { stdio: 'ignore' }).status === 0) return p;
  throw new Error('bpy not found. Install: python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy  (or set BLENDER_PYTHON)');
}
export function renderBlender(specFile, outFile, o = {}) {
  const py = blenderPython(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-')), fps = o.fps ?? 30;
  const args = [path.join(here, 'blender/render3d.py'), specFile, dir, '--fps', String(fps), '--seconds', String(o.seconds ?? 6), '--res', o.res ?? '540x960', '--samples', String(o.samples ?? 24), ...(o.alpha ? ['--alpha'] : [])];
  const r = spawnSync(py, ['-W', 'ignore', ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0 || !fs.existsSync(path.join(dir, 'f0001.png'))) throw new Error('blender render failed:\n' + (r.stderr || r.stdout).slice(-1500));
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  const f = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'f%04d.png'), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', outFile], { encoding: 'utf8' });
  if (f.status !== 0) throw new Error('ffmpeg failed: ' + f.stderr);
  fs.rmSync(dir, { recursive: true, force: true });
  return outFile;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--') || false);
  const [spec, out] = pos;
  if (!spec || !out) { console.error('usage: blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 24] [--alpha]'); process.exit(2); }
  renderBlender(spec, out, { seconds: Number(opt('seconds', 6)), fps: Number(opt('fps', 30)), res: opt('res', '540x960'), samples: Number(opt('samples', 24)), alpha: argv.includes('--alpha') });
  console.log('wrote ' + out);
}
