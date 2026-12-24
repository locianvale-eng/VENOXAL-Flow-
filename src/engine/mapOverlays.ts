/**
 * Map-space overlays drawn on top of the map: glowing lines (draw-on, tip glow, elastic morph), ground decals (text lying on the
 * terrain), terrain-preserving tints (+ dim outside), vector props with pop-in bounce, a drifting cloud layer.
 * Everything is a pure function of t and the projection `proj` (lon/lat -> screen px or null), so it is deterministic.
 */
import { placeBox, logBox, type Box } from './layout';
import { geoInterpolate } from 'd3-geo';

export type LL = [number, number];
type Proj = (p: LL) => [number, number] | null;
export interface GlowLine {
  points: (LL | string)[]; t: number; dur: number; color?: string; width?: number; widthM?: number; maxWidth?: number; glow?: number; dashed?: boolean; tip?: boolean; straight?: boolean;
  /** after `morph.t` the line elastically reshapes into `morph.points` over `morph.dur` s */
  morph?: { points: (LL | string)[]; t: number; dur?: number };
  /** line fades out after t+dur+hold (seconds); omitted = stays */
  hold?: number;
}
export interface Decal { at: LL | string; text: string; t: number; dur?: number; sizeM?: number; size?: number; bearing?: number; color?: string; stroke?: string; weight?: number }
export interface Tint { polygon?: LL[]; country?: string; color: string; alpha?: number; t?: number; dur?: number; mode?: 'multiply' | 'overlay' | 'soft-light' | 'normal'; dimOutside?: number; edge?: string }
export type PropKind = 'ship' | 'plane' | 'tree' | 'star' | 'burst' | 'house' | 'flag' | 'pin';
export interface Prop { at: LL | string; kind: PropKind; t: number; dur?: number; size?: number; color?: string; label?: string; bob?: boolean }
export interface Clouds { alpha?: number; speed?: number; scale?: number; seed?: number; fromT?: number; toT?: number }
/** OpenStreetMap layer (GeoJSON from scripts/osm.mjs). buildings can rise (extrude) with the camera pitch. */
export interface OsmLayer { file?: string; data?: { features: { properties: { kind: string; height?: number; levels?: number }; geometry: { type: string; coordinates: any } }[] }; layer: 'coast' | 'water' | 'buildings' | 'roads' | 'borders' | 'parks'; color?: string; alpha?: number; width?: number; t?: number; dur?: number; rise?: boolean; glow?: boolean }
export interface OverlaySpec { glowLines?: GlowLine[]; decals?: Decal[]; tints?: Tint[]; props?: Prop[]; clouds?: Clouds; osm?: OsmLayer[] }

const c01 = (x: number) => Math.max(0, Math.min(1, x));
const eio = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); };
/** elastic ease-out: overshoots then settles */
export const elastic = (x: number) => { x = c01(x); return x === 0 || x === 1 ? x : 2 ** (-9 * x) * Math.sin(((x * 10 - 0.75) * (2 * Math.PI)) / 3) + 1; };
/** pop-in with overshoot (back-out) */
export const backOut = (x: number) => { x = c01(x); const c1 = 2.2, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; };
const rgba = (hex: string, a: number) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** sample a polyline (great-circle or straight) densely */
export function sampleLine(pts: LL[], straight = false, per = 48): LL[] {
  const out: LL[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const f = straight ? (u: number): LL => [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u] : (geoInterpolate(pts[i], pts[i + 1]) as (u: number) => LL);
    for (let k = i === 0 ? 0 : 1; k <= per; k++) out.push(f(k / per));
  }
  return out.length ? out : [pts[0], pts[0]];
}
/** resample to exactly n points evenly spaced along the length (so two different lines can be morphed point by point) */
export function resample(pts: LL[], n: number): LL[] {
  const d = [0]; for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = d[d.length - 1] || 1, out: LL[] = []; let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / (n - 1); while (j < d.length - 2 && d[j + 1] < s) j++;
    const u = (s - d[j]) / Math.max(1e-9, d[j + 1] - d[j]);
    out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * u, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * u]);
  }
  return out;
}

/** metres per screen pixel around a point (works for every projection / tilted camera) */
export function metresPerPixel(proj: Proj, at: LL): number {
  const d = 0.002, a = proj(at), b = proj([at[0] + d, at[1]]); if (!a || !b) return 1;
  const px = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return px < 1e-6 ? 1 : (111320 * Math.cos((at[1] * Math.PI) / 180) * d) / px;
}

export function drawGlowLines(ctx: CanvasRenderingContext2D, proj: Proj, lines: GlowLine[], t: number, px: number, resolve: (p: LL | string) => LL, defColor: string) {
  for (const gl of lines) {
    const p = c01((t - gl.t) / Math.max(0.01, gl.dur)); if (p <= 0) continue;
    const fade = gl.hold != null ? 1 - c01((t - gl.t - gl.dur - gl.hold) / 0.5) : 1; if (fade <= 0) continue;
    let pts = sampleLine(gl.points.map(resolve), gl.straight);
    if (gl.morph) {
      const to = sampleLine(gl.morph.points.map(resolve), gl.straight), n = 160, A = resample(pts, n), B = resample(to, n);
      const m = elastic((t - gl.morph.t) / (gl.morph.dur ?? 1.4));
      pts = (t >= gl.morph.t) ? A.map((a, i) => [a[0] + (B[i][0] - a[0]) * m, a[1] + (B[i][1] - a[1]) * m] as LL) : A;
    }
    const upto = Math.max(2, Math.round(1 + eio(p) * (pts.length - 1)));
    const drawn = pts.slice(0, upto), scr: [number, number][] = [];
    for (const q of drawn) { const s = proj(q); if (s) scr.push(s); }
    if (scr.length < 2) continue;
    const col = gl.color ?? defColor;
    // widthM is clamped to 3..14 px (at 1080 wide): a road-width line at low zoom used to become a fat ribbon across the map
    const w = gl.widthM ? Math.min(gl.maxWidth ?? 14, Math.max(3, gl.widthM / metresPerPixel(proj, drawn[Math.floor(drawn.length / 2)]) / px)) * px : (gl.width ?? 6) * px;
    const path = () => { ctx.beginPath(); ctx.moveTo(scr[0][0], scr[0][1]); for (let i = 1; i < scr.length; i++) ctx.lineTo(scr[i][0], scr[i][1]); };
    ctx.save(); ctx.globalAlpha *= fade; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const glow = (gl.glow ?? 1) * w;
    // soft halo (additive), then the core, then a white hot centre
    ctx.globalCompositeOperation = 'lighter';
    for (const [k, a] of [[3.2, 0.10], [2.0, 0.18], [1.3, 0.35]] as const) { path(); ctx.strokeStyle = rgba(col, a); ctx.lineWidth = w + Math.min(glow * k, w * 2.2); if (gl.dashed) ctx.setLineDash([w * 2.4, w * 1.8]); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over'; ctx.setLineDash(gl.dashed ? [w * 2.4, w * 1.8] : []);
    path(); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
    path(); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = Math.max(1, w * 0.32); ctx.stroke();
    ctx.setLineDash([]);
    if ((gl.tip ?? true) && p < 1) {
      const h = scr[scr.length - 1], r = w * 4.5, g = ctx.createRadialGradient(h[0], h[1], 0, h[0], h[1], r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.25, rgba(col, 0.8)); g.addColorStop(1, rgba(col, 0));
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(h[0], h[1], r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}

/** text lying flat on the ground: an affine map (east, north unit vectors on screen) built from the projection around the anchor */
export function drawDecals(ctx: CanvasRenderingContext2D, proj: Proj, decals: Decal[], t: number, px: number, resolve: (p: LL | string) => LL, font: string, placed: Box[] = []) {
  for (const d of decals) {
    const end = d.dur != null ? d.t + d.dur : Infinity;
    const a = Math.min(c01((t - d.t) / 0.6), end === Infinity ? 1 : c01((end - t) / 0.4)); if (a <= 0) continue;
    const at = resolve(d.at), o = proj(at); if (!o) continue;
    const e = 0.001, pe = proj([at[0] + e, at[1]]), pn = proj([at[0], at[1] + e]); if (!pe || !pn) continue;
    const mpp = metresPerPixel(proj, at);
    const ex = [(pe[0] - o[0]) / e, (pe[1] - o[1]) / e], ny = [(pn[0] - o[0]) / e, (pn[1] - o[1]) / e];
    const lonPerM = 1 / (111320 * Math.cos((at[1] * Math.PI) / 180)), latPerM = 1 / 111320;
    const size = d.sizeM ?? (d.size ? d.size * px * mpp : 800), br = ((d.bearing ?? 0) * Math.PI) / 180;
    // 1 local unit = size metres; map x -> east, y -> -north (text y grows downward), rotated by bearing
    const ux = [ex[0] * lonPerM * size, ex[1] * lonPerM * size], uy = [-ny[0] * latPerM * size, -ny[1] * latPerM * size];
    const cos = Math.cos(br), sin = Math.sin(br);
    // E3: screen box of the text; if it would cover the caption band / a label / another decal, move it a little (or shrink)
    const sPx = Math.hypot(ux[0], ux[1]), bw = sPx * 0.62 * d.text.length, bh = sPx * 1.1, pl = placeBox({ x: o[0] - bw / 2, y: o[1] - bh / 2, w: bw, h: bh }, placed, ctx.canvas.width, ctx.canvas.height);
    logBox(t, 'decal', d.text, { x: o[0] - bw / 2 + pl.dx, y: o[1] - bh / 2 + pl.dy, w: bw * pl.scale, h: bh * pl.scale }, ctx.canvas.width, ctx.canvas.height, pl.ok);
    o[0] += pl.dx; o[1] += pl.dy; if (pl.scale !== 1) { ux[0] *= pl.scale; ux[1] *= pl.scale; uy[0] *= pl.scale; uy[1] *= pl.scale; }
    ctx.save(); ctx.globalAlpha *= a;
    ctx.transform(ux[0] * cos + uy[0] * sin, ux[1] * cos + uy[1] * sin, -ux[0] * sin + uy[0] * cos, -ux[1] * sin + uy[1] * cos, o[0], o[1]);
    ctx.font = `${d.weight ?? 800} 1px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.lineWidth = 0.16; ctx.strokeStyle = d.stroke ?? 'rgba(0,0,0,0.55)'; ctx.strokeText(d.text, 0, 0);
    ctx.fillStyle = d.color ?? '#ffffff'; ctx.fillText(d.text, 0, 0);
    ctx.restore();
  }
}

/** polygon tint that keeps the terrain visible (multiply / overlay), optionally darkening everything outside */
export function drawTints(ctx: CanvasRenderingContext2D, proj: Proj, tints: Tint[], t: number, W: number, H: number, ringOf: (tn: Tint) => LL[][]) {
  for (const tn of tints) {
    const a = c01((t - (tn.t ?? 0)) / Math.max(0.01, tn.dur ?? 0.8)); if (a <= 0) continue;
    const rings = ringOf(tn);
    const trace = () => { ctx.beginPath(); for (const r of rings) { let first = true; for (const q of r) { const s = proj(q); if (!s) continue; if (first) { ctx.moveTo(s[0], s[1]); first = false; } else ctx.lineTo(s[0], s[1]); } ctx.closePath(); } };
    ctx.save();
    if (tn.dimOutside) { trace(); ctx.rect(W, 0, -W, H); ctx.fillStyle = `rgba(0,0,0,${tn.dimOutside * a})`; ctx.fill('evenodd'); }
    trace(); ctx.clip();
    const mode = tn.mode ?? 'multiply'; ctx.globalCompositeOperation = mode === 'normal' ? 'source-over' : mode;
    ctx.globalAlpha = (tn.alpha ?? 0.85) * a; ctx.fillStyle = tn.color; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    if (tn.edge) { ctx.save(); trace(); ctx.lineWidth = 3 * (W / 1080); ctx.strokeStyle = rgba(tn.edge, 0.9 * a); ctx.lineJoin = 'round'; ctx.stroke(); ctx.restore(); }
  }
}

function drawProp(ctx: CanvasRenderingContext2D, kind: PropKind, s: number, col: string, bob: number) {
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const fill = (c: string) => { ctx.fillStyle = c; ctx.fill(); ctx.lineWidth = s * 0.06; ctx.strokeStyle = '#fff'; ctx.stroke(); };
  if (kind === 'ship') {
    ctx.translate(0, bob * s * 0.06);
    ctx.beginPath(); ctx.moveTo(-s * 0.7, -s * 0.05); ctx.lineTo(s * 0.7, -s * 0.05); ctx.lineTo(s * 0.45, s * 0.3); ctx.lineTo(-s * 0.5, s * 0.3); ctx.closePath(); fill(col);
    ctx.beginPath(); ctx.rect(-s * 0.25, -s * 0.4, s * 0.5, s * 0.35); fill('#f4f4f4');
    ctx.beginPath(); ctx.rect(-s * 0.08, -s * 0.72, s * 0.16, s * 0.34); fill('#555');
  } else if (kind === 'plane') {
    ctx.beginPath(); ctx.moveTo(s * 0.8, 0); ctx.lineTo(-s * 0.1, -s * 0.12); ctx.lineTo(-s * 0.45, -s * 0.6); ctx.lineTo(-s * 0.6, -s * 0.55); ctx.lineTo(-s * 0.3, -s * 0.08); ctx.lineTo(-s * 0.7, -s * 0.05); ctx.lineTo(-s * 0.8, -s * 0.25); ctx.lineTo(-s * 0.9, -s * 0.2); ctx.lineTo(-s * 0.8, 0); ctx.lineTo(-s * 0.9, s * 0.2); ctx.lineTo(-s * 0.8, s * 0.25); ctx.lineTo(-s * 0.7, s * 0.05); ctx.lineTo(-s * 0.3, s * 0.08); ctx.lineTo(-s * 0.6, s * 0.55); ctx.lineTo(-s * 0.45, s * 0.6); ctx.lineTo(-s * 0.1, s * 0.12); ctx.closePath(); fill(col);
  } else if (kind === 'tree') {
    ctx.beginPath(); ctx.rect(-s * 0.08, s * 0.25, s * 0.16, s * 0.35); fill('#6b4423');
    for (const [y, w] of [[0.2, 0.55], [-0.1, 0.45], [-0.4, 0.33]] as const) { ctx.beginPath(); ctx.moveTo(0, y * s - s * 0.35); ctx.lineTo(w * s, y * s + s * 0.3); ctx.lineTo(-w * s, y * s + s * 0.3); ctx.closePath(); fill(col); }
  } else if (kind === 'star' || kind === 'burst') {
    const n = kind === 'burst' ? 12 : 5, r0 = s * (kind === 'burst' ? 0.45 : 0.4), r1 = s * 0.9;
    ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r0 : r1, a = (Math.PI * i) / n - Math.PI / 2; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); fill(col);
    if (kind === 'burst') { ctx.beginPath(); ctx.arc(0, 0, s * 0.32, 0, 7); fill('#ffe066'); }
  } else if (kind === 'house') {
    ctx.beginPath(); ctx.rect(-s * 0.5, -s * 0.1, s, s * 0.6); fill('#f4f4f4');
    ctx.beginPath(); ctx.moveTo(-s * 0.65, -s * 0.1); ctx.lineTo(0, -s * 0.7); ctx.lineTo(s * 0.65, -s * 0.1); ctx.closePath(); fill(col);
  } else { // pin / flag: teardrop
    ctx.beginPath(); ctx.arc(0, -s * 0.35, s * 0.45, Math.PI * 0.85, Math.PI * 0.15, false); ctx.lineTo(0, s * 0.55); ctx.closePath(); fill(col);
    ctx.beginPath(); ctx.arc(0, -s * 0.35, s * 0.17, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
  }
}
/** upright props anchored to a map point: pop in with overshoot, soft ground shadow, optional bobbing, label */
export function drawProps(ctx: CanvasRenderingContext2D, proj: Proj, props: Prop[], t: number, px: number, resolve: (p: LL | string) => LL, font: string) {
  for (const p of props) {
    const end = p.dur != null ? p.t + p.dur : Infinity;
    const sc = backOut((t - p.t) / 0.55) * (end === Infinity ? 1 : c01((end - t) / 0.3)); if (sc <= 0) continue;
    const xy = proj(resolve(p.at)); if (!xy) continue;
    const s = (p.size ?? 46) * px * sc;
    ctx.save(); ctx.translate(xy[0], xy[1]);
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(0, 0, s * 0.7, s * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.translate(0, -s * 0.8); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = s * 0.3;
    drawProp(ctx, p.kind, s, p.color ?? '#e8554e', p.bob === false ? 0 : Math.sin((t - p.t) * 2.6));
    ctx.restore();
    if (p.label) { ctx.save(); ctx.font = `800 ${24 * px}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 6 * px; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.globalAlpha = Math.min(1, sc); const hw = ctx.measureText(p.label).width / 2 + 8 * px, lx = Math.max(hw, Math.min(ctx.canvas.width - hw, xy[0])); ctx.strokeText(p.label, lx, xy[1] + 22 * px); ctx.fillStyle = '#fff'; ctx.fillText(p.label, lx, xy[1] + 22 * px); ctx.restore(); }
  }
}

const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** soft drifting clouds (parallax over the map). Deterministic: positions are pure functions of t. */
export function drawClouds(ctx: CanvasRenderingContext2D, W: number, H: number, c: Clouds, t: number) {
  const fromT = c.fromT ?? 0, a = (c.alpha ?? 0.35) * (c.toT ? c01((c.toT - t) / 0.8) : 1) * c01((t - fromT) / 0.8); if (a <= 0) return;
  const n = 14, sc = (c.scale ?? 1) * Math.max(W, H) * 0.22, sp = (c.speed ?? 0.02) * W, span = W * 1.4 + sc * 2;
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < n; i++) {
    const s = (c.seed ?? 1) * 31 + i * 7.13, z = 0.5 + hash(s + 3) * 1.1;
    const x = ((((hash(s) * W * 1.4 + t * sp * z) % span) + span) % span) - sc, y = hash(s + 1) * H;
    for (let k = 0; k < 5; k++) {
      const ox = (hash(s + k * 1.7) - 0.5) * sc * 0.9, oy = (hash(s + k * 2.3) - 0.5) * sc * 0.35, r = sc * (0.35 + hash(s + k) * 0.4) * z;
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); g.addColorStop(0, `rgba(255,255,255,${a * 0.55})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

const KIND_OF: Record<OsmLayer['layer'], string> = { coast: 'coast', water: 'water', buildings: 'building', roads: 'road', borders: 'border', parks: 'park' };
/** draws OSM features; buildings optionally extrude upward (sinP = camera pitch sine, mpp = metres per pixel) */
export function drawOsm(ctx: CanvasRenderingContext2D, proj: Proj, layers: OsmLayer[], t: number, px: number, sinP: number, cap = 4000) {
  for (const L of layers) {
    const a = c01((t - (L.t ?? 0)) / Math.max(0.01, L.dur ?? 0.8)); if (a <= 0 || !L.data) continue;
    const kind = KIND_OF[L.layer], col = L.color ?? (L.layer === 'buildings' ? '#f2efe6' : L.layer === 'roads' ? '#ffd166' : L.layer === 'water' ? '#2a7fb5' : L.layer === 'parks' ? '#3c9a55' : '#ffffff');
    const feats = L.data.features.filter((f) => f.properties.kind === kind).slice(0, cap);
    const ringsOf = (g: { type: string; coordinates: any }): LL[][] => g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p: LL[][]) => p[0]) : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    const scr = (r: LL[]) => { const o: [number, number][] = []; for (const q of r) { const s = proj(q); if (s) o.push(s); } return o; };
    ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (L.layer === 'roads' || L.layer === 'coast' || L.layer === 'borders') {
      const w = (L.width ?? (L.layer === 'roads' ? 2.2 : 3)) * px;
      const run = (lw: number, style: string) => { ctx.beginPath(); for (const f of feats) for (const r of ringsOf(f.geometry)) { const s = scr(r); if (s.length < 2) continue; ctx.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]); } ctx.lineWidth = lw; ctx.strokeStyle = style; ctx.stroke(); };
      if (L.glow !== false) { ctx.globalCompositeOperation = 'lighter'; run(w * 4, rgba(col, 0.10 * a * (L.alpha ?? 1))); run(w * 2, rgba(col, 0.2 * a * (L.alpha ?? 1))); ctx.globalCompositeOperation = 'source-over'; }
      run(w, rgba(col, (L.alpha ?? 0.9) * a));
    } else if (L.layer === 'buildings' && L.rise) {
      const prog = a, pitchK = 0.35 + 0.65 * sinP;
      const items = feats.map((f) => ({ f, y: Math.min(...ringsOf(f.geometry).flatMap((r) => scr(r).map((s) => s[1]))) })).sort((m, n) => m.y - n.y);
      for (const { f } of items) for (const r of ringsOf(f.geometry)) {
        const s = scr(r); if (s.length < 3) continue;
        const mid = proj(r[0]); if (!mid) continue; const mpp = metresPerPixel(proj, r[0]);
        const hm = f.properties.height ?? (f.properties.levels ? f.properties.levels * 3.2 : 9), dy = (hm / mpp) * pitchK * prog;
        ctx.fillStyle = rgba(col, 0.55 * (L.alpha ?? 1)); // walls
        for (let i = 0; i < s.length - 1; i++) { ctx.beginPath(); ctx.moveTo(s[i][0], s[i][1]); ctx.lineTo(s[i + 1][0], s[i + 1][1]); ctx.lineTo(s[i + 1][0], s[i + 1][1] - dy); ctx.lineTo(s[i][0], s[i][1] - dy); ctx.closePath(); ctx.fill(); }
        ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1] - dy) : ctx.moveTo(p[0], p[1] - dy))); ctx.closePath(); ctx.fillStyle = rgba(col, 0.95 * (L.alpha ?? 1)); ctx.fill();
      }
    } else {
      ctx.beginPath(); for (const f of feats) for (const r of ringsOf(f.geometry)) { const s = scr(r); if (s.length < 3) continue; ctx.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]); ctx.closePath(); }
      ctx.fillStyle = rgba(col, (L.alpha ?? 0.55) * a); ctx.fill();
      if (L.layer === 'buildings') { ctx.lineWidth = 1 * px; ctx.strokeStyle = rgba('#000000', 0.25 * a); ctx.stroke(); }
    }
    ctx.restore();
  }
}
