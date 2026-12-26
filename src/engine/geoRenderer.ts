/**
 * Animated map scenes (Geo-explainer style): countries highlight, routes draw, pins pop, camera zooms.
 * Pure function of (spec, t) -> deterministic, so it renders identically in the app and in the headless CLI.
 * All times in the spec are seconds relative to the start of the clip.
 */
import { autoMoves, cameraAtKeys, lonLatToWorld, makeView, nearLon, projectLonLat, type Cam, type CamKey, type Motion, type View } from './mapCamera';
import { addFlyer, drawBefore, MELT, recentre, startOf, type After, type Pose } from './flight';
import { finishGround, groundCam, heightAt, heightScale, liftPoint, loadHeightTiles, planHeights, prepareHeights, restHeight } from './mapTerrain';
import { BASE_ZOOM, drawBase, prepareBase } from './scenes/baseMap';
import { renderTiles, getLandMask } from './tileRenderer';
import { maskEdge, poolC } from './maskOps';
import { visibleAnchor, freeLabelSpot, polylineBoxes, type Box } from './labelAnchor';
import {
  geoPath, geoTransform, geoNaturalEarth1, geoMercator, geoEquirectangular, geoOrthographic, geoInterpolate, geoGraticule10,
  type GeoProjection,
} from 'd3-geo';
import { drawOsm, drawClouds, drawDecals, drawGlowLines, drawProps, drawTints, metresPerPixel, type OverlaySpec, type LL as OLL } from './mapOverlays';
import { flagImage, flagReady } from './flags';
import { fillWithFlag } from './flagShapes';
export { flagImage };
import { prepareModels, renderModels, type MapModel, type Sun } from './mapModels';
import { prepareSprites, drawSprites, drawCallouts, drawAreas, drawInserts, drawAtmosphere, type SpriteSpec } from './mapSprites';
import { centroidOf, countryName, findCountry, suggestCountries, worldFeatures, type LonLat } from './geoData';

export type GeoEase = 'linear' | 'inOut' | 'out' | 'kick';
export interface GeoCameraKey { t: number; center: LonLat | string; zoom?: number; ease?: GeoEase; pitch?: number; bearing?: number; dur?: number; drift?: { zoom?: number; lon?: number; lat?: number; bearing?: number; pitch?: number } }
export interface GeoCountry {
  name: string; color?: string; t?: number; dur?: number; label?: string | boolean; flag?: boolean; lang?: 'en' | 'hi';
  /** "flag" = the flag of the country fills its shape (raised edge, white outline); without it: a colour */
  fill?: 'flag' | 'color'; /** how the flag comes in (default pop) */ enter?: 'pop' | 'wipe';
  /** fill opacity (default 0.55 on photo/satellite maps; the colour stays clean, light and shade of the ground show through) */
  alpha?: number;
  /** soft LIGHT glow along the edge, px (default 14; 0 = off) */
  glow?: number;
  /** crisp outline width in px (default 2.5; 0 = off) and colour (default white) */
  stroke?: number | { width?: number; color?: string };
  /** animated wipe-in direction (default 'left'; 'none' = plain fade) */
  wipe?: 'left' | 'right' | 'up' | 'down' | 'none';
  /** clip the fill to land using the satellite water mask (default true on tile maps) */
  clipToLand?: boolean;
  /** metres the 50m polygon may miss the real coast by (default 2500); the clipped fill grows by this much before the land clip */
  coastSlackM?: number;
  /** zoom range over which the (coarse) polygon fades out so it never shows its straight edges against the sharp satellite (default [9.5, 11]) */
  fadeZoom?: [number, number];
}
export interface GeoRoute { points: (LonLat | string)[]; t: number; dur: number; /** second in which it is gone again */ until?: number; color?: string; width?: number; dashed?: boolean; arrow?: boolean; label?: string; straight?: boolean }
export interface GeoPin { at: LonLat | string; t: number; label?: string; color?: string; flag?: boolean; size?: number; lang?: 'en' | 'hi' }
export interface GeoLabel { at: LonLat | string; text: string; t: number; dur?: number; size?: number; color?: string }
export interface GeoTheme { water: string; land: string; border: string; highlight: string; text: string; graticule?: string }
export interface GeoSpec extends OverlaySpec, SpriteSpec {
  /** 3D GLB models standing on the satellite map (tile maps only); `sun` sets the light direction to match the imagery */
  models?: MapModel[]; sun?: Sun;
  /** default label language for countries without their own lang ('en' | 'hi') */
  lang?: 'en' | 'hi';
  /** crossfade to a flat paper-style vector map (e.g. to introduce an old-map segment) */
  paper?: { t: number; dur?: number; until?: number };
  /** vertical band (fractions of the height) kept free of labels/pills for captions; default [0.6, 0.74] on portrait */
  captionBand?: [number, number];
  projection?: 'naturalEarth' | 'mercator' | 'equirectangular' | 'orthographic';
  theme?: keyof typeof THEMES | GeoTheme;
  camera?: GeoCameraKey[];
  /** camera between the given moves: lively (default) = a new small move every 1.5-3 s, calm = slow drift, still */ motion?: Motion; seed?: number;
  /** the scene before: this one goes on from its camera */ after?: After;
  countries?: GeoCountry[];
  routes?: GeoRoute[];
  pins?: GeoPin[];
  labels?: GeoLabel[];
  graticule?: boolean;
  borders?: boolean;
  font?: string;
  /** Photo-real raster basemap (equirectangular image, e.g. Natural Earth shaded relief). Forces mercator. */
  basemap?: { url?: string; file?: string; library?: string; dim?: number; highlightAlpha?: number;
    /** satellite tile pyramid (perspective camera: zoom is real Web-Mercator zoom, pitch/bearing in camera keys) */
    source?: string; minZoom?: number; maxZoom?: number; sat?: number; contrast?: number; water?: boolean; harmonise?: number;
    /** haze near the horizon 0..1 (default 1 = a thin band), shallow-sea band px at 1080 (default 24), open-sea rule (seaMask.ts) */ haze?: number; seaBand?: number;
    /** height of the mountains when the camera is tilted: 1 = natural look (default), 0 = flat, 2 = twice as high */ relief?: number;
    /** false = no ready-made satellite map under the tiles (it carries all wide shots) */ base?: boolean; sea?: import("./seaMask").SeaMaskOpts };
}

export const THEMES = {
  paper: { water: '#cfe3ee', land: '#f4ecd8', border: '#b9a98a', highlight: '#e8554e', text: '#2b2b2b', graticule: 'rgba(0,0,0,0.06)' },
  dark: { water: '#0b1620', land: '#1f2f3d', border: '#3a4f62', highlight: '#ffb300', text: '#f2f6f9', graticule: 'rgba(255,255,255,0.05)' },
  vivid: { water: '#2a6fdb', land: '#f7f3e3', border: '#d6cfae', highlight: '#ff5a36', text: '#16202a', graticule: 'rgba(255,255,255,0.12)' },
  mono: { water: '#e9edf1', land: '#ffffff', border: '#c4ccd4', highlight: '#1d6ef2', text: '#18222c', graticule: 'rgba(0,0,0,0.05)' },
} satisfies Record<string, GeoTheme>;

const FONT = "'Noto Sans','Noto Sans Devanagari','Segoe UI',Arial,sans-serif";
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);
const ease = (k: GeoEase | undefined, x: number) => (k === 'linear' ? x : k === 'out' ? 1 - (1 - x) ** 3 : smooth(x));
const hex2rgba = (c: string, a: number) => {
  const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return c;
  const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Resolves all names in a spec; throws a helpful error for unknown countries. Also returns flag images to preload. */
export function prepareGeoSpec(spec: GeoSpec): Promise<void> {
  const names = new Set<string>();
  const chk = (n: unknown) => { if (typeof n === 'string' && !/^-?\d/.test(n)) names.add(n); };
  spec.countries?.forEach((c) => chk(c.name)); spec.pins?.forEach((p) => chk(p.at)); spec.labels?.forEach((l) => chk(l.at));
  spec.routes?.forEach((r) => r.points.forEach(chk)); spec.camera?.forEach((k) => chk(k.center));
  const jobs: Promise<unknown>[] = [];
  for (const n of names) {
    const c = findCountry(n);
    if (!c) throw new Error(`geo: unknown place "${n}". Did you mean: ${suggestCountries(n).join(', ') || '(no close match)'}?`);
    jobs.push(flagReady(c.alpha2));
  }
  const bu = spec.basemap?.url;
  if (bu) { const im = new Image(); im.src = bu; baseImgs.set(bu, im); jobs.push(im.decode().catch(() => { throw new Error('geo: basemap image failed to load: ' + bu); })); }
  jobs.push(prepareSprites(spec));
  if (spec.models?.length) jobs.push(prepareModels(spec.models));
  return Promise.all(jobs).then(() => undefined);
}

let scratchC: HTMLCanvasElement | null = null;
function scratch(w: number, h: number): HTMLCanvasElement { if (!scratchC) scratchC = document.createElement('canvas'); if (scratchC.width !== w || scratchC.height !== h) { scratchC.width = w; scratchC.height = h; } return scratchC; }
const baseImgs = new Map<string, HTMLImageElement>();
function basemapImage(spec: GeoSpec): HTMLImageElement | null {
  const url = spec.basemap?.url; if (!url) return null;
  let im = baseImgs.get(url);
  if (!im) { im = new Image(); im.src = url; baseImgs.set(url, im); }
  return im.complete && im.naturalWidth ? im : null;
}
function drawBasemap(ctx: CanvasRenderingContext2D, im: HTMLImageElement, proj: GeoProjection, width: number, height: number) {
  const W = im.naturalWidth, H = im.naturalHeight, step = 2;
  const x0 = proj([0, 0])![0], b = proj([1, 0])![0] - x0; // px per degree of longitude (mercator is linear in x)
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const lonL = Math.max(-180, (0 - x0) / b), lonR = Math.min(180, (width - x0) / b);
  if (lonR <= lonL) return;
  const sx = ((lonL + 180) / 360) * W, sw = ((lonR - lonL) / 360) * W, dx = x0 + b * lonL, dw = b * (lonR - lonL);
  for (let y = 0; y < height; y += step) {
    const a = proj.invert!([width / 2, y])![1], c = proj.invert!([width / 2, y + step])![1];
    const sy0 = Math.min(H, Math.max(0, ((90 - a) / 180) * H)), sy1 = Math.min(H, Math.max(0, ((90 - c) / 180) * H));
    if (sy1 - sy0 < 0.01) continue;
    ctx.drawImage(im, sx, sy0, sw, sy1 - sy0, dx, y, dw, step + 0.5);
  }
}
/** which tile sources lie on the ready-made satellite map (test maps and drawn maps do not) */
export const usesBase = (b: NonNullable<GeoSpec['basemap']>) => b.base ?? !['ne', 'dem', 'eoxsim'].includes(b.source ?? '');
function redToAlpha(x: CanvasRenderingContext2D): HTMLCanvasElement { const im = x.getImageData(0, 0, x.canvas.width, x.canvas.height), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 255; } x.putImageData(im, 0, 0); return x.canvas; }
/** places -> screen for the tilted satellite camera; `lift` = world px per metre of height (0 = flat ground) */
function tiledProjection(v: View, lift: number) {
  const gc = groundCam(v, v.zoom0), h0 = lift ? restHeight(gc) : 0, at = (lon: number, lat: number) => { if (!lift) return projectLonLat(v, lon, lat); const [x, y] = lonLatToWorld(nearLon(lon, v.cam.lon), lat, v.cam.zoom); return liftPoint(gc, x - v.cx, y - v.cy, (heightAt(lon, lat, gc) - h0) * lift); };
  // a shape keeps its parts together: every point is taken on the side of the point before it
  let prev: number | null = null;
  const stream = geoTransform({ lineStart() { prev = null; (this as any).stream.lineStart(); }, point(x: number, y: number) { const lon: number = nearLon(x, prev ?? v.cam.lon); prev = lon; const w = lonLatToWorld(lon, y, v.cam.zoom), r = liftPoint(gc, w[0] - v.cx, w[1] - v.cy, lift ? (heightAt(lon, y, gc) - h0) * lift : 0); (this as any).stream.point(r[0], r[1]); } }).stream;
  return Object.assign((p: LonLat) => { const r = at(p[0], p[1]); return r[2] > 0.2 * v.f && r[2] < 60 * v.f ? [r[0], r[1]] : null; }, { stream });
}
/** loads what the satellite camera path needs besides the picture tiles: the ready-made map under it and the mountain heights */
export async function prepareTiled(spec: GeoSpec, duration: number, W: number, H: number): Promise<void> {
  if (!spec.basemap?.source) return; const views = geoTileViews(spec, duration, W, H);
  await Promise.all([prepareHeights(), usesBase(spec.basemap) ? prepareBase(spec, views) : null, loadHeightTiles(tileHeights(spec, views))]);
}
export const tileHeights = (spec: GeoSpec, views: View[]) => ((spec.basemap?.relief ?? 1) > 0 ? planHeights(views.map((v) => ({ ...v.cam, zoom: v.zoom0 }))) : []);
/** tiles are only drawn where the ready-made map underneath is not sharp enough */
/** the finest and coarsest tiles worth loading: where a ready-made map lies under them, wide views never need tiles */
export const tileRange = (b: NonNullable<GeoSpec['basemap']>) => ({ minZoom: b.minZoom ?? (usesBase(b) ? 8 : undefined), maxZoom: b.maxZoom ?? (b.source === 's2' ? 14 : b.source === 'landsat' ? 11 : undefined) });
export const tiledViews = (spec: GeoSpec, views: View[]) => (usesBase(spec.basemap!) ? views.filter((v) => v.zoom0 > BASE_ZOOM[0]) : views);
const starts = new WeakMap<GeoSpec, Cam>(), keyCache = new WeakMap<GeoSpec, { from: unknown; start?: Cam; keys: CamKey[] }>();
function tilesCamKeys(spec: GeoSpec): CamKey[] {
  const start = starts.get(spec), c = keyCache.get(spec); if (c && c.from === spec.camera && c.start === start) return c.keys;
  const given: CamKey[] = [...(spec.camera ?? [])].sort((a, b) => a.t - b.t).map((k) => ({ ...k, center: resolvePoint(k.center), ease: k.ease === 'linear' || k.ease === 'out' || k.ease === 'kick' ? k.ease : 'inOut' as const }));
  if (start && given.length) { const first: CamKey = { t: 0, center: [start.lon, start.lat], zoom: start.zoom, pitch: start.pitch, bearing: start.bearing, drift: { zoom: 0.02 } }; if (given.length > 1 && given[0].t <= 0) given[0] = first; else { given[0] = { ...given[0], t: Math.max(given[0].t, 1.4), ease: 'kick', dur: Math.max(given[0].t, 1.4) - 0.05 }; given.unshift(first); } }
  const keys = autoMoves(given, 900, { motion: spec.motion, seed: spec.seed, zoom: 0.3 }); keyCache.set(spec, { from: spec.camera, start, keys }); return keys;
}
/** finds where the scene before stopped; call before the camera path is used */
export async function prepareStart(spec: GeoSpec, W: number, H: number): Promise<void> { if (!spec.after || starts.has(spec)) return; const s = await startOf(spec.after, W, H, W / 2, H / 2); if (s) starts.set(spec, s.cam); }
addFlyer('geo', {
  prepare: async (spec, W, H, dur) => { await prepareGeoSpec(spec); await prepareStart(spec, W, H); await prepareTiled(spec, dur, W, H); },
  pose: (spec, W, H, t) => ({ cam: cameraAtKeys(tilesCamKeys(spec), t), kind: 'flat', ox: W / 2, oy: H / 2 }),
  draw: (ctx, W, H, spec, t, pose) => renderGeoScene(ctx, W, H, spec, t, pose),
});
/** camera samples for pre-downloading tiles (CLI): views every `dt` s over [0,duration]. */
export { geoFrameReady } from './mapSprites';
export function geoTileViews(spec: GeoSpec, duration: number, W: number, H: number, dt = 0.1): View[] {
  const keys = tilesCamKeys(spec), out: View[] = [];
  for (let t = 0; t <= duration + 1e-6; t += dt) out.push(makeView(cameraAtKeys(keys, t), W, H));
  return out;
}
/** how many screen pixels the camera moves between t and t+dt (0 for non-tiled / static): used to pick motion-blur samples */
export function geoMotionPx(spec: GeoSpec, t: number, dt: number, W: number, H: number): number {
  if (!spec.basemap?.source) return 0;
  const keys = tilesCamKeys(spec), a = cameraAtKeys(keys, t), b = cameraAtKeys(keys, t + dt), va = makeView(a, W, H);
  const r = projectLonLat(va, b.lon, b.lat);
  const shift = r[2] > 0 ? Math.hypot(r[0] - W / 2, r[1] - H / 2) : W;
  return shift + Math.abs(b.zoom - a.zoom) * H * 0.5 + Math.abs(b.bearing - a.bearing) * (W / 90) + Math.abs(b.pitch - a.pitch) * (H / 90);
}
const placeCache = new Map<string, LonLat>();
function resolvePoint(p: LonLat | string): LonLat {
  if (Array.isArray(p)) return p;
  let v = placeCache.get(p);
  if (!v) { const c = findCountry(p); if (!c) throw new Error(`geo: unknown place "${p}"`); v = centroidOf(c.feature); placeCache.set(p, v); }
  return v;
}

function makeProjection(kind: GeoSpec['projection']): GeoProjection {
  return kind === 'mercator' ? geoMercator() : kind === 'equirectangular' ? geoEquirectangular() : kind === 'orthographic' ? geoOrthographic().clipAngle(90) : geoNaturalEarth1();
}

function cameraAt(keys: GeoCameraKey[] | undefined, t: number): { center: LonLat; zoom: number } {
  if (!keys?.length) return { center: [0, 15], zoom: 1 };
  const ks = [...keys].sort((a, b) => a.t - b.t);
  const c = (k: GeoCameraKey): LonLat => resolvePoint(k.center);
  if (t <= ks[0].t) return { center: c(ks[0]), zoom: ks[0].zoom ?? 1 };
  for (let i = 1; i < ks.length; i++) {
    if (t <= ks[i].t) {
      const a = ks[i - 1], b = ks[i];
      const u = ease(b.ease, clamp01((t - a.t) / Math.max(1e-6, b.t - a.t)));
      const ca = c(a), cb = c(b);
      let dx = cb[0] - ca[0]; if (dx > 180) dx -= 360; if (dx < -180) dx += 360; // shortest way round
      const za = a.zoom ?? 1, zb = b.zoom ?? 1;
      return { center: [ca[0] + dx * u, ca[1] + (cb[1] - ca[1]) * u], zoom: Math.exp(Math.log(za) + (Math.log(zb) - Math.log(za)) * u) };
    }
  }
  const l = ks[ks.length - 1]; return { center: c(l), zoom: l.zoom ?? 1 };
}

interface Rect { x: number; y: number; w: number; h: number }
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Draws a label pill; slides it up/down (and keeps it inside the frame) so labels never sit on top of each other. */
function pill(ctx: CanvasRenderingContext2D, placed: Rect[], text: string, x: number, y: number, size: number, theme: GeoTheme, flag: HTMLImageElement | null, alpha: number, accent?: string) {
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `700 ${size}px ${FONT}`;
  const padX = size * 0.6, h = size * 1.7, fw = flag ? size * 1.7 : 0;
  const w = ctx.measureText(text).width + padX * 2 + (flag ? fw + size * 0.4 : 0);
  const W = ctx.canvas.width, H = ctx.canvas.height, gap = size * 0.25;
  const left = Math.max(gap, Math.min(W - w - gap, x - w / 2));
  let top = y - h;
  for (const dy of [0, -1, 1, -2, 2, -3, 3, -4, 4].map((k) => k * (h + gap))) {
    const cand = { x: left, y: Math.max(gap, Math.min(H - h - gap, y - h + dy)), w, h };
    if (!placed.some((r) => overlaps(cand, r))) { top = cand.y; break; }
    top = cand.y;
  }
  placed.push({ x: left, y: top, w, h });
  ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = size * 0.5; ctx.shadowOffsetY = size * 0.15;
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.beginPath(); ctx.roundRect(left, top, w, h, h / 2); ctx.fill();
  ctx.shadowColor = 'transparent';
  if (accent) { ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(left, top, h * 0.35, h, h / 2); ctx.fill(); }
  let tx = left + padX;
  if (flag) { const fh = fw * 0.75; ctx.drawImage(flag, tx, top + (h - fh) / 2, fw, fh); tx += fw + size * 0.4; }
  ctx.fillStyle = '#16202a'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText(text, tx, top + h / 2 + size * 0.04);
  ctx.restore();
}

export function renderGeoScene(ctx: CanvasRenderingContext2D, width: number, height: number, spec: GeoSpec, t: number, pose?: Pose): void {
  if (!pose && spec.after && t < MELT && spec.basemap?.source) { // melts out of the scene before, seen by the same camera
    const now: Pose = { cam: cameraAtKeys(tilesCamKeys(spec), t), kind: 'flat', ox: width / 2, oy: height / 2 };
    if (drawBefore(ctx, width, height, spec.after, t, now)) { const c = poolC('geo-next', width, height); renderGeoScene(c, width, height, spec, t, now); ctx.save(); ctx.globalAlpha = smooth(clamp01(t / MELT)); ctx.drawImage(c.canvas, 0, 0); ctx.restore(); return; }
  }
  const theme: GeoTheme = typeof spec.theme === 'object' ? spec.theme : THEMES[spec.theme ?? 'paper'];
  const tiled = !!spec.basemap?.source;
  let view: View | undefined;
  let cam = tiled ? { center: [0, 0] as LonLat, zoom: 1 } : cameraAt(spec.camera, t);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let proj: any;
  const sphere = { type: 'Sphere' } as const;
  if (tiled) {
    const at = pose ?? { cam: cameraAtKeys(tilesCamKeys(spec), t), kind: 'flat', ox: width / 2, oy: height / 2 } as Pose, c = recentre(at, width, height, width / 2, height / 2);
    const v = makeView(c, width, height); view = v;
    cam = { center: [c.lon, c.lat], zoom: Math.pow(2, c.zoom - 3) };
    proj = tiledProjection(v, 0);
  } else {
    proj = makeProjection(spec.basemap ? 'mercator' : spec.projection);
    proj.translate([width / 2, height / 2]);
    if (!spec.basemap && spec.projection === 'orthographic') {
      proj.rotate([-cam.center[0], -cam.center[1]]).scale((Math.min(width, height) / 2) * 0.95 * cam.zoom);
    } else {
      proj.fitWidth(width, sphere);
      const s0 = proj.scale();
      proj.rotate([0, 0]).scale(s0 * cam.zoom).center(cam.center).translate([width / 2, height / 2]);
    }
  }
  let path = geoPath(proj, ctx);
  const px = Math.min(width, height) / 1080; // resolution-independent line widths
  const feats = worldFeatures(cam.zoom > 2.2 ? 'high' : 'low');

  // water
  ctx.save();
  ctx.fillStyle = theme.water; ctx.fillRect(0, 0, width, height);
  const screen = ctx, bmap = spec.basemap; let landOf: HTMLCanvasElement | null = null, paint: CanvasRenderingContext2D | null = null;
  if (tiled) { // the flat ground goes on its own canvas; mountains, colours, haze and sky are added at the end of the ground
    ctx = poolC('geo-ground', width, height); path = geoPath(proj, ctx); ctx.fillStyle = '#0d2a45'; ctx.fillRect(0, 0, width, height); paint = poolC('geo-paint', width, height);
    const under = usesBase(bmap!) ? drawBase(spec, view!) : null, k = under ? smooth(clamp01((view!.zoom0 - BASE_ZOOM[0]) / (BASE_ZOOM[1] - BASE_ZOOM[0]))) : 1;
    if (under) { ctx.drawImage(under.picture, 0, 0); if (bmap!.dim) { ctx.fillStyle = `rgba(0,0,0,${bmap!.dim})`; ctx.fillRect(0, 0, width, height); } }
    if (k > 0) { ctx.globalAlpha = k; ctx.drawImage(renderTiles(view!, { source: bmap!.source!, ...tileRange(bmap!), sat: bmap!.sat, contrast: bmap!.contrast, dim: bmap!.dim, water: bmap!.water, harmonise: bmap!.harmonise, under: !!under, land: under?.land, ground: under?.picture, seaBand: bmap!.seaBand, sea: bmap!.sea }), 0, 0); ctx.globalAlpha = 1; }
    if (k >= 0.5) landOf = getLandMask(); else if (under) { const lm = poolC('geo-land', width, height); lm.drawImage(under.land, 0, 0); landOf = redToAlpha(lm); }
  }
  if (!tiled && spec.projection === 'orthographic') { ctx.beginPath(); path(sphere); ctx.fillStyle = theme.water; ctx.fill(); }
  if (!tiled && spec.graticule !== false && theme.graticule) { ctx.beginPath(); path(geoGraticule10()); ctx.strokeStyle = theme.graticule; ctx.lineWidth = px; ctx.stroke(); }
  // land
  const bm = tiled ? null : basemapImage(spec);
  if (bm) {
    drawBasemap(ctx, bm, proj, width, height);
    if (spec.basemap!.dim) { ctx.fillStyle = `rgba(0,0,0,${spec.basemap!.dim})`; ctx.fillRect(0, 0, width, height); }
    if (spec.borders !== false) { ctx.beginPath(); for (const f of feats) path(f); ctx.lineWidth = Math.max(0.6 * px, 0.7 * px * Math.sqrt(cam.zoom)); ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.stroke(); }
  } else if (!tiled) { ctx.beginPath(); for (const f of feats) path(f); ctx.fillStyle = theme.land; ctx.fill(); }
  else if (spec.borders === true) { ctx.beginPath(); for (const f of feats) path(f); ctx.lineWidth = 1.2 * px; ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.stroke(); }
  if (!bm && !tiled && spec.borders !== false) { ctx.lineWidth = Math.max(0.5 * px, 0.8 * px * Math.min(2, Math.sqrt(cam.zoom))); ctx.strokeStyle = theme.border; ctx.lineJoin = 'round'; ctx.stroke(); }

  // highlighted countries
  const placed: Rect[] = [];
  if (height > width) { const [b0, b1] = spec.captionBand ?? [0.6, 0.74]; placed.push({ x: 0, y: height * b0, w: width, h: height * (b1 - b0) }); } // keep pills out of the caption zone
  const labels: { text: string; polys: number[][][][]; a: number; flag: HTMLImageElement | null; accent: string; onFlag?: unknown }[] = [];
  const edges = tiled ? poolC('geo-edges', width, height) : null; // outlines go over the colours
  const flagged: { polys: number[][][][]; c: GeoCountry; a2: string; feature: unknown; a: number; top?: [number, number] }[] = [];
  for (const c of spec.countries ?? []) {
    const at = c.t ?? 0, dur = c.dur ?? 0.6, fz = c.fadeZoom ?? [9.5, 11];
    // Natural Earth 50m polygons do not follow the real coast at city zoom: they fade out only once the satellite is very detailed;
    // up to there the fill is clipped to land with the satellite water mask
    const a = ease('inOut', clamp01((t - at) / Math.max(0.01, dur))) * (tiled ? clamp01((fz[1] - view!.zoom0) / Math.max(0.1, fz[1] - fz[0])) : 1);
    if (a <= 0) continue;
    const hit = findCountry(c.name, cam.zoom > 2.2 ? 'high' : 'low');
    if (!hit) throw new Error(`geo: unknown country "${c.name}". Did you mean: ${suggestCountries(c.name).join(', ')}?`);
    const col = c.color ?? theme.highlight;
    const geom = hit.feature.geometry as { type: string; coordinates: any };
    const polys = (geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates) as number[][][][];
    const name = (): string => (typeof c.label === 'string' ? c.label : countryName(hit.alpha2, c.lang ?? spec.lang ?? 'en', hit.feature.properties.name));
    if (c.fill === 'flag') { flagged.push({ polys, c, a2: hit.alpha2 ?? '', feature: hit.feature, a: tiled ? clamp01((fz[1] - view!.zoom0) / Math.max(0.1, fz[1] - fz[0])) : 1 }); if (c.label) labels.push({ text: name(), polys, a, flag: c.flag ? flagImage(hit.alpha2) : null, accent: col, onFlag: hit.feature }); continue; }
    const photo = !!(bm || tiled);
    const fillA = c.alpha ?? (photo ? (spec.basemap!.highlightAlpha ?? 0.55) : 0.9);
    const glow = (c.glow ?? (photo ? 14 : 0)) * px;
    const sw = typeof c.stroke === 'object' ? (c.stroke.width ?? 2.5) : (c.stroke ?? 2.5), sc = typeof c.stroke === 'object' ? (c.stroke.color ?? '#ffffff') : '#ffffff';
    // draw on a scratch layer so the wipe / land clip apply to fill + glow + stroke together
    const L = scratch(width, height), lc = L.getContext('2d')!;
    lc.clearRect(0, 0, width, height);
    const fc = paint ? poolC('geo-fill', width, height) : lc; // on satellite maps the fill is mixed in later, so its colour stays clean
    const lpath = geoPath(proj, lc);
    const land = tiled && (c.clipToLand ?? true) ? landOf : null;
    if (land) {
      // A1: the 50m polygon does not follow the real coast, so fill AND outline come from the fill clipped to the land mask:
      // the outline is the edge of that clipped shape (sits on the real coastline, inland borders stay where the polygon is)
      const mc = poolC('cmask', width, height), mp = geoPath(proj, mc);
      // the 50m polygon is generalised (up to ~2 km inside the real coast): grow it a little so the land it misses is still covered
      const grow = Math.min(60 * px, (c.coastSlackM ?? 2500) / metresPerPixel(proj, [view!.cam.lon, view!.cam.lat]));
      mc.beginPath(); mp(hit.feature as any); mc.fillStyle = '#fff'; mc.fill();
      if (grow > 1) { mc.lineJoin = 'round'; mc.lineWidth = grow * 2; mc.strokeStyle = '#fff'; mc.stroke(); }
      mc.globalCompositeOperation = 'destination-in'; mc.drawImage(land, 0, 0); mc.globalCompositeOperation = 'source-over';
      fc.drawImage(mc.canvas, 0, 0); fc.globalCompositeOperation = 'source-in'; fc.fillStyle = hex2rgba(col, fillA); fc.fillRect(0, 0, width, height); fc.globalCompositeOperation = 'source-over';
      if (sw > 0 || glow > 0) {
        const edge = maskEdge(mc.canvas, Math.max(1, sw * px)), ec = poolC('cedge', width, height);
        ec.drawImage(edge, 0, 0); ec.globalCompositeOperation = 'source-in'; ec.fillStyle = sc; ec.fillRect(0, 0, width, height);
        if (glow > 0) { lc.save(); lc.shadowColor = 'rgba(255,255,255,0.85)'; lc.shadowBlur = glow; lc.globalAlpha = 0.55; lc.drawImage(ec.canvas, 0, 0); lc.restore(); }
        if (sw > 0) lc.drawImage(ec.canvas, 0, 0);
      }
      lc.beginPath(); lpath(hit.feature as any);   // keep the path for the wipe bounds below
    } else {
      lc.beginPath(); lpath(hit.feature as any);
      if (paint) { fc.beginPath(); geoPath(proj, fc)(hit.feature as any); } fc.fillStyle = hex2rgba(col, fillA); fc.fill();
      if (glow > 0) { lc.save(); lc.shadowColor = 'rgba(255,255,255,0.85)'; lc.shadowBlur = glow; lc.lineWidth = Math.max(1, sw * px * 0.8); lc.strokeStyle = 'rgba(255,255,255,0.55)'; lc.stroke(); lc.restore(); }
      if (sw > 0) { lc.lineJoin = 'round'; lc.lineWidth = sw * px; lc.strokeStyle = sc; lc.stroke(); }
    }
    // wipe-in: reveal along a direction following the polygon's own screen bounds
    const wipe = c.wipe ?? 'left';
    if (wipe !== 'none' && a < 1) {
      const bnd = lpath.bounds(hit.feature as any), [bx0, by0] = bnd[0], [bx1, by1] = bnd[1];
      if (isFinite(bx0 + by0 + bx1 + by1)) {
        const horiz = wipe === 'left' || wipe === 'right', rev = wipe === 'right' || wipe === 'down';
        const x0 = Math.max(-width, bx0), x1 = Math.min(2 * width, bx1), y0 = Math.max(-height, by0), y1 = Math.min(2 * height, by1);
        const len = horiz ? x1 - x0 : y1 - y0, soft = Math.max(40 * px, len * 0.15), pos = (rev ? 1 - a : a) * (len + soft) - (rev ? 0 : 0);
        const g = horiz ? (rev ? lc.createLinearGradient(x1, 0, x0, 0) : lc.createLinearGradient(x0, 0, x1, 0)) : (rev ? lc.createLinearGradient(0, y1, 0, y0) : lc.createLinearGradient(0, y0, 0, y1));
        const f = (rev ? a : a) * (len + soft) / Math.max(1, len);   // front position as fraction of len
        const f0 = Math.max(0, f - soft / Math.max(1, len)), f1 = Math.min(1, f);
        g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(Math.min(1, f0), 'rgba(0,0,0,1)'); g.addColorStop(Math.min(1, Math.max(f0 + 1e-4, f1)), 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        void pos; for (const q of paint ? [lc, fc] : [lc]) { q.globalCompositeOperation = 'destination-in'; q.fillStyle = g; q.fillRect(0, 0, width, height); q.globalCompositeOperation = 'source-over'; }
      }
    } else if (a < 1) for (const q of paint ? [lc, fc] : [lc]) { q.globalCompositeOperation = 'destination-in'; q.fillStyle = `rgba(0,0,0,${a})`; q.fillRect(0, 0, width, height); q.globalCompositeOperation = 'source-over'; }
    if (paint) paint.drawImage(fc.canvas, 0, 0);
    (edges ?? ctx).drawImage(L, 0, 0);
    if (c.label) {
      labels.push({ text: name(), polys, a, flag: c.flag ? flagImage(hit.alpha2) : null, accent: col });
    }
  }

  if (spec.areas?.length) drawAreas(ctx, proj, spec.areas, t, px, width, height, (ar) => {
    if (ar.polygon) { const pg = ar.polygon as any[]; return (Array.isArray(pg[0]?.[0]) ? pg : [pg]) as OLL[][]; }
    const hit = ar.country ? findCountry(ar.country, cam.zoom > 2.2 ? 'high' : 'low') : null;
    if (!hit) throw new Error(`geo: area needs polygon or a known country (got "${ar.country}")`);
    const g = hit.feature.geometry as { type: string; coordinates: any };
    return (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat()) as OLL[][];
  }, landOf);

  // terrain-preserving tints, paper-map crossfade, clouds
  if (spec.tints?.length) drawTints(ctx, proj, spec.tints, t, width, height, (tn) => {
    if (tn.polygon) return [tn.polygon as OLL[]];
    const hit = tn.country ? findCountry(tn.country, cam.zoom > 2.2 ? 'high' : 'low') : null;
    if (!hit) throw new Error(`geo: tint needs polygon or a known country (got "${tn.country}")`);
    const g = hit.feature.geometry as { type: string; coordinates: any };
    return (g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((pp: any) => pp[0])) as OLL[][];
  });
  if (spec.paper) {
    const pa = clamp01((t - spec.paper.t) / Math.max(0.01, spec.paper.dur ?? 1)) * (spec.paper.until != null ? clamp01((spec.paper.until - t) / Math.max(0.01, spec.paper.dur ?? 1)) : 1);
    if (pa > 0) {
      const paper = THEMES.paper;
      ctx.save(); ctx.globalAlpha = pa; ctx.fillStyle = paper.water; ctx.fillRect(0, 0, width, height);
      ctx.beginPath(); for (const f of feats) path(f); ctx.fillStyle = paper.land; ctx.fill(); ctx.lineWidth = Math.max(0.8 * px, 1.2 * px); ctx.strokeStyle = paper.border; ctx.stroke(); ctx.restore();
    }
  }
  if (tiled) {
    const gc = groundCam(view!, view!.zoom0), flat = ctx.canvas, relief = bmap!.relief ?? 1, opts = { relief, haze: bmap!.haze }, h = heightScale(gc, relief) > 0;
    // outlines are laid on after the colours, then both are draped over the mountains
    const coloured = spec.countries?.length ? finishGround(flat, gc, { ...opts, relief: 0, haze: 0, paint: paint!.canvas, flatOnly: true }) : null;
    if (coloured) { ctx.drawImage(coloured, 0, 0); ctx.drawImage(edges!.canvas, 0, 0); }
    const done = finishGround(flat, gc, opts); ctx = screen; ctx.drawImage(done, 0, 0);
    proj = tiledProjection(view!, h ? heightScale(gc, relief) : 0); path = geoPath(proj, ctx);
    if (spec.inserts?.length) drawInserts(ctx, proj, spec.inserts, t, view!.zoom0, width, height);
  }
  if (flagged.length) { // flags in the shape of their countries stand on the finished ground
    const land = poolC('geo-flagland', width, height); land.drawImage(ctx.canvas, 0, 0);
    for (const x of flagged) {
      const size = (p: number[][][]) => { const xs = p[0].map((q) => q[0]), ys = p[0].map((q) => q[1]); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); }, big = Math.max(...x.polys.map(size)), pts = x.polys.filter((p) => size(p) > big * 0.05).flatMap((p) => p[0]).map((q) => proj(q as [number, number])).filter((q): q is [number, number] => !!q); if (!pts.length) continue;
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const q of xs) { x0 = Math.min(x0, q); x1 = Math.max(x1, q); } for (const q of ys) { y0 = Math.min(y0, q); y1 = Math.max(y1, q); }
      x.top = [(x0 + x1) / 2, y0]; const draw = geoPath(proj, ctx), mb = draw.bounds({ type: 'Polygon', coordinates: x.polys.reduce((p, q) => (size(q) > size(p) ? q : p)) } as never), aim = { x: mb[0][0], y: mb[0][1], w: mb[1][0] - mb[0][0], h: mb[1][1] - mb[0][1] }; fillWithFlag(ctx, () => draw(x.feature as never), flagImage(x.a2), { a2: x.a2, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, aim, k: (t - (x.c.t ?? 0)) / (x.c.dur ?? 0.75), enter: x.c.enter, alpha: x.a, u: px, ground: land.canvas, raise: Math.min(13, Math.max(5, (Math.min(x1 - x0, y1 - y0) / px) * 0.05)) });
    }
  }
  if (spec.osm?.length) drawOsm(ctx, proj, spec.osm, t, px, view ? view.sinP : 0.5);
  if (spec.clouds) drawClouds(ctx, width, height, spec.clouds, t);

  // (country labels are placed first so pins/routes slide around them). Anchored at the pole of inaccessibility of the
  // VISIBLE part of the country; hidden until enough of it is on screen, then fades in.
  // keep-out boxes (A3): glow lines and pins of this scene (their FULL extent, so a label never jumps when a line starts drawing)
  const keepOut: Box[] = [...placed];
  if (labels.length) {
    for (const gl of spec.glowLines ?? []) {
      const scr: [number, number][] = []; for (const q of gl.points) { const s2 = proj(resolvePoint(q as any)); if (s2) scr.push([s2[0], s2[1]]); }
      if (gl.morph) for (const q of gl.morph.points) { const s2 = proj(resolvePoint(q as any)); if (s2) scr.push([s2[0], s2[1]]); }
      keepOut.push(...polylineBoxes(scr, Math.max(12 * px, 36 * width / 1080)));   // halo reaches ~2.2x the line width
    }
    for (const pin of spec.pins ?? []) { const s2 = proj(resolvePoint(pin.at)); if (s2) keepOut.push({ x: s2[0] - 26 * px, y: s2[1] - 70 * px, w: 52 * px, h: 96 * px }); }
    for (const r of spec.routes ?? []) { const scr: [number, number][] = []; for (const q of r.points) { const s2 = proj(resolvePoint(q)); if (s2) scr.push([s2[0], s2[1]]); } keepOut.push(...polylineBoxes(scr, 14 * px)); }
  }
  for (const lb of labels) {
    const top = !lb.onFlag ? undefined : flagged.find((x) => x.feature === lb.onFlag)?.top as [number, number] | undefined; if (top) { if (top[0] > 0 && top[0] < width && top[1] > 60 * px && top[1] < height) { pill(ctx, placed, lb.text, top[0], top[1] - 24 * px, 28 * px, theme, lb.flag, lb.a, lb.accent); keepOut.push(placed[placed.length - 1]); } continue; }   // over its flag, not on it
    const an = visibleAnchor(lb.polys, (p) => proj(p), width, height, 6 * px);
    if (!an) continue;
    const vis = Math.max(an.fracOfPoly, an.fracOfView * 1.4);          // big countries: judge against the screen
    const f = clamp01((vis - 0.12) / 0.12);                            // hidden below ~12-15 %, full at ~24 %
    if (f <= 0) continue;
    const size = 28 * px; ctx.save(); ctx.font = `700 ${size}px ${FONT}`;
    const pw = ctx.measureText(lb.text).width + size * 1.2 + (lb.flag ? size * 2.1 : 0), ph = size * 1.7; ctx.restore();
    // pill(...) draws with its bottom at y, so its centre is y - ph/2; the anchor itself is centred 24 px*px lower than the pole
    const spot = freeLabelSpot(an.ring, { x: an.x, y: an.y + 24 * px - ph / 2 }, pw, ph, keepOut, width, height);
    pill(ctx, placed, lb.text, spot.x, spot.y + ph / 2, size, theme, lb.flag, lb.a * smooth(f), lb.accent);
    keepOut.push(placed[placed.length - 1]);
  }
  // routes
  for (const r of spec.routes ?? []) {
    const p = clamp01((t - r.t) / Math.max(0.01, r.dur));
    const out = r.until !== undefined ? 1 - clamp01((t - r.until) / 0.4) : 1; if (p <= 0 || out <= 0) continue;
    const pts = r.points.map(resolvePoint);
    const samples: LonLat[] = [];
    const segs = pts.length - 1;
    for (let i = 0; i < segs; i++) {
      const interp = r.straight ? (u: number): LonLat => [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u] : (geoInterpolate(pts[i], pts[i + 1]) as (u: number) => LonLat);
      const n = 64; for (let k = i === 0 ? 0 : 1; k <= n; k++) samples.push(interp(k / n));
    }
    const upto = Math.max(2, Math.round(1 + ease('inOut', p) * (samples.length - 1)));
    const drawn = samples.slice(0, upto);
    const col = r.color ?? theme.highlight, w = (r.width ?? 5) * px;
    ctx.save(); ctx.globalAlpha *= out;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); path({ type: 'LineString', coordinates: drawn });
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = w + 4 * px; ctx.stroke();
    ctx.strokeStyle = col; ctx.lineWidth = w; if (r.dashed) ctx.setLineDash([w * 2.2, w * 1.8]); ctx.stroke();
    ctx.restore();
    const head = proj(drawn[drawn.length - 1]);
    if (head && (r.arrow ?? true)) { ctx.beginPath(); ctx.arc(head[0], head[1], w * 1.5, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 2 * px; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    if (r.label && head && p >= 1) pill(ctx, placed, r.label, head[0], head[1] - w * 2.5, 26 * px, theme, null, clamp01((t - r.t - r.dur) / 0.3) * out, col);
    ctx.restore();
  }

  // glowing lines (draw-on, morph) and ground decals
  if (spec.glowLines?.length) drawGlowLines(ctx, proj, spec.glowLines, t, px, resolvePoint, theme.highlight);
  if (spec.decals?.length) drawDecals(ctx, proj, spec.decals, t, px, resolvePoint, FONT);

  // pins
  for (const pin of spec.pins ?? []) {
    const a = ease('out', clamp01((t - pin.t) / 0.45));
    if (a <= 0) continue;
    const ll = resolvePoint(pin.at), xy = proj(ll); if (!xy) continue;
    const col = pin.color ?? theme.highlight, r = (pin.size ?? 11) * px * (0.4 + 0.6 * a);
    const ring = ((t - pin.t) * 0.9) % 1;
    ctx.save();
    ctx.strokeStyle = hex2rgba(col, (1 - ring) * 0.55 * a); ctx.lineWidth = 3 * px; ctx.beginPath(); ctx.arc(xy[0], xy[1], r * (1.2 + ring * 3), 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(xy[0], xy[1], r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 3 * px; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.restore();
    if (pin.label) {
      const hit = typeof pin.at === 'string' ? findCountry(pin.at) : null;
      pill(ctx, placed, pin.label, xy[0], xy[1] - r * 1.8 - 6 * px * a, 26 * px, theme, pin.flag ? flagImage(hit?.alpha2) : null, a, col);
    }
  }

  if (spec.props?.length) drawProps(ctx, proj, spec.props, t, px, resolvePoint, FONT);
  if (tiled && spec.models?.length) { const mc = renderModels(view!, spec.models, t, resolvePoint, spec.sun); if (mc) ctx.drawImage(mc, 0, 0); }
  if (spec.sprites?.length) drawSprites(ctx, proj, spec.sprites, t, px, resolvePoint, (at) => metresPerPixel(proj, at), FONT);
  if (spec.callouts?.length) drawCallouts(ctx, proj, spec.callouts, t, px, resolvePoint, FONT, placed);

  // free labels
  for (const l of spec.labels ?? []) {
    const end = l.dur != null ? l.t + l.dur : Infinity;
    const a = Math.min(ease('out', clamp01((t - l.t) / 0.4)), end === Infinity ? 1 : clamp01((end - t) / 0.3));
    if (a <= 0) continue;
    const xy = proj(resolvePoint(l.at)); if (!xy) continue;
    const size = (l.size ?? 34) * px;
    ctx.save(); ctx.globalAlpha = a; ctx.font = `800 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = size * 0.28; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.strokeText(l.text, xy[0], xy[1] - (1 - a) * 10 * px);
    ctx.fillStyle = l.color ?? theme.text; ctx.fillText(l.text, xy[0], xy[1] - (1 - a) * 10 * px); ctx.restore();
  }
    if (spec.atmosphere) drawAtmosphere(ctx, spec.atmosphere, t, width, height, view ? view.sinP : 0);
  ctx.restore();
}
