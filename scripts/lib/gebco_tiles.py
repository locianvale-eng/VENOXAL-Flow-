"""Height tiles with the real sea floor from the GEBCO grid (public domain, 15 arc seconds, about 450 m), read piece by piece
through NOAA's ERDDAP server. Same colour code as the terrarium tiles: height = R*256 + G + B/256 - 32768 m.
usage: gebco_tiles.py <tiles dir> z/x/y [z/x/y ...]      -> <tiles dir>/gebco/z/x/y.png
VENOXAL_GEBCO_FILE=<file.nc> reads a saved answer instead (tests)."""
import math, os, subprocess, sys, tempfile
import numpy as np, rasterio
from PIL import Image

URL = 'https://coastwatch.pfeg.noaa.gov/erddap/griddap/GEBCO_2020.nc'
STEP = 1 / 240   # degrees between two values


def lat_of(y, n): return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))


def fetch(w, s, e, n, stride):
    """heights of a box, north at the top, with the degrees of its first value and its step"""
    lo = lambda v, a, b: max(a, min(b, v)); box = [lo(s, -89.99, 89.99), lo(n, -89.99, 89.99), lo(w, -179.997, 179.997), lo(e, -179.997, 179.997)]
    f = os.environ.get('VENOXAL_GEBCO_FILE'); tmp = None
    if not f:
        tmp = tempfile.NamedTemporaryFile(suffix='.nc', delete=False); tmp.close(); f = tmp.name
        r = subprocess.run(['curl', '-sS', '-g', '--fail', '--retry', '3', '--retry-delay', '2', '--max-time', '110', '-o', f, f'{URL}?elevation[({box[0]:.5f}):{stride}:({box[1]:.5f})][({box[2]:.5f}):{stride}:({box[3]:.5f})]'], capture_output=True, text=True)
        if r.returncode: raise OSError(f'sea floor heights: {r.stderr.strip()[:160]}')
    try:
        with rasterio.open(f) as src: a = src.read(1).astype(np.float32); b = src.bounds; dy = src.transform.e
        if dy > 0: a = a[::-1]
        return a, b.left, max(b.top, b.bottom), (b.right - b.left) / a.shape[1], abs(b.top - b.bottom) / a.shape[0]
    finally:
        if tmp: os.unlink(f)


def group(root, z, keys):
    """neighbouring tiles from one question"""
    n = 2 ** z; xs, ys = [k[0] for k in keys], [k[1] for k in keys]; x0, x1, y0, y1 = min(xs), max(xs) + 1, min(ys), max(ys) + 1; pad = .02 * (x1 - x0) / n * 360
    per = 360 / n / 256 / STEP; stride = max(1, int(per))   # never more values than dots
    a, west, north, dx, dy = fetch(x0 / n * 360 - 180 - pad, lat_of(y1, n) - pad, x1 / n * 360 - 180 + pad, lat_of(y0, n) + pad, stride)
    for x, y in keys:
        lon = (x + (np.arange(256) + .5) / 256) / n * 360 - 180; lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + (np.arange(256) + .5) / 256) / n))))
        u = np.clip((lon - west) / dx - .5, 0, a.shape[1] - 1.001); v = np.clip((north - lat) / dy - .5, 0, a.shape[0] - 1.001); i, j = u.astype(int), v.astype(int); fu, fv = (u - i)[None], (v - j)[:, None]
        h = (a[j][:, i] * (1 - fu) + a[j][:, i + 1] * fu) * (1 - fv) + (a[j + 1][:, i] * (1 - fu) + a[j + 1][:, i + 1] * fu) * fv
        q = np.round((h + 32768) * 256).astype(np.int64); im = np.stack([q >> 16, (q >> 8) & 255, q & 255], -1).astype(np.uint8)
        f = os.path.join(root, 'gebco', str(z), str(x), f'{y}.png'); os.makedirs(os.path.dirname(f), exist_ok=True); Image.fromarray(im).save(f + '.part', 'PNG'); os.replace(f + '.part', f)


if __name__ == '__main__':
    root, by = sys.argv[1], {}
    for z, x, y in (tuple(map(int, k.split('/'))) for k in sys.argv[2:]): by.setdefault(z, []).append((x, y))
    for z, keys in by.items(): group(root, z, keys)
