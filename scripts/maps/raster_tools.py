"""Shared by build-raster.py and build-fine.py."""
import numpy as np
from PIL import Image

def fill(rgb, keep):
    """keeps `keep` pixels and spreads their colours smoothly over the rest (push-pull), also across the date line"""
    side = rgb.shape[1] // 16; wrap = lambda x: np.concatenate([x[:, -side:], x, x[:, :side]], 1); rgb, keep = wrap(rgb), wrap(keep)
    levels = [(rgb.astype(np.float32) * keep[..., None], keep.astype(np.float32))]
    while min(levels[-1][1].shape) > 2:
        c, a = levels[-1]; h, w = a.shape; h2, w2 = h // 2 * 2, w // 2 * 2
        dn = lambda x: (x[0:h2:2, 0:w2:2] + x[1:h2:2, 0:w2:2] + x[0:h2:2, 1:w2:2] + x[1:h2:2, 1:w2:2])
        c, a = dn(c), dn(a); s = np.maximum(a, 1e-6); f = np.minimum(1, a)
        levels.append((c / s[..., None] * f[..., None], f))
    c, a = levels[-1]; out = c / np.maximum(a, 1e-6)[..., None]
    for c, a in reversed(levels[:-1]):
        h, w = a.shape
        up = np.stack([np.asarray(Image.fromarray(out[..., k]).resize((w, h), Image.BILINEAR)) for k in range(3)], -1)
        out = c + up * (1 - a)[..., None]
    return Image.fromarray(np.clip(out[:, side:-side], 0, 255).astype(np.uint8))

def erode(m, n):
    for _ in range(n):
        p = np.pad(m, 1, mode='edge'); m = m & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return m
