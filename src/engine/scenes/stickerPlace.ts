/**
 * Where a sticker really stands: off names, labels, banners and the captions, apart from the other stickers, inside the picture.
 * Decided once per scene (settle), then it only moves with the map. Everything counts in parts of the sticker's own height.
 */
import type { Box } from './kit';

/** a sticker as it wants to stand at one moment: foot in the middle, size and its small label below, px */
export interface Standing { x: number; y: number; w: number; h: number; /** room for the label under it */ label?: { w: number; h: number } }
export interface PlaceItem { /** never moved: it travels, or the story says so */ fixed?: boolean; /** one entry per moment; null = not in the picture then */ at: (Standing | null)[] }
export interface Moved { /** in heights */ dx: number; dy: number; /** a little smaller where there is little room */ k: number }
export const STAY: Moved = { dx: 0, dy: 0, k: 1 };

/** the box with its label, after moving */
export function standBox(s: Standing, m: Moved = STAY): Box { const w = s.w * m.k, h = s.h * m.k, x = s.x + m.dx * s.h, y = s.y + m.dy * s.h, l = s.label, W = Math.max(w, l?.w ?? 0); return { x: x - W / 2, y: y - h, w: W, h: h + (l?.h ?? 0) }; }
const over = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const grow = (b: Box, p: number): Box => ({ x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p });

const WAYS: Moved[] = [STAY];
for (const r of [0.3, 0.55, 0.8, 1.05, 1.3, 1.6, 2, 2.5, 3.1, 3.8]) for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 8); WAYS.push({ dx: +(Math.cos(a) * r).toFixed(3), dy: +(Math.sin(a) * r).toFixed(3), k: 1 }); }
/** `things` = all other boxes at every moment, `frame` = where stickers may stand, `pad` = air around them, px */
export function settle(items: PlaceItem[], things: Box[][], frame: Box, pad: number): Moved[] {
  const out: Moved[] = [], done: (Box | null)[][] = [];
  // travelling ones first: the others make room for them
  const order = items.map((_, i) => i).sort((a, b) => Number(!!items[b].fixed) - Number(!!items[a].fixed) || a - b);
  for (const i of order) {
    const it = items[i], cost = (m: Moved): number => {
      let c = 0; it.at.forEach((s, t) => { if (!s) return; const b = standBox(s, m), area = b.w * b.h || 1, mine = grow(b, pad); let hit = 0; for (const o of things[t] ?? []) hit += over(mine, o) / Math.min(area, o.w * o.h || 1); for (const d of done) if (d[t]) hit += (1.4 * over(mine, d[t]!)) / Math.min(area, d[t]!.w * d[t]!.h || 1); const inside = over(b, frame) / area; c += Math.min(4, hit) + (inside < 0.995 ? (1 - inside) * 6 + 0.3 : 0); });
      const n = it.at.filter(Boolean).length || 1; return (c / n) * 10 + Math.hypot(m.dx, m.dy) * 0.5 + (m.dx * m.dx + m.dy * m.dy) * 0.3 + (m.dy > 0.1 ? 0.12 : 0) + (1 - m.k) * 2.2;
    };
    let best = STAY, low = it.fixed ? -1 : cost(STAY); if (low > 0.02) for (const k of [1, 0.8, 0.65]) { for (const w of WAYS) { const m = { ...w, k }, c = cost(m); if (c < low - 1e-9) { low = c; best = m; } } if (low < 2) break; }
    out[i] = best; done.push(it.at.map((s) => s && standBox(s, best)));
  }
  return out;
}
/** how big a sticker is when the story does not say it: alone it may be big, among many it makes room. In parts of the usual height */
export const autoSize = (together: number): number => (together <= 1 ? 1.75 : together === 2 ? 1.5 : together === 3 ? 1.3 : together <= 5 ? 1.12 : 0.92);
/** a size from the story, kept where it can still be seen and still leaves room for the map */
export const saneSize = (size: number): number => Math.max(0.75, Math.min(4.5, size));
