/**
 * More things for the ready-made maps: a zone that grows with a living edge, the ring of a landing, a photo card tied to a
 * place, words that are lifted off the map, and rows of copies by one rule. Pure functions of time; where each one was seen:
 * docs/tools-geo.md.
 */
import { rnd } from '../mapCamera';
import { poolC } from '../maskOps';
import { alpha, c01, cover, font, imageOf, mix, outBack, outCubic, rr, type Box, type Look } from './kit';
import type { LL, MapView } from './mapView';
import { sweepBand, SWEEP, type Bloom } from './shapeFx';

type C = CanvasRenderingContext2D;
const D = Math.PI / 180, KM = 6371.0088;
/** the place `km` away in a direction (degrees, 0 = north) */
export function away(p: LL, km: number, deg: number): LL { const d = km / KM, a = deg * D, la = p[1] * D, s = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(a)); return [p[0] + Math.atan2(Math.sin(a) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(s)) / D, s / D]; }

// ---------------------------------------------------------------- zone
/** smooth noise round a circle: `n` bumps, always closed */
function round(seed: number, n: number, w: number): number { const x = w * n, i = Math.floor(x), f = x - i, a = rnd(seed, i % n), b = rnd(seed, (i + 1) % n); return a + (b - a) * f * f * (3 - 2 * f); }
/** how far a zone has grown in the direction w (0..1 round the circle) at growth k (0..1): some sides run ahead, the end shape stays uneven */
export function zoneReach(seed: number, w: number, k: number, t: number, rough: number): number {
  const lag = 0.32 * round(seed, 5, w) + 0.14 * round(seed + 1, 11, w), q = c01((k * (1 + 0.46) - lag) / 1), grow = 1 - (1 - q) ** 2, shape = 1 + rough * (0.34 * (round(seed + 2, 6, w) - 0.5) + 0.2 * (round(seed + 3, 17, w) - 0.5) + 0.1 * (round(seed + 4, 43, w) - 0.5) + 0.05 * (round(seed + 5, 97, w) - 0.5));
  return grow * shape * (1 + rough * 0.012 * Math.sin(t * 1.7 + w * 44) + rough * 0.01 * Math.sin(t * 2.6 - w * 107));
}
export interface ZoneDraw { from: LL[]; km: number; t0: number; dur: number; t: number; color: string; a: number; u: number; seed: number; soft: boolean; /** only on land */ land: Path2D | null }
export function zone(ctx: C, v: MapView, o: ZoneDraw): void {
  const k = c01(o.t0 / o.dur), N = 260, rough = o.soft ? 0.7 : 1, ring = (i: number, f: number): ([number, number] | null)[] => Array.from({ length: N }, (_, j) => v.at(away(o.from[i], Math.max(0.01, o.km * f * zoneReach(o.seed + i * 31, j / N, k, o.t, rough)), (j / N) * 360)));
  const trace = (c: C, f: number) => { c.beginPath(); o.from.forEach((_, i) => { let on = false; for (const q of ring(i, f)) { if (!q) continue; if (on) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); on = true; } c.closePath(); }); };
  const p = poolC('me-zone', v.W, v.H); if (o.land) { p.save(); p.clip(o.land); }
  // several origins grow into one: the light edge is drawn first, the colour over its inner half
  p.lineJoin = 'round'; trace(p, 1); if (!o.soft) { p.lineWidth = 9 * o.u; p.strokeStyle = mix(o.color, '#ffffff', 0.55); p.stroke(); } p.globalCompositeOperation = o.soft ? 'source-over' : 'destination-out'; p.fillStyle = '#000'; if (!o.soft) p.fill(); p.globalCompositeOperation = 'source-over';
  p.fillStyle = alpha(o.color, 0.5); p.fill(); trace(p, 0.72); p.fillStyle = alpha(mix(o.color, '#000000', 0.25), 0.4); p.fill(); trace(p, 0.4); p.fillStyle = alpha(mix(o.color, '#000000', 0.45), 0.4); p.fill(); if (o.land) p.restore();
  ctx.save(); ctx.globalAlpha *= o.a; if (o.soft) { const s = poolC('me-zone-s', Math.ceil(v.W / 4), Math.ceil(v.H / 4)); s.filter = `blur(${(5 * o.u).toFixed(2)}px)`; s.drawImage(p.canvas, 0, 0, s.canvas.width, s.canvas.height); s.filter = 'none'; ctx.drawImage(s.canvas, 0, 0, v.W, v.H); } else ctx.drawImage(p.canvas, 0, 0); ctx.restore();
}

// ---------------------------------------------------------------- landing
/** rings that open on the ground: 0 to full size in `dur` s with a fast start, the line gets thinner until it is gone */
export function landingRing(ctx: C, v: MapView, q: [number, number], t0: number, o: { color: string; u: number; size: number; n?: number; dur?: number; bloom?: Bloom; glow?: number }): void {
  const dur = o.dur ?? 2, flat = v.kind === 'flat' ? Math.max(0.35, v.cosP) : 1;
  for (let i = 0; i < (o.n ?? 1); i++) { const k = c01((t0 - i * 0.35) / dur); if (k <= 0 || k >= 1) continue; const R = 210 * o.u * o.size * (1 - (1 - k) ** 4), w = 40 * o.u * o.size * (1 - k) ** 1.6, one = (c: C) => { c.beginPath(); c.ellipse(q[0], q[1], Math.max(0.1, R), Math.max(0.1, R * flat), 0, 0, 7); c.lineWidth = Math.max(0.6, w); c.strokeStyle = o.color; c.stroke(); };
    ctx.save(); ctx.globalAlpha *= 1 - k ** 3; one(ctx); ctx.restore(); if (o.bloom && o.glow) one(o.bloom.on(o.glow * (1 - k))); }
}

// ---------------------------------------------------------------- photo card tied to a place
export interface CardSpot { side: 'left' | 'right' | 'above' | 'below'; /** the card leans this way from its point, -1 or 1 */ lean: number }
/** where a card goes: chosen once for the whole scene, so that it does not jump when its place crosses the middle */
export const cardSpot = (q: [number, number] | null, W: number, H: number, box: Box): CardSpot => { const [x, y] = q ?? [W / 2, H / 2]; return { side: H > W ? (y > box.y + box.h * 0.5 ? 'above' : 'below') : x > W / 2 ? 'left' : 'right', lean: x > W / 2 ? -1 : 1 }; };
export interface CardDraw { spot?: CardSpot; image?: string; text?: string; sub?: string; t0: number; a: number; size: number; u: number; color: string; look: Look; side?: 'left' | 'right' | 'above' | 'below'; box: Box; sweep: boolean; seed: number }
export function photoCard(ctx: C, v: MapView, q: [number, number], o: CardDraw): Box | null {
  const { u, size, t0, box } = o, im = o.image ? imageOf(o.image) : null, w = 360 * u * size, ph = im ? w * Math.max(0.6, Math.min(1.15, im.naturalHeight / im.naturalWidth)) : 0, foot = o.text ? (o.sub ? 104 : 74) * u * size : 0, h = ph + foot + (im ? 0 : 10 * u), edge = 11 * u * size;
  const spot = o.spot ?? cardSpot(q, v.W, v.H, box), side = o.side ?? spot.side, gap = 90 * u, up = side === 'above' || side === 'below';
  let x = side === 'left' ? q[0] - gap - w : side === 'right' ? q[0] + gap : q[0] - w / 2 + spot.lean * 0.18 * w, y = side === 'above' ? q[1] - gap * 1.4 - h : side === 'below' ? q[1] + gap * 1.4 : q[1] - h * 0.62; const m = 26 * u + edge; x = Math.max(m, Math.min(v.W - w - m, x)); y = Math.max(box.y + edge, Math.min(box.y + box.h - h - edge, y));
  // the line starts at the point; the card grows out of the side where the line meets it
  const ex = up ? Math.max(x + w * 0.2, Math.min(x + w * 0.8, q[0])) : side === 'left' ? x + w + edge : x - edge, ey = up ? (side === 'above' ? y + h + edge : y - edge) : Math.max(y + h * 0.2, Math.min(y + h * 0.8, q[1])), l = outCubic(t0 / 0.35), k = outBack((t0 - 0.22) / 0.45, 1.2); if (o.a <= 0) return null;
  ctx.save(); ctx.globalAlpha = o.a; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] + (ex - q[0]) * l, q[1] + (ey - q[1]) * l); ctx.lineWidth = 9 * u; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke(); ctx.lineWidth = 5 * u; ctx.strokeStyle = '#ffffff'; ctx.stroke();
  ctx.beginPath(); ctx.arc(q[0], q[1], 15 * u * outBack(t0 / 0.25), 0, 7); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.beginPath(); ctx.arc(q[0], q[1], 9 * u * outBack(t0 / 0.25), 0, 7); ctx.fillStyle = o.color; ctx.fill();
  if (k > 0.01) {
    ctx.globalAlpha = o.a * c01((t0 - 0.22) / 0.12); ctx.translate(ex, ey); ctx.rotate(((rnd(o.seed, 3) > 0.5 ? 1 : -1) * 1.6 + 2.4 * (1 - Math.min(1, k))) * D); ctx.scale(k, k); ctx.translate(-ex, -ey);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 34 * u; ctx.shadowOffsetY = 16 * u; ctx.fillStyle = '#ffffff'; rr(ctx, x - edge, y - edge, w + edge * 2, h + edge * 2, 10 * u); ctx.fill(); ctx.shadowColor = 'transparent';
    if (im) { const b = { x, y, w, h: ph }; ctx.save(); rr(ctx, x, y, w, ph, 4 * u); ctx.clip(); cover(ctx, im, b); for (const [x0, y0, x1, y1] of [[x, y, x, y + 26 * u], [x, y + ph, x, y + ph - 26 * u], [x, y, x + 26 * u, y], [x + w, y, x + w - 26 * u, y]]) { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, 'rgba(0,0,0,0.38)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(x, y, w, ph); } ctx.restore(); }
    if (o.text) { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#17212c'; let s = 40 * u * size; ctx.font = font(s, 800, o.look.display); const tw = ctx.measureText(o.text).width; if (tw > w * 0.94) { s *= (w * 0.94) / tw; ctx.font = font(s, 800, o.look.display); } ctx.fillText(o.text, x + w / 2, y + ph + (o.sub ? 36 : 42) * u * size); if (o.sub) { ctx.globalAlpha *= 0.72; ctx.font = font(27 * u * size, 600, o.look.body); ctx.fillText(o.sub, x + w / 2, y + ph + 78 * u * size, w * 0.94); } }
    if (o.sweep) { ctx.globalAlpha = o.a; rr(ctx, x - edge, y - edge, w + edge * 2, h + edge * 2, 10 * u); ctx.clip(); sweepBand(ctx, { x: x - edge, y: y - edge, w: w + edge * 2, h: h + edge * 2 }, (t0 - 1) / SWEEP, 0.6); }
  }
  ctx.restore(); return { x: x - edge, y: y - edge, w: w + edge * 2, h: h + edge * 2 };
}

// ---------------------------------------------------------------- words lifted off the map
/** `letters` = the words on their place on the ground, alone on a clear picture; b = their box */
export function liftedWords(ctx: C, letters: HTMLCanvasElement, b: Box, h: number, a: number, u: number, side: string): void {
  const m = 14 * u, x = Math.max(0, Math.floor(b.x - m)), y = Math.max(0, Math.floor(b.y - m)), w = Math.min(letters.width - x, Math.ceil(b.w + m * 2)), hh = Math.min(letters.height - y, Math.ceil(b.h + m * 2)); if (w <= 0 || hh <= 0) return;
  const s = poolC('me-lift-s', Math.ceil(letters.width / 4), Math.ceil(letters.height / 4)); s.filter = `blur(${(Math.min(7, 1.5 + h / u / 14) * u).toFixed(2)}px)`; s.drawImage(letters, 0, 0, s.canvas.width, s.canvas.height); s.filter = 'none'; s.globalCompositeOperation = 'source-in'; s.fillStyle = '#000'; s.fillRect(0, 0, s.canvas.width, s.canvas.height);
  const d = poolC('me-lift-d', w, hh); d.drawImage(letters, x, y, w, hh, 0, 0, w, hh); d.globalCompositeOperation = 'source-in'; d.fillStyle = side; d.fillRect(0, 0, w, hh);
  ctx.save(); ctx.globalAlpha = a * 0.55; ctx.drawImage(s.canvas, h * 0.22, h * 0.12, letters.width, letters.height); ctx.globalAlpha = a; const deep = Math.min(h, 13 * u), n = Math.max(1, Math.ceil(deep / (1.6 * u))); for (let i = n; i > 0; i--) ctx.drawImage(d.canvas, x, y - h + (deep * i) / n); ctx.drawImage(letters, x, y, w, hh, x, y - h, w, hh); ctx.restore();
}

// ---------------------------------------------------------------- rows by one rule
export interface Repeat { count: number; /** km east and km north from one copy to the next */ step?: [number, number]; /** degrees east and north instead (meridians) */ stepDeg?: [number, number]; /** or: from the first place to this one, evenly */ to?: string | LL; /** or: in a circle, this many km round the place */ ring?: number; /** rows of `count` copies, `rowStep` km apart */ rows?: number; rowStep?: [number, number]; /** seconds between two copies */ delay?: number; /** 0..1: how uneven the places are */ jitter?: number; /** size of the last copy against the first */ grow?: number }
export function repeatProblem(r: any): string {
  if (r === undefined) return ''; const odd = Object.keys(r ?? {}).find((k) => !['count', 'step', 'stepDeg', 'to', 'ring', 'rows', 'rowStep', 'delay', 'jitter', 'grow'].includes(k)); if (typeof r !== 'object' || !r || odd) return `repeat does not know ${odd ?? r}. Example: {"count":7,"step":[120,0],"delay":0.08}`;
  if (!(Number.isInteger(r.count) && r.count >= 1 && r.count * (r.rows ?? 1) <= 300)) return 'repeat: count is a whole number, at most 300 copies in all'; return [r.step, r.stepDeg, r.to, r.ring].filter((x) => x !== undefined).length === 1 ? '' : 'repeat needs one of step [km east, km north], stepDeg, to (a place) or ring (km)';
}
/** one thing -> its copies, each with its own place and second; the same ones every time */
export function repeated(e: any, find: (p: string | LL) => LL, seed = 1): any[] {
  const { repeat: r, ...one } = e as { repeat?: Repeat; [k: string]: any }; if (!r) return [e]; const n = r.count, rows = r.rows ?? 1, base = one.at !== undefined ? find(one.at) : null, end = r.to !== undefined ? find(r.to) : null, gap = r.delay ?? 0.08, spread = Math.hypot(...(r.step ?? [0, 0])) || (r.ring ? (r.ring * 2 * Math.PI) / n : 0) || (r.stepDeg ? Math.hypot(...r.stepDeg) * 111 : 0) || (end && base ? (Math.hypot((end[0] - base[0]) * Math.cos(base[1] * D), end[1] - base[1]) * 111) / Math.max(1, n - 1) : 0);
  const move = (p: LL, i: number, row: number): LL => { const j = (r.jitter ?? 0) * spread * 0.5, rs = r.rowStep ?? (r.step ? [-r.step[1], -Math.abs(r.step[0]) || r.step[1]] : [0, -100]); let q: LL = r.stepDeg ? [p[0] + r.stepDeg[0] * i, p[1] + r.stepDeg[1] * i] : r.ring ? away(p, r.ring, (i / n) * 360) : end ? [p[0] + ((end[0] - p[0]) * i) / Math.max(1, n - 1), p[1] + ((end[1] - p[1]) * i) / Math.max(1, n - 1)] : away(away(p, r.step![0] * i, 90), r.step![1] * i, 0); if (row) q = away(away(q, rs[0] * row, 90), rs[1] * row, 0); return j ? away(q, j * rnd(seed + 7, i * 41 + row), rnd(seed + 8, i * 41 + row) * 360) : q; };
  return Array.from({ length: n * rows }, (_, k) => { const i = k % n, row = Math.floor(k / n), out: any = { ...one, t: +((one.t ?? 0.4) + gap * (k + (k ? 0.4 * (rnd(seed, k) - 0.5) : 0))).toFixed(3), copy: k }; if (base) out.at = move(base, i, row); for (const f of ['from', 'to']) if (one[f] !== undefined && one.type !== 'year' && one.type !== 'count') out[f] = move(find(one[f]), i, row); if (one.points) out.points = one.points.map((p: LL) => move(p, i, row)); if (r.grow) out.size = (one.size ?? 1) * (1 + ((r.grow - 1) * k) / Math.max(1, n * rows - 1)); if (typeof one.at === 'string' && ['flag', 'badge', 'drop'].includes(one.type) && !one.country && !one.image && !one.text) out.country = one.at; if (k) { delete out.label; delete out.text; delete out.sub; if (one.type === 'name' || one.type === 'drop') out.text = one.text; } return out; });
}
