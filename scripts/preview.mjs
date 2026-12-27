#!/usr/bin/env node
// Lets Claude SEE the video before the slow full render.
//   node scripts/preview.mjs job.json out.png [--at 0,1.5,4] [--grid 12] [--scale 0.35] [--cols 4]
// --safe-guide : draw the YouTube Shorts UI zones (top bar, right buttons, bottom title area) on every frame
// --small f.jpg : also a small copy for Claude to look at (costs about a third of the big one)
// --at   : specific timestamps (seconds)   --grid N : N evenly spaced frames   -> one contact-sheet PNG (Read it to look)
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { emptyEnds, openJob } from './lib/renderer.mjs';
import { smallCopy } from './lib/smallcopy.mjs';
import { SHORTS_ZONES } from './lib/safezone.mjs';

const pos = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] ?? '').startsWith('--'));
const opt = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
/** "guide": the way of the eye as a numbered line; every picture shows the things of its own stretch of time, and the last one before it */
async function drawEyePath(r, dir, times) {
  for (const [i, t] of times.entries()) {
    const from = i ? (times[i - 1] + t) / 2 : -1, to = i < times.length - 1 ? (t + times[i + 1]) / 2 : Infinity, l = r.job.eyePath.filter((p) => p.t >= from && p.t < to && Math.abs(p.t - t) < 4); if (!l.length) continue; const before = r.job.eyePath.filter((p) => p.t < from).at(-1), pts = before && before.scene === l[0].scene && l[0].t - before.t < 5 ? [{ ...before, old: true }, ...l] : l, f = path.join(dir, `f${String(i).padStart(3, '0')}.png`);
    const png = await r.page.evaluate(async ({ src, pts }) => {
      const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'), u = Math.min(c.width, c.height) / 1080; x.drawImage(im, 0, 0); x.lineJoin = x.lineCap = 'round';
      for (const [w, col] of [[14, 'rgba(0,0,0,.6)'], [7, '#39ff14']]) { x.beginPath(); pts.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p.x * c.width, p.y * c.height)); x.lineWidth = w * u; x.strokeStyle = col; x.stroke(); }
      x.font = `800 ${44 * u}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; for (const p of pts) { x.globalAlpha = p.old ? 0.6 : 1; x.beginPath(); x.arc(p.x * c.width, p.y * c.height, 34 * u, 0, 7); x.fillStyle = '#39ff14'; x.fill(); x.lineWidth = 5 * u; x.strokeStyle = '#000'; x.stroke(); x.fillStyle = '#000'; x.fillText(String(p.n), p.x * c.width, p.y * c.height + 2 * u); }
      return c.toDataURL('image/png').split(',')[1];
    }, { src: `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`, pts });
    fs.writeFileSync(f, Buffer.from(png, 'base64'));
  }
}
const [jobFile, out] = pos, small = opt('small');
if (!jobFile || !out) { console.error('usage: preview.mjs job.json out.png [--at 0,1.5] [--grid 12] [--scale 0.35] [--cols 4] [--safe-guide]'); process.exit(2); }
const r = await openJob(JSON.parse(fs.readFileSync(jobFile, 'utf8')), { scale: Number(opt('scale') ?? 0.35) });
const dur = r.info.duration;
const times = opt('at') ? opt('at').split(',').map(Number) : (() => { const n = Number(opt('grid') ?? 8); return Array.from({ length: n }, (_, i) => +(((i + 0.5) * dur) / n).toFixed(2)); })();
const dir = opt('frames') ? path.resolve(opt('frames')) : fs.mkdtempSync(path.join(os.tmpdir(), 'prev-')); fs.mkdirSync(dir, { recursive: true });   // --frames dir: also keep the single pictures
for (const [i, t] of times.entries()) fs.writeFileSync(path.join(dir, `f${String(i).padStart(3, '0')}.png`), await r.frame(Math.min(t, dur - 0.01)));
if (r.job.eyePath?.length && times.length > 1) await drawEyePath(r, dir, times);
const empty = await emptyEnds(r); await r.close();
for (const e of empty) console.warn(`WARNING: ${e}`);
const guide = process.argv.includes('--safe-guide')
  ? SHORTS_ZONES.map((z) => `drawbox=x=iw*${z.x}:y=ih*${z.y}:w=iw*${z.w}:h=ih*${z.h}:color=${z.color}@0.28:t=fill,drawbox=x=iw*${z.x}:y=ih*${z.y}:w=iw*${z.w}:h=ih*${z.h}:color=${z.color}@0.9:t=3`).join(',') : '';
if (guide) for (let i = 0; i < times.length; i++) { const f = path.join(dir, `f${String(i).padStart(3, '0')}.png`); execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-vf', guide, f + '.g.png']); fs.renameSync(f + '.g.png', f); }
if (times.length === 1) fs.copyFileSync(path.join(dir, 'f000.png'), out);
else {
  const cols = Number(opt('cols') ?? Math.min(4, times.length)), rows = Math.ceil(times.length / cols);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(dir, 'f%03d.png'), '-vf', `tile=${cols}x${rows}:padding=6:color=black`, '-frames:v', '1', out]);
}
if (small) smallCopy(out, small);
console.log(`wrote ${out}${small ? ` and ${small}` : ''}\nframes (left→right, top→bottom): ${times.map((t) => t + 's').join('  ')}${r.pageErrors.length ? '\nPAGE ERRORS: ' + r.pageErrors.join('; ') : ''}`);
