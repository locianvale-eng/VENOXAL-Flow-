#!/usr/bin/env node
// Quality report for a FINISHED video so Claude can check it: facts + contact sheets to look at.
//   node scripts/inspect.mjs video.mp4 [outdir] [--every 5] [--cols 4] [--expect 1080x1920] [--strict] [--job job.json]
// C5: also checks the delivery format (H.264 High, yuv420p, 30 fps, AAC 192k 48 kHz, +faststart, -14 LUFS +-1, true peak < -1 dBFS);
// Repeated frames in moving scenes, music on a phone speaker; with --job also licences, effects per second, flags and names cut off (--no-place skips it).
// problems are listed as ERRORS at the end; --strict exits 1 when there are any.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { PHONE_LIMIT_DB, collectAudio, musicUnderSpeech, targetFor } from './lib/audio.mjs';
import { detectSpeech } from './lib/sync.mjs';
import { fileURLToPath } from 'node:url';
import { creditProblems } from './lib/credits.mjs';
import { Library } from './lib/library.mjs';
import { musicReport, sfxReport } from './lib/mixcheck.mjs';
import { flatCells, isDrawn, placesOnPicture, stutter } from './lib/pictureCheck.mjs';

const pos = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(['--every', '--cols', '--expect', '--job'].includes(all[i - 1] ?? '')));
const ERR = [], NOTE = [];
const jobFile = process.argv.includes('--job') ? process.argv[process.argv.indexOf('--job') + 1] : null;
const job = jobFile ? JSON.parse(fs.readFileSync(jobFile, 'utf8')) : null;
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const [video, dir = 'inspect'] = pos;
if (!video) { console.error('usage: inspect.mjs video.mp4 [outdir] [--every 5] [--cols 4]'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video], { encoding: 'utf8' }));
const v = probe.streams.find((s) => s.codec_type === 'video'), a = probe.streams.find((s) => s.codec_type === 'audio');
const dur = Number(probe.format.duration);
const rep = [`file: ${video}`, `duration: ${dur.toFixed(1)}s   size: ${(probe.format.size / 1e6).toFixed(1)} MB`, `video: ${v.codec_name} ${v.width}x${v.height} @ ${eval(v.r_frame_rate).toFixed(2)}fps`];
const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' }).stderr;
if (a) {
  const vol = ff(['-i', video, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const mean = /mean_volume: (-?[\d.]+) dB/.exec(vol)?.[1], max = /max_volume: (-?[\d.]+) dB/.exec(vol)?.[1];
  // silence: an error when music or voice should be playing there, a note when the video simply has no sound at that point
  const silLog = ff(['-i', video, '-af', 'silencedetect=n=-55dB:d=1', '-vn', '-f', 'null', '-']);
  const starts = [...silLog.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1])), ends = [...silLog.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const spans = starts.map((x, i) => [x, ends[i] ?? dur]), entries = job ? collectAudio(job) : [];
  const planned = [...(job?.project?.plannedSilence ?? [])], covered = ([x, y]) => entries.some((e) => e.role === 'music' && (e.start ?? 0) <= x + 0.2 && (e.loop || e.duration == null || (e.start ?? 0) + e.duration >= y - 0.2));
  const sil = spans.map(([x, y]) => `${x.toFixed(1)}-${y.toFixed(1)}s`);
  rep.push(`audio: ${a.codec_name}  mean ${mean} dB  peak ${max} dB${+max >= -0.1 ? '  ⚠ CLIPPING' : ''}${+mean < -28 ? '  ⚠ very quiet' : ''}`, `silence >1s: ${sil.length ? sil.join(', ') : 'none'}`);
  for (const [k, sp] of spans.entries()) { if (planned.some(([x, y]) => x <= sp[0] + 0.3 && y >= sp[1] - 0.3)) continue; (covered(sp) ? ERR : NOTE).push(`silence at ${sil[k]}${covered(sp) ? ' although music should be playing' : ''}`); }
  const voiceFile = entries.find((e) => e.role === 'voice');
  if (voiceFile && fs.existsSync(voiceFile.file)) {
    const off = voiceFile.start ?? 0, speech = detectSpeech(voiceFile.file).segs.map((g) => ({ start: g.start + off, end: g.end + off }));
    const m = musicUnderSpeech(entries, dur, speech, ff, undefined, { phone: true }), exact = entries.some((e) => e.role === 'music' && Number.isFinite(e.level));
    if (m) {
      rep.push(`music under speech: ${m.under} dB below the voice (want 13-22), on a phone speaker ${m.phoneUnder} dB${m.pauseLift != null ? `, rises ${m.pauseLift} dB in pauses` : ''}`);
      if (m.under > 26) ERR.push(`music is ${m.under} dB below the voice: inaudible (want 13-22)`); else if (m.phoneUnder > PHONE_LIMIT_DB) ERR.push(`music is ${m.phoneUnder} dB below the voice on a phone speaker (300 Hz to 8 kHz): it cannot be heard there. Choose a track with more middle and high notes, or a smaller "level"`);
      else if (m.under < 9 && !exact) ERR.push(`music is only ${m.under} dB below the voice: it covers the words (want 13-22)`); else if (m.under < 10 || m.under > 23) NOTE.push(`music is ${m.under} dB below the voice (want 13-22)`);
    }
  }
  const eb = ff(['-i', video, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']);
  const sum = eb.slice(eb.lastIndexOf('Summary:'));
  const lufs = /I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1], tp = /Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1];
  const want = targetFor(entries);   // only music and nobody speaks: softer
  if (lufs) rep.push(`loudness: ${lufs} LUFS integrated (target ${want})${Math.abs(+lufs - want) > 1 ? '  ⚠ off target' : ''}   true peak: ${tp ?? '?'} dBFS${tp && +tp >= -1 ? '  ⚠ not below -1 dBFS' : ''}`);
  if (!lufs) ERR.push('loudness could not be measured'); else if (Math.abs(+lufs - want) > 1) ERR.push(`loudness ${lufs} LUFS (want ${want} +-1)`);
  if (tp && +tp >= -1) ERR.push(`true peak ${tp} dBFS (want < -1)`);
} else { rep.push('audio: ⚠ NONE'); ERR.push('no audio track'); }
{ // delivery format
  const fpsV = eval(v.r_frame_rate), br = Number(a?.bit_rate ?? 0) / 1000;
  const buf = Buffer.alloc(1 << 16); const fd = fs.openSync(video, 'r'); const nb = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
  let off = 0, order = []; while (off + 8 <= nb) { let sz = buf.readUInt32BE(off); const ty = buf.toString('latin1', off + 4, off + 8); order.push(ty); if (sz === 1) sz = Number(buf.readBigUInt64BE(off + 8)); if (sz < 8) break; off += sz; }
  const fast = order.indexOf('moov') >= 0 && (order.indexOf('mdat') < 0 || order.indexOf('moov') < order.indexOf('mdat'));
  const exp = (process.argv.includes('--expect') ? process.argv[process.argv.indexOf('--expect') + 1] : v.height > v.width ? '1080x1920' : '').split('x').map(Number);
  const chk = [
    [v.codec_name === 'h264' && /high/i.test(v.profile ?? ''), `video codec ${v.codec_name} ${v.profile ?? ''} (want H.264 High)`],
    [v.pix_fmt === 'yuv420p', `pixel format ${v.pix_fmt} (want yuv420p)`],
    [Math.abs(fpsV - 30) < 0.01, `frame rate ${fpsV.toFixed(2)} (want 30)`],
    [!exp[0] || (v.width === exp[0] && v.height === exp[1]), `size ${v.width}x${v.height} (want ${exp.join('x')})`],
    [!a || a.codec_name === 'aac', `audio codec ${a?.codec_name} (want AAC)`],
    [!a || Number(a.sample_rate) === 48000, `audio ${a?.sample_rate} Hz (want 48000)`],
    [fast, 'moov atom after mdat (want +faststart)'],
  ];
  for (const [ok, msg] of chk) if (!ok) ERR.push(msg);
  if (a && (br < 170 || br > 210)) NOTE.push(`audio bitrate ${br.toFixed(0)} kb/s (target 192k; the encoder spends less on simple or quiet sound)`);
  rep.push(`format: ${v.codec_name} ${v.profile ?? ''} ${v.pix_fmt} ${v.width}x${v.height} ${fpsV.toFixed(2)}fps, ${a ? `${a.codec_name} ${br.toFixed(0)}k ${a.sample_rate} Hz` : 'no audio'}, faststart ${fast ? 'yes' : 'NO'}`);
}
const cuts = [...ff(['-i', video, '-vf', "select='gt(scene,0.3)',showinfo", '-an', '-f', 'null', '-']).matchAll(/pts_time:([\d.]+)/g)].map((m) => +m[1]);
rep.push(`hard cuts/scene changes: ${cuts.length}${cuts.length ? ' at ' + cuts.slice(0, 30).map((t) => t.toFixed(1)).join(', ') + 's' : ''}`);
const black = [...ff(['-i', video, '-vf', 'blackdetect=d=0.4:pix_th=0.05', '-an', '-f', 'null', '-']).matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => `${m[1]}-${m[2]}s`);
rep.push(`black frames: ${black.length ? '⚠ ' + black.join(', ') : 'none'}`);
if (black.length) ERR.push(`black frames at ${black.join(', ')}`);
{
  // flat/empty patches: 1 frame/2s, 8x8 grid on a 256px-wide grey copy (black space around a globe does not count, see lib/pictureCheck.mjs)
  const w = 256, h = Math.round(256 * v.height / v.width), fsz = w * h, flats = [];
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=0.5,scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 29 }).stdout;
  for (let f = 0; f * fsz + fsz <= raw.length; f++) { const n = flatCells(raw.subarray(f * fsz, (f + 1) * fsz), w, h); if (n) flats.push(`${(f * 2).toFixed(0)}s(${n} cells)`); }
  rep.push(`flat/empty patches (possible missing tiles): ${flats.length ? '⚠ ' + flats.join(', ') : 'none'}`);
}
{
  // loop seam score: how different is last->first compared with a normal frame-to-frame step (ratio ~1 = seamless; >2.5 = visible jump)
  const w = 96, h = Math.max(2, Math.round(96 * v.height / v.width)), fsz = w * h, n = Math.round(dur * eval(v.r_frame_rate));
  const get = (args) => spawnSync('ffmpeg', ['-v', 'error', ...args, '-vf', `scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 }).stdout;
  const head = get(['-i', video, '-frames:v', '4']), tail = get(['-sseof', '-0.25', '-i', video]);
  const fr = (b, i) => b.subarray(i * fsz, (i + 1) * fsz), mad = (a, b) => { let s = 0; for (let i = 0; i < fsz; i++) s += Math.abs(a[i] - b[i]); return s / fsz; };
  const nt = Math.floor(tail.length / fsz);
  if (head.length >= 4 * fsz && nt >= 3) {
    const seam = mad(fr(tail, nt - 1), fr(head, 0)), step = Math.max(0.15, (mad(fr(head, 0), fr(head, 1)) + mad(fr(head, 1), fr(head, 2)) + mad(fr(tail, nt - 2), fr(tail, nt - 1)) + mad(fr(tail, nt - 3), fr(tail, nt - 2))) / 4);
    rep.push(`loop seam score: ${(seam / step).toFixed(2)} (last→first diff ${seam.toFixed(2)} vs normal step ${step.toFixed(2)}; ≤2.5 plays without a visible jump)${seam / step > 2.5 ? '  ⚠ visible jump (render with "loop": true)' : ''}`);
  }
}
{ const st = await stutter(video); rep.push(`repeated frames in moving scenes: ${st.repeated ? `⚠ ${st.repeated} of ${st.moving}` : 'none'}`); ERR.push(...st.errors); }
if (job) {
  const lib = new Library(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'library')); for (const p of creditProblems(job, lib)) ERR.push(`licence: ${p}`);
  const sound = (job.audio ?? []).every((x) => fs.existsSync(x.file)) ? musicReport(job) : null; if (sound) { rep.push(`music: ${sound.info}`); NOTE.push(...sound.warn.filter((w) => !/on a phone speaker/.test(w))); }
  const f = sfxReport(job); if (f) { rep.push(`sound effects: ${f.info}`); NOTE.push(...f.warn); }
  if (!process.argv.includes('--no-place') && isDrawn(job)) try { for (const p of await placesOnPicture(job)) (p.level === 'bad' ? ERR : NOTE).push(p.text); } catch (e) { NOTE.push(`the picture could not be checked for overlaps: ${e.message.split('\n')[0]}`); }
}
const every = opt('every', Math.max(2, Math.ceil(dur / 48))), cols = opt('cols', 4), perSheet = cols * 3;
const stamp = (n) => { const t = n * every; return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
const total = Math.floor(dur / every) + 1;
for (let s = 0, start = 0; start < total; s++, start += perSheet) {
  const out = path.join(dir, `sheet${s + 1}.png`);
  const n = Math.min(perSheet, total - start);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start * every), '-i', video, '-vf', `fps=1/${every},scale=480:-1,tile=${cols}x3:padding=6:color=black`, '-frames:v', '1', out]);
  rep.push(`sheet${s + 1}.png: ${stamp(start)} → ${stamp(start + n - 1)}  (1 frame / ${every}s, ${cols} per row)`);
}
if (NOTE.length) rep.push(`NOTES (${NOTE.length}, no action needed for upload):\n  - ${NOTE.join('\n  - ')}`);
rep.push(ERR.length ? `ERRORS (${ERR.length}):\n  - ${ERR.join('\n  - ')}` : 'ERRORS: 0 (format, loudness, peak, black frames all OK)');
const text = rep.join('\n');
fs.writeFileSync(path.join(dir, 'report.txt'), text + '\n');
console.log(text);
if (process.argv.includes('--strict') && ERR.length) process.exit(1);
