/**
 * Effects on shapes of the map: a border drawn from two ends, patterns inside a country, one shape turning into another,
 * a band of light, and a glow made of three blurs. Everything is worked out on the ground (degrees), so nothing slides when
 * the camera moves. Pure functions of time. Where each effect was seen: docs/tools-geo.md.
 */
import { geoDistance, geoInterpolate } from 'd3-geo';
import { poolC } from '../maskOps';
import { bbox } from './baseMap';
import { alpha, c01, mix, smooth, type Box } from './kit';
import type { LL, MapView } from './mapView';
import type { AreaFeature } from './places';

type C = CanvasRenderingContext2D;
const D = Math.PI / 180, mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * D) / 2)) / D, unMerc = (y: number) => (2 * Math.atan(Math.exp(y * D)) - Math.PI / 2) / D;

// ---------------------------------------------------------------- outlines
export interface Ring { pts: LL[]; /** length up to each point, in degrees on the ground */ cum: number[]; len: number }
const ringCache = new WeakMap<object, Ring[]>();
/** the outer borders of a place, biggest first, each starting at its northernmost point */
export function ringsOf(f: AreaFeature): Ring[] {
  const got = ringCache.get(f); if (got) return got; const g = f.geometry as any, polys: LL[][][] = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const all = polys.map((p): Ring => {
    const open = p[0].slice(0, -1); let top = 0; open.forEach((q, i) => { if (q[1] > open[top][1]) top = i; }); const pts = [...open.slice(top), ...open.slice(0, top + 1)], cum = [0];
    for (let i = 1; i < pts.length; i++) { const dx = (((pts[i][0] - pts[i - 1][0] + 540) % 360) - 180) * Math.cos(pts[i][1] * D); cum.push(cum[i - 1] + (seam(pts[i - 1], pts[i]) ? 0 : Math.hypot(dx, pts[i][1] - pts[i - 1][1]))); }
    return { pts, cum, len: cum[cum.length - 1] };
  }).filter((r) => r.len > 0).sort((a, b) => b.len - a.len);
  const out = all.filter((r, i) => i < 60 && r.len > all[0].len * 0.004); ringCache.set(f, out); return out;
}
/** the date line cuts countries in two: that cut is not a border */
const seam = (a: LL, b: LL) => Math.abs(a[0]) > 179.9 && Math.abs(b[0]) > 179.9;
const pointAt = (r: Ring, s: number): { p: LL; i: number } => { let lo = 0, hi = r.cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.cum[m] < s) lo = m + 1; else hi = m; } const i = Math.max(1, lo), a = r.pts[i - 1], b = r.pts[i], k = c01((s - r.cum[i - 1]) / Math.max(1e-9, r.cum[i] - r.cum[i - 1])); return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], i }; };
/** adds the part of a border between two lengths to the path; gives the screen point of its end */
function piece(ctx: C, v: MapView, r: Ring, from: number, to: number): [number, number] | null {
  if (to <= from) return null; const A = pointAt(r, from), B = pointAt(r, to), far = Math.max(v.W, v.H) * 1.5; let last: [number, number] | null = null, was: LL | null = null;
  const add = (p: LL) => { const q = v.at(p); if (q && last && was && !seam(was, p) && Math.hypot(q[0] - last[0], q[1] - last[1]) < far) ctx.lineTo(q[0], q[1]); else if (q) ctx.moveTo(q[0], q[1]); last = q; was = p; };
  add(A.p); for (let i = A.i; i < B.i; i++) add(r.pts[i]); add(B.p); return last;
}
/** islands start this long after each other */
export const ISLAND_GAP = 0.08, TRACE = 2;
const eased = (x: number) => { const k = c01(x); return k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; };
/** where ring `i` is on its way at second t0, 0..1: two tips of light, each draws one half */
export const traceAt = (rings: { len: number }[], i: number, t0: number, dur = TRACE): number => { const share = Math.max(0.35, Math.sqrt(rings[i].len / rings[0].len)); return eased((t0 - Math.min(i * ISLAND_GAP, dur * 0.4)) / (dur * share)); };
/** how much of the colour is there: it comes when the border is nearly closed */
export const fillAfterTrace = (t0: number, dur = TRACE): number => smooth((t0 - dur * 0.72) / 0.6);
export function traceBorder(ctx: C, v: MapView, f: AreaFeature, t0: number, o: { dur?: number; color: string; u: number; width?: number; glow?: number; bloom?: Bloom | null }): void {
  const rings = ringsOf(f), dur = o.dur ?? TRACE, w = (o.width ?? 5) * o.u, tips: [number, number, number][] = [], path = (c: C) => { c.beginPath(); rings.forEach((r, i) => { const k = traceAt(rings, i, t0, dur); if (k <= 0) return; for (const s of [0, 0.5]) { const e = piece(c, v, r, r.len * s, r.len * (s + k * 0.5)); if (e && k < 1 && c === ctx) tips.push([e[0], e[1], Math.max(0.35, Math.sqrt(r.len / rings[0].len))]); } }); };
  ctx.save(); ctx.lineJoin = ctx.lineCap = 'round'; path(ctx); ctx.lineWidth = w * 1.7; ctx.strokeStyle = alpha(o.color, 0.55); ctx.stroke(); ctx.lineWidth = w; ctx.strokeStyle = o.color; ctx.stroke(); ctx.lineWidth = w * 0.42; ctx.strokeStyle = mix(o.color, '#ffffff', 0.75); ctx.stroke();
  if (o.bloom && (o.glow ?? 0) > 0) { const b = o.bloom.on(o.glow!); path(b); b.lineJoin = b.lineCap = 'round'; b.lineWidth = w * 1.8; b.strokeStyle = o.color; b.stroke(); for (const [x, y, s] of tips) { b.beginPath(); b.arc(x, y, 15 * o.u * s, 0, 7); b.fillStyle = mix(o.color, '#ffffff', 0.6); b.fill(); } }
  for (const [x, y, s] of tips) spark(ctx, x, y, 46 * o.u * s, o.color); ctx.restore();
}
/** a tip of light */
export function spark(ctx: C, x: number, y: number, r: number, color: string): void { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, '#ffffff'); g.addColorStop(0.16, '#ffffff'); g.addColorStop(0.3, alpha(mix(color, '#ffffff', 0.55), 0.75)); g.addColorStop(1, alpha(color, 0)); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); }

// ---------------------------------------------------------------- how a colour comes in
export const ENTER_DUR: Record<string, number> = { trace2: TRACE, grow: 0.6, wipe: 0.6 };
/** the part of the picture an area has reached: `grow` spreads from a point (the capital), `wipe` runs from left to right; null = all of it */
export function reached(enter: string | undefined, k: number, b: Box, from: [number, number] | null): ((c: C) => void) | null {
  if (k >= 1 || (enter !== 'grow' && enter !== 'wipe')) return null; const q = smooth(k);
  if (enter === 'wipe') { const lean = b.h * 0.18, x = b.x - lean + (b.w + lean * 2) * q; return (c) => { c.beginPath(); c.moveTo(b.x - lean - 1e4, b.y - 1e4); c.lineTo(x + lean * (1 + 1e4 / Math.max(1, b.h)), b.y - 1e4); c.lineTo(x - lean * (1 + 1e4 / Math.max(1, b.h)), b.y + b.h + 1e4); c.lineTo(b.x - lean - 1e4, b.y + b.h + 1e4); c.closePath(); }; }
  const [x, y] = from ?? [b.x + b.w / 2, b.y + b.h / 2], R = Math.max(...[b.x, b.x + b.w].flatMap((X) => [b.y, b.y + b.h].map((Y) => Math.hypot(X - x, Y - y)))) * q; return (c) => { c.beginPath(); c.arc(x, y, Math.max(0.1, R), 0, 7); };
}

// ---------------------------------------------------------------- patterns inside a country
export type Pattern = 'lines' | 'dots' | 'grid';
export const PATTERNS: Pattern[] = ['lines', 'dots', 'grid'];
/** lines, dots or a grid that belong to the ground and move slowly; clip to the shape first. `see` = lon/lat box of the picture */
export function drawPattern(ctx: C, v: MapView, kind: Pattern, f: AreaFeature, see: [number, number, number, number], t0: number, color: string, a: number, u: number): void {
  const b = bbox(f), mid = (b[1] + b[3]) / 2, w = (b[2] - b[0]) * D, size = Math.max(0.05, Math.min(b[2] - b[0], 90), Math.min(80, mercY(b[3]) - mercY(b[1]))), gap = size / (kind === 'grid' ? 13 : kind === 'dots' ? 24 : 20), go = ((t0 * 0.22) % 1) * gap; if (!(w > 0)) return;
  const turn = Math.round((v.cam.lon - (b[0] + b[2]) / 2) / 360) * 360, x0 = Math.max(b[0], see[0] - turn - gap), x1 = Math.min(b[2], see[2] - turn + gap), y0 = Math.max(mercY(b[1]), mercY(see[1]) - gap), y1 = Math.min(mercY(b[3]), mercY(see[3]) + gap); if (x1 <= x0 || y1 <= y0) return;
  const px = Math.max(1.4 * u, Math.min(11 * u, gap * (v.R * D) * (kind === 'dots' ? 0.2 : kind === 'grid' ? 0.055 : 0.24))), N = v.kind === 'flat' ? 10 : 24, ink = mix(color, '#ffffff', 0.62), at = (x: number, y: number) => v.at([x, unMerc(y)]);
  void mid; ctx.save(); ctx.globalAlpha *= a; ctx.strokeStyle = ctx.fillStyle = ink; ctx.lineWidth = px; ctx.lineCap = 'butt'; ctx.beginPath();
  const seg = (ax: number, ay: number, bx: number, by: number) => { let on = false; for (let i = 0; i <= N; i++) { const q = at(ax + ((bx - ax) * i) / N, ay + ((by - ay) * i) / N); if (!q) { on = false; continue; } if (on) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); on = true; } };
  if (kind === 'lines') { const h = y1 - y0; for (let s = Math.floor((x0 - h - b[0]) / gap) * gap + b[0] + go; s < x1; s += gap) { const k0 = Math.max(0, (x0 - s) / h), k1 = Math.min(1, (x1 - s) / h); if (k1 > k0) seg(s + h * k0, y0 + h * k0, s + h * k1, y0 + h * k1); } ctx.stroke(); }
  else if (kind === 'grid') { for (let x = Math.floor((x0 - b[0]) / gap) * gap + b[0] + go; x < x1; x += gap) seg(x, y0, x, y1); for (let y = Math.floor(y0 / gap) * gap + go; y < y1; y += gap) seg(x0, y, x1, y); ctx.stroke(); }
  else { let row = Math.floor(y0 / gap); for (let y = row * gap; y < y1 + gap; y += gap, row++) for (let x = Math.floor((x0 - b[0]) / gap) * gap + b[0] + go + (row & 1 ? gap / 2 : 0); x < x1 + gap; x += gap) { const q = at(x, y); if (q && q[0] > -20 && q[0] < v.W + 20 && q[1] > -20 && q[1] < v.H + 20) { ctx.moveTo(q[0] + px, q[1]); ctx.arc(q[0], q[1], px, 0, 7); } } ctx.fill(); }
  ctx.restore();
}

// ---------------------------------------------------------------- one shape turns into another
const N_MORPH = 240;
interface Local { c: LL; pts: [number, number][]; size: number }
function localRing(f: AreaFeature): Local {
  const r = ringsOf(f)[0], c0 = bbox({ geometry: { coordinates: [r.pts] } }), c: LL = [(c0[0] + c0[2]) / 2, (c0[1] + c0[3]) / 2], k = Math.cos(c[1] * D), pts = Array.from({ length: N_MORPH }, (_, i): [number, number] => { const p = pointAt(r, (r.len * i) / N_MORPH).p; return [(p[0] - c[0]) * k, p[1] - c[1]]; });
  let s = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % N_MORPH]; s += p[0] * q[1] - q[0] * p[1]; }); if (s < 0) pts.reverse(); return { c, pts, size: Math.sqrt(Math.abs(s) / 2) };
}
const morphs = new WeakMap<object, WeakMap<object, { a: Local; b: Local }>>();
/** outline on the way from shape a to shape b (k 0..1), as places on the ground. Near shapes travel, far ones change where they stand */
export function morphRing(from: AreaFeature, to: AreaFeature, k: number): LL[] {
  let m = morphs.get(from); if (!m) morphs.set(from, (m = new WeakMap())); let o = m.get(to);
  if (!o) { const a = localRing(from), b = localRing(to), step = 4; let best = 0, low = Infinity; for (let s = 0; s < N_MORPH; s++) { let d = 0; for (let i = 0; i < N_MORPH; i += step) { const p = a.pts[(i + s) % N_MORPH], q = b.pts[i]; d += (p[0] / a.size - q[0] / b.size) ** 2 + (p[1] / a.size - q[1] / b.size) ** 2; } if (d < low) { low = d; best = s; } } o = { a: { ...a, pts: b.pts.map((_, i) => a.pts[(i + best) % N_MORPH]) }, b }; m.set(to, o); }
  const { a, b } = o, q = smooth(k), near = geoDistance(a.c, b.c) < 40 * D, c = near ? (geoInterpolate(a.c, b.c)(q) as LL) : b.c, s = near ? 1 : b.size / a.size, cos = Math.max(0.1, Math.cos(c[1] * D));
  return b.pts.map((p, i): LL => [c[0] + ((a.pts[i][0] * s) * (1 - q) + p[0] * q) / cos, c[1] + a.pts[i][1] * s * (1 - q) + p[1] * q]);
}
export function ringPath(ctx: C, v: MapView, pts: LL[]): void { ctx.beginPath(); let on = false; for (const p of pts) { const q = v.at(p); if (!q) continue; if (on) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); on = true; } ctx.closePath(); }

// ---------------------------------------------------------------- light
/** a slanted band of light that runs once over a box (k 0..1); clip to the thing first */
export function sweepBand(ctx: C, b: Box, k: number, a = 0.75): void {
  if (k <= 0 || k >= 1) return; const w = Math.max(b.w, b.h) * 0.34, lean = b.h * 0.35, x = b.x - w - lean + (b.w + 2 * w + 2 * lean) * smooth(k), g = ctx.createLinearGradient(x - w / 2, b.y, x + w / 2, b.y + (w * lean) / Math.max(1, b.h)); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.42, `rgba(255,255,255,${a * 0.35})`); g.addColorStop(0.5, `rgba(255,255,255,${a})`); g.addColorStop(0.58, `rgba(255,255,255,${a * 0.35})`); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha *= Math.sin(Math.PI * c01(k)) ** 0.4; ctx.fillStyle = g; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.restore();
}
export const SWEEP = 0.9;

/** Glow of three blurs, small, middle and wide, added like light. Things draw themselves into it; it is laid over the picture once a frame, at a quarter of the size. */
export class Bloom {
  private c: C | null = null; private most = 0;
  constructor(private W: number, private H: number, private u: number, private light: boolean) {}
  /** where glowing things are drawn, in the coordinates of the picture */
  on(strength: number): C { this.most = Math.max(this.most, strength); if (!this.c) this.c = poolC('fx-bloom', Math.ceil(this.W / 4), Math.ceil(this.H / 4)); this.c.setTransform(0.25, 0, 0, 0.25, 0, 0); this.c.globalAlpha = c01(strength); return this.c; }
  flush(ctx: C): void {
    if (!this.c) return; const src = this.c.canvas, w = src.width, h = src.height, sum = poolC('fx-bloom-sum', w, h); sum.globalCompositeOperation = 'lighter';
    for (const [r, a] of [[1.6, 0.75], [5, 0.7], [15, 0.85]]) { sum.filter = `blur(${(r * this.u).toFixed(2)}px)`; sum.globalAlpha = a; sum.drawImage(src, 0, 0); } sum.filter = 'none';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = this.light ? 'source-over' : 'screen'; ctx.imageSmoothingEnabled = true; ctx.drawImage(sum.canvas, 0, 0, this.W, this.H); ctx.restore(); this.c = null;
  }
}
