/**
 * Falling through the clouds: a layer of clouds hangs over the target at a real height. From far above they are small and lie on the
 * map, then they rush past the camera, and below them the ground is clear. Pure function of the camera, so nothing flickers.
 */
import { c01, rnd, softCloud } from './alive';

/** zoom at which the camera goes through the layer: the picture is then about 110 km wide */
export const CLOUD_ZOOM = 8.4;
const smooth = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); };
export function cloudDive(ctx: CanvasRenderingContext2D, W: number, H: number, o: { ox: number; oy: number; zoom: number; /** zoom at the end of the dive: the clouds are well above it */ end: number; /** degrees the picture is turned */ turn: number; k?: number; seed?: number }): void {
  const layer = Math.min(CLOUD_ZOOM, o.end - 1.3), dz = o.zoom - layer; if (dz < -3.4 || dz > 0.75) return; const seed = o.seed ?? 0, k = o.k ?? 1, h = 2 ** -dz, a = (-o.turn * Math.PI) / 180, C = Math.cos(a), S = Math.sin(a), unit = Math.min(W, H);
  ctx.save();
  const all = Array.from({ length: 34 }, (_, i) => { const up = 0.62 + 0.76 * rnd(seed, i, 41), far = h - up; return { i, up, far }; }).filter((c) => c.far > 0.03).sort((x, y) => y.far - x.far);
  for (const { i, up, far } of all) {
    const dir = rnd(seed, i, 42) * Math.PI * 2, r = (0.12 + 1.25 * Math.sqrt(rnd(seed, i, 43))) * unit * 0.9, x = Math.cos(dir) * r, y = Math.sin(dir) * r * 1.5, p = 1 / far, X = o.ox + (x * C - y * S) * p, Y = o.oy + (x * S + y * C) * p, w = unit * (0.34 + 0.4 * rnd(seed, i, 44)) * p, hh = w * 0.62;
    if (X + w < 0 || X - w > W || Y + hh < 0 || Y - hh > H || w > unit * 9) continue; ctx.globalAlpha = k * 0.92 * smooth(far / (0.34 * up)) * smooth((3.4 + dz) / 1.3); if (ctx.globalAlpha < 0.01) continue;
    ctx.save(); ctx.translate(X, Y); ctx.rotate(a + (rnd(seed, i, 45) - 0.5) * 0.7); ctx.drawImage(softCloud(i % 6), -w, -hh, w * 2, hh * 2); ctx.restore();
  }
  // inside the layer everything is white for a moment
  const veil = Math.exp(-(((dz + 0.02) / 0.36) ** 2)) * 0.5 * k; if (veil > 0.01) { ctx.globalAlpha = veil; ctx.fillStyle = '#eef4fa'; ctx.fillRect(0, 0, W, H); } ctx.restore();
}
