/**
 * Overlay graphics layer (asset kind "procedural-fx"): photo cards / picture-in-picture, arrows, circles, underlines, boxes,
 * spotlight. Times are scene-local seconds; positions are % of the frame (x to the right, y down). Deterministic.
 */
import { imageFor } from './mapSprites';
import { drawCutout, type FxCutout } from './cutouts';
import { drawPin3d, type FxPin3d } from './pin3d';
import { drawTrack, type FxTrack, type TrackVideo } from './trackFx';

type P = [number, number];
interface Timed { t?: number; dur?: number; fade?: number }
export interface FxCard extends Timed {
  type: 'card'; src?: string; urls?: string[]; fps?: number; at: P; w?: number; tilt?: number; anim?: 'pop' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down';
  caption?: string; border?: number; radius?: number; shadow?: number; borderColor?: string; captionColor?: string; captionBg?: string;
  /** leader arrow from the card to a point (% of frame) */ pointTo?: P; arrowColor?: string; url?: string;
}
export interface FxShape extends Timed { type: 'arrow' | 'circle' | 'underline' | 'box'; from?: P; to?: P; at?: P; r?: number; w?: number; rect?: [number, number, number, number]; color?: string; width?: number; glow?: number; draw?: number }
export interface FxSpot extends Timed {
  type: 'spotlight'; at?: P; r?: number; keys?: { t: number; at: P; r?: number }[]; polygon?: P[]; feather?: number; dim?: number; desat?: number; pulse?: boolean; ringColor?: string;
}
export interface FxLogo extends Timed { type: 'logo'; src?: string; url?: string; position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; size?: number; opacity?: number; margin?: number }
export interface FxBanner extends Timed { type: 'banner'; text: string; sub?: string; bg?: string; color?: string; accent?: string; font?: string }
/** outline of a title: up to 1 = part of the letter height, more = pixels on a 1080 px wide picture */
export const strokePx = (w: number | undefined, fontPx: number, k: number) => (w === undefined ? 0.14 * fontPx : w <= 1 ? w * fontPx : w * k);
export interface FxTitle extends Timed { type: 'title'; text: string; at?: P; size?: number; color?: string; stroke?: string; strokeWidth?: number; glow?: string; font?: string; align?: 'left' | 'center' | 'right'; maxWidth?: number; lineHeight?: number; bg?: string }
export type FxItem = FxCard | FxShape | FxSpot | FxLogo | FxBanner | FxTitle | FxTrack | FxCutout | FxPin3d;
export interface FxSpec { items: FxItem[]; /** the video that "track" items hold on to */ video?: TrackVideo }

const imgs = new Map<string, HTMLImageElement>();
async function load(url: string) { let im = imgs.get(url); if (!im) { im = new Image(); im.src = url; imgs.set(url, im); } await im.decode().catch(() => { throw new Error(`fx: image failed to load: ${url}`); }); }
export async function prepareFx(spec: FxSpec): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const it of spec.items ?? []) if (it.type === 'logo') { const u = (it as FxLogo).url ?? (it as FxLogo).src; if (u) jobs.push(load(u)); } else if (it.type === 'track') { const u = it.url ?? it.src; if (u) jobs.push(load(u)); } else if (it.type === 'card') { const c = it as FxCard; for (const u of c.urls ?? (c.url ?? c.src ? [(c.url ?? c.src) as string] : [])) jobs.push(load(u)); }
  await Promise.all(jobs);
}

const easeOutBack = (x: number) => { const c1 = 1.9, c3 = c1 + 1, t = Math.max(0, Math.min(1, x)); return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const outC = (x: number) => 1 - (1 - Math.max(0, Math.min(1, x))) ** 3;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function life(it: Timed, t: number, sceneDur: number): { p: number; a: number } | null {
  const t0 = it.t ?? 0, end = it.dur ? t0 + it.dur : sceneDur + 10, fade = it.fade ?? 0.25;
  if (t < t0 || t > end) return null;
  return { p: t - t0, a: Math.min(1, (end - t) / Math.max(0.01, fade)) };
}

function drawArrow(ctx: CanvasRenderingContext2D, a: [number, number], b: [number, number], prog: number, color: string, width: number, glow: number) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); if (len < 2) return;
  const bodyP = clamp01(prog / 0.8), headP = clamp01((prog - 0.75) / 0.25), ux = dx / len, uy = dy / len;
  const end: [number, number] = [a[0] + ux * len * bodyP, a[1] + uy * len * bodyP];
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  // slightly curved shaft
  const nx = -uy, ny = ux, bend = len * 0.08;
  ctx.beginPath(); ctx.moveTo(a[0], a[1]);
  const steps = 24; for (let i = 1; i <= steps * bodyP; i++) { const s = i / steps, o = Math.sin(Math.PI * s) * bend; ctx.lineTo(a[0] + ux * len * s + nx * o, a[1] + uy * len * s + ny * o); }
  ctx.stroke();
  if (headP > 0) {
    const hs = Math.max(14, width * 4.2) * headP, tx = b[0], ty = b[1], ang = Math.atan2(dy, dx);
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - Math.cos(ang - 0.45) * hs, ty - Math.sin(ang - 0.45) * hs); ctx.lineTo(tx - Math.cos(ang + 0.45) * hs, ty - Math.sin(ang + 0.45) * hs); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

let spotCanvas: HTMLCanvasElement | null = null;
function drawSpot(ctx: CanvasRenderingContext2D, s: FxSpot, t: number, W: number, H: number, alpha: number) {
  let at = s.at ?? [50, 50], r = s.r ?? 18;
  if (s.keys?.length) {
    const ks = [...s.keys].sort((a, b) => a.t - b.t);
    if (t <= ks[0].t) { at = ks[0].at; r = ks[0].r ?? r; }
    else if (t >= ks.at(-1)!.t) { at = ks.at(-1)!.at; r = ks.at(-1)!.r ?? r; }
    else for (let i = 1; i < ks.length; i++) if (t <= ks[i].t) { const p = (t - ks[i - 1].t) / (ks[i].t - ks[i - 1].t), e = p * p * (3 - 2 * p); at = [lerp(ks[i - 1].at[0], ks[i].at[0], e), lerp(ks[i - 1].at[1], ks[i].at[1], e)]; r = lerp(ks[i - 1].r ?? r, ks[i].r ?? r, e); break; }
  }
  const pulse = s.pulse ? 1 + 0.05 * Math.sin(t * 6) : 1, cx = (at[0] / 100) * W, cy = (at[1] / 100) * H, rad = (r / 100) * W * pulse, feather = Math.max(1, (s.feather ?? 0.35) * rad);
  if (!spotCanvas) spotCanvas = document.createElement('canvas');
  if (spotCanvas.width !== W || spotCanvas.height !== H) { spotCanvas.width = W; spotCanvas.height = H; }
  const d = spotCanvas.getContext('2d')!; d.setTransform(1, 0, 0, 1, 0, 0); d.globalCompositeOperation = 'source-over'; d.globalAlpha = 1; d.clearRect(0, 0, W, H);
  d.filter = `grayscale(${s.desat ?? 0.85}) brightness(${1 - (s.dim ?? 0.6)})`; d.drawImage(ctx.canvas, 0, 0); d.filter = 'none';
  d.globalCompositeOperation = 'destination-out';
  if (s.polygon?.length) {
    d.filter = `blur(${feather * 0.5}px)`; d.beginPath(); s.polygon.forEach(([x, y], i) => (i ? d.lineTo((x / 100) * W, (y / 100) * H) : d.moveTo((x / 100) * W, (y / 100) * H))); d.closePath(); d.fill(); d.filter = 'none';
  } else {
    const g = d.createRadialGradient(cx, cy, Math.max(0, rad - feather), cx, cy, rad + feather * 0.2);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); d.fillStyle = g; d.fillRect(0, 0, W, H);
  }
  ctx.save(); ctx.globalAlpha *= alpha; ctx.drawImage(spotCanvas, 0, 0); ctx.restore();
  if (s.ringColor !== undefined || s.pulse) {
    ctx.save(); ctx.globalAlpha *= alpha; ctx.strokeStyle = s.ringColor ?? 'rgba(255,255,255,0.9)'; ctx.lineWidth = Math.max(2, W * 0.004);
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.stroke();
    if (s.pulse) { const k = (t * 1.2) % 1; ctx.globalAlpha *= (1 - k) * 0.7; ctx.beginPath(); ctx.arc(cx, cy, rad * (1 + 0.35 * k), 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }
}

function drawCard(ctx: CanvasRenderingContext2D, c: FxCard, p: number, W: number, H: number, alpha: number) {
  const urls = c.urls ?? ((c.url ?? c.src) ? [(c.url ?? c.src) as string] : []); if (!urls.length) return;
  const idx = urls.length > 1 ? Math.min(urls.length - 1, Math.floor(p * (c.fps ?? 24) + 0.4137)) : 0, im = imageFor(urls[idx]); if (!im) return;
  const cw = ((c.w ?? 56) / 100) * W, ar = im.naturalHeight / im.naturalWidth, ch = cw * ar, bw = c.border ?? Math.round(W * 0.012), radius = c.radius ?? Math.round(W * 0.022);
  const capH = c.caption ? Math.round(W * 0.075) : 0, totalW = cw + bw * 2, totalH = ch + bw * 2 + capH;
  const anim = c.anim ?? 'pop', e = anim === 'pop' ? easeOutBack(p / 0.45) : outC(p / 0.45);
  let cx = (c.at[0] / 100) * W, cy = (c.at[1] / 100) * H, sc = 1, off = [0, 0];
  if (anim === 'pop') sc = Math.max(0.001, e);
  else { const d = 1 - e, k = anim === 'slide-left' ? [-1, 0] : anim === 'slide-right' ? [1, 0] : anim === 'slide-up' ? [0, -1] : [0, 1]; off = [k[0] * d * W * 0.8, k[1] * d * H * 0.6]; }
  const tilt = ((c.tilt ?? -3) * Math.PI) / 180 * (anim === 'pop' ? Math.min(1, e) : 1);
  cx += off[0]; cy += off[1];
  // leader arrow (behind the card edge, drawn on after the card has popped)
  if (c.pointTo) {
    const to: [number, number] = [(c.pointTo[0] / 100) * W, (c.pointTo[1] / 100) * H], from: [number, number] = [cx, cy], dx = to[0] - cx, dy = to[1] - cy, L = Math.hypot(dx, dy) || 1;
    const edge = Math.min(totalW / 2 / Math.max(1e-3, Math.abs(dx / L)), totalH / 2 / Math.max(1e-3, Math.abs(dy / L))) * 1.02, startPt: [number, number] = [from[0] + (dx / L) * edge, from[1] + (dy / L) * edge];
    ctx.save(); ctx.globalAlpha *= alpha; drawArrow(ctx, startPt, to, clamp01((p - 0.35) / 0.5), c.arrowColor ?? '#FFD60A', Math.max(4, W * 0.006), 10); ctx.restore();
  }
  ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(cx, cy); ctx.rotate(tilt); ctx.scale(sc, sc);
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = (c.shadow ?? 1) * W * 0.04; ctx.shadowOffsetY = (c.shadow ?? 1) * W * 0.012;
  ctx.fillStyle = c.borderColor ?? '#fff'; ctx.beginPath(); ctx.roundRect(-totalW / 2, -totalH / 2, totalW, totalH, radius + bw * 0.4); ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.save(); ctx.beginPath(); ctx.roundRect(-cw / 2, -totalH / 2 + bw, cw, ch, radius); ctx.clip(); ctx.drawImage(im, -cw / 2, -totalH / 2 + bw, cw, ch); ctx.restore();
  if (c.caption) {
    ctx.fillStyle = c.captionBg ?? 'rgba(0,0,0,0)'; const fs = capH * 0.55; ctx.font = `800 ${fs}px Montserrat, "Noto Sans Devanagari", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = c.captionColor ?? '#111'; ctx.fillText(c.caption, 0, totalH / 2 - capH / 2 - bw * 0.2, cw);
  }
  ctx.restore();
}

export function renderFx(ctx: CanvasRenderingContext2D, W: number, H: number, spec: FxSpec, t: number, sceneDur = 1e9): void {
  for (const it of spec.items ?? []) {
    const lf = life(it, t, sceneDur); if (!lf) continue;
    const { p, a: a0 } = lf, a = it.type === 'banner' ? 1 : a0;
    if (it.type === 'cutout') { drawCutout(ctx, it, p, a, W, H); continue; }
    if (it.type === 'track') { if (spec.video) drawTrack(ctx, it, spec.video, t, p, a, W, H); continue; }
    if (it.type === 'pin3d') { drawPin3d(ctx, it, t, p, a, W, H); continue; }
    if (it.type === 'card') { drawCard(ctx, it, p, W, H, a); continue; }
    if (it.type === 'logo') {
      const im = imageFor(((it as FxLogo).url ?? (it as FxLogo).src) as string); if (!im) continue;
      const l = it as FxLogo, w = ((l.size ?? 20) / 100) * W, h = w * (im.naturalHeight / im.naturalWidth), m = ((l.margin ?? 4) / 100) * W, pos = l.position ?? 'top-left';
      const x = pos.endsWith('left') ? m : W - m - w, y = pos.startsWith('top') ? Math.max(m, H * (H > W ? 0.115 : 0.04)) : H - m - h;
      ctx.save(); ctx.globalAlpha *= (l.opacity ?? 0.85) * a; ctx.drawImage(im, x, y, w, h); ctx.restore(); continue;
    }
    if (it.type === 'banner') {
      const b = it as FxBanner, out = clamp01((it.dur ?? 1) - p) < 0.35 ? clamp01((it.dur ?? 1) - p) / 0.35 : 1, e = outC(p / 0.5);
      ctx.save(); ctx.globalAlpha *= out; ctx.fillStyle = b.bg ?? '#0B1B2B'; ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = b.color ?? '#fff';
      // portrait: keep the text inside the Shorts safe area (x 5-86 %, clear of the right button rail) -> centre 45.5 %, max 74 % wide
      const port = H > W, cx = port ? W * 0.455 : W / 2, maxW = port ? W * 0.74 : W * 0.9, font = (w: number, s: number) => `${w} ${s}px ${b.font ?? 'Montserrat'}, "Noto Sans Devanagari", sans-serif`;
      ctx.font = font(800, W * 0.1); const fs = W * 0.1 * Math.min(1, maxW / Math.max(1, ctx.measureText(b.text).width));
      ctx.font = font(800, fs); ctx.fillText(b.text, cx, H * 0.46 + (1 - e) * H * 0.04);
      if (b.sub) { ctx.fillStyle = b.accent ?? '#FFD60A'; ctx.font = font(700, W * 0.05); const ss = W * 0.05 * Math.min(1, maxW / Math.max(1, ctx.measureText(b.sub).width)); ctx.font = font(700, ss); ctx.fillText(b.sub, cx, H * 0.46 + fs * 0.9 + (1 - e) * H * 0.04); }
      ctx.fillStyle = b.accent ?? '#FFD60A'; ctx.fillRect(cx - W * 0.12 * e, H * 0.46 + fs * 0.45, W * 0.24 * e, Math.max(3, W * 0.006));
      ctx.restore(); continue;
    }
    if (it.type === 'title') {
      const ti = it as FxTitle, fs0 = ((ti.size ?? 11) / 100) * W, lines = ti.text.split('\n'), font = `${800} {S}px ${ti.font ?? 'Montserrat'}, "Noto Sans Devanagari", sans-serif`;
      ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = ti.align ?? 'center'; ctx.font = font.replace('{S}', String(fs0));
      const maxW = ((ti.maxWidth ?? 88) / 100) * W, wide = Math.max(...lines.map((l) => ctx.measureText(l).width)), fs = fs0 * Math.min(1, maxW / Math.max(1, wide));
      ctx.font = font.replace('{S}', String(fs)); const lh = fs * (ti.lineHeight ?? 1.12), cx = ((ti.at?.[0] ?? 50) / 100) * W, cy = ((ti.at?.[1] ?? 30) / 100) * H, y0 = cy - ((lines.length - 1) * lh) / 2;
      ctx.globalAlpha *= a; ctx.lineJoin = 'round';
      lines.forEach((l, i) => {
        const y = y0 + i * lh;
        if (ti.glow) { ctx.shadowColor = ti.glow; ctx.shadowBlur = fs * 0.35; }
        ctx.lineWidth = strokePx(ti.strokeWidth, fs, Math.min(W, H) / 1080); ctx.strokeStyle = ti.stroke ?? '#000'; ctx.strokeText(l, cx, y); ctx.shadowBlur = 0;
        ctx.fillStyle = ti.color ?? '#fff'; ctx.fillText(l, cx, y);
      });
      ctx.restore(); continue;
    }
    if (it.type === 'spotlight') { drawSpot(ctx, it, t, W, H, a * clamp01(p / 0.3)); continue; }
    const s = it as FxShape, color = s.color ?? '#FFD60A', lw = s.width ?? Math.max(4, W * 0.007), prog = clamp01(p / (s.draw ?? 0.55)), pt = (q: P): [number, number] => [(q[0] / 100) * W, (q[1] / 100) * H];
    ctx.save(); ctx.globalAlpha *= a; ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; if (s.glow !== 0) { ctx.shadowColor = color; ctx.shadowBlur = s.glow ?? 12; }
    const e = outC(prog);
    if (s.type === 'arrow' && s.from && s.to) { drawArrow(ctx, pt(s.from), pt(s.to), e, color, lw, s.glow ?? 12); }
    else if (s.type === 'circle' && s.at) { const [x, y] = pt(s.at), r = ((s.r ?? 8) / 100) * W; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.92, -0.25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * e * 1.04); ctx.stroke(); }
    else if (s.type === 'underline' && s.at) { const [x, y] = pt(s.at), w = ((s.w ?? 30) / 100) * W; ctx.beginPath(); ctx.moveTo(x - w / 2, y + 2); ctx.quadraticCurveTo(x, y - lw * 0.8, x - w / 2 + w * e, y + 1 - lw * 0.3 * e); ctx.stroke(); }
    else if (s.type === 'box' && s.rect) { const [x, y, w, h] = [s.rect[0] / 100 * W, s.rect[1] / 100 * H, s.rect[2] / 100 * W, s.rect[3] / 100 * H], per = 2 * (w + h); ctx.setLineDash([per * e, per]); ctx.lineCap = 'butt'; ctx.beginPath(); ctx.roundRect(x, y, w, h, lw); ctx.stroke(); }
    ctx.restore();
  }
}
