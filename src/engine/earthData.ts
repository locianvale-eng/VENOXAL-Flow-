/** Pieces of the web map for earthPass.ts, put together from tiles: heights as numbers, pictures as pictures. */
import { tileImage } from './tileRenderer';
import type { Field } from './earthPass';

/** west, south, east, north in degrees (west may be below -180) */
export type DegBox = [number, number, number, number];
export interface Piece { source: string; z: number; x0: number; y0: number; /** tiles per side */ n: number }
const my = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 360)) / (2 * Math.PI);
/** the finest square of at most `n` x `n` tiles that covers the box */
export function pieceOf(source: string, b: DegBox, maxZoom: number, n = 8): Piece {
  const x0 = (b[0] + 180) / 360, x1 = (b[2] + 180) / 360, y0 = my(b[3]), y1 = my(b[1]); let z = maxZoom;
  for (; z > 0; z--) { const k = 2 ** z; if (Math.floor(x1 * k - 1e-9) - Math.floor(x0 * k) < n && Math.floor(y1 * k - 1e-9) - Math.floor(y0 * k) < n) break; }
  const k = 2 ** z, m = Math.min(n, k), cx = Math.round(((x0 + x1) / 2) * k - m / 2), cy = Math.round(((y0 + y1) / 2) * k - m / 2); const X = Math.min(Math.floor(x0 * k), Math.max(cx, Math.floor(x1 * k - 1e-9) - m + 1)), Y = Math.max(0, Math.min(k - m, Math.min(Math.floor(y0 * k), Math.max(cy, Math.floor(y1 * k - 1e-9) - m + 1)))); return { source, z, x0: m === k ? 0 : X, y0: Y, n: m };
}
const WORLD = 3;
export const worldPiece = (source: string): Piece => ({ source, z: WORLD, x0: 0, y0: 0, n: 2 ** WORLD });
/** only the tiles of a piece that lie in a box */
export const keysIn = (p: Piece, b: DegBox): string[] => { const k = 2 ** p.z, all = pieceKeys(p), x0 = ((b[0] + 180) / 360) * k, x1 = ((b[2] + 180) / 360) * k, y0 = my(b[3]) * k, y1 = my(b[1]) * k; return all.filter((_, i) => { const y = p.y0 + Math.floor(i / p.n), x = p.x0 + (i % p.n); return y + 1 > y0 && y < y1 && [-k, 0, k].some((s) => x + s + 1 > x0 && x + s < x1); }); };
export const pieceKeys = (p: Piece): string[] => { const k = 2 ** p.z; return Array.from({ length: p.n * p.n }, (_, i) => `${p.source}/${p.z}/${(((p.x0 + (i % p.n)) % k) + k) % k}/${p.y0 + Math.floor(i / p.n)}`); };
const name = (p: Piece) => `${p.source}/${p.z}/${p.x0}/${p.y0}/${p.n}`, frac = (x: number) => x - Math.floor(x);
const cache = new Map<string, Field>();
const keep = (f: Field) => { cache.set(f.key, f); if (cache.size > 8) cache.delete(cache.keys().next().value!); return f; };
/** heights in metres; null while no tile of it is there */
export function heightField(p: Piece): Field | null {
  const key = name(p), hit = cache.get(key); if (hit) return hit; const pic = mosaic(p); if (!pic) return null; const w = pic.width, d = pic.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, w).data, data = new Float32Array(w * w);
  for (let i = 0; i < data.length; i++) data[i] = d[i * 4 + 3] ? d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768 : 0; const k = 2 ** p.z; return keep({ key, x: frac(p.x0 / k), y: p.y0 / k, s: p.n / k, w, h: w, data });
}
function mosaic(p: Piece): HTMLCanvasElement | null {
  const ims = pieceKeys(p).map((k) => tileImage(k)); if (!ims.some((i) => i)) return null; const c = document.createElement('canvas'); c.width = c.height = p.n * 256; const x = c.getContext('2d', { willReadFrequently: true })!; ims.forEach((im, i) => { if (im) x.drawImage(im, (i % p.n) * 256, Math.floor(i / p.n) * 256, 256, 256); }); return c;
}
/** pictures (satellite) of a piece */
export function pictureField(p: Piece): Field | null { const key = name(p), hit = cache.get(key); if (hit) return hit; const pic = mosaic(p), k = 2 ** p.z; return pic && keep({ key, x: frac(p.x0 / k), y: p.y0 / k, s: p.n / k, w: pic.width, h: pic.height, pic }); }
/** numbers worked out from another field are kept too */
export function derived(key: string, make: () => Field | null): Field | null { const hit = cache.get(key); if (hit) return hit; const f = make(); return f && keep(f); }
/** one box around all boxes, but never more than `most` times as wide as the smallest one (then around that one) */
export function boxAround(boxes: DegBox[], most = 3): DegBox {
  const s = boxes.reduce((a, b) => (b[2] - b[0] < a[2] - a[0] ? b : a)), mid = (s[0] + s[2]) / 2, out: DegBox = [...s]; for (const b of boxes) { const sh = Math.round((mid - (b[0] + b[2]) / 2) / 360) * 360; out[0] = Math.min(out[0], b[0] + sh); out[2] = Math.max(out[2], b[2] + sh); out[1] = Math.min(out[1], b[1]); out[3] = Math.max(out[3], b[3]); }
  const w = s[2] - s[0], h = s[3] - s[1], a = (s[1] + s[3]) / 2; return [Math.max(out[0], mid - (w * most) / 2, mid - 180), Math.max(-85, out[1], a - (h * most) / 2), Math.min(out[2], mid + (w * most) / 2, mid + 180), Math.min(85, out[3], a + (h * most) / 2)];
}
