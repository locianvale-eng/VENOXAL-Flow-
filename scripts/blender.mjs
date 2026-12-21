#!/usr/bin/env node
// Real Blender (bpy) render of a 3D scene spec -> mp4 (or PNG sequence with --alpha). Same spec as the in-app 3D scene ("type":"3d").
//   node scripts/blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 8] [--alpha]
// Needs bpy:  python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy   (or set BLENDER_PYTHON=/path/to/python)
// Slow on CPU (about 11-24 s/frame at 540x960, 4-8 samples + OIDN, 2 cores): use the in-app "3d" type for drafts, Blender for the final hero shot.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preparePlaces } from './lib/place.mjs';
import { tilesDir } from './lib/tiles.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
export function blenderPython() {
  const c = [process.env.BLENDER_PYTHON, path.join(os.homedir(), '.venoxal/bpyenv/bin/python'), 'python3'].filter(Boolean);
  for (const p of c) if (spawnSync(p, ['-c', 'import bpy'], { stdio: 'ignore' }).status === 0) return p;
  throw new Error('bpy not found. Install: python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy  (or set BLENDER_PYTHON)');
}
export function renderBlender(specFile, outFile, o = {}) {
  const py = blenderPython(), fps = o.fps ?? 30;
  // kind "place": resolve bbox + download elevation/satellite tiles here (node has the tile cache + fallbacks), then hand a resolved spec to Blender
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  const [rw, rh] = String(o.res ?? '540x960').split('x').map(Number);
  preparePlaces(spec, console.log, { W: rw, H: rh });
  const resolved = path.join(os.tmpdir(), `bl-spec-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(resolved, JSON.stringify(spec));
  // frames are kept next to the output until the mp4 is written, so an interrupted render resumes (--resume skips finished PNGs)
  const dir = o.framesDir ?? path.resolve(outFile) + '.frames';
  if (!o.resume) fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const args = [path.join(here, 'blender/render3d.py'), resolved, dir, '--fps', String(fps), '--seconds', String(o.seconds ?? 6), '--res', o.res ?? '540x960',
    '--samples', String(o.samples ?? 8), '--engine', o.engine ?? 'cycles', '--tiles', tilesDir, '--cache', path.join(root, 'library/media/blender'),
    '--library', path.join(root, 'library'), '--resume',
    ...(o.threads ? ['--threads', String(o.threads)] : []), ...(o.frames ? ['--frames', o.frames] : []), ...(o.alpha ? ['--alpha'] : [])];
  const r = spawnSync(py, ['-W', 'ignore', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: o.quiet ? 'pipe' : ['ignore', 'pipe', 'pipe'] });
  if (r.stdout) for (const l of r.stdout.split('\n')) if (/^(FRAME|place|WARN|INFO|TIME|\[render3d\])/.test(l)) console.log('  ' + l);
  fs.rmSync(resolved, { force: true });
  if (r.status !== 0 || (!o.frames && !fs.existsSync(path.join(dir, 'f0001.png')))) throw new Error('blender render failed:\n' + ((r.stderr || '') + (r.stdout || '')).slice(-2500));
  if (o.frames) return dir;   // partial range: caller joins later
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  const f = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'f%04d.png'), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', outFile], { encoding: 'utf8' });
  if (f.status !== 0) throw new Error('ffmpeg failed: ' + f.stderr);
  if (!o.keepFrames) fs.rmSync(dir, { recursive: true, force: true });
  return outFile;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--') || false);
  const [spec, out] = pos;
  if (!spec || !out) { console.error('usage: blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 8] [--engine cycles|eevee] [--threads N] [--frames a-b] [--resume] [--keep-frames] [--alpha]'); process.exit(2); }
  renderBlender(spec, out, { seconds: Number(opt('seconds', 6)), fps: Number(opt('fps', 30)), res: opt('res', '540x960'), samples: Number(opt('samples', 8)), alpha: argv.includes('--alpha'),
    engine: opt('engine'), threads: opt('threads') ? Number(opt('threads')) : 0, frames: opt('frames'), resume: argv.includes('--resume'), keepFrames: argv.includes('--keep-frames') });
  console.log('wrote ' + out);
}
