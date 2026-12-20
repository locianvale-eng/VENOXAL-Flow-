/**
 * Browser side of Claude's "look at the picture" tools:
 *  - auto_reframe: follows faces (free MediaPipe, offline) or movement to turn
 *    a wide video into 9:16 or 1:1 with a smooth virtual camera, then checks
 *    its own result;
 *  - thumbnail_candidates / make_thumbnail: scores frames, and draws YouTube,
 *    vertical and square thumbnails with a bold title from the title styles.
 */
import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';
import { computeClipSourceTime, type MediaElementCache } from './canvasCompositor';
import { getCanvasDimensions } from './exportEstimator';
import { detectFaces, type DetectedFace } from './faceDetection';
import { ensureFontsLoaded } from './fontLoader';
import { contactSheetAt, makeCanvas, renderFrame, type ImageResult } from './reviewBridge';
import { findTitleStyle, TITLE_STYLE_IDS } from './titleStyles';
import { brandThumbnailLook, type BrandPosition } from './brand/brandKit';
import { loadBrandFonts, loadBrandImage, type BrandPayload, type LoadedBrandImage } from './claudeBrandCommands';
import { motionCentroid, pickPrimary, planReframe, type ReframePlan, type SubjectSample } from './reframe/reframePath';
import { applyReframe, reframeTargets, sampleTimes, REFRAME_ASPECTS, type ReframeAspect } from './reframe/reframeProject';
import {
  cropFor,
  layoutTitle,
  measureFrame,
  pickCandidates,
  scoreFrame,
  THUMBNAIL_SIZE_IDS,
  THUMBNAIL_SIZES,
  type FaceBox,
  type ThumbnailSize,
} from './thumbnail/thumbnailPlan';

export interface VisionDeps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  mediaCache: MediaElementCache;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  notify: (message: string) => void;
}

export const VISION_COMMANDS = ['auto_reframe', 'thumbnail_candidates', 'make_thumbnail'] as const;

export function isVisionCommand(command: string): boolean {
  return (VISION_COMMANDS as readonly string[]).includes(command);
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const pct = (n: number) => Math.round(n * 100);

// ---------------------------------------------------------------- sources

/** A private video element per asset, so seeking for analysis never disturbs the preview. */
async function openSource(asset: MediaAsset): Promise<{ el: HTMLVideoElement | HTMLImageElement; w: number; h: number; dispose: () => void }> {
  if (!asset.objectUrl) throw new Error(`"${asset.name}" has no media loaded.`);
  if (asset.kind === 'image') {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = asset.objectUrl;
    await img.decode();
    return { el: img, w: img.naturalWidth, h: img.naturalHeight, dispose: () => {} };
  }
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.crossOrigin = 'anonymous';
  v.src = asset.objectUrl;
  await new Promise<void>((resolve, reject) => {
    v.addEventListener('loadeddata', () => resolve(), { once: true });
    v.addEventListener('error', () => reject(new Error(`Could not open "${asset.name}".`)), { once: true });
  });
  return {
    el: v,
    w: v.videoWidth,
    h: v.videoHeight,
    dispose: () => {
      v.removeAttribute('src');
      v.load();
    },
  };
}

async function seek(v: HTMLVideoElement, t: number): Promise<void> {
  const target = Math.max(0, Math.min(t, (v.duration || t) - 0.03));
  if (Math.abs(v.currentTime - target) < 0.01 && v.readyState >= 2) return;
  await new Promise<void>((resolve) => {
    const done = () => resolve();
    v.addEventListener('seeked', done, { once: true });
    setTimeout(done, 2000);
    v.currentTime = target;
  });
}

// ---------------------------------------------------------------- reframe

type Follow = 'auto' | 'face' | 'motion' | 'center';

async function trackClip(clip: TimelineClip, asset: MediaAsset, fps: number, follow: Follow) {
  const src = await openSource(asset);
  const notes: string[] = [];
  try {
    const aw = 384;
    const ah = Math.max(1, Math.round((aw * src.h) / Math.max(1, src.w)));
    const { canvas, ctx } = makeCanvas(aw, ah);
    const mw = 64;
    const mh = Math.max(1, Math.round((mw * src.h) / Math.max(1, src.w)));
    const { canvas: small, ctx: sctx } = makeCanvas(mw, mh);
    const times = asset.kind === 'image' ? [0] : sampleTimes(clip.duration, fps);
    const samples: SubjectSample[] = [];
    let prevLuma: Uint8Array | null = null;
    let prevBox: SampleBox = null;
    let faceFailed = false;
    for (const t of times) {
      if (src.el instanceof HTMLVideoElement) {
        const st = computeClipSourceTime(clip, clip.startTime + t);
        await seek(src.el, st % Math.max(0.1, src.el.duration || clip.sourceDuration));
      }
      ctx.drawImage(src.el, 0, 0, aw, ah);
      let faces: DetectedFace[] = [];
      if ((follow === 'auto' || follow === 'face') && !faceFailed) {
        try {
          faces = await detectFaces(canvas);
        } catch (err) {
          faceFailed = true;
          notes.push(`${err instanceof Error ? err.message : String(err)} Following movement instead.`);
        }
      }
      const face = pickPrimary(faces, prevBox);
      if (face) {
        samples.push({ t, box: face, source: 'face' });
        prevBox = face;
      } else {
        sctx.drawImage(canvas, 0, 0, mw, mh);
        const px = sctx.getImageData(0, 0, mw, mh).data;
        const luma = new Uint8Array(mw * mh);
        for (let i = 0; i < luma.length; i++) luma[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
        const moving = (follow === 'auto' || follow === 'motion') && prevLuma ? motionCentroid(prevLuma, luma, mw, mh) : null;
        samples.push({ t, box: moving, source: moving ? 'motion' : 'none' });
        prevLuma = luma;
      }
    }
    if (asset.kind === 'image' && samples.length) samples.push({ ...samples[0], t: clip.duration });
    return { samples, w: src.w, h: src.h, notes };
  } finally {
    src.dispose();
  }
}
type SampleBox = SubjectSample['box'];

async function autoReframe(args: Record<string, unknown>, d: VisionDeps) {
  const aspect = (REFRAME_ASPECTS as readonly string[]).includes(String(args.aspectRatio))
    ? (String(args.aspectRatio) as ReframeAspect)
    : '9:16';
  const follow = (['auto', 'face', 'motion', 'center'].includes(String(args.follow)) ? String(args.follow) : 'auto') as Follow;
  const fps = Math.max(1, Math.min(8, num(args.sampleFps, 4)));
  const clipIds = Array.isArray(args.clipIds) ? (args.clipIds as unknown[]).map(String) : undefined;
  const { targets, skipped } = reframeTargets(d.project, d.assets, clipIds);
  if (targets.length === 0) {
    throw new Error(
      skipped.length
        ? `Nothing to reframe: ${skipped.map((s) => `${s.clipId}: ${s.why}`).join(' ')}`
        : 'Nothing to reframe: the timeline has no video or photo clips on a video track. Import footage first (import_media or add_stock_media).'
    );
  }
  d.notify(`Claude is reframing to ${aspect}…`);
  const dims = getCanvasDimensions(d.project.exportSettings.resolution, aspect);
  const paths: Record<string, ReframePlan['keyframes']> = {};
  const clips: Record<string, unknown>[] = [];
  const notes: string[] = [];
  const hadKeyframes: string[] = [];
  for (const { clip, asset } of targets) {
    if (clip.keyframes.length) hadKeyframes.push(clip.id);
    const tracked =
      follow === 'center'
        ? { samples: [{ t: 0, box: null, source: 'none' as const }, { t: clip.duration, box: null, source: 'none' as const }], w: asset.width ?? 1920, h: asset.height ?? 1080, notes: [] }
        : await trackClip(clip, asset, fps, follow);
    notes.push(...tracked.notes.filter((n) => !notes.includes(n)));
    const plan = planReframe(
      tracked.samples,
      tracked.w,
      tracked.h,
      dims.width,
      dims.height,
      { smoothness: num(args.smoothness, 0.6), zoom: num(args.zoom, 1), deadZone: num(args.deadZone, 0.12) },
      `kf_rf_${clip.id}`
    );
    paths[clip.id] = plan.keyframes;
    clips.push({
      clipId: clip.id,
      name: clip.name,
      followed: plan.source,
      subjectFoundIn: `${pct(plan.found)}% of frames`,
      subjectInFrame: `${pct(plan.inFrame)}%`,
      keyframes: plan.keyframes.length,
      fastestMove: `${plan.maxSpeed}% of the frame per second`,
      ok: plan.inFrame >= 0.9 && plan.maxSpeed <= 150,
    });
  }
  const next = applyReframe(d.project, aspect, paths);
  d.commitProject((prev) => applyReframe(prev, aspect, paths));
  d.notify(`Claude reframed ${targets.length} clip${targets.length === 1 ? '' : 's'} to ${aspect}`);

  // Self-review: look at the result across the video.
  const issues: string[] = [];
  for (const c of clips) {
    if (c.followed === 'none') issues.push(`${c.clipId}: no face or movement found, so the crop stays centred. Check it in the sheet; pass follow:"center" or reframe that clip with zoom if the subject is elsewhere.`);
    else if (!c.ok)
      issues.push(`${c.clipId}: the subject leaves the middle of the frame at times (${c.subjectInFrame} in frame, fastest move ${c.fastestMove}). Try smoothness 0.4 to follow faster, or zoom 1.2.`);
  }
  const spanStart = Math.min(...targets.map((t) => t.clip.startTime));
  const spanEnd = Math.min(next.duration, Math.max(...targets.map((t) => t.clip.startTime + t.clip.duration)));
  const span = Math.max(0.1, spanEnd - spanStart);
  const n = Math.min(12, Math.max(6, Math.round(span / 2)));
  const times = Array.from({ length: n }, (_, i) => Math.round((spanStart + ((i + 0.5) * span) / n) * 100) / 100);
  const image = await contactSheetAt({ ...d, project: next }, times, aspect === '9:16' ? 6 : 4);
  return {
    aspectRatio: aspect,
    verdict: issues.length ? 'has_warnings' : 'looks_good',
    clips,
    skipped: skipped.length ? skipped : undefined,
    issues: issues.length ? issues : undefined,
    notes: [
      ...notes,
      ...(hadKeyframes.length ? [`Replaced the earlier keyframes of ${hadKeyframes.join(', ')} (undo brings them back).`] : []),
      'One undo step. Text and overlay positions were not moved: check captions with review_video, which also flags anything outside the safe area of the new frame.',
    ],
    image,
  };
}

// ---------------------------------------------------------------- thumbnails

/** From the first to the last moment that has picture on a video track (the project can run longer). */
function pictureSpan(project: StudioProject): [number, number] {
  const clips = project.tracks.filter((t) => t.type === 'video' && t.visible).flatMap((t) => t.clips);
  if (clips.length === 0) return [0, project.duration];
  const start = Math.min(...clips.map((c) => c.startTime));
  const end = Math.min(project.duration, Math.max(...clips.map((c) => c.startTime + c.duration)));
  return end > start ? [start, end] : [0, project.duration];
}

/** The project without text tracks, so frames are clean for a thumbnail. */
/** The picture only: no captions or titles, and no brand logo/watermark (the thumbnail draws its own). */
function cleanProject(project: StudioProject): StudioProject {
  return {
    ...project,
    tracks: project.tracks.map((t) =>
      t.type === 'text' ? { ...t, visible: false } : { ...t, clips: t.clips.filter((c) => !c.id.startsWith('clip_brand_')) }
    ),
  };
}

/** Logo corner that does not clash with where the title went. */
export function thumbnailLogoCorner(wanted: BrandPosition, titlePlacement: string): BrandPosition {
  let [v, h] = wanted.split('-') as ['top' | 'bottom', 'left' | 'right'];
  if (titlePlacement === v) v = v === 'top' ? 'bottom' : 'top';
  if (titlePlacement === h) h = h === 'left' ? 'right' : 'left';
  return `${v}-${h}` as BrandPosition;
}

function drawLogo(ctx: CanvasRenderingContext2D, W: number, H: number, logo: LoadedBrandImage, corner: BrandPosition, sizePct: number, opacity: number) {
  const short = Math.min(W, H);
  const target = (Math.max(sizePct, 10) / 100) * short;
  const r = logo.width / Math.max(1, logo.height);
  const w = r >= 1 ? target : target * r;
  const h = r >= 1 ? target / r : target;
  const m = short * 0.04;
  const x = corner.endsWith('left') ? m : W - m - w;
  const y = corner.startsWith('top') ? m : H - m - h;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = short * 0.015;
  ctx.drawImage(logo.image, x, y, w, h);
  ctx.restore();
}

function inTransition(project: StudioProject, time: number): boolean {
  return project.tracks.some(
    (t) =>
      t.type === 'video' &&
      t.clips.some((c) => {
        const dur = Math.min(c.transitionDuration || 0.5, c.duration * 0.45);
        return (
          (c.transitionIn !== 'none' && time >= c.startTime && time < c.startTime + dur) ||
          (c.transitionOut !== 'none' && time > c.startTime + c.duration - dur && time <= c.startTime + c.duration)
        );
      })
  );
}

async function facesIn(canvas: HTMLCanvasElement): Promise<{ faces: FaceBox[]; note?: string }> {
  try {
    return { faces: await detectFaces(canvas) };
  } catch (err) {
    return { faces: [], note: err instanceof Error ? err.message : String(err) };
  }
}

interface Candidate {
  time: number;
  score: number;
  reasons: string[];
  faces: FaceBox[];
}

async function scoreTimes(d: VisionDeps, count: number) {
  const project = cleanProject(d.project);
  const [a, b] = pictureSpan(project);
  const dur = b - a;
  const times = Array.from({ length: count }, (_, i) => Math.round((a + dur * (0.04 + (0.92 * i) / Math.max(1, count - 1))) * 100) / 100);
  const scored: Candidate[] = [];
  let note: string | undefined;
  for (const time of times) {
    const { canvas, ctx } = await renderFrame({ ...d, project }, time, 480);
    const q = measureFrame(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
    const f = await facesIn(canvas);
    note ??= f.note;
    const s = scoreFrame(q, f.faces, { inTransition: inTransition(project, time) });
    scored.push({ time, score: s.score, reasons: s.reasons, faces: f.faces });
  }
  return { scored, note };
}

async function thumbnailCandidates(args: Record<string, unknown>, d: VisionDeps) {
  const count = Math.max(1, Math.min(12, Math.round(num(args.count, 6))));
  const samples = Math.max(count, Math.min(60, Math.round(num(args.samples, 30))));
  const { scored, note } = await scoreTimes(d, samples);
  const [ps, pe] = pictureSpan(d.project);
  const picks = pickCandidates(scored, count, (pe - ps) / (count * 2.5));
  const image = await contactSheetAt(
    { ...d, project: cleanProject(d.project) },
    picks.map((p) => p.time),
    Math.min(3, picks.length),
    picks.map((p, i) => `#${i + 1} score ${Math.round(p.score)}`)
  );
  return {
    candidates: picks.map((p, i) => ({ rank: i + 1, time: p.time, score: p.score, why: p.reasons.join(', ') || 'balanced frame', faces: p.faces.length })),
    note,
    tip: 'Pick the frame with the clearest emotion or subject and pass its time to make_thumbnail with a short, bold title (3-6 words).',
    image,
  };
}

/** Thumbnail text gets a thick outline and a soft shadow so it reads at phone size. */
function drawTitle(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutTitle>,
  font: (size: number) => string,
  color: string,
  stroke: string,
  highlight: Set<string>,
  accent: string
) {
  const size = layout.fontSize;
  ctx.font = font(size);
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  layout.lines.forEach((line, i) => {
    const y = layout.y + i * size * 1.08;
    const lineW = ctx.measureText(line).width;
    let x = layout.align === 'center' ? layout.x + (layout.width - lineW) / 2 : layout.x;
    const words = line.split(' ');
    for (const [wi, word] of words.entries()) {
      const piece = wi < words.length - 1 ? `${word} ` : word;
      const fill = highlight.has(word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) ? accent : color;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = size * 0.12;
      ctx.shadowOffsetY = size * 0.05;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(4, size * 0.14);
      ctx.strokeText(word, x, y);
      ctx.restore();
      ctx.fillStyle = fill;
      ctx.fillText(word, x, y);
      x += ctx.measureText(piece).width;
    }
  });
}

function scrim(ctx: CanvasRenderingContext2D, W: number, H: number, placement: string) {
  const g =
    placement === 'left'
      ? ctx.createLinearGradient(0, 0, W * 0.65, 0)
      : placement === 'right'
        ? ctx.createLinearGradient(W, 0, W * 0.35, 0)
        : placement === 'top'
          ? ctx.createLinearGradient(0, 0, 0, H * 0.5)
          : placement === 'bottom'
            ? ctx.createLinearGradient(0, H, 0, H * 0.45)
            : null;
  if (!g) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 0, W, H);
    return;
  }
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function lumaOf(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 1;
  const n = parseInt(m[1], 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

function asPng(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png').split(',')[1];
}

function preview(canvas: HTMLCanvasElement, maxW = 640): ImageResult {
  const s = Math.min(1, maxW / canvas.width, maxW / canvas.height);
  const { canvas: c, ctx } = makeCanvas(canvas.width * s, canvas.height * s);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.85);
  return { base64: url.split(',')[1], mimeType: 'image/jpeg', width: c.width, height: c.height };
}

async function makeThumbnail(args: Record<string, unknown>, d: VisionDeps) {
  const title = String(args.title ?? '').trim();
  if (!title) throw new Error('Give a title: a short, bold line (3-6 words works best).');
  const styleId = String(args.styleId ?? 'desi-pop');
  const style = findTitleStyle(styleId);
  if (!style) throw new Error(`Unknown title style "${styleId}". Use one of: ${TITLE_STYLE_IDS.join(', ')}.`);
  const sizes = (Array.isArray(args.sizes) ? (args.sizes as unknown[]).map(String) : ['youtube', 'vertical']).filter((s): s is ThumbnailSize =>
    (THUMBNAIL_SIZE_IDS as string[]).includes(s)
  );
  if (sizes.length === 0) throw new Error(`sizes must list some of: ${THUMBNAIL_SIZE_IDS.join(', ')}.`);
  const uppercase = args.uppercase !== false;
  const brand = args.brand && typeof args.brand === 'object' ? (args.brand as BrandPayload) : undefined;
  const look = brand?.kit ? brandThumbnailLook(brand.kit) : undefined;
  const color = typeof args.textColor === 'string' && args.textColor ? args.textColor : (look?.color ?? style.color);
  const stroke = look && look.stroke !== color ? look.stroke : style.strokeColor && style.strokeColor !== color ? style.strokeColor : '#000000';
  const accent =
    typeof args.accentColor === 'string' && args.accentColor
      ? args.accentColor
      : look && look.accent.toUpperCase() !== color.toUpperCase()
        ? look.accent
        : lumaOf(color) > 0.8 && color.toUpperCase() !== '#FFFFFF'
          ? '#FFFFFF'
          : '#FFE600';
  const brandNotes: string[] = [];
  let logo: LoadedBrandImage | undefined;
  if (brand?.kit?.logo && brand.files?.[brand.kit.logo.file]) {
    try {
      logo = await loadBrandImage(brand.files[brand.kit.logo.file]);
    } catch (err) {
      brandNotes.push(err instanceof Error ? err.message : String(err));
    }
  }
  const highlight = new Set(
    (Array.isArray(args.highlightWords) ? (args.highlightWords as unknown[]).map(String) : []).map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))
  );

  let time = typeof args.time === 'number' ? Math.max(0, Math.min(args.time, d.project.duration)) : NaN;
  let picked: string | undefined;
  if (Number.isNaN(time)) {
    const { scored } = await scoreTimes(d, 24);
    const best = pickCandidates(scored, 1, 0)[0];
    time = best?.time ?? pictureSpan(d.project)[0];
    picked = `Picked ${time}s automatically (score ${best?.score ?? '?'}: ${best?.reasons.join(', ') || 'balanced frame'}).`;
  }

  // A big, clean frame (no captions) to crop from.
  const project = cleanProject(d.project);
  const big = await renderFrame({ ...d, project: { ...project, exportSettings: { ...project.exportSettings, resolution: '4K' } } }, time, 3840);
  const srcCanvas = big.canvas;
  const det = makeCanvas(480, (480 * srcCanvas.height) / srcCanvas.width);
  det.ctx.drawImage(srcCanvas, 0, 0, det.canvas.width, det.canvas.height);
  const { faces, note } = await facesIn(det.canvas);
  const face = pickPrimary(faces, null);

  const weight = look?.fontWeight ?? style.fontWeight;
  const family = look?.fontFamily ?? style.fontFamily;
  if (brand && look) brandNotes.push(...(await loadBrandFonts(brand)));
  else await ensureFontsLoaded([{ family, weight }]);
  const font = (size: number) => `${weight} ${size}px "${family}", "Noto Sans Devanagari", sans-serif`;
  const text = uppercase ? title.toLocaleUpperCase('en') : title;

  const outputs: Record<string, unknown>[] = [];
  const files: { size: ThumbnailSize; base64: string }[] = [];
  const images: ImageResult[] = [];
  for (const size of sizes) {
    const { width: W, height: H } = THUMBNAIL_SIZES[size];
    const { canvas, ctx } = makeCanvas(W, H);
    const crop = cropFor(srcCanvas.width, srcCanvas.height, W, H, face);
    ctx.filter = args.enhance === false ? 'none' : 'contrast(1.08) saturate(1.18) brightness(1.03)';
    ctx.drawImage(
      srcCanvas,
      crop.sx * srcCanvas.width,
      crop.sy * srcCanvas.height,
      crop.sw * srcCanvas.width,
      crop.sh * srcCanvas.height,
      0,
      0,
      W,
      H
    );
    ctx.filter = 'none';
    const faceOut: FaceBox | null = face
      ? { ...face, cx: (face.cx - crop.sx) / crop.sw, cy: (face.cy - crop.sy) / crop.sh, w: face.w / crop.sw, h: face.h / crop.sh }
      : null;
    const measureCtx = makeCanvas(4, 4).ctx;
    const measure = (s: string, px: number) => {
      measureCtx.font = font(px);
      return measureCtx.measureText(s).width + px * 0.14;
    };
    const layout = layoutTitle(text, W, H, faceOut, measure, {
      placement: typeof args.placement === 'string' ? (args.placement as 'auto') : 'auto',
    });
    scrim(ctx, W, H, layout.placement);
    drawTitle(ctx, layout, font, color, stroke, highlight, accent);
    if (logo && brand?.kit.logo) {
      drawLogo(ctx, W, H, logo, thumbnailLogoCorner(brand.kit.logo.position, layout.placement), brand.kit.logo.size, Math.max(0.85, brand.kit.logo.opacity));
    }
    const checks: string[] = [];
    if (layout.faceOverlap >= 0.05) checks.push(`Title covers ${pct(layout.faceOverlap)}% of the face: shorten it or set placement.`);
    if (layout.fontSize < H * (W > H ? 0.1 : 0.05)) checks.push('Title is small for a phone screen: use fewer words.');
    if (layout.lines.length >= 3) checks.push('Three lines of title: 3-6 words reads faster.');
    if (faceOut && (faceOut.cx - faceOut.w / 2 < 0 || faceOut.cx + faceOut.w / 2 > 1)) checks.push('The face is cut by the edge of this size: try another frame.');
    files.push({ size, base64: asPng(canvas) });
    images.push(preview(canvas));
    outputs.push({
      size,
      width: W,
      height: H,
      titleLines: layout.lines,
      fontSize: layout.fontSize,
      titlePlacement: layout.placement,
      face: faceOut ? 'kept in frame' : 'none found',
      checks: checks.length ? checks : ['looks good'],
    });
  }
  d.notify(`Claude made ${sizes.length} thumbnail${sizes.length === 1 ? '' : 's'}`);
  return {
    time,
    picked,
    style: look ? `brand kit "${brand!.kit.name}"` : style.id,
    font: family,
    logo: logo ? 'brand logo added' : undefined,
    brandNotes: brandNotes.length ? brandNotes : undefined,
    outputs,
    note,
    files,
    images,
  };
}

export async function runVisionCommand(command: string, args: Record<string, unknown>, d: VisionDeps): Promise<unknown> {
  if (command === 'auto_reframe') return autoReframe(args, d);
  if (command === 'thumbnail_candidates') return thumbnailCandidates(args, d);
  if (command === 'make_thumbnail') return makeThumbnail(args, d);
  throw new Error(`Unknown command ${command}`);
}
