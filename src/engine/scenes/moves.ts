/**
 * Satellite moves by name (`map.move`): spiral, hop, chase, orbit, slide, low, reveal, tilt. Each one is a formula of the time, not a
 * row of camera keys, so it never stops between two points and always keeps turning. Pure functions of the move and the time.
 */
import { kick } from '../kick';
import { PEAK, TOP_SPEED, zoomSeconds } from '../natural';
import { lonLatToWorld, nearLon, worldToLonLat, type Cam } from '../mapCamera';
import type { LL } from './mapView';

export const MOVES: Record<string, string> = {
  spiral: 'dives from space to a place and turns on the way down', hop: 'flies in arcs from place to place ("places"), low at each of them', chase: 'flies behind a vehicle (from, to) or along a coast, river or border (along), turns with every bend',
  orbit: 'circles around a place', slide: 'glides sideways past a place', low: 'flies low over the ground towards a place, the horizon in sight', reveal: 'starts close, pulls far out and turns: the place becomes a dot', tilt: 'looks straight down, then lifts its eyes to the horizon',
};
export interface Move {
  kind: string; /** second in the scene at which the camera has arrived (spiral), or the change starts (reveal, tilt) */ t?: number; /** degrees it turns (spiral, orbit, reveal, tilt) */ turn?: number; /** 1 = clockwise, -1 = the other way */ side?: 1 | -1;
  pitch?: number; heading?: number; /** arrival at every place of a hop */ at?: { t?: number }[]; /** chase: when the thing moves */ run?: [number, number]; seed?: number; /** chase: where the camera looked in the scene before */ before?: number;
}
export interface MoveKey { center: LL; zoom: number }
const D = Math.PI / 180, c01 = (x: number) => Math.max(0, Math.min(1, x)), smooth = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); }, lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** starts fast, lands softly: done after `len` seconds */
const go = (t: number, from: number, len: number) => (t <= from ? 0 : t >= from + len ? 1 : kick(t - from, len, true));
/** compass direction from a to b on the map, degrees clockwise from north */
export const headingOf = (a: LL, b: LL): number => { const [x, y] = lonLatToWorld(a[0], a[1], 0), [X, Y] = lonLatToWorld(nearLon(b[0], a[0]), b[1], 0); return Math.hypot(X - x, Y - y) < 1e-9 ? 0 : Math.atan2(X - x, y - Y) / D; };
/** the far key of a dive, brought nearer when there is no time for the whole way: nobody can follow a faster zoom */
const within = (far: MoveKey, close: MoveKey, len: number): MoveKey => { const zoom = Math.max(far.zoom, close.zoom - (len * TOP_SPEED) / PEAK), k = 2 ** (far.zoom - zoom); return zoom === far.zoom ? far : { zoom, center: [close.center[0] + nearLon(far.center[0] - close.center[0], 0) * k, close.center[1] + (far.center[1] - close.center[1]) * k] }; };
/** zoom steps per second it still comes closer after its move */
const CREEP = 0.045;
const DEFAULT: Record<string, { pitch: number; turn: number }> = { spiral: { pitch: 48, turn: 130 }, hop: { pitch: 44, turn: 0 }, chase: { pitch: 60, turn: 0 }, orbit: { pitch: 60, turn: 0 }, slide: { pitch: 50, turn: 16 }, low: { pitch: 73, turn: 0 }, reveal: { pitch: 55, turn: 80 }, tilt: { pitch: 72, turn: 45 } };

/** camera of a move at any time. `keys` = first and last camera (hop: one for every place); `path` = place at 0..1 of the way (chase) */
export function moveCam(m: Move, keys: MoveKey[], dur: number, path?: (k: number) => LL): (t: number) => Cam {
  let a = keys[0], b = keys[keys.length - 1]; const side = m.side ?? 1, std = DEFAULT[m.kind], P = m.pitch ?? std.pitch, turn = m.turn ?? (m.kind === 'spiral' ? Math.min(std.turn, Math.max(45, 16 * dur)) : std.turn), head = m.heading ?? 0, Z = b.zoom - CREEP * dur, [bx, by] = lonLatToWorld(b.center[0], b.center[1], 0);
  /** a place some picture widths to the right of and in front of `b` */
  const beside = (right: number, front: number, zoom: number, h: number): LL => { const k = 1080 / 2 ** zoom, s = Math.sin(h * D), c = Math.cos(h * D); return worldToLonLat(bx + k * (right * c + front * s), by + k * (right * s - front * c), 0) as LL; };
  const cam = (p: LL, zoom: number, pitch: number, bearing: number, bank = 0): Cam => ({ lon: p[0], lat: p[1], zoom, pitch, bearing, ...(bank ? { bank: Math.max(-7, Math.min(7, bank)) * smooth((pitch - 15) / 25) } : {}) });
  if (m.kind === 'spiral') {
    const len = Math.max(1, Math.min(dur * 0.85, m.t ?? Infinity, zoomSeconds(Math.abs(b.zoom - a.zoom)))); a = within(a, b, len); const from = Math.max(0, (m.t ?? 0) - len), far = 2 ** -a.zoom - 2 ** -b.zoom;
    return (t) => { const k = go(t, from, len), z = lerp(a.zoom, Z, k) + CREEP * t, w = Math.abs(far) < 1e-9 ? 0 : (2 ** -z - 2 ** -b.zoom) / far, late = go(t, from + len * 0.1, len * 1.25); return cam([b.center[0] + nearLon(a.center[0] - b.center[0], 0) * w, lerp(b.center[1], a.center[1], c01(w))], z, P * smooth((z - b.zoom + 5) / 4.6), head + side * (turn * (late - 1) + 2.6 * (t - dur / 2))); };
  }
  if (m.kind === 'orbit') { const T = m.turn ?? Math.min(300, 8 * dur); return (t) => cam(b.center, b.zoom - 0.3 + (0.3 * t) / dur, P + 3 * Math.sin((2 * Math.PI * t) / 9), head + side * T * (t / dur - 0.5)); }
  if (m.kind === 'slide') return (t) => { const u = t / dur - 0.5, h = head - side * turn * u; return cam(beside(side * 0.95 * u, 0, b.zoom, head), Z + CREEP * t, P, h); };
  if (m.kind === 'low') return (t) => { const u = c01(t / dur), h = head + side * 7 * Math.sin((2 * Math.PI * t) / 8); return cam(beside(side * 0.12 * (1 - u) * Math.sin(t), -3.2 * (1 - u) ** 1.35, b.zoom, head), Z + CREEP * t, lerp(P, P - 12, smooth((u - 0.6) / 0.4)), h, side * 4.5 * Math.cos((2 * Math.PI * t) / 8)); };
  if (m.kind === 'reveal') {
    const len = Math.max(1, Math.min(dur * 0.8, zoomSeconds(Math.abs(b.zoom - a.zoom)))), from = Math.min(m.t ?? dur * 0.2, dur - len); b = within(b, a, len); const far = 2 ** -b.zoom - 2 ** -a.zoom;
    return (t) => { const k = go(t, from, len), z = lerp(a.zoom, b.zoom, k) - CREEP * 0.6 * t, w = Math.abs(far) < 1e-9 ? k : (2 ** -lerp(a.zoom, b.zoom, k) - 2 ** -a.zoom) / far; return cam([a.center[0] + nearLon(b.center[0] - a.center[0], 0) * w, lerp(a.center[1], b.center[1], w)], z, lerp(P, 14, smooth(k * 1.15)), head + side * (turn * k + 2.6 * t)); };
  }
  if (m.kind === 'tilt') { const len = Math.min(2.6, dur * 0.55), from = Math.min(m.t ?? dur * 0.28, dur - len); return (t) => { const k = go(t, from, len); return cam(beside(0, 0.16 * k, b.zoom, head), b.zoom - 0.5 + 0.35 * k + CREEP * t, P * k, head + side * (turn * (k - 1) + 2.2 * t)); }; }
  if (m.kind === 'chase') {
    const [t0, d] = m.run!, N = 160, hs: number[] = []; for (let i = 0; i <= N; i++) { const h = headingOf(path!(c01(i / N - 0.035)), path!(c01(i / N + 0.035))); hs.push(i ? hs[i - 1] + ((((h - hs[i - 1]) % 360) + 540) % 360) - 180 : ((h + 540) % 360) - 180); }
    /* about a second of the way: it follows every bend, but does not swing to and fro with each small turn of a road */ const J = Math.round(Math.max(14, Math.min(64, (N * 1.1) / d))), soft = hs.map((_, i) => { let s = 0, w = 0; for (let j = -J; j <= J; j++) { const g = Math.exp(-((j / J) ** 2) * 2.5); s += hs[Math.max(0, Math.min(N, i + j))] * g; w += g; } return s / w; }), at = (k: number) => { const x = c01(k) * N, i = Math.min(N - 1, Math.floor(x)); return lerp(soft[i], soft[i + 1], x - i); };
    /* a calm eye: at most about 10 degrees a second on the way, and after another scene never more than 50 degrees away from where it looked */
    const mid = soft.reduce((x, y) => x + y, 0) / soft.length, all = soft.reduce((x, y, i) => x + (i ? Math.abs(y - soft[i - 1]) : 0), 0), less = Math.min(1, (10 * d) / Math.max(1, all)), off = m.before === undefined ? 0 : nearLon(mid - m.before, 0), shift = Math.max(-50, Math.min(50, off)) - off; soft.forEach((h, i) => { soft[i] = mid + shift + (h - mid) * less; });
    /** degrees the way bends per whole length */ const slope = (k: number) => (at(k + 0.02) - at(k - 0.02)) / 0.04;
    const len = Math.max(1, Math.min(2.2, t0 + d * 0.3));
    return (t) => { const k = smooth((t - t0) / d), e = go(t, 0, len), over = Math.max(0, t - t0 - d), p = path!(c01(k + 0.012 * (1 - smooth(over)))); return cam(p, lerp(b.zoom - 2.1, b.zoom, e) + 0.1 * Math.sin(t * 0.8) - 0.1 * over, lerp(12, P, e), lerp(0.35, 1, e) * at(k) + side * (5 * Math.sin((2 * Math.PI * t) / 9) + 5 * over * smooth(over)), e * 0.28 * slope(k) * ((6 * c01((t - t0) / d) * (1 - c01((t - t0) / d))) / d)); };
  }
  // hop: arcs; on the way the ground passes at an even speed, so the height decides how far the camera gets
  const n = keys.length, T = keys.map((_, i) => m.at?.[i]?.t); T[0] ??= 0; T[n - 1] ??= Math.max((T.filter((x) => x !== undefined).at(-1) as number) + 0.8, dur * 0.84); for (let i = 1; i < n; i++) if (T[i] === undefined) { let j = i; while (T[j] === undefined) j++; T[i] = T[i - 1]! + (T[j]! - T[i - 1]!) / (j - i + 1); }
  const legs = keys.slice(1).map((q, i) => {
    const gap = T[i + 1]! - T[i]!, p = keys[i], [x0, y0] = lonLatToWorld(p.center[0], p.center[1], 0), [x1, y1] = lonLatToWorld(nearLon(q.center[0], p.center[0]), q.center[1], 0), low = Math.min(p.zoom, q.zoom), px = Math.hypot(x1 - x0, y1 - y0) * 2 ** low, rise = Math.max(0.5, Math.min(low - 2.4, Math.log2(Math.max(1, px / 800)), 0.76 * gap * 0.88)), len = Math.max(0.8, Math.min(gap * 0.88, zoomSeconds(2.7 * rise + 0.6)));
    const f = [0]; for (let s = 1; s <= 64; s++) f.push(f[s - 1] + 2 ** (rise * Math.sin((Math.PI * (s - 0.5)) / 64) ** 2)); const dir = headingOf(p.center, q.center); return { x0, y0, x1, y1, rise, len, from: T[i + 1]! - len, way: (u: number) => { const x = c01(u) * 64, s = Math.min(63, Math.floor(x)); return (f[s] + (f[s + 1] - f[s]) * (x - s)) / f[64]; }, lean: Math.max(-38, Math.min(38, Math.sin(dir * D) * 38)) };
  });
  return (t) => {
    let i = 0; while (i < legs.length - 1 && t > legs[i + 1].from) i++; const l = legs[i], u = go(t, l.from, l.len), w = l.way(u), up = Math.sin(Math.PI * u) ** 2, s = i % 2 ? -side : side, h0 = i ? legs[i - 1].lean * 0.45 : -s * 8, h1 = l.lean * 0.45, [lon, lat] = worldToLonLat(lerp(l.x0, l.x1, w), lerp(l.y0, l.y1, w), 0);
    return cam([lon, lat], lerp(keys[i].zoom, keys[i + 1].zoom, u) - l.rise * up + 0.05 * Math.sin(t), P - 20 * up, head + lerp(h0, h1, u) + l.lean * 0.55 * up + 7 * Math.sin((2 * Math.PI * t) / 10) * side, l.lean * 0.16 * up);
  };
}
/** what is wrong with an order, in words */
export function moveProblem(o: any): string {
  const all = Object.entries(MOVES).map(([k, v]) => `${k} (${v})`).join('; '), no = (x: string) => `map.move: ${x}`; if (!MOVES[o.move]) return no(`"move" is one of ${Object.keys(MOVES).join(', ')}. ${all}`);
  if (o.move === 'hop') { if (!Array.isArray(o.places) || o.places.length < 2) return no('hop needs "places": two or more, each a name or {"place":"Lae","word":"Lae"}.'); } else if (o.move === 'chase') { if (!o.along && !(o.from && o.to)) return no('chase needs "from" and "to", or "along": {"coast":"Norway"}, {"river":"Nile"} or {"border":["India","Nepal"]}.'); } else if (!o.place) return no(`${o.move} needs a "place".`);
  for (const [k, a, b] of [['width', 400, 2e7], ['far', 400, 2e7], ['pitch', 0, 80], ['turn', -720, 720], ['heading', -360, 360]] as const) if (o[k] !== undefined && !(typeof o[k] === 'number' && o[k] >= a && o[k] <= b)) return no(`${k} is a number from ${a} to ${b}.`); return '';
}
