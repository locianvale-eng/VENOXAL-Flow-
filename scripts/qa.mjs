#!/usr/bin/env node
// QA before publishing.   node scripts/qa.mjs job.json [video.mp4] [--shorts] [--words]
// Job checks: validation, missing files, library licences, text overlap / off-screen / Shorts safe-zone, scene gaps, cue sanity.
// Map and scene pictures: flags or names on each other, cut off by the edge = error (--no-place skips it).
// --words: Whisper on the video must hear the same words as Whisper on the voice alone (needs scripts/setup-whisper.mjs).
// Video checks (if mp4 given): loudness (LUFS / true peak), hard cuts, black frames, silence, length vs job, first-vs-last frame (loop).
import fs from 'node:fs';
import path from 'node:path';
import { textBoxPx, textZoneProblems } from './lib/safezone.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { musicReport, sfxReport, speechCheck } from './lib/mixcheck.mjs';
import { placementProblems } from './lib/look.mjs';
import { openJob } from './lib/renderer.mjs';
import { jobCredits, creditProblems, usedLibraryIds } from './lib/credits.mjs';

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
// what this video uses must be clean (error); the rest of the library is only mentioned
const used = new Set(usedLibraryIds(job, lib)), others = [];
for (const p of creditProblems(job, lib)) bad(`licence: ${p}`);
for (const p of lib.verify()) if (used.has(p.split(': ')[0])) bad(`library: ${p}`); else others.push(p);
if (others.length) warn(`library: ${others.length} item(s) this video does not use have a problem, e.g. ${others[0]} (node scripts/library.mjs verify)`);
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
if (vertical && job.project.duration > 180) warn(`Short is ${job.project.duration.toFixed(0)}s (YouTube Shorts are at most 3 minutes)`);
const cps = vc.length ? (vc.length - 1) / job.project.duration : 0;
info.push(`duration ${job.project.duration.toFixed(1)}s, ${vc.length} scene(s), ${textClips.length} text clips, ${(job.audio ?? []).length} audio entries, ${cps.toFixed(2)} cuts/s`);
if (cps > 0.25) warn(`many cuts (${cps.toFixed(2)}/s): the reference style uses few cuts and continuous camera moves`);
const cr = jobCredits(job, lib); if (cr.lines.length) info.push(`credits needed in description:\n    ${cr.lines.join('\n    ')}`);
cr.notes.forEach((n) => info.push(`note: ${n}`));

{ const m = (job.audio ?? []).every((a) => fs.existsSync(a.file)) ? musicReport(job) : null; if (m) { info.push(m.info); m.warn.forEach(warn); } const f = sfxReport(job); if (f) { info.push(f.info); f.warn.forEach(warn); } }

// ---- what lies on what: flags and names on maps, texts cut off by the edge (twice a second, small pictures; look.mjs does it finer) ----
if (!args.includes('--no-place') && v.status === 0 && Object.values(job.assets ?? {}).some((a) => String(a.kind).startsWith('procedural'))) {
  try {
    const J = await openJob(job, { scale: 0.25 }), dur = job.project.duration, step = dur > 180 ? 1 : 0.5, frames = [];
    try { const times = Array.from({ length: Math.floor((dur - 0.02) / step) + 1 }, (_, k) => +(k * step).toFixed(3)); for (let k = 0; k < times.length; k += 20) frames.push(...(await J.page.evaluate((t) => window.venoxal.look(t), times.slice(k, k + 20)))); } finally { await J.close(); }
    const skip = (t) => vc.some((c, n) => n && t > c.startTime - 0.12 && t < c.startTime + (c.trans && c.trans.type !== 'none' ? c.trans.dur ?? 0.6 : 0) + 0.12);
    for (const p of placementProblems(frames, { step, portrait: H > W, skip })) (p.level === 'bad' ? bad : warn)(`${p.kind} at ${p.t.toFixed(1)}s: ${p.text}`);
  } catch (e) { warn(`the picture could not be checked for overlaps: ${e.message.split('\n')[0]}`); }
}

// ---- video checks ----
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
  if (args.includes('--words')) {   // Whisper hears the voice alone and the finished sound: the same words?
    try { const w = speechCheck(job, video); if (w) { info.push(`words: ${w.words} heard in the voice, ${w.diff.length} heard differently in the video`); if (w.diff.length > Math.max(1, w.words * 0.04)) bad(`the sound covers words: ${w.diff.slice(0, 6).map((d) => `"${d.voice || '-'}" became "${d.mix || '-'}"`).join(', ')}`); } } catch (e) { warn(`words not compared: ${e.message}`); }
  }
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
