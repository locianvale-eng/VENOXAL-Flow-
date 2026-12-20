# Offline "satellite-like" test tiles from public AWS Terrarium elevation tiles (no imagery host needed).
# python3 scripts/lib/dem_tiles.py <tilesDir> <z/x/y> [...]  -> <tilesDir>/dem/z/x/y.jpg from <tilesDir>/terrarium/z/x/y.png
# Land = hypsometric tint + hillshade, sea = depth-shaded blue (deep dark, shallow turquoise). Real coastline (height <= 0 is sea).
import sys, os, numpy as np
from PIL import Image
root = sys.argv[1]
def height(p):
    a = np.asarray(Image.open(p).convert('RGB'), dtype=np.float32)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
for key in sys.argv[2:]:
    z, x, y = map(int, key.split('/'))
    src = os.path.join(root, 'terrarium', str(z), str(x), f'{y}.png')
    out = os.path.join(root, 'dem', str(z), str(x), f'{y}.jpg')
    if not os.path.exists(src) or os.path.exists(out): continue
    h = height(src)
    n = 2 ** z; lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + 0.5) / n))))
    mpp = 156543.03 * np.cos(np.radians(lat)) / n
    gy, gx = np.gradient(h, mpp)
    az, el = np.radians(315), np.radians(40)
    slope = np.arctan(np.hypot(gx, gy) * 1.6); aspect = np.arctan2(-gx, gy)
    shade = np.sin(el) * np.cos(slope) + np.cos(el) * np.sin(slope) * np.cos(az - aspect)
    shade = np.clip(shade / np.sin(el), 0.35, 1.35)[..., None]
    t = np.clip(h / 600.0, 0, 1)[..., None]
    low, mid, high = np.array([0.33, 0.40, 0.22]), np.array([0.22, 0.32, 0.17]), np.array([0.50, 0.46, 0.38])
    land = np.where(t < 0.3, low + (mid - low) * (t / 0.3), mid + (high - mid) * ((t - 0.3) / 0.7)) * shade
    rng = np.random.default_rng(z * 1000003 + x * 7919 + y)
    land = land * (1 + (rng.random(h.shape)[..., None] - 0.5) * 0.08)
    d = np.clip(-h / 120.0, 0, 1)[..., None]
    shallow, deep = np.array([0.10, 0.30, 0.36]), np.array([0.03, 0.10, 0.20])
    sea = shallow + (deep - shallow) * np.sqrt(d)
    img = np.where((h > 0.5)[..., None], land, sea)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(out, quality=90)
