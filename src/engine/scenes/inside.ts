/**
 * A name written into the shape of a country or realm, like on old wall maps: the letters follow the shape in one calm bow and are
 * as big as the land allows. Pure geometry, worked out once for each scene.
 */
import { fromMerc, letters, toMerc } from './mapText';
import type { LL } from './mapView';
import type { AreaFeature } from './places';

type P = [number, number];
const ringArea = (r: P[]) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
/** the biggest piece of land, in map units; a shape across the date line is joined together */
function mainRing(f: AreaFeature): P[] {
  const g = f.geometry as any, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as LL[][][];
  const rings = polys.map((p) => { const x0 = p[0][0][0]; return p[0].map(([lo, la]) => toMerc([lo - Math.round((lo - x0) / 360) * 360, Math.max(-80, Math.min(80, la))])); });
  return rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
}
type Col = { x: number; m: number; h: number };
/** all stretches of land on the line x = c */
function stretches(r: P[], c: number): Col[] {
  const ys: number[] = []; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; if (a[0] <= c !== b[0] <= c) ys.push(a[1] + ((c - a[0]) / (b[0] - a[0])) * (b[1] - a[1])); }
  ys.sort((a, b) => a - b); const out: Col[] = []; for (let i = 0; i + 1 < ys.length; i += 2) out.push({ x: c, m: (ys[i] + ys[i + 1]) / 2, h: (ys[i + 1] - ys[i]) / 2 }); return out;
}
/** the bands of land that hang together from left to right: Anatolia is another band than Egypt below it */
function bands(cols: Col[][]): Col[][] {
  const out: Col[][] = [], seen = new Set<string>(), next = (from: Col, l: Col[] | undefined) => { let b: Col | null = null, most = 0; for (const c of l ?? []) { const o = Math.min(from.m + from.h, c.m + c.h) - Math.max(from.m - from.h, c.m - c.h); if (o > most) { most = o; b = c; } } return b; };
  for (let k = 3; k < cols.length; k += 6) for (const seed of cols[k]) { const row = [seed]; for (let i = k - 1, c: Col | null = seed; i >= 0 && (c = next(c!, cols[i])); i--) row.unshift(c); for (let i = k + 1, c: Col | null = seed; i < cols.length && (c = next(c!, cols[i])); i++) row.push(c); const id = row.map((c) => c.m.toFixed(5)).join(); if (row.length > 2 && !seen.has(id)) { seen.add(id); out.push(row); } }
  return out;
}
export interface InsideFit { /** the bow on which the letters stand (their middle) */ line: LL[]; /** length of the whole name on the ground */ km: number; /** space between two letters, in letter heights */ gap: number; /** letter height, Mercator 0..1 */ em: number }
const WIDE = 0.74;   // a bold capital, in letter heights
/** the part of a ring inside a box (map units) */
function cut(r: P[], b: [number, number, number, number]): P[] {
  const side = (q: P[], axis: 0 | 1, lim: number, low: boolean): P[] => { const inn = (p: P) => (low ? p[axis] >= lim : p[axis] <= lim), out: P[] = []; q.forEach((p, i) => { const o = q[(i + q.length - 1) % q.length]; if (inn(p) !== inn(o)) { const k = (lim - o[axis]) / (p[axis] - o[axis]); out.push([o[0] + (p[0] - o[0]) * k, o[1] + (p[1] - o[1]) * k]); } if (inn(p)) out.push(p); }); return out; };
  return side(side(side(side(r, 0, b[0], true), 1, b[1], true), 0, b[2], false), 1, b[3], false);
}
/** the picture as a box in map units; undefined where the edge is not on the map (globe) */
export function seenMerc(v: { at: (p: LL) => [number, number] | null; W: number; H: number }, at: LL, box: { x: number; y: number; w: number; h: number }): [number, number, number, number] | undefined {
  const c = toMerc(at), p = v.at(at), e = 1e-4, q = v.at(fromMerc(c[0] + e, c[1])), r = v.at(fromMerc(c[0], c[1] + e)); if (!p || !q || !r) return undefined; const kx = Math.hypot(q[0] - p[0], q[1] - p[1]) / e, ky = Math.hypot(r[0] - p[0], r[1] - p[1]) / e; if (!(kx > 0 && ky > 0)) return undefined;
  return [c[0] + (box.x - p[0]) / kx, c[1] + (box.y - p[1]) / ky, c[0] + (box.x + box.w - p[0]) / kx, c[1] + (box.y + box.h - p[1]) / ky];
}
/**
 * null = the shape is too crooked for its name. seen: only this part of the map is in the picture. least: letters smaller than this
 * may reach over the border, which stays readable (white letters with a dark rim).
 */
export function fitInside(f: AreaFeature, text: string, o: { seen?: [number, number, number, number]; least?: number; /** how much it may grow beyond its land (default 2.6 times) */ over?: number } = {}): InsideFit | null {
  const b = fit(f, text, o.seen); if (!b || !o.least || b.em >= o.least) return b;
  // still small (a realm like a crescent): the name grows around its middle, beyond the border
  const k = Math.min(o.over ?? 2.6, o.least / b.em), n = letters(text).length, gap = Math.min(b.gap, 0.12), M = b.line.map(toMerc), m = M[20], was = Math.hypot(M[40][0] - M[0][0], M[40][1] - M[0][1]), em = b.em * k, q = ((n * WIDE + (n - 1) * gap) * em * 1.15) / was; let P = M.map((p): P => [m[0] + (p[0] - m[0]) * q, m[1] + (p[1] - m[1]) * q]);
  if (o.seen) { const x = P.map((p) => p[0]), a = Math.min(...x), z = Math.max(...x), d = a < o.seen[0] ? o.seen[0] - a : z > o.seen[2] ? o.seen[2] - z : 0; P = P.map((p): P => [p[0] + d, p[1]]); }
  return { ...b, line: P.map((p) => fromMerc(p[0], p[1])), em, gap, km: b.km * q };
}
function fit(f: AreaFeature, text: string, seen: [number, number, number, number] | undefined): InsideFit | null {
  let ring = mainRing(f); if (seen) { const m = (seen[0] + seen[2]) / 2, x = ring.reduce((a, p) => a + p[0], 0) / ring.length, sh = Math.round(m - x); if (sh) ring = ring.map((p): P => [p[0] + sh, p[1]]); const c = cut(ring, seen); if (c.length > 3 && ringArea(c) > ringArea(ring) * 0.02) ring = c; } if (ring.length < 4) return null; const n = Math.max(1, letters(text).length);
  // the long axis of the land, never steeper than 58 degrees
  let A = 0, cx = 0, cy = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], k = (p[0] - ring[0][0]) * (q[1] - ring[0][1]) - (q[0] - ring[0][0]) * (p[1] - ring[0][1]); A += k; cx += k * ((p[0] + q[0] + ring[0][0]) / 3); cy += k * ((p[1] + q[1] + ring[0][1]) / 3); }); if (!A) return null; cx /= A; cy /= A;
  let xx = 0, yy = 0, xy = 0, w = 0; { const X = ring.map((p) => p[0]), Y = ring.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y); for (let i = 0; i < 40; i++) { const x = x0 + ((i + 0.5) / 40) * (x1 - x0), ys: number[] = []; for (let k = 0; k < ring.length; k++) { const a = ring[k], b = ring[(k + 1) % ring.length]; if (a[0] <= x !== b[0] <= x) ys.push(a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])); } for (let j = 0; j < 40; j++) { const y = y0 + ((j + 0.5) / 40) * (y1 - y0); if (ys.filter((q) => q < y).length % 2) { xx += (x - cx) ** 2; yy += (y - cy) ** 2; xy += (x - cx) * (y - cy); w++; } } } if (!w) return null; }
  const axis = 0.5 * Math.atan2(2 * xy, xx - yy), spread = Math.sqrt(((xx - yy) / 2) ** 2 + xy ** 2), round = 1 - ((xx + yy) / 2 - spread) / ((xx + yy) / 2 + spread);
  let best: { em: number; a: number; at: number; gap: number; q: [number, number, number]; score: number } | null = null;
  for (const turn of [...new Set([0, axis * round, axis * round * 0.6])].map((a) => Math.max(-1.01, Math.min(1.01, a)))) {
    const C = Math.cos(-turn), S = Math.sin(-turn), r = ring.map(([x, y]): P => [(x - cx) * C - (y - cy) * S, (x - cx) * S + (y - cy) * C]), X = r.map((p) => p[0]), x0 = Math.min(...X), x1 = Math.max(...X), M = 60, all = Array.from({ length: M }, (_, i) => stretches(r, x0 + ((i + 0.5) / M) * (x1 - x0)));
    for (const cols of bands(all)) {
    const c0 = cols[0].x, c1 = cols.at(-1)!.x;
    // letters of every size, from big to small: the first that fit somewhere, on a parabola through the middle of the land
    const top = Math.max(...cols.map((c) => c.h)) * 1.25;
    for (let em = top; em > top * 0.05; em *= 0.93) {
      let found = false;
      for (const gap of [1.15, 0.85, 0.6, 0.38, 0.2, 0.08]) {
        const L = (n * WIDE + (n - 1) * gap) * em; if (L > (c1 - c0) * 0.96) continue;
        for (let k = 0; k <= 8; k++) {
          const at = c0 + L / 2 + (k / 8) * (c1 - c0 - L), part = cols.filter((c) => Math.abs(c.x - at) <= L / 2 + em * 0.3); if (part.length < 3) continue;
          const q = parabola(part.map((c) => [c.x - at, c.m, Math.min(c.h, em * 1.6)])), bend = Math.abs(q[2]) * L; if (bend > 0.75) continue;   // calm: no more than a gentle bow
          if (part.every((c) => { const y = q[0] + q[1] * (c.x - at) + q[2] * (c.x - at) ** 2; return Math.abs(y - c.m) + em * 0.68 < c.h; })) { const score = em * (1 + 0.35 * Math.min(1, L / (x1 - x0))) * (1 - Math.abs(turn) * 0.3) * (1 - 0.12 * Math.abs(k - 4) / 4) * (n > 1 && gap < 0.15 ? 0.9 : 1); if (!best || score > best.score) best = { em, a: turn, at, gap, q, score }; found = true; }
        }
      }
      if (found || em < (best?.em ?? 0) * 0.7) break;
    }
    }
  }
  if (!best) return null; const { em, a, at, gap, q } = best, L = (n * WIDE + (n - 1) * gap) * em, C = Math.cos(a), S = Math.sin(a), pts: P[] = Array.from({ length: 41 }, (_, i) => { const d = (i / 40 - 0.5) * L * 1.15, x = at + d, y = q[0] + q[1] * d + q[2] * d * d; return [cx + x * C - y * S, cy + x * S + y * C]; });
  const line = pts.map(([x, y]) => fromMerc(x, y)), mid = line[20]; return { line, gap, em, km: L * 40075 * Math.cos((mid[1] * Math.PI) / 180) };
}
/** y = a + b x + c x^2 through weighted points */
function parabola(p: [number, number, number][]): [number, number, number] {
  const s = Math.max(...p.map((q) => Math.abs(q[0]))) || 1, m = [0, 0, 0, 0, 0], v = [0, 0, 0]; for (const [x0, y, w] of p) { const x = x0 / s; let k = w; for (let i = 0; i < 5; i++) { m[i] += k; if (i < 3) v[i] += k * y; k *= x; } }
  m[0] += 1e-12; m[4] += m[0] * 0.02;   // short stretches stay straight
  const det = (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g), D = det(m[0], m[1], m[2], m[1], m[2], m[3], m[2], m[3], m[4]); if (Math.abs(D) < 1e-18 * m[0] ** 3) return [v[0] / m[0], 0, 0];
  return [det(v[0], m[1], m[2], v[1], m[2], m[3], v[2], m[3], m[4]) / D, det(m[0], v[0], m[2], m[1], v[1], m[3], m[2], v[2], m[4]) / D / s, det(m[0], m[1], v[0], m[1], m[2], v[1], m[2], m[3], v[2]) / D / s / s];
}
