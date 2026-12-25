#!/usr/bin/env python3
"""Step 3 of the ready-made map pack (see build.sh): world pictures for the map styles.

  python3 scripts/maps/build-raster.py <natural-earth-dir> <nasa-dir> <out-dir>

relief/<col>_<row>.webp  mountains only (grey, 21600 px round the world, 8 x 4 pictures of 2700 px)
terrain.webp             natural land colours (Natural Earth II, public domain), sea painted over with the nearest land colour
satellite.webp           NASA Blue Marble (public domain), same treatment
ocean.webp               sea floor (NASA Blue Marble), land painted over with the nearest sea colour

Land and sea are kept apart so that the app can cut the sharp coast itself: no blurry blue fringe on beaches.
night.webp               NASA city lights (public domain)
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
Image.MAX_IMAGE_PIXELS = None
NE, NASA, OUT = sys.argv[1:4]
os.makedirs(f'{OUT}/relief', exist_ok=True)
sr = Image.open(f'{NE}/SR_HR/SR_HR.tif').convert('L')
assert sr.size == (21600, 10800)
sr.resize((4320, 2160), Image.LANCZOS).save(f'{OUT}/relief-low.webp', quality=82, method=6)
for r in range(4):
    for c in range(8):
        sr.crop((c * 2700, r * 2700, (c + 1) * 2700, (r + 1) * 2700)).save(f'{OUT}/relief/{c}_{r}.webp', quality=70, method=5)


def land_mask(w, h):
    im = Image.new('L', (w, h), 0); d = ImageDraw.Draw(im)
    for f in json.load(open(f'{NE}/out/countries.json'))['features']:
        g = f['geometry']
        for poly in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            for k, ring in enumerate(poly):
                d.polygon([((x + 180) / 360 * w, (90 - y) / 180 * h) for x, y in ring], fill=0 if k else 255)
    return np.asarray(im) > 127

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

nat = np.asarray(Image.open(f'{NE}/NE2_HR_LC_SR_W_DR/NE2_HR_LC_SR_W_DR.tif').convert('RGB').resize((6400, 3200), Image.LANCZOS))
fill(nat, erode(land_mask(6400, 3200), 2)).save(f'{OUT}/terrain.webp', quality=80, method=6)
bm = np.asarray(Image.open(f'{NASA}/earth-blue-marble.jpg').convert('RGB')); land = land_mask(bm.shape[1], bm.shape[0])
fill(bm, erode(land, 2)).save(f'{OUT}/satellite.webp', quality=88, method=6)
fill(bm, erode(~land, 4)).resize((2048, 1024), Image.LANCZOS).save(f'{OUT}/ocean.webp', quality=86, method=6)
Image.open(f'{NASA}/earth-night.jpg').convert('RGB').save(f'{OUT}/night.webp', quality=86, method=6)
