/** E3: collision avoidance for map texts (decals, sprite labels, pins, callouts, fx cards vs the caption band and each other).
 *  Pure + deterministic: try the box where it wants to be, then nearby offsets, then shrink. The final boxes are recorded
 *  (layoutLog) so qa.mjs can report anything that still overlaps. */
export interface Box { x: number; y: number; w: number; h: number }
export interface Placement { dx: number; dy: number; scale: number; ok: boolean }
export const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export function placeBox(box: Box, placed: Box[], W: number, H: number, opts: { canMove?: boolean } = {}): Placement {
  const tries: [number, number][] = opts.canMove === false ? [[0, 0]] : [[0, 0], [0, -1.15], [0, 1.15], [0, -2.3], [0, 2.3], [0.6, 0], [-0.6, 0], [0.6, -1.15], [-0.6, -1.15]];
  for (const sc of [1, 0.85, 0.7]) {
    const w = box.w * sc, h = box.h * sc, x0 = box.x + (box.w - w) / 2, y0 = box.y + (box.h - h) / 2, gap = h * 0.15;
    const cands: [number, number][] = tries.map(([fx, fy]) => [x0 + fx * box.w, y0 + fy * box.h]);
    // just above / below every obstacle in the way (a tall caption band is many text-heights high)
    if (opts.canMove !== false) for (const p of placed) if (overlap({ x: x0, y: y0, w, h }, p)) cands.push([x0, p.y - h - gap], [x0, p.y + p.h + gap]);
    cands.sort((a, b) => Math.hypot(a[0] - x0, a[1] - y0) - Math.hypot(b[0] - x0, b[1] - y0));   // nearest free spot wins
    for (const [cx, cy] of cands) {
      const b = { x: cx, y: cy, w, h };
      if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) continue;
      if (!placed.some((p) => overlap(b, p))) { placed.push(b); return { dx: b.x - x0, dy: b.y - y0, scale: sc, ok: true }; }
    }
  }
  placed.push(box); return { dx: 0, dy: 0, scale: 1, ok: false };
}
/** per frame: what was placed where (normalised 0..1), read by the CLI through window.venoxal.layoutStats */
export const layoutLog: { t: number; kind: string; text: string; x: number; y: number; w: number; h: number; ok: boolean }[] = [];
export function logBox(t: number, kind: string, text: string, b: Box, W: number, H: number, ok: boolean) {
  if (layoutLog.length > 20000) layoutLog.splice(0, 10000);
  layoutLog.push({ t, kind, text, x: b.x / W, y: b.y / H, w: b.w / W, h: b.h / H, ok });
}
export const takeLayout = () => layoutLog.splice(0, layoutLog.length);
