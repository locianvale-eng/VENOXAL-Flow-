#!/usr/bin/env node
// Headless frame-by-frame render.
//   node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N] [--scale 0.5]
//        [--blur [N]]                 motion blur on fast camera moves (N = max sub-frames, default 8)
//        [--segment-seconds S]        render in S-second pieces (resumable: finished pieces are kept in out.parts/) then join
//        [--cache]                    scene cache: render each scene to out.cache/<hash>.mp4, rebuild only scenes whose content changed, join with ffmpeg
//        [--no-resume]                with segments: ignore pieces from an earlier run
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { openJob } from './lib/renderer.mjs';
import { buildAudioTwoPass, collectAudio, loopAudioFile } from './lib/audio.mjs';
import { segmentRanges, segmentHash } from './lib/segcache.mjs';

const argv = process.argv.slice(2);
const flagWithValue = new Set(['fps', 'max-seconds', 'scale', 'segment-seconds', 'jobs', 'part']);
const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1]?.startsWith('--') && (flagWithValue.has(argv[i - 1].slice(2)) || (argv[i - 1] === '--blur' && /^\d+$/.test(a)))));
const [jobFile, outFile] = pos;
const opt = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? Number(argv[i + 1]) : undefined; };
if (!jobFile || !outFile) { console.error('usage: node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N] [--scale 0.5] [--blur [N]] [--segment-seconds S]'); process.exit(2); }
const blurIdx = argv.indexOf('--blur');
const blur = blurIdx >= 0 ? (/^\d+$/.test(argv[blurIdx + 1] ?? '') ? Number(argv[blurIdx + 1]) : 8) : 0;

// C1: draft Blender scenes -> make sure the real render exists (wait for a background render, else render it here, resumable)
const jobJson = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
for (const a of Object.values(jobJson.assets ?? {})) {
  if (!a.blender) continue;
  const b = a.blender, { waitForBlender, renderBlender } = await import('./blender.mjs');
  await waitForBlender(b.final);
  if (!fs.existsSync(b.final)) { console.log(`rendering the Blender scene ${a.id} (${b.seconds}s) before encoding...`); renderBlender(b.spec, b.final, { seconds: b.seconds, fps: b.fps, res: b.res, samples: b.samples, resume: true }); }
  if (a.src !== path.resolve(b.final)) a.src = path.resolve(b.final);
}
delete jobJson.draft;
let r;
try { r = await openJob(jobJson, { scale: opt('scale') ?? 1 }); } catch (e) { console.error(e.message); process.exit(1); }
const { info, job } = r;
const fps = opt('fps') ?? info.fps;
const fullDur = Math.min(info.duration, opt('max-seconds') ?? Infinity);
// seamless loop: project.loop (true | seconds | {xfade}) or --loop: the last L s crossfade into the first L s, output is fullDur - L long
const lp = job.project.loop ?? (argv.includes('--loop') ? true : false);
const L = lp ? Math.min(typeof lp === 'number' ? lp : lp === true ? 0.4 : (lp.xfade ?? 0.4), fullDur / 4) : 0;
const duration = fullDur - L;
const total = Math.round(duration * fps);
const segSec = opt('segment-seconds'), useCache = argv.includes('--cache');
console.log(`rendering ${total} frames${L ? ` (seamless loop, ${L}s crossfade)` : ''} ${info.width}x${info.height} @ ${fps}fps -> ${outFile}${blur ? ` (motion blur ≤${blur} samples)` : ''}${segSec ? `, segments of ${segSec}s` : ''}`);

let blurred = 0;
const grab = async (i) => {
  if (L && i / fps < L) { const u = i / fps; return r.frameMix(Math.min(fullDur - 0.01, fullDur - L + u), u, u / L); }
  if (!blur) return r.frame(i / fps);
  const o = await r.frameBlur(i / fps, fps, blur, 0.5); blurred += o.n > 1 ? 1 : 0; return o.png;
};
const VIDEO = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-preset', argv.includes('--best') ? 'slow' : 'veryfast', '-crf', '18', '-g', String(Math.round(fps * 2))];
const runFF = (a) => spawnSync('ffmpeg', a, { encoding: 'utf8' }).stderr;
let audio = argv.includes('--part') ? null : buildAudioTwoPass(collectAudio(job), fullDur, runFF);
if (audio && L) {   // loop: mix the full track to a wav, then crossfade its tail into its head (see loopAudioFile)
  const tmp = outFile.replace(/\.mp4$/i, '') + '.loopmix.wav', mix = tmp + '.full.wav';
  runFF(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=black:s=16x16:d=${fullDur}`, ...audio.inArgs, '-filter_complex', audio.filter, '-map', audio.map, '-c:a', 'pcm_s16le', mix]);
  loopAudioFile(mix, tmp, fullDur, L, runFF); fs.rmSync(mix, { force: true });
  audio = { inArgs: ['-i', tmp], filter: '[1:a]anull[aout]', map: '[aout]' };
}

async function encode(from, to, out, withAudio) {
  const args = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-'];
  if (withAudio && audio) args.push(...audio.inArgs, '-filter_complex', audio.filter, '-map', '0:v', '-map', audio.map, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', String(duration));
  args.push(...VIDEO, '-movflags', '+faststart', out);
  const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res) => ff.on('close', res));
  for (let i = from; i < to; i++) {
    if (!ff.stdin.write(await grab(i))) await new Promise((res) => ff.stdin.once('drain', res));
    if (i % 60 === 0) console.log(`frame ${i}/${total}`);
  }
  ff.stdin.end();
  return done;
}

let code;
// F1: --jobs N renders frame ranges in N parallel processes (each with its own headless browser), then joins them with -c copy + one audio mix.
// --part a-b is the worker mode (frames [a,b), no audio).
const jobsN = Number(opt('jobs') ?? 1), partArg = argv[argv.indexOf('--part') + 1];
if (argv.includes('--part')) {
  const [pa, pb] = partArg.split('-').map(Number);
  code = await encode(pa, Math.min(pb, total), outFile, false);
  await r.close(); process.exit(code ?? 0);
}
if (jobsN > 1 && !useCache) {
  await r.close();
  const dir = outFile.replace(/\.mp4$/i, '') + '.jobs'; fs.mkdirSync(dir, { recursive: true });
  const chunks = Math.max(jobsN, Math.min(jobsN * 3, Math.ceil(total / (fps * 2)))), per = Math.ceil(total / chunks), parts = [], t0 = Date.now();
  const todo = []; for (let k = 0, from = 0; from < total; k++, from += per) { const to = Math.min(total, from + per), f = path.join(dir, `part${String(k).padStart(3, '0')}_${from}-${to}.mp4`); parts.push(f); if (!(fs.existsSync(f) && fs.statSync(f).size > 1000)) todo.push([from, to, f]); }
  console.log(`--jobs ${jobsN}: ${todo.length}/${parts.length} chunks to render`);
  const passArgs = argv.filter((x, i) => !['--jobs', '--part'].includes(x) && !['--jobs', '--part'].includes(argv[i - 1]) && x !== jobFile && x !== outFile && x !== pos[0] && x !== pos[1]);
  let failed = false;
  await new Promise((resolve) => {
    let running = 0, next = 0;
    const launch = () => {
      while (running < jobsN && next < todo.length) {
        const [from, to, f] = todo[next++]; running++;
        const ch = spawn(process.execPath, [fileURLToPath(import.meta.url), pos[0], f + '.tmp.mp4', '--part', `${from}-${to}`, ...passArgs], { stdio: ['ignore', 'ignore', 'inherit'] });
        ch.on('close', (c) => { running--; if (c === 0) fs.renameSync(f + '.tmp.mp4', f); else failed = true; console.log(`chunk ${path.basename(f)} ${c === 0 ? 'done' : 'FAILED'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`); if (next >= todo.length && running === 0) resolve(); else launch(); });
      }
      if (!todo.length) resolve();
    };
    launch();
  });
  if (failed) code = 1;
  else {
    const list = path.join(dir, 'list.txt'); fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`).join('\n'));
    const tail = audio ? [...audio.inArgs, '-filter_complex', audio.filter, '-map', '0:v', '-map', audio.map, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', String(duration), '-movflags', '+faststart', outFile] : ['-c', 'copy', '-movflags', '+faststart', outFile];
    code = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...tail], { stdio: 'inherit' }).status;
    const sec = (Date.now() - t0) / 1000; console.log(`--jobs ${jobsN}: ${total} frames in ${sec.toFixed(1)} s = ${(sec / total).toFixed(3)} s/frame`);
    if (code === 0) fs.rmSync(dir, { recursive: true, force: true });
  }
  if (L) fs.rmSync(outFile.replace(/\.mp4$/i, '') + '.loopmix.wav', { force: true });
  process.exit(code ?? 0);
}
if (useCache) {
  const dir = outFile.replace(/\.mp4$/i, '') + '.cache';
  fs.mkdirSync(dir, { recursive: true });
  const ranges = segmentRanges(job, duration), parts = [], used = new Set();
  const fx = { fps, blur, scale: opt('scale') ?? 1, w: info.width, h: info.height, loop: L };
  const t0 = Date.now(); let built = 0, reused = 0;
  for (const [k, [a, b]] of ranges.entries()) {
    const from = Math.round(a * fps), to = k === ranges.length - 1 ? total : Math.round(b * fps);
    const h = segmentHash(job, a, b, L && a < L ? { ...fx, tail: segmentHash(job, fullDur - L, fullDur, fx) } : fx), file = path.join(dir, `${h}_${from}-${to}.mp4`);
    used.add(path.basename(file)); parts.push(file);
    if (fs.existsSync(file) && fs.statSync(file).size > 1000) { reused++; console.log(`scene ${k + 1}/${ranges.length}: cached (${a.toFixed(1)}-${b.toFixed(1)}s)`); continue; }
    console.log(`scene ${k + 1}/${ranges.length}: rendering ${a.toFixed(1)}-${b.toFixed(1)}s`);
    const c = await encode(from, to, file + '.tmp.mp4', false); if (c !== 0) { code = c; break; }
    fs.renameSync(file + '.tmp.mp4', file); built++;
  }
  if (code === undefined) {
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.mp4') && !used.has(f)) fs.rmSync(path.join(dir, f));   // drop stale scenes
    const list = path.join(dir, 'list.txt');
    fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`).join('\n'));
    const tail = audio
      ? [...audio.inArgs, '-filter_complex', audio.filter, '-map', '0:v', '-map', audio.map, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', String(duration), '-movflags', '+faststart', outFile]
      : ['-c', 'copy', '-movflags', '+faststart', outFile];
    code = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...tail], { stdio: 'inherit' }).status;
    console.log(`scene cache: ${built} rendered, ${reused} reused, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
} else if (!segSec) {
  code = await encode(0, total, outFile, true);
} else {
  const per = Math.max(1, Math.round(segSec * fps)), dir = outFile.replace(/\.mp4$/i, '') + '.parts';
  fs.mkdirSync(dir, { recursive: true });
  const parts = [];
  for (let from = 0, k = 0; from < total; from += per, k++) {
    const to = Math.min(total, from + per), file = path.join(dir, `part${String(k).padStart(3, '0')}_${from}-${to}.mp4`);
    parts.push(file);
    if (!argv.includes('--no-resume') && fs.existsSync(file) && fs.statSync(file).size > 1000) { console.log(`segment ${k}: reuse ${path.basename(file)}`); continue; }
    console.log(`segment ${k}: frames ${from}-${to}`);
    const c = await encode(from, to, file + '.tmp.mp4', false);
    if (c !== 0) { code = c; break; }
    fs.renameSync(file + '.tmp.mp4', file);
  }
  if (code === undefined) {
    const list = path.join(dir, 'list.txt');
    fs.writeFileSync(list, parts.map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`).join('\n'));
    const tail = audio
      ? [...audio.inArgs, '-filter_complex', audio.filter, '-map', '0:v', '-map', audio.map, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', String(duration), '-movflags', '+faststart', outFile]
      : ['-c', 'copy', '-movflags', '+faststart', outFile];
    code = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...tail], { stdio: 'inherit' }).status;
    if (code === 0) fs.rmSync(dir, { recursive: true, force: true });
  }
}
await r.close();
if (L) fs.rmSync(outFile.replace(/\.mp4$/i, '') + '.loopmix.wav', { force: true });
if (blur) console.log(`motion blur applied on ${blurred}/${total} frames`);
console.log(code === 0 ? `done: ${outFile}` : 'ffmpeg failed');
process.exit(code || (r.pageErrors.length ? 3 : 0));
