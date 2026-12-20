/** Label anchoring: pole of inaccessibility (polylabel) of the VISIBLE part (polygon ∩ viewport) of a country. */
type P = [number, number];

/** Sutherland–Hodgman clip of a ring to the rectangle [x0,y0,x1,y1]. */
export function clipRing(ring: P[], x0: number, y0: number, x1: number, y1: number): P[] {
  const edges: [(p: P) => boolean, (a: P, b: P) => P][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let out = ring;
  for (const [inside, cut] of edges) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out;
}
export const ringArea = (r: P[]) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(s) / 2; };

function pointToRingDist(x: number, y: number, ring: P[]): number { // signed: + inside
  let inside = false, min = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0;
    min = Math.min(min, Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)));
  }
  return inside ? min : -min;
}
/** polylabel (Mapbox): the point deepest inside the ring, within `precision` px */
export function polylabel(ring: P[], precision = 2): { x: number; y: number; d: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const w = x1 - x0, h = y1 - y0, size = Math.min(w, h); let half = size / 2;
  if (size === 0) return { x: x0, y: y0, d: 0 };
  type C = { x: number; y: number; h: number; d: number; max: number };
  const mk = (x: number, y: number, hh: number): C => { const d = pointToRingDist(x, y, ring); return { x, y, h: hh, d, max: d + hh * Math.SQRT2 }; };
  const q: C[] = []; for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) q.push(mk(x + half, y + half, half));
  let best = mk(x0 + w / 2, y0 + h / 2, 0);
  let guard = 0;
  while (q.length && guard++ < 4000) {
    q.sort((a, b) => b.max - a.max); const c = q.shift()!;
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    half = c.h / 2; q.push(mk(c.x - half, c.y - half, half), mk(c.x + half, c.y - half, half), mk(c.x - half, c.y + half, half), mk(c.x + half, c.y + half, half));
  }
  return { x: best.x, y: best.y, d: best.d };
}
/**
 * polygons: [[outer ring (lon,lat), hole...], ...]. `project` returns screen xy or null (behind camera).
 * Returns the anchor on the biggest visible part and how much of the country is visible; null if nothing usable.
 */
export function visibleAnchor(polygons: number[][][][], project: (p: [number, number]) => number[] | null, W: number, H: number, margin = 0): { x: number; y: number; visArea: number; fracOfPoly: number; fracOfView: number } | null {
  let best: { ring: P[]; area: number } | null = null, vis = 0, tot = 0;
  for (const poly of polygons) {
    const outer = poly[0]; if (!outer || outer.length < 3) continue;
    const pr: P[] = []; let ok = true;
    for (const ll of outer) { const q = project(ll as [number, number]); if (!q) { ok = false; continue; } pr.push([q[0], q[1]]); }
    if (pr.length < 3 || !ok && pr.length < outer.length * 0.6) continue;
    const full = ringArea(pr); tot += full;
    const clipped = clipRing(pr, margin, margin, W - margin, H - margin); if (clipped.length < 3) continue;
    const a = ringArea(clipped); vis += a;
    if (!best || a > best.area) best = { ring: clipped, area: a };
  }
  if (!best || best.area < 1) return null;
  const pl = polylabel(best.ring, Math.max(1.5, Math.sqrt(best.area) * 0.02));
  return { x: pl.x, y: pl.y, visArea: vis, fracOfPoly: tot ? vis / tot : 0, fracOfView: vis / (W * H) };
}
