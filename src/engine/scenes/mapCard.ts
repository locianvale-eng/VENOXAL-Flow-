/**
 * The map as a sheet that lies on a blueprint, paper or navy ground: white edge, soft shadow, a double grid that moves slower
 * than the map. `cut: "land"` cuts the land itself out instead of a sheet. Pure functions of time.
 */
import { maskEdge, poolC } from '../maskOps';
import { alpha } from './kit';
import { groundAt, type LL, type MapView } from './mapView';

type C = CanvasRenderingContext2D;
export interface MapCard { ground?: 'blueprint' | 'paper' | 'navy'; grid?: boolean; /** white edge, px on a 1080 px picture */ outline?: number; /** 0..1 */ shadow?: number; /** the whole sheet (default) or the land without its sea */ cut?: 'sheet' | 'land' }
export const CARD_GROUNDS: Record<string, { a: string; b: string; line: string }> = {
  blueprint: { a: '#1f5fa8', b: '#123a70', line: '#cfe6ff' }, paper: { a: '#f1e7d2', b: '#dccba8', line: '#8a7350' }, navy: { a: '#16233d', b: '#0a1222', line: '#8fb1e6' } };
/** what is wrong with the field ('' = fine) */
export function cardProblem(c: any): string {
  if (c === undefined || c === true || c === false) return ''; if (typeof c === 'string') return CARD_GROUNDS[c] ? '' : `mapCard: the ground is one of ${Object.keys(CARD_GROUNDS).join(', ')}`;
  const odd = Object.keys(c ?? {}).find((k) => !['ground', 'grid', 'outline', 'shadow', 'cut'].includes(k)); if (typeof c !== 'object' || !c || odd) return `mapCard does not know ${odd ?? JSON.stringify(c)}. Example: {"ground":"blueprint","grid":true,"outline":6,"shadow":0.4}`;
  if (c.ground && !CARD_GROUNDS[c.ground]) return `mapCard: the ground is one of ${Object.keys(CARD_GROUNDS).join(', ')}`; return c.cut && !['sheet', 'land'].includes(c.cut) ? 'mapCard: cut is "sheet" or "land"' : '';
}
export const cardOf = (c: unknown): MapCard | null => (!c ? null : c === true ? {} : typeof c === 'string' ? { ground: c as MapCard['ground'] } : (c as MapCard));

/** the table under the sheet: it follows the camera at a third of its speed */
export function cardTable(ctx: C, W: number, H: number, u: number, card: MapCard, move: { x: number; y: number; zoom: number }): void {
  const g = CARD_GROUNDS[card.ground ?? 'blueprint'], r = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H / 2, Math.hypot(W, H) * 0.62); r.addColorStop(0, g.a); r.addColorStop(1, g.b); ctx.fillStyle = r; ctx.fillRect(0, 0, W, H); if (card.grid === false) return;
  const step = 100 * u * Math.max(0.4, Math.min(3, 2 ** (move.zoom * 0.33))), grid = (off: number, a: number, w: number) => { const x0 = (((W / 2 + move.x * 0.33 + off) % step) + step) % step, y0 = (((H / 2 + move.y * 0.33 + off) % step) + step) % step; ctx.beginPath(); for (let x = x0 - step; x < W + step; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); } for (let y = y0 - step; y < H + step; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); } ctx.lineWidth = w * u; ctx.strokeStyle = alpha(g.line, a); ctx.stroke(); };
  grid(0, 0.3, 3); grid(step / 2, 0.14, 1.5);
}
/** the edge of the sheet on the ground: what these cameras see seen from straight above, a little smaller than the picture */
export function sheetRing(views: MapView[], box: { x: number; y: number; w: number; h: number }): LL[] {
  let W = Infinity, S = Infinity, E = -Infinity, N = -Infinity; for (const v of views) { const m = 0.03 * Math.min(v.W, v.H), a = groundAt(v, Math.max(m, box.x - 0.01 * v.W), box.y - 0.02 * v.H), b = groundAt(v, Math.min(v.W - m, box.x + box.w + 0.01 * v.W), box.y + box.h + 0.02 * v.H); W = Math.min(W, a[0]); E = Math.max(E, b[0]); N = Math.max(N, a[1]); S = Math.min(S, b[1]); }
  const c: LL[] = [[W, N], [E, N], [E, S], [W, S]]; return c.flatMap((a, i) => { const b = c[(i + 1) % 4]; return Array.from({ length: 24 }, (_, k): LL => [a[0] + ((b[0] - a[0]) * k) / 24, a[1] + ((b[1] - a[1]) * k) / 24]); });
}
/** lays the map on its table: `cut` draws the shape that stays; `land` is the alpha of the land when the land itself is cut out */
export function layCard(ctx: C, map: HTMLCanvasElement, W: number, H: number, u: number, card: MapCard, cut: ((c: C) => void) | null, land: HTMLCanvasElement | null): void {
  const w = (card.outline ?? 6) * u, sh = card.shadow ?? 0.4, m = poolC('mc-map', W, H); m.drawImage(map, 0, 0); m.globalCompositeOperation = 'destination-in'; if (cut) { m.beginPath(); cut(m); m.fillStyle = '#000'; m.fill(); } else if (land) m.drawImage(land, 0, 0); m.globalCompositeOperation = 'source-over';
  if (sh > 0) { const q = poolC('mc-shadow', Math.ceil(W / 4), Math.ceil(H / 4)); q.filter = `blur(${(7 * u).toFixed(2)}px)`; q.drawImage(m.canvas, 0, 0, q.canvas.width, q.canvas.height); q.filter = 'none'; q.globalCompositeOperation = 'source-in'; q.fillStyle = '#000'; q.fillRect(0, 0, q.canvas.width, q.canvas.height); ctx.save(); ctx.globalAlpha = Math.min(1, sh * 1.3); ctx.drawImage(q.canvas, 14 * u, 24 * u, W, H); ctx.restore(); }
  if (cut) { ctx.drawImage(m.canvas, 0, 0); ctx.save(); ctx.lineJoin = 'round'; ctx.beginPath(); cut(ctx); ctx.lineWidth = w * 2; ctx.strokeStyle = '#ffffff'; ctx.stroke(); ctx.restore(); }
  else { if (w > 0) { const e = maskEdge(m.canvas, w * 2, 'mc-edge'), c = poolC('mc-white', W, H); c.drawImage(e, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; ctx.drawImage(c.canvas, 0, 0); } ctx.drawImage(m.canvas, 0, 0); }
}
