/**
 * Headless render entry. The CLI (scripts/render.mjs) loads this page in Chromium and drives it:
 *   await window.venoxal.setup(job)  -> prepares canvas + preloads media
 *   await window.venoxal.frame(t)    -> draws timeline time `t` (seconds), returns PNG data URL
 * Frame-by-frame (not real time), so output is deterministic and independent of machine speed.
 */
import { prepareFx } from '../engine/fxRenderer';
import { clipSourceTime, camMotionPx } from '../engine/clipFx';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans/800.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/900.css';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/700.css';
import { seqFrameReady } from '../engine/mapSprites';
import { prepareGeoSpec, geoFrameReady, geoTileViews, geoMotionPx, prepareStart, prepareTiled, tileHeights, tiledViews, type GeoSpec } from '../engine/geoRenderer';
import { prepareScene, type SceneSpec } from '../engine/scenes';
import { modelCheck } from './modelCheck';
import { prepareScene3D, type Scene3DSpec } from '../engine/scene3dRenderer';
import { planTiles, preloadTiles } from '../engine/tileRenderer';
import type { MediaAsset, StudioProject } from '../types/studio';
import { createMediaElementCache, ensureMediaLoaded, renderCompositeFrame, renderTextLayer } from '../engine/canvasCompositor';
import { getCanvasDimensions } from '../engine/exportEstimator';
import { buildCanvasFilterString } from '../engine/colorGrading';
import { evaluateSpeedMultiplier } from '../engine/timelineEngine';
import { hydrateProject } from '../engine/projectStorage';

export interface RenderJob {
  project: Partial<StudioProject>;
  /** assets by id. For file media set `objectUrl` to a URL the page can fetch (CLI rewrites local paths). */
  assets?: Record<string, MediaAsset>;
}

const cache = createMediaElementCache();
let project: StudioProject;
let assets: Record<string, MediaAsset> = {};
let canvas: HTMLCanvasElement;
let ctx: CanvasRenderingContext2D;
let scratch: HTMLCanvasElement;
let sctx: CanvasRenderingContext2D;

const once = (el: EventTarget, ev: string) =>
  new Promise<void>((res) => el.addEventListener(ev, () => res(), { once: true }));

function tileKeys(a: MediaAsset, width: number, height: number): string[] {
  const spec = a.spec as GeoSpec | undefined, bm = spec?.basemap;
  if (a.kind !== 'procedural-geo' || !spec || !bm?.source) return [];
  const views = geoTileViews(spec, a.duration, width, height);
  return planTiles({ source: bm.source, minZoom: bm.minZoom, maxZoom: bm.maxZoom }, tiledViews(spec, views));
}
/** tile keys ("source/z/x/y") the job needs -- the CLI downloads the missing ones before setup(). */
async function plan(job: RenderJob, scale = 1): Promise<string[]> {
  const p = hydrateProject(job.project);
  const { width, height } = getCanvasDimensions(p.exportSettings.resolution, p.exportSettings.aspectRatio, scale);
  const set = new Set<string>();
  for (const a of Object.values(job.assets ?? {})) if (a.kind === 'procedural-geo' && a.spec) { await prepareStart(a.spec as GeoSpec, width, height); tileKeys(a, width, height).forEach((k) => set.add(k)); const g = a.spec as GeoSpec | undefined; if (g?.basemap?.source) tileHeights(g, geoTileViews(g, a.duration, width, height)).forEach((k) => set.add(k)); }
  return [...set];
}

async function setup(job: RenderJob, scale = 1) {
  project = hydrateProject(job.project);
  assets = job.assets ?? {};
  const { width, height } = getCanvasDimensions(project.exportSettings.resolution, project.exportSettings.aspectRatio, scale);
  canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  ctx = canvas.getContext('2d')!;
  scratch = document.createElement('canvas');
  scratch.width = width;
  scratch.height = height;
  sctx = scratch.getContext('2d')!;
  document.body.appendChild(canvas);
  await Promise.all(['400 20px "Noto Sans"', '700 20px "Noto Sans"', '800 20px "Noto Sans"', '700 20px "Noto Sans Devanagari"', '800 20px "Montserrat"', '700 20px "Montserrat"'].map((f) => document.fonts.load(f, 'Aअ')));
  for (const a of Object.values(assets)) {
    if (a.kind === 'procedural-geo' && a.spec) {
      await prepareGeoSpec(a.spec as never);
      await prepareStart(a.spec as GeoSpec, width, height); await prepareTiled(a.spec as GeoSpec, a.duration, width, height);
      const keys = tileKeys(a, width, height);
      if (keys.length) { const miss = await preloadTiles(keys); if (miss) console.warn(`${miss}/${keys.length} map tiles missing (blank areas will show sea colour)`); }
    }
    if (a.kind === 'procedural-fx' && a.spec) await prepareFx(a.spec as never);
    if (a.kind === 'procedural-scene' && a.spec) await prepareScene(a.spec as SceneSpec, width, height, a.duration);
    if (a.kind === 'procedural-3d' && a.spec) await prepareScene3D(a.spec as Scene3DSpec);
    const el = ensureMediaLoaded(a, cache);
    if (el instanceof HTMLImageElement) await el.decode().catch(() => {});
    else if (el instanceof HTMLVideoElement && el.readyState < 2) await once(el, 'loadeddata');
  }
  return { width, height, duration: project.duration, fps: project.exportSettings.frameRate };
}

async function draw(t: number, withText = true) {
  // sequence inserts (Blender renders): decode the frame needed now before the synchronous draw
  for (const track of project.tracks) {
    if (!track.visible) continue;
    for (const clip of track.clips) {
      if (t < clip.startTime || t > clip.startTime + clip.duration || !clip.assetId) continue;
      const asset = assets[clip.assetId];
      if (asset?.kind === 'image-seq') await seqFrameReady(asset.spec as never, Math.max(0, t - clip.startTime) * (clip.speed || 1) + (clip.mediaOffset || 0));
      if (asset?.kind === 'procedural-geo' && (asset.spec as { inserts?: unknown[] } | undefined)?.inserts?.length) await geoFrameReady(asset.spec as never, Math.max(0, t - clip.startTime));
    }
  }
  // Seek every active video clip exactly, then draw.
  for (const track of project.tracks) {
    if (!track.visible) continue;
    for (const clip of track.clips) {
      if (t < clip.startTime || t > clip.startTime + clip.duration || !clip.assetId) continue;
      const asset = assets[clip.assetId];
      if (!asset || asset.kind !== 'video') continue;
      const v = ensureMediaLoaded(asset, cache) as HTMLVideoElement;
      const rel = Math.max(0, t - clip.startTime);
      const speed = evaluateSpeedMultiplier(clip.speed, clip.speedCurve, clip.duration > 0 ? rel / clip.duration : 0);
      const src = clipSourceTime(clip, rel, () => clip.mediaOffset + rel * speed), vd = v.duration || clip.sourceDuration;
      const target = clip.remap?.length ? Math.max(0, Math.min(src, vd - 0.001)) : src % Math.max(0.1, vd);
      if (Math.abs(v.currentTime - target) > 0.001) {
        v.currentTime = target;
        await once(v, 'seeked');
      }
    }
  }
  // Per-primitive ctx.filter is ~50x slower in software raster, so draw ungraded to a scratch canvas
  // and apply the colour grade once to the whole frame.
  renderCompositeFrame(sctx, project, assets, cache, t, false, false, undefined, false);
  ctx.filter = buildCanvasFilterString(project.adjustments, project.effects, project.preferences.smartHdr, project.filterIntensity ?? 100);
  ctx.drawImage(scratch, 0, 0);
  ctx.filter = 'none';
  // captions/text on top of the graded picture (never graded, blurred or blended by transitions)
  if (withText) renderTextLayer(ctx, project, t);
}

async function frame(t: number) {
  await draw(t);
  return canvas.toDataURL('image/png');
}

/** screen-space camera motion (px per frame) of the busiest map clip at time t */
function motion(t: number, fps: number): number {
  let m = 0;
  for (const track of project.tracks) {
    if (!track.visible) continue;
    for (const clip of track.clips) {
      if (t < clip.startTime || t > clip.startTime + clip.duration || !clip.assetId) continue;
      const a = assets[clip.assetId];
      if (a?.kind === 'procedural-geo' && a.spec) m = Math.max(m, geoMotionPx(a.spec as GeoSpec, t - clip.startTime, 1 / fps, canvas.width, canvas.height));
      m = Math.max(m, camMotionPx(clip, t - clip.startTime, 1 / fps, canvas.width, canvas.height));
    }
  }
  return m;
}

/** motion blur: average `maxSamples` sub-frames across a `shutter` fraction of the frame time, only when the camera moves fast */
async function frameBlur(t: number, fps: number, maxSamples = 8, shutter = 0.5, pxPerSample = 5) {
  const n = Math.max(1, Math.min(maxSamples, Math.round(motion(t, fps) / pxPerSample)));
  if (n < 2) return { url: await frame(t), n: 1 };
  const acc = document.createElement('canvas'); acc.width = canvas.width; acc.height = canvas.height;
  const actx = acc.getContext('2d')!;
  for (let k = 0; k < n; k++) {
    await draw(Math.max(0, t + (k / (n - 1) - 0.5) * (shutter / fps)), false);   // picture only
    actx.globalAlpha = 1 / (k + 1);          // progressive average == exact mean of the samples
    actx.drawImage(canvas, 0, 0);
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(acc, 0, 0);
  renderTextLayer(ctx, project, t);                // sharp captions at the frame time
  return { url: canvas.toDataURL('image/png'), n };
}

/** loop seam: pixel mix of the picture at tA and at tB (w = weight of tB) */
async function frameMix(tA: number, tB: number, w: number) {
  const acc = document.createElement('canvas'); acc.width = canvas.width; acc.height = canvas.height;
  const actx = acc.getContext('2d')!;
  await draw(tA); actx.drawImage(canvas, 0, 0);
  await draw(tB); actx.globalAlpha = w; actx.drawImage(canvas, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(acc, 0, 0);
  return canvas.toDataURL('image/png');
}

(window as any).venoxal = { setup, frame, plan, frameBlur, frameMix, modelCheck };
