#!/usr/bin/env node
// Quality report for a FINISHED video so Claude can check it: facts + contact sheets to look at.
//   node scripts/inspect.mjs video.mp4 [outdir] [--every 5] [--cols 4]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const pos = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(all[i - 1] ?? '').startsWith('--'));
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const [video, dir = 'inspect'] = pos;
const argv = process.argv.slice(2);
if (!video) { console.error('usage: inspect.mjs video.mp4 [outdir] [--every 5] [--cols 4]'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video], { encoding: 'utf8' }));
const v = probe.streams.find((s) => s.codec_type === 'video'), a = probe.streams.find((s) => s.codec_type === 'audio');
const dur = Number(probe.format.duration);
const rep = [`file: ${video}`, `duration: ${dur.toFixed(1)}s   size: ${(probe.format.size / 1e6).toFixed(1)} MB`, `video: ${v.codec_name} ${v.width}x${v.height} @ ${eval(v.r_frame_rate).toFixed(2)}fps`];
// C5: delivery format check (YouTube Shorts master): H.264 High yuv420p, AAC 48 kHz, faststart, 1080x1920 @ 30 (override with --expect 1080x1920@30)
{
  const ex = (argv.find((x, i) => argv[i - 1] === '--expect') ?? '1080x1920@30').match(/(\d+)x(\d+)@([\d.]+)/), bad = [];
  if (v.codec_name !== 'h264') bad.push(`video codec ${v.codec_name} (want h264)`);
  if (v.profile && v.profile !== 'High') bad.push(`H.264 profile ${v.profile} (want High)`);
  if (v.pix_fmt !== 'yuv420p') bad.push(`pix_fmt ${v.pix_fmt} (want yuv420p)`);
  if (ex && (v.width !== +ex[1] || v.height !== +ex[2])) bad.push(`size ${v.width}x${v.height} (want ${ex[1]}x${ex[2]})`);
  if (ex && Math.abs(eval(v.r_frame_rate) - +ex[3]) > 0.01) bad.push(`fps ${eval(v.r_frame_rate).toFixed(2)} (want ${ex[3]})`);
  if (!a) bad.push('no audio track'); else { if (a.codec_name !== 'aac') bad.push(`audio codec ${a.codec_name} (want aac)`); if (+a.sample_rate !== 48000) bad.push(`audio ${a.sample_rate} Hz (want 48000)`); if (a.bit_rate && +a.bit_rate < 64000) bad.push(`audio bitrate ${Math.round(a.bit_rate / 1000)} kbit/s (want 192 kbit/s AAC)`); if (a.channels && +a.channels < 2) bad.push('audio is mono (want stereo)'); }
  const head = fs.readFileSync(video).subarray(0, 1 << 20), moov = head.indexOf('moov'), mdat = head.indexOf('mdat');
  if (!(moov >= 0 && (mdat < 0 || moov < mdat))) bad.push('moov atom not at the start (no +faststart)');
  var fmtLine = `delivery format: ${bad.length ? '⚠ ' + bad.join('; ') : `OK (h264 ${v.profile ?? ''} ${v.pix_fmt}, aac ${a?.sample_rate} Hz, faststart)`}`;
}
const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' }).stderr;
if (a) {
  const vol = ff(['-i', video, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const mean = /mean_volume: (-?[\d.]+) dB/.exec(vol)?.[1], max = /max_volume: (-?[\d.]+) dB/.exec(vol)?.[1];
  const sil = [...ff(['-i', video, '-af', 'silencedetect=n=-45dB:d=1.5', '-vn', '-f', 'null', '-']).matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map((m) => `${(+m[1]).toFixed(1)}-${(+m[2]).toFixed(1)}s`);
  rep.push(`audio: ${a.codec_name}  mean ${mean} dB  peak ${max} dB${+max >= -0.1 ? '  ⚠ CLIPPING' : ''}${+mean < -28 ? '  ⚠ very quiet' : ''}`, `silence >1.5s: ${sil.length ? sil.join(', ') : 'none'}`);
  const eb = ff(['-i', video, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']);
  const sum = eb.slice(eb.lastIndexOf('Summary:'));
  const lufs = /I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1], tp = /Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1];
  if (lufs) rep.push(`loudness: ${lufs} LUFS integrated (target -14)${Math.abs(+lufs + 14) > 1.5 ? '  ⚠ off target' : ''}   true peak: ${tp ?? '?'} dBFS${tp && +tp > -1 ? '  ⚠ above -1 dBFS' : ''}`);
} else rep.push('audio: ⚠ NONE');
const cuts = [...ff(['-i', video, '-vf', "select='gt(scene,0.3)',showinfo", '-an', '-f', 'null', '-']).matchAll(/pts_time:([\d.]+)/g)].map((m) => +m[1]);
rep.push(`hard cuts/scene changes: ${cuts.length}${cuts.length ? ' at ' + cuts.slice(0, 30).map((t) => t.toFixed(1)).join(', ') + 's' : ''}`);
const black = [...ff(['-i', video, '-vf', 'blackdetect=d=0.4:pix_th=0.05', '-an', '-f', 'null', '-']).matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => `${m[1]}-${m[2]}s`);
rep.push(fmtLine);
rep.push(`black frames: ${black.length ? '⚠ ' + black.join(', ') : 'none'}`);
{
  // flat/empty patch detector: 1 frame/2s, 8x8 grid on a 256px-wide grayscale copy; flag cells with ~zero variance next to textured ones
  const w = 256, h = Math.round(256 * v.height / v.width);
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=0.5,scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 29 }).stdout;
  const fsz = w * h, flats = [];
  for (let f = 0; f * fsz + fsz <= raw.length; f++) {
    const cw = w / 8, ch = h / 8; let flat = 0, rich = 0;
    for (let cy = 0; cy < 8; cy++) for (let cx = 0; cx < 8; cx++) {
      let sm = 0, sq = 0, n = 0;
      for (let y = Math.floor(cy * ch); y < Math.floor((cy + 1) * ch); y++) for (let x = Math.floor(cx * cw); x < Math.floor((cx + 1) * cw); x++) { const p = raw[f * fsz + y * w + x]; sm += p; sq += p * p; n++; }
      const vr = sq / n - (sm / n) ** 2; if (vr < 1.2) flat++; else if (vr > 40) rich++;
    }
    if (flat >= 6 && rich >= 12) flats.push(`${(f * 2).toFixed(0)}s(${flat} cells)`);
  }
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
const every = opt('every', Math.max(2, Math.ceil(dur / 48))), cols = opt('cols', 4), perSheet = cols * 3;
const stamp = (n) => { const t = n * every; return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
const total = Math.floor(dur / every) + 1;
for (let s = 0, start = 0; start < total; s++, start += perSheet) {
  const out = path.join(dir, `sheet${s + 1}.png`);
  const n = Math.min(perSheet, total - start);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(start * every), '-i', video, '-vf', `fps=1/${every},scale=480:-1,tile=${cols}x3:padding=6:color=black`, '-frames:v', '1', out]);
  rep.push(`sheet${s + 1}.png: ${stamp(start)} → ${stamp(start + n - 1)}  (1 frame / ${every}s, ${cols} per row)`);
}
const text = rep.join('\n');
fs.writeFileSync(path.join(dir, 'report.txt'), text + '\n');
console.log(text);
