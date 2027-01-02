/**
 * Pinhole camera over the flat Web-Mercator plane (GeoGlobeTales-style tilted satellite flights).
 * Pure functions of time -> deterministic. Vertical FOV 36.87deg => focal length f = 1.5 * H (2880 px for 1920 px).
 * Convention: at pitch 0 one world pixel (at the camera zoom) == one screen pixel, centre of screen = camera.lon/lat.
 */
import { curveAt, isCurve, type CurveRef } from './curves';

export type LonLat = [number, number];
export interface Cam { lon: number; lat: number; zoom: number; pitch: number; bearing: number; /** the same turn for a globe (living camera): older scenes keep north up there */ roll?: number; /** degrees the camera leans into a bend (moves.ts): the finished ground is turned by it */ bank?: number }
export interface CamKey {
  t: number;                       // arrival time (seconds)
  center: LonLat; zoom?: number; pitch?: number; bearing?: number;
  ease?: 'linear' | 'inOut' | 'out' | 'kick' | CurveRef;
  dur?: number;                    // kick: duration of the move (move happens in [t-dur, t]); default 0.9
  drift?: { zoom?: number; lon?: number; lat?: number; bearing?: number; pitch?: number }; // per second, while holding
  /** flight: waits here for the next word */ hold?: boolean; /** flight: has to be there at `t`, because a word is spoken then */ onWord?: boolean;
  through?: boolean;               // flight: the camera passes this point without a stop
}
export const TILE = 256;
/** steepest camera; from about 72 degrees on the sky shows */
export const MAX_PITCH = 80;
const D2R = Math.PI / 180;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export const worldSize = (z: number) => TILE * Math.pow(2, z);
export function lonLatToWorld(lon: number, lat: number, z: number): [number, number] {
  const s = worldSize(z), l = clamp(lat, -85.0511, 85.0511) * D2R;
  return [((lon + 180) / 360) * s, (0.5 - Math.log(Math.tan(Math.PI / 4 + l / 2)) / (2 * Math.PI)) * s];
}
export function worldToLonLat(x: number, y: number, z: number): LonLat {
  const s = worldSize(z);
  return [(x / s) * 360 - 180, (2 * Math.atan(Math.exp(Math.PI * (1 - (2 * y) / s))) - Math.PI / 2) / D2R];
}
/** the same meridian, written as the number nearest to `to` (so nothing jumps at the date line) */
export const nearLon = (lon: number, to: number) => lon - Math.round((lon - to) / 360) * 360;
/** metres per screen pixel at the camera centre (top-down). */
export const metresPerPixel = (zoom: number, lat: number) => (40075016.686 * Math.cos(lat * D2R)) / worldSize(zoom);

export const FOV_TAN = Math.tan((36.87 / 2) * D2R); // = 1/3
export const focal = (H: number) => H / 2 / FOV_TAN;

export interface View { cam: Cam; /** the camera looks at a point beside the middle of the picture: how far beside it, in pixels */ off?: [number, number]; /** zoom as written in the spec (before the resolution offset); use for zoom-based fades */ zoom0: number; W: number; H: number; f: number; cx: number; cy: number; sinP: number; cosP: number; tanP: number; sinB: number; cosB: number; /** the ground is a globe seen from straight above: screen place of a point and back (screen pixels) */ bend?: { to(lon: number, lat: number): [number, number] | null; from(x: number, y: number): LonLat | null } }
/** Framing is resolution-independent: `zoom` is the real mercator zoom at a 1080 px short side (1080x1920 / 1920x1080),
 *  so a 0.35x preview or a 720p export shows the same area as the final 1080p frame (and the Blender `map` key). */
export const zoomForRes = (zoom: number, W: number, H: number) => zoom + Math.log2(Math.max(1, Math.min(W, H)) / 1080);
export function makeView(cam0: Cam, W: number, H: number): View {
  const cam = { ...cam0, zoom: zoomForRes(cam0.zoom, W, H) };
  const [cx, cy] = lonLatToWorld(cam.lon, cam.lat, cam.zoom);
  const p = clamp(cam.pitch, 0, MAX_PITCH) * D2R, b = cam.bearing * D2R;
  return { cam, zoom0: cam0.zoom, W, H, f: focal(H), cx, cy, sinP: Math.sin(p), cosP: Math.cos(p), tanP: Math.tan(p), sinB: Math.sin(b), cosB: Math.cos(b) };
}
/** world px (at cam.zoom) -> [screenX, screenY, depth]. */
export function projectWorld(v: View, wx: number, wy: number): [number, number, number] {
  const dx = wx - v.cx, dy = wy - v.cy;
  const u = dx * v.cosB + dy * v.sinB, w = -dx * v.sinB + dy * v.cosB;
  const depth = v.f - w * v.sinP;
  return [v.W / 2 + (v.off?.[0] ?? 0) + (v.f * u) / depth, v.H / 2 + (v.off?.[1] ?? 0) + (v.f * w * v.cosP) / depth, depth];
}
export function projectLonLat(v: View, lon: number, lat: number): [number, number, number] {
  const [x, y] = lonLatToWorld(nearLon(lon, v.cam.lon), lat, v.cam.zoom);
  return projectWorld(v, x, y);
}
/** screen -> world px at cam.zoom (null if the ray misses the ground). */
export function unprojectScreen(v: View, sx: number, sy: number): [number, number] | null {
  const xs = sx - v.W / 2 - (v.off?.[0] ?? 0), ys = sy - v.H / 2 - (v.off?.[1] ?? 0);
  const k = 1 + (ys / v.f) * v.tanP;
  if (k < 0.05) return null;
  const depth = v.f / k, u = (xs * depth) / v.f, w = (ys * depth) / (v.f * v.cosP);
  return [v.cx + u * v.cosB - w * v.sinB, v.cy + u * v.sinB + w * v.cosB];
}
/** range of screen-pixels-per-world-pixel across the frame (tilt makes the bottom closer). */
export function scaleRange(v: View): [number, number] {
  const oy = v.off?.[1] ?? 0, kTop = 1 + ((-(v.H / 2) - oy) / v.f) * v.tanP, kBot = 1 + ((v.H / 2 - oy) / v.f) * v.tanP;
  const a = Math.max(0.05, kTop), b = Math.max(0.05, kBot);
  return [Math.min(a, b), Math.max(a, b)];
}
/** layers (zoom levels) needed for this view, coarse -> fine. */
export function layersFor(v: View, minZ: number, maxZ: number, most = 5): number[] {
  const [smin, smax] = scaleRange(v), Zc = v.cam.zoom;
  const top = Math.ceil(Zc + Math.log2(smax)), bottom = Math.floor(Zc + Math.log2(smin)) - 1;
  const out: number[] = [];
  for (let z = Math.max(minZ, bottom); z <= Math.min(maxZ, top); z++) out.push(z);
  if (!out.length) out.push(clamp(Math.round(Zc), minZ, maxZ));
  while (out.length > most) out.shift();
  return out;
}
export interface TileKey { z: number; x: number; y: number; /** column before wrapping round the world: < 0 or >= 2^z beyond the date line */ wx?: number }
/** tiles of level z covering the screen. */
export function tilesFor(v: View, z: number, cap = 260, rows = false): TileKey[] {
  if (rows && !v.bend) return tilesByRow(v, z);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const n = 10, k = Math.pow(2, z - v.cam.zoom);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
    const g = v.bend?.from((i / n) * v.W, (j / n) * v.H), p = v.bend ? g && lonLatToWorld(v.cam.lon + clamp(nearLon(g[0], v.cam.lon) - v.cam.lon, -70, 70), g[1], v.cam.zoom) : unprojectScreen(v, (i / n) * v.W, (j / n) * v.H); if (!p) continue;
    x0 = Math.min(x0, p[0] * k); x1 = Math.max(x1, p[0] * k); y0 = Math.min(y0, p[1] * k); y1 = Math.max(y1, p[1] * k);
  }
  if (!isFinite(x0)) return [];
  const N = Math.pow(2, z), out: TileKey[] = [];
  const tx0 = Math.floor(x0 / TILE), tx1 = Math.floor(x1 / TILE), ty0 = Math.max(0, Math.floor(y0 / TILE)), ty1 = Math.min(N - 1, Math.floor(y1 / TILE));
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > cap) return [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) out.push({ z, x: ((tx % N) + N) % N, y: ty, wx: tx });
  return out;
}
/**
 * The tiles of one level that are really seen. A strongly tilted picture reaches from the feet of the camera to the horizon: one box
 * round all of it would hold thousands of tiles. Every row of the picture needs only the levels near its own scale; the two coarser ones
 * are kept for tiles that could not be loaded, and nothing is drawn further away than ROW_FAR camera distances.
 */
export const ROW_FAR = 14;
function tilesByRow(v: View, z: number): TileKey[] {
  const k = Math.pow(2, z - v.cam.zoom), N = Math.pow(2, z), seen = new Map<string, TileKey>(), dy = v.H / Math.ceil(v.H / 10), dx = v.W / Math.ceil(v.W / 30), oy = v.H / 2 + (v.off?.[1] ?? 0);
  for (let y = 0; y <= v.H + 0.5; y += dy) {
    const near = 1 + ((y - oy) / v.f) * v.tanP; if (near < 1 / ROW_FAR) continue; const own = v.cam.zoom + Math.log2(near); if (z > own + 1.05 || z < own - 2.05) continue;
    for (let x = 0; x <= v.W + 0.5; x += dx) {
      const p = unprojectScreen(v, x, y); if (!p) continue; const tx = Math.floor((p[0] * k) / TILE), ty = Math.floor((p[1] * k) / TILE); if (ty < 0 || ty >= N) continue;
      const id = `${tx}/${ty}`; if (!seen.has(id)) seen.set(id, { z, x: ((tx % N) + N) % N, y: ty, wx: tx });
    }
  }
  return [...seen.values()];
}

// ---- kick-and-settle ease: speed ~ u^1.15 (1-u)^2.1, integrated & normalised (peak ~35% in, long settle) ----
const KICK: number[] = (() => {
  const n = 256, c = [0]; let s = 0;
  for (let i = 1; i <= n; i++) { const u = (i - 0.5) / n; s += Math.pow(u, 1.15) * Math.pow(1 - u, 2.1); c.push(s); }
  return c.map((v) => v / s);
})();
export function easeKick(u: number): number { u = clamp(u, 0, 1); const p = u * 256, i = Math.min(255, Math.floor(p)); return KICK[i] + (KICK[i + 1] - KICK[i]) * (p - i); }
const easeInOut = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
export function applyEase(kind: CamKey['ease'], u: number) { u = clamp(u, 0, 1); if (isCurve(kind)) return curveAt(kind, u); return kind === 'kick' ? easeKick(u) : kind === 'inOut' ? easeInOut(u) : kind === 'out' ? 1 - Math.pow(1 - u, 3) : u; }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const angDiff = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

const toNorm = (lon: number, lat: number): [number, number] => lonLatToWorld(lon, lat, 0).map((v) => v / TILE) as [number, number];
const fromNorm = (x: number, y: number): LonLat => worldToLonLat(x * TILE, y * TILE, 0);

/** state of a key after holding for `hold` seconds with drift. */
function held(k: CamKey, hold: number): Cam {
  const d = k.drift ?? {};
  return { lon: k.center[0] + (d.lon ?? 0) * hold, lat: k.center[1] + (d.lat ?? 0) * hold, zoom: (k.zoom ?? 3) + (d.zoom ?? 0) * hold, pitch: (k.pitch ?? 0) + (d.pitch ?? 0) * hold, bearing: (k.bearing ?? 0) + (d.bearing ?? 0) * hold };
}
/** scale-space interpolation: the point under the screen centre of A glides to B's while zoom changes, so targets don't slide off. */
/** `late` above 1: the way over the ground is gone while the camera is high, not while it is still (or again) close */
export function blendCams(a: Cam, b: Cam, s: number, late = 1): Cam {
  const zoom = lerp(a.zoom, b.zoom, s);
  const A = toNorm(a.lon, a.lat), B = toNorm(b.lon, b.lat);
  let w = s;
  if (Math.abs(b.zoom - a.zoom) > 1e-3) w = (Math.pow(2, -zoom) - Math.pow(2, -a.zoom)) / (Math.pow(2, -b.zoom) - Math.pow(2, -a.zoom));
  if (late !== 1) w = b.zoom < a.zoom ? Math.pow(Math.max(0, w), late) : 1 - Math.pow(Math.max(0, 1 - w), late);
  const [lon, lat] = fromNorm(lerp(A[0], B[0], w), lerp(A[1], B[1], w));
  return { lon, lat, zoom, pitch: lerp(a.pitch, b.pitch, s), bearing: a.bearing + angDiff(a.bearing, b.bearing) * s };
}
export function cameraAtKeys(keys: CamKey[], t: number): Cam {
  if (!keys.length) return { lon: 0, lat: 20, zoom: 2, pitch: 0, bearing: 0 };
  if (t <= keys[0].t) return held(keys[0], Math.max(0, t - keys[0].t) * 0);
  for (let i = 1; i < keys.length; i++) {
    const A = keys[i - 1], B = keys[i];
    if (t > B.t) continue;
    const kind = B.ease ?? 'inOut';
    const start = kind === 'kick' || (B.dur !== undefined && isCurve(kind)) ? Math.max(A.t, B.t - (B.dur ?? 0.9)) : A.t;
    if (t <= start) return held(A, t - A.t);
    const a = held(A, start - A.t), b = held(B, 0); b.lon = nearLon(b.lon, a.lon);
    return blendCams(a, b, applyEase(kind, (t - start) / Math.max(1e-6, B.t - start)));
  }
  const L = keys[keys.length - 1];
  return held(L, t - L.t);
}

/** how the camera behaves when nothing is asked of it */
export type Motion = 'lively' | 'calm' | 'still';
export interface MotionOptions {
  motion?: Motion; /** another number = other directions, angles and speeds */ seed?: number; /** false: never tilt or turn (globe, world map) */ tilt?: boolean;
  /** how far to zoom in and out (default 0.22: a framed country stays in the picture) */ zoom?: number;
  /** seconds in which something else moves the camera */ busy?: [number, number][];
}
/** a small repeatable random number 0..1 */
export function rnd(seed: number, i: number): number { let x = (Math.imul(seed + 101, 374761393) + Math.imul(i + 7, 668265263)) | 0; x = Math.imul(x ^ (x >>> 13), 1274126177); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; }
/**
 * Keeps the camera alive: wherever the given keys leave it standing for longer than about 2 s, a short move (fast start, long
 * soft settle) comes every 1.5-3 s and a slow drift runs until the next one. Keys with their own drift are left alone. The
 * moves are made forward in time, so a longer clip starts the same way as a shorter one.
 */
export function autoMoves(keys: CamKey[], end: number, o: MotionOptions = {}): CamKey[] {
  if (o.motion === 'still' || !keys.length) return keys;
  const out: CamKey[] = [], seed = o.seed ?? 0, tilt = o.tilt !== false, Z = o.zoom ?? 0.22, side = rnd(seed, 0) < 0.5 ? 1 : -1; let n = 0;
  // 1 tilt and turn, 2 pull back, 3 close in and turn the other way, 4 back to the start
  const steps = [{ z: 0.45, p: 34, b: -8 }, { z: -0.7, p: 0, b: 3 }, { z: 1, p: 0, b: 9 }, { z: -0.35, p: 26, b: -4 }, { z: 0.7, p: 0, b: -9 }, { z: 0, p: 0, b: 0 }], first = Math.floor(rnd(seed, 1) * 3) * 2;
  keys.forEach((k, i) => {
    const next = keys[i + 1], stop = next ? (next.ease === 'kick' || next.dur !== undefined ? Math.max(k.t, next.t - (next.dur ?? 0.9)) : k.t) : end;
    if (k.drift && Object.values(k.drift).some((d) => d)) { out.push(k); return; }
    const slow = (dir: number, b: number) => (tilt ? { zoom: 0.02 * dir, bearing: 0.7 * b } : { zoom: 0.03 * dir }), calm = o.motion === 'calm';
    out.push({ ...k, drift: slow(1, side) }); if (calm) return;
    let started = k.t === 0 && !i ? -0.6 : k.t - (k.dur ?? 0.9), prev = k.t;
    for (;;) {
      const dur = 1.05 + 0.3 * rnd(seed, n * 3 + 11); let go = Math.max(prev + 0.35, started + 1.9 + 0.9 * rnd(seed, n * 3 + 12)); go = Math.min(go, Math.max(started + 3, prev));
      for (const b of o.busy ?? []) if (go + dur > b[0] && go < b[1]) go = b[1] + 0.05;
      if (go + dur > stop - (next ? 0.15 : 0) || out.length > 4000) break;
      const s = steps[(first + n) % steps.length], j = 0.85 + 0.3 * rnd(seed, n * 3 + 13), pitch = Math.max(k.pitch ?? 0, tilt && !k.pitch ? Math.round(s.p * j) : 0), dir = s.z > 0 ? 1 : -1;
      out.push({ t: +(go + dur).toFixed(3), center: k.center, zoom: +((k.zoom ?? 3) + s.z * Z * j).toFixed(3), pitch, bearing: tilt ? +((k.bearing ?? 0) + s.b * side * j).toFixed(2) : k.bearing, ease: 'kick', dur: +dur.toFixed(3), drift: slow(dir, s.b * side > 0 ? 1 : -1) });
      started = go; prev = go + dur; n++;
    }
  });
  return out;
}
