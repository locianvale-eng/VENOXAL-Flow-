/**
 * Living camera, story or scene field "living": true. The map is never still: it turns a little all the time, every zoom carries
 * a real turn, and the camera comes into a scene with the speed it had at the end of the one before. Numbers measured frame by
 * frame on map Shorts that do this well: turning 80 to 93 % of the time, 1.3 to 3.7 degrees a second between two moves, 5 to 11
 * degrees with a zoom, another direction every 2 to 3 s, 220 to 460 degrees a minute. The heading the scene asks for stays in
 * charge: the turning goes to and fro around it. Pure functions; without the field nothing changes.
 */
import { kick, type ChosenMove, type Pose5 } from './kick';
import { nearLon, rnd, type Cam } from './mapCamera';

/** farthest the map turns away from the heading of the scene, in degrees */
export const TURN_MAX = 15;
/** seconds in which the turning takes another speed or direction */
const SOFT = 0.7;
const c01 = (x: number) => Math.max(0, Math.min(1, x));
/** integral of a smoothstep over SOFT seconds */
const ramp = (t: number) => { const x = c01(t / SOFT); return SOFT * (x * x * x - (x * x * x * x) / 2) + Math.max(0, t - SOFT); };

export interface Turn { t: number; gap: number; len?: number; /** degrees with the move itself */ step: number; /** degrees a second after it */ rate: number }
/**
 * One turn for every move. `own` = degrees the scene itself turns in that move (then the living turn stays small), `safe` = is what
 * is spoken about still in the picture with this much turn at that time?
 */
export function livingTurns(moves: ChosenMove[], end: number, o: { seed?: number; own?: (m: ChosenMove) => number; safe?: (b: number, t: number) => boolean } = {}): Turn[] {
  const seed = o.seed ?? 0, out: Turn[] = []; let at = 0, dir = rnd(seed, 601) < 0.5 ? 1 : -1;
  const list: (ChosenMove | null)[] = moves.length && moves[0].t <= 0.01 ? moves : [null, ...moves];
  list.forEach((m, i) => {
    const r = (k: number) => rnd(seed, 620 + i * 5 + k), t = m?.t ?? 0, next = list[i + 1]?.t ?? Math.max(end, t + 0.5), gap = next - t, before = i && list[i - 1] ? list[i - 1]!.to5 : { z: 0, b: 0 };
    const dz = m ? Math.abs(m.to5.z - before.z) : 0, swing = m ? m.to5.b : 0, own = m ? (o.own?.(m) ?? 0) + Math.abs(m.to5.b - before.b) : 0, zooms = !!m && (m.win >= 0 || dz > 0.4);
    const step0 = !m ? 0 : Math.max(0, (zooms ? 6.5 + 4.5 * r(1) : 3 + 2.5 * r(1)) - 0.7 * own), rate0 = 1.7 + 1.6 * r(2); let best = { step: 0, rate: 0, v: -Infinity };
    // mostly the other way round than before, never far from the heading, and what is spoken about stays in the picture
    for (const d of [-dir, dir]) for (const s of [1, 0.75, 0.5, 0.25]) {
      const step = step0 * s * d, rate = rate0 * (0.4 + 0.6 * s) * d, mid = at + step, to = mid + rate * gap; if (Math.max(Math.abs(to + swing), Math.abs(mid + swing)) > TURN_MAX - 1.8) continue;
      if (o.safe && ![[mid, t + Math.min(gap, 1)], [to, next]].every(([b, x]) => o.safe!(b, x))) continue; const v = s + (d === -dir ? 0.3 : 0) - 0.3 * Math.abs(to) / TURN_MAX; if (v > best.v) best = { step, rate, v };
    }
    if (best.v === -Infinity) best = { step: 0, rate: -Math.sign(at || dir) * Math.min(1.2, Math.abs(at) / Math.max(1, gap) + 0.35), v: 0 };   // no room: slowly back
    at += best.step + best.rate * gap; dir = Math.sign(best.rate) || dir; out.push({ t, gap, len: m?.len, step: best.step, rate: best.rate });
  });
  return out;
}
/** degrees the living camera adds at time t. Starts at zero with no speed, so joined scenes fit */
export function livingTurn(turns: Turn[], t: number): number {
  let b = 0; turns.forEach((m, i) => { if (t <= m.t) return; const before = i ? turns[i - 1].rate : 0; b += m.step * kick(t - m.t, m.gap, false, m.len) + (m.rate - before) * ramp(t - m.t); }); return b;
}
/** slow waves besides the turning: about 1 % of the picture width and 0.04 zoom steps a second */
export function livingDrift(t: number, seed: number): Pose5 {
  const w = (T: number, k: number) => { const f = rnd(seed, k) * 0.6; return Math.sin((2 * Math.PI * t) / T + f) - Math.sin(f); };
  return { z: 0.075 * w(11, 81), x: 0.016 * w(9, 82), y: 0.008 * (Math.cos((2 * Math.PI * t) / 7.5) - 1), b: 0, p: 1.6 * w(12, 83) };
}

/** how fast a camera moves, per second */
export interface Speed { lon: number; lat: number; zoom: number; pitch: number; bearing: number }
/** the speed of a camera just before time t */
export function speedAt(cam: (t: number) => Cam, t: number, dt = 0.05): Speed { const a = cam(Math.max(0, t - dt)), b = cam(t), q = Math.min(dt, t) || 1; return { lon: nearLon(b.lon - a.lon, 0) / q, lat: (b.lat - a.lat) / q, zoom: (b.zoom - a.zoom) / q, pitch: (b.pitch - a.pitch) / q, bearing: nearLon(b.bearing - a.bearing, 0) / q }; }
/** the last speed runs on into the next scene and is gone after 1.2 s, while the moves of the new scene take over */
export function runOn(c: Cam, v: Speed | undefined, t: number): Cam {
  const T = 1.2; if (!v || t >= T || t <= 0) return c; const x = t / T, k = t * (1 - x * x * (3 - 2 * x)), q = (y: number, m: number) => Math.max(-m, Math.min(m, y)) * k, deg = 360 / 2 ** c.zoom;   // at most one picture width a second
  return { lon: c.lon + q(v.lon, deg), lat: Math.max(-84, Math.min(84, c.lat + q(v.lat, deg))), zoom: c.zoom + q(v.zoom, 2), pitch: Math.max(0, c.pitch + q(v.pitch, 20)), bearing: c.bearing + q(v.bearing, 20), ...(c.roll === undefined ? {} : { roll: c.roll + q(v.bearing, 20) }) };
}

/** 3 x 3 matrix, row by row, that moves a screen point of the picture to where the same ground is in another view */
export type Shift = [number, number, number, number, number, number, number, number, number];
/** from four points and where they go (both seen on a flat ground); null when they do not fit */
export function shiftOf(from: [number, number][], to: [number, number][]): Shift | null {
  const A: number[][] = []; from.forEach(([x, y], i) => { const [X, Y] = to[i]; A.push([x, y, 1, 0, 0, 0, -X * x, -X * y, X], [0, 0, 0, x, y, 1, -Y * x, -Y * y, Y]); });
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; if (Math.abs(A[p][c]) < 1e-9) return null; [A[c], A[p]] = [A[p], A[c]]; for (let r = 0; r < 8; r++) { if (r === c) continue; const k = A[r][c] / A[c][c]; for (let j = c; j < 9; j++) A[r][j] -= k * A[c][j]; } }
  const h = A.map((r, i) => r[8] / r[i]); return h.every(Number.isFinite) ? ([...h, 1] as Shift) : null;
}
