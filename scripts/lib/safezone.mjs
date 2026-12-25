// YouTube Shorts UI zones (fractions of the frame, portrait 9:16) and caption placement.
// Approximate but conservative: right button rail, bottom title/description/channel row, top search bar.
export const SHORTS_ZONES = [
  { name: 'top bar', x: 0, y: 0, w: 1, h: 0.10, color: 'red' },
  { name: 'right buttons', x: 0.86, y: 0.40, w: 0.14, h: 0.45, color: 'orange' },
  { name: 'bottom title/description', x: 0, y: 0.82, w: 1, h: 0.18, color: 'blue' },
];
export const SAFE_Y = [0.12, 0.80];       // captions stay between these (fraction of height)
export const SAFE_X = [0.05, 0.85];       // ... and left of the right button rail
export const POS = { top: 17, middle: 50, bottom: 74 };

/** estimated caption box in % of the frame: centered at x, y (percent), for `chars` characters at fontSize px (1080-wide basis) */
export function captionBox(chars, fontSize, y, { W = 1080, H = 1920, x = 45, lines = 1 } = {}) {
  const w = Math.min(76, ((chars * fontSize * 0.6 + fontSize * 1.1) / W) * 100), h = ((fontSize * (0.35 + 1.15 * lines)) / H) * 100;
  return { x: x - w / 2, y: y - h / 2, w, h };
}
const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** pick the caption y (percent): `want` ("top"|"middle"|"bottom"|number|undefined) moved to the nearest spot that is inside the safe band and clear of every `avoid` box ({x,y,w,h} in %) */
export function placeCaption({ want, avoid = [], chars = 20, fontSize = 54, W = 1080, H = 1920, lines = 1 }) {
  const y0 = typeof want === 'number' ? want : POS[want] ?? 66;
  const lo = SAFE_Y[0] * 100, hi = SAFE_Y[1] * 100;
  const free = (y) => { const b = captionBox(chars, fontSize, y, { W, H, lines }); return b.y >= lo - 0.01 && b.y + b.h <= hi + 0.01 && !avoid.some((a) => hit(b, a)); };
  if (free(y0)) return +y0.toFixed(1);
  for (let d = 0.5; d <= 100; d += 0.5) for (const y of [y0 - d, y0 + d]) if (free(y)) return +y.toFixed(1);
  return +Math.min(hi - 4, Math.max(lo + 4, y0)).toFixed(1);   // nothing free: clamp into the safe band
}

/**
 * ONE text-box estimate for every checker (qa.mjs, pack.mjs): mirrors canvasCompositor.renderTextClip —
 * font px = fontSize/1080 * max(W,H), width shrinks to maxWidth (karaoke: min(90, maxWidth) % of W), centred at (x, y) %.
 * Returns pixels {x0, y0, x1, y1}. Width per character is a slightly generous 0.6 em (Montserrat ExtraBold).
 */
export function textBoxPx(style, W, H) {
  const fs = Math.max(12, Math.round((style.fontSize / 1080) * Math.max(W, H)));
  const lines = String(style.content ?? '').split('\n');
  const karaoke = style.animation === 'karaoke';
  const maxW = W * (karaoke ? Math.min(0.9, (style.maxWidth ?? 90) / 100) : Math.min(0.92, (style.maxWidth ?? 92) / 100));
  const est = Math.max(...lines.map((l) => l.length)) * fs * 0.6 + fs * (karaoke ? 0.12 : 1.04);
  const w = Math.min(maxW, est), h = lines.length * fs * 1.24 + fs * (karaoke ? 0.2 : 0.45);
  const cx = ((style.x ?? 50) / 100) * W, cy = ((style.y ?? 50) / 100) * H;
  return { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
}
/** problems for one text clip: "off-screen" or the Shorts UI zone it touches (portrait only). [] = fine */
export function textZoneProblems(style, W, H) {
  const b = textBoxPx(style, W, H), out = [];
  if (b.x0 < -2 || b.x1 > W + 2 || b.y0 < 0 || b.y1 > H) out.push('off-screen');
  if (H > W) for (const z of SHORTS_ZONES) if (b.x0 < (z.x + z.w) * W && b.x1 > z.x * W && b.y0 < (z.y + z.h) * H && b.y1 > z.y * H) out.push(z.name);
  return out;
}
