import { renderScene3D, type Scene3DSpec } from './scene3dRenderer';
import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';
import { applyChromaKeyToImageData, buildCanvasFilterString } from './colorGrading';
import { getCanvasDimensions } from './exportEstimator';
import { renderInfographic, type InfoSpec } from './infographicRenderer';
import { renderGeoScene, type GeoSpec } from './geoRenderer';
import { imageFor, seqFrame, type SeqSpec } from './mapSprites';
import { renderSakuraPetalsOverlay, renderShrineScene } from './shrineRenderer';
import { evalCam, clipSourceTime } from './clipFx';
import { renderFx, type FxSpec } from './fxRenderer';
import { composeTransition, TRANS_DEFAULT_DUR } from './transitions';
import { evaluateCameraCurve, evaluateClipTransform, evaluateSpeedMultiplier } from './timelineEngine';

export interface MediaElementCache {
  videos: Map<string, HTMLVideoElement>;
  images: Map<string, HTMLImageElement>;
}

export function createMediaElementCache(): MediaElementCache {
  return {
    videos: new Map(),
    images: new Map(),
  };
}

export function ensureMediaLoaded(
  asset: MediaAsset,
  cache: MediaElementCache
): HTMLVideoElement | HTMLImageElement | null {
  if (!asset.objectUrl) return null;

  if (asset.kind === 'video') {
    let vid = cache.videos.get(asset.id);
    if (!vid) {
      vid = document.createElement('video');
      vid.src = asset.objectUrl;
      vid.muted = true;
      vid.playsInline = true;
      vid.crossOrigin = 'anonymous';
      vid.preload = 'auto';
      cache.videos.set(asset.id, vid);
    }
    return vid;
  }

  if (asset.kind === 'image') {
    let img = cache.images.get(asset.id);
    if (!img) {
      img = new Image();
      img.src = asset.objectUrl;
      cache.images.set(asset.id, img);
    }
    return img;
  }

  return null;
}

// Reusable scratch canvas for chroma-key pixel processing
let chromaScratchCanvas: HTMLCanvasElement | null = null;

function getChromaScratch(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!chromaScratchCanvas) {
    chromaScratchCanvas = document.createElement('canvas');
  }
  if (chromaScratchCanvas.width !== w || chromaScratchCanvas.height !== h) {
    chromaScratchCanvas.width = w;
    chromaScratchCanvas.height = h;
  }
  return chromaScratchCanvas.getContext('2d', { willReadFrequently: true });
}

const offs: CanvasRenderingContext2D[] = [];
function offscreen(i: number, w: number, h: number): CanvasRenderingContext2D {
  let c = offs[i];
  if (!c) { const el = document.createElement('canvas'); c = offs[i] = el.getContext('2d')!; }
  if (c.canvas.width !== w || c.canvas.height !== h) { c.canvas.width = w; c.canvas.height = h; }
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.filter = 'none';
  return c;
}

export function renderCompositeFrame(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  time: number,
  showGridOverride?: boolean,
  applyCanvasFilter: boolean = true,
  includeText: boolean = true
): void {
  const { width, height } = ctx.canvas;

  ctx.save();
  ctx.fillStyle = '#090B0E';
  ctx.fillRect(0, 0, width, height);

  // Camera Pan Curve Evaluation
  const cameraTrack = project.tracks.find((t) => t.type === 'camera' && t.visible);
  const cameraPan = cameraTrack ? evaluateCameraCurve(cameraTrack.cameraNodes, time) : 0.5;

  // Build global color grading CSS filter string (used on export; live preview applies via GPU CSS filter)
  const filterStr = applyCanvasFilter
    ? buildCanvasFilterString(
        project.adjustments,
        project.effects,
        project.preferences.smartHdr,
        project.filterIntensity ?? 100
      )
    : 'none';

  // Render Video & Overlay tracks in layer order (main video bottom -> overlays top)
  const renderOrder = [
    ...project.tracks.filter((t) => t.type === 'video' && t.visible),
    ...project.tracks.filter((t) => t.type === 'overlay' && t.visible),
  ];

  for (const track of renderOrder) {
    const activeClips = track.clips.filter(
      (c) => time >= c.startTime && time <= c.startTime + c.duration
    );

    for (const clip of activeClips) {
      const tr = clip.trans, tDur = tr && tr.type !== 'none' ? Math.min(tr.dur ?? TRANS_DEFAULT_DUR[tr.type] ?? 0.5, clip.duration * 0.6) : 0;
      if (tr && tDur > 0 && time - clip.startTime < tDur) {
        // scene transition: A = picture below, B = this clip alone, blended by the transition
        const a = offscreen(0, width, height), b = offscreen(1, width, height);
        a.clearRect(0, 0, width, height); a.drawImage(ctx.canvas, 0, 0);
        b.clearRect(0, 0, width, height);
        renderVisualClip(b, clip, assets, cache, time, cameraPan, filterStr, project);
        ctx.clearRect(0, 0, width, height);
        composeTransition(ctx, a.canvas, b.canvas, tr, (time - clip.startTime) / tDur);
        continue;
      }
      renderVisualClip(ctx, clip, assets, cache, time, cameraPan, filterStr, project);
    }
  }

  // Post-process VFX: Glow, Glitch, Vignette, Film Grain
  applyPostProcessVFX(ctx, width, height, project, time);

  // Render Text / Subtitle Tracks (crisp, unblurred on top)
  if (includeText) renderTextLayer(ctx, project, time);

  // Rule-of-thirds Grid Overlay when Show Grid Lines is enabled
  const shouldShowGrid = showGridOverride ?? project.preferences.showGridLines;
  if (shouldShowGrid) {
    drawRuleOfThirdsGrid(ctx, width, height);
  }

  ctx.restore();
}

function renderVisualClip(
  ctx: CanvasRenderingContext2D,
  clip: TimelineClip,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  time: number,
  cameraPan: number,
  filterStr: string,
  project: StudioProject
): void {
  const { width, height } = ctx.canvas;
  const relTime = Math.max(0, time - clip.startTime);
  const normProgress = clip.duration > 0 ? relTime / clip.duration : 0;
  const effectiveSpeed = evaluateSpeedMultiplier(clip.speed, clip.speedCurve, normProgress);
  const sourceTime = clipSourceTime(clip, relTime, () => clip.mediaOffset + relTime * effectiveSpeed);

  const transform = evaluateClipTransform(clip, relTime);

  // Transition opacity & motion calculation
  let transAlpha = 1;
  let transScale = 1;
  let transOffsetX = 0;

  const tDur = Math.min(clip.transitionDuration || 0.5, clip.duration * 0.45);
  if (clip.transitionIn !== 'none' && relTime < tDur) {
    const p = relTime / Math.max(0.05, tDur);
    if (clip.transitionIn === 'cross-dissolve' || clip.transitionIn === 'fade-black') {
      transAlpha *= p;
    } else if (clip.transitionIn === 'whip-pan') {
      transOffsetX = (1 - p) * width * 0.35;
    } else if (clip.transitionIn === 'zoom-blur') {
      transScale = 1 + (1 - p) * 0.25;
      transAlpha *= p;
    } else if (clip.transitionIn === 'flash-cut') {
      transAlpha *= Math.min(1, p * 1.4);
    }
  }
  const timeToEnd = clip.duration - relTime;
  if (clip.transitionOut !== 'none' && timeToEnd < tDur) {
    const p = timeToEnd / Math.max(0.05, tDur);
    transAlpha *= p;
  }

  const finalAlpha = Math.max(0, Math.min(1, transform.opacity * transAlpha));
  if (finalAlpha <= 0.005) return;

  const asset = clip.assetId ? assets[clip.assetId] : undefined;

  ctx.save();
  ctx.globalAlpha = finalAlpha;
  ctx.globalCompositeOperation = clip.blendMode || 'source-over';
  ctx.filter = clip.kind === 'video' ? filterStr : 'none';

  const pipX = clip.pipX ?? 0;
  const pipY = clip.pipY ?? 0;
  const pipScale = clip.pipScale ?? 1;
  const pipRot = clip.pipRotation ?? 0;

  const cam = evalCam(clip.cam, relTime);
  ctx.translate(
    width * 0.5 + ((transform.x + pipX + cam.x) / 100) * width + transOffsetX,
    height * 0.5 + ((transform.y + pipY + cam.y) / 100) * height
  );
  ctx.rotate(((transform.rotation + pipRot + cam.rot) * Math.PI) / 180);
  ctx.scale(transform.scale * transScale * pipScale * cam.zoom, transform.scale * transScale * pipScale * cam.zoom);
  ctx.translate(-width * 0.5, -height * 0.5);

  // Optional Mask Clipping (CapCut / Premiere Masking)
  if (clip.maskShape && clip.maskShape !== 'none') {
    ctx.beginPath();
    if (clip.maskShape === 'circle') {
      const r = Math.min(width, height) * 0.42;
      ctx.arc(width * 0.5, height * 0.5, r, 0, Math.PI * 2);
    } else if (clip.maskShape === 'rounded') {
      ctx.roundRect(width * 0.06, height * 0.06, width * 0.88, height * 0.88, Math.min(width, height) * 0.12);
    } else if (clip.maskShape === 'cinema') {
      ctx.rect(0, height * 0.13, width, height * 0.74);
    }
    ctx.clip();
  }

  if (!asset || asset.kind === 'procedural-shrine') {
    renderShrineScene(ctx, width, height, sourceTime, cameraPan);
  } else if (asset.kind === 'procedural-geo' && asset.spec) {
    renderGeoScene(ctx, width, height, asset.spec as GeoSpec, sourceTime);
  } else if (asset.kind === 'procedural-3d' && asset.spec) {
    renderScene3D(ctx, width, height, asset.spec as Scene3DSpec, sourceTime);
  } else if (asset.kind === 'procedural-fx' && asset.spec) {
    renderFx(ctx, width, height, asset.spec as FxSpec, sourceTime, asset.duration);
  } else if (asset.kind === 'procedural-infographic' && asset.spec) {
    renderInfographic(ctx, width, height, asset.spec as InfoSpec, sourceTime);
  } else if (asset.kind === 'procedural-petals') {
    renderSakuraPetalsOverlay(ctx, width, height, sourceTime, 28);
  } else if (asset.kind === 'image-seq' && asset.spec) {
    const sp = asset.spec as SeqSpec, im = imageFor(sp.urls[seqFrame(sp, sourceTime)]);
    if (im) drawFittedMedia(ctx, im, im.naturalWidth, im.naturalHeight, width, height, null);
  } else if (asset.kind === 'video' || asset.kind === 'image') {
    const el = ensureMediaLoaded(asset, cache);
    if (el) {
      if (el instanceof HTMLVideoElement) {
        if (el.readyState >= 2) {
          const vd = el.duration || clip.sourceDuration, targetT = clip.remap?.length ? Math.max(0, Math.min(sourceTime, vd - 0.001)) : sourceTime % Math.max(0.1, vd);
          if (Math.abs(el.currentTime - targetT) > 0.18) {
            el.currentTime = targetT;
          }
          drawFittedMedia(ctx, el, el.videoWidth || width, el.videoHeight || height, width, height, clip.kind === 'overlay' && project.chromaKey.enabled ? project : null);
        }
      } else if (el.complete && el.naturalWidth > 0) {
        drawFittedMedia(ctx, el, el.naturalWidth, el.naturalHeight, width, height, clip.kind === 'overlay' && project.chromaKey.enabled ? project : null);
      }
    }
  }

  ctx.restore();
}

function drawFittedMedia(
  ctx: CanvasRenderingContext2D,
  media: HTMLVideoElement | HTMLImageElement,
  mediaW: number,
  mediaH: number,
  canvasW: number,
  canvasH: number,
  chromaProject: StudioProject | null
) {
  const mediaRatio = mediaW / Math.max(1, mediaH);
  const canvasRatio = canvasW / Math.max(1, canvasH);
  let drawW = canvasW;
  let drawH = canvasH;
  let dx = 0;
  let dy = 0;

  if (mediaRatio > canvasRatio) {
    drawH = canvasH;
    drawW = canvasH * mediaRatio;
    dx = (canvasW - drawW) * 0.5;
  } else {
    drawW = canvasW;
    drawH = canvasW / mediaRatio;
    dy = (canvasH - drawH) * 0.5;
  }

  if (chromaProject && chromaProject.chromaKey.enabled) {
    const sw = Math.min(480, canvasW);
    const sh = Math.min(270, canvasH);
    const sCtx = getChromaScratch(sw, sh);
    if (sCtx && chromaScratchCanvas) {
      sCtx.clearRect(0, 0, sw, sh);
      sCtx.drawImage(media, 0, 0, sw, sh);
      const imgData = sCtx.getImageData(0, 0, sw, sh);
      applyChromaKeyToImageData(imgData, chromaProject.chromaKey);
      sCtx.putImageData(imgData, 0, 0);
      ctx.drawImage(chromaScratchCanvas, 0, 0, canvasW, canvasH);
      return;
    }
  }

  ctx.drawImage(media, dx, dy, drawW, drawH);
}

function applyPostProcessVFX(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: StudioProject,
  time: number
) {
  const { glow, glitch, vignette, grain } = project.effects;

  // Warm Highlights / Temperature subtle wash
  if (Math.abs(project.adjustments.temperature) > 8) {
    ctx.save();
    const t = project.adjustments.temperature;
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      t > 0
        ? `rgba(255, 168, 92, ${Math.min(0.28, t * 0.0028)})`
        : `rgba(82, 165, 255, ${Math.min(0.28, Math.abs(t) * 0.0028)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Glow / Bloom
  if (glow > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const g = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      width * 0.05,
      width * 0.5,
      height * 0.45,
      width * 0.65
    );
    g.addColorStop(0, `rgba(255, 215, 175, ${(glow / 100) * 0.36})`);
    g.addColorStop(1, 'rgba(255, 160, 120, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Glitch horizontal RGB scanlines
  if (glitch > 0) {
    ctx.save();
    const intensity = glitch / 100;
    const slices = Math.max(2, Math.round(intensity * 8));
    for (let i = 0; i < slices; i++) {
      const y = ((Math.sin(time * 18 + i * 7.3) * 0.5 + 0.5) * height) | 0;
      const sliceH = Math.max(3, Math.round(height * 0.018 * intensity));
      const shift = Math.sin(time * 24 + i * 3.1) * width * 0.04 * intensity;
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = i % 2 === 0 ? `rgba(255, 55, 95, ${0.26 * intensity})` : `rgba(45, 225, 255, ${0.26 * intensity})`;
      ctx.fillRect(shift, y, width, sliceH);
    }
    ctx.restore();
  }

  // Film Grain
  if (grain > 0) {
    ctx.save();
    ctx.globalAlpha = (grain / 100) * 0.22;
    ctx.fillStyle = '#FFFFFF';
    const dots = Math.round(grain * 2.5);
    for (let i = 0; i < dots; i++) {
      const gx = ((Math.sin(i * 12.9898 + time * 31) * 43758.5453) % 1 + 1) % 1;
      const gy = ((Math.sin(i * 78.233 + time * 17) * 24634.6345) % 1 + 1) % 1;
      ctx.fillRect(gx * width, gy * height, 2, 2);
    }
    ctx.restore();
  }

  // Cinematic Vignette
  if (vignette > 0) {
    ctx.save();
    const v = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.28,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, `rgba(6, 7, 10, ${Math.min(0.88, (vignette / 100) * 0.85)})`);
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

/** text / caption tracks only: drawn AFTER transitions, colour grade and motion blur so captions never fade, ghost or get graded */
export function renderTextLayer(ctx: CanvasRenderingContext2D, project: StudioProject, time: number) {
  const textTracks = project.tracks.filter((t) => t.type === 'text' && t.visible);
  for (const track of textTracks) {
    for (const clip of track.clips) {
      if (time >= clip.startTime && time <= clip.startTime + clip.duration) renderTextClip(ctx, clip, time, project);
    }
  }
}

// one caption size per video (A4a): per fitGroup, the scale at which ~80 % of the phrases fit their maxWidth
const groupFit = new Map<string, number>();
function karaokeInk(ctx: CanvasRenderingContext2D, words: { text: string }[], fontSize: number) {
  const gap = fontSize * 0.34;
  return words.reduce((a, w) => { const m = ctx.measureText(w.text); return a + Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight); }, 0) + gap * Math.max(0, words.length - 1);
}
function captionGroupFit(ctx: CanvasRenderingContext2D, project: StudioProject, group: string, width: number, height: number): number {
  const key = `${project.id}|${group}|${width}x${height}|${project.tracks.reduce((n, t) => n + t.clips.length, 0)}`;
  const hit = groupFit.get(key); if (hit !== undefined) return hit;
  const fits: number[] = [];
  ctx.save();
  for (const t of project.tracks) for (const c of t.clips) {
    const st = c.textStyle; if (!st || st.fitGroup !== group || !st.words?.length) continue;
    const fs = Math.max(12, Math.round((st.fontSize / 1080) * Math.max(width, height)));
    ctx.font = `800 ${fs}px "${st.fontFamily}", "Noto Sans", "Noto Sans Devanagari", "Plus Jakarta Sans", sans-serif`;
    const avail = width * Math.min(0.9, (st.maxWidth ?? 90) / 100) * 0.96;     // 4 % room for the active-word pop + stroke
    fits.push(Math.min(1, avail / Math.max(1, karaokeInk(ctx, st.words, fs) + fs * 0.12)));
  }
  ctx.restore();
  fits.sort((a, b) => a - b);
  const v = fits.length ? fits[Math.floor(fits.length * 0.2)] : 1;          // 80 % of phrases fit at this size
  groupFit.set(key, v); return v;
}

function renderTextClip(ctx: CanvasRenderingContext2D, clip: TimelineClip, time: number, project?: StudioProject) {
  const style = clip.textStyle;
  if (!style || !style.content.trim()) return;

  const relTime = Math.max(0, time - clip.startTime);
  const timeLeft = Math.max(0, clip.duration - relTime);

  let alpha = clip.opacity;
  let offsetY = 0;
  let offsetX = 0;
  let scale = 1;
  let visibleText = style.content;

  if (style.animation === 'fade') {
    const fadeIn = Math.min(1, relTime / 0.5);
    const fadeOut = Math.min(1, timeLeft / 0.5);
    alpha *= Math.min(fadeIn, fadeOut);
  } else if (style.animation === 'slide-up') {
    const p = Math.min(1, relTime / 0.45);
    const eased = 1 - Math.pow(1 - p, 3);
    offsetY = (1 - eased) * 26;
    alpha *= Math.min(p, Math.min(1, timeLeft / 0.35));
  } else if (style.animation === 'scale-pop') {
    const p = Math.min(1, relTime / 0.35);
    scale = 0.72 + 0.28 * (1 - Math.pow(1 - p, 3));
    alpha *= Math.min(p, Math.min(1, timeLeft / 0.35));
  } else if (style.animation === 'word-by-word') {
    const words = style.content.split(/(\s+)/); const per = Math.min(0.28, (clip.duration * 0.7) / Math.max(1, words.length / 2));
    let shown = 0; visibleText = ''; for (const w of words) { if (/^\s+$/.test(w)) { visibleText += w; continue; } if (relTime >= shown * per) visibleText += w; shown++; }
    alpha *= Math.min(1, timeLeft / 0.3);
  } else if (style.animation === 'karaoke') {
    // pop per phrase (A4b): fully opaque from the first frame, a quick 92 -> 100 % scale pop, no fade-out
    const p = Math.min(1, relTime / 0.1); scale = 0.92 + 0.08 * (1 - Math.pow(1 - p, 3));
  } else if (style.animation === 'slide-left') {
    const p = Math.min(1, relTime / 0.5); offsetX = (1 - (1 - Math.pow(1 - p, 3))) * -120; alpha *= Math.min(p, Math.min(1, timeLeft / 0.3));
  } else if (style.animation === 'bounce') {
    const p = Math.min(1, relTime / 0.6); scale = p >= 1 ? 1 : 1 + Math.sin(p * Math.PI * 2.5) * 0.18 * (1 - p); alpha *= Math.min(Math.min(1, relTime / 0.15), Math.min(1, timeLeft / 0.3));
  } else if (style.animation === 'typewriter') {
    const span = style.typeCps ? style.content.length / style.typeCps : Math.min(1.8, clip.duration);
    const chars = Math.max(1, Math.min(style.content.length, Math.floor((relTime / span) * style.content.length)));
    visibleText = style.content.slice(0, chars) + (chars < style.content.length && Math.floor(relTime * 3) % 2 === 0 ? '▌' : '');
    alpha *= Math.min(1, timeLeft / 0.25);
  } else if (style.animation === 'count') {
    // first number in the text counts up from countFrom (default 0) with ease-out, thousands separators kept
    const m = /-?[\d][\d,]*(?:\.\d+)?/.exec(style.content);
    if (m) {
      const to = Number(m[0].replace(/,/g, '')), dec = (m[0].split('.')[1] ?? '').length, from = style.countFrom ?? 0;
      const p = Math.min(1, relTime / (style.countDur ?? Math.min(1.6, clip.duration * 0.8))), e = 1 - Math.pow(1 - p, 3);
      const v = from + (to - from) * e;
      const txt = m[0].includes(',') || Math.abs(to) >= 10000 ? v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec);
      visibleText = style.content.replace(m[0], txt);
    }
    const p2 = Math.min(1, relTime / 0.3); scale = 0.85 + 0.15 * (1 - Math.pow(1 - p2, 3)); alpha *= Math.min(p2, Math.min(1, timeLeft / 0.3));
  }

  const { width, height } = ctx.canvas;
  const x = (style.x / 100) * width + offsetX * (width / 1920);
  const y = (style.y / 100) * height + offsetY;
  const scaledFontSize = Math.max(12, Math.round((style.fontSize / 1080) * Math.max(width, height)));
  const rotationRad = ((style.rotation || 0) * Math.PI) / 180;
  const lines = visibleText.split('\n');
  const lineHeight = scaledFontSize * 1.24;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.rotate(rotationRad);
  ctx.scale(scale, scale);

  ctx.font = `${style.animation === 'karaoke' ? 800 : 700} ${scaledFontSize}px "${style.fontFamily}", "Noto Sans", "Noto Sans Devanagari", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = style.textAlign || 'center';
  ctx.textBaseline = 'middle';

  let maxLineWidth = 0;
  for (const line of lines) {
    maxLineWidth = Math.max(maxLineWidth, ctx.measureText(line || ' ').width);
  }
  if (style.animation !== 'karaoke') {
    // fit wide text (measured on the FULL content so typing/counting never jitters) into 92% of the frame
    let fullW = 0; for (const line of style.content.split('\n')) fullW = Math.max(fullW, ctx.measureText(line || ' ').width);
    const fitAll = Math.min(1, (width * Math.min(0.92, (style.maxWidth ?? 92) / 100)) / Math.max(1, fullW + scaledFontSize * 1.04));
    if (fitAll < 1) ctx.scale(fitAll, fitAll);
  }
  const padX = scaledFontSize * 0.52;
  const padY = scaledFontSize * 0.28;
  const boxW = maxLineWidth + padX * 2;
  const boxH = lines.length * lineHeight + padY * 1.6;

  if (style.backgroundColor && style.backgroundColor !== 'transparent') {
    ctx.fillStyle = style.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, style.pill ? boxH / 2 : 8);
    ctx.fill();
  }

  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;

  const textOffsetX =
    style.textAlign === 'left'
      ? -maxLineWidth / 2
      : style.textAlign === 'right'
        ? maxLineWidth / 2
        : 0;
  const startY = -((lines.length - 1) * lineHeight) / 2;

  if (style.animation === 'karaoke' && style.words?.length) {
    // whole phrase visible; the word being spoken turns highlightColor and pops slightly
    const ws = style.words, gap = scaledFontSize * 0.34;
    // layout on measured INK extents (glyph bearings differ per word) + ONE constant gap, so every space looks equal;
    // the active-word pop scales around the word's own centre and never changes the layout
    ctx.textAlign = 'left';
    const ink = ws.map((w) => { const m = ctx.measureText(w.text); const l = m.actualBoundingBoxLeft, r = m.actualBoundingBoxRight; return { l, w: Math.max(1, l + r) }; });
    const total = ink.reduce((a, b) => a + b.w, 0) + gap * (ws.length - 1);
    const own = Math.min(1, (width * Math.min(0.9, (style.maxWidth ?? 90) / 100) * 0.96) / Math.max(1, total + scaledFontSize * 0.12));
    const fit = style.fitGroup && project ? Math.min(own, captionGroupFit(ctx, project, style.fitGroup, width, height)) : own; ctx.scale(fit, fit);
    let cx0 = -total / 2;
    ws.forEach((w, i) => {
      const active = time >= w.start && time < w.end + 0.02;
      const k = active ? Math.sin(Math.min(1, (time - w.start) / 0.12) * Math.PI / 2) : 0;
      // pop is mostly vertical (+10 %) and only +2.5 % wide, so it never eats into the equal gaps between words
      ctx.save(); ctx.translate(cx0 + ink[i].w / 2, -k * scaledFontSize * 0.04); ctx.scale(1 + 0.025 * k, 1 + 0.10 * k);
      const ox = -ink[i].w / 2 + ink[i].l;                       // origin so that the ink box is centred
      if (style.strokeWidth && style.strokeWidth > 0) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(1, (style.strokeWidth / 1080) * Math.max(width, height) * 2.2); ctx.strokeStyle = style.strokeColor || '#090A0E'; ctx.textAlign = 'left'; ctx.strokeText(w.text, ox, 0); }
      ctx.textAlign = 'left'; ctx.fillStyle = active ? (style.highlightColor || '#FFD60A') : style.color; ctx.fillText(w.text, ox, 0);
      ctx.restore();
      cx0 += ink[i].w + gap;
    });
    ctx.restore();
    return;
  }
  lines.forEach((line, idx) => {
    const ly = startY + idx * lineHeight;
    if (style.strokeWidth && style.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1, (style.strokeWidth / 1080) * Math.max(width, height) * 2.2);
      ctx.strokeStyle = style.strokeColor || '#090A0E';
      ctx.strokeText(line, textOffsetX, ly);
    }
    ctx.fillStyle = style.color;
    ctx.fillText(line, textOffsetX, ly);
  });

  ctx.restore();
}

function drawRuleOfThirdsGrid(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = Math.max(1, w / 900);
  ctx.setLineDash([6, 4]);

  for (let i = 1; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo((w * i) / 3, 0);
    ctx.lineTo((w * i) / 3, h);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, (h * i) / 3);
    ctx.lineTo(w, (h * i) / 3);
    ctx.stroke();
  }

  // Center crosshair
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 77, 51, 0.65)';
  const cx = w * 0.5;
  const cy = h * 0.5;
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx, cy - 10);
  ctx.lineTo(cx, cy + 10);
  ctx.stroke();

  ctx.restore();
}

export interface ExportResult {
  blobUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface ExportOptions {
  fullDuration?: boolean;
  signal?: AbortSignal;
}

/**
 * Extracts real filmstrip thumbnail data URLs from an uploaded HTML5 video file.
 */
export async function extractVideoThumbnails(objectUrl: string, count = 4): Promise<string[]> {
  if (typeof document === 'undefined') return [];
  return new Promise((resolve) => {
    const vid = document.createElement('video');
    vid.src = objectUrl;
    vid.muted = true;
    vid.playsInline = true;
    vid.crossOrigin = 'anonymous';
    const thumbs: string[] = [];

    vid.onloadedmetadata = async () => {
      const dur = Math.max(0.5, vid.duration || 4);
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 72;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve([]);
        return;
      }

      for (let i = 0; i < count; i++) {
        const target = Math.min(dur - 0.05, (dur * i) / Math.max(1, count));
        await new Promise<void>((res) => {
          const onSeeked = () => {
            vid.removeEventListener('seeked', onSeeked);
            ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
            thumbs.push(canvas.toDataURL('image/jpeg', 0.72));
            res();
          };
          vid.addEventListener('seeked', onSeeked);
          vid.currentTime = Math.max(0, target);
          setTimeout(() => {
            vid.removeEventListener('seeked', onSeeked);
            res();
          }, 900);
        });
      }
      resolve(thumbs);
    };
    vid.onerror = () => resolve([]);
  });
}

/**
 * Renders the timeline to a downloadable video blob via HTMLCanvasElement.captureStream + MediaRecorder.
 */
export async function exportTimelineVideo(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  onProgress: (percent: number, stage: string) => void,
  options: ExportOptions = {}
): Promise<ExportResult> {
  const { width, height } = getCanvasDimensions(
    project.exportSettings.resolution,
    project.exportSettings.aspectRatio,
    0.55
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D export canvas.');
  }

  const fps = Math.min(30, project.exportSettings.frameRate);
  const renderDuration = options.fullDuration ? Math.min(project.duration, 24) : Math.min(project.duration, 5);
  const totalFrames = Math.max(24, Math.round(renderDuration * fps));

  const preferredMimes = [
    'video/mp4;codecs=avc1.42E01E',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const supportedMime =
    typeof MediaRecorder !== 'undefined'
      ? preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || ''
      : '';

  if (!supportedMime || typeof canvas.captureStream !== 'function') {
    onProgress(50, 'Capturing high-res master frame...');
    renderCompositeFrame(ctx, project, assets, cache, 0, false, true);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas export failed'))), 'image/png');
    });
    const safeTitle = project.title.replace(/[^a-zA-Z0-9_-]/g, '_');
    const url = URL.createObjectURL(blob);
    onProgress(100, 'Export complete');
    return {
      blobUrl: url,
      fileName: `${safeTitle}_master.png`,
      mimeType: 'image/png',
      sizeBytes: blob.size,
    };
  }

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType: supportedMime,
    videoBitsPerSecond: Math.max(1_000_000, project.exportSettings.bitrateMbps * 1_000_000 * 0.45),
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: supportedMime }));
    };
  });

  recorder.start(100);

  const frameDelayMs = Math.max(16, Math.round(1000 / fps));
  for (let frame = 0; frame < totalFrames; frame++) {
    if (options.signal?.aborted) {
      recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Export cancelled');
    }
    const timelineTime = (frame / totalFrames) * project.duration;
    renderCompositeFrame(ctx, project, assets, cache, timelineTime, false, true);
    const pct = Math.min(96, Math.round(((frame + 1) / totalFrames) * 95));
    onProgress(pct, `Rendering frame ${frame + 1} / ${totalFrames} (${project.exportSettings.resolution})`);
    await new Promise((r) => setTimeout(r, Math.min(26, frameDelayMs)));
  }

  onProgress(98, 'Encoding & muxing video container...');
  recorder.stop();
  const blob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());

  const ext =
    project.exportSettings.format === 'GIF'
      ? 'webm'
      : supportedMime.includes('mp4')
        ? 'mp4'
        : project.exportSettings.format === 'MOV'
          ? 'mov'
          : 'webm';
  const safeTitle = project.title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'Venoxal_Export';
  const blobUrl = URL.createObjectURL(blob);

  onProgress(100, 'Export complete');
  return {
    blobUrl,
    fileName: `${safeTitle}_${project.exportSettings.resolution}_${project.exportSettings.frameRate}fps.${ext}`,
    mimeType: supportedMime,
    sizeBytes: blob.size,
  };
}
