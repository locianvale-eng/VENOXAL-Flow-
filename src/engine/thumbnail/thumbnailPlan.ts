/**
 * Thumbnail maker, the pure part: scores video frames for how good a
 * thumbnail they make, picks a varied shortlist, and lays out a big, bold
 * title so it fits and stays clear of the face.
 */

export const THUMBNAIL_SIZES = {
  youtube: { width: 1280, height: 720, label: 'YouTube (16:9)' },
  vertical: { width: 1080, height: 1920, label: 'Shorts / Reels / TikTok cover (9:16)' },
  square: { width: 1080, height: 1080, label: 'Instagram post (1:1)' },
} as const;
export type ThumbnailSize = keyof typeof THUMBNAIL_SIZES;
export const THUMBNAIL_SIZE_IDS = Object.keys(THUMBNAIL_SIZES) as [ThumbnailSize, ...ThumbnailSize[]];

export interface FaceBox {
  /** 0-1 of the frame. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  score: number;
}

export interface FrameQuality {
  /** Mean brightness 0-1. */
  brightness: number;
  /** Std. dev. of brightness 0-1. */
  contrast: number;
  /** Laplacian energy; higher = sharper. */
  sharpness: number;
  /** Hasler-Süsstrunk colourfulness, 0-~1.5. */
  colorfulness: number;
}

/** Measures a small RGBA frame. */
export function measureFrame(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): FrameQuality {
  const n = w * h;
  const luma = new Float32Array(n);
  let sum = 0;
  let rgSum = 0;
  let ybSum = 0;
  let rgSq = 0;
  let ybSq = 0;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    luma[i] = y;
    sum += y;
    const rg = (r - g) / 255;
    const yb = (0.5 * (r + g) - b) / 255;
    rgSum += rg;
    ybSum += yb;
    rgSq += rg * rg;
    ybSq += yb * yb;
  }
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < n; i++) varSum += (luma[i] - mean) ** 2;
  let lap = 0;
  let lapN = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - w] - luma[i + w];
      lap += v * v;
      lapN++;
    }
  }
  const rgMean = rgSum / n;
  const ybMean = ybSum / n;
  const rgStd = Math.sqrt(Math.max(0, rgSq / n - rgMean ** 2));
  const ybStd = Math.sqrt(Math.max(0, ybSq / n - ybMean ** 2));
  return {
    brightness: mean,
    contrast: Math.sqrt(varSum / n),
    sharpness: lapN ? (lap / lapN) * 1000 : 0,
    colorfulness: Math.hypot(rgStd, ybStd) + 0.3 * Math.hypot(rgMean, ybMean),
  };
}

export interface FrameScore {
  score: number;
  reasons: string[];
}

/**
 * 0-100. Rewards a clear face, sharpness, good exposure, contrast and colour;
 * penalises dark, blown-out, blurry and flat frames, and frames in the middle
 * of a transition.
 */
export function scoreFrame(q: FrameQuality, faces: FaceBox[], opts: { inTransition?: boolean } = {}): FrameScore {
  const reasons: string[] = [];
  let score = 0;
  // Exposure: best around 0.45-0.6.
  const exp = 1 - Math.min(1, Math.abs(q.brightness - 0.52) / 0.4);
  score += exp * 20;
  if (q.brightness < 0.18) reasons.push('too dark');
  else if (q.brightness > 0.85) reasons.push('washed out');
  // Contrast: 0.12-0.3 is lively.
  score += Math.min(1, q.contrast / 0.22) * 15;
  if (q.contrast < 0.06) reasons.push('flat');
  // Sharpness (log scale; ~1-2 is typical for clean video at 320 px).
  const sharp = Math.max(0, Math.min(1, Math.log10(1 + q.sharpness) / Math.log10(1 + 4)));
  score += sharp * 25;
  if (sharp < 0.25) reasons.push('blurry');
  else if (sharp > 0.7) reasons.push('sharp');
  score += Math.min(1, q.colorfulness / 0.45) * 10;
  if (q.colorfulness > 0.35) reasons.push('colourful');
  // A clear, big-enough face is the strongest thumbnail signal.
  const face = faces.reduce<FaceBox | null>((best, f) => (!best || f.w * f.h * f.score > best.w * best.h * best.score ? f : best), null);
  if (face) {
    const size = Math.sqrt(face.w * face.h);
    score += Math.min(1, size / 0.25) * 25 * face.score;
    reasons.push(size > 0.18 ? 'big clear face' : 'face');
    // Cut-off face at the edge looks bad.
    if (face.cx - face.w / 2 < 0.01 || face.cx + face.w / 2 > 0.99 || face.cy - face.h / 2 < 0.01) {
      score -= 8;
      reasons.push('face cut off at edge');
    }
  } else {
    score += 5;
  }
  if (opts.inTransition) {
    score -= 25;
    reasons.push('mid-transition');
  }
  return { score: Math.round(Math.max(0, Math.min(100, score)) * 10) / 10, reasons };
}

/** Best `count` frames, at least `minGap` seconds apart so the choices differ. */
export function pickCandidates<T extends { time: number; score: number }>(frames: T[], count: number, minGap: number): T[] {
  const sorted = [...frames].sort((a, b) => b.score - a.score);
  const out: T[] = [];
  for (const f of sorted) {
    if (out.length >= count) break;
    if (out.every((o) => Math.abs(o.time - f.time) >= minGap)) out.push(f);
  }
  return out;
}

export interface TextLayout {
  lines: string[];
  fontSize: number;
  /** Text block box, px. */
  x: number;
  y: number;
  width: number;
  height: number;
  align: 'left' | 'center';
  /** Where the block sits: so the face stays visible. */
  placement: 'left' | 'right' | 'top' | 'bottom' | 'center';
  /** Share of the face box the text covers (0 = clear). */
  faceOverlap: number;
}

export type MeasureWidth = (text: string, fontSize: number) => number;

/** Greedy word wrap into at most `maxLines` lines that fit `maxWidth` at a size. */
export function wrapTitle(words: string[], fontSize: number, maxWidth: number, measure: MeasureWidth): string[] {
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (!line || measure(next, fontSize) <= maxWidth) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function overlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (ix * iy) / Math.max(1, b.w * b.h);
}

/**
 * Lays the title out as big as it fits (max 3 lines) in the part of the
 * picture away from the face: beside it on wide thumbnails, above or below
 * it on tall ones.
 */
export function layoutTitle(
  title: string,
  canvasW: number,
  canvasH: number,
  face: FaceBox | null,
  measure: MeasureWidth,
  opts: { maxLines?: number; placement?: TextLayout['placement'] | 'auto' } = {}
): TextLayout {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const maxLines = opts.maxLines ?? 3;
  const margin = Math.round(Math.min(canvasW, canvasH) * 0.05);
  const wide = canvasW / canvasH > 1.2;
  const faceBox = face
    ? { x: (face.cx - face.w / 2) * canvasW, y: (face.cy - face.h / 2) * canvasH, w: face.w * canvasW, h: face.h * canvasH }
    : null;

  // Candidate regions (x, y, w, h) for the text.
  const regions: Record<TextLayout['placement'], { x: number; y: number; w: number; h: number }> = {
    left: { x: margin, y: margin, w: canvasW * 0.56 - margin, h: canvasH - margin * 2 },
    right: { x: canvasW * 0.44, y: margin, w: canvasW * 0.56 - margin, h: canvasH - margin * 2 },
    top: { x: margin, y: margin, w: canvasW - margin * 2, h: canvasH * (wide ? 0.5 : 0.34) },
    bottom: { x: margin, y: canvasH * (wide ? 0.5 : 0.62), w: canvasW - margin * 2, h: canvasH * (wide ? 0.5 : 0.38) - margin },
    center: { x: margin, y: canvasH * 0.3, w: canvasW - margin * 2, h: canvasH * 0.4 },
  };
  let order: TextLayout['placement'][];
  if (opts.placement && opts.placement !== 'auto') order = [opts.placement];
  else if (!face) order = wide ? ['left', 'bottom', 'top'] : ['bottom', 'top'];
  else if (wide) order = face.cx >= 0.5 ? ['left', 'bottom', 'top', 'right'] : ['right', 'bottom', 'top', 'left'];
  else order = face.cy < 0.5 ? ['bottom', 'top'] : ['top', 'bottom'];

  let best: TextLayout | null = null;
  for (const placement of order) {
    const r = regions[placement];
    // Largest size whose wrapped lines fit the region.
    let size = Math.round(Math.min(r.h / 1.1, canvasH * (wide ? 0.2 : 0.11)));
    let lines: string[] = [];
    for (; size >= 18; size = Math.floor(size * 0.93)) {
      lines = wrapTitle(words, size, r.w, measure);
      const fitsWidth = lines.every((l) => measure(l, size) <= r.w);
      if (lines.length <= maxLines && fitsWidth && lines.length * size * 1.08 <= r.h) break;
    }
    const blockH = lines.length * size * 1.08;
    const blockW = Math.min(r.w, Math.max(...lines.map((l) => measure(l, size)), 1));
    const align: TextLayout['align'] = placement === 'left' || placement === 'right' ? 'left' : 'center';
    const x = align === 'center' ? (canvasW - blockW) / 2 : r.x;
    // Vertically: wide → middle of the region; tall → toward the edge.
    const y = placement === 'top' ? r.y : placement === 'bottom' ? r.y + r.h - blockH : r.y + (r.h - blockH) / 2;
    const ov = faceBox ? overlap({ x, y, w: blockW, h: blockH }, faceBox) : 0;
    const layout: TextLayout = {
      lines,
      fontSize: size,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(blockW),
      height: Math.round(blockH),
      align,
      placement,
      faceOverlap: Math.round(ov * 100) / 100,
    };
    // Prefer no face overlap, then bigger text.
    if (!best || (layout.faceOverlap < 0.05 && best.faceOverlap >= 0.05) || (layout.faceOverlap < 0.05) === (best.faceOverlap < 0.05) && layout.fontSize > best.fontSize * 1.15) {
      best = layout;
    }
    if (layout.faceOverlap < 0.05 && layout.fontSize >= canvasH * (wide ? 0.12 : 0.06)) break;
  }
  return best!;
}

/**
 * Where to crop a frame (cover) to a thumbnail size so the face, if any,
 * sits a third of the way in on the side away from the text, else centred.
 * Returns the source rectangle in 0-1 units.
 */
export function cropFor(
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  face: FaceBox | null
): { sx: number; sy: number; sw: number; sh: number } {
  const srcRatio = srcW / srcH;
  const outRatio = outW / outH;
  let sw = 1;
  let sh = 1;
  if (srcRatio > outRatio) sw = outRatio / srcRatio;
  else sh = srcRatio / outRatio;
  const fx = face ? face.cx : 0.5;
  const fy = face ? face.cy : 0.5;
  // Wide outputs: keep the face where it was (so text can go on the other side).
  // Tall outputs: centre the face horizontally, keep it in the upper-middle.
  const targetX = outRatio > 1.2 ? (face ? Math.min(0.72, Math.max(0.28, fx)) : 0.5) : 0.5;
  const targetY = face ? (outRatio < 0.8 ? 0.42 : 0.45) : 0.5;
  const sx = Math.max(0, Math.min(1 - sw, fx - sw * targetX));
  const sy = Math.max(0, Math.min(1 - sh, fy - sh * targetY));
  return { sx, sy, sw, sh };
}
