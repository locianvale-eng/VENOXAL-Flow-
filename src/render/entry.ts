/**
 * Headless render entry. The CLI (scripts/render.mjs) loads this page in Chromium and drives it:
 *   await window.venoxal.setup(job)  -> prepares the canvas and fonts (media loads per stretch of the timeline, see load())
 *   await window.venoxal.frame(t)    -> draws timeline time `t` (seconds), returns PNG data URL
 *   await window.venoxal.renderRange(from, to, opts) -> draws many frames and posts them as raw pixels
 * Frame-by-frame (not real time), so output is deterministic and independent of machine speed.
 */
import { prepareFx } from '../engine/fxRenderer';
import { clipSourceTime, camMotionPx } from '../engine/clipFx';
import { ClipFrames, frameMiddle, loopsOver, readFrameTimes, type FrameTimes } from '../engine/frameTimes';
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/700.css';
import '@fontsource/noto-sans/800.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/900.css';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/700.css';
import { seqFrameReady } from '../engine/mapSprites';
import { prepareGeoSpec, geoFrameReady, geoTileViews, geoMotionPx, prepareStart, prepareTiled, tileHeights, tiledViews, tileRange, usesBase, type GeoSpec } from '../engine/geoRenderer';
import { prepareScene, type SceneSpec } from '../engine/scenes';
import { setGroundFineness } from '../engine/scenes/mapGround';
import { modelCheck } from './modelCheck';
import { probe, watchTexts } from '../engine/scenes/probe';
import { peopleReady } from '../engine/readyPeoplePictures';
import { vehicleGlb as glb, type Vehicle } from '../engine/vehicles3d';
import { prepareScene3D, type Scene3DSpec } from '../engine/scene3dRenderer';
import { planTiles, preloadTiles } from '../engine/tileRenderer';
import type { MediaAsset, StudioProject } from '../types/studio';
import { type Finish, FinishPass, finishOf, finishScenes, gainAt, meanColor, sceneGain, withTexts } from '../engine/finish';
import { createMediaElementCache, ensureMediaLoaded, type ExternalVideoFrame, renderCompositeFrame, renderTextLayer } from '../engine/canvasCompositor';
import { getCanvasDimensions } from '../engine/exportEstimator';
import { buildCanvasFilterString } from '../engine/colorGrading';
import { evaluateSpeedMultiplier } from '../engine/timelineEngine';
import { loadHeightTiles } from '../engine/mapTerrain';
import { eraGaps, needsTiles, mapHeightKeys, mapMotion, mapTileKeys, prepareMap, type MapSpec } from '../engine/scenes/mapScene';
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

/** decoders of the clips on screen, by clip id; false = this browser cannot decode the file, the <video> element does it */
const readers = new Map<string, ClipFrames | false>();
let clipPictures = new Map<string, ExternalVideoFrame>();
/** frame times of the video files in use, kept for the whole render */
const frameTimes = new Map<string, FrameTimes | null>();

const once = (el: EventTarget, ev: string) =>
  new Promise<void>((res) => el.addEventListener(ev, () => res(), { once: true }));

function tileKeys(a: MediaAsset, width: number, height: number): string[] {
  const spec = a.spec as GeoSpec | undefined, bm = spec?.basemap;
  if (a.kind !== 'procedural-geo' || !spec || !bm?.source) return [];
  const views = geoTileViews(spec, a.duration, width, height);
  return planTiles({ source: bm.source, ...tileRange(bm), under: usesBase(bm) }, tiledViews(spec, views));
}
/** tile keys ("source/z/x/y") the job needs -- the CLI downloads the missing ones before setup(). */
async function plan(job: RenderJob, scale = 1): Promise<string[]> {
  const p = hydrateProject(job.project);
  const { width, height } = getCanvasDimensions(p.exportSettings.resolution, p.exportSettings.aspectRatio, scale);
  const set = new Set<string>();
  for (const a of Object.values(job.assets ?? {})) if (a.kind === 'procedural-geo' && a.spec) { await prepareStart(a.spec as GeoSpec, width, height); tileKeys(a, width, height).forEach((k) => set.add(k)); const g = a.spec as GeoSpec | undefined; if (g?.basemap?.source) tileHeights(g, geoTileViews(g, a.duration, width, height)).forEach((k) => set.add(k)); }
  for (const a of Object.values(job.assets ?? {})) { // ready-made maps that come close
    const m = a.spec as MapSpec | undefined; if (a.kind !== 'procedural-scene' || m?.scene !== 'map' || !needsTiles(m)) continue;
    await prepareMap(m, width, height, a.duration); [...mapTileKeys(m, width, height, a.duration), ...mapHeightKeys(m, width, height, a.duration)].forEach((k) => set.add(k));
  }
  return [...set];
}

/** places on maps with old borders for which the old maps have none */
async function gaps(job: RenderJob): Promise<string[]> {
  const p = hydrateProject(job.project), { width, height } = getCanvasDimensions(p.exportSettings.resolution, p.exportSettings.aspectRatio, 0.5), out: string[] = [];
  for (const a of Object.values(job.assets ?? {})) { const m = a.spec as MapSpec | undefined; if (a.kind !== 'procedural-scene' || m?.scene !== 'map' || m.era === undefined) continue; const l = await eraGaps(m, width, height, a.duration); if (l.length) out.push(`${m.era}: the old maps have no borders for what is today ${l.slice(0, 8).join(', ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}; only the land is shown there`); }
  return [...new Set(out)];
}

async function setup(job: RenderJob, scale = 1, fine = 1) {
  setGroundFineness(fine);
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
  document.body.appendChild(canvas); pass = null; layers = []; scenes = finishScenes(project);
  await Promise.all(['400 20px "Noto Sans"', '700 20px "Noto Sans"', '800 20px "Noto Sans"', '700 20px "Noto Sans Devanagari"', '800 20px "Montserrat"', '700 20px "Montserrat"'].map((f) => document.fonts.load(f, 'Aअ')));
  return { width, height, duration: project.duration, fps: project.exportSettings.frameRate };
}

const prepared = new Map<string, MediaAsset>();   // assets as given in the job; `assets` holds the working copies of the prepared ones
/** the scenes on screen somewhere in [from, to] */
function assetsBetween(from: number, to: number): Set<string> {
  const ids = new Set<string>();
  for (const track of project.tracks) for (const c of track.clips) if (c.assetId && assets[c.assetId] && c.startTime <= to + 1e-6 && c.startTime + c.duration >= from - 1e-6) ids.add(c.assetId);
  return ids;
}
/**
 * Loads what the given stretches of the timeline need and lets go of everything else, so a one-hour video needs no more
 * memory than a one-minute one (a close-up map alone holds a picture of up to 100 MB).
 */
async function load(...spans: [number, number][]) {
  const want = new Set(spans.flatMap(([a, b]) => [...assetsBetween(a, b)]));
  for (const [id, original] of prepared) if (!want.has(id)) {
    const v = cache.videos.get(id); if (v) { v.removeAttribute('src'); v.load(); cache.videos.delete(id); }
    cache.images.delete(id); assets[id] = original; prepared.delete(id);   // prepared data hangs on the copied spec and goes with it
  }
  for (const track of project.tracks) for (const c of track.clips) if (c.assetId && !want.has(c.assetId)) { const r = readers.get(c.id); if (r) r.close(); readers.delete(c.id); }
  for (const id of want) {
    if (prepared.has(id)) continue;
    const original = assets[id], a = (assets[id] = original.spec ? { ...original, spec: structuredClone(original.spec) } : original);
    await prepare(a, canvas.width, canvas.height); prepared.set(id, original);
  }
}
async function prepare(a: MediaAsset, width: number, height: number) {
  if (a.kind === 'procedural-geo' && a.spec) {
    await prepareGeoSpec(a.spec as never);
    await prepareStart(a.spec as GeoSpec, width, height); await prepareTiled(a.spec as GeoSpec, a.duration, width, height);
    const keys = tileKeys(a, width, height);
    if (keys.length) { const miss = await preloadTiles(keys); if (miss) console.warn(`${miss}/${keys.length} map tiles missing (blank areas will show sea colour)`); }
  }
  if (a.kind === 'procedural-fx' && a.spec) await prepareFx(a.spec as never);
  if (a.kind === 'procedural-scene' && a.spec) {
    await prepareScene(a.spec as SceneSpec, width, height, a.duration);
    const m = a.spec as unknown as MapSpec, keys = m.scene === 'map' ? mapTileKeys(m, width, height, a.duration) : []; if (keys.length) await preloadTiles(keys); if (m.scene === 'map') await loadHeightTiles(mapHeightKeys(m, width, height, a.duration));
  }
  if (a.kind === 'procedural-3d' && a.spec) await prepareScene3D(a.spec as Scene3DSpec);
  const el = ensureMediaLoaded(a, cache);
  if (el instanceof HTMLImageElement) await el.decode().catch(() => {});
  else if (el instanceof HTMLVideoElement) {
    if (el.readyState < 2) await once(el, 'loadeddata');
    // only for the element, see draw()
    if (a.objectUrl && !frameTimes.has(a.objectUrl)) frameTimes.set(a.objectUrl, await readFrameTimes(a.objectUrl));
  }
}

// ---- the finish (finish.ts): picture without texts, blurred by its own movement, coloured; then the texts on top
let pass: FinishPass | null = null, scenes: ReturnType<typeof finishScenes> = [], layers: CanvasRenderingContext2D[] = [];
const finishSpec = () => (project as { finish?: Finish }).finish;
/** the two moments of a scene that say how light it is */
const looksAt = (s: { start: number; end: number }) => [0.35, 0.75].map((k) => s.start + (s.end - s.start) * k);
/** scenes that are on screen in [a, b] and not measured yet (and the one before, for the transition) */
const unmeasured = (a: number, b: number) => (finishSpec() ? scenes.filter((s, i) => !s.gain && s.end >= a && (s.start <= b) || (!s.gain && scenes[i + 1] && scenes[i + 1].over > 0 && scenes[i + 1].start <= b && scenes[i + 1].start + scenes[i + 1].over >= a)) : []);
async function measure(list: typeof scenes) { if (!list.length) return; const f = finishOf(finishSpec()!); for (const s of list) { const m = [0, 0, 0]; for (const t of looksAt(s)) { await load([t, t]); await drawRaw(t, null); meanColor(scratch).forEach((v, i) => (m[i] += v / 2)); } s.gain = sceneGain(m as [number, number, number], f, f.match); } }
const layer = (i: number) => { if (!layers[i]) { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; layers[i] = c.getContext('2d')!; } return layers[i]; };
async function drawFinished(t: number, withText: boolean) {
  const f = finishSpec()!, W = canvas.width, H = canvas.height, fps = project.exportSettings.frameRate || 30; pass ??= new FinishPass(W, H, f);
  const n = Math.max(1, Math.min(pass.f.blur, Math.round(motion(t, fps, true) / 6))), acc = layer(0), mask = layer(1), texts = layer(2);
  for (let k = 0; k < n && n > 1; k++) { await drawRaw(Math.max(0, t + (k / (n - 1) - 0.5) * (0.5 / fps)), null); acc.globalAlpha = 1 / (k + 1); acc.drawImage(scratch, 0, 0); }
  mask.clearRect(0, 0, W, H); await drawRaw(t, mask); texts.globalCompositeOperation = 'copy'; texts.drawImage(scratch, 0, 0); texts.globalCompositeOperation = 'destination-in'; texts.drawImage(mask.canvas, 0, 0);
  // standing still: one drawing is enough, the texts lie exactly on themselves
  ctx.drawImage(pass.run(n > 1 ? acc.canvas : scratch, texts.canvas, gainAt(scenes, t), Math.round(t * fps)), 0, 0); if (withText) renderTextLayer(ctx, project, t); return n;
}
async function draw(t: number, withText = true) {
  if (finishSpec()) { await drawFinished(t, withText); return; }
  await drawRaw(t);
  const grade = gradeOf();
  ctx.filter = /^brightness\(1\.000\) contrast\(1\.000\) saturate\(1\.000\)$/.test(grade) ? 'none' : grade;   // no grade: a plain copy is 20x cheaper
  ctx.drawImage(scratch, 0, 0);
  ctx.filter = 'none';
  // captions/text on top of the graded picture (never graded, blurred or blended by transitions)
  if (withText) renderTextLayer(ctx, project, t);
}
const gradeOf = () => buildCanvasFilterString(project.adjustments, project.effects, project.preferences.smartHdr, project.filterIntensity ?? 100);

/** the bare picture on `scratch`; `texts`: a layer to note the texts on, or null = leave the texts out */
async function drawRaw(t: number, texts?: CanvasRenderingContext2D | null) {
  // sequence inserts (Blender renders): decode the frame needed now before the synchronous draw
  for (const track of project.tracks) {
    if (!track.visible) continue;
    for (const clip of track.clips) {
      if (t < clip.startTime || t > clip.startTime + clip.duration || !clip.assetId) continue;
      const asset = assets[clip.assetId];
      // cut-outs: the frame that is on now, in an overlay or standing on a map
      const cuts = asset?.kind === 'procedural-fx' ? (asset.spec as { items?: any[] }).items : asset?.kind === 'procedural-scene' ? (asset.spec as { elements?: any[] })?.elements : null;
      for (const c of Array.isArray(cuts) ? cuts : []) if (c?.type === 'cutout') { const urls = c.urls ?? c.frames?.map((f: any) => f.image) ?? [], p = t - clip.startTime - (c.t ?? (c.frames ? 0.4 : 0)); if (urls.length && p > -0.1 && !(c.dur && p > c.dur + 0.5)) await seqFrameReady({ urls, fps: c.fps || 1, loop: c.loop !== false }, Math.max(0, p)); }
      if (asset?.kind === 'image-seq') await seqFrameReady(asset.spec as never, Math.max(0, t - clip.startTime) * (clip.speed || 1) + (clip.mediaOffset || 0));
      if (asset?.kind === 'procedural-geo' && (asset.spec as { inserts?: unknown[] } | undefined)?.inserts?.length) await geoFrameReady(asset.spec as never, Math.max(0, t - clip.startTime));
    }
  }
  // The exact frame of every active video clip, then draw.
  clipPictures = new Map();
  for (const track of project.tracks) {
    if (!track.visible) continue;
    for (const clip of track.clips) {
      if (t < clip.startTime || t > clip.startTime + clip.duration || !clip.assetId) continue;
      const asset = assets[clip.assetId];
      if (!asset || asset.kind !== 'video') continue;
      const v = ensureMediaLoaded(asset, cache) as HTMLVideoElement;
      if (!readers.has(clip.id)) readers.set(clip.id, (asset.objectUrl && (await ClipFrames.open(asset.objectUrl, canvas.width, canvas.height))) || false);
      const rel = Math.max(0, t - clip.startTime);
      const speed = evaluateSpeedMultiplier(clip.speed, clip.speedCurve, clip.duration > 0 ? rel / clip.duration : 0);
      const src = clipSourceTime(clip, rel, () => clip.mediaOffset + rel * speed), vd = v.duration || clip.sourceDuration;
      const reader = readers.get(clip.id);
      if (reader) { const image = await reader.get(src, loopsOver(reader.times, clip)); if (image) { clipPictures.set(clip.id, { image, width: image.width, height: image.height }); continue; } }
      const ft = frameTimes.get(asset.objectUrl ?? '');
      const target = ft ? frameMiddle(ft, src, loopsOver(ft, clip)) : clip.remap?.length ? Math.max(0, Math.min(src, vd - 0.001)) : src % Math.max(0.1, vd);
      if (Math.abs(v.currentTime - target) > 0.001) {
        v.currentTime = target;
        await once(v, 'seeked');
        await new Promise<void>((res) => { v.requestVideoFrameCallback?.(() => res()); setTimeout(res, 50); });   // "seeked" can come before the picture
      }
      if (v.readyState >= 2) clipPictures.set(clip.id, { image: v, width: v.videoWidth, height: v.videoHeight });
    }
  }
  // Per-primitive ctx.filter is ~50x slower in software raster, so draw ungraded to a scratch canvas
  // and apply the colour grade once to the whole frame.
  const paint = () => renderCompositeFrame(sctx, project, assets, cache, t, false, false, clipPictures, false);
  const draw = () => { if (texts === undefined) paint(); else withTexts(texts, canvas.width, canvas.height, paint); };
  draw(); if (await peopleReady()) { if (texts) texts.clearRect(0, 0, canvas.width, canvas.height); draw(); await peopleReady(); }   // a ready person was not decoded yet
}

async function frame(t: number) {
  await measure(unmeasured(t, t));
  await load([t, t]);
  await draw(t);
  return canvas.toDataURL('image/png');
}

/** how much there is to see at second t: the share of the picture that differs from its surroundings (captions left out). Under 0.02 = one flat colour */
async function detail(t: number): Promise<number> {
  await load([t, t]); await draw(t, false); const w = 90, h = Math.max(8, Math.round((w * canvas.height) / canvas.width)), c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = (a: number, b: number) => { const i = (b * w + a) * 4; return d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; }; let n = 0, all = 0;
  for (let b = 2; b < h - 2; b++) for (let a = 2; a < w - 2; a++) { all++; if (Math.abs(g(a, b) - (g(a - 2, b) + g(a + 2, b) + g(a, b - 2) + g(a, b + 2)) / 4) > 1.6) n++; }
  return n / all;
}

/** texts and models of the frames at `times`, with their boxes (fractions of the frame): scripts/look.mjs */
async function look(times: number[]) {
  const out = [];
  for (const t of times) {
    await load([t, t]);
    out.push({ t, ...watchTexts(canvas.width, canvas.height, () => { renderCompositeFrame(sctx, project, assets, cache, t, false, false, undefined, false); probe.caption = true; try { renderTextLayer(sctx, project, t); } finally { probe.caption = false; } }) });
  }
  return out;
}

/** new heights (percent) for the captions, in the order of the job: scripts/fixlook.mjs tries them out */
function captionHeights(ys: (number | undefined)[]) { let i = 0; for (const t of project.tracks) if (t.type === 'text' && t.visible !== false) for (const c of t.clips) if (c.textStyle?.words?.length) { const y = ys[i++]; if (y !== undefined) c.textStyle.y = y; } }

/** camera of the ready-made maps at `times`: speed, moves, and whether the spoken object is in the safe area (scripts/rhythm.mjs) */
async function camera(times: number[]) {
  const out = []; for (const t of times) { await load([t, t]); const c = project.tracks.flatMap((x) => x.clips).filter((x) => t >= x.startTime && t < x.startTime + x.duration && (assets[x.assetId ?? '']?.spec as any)?.scene === 'map').at(-1); const m = c && mapMotion(assets[c.assetId!].spec as any, canvas.width, canvas.height, t - c.startTime); out.push(m ? { t, clip: c!.id, start: c!.startTime, ...m } : null); } return out;
}

/** screen-space camera motion (px per frame) of the busiest map clip at time t */
function motion(t: number, fps: number, maps = false): number {
  let m = 0;
  for (const track of project.tracks) {
    if (!track.visible) continue;
    for (const clip of track.clips) {
      if (t < clip.startTime || t > clip.startTime + clip.duration || !clip.assetId) continue;
      const a = assets[clip.assetId];
      if (a?.kind === 'procedural-geo' && a.spec) m = Math.max(m, geoMotionPx(a.spec as GeoSpec, t - clip.startTime, 1 / fps, canvas.width, canvas.height));
      if (maps && a?.kind === 'procedural-scene' && (a.spec as { scene?: string } | undefined)?.scene === 'map') m = Math.max(m, ((mapMotion(a.spec as any, canvas.width, canvas.height, t - clip.startTime)?.px ?? 0) * Math.min(canvas.width, canvas.height)) / 1080 / fps);
      m = Math.max(m, camMotionPx(clip, t - clip.startTime, 1 / fps, canvas.width, canvas.height));
    }
  }
  return m;
}

/** motion blur: average `maxSamples` sub-frames across a `shutter` fraction of the frame time, only when the camera moves fast */
async function drawBlur(t: number, fps: number, maxSamples = 8, shutter = 0.5, pxPerSample = 5, withText = true) {
  if (finishSpec()) return drawFinished(t, withText);
  const n = Math.max(1, Math.min(maxSamples, Math.round(motion(t, fps) / pxPerSample)));
  if (n < 2) { await draw(t, withText); return 1; }
  const acc = document.createElement('canvas'); acc.width = canvas.width; acc.height = canvas.height;
  const actx = acc.getContext('2d')!;
  for (let k = 0; k < n; k++) {
    await draw(Math.max(0, t + (k / (n - 1) - 0.5) * (shutter / fps)), false);   // picture only
    actx.globalAlpha = 1 / (k + 1);          // progressive average == exact mean of the samples
    actx.drawImage(canvas, 0, 0);
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(acc, 0, 0);
  if (withText) renderTextLayer(ctx, project, t);  // sharp captions at the frame time
  return n;
}

/** loop seam: pixel mix of the picture at tA and at tB (w = weight of tB) */
async function drawMix(tA: number, tB: number, w: number, withText = true) {
  const acc = document.createElement('canvas'); acc.width = canvas.width; acc.height = canvas.height;
  const actx = acc.getContext('2d')!;
  await draw(tA, withText); actx.drawImage(canvas, 0, 0);
  await draw(tB, withText); actx.globalAlpha = w; actx.drawImage(canvas, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(acc, 0, 0);
}

export interface RangeOptions {
  fps: number;
  /** most sub-frames of motion blur (0 = off) */
  blur: number;
  /** seamless loop: seconds of the end blended into the start */
  loop: number;
  /** length of the timeline before the loop cut */
  fullDuration: number;
  /** 'picture' = everything but the texts, 'text' = only the texts on nothing (captions can then change without drawing the scenes again) */
  layer?: 'picture' | 'text';
  /** address that takes the raw frames, one POST each, in order */
  post: string;
}
/** a connection that breaks gets two more tries; the server knows the number of the frame and never takes it twice */
async function post(url: string, body: Blob | null) {
  for (let k = 0; ; k++) try { return await fetch(url, { method: 'POST', body }); } catch (e) { if (k === 2) throw e; await new Promise((res) => setTimeout(res, 150 * (k + 1))); }
}
/**
 * Draws frames from..to-1 and posts them as raw RGBA. No PNG in between: packing and unpacking PNGs took longer than
 * drawing most scenes. The next frame is drawn while the last one is on its way. An empty body means "same as before".
 */
async function renderRange(from: number, to: number, o: RangeOptions) {
  let sending: Promise<void> = Promise.resolve(), failed: Error | null = null, last: Uint32Array | null = null, blurred = 0, repeated = 0;
  const { width, height } = canvas, a = from / o.fps, b = to / o.fps, pad = o.blur ? 0.5 / o.fps : 0;
  if (o.layer !== 'text') { await measure(unmeasured(a - pad, b + pad)); if (o.loop && a < o.loop) await measure(unmeasured(o.fullDuration - o.loop + a, o.fullDuration)); }
  if (o.layer !== 'text') await load([a - pad, b + pad], ...(o.loop && a < o.loop ? [[o.fullDuration - o.loop + a, o.fullDuration] as [number, number]] : []));
  for (let i = from; i < to; i++) {
    const t = i / o.fps;
    const texts = o.layer !== 'picture';
    if (o.layer === 'text') { ctx.clearRect(0, 0, width, height); renderTextLayer(ctx, project, t); }
    else if (o.loop && t < o.loop) await drawMix(Math.min(o.fullDuration - 0.01, o.fullDuration - o.loop + t), t, t / o.loop, texts);
    else if (o.blur) blurred += (await drawBlur(t, o.fps, o.blur, 0.5, 5, texts)) > 1 ? 1 : 0;
    else if (finishSpec()) blurred += (await drawFinished(t, texts)) > 1 ? 1 : 0;
    else await draw(t, texts);
    const px = ctx.getImageData(0, 0, width, height).data, now = new Uint32Array(px.buffer);
    let same = last !== null;
    if (last) for (let k = 0; k < now.length; k++) if (now[k] !== last[k]) { same = false; break; }
    if (same) repeated++; else last = now;
    await sending; if (failed) throw failed;
    // a Blob goes out about six times faster than the bare array
    sending = post(`${o.post}?n=${i}`, same ? null : new Blob([px])).then((r) => { if (!r.ok) failed = new Error(`frame ${i} was refused (${r.status})`); }, (e) => { failed = new Error(`frame ${i} did not get through: ${(e as Error).message}`); });
  }
  await sending; if (failed) throw failed;
  return { blurred, repeated };
}

/** a built-in vehicle as a GLB file, base64 (scripts/dev/make-vehicles.mjs) */
const vehicleGlb = async (kind: Vehicle, color?: string) => { const b = new Uint8Array(await glb(kind, color)); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
(window as any).venoxal = { setup, frame, detail, look, captionHeights, camera, plan, gaps, renderRange, modelCheck, vehicleGlb };
