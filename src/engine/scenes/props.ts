/**
 * Things around the map: a hanging portrait banner, a scroll that unrolls (year or words), and a table with candles on which the map lies.
 * Two sets that never mix, like the stickers: cloth, gold and parchment for old looks, bright and white-edged for the others.
 * Everything is a pure function of time.
 */
import { c01, font, lerp, mix, outBack, rnd, rr, smooth, type Box, type Look } from './kit';
import type { Sticker, StickerSet } from './stickers';
type C = CanvasRenderingContext2D;

const fit = (ctx: C, s: string, size: number, w: number, weight: number, family: string) => { ctx.font = font(size, weight, family); const m = ctx.measureText(s).width; if (m > w) { size *= w / m; ctx.font = font(size, weight, family); } return size; };

// ---------------------------------------------------------------- banner
export interface BannerDraw { name: string; sub?: string; color: string; set: StickerSet; look: Look; u: number; /** x of the middle, y of the rod */ x: number; y: number; size: number; /** seconds since it came; since it goes (below 0 = stays) */ t: number; gone: number; seed: number }
/** cloth on a rod that drops in from above, swings out and then only breathes; gives the box it takes */
export function drawBanner(ctx: C, s: Sticker | undefined, o: BannerDraw): Box {
  const { u, set, look } = o, old = set === 'knowledgia', w = 270 * u * o.size, h = 430 * u * o.size, k = outBack(o.t / 0.6, 1.1) * (1 - smooth(o.gone / 0.3)), y0 = lerp(-h * 1.25, o.y, k), swing = Math.sin(o.t * 5.2) * 0.075 * Math.exp(-o.t * 1.5) + Math.sin(o.t * 1.5 + o.seed) * 0.011;
  const box = { x: o.x - w / 2, y: y0, w, h }; if (o.t <= 0 || k <= 0.001) return box;
  const gold = old ? '#c99a3c' : '#ffffff', c = o.color, dark = mix(c, '#000000', 0.45);
  ctx.save(); ctx.translate(o.x, y0 - 200 * u); ctx.rotate(swing); ctx.translate(0, 200 * u);
  // cords up to the edge of the picture
  ctx.strokeStyle = old ? '#5a3b1c' : 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5 * u; ctx.beginPath(); for (const q of [-1, 1]) { ctx.moveTo(q * w * 0.47, 0); ctx.lineTo(q * w * 0.2, -y0 - 60 * u); } ctx.stroke();
  // the lower edge moves in a slow wave
  const wave = (x: number) => Math.sin(x * 3.1 + o.t * 2.1 + o.seed) * 5 * u * (0.4 + Math.exp(-o.t)), cloth = (g: number) => { const W = w / 2 - g, H = h - g; ctx.beginPath(); ctx.moveTo(-W, g); ctx.lineTo(W, g); ctx.lineTo(W + wave(1) * 0.4, H * 0.86); ctx.quadraticCurveTo(W * 0.5, H * 0.9 + wave(0.5), wave(0) * 0.4, H); ctx.quadraticCurveTo(-W * 0.5, H * 0.9 + wave(-0.5), -W + wave(-1) * 0.4, H * 0.86); ctx.closePath(); };
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 26 * u; ctx.shadowOffsetX = 9 * u; ctx.shadowOffsetY = 14 * u; cloth(0); ctx.fillStyle = gold; ctx.fill(); ctx.restore();
  const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0); for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, mix(c, i % 2 ? '#ffffff' : '#000000', (i % 2 ? 0.1 : old ? 0.22 : 0.08) * (0.7 + 0.3 * Math.sin(o.t * 1.3 + i)))); cloth(9 * u); ctx.fillStyle = g; ctx.fill();
  if (old) { cloth(17 * u); ctx.strokeStyle = 'rgba(255,222,140,0.55)'; ctx.lineWidth = 2.5 * u; ctx.stroke(); }
  // rod
  const rod = ctx.createLinearGradient(0, -11 * u, 0, 13 * u); for (const [q, x] of (old ? [[0, '#8a5a2b'], [0.4, '#b98149'], [1, '#3a210d']] : [[0, '#ffffff'], [0.5, '#e6edf5'], [1, '#a9b7c6']]) as [number, string][]) rod.addColorStop(q, x); ctx.fillStyle = rod; rr(ctx, -w * 0.56, -11 * u, w * 1.12, 24 * u, 12 * u); ctx.fill(); ctx.fillStyle = old ? '#d9ab4c' : c; for (const q of [-1, 1]) { ctx.beginPath(); ctx.arc(q * w * 0.575, u, 17 * u, 0, 7); ctx.fill(); }
  // portrait in a round frame
  const R = w * 0.375, cy = w * 0.52; ctx.beginPath(); ctx.arc(0, cy, R + 9 * u, 0, 7); ctx.fillStyle = old ? '#d9ab4c' : '#ffffff'; ctx.fill(); ctx.beginPath(); ctx.arc(0, cy, R, 0, 7); const bg = ctx.createRadialGradient(-R * 0.3, cy - R * 0.4, 0, 0, cy, R * 1.2); bg.addColorStop(0, old ? '#e9d7aa' : '#dff1ff'); bg.addColorStop(1, old ? '#a98a55' : '#7fb8e8'); ctx.fillStyle = bg; ctx.fill();
  if (s) { ctx.save(); ctx.beginPath(); ctx.arc(0, cy, R, 0, 7); ctx.clip(); if (s.photo) { const iw = s.photo.naturalWidth, ih = s.photo.naturalHeight, f = (2 * R) / Math.min(iw, ih); ctx.drawImage(s.photo, (-iw * f) / 2, ih > iw ? cy - R - (ih * f - 2 * R) * 0.25 : cy - R, iw * f, ih * f); if (old) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(214,176,112,0.4)'; ctx.fillRect(-R, cy - R, 2 * R, 2 * R); } } else { const z = R * 1.62, m = Math.max(1, s.ratio); ctx.drawImage(s.pic, (-z * s.ratio) / m / 2, cy - z / m / 2, (z * s.ratio) / m, z / m); } ctx.restore(); }
  // name
  const ny = cy + R + (o.sub ? 48 : 58) * u * o.size, family = old ? look.display : look.display; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const words = o.name.split(' '), two = o.name.length > 13 && words.length > 1, cutAt = two ? words.reduce((b, _, i) => (i && Math.abs(words.slice(0, i).join(' ').length - o.name.length / 2) < Math.abs(words.slice(0, b).join(' ').length - o.name.length / 2) ? i : b), 1) : 0, rows = two ? [words.slice(0, cutAt).join(' '), words.slice(cutAt).join(' ')] : [o.name], z = Math.min(...rows.map((x) => fit(ctx, x, 40 * u * o.size, w * 0.84, 800, family)));
  ctx.font = font(z, 800, family); ctx.lineJoin = 'round'; rows.forEach((x, i) => { const yy = ny + (i - (rows.length - 1) / 2) * z * 1.08; ctx.strokeStyle = dark; ctx.lineWidth = z * 0.14; ctx.strokeText(x, 0, yy); ctx.fillStyle = old ? '#fff3d4' : '#ffffff'; ctx.fillText(x, 0, yy); });
  if (o.sub) { const q = fit(ctx, o.sub, 26 * u * o.size, w * 0.7, 700, look.body); ctx.fillStyle = old ? '#ffe2a0' : '#ffffff'; ctx.fillText(o.sub, 0, ny + (rows.length * z) / 2 + q * 0.95); }
  ctx.restore(); return box;
}

// ---------------------------------------------------------------- scroll
export interface ScrollDraw { text: string; set: StickerSet; look: Look; u: number; x: number; y: number; size: number; t: number; gone: number; /** room to the sides */ max: number; /** the widest text it will show, so that a running year does not shake it */ widest?: string }
/** parchment that unrolls to both sides; bright looks get a glossy ribbon */
export function drawScroll(ctx: C, o: ScrollDraw): Box {
  const { u, look } = o, old = o.set === 'knowledgia', k = smooth(o.t / 0.7) * (1 - smooth(o.gone / 0.35)), z = fit(ctx, o.widest ?? o.text, 88 * u * o.size, o.max - 130 * u, 800, look.display), tw = ctx.measureText(o.widest ?? o.text).width, w = (tw + 90 * u) * k, h = z * 1.5, box = { x: o.x - w / 2 - 30 * u, y: o.y - h / 2, w: w + 60 * u, h }; if (k <= 0.004) return box;
  ctx.save(); ctx.translate(o.x, o.y); ctx.globalAlpha *= c01(k * 5);
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 22 * u; ctx.shadowOffsetY = 10 * u; const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  if (old) { g.addColorStop(0, '#d9bf86'); g.addColorStop(0.18, '#f0dfb4'); g.addColorStop(0.8, '#ead4a0'); g.addColorStop(1, '#c4a263'); ctx.fillStyle = g; ctx.beginPath(); const n = 24; for (let i = 0; i <= n; i++) ctx.lineTo(-w / 2 + (w * i) / n, -h * 0.42 + (rnd(i + 3) - 0.5) * 5 * u); for (let i = n; i >= 0; i--) ctx.lineTo(-w / 2 + (w * i) / n, h * 0.42 + (rnd(i + 70) - 0.5) * 5 * u); ctx.closePath(); ctx.fill(); }
  else { g.addColorStop(0, mix(look.accent2, '#ffffff', 0.25)); g.addColorStop(0.5, look.accent2); g.addColorStop(1, mix(look.accent2, '#000000', 0.25)); ctx.fillStyle = '#ffffff'; rr(ctx, -w / 2 - 14 * u, -h * 0.46, w + 28 * u, h * 0.92, 26 * u); ctx.fill(); ctx.shadowColor = 'transparent'; ctx.fillStyle = g; rr(ctx, -w / 2 - 6 * u, -h * 0.46 + 8 * u, w + 12 * u, h * 0.92 - 16 * u, 19 * u); ctx.fill(); }
  ctx.restore();
  if (old) for (let i = 0; i < 9; i++) { ctx.fillStyle = `rgba(120,80,30,${0.05 + rnd(i) * 0.06})`; ctx.beginPath(); ctx.ellipse((rnd(i + 11) - 0.5) * w * 0.9, (rnd(i + 21) - 0.5) * h * 0.6, (10 + rnd(i + 31) * 26) * u, (5 + rnd(i + 41) * 10) * u, rnd(i) * 3, 0, 7); ctx.fill(); }
  ctx.save(); ctx.beginPath(); ctx.rect(-w / 2, -h, w, 2 * h); ctx.clip(); ctx.font = font(z, 800, look.display); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = old ? '#4a2a10' : '#ffffff'; ctx.fillText(o.text, 0, z * 0.04); ctx.restore();
  if (old) for (const q of [-1, 1]) { const r = lerp(24, 15, k) * u, x = (q * w) / 2, s = ctx.createLinearGradient(x - r, 0, x + r, 0); s.addColorStop(0, '#a8844a'); s.addColorStop(0.35, '#f7e8c2'); s.addColorStop(1, '#8a6832'); ctx.fillStyle = '#5a3716'; rr(ctx, x - r * 0.5, -h * 0.58, r, h * 1.16, r * 0.4); ctx.fill(); ctx.fillStyle = s; rr(ctx, x - r, -h * 0.5, 2 * r, h, r * 0.6); ctx.fill(); ctx.fillStyle = '#c99a3c'; for (const e of [-1, 1]) { ctx.beginPath(); ctx.arc(x, e * h * 0.6, r * 0.62, 0, 7); ctx.fill(); } }
  ctx.restore(); return box;
}

// ---------------------------------------------------------------- table
let wood: { key: string; c: HTMLCanvasElement } | null = null;
function woodOf(W: number, H: number, old: boolean): HTMLCanvasElement {
  const key = `${W}x${H}${old}`; if (wood?.key === key) return wood.c; const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!, u = Math.min(W, H) / 1080, tone = old ? ['#4a2b14', '#2a1608', '#7b4d26'] : ['#c58a4e', '#8e5b2c', '#e9bd83'];
  // planks run away from the viewer and meet far above the picture
  const n = Math.ceil(W / (190 * u)) + 6, far = -H * 1.1, at = (i: number, y: number) => W / 2 + (i - n / 2) * 190 * u * ((y - far) / (H - far)) * 1.15; x.fillStyle = tone[1]; x.fillRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { x.save(); x.beginPath(); x.moveTo(at(i, 0) + 1.5 * u, 0); x.lineTo(at(i + 1, 0) - 1.5 * u, 0); x.lineTo(at(i + 1, H) - 2.5 * u, H); x.lineTo(at(i, H) + 2.5 * u, H); x.closePath(); x.fillStyle = mix(tone[0], rnd(i) > 0.5 ? tone[2] : tone[1], rnd(i + 9) * 0.4); x.fill(); x.clip();
    for (let j = 0; j < 26; j++) { const q = rnd(i * 41 + j), b = (rnd(i * 7 + j * 3) - 0.5) * 0.12; x.strokeStyle = j % 3 ? tone[1] : tone[2]; x.globalAlpha = 0.1 + rnd(j + i * 13) * 0.22; x.lineWidth = (1 + rnd(j * 5 + i) * 3.5) * u; x.beginPath(); for (let y = 0; y <= H; y += H / 14) { const p = c01(q + Math.sin(y / (240 * u) + i * 2 + j * 0.4) * 0.03 + b * (y / H)); x.lineTo(lerp(at(i, y), at(i + 1, y), p), y); } x.stroke(); } x.restore(); }
  wood = { key, c }; return c;
}
/** where the sheet lies: the part of the map picture that is on it, and its four sides on the table */
export function sheetOn(W: number, H: number) { const tall = H > W, sy = tall ? H * 0.07 : 0, sh = tall ? H * 0.78 : H * 0.94, low = tall ? W * 0.97 : W * 0.8, high = low * 0.86, top = tall ? H * 0.15 : H * 0.07, h = ((low + high) / 2 / W) * sh * 0.95; return { sy, sh, low, high, top, h }; }
function candle(ctx: C, x: number, y: number, s: number, t: number, seed: number) {
  const f = 1 + 0.1 * Math.sin(t * 11 + seed) + 0.07 * Math.sin(t * 17.3 + seed * 2), lean = Math.sin(t * 3.1 + seed) * 0.1; ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(s * 0.1, s * 0.04, s * 0.62, s * 0.2, 0, 0, 7); ctx.fill();
  const plate = ctx.createLinearGradient(-s * 0.5, 0, s * 0.5, 0); plate.addColorStop(0, '#5f4218'); plate.addColorStop(0.35, '#e6bf62'); plate.addColorStop(1, '#6d4b1b'); ctx.fillStyle = plate; ctx.beginPath(); ctx.ellipse(0, 0, s * 0.5, s * 0.16, 0, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(40,22,6,0.55)'; ctx.beginPath(); ctx.ellipse(0, -s * 0.02, s * 0.38, s * 0.1, 0, 0, 7); ctx.fill();
  const wax = ctx.createLinearGradient(-s * 0.2, 0, s * 0.2, 0); wax.addColorStop(0, '#bfa77a'); wax.addColorStop(0.4, '#fff4d8'); wax.addColorStop(1, '#b39467'); ctx.fillStyle = wax; ctx.beginPath(); ctx.moveTo(-s * 0.19, -s * 0.02); ctx.lineTo(-s * 0.18, -s * 0.95); ctx.ellipse(0, -s * 0.95, s * 0.18, s * 0.055, 0, Math.PI, 0); ctx.lineTo(s * 0.19, -s * 0.02); ctx.ellipse(0, -s * 0.02, s * 0.19, s * 0.06, 0, 0, Math.PI); ctx.fill(); ctx.beginPath(); ctx.roundRect(-s * 0.2, -s * 0.96, s * 0.08, s * 0.34, s * 0.04); ctx.roundRect(s * 0.08, -s * 0.96, s * 0.07, s * 0.22, s * 0.035); ctx.fill();
  ctx.strokeStyle = '#2a1a0c'; ctx.lineWidth = s * 0.03; ctx.beginPath(); ctx.moveTo(0, -s * 0.95); ctx.lineTo(0, -s * 1.05); ctx.stroke();
  ctx.translate(0, -s * 1.02); ctx.globalCompositeOperation = 'lighter'; const halo = ctx.createRadialGradient(0, -s * 0.15, 0, 0, -s * 0.15, s * 2.6 * f); halo.addColorStop(0, 'rgba(255,180,80,0.5)'); halo.addColorStop(0.3, 'rgba(255,140,50,0.16)'); halo.addColorStop(1, 'rgba(255,120,30,0)'); ctx.fillStyle = halo; ctx.fillRect(-s * 3, -s * 3, s * 6, s * 6); ctx.globalCompositeOperation = 'source-over';
  for (const [r, col] of [[1, '#ff9a2e'], [0.68, '#ffd35c'], [0.36, '#fffbe8']] as [number, string][]) { const q = s * 0.13 * r, l = s * 0.44 * r * f; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(lean * l, -l); ctx.bezierCurveTo(q * 1.1 + lean * l * 0.5, -l * 0.5, q * 1.3, 0, 0, s * 0.03); ctx.bezierCurveTo(-q * 1.3, 0, -q * 1.1 + lean * l * 0.5, -l * 0.5, lean * l, -l); ctx.fill(); } ctx.restore();
}
/** lays the finished map picture on a table */
export function layOnTable(ctx: C, map: HTMLCanvasElement, W: number, H: number, t: number, set: StickerSet, /** a title stands at the top: no candles there */ title = false): void {
  const u = Math.min(W, H) / 1080, old = set === 'knowledgia', q = sheetOn(W, H), cx = W / 2, rows = Math.ceil(q.h), kx = map.width / W, edge = 16 * u, flick = 1 + 0.025 * Math.sin(t * 9) + 0.02 * Math.sin(t * 13.7);
  ctx.save(); ctx.drawImage(woodOf(W, H, old), 0, 0);
  const side = (g: number) => { ctx.beginPath(); ctx.moveTo(cx - q.high / 2 - g, q.top - g * 0.7); ctx.lineTo(cx + q.high / 2 + g, q.top - g * 0.7); ctx.lineTo(cx + q.low / 2 + g, q.top + q.h + g); ctx.lineTo(cx - q.low / 2 - g, q.top + q.h + g); ctx.closePath(); };
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 40 * u; ctx.shadowOffsetX = 8 * u; ctx.shadowOffsetY = 20 * u; side(edge); ctx.fillStyle = old ? '#dcc593' : '#ffffff'; ctx.fill(); ctx.restore();
  if (old) { side(edge * 0.55); ctx.strokeStyle = '#8f6c38'; ctx.lineWidth = 2.4 * u; ctx.stroke(); }
  // row by row: narrow at the back, wide in front, as the eye sees a sheet on a table
  const a = q.high, b = q.low; for (let i = 0; i < rows; i++) { const f = i / rows, w = lerp(a, b, f), v = (f * b) / (a + f * (b - a)) * 0.55 + f * 0.45, v1 = (((i + 1) / rows) * b) / (a + ((i + 1) / rows) * (b - a)) * 0.55 + ((i + 1) / rows) * 0.45; ctx.drawImage(map, 0, (q.sy + v * q.sh) * kx, map.width, Math.max(1, (v1 - v) * q.sh * kx), cx - w / 2, q.top + i, w, 1.6); }
  if (old) { const g = ctx.createRadialGradient(cx, q.top + q.h * 0.3, W * 0.1, cx, H * 0.5, Math.hypot(W, H) * 0.56); g.addColorStop(0, `rgba(255,196,110,${0.1 * flick})`); g.addColorStop(0.55, 'rgba(30,14,4,0.12)'); g.addColorStop(1, 'rgba(10,4,0,0.78)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const tall = H > W, s = (tall ? 150 : 130) * u; if (!tall || !title) candle(ctx, tall ? W * 0.1 : W * 0.055, tall ? H * 0.135 : H * 0.4, s, t, 1); if (!tall || !title) candle(ctx, tall ? W * 0.9 : W * 0.945, tall ? H * 0.125 : H * 0.36, s * 0.9, t, 5); if (tall) { candle(ctx, W * 0.1, H * 0.97, s * 1.15, t, 9); if (title) candle(ctx, W * 0.9, H * 0.965, s * 1.05, t, 5); } }
  ctx.restore();
}
export const outOf = (e: { until?: unknown }, t: number) => (typeof e.until === 'number' ? t - e.until : -1);
