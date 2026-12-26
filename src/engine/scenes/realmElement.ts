/**
 * Element "realm": one realm on the map that grows and shrinks with the years, glazed in one colour with a dark soft edge and its
 * name inside. New land is filled from the old border outwards, lost land fades. Pure function of time.
 */
import { poolC } from '../maskOps';
import { alpha, c01, lerp, mix, outCubic, smooth, type Box } from './kit';
import { fitInside, seenMerc } from './inside';
import { layoutText, lieOnGround, toMerc, type TextLayout } from './mapText';
import type { LL, MapView } from './mapView';
import type { ElementEnv, MapElement } from './mapElements';
import { realmVersions, realmShape, realmSpot, splitYear, yearText, type RealmHit } from './realms';

/** bold letters without feet, as on the walls of a war room; the serif looks take them too */
export const SANS = "'Montserrat','Noto Sans','Noto Sans Devanagari',Arial,sans-serif";
/** 1683, "1683", "500 BC" -> number */
export const yearOf = (y: unknown): number => (typeof y === 'number' ? y : splitYear(`x ${y}`)?.year ?? NaN);
interface Plan { hits: RealmHit[]; from: number; to: number; name: string }
/** which borders an element shows: "place" with a year, or from and to */
export function realmPlan(e: MapElement): Plan {
  const own = splitYear(String(e.place)), name = own?.name ?? String(e.place), from = yearOf(e.from ?? own?.year ?? e.to), to = yearOf(e.to ?? own?.year ?? e.from); let hits = realmVersions(name, from, to);
  // a border that changes thirty times a second is noise: keep at most so many steps as can be seen
  const most = Math.max(1, Math.round((e.dur ?? 5) / 0.28)); if (hits.length > most) hits = hits.filter((_, i) => i === hits.length - 1 || Math.floor((i * most) / hits.length) !== Math.floor(((i - 1) * most) / hits.length)); return { hits, from, to, name };
}
const plans = new WeakMap<MapElement, Plan>(), planOf = (e: MapElement) => { let p = plans.get(e); if (!p) plans.set(e, (p = realmPlan(e))); return p; };
/** when each version starts: half by the years, half evenly, so that quiet centuries do not take all the time */
function starts(p: Plan, dur: number): number[] { const n = p.hits.length, span = p.to - p.from || 1; return p.hits.map((h, i) => (n < 2 ? 0 : dur * (0.5 * ((h.year - p.from) / span) + 0.5 * (i / n)))); }
const lengthOf = (e: MapElement, sceneEnd: number) => e.dur ?? (planOf(e).hits.length < 2 ? 1.1 : Math.max(1.5, sceneEnd - (e.t ?? 0.4) - 1.2));
/** the year at second t0 after the start of the element */
export function realmYear(e: MapElement, t0: number, sceneEnd: number): number { const p = planOf(e), d = lengthOf(e, sceneEnd); if (p.from === p.to) return p.to; const s = starts(p, d), y = p.hits.map((h) => h.year), T = [...s, d], Y = [...y, p.to]; T[0] = 0; Y[0] = p.from; for (let i = 1; i < T.length; i++) if (t0 < T[i]) return Math.round(lerp(Y[i - 1], Y[i], c01((t0 - T[i - 1]) / Math.max(0.01, T[i] - T[i - 1])))); return p.to; }

// ---- the name inside ----
interface Names { list: { x: TextLayout; from: number }[] }
const names = new WeakMap<MapElement, Map<string, Names>>();
export function layoutRealm(e: MapElement, view: (t: number) => MapView, box: Box, sceneEnd: number, W: number, H: number, alone = true): void {
  const p = planOf(e), s = starts(p, lengthOf(e, sceneEnd)), text = (typeof e.name === 'string' ? e.name : p.name).toUpperCase(), list: Names['list'] = [];
  if (e.name !== false) { let last = 0, mid = [0, 0]; p.hits.forEach((h, i) => { const f = realmShape(h); if (!f) return; const v = view(Math.min(Math.max(0, sceneEnd - 0.2), (e.t ?? 0.4) + (p.hits.length > 1 && i === p.hits.length - 1 ? 9 : s[i] + 1))), spot = realmSpot(h), seen = seenMerc(v, spot, box), px = seen && box.w / (seen[2] - seen[0]), q = fitInside(f, text, { seen, least: px ? (Math.min(W, H) * 0.042) / px : undefined, over: alone ? 2.6 : 1.2 }); if (!q) return; const m = toMerc(q.line[20]), end = i === p.hits.length - 1; if (list.length && ((!end && s[i] - list.at(-1)!.from < 1.2) || (Math.abs(Math.log2(q.em / last)) < (end ? 0.25 : 0.55) && Math.hypot(m[0] - mid[0], m[1] - mid[1]) < q.em * 3))) return; last = q.em; mid = m; list.push({ from: i ? s[i] : 0, x: layoutText({ text, line: q.line, side: 'on', em: q.em, gap: q.gap, family: SANS }, v, box) }); }); }
  let m = names.get(e); if (!m) names.set(e, (m = new Map())); m.set(`${W}x${H}`, { list });
}

/** px from the old border to the farthest new land */
function reach(v: MapView, h: RealmHit, prev: RealmHit | null): number {
  const pts = (x: RealmHit, n: number) => { const g = realmShape(x)?.geometry as any, all = (g?.coordinates ?? []).flatMap((p: LL[][]) => p[0]) as LL[], k = Math.max(1, Math.floor(all.length / n)); return all.filter((_, i) => i % k === 0).map((q) => v.at(q)).filter((q): q is [number, number] => !!q); };
  const a = pts(h, 90), b = prev ? pts(prev, 160) : [v.at(realmSpot(h))].filter((q): q is [number, number] => !!q); if (!b.length) return Math.hypot(v.W, v.H);
  return Math.min(Math.hypot(v.W, v.H) * 1.5, Math.max(8, ...a.map((q) => Math.min(...b.map((r) => Math.hypot(q[0] - r[0], q[1] - r[1])))))) * 1.06;
}
export function drawRealm(ctx: CanvasRenderingContext2D, e: MapElement, env: ElementEnv): void {
  const { v, u, t, st } = env, t0 = t - (e.t ?? 0.4), p = planOf(e); if ((t0 <= 0 && !e.stays) || !p.hits.length) return; const out = e.until !== undefined ? 1 - smooth((t - e.until) / 0.5) : 1; if (out <= 0) return;
  const s = starts(p, lengthOf(e, env.dur)), c = e.color ?? st.fills?.[0] ?? st.hi; let i = 0; while (i + 1 < s.length && t0 >= s[i + 1]) i++;
  const h = p.hits[i], prev = i ? p.hits[i - 1] : null, room = (s[i + 1] ?? Infinity) - s[i], k = !i && e.stays ? 1 : c01((t0 - s[i]) / (i ? Math.min(0.75, Math.max(0.22, room)) : 1.1)), f = realmShape(h), g = prev && realmShape(prev); if (!f) return;
  const l = poolC('sm-realm', v.W, v.H), path = v.path(l); l.lineJoin = l.lineCap = 'round'; l.fillStyle = l.strokeStyle = c;
  if (k >= 1) { l.beginPath(); path(f as never); l.fill(); }
  else {
    const R = reach(v, h, prev) * outCubic(k); l.save(); l.beginPath(); path(f as never); l.clip();
    if (g) { l.beginPath(); path(g as never); l.fill(); l.lineWidth = Math.max(1, 2 * R); l.stroke(); } else { const q = v.at(realmSpot(h)); if (q) { l.beginPath(); for (let n = 0; n <= 90; n++) { const w = (n / 90) * Math.PI * 2, r = R * 1.12 * (1 + 0.06 * Math.sin(w * 5 + 1) + 0.04 * Math.sin(w * 11 + 4)); l.lineTo(q[0] + Math.cos(w) * r, q[1] + Math.sin(w) * r); } l.fill(); } } l.restore();
    if (g) { l.globalCompositeOperation = 'destination-over'; l.globalAlpha = 1 - smooth(k); l.beginPath(); path(g as never); l.fill(); l.globalAlpha = 1; }
  }
  // glazed: lighter in the middle, a dark soft edge inside the border, then a thin bright line
  l.globalCompositeOperation = 'source-atop'; const edge = mix(c, '#000000', 0.62); l.beginPath(); path(f as never); for (const [w, a] of [[46, 0.16], [30, 0.2], [16, 0.28], [8, 0.4]]) { l.lineWidth = w * u; l.strokeStyle = alpha(edge, a); l.stroke(); }
  l.globalCompositeOperation = 'source-over';
  ctx.save(); ctx.globalAlpha = out * (st.photo ? 0.66 : 0.74); ctx.drawImage(l.canvas, 0, 0); ctx.globalAlpha = out * smooth(k * 1.6 - 0.6); const own = v.path(ctx); ctx.lineJoin = 'round'; ctx.beginPath(); own(f as never); ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(12,10,8,0.5)'; ctx.stroke(); ctx.lineWidth = 2.6 * u; ctx.strokeStyle = mix(c, '#ffffff', 0.72); ctx.stroke(); ctx.restore();
}
/** the letters lie over every realm, so that a neighbour that grows later never covers them */
export function drawRealmName(ctx: CanvasRenderingContext2D, e: MapElement, env: ElementEnv): Box | null {
  const n = names.get(e)?.get(`${env.v.W}x${env.v.H}`)?.list, t0 = env.t - (e.t ?? 0.4) - 0.45; if (!n?.length || t0 <= 0) return null; const out = e.until !== undefined ? 1 - smooth((env.t - e.until) / 0.4) : 1; let i = 0; while (i + 1 < n.length && t0 + 0.45 >= n[i + 1].from) i++;
  const since = t0 + 0.45 - n[i].from, ink = { color: '#fffdf6', rim: 'rgba(14,10,8,1)', t0: i ? 9 : t0 }; let b: Box | null = null; if (i && since < 0.5) b = lieOnGround(ctx, n[i - 1].x, env.v, { ...ink, a: out * (1 - smooth(since / 0.3)) }); return lieOnGround(ctx, n[i].x, env.v, { ...ink, a: out * (i ? smooth((since - 0.15) / 0.35) : 1) }) ?? b;
}
export { yearText };
