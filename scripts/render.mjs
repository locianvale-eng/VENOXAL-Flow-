#!/usr/bin/env node
// Headless frame-by-frame render:  node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N] [--scale 0.5]
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { openJob } from './lib/renderer.mjs';

const [jobFile, outFile] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] ?? '').startsWith('--'));
const opt = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : undefined; };
if (!jobFile || !outFile) { console.error('usage: node scripts/render.mjs job.json out.mp4 [--fps N] [--max-seconds N] [--scale 0.5]'); process.exit(2); }

let r;
try { r = await openJob(JSON.parse(fs.readFileSync(jobFile, 'utf8')), { scale: opt('scale') ?? 1 }); } catch (e) { console.error(e.message); process.exit(1); }
const { info, job } = r;
const fps = opt('fps') ?? info.fps;
const duration = Math.min(info.duration, opt('max-seconds') ?? Infinity);
const total = Math.round(duration * fps);
console.log(`rendering ${total} frames ${info.width}x${info.height} @ ${fps}fps -> ${outFile}`);

const args = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-'];
const audio = job.audio ?? [];
audio.forEach((a) => args.push('-i', a.file));
if (audio.length) {
  const parts = audio.map((a, i) => `[${i + 1}:a]adelay=${Math.round((a.start ?? 0) * 1000)}|${Math.round((a.start ?? 0) * 1000)},volume=${a.volume ?? 1}[a${i}]`);
  parts.push(audio.map((_, i) => `[a${i}]`).join('') + `amix=inputs=${audio.length}:normalize=0[aout]`);
  args.push('-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[aout]', '-c:a', 'aac', '-t', String(duration));
}
args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-movflags', '+faststart', outFile);
const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((res) => ff.on('close', res));
for (let i = 0; i < total; i++) {
  if (!ff.stdin.write(await r.frame(i / fps))) await new Promise((res) => ff.stdin.once('drain', res));
  if (i % 60 === 0) console.log(`frame ${i}/${total}`);
}
ff.stdin.end();
const code = await done;
await r.close();
console.log(code === 0 ? `done: ${outFile}` : 'ffmpeg failed');
process.exit(code || (r.pageErrors.length ? 3 : 0));
