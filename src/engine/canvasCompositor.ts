import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';
import { applyChromaKeyToImageData, buildCanvasFilterString } from './colorGrading';
import { renderSakuraPetalsOverlay, renderShrineScene } from './shrineRenderer';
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

// Reusable scratch layer for color-graded clips
let gradeLayerCanvas: HTMLCanvasElement | null = null;

function getGradeLayer(w: number, h: number): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!gradeLayerCanvas) gradeLayerCanvas = document.createElement('canvas');
  if (gradeLayerCanvas.width !== w || gradeLayerCanvas.height !== h) {
    gradeLayerCanvas.width = w;
    gradeLayerCanvas.height = h;
  }
  return gradeLayerCanvas.getContext('2d');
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

/**
 * A decoded video frame supplied by the exporter, keyed by clip id. When a frame map is passed to
 * renderCompositeFrame, video clips draw from it instead of seeking the shared <video> elements.
 */
export interface ExternalVideoFrame {
  image: CanvasImageSource;
  width: number;
  height: number;
}

/** Position (seconds) inside the source media that a clip shows at timeline time `time`. */
export function computeClipSourceTime(clip: TimelineClip, time: number): number {
  const relTime = Math.max(0, time - clip.startTime);
  const normProgress = clip.duration > 0 ? relTime / clip.duration : 0;
  const effectiveSpeed = evaluateSpeedMultiplier(clip.speed, clip.speedCurve, normProgress);
  return clip.mediaOffset + relTime * effectiveSpeed;
}

export function renderCompositeFrame(
  ctx: CanvasRenderingContext2D,
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  time: number,
  showGridOverride?: boolean,
  applyCanvasFilter: boolean = true,
  videoFrames?: Map<string, ExternalVideoFrame>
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
      renderVisualClip(ctx, clip, assets, cache, time, cameraPan, filterStr, project, videoFrames);
    }
  }

  // Post-process VFX: Glow, Glitch, Vignette, Film Grain
  applyPostProcessVFX(ctx, width, height, project, time);

  // Render Text / Subtitle Tracks (crisp, unblurred on top)
  const textTracks = project.tracks.filter((t) => t.type === 'text' && t.visible);
  for (const track of textTracks) {
    for (const clip of track.clips) {
      if (time >= clip.startTime && time <= clip.startTime + clip.duration) {
        renderTextClip(ctx, clip, time);
      }
    }
  }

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
  project: StudioProject,
  videoFrames?: Map<string, ExternalVideoFrame>
): void {
  const { width, height } = ctx.canvas;
  const relTime = Math.max(0, time - clip.startTime);
  const sourceTime = computeClipSourceTime(clip, time);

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

  // Color grading: draw the clip onto a scratch layer unfiltered, then composite that layer once
  // with the filter. Filtering every draw call of a procedural scene is orders of magnitude slower.
  const useGradeLayer = clip.kind === 'video' && filterStr !== 'none';
  const layer = useGradeLayer ? getGradeLayer(width, height) : null;
  const outerCtx = ctx;
  if (layer) {
    ctx = layer;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }

  ctx.save();
  if (!layer) {
    ctx.globalAlpha = finalAlpha;
    ctx.globalCompositeOperation = clip.blendMode || 'source-over';
    ctx.filter = 'none';
  }

  // pipX/pipY are 0-100 % of the canvas with 50 = centered (what the editor's sliders set).
  const pipX = (clip.pipX ?? 50) - 50;
  const pipY = (clip.pipY ?? 50) - 50;
  const pipScale = clip.pipScale ?? 1;
  const pipRot = clip.pipRotation ?? 0;

  ctx.translate(
    width * 0.5 + ((transform.x + pipX) / 100) * width + transOffsetX,
    height * 0.5 + ((transform.y + pipY) / 100) * height
  );
  ctx.rotate(((transform.rotation + pipRot) * Math.PI) / 180);
  ctx.scale(transform.scale * transScale * pipScale, transform.scale * transScale * pipScale);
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
  } else if (asset.kind === 'procedural-petals') {
    renderSakuraPetalsOverlay(ctx, width, height, sourceTime, 28);
  } else if (asset.kind === 'video' && videoFrames) {
    const frame = videoFrames.get(clip.id);
    if (frame) {
      const chroma = clip.kind === 'overlay' && project.chromaKey.enabled ? project : null;
      drawFittedMedia(ctx, frame.image, frame.width || width, frame.height || height, width, height, chroma);
    }
  } else if (asset.kind === 'video' || asset.kind === 'image') {
    const el = ensureMediaLoaded(asset, cache);
    if (el) {
      if (el instanceof HTMLVideoElement) {
        if (el.readyState >= 2) {
          const targetT = sourceTime % Math.max(0.1, el.duration || clip.sourceDuration);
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

  if (layer) {
    outerCtx.save();
    outerCtx.globalAlpha = finalAlpha;
    outerCtx.globalCompositeOperation = clip.blendMode || 'source-over';
    outerCtx.filter = filterStr;
    outerCtx.drawImage(layer.canvas, 0, 0);
    outerCtx.restore();
  }
}

function drawFittedMedia(
  ctx: CanvasRenderingContext2D,
  media: CanvasImageSource,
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

function renderTextClip(ctx: CanvasRenderingContext2D, clip: TimelineClip, time: number) {
  const style = clip.textStyle;
  if (!style || !style.content.trim()) return;

  const relTime = Math.max(0, time - clip.startTime);
  const timeLeft = Math.max(0, clip.duration - relTime);

  let alpha = clip.opacity;
  let offsetY = 0;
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
  } else if (style.animation === 'typewriter') {
    const chars = Math.max(1, Math.floor((relTime / Math.min(1.8, clip.duration)) * style.content.length));
    visibleText = style.content.slice(0, chars);
  }

  const { width, height } = ctx.canvas;
  const x = (style.x / 100) * width;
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

  ctx.font = `700 ${scaledFontSize}px "${style.fontFamily}", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = style.textAlign || 'center';
  ctx.textBaseline = 'middle';

  let maxLineWidth = 0;
  for (const line of lines) {
    maxLineWidth = Math.max(maxLineWidth, ctx.measureText(line || ' ').width);
  }
  const padX = scaledFontSize * 0.52;
  const padY = scaledFontSize * 0.28;
  const boxW = maxLineWidth + padX * 2;
  const boxH = lines.length * lineHeight + padY * 1.6;

  if (style.backgroundColor && style.backgroundColor !== 'transparent') {
    ctx.fillStyle = style.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 8);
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
