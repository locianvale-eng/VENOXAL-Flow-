/**
 * Sea mask: which water pixels belong to the open sea (2D tile map AND the Blender drape use this same rule,
 * scripts/blender/render3d.py `sea_mask`). Water = weight >= 0.5. A 4-connected water region counts as sea when it
 * touches the image border and covers >= edgeMinFrac of the image, or covers >= bigFrac on its own. Ponds, roofs,
 * parking lots and marsh that look blue-ish are small closed regions, so they stay land and never get the sea tint.
 */
export interface SeaMaskOpts { threshold?: number; edgeMinFrac?: number; bigFrac?: number }
export const SEA_MASK_DEFAULTS = { threshold: 0.5, edgeMinFrac: 0.003, bigFrac: 0.03 };

/** w: water weight 0..1 (or 0..255 when `bytes`), row-major w x h. Returns 255 = sea, 0 = land/inland water. */
export function seaMask(wt: ArrayLike<number>, w: number, h: number, opts: SeaMaskOpts = {}, bytes = false): Uint8Array {
  const o = { ...SEA_MASK_DEFAULTS, ...opts }, thr = bytes ? o.threshold * 255 : o.threshold, n = w * h;
  const lab = new Int32Array(n).fill(-1), out = new Uint8Array(n), stack = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (lab[s] !== -1 || wt[s] < thr) continue;
    // flood fill one region
    let sp = 0, area = 0, edge = false; const start = s; stack[sp++] = s; lab[s] = s;
    const members: number[] = [];
    while (sp) {
      const p = stack[--sp]; members.push(p); area++;
      const x = p % w, y = (p - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      if (x > 0 && lab[p - 1] === -1 && wt[p - 1] >= thr) { lab[p - 1] = start; stack[sp++] = p - 1; }
      if (x < w - 1 && lab[p + 1] === -1 && wt[p + 1] >= thr) { lab[p + 1] = start; stack[sp++] = p + 1; }
      if (y > 0 && lab[p - w] === -1 && wt[p - w] >= thr) { lab[p - w] = start; stack[sp++] = p - w; }
      if (y < h - 1 && lab[p + w] === -1 && wt[p + w] >= thr) { lab[p + w] = start; stack[sp++] = p + w; }
    }
    const isSea = (edge && area >= o.edgeMinFrac * n) || area >= o.bigFrac * n;
    if (isSea) for (const p of members) out[p] = 255;
  }
  return out;
}
