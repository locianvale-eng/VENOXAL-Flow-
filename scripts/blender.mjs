#!/usr/bin/env node
// Real Blender (bpy) render of a 3D scene spec -> mp4 (or PNG sequence with --alpha). Same spec as the in-app 3D scene ("type":"3d").
//   node scripts/blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 8] [--alpha]
// Needs bpy:  python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy   (or set BLENDER_PYTHON=/path/to/python)
// Every second frame is rendered and the rest interpolated (--step 1 = all). See docs/job-files.md for measured times.
import './lib/brief.mjs';
import { renderFilm } from './lib/film.mjs';
import fs from 'node:fs';
import os from 'node:os';
import { blenderSpecProblems } from './lib/speccheck.mjs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { preparePlaces } from './lib/place.mjs';
import { prepareWalls } from './lib/wall.mjs';
import { blenderForward, Library, resolveCast } from './lib/library.mjs';
import { tilesDir } from './lib/tiles.mjs';
import { make, smearing } from './lib/between.mjs';
import { learn, learnMore } from './lib/pace.mjs';

/** pixels per frame (at 540 wide) above which a made-up frame smears for sure, so it is rendered at once. Below that the pictures decide (lib/between.mjs) */
const FAST_PX = 36;
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
export function blenderPython() {
  const c = [process.env.BLENDER_PYTHON, path.join(os.homedir(), '.venoxal/bpyenv/bin/python'), 'python3'].filter(Boolean);
  for (const p of c) if (spawnSync(p, ['-c', 'import bpy'], { stdio: 'ignore' }).status === 0) return p;
  throw new Error('bpy not found. Install: python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy  (or set BLENDER_PYTHON)');
}
const ff = (args) => { const f = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' }); if (f.status !== 0) throw new Error('ffmpeg failed: ' + f.stderr); };
/** PNG frames -> mp4. With `picked` only those (and some more) exist: the rest is made from the movement between them, a rendered frame always wins. */
/** up = size of the finished clip ("1080x1920"): scaled up with a sharp filter, and the edges made crisp again */
export function joinFrames(dir, outFile, { fps, total, picked, step = 1, up }) {
  const enc = [...(up ? ['-vf', `scale=${up.replace('x', ':')}:flags=lanczos,unsharp=5:5:0.7:5:5:0`] : []), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', outFile], name = (n) => `f${String(n).padStart(4, '0')}.png`;
  if (!picked) return ff(['-framerate', String(fps), '-i', path.join(dir, 'f%04d.png'), ...enc]);
  const missing = []; for (let n = 1; n <= total; n++) if (!fs.existsSync(path.join(dir, name(n)))) missing.push(n);
  const all = path.join(dir, 'all'), made = path.join(dir, 'made'); for (const d of [all, made]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d); }
  if (missing.length) {
    picked.forEach((n, i) => fs.symlinkSync(path.resolve(dir, name(n)), path.join(made, `k${String(i + 1).padStart(4, '0')}.png`)));
    make(made, step, fps / step, 'f%04d.png', total);
  }
  for (let n = 1; n <= total; n++) { const own = path.join(dir, name(n)), m = path.join(made, name(n)); fs.symlinkSync(path.resolve(fs.existsSync(own) ? own : m), path.join(all, name(n))); }
  ff(['-framerate', String(fps), '-i', path.join(all, 'f%04d.png'), ...enc]);
}
export function renderBlender(specFile, outFile, o = {}) {
  const fps = o.fps ?? 30;
  // kind "place": resolve bbox + download elevation/satellite tiles here (node has the tile cache + fallbacks), then hand a resolved spec to Blender
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
  if (spec.engine === 'film') return renderFilm(spec, specFile, outFile, o);   // film.* scenes: scripts/film, no Blender
  { const bad = blenderSpecProblems(spec); if (bad.length) throw new Error(`the Blender scene has ${bad.length} problem(s):\n- ${bad.join('\n- ')}`); }
  const py = blenderPython();
  const [rw, rh] = String(o.res ?? '540x960').split('x').map(Number);
  { const lib = new Library(path.join(root, 'library')); for (const x of spec.objects ?? []) { const it = x.library && lib.get(x.library); if (it?.pose) x.forward ??= blenderForward(it.pose); } resolveCast(spec, lib, root); }   // movers look where they go
  preparePlaces(spec, console.log, { W: rw, H: rh }); prepareWalls(spec);
  const resolved = path.join(os.tmpdir(), `bl-spec-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(resolved, JSON.stringify(spec));
  // frames are kept next to the output until the mp4 is written, so an interrupted render resumes (--resume skips finished PNGs)
  const dir = o.framesDir ?? path.resolve(outFile) + '.frames';
  if (!o.resume) fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  if (spec.objects?.some((x) => x.kind === 'cut')) spec.interpolate ??= false;   // cut-aways have words in them: letters smear in made-up frames, and their frames are quick
  // B13: every second frame is rendered, the ones between are made from the movement of the picture ("interpolate": false in the spec turns it off)
  const total = Math.max(2, Math.round((o.seconds ?? 6) * fps)), step = o.frames || o.alpha || spec.interpolate === false || fps < 24 ? 1 : (o.step ?? 2);
  const picked = step > 1 ? Array.from({ length: Math.ceil((total - 1) / step) + 1 }, (_, i) => Math.min(total, 1 + i * step)) : null;
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ total: picked?.length ?? total }));   // for the percent in status.mjs
  const argsFor = (frames, fast) => [path.join(here, 'blender/render3d.py'), resolved, dir, '--fps', String(fps), '--seconds', String(o.seconds ?? 6), '--res', o.res ?? '540x960',
    '--samples', String(o.samples ?? 3), '--engine', o.engine ?? 'cycles', '--tiles', tilesDir, '--cache', path.join(root, 'library/media/blender'),
    '--library', path.join(root, 'library'), '--resume',
    ...(o.threads ? ['--threads', String(o.threads)] : []), ...(frames ? ['--frames', frames] : []), ...(fast ? ['--fast-between', String(FAST_PX * rw / 540)] : []), ...(o.alpha ? ['--alpha'] : []), ...(o.trackOnly ? ['--track-only'] : [])];
  const run = (args, want, again = 2) => {
    const have = () => fs.readdirSync(dir).filter((f) => /^f\d+\.png$/.test(f)).length, before = have(), r = spawnSync(process.execPath, [path.join(here, 'lib/blenderwatch.mjs'), String(want), path.join(dir, 'plan.json'), py, '-W', 'ignore', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: o.quiet ? 'pipe' : ['ignore', 'pipe', 'inherit'] });
    if (r.stdout) { const l = r.stdout.split('\n'), frames = l.filter((x) => /^FRAME/.test(x)); for (const x of l) if (/^(WARN|INFO)/.test(x) || (process.env.VENOXAL_VERBOSE && /^(FRAME|place|TIME|\[render3d\])/.test(x))) console.log('  ' + x); if (frames.length > 1 && !o.quiet) console.log(`  ${frames.length} frames rendered`); if (r.status === 0 && !o.alpha) learn(spec, { ...o, res: `${rw}x${rh}` }, frames.slice(1).map((x) => Number(/([\d.]+)s/.exec(x)?.[1])).filter(Boolean)); }
    if (r.status === 75) {   // stuck or stopped: the finished pictures stay, the rest is rendered in a new start
      const said = /^STUCK: .*/m.exec(r.stdout)?.[0] ?? 'STUCK'; if (have() > before) again = 2; if (again > 0) { console.log(`  ${said}. Starting again from the ${have()} finished pictures.`); return run(args, want, again - 1); }
      fs.rmSync(resolved, { force: true }); throw new Error(`the Blender scene was stopped three times at the same place. ${said}. ${have()} pictures are kept: the same command goes on from there.`);
    }
    if (r.status !== 0 || (!o.frames && !o.trackOnly && !fs.existsSync(path.join(dir, 'f0001.png')))) { fs.rmSync(resolved, { force: true }); throw new Error('blender render failed:\n' + ((r.stderr || '') + (r.stdout || '')).slice(-2500)); }
  };
  run(argsFor(o.frames ?? picked?.join(','), !!picked), o.frames ? String(o.frames).split(',').length : picked?.length ?? total);
  { const from = path.join(dir, 'track.json'), to = o.trackFile ?? (o.frames ? null : path.resolve(outFile) + '.track.json'); if (to && fs.existsSync(from)) fs.copyFileSync(from, to); }   // where the named things are in each picture
  if (o.trackOnly) { fs.rmSync(resolved, { force: true }); fs.rmSync(dir, { recursive: true, force: true }); return o.trackFile; }
  // the pictures themselves say where a made-up frame would smear (fast camera, wings, propellers): those are rendered too
  const more = picked ? smearing(dir, picked, { w: 270, h: Math.round(270 * rh / rw / 2) * 2 }) : [];
  if (more.length) { if (!o.quiet) console.log(`  ${more.length} frames between are rendered too: the picture moves too fast there`); run(argsFor(more.join(',') + ',', false), more.length); }
  if (picked) learnMore(spec, fs.readdirSync(dir).filter((f) => /^f\d+\.png$/.test(f)).length, picked.length);
  fs.rmSync(resolved, { force: true });
  if (o.frames) return dir;   // partial range: caller joins later
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  joinFrames(dir, outFile, { fps, total, picked, step, up: o.up });
  if (!o.keepFrames) fs.rmSync(dir, { recursive: true, force: true });
  return outFile;
}
// not awaited here: blenderjobs.mjs imports this file, both would wait for each other
if (process.argv[1] === fileURLToPath(import.meta.url)) void (async () => {
  const argv = process.argv.slice(2), opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--') || false);
  const [spec, out] = pos;
  if (!spec || !out) { console.error('usage: blender.mjs spec.json out.mp4 [--seconds 6] [--fps 30] [--res 540x960] [--samples 8] [--up 1080x1920] [--engine cycles|eevee] [--threads N] [--frames a-b] [--resume] [--keep-frames] [--alpha] [--keys N (out = contact sheet .png)] [--background]'); process.exit(2); }
  const O = { seconds: Number(opt('seconds', 6)), fps: Number(opt('fps', 30)), res: opt('res', '540x960'), samples: Number(opt('samples', 3)), step: opt('step') ? Number(opt('step')) : undefined, up: opt('up'), alpha: argv.includes('--alpha'),
    engine: opt('engine'), threads: opt('threads') ? Number(opt('threads')) : 0, frames: opt('frames'), resume: argv.includes('--resume'), keepFrames: argv.includes('--keep-frames') };
  if (opt('keys')) {   // C1: quick look: N evenly spaced frames, low res, one contact sheet PNG
    const k = Number(opt('keys')), n = Math.round(O.seconds * O.fps), fr = Array.from({ length: k }, (_, i) => Math.max(1, Math.round(1 + (n - 1) * (k === 1 ? 0.8 : i / (k - 1)))));
    const t0 = Date.now(), res = argv.includes('--res') ? O.res : (O.res.split('x')[0] > O.res.split('x')[1] ? '640x360' : '360x640');
    const dir = renderBlender(spec, out, { ...O, res, samples: argv.includes('--samples') ? O.samples : 4, frames: fr.join(','), resume: true });
    const ins = fr.flatMap((f) => ['-i', path.join(dir, `f${String(f).padStart(4, '0')}.png`)]);
    const f = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...ins, '-filter_complex', `${fr.map((_, i) => `[${i}:v]`).join('')}hstack=inputs=${fr.length}`, out], { encoding: 'utf8' });
    if (fr.length === 1) fs.copyFileSync(path.join(dir, `f${String(fr[0]).padStart(4, '0')}.png`), out); else if (f.status !== 0) throw new Error(f.stderr);
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`wrote ${out} (frames ${fr.join(', ')} at ${res}, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  } else if (argv.includes('--background')) {
    const { startBackground } = await import('./lib/blenderjobs.mjs');
    startBackground(spec, path.resolve(out), O);
  } else if (argv.includes('--atomic')) {   // background worker: write <out>.part.mp4, rename when done, drop the lock
    const part = out.replace(/\.mp4$/, '') + '.part.mp4', { takeTurn } = await import('./lib/blenderjobs.mjs');
    try { await takeTurn(path.dirname(path.resolve(out))); renderBlender(spec, part, { ...O, framesDir: path.resolve(out) + '.frames', resume: true }); fs.renameSync(part, out); console.log('wrote ' + out); }
    finally { fs.rmSync(out + '.lock', { force: true }); }
  } else { renderBlender(spec, out, O); console.log('wrote ' + out); }
})().catch((e) => { console.error(e.message); process.exit(1); });
