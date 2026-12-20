/**
 * Looks at sampled frames for visual mistakes: black or blank frames, white
 * flashes, frozen picture and very dark or washed-out stretches.
 * Pure (takes RGBA pixel arrays), so it is unit tested.
 */
import type { TimeRange } from './audioAnalysis';

export interface FrameStats {
  time: number;
  /** 0-255 */
  meanLuma: number;
  /** Standard deviation of luma, 0-255. Low means a flat, single-colour frame. */
  lumaStd: number;
  /** Share of pixels darker than 16. */
  darkShare: number;
  /** Share of pixels brighter than 240. */
  brightShare: number;
  /** Mean absolute luma difference to the previous sampled frame, 0-255 (0 for the first). */
  diffFromPrev: number;
}

/** Small luma thumbnail kept between frames to measure motion. */
export type LumaThumb = Uint8Array;

export function lumaThumb(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, size = 32): LumaThumb {
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / size));
      const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / size));
      const i = (sy * width + sx) * 4;
      out[y * size + x] = (rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19) >> 8;
    }
  }
  return out;
}

export function computeFrameStats(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  time: number,
  prev?: LumaThumb
): { stats: FrameStats; thumb: LumaThumb } {
  const n = width * height;
  let sum = 0;
  let sumSq = 0;
  let dark = 0;
  let bright = 0;
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    const l = (rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19) >> 8;
    sum += l;
    sumSq += l * l;
    if (l < 16) dark++;
    else if (l > 240) bright++;
  }
  const mean = sum / Math.max(1, n);
  const std = Math.sqrt(Math.max(0, sumSq / Math.max(1, n) - mean * mean));
  const thumb = lumaThumb(rgba, width, height);
  let diff = 0;
  if (prev && prev.length === thumb.length) {
    for (let i = 0; i < thumb.length; i++) diff += Math.abs(thumb[i] - prev[i]);
    diff /= thumb.length;
  }
  const r = (v: number) => Number(v.toFixed(2));
  return {
    stats: {
      time: r(time),
      meanLuma: r(mean),
      lumaStd: r(std),
      darkShare: r(dark / Math.max(1, n)),
      brightShare: r(bright / Math.max(1, n)),
      diffFromPrev: r(diff),
    },
    thumb,
  };
}

export interface FrameFindings {
  blackRanges: TimeRange[];
  flatRanges: TimeRange[];
  frozenRanges: TimeRange[];
  flashTimes: number[];
  darkRanges: TimeRange[];
  washedOutRanges: TimeRange[];
}

export interface FrameFindingOptions {
  /** Seconds between samples. */
  step: number;
  /** A frozen stretch must last at least this long. */
  minFrozenSec?: number;
}

/** Groups consecutive flagged samples into time ranges. */
function rangesWhere(frames: FrameStats[], step: number, pred: (f: FrameStats, i: number) => boolean, minLen = 0): TimeRange[] {
  const out: TimeRange[] = [];
  let start: number | null = null;
  frames.forEach((f, i) => {
    if (pred(f, i)) {
      if (start === null) start = f.time;
    } else if (start !== null) {
      out.push({ start, end: f.time });
      start = null;
    }
  });
  if (start !== null) out.push({ start, end: frames[frames.length - 1].time + step });
  return out.filter((r) => r.end - r.start >= minLen - 1e-6).map((r) => ({ start: Number(r.start.toFixed(2)), end: Number(r.end.toFixed(2)) }));
}

export function findFrameIssues(frames: FrameStats[], opts: FrameFindingOptions): FrameFindings {
  const step = opts.step;
  const minFrozen = opts.minFrozenSec ?? 2;
  const isBlack = (f: FrameStats) => (f.meanLuma < 10 && f.darkShare > 0.97) || (f.meanLuma < 24 && f.lumaStd < 6);
  const isFlat = (f: FrameStats) => !isBlack(f) && f.lumaStd < 3;
  // Frozen: picture barely changes between samples (ignores black/flat frames, reported separately).
  const isStill = (f: FrameStats, i: number) => i > 0 && f.diffFromPrev < 0.6 && !isBlack(f) && !isFlat(f);
  const frozenRaw = rangesWhere(frames, step, isStill);
  // A still run starting at sample i means the picture was the same since sample i-1.
  const frozenRanges = frozenRaw
    .map((r) => ({ start: Number(Math.max(0, r.start - step).toFixed(2)), end: r.end }))
    .filter((r) => r.end - r.start >= minFrozen - 1e-6);

  const flashTimes: number[] = [];
  frames.forEach((f, i) => {
    const prev = frames[i - 1];
    const next = frames[i + 1];
    if (!prev || !next) return;
    const jump = f.meanLuma - Math.max(prev.meanLuma, next.meanLuma);
    if (jump > 80 && f.brightShare > 0.5) flashTimes.push(f.time);
  });

  return {
    blackRanges: rangesWhere(frames, step, isBlack),
    flatRanges: rangesWhere(frames, step, isFlat),
    frozenRanges,
    flashTimes,
    darkRanges: rangesWhere(frames, step, (f) => !isBlack(f) && f.meanLuma < 35, 1.5),
    washedOutRanges: rangesWhere(frames, step, (f) => f.meanLuma > 215 && f.lumaStd < 30, 1),
  };
}
