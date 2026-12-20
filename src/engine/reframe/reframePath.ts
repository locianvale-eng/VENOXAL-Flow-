/**
 * Auto reframe, the pure part: turns where the subject is in each sampled
 * frame (a face from MediaPipe, or where things move) into a smooth virtual
 * camera that keeps the subject in a narrower frame (9:16 or 1:1), written as
 * ordinary clip keyframes so the editor, preview and export all use it.
 *
 * Coordinates: subject boxes are 0-1 of the source picture. Keyframe x/y are
 * % of the canvas, as the compositor reads them (see renderVisualClip).
 */
import type { KeyframeTransform } from '../../types/studio';

export interface SubjectBox {
  /** Centre, 0-1 of the source width / height. */
  cx: number;
  cy: number;
  /** Size, 0-1 of the source width / height. */
  w: number;
  h: number;
  /** 0-1. */
  score: number;
}

export type SubjectSource = 'face' | 'motion' | 'none';

export interface SubjectSample {
  /** Seconds from the clip start on the timeline. */
  t: number;
  box: SubjectBox | null;
  source: SubjectSource;
}

export interface ReframeOptions {
  /** 0 (follows every move) to 1 (very calm). Default 0.6. */
  smoothness?: number;
  /** Extra zoom, 1 = none (fill the frame only). 1-2. */
  zoom?: number;
  /** Where the subject's centre should sit vertically, 0-1 of the frame. Faces look best a little above the middle. Default 0.42 for faces, 0.5 otherwise. */
  targetY?: number;
  /** The camera holds still while the subject stays within this share of the frame around the centre. Default 0.12. */
  deadZone?: number;
  /** Seconds between written keyframes at most (fewer are kept when the camera is still). Default 0.5. */
  keyframeEvery?: number;
}

export interface FitGeometry {
  /** Size of the media when drawn to cover the canvas, in canvas widths / heights. */
  drawW: number;
  drawH: number;
}

/** How big the media is drawn to cover the canvas (same rule as drawFittedMedia), relative to the canvas. */
export function coverFit(srcW: number, srcH: number, canvasW: number, canvasH: number): FitGeometry {
  const mediaRatio = srcW / Math.max(1, srcH);
  const canvasRatio = canvasW / Math.max(1, canvasH);
  if (mediaRatio > canvasRatio) return { drawW: mediaRatio / canvasRatio, drawH: 1 };
  return { drawW: 1, drawH: canvasRatio / mediaRatio };
}

/**
 * Keyframe offset (% of the canvas) that puts source point (cx, cy) at
 * (targetX, targetY) of the frame, at a zoom, without showing the canvas edge.
 */
export function offsetFor(
  fit: FitGeometry,
  cx: number,
  cy: number,
  zoom: number,
  targetX = 0.5,
  targetY = 0.5
): { x: number; y: number } {
  const s = Math.max(1, zoom);
  // Position on the canvas (in canvas units, 0.5 = centre) after the transform:
  //   X = 0.5 + xoff + s * drawW * (cx - 0.5)
  let xoff = targetX - 0.5 - s * fit.drawW * (cx - 0.5);
  let yoff = targetY - 0.5 - s * fit.drawH * (cy - 0.5);
  const maxX = Math.max(0, (s * fit.drawW - 1) / 2);
  const maxY = Math.max(0, (s * fit.drawH - 1) / 2);
  xoff = Math.max(-maxX, Math.min(maxX, xoff));
  yoff = Math.max(-maxY, Math.min(maxY, yoff));
  return { x: round2(xoff * 100), y: round2(yoff * 100) };
}

/** Where source point (cx, cy) ends up in the output frame (0-1) for an offset in %. */
export function projectPoint(fit: FitGeometry, cx: number, cy: number, zoom: number, x: number, y: number) {
  const s = Math.max(1, zoom);
  return {
    X: 0.5 + x / 100 + s * fit.drawW * (cx - 0.5),
    Y: 0.5 + y / 100 + s * fit.drawH * (cy - 0.5),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * Fills frames with no subject: holds the last one seen (or the next one, at
 * the start), and the centre when nothing was found at all.
 */
export function fillGaps(samples: SubjectSample[]): { t: number; cx: number; cy: number; size: number; found: boolean }[] {
  const firstFound = samples.find((s) => s.box);
  let last = firstFound?.box ?? { cx: 0.5, cy: 0.5, w: 0, h: 0, score: 0 };
  return samples.map((s) => {
    if (s.box) last = s.box;
    return { t: s.t, cx: clamp01(last.cx), cy: clamp01(last.cy), size: Math.max(last.w, last.h), found: !!s.box };
  });
}

/**
 * Smooth camera path. A dead zone ignores small moves (no jitter on a
 * talking head), then a two-way exponential smoother removes lag and bumps.
 */
export function smoothPath(
  points: { t: number; cx: number; cy: number }[],
  smoothness = 0.6,
  deadZone = 0.04,
  deadZoneY = deadZone
): { t: number; cx: number; cy: number }[] {
  if (points.length === 0) return [];
  // 1. Dead zone: the camera target only moves when the subject leaves it.
  const held: { t: number; cx: number; cy: number }[] = [];
  let cam = { cx: points[0].cx, cy: points[0].cy };
  for (const p of points) {
    const dx = p.cx - cam.cx;
    const dy = p.cy - cam.cy;
    if (Math.abs(dx) > deadZone / 2) cam = { ...cam, cx: p.cx - Math.sign(dx) * (deadZone / 2) };
    if (Math.abs(dy) > deadZoneY / 2) cam = { ...cam, cy: p.cy - Math.sign(dy) * (deadZoneY / 2) };
    held.push({ t: p.t, ...cam });
  }
  // 2. Forward and backward exponential smoothing, averaged (zero lag).
  const s = Math.max(0, Math.min(0.97, smoothness));
  if (s === 0) return held;
  const run = (arr: typeof held) => {
    const out: typeof held = [];
    let prev = arr[0];
    for (let i = 0; i < arr.length; i++) {
      const dt = i === 0 ? 0 : Math.max(0.001, Math.abs(arr[i].t - arr[i - 1].t));
      // Smoothness is per 0.25 s of video, so the feel does not depend on the sample rate.
      const k = i === 0 ? 1 : 1 - Math.pow(s, dt / 0.25);
      prev = { t: arr[i].t, cx: prev.cx + (arr[i].cx - prev.cx) * k, cy: prev.cy + (arr[i].cy - prev.cy) * k };
      out.push(prev);
    }
    return out;
  };
  const fwd = run(held);
  const bwd = run([...held].reverse()).reverse();
  return held.map((p, i) => ({ t: p.t, cx: (fwd[i].cx + bwd[i].cx) / 2, cy: (fwd[i].cy + bwd[i].cy) / 2 }));
}

/** Drops keyframes the camera would reach anyway (straight-line in between), keeping at most one per `every` s when moving. */
export function simplifyKeyframes(frames: { t: number; x: number; y: number }[], tolerance = 0.4, every = 0.5) {
  if (frames.length <= 2) return frames;
  const keep: typeof frames = [frames[0]];
  for (let i = 1; i < frames.length - 1; i++) {
    const a = keep[keep.length - 1];
    const b = frames[i + 1];
    const p = frames[i];
    const span = b.t - a.t || 1;
    const k = (p.t - a.t) / span;
    const ix = a.x + (b.x - a.x) * k;
    const iy = a.y + (b.y - a.y) * k;
    const off = Math.hypot(p.x - ix, p.y - iy);
    if (off > tolerance && p.t - a.t >= every * 0.5) keep.push(p);
    else if (p.t - a.t >= every * 4 && off > tolerance / 4) keep.push(p);
  }
  keep.push(frames[frames.length - 1]);
  return keep;
}

export interface ReframePlan {
  keyframes: KeyframeTransform[];
  /** Share of sampled frames where a subject was found, 0-1. */
  found: number;
  source: SubjectSource;
  /** Share of sampled frames where the subject's centre stays inside the middle 80 % of the new frame. */
  inFrame: number;
  /** Largest camera move between two samples, % of the frame per second. */
  maxSpeed: number;
  zoom: number;
}

/** Plans the camera for one clip. */
export function planReframe(
  samples: SubjectSample[],
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  opts: ReframeOptions = {},
  idPrefix = 'kf_rf'
): ReframePlan {
  const fit = coverFit(srcW, srcH, canvasW, canvasH);
  const zoom = Math.max(1, Math.min(2, opts.zoom ?? 1));
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  const faces = sorted.filter((s) => s.source === 'face' && s.box).length;
  const motion = sorted.filter((s) => s.source === 'motion' && s.box).length;
  const source: SubjectSource = faces > 0 && faces >= motion ? 'face' : motion > 0 ? 'motion' : 'none';
  const targetY = opts.targetY ?? (source === 'face' ? 0.42 : 0.5);
  const filled = fillGaps(sorted);
  // The dead zone is a share of the NEW frame; in source units that is smaller on a tight crop.
  const dz = opts.deadZone ?? 0.12;
  const smooth = smoothPath(filled, opts.smoothness ?? 0.6, dz / (zoom * fit.drawW), dz / (zoom * fit.drawH));

  const raw = smooth.map((p) => ({ t: p.t, ...offsetFor(fit, p.cx, p.cy, zoom, 0.5, targetY) }));
  const simplified = simplifyKeyframes(raw, 0.4, opts.keyframeEvery ?? 0.5);
  const keyframes: KeyframeTransform[] = simplified.map((k, i) => ({
    id: `${idPrefix}_${i}`,
    time: round2(Math.max(0, k.t)),
    x: k.x,
    y: k.y,
    scale: zoom,
    rotation: 0,
    opacity: 1,
    ease: 'linear' as const,
  }));

  // Self-check: where does the real subject land in the new frame?
  let inside = 0;
  let checked = 0;
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i].box;
    if (!b) continue;
    checked++;
    const P = projectPoint(fit, b.cx, b.cy, zoom, raw[i].x, raw[i].y);
    if (P.X >= 0.1 && P.X <= 0.9 && P.Y >= 0.1 && P.Y <= 0.9) inside++;
  }
  let maxSpeed = 0;
  for (let i = 1; i < raw.length; i++) {
    const dt = raw[i].t - raw[i - 1].t;
    if (dt <= 0) continue;
    maxSpeed = Math.max(maxSpeed, Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y) / dt);
  }
  return {
    keyframes,
    found: sorted.length ? (faces + motion) / sorted.length : 0,
    source,
    inFrame: checked ? inside / checked : 1,
    maxSpeed: round2(maxSpeed),
    zoom,
  };
}

/**
 * Picks the subject among detected faces: the biggest, most confident one,
 * preferring the one closest to the last subject so the camera does not jump
 * between people.
 */
export function pickPrimary(boxes: SubjectBox[], previous: SubjectBox | null): SubjectBox | null {
  if (boxes.length === 0) return null;
  let best: SubjectBox | null = null;
  let bestScore = -Infinity;
  for (const b of boxes) {
    let s = b.score * Math.sqrt(b.w * b.h);
    if (previous) s -= Math.hypot(b.cx - previous.cx, b.cy - previous.cy) * 0.5;
    if (s > bestScore) {
      bestScore = s;
      best = b;
    }
  }
  return best;
}

/**
 * Where things move between two small grayscale frames (fallback when there
 * is no face): the centre of the strongest change, weighted toward edges,
 * or null when the picture is still.
 */
export function motionCentroid(prev: Uint8Array, cur: Uint8Array, w: number, h: number, threshold = 18): SubjectBox | null {
  let sum = 0;
  let sx = 0;
  let sy = 0;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const d = Math.abs(cur[i] - prev[i]);
      if (d < threshold) continue;
      sum += d;
      sx += x * d;
      sy += y * d;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  // Ignore tiny flickers and whole-frame changes (cuts, fades, camera shake).
  const area = (maxX - minX + 1) * (maxY - minY + 1);
  if (sum === 0 || area < w * h * 0.002 || area > w * h * 0.9) return null;
  return {
    cx: sx / sum / Math.max(1, w - 1),
    cy: sy / sum / Math.max(1, h - 1),
    w: (maxX - minX + 1) / w,
    h: (maxY - minY + 1) / h,
    score: Math.min(1, sum / (w * h * 40)),
  };
}
