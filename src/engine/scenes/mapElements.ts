/**
 * Things that can be put on any ready-made map: names, years, counters, rulers, flags, arrows, hatched areas, changing borders,
 * spreading colours, population dots, circles, pointers. `ground` elements lie on the land (mountains and haze go over them),
 * the others stand on it or are fixed to the picture. Pure functions of time.
 */
import { aliveThing, LEAVE, leaving, puff, rings, seedOfText, smoke, sway } from './alive';
import { maskPlate } from '../finish';
import { cutoutFrame, standCutout } from '../cutouts';
import { imageFor } from '../mapSprites';
import { geoArea, geoContains, geoDistance, geoInterpolate, geoMercator, geoPath, geoRotation } from 'd3-geo';
import { flagImage } from '../flags';
import { FLAG_WAYS, poleFlag, poleFlagBox, type FlagWay } from '../flagShapes';
import { bandFade } from './captionBand';
import { photoYears, yearsAt } from './earthFx';
import { floodText } from './earthWater';
import { sunText } from './sun';
import { drawBlock, type BlockGround } from './block';
import { drawFlows, drawTowers, flowsText, towerText } from './dataLights';
import { probe } from './probe';
import { alpha, c01, cover, font, imageOf, lerp, mix, num, outBack, outCubic, rr, smooth, type Box, type Look } from './kit';
import type { LineRef } from './mapLines';
import { pointOn } from './mapLines';
import { drawRealm, realmYear } from './realmElement';
import { yearText } from './realms';
import { drawBanner, drawScroll, outOf } from './props';
import { drawCharacter } from './character';
import { personElement } from './personElement';
import { drawSticker, facesRight, moment, setOf, stickerOf, stickerSize, type Pick } from './stickers';
import { personOf } from './people';
import type { Moved, Standing } from './stickerPlace';
import { leanOf, lieOnGround, standOnGround, type TextLayout } from './mapText';
import type { GroundCam } from '../mapTerrain';
import type { MapStyle } from './mapStyles';
import type { LL, MapView } from './mapView';
import type { AreaFeature, Place } from './places';
import { landingRing, liftedWords, photoCard, zone, type CardSpot } from './mapExtras';
import { SWEEP, sweepBand, type Bloom } from './shapeFx';
import { poolC } from '../maskOps';
import { SPAN, vehiclePicture, type Vehicle3D } from '../vehicles3d';

export interface MapElement extends LineRef { type: string; t?: number; until?: number; dur?: number; color?: string; size?: number; [field: string]: any }
export interface PlannedSticker extends Standing { e: MapElement; moves: boolean }
export interface ElementEnv { /** while places are chosen: stickers only say where they want to stand */ plan?: PlannedSticker[]; /** size and place of a sticker, chosen once per scene; unit = px of one height */ stand(e: MapElement): Moved & { size: number; unit: number; /** it stands for one spot, not for a whole country */ line?: boolean }; /** the camera at another second, without mountains */ viewAt?(t: number): MapView; /** what the element `block` is cut from */ block?(e: MapElement): BlockGround; /** the part of the Earth that the camera shows while an element is there, degrees */ shown?(e: MapElement): { box: [number, number, number, number] }; /** middle and width of the room for a year at the top, beside a banner */ top?: [number, number]; /** side of a photo card */ spot(e: MapElement): CardSpot | undefined; /** the strip of the captions, kept free */ band?: Box | null; /** open water at a place */ sea(p: LL): boolean; /** the scene's own "alive" */ alive?: boolean; v: MapView; u: number; t: number; dur: number; look: Look; st: MapStyle; box: Box; placed: Box[]; moving: Box[]; /** px a place is lifted */ lift(p: LL): number; area(n: string): Place; point(n: string | LL): LL; line(e: MapElement): LL[]; /** the finished ground, for the magnifier */ ground: HTMLCanvasElement; /** how flag i of an element stands, so that flags keep apart */ way(e: MapElement, i: number): FlagWay; /** round badges: moved from their place by so many radii */ shift(e: MapElement): [number, number]; /** the 3D model of an element of type "object" */ object(e: MapElement): Vehicle3D | undefined; /** where the letters of a map text lie */ text(e: MapElement): TextLayout | undefined; /** three-blur glow of this frame, and how strong the scene wants it */ bloom: Bloom; glow?: number; /** the coasts of this frame */ coast: Path2D }
type C = CanvasRenderingContext2D;
const D = Math.PI / 180;

/** names an element needs: areas (countries, states) and points */
export function elementNames(e: MapElement): { areas: string[]; points: string[] } {
  const areas: unknown[] = [], points: unknown[] = [], many = (x: unknown) => (Array.isArray(x) && typeof x[0] !== 'number' ? x : [x]);
  switch (e.type) {
    case 'ruler': case 'arrow': points.push(e.from, e.to); break;
    case 'flags': if (e.over) areas.push(e.over, ...many(e.country)); else areas.push(...many(e.places)); break;
    case 'flag': case 'badge': areas.push(e.country ?? (typeof e.at === 'string' ? e.at : undefined)); points.push(e.at ?? e.country); break;
    case 'hatch': case 'people': case 'spread': areas.push(...many(e.places ?? e.place)); if (e.from) points.push(e.from); break;
    case 'years': for (const f of e.frames ?? []) areas.push(...many(f.places)); break;
    case 'shape': areas.push(e.place); points.push(e.over); break;
    case 'tiny': areas.push(e.place); break;
    case 'drop': areas.push(e.country); points.push(e.at); break;
    case 'smoke': case 'cutout': points.push(e.at); break;
    case 'countdown': case 'realm': case 'banner': case 'scroll': break;
    case 'sticker': points.push(e.at, ...many(e.via), e.to, ...many(e.before)); break;
    case 'person': points.push(e.at, e.from, ...many(e.via), e.to); break;
    case 'name': if (e.inside) areas.push(e.inside); else points.push(e.at); break;
    case 'zone': points.push(...many(e.from)); break;
    case 'character': areas.push(e.place, e.to, ...((e.acts as any[]) ?? []).map((a) => a.to)); break;
    case 'drain': case 'photos': case 'sun': case 'flows': break;
    case 'towers': areas.push(...many(e.places ?? e.place)); break;
    default: points.push(e.at);
  }
  const str = (x: unknown): x is string => typeof x === 'string' && !!x; return { areas: areas.filter(str), points: points.filter(str) };
}
const show = (e: MapElement, t: number, inn = 0.5) => c01((t - (e.t ?? 0.4)) / inn) * (e.until !== undefined ? 1 - smooth((t - e.until) / 0.4) : 1);

// ---------------------------------------------------------------- on the ground
const inside = new WeakMap<object, LL[]>();
/** evenly spread points inside an area, the same ones every time */
export function pointsIn(f: AreaFeature, n: number): LL[] {
  const got = inside.get(f); if (got && got.length >= n) return got.slice(0, n);
  const g = f.geometry as any, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as LL[][][], big = polys.map((p) => ({ p, a: geoArea({ type: 'Polygon', coordinates: p } as never) })).sort((a, b) => b.a - a.a), main = big.filter((x) => x.a > big[0].a * 0.04);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const m of main) for (const [x, y] of m.p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const out: LL[] = [], shape = { type: 'MultiPolygon', coordinates: main.map((m) => m.p) } as never;
  for (let i = 1; out.length < n && i < n * 60; i++) { const s = Math.sin(y0 * D) + ((i * 0.7548776662) % 1) * (Math.sin(y1 * D) - Math.sin(y0 * D)), p: LL = [x0 + ((i * 0.5698402909) % 1) * (x1 - x0), Math.asin(s) / D]; if (geoContains(shape, p)) out.push(p); }
  inside.set(f, out); return out;
}
/** an area moved over another place with its true size kept */
export function movedTo(f: AreaFeature, from: LL, to: LL): AreaFeature {
  const a = geoRotation([-from[0], -from[1]]), b = geoRotation([-to[0], -to[1]]), mv = (p: LL) => b.invert!(a(p) as LL) as LL, g = f.geometry as any, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as LL[][][];
  return { ...f, geometry: { type: 'MultiPolygon', coordinates: polys.map((p) => p.map((r) => r.map(mv))) } as never };
}
const featuresOf = (env: ElementEnv, x: unknown): AreaFeature[] => (Array.isArray(x) ? x : [x]).map((n) => env.area(n).feature).filter((f): f is AreaFeature => !!f);
export function groundElement(ctx: C, e: MapElement, env: ElementEnv): void {
  const { v, u, t, st, look } = env, t0 = t - (e.t ?? 0.4), a = show(e, t), path = v.path(ctx), c = e.color ?? st.hi; if (a <= 0) return; ctx.save();
  const trace = (fs: AreaFeature[]) => { ctx.beginPath(); for (const f of fs) path(f as never); };
  if (e.type === 'realm') drawRealm(ctx, e, env);
  else if (e.type === 'hatch') {
    const fs = featuresOf(env, e.places ?? e.place); ctx.globalAlpha = a; ctx.save(); trace(fs); ctx.clip(); ctx.fillStyle = alpha(c, 0.2); ctx.fill(); ctx.strokeStyle = alpha(c, 0.9); ctx.lineWidth = 7 * u; const gap = 24 * u, off = (t0 * 10 * u) % gap; ctx.beginPath(); for (let x = -v.H - gap + off; x < v.W + gap; x += gap) { ctx.moveTo(x, v.H); ctx.lineTo(x + v.H, 0); } ctx.stroke(); ctx.restore();
    trace(fs); ctx.setLineDash([18 * u, 12 * u]); ctx.lineDashOffset = -t0 * 14 * u; ctx.lineWidth = 5 * u; ctx.strokeStyle = mix(c, '#ffffff', 0.5); ctx.stroke();
  } else if (e.type === 'spread') {
    const fs = featuresOf(env, e.places ?? e.place), from = e.from ? env.point(e.from) : env.area((e.places ?? [e.place])[0]).lonLat, q = v.at(from), k = c01(t0 / (e.dur ?? 2.4)); trace(fs); ctx.save(); ctx.clip();
    if (q) { let R = 0; for (const f of fs) { const b = v.path(null).bounds(f as never); for (const x of [b[0][0], b[1][0]]) for (const y of [b[0][1], b[1][1]]) R = Math.max(R, Math.hypot(x - q[0], y - q[1])); } R = Math.min(R, v.W * 3) * 1.12 * smooth(k);
      ctx.beginPath(); for (let i = 0; i <= 90; i++) { const w = (i / 90) * Math.PI * 2, r = R * (1 + 0.07 * Math.sin(w * 5 + 1) + 0.05 * Math.sin(w * 11 + 4) + 0.03 * Math.sin(w * 23)); ctx.lineTo(q[0] + Math.cos(w) * r, q[1] + Math.sin(w) * r); } ctx.fillStyle = alpha(c, 0.62 * a); ctx.fill(); if (k < 1) { ctx.shadowColor = c; ctx.shadowBlur = 24 * u; ctx.lineWidth = 7 * u; ctx.strokeStyle = mix(c, '#ffffff', 0.55); ctx.stroke(); } }
    ctx.restore(); trace(fs); ctx.lineWidth = 3 * u; ctx.strokeStyle = alpha(mix(c, '#ffffff', 0.4), 0.8 * smooth(k * 1.4 - 0.3)); ctx.stroke();
  } else if (e.type === 'flows') { drawFlows(ctx, e, env, () => env.shown!(e));
  } else if (e.type === 'zone') {
    const from = (Array.isArray(e.from) && typeof e.from[0] !== 'number' ? e.from : [e.from]).map((p: string | LL) => env.point(p)) as LL[]; zone(ctx, v, { from, km: e.km ?? 180, t0, dur: e.dur ?? 2.6, t, color: e.color ?? '#ff3b30', a, u, seed: e.seed ?? seedOfText(`${e.from}`), soft: e.edge === 'soft', land: (e.on ?? (env.sea(from[0]) ? 'all' : 'land')) === 'land' ? env.coast : null });
  } else if (e.type === 'years') {
    const fr = e.frames as any[], each = (e.dur ?? Math.max(1, env.dur - (e.t ?? 0.4) - 0.8)) / fr.length;
    fr.forEach((f, i) => { const inn = smooth((t0 - i * each) / 0.6), out = i < fr.length - 1 ? 1 - smooth((t0 - (i + 1) * each) / 0.6) : 1, k = inn * out * (e.until !== undefined ? a : 1); if (k <= 0) return; const fc = f.color ?? c, fs = featuresOf(env, f.places); trace(fs); ctx.fillStyle = alpha(fc, 0.6 * k); ctx.fill(); ctx.shadowColor = fc; ctx.shadowBlur = 22 * u; ctx.lineWidth = 4.5 * u; ctx.strokeStyle = alpha(mix(fc, '#ffffff', 0.45), k); ctx.stroke(); ctx.shadowBlur = 0; });
  } else if (e.type === 'line') {
    const l = env.line(e), k = smooth(t0 / (e.dur ?? 2.4)), n = l.length; ctx.lineCap = ctx.lineJoin = 'round'; const draw = (to: number) => { ctx.beginPath(); let on = false; for (let i = 0; i <= Math.ceil(to * (n - 1)); i++) { const q = v.at(i / (n - 1) > to ? pointOn(l, to) : l[i]); if (!q) { on = false; continue; } if (on) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); on = true; } };
    ctx.globalAlpha = a; const w = (e.size ?? 1) * u; draw(1); ctx.lineWidth = 3 * w; ctx.strokeStyle = alpha(c, 0.35); ctx.stroke(); draw(k); ctx.lineWidth = 17 * w; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke(); ctx.shadowColor = c; ctx.shadowBlur = 30 * u; ctx.lineWidth = 10 * w; ctx.strokeStyle = c; ctx.stroke(); ctx.shadowBlur = 0; ctx.lineWidth = 3.4 * w; ctx.strokeStyle = mix(c, '#ffffff', 0.75); ctx.stroke();
    if (k < 1) { const q = v.at(pointOn(l, k)); if (q) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 30 * u; ctx.beginPath(); ctx.arc(q[0], q[1], 11 * w, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); } }
    const g = e.glow ?? env.glow; if (g) { const b = env.bloom.on(g * a), n2 = Math.ceil(k * (n - 1)); b.beginPath(); let on = false; for (let i = 0; i <= n2; i++) { const q = v.at(i / (n - 1) > k ? pointOn(l, k) : l[i]); if (!q) { on = false; continue; } if (on) b.lineTo(q[0], q[1]); else b.moveTo(q[0], q[1]); on = true; } b.lineWidth = 12 * w; b.strokeStyle = c; b.lineCap = b.lineJoin = 'round'; b.stroke(); }
  } else if (e.type === 'people') {
    const fs = featuresOf(env, e.places ?? e.place), n = Math.max(1, Math.min(600, Math.round(e.n ?? (e.value && e.per ? e.value / e.per : 80)))), P = pointsIn(fs[0], n), d = e.dur ?? 2; ctx.globalAlpha = a; ctx.shadowColor = c; ctx.shadowBlur = n > 200 ? 0 : 12 * u;
    P.forEach((p, i) => { const k = outBack((t0 - (i / P.length) * d) / 0.35); if (k <= 0) return; const q = v.at(p); if (!q) return; ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(0.1, (e.size ?? 1) * k * u * Math.max(4, 9 - n / 90)), 0, 7); ctx.fillStyle = i % 4 ? c : mix(c, '#ffffff', 0.55); ctx.fill(); });
  } else if (e.type === 'shape') {
    const p = env.area(e.place), to = env.point(e.over), go = smooth((t0 - 0.5) / (e.dur ?? 1.8)), at = geoInterpolate(p.lonLat, to)(go) as LL, f = movedTo(p.feature!, p.lonLat, at); ctx.globalAlpha = a;
    trace([p.feature!]); ctx.setLineDash([12 * u, 10 * u]); ctx.lineWidth = 3 * u; ctx.strokeStyle = alpha(c, 0.8); ctx.stroke(); ctx.setLineDash([]); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 34 * u; ctx.shadowOffsetY = 14 * u; trace([f]); ctx.fillStyle = alpha(c, 0.72); ctx.fill(); ctx.shadowColor = 'transparent'; ctx.lineWidth = 4 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
  } else if (e.type === 'name') {
    const x = env.text(e), ink = { color: e.color ?? st.label, rim: st.halo, a: e.until !== undefined ? 1 - smooth((t - e.until) / 0.4) : 1, t0 }; if (!x || e.lift) { ctx.restore(); return; }
    if (x.stand) lieOnGround(ctx, x, v, ink, { lean: leanOf(v.cam.pitch) }); else { const b = lieOnGround(ctx, x, v, ink); if (b) { env.placed.push(b); noteText(e, b, env, ink.a); wordLight(e, x, b, env, ink); } }
  }
  ctx.restore();
}
/** glow and the band of light on words that lie on the map */
function wordLight(e: MapElement, x: TextLayout, b: Box, env: ElementEnv, ink: { color: string; rim: string; a: number; t0: number }) {
  const g = e.glow ?? env.glow, k = e.sweep ? ((typeof e.sweep === 'number' ? env.t - e.sweep : ink.t0 - 1.1) / SWEEP) : 0; if (!g && !(k > 0 && k < 1)) return;
  const m = poolC('el-word', env.v.W, env.v.H); lieOnGround(m, x, env.v, ink); if (g) env.bloom.on(g * ink.a).drawImage(m.canvas, 0, 0);
  if (k > 0 && k < 1) { const s = poolC(`el-word-light${light.length}`, env.v.W, env.v.H); sweepBand(s, b, k, 0.95); s.globalCompositeOperation = 'destination-in'; s.drawImage(m.canvas, 0, 0); s.globalCompositeOperation = 'source-over'; light.push(s.canvas); }
}
/** bands of light of this frame, laid over the finished ground */
const light: HTMLCanvasElement[] = [];
export function wordLights(ctx: C): void { ctx.save(); ctx.globalCompositeOperation = 'screen'; for (const c of light) ctx.drawImage(c, 0, 0); ctx.restore(); light.length = 0; }
/** words pulled up off the map: a flat text with height and shadow */
function liftedName(ctx: C, e: MapElement, env: ElementEnv): void {
  const x = env.text(e), t0 = env.t - (e.t ?? 0.4), a = show(e, env.t); if (!x || a <= 0) return; const color = e.color ?? '#ffffff', m = poolC('el-lift', env.v.W, env.v.H), ink = { color, rim: 'rgba(12,18,28,1)', a: 1, t0, alone: true }; const b = lieOnGround(m, x, env.v, ink); if (!b) return;
  const h = (typeof e.lift === 'number' ? e.lift : 1) * Math.max(26 * env.u, Math.min(b.h, b.w) * 0.42) * outBack((t0 - 0.35) / 0.6); liftedWords(ctx, m.canvas, b, Math.max(0, h), a, env.u, mix(color, '#10151d', 0.62)); const up = { ...b, y: b.y - h }; env.placed.push(up); noteText(e, up, env, a); const g = e.glow ?? env.glow; if (g) { const c = env.bloom.on(g * a); c.drawImage(m.canvas, 0, -h); }
}
/** for the automatic look check: map text is not drawn with fillText */
const noteText = (e: MapElement, b: Box, env: ElementEnv, a: number) => probe.texts?.push({ text: nameOf(e), x: b.x / env.v.W, y: b.y / env.v.H, w: b.w / env.v.W, h: b.h / env.v.H, size: Math.min(b.h, b.w) / env.v.H, a, caption: false });
/** the words of a map text */
export const nameOf = (e: MapElement): string => String(e.text ?? (Array.isArray(e.at) ? '' : e.at) ?? e.inside?.replace?.(/[,\s(]+\d+\s*(BCE?|AD|CE)?\)?$/i, '') ?? e.river ?? e.coast ?? e.border?.join(' / ') ?? '').toUpperCase();
/** letters that stand on the finished ground */
export function standingText(ctx: C, e: MapElement, env: ElementEnv, c: GroundCam, o: { relief: number; haze: string }): void {
  if (e.type === 'name' && e.lift) return liftedName(ctx, e, env); const x = e.type === 'name' ? env.text(e) : null, t0 = env.t - (e.t ?? 0.4), a = show(e, env.t); if (!x?.stand || a <= 0) return;
  const b = standOnGround(ctx, x, env.v, c, { color: e.color ?? '#ffffff', rim: env.st.halo, a: e.until !== undefined ? 1 - smooth((env.t - e.until) / 0.4) : 1, t0 }, o); if (b) { env.placed.push(b); noteText(e, b, env, a); }
}
export const ON_GROUND = ['realm', 'hatch', 'spread', 'years', 'line', 'people', 'shape', 'name', 'zone', 'flows'];

// ---------------------------------------------------------------- standing on the map or fixed to the picture
/** text on a rounded plate, centred at (x, y); returns its box */
function plate(ctx: C, env: ElementEnv, text: string, x: number, y: number, s: number, c: string, sub?: string): Box {
  const { look, u, st } = env; ctx.save(); ctx.font = font(s, 800, look.display); let w = ctx.measureText(text).width; if (sub) { ctx.font = font(s * 0.55, 600, look.body); w = Math.max(w, ctx.measureText(sub).width); } const b = { x: x - w / 2 - s * 0.5, y: y - s * (sub ? 1.05 : 0.72), w: w + s, h: s * (sub ? 2.1 : 1.44) };
  b.x = Math.max(16 * u, Math.min(env.v.W - b.w - 16 * u, b.x)); ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 18 * u; ctx.shadowOffsetY = 6 * u; rr(ctx, b.x, b.y, b.w, b.h, s * 0.36); maskPlate(ctx, (m) => rr(m, b.x, b.y, b.w, b.h, s * 0.36)); ctx.fillStyle = st.dark ? 'rgba(10,16,26,0.9)' : 'rgba(255,255,255,0.96)'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.lineWidth = 3 * u; ctx.strokeStyle = c; ctx.stroke();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = st.dark ? '#fff' : '#17212c'; ctx.font = font(s, 800, look.display); ctx.fillText(text, b.x + b.w / 2, b.y + (sub ? s * 0.78 : b.h * 0.53)); if (sub) { ctx.font = font(s * 0.55, 600, look.body); ctx.globalAlpha *= 0.8; ctx.fillText(sub, b.x + b.w / 2, b.y + s * 1.55); } ctx.restore(); return b;
}
/** soft dark spot on the ground under something that stands there */
export function blob(ctx: C, x: number, y: number, rx: number, ry: number, a: number) { ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.55, `rgba(0,0,0,${a * 0.55})`); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(-rx, -rx, rx * 2, rx * 2); ctx.restore(); }
function arrowHead(ctx: C, x: number, y: number, ang: number, s: number) { ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-s, -s * 0.62); ctx.lineTo(-s * 0.74, 0); ctx.lineTo(-s, s * 0.62); ctx.closePath(); ctx.fill(); ctx.restore(); }

/** the picture of a banner: a photo, a sticker, or the king */
export const portraitOf = (e: MapElement): Pick => (e.image ? { image: e.image as string } : { name: (e.type === 'banner' ? e.sticker ?? (personOf(String(e.name ?? '')) ? e.name : 'king') : e.name) as string, ...(e.drawn ? { drawn: true } : {}) });
/** a year is written on a scroll: when asked, and by itself for old realms in the old look */
const onScroll = (e: MapElement, env: ElementEnv) => (e.type === 'year' && e.scroll === true) || (e.type === 'realm' && !!e.year && (e.scroll ?? env.look.id === 'knowledgia'));

/** elements that stand on the ground and can live */
const STANDS = ['object', 'cutout', 'flag', 'badge', 'drop', 'point'], AIR = ['plane', 'fighter', 'helicopter', 'rocket'];
/** a small line on the picture: what is worked out and not filmed says so */
export function tag(ctx: C, env: ElementEnv, text: string, word = '', up = false): void {
  if (!text) return; const { u, look, box } = env, s = 34 * u, x = box.x, taken = env.placed.filter((b) => (b as { tag?: boolean }).tag).length, y = box.y + box.h * (up ? 0.05 : box.h > box.w ? 0.2 : 0.16) + taken * s * 2.3; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = font(s * 0.8, 800, look.body); const a1 = word ? ctx.measureText(word).width + s * 1.1 : 0; ctx.font = font(s, 700, look.body); const w = a1 + ctx.measureText(text).width + s * 1.2;
  ctx.fillStyle = 'rgba(10,16,26,0.78)'; rr(ctx, x, y - s, w, s * 2, s * 0.5); ctx.fill(); if (word) { ctx.fillStyle = '#ffd24a'; rr(ctx, x, y - s, a1, s * 2, s * 0.5); ctx.fill(); ctx.fillStyle = '#10161f'; ctx.font = font(s * 0.8, 800, look.body); ctx.fillText(word, x + s * 0.55, y); } ctx.fillStyle = '#fff'; ctx.font = font(s, 700, look.body); ctx.fillText(text, x + a1 + s * 0.6, y); env.placed.push({ x, y: y - s, w, h: s * 2, tag: true } as Box);
}
/** all countries with a face */
export function characters(ctx: C, part: 'body' | 'face', list: [MapElement, ElementEnv][]): void { for (const [e, env] of list) drawCharacter(ctx, e, env, part); }
export function topElement(ctx: C, e: MapElement, env: ElementEnv): void {
  if (e.type === 'character') return;   // drawn before and after the others: characters()
  if (e.type === 'sticker') return stickerElement(ctx, e, env);
  if (e.type === 'person') { const b = personElement(ctx, e, env); if (b) { env.placed.push(b.box); if (e.label) { ctx.save(); ctx.globalAlpha = b.a; env.placed.push(plate(ctx, env, e.label, b.x, b.y + 56 * env.u, 32 * env.u, e.color ?? env.st.hi)); ctx.restore(); } } return; }
  if (e.type === 'banner') { const { u, box, look } = env, side = e.side ?? 'left', half = 165 * u * (e.size ?? 1), x = side === 'center' ? box.x + box.w / 2 : side === 'right' ? box.x + box.w - half : box.x + half, set = setOf(look, e.set), t0 = env.t - (e.t ?? 0.4); if (t0 > 0) env.placed.push(drawBanner(ctx, stickerOf(portraitOf(e), set), { name: e.name, sub: e.sub, color: e.color ?? (set === 'knowledgia' ? '#8f2a22' : look.accent2), set, look, u, x, y: box.y + 14 * u, size: e.size ?? 1, t: t0, gone: outOf(e, env.t), seed: seedOfText(e.name) % 7 })); return; }
  if (e.type === 'scroll' || onScroll(e, env)) { const { u, box, look } = env, top = env.top ?? [box.x + box.w / 2, box.w], t0 = env.t - (e.t ?? 0.4); if (t0 <= 0) return; const y = (n: number) => (e.type === 'realm' ? yearText(n) : String(Math.round(n))), run = typeof e.from === 'number' && typeof e.to === 'number', text = e.type === 'realm' ? yearText(realmYear(e, t0, env.dur)) : run ? y(lerp(e.from, e.to, smooth((t0 - 0.5) / (e.dur ?? 1.8)))) : String(e.text ?? e.to ?? e.from), widest = e.type === 'realm' || run ? text.replace(/\d/g, '0') : undefined; env.placed.push(drawScroll(ctx, { text, widest, set: setOf(look, e.set), look, u, x: top[0], y: box.y + 74 * u, size: typeof e.size === 'number' ? e.size : 1, t: t0, gone: outOf(e, env.t), max: top[1] * 0.8 })); return; }
  const live = STANDS.includes(e.type) ? aliveThing(e.alive ?? env.alive, seedOfText(`${e.type}${e.at}${e.t}`)) : null, gone = live && e.until !== undefined ? leaving(env.t - e.until) : null;
  const { v, u, t, st, look, box } = env, t0 = t - (e.t ?? 0.4), c = e.color ?? (st.title && ['count', 'drop', 'point', 'countdown'].includes(e.type) ? look.accent : st.hi), size = e.size ?? 1; let a = gone ? c01(t0 / 0.3) * gone.a : show(e, t, 0.3); if (a <= 0) return;
  const at = (p: string | LL): [number, number] | null => { const ll = env.point(p), q = v.at(ll); return q ? [q[0], q[1] - env.lift(ll)] : null; }, seen = (q: [number, number] | null): q is [number, number] => !!q && q[0] > -v.W * 0.2 && q[0] < v.W * 1.2 && q[1] > -v.H * 0.1 && q[1] < v.H * 1.1;
  const put = (text: string, x: number, y: number, s: number, sub?: string) => { if (live) late.push(() => { ctx.save(); ctx.globalAlpha = a; env.placed.push(plate(ctx, env, text, x, y, s, c, sub)); ctx.restore(); }); else env.placed.push(plate(ctx, env, text, x, y, s, c, sub)); };
  const late: (() => void)[] = [], foot = live ? at(e.at ?? e.country) : null, sea = !!live && !!foot && env.sea(env.point(e.at ?? e.country)), float = sea && e.type === 'object' && !AIR.includes(e.vehicle), S = 110 * u * size * (e.type === 'cutout' ? 1.5 : 1);
  if (live && seen(foot)) {   // the object moves around its foot; its label stays still
    const touch = e.type === 'drop' ? 0.42 : 0.2, off = e.until !== undefined ? env.t - e.until - LEAVE * 0.55 : -1; if (live.dust && !(e.type === 'object' && AIR.includes(e.vehicle))) late.push(() => { puff(ctx, foot[0], foot[1], S, t0 - touch, sea, live.seed); if (off > 0) puff(ctx, foot[0], foot[1], S * 0.9, off, sea, live.seed + 9); });
    if (live.smoke) late.push(() => smoke(ctx, foot[0], foot[1] - S * 1.1, S * 1.5, t0 - 0.5, live.seed, undefined, e.until !== undefined ? e.until - (e.t ?? 0.4) - 0.5 : undefined)); if (float) rings(ctx, foot[0], foot[1], S * 1.9, t0, 0.5);
  }
  ctx.save(); if (live && seen(foot)) { const m = sway(t, live.seed, live.sway * c01(t0 / 0.8), float); ctx.translate(foot[0], foot[1] + m.y * S); ctx.rotate(m.rot); ctx.scale(m.sx * (gone?.k ?? 1), m.sy * (gone?.k ?? 1)); ctx.translate(-foot[0], -foot[1]); } ctx.globalAlpha = a; ctx.lineCap = ctx.lineJoin = 'round';
  if (e.type === 'smoke') { const q = at(e.at); if (seen(q)) { ctx.globalAlpha = 1; smoke(ctx, q[0], q[1], 230 * u * size, t0, seedOfText(`${e.at}`), e.color ?? '#dcdcdc', e.until !== undefined ? e.until - (e.t ?? 0.4) : undefined); ctx.globalAlpha = a; if (e.label) put(e.label, q[0], q[1] + 48 * u, 32 * u); } }
  else if (e.type === 'object') {
    const q = at(e.at), m = env.object(e); if (!seen(q) || !m) { ctx.restore(); return; } const px = 200 * u * size * lerp(0.4, 1, outBack(t0 / 0.55)), air = ['plane', 'fighter', 'helicopter'].includes(e.vehicle), deg = (v.kind === 'flat' ? Math.asin(v.sinP) : 0.5) * 57.3, tilt = Math.max(44, Math.min(76, deg)), h = (((e.heading ?? 25) + (e.spin ?? 0) * t0 - (v.kind === 'flat' ? v.cam.bearing : 0) - 90) * Math.PI) / 180;
    const pic = vehiclePicture(m, { dir: [Math.cos(h), Math.sin(h)], tilt, t: t0, size: px }), w = px * SPAN, foot = air ? 40 * u : m.mid * Math.sin((tilt * Math.PI) / 180) * px; blob(ctx, q[0], q[1], px * 0.5, px * 0.5 * Math.max(0.3, Math.cos((tilt * Math.PI) / 180)), 0.45);
    ctx.drawImage(pic, q[0] - w / 2, q[1] - foot - w / 2, w, w); env.placed.push({ x: q[0] - px * 0.5, y: q[1] - foot - px * 0.45, w: px, h: px * 0.9 }); if (e.label) put(e.label, q[0], q[1] + 62 * u, 32 * u);
  } else if (e.type === 'block') { const l = drawBlock(ctx, e, env, env.block!(e)); if (l && e.label !== false) tag(ctx, env, typeof e.label === 'string' ? e.label : l, '', true);
  } else if (e.type === 'towers') { drawTowers(ctx, e, env, () => env.shown!(e)); if (e.label !== false) tag(ctx, env, typeof e.label === 'string' ? e.label : towerText(e), '', true);
  } else if (e.type === 'flood' || (e.type === 'sun' && (e.clock ?? e.to !== undefined))) {
    tag(ctx, env, e.type === 'flood' ? floodText(e, t, env.dur) : sunText(e, t, env.dur), e.type === 'flood' ? 'SIMULATION' : '');
  } else if (e.type === 'flows') { if (e.label !== false) tag(ctx, env, typeof e.label === 'string' ? e.label : flowsText(e as { what?: string; month?: unknown }));
  } else if (e.type === 'sun') { /* only light */
  } else if (e.type === 'year' || e.type === 'years' || (e.type === 'realm' && e.year) || (e.type === 'photos' && e.label !== false)) {
    let y: string; if (e.type === 'photos') { const l = photoYears(e, env.dur), n = yearsAt(l, t); y = String(l[n.k > 0.5 ? n.b : n.a].year); } else if (e.type === 'realm') y = yearText(realmYear(e, t0, env.dur)); else if (e.type === 'years') { const fr = e.frames as any[], each = (e.dur ?? Math.max(1, env.dur - (e.t ?? 0.4) - 0.8)) / fr.length, i = Math.min(fr.length - 1, Math.floor(Math.max(0, t0) / each)); y = String(fr[i].year); }
    else y = typeof e.from === 'number' && typeof e.to === 'number' ? String(Math.round(lerp(e.from, e.to, smooth(t0 / (e.dur ?? 1.6))))) : String(e.to ?? e.from ?? e.text);
    const s = 118 * u * size, x = env.top?.[0] ?? box.x + box.w / 2, yy = box.y + s * 0.62; ctx.font = font(s, 900, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 26 * u; ctx.lineWidth = s * 0.14; ctx.strokeStyle = 'rgba(8,12,20,0.85)'; ctx.strokeText(y, x, yy); ctx.shadowBlur = 0; ctx.fillStyle = '#fff'; ctx.fillText(y, x, yy);
    const w = ctx.measureText(y).width; ctx.fillStyle = c; rr(ctx, x - (w / 2) * outCubic(t0 / 0.6), yy + s * 0.56, w * outCubic(t0 / 0.6), 9 * u, 5 * u); ctx.fill(); env.placed.push({ x: x - w / 2, y: yy - s * 0.6, w, h: s * 1.3 });
  } else if (e.type === 'count') {
    const val = lerp(e.from ?? 0, e.to, outCubic(t0 / (e.dur ?? 1.6))), txt = num(val, { unit: e.unit, prefix: e.prefix, decimals: e.decimals ?? (Number.isInteger(e.to) ? 0 : 1) }), q = e.at ? at(e.at) : null; if (e.at && !seen(q)) { ctx.restore(); return; }
    put(txt, q ? q[0] : box.x + box.w / 2, q ? q[1] - 90 * u : box.y + box.h - 60 * u, 62 * u * size, e.label);
  } else if (e.type === 'ruler') {
    const A = env.point(e.from), B = env.point(e.to), it = geoInterpolate(A, B), k = smooth(t0 / (e.dur ?? 1.5)), N = 60, P = Array.from({ length: N + 1 }, (_, i) => v.at(it((i / N) * k) as LL)), miles = e.unit === 'mi', d = geoDistance(A, B) * (miles ? 3958.8 : 6371.0088), step = d > 100 ? 10 : 1;
    const line = () => { ctx.beginPath(); let on = false; for (const q of P) { if (!q) { on = false; continue; } if (on) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); on = true; } }; line(); ctx.lineWidth = 12 * u; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke(); line(); ctx.lineWidth = 5 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.strokeStyle = c; for (const [i, w] of [...Array(11).keys()].map((i): [number, number] => [i / 10, i % 5 ? 13 : 24])) { if (i > k + 1e-6) break; const q = v.at(it(i) as LL), r = v.at(it(Math.min(1, i + 0.01)) as LL), r0 = v.at(it(Math.max(0, i - 0.01)) as LL); if (!q || !r || !r0) continue; const l = Math.hypot(r[0] - r0[0], r[1] - r0[1]) || 1, nx = -(r[1] - r0[1]) / l, ny = (r[0] - r0[0]) / l; ctx.beginPath(); ctx.moveTo(q[0] - nx * w * u, q[1] - ny * w * u); ctx.lineTo(q[0] + nx * w * u, q[1] + ny * w * u); ctx.lineWidth = 6 * u; ctx.stroke(); }
    const m = v.at(it(k / 2) as LL); if (seen(m)) put(`${(Math.round((d * k) / step) * step).toLocaleString('en-US')} ${miles ? 'mi' : 'km'}`, m[0], m[1] - 66 * u, 42 * u * size, e.label);
  } else if (e.type === 'flag') {
    const q = at(e.at ?? e.country); if (seen(q)) { const p = env.area(e.country ?? e.at), s = 110 * u * size, way = env.way(e, 0); a *= bandFade(poleFlagBox(q[0], q[1], s, way), env.band ?? null); ctx.globalAlpha = a; if (a > 0.01) poleFlag(ctx, flagImage(p.a2), q[0], q[1], s, outBack(t0 / 0.6), t, way); probe.flags?.push({ name: p.name, kind: 'pole', ...poleFlagBox(q[0], q[1], s, way), a }); }
  } else if (e.type === 'flags') {
    const over = e.over ? env.area(e.over) : null, names: string[] = over ? [] : e.places, own: string[] = Array.isArray(e.country) ? e.country : [e.country ?? e.over], n = over ? Math.min(60, e.n ?? 14) : names.length, pts = over ? pointsIn(over.feature!, n) : names.map((x) => env.area(x).lonLat), im = (i: number) => flagImage(env.area(over ? own[i % own.length] : names[i]).a2), d = e.dur ?? 1.8, s = (over ? 58 : 84) * u * size;
    pts.map((p, i) => ({ q: over ? v.at(p) : at(p), i })).filter((x) => seen(x.q)).sort((x, y) => x.q![1] - y.q![1]).forEach(({ q, i }) => { const way = over ? undefined : env.way(e, i), k = outBack((t0 - (i / n) * d) / 0.45), a1 = a * bandFade(poleFlagBox(q![0], q![1], s, way ?? FLAG_WAYS[0]), env.band ?? null); ctx.globalAlpha = a1; if (a1 > 0.01) poleFlag(ctx, im(i), q![0], q![1], s, k, t + i * 0.7, way); ctx.globalAlpha = a; if (!over && k > 0.6) probe.flags?.push({ name: names[i], kind: 'pole', ...poleFlagBox(q![0], q![1], s, way), a: a1 }); });
  } else if (e.type === 'badge') {
    const q0 = at(e.at ?? e.country); if (seen(q0)) { const d = env.shift(e), R = 62 * u * size * outBack(t0 / 0.5), q: [number, number] = [q0[0] + d[0] * R, q0[1] + d[1] * R]; a *= bandFade({ x: q[0] - R, y: q[1] - R * 1.3, w: R * 2, h: R * 2.2 }, env.band ?? null); ctx.globalAlpha = a; if (d[0] || d[1]) { ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q[0], q[1]); ctx.lineWidth = 4 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.beginPath(); ctx.arc(q0[0], q0[1], 7 * u, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); } const im = flagImage(env.area(e.country ?? e.at).a2), y = q[1] - R * 0.2; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 22 * u; ctx.shadowOffsetY = 8 * u; ctx.beginPath(); ctx.arc(q[0], y, Math.max(0.1, R * 1.1), 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.save(); ctx.beginPath(); ctx.arc(q[0], y, Math.max(0.1, R), 0, 7); ctx.clip(); if (im) cover(ctx, im, { x: q[0] - R, y: y - R, w: R * 2, h: R * 2 }); const g = ctx.createRadialGradient(q[0] - R * 0.3, y - R * 0.4, 0, q[0], y, R); g.addColorStop(0, 'rgba(255,255,255,0.28)'); g.addColorStop(0.6, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.28)'); ctx.fillStyle = g; ctx.fillRect(q[0] - R, y - R, R * 2, R * 2); ctx.restore(); probe.flags?.push({ name: String(e.country ?? e.at), kind: 'badge', x: q[0] - R * 1.1, y: y - R * 1.1, w: R * 2.2, h: R * 2.2, a }); env.placed.push({ x: q[0] - R * 1.1, y: y - R * 1.1, w: R * 2.2, h: R * 2.2 }); if (e.label) put(e.label, q[0], y + R * 1.1 + 40 * u, 36 * u); }
  } else if (e.type === 'arrow') {
    const A = at(e.from), B = at(e.to); if (A && B) {
      const k = smooth(t0 / (e.dur ?? 1.3)), L = Math.hypot(B[0] - A[0], B[1] - A[1]), bend = (e.bend ?? 0.28) * L, nx = (B[1] - A[1]) / (L || 1), ny = -(B[0] - A[0]) / (L || 1), M: [number, number] = [(A[0] + B[0]) / 2 + nx * bend * (nx * 0 + 1), (A[1] + B[1]) / 2 + ny * bend], P = (s: number): [number, number] => [(1 - s) ** 2 * A[0] + 2 * s * (1 - s) * M[0] + s * s * B[0], (1 - s) ** 2 * A[1] + 2 * s * (1 - s) * M[1] + s * s * B[1]];
      if (env.plan) for (let n = 0; n <= 10; n++) { const p = P(n / 10); env.placed.push({ x: p[0] - 24 * u, y: p[1] - 24 * u, w: 48 * u, h: 48 * u }); }
      const w1 = Math.max(16 * u, Math.min(46 * u, L * 0.1)) * size, head = w1 * 2.1, body = Math.max(0.02, k * (1 - Math.min(0.5, (head * 0.8) / Math.max(1, L)))), N = 40, l: [number, number][] = [], r: [number, number][] = [];
      for (let i = 0; i <= N; i++) { const s = (i / N) * body, p = P(s), q = P(s + 0.01), d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, w = w1 * (0.22 + 0.5 * (i / N)); l.push([p[0] - ((q[1] - p[1]) / d) * w, p[1] + ((q[0] - p[0]) / d) * w]); r.push([p[0] + ((q[1] - p[1]) / d) * w, p[1] - ((q[0] - p[0]) / d) * w]); }
      const e0 = P(body), e1 = P(body + 0.01), ang = Math.atan2(e1[1] - e0[1], e1[0] - e0[0]), ca = Math.cos(ang), sa = Math.sin(ang), hd: [number, number][] = [[e0[0] - sa * -head * 0.72, e0[1] + ca * -head * 0.72], [e0[0] + ca * head, e0[1] + sa * head], [e0[0] - sa * head * 0.72, e0[1] + ca * head * 0.72]];
      ctx.beginPath(); [...r, ...hd, ...l.reverse()].forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 18 * u; ctx.shadowOffsetY = 12 * u; const g = ctx.createLinearGradient(A[0], A[1], B[0], B[1]); g.addColorStop(0, alpha(c, 0.25)); g.addColorStop(0.35, c); g.addColorStop(1, mix(c, '#ffffff', 0.12)); ctx.fillStyle = g; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(255,255,255,0.88)'; ctx.stroke();
      if (e.label && k > 0.5) { ctx.globalAlpha = a * smooth(k * 2 - 1); const m = P(0.5), side = bend >= 0 ? 1 : -1; put(e.label, m[0] + nx * side * w1 * 2.4, m[1] + ny * side * w1 * 2.4, 36 * u); }
    }
  } else if (e.type === 'circle') {
    const q = at(e.at); if (seen(q)) { const R = 105 * u * size, k = smooth(t0 / 0.7); for (const j of [0, 1]) { ctx.beginPath(); const n = 70, to = c01(k * 1.25 - j * 0.25); for (let i = 0; i <= n * to; i++) { const w = -1.9 + (i / n) * 6.9, r = R * (1 + 0.035 * Math.sin(w * 2 + j * 2) + (j ? 0.05 : 0)); ctx.lineTo(q[0] + Math.cos(w) * r * 1.08, q[1] + Math.sin(w) * r * 0.94); } ctx.lineWidth = (j ? 5 : 10) * u; ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 10 * u; ctx.strokeStyle = e.color ?? '#ff3b30'; ctx.stroke(); } env.placed.push({ x: q[0] - R, y: q[1] - R, w: R * 2, h: R * 2 }); if (e.text) { ctx.globalAlpha = a * k; put(e.text, q[0], q[1] - R - 48 * u, 40 * u); } }
  } else if (e.type === 'ring') {
    const q = at(e.at); if (seen(q)) landingRing(ctx, v, q, t0, { color: e.color ?? '#ff3b30', u, size, n: e.n, dur: e.dur, bloom: env.bloom, glow: e.glow ?? env.glow ?? 0.5 });
  } else if (e.type === 'card') {
    const q = at(e.at); if (seen(q)) { const b = photoCard(ctx, v, q, { image: e.image, text: e.text, sub: e.sub, t0, a, size, u, color: c, look, side: e.side, spot: env.spot(e), box, sweep: !!e.sweep, seed: seedOfText(`${e.at}${e.image}`) }); if (b && t0 > 0.4) env.placed.push(b); }
  } else if (e.type === 'cutout') {
    const q = at(e.at), urls = (e.frames ?? []).map((f: any) => f.image), im = urls.length ? imageFor(cutoutFrame({ urls, fps: e.fps, loop: e.loop }, t0)!) : null; if (!seen(q) || !im) { ctx.restore(); return; }
    const h = 420 * u * size * Math.max(0.02, outBack(t0 / 0.5)), w = (h * im.naturalWidth) / im.naturalHeight; standCutout(ctx, im, q[0], q[1], h, { key: urls[0], shadow: e.shadow, match: e.match, flip: e.flip, sun: [0.62, -0.3] }); env.placed.push({ x: q[0] - w / 2, y: q[1] - h, w, h }); if (e.label) put(e.label, q[0], q[1] + 48 * u, 32 * u);
  } else if (e.type === 'drop') {
    const q0 = at(e.at); if (seen(q0)) { const q: [number, number] = [q0[0], q0[1]]; q[1] = Math.max(q[1], box.y + 150 * u * size); const k = c01(t0 / 0.42), hit = t0 - 0.42, im = e.image ? imageOf(e.image) : e.country ? flagImage(env.area(e.country).a2) : null, sq = hit > 0 ? Math.exp(-hit * 9) * Math.cos(hit * 26) * 0.22 : 0, y = q[1] - (1 - k * k) * v.H * 0.75, s = 104 * u * size;
      ctx.globalAlpha = a * k * 0.5 * (im ? 1 : 1 - c01(hit / 0.3)); ctx.beginPath(); ctx.ellipse(q[0], q[1] + 6 * u, s * (2.6 - 1.4 * k), s * (0.7 - 0.4 * k), 0, 0, 7); ctx.fillStyle = '#000'; ctx.fill();
      if (hit > 0 && hit < 0.7) { for (let i = 0; i < 14; i++) { const w = (i / 14) * Math.PI * 2, r = s * (0.7 + 2.3 * outCubic(hit / 0.7)); ctx.globalAlpha = a * 0.55 * (1 - hit / 0.7); ctx.beginPath(); ctx.arc(q[0] + Math.cos(w) * r, q[1] + Math.sin(w) * r * 0.34, s * (0.14 + 0.2 * hit), 0, 7); ctx.fillStyle = '#e9e2d2'; ctx.fill(); } }
      ctx.globalAlpha = a; ctx.translate(q[0], y); ctx.rotate((1 - k) * -0.2 - 0.03); ctx.scale(1 + sq, 1 - sq);
      if (im) { const w = s * 2.7, h = (w * im.naturalHeight) / im.naturalWidth; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24 * u; ctx.fillStyle = '#fff'; rr(ctx, -w / 2 - 9 * u, -h - 9 * u, w + 18 * u, h + 18 * u, 14 * u); ctx.fill(); ctx.shadowColor = 'transparent'; ctx.drawImage(im, -w / 2, -h, w, h); }
      else { const txt = String(e.text ?? '!'); ctx.font = font(s, 900, look.display); let fs = s; const wide = ctx.measureText(txt).width; if (wide > v.W * 0.8) fs = (s * v.W * 0.8) / wide; ctx.font = font(fs, 900, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; for (let i = 7; i > 0; i--) { ctx.fillStyle = mix(c, '#000000', 0.55); ctx.fillText(txt, i * 1.3 * u, i * 1.6 * u); } ctx.lineWidth = fs * 0.12; ctx.strokeStyle = 'rgba(8,12,20,0.92)'; ctx.strokeText(txt, 0, 0); ctx.fillStyle = mix(c, '#ffffff', 0.18); ctx.fillText(txt, 0, 0); env.placed.push({ x: q[0] - wide / 2, y: q[1] - fs, w: wide, h: fs * 1.2 }); } }
  } else if (e.type === 'countdown') {
    const n = e.from ?? 3, each = (e.dur ?? n) / n, i = Math.min(n - 1, Math.floor(t0 / each)), k = t0 / each - i; if (t0 < n * each) { const x = box.x + box.w / 2, y = box.y + box.h / 2, R = 190 * u * size; ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = 'rgba(8,12,20,0.6)'; ctx.fill(); ctx.beginPath(); ctx.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - c01(k))); ctx.lineWidth = 16 * u; ctx.strokeStyle = c; ctx.stroke(); ctx.translate(x, y); const z = 1 + 0.5 * (1 - outCubic(k / 0.3)); ctx.scale(z, z); ctx.font = font(250 * u * size, 900, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(String(n - i), 0, 14 * u); }
  } else if (e.type === 'point') {
    const q = at(e.at); if (seen(q)) { const side = e.side ?? (q[1] < box.y + 300 * u ? 'below' : 'above'), s = side === 'below' ? 1 : -1, bob = Math.sin(t0 * 5) * 12 * u, y0 = q[1] + s * (30 * u + bob), len = 170 * u * size * outBack(t0 / 0.45), y1 = y0 + s * len; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 14 * u; ctx.beginPath(); ctx.moveTo(q[0], y1); ctx.lineTo(q[0], y0 + s * 40 * u); ctx.lineWidth = 26 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.lineWidth = 16 * u; ctx.strokeStyle = e.color ?? '#ff3b30'; ctx.stroke(); ctx.fillStyle = '#fff'; arrowHead(ctx, q[0], y0 - s * 8 * u, (-s * Math.PI) / 2, 88 * u); ctx.shadowColor = 'transparent'; ctx.fillStyle = e.color ?? '#ff3b30'; arrowHead(ctx, q[0], y0, (-s * Math.PI) / 2, 72 * u); if (e.text) put(e.text, q[0], y1 + s * 44 * u, 42 * u); env.placed.push({ x: q[0] - 50 * u, y: Math.min(y0, y1), w: 100 * u, h: Math.abs(len) }); }
  } else if (e.type === 'tiny') {
    // the place is too small to see: its shape, enlarged, in a glass beside it
    const p = env.area(e.place), q = at(p.lonLat); if (seen(q)) { const R = 165 * u * size * outBack(t0 / 0.5), right = q[0] < v.W / 2, X = Math.max(R + 20 * u, Math.min(v.W - R - 20 * u, q[0] + (right ? 1 : -1) * 300 * u)), Y = Math.max(box.y + R, Math.min(box.y + box.h - R, q[1] - 270 * u)); ctx.beginPath(); ctx.arc(q[0], q[1], 17 * u, 0, 7); ctx.lineWidth = 6 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
      const an = Math.atan2(q[1] - Y, q[0] - X); ctx.beginPath(); ctx.moveTo(q[0] - Math.cos(an) * 18 * u, q[1] - Math.sin(an) * 18 * u); ctx.lineTo(X + Math.cos(an) * R, Y + Math.sin(an) * R); ctx.stroke(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 30 * u; ctx.beginPath(); ctx.arc(X, Y, Math.max(0.1, R), 0, 7); ctx.fillStyle = st.sea; ctx.fill(); ctx.shadowColor = 'transparent';
      ctx.save(); ctx.clip(); const main = biggest(p.feature!), pr = geoMercator().rotate([-p.lonLat[0], 0]).fitExtent([[X - R * 0.62, Y - R * 0.62], [X + R * 0.62, Y + R * 0.62]], main as never), pa = geoPath(pr, ctx), im = flagImage(p.a2); ctx.beginPath(); pa(main as never); ctx.fillStyle = c; ctx.fill(); if (im && e.flag !== false && p.kind === 'country') { ctx.save(); ctx.clip(); cover(ctx, im, { x: X - R * 0.7, y: Y - R * 0.7, w: R * 1.4, h: R * 1.4 }); ctx.restore(); } ctx.beginPath(); pa(main as never); ctx.lineWidth = 4 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.restore();
      ctx.beginPath(); ctx.arc(X, Y, Math.max(0.1, R), 0, 7); ctx.lineWidth = 9 * u; ctx.strokeStyle = '#fff'; ctx.stroke(); env.placed.push({ x: X - R, y: Y - R, w: R * 2, h: R * 2 }); put(e.label ?? p.name, X, Y + R + 12 * u, 42 * u, e.sub); }
  }
  ctx.restore(); for (const f of late) f();
}
/** the way of a travelling sticker: 0..1 -> place */
export function wayOf(P: LL[]): (k: number) => LL { const d = P.slice(1).map((p, i) => geoDistance(P[i], p)), all = d.reduce((a, b) => a + b, 0) || 1; return (k) => { let x = c01(k) * all, i = 0; while (i < d.length - 1 && x > d[i]) x -= d[i++]; return geoInterpolate(P[i], P[i + 1])(d[i] ? Math.min(1, x / d[i]) : 0) as LL; }; }
/** the line a travelling sticker leaves behind, with a dot at every place it came through */
function trail(ctx: C, e: MapElement, env: ElementEnv, P: LL[], k: number, a: number): void {
  const { v, u } = env, old: LL[] = (Array.isArray(e.before) && typeof e.before[0] !== 'number' ? e.before : e.before ? [e.before] : []).map((p: string | LL) => env.point(p)), pts: LL[] = [], line = (Q: LL[], to: number) => { if (Q.length < 2) return; const w = wayOf(Q), n = 24 * (Q.length - 1); for (let i = 0; i <= n; i++) pts.push(w((i / n) * to)); };
  line([...old, P[0]], 1); line(P, k); if (pts.length < 2) return; ctx.save(); ctx.globalAlpha *= a; ctx.lineCap = ctx.lineJoin = 'round'; ctx.beginPath(); let on = false; for (const p of pts) { const q = v.at(p); if (!q) { on = false; continue; } const y = q[1] - env.lift(p); if (on) ctx.lineTo(q[0], y); else ctx.moveTo(q[0], y); on = true; }
  ctx.strokeStyle = 'rgba(6,10,18,0.55)'; ctx.lineWidth = 17 * u; ctx.stroke(); ctx.strokeStyle = e.color ?? '#ffd21f'; ctx.lineWidth = 10 * u; ctx.stroke();
  for (const p of [...old, P[0]]) { const q = v.at(p); if (!q) continue; ctx.beginPath(); ctx.arc(q[0], q[1] - env.lift(p), 12 * u, 0, 7); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 5 * u; ctx.strokeStyle = 'rgba(6,10,18,0.75)'; ctx.stroke(); } ctx.restore();
}
function stickerElement(ctx: C, e: MapElement, env: ElementEnv): void {
  const { v, u, t, look } = env, set = setOf(look, e.set), s = stickerOf(portraitOf(e), set), badge = e.badge ?? (!e.image && s?.photo ? 'circle' : undefined), t0 = t - (e.t ?? 0.4); if (!s || t0 <= 0) return; const gone = e.until === undefined ? -1 : t - e.until; if (gone > 0.35) return;
  const ban = moment(e.ban), re = moment(e.react), does = ban !== undefined ? 'ban' : e.do ?? 'jump', P = [e.at, ...(e.via === undefined ? [] : Array.isArray(e.via) && typeof e.via[0] !== 'number' ? e.via : [e.via]), ...(e.to === undefined ? [] : [e.to])].map((p) => env.point(p)), go = P.length > 1 ? wayOf(P) : null, d = e.dur ?? Math.max(1.2, env.dur - (e.t ?? 0.4) - 1.6), k = go ? smooth((t0 - 0.45) / d) : 0, ll = go ? go(k) : P[0], q0 = v.at(ll); if (!q0) return;
  const q: [number, number] = [q0[0], q0[1] - env.lift(ll)], want = env.stand(e), h = 165 * u * want.size * want.k, seed = seedOfText(`${e.name}${e.at}${e.t}`); let flip = !!e.flip; if (e.trail) trail(ctx, e, env, P, go ? k : 1, c01(t0 / 0.25) * (gone > 0 ? 1 - c01(gone / 0.3) : 1)); const whole = h / want.k; if (e.offset) { q[0] += e.offset[0] * whole * 0.85; q[1] += e.offset[1] * whole * 0.85; } if (env.plan) { const n = Math.max(1, Math.min(14, e.n ?? 1)), [w, hh] = stickerSize(s, n > 1 ? h * 0.72 : h, badge), side = n > 1 ? Math.sqrt(n - 1) * 0.44 * h : 0; env.plan.push({ e, moves: !!go, x: q[0], y: q[1] + side * 0.4, w: w + side * 1.7, h: hh + side * 0.8, label: e.label ? { w: String(e.label).length * 19 * u + 40 * u, h: 66 * u } : undefined }); return; }
  if (want.dx || want.dy) { const p: [number, number] = [q[0], q[1]]; q[0] += want.dx * want.unit; q[1] += want.dy * want.unit; if (want.line && Math.hypot(want.dx, want.dy) > 0.95 && !e.offset && !(Math.abs(p[0] - q[0]) < h * 0.6 && p[1] < q[1] && p[1] > q[1] - h)) { /* far from its place: a thin line shows where it belongs */ const a = c01((t0 - 0.2) / 0.3) * (gone > 0 ? 1 - c01(gone / 0.25) : 1), [w1, h1] = stickerSize(s, h, badge), x1 = Math.max(q[0] - w1 * 0.4, Math.min(q[0] + w1 * 0.4, p[0])), y1 = Math.max(q[1] - h1 * 0.85, Math.min(q[1] - h1 * 0.05, p[1])); ctx.save(); ctx.globalAlpha *= a; ctx.lineCap = 'round'; for (const [c, w] of [['rgba(6,10,18,0.6)', 9], ['#ffffff', 4]] as [string, number][]) { ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(x1, y1); ctx.lineWidth = w * u; ctx.strokeStyle = c; ctx.stroke(); } ctx.beginPath(); ctx.arc(p[0], p[1], 9 * u, 0, 7); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 4 * u; ctx.strokeStyle = 'rgba(6,10,18,0.75)'; ctx.stroke(); ctx.restore(); } } if (go) { const a = v.at(go(Math.max(0, k - 0.01))), b = v.at(go(Math.min(1, k + 0.01))); if (a && b) { const dx = b[0] - a[0]; if (Math.abs(dx) > 0.5) { flip = !e.image && (dx > 0) !== facesRight(e.name, e.drawn) !== !!e.flip; } } }
  const n = Math.max(1, Math.min(14, e.n ?? 1)), spots = Array.from({ length: n }, (_, i) => (i ? [Math.cos(i * 2.4) * Math.sqrt(i) * 0.44, Math.sin(i * 2.4) * Math.sqrt(i) * 0.26] : [0, 0])).map((p, i) => ({ p, i })).sort((a, b) => a.p[1] - b.p[1]), hh = n > 1 ? h * 0.72 : h, boxes = spots.map(({ p, i }) => drawSticker(ctx, s, { x: q[0] + p[0] * h, y: q[1] + p[1] * h, h: hh, set, badge, color: e.color, flip, life: { t: t0 - i * 0.09 * (0.8 + 0.4 * ((i * 7) % 3)), gone: gone - i * 0.02, seed: seed + i * 31, react: ban !== undefined ? t - ban : re === undefined ? -1 : t - re - i * 0.05, does } }));
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y)), x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h)); if (x1 < 0 || x0 > v.W) return; env.placed.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); probe.stickers?.push({ name: String(e.name ?? 'photo'), x: x0, y: y0, w: x1 - x0, h: y1 - y0, a: ctx.globalAlpha * c01(t0 / 0.1) * (gone > 0 ? 1 - c01(gone / 0.32) : 1) });
  if (e.label) { ctx.save(); ctx.globalAlpha = c01((t0 - 0.25) / 0.25) * (gone > 0 ? 1 - c01(gone / 0.25) : 1); env.placed.push(plate(ctx, env, e.label, q[0], y1 + 34 * u, 34 * u, e.color ?? env.st.hi)); ctx.restore(); }
}
function biggest(f: AreaFeature): AreaFeature { const g = f.geometry as any; if (g.type !== 'MultiPolygon') return f; const a = g.coordinates.map((p: any) => ({ p, a: geoArea({ type: 'Polygon', coordinates: p } as never) })).sort((x: any, y: any) => y.a - x.a); return { ...f, geometry: { type: 'MultiPolygon', coordinates: a.filter((x: any) => x.a > a[0].a * 0.12).map((x: any) => x.p) } as never }; }
