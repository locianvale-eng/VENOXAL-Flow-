/**
 * One flight from space to the ground: key points { place, width (metres across the picture), pitch, heading }. The speed never
 * drops to zero between two points, and the ground under the target stays where the eye expects it. Pure functions.
 */
import { DOT, dotAt, inNaip, sharpestFor, widthText } from './groundSource';
import { recentre } from '../flight';
import { afterFlight } from '../kick';
import { frameOf } from './kit';
import { MAX_PITCH, lonLatToWorld, nearLon, worldToLonLat, type Cam, type CamKey } from '../mapCamera';
import { lineOf } from './mapLines';
import { MAP_STYLES } from './mapStyles';
import { framePoints, resolvePlace } from './places';
import type { LL } from './mapView';

export interface FlightKey {
  place: string | LL; /** instead of place and width: all of these places in the picture */ fit?: string | string[]; /** metres of ground from the left to the right edge, in the middle of the picture */ width: number; pitch?: number; heading?: number; t?: number;
  /** spoken word on which the camera is there (story files) */ word?: string; occ?: number; /** the second of that word in the scene */ on?: { t: number }; /** true: it only leaves on that word, and is there 1.5 to 3.2 s later */ leave?: boolean;
  /** the camera goes along with route n (0 = the first one) or with the tip of the first "line", as long as it moves */ follow?: number | true | 'line'; /** the map changes into this style on the way */ style?: string;
}
/** the camera goes with something that moves: route n, or the tip of line element n */
export interface Track { t: number; dur: number; /** the camera leaves before the end, because the next point has its word */ until?: number; route?: number; line?: number }
type Spot = { at: LL; width: number };
/** with its word worked out: `on` = when the camera leaves, `there` = when it arrives */
type Timed = FlightKey & { there?: number };
const KEYS = ['place', 'fit', 'width', 'pitch', 'heading', 't', 'word', 'occ', 'on', 'leave', 'follow', 'style'];
/** middle and width of a picture that shows all these places (9:16 with captions has a nearly square free part) */
function around(fit: string | string[]): { at: LL; width: number } {
  const pts = (Array.isArray(fit) ? fit : [fit]).flatMap((n) => { const p = resolvePlace(n, 'area'), f = framePoints(p); return f.length ? f : [p.lonLat]; }), x0 = pts[0][0], xs = pts.map((p) => nearLon(p[0], x0)), ys = pts.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys), lat = (c + d) / 2;
  return { at: [(a + b) / 2, lat], width: Math.min(1.4e7, Math.max(20000, (b - a) * Math.cos(lat * D) * 111320, (d - c) * 111320) * 1.3) };
}
const C = 40075016.686, D = Math.PI / 180, c01 = (x: number) => Math.max(0, Math.min(1, x)), smooth = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); };
/** far away a dive draws a globe, which has the same scale at every latitude: how much its zoom differs from the flat map (mapScene.ts uses the same rule) */
export const globeExtra = (zoom: number, lat: number) => Math.log2(Math.max(0.01, Math.cos(lat * D))) * smooth((zoom - 2) / 1.6);
/** north and south of this Sentinel-2 has no pictures */
export const NO_S2 = 82.7;
/** zooms between which Landsat fades in over the ready-made map: there a Mercator picture is stretched so much that it is soft long before zoom 8.6 (about 440 to 250 km across at 83.7 degrees) */
export const LANDSAT_ZOOM: [number, number] = [5.4, 6.2];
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
export function badFlight(keys: any, o: { routes?: any[]; elements?: any[] } = {}): string {
  if (!Array.isArray(keys) || keys.length < 2) return 'map.flight: "keys" is a list of at least two points, such as [{"place":"Paris","width":14000000},{"place":"Paris","width":4000,"pitch":55,"heading":30}].';
  for (const [i, k] of keys.entries()) {
    const n = `map.flight: point ${i + 1}`, odd = Object.keys(k ?? {}).find((x) => !KEYS.includes(x)); if (odd) return `${n} does not know "${odd}". It takes: place or fit (names of countries), width (metres), pitch, heading, t or word (the camera is there on this spoken word; "leave": true = it only leaves on it), follow (number of a route, or "line"), style.`;
    if (k.style !== undefined && !MAP_STYLES[k.style]) return `${n}: unknown map style "${k.style}". Use one of: ${Object.keys(MAP_STYLES).join(', ')}.`;
    if (k.follow !== undefined) { const list = k.follow === 'line' ? (o.elements ?? []).filter((e: any) => e?.type === 'line') : o.routes ?? [], j = k.follow === 'line' || k.follow === true ? 0 : k.follow; if (!i) return `${n} cannot follow anything yet: the first point is where the flight starts.`; if (!list[j]) return `${n}: follow ${JSON.stringify(k.follow)} needs ${k.follow === 'line' ? 'an element of type "line"' : `route number ${j} in "routes"`}, and there is none.`; continue; }
    if (k.fit !== undefined) { try { around(k.fit); } catch (e) { return `${n}: ${(e as Error).message}`; } continue; }
    if (k?.place === undefined && !i) return `${n} needs a place.`; if (Array.isArray(k.place) && !(k.place.length === 2 && Math.abs(k.place[1]) <= 90)) return `${n}: a place is a name or [longitude, latitude].`; if (!(Number(k.width) >= 50)) return `${n} needs "width": metres of ground across the picture (space: 14000000, a city: 20000, a street: 1000).`;
    if (typeof k.place === 'string') try { resolvePlace(k.place, 'point'); } catch (e) { return `${n}: ${(e as Error).message}`; }
    if (k.pitch !== undefined && !(k.pitch >= 0 && k.pitch <= MAX_PITCH)) return `${n}: pitch is 0 (straight down) to ${MAX_PITCH}.`;
  }
  return '';
}
/** order -> camera keys of the map scene, and what to tell the user */
export function flightCamera(given: FlightKey[], dur: number, o: { wide?: number; source?: string; routes?: any[]; elements?: any[]; /** camera rhythm: the kicks wait for their word by themselves */ kick?: boolean } = {}): { keys: { t: number; dur?: number; through?: boolean; hold?: boolean; onWord?: boolean; at: LL; zoom: number; pitch: number; bearing: number }[]; notes: string[]; source?: string; end: LL; track: Track[]; styles: { t: number; style: string }[] } {
  const notes: string[] = [], wide = o.wide ?? 1080, track: Track[] = [], ll = (p: any): LL => (Array.isArray(p) ? p : resolvePlace(p, 'point').lonLat) as LL; let last: string | LL = given[0].place, width = given[0].width, source = o.source;
  // "follow" = be there when it starts, stay with it, and stop where it stops
  type Pt = Timed & { at: LL; stay?: boolean; /** what it follows is left before its end, because a later point has a fixed "t" */ early?: { track: Track; by: number } };
  const moving = (k: FlightKey) => { const line = k.follow === 'line', n = line ? o.elements!.findIndex((e) => e.type === 'line') : k.follow === true ? 0 : Number(k.follow), x = line ? o.elements![n] : o.routes![n]; return { line, n, x, t: Number(x.t ?? (line ? 0.4 : 0.6)), len: Number(x.dur ?? (line ? 2.4 : 2.6)) }; };
  /** second at which the camera has to leave for a point, or be there */ const timeOf = (k?: FlightKey) => (!k ? undefined : k.follow !== undefined ? Math.max(0, moving(k).t - 0.9) : k.on?.t ?? k.t);
  const zoomAt = (p: Spot) => zoomOfWidth(p.width, p.at[1], wide), needOf = (p: Spot, q: Spot) => Math.min(3.2, 1.5 + 0.16 * Math.abs(zoomAt(p) - zoomAt(q)) + (0.12 * kmBetween(p.at, q.at) * 1000) / Math.max(p.width, q.width));
  // a point with a word: the camera is there on the word, so it leaves early enough; it stays with the point before as long as it can
  let was = { at: given[0].fit !== undefined ? around(given[0].fit).at : ll(given[0].place), width: given[0].width ?? (given[0].fit !== undefined ? around(given[0].fit).width : 1e6), t: 0 };
  given = given.map((k, i): Timed => {
    if (!i) return k; if (k.follow !== undefined) { const m = moving(k), l = m.line ? lineOf(m.x) : null; was = { at: l ? l.at(-1)! : ll(m.x.points.at(-1)), width: k.width ?? was.width, t: m.t + 0.5 }; return k; }
    const f = k.fit !== undefined ? around(k.fit) : null, here = { at: f ? f.at : k.place !== undefined ? ll(k.place) : was.at, width: k.width ?? f?.width ?? was.width }, before = was;
    if (!k.on || k.leave) { was = { ...here, t: k.on ? k.on.t + 1.5 : k.t ?? before.t }; return k; }
    const gap = k.on.t - before.t, T = Math.max(1, Math.min(needOf(here, before), gap - Math.min(1, gap * 0.25))), go = Math.max(before.t, k.on.t - T), fixed = given.slice(i + 1).find((q) => q.t !== undefined)?.t ?? Infinity, there = Math.max(go + 0.3, Math.min(fixed - 0.05, Math.max(k.on.t, go + 0.9))); was = { ...here, t: there };
    if (gap < 1 && i > 1) notes.push(`the words of two points are only ${gap.toFixed(1)} s apart (at ${before.t.toFixed(1)} s): the camera comes to ${typeof k.place === 'string' && !f ? k.place : 'the second one'} ${(there - k.on.t).toFixed(1)} s late. Take a later word for the second one`); return { ...k, on: { t: +go.toFixed(3) }, there: +there.toFixed(3) };
  });
  const pts: Pt[] = given.flatMap((k: Timed, n0): Pt[] => {
    if (k.follow !== undefined) { const { line, n, x, t, len } = moving(k), l = line ? lineOf(x) : null, a = l ? l[0] : ll(x.points[0]), b = l ? l.at(-1)! : ll(x.points.at(-1)); width = k.width ?? Math.max(20000, Math.min(2.5e6, (l ? l.slice(1).reduce((s, p, i) => s + kmBetween(l[i], p), 0) : kmBetween(a, b)) * 450)); last = b; const nx = given[n0 + 1], leaves = nx && (nx.on || nx.follow !== undefined), go = leaves ? timeOf(nx) : undefined, by = leaves ? undefined : given.slice(n0 + 1).map(timeOf).find((v) => v !== undefined), early = go !== undefined && go > t && go < t + len;
    if (go !== undefined && go <= t && nx!.follow !== undefined) throw new Error(`map.flight: point ${n0 + 2} follows something that starts at ${moving(nx!).t.toFixed(1)} s, but point ${n0 + 1} is still with what starts at ${t.toFixed(1)} s. Let the second one start later.`); track.push({ t, dur: len, ...(early ? { until: go } : {}), ...(line ? { line: n } : { route: n }) }); const first: Pt = { ...k, place: a, at: a, width, on: { t: Math.max(0, t - 0.9) } }; if (by !== undefined && by < t + len - 0.01) return [{ ...first, early: { track: track.at(-1)!, by } }]; return early ? [first] : [first, { ...k, place: b, at: b, width, style: undefined, on: undefined, t: t + len, stay: true }]; }
    if (k.fit !== undefined) { const f = around(k.fit); last = f.at; width = k.width ?? f.width; return [{ ...k, at: f.at, width }]; }
    last = k.place ?? last; width = k.width ?? width; return [{ ...k, width, at: ll(last) }]; }), top = Math.max(...pts.filter((p) => zoomOfWidth(p.width, p.at[1], wide) > LANDSAT_ZOOM[0]).map((p) => Math.abs(p.at[1])), 0);
  if (source === 'sharpest') { const close = pts.filter((p) => p.width < 25000).map((p) => p.at); source = top > NO_S2 ? undefined : sharpestFor(close); if (close.length) notes.push(source ? `sharpest pictures here: NAIP aerial photos (0.6 m per dot), the camera may come down to ${widthText((DOT.naip * 1080) / 2.2)} across` : `sharpest allowed pictures here: Sentinel-2 (10 m per dot), the camera may come down to ${widthText((DOT.s2 * 1080) / 2.2)} across`); }
  if (!source && top > NO_S2 && top <= POLE) { source = 'landsat'; notes.push(`Sentinel-2 has no pictures at ${top.toFixed(1)} degrees: using Landsat (30 m per dot)`); }
  const dotOf = (p: Pt) => dotAt(source, p.at), least = (p: Pt) => (Math.abs(p.at[1]) > POLE ? 900000 : (dotOf(p) * 1080) / 2.2);
  const list = pts.map((p, i) => { const w = Math.max(p.width, least(p)); if (w > p.width * 1.02) notes.push(`point ${i + 1}: the camera stops at ${w >= 1e4 ? `${Math.round(w / 1000)} km` : `${Math.round(w)} m`} across, closer the ${Math.abs(p.at[1]) > POLE ? 'pictures of the pole' : `pictures (${dotOf(p)} m per dot)`} are not sharp${Math.abs(p.at[1]) > POLE || source === 'landsat' ? '' : `${source === undefined && inNaip(p.at) ? '. "source": "sharpest" has aerial photos here and goes down to 390 m' : ''}. For the ground itself let "shot.ground" follow`}`); return { ...p, width: w }; });
  // "leave": the camera leaves on the word and takes 1.5 to 3.2 s, less when the next word comes sooner
  const trip = new Map<Pt, number>();
  // the next point has a fixed "t" that comes before the followed thing is done: the camera leaves it early enough, and never goes back to it
  list.forEach((p, i) => { if (!p.early) return; const q = list[i + 1], { track: x, by } = p.early, what = x.line !== undefined ? 'the line' : 'the route', no = given.findIndex((k) => k.t === by && k.on === undefined) + 1, leave = Math.max(x.t + 0.5, q.t !== undefined ? q.t - needOf(q, p) : x.t + (by - x.t) * 0.5);
    if (by - leave < 0.6) throw new Error(`map.flight: point ${no} is to be reached at ${by} s, but before it the camera follows ${what}, which moves from ${x.t.toFixed(1)} to ${(x.t + x.dur).toFixed(1)} s. Give point ${no} a later "t", or leave "t" out.`);
    x.until = +leave.toFixed(3); q.on = { t: x.until }; if (q.t !== undefined) trip.set(q, q.t - x.until); notes.push(`the camera leaves ${what} at ${leave.toFixed(1)} s, before its end at ${(x.t + x.dur).toFixed(1)} s, because point ${no} has "t": ${by}`); });
  list.forEach((p, i) => { if (!p.on || !i || trip.has(p)) return; if (p.there !== undefined) { p.t = p.there; trip.set(p, p.there - p.on.t); return; } const next = list.slice(i + 1).map((q) => q.on?.t ?? q.t).find((t) => t !== undefined), need = needOf(p, list[i - 1]), T = Math.max(0.6, Math.min(need, (next ?? Infinity) - p.on.t - 0.05)); p.t = p.on.t + T; trip.set(p, T); if (T < 1) notes.push(`the words of two points are only ${(next! - p.on.t).toFixed(1)} s apart (at ${p.on.t.toFixed(1)} s): the camera hardly gets to ${typeof p.place === 'string' && p.fit === undefined ? p.place : 'the first one'}. Take a later word for the second one`); });
  for (let i = 1, a = 0; i < list.length; i++) { const b = list[i].t ?? a; if (b < a - 1e-6 && !list[i].on && !list[i].stay) throw new Error(`map.flight: a point has "t": ${b}, but the point before it is only reached at ${a.toFixed(1)} s. The times must rise from point to point.`); a = Math.max(a, b); }
  const styles = list.flatMap((p, i) => (p.style ? [{ t: i ? Math.max(0, +(p.there ?? p.on?.t ?? (p.t ?? dur * 0.5) - 1).toFixed(3)) : 0, style: p.style }] : []));
  // far places: the camera rises between them, so the eye sees where it goes
  const all: (Pt & { through?: boolean; hold?: boolean })[] = []; list.forEach((p, i) => { const q = list[i - 1], T = trip.get(p); if (q) {
    if (T !== undefined && !o.kick && q.t !== undefined && p.on!.t - q.t > 0.3) all.push({ ...q, t: p.on!.t, width: q.width * 2 ** (-0.04 * (p.on!.t - q.t)), style: undefined, hold: true });   // waits for its word, coming a little nearer
    const km = kmBetween(q.at, p.at), rise = km * 1500; if (!p.stay && rise > Math.max(q.width, p.width) * 2) { const b = nearLon(p.at[0], q.at[0]), [x0, y0] = lonLatToWorld(q.at[0], q.at[1], 0), [x1, y1] = lonLatToWorld(b, p.at[1], 0); all.push({ ...p, through: true, at: worldToLonLat((x0 + x1) / 2, (y0 + y1) / 2, 0) as LL, width: Math.min(rise, 1.6e7), pitch: 0, heading: undefined, t: T !== undefined ? p.t! - T / 2 : q.t !== undefined && p.t !== undefined ? (q.t + p.t) / 2 : undefined }); } } all.push(p); });
  const zoom = all.map((p) => zoomOfWidth(p.width, p.at[1], wide)), cost = all.map((p, i) => (i ? 0.5 + Math.abs(zoom[i] - zoom[i - 1]) + (2 * kmBetween(all[i - 1].at, p.at) * 1000) / Math.max(p.width, all[i - 1].width) : 0));
  // times that were not given: shared out by how far the camera has to go
  const ts = all.map((p) => p.t); ts[0] ??= 0; ts[ts.length - 1] ??= Math.max((ts.filter((x) => x !== undefined).at(-1) as number) + 0.5, dur * 0.86); for (let i = 1; i < ts.length; i++) { if (ts[i] !== undefined) continue; let j = i; while (ts[j] === undefined) j++; const a = ts[i - 1]!, sum = cost.slice(i, j + 1).reduce((x, y) => x + y, 0); ts[i] = a + ((ts[j]! - a) * cost[i]) / sum; }
  let head = 0; return { source, notes, track, styles, end: all.at(-1)!.at, keys: all.map((p, i) => { if (p.heading !== undefined) head = p.heading; const T = trip.get(p); return { t: +ts[i]!.toFixed(3), ...(T !== undefined && !p.through ? { dur: +T.toFixed(3) } : {}), ...(p.through ? { through: true } : {}), ...(p.hold ? { hold: true } : {}), ...(p.there !== undefined && !p.through && !p.hold ? { onWord: true } : {}), at: p.at, zoom: +zoom[i].toFixed(4), pitch: p.pitch ?? 0, bearing: head }; }).sort((a, b) => a.t - b.t) };
}

/** monotone cubic through points: no overshoot, the speed runs through every point that lies between its neighbours */
export function curve(x: number[], y: number[], /** speed at the last point, when something else goes on from there */ end = 0): (t: number) => number {
  const n = x.length, h = x.slice(1).map((v, i) => Math.max(1e-6, v - x[i])), d = h.map((v, i) => (y[i + 1] - y[i]) / v), m = Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) if (d[i - 1] * d[i] > 0) { const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i]); }
  if (end && n > 1 && end * d[n - 2] > 0) m[n - 1] = Math.sign(end) * Math.min(Math.abs(end), 2.6 * Math.abs(d[n - 2]));
  return (t) => { if (t <= x[0]) return y[0]; if (t >= x[n - 1]) return y[n - 1]; let i = 0; while (t > x[i + 1]) i++; const u = (t - x[i]) / h[i], a = 1 - u; return y[i] * (1 + 2 * u) * a * a + y[i + 1] * (3 - 2 * u) * u * u + h[i] * (m[i] * u * a * a - m[i + 1] * u * u * a); };
}
/** goes on from the camera `first` of the scene before; from far away it rises on the way to the first point */
export function joinFlight(first: CamKey, keys: CamKey[]): CamKey[] {
  if ((keys.at(-1) as { flow?: number } | undefined)?.flow && keys.length === 2) {   // map.city: straight down from where the camera is; out of another city it begins anew far above its own place
    if ((first.zoom ?? 3) <= (keys[1].zoom ?? 3) - 4) return [first, keys[1]]; if (kmBetween(first.center as LL, keys[1].center as LL) > 30) return keys;
  }
  const l = afterFlight(keys, first), a = l[0], b = l[1]; if (!b || b.through || b.center !== keys[0].center) return l; const km = kmBetween(a.center as LL, b.center as LL), w = Math.max(widthAt(a.zoom ?? 3, a.center[1]), widthAt(b.zoom ?? 3, b.center[1])); if (km * 1500 <= w * 2) return l;
  const x = nearLon(b.center[0], a.center[0]), [x0, y0] = lonLatToWorld(a.center[0], a.center[1], 0), [x1, y1] = lonLatToWorld(x, b.center[1], 0), c = worldToLonLat((x0 + x1) / 2, (y0 + y1) / 2, 0) as LL; return [a, { t: b.t / 2, through: true, center: c, zoom: zoomOfWidth(Math.min(km * 1500, 1.6e7), c[1]), pitch: 0, bearing: b.bearing }, ...l.slice(1)];
}
const paths = new WeakMap<CamKey[], (t: number) => Cam>();
/** camera of a flight at time t. Never stands still between two points */
export function flightAt(keys: CamKey[], t: number): Cam {
  let f = paths.get(keys); if (!f) {
    const ts = keys.map((k) => k.t), turn = keys.map((k) => k.bearing ?? 0), lon = keys.map((k) => k.center[0]); for (let i = 1; i < keys.length; i++) { turn[i] = nearLon(turn[i], turn[i - 1]); lon[i] = nearLon(lon[i], lon[i - 1]); }
    const z = curve(ts, keys.map((k) => k.zoom ?? 3), (keys.at(-1) as { flow?: number }).flow), p = curve(ts, keys.map((k) => k.pitch ?? 0)), b = curve(ts, turn), P = keys.map((k, i) => lonLatToWorld(lon[i], Math.max(-89, Math.min(89, k.center[1])), 0)), way = curve(ts, ts.map((_, i) => i)), polar = keys.some((k) => Math.abs(k.center[1]) > POLE);
    const end = ts[ts.length - 1], flow = (keys.at(-1) as { flow?: number }).flow ?? 0;
    f = (s) => {
      let i = 0; while (i < keys.length - 2 && s > ts[i + 1]) i++; const zoom = z(s) + flow * Math.max(0, s - end),   /* under the picture that goes on from here it still moves */
        [za, zb] = [keys[i].zoom ?? 3, keys[i + 1]?.zoom ?? 3], u = c01(way(s) - i);
      // coming closer the target stays in the middle; at the same height the ground passes evenly
      const scale = Math.abs(zb - za) > 1e-3 ? (2 ** -zoom - 2 ** -za) / (2 ** -zb - 2 ** -za) : u, k = c01(u + (scale - u) * smooth((Math.abs(zb - za) - 0.2) / 0.8)), A = P[i], B = P[i + 1] ?? A;
      const [lo, la] = polar ? [lon[i] + ((lon[i + 1] ?? lon[i]) - lon[i]) * k, keys[i].center[1] + ((keys[i + 1] ?? keys[i]).center[1] - keys[i].center[1]) * k] : worldToLonLat(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, 0); return { lon: lo, lat: la, zoom, pitch: p(s), bearing: b(s) };
    }; paths.set(keys, f);
  }
  return f(t);
}

/** the parts of a flight between two stops, measured by what the eye sees: size of a part, and the second of the path at which `u` of it is done */
export function flightLegs(keys: CamKey[]): { size: (n: number) => { size: number; zoom: number }; at: (n: number, u: number) => number } {
  const N = 96, legs = new Map<number, { t0: number; t1: number; sum: number[]; zoom: number }>(); let from = 0;
  keys.forEach((k, n) => { if (!n || k.through) return; const t0 = keys[from].t, t1 = k.t, sum = [0]; let zoom = 0, a = flightAt(keys, t0); from = n;
    for (let i = 1; i <= N; i++) { const b = flightAt(keys, t0 + ((t1 - t0) * i) / N), p = lonLatToWorld(nearLon(a.lon, b.lon), a.lat, Math.min(a.zoom, b.zoom)), q = lonLatToWorld(b.lon, b.lat, Math.min(a.zoom, b.zoom)), z = Math.abs(b.zoom - a.zoom); zoom += z; sum.push(sum[i - 1] + z + (0.6 * Math.min(2000, Math.hypot(p[0] - q[0], p[1] - q[1]))) / 1080 + (0.5 * (Math.abs(b.bearing - a.bearing) + Math.abs(b.pitch - a.pitch))) / 60 + 1e-6); a = b; }
    legs.set(n, { t0, t1, sum, zoom }); });
  return { size: (n) => { const l = legs.get(n)!; return { size: l.sum[N], zoom: l.sum[N] }; }, at: (n, u) => { const l = legs.get(n)!, want = u * l.sum[N]; let i = 1; while (i < N && l.sum[i] < want) i++; const k = c01((want - l.sum[i - 1]) / (l.sum[i] - l.sum[i - 1])); return l.t0 + ((l.t1 - l.t0) * (i - 1 + k)) / N; } };
}
/** where the camera of a flight stops, seen from the middle of the screen: the first camera of the 3D scene that follows. Null when the map stays a globe */
export function flightEnd(spec: { move?: unknown; camera?: any[]; captions?: boolean; title?: string; subtitle?: string }, W: number, H: number): { center: LL; zoom: number; pitch: number; bearing: number } | null {
  if (spec.move) return null; const k = spec.camera?.at(-1), at = k && (Array.isArray(k.at) ? k.at : typeof k.at === 'string' ? resolvePlace(k.at, 'point').lonLat : null); if (!at || !(k.zoom > 8) || Math.abs(at[1]) > POLE) return null;
  const fr = frameOf(W, H, spec.captions !== false), top = spec.title ? fr.u * (spec.subtitle ? 190 : 140) : 0, c = recentre({ cam: { lon: at[0], lat: at[1], zoom: k.zoom, pitch: k.pitch ?? 0, bearing: k.bearing ?? 0 }, kind: 'flat', ox: fr.box.x + fr.box.w / 2, oy: fr.box.y + top + (fr.box.h - top) / 2 }, W, H, W / 2, H / 2);
  return { center: [c.lon, c.lat], zoom: c.zoom, pitch: c.pitch, bearing: c.bearing };
}
