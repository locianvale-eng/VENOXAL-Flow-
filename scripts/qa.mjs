#!/usr/bin/env node
// QA before publishing.   node scripts/qa.mjs job.json [video.mp4] [--shorts]
// Job checks: validation, missing files, library licences, text overlap / off-screen / Shorts safe-zone, scene gaps, cue sanity.
// Video checks (if mp4 given): loudness (LUFS / true peak), hard cuts, black frames, silence, length vs job, first-vs-last frame (loop).
import fs from 'node:fs';
import path from 'node:path';
import { textBoxPx, textZoneProblems } from './lib/safezone.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { jobCredits } from './lib/credits.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), pos = args.filter((a) => !a.startsWith('--'));
const [jobFile, video] = pos;
if (!jobFile) { console.error('usage: qa.mjs job.json [video.mp4] [--shorts]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
const res = job.project.exportSettings?.resolution ?? '1080p', asp = job.project.exportSettings?.aspectRatio ?? '16:9';
const vertical = asp === '9:16' || args.includes('--shorts');
const issues = [], warns = [], info = [];
const bad = (m) => issues.push(m), warn = (m) => warns.push(m);

// ---- job checks ----
const v = spawnSync('node', [path.join(root, 'scripts/validate.mjs'), jobFile], { encoding: 'utf8' });
if (v.status !== 0) bad(`validate: ${(v.stdout + v.stderr).trim().split('\n').slice(0, 4).join(' | ')}`);
const lib = new Library(path.join(root, 'library'));
for (const p of lib.verify()) bad(`library: ${p}`);
for (const a of job.audio ?? []) if (!fs.existsSync(a.file)) bad(`audio file missing: ${a.file}`);
for (const [id, a] of Object.entries(job.assets ?? {})) if (a.src && !/^https?:/.test(a.src) && !fs.existsSync(a.src)) bad(`asset ${id}: file missing ${a.src}`);

const dims = { '720p': 720, '1080p': 1080, '2K': 1440, '4K': 2160 }[res] ?? 1080;
const [aw, ah] = asp.split(':').map(Number);
const H = vertical ? dims * (ah / aw) : dims, W = vertical ? dims : dims * (aw / ah);
const textClips = job.project.tracks.filter((t) => t.type === 'text' && t.visible !== false).flatMap((t) => t.clips.filter((c) => c.textStyle));
const box = (c) => textBoxPx(c.textStyle, W, H);   // same estimate as pack.mjs (scripts/lib/safezone.mjs)
for (const c of textClips) {
  const nm = `"${c.textStyle.content.slice(0, 24)}" @${c.startTime.toFixed(1)}s`;
  for (const p of textZoneProblems(c.textStyle, W, H)) (p === 'off-screen' ? bad : warn)(p === 'off-screen' ? `text off-screen: ${nm}` : `text in Shorts ${p} zone: ${nm}`);
}
// A4: blurry imagery (screen m/px < native/1.5) -- renders a low-res pass of the geo scenes
if (Object.values(job.assets ?? {}).some((a) => a.kind === 'procedural-geo' && (a.spec?.basemap?.source || a.spec?.basemap?.chain)) && !args.includes('--no-res')) {
  const { openJob } = await import('./lib/renderer.mjs'); const { sampleGeoStats, blurRanges, describeRanges } = await import('./lib/resguard.mjs');
  const r = await openJob(JSON.parse(JSON.stringify(job)), { scale: 0.25 }), frames = [];
  const br = blurRanges(await sampleGeoStats(r, 0.5, frames)); await r.close();
  // E3: map texts vs each other and vs the captions on screen at the same time
  const { layoutProblems } = await import('./lib/resguard.mjs');
  const caps = textClips.map((c) => { const b = box(c); return { t0: c.startTime, t1: c.startTime + c.duration, text: c.textStyle.content, x: b.x0 / W, y: b.y0 / H, w: (b.x1 - b.x0) / W, h: (b.y1 - b.y0) / H }; });
  const lp = layoutProblems(frames, caps);
  for (const m of lp.slice(0, 12)) warn(`layout: ${m}`); if (lp.length > 12) warn(`layout: ... ${lp.length - 12} more`);
  if (!lp.length) info.push('map labels / decals / sprite labels: no overlaps with each other or with captions');
  if (br.length) warn(`blurry imagery: ${describeRanges(br)} -- add a sharper source (scripts/imagery.mjs build ...) to the basemap chain, or zoom out`);
  else info.push('imagery resolution OK at every sampled frame');
}
// overlap of simultaneously visible text (karaoke phrase clips never overlap each other by design)
for (let i = 0; i < textClips.length; i++) for (let k = i + 1; k < textClips.length; k++) {
  const a = textClips[i], b = textClips[k];
  if (a.startTime >= b.startTime + b.duration || b.startTime >= a.startTime + a.duration) continue;
  if (Math.min(a.startTime + a.duration, b.startTime + b.duration) - Math.max(a.startTime, b.startTime) < 0.15) continue;
  const A = box(a), B = box(b), ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
  if (ox > 4 && oy > 4) bad(`text overlap: "${a.textStyle.content.slice(0, 20)}" (${a.startTime.toFixed(1)}s) x "${b.textStyle.content.slice(0, 20)}" (${b.startTime.toFixed(1)}s)`);
}
const vt = job.project.tracks.find((t) => t.type === 'video');
const vc = [...(vt?.clips ?? [])].sort((a, b) => a.startTime - b.startTime);
vc.forEach((c, i) => { const prev = vc[i - 1];
  // a scene transition overlaps the clips on purpose: the previous clip runs on under the incoming one for the transition time
  const ov = prev ? prev.startTime + prev.duration - c.startTime : 0, trans = c.trans && c.trans.type !== 'none' ? (c.trans.dur ?? 0.6) : 0;
  if (prev && trans && ov > 0 && ov <= trans + 0.05) { if (c.duration < 0.5) warn(`very short clip (${c.duration.toFixed(2)}s) at ${c.startTime.toFixed(1)}s`); return; }
  if (prev && Math.abs(ov) > 0.05) bad(`gap/overlap between video clips ${i} and ${i + 1} at ${c.startTime.toFixed(2)}s`); if (c.duration < 0.5) warn(`very short clip (${c.duration.toFixed(2)}s) at ${c.startTime.toFixed(1)}s`); });
if (vc.length && Math.abs(vc.at(-1).startTime + vc.at(-1).duration - job.project.duration) > 0.3) warn('last video clip does not reach project end');
if (vertical && job.project.duration > 60) warn(`Short is ${job.project.duration.toFixed(0)}s (>60s: YouTube may not treat it as a Short)`);
const cps = vc.length ? (vc.length - 1) / job.project.duration : 0;
info.push(`duration ${job.project.duration.toFixed(1)}s, ${vc.length} scene(s), ${textClips.length} text clips, ${(job.audio ?? []).length} audio entries, ${cps.toFixed(2)} cuts/s`);
if (cps > 0.25) warn(`many cuts (${cps.toFixed(2)}/s): the reference style uses few cuts and continuous camera moves`);
const cr = jobCredits(job, lib); if (cr.lines.length) info.push(`credits needed in description:\n    ${cr.lines.join('\n    ')}`);
cr.notes.forEach((n) => info.push(`note: ${n}`));

// ---- video checks ----
// E1: --look <reference_dir>: sharpness / colourfulness / flat-area per frame (1 fps) vs reference stills (e.g. GeoGlobeTales frames);
// frames below the reference 25th percentile (flat: above the 75th) are flagged as time ranges + a contact sheet of the worst ones
const lookI = args.indexOf('--look');
if (lookI >= 0 && video) {
  const refDir = args[lookI + 1] && !args[lookI + 1].startsWith('--') ? args[lookI + 1] : null;
  const os = await import('node:os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'look-')), fd = path.join(tmp, 'f'), rd = path.join(tmp, 'r'); fs.mkdirSync(fd); fs.mkdirSync(rd);
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-vf', 'fps=1,scale=540:-2', path.join(fd, 'f%04d.png')]);
  let refArg = refDir;
  if (refDir) for (const f of fs.readdirSync(refDir)) if (/\.(mp4|mov|webm|mkv)$/i.test(f)) { spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(refDir, f), '-vf', 'fps=1,scale=540:-2', path.join(rd, `${f}_%04d.png`)]); refArg = rd; }
  if (refDir && refArg === rd) for (const f of fs.readdirSync(refDir)) if (/\.(png|jpe?g|webp)$/i.test(f)) fs.copyFileSync(path.join(refDir, f), path.join(rd, f));
  const res = spawnSync('python3', [path.join(root, 'scripts/lib/look_metrics.py'), fd, ...(refArg ? [refArg] : [])], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (res.status !== 0) warn('look: metrics failed ' + res.stderr.slice(-200));
  else {
    const m = JSON.parse(res.stdout), R = m.reference ?? { sharpness: { p25: 120 }, colourful: { p25: 18 }, flat: { p75: 0.35 } };   // defaults when no reference stills are given
    const bad = m.frames.map((f, i) => ({ t: i, f, why: [f.sharpness < R.sharpness.p25 && 'soft', f.colourful < R.colourful.p25 && 'dull', f.flat > R.flat.p75 && 'flat'].filter(Boolean) })).filter((x) => x.why.length);
    const ranges = []; for (const b of bad) { const l = ranges.at(-1); if (l && b.t - l.to <= 1 && l.why === b.why.join('+')) l.to = b.t; else ranges.push({ from: b.t, to: b.t, why: b.why.join('+') }); }
    info.push(`look: ${m.frames.length} frames checked against ${m.reference ? `${m.reference.n} reference stills` : 'built-in defaults (pass --look <dir> with reference stills)'}; reference p25 sharpness ${R.sharpness.p25?.toFixed?.(0)}, colourfulness ${R.colourful.p25?.toFixed?.(1)}, flat p75 ${R.flat.p75?.toFixed?.(2)}`);
    for (const r of ranges.slice(0, 10)) warn(`look: ${r.from}-${r.to + 1}s ${r.why} (below the reference 25th percentile)`);
    if (bad.length) {
      const worst = [...bad].sort((a, b) => a.f.sharpness / R.sharpness.p25 + a.f.colourful / R.colourful.p25 - b.f.sharpness / R.sharpness.p25 - b.f.colourful / R.colourful.p25).slice(0, 8);
      const sheet = video.replace(/\.mp4$/i, '') + '.look_worst.png', wd = path.join(tmp, 'w'); fs.mkdirSync(wd);
      worst.sort((a, b) => a.t - b.t).forEach((w, k) => fs.copyFileSync(path.join(fd, w.f.file), path.join(wd, `w${String(k).padStart(2, '0')}.png`)));
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(wd, 'w%02d.png'), '-vf', `tile=${Math.min(4, worst.length)}x${Math.ceil(worst.length / 4)}:padding=4`, '-frames:v', '1', sheet]);
      info.push(`look: worst frames (${worst.map((w) => w.t + 's').join(', ')}) -> ${sheet}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (video) {
  const ff = (a) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...a], { encoding: 'utf8' }).stderr;
  const dur = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], { encoding: 'utf8' }).stdout);
  if (Math.abs(dur - job.project.duration) > 0.6) warn(`video length ${dur.toFixed(1)}s differs from job ${job.project.duration.toFixed(1)}s`);
  const eb = ff(['-i', video, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']);
  const sum = eb.slice(eb.lastIndexOf('Summary:'));
  const I = /I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1], tp = /Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1];
  if (I === undefined) bad('no audio track'); else {
    info.push(`loudness ${I} LUFS, true peak ${tp} dBFS (target -14 LUFS, peak <= -1)`);
    if (Math.abs(+I + 14) > 2) warn(`loudness ${I} LUFS is far from -14`); if (+tp > -0.9) bad(`true peak ${tp} dBFS (clipping risk)`);
  }
  const black = [...ff(['-i', video, '-vf', 'blackdetect=d=0.3:pix_th=0.05', '-an', '-f', 'null', '-']).matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => `${m[1]}-${m[2]}s`);
  if (black.length) bad(`black frames: ${black.join(', ')}`);
  const cuts = [...ff(['-i', video, '-vf', "select='gt(scene,0.4)',showinfo", '-an', '-f', 'null', '-']).matchAll(/pts_time:([\d.]+)/g)].map((m) => +m[1]);
  info.push(`hard cuts detected: ${cuts.length}${cuts.length ? ' at ' + cuts.map((t) => t.toFixed(1)).join(', ') + 's' : ''}`);
  const sil = [...ff(['-i', video, '-af', 'silencedetect=n=-50dB:d=2', '-vn', '-f', 'null', '-']).matchAll(/silence_start: ([\d.]+)/g)].map((m) => (+m[1]).toFixed(1));
  if (sil.length) warn(`silence >2s starting at ${sil.join(', ')}s`);
  // loop check: how different are first and last frame (0 = identical)
  const tmp = fs.mkdtempSync('/tmp/qa-');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-frames:v', '1', '-vf', 'scale=64:-1', `${tmp}/a.png`]);
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-0.1', '-i', video, '-frames:v', '1', '-update', '1', '-vf', 'scale=64:-1', `${tmp}/b.png`]);
  const ps = ff(['-i', `${tmp}/a.png`, '-i', `${tmp}/b.png`, '-lavfi', 'psnr', '-f', 'null', '-']), psnr = /average:([\d.inf]+)/.exec(ps)?.[1];
  info.push(`first vs last frame PSNR ${psnr} dB (>= 30 = seamless loop)`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`QA ${jobFile}${video ? ' + ' + video : ''}`);
info.forEach((x) => console.log('  ·', x));
warns.forEach((x) => console.log('  ⚠', x));
issues.forEach((x) => console.log('  ✖', x));
console.log(issues.length ? `\nFAILED: ${issues.length} problem(s), ${warns.length} warning(s)` : `\nPASSED (${warns.length} warning(s))`);
process.exit(issues.length ? 1 : 0);
