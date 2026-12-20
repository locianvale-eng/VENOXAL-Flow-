#!/usr/bin/env node
// Lets Claude SEE the video before the slow full render.
//   node scripts/preview.mjs job.json out.png [--at 0,1.5,4] [--grid 12] [--scale 0.35] [--cols 4]
// --at   : specific timestamps (seconds)   --grid N : N evenly spaced frames   -> one contact-sheet PNG (Read it to look)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { openJob } from './lib/renderer.mjs';

const pos = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] ?? '').startsWith('--'));
const opt = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const [jobFile, out] = pos;
if (!jobFile || !out) { console.error('usage: preview.mjs job.json out.png [--at 0,1.5] [--grid 12] [--scale 0.35] [--cols 4]'); process.exit(2); }
const r = await openJob(JSON.parse(fs.readFileSync(jobFile, 'utf8')), { scale: Number(opt('scale') ?? 0.35) });
const dur = r.info.duration;
const times = opt('at') ? opt('at').split(',').map(Number) : (() => { const n = Number(opt('grid') ?? 8); return Array.from({ length: n }, (_, i) => +(((i + 0.5) * dur) / n).toFixed(2)); })();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prev-'));
for (const [i, t] of times.entries()) fs.writeFileSync(path.join(dir, `f${String(i).padStart(3, '0')}.png`), await r.frame(Math.min(t, dur - 0.01)));
await r.close();
if (times.length === 1) fs.copyFileSync(path.join(dir, 'f000.png'), out);
else {
  const cols = Number(opt('cols') ?? Math.min(4, times.length)), rows = Math.ceil(times.length / cols);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(dir, 'f%03d.png'), '-vf', `tile=${cols}x${rows}:padding=6:color=black`, '-frames:v', '1', out]);
}
console.log(`wrote ${out}\nframes (left→right, top→bottom): ${times.map((t) => t + 's').join('  ')}${r.pageErrors.length ? '\nPAGE ERRORS: ' + r.pageErrors.join('; ') : ''}`);
