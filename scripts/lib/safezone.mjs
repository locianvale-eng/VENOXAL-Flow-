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
export function captionBox(chars, fontSize, y, { W = 1080, H = 1920, x = 45 } = {}) {
  const w = Math.min(76, ((chars * fontSize * 0.6 + fontSize * 1.1) / W) * 100), h = ((fontSize * 1.5) / H) * 100;
  return { x: x - w / 2, y: y - h / 2, w, h };
}
const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** pick the caption y (percent): `want` ("top"|"middle"|"bottom"|number|undefined) moved to the nearest spot that is inside the safe band and clear of every `avoid` box ({x,y,w,h} in %) */
export function placeCaption({ want, avoid = [], chars = 20, fontSize = 54, W = 1080, H = 1920 }) {
  const y0 = typeof want === 'number' ? want : POS[want] ?? 66;
  const lo = SAFE_Y[0] * 100, hi = SAFE_Y[1] * 100;
  const free = (y) => { const b = captionBox(chars, fontSize, y, { W, H }); return b.y >= lo - 0.01 && b.y + b.h <= hi + 0.01 && !avoid.some((a) => hit(b, a)); };
  if (free(y0)) return +y0.toFixed(1);
  for (let d = 0.5; d <= 100; d += 0.5) for (const y of [y0 - d, y0 + d]) if (free(y)) return +y.toFixed(1);
  return +Math.min(hi - 4, Math.max(lo + 4, y0)).toFixed(1);   // nothing free: clamp into the safe band
}
