// Fast, zero-API frame QA for Blender renders and 3D video clips.
// Catches classic 3D render mistakes: all-black frames (missing lights / occluded camera),
// washed/blown-out frames (extreme exposure), empty uniform frames, and frozen 3D animation.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULTS = {
  width: 96,
  darkMean: 0.025,
  brightMean: 0.96,
  flatStd: 0.025,
  frozenDiff: 0.002,
  minFrozenSec: 1.0,
};

/** Measure per-frame stats from raw RGB24 buffers: { mean, std, diff, blackPct, whitePct }. */
export function measureRgbFrames(frames, w, h) {
  const nPx = w * h;
  if (!nPx || !frames.length) return [];
  const stats = [];
  let prevL = null;

  for (let idx = 0; idx < frames.length; idx++) {
    const rgb = frames[idx];
    const L = new Float32Array(nPx);
    let sum = 0;
    let sq = 0;
    let black = 0;
    let white = 0;
    let diffSum = 0;

    for (let i = 0, j = 0; i < nPx; i++, j += 3) {
      const l = (rgb[j] * 0.299 + rgb[j + 1] * 0.587 + rgb[j + 2] * 0.114) / 255;
      L[i] = l;
      sum += l;
      sq += l * l;
      if (l < 0.02) black++;
      if (l > 0.98) white++;
      if (prevL) diffSum += Math.abs(l - prevL[i]);
    }

    const mean = sum / nPx;
    const std = Math.sqrt(Math.max(0, sq / nPx - mean * mean));
    const diff = prevL ? diffSum / nPx : null;
    stats.push({
      frame: idx + 1,
      mean: +mean.toFixed(4),
      std: +std.toFixed(4),
      diff: diff == null ? null : +diff.toFixed(4),
      blackPct: +(black / nPx).toFixed(3),
      whitePct: +(white / nPx).toFixed(3),
    });
    prevL = L;
  }
  return stats;
}

function groupRuns(indices, fps, minFrames) {
  const groups = [];
  let start = -1;
  let prev = -2;
  for (const i of indices) {
    if (i !== prev + 1) {
      if (start >= 0 && prev - start + 1 >= minFrames) groups.push([start, prev]);
      start = i;
    }
    prev = i;
  }
  if (start >= 0 && prev - start + 1 >= minFrames) groups.push([start, prev]);
  return groups.map(([a, b]) => ({ fromFrame: a + 1, toFrame: b + 1, fromSec: +(a / fps).toFixed(2), toSec: +(b / fps).toFixed(2) }));
}

/** Analyze frame metrics and return { ok, problems, summary }. */
export function diagnoseFrames(stats, { fps = 24, expectMotion = true, ...opts } = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  if (!stats.length) {
    return {
      ok: false,
      problems: [{ kind: 'no-frames', level: 'bad', text: 'No rendered frames found to inspect.' }],
      summary: { frames: 0, bad: 1, notes: 0 },
    };
  }

  const problems = [];
  const darkIdx = [];
  const brightIdx = [];
  const flatIdx = [];
  const frozenIdx = [];

  for (let i = 0; i < stats.length; i++) {
    const s = stats[i];
    if (s.mean < cfg.darkMean && s.std < 0.04) darkIdx.push(i);
    else if (s.mean > cfg.brightMean && s.std < 0.05) brightIdx.push(i);
    else if (s.std < cfg.flatStd) flatIdx.push(i);
    if (expectMotion && i > 0 && s.diff !== null && s.diff < cfg.frozenDiff) frozenIdx.push(i);
  }

  for (const r of groupRuns(darkIdx, fps, 1)) {
    problems.push({
      kind: 'black-frames',
      level: 'bad',
      ...r,
      text: `All-black/unlit frame(s) f${r.fromFrame}-f${r.toFrame}: check world/light energy or camera obstruction.`,
    });
  }
  for (const r of groupRuns(brightIdx, fps, 1)) {
    problems.push({
      kind: 'overexposed-frames',
      level: 'bad',
      ...r,
      text: `Washed-out white frame(s) f${r.fromFrame}-f${r.toFrame}: lower light strength or exposure.`,
    });
  }
  for (const r of groupRuns(flatIdx, fps, Math.max(2, Math.round(fps * 0.5)))) {
    problems.push({
      kind: 'empty-frames',
      level: 'bad',
      ...r,
      text: `Empty/flat frames f${r.fromFrame}-f${r.toFrame}: subject missing from camera frustum.`,
    });
  }
  if (expectMotion && stats.length >= Math.max(3, Math.round(fps * cfg.minFrozenSec))) {
    for (const r of groupRuns(frozenIdx, fps, Math.max(2, Math.round(fps * cfg.minFrozenSec)))) {
      problems.push({
        kind: 'frozen-motion',
        level: 'note',
        ...r,
        text: `Static frames f${r.fromFrame}-f${r.toFrame} (${(r.toSec - r.fromSec).toFixed(1)}s): missing camera/object keyframes.`,
      });
    }
  }

  const bad = problems.filter((p) => p.level === 'bad').length;
  const notes = problems.length - bad;
  return {
    ok: bad === 0,
    problems,
    summary: { frames: stats.length, bad, notes },
  };
}

/** Decode an image/video/frame-pattern via ffmpeg into compact raw RGB24 frames. */
export function decodeRgbStream(input, { width = 96, fps } = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error'];
    const isPattern = /%\d*d/.test(input);
    if (isPattern && fps) args.push('-framerate', String(fps));
    args.push('-i', input);
    const vf = [`scale=${width}:-2:flags=area`];
    if (!isPattern && fps) vf.unshift(`fps=${fps}`);
    args.push('-an', '-sn', '-vf', vf.join(','), '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');

    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim() || `ffmpeg exited ${code}`));
      const raw = Buffer.concat(chunks);
      // Probe height cleanly isn't even needed if square-padded via scale=w:w or inferred,
      // wait: scale=96:-2 may vary height per aspect! Use fixed 96x54 via pad/scale to stay deterministic.
      resolve(raw);
    });
  });
}

/** Decode at fixed thumbnail box w x h so buffer stride is exact. */
export function decodeFixedRgb(input, { width = 96, height = 54, fps } = {}) {
  return new Promise((resolve, reject) => {
    const isPattern = /%\d*d/.test(input);
    const args = ['-v', 'error'];
    if (isPattern && fps) args.push('-framerate', String(fps));
    args.push('-i', input);
    const vf = [];
    if (!isPattern && fps) vf.push(`fps=${fps}`);
    vf.push(`scale=${width}:${height}:flags=area`);
    args.push('-an', '-sn', '-vf', vf.join(','), '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');

    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const frameBytes = width * height * 3;
    const frames = [];
    let carry = Buffer.alloc(0);
    let err = '';
    p.stdout.on('data', (chunk) => {
      let buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      let off = 0;
      while (off + frameBytes <= buf.length) {
        frames.push(buf.subarray(off, off + frameBytes));
        off += frameBytes;
      }
      carry = off < buf.length ? Buffer.from(buf.subarray(off)) : Buffer.alloc(0);
    });
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0 && !frames.length) return reject(new Error(err.trim() || `ffmpeg exited ${code}`));
      resolve({ frames, width, height });
    });
  });
}

/** Resolve target (single PNG, frame directory, or MP4/MOV/MKV) and inspect frames. */
export async function inspectBlenderOutput(target, opts = {}) {
  const full = path.resolve(target);
  if (!fs.existsSync(full)) throw new Error(`Target not found: ${full}`);
  const st = fs.statSync(full);
  let input = full;
  let expectMotion = opts.expectMotion ?? true;

  if (st.isDirectory()) {
    const files = fs.readdirSync(full).filter((f) => /\.(png|jpg|jpeg)$/i.test(f)).sort();
    if (!files.length) throw new Error(`No image frames found in ${full}`);
    const m = /^(.*?)(\d+)(\.\w+)$/.exec(files[0]);
    if (m && files.length > 1) {
      input = path.join(full, `${m[1]}%0${m[2].length}d${m[3]}`);
    } else {
      input = path.join(full, files[0]);
      expectMotion = false;
    }
  } else if (/\.(png|jpe?g)$/i.test(full)) {
    expectMotion = false;
  }

  const width = opts.width ?? 96;
  const height = opts.height ?? 54;
  const fps = opts.fps ?? (expectMotion ? 12 : 1);
  const { frames } = await decodeFixedRgb(input, { width, height, fps: expectMotion ? fps : undefined });
  const stats = measureRgbFrames(frames, width, height);
  return diagnoseFrames(stats, { ...opts, fps, expectMotion });
}
