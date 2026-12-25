/**
 * One flight from space to the ground: key points { place, width (metres across the picture), pitch, heading }. The speed never
 * drops to zero between two points, and the ground under the target stays where the eye expects it. Pure functions.
 */
import { recentre } from '../flight';
import { frameOf } from './kit';
import { MAX_PITCH, lonLatToWorld, nearLon, worldToLonLat, type Cam, type CamKey } from '../mapCamera';
import { resolvePlace } from './places';
import type { LL } from './mapView';

export interface FlightKey { place: string | LL; /** metres of ground from the left to the right edge, in the middle of the picture */ width: number; pitch?: number; heading?: number; t?: number }
const C = 40075016.686, D = Math.PI / 180, c01 = (x: number) => Math.max(0, Math.min(1, x)), smooth = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); };
/** far away a dive draws a globe, which has the same scale at every latitude: how much its zoom differs from the flat map (mapScene.ts uses the same rule) */
export const globeExtra = (zoom: number, lat: number) => Math.log2(Math.max(0.01, Math.cos(lat * D))) * smooth((zoom - 2) / 1.6);
/** from here on a flat (Mercator) map cannot show the ground: the globe stays until the end */
export const POLE = 84.6;
/** width of the picture in pixels when its short side is 1080 */
export const widthAt = (zoom: number, lat: number, wide = 1080) => (wide * C) / (256 * 2 ** (zoom - globeExtra(zoom, lat)));
export function zoomOfWidth(width: number, lat: number, wide = 1080): number { let a = -1, b = 24; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (widthAt(m, lat, wide) > width) a = m; else b = m; } return (a + b) / 2; }
/** the zoom of a dive at which its globe is as big as a globe of zoom `g`: near the poles the same number would mean a much closer look */
export function diveZoom(g: number, lat: number): number { let a = g - 8, b = g + 1; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (m - globeExtra(m, lat) < g) a = m; else b = m; } return (a + b) / 2; }
/** km between two places */
export function kmBetween(a: LL, b: LL): number { const [p, q] = [a[1] * D, b[1] * D], h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(((b[0] - a[0]) * D) / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); }

/** what is wrong with the points, or '' */
export function badFlight(keys: any): string {
  if (!Array.isArray(keys) || keys.length < 2) return 'map.flight: "keys" is a list of at least two points, such as [{"place":"Paris","width":14000000},{"place":"Paris","width":4000,"pitch":55,"heading":30}].';
  for (const [i, k] of keys.entries()) {
    const n = `map.flight: point ${i + 1}`, odd = Object.keys(k ?? {}).find((x) => !['place', 'width', 'pitch', 'heading', 't'].includes(x)); if (odd) return `${n} does not know "${odd}". It takes: place, width (metres), pitch, heading, t.`;
    if (k?.place === undefined && !i) return `${n} needs a place.`; if (Array.isArray(k.place) && !(k.place.length === 2 && Math.abs(k.place[1]) <= 90)) return `${n}: a place is a name or [longitude, latitude].`; if (!(Number(k.width) >= 50)) return `${n} needs "width": metres of ground across the picture (space: 14000000, a city: 20000, a street: 1000).`;
    if (typeof k.place === 'string') try { resolvePlace(k.place, 'point'); } catch (e) { return `${n}: ${(e as Error).message}`; }
    if (k.pitch !== undefined && !(k.pitch >= 0 && k.pitch <= MAX_PITCH)) return `${n}: pitch is 0 (straight down) to ${MAX_PITCH}.`;
  }
  return '';
}
/** order -> camera keys of the map scene, and what to tell the user */
export function flightCamera(keys: FlightKey[], dur: number, o: { wide?: number; source?: string } = {}): { keys: { t: number; at: LL; zoom: number; pitch: number; bearing: number }[]; notes: string[]; source?: string; end: LL } {
  const notes: string[] = [], wide = o.wide ?? 1080; let last: string | LL = keys[0].place; let source = o.source;
  const pts = keys.map((k) => { last = k.place ?? last; const at = (Array.isArray(last) ? last : resolvePlace(last, 'point').lonLat) as LL; return { ...k, at }; }), top = Math.max(...pts.filter((p) => p.width < 60000).map((p) => Math.abs(p.at[1])), 0);
  if (!source && top > 82.7 && top <= POLE) { source = 'landsat'; notes.push(`Sentinel-2 has no pictures at ${top.toFixed(1)} degrees: using Landsat (30 m per dot)`); }
  const dot = ({ landsat: 30, usgs: 1.2, gibs: 250 } as Record<string, number>)[source ?? 's2'] ?? 10, least = (lat: number) => (Math.abs(lat) > POLE ? 900000 : (dot * 1080) / 2.2);
  const list = pts.map((p, i) => { const w = Math.max(p.width, least(p.at[1])); if (w > p.width * 1.02) notes.push(`point ${i + 1}: the camera stops at ${w >= 1e4 ? `${Math.round(w / 1000)} km` : `${Math.round(w)} m`} across, closer the ${Math.abs(p.at[1]) > POLE ? 'pictures of the pole' : `pictures (${dot} m per dot)`} are not sharp${Math.abs(p.at[1]) > POLE || source === 'landsat' ? '' : '. For the ground itself let "shot.ground" follow'}`); return { ...p, width: w }; });
  // far places: the camera rises between them, so the eye sees where it goes
  const all: typeof list = []; list.forEach((p, i) => { const q = list[i - 1]; if (q) { const km = kmBetween(q.at, p.at), rise = km * 1500; if (rise > Math.max(q.width, p.width) * 2) { const b = nearLon(p.at[0], q.at[0]), [x0, y0] = lonLatToWorld(q.at[0], q.at[1], 0), [x1, y1] = lonLatToWorld(b, p.at[1], 0); all.push({ ...p, at: worldToLonLat((x0 + x1) / 2, (y0 + y1) / 2, 0) as LL, width: Math.min(rise, 1.6e7), pitch: 0, heading: undefined, t: q.t !== undefined && p.t !== undefined ? (q.t + p.t) / 2 : undefined }); } } all.push(p); });
  const zoom = all.map((p) => zoomOfWidth(p.width, p.at[1], wide)), cost = all.map((p, i) => (i ? 0.5 + Math.abs(zoom[i] - zoom[i - 1]) + (2 * kmBetween(all[i - 1].at, p.at) * 1000) / Math.max(p.width, all[i - 1].width) : 0));
  // times that were not given: shared out by how far the camera has to go
  const ts = all.map((p) => p.t); ts[0] ??= 0; ts[ts.length - 1] ??= Math.max((ts.filter((x) => x !== undefined).at(-1) as number) + 0.5, dur * 0.86); for (let i = 1; i < ts.length; i++) { if (ts[i] !== undefined) continue; let j = i; while (ts[j] === undefined) j++; const a = ts[i - 1]!, sum = cost.slice(i, j + 1).reduce((x, y) => x + y, 0); ts[i] = a + ((ts[j]! - a) * cost[i]) / sum; }
  let head = 0; return { source, notes, end: all.at(-1)!.at, keys: all.map((p, i) => { if (p.heading !== undefined) head = p.heading; return { t: +ts[i]!.toFixed(3), at: p.at, zoom: +zoom[i].toFixed(4), pitch: p.pitch ?? 0, bearing: head }; }).sort((a, b) => a.t - b.t) };
}

/** monotone cubic through points: no overshoot, the speed runs through every point that lies between its neighbours */
export function curve(x: number[], y: number[]): (t: number) => number {
  const n = x.length, h = x.slice(1).map((v, i) => Math.max(1e-6, v - x[i])), d = h.map((v, i) => (y[i + 1] - y[i]) / v), m = Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i]); }
  return (t) => { if (t <= x[0]) return y[0]; if (t >= x[n - 1]) return y[n - 1]; let i = 0; while (t > x[i + 1]) i++; const u = (t - x[i]) / h[i], a = 1 - u; return y[i] * (1 + 2 * u) * a * a + y[i + 1] * (3 - 2 * u) * u * u + h[i] * (m[i] * u * a * a - m[i + 1] * u * u * a); };
}
const paths = new WeakMap<CamKey[], (t: number) => Cam>();
/** camera of a flight at time t. Never stands still between two points */
export function flightAt(keys: CamKey[], t: number): Cam {
  let f = paths.get(keys); if (!f) {
    const ts = keys.map((k) => k.t), turn = keys.map((k) => k.bearing ?? 0), lon = keys.map((k) => k.center[0]); for (let i = 1; i < keys.length; i++) { turn[i] = nearLon(turn[i], turn[i - 1]); lon[i] = nearLon(lon[i], lon[i - 1]); }
    const z = curve(ts, keys.map((k) => k.zoom ?? 3)), p = curve(ts, keys.map((k) => k.pitch ?? 0)), b = curve(ts, turn), P = keys.map((k, i) => lonLatToWorld(lon[i], Math.max(-89, Math.min(89, k.center[1])), 0)), way = curve(ts, ts.map((_, i) => i)), polar = keys.some((k) => Math.abs(k.center[1]) > POLE);
    f = (s) => {
      let i = 0; while (i < keys.length - 2 && s > ts[i + 1]) i++; const zoom = z(s), [za, zb] = [keys[i].zoom ?? 3, keys[i + 1]?.zoom ?? 3], u = c01(way(s) - i);
      // coming closer the target stays in the middle; at the same height the ground passes evenly
      const scale = Math.abs(zb - za) > 1e-3 ? (2 ** -zoom - 2 ** -za) / (2 ** -zb - 2 ** -za) : u, k = c01(u + (scale - u) * smooth((Math.abs(zb - za) - 0.2) / 0.8)), A = P[i], B = P[i + 1] ?? A;
      const [lo, la] = polar ? [lon[i] + ((lon[i + 1] ?? lon[i]) - lon[i]) * k, keys[i].center[1] + ((keys[i + 1] ?? keys[i]).center[1] - keys[i].center[1]) * k] : worldToLonLat(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, 0); return { lon: lo, lat: la, zoom, pitch: p(s), bearing: b(s) };
    }; paths.set(keys, f);
  }
  return f(t);
}

/** where the camera of a flight stops, seen from the middle of the screen: the first camera of the 3D scene that follows. Null when the map stays a globe */
export function flightEnd(spec: { camera?: any[]; captions?: boolean; title?: string; subtitle?: string }, W: number, H: number): { center: LL; zoom: number; pitch: number; bearing: number } | null {
  const k = spec.camera?.at(-1), at = k && (Array.isArray(k.at) ? k.at : typeof k.at === 'string' ? resolvePlace(k.at, 'point').lonLat : null); if (!at || !(k.zoom > 8) || Math.abs(at[1]) > POLE) return null;
  const fr = frameOf(W, H, spec.captions !== false), top = spec.title ? fr.u * (spec.subtitle ? 190 : 140) : 0, c = recentre({ cam: { lon: at[0], lat: at[1], zoom: k.zoom, pitch: k.pitch ?? 0, bearing: k.bearing ?? 0 }, kind: 'flat', ox: fr.box.x + fr.box.w / 2, oy: fr.box.y + top + (fr.box.h - top) / 2 }, W, H, W / 2, H / 2);
  return { center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing };
}
