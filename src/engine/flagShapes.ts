/** Flags on maps: a flag that fills the shape of its country, and a cloth flag on a pole. Used by both map renderers. Pure functions of time. */
export interface FlagBox { x: number; y: number; w: number; h: number }
type C = CanvasRenderingContext2D;
const c01 = (x: number) => Math.max(0, Math.min(1, x)), smooth = (x: number) => { const k = c01(x); return k * k * (3 - 2 * k); };
const pop = (x: number) => { const k = c01(x) - 1; return 1 + 2.6 * k ** 3 + 1.6 * k ** 2; };

/** where the cross or the emblem of a flag sits (share of width and height); the middle when not listed */
const EMBLEM: Record<string, [number, number]> = Object.fromEntries([
  ...['DK', 'NO', 'SE', 'FI', 'IS', 'FO', 'AX', 'PT'].map((a) => [a, [0.37, 0.5]]),
  ...['US', 'AU', 'NZ', 'CN', 'MY', 'TW', 'GR', 'CL', 'LR', 'TG', 'UY', 'FJ', 'TV', 'CK', 'WS', 'TO', 'UZ', 'TM', 'SG', 'SI', 'SK', 'MD'].map((a) => [a, [0.27, 0.3]]),
  ...['CZ', 'CU', 'PH', 'PR', 'SD', 'JO', 'PS', 'BS', 'DJ', 'TL', 'MZ', 'GW', 'BJ', 'ZW', 'SS', 'KM', 'QA', 'BH', 'AE', 'PK', 'DZ'].map((a) => [a, [0.35, 0.5]]),
]) as Record<string, [number, number]>;

/**
 * The rectangle in which the flag is drawn so that it covers `box` (the country on the screen) with its own proportions,
 * moved so that its cross or emblem comes as near to the middle of the biggest piece of land (`aim`) as it can.
 */
export function flagRect(box: FlagBox, aspect: number, a2 = '', aim: FlagBox = box): FlagBox {
  const [ex, ey] = EMBLEM[a2.toUpperCase()] ?? [0.5, 0.5], least = Math.max(box.h, box.w / aspect), mx = aim.x + aim.w / 2, my = aim.y + aim.h / 2;
  // a little bigger than needed (at most 1.6 times) when only then the emblem can sit on the main land and the flag still covers the rest
  const need = Math.max((mx - box.x) / ex / aspect, (box.x + box.w - mx) / (1 - ex) / aspect, (my - box.y) / ey, (box.y + box.h - my) / (1 - ey)), h = Math.min(least * 1.6, Math.max(least, need)), w = h * aspect;
  const at = (from: number, size: number, full: number, mid: number, e: number) => Math.max(from + size - full, Math.min(from, mid - full * e));
  return { x: at(box.x, box.w, w, aim.x + aim.w / 2, ex), y: at(box.y, box.h, h, aim.y + aim.h / 2, ey), w, h };
}

export interface FlagFill { a2?: string; /** country on the screen, without far islands */ box: FlagBox; /** its biggest piece of land: the emblem goes there */ aim?: FlagBox; /** 0..1 how far it has come in */ k: number; enter?: 'pop' | 'wipe'; alpha?: number; /** one pixel of a 1080 picture */ u: number; /** height of the raised edge, px (default 12) */ raise?: number; /** picture of the land under it: shows through a little */ ground?: CanvasImageSource | null }
/** a flag in the shape of its country: raised edge, own proportions, the land shows through, white outline */
export function fillWithFlag(ctx: C, trace: (c: C) => void, im: HTMLImageElement | null, o: FlagFill): void {
  const { box: b, u } = o, k = c01(o.k); if (k <= 0 || !(b.w > 0 && b.h > 0)) return;
  const wipe = o.enter === 'wipe', cx = b.x + b.w / 2, cy = b.y + b.h / 2, s = wipe ? 1 : 0.55 + 0.45 * pop(k), rise = (o.raise ?? 12) * u * (wipe ? smooth(k * 2) : smooth(k)), n = Math.max(1, Math.ceil(rise / (1.6 * u)));
  ctx.save(); ctx.globalAlpha = (o.alpha ?? 1) * (wipe ? 1 : c01(k * 3)); ctx.lineJoin = 'round';
  if (wipe && k < 1) { const lean = b.h * 0.25, x = b.x - lean - 30 * u + (b.w + lean * 2 + 60 * u) * smooth(k); ctx.beginPath(); ctx.moveTo(-1e4, b.y - 1e4); ctx.lineTo(x + lean, b.y - 60 * u); ctx.lineTo(x - lean, b.y + b.h + 60 * u); ctx.lineTo(-1e4, b.y + b.h + 1e4); ctx.closePath(); ctx.clip(); }
  if (s !== 1) { ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy); }
  const shape = () => { ctx.beginPath(); trace(ctx); };
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 26 * u; ctx.shadowOffsetX = 5 * u; ctx.shadowOffsetY = 12 * u; shape(); ctx.fillStyle = '#5b6470'; ctx.fill(); ctx.restore();
  for (let i = 0; i < n; i++) { const g = Math.round(88 + 70 * (i / n)); ctx.save(); ctx.translate(0, (-rise * i) / n); shape(); ctx.fillStyle = `rgb(${g},${g + 6},${g + 14})`; ctx.fill(); ctx.restore(); }
  ctx.translate(0, -rise); ctx.save(); shape(); ctx.clip();
  if (o.ground) ctx.drawImage(o.ground, 0, 0);
  if (im) { const r = flagRect(b, im.naturalWidth / im.naturalHeight || 4 / 3, o.a2, o.aim); const a = ctx.globalAlpha; ctx.globalAlpha = a * (o.ground ? 0.86 : 1); ctx.drawImage(im, r.x, r.y, r.w, r.h); if (o.ground) { ctx.globalAlpha = a * 0.4; ctx.globalCompositeOperation = 'soft-light'; ctx.drawImage(o.ground, 0, 0); } }
  ctx.restore();
  const light = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h); light.addColorStop(0, 'rgba(255,255,255,0.16)'); light.addColorStop(0.5, 'rgba(255,255,255,0)'); light.addColorStop(1, 'rgba(0,0,0,0.14)'); shape(); ctx.fillStyle = light; ctx.fill();
  ctx.lineWidth = 3.4 * u; ctx.strokeStyle = '#ffffff'; ctx.stroke(); ctx.restore();
}

/** how a pole flag stands: to which side the cloth flies, how high the pole is and how big it is, so that flags close together keep apart */
export interface FlagWay { left: boolean; pole: number; k: number }
export const FLAG_WAYS: FlagWay[] = [1, 0.8, 0.62].flatMap((k) => [1, 1.55, 2.1].flatMap((pole) => [false, true].map((left) => ({ left, pole, k }))));
/** the space a pole flag needs; (x, y) = foot of the pole, s = its size */
export function poleFlagBox(x: number, y: number, s: number, way: FlagWay = FLAG_WAYS[0]): FlagBox { const q = s * way.k, H = q * 1.9 * way.pole, w = q * 1.3; return { x: way.left ? x - w : x - q * 0.06, y: y - H - q * 0.08, w: w + q * 0.06, h: q * 1.12 }; }
const hits = (a: FlagBox, b: FlagBox, gap: number) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap);
/**
 * One way per flag so that they never lie on each other. `spots[i]` = foot of flag i at every sampled moment (null = not on the picture),
 * so a flag keeps its side for the whole scene.
 */
export function standApart(spots: (null | [number, number])[][], s: number, W: number, H: number): FlagWay[] {
  const out: FlagWay[] = [];
  spots.forEach((mine, i) => {
    let best = FLAG_WAYS[0], least = Infinity;
    for (const way of FLAG_WAYS) {
      let cost = 0;
      mine.forEach((p, m) => { if (!p || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H) return; const b = poleFlagBox(p[0], p[1], s, way); cost += (Math.max(0, -b.x) + Math.max(0, b.x + b.w - W)) * b.h + Math.max(0, -b.y) * b.w; for (let j = 0; j < i; j++) { const q = spots[j][m]; if (!q) continue; const o = poleFlagBox(q[0], q[1], s, out[j]), foot = { x: p[0] - 3, y: b.y, w: 6, h: p[1] - b.y }, theirs = { x: q[0] - 3, y: o.y, w: 6, h: q[1] - o.y }; cost += hits(b, o, s * 0.06) + hits(foot, o, 0) + hits(theirs, b, 0); } });
      if (cost < least - 1e-6) { least = cost; best = way; } if (least <= 0) break;
    }
    out.push(best);
  });
  return out;
}

const cloths = new WeakMap<HTMLImageElement, HTMLCanvasElement>();
/** the flag as pixels: strips cut out of the SVG itself come out in the wrong place and size */
function clothOf(im: HTMLImageElement): HTMLCanvasElement { let c = cloths.get(im); if (!c) { c = document.createElement('canvas'); c.width = 528; c.height = 396; c.getContext('2d')!.drawImage(im, 0, 0, 528, 396); cloths.set(im, c); } return c; }
/** round flag badges: how far (in radii) each one moves from its place so that none lies on another or on a pole flag (`taken`, one list per moment) */
export function badgesApart(spots: (null | [number, number])[][], R: number[], taken: FlagBox[][] = []): [number, number][] {
  const out: [number, number][] = [], at = (p: [number, number], d: [number, number], r: number): FlagBox => ({ x: p[0] + d[0] * r - r * 1.1, y: p[1] + d[1] * r - r * 1.1, w: r * 2.2, h: r * 2.2 });
  spots.forEach((mine, i) => {
    let best: [number, number] = [0, 0], least = Infinity;
    for (const d of [[0, 0], [0, -2.4], [2.4, 0], [-2.4, 0], [0, 2.4], [2, -2], [-2, -2], [2, 2], [-2, 2], [0, -4.8], [4.8, 0], [-4.8, 0], [0, 4.8]] as [number, number][]) {
      let cost = 0; mine.forEach((p, m) => { if (!p) return; const b = at(p, d, R[i]); for (let j = 0; j < i; j++) { const q = spots[j][m]; if (q) cost += hits(b, at(q, out[j], R[j]), 0); } for (const t of taken[m] ?? []) cost += hits(b, t, 0); });
      if (cost < least - 1e-6) { least = cost; best = d; } if (least <= 0) break;
    }
    out.push(best);
  });
  return out;
}

/** cloth in the wind: folds run away from the pole, light and shade follow them. The pole is at x = 0, the top edge at y = 0. */
export function clothFlag(ctx: C, flag: HTMLImageElement, w: number, h: number, t: number, left = false): void {
  const im = clothOf(flag), N = 44, sw = im.width / N, bend = (k: number) => (0.22 + 0.7 * k) * (Math.sin(k * 9.2 - t * 4.6) + 0.35 * Math.sin(k * 17 - t * 6.9 + 1.3)); let x = 0;
  const xs: number[] = [0], len = Array.from({ length: N }, (_, i) => Math.cos(0.75 * bend((i + 0.5) / N))), sum = len.reduce((a, b) => a + b, 0); for (const l of len) { x += (l / sum) * w * 0.97; xs.push(x); }
  const top = (k: number) => h * (0.055 * bend(k) + 0.05 * k * k), a0 = ctx.globalAlpha;
  for (let i = 0; i < N; i++) {
    const k = i / N, y0 = top(k), y1 = top(k + 1 / N), src = left ? N - 1 - i : i, cw = xs[i + 1] - xs[i];
    ctx.save(); if (left) ctx.scale(-1, 1); ctx.transform(1, (y1 - y0) / Math.max(0.01, cw), 0, 1, xs[i], y0);
    if (left) { ctx.save(); ctx.translate(cw + 0.7, 0); ctx.scale(-1, 1); ctx.drawImage(im, src * sw, 0, sw, im.height, 0, 0, cw + 0.7, h); ctx.restore(); } else ctx.drawImage(im, src * sw, 0, sw, im.height, 0, 0, cw + 0.7, h);
    const sl = bend(k + 0.03) - bend(k - 0.03), sh = c01(0.5 + sl * 1.15 + bend(k) * 0.16) - 0.5; ctx.globalAlpha = a0 * Math.abs(sh) * (sh > 0 ? 0.55 : 0.8); ctx.fillStyle = sh > 0 ? '#ffffff' : '#0a1020'; ctx.fillRect(0, 0, cw + 0.4, h); ctx.restore();
  }
}
/** a cloth flag on a thin pole with its shadow on the ground; (x, y) = foot of the pole, s = size, grow = 0..1 (may overshoot) */
export function poleFlag(ctx: C, im: HTMLImageElement | null, x: number, y: number, s0: number, grow: number, t: number, way: FlagWay = FLAG_WAYS[0]): void {
  if (grow <= 0) return; const s = s0 * way.k, H = s * 1.9 * way.pole * grow, w = s * 1.2 * c01(grow), h = s * 0.9 * c01(grow), r = Math.max(0.8, s * 0.017), dir = way.left ? -1 : 1; ctx.save(); ctx.translate(x, y);
  // the shadow: the same outline laid on the ground, away from the light
  ctx.save(); ctx.transform(1, 0, -0.62, 0.2, 0, 0); ctx.fillStyle = 'rgba(0,0,0,0.13)'; for (const g of [s * 0.05, s * 0.025, 0]) { ctx.beginPath(); ctx.rect(-r - g * 0.4, -H, (r + g * 0.4) * 2, H); ctx.fill(); ctx.beginPath(); ctx.rect(dir > 0 ? -g : -w - g, -H - g, w + g * 2, h + g * 2); ctx.fill(); } ctx.restore();
  const g = ctx.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#d5dade'); g.addColorStop(1, '#7c858e'); ctx.fillStyle = g; ctx.fillRect(-r, -H, r * 2, H);
  if (im && w > 1) { ctx.save(); ctx.translate(0, -H + s * 0.05); clothFlag(ctx, im, w, h, t, way.left); ctx.restore(); }
  const ball = ctx.createRadialGradient(-r * 0.6, -H - r * 0.8, 0, 0, -H, r * 2.4); ball.addColorStop(0, '#fff3c4'); ball.addColorStop(1, '#c8952a'); ctx.beginPath(); ctx.arc(0, -H, r * 2.1, 0, 7); ctx.fillStyle = ball; ctx.fill(); ctx.restore();
}
