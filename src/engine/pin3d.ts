/** Words, arrows, rings and rulers that hold on to the things of a Blender scene (story field "labels"). scripts/lib/pins3d.mjs has worked out where everything is in each picture. */
type P = [number, number];
export interface FxPin3d {
  type: 'pin3d'; kind: 'label' | 'arrow' | 'ring' | 'ruler'; t?: number; dur?: number; fade?: number; fps: number; /** picture number of a[0] */ first: number;
  /** share of the picture, one point for each picture; a0, b0 = the real ends of a ruler that stands beside the thing */ a: P[]; b?: P[]; a0?: P[]; b0?: P[]; /** radius of a ring, share of the width */ r?: number[];
  /** from the thing to the middle of the words, in widths */ off?: P; turn?: number; value?: number | null; dec?: number; before?: string; after?: string; text?: string; color?: string; scale?: number;
  /** inside the edges and above the captions */ safe: { x: number; y: number; w: number; h: number };
}
const c01 = (x: number) => Math.max(0, Math.min(1, x)), out = (x: number) => 1 - (1 - c01(x)) ** 3;
/** the number a ruler shows while it grows */
export const counted = (it: Pick<FxPin3d, 'value' | 'dec' | 'before' | 'after'>, k: number) => (it.value == null ? it.after ?? '' : `${it.before ?? ''}${(it.value * k).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: it.dec ?? 0 })}${it.after ?? ''}`);
/** things outside the picture take their words with them */
const seen = (p: P) => c01((Math.min(p[0], 1 - p[0]) + 0.03) / 0.05) * c01((Math.min(p[1], 1 - p[1]) + 0.03) / 0.05);

export function drawPin3d(ctx: CanvasRenderingContext2D, it: FxPin3d, t: number, p: number, alpha: number, W: number, H: number) {
  const i = Math.max(0, Math.min(it.a.length - 1, Math.floor(t * it.fps + 0.01) - it.first)), px = (q: P): P => [q[0] * W, q[1] * H], u = Math.min(W, H), fs = 0.052 * u * (it.scale ?? 1), lw = Math.max(3, u * 0.0062), color = it.color ?? '#FFD60A', s = { x: it.safe.x * W, y: it.safe.y * H, w: it.safe.w * W, h: it.safe.h * H };
  const text = (str: string, x: number, y: number, size: number, fill: string) => {
    const ls = str.split('\n'); ctx.font = `800 ${size}px Montserrat, "Noto Sans Devanagari", sans-serif`; const w = Math.max(...ls.map((l) => ctx.measureText(l).width)) + size * 0.2, h = ls.length * size * 1.12, cx = Math.max(s.x + w / 2, Math.min(s.x + s.w - w / 2, x)), cy = Math.max(s.y + h / 2, Math.min(s.y + s.h - h / 2, y));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.shadowColor = 'transparent'; ls.forEach((l, k) => { const ly = cy + (k - (ls.length - 1) / 2) * size * 1.12; ctx.lineWidth = size * 0.17; ctx.strokeStyle = '#000'; ctx.strokeText(l, cx, ly); ctx.fillStyle = fill; ctx.fillText(l, cx, ly); }); return { cx, cy, w, h };
  };
  const line = (a: P, b: P, w: number, c: string) => { ctx.lineCap = 'round'; for (const [q, col] of [[w * 2.1, 'rgba(0,0,0,.55)'], [w, c]] as const) { ctx.lineWidth = q; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); } };
  ctx.save();
  if (it.kind === 'ruler') {
    const a = px(it.a[i]), b = px(it.b![i]), k = out(p / 0.85), e: P = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; ctx.globalAlpha *= alpha * Math.min(1, seen(it.a[i]) + 0.0, seen(it.b![i]));
    if (it.a0) { ctx.save(); ctx.setLineDash([lw * 1.6, lw * 1.8]); ctx.lineWidth = lw * 0.5; ctx.strokeStyle = 'rgba(255,255,255,.8)'; for (const [q, r, on] of [[px(it.a0[i]), a, c01(p / 0.2)], [px(it.b0![i]), b, c01((p - 0.65) / 0.2)]] as const) { ctx.beginPath(); ctx.moveTo(...q); ctx.lineTo(q[0] + (r[0] - q[0]) * on, q[1] + (r[1] - q[1]) * on); ctx.stroke(); } ctx.restore(); }
    line(a, e, lw, color); for (let q = 0; q <= 10; q++) if (q / 10 <= k + 0.001) { const x = a[0] + ((b[0] - a[0]) * q) / 10, y = a[1] + ((b[1] - a[1]) * q) / 10, h = lw * (q % 10 === 0 ? 3.6 : q === 5 ? 2.2 : 1.4); line([x - nx * h, y - ny * h], [x + nx * h, y + ny * h], lw * (q % 10 === 0 ? 0.9 : 0.55), '#fff'); }
    const str = counted(it, k), size = fs * 1.12; ctx.font = `800 ${size}px Montserrat, "Noto Sans Devanagari", sans-serif`; const full = ctx.measureText(counted(it, 1)).width + size * 0.3, r = fs * 0.55 + (Math.abs(nx) * full + Math.abs(ny) * size * 1.15) / 2, g = it.turn ?? 1; if (p > 0.08) text(str, (a[0] + b[0]) / 2 + nx * g * r, (a[1] + b[1]) / 2 + ny * g * r, size, '#fff');
    ctx.restore(); return;
  }
  const at = px(it.a[i]), [dx, dy] = [it.off![0] * W, it.off![1] * W], e = out(p / 0.35), v = seen(it.a[i]); ctx.globalAlpha *= alpha * v; if (v <= 0) { ctx.restore(); return; }
  let r = 0; if (it.kind === 'ring') { r = it.r![i] * W; for (const [q, c] of [[lw * 2.2, 'rgba(0,0,0,.5)'], [lw, color]] as const) { ctx.lineWidth = q; ctx.strokeStyle = c; ctx.lineCap = 'round'; ctx.beginPath(); ctx.ellipse(at[0], at[1], r, r * 0.94, -0.25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * out(p / 0.55)); ctx.stroke(); } }
  let box: { cx: number; cy: number; w: number; h: number } | null = null;
  if (it.text) { ctx.save(); ctx.globalAlpha = 0; box = text(it.text, at[0] + dx, at[1] + dy, fs, '#fff'); ctx.restore(); } else if (it.kind === 'arrow') box = { cx: at[0], cy: at[1] - fs * 3.2, w: 0, h: 0 };
  if (box) {   // from the edge of the words to the thing
    const ux = at[0] - box.cx, uy = at[1] - box.cy, L = Math.hypot(ux, uy) || 1, k0 = Math.min(1, Math.min(Math.abs(ux) > 1 ? (box.w / 2) / Math.abs(ux) : 9, Math.abs(uy) > 1 ? (box.h / 2 + fs * 0.1) / Math.abs(uy) : 9)), from: P = [box.cx + ux * k0, box.cy + uy * k0], stop = it.kind === 'arrow' ? lw * 1.2 : r, tip: P = [at[0] - (ux / L) * stop, at[1] - (uy / L) * stop], n = (it.kind === 'arrow' ? e : 1 - (1 - e)), far = Math.hypot(tip[0] - from[0], tip[1] - from[1]);
    if (it.kind === 'arrow') { const hs = lw * 4.6, end: P = [from[0] + (tip[0] - (ux / L) * hs * 0.8 - from[0]) * n, from[1] + (tip[1] - (uy / L) * hs * 0.8 - from[1]) * n]; line(from, end, lw * 1.15, color); if (n > 0.55) { const h = hs * c01((n - 0.55) / 0.45), g = Math.atan2(uy, ux), T: P = [end[0] + (ux / L) * hs * 0.8, end[1] + (uy / L) * hs * 0.8]; ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = lw * 0.8; ctx.beginPath(); ctx.moveTo(...T); ctx.lineTo(T[0] - Math.cos(g - 0.45) * h, T[1] - Math.sin(g - 0.45) * h); ctx.lineTo(T[0] - Math.cos(g + 0.45) * h, T[1] - Math.sin(g + 0.45) * h); ctx.closePath(); ctx.stroke(); ctx.fill(); } }
    else if (it.kind === 'label' && far > lw * 2) { line([at[0] + (from[0] - at[0]) * (1 - n), at[1] + (from[1] - at[1]) * (1 - n)], at, lw * 0.6, '#fff'); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(at[0], at[1], lw * 1.7 * n, 0, Math.PI * 2); ctx.fill(); }
    if (it.text) { const pop = p < 0.4 ? out(p / 0.28) * (1 + 0.1 * Math.sin(c01(p / 0.4) * Math.PI)) : 1; ctx.save(); ctx.translate(box.cx, box.cy); ctx.scale(pop, pop); ctx.translate(-box.cx, -box.cy); text(it.text, box.cx, box.cy, fs, it.kind === 'label' && it.color ? it.color : '#fff'); ctx.restore(); }
  }
  ctx.restore();
}
