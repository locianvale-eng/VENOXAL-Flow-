/**
 * Map-space layers #2: icon/sprite layer (billboards, pop-in, moving along a path with heading, typed callouts),
 * area fills (hatched / two-colour split, clipped to land), georeferenced high-res inserts (single image or PNG sequence),
 * atmosphere finishing (vignette, film grain, sky tint). Pure functions of (spec, t, projection) -> deterministic.
 */
import { placeBox, logBox, type Box } from './layout';
import { backOut, type LL } from './mapOverlays';
import { maskEdge, poolC } from './maskOps';

type Proj = (p: LL) => [number, number] | null;
type Resolve = (p: LL | string) => LL;
const c01 = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); };
const rgba = (hex: string, a: number) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

// ---------------------------------------------------------------- specs
export interface SpriteKey { t: number; at: LL | string }
export interface Sprite {
  /** PNG/SVG file (absolute path or URL); a library id works too (`library`) */
  src?: string; file?: string; library?: string; url?: string;
  at?: LL | string;
  /** moving sprite: position keys (time in scene seconds), linearly interpolated (ease inOut between keys) */
  path?: SpriteKey[];
  t: number; dur?: number;
  /** size in px (default 90) or in metres on the ground (sizeM; scales with zoom) */
  size?: number; sizeM?: number;
  /** pop-in with overshoot, seconds (default 0.45; 0 = none) */
  pop?: number;
  /** rotate to the direction of travel (moving sprites) or a fixed angle in degrees; false = stay upright */
  heading?: boolean | number;
  /** extra rotation added to the heading, degrees (an icon that points up needs 90) */
  rotate?: number;
  label?: string; labelColor?: string;
  /** which point of the icon sits on the location (default center; 'bottom' = pin style) */
  anchor?: 'center' | 'bottom';
  /** gentle bob (px) */
  bob?: number;
}
export interface Callout { at: LL | string; title: string; value?: string; t: number; dur?: number; color?: string; accent?: string; typeCps?: number; size?: number; offset?: [number, number]; leader?: boolean }
export interface Area {
  polygon?: LL[] | LL[][]; country?: string;
  style?: 'hatch' | 'split' | 'solid' | 'cross';
  colors?: [string, string];
  /** hatch: stripe angle (deg) / spacing + line width (px). split: the dividing line angle (deg, 0 = vertical) */
  angle?: number; spacing?: number; width?: number;
  alpha?: number; t?: number; dur?: number; hold?: number; clipToLand?: boolean; edge?: string; edgeWidth?: number; edgeAlpha?: number;
  /** how it appears: grow (default, radial from the centre), wipe-left|right|up|down, fade, none */
  reveal?: 'grow' | 'fade' | 'none' | 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down';
}
export interface Insert {
  bbox: [number, number, number, number];            // [west, south, east, north] degrees
  src?: string; urls?: string[]; fps?: number;       // single image, or a resolved PNG sequence
  t?: number; dur?: number; loop?: boolean;
  /** zoom range over which the insert fades in (0 at z0 -> 1 at z1), fades out again above fadeOut if given */
  /** zoom range over which the insert fades in; default [0,0.1] = always visible (E2: was [14,16]) */
  fadeZoom?: [number, number]; fadeOut?: [number, number];
  /** soft edge as a fraction of the image (default 0.10); water fades 3x wider */
  feather?: number;
  /** colour-match the insert's water to the satellite sea below (default true) */
  matchWater?: boolean; alpha?: number;
}
export interface Atmosphere { vignette?: number; grain?: number; sky?: { top?: string; strength?: number }; haze?: number; grade?: { warm?: number } }
export interface SpriteSpec { sprites?: Sprite[]; callouts?: Callout[]; areas?: Area[]; inserts?: Insert[]; atmosphere?: Atmosphere }

// ---------------------------------------------------------------- image cache
const imgs = new Map<string, HTMLImageElement>();
export function imageFor(url: string): HTMLImageElement | null {
  let im = imgs.get(url);
  if (!im) { im = new Image(); im.src = url; imgs.set(url, im); }
  return im.complete && im.naturalWidth ? im : null;
}
async function load(url: string): Promise<HTMLImageElement> {
  let im = imgs.get(url); if (!im) { im = new Image(); im.src = url; imgs.set(url, im); }
  await im.decode().catch(() => { throw new Error(`geo: image failed to load: ${url}`); });
  return im;
}
const insertUrls = (ins: Insert): string[] => (ins.urls?.length ? ins.urls : ins.src ? [ins.src] : []);
/** preload sprite icons and the first frame of every insert (sequence frames are fetched lazily by geoFrameReady) */
export async function prepareSprites(spec: SpriteSpec): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const s of spec.sprites ?? []) { const u = s.url ?? s.src; if (!u) throw new Error('geo sprite needs src/file/library'); jobs.push(load(u)); }
  for (const ins of spec.inserts ?? []) { const u = insertUrls(ins); if (!u.length) throw new Error('geo insert needs src or a frame sequence'); jobs.push(load(u[0]).then(() => prepared(u[0], ins))); }
  await Promise.all(jobs);
}
const keep: string[] = [];
/** make sure the sequence frame needed at scene time t is decoded before the (synchronous) draw; keeps only the last few */
export async function geoFrameReady(spec: SpriteSpec, t: number): Promise<void> {
  for (const ins of spec.inserts ?? []) {
    const urls = insertUrls(ins); if (urls.length < 2) continue;
    const u = urls[seqIndex(ins, t, urls.length)]; if (!u) continue;
    await load(u); prepared(u, ins); if (!keep.includes(u)) { keep.push(u); while (keep.length > 8) { const old = keep.shift()!; imgs.delete(old); prep.delete(old); } }
  }
}
const seqIndex = (ins: Insert, t: number, n: number) => { const f = Math.floor(Math.max(0, t - (ins.t ?? 0)) * (ins.fps ?? 30)); return ins.loop ? f % n : Math.min(n - 1, f); };

// ---------------------------------------------------------------- sprites
function spritePos(s: Sprite, t: number, resolve: Resolve): LL {
  if (!s.path?.length) return resolve(s.at ?? [0, 0]);
  const ks = [...s.path].sort((a, b) => a.t - b.t);
  if (t <= ks[0].t) return resolve(ks[0].at);
  for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) {
    const a = resolve(ks[i - 1].at), b = resolve(ks[i].at), u = smooth((t - ks[i - 1].t) / Math.max(1e-6, ks[i].t - ks[i - 1].t));
    let dx = b[0] - a[0]; if (dx > 180) dx -= 360; if (dx < -180) dx += 360;
    return [a[0] + dx * u, a[1] + (b[1] - a[1]) * u];
  }
  return resolve(ks[ks.length - 1].at);
}
export function drawSprites(ctx: CanvasRenderingContext2D, proj: Proj, sprites: Sprite[], t: number, px: number, resolve: Resolve, mpp: (at: LL) => number, font: string, placed: Box[] = []) {
  for (const s of sprites) {
    const end = s.dur != null ? s.t + s.dur : Infinity;
    if (t < s.t || t > end + 0.35) continue;
    const popD = s.pop ?? 0.45, a = popD > 0 ? backOut((t - s.t) / popD) : 1, fade = end === Infinity ? 1 : c01((end + 0.3 - t) / 0.3);
    const pos = spritePos(s, t, resolve), xy = proj(pos); if (!xy) continue;
    const im = imageFor(s.url ?? s.src ?? ''); if (!im) continue;
    const sz = s.sizeM ? s.sizeM / Math.max(1e-6, mpp(pos)) : (s.size ?? 90) * px;
    const w = sz, h = sz * (im.naturalHeight / im.naturalWidth);
    let ang = 0;
    if (typeof s.heading === 'number') ang = (s.heading * Math.PI) / 180;
    else if (s.heading && s.path?.length) { const b = proj(spritePos(s, t + 0.05, resolve)), a0 = proj(spritePos(s, t - 0.05, resolve)); if (b && a0 && Math.hypot(b[0] - a0[0], b[1] - a0[1]) > 1e-3) ang = Math.atan2(b[1] - a0[1], b[0] - a0[0]); }
    ang += ((s.rotate ?? 0) * Math.PI) / 180;
    const bob = s.bob ? Math.sin(t * 3 + pos[0]) * s.bob * px : 0;
    ctx.save(); ctx.globalAlpha *= c01(a) * fade; ctx.translate(xy[0], xy[1] + bob); ctx.rotate(ang);
    const sc = Math.max(0, a); ctx.scale(sc, sc);
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 10 * px; ctx.shadowOffsetY = 3 * px;
    ctx.drawImage(im, -w / 2, s.anchor === 'bottom' ? -h : -h / 2, w, h);
    ctx.restore();
    if (s.label) {
      let size = 26 * px; ctx.save(); ctx.globalAlpha *= c01(a) * fade; ctx.font = `800 ${size}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      let ty = xy[1] + (s.anchor === 'bottom' ? 6 * px : h / 2 + 6 * px), lx = xy[0];
      // E3: the label moves (or shrinks) away from the caption band, pins and other texts
      const lw = ctx.measureText(s.label).width, pl = placeBox({ x: lx - lw / 2, y: ty, w: lw, h: size * 1.1 }, placed, ctx.canvas.width, ctx.canvas.height);
      lx += pl.dx; ty += pl.dy; if (pl.scale !== 1) { size *= pl.scale; ctx.font = `800 ${size}px ${font}`; }
      logBox(t, 'sprite-label', s.label, { x: lx - lw * pl.scale / 2, y: ty, w: lw * pl.scale, h: size * 1.1 }, ctx.canvas.width, ctx.canvas.height, pl.ok);
      ctx.lineWidth = size * 0.28; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(s.label, lx, ty); ctx.fillStyle = s.labelColor ?? '#fff'; ctx.fillText(s.label, lx, ty); ctx.restore();
    }
  }
}

/** typed callouts: a card with a title and a big value that types itself out, anchored to a point */
export function drawCallouts(ctx: CanvasRenderingContext2D, proj: Proj, list: Callout[], t: number, px: number, resolve: Resolve, font: string, placed: { x: number; y: number; w: number; h: number }[] = []) {
  for (const c of list) {
    const end = c.dur != null ? c.t + c.dur : Infinity;
    if (t < c.t || t > end + 0.3) continue;
    const xy = proj(resolve(c.at)); if (!xy) continue;
    const a = smooth((t - c.t) / 0.25) * (end === Infinity ? 1 : c01((end + 0.3 - t) / 0.3)), size = (c.size ?? 30) * px, cps = c.typeCps ?? 28;
    const n = Math.floor(Math.max(0, t - c.t - 0.15) * cps), title = c.title.slice(0, n), val = c.value ? c.value.slice(0, Math.max(0, n - c.title.length)) : '';
    ctx.save(); ctx.globalAlpha *= a;
    ctx.font = `700 ${size * 0.8}px ${font}`; const wt = ctx.measureText(c.title).width;
    ctx.font = `800 ${size * 1.35}px ${font}`; const wv = c.value ? ctx.measureText(c.value).width : 0;
    const padX = size * 0.7, padY = size * 0.5, bw = Math.max(wt, wv) + padX * 2, bh = padY * 2 + size * 0.95 + (c.value ? size * 1.5 : 0);
    // default: above the point; if that covers a label/pin pill or the caption band, try right, left, below, higher (first free spot wins)
    const W_ = ctx.canvas.width, H_ = ctx.canvas.height, g = 40 * px;
    const offs: [number, number][] = c.offset ? [c.offset] : [[0, -(bh + g)], [bw / 2 + g, -bh / 2], [-(bw / 2 + g), -bh / 2], [0, g], [0, -(bh + g * 3)], [bw / 2 + g, -(bh + g)], [-(bw / 2 + g), -(bh + g)]];
    const fit = ([ox, oy]: [number, number]) => { const x = Math.max(10 * px, Math.min(W_ - bw - 10 * px, xy[0] + ox - bw / 2)), y = Math.max(10 * px, Math.min(H_ - bh - 10 * px, xy[1] + oy)); return { x, y, w: bw, h: bh }; };
    const hit = (b: { x: number; y: number; w: number; h: number }) => placed.some((r) => b.x < r.x + r.w && r.x < b.x + b.w && b.y < r.y + r.h && r.y < b.y + b.h);
    let box = fit(offs[0]);
    for (const o of offs) { const b = fit(o); if (!hit(b)) { box = b; break; } }
    const bx = box.x, by = box.y; if (end === Infinity || t <= end) placed.push(box);
    if (c.leader !== false) { ctx.strokeStyle = rgba(c.accent ?? '#ffd60a', 0.9); ctx.lineWidth = 3 * px; ctx.beginPath(); ctx.moveTo(xy[0], xy[1]); ctx.lineTo(Math.max(bx, Math.min(bx + bw, xy[0])), Math.max(by, Math.min(by + bh, xy[1]))); ctx.stroke(); ctx.fillStyle = c.accent ?? '#ffd60a'; ctx.beginPath(); ctx.arc(xy[0], xy[1], 7 * px, 0, 7); ctx.fill(); }
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 16 * px; ctx.shadowOffsetY = 4 * px;
    ctx.fillStyle = c.color ?? 'rgba(10,18,28,0.88)'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, size * 0.5); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.fillStyle = c.accent ?? '#ffd60a'; ctx.beginPath(); ctx.roundRect(bx, by, size * 0.22, bh, size * 0.5); ctx.fill();
    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.font = `700 ${size * 0.8}px ${font}`; ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillText(title, bx + padX, by + padY);
    if (c.value) { ctx.font = `800 ${size * 1.35}px ${font}`; ctx.fillStyle = '#fff'; ctx.fillText(val + (n > c.title.length && val.length < c.value.length && Math.floor(t * 3) % 2 ? '▌' : ''), bx + padX, by + padY + size * 0.95); }
    ctx.restore();
  }
}

// ---------------------------------------------------------------- areas (hatch / split)
/** stripes (and optional cross-stripes) drawn straight onto the already-clipped layer: no tiled pattern, so no seams */
function stripes(lc: CanvasRenderingContext2D, a: Area, k: number, W: number, H: number) {
  // defaults tuned at 1080 px wide: thin lines (~3 px) every ~18 px, so the satellite texture shows through
  const sp = Math.max(4, (a.spacing ?? 18) * k), R = Math.hypot(W, H);
  if (a.colors?.[1] && a.colors[1] !== 'rgba(255,255,255,0)') { lc.fillStyle = a.colors[1]; lc.fillRect(0, 0, W, H); }
  lc.strokeStyle = a.colors?.[0] ?? '#ff3b30'; lc.lineWidth = Math.max(1, (a.width ?? 3) * k); lc.lineCap = 'butt';
  const pass = (ang: number) => { lc.save(); lc.translate(W / 2, H / 2); lc.rotate(ang); lc.beginPath(); for (let y = -R; y <= R; y += sp) { lc.moveTo(-R, y); lc.lineTo(R, y); } lc.stroke(); lc.restore(); };
  const ang = ((a.angle ?? 45) * Math.PI) / 180; pass(ang); if (a.style === 'cross') pass(ang + Math.PI / 2);
}
let areaC: HTMLCanvasElement | null = null;
let edgeC: HTMLCanvasElement | null = null;
/** areas: hatch/cross/split/solid fill of a polygon, clipped to the real land (tile land mask) by default, a thin edge along the
 *  CLIPPED shape (so it follows the coast, not the polygon over the sea), and a grow (radial from the centre) or wipe reveal. */
export function drawAreas(ctx: CanvasRenderingContext2D, proj: Proj, areas: Area[], t: number, px: number, W: number, H: number, rings: (a: Area) => LL[][], landMask: HTMLCanvasElement | null) {
  const k = W / 1080;
  for (const a of areas) {
    const t0 = a.t ?? 0, dur = a.dur ?? 0.8; const u = c01((t - t0) / Math.max(0.01, dur)); let al = a.reveal === 'fade' ? smooth(u) : 1; if (a.hold != null) al *= c01((t0 + dur + a.hold - t) / 0.4 + 0);
    if (u <= 0 || al <= 0) continue;
    if (!areaC) areaC = document.createElement('canvas'); if (areaC.width !== W || areaC.height !== H) { areaC.width = W; areaC.height = H; }
    const lc = areaC.getContext('2d')!; lc.clearRect(0, 0, W, H);
    lc.beginPath();
    for (const ring of rings(a)) { let first = true; for (const p of ring) { const q = proj(p); if (!q) continue; if (first) { lc.moveTo(q[0], q[1]); first = false; } else lc.lineTo(q[0], q[1]); } lc.closePath(); }
    // 1. shape mask = polygon (∩ land)
    lc.fillStyle = '#fff'; lc.fill('evenodd');
    const clip = landMask && (a.clipToLand ?? true);
    if (clip) { lc.globalCompositeOperation = 'destination-in'; lc.drawImage(landMask!, 0, 0); lc.globalCompositeOperation = 'source-over'; }
    // 2. edge of the clipped shape (before the pattern replaces the white)
    const ew = (a.edgeWidth ?? 2) * k;
    let edge: HTMLCanvasElement | null = null;
    if (a.edge && ew > 0) {
      const e = maskEdge(areaC, ew, 'areaEdge');
      if (!edgeC) edgeC = document.createElement('canvas'); if (edgeC.width !== W || edgeC.height !== H) { edgeC.width = W; edgeC.height = H; }
      const ec = edgeC.getContext('2d')!; ec.globalCompositeOperation = 'copy'; ec.drawImage(e, 0, 0); ec.globalCompositeOperation = 'source-in'; ec.fillStyle = a.edge; ec.fillRect(0, 0, W, H); ec.globalCompositeOperation = 'source-over';
      edge = edgeC;
    }
    // 3. pattern inside the shape
    const pc = poolC('areaPat', W, H), style = a.style ?? 'hatch';
    if (style === 'solid') { pc.fillStyle = rgba(a.colors?.[0] ?? '#ff3b30', 1); pc.fillRect(0, 0, W, H); }
    else if (style === 'split') {
      const ang = ((a.angle ?? 0) * Math.PI) / 180, b = bbox(rings(a), proj), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, R = Math.hypot(W, H);
      pc.save(); pc.translate(cx, cy); pc.rotate(ang);
      pc.fillStyle = a.colors?.[0] ?? '#ff3b30'; pc.fillRect(-R, -R, R, 2 * R); pc.fillStyle = a.colors?.[1] ?? '#1e6ef2'; pc.fillRect(0, -R, R, 2 * R); pc.restore();
    } else stripes(pc, a, k, W, H);
    lc.globalCompositeOperation = 'source-in'; lc.drawImage(pc.canvas, 0, 0);
    lc.globalCompositeOperation = 'source-over';
    lc.save(); lc.globalAlpha = a.alpha ?? 0.35; lc.globalCompositeOperation = 'copy'; lc.drawImage(areaC, 0, 0); lc.restore();
    if (edge) { lc.save(); lc.globalAlpha = a.edgeAlpha ?? 0.9; lc.drawImage(edge, 0, 0); lc.restore(); }
    // 4. reveal: grow (radial from the polygon centre, soft front) or wipe (left/right/up/down)
    const rv = a.reveal ?? 'grow';
    if (u < 1 && (rv === 'grow' || rv.startsWith('wipe'))) {
      const b = bbox(rings(a), proj), x0 = Math.max(0, b[0]), y0 = Math.max(0, b[1]), x1 = Math.min(W, b[2]), y1 = Math.min(H, b[3]);
      const e = smooth(u), soft = 60 * k;
      let g: CanvasGradient;
      if (rv === 'grow') {
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, R = Math.hypot(x1 - x0, y1 - y0) / 2 + soft, r = e * R;
        g = lc.createRadialGradient(cx, cy, Math.max(0, r - soft), cx, cy, Math.max(1, r));
      } else {
        const d = rv.slice(5) || 'left', horiz = d === 'left' || d === 'right', rev = d === 'right' || d === 'down';
        const len = horiz ? x1 - x0 : y1 - y0, pos = e * (len + soft);
        const sx = horiz ? (rev ? x1 - pos : x0 + pos) : 0, sy = horiz ? 0 : (rev ? y1 - pos : y0 + pos), dx = horiz ? (rev ? soft : -soft) : 0, dy = horiz ? 0 : (rev ? soft : -soft);
        g = lc.createLinearGradient(sx + dx, sy + dy, sx, sy);
      }
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      lc.globalCompositeOperation = 'destination-in'; lc.fillStyle = g; lc.fillRect(0, 0, W, H); lc.globalCompositeOperation = 'source-over';
    }
    ctx.save(); ctx.globalAlpha *= al; ctx.drawImage(areaC, 0, 0); ctx.restore();
  }
}
function bbox(rs: LL[][], proj: Proj): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rs) for (const p of r) { const q = proj(p); if (!q) continue; x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  return [x0, y0, x1, y1];
}

// ---------------------------------------------------------------- inserts (georeferenced high-res images)
interface Prep { base: HTMLCanvasElement; mask: HTMLCanvasElement; water: HTMLCanvasElement; meanWater: [number, number, number] | null }
const prep = new Map<string, Prep>();
/** one-off per image: opaque colour, a grey "alpha" mask (soft edge, 3x wider over water) and a grey water mask + mean water colour.
 *  Colour and masks are warped separately and combined per pixel, so triangle seams never double-blend semi-transparent edges. */
function prepared(url: string, ins: Insert): Prep | null {
  const hit = prep.get(url); if (hit) return hit;
  const im = imageFor(url); if (!im) return null;
  const k = Math.min(1, 2048 / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(2, Math.round(im.naturalWidth * k)), h = Math.max(2, Math.round(im.naturalHeight * k));
  const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const base = mk(), mask = mk(), water = mk();
  const bc = base.getContext('2d', { willReadFrequently: true })!; bc.drawImage(im, 0, 0, w, h);
  const id = bc.getImageData(0, 0, w, h), d = id.data, md = new Uint8ClampedArray(d.length), wd = new Uint8ClampedArray(d.length), f = ins.feather ?? 0.1;
  let sr = 0, sg = 0, sb = 0, sn = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, l = 0.299 * r + 0.587 * g + 0.114 * b;
    const ws = smooth((b - Math.max(r, g * 0.92) + 0.02) / 0.07) * (1 - smooth((l - 0.26) / 0.19));
    const edge = Math.min(x + 0.5, w - x - 0.5, y + 0.5, h - y - 0.5) / Math.max(w, h);
    const a = smooth(edge / (f * (1 + 2 * ws))) * (d[i + 3] / 255);
    md[i] = md[i + 1] = md[i + 2] = Math.round(a * 255); md[i + 3] = 255;
    wd[i] = wd[i + 1] = wd[i + 2] = Math.round(ws * a * 255); wd[i + 3] = 255;
    d[i + 3] = 255;
    if (ws > 0.6 && a > 0.9) { sr += r; sg += g; sb += b; sn++; }
  }
  bc.putImageData(id, 0, 0);
  mask.getContext('2d')!.putImageData(new ImageData(md, w, h), 0, 0); water.getContext('2d')!.putImageData(new ImageData(wd, w, h), 0, 0);
  const p: Prep = { base, mask, water, meanWater: sn > 50 ? [sr / sn, sg / sn, sb / sn] : null };
  prep.set(url, p); return p;
}
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));
const unmerc = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

/** draws `src` (canvas) over the lon/lat bbox, projected through `proj`, as a grid of affine-warped triangles */
function warp(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, bbox: Insert['bbox'], proj: Proj, N = 14) {
  const [w, s, e, n] = bbox, my0 = merc(s), my1 = merc(n), W = src.width, H = src.height;
  const P: ([number, number] | null)[][] = [];
  for (let j = 0; j <= N; j++) { P[j] = []; for (let i = 0; i <= N; i++) P[j][i] = proj([w + ((e - w) * i) / N, unmerc(my1 + ((my0 - my1) * j) / N)]); }
  const tri = (a: number[], b: number[], c: number[], ua: number[], ub: number[], uc: number[]) => {
    const det = (ub[0] - ua[0]) * (uc[1] - ua[1]) - (uc[0] - ua[0]) * (ub[1] - ua[1]); if (Math.abs(det) < 1e-9) return;
    const m11 = ((b[0] - a[0]) * (uc[1] - ua[1]) - (c[0] - a[0]) * (ub[1] - ua[1])) / det, m12 = ((c[0] - a[0]) * (ub[0] - ua[0]) - (b[0] - a[0]) * (uc[0] - ua[0])) / det;
    const m21 = ((b[1] - a[1]) * (uc[1] - ua[1]) - (c[1] - a[1]) * (ub[1] - ua[1])) / det, m22 = ((c[1] - a[1]) * (ub[0] - ua[0]) - (b[1] - a[1]) * (uc[0] - ua[0])) / det;
    ctx.save();
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, g = (p: number[]) => [cx + (p[0] - cx) * 1.012 + (p[0] > cx ? 0.4 : -0.4), cy + (p[1] - cy) * 1.012 + (p[1] > cy ? 0.4 : -0.4)];
    const A = g(a), B = g(b), C = g(c); ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.lineTo(C[0], C[1]); ctx.closePath(); ctx.clip();
    ctx.setTransform(m11, m21, m12, m22, a[0] - m11 * ua[0] - m12 * ua[1], a[1] - m21 * ua[0] - m22 * ua[1]);
    ctx.drawImage(src, 0, 0); ctx.restore();
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p00 = P[j][i], p10 = P[j][i + 1], p01 = P[j + 1][i], p11 = P[j + 1][i + 1]; if (!p00 || !p10 || !p01 || !p11) continue;
    const u0 = (i / N) * W, u1 = ((i + 1) / N) * W, v0 = (j / N) * H, v1 = ((j + 1) / N) * H;
    tri(p00, p10, p11, [u0, v0], [u1, v0], [u1, v1]); tri(p00, p11, p01, [u0, v0], [u1, v1], [u0, v1]);
  }
}
let insC: HTMLCanvasElement | null = null, insM: HTMLCanvasElement | null = null, insW: HTMLCanvasElement | null = null;
export function drawInserts(ctx: CanvasRenderingContext2D, proj: Proj, inserts: Insert[], t: number, zoom: number, W: number, H: number) {
  for (const ins of inserts) {
    const t0 = ins.t ?? 0; if (t < t0 || (ins.dur != null && t > t0 + ins.dur)) continue;
    const [z0, z1] = ins.fadeZoom ?? [0, 0.1]; let a = smooth((zoom - z0) / Math.max(0.05, z1 - z0));
    if (ins.fadeOut) a *= 1 - smooth((zoom - ins.fadeOut[0]) / Math.max(0.05, ins.fadeOut[1] - ins.fadeOut[0]));
    a *= ins.alpha ?? 1; if (a <= 0.003) continue;
    const urls = insertUrls(ins), url = urls[urls.length > 1 ? seqIndex(ins, t, urls.length) : 0], pr = url ? prepared(url, ins) : null; if (!pr) continue;
    if (!insC) { insC = document.createElement('canvas'); insM = document.createElement('canvas'); insW = document.createElement('canvas'); }
    for (const c of [insC, insM!, insW!]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const c1 = insC.getContext('2d', { willReadFrequently: true })!, c2 = insM!.getContext('2d', { willReadFrequently: true })!, c3 = insW!.getContext('2d', { willReadFrequently: true })!;
    c1.setTransform(1, 0, 0, 1, 0, 0); c1.clearRect(0, 0, W, H); warp(c1, pr.base, ins.bbox, proj);
    for (const [c, src] of [[c2, pr.mask], [c3, pr.water]] as const) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'lighten'; warp(c, src, ins.bbox, proj); c.globalCompositeOperation = 'source-over'; }
    // target = sea colour of the satellite just under the insert's border (sampled before the insert is drawn)
    let tr = -1, tg = 0, tb = 0;
    if (ins.matchWater !== false && pr.meanWater) {
      const [w, s, e, n] = ins.bbox, probes: LL[] = [[w, s], [e, s], [w, n], [e, n], [(w + e) / 2, s], [(w + e) / 2, n], [w, (s + n) / 2], [e, (s + n) / 2]];
      let r = 0, g = 0, b = 0, k = 0;
      for (const p of probes) { const q = proj(p); if (!q || q[0] < 3 || q[1] < 3 || q[0] > W - 4 || q[1] > H - 4) continue; const d = ctx.getImageData(Math.round(q[0]) - 1, Math.round(q[1]) - 1, 3, 3).data; let pr0 = 0, pg = 0, pb = 0; for (let i = 0; i < 36; i += 4) { pr0 += d[i]; pg += d[i + 1]; pb += d[i + 2]; } pr0 /= 9 * 255; pg /= 9 * 255; pb /= 9 * 255; if (pb > pr0 + 0.04 && pb >= pg * 0.9) { r += pr0; g += pg; b += pb; k++; } }
      if (k) { tr = (r / k) * 255; tg = (g / k) * 255; tb = (b / k) * 255; }
    }
    const A = c1.getImageData(0, 0, W, H), M = c2.getImageData(0, 0, W, H).data, Wd = tr >= 0 ? c3.getImageData(0, 0, W, H).data : null, D = A.data;
    for (let i = 0; i < D.length; i += 4) {
      const al = M[i]; if (al === 0) { D[i + 3] = 0; continue; }
      if (Wd) { const wm = (Wd[i] / Math.max(1, al)) * 0.95; if (wm > 0) { D[i] += (tr - D[i]) * wm; D[i + 1] += (tg - D[i + 1]) * wm; D[i + 2] += (tb - D[i + 2]) * wm; } }  // water -> satellite sea colour
      D[i + 3] = al;
    }
    c1.putImageData(A, 0, 0);
    ctx.save(); ctx.globalAlpha *= a; ctx.drawImage(insC, 0, 0); ctx.restore();
  }
}

// ---------------------------------------------------------------- atmosphere finishing
let grainC: HTMLCanvasElement | null = null;
function grainTile(): HTMLCanvasElement {
  if (grainC) return grainC;
  grainC = document.createElement('canvas'); grainC.width = grainC.height = 256;
  const g = grainC.getContext('2d')!, id = g.createImageData(256, 256); let s = 1234567;                    // fixed-seed LCG: identical every run
  for (let i = 0; i < id.data.length; i += 4) { s = (s * 1664525 + 1013904223) >>> 0; const v = (s >>> 24); id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
  g.putImageData(id, 0, 0); return grainC;
}
export function drawAtmosphere(ctx: CanvasRenderingContext2D, at: Atmosphere, t: number, W: number, H: number, pitchSin: number) {
  ctx.save();
  if (at.sky && pitchSin > 0.05) {                                  // tilted views: a soft sky tint at the far (top) edge
    const k = (at.sky.strength ?? 0.5) * Math.min(1, pitchSin * 1.4), g = ctx.createLinearGradient(0, 0, 0, H * 0.45);
    g.addColorStop(0, rgba(at.sky.top ?? '#9ec3e6', k)); g.addColorStop(1, rgba(at.sky.top ?? '#9ec3e6', 0)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (at.grade?.warm) { ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = rgba('#ffb066', at.grade.warm); ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'; }
  if (at.vignette) { const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.55); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${at.vignette})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
  if (at.grain) {
    const tile = grainTile(), fr = Math.floor(t * 24), ox = (fr * 97) % 256, oy = (fr * 53) % 256;
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = at.grain;
    const pat = ctx.createPattern(tile, 'repeat')!; ctx.translate(-ox, -oy); ctx.fillStyle = pat; ctx.fillRect(ox, oy, W, H);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- image sequences as clips (PNG with alpha from Blender, or converted ProRes 4444)
export interface SeqSpec { urls: string[]; fps: number; loop?: boolean }
export const seqFrame = (sp: SeqSpec, t: number) => { const f = Math.floor(Math.max(0, t) * sp.fps); return sp.loop === false ? Math.min(sp.urls.length - 1, f) : f % sp.urls.length; };
/** decode the frame needed at source time t (called before the synchronous draw); keeps a small window in memory */
const seqKeep: string[] = [];
export async function seqFrameReady(sp: SeqSpec, t: number): Promise<void> {
  const u = sp.urls[seqFrame(sp, t)]; if (!u) return;
  await load(u); if (!seqKeep.includes(u)) { seqKeep.push(u); while (seqKeep.length > 10) imgs.delete(seqKeep.shift()!); }
}
