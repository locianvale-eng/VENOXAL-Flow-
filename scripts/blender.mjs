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
  preparePlaces(spec);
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

/** C1: N evenly spaced key frames (default 270x480, 3 spp) -> list of PNG paths in a temp dir. t of frame i = (i / (N-1)) * seconds. */
export function renderKeyFrames(specFile, o = {}) {
  const n = Math.max(2, o.n ?? 5), fps = o.fps ?? 30, seconds = o.seconds ?? 6, total = Math.max(2, Math.round(seconds * fps));
  const idx = Array.from({ length: n }, (_, i) => Math.min(total, Math.max(1, Math.round(1 + (i / (n - 1)) * (total - 1)))));
  const dir = o.framesDir ?? path.join(os.tmpdir(), `bl-keys-${process.pid}-${Date.now()}`);
  renderBlender(specFile, path.join(dir, 'x.mp4'), { ...o, fps, seconds, res: o.res ?? '270x480', samples: o.samples ?? 3, frames: [...new Set(idx)].join(','), framesDir: dir, quiet: o.quiet ?? true });
  return { dir, frames: [...new Set(idx)].map((k) => path.join(dir, `f${String(k).padStart(4, '0')}.png`)), idx };
}
/** C1: key-frame contact sheet (one PNG, frames side by side) */
export function keySheet(specFile, outPng, o = {}) {
  const k = renderKeyFrames(specFile, o);
  const args = ['-y', '-loglevel', 'error', ...k.frames.flatMap((f) => ['-i', f]), '-filter_complex', `hstack=inputs=${k.frames.length}`, outPng];
  const f = spawnSync('ffmpeg', args, { encoding: 'utf8' }); if (f.status !== 0) throw new Error('ffmpeg failed: ' + f.stderr);
  fs.rmSync(k.dir, { recursive: true, force: true }); return outPng;
}
/** C1: fast placeholder video for a Blender scene: 3 key frames at 270x480 cross-faded over the scene length (seconds to render, not minutes) */
export function renderDraft(specFile, outMp4, o = {}) {
  const fps = o.fps ?? 30, seconds = o.seconds ?? 6, n = o.n ?? 3, ov = Math.min(0.8, seconds / (n * 2));
  const k = renderKeyFrames(specFile, { ...o, n, fps, seconds }), d = (seconds + (n - 1) * ov) / n;
  const [w, h] = (o.outRes ?? o.res ?? '540x960').split('x').map(Number);
  const inputs = k.frames.flatMap((f) => ['-loop', '1', '-t', String(d + 0.1), '-i', f]);
  let fc = k.frames.map((_, i) => `[${i}:v]scale=${w}:${h}:flags=bicubic,setsar=1,fps=${fps},format=yuv420p[v${i}]`).join(';'), last = 'v0';
  for (let i = 1; i < k.frames.length; i++) { fc += `;[${last}][v${i}]xfade=transition=fade:duration=${ov}:offset=${(i * (d - ov)).toFixed(3)}[x${i}]`; last = `x${i}`; }
  fs.mkdirSync(path.dirname(path.resolve(outMp4)), { recursive: true });
  const f = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-map', `[${last}]`, '-t', String(seconds), '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', outMp4], { encoding: 'utf8' });
  if (f.status !== 0) throw new Error('ffmpeg failed: ' + f.stderr);
  fs.rmSync(k.dir, { recursive: true, force: true }); return outMp4;
}
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** C1: wait for a background render of `mp4` (lock file `<mp4>.lock` holds the pid). Resolves when the lock is gone. */
export async function waitForBlender(mp4, log = console.log) {
  const lock = mp4 + '.lock'; let shown = false;
  while (fs.existsSync(lock)) {
    const pid = Number(fs.readFileSync(lock, 'utf8')); if (!pid || !pidAlive(pid)) { fs.rmSync(lock, { force: true }); break; }
    if (!shown) { log(`waiting for the background Blender render of ${path.basename(mp4)} (pid ${pid})...`); shown = true; }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), VAL = new Set(['seconds', 'fps', 'res', 'samples', 'engine', 'threads', 'frames', 'keys']);
  const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1]?.startsWith('--') && VAL.has(argv[i - 1].slice(2))));
  const [spec, out] = pos;
  if (!spec || !out) { console.error('usage: blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 8] [--engine cycles|eevee] [--threads N] [--frames a-b] [--resume] [--keep-frames] [--alpha]\n       blender.mjs spec.json sheet.png --keys 5 [--seconds 6]   (5 evenly spaced low-res frames -> one contact sheet)'); process.exit(2); }
  const common = { seconds: Number(opt('seconds', 6)), fps: Number(opt('fps', 30)) };
  if (opt('keys')) { console.log('wrote ' + keySheet(spec, out, { ...common, n: Number(opt('keys')), res: opt('res', '270x480'), samples: Number(opt('samples', 3)) })); process.exit(0); }
  const lock = out + '.lock'; fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(lock, String(process.pid));
  const unlock = () => fs.rmSync(lock, { force: true }); process.on('exit', unlock); process.on('SIGINT', () => process.exit(130)); process.on('SIGTERM', () => process.exit(143));
  renderBlender(spec, out, { ...common, res: opt('res', '540x960'), samples: Number(opt('samples', 8)), alpha: argv.includes('--alpha'),
    engine: opt('engine'), threads: opt('threads') ? Number(opt('threads')) : 0, frames: opt('frames'), resume: argv.includes('--resume'), keepFrames: argv.includes('--keep-frames') });
  console.log('wrote ' + out);
}
