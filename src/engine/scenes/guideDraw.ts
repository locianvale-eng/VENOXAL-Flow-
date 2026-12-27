/** Draws what guide.ts planned: ring before a dive, sign after it, the small globe, the light that leads the eye, and the darker rest. */
import { geoGraticule10, geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import type { Guided } from '../guide';
import { poolC } from '../maskOps';
import { alpha, c01, lerp, mix, outBack, outCubic, smooth, type Box } from './kit';
import type { MapStyle } from './mapStyles';
import type { LL, MapView } from './mapView';
import { countriesAt } from './places';

type C = CanvasRenderingContext2D;
const inOut = (t: number, a: number, b: number, i: number, o: number) => c01((t - a) / i) * (1 - c01((t - b + o) / o));
/** a thin grey veil: a middle tone loses about a tenth, white 13 % of its brightness. Never more than 15 % */
export const VEIL = 0.15;
/** how much of the veil lies on the picture: it comes softly once and stays, so the picture never gets dark and bright again */
export const veilAt = (g: Guided | undefined, t: number): number => (g?.veil === undefined ? 0 : g.veil < 0 ? 1 : smooth((t - g.veil) / 0.9));

export function targetRings(ctx: C, v: MapView, g: Guided, t: number, u: number, st: MapStyle): void {
  for (const r of g.rings ?? []) { const a = inOut(t, r.t, r.until, 0.12, 0.35), q = a > 0 ? v.at(r.at) : null; if (!q) continue; const k = outCubic((t - r.t) / 0.32), R = lerp(190, 62, k) * u * (1 + 0.05 * Math.sin((t - r.t) * 14)), flat = v.kind === 'flat' ? Math.max(0.4, v.cosP) : 1, c = st.hi;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(q[0], q[1]); ctx.scale(1, flat); const s = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.5); s.addColorStop(0, alpha(c, 0.42)); s.addColorStop(0.62, alpha(c, 0.2)); s.addColorStop(1, alpha(c, 0)); ctx.fillStyle = s; ctx.beginPath(); ctx.arc(0, 0, R * 1.5, 0, 7); ctx.fill();
    for (const [w, col] of [[13, 'rgba(0,0,0,0.45)'], [7, '#ffffff']] as const) { ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.lineWidth = w * u; ctx.strokeStyle = col; ctx.stroke(); } ctx.beginPath(); ctx.arc(0, 0, 9 * u, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore(); }
}
/** a spark with a tail that runs along the ground from the last thing to the next */
export function leadingLight(ctx: C, v: MapView, g: Guided, t: number, u: number, st: MapStyle): void {
  for (const l of g.leads ?? []) { const T = l.until - l.t, k = (t - l.t) / T; if (k <= 0 || k >= 1.5) continue; const it = geoInterpolate(l.from, l.to), at = (x: number) => v.at(it(smooth(c01(x))) as LL), A = v.at(l.from), B = v.at(l.to); if (!A || !B) continue;
    const bow = (x: number): [number, number] | null => { const q = at(x); if (!q) return null; const h = Math.sin(Math.PI * smooth(c01(x))) * 0.1 * Math.hypot(B[0] - A[0], B[1] - A[1]); return [q[0], q[1] - h]; };
    ctx.save(); ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'lighter'; const N = 14; for (let i = 0; i < N; i++) { const a = bow(k - 0.5 * (i / N)), b = bow(k - 0.5 * ((i + 1) / N)); if (!a || !b) continue; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineWidth = (1 - i / N) * 13 * u; ctx.strokeStyle = alpha(mix(st.hi, '#ffffff', 0.55), 0.7 * (1 - i / N)); ctx.stroke(); }
    const q = bow(k); if (q && k < 1.15) { const r = 34 * u * (k > 1 ? 1 + (k - 1) * 4 : 1), s = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r); s.addColorStop(0, '#fff'); s.addColorStop(0.25, alpha(mix(st.hi, '#ffffff', 0.4), 0.8)); s.addColorStop(1, alpha(st.hi, 0)); ctx.globalAlpha = k > 1 ? 1 - (k - 1) / 0.15 : 1; ctx.fillStyle = s; ctx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r); } ctx.restore(); }
}

/** places for the small globe, best first; `avoid` = what stands there at that moment */
export function miniBox(corner: number, box: Box, u: number): Box { const d = 210 * u, m = 34 * u; return { x: corner % 2 ? box.x + box.w - d - m : box.x + m, y: corner < 2 ? box.y + m : box.y + box.h - d - m, w: d, h: d }; }
export function freeCorner(box: Box, u: number, avoid: Box[]): number { const cost = [0, 1, 2, 3].map((c) => { const b = miniBox(c, box, u); return avoid.reduce((s, a) => s + Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)), 0) + c * 0.01; }); return cost.indexOf(Math.min(...cost)); }
export function miniGlobe(ctx: C, m: NonNullable<Guided['mini']>[number], t: number, box: Box, u: number, st: MapStyle, corner: number): void {
  const a = inOut(t, m.t, m.until, 0.2, 0.25); if (a <= 0) return; const b = miniBox(corner, box, u), R = (b.w / 2) * Math.max(0.05, outBack((t - m.t) / 0.4)), x = b.x + b.w / 2, y = b.y + b.h / 2, k = smooth((t - m.t - 0.15) / 0.75), it = geoInterpolate(m.from, m.to), c = it(lerp(0.15, 1, k)), here = it(k) as LL;
  const pr = geoOrthographic().rotate([-c[0], -Math.max(-55, Math.min(55, c[1]))]).scale(R).translate([x, y]).clipAngle(90), p = geoPath(pr, ctx);
  ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 26 * u; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = st.photo ? '#123a63' : st.seaShallow; ctx.fill(); ctx.shadowBlur = 0;
  ctx.beginPath(); p(geoGraticule10()); ctx.lineWidth = u; ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.stroke(); ctx.beginPath(); for (const f of countriesAt('low')) p(f as never); ctx.fillStyle = st.photo ? '#7f9a5c' : mix(st.border.startsWith('#') ? st.border : '#cdbf9a', '#efe6c8', 0.6); ctx.fill();
  const s = ctx.createRadialGradient(x - R * 0.35, y - R * 0.4, R * 0.1, x, y, R); s.addColorStop(0, 'rgba(255,255,255,0.28)'); s.addColorStop(0.55, 'rgba(255,255,255,0)'); s.addColorStop(1, 'rgba(0,0,0,0.42)'); ctx.fillStyle = s; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fill(); ctx.lineWidth = 6 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); p({ type: 'LineString', coordinates: Array.from({ length: 24 }, (_, i) => it((k * i) / 23)) } as never); ctx.lineWidth = 4 * u; ctx.strokeStyle = alpha(st.hi, 0.9); ctx.stroke();
  const q = pr(here); if (q) { const beat = 1 + 0.35 * Math.max(0, Math.sin((t - m.t) * 9)) * k; ctx.beginPath(); ctx.arc(q[0], q[1], 17 * u * beat, 0, 7); ctx.fillStyle = alpha(st.hi, 0.4); ctx.fill(); ctx.beginPath(); ctx.arc(q[0], q[1], 9 * u, 0, 7); ctx.fillStyle = st.hi; ctx.fill(); ctx.lineWidth = 3 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); } ctx.restore();
}

/** which things are the star now, each with 0..1 */
export function starsAt(g: Guided | undefined, t: number): Map<string, number> {
  const out = new Map<string, number>(); for (const s of g?.stars ?? []) { const a = smooth((t - s.t + 0.1) / 0.35) * (1 - smooth((t - s.until) / 0.9)); if (a > 0) for (const x of s.items) out.set(x, Math.max(a, out.get(x) ?? 0)); } return out;
}
/** everything but the stars a little darker. `cut` draws the star's shapes (screen coordinates) */
export function dimRest(ctx: C, W: number, H: number, u: number, k: number, cut: (c: C) => void): void {
  if (k <= 0.01) return; const n = 6, w = Math.ceil(W / n), h = Math.ceil(H / n), m = poolC('gd-dim', w, h); m.save(); m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = 'source-over'; m.globalAlpha = 1; m.fillStyle = '#1a1c20'; m.fillRect(0, 0, w, h); m.globalCompositeOperation = 'destination-out'; m.filter = `blur(${Math.max(1, (22 * u) / n).toFixed(1)}px)`; m.scale(1 / n, 1 / n); cut(m); m.restore();
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = VEIL * k; ctx.drawImage(m.canvas, 0, 0, W, H); ctx.restore();
}
