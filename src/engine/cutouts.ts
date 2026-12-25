/**
 * Cut-outs (scripts/lib/cutout.py) on a picture: a shadow on the ground, colours that match the place, words that can pass behind.
 * Everything is worked out from the frame itself, so the result is the same however the video is split up for rendering.
 */
import { aliveThing, puff, seedOfText, sway } from './scenes/alive';
import { imageFor, seqFrame } from './mapSprites';

const c01 = (x: number) => Math.max(0, Math.min(1, x)), back = (x: number) => { const t = c01(x) - 1; return 1 + 2.7 * t ** 3 + 1.7 * t ** 2; }, outC = (x: number) => 1 - (1 - c01(x)) ** 3;
export interface FxCutout {
  type: 'cutout'; t?: number; dur?: number; fade?: number; files?: string[]; urls?: string[]; fps: number; w: number; hpx: number; /** cut off by the edge of its own picture: left, right, bottom */ cut?: boolean[];
  /** where it stands, % of the frame */ at?: [number, number]; /** height, % of the frame */ h?: number; loop?: boolean; anim?: 'rise' | 'pop' | 'left' | 'right' | 'fade' | 'none';
  behind?: string; behindColor?: string; behindFont?: string; behindAt?: [number, number]; shadow?: number | boolean; match?: number | boolean; flip?: boolean; opacity?: number; /** moves a little, dust when it lands (scenes/alive.ts) */ alive?: unknown;
}
type RGB = [number, number, number];
const lum = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
/** how much each colour of the thing is turned down so that it fits its surroundings; 0 = not at all */
export function matchGain(thing: RGB, place: RGB, k: number): RGB {
  const a = Math.max(8, lum(thing)), b = Math.max(8, lum(place)), l = Math.max(0.62, Math.min(1.12, Math.sqrt(b / a))), g = place.map((c) => (1 + ((c + 12) / (b + 12) - 1) * 0.55) * l), top = Math.max(1, ...g);
  return g.map((x) => 1 + (Math.max(0.45, x / top) - 1) * k) as RGB;
}
let mini: CanvasRenderingContext2D | null = null, box: HTMLCanvasElement | null = null, dark: HTMLCanvasElement | null = null; const means = new Map<string, RGB>();
const small = () => (mini ??= Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true })!);
/** mean colour of a part of a picture, weighted by what can be seen of it */
function mean(pic: CanvasImageSource, x: number, y: number, w: number, h: number): RGB {
  const c = small(); c.clearRect(0, 0, 8, 8); c.imageSmoothingQuality = 'high'; c.drawImage(pic, x, y, w, h, 0, 0, 8, 8); const d = c.getImageData(0, 0, 8, 8).data, s = [0, 0, 0, 1e-3]; for (let i = 0; i < d.length; i += 4) { for (let j = 0; j < 3; j++) s[j] += d[i + j] * d[i + 3]; s[3] += d[i + 3]; } return [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
}
const sized = (c: HTMLCanvasElement | null, w: number, h: number) => { c ??= document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const share = (v: number | boolean | undefined, d: number) => (v === true || v === undefined ? d : v === false ? 0 : Number(v));

/** the thing with its foot at (x, y), `h` pixels high */
export function standCutout(ctx: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, h: number, o: { key: string; shadow?: number | boolean; match?: number | boolean; flip?: boolean; cut?: boolean[]; /** shadow on the ground per pixel of height */ sun?: [number, number]; lift?: number }) {
  const w = (h * im.naturalWidth) / im.naturalHeight, W = ctx.canvas.width, H = ctx.canvas.height, k = share(o.match, 0.75), sh = o.cut?.[2] ? 0 : share(o.shadow, 0.5), lift = o.lift ?? 0; if (w < 2 || h < 2) return;
  let pic: CanvasImageSource = im, flip = o.flip ? -1 : 1;
  if (k > 0) {
    // the surroundings: the ground at the feet and what is behind
    const bx = Math.max(0, Math.min(W - 4, x - w * 0.9)), by = Math.max(0, Math.min(H - 4, y - h * 0.8)), bw = Math.min(W - bx, w * 1.8), bh = Math.min(H - by, h), at = mean(ctx.canvas, bx, by, Math.max(4, bw), Math.max(4, bh));
    let own = means.get(o.key); if (!own) means.set(o.key, (own = mean(im, 0, 0, im.naturalWidth, im.naturalHeight)));
    const g = matchGain(own, at, k), c = (box = sized(box, w, h)), b = c.getContext('2d')!; b.imageSmoothingQuality = 'high'; b.drawImage(im, 0, 0, c.width, c.height); b.globalCompositeOperation = 'multiply'; b.fillStyle = `rgb(${g.map((v) => Math.round(v * 255)).join(',')})`; b.fillRect(0, 0, c.width, c.height); b.globalCompositeOperation = 'destination-in'; b.drawImage(im, 0, 0, c.width, c.height); pic = c;
  }
  if (sh > 0) {
    const q = 0.25, d = (dark = sized(dark, w * q, h * q)), b = d.getContext('2d')!, [sx, sy] = o.sun ?? [0.55, -0.2]; b.drawImage(im, 0, 0, d.width, d.height); b.globalCompositeOperation = 'source-in'; b.fillStyle = '#000'; b.fillRect(0, 0, d.width, d.height);
    ctx.save(); ctx.globalAlpha *= sh; ctx.filter = `blur(${Math.max(1, h * 0.012)}px)`; ctx.transform(flip, 0, -sx, -sy, x + lift * sx, y + lift * sy); ctx.drawImage(d, -w / 2, -h, w, h); ctx.restore();
    ctx.save(); ctx.globalAlpha *= sh * Math.max(0, 1 - lift / (h * 0.5)); ctx.translate(x, y - h * 0.008); ctx.scale(1, 0.13); const r = w * 0.52, gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(0.6, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.fillRect(-r, -r, r * 2, r * 2); ctx.restore();
  }
  ctx.save(); ctx.imageSmoothingQuality = 'high'; ctx.translate(x, y - lift); ctx.scale(flip, 1); ctx.drawImage(pic, -w / 2, -h, w, h); ctx.restore();
}

export const cutoutFrame = (o: { urls?: string[]; fps?: number; loop?: boolean }, p: number) => { const u = o.urls ?? []; return u.length < 2 || !o.fps ? u[0] : u[seqFrame({ urls: u, fps: o.fps, loop: o.loop !== false }, Math.max(0, p))]; };
export function drawCutout(ctx: CanvasRenderingContext2D, it: FxCutout, p: number, alpha: number, W: number, H: number) {
  const u = cutoutFrame(it, p), im = u ? imageFor(u) : null; if (!im) return;
  const h = ((it.h ?? 45) / 100) * H, cutLow = !!it.cut?.[2], at = it.at ?? [50, cutLow ? 100 : 88], x = (at[0] / 100) * W, y = (at[1] / 100) * H, anim = it.anim ?? 'rise', e = back(p / 0.5), w = (h * im.naturalWidth) / im.naturalHeight;
  if (it.behind) {   // words behind it, as wide as the frame allows, their middle covered by the thing
    const ls = it.behind.split('\n'), f = (s: number) => `900 ${s}px ${it.behindFont ?? 'Montserrat'}, "Noto Sans Devanagari", sans-serif`, a = outC((p - 0.12) / 0.4); ctx.save(); ctx.globalAlpha *= alpha * a; ctx.font = f(100); const fs = Math.min((W * 0.9 * 100) / Math.max(...ls.map((l) => ctx.measureText(l).width)), H * 0.2), [bx, by] = it.behindAt ?? [50, ((y - h) / H) * 100 - 1];
    ctx.font = f(fs); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = it.behindColor ?? '#fff'; ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = fs * 0.12; ls.forEach((l, i) => ctx.fillText(l, (bx / 100) * W, (by / 100) * H + (i - (ls.length - 1) / 2) * fs * 1.02 + (1 - a) * fs * 0.35)); ctx.restore();
  }
  let dx = 0, lift = 0, k = 1; if (anim === 'left') dx = -(1 - e) * (x + w); else if (anim === 'right') dx = (1 - e) * (W - x + w); else if (anim === 'pop') k = Math.max(0.02, e); else if (anim === 'rise') { if (cutLow) lift = -(1 - e) * h * 0.6; else k = 0.75 + 0.25 * e; }
  ctx.save(); ctx.globalAlpha *= alpha * (it.opacity ?? 1) * (anim === 'none' ? 1 : c01(p / (anim === 'fade' ? 0.4 : 0.15))); if (cutLow && y < H) { ctx.beginPath(); ctx.rect(0, 0, W, y); ctx.clip(); }
  const live = aliveThing(it.alive, seedOfText(it.urls?.[0]?.split('/').pop() ?? '')), m = live && sway(p, live.seed, live.sway * c01(p / 0.8)); if (m) { ctx.translate(x, y); ctx.rotate(m.rot); ctx.scale(m.sx, m.sy); ctx.translate(-x, -y); }
  standCutout(ctx, im, x + dx, y - Math.min(0, lift), h * k, { key: (it.urls ?? [''])[0], shadow: it.shadow, match: it.match, flip: it.flip, cut: it.cut, lift: Math.max(0, lift) }); ctx.restore(); if (live?.dust && !cutLow && anim !== 'fade' && anim !== 'none') { ctx.save(); ctx.globalAlpha *= alpha; puff(ctx, x, y, h * 0.4, p - 0.22, false, live.seed); ctx.restore(); }
}
