/**
 * A5: cloud fly-through on big camera moves (GeoGlobeTales style). Camera key: "clouds": {"density":0.7, "dur":0.8, "at":<s before the key>, "seed"}.
 * Several procedural cloud layers expand from the screen centre at different rates with the zoom (parallax: the camera flies
 * through them), peaking in the middle of the window, so the switch between imagery levels is hidden. Deterministic (no randomness
 * but hashed seeds; layer motion follows the camera zoom and scene time only).
 */
export interface CloudKey { density?: number; dur?: number; at?: number; seed?: number; tint?: string }
const texCache = new Map<number, HTMLCanvasElement>();
function hash(n: number) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function cloudTex(seed: number): HTMLCanvasElement {
  const hit = texCache.get(seed); if (hit) return hit;
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d')!;
  const im = g.createImageData(N, N), lat = 8, grid = new Float32Array((lat + 1) * (lat + 1));
  // tileable value-noise fbm (4 octaves) -> soft cumulus alpha with a slightly darker underside
  const oct = (fx: number, fy: number, per: number, o: number) => { const x = fx * per, y = fy * per, xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const h = (a: number, b: number) => hash(((a % per) + per) % per * 57 + ((b % per) + per) % per * 131 + o * 17 + seed * 7);
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf); return h(xi, yi) * (1 - u) * (1 - w) + h(xi + 1, yi) * u * (1 - w) + h(xi, yi + 1) * (1 - u) * w + h(xi + 1, yi + 1) * u * w; };
  void grid;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / N, fy = y / N; let v = 0, a = 0.5, per = 4;
    for (let k = 0; k < 5; k++) { v += a * oct(fx, fy, per, k); a *= 0.5; per *= 2; }
    const al = Math.max(0, Math.min(1, (v - 0.42) * 3.2)), sh = 1 - 0.18 * Math.max(0, Math.min(1, (oct(fx + 0.01, fy + 0.02, 8, 9) - 0.4) * 2));
    const o = (y * N + x) * 4; im.data[o] = 245 * sh; im.data[o + 1] = 248 * sh; im.data[o + 2] = 252 * sh; im.data[o + 3] = al * 255;
  }
  g.putImageData(im, 0, 0); texCache.set(seed, c); return c;
}
const bump = (u: number) => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 1.5);
/** keys: camera keys (sorted) with optional clouds; zoom = current camera zoom; t = scene time */
export function drawFlyClouds(ctx: CanvasRenderingContext2D, W: number, H: number, keys: { t: number; dur?: number; zoom?: number; clouds?: CloudKey | boolean }[], t: number, zoom: number) {
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]; if (!k.clouds) continue;
    const c: CloudKey = k.clouds === true ? {} : k.clouds, prevT = i > 0 ? keys[i - 1].t : 0, move = k.dur ?? Math.max(0.3, k.t - prevT);
    const cd = c.dur ?? 0.8, mid = k.t - (c.at ?? move * 0.5), u = (t - (mid - cd / 2)) / cd, e = bump(u);
    if (e <= 0) continue;
    const dens = Math.min(1, c.density ?? 0.7), tex = cloudTex(c.seed ?? (i + 1)), z0 = k.zoom ?? zoom;
    ctx.save();
    for (let L = 0; L < 5; L++) {
      const d = L / 4, sc = Math.max(W, H) * (0.9 + 0.5 * hash(L + 3)) * Math.pow(2, (zoom - z0) * (0.5 + 0.9 * d)) * (1 + u * (0.6 + d));
      const ox = (hash(L + 11) - 0.5) * sc, oy = (hash(L + 21) - 0.5) * sc;
      ctx.globalAlpha = Math.min(1, dens * e * (0.55 + 0.25 * d) * 1.4);
      const x0 = W / 2 - sc / 2 + ox, y0 = H / 2 - sc / 2 + oy;
      for (let ty = -1; ty <= 1; ty++) for (let tx = -1; tx <= 1; tx++) { const x = x0 + tx * sc, y = y0 + ty * sc; if (x > W || y > H || x + sc < 0 || y + sc < 0) continue; ctx.drawImage(tex, x, y, sc, sc); }
    }
    // a soft white veil at the peak so no imagery edge can show through
    ctx.globalAlpha = dens * Math.max(0, e - 0.6) / 0.4 * 0.55; ctx.fillStyle = c.tint ?? '#eef3f8'; ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}
