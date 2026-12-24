"""Web-map tiles from Landsat 8/9 Collection 2 Level-2 (30 m per pixel, public domain, USGS/NASA), for the far north and south where
Sentinel-2 has no pictures. Found and read through Microsoft's Planetary Computer (free, no key).
usage: landsat_tiles.py <tiles dir> z/x/y [z/x/y ...]      -> <tiles dir>/landsat/z/x/y.webp
VENOXAL_LANDSAT_ITEMS=<file.json> reads a saved search answer instead (tests)."""
import datetime, json, math, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image
from s2_tiles import E, get, lonlat

PC = 'https://planetarycomputer.microsoft.com/api'
_token = None


def token():
    global _token
    if _token is None: _token = json.loads(get(f'{PC}/sas/v1/token/landsat-c2-l2'))['token']
    return _token


def signed(href): return f'/vsicurl/{href}?{token()}' if href.startswith('http') else href


def search(box, lat):
    """sunny, nearly cloudless pictures of the last years, best first"""
    f = os.environ.get('VENOXAL_LANDSAT_ITEMS')
    if f: got = json.load(open(f))['features']
    else:
        y = datetime.date.today().year; got = []
        summer = ('05-10', '08-31') if lat > 0 else ('11-10', '12-31')
        for k in (1, 2, 3, 4):
            q = {'collections': ['landsat-c2-l2'], 'bbox': box, 'limit': 60, 'datetime': f'{y - k}-{summer[0]}T00:00:00Z/{y - k}-{summer[1]}T23:59:59Z',
                 'query': {'platform': {'in': ['landsat-8', 'landsat-9']}, 'eo:cloud_cover': {'lt': 25}}}
            got += json.loads(get(f'{PC}/stac/v1/search', q, timeout=40))['features']
            if len(got) >= 40: break
    out = [i for i in got if all(b in i['assets'] for b in ('red', 'green', 'blue'))]
    return sorted(out, key=lambda i: i['properties'].get('eo:cloud_cover', 100) - 0.3 * i['properties'].get('view:sun_elevation', 0))[:14]


def read(item, bounds, w, h):
    rows = []
    for b in ('red', 'green', 'blue'):
        with rasterio.open(signed(item['assets'][b]['href'])) as src:
            with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(*bounds, w, h), width=w, height=h, resampling=Resampling.bilinear, src_nodata=0, nodata=0) as v: rows.append(v.read(1))
    a = np.stack(rows); return a, (a > 0).all(0)


def tone(a):
    """reflectance -> picture: rock and sea a little lighter, ice below white so its cracks and slopes stay visible"""
    r = np.clip(a.astype(np.float32) * 2.75e-5 - 0.2, 0, 1.3); lum = np.maximum(r.mean(0), 1e-3)
    t = np.where(lum < .25, (lum / .25) ** .8 * .34, .34 + .56 * np.tanh((lum - .25) / .62)); return np.clip(r * (t / lum), 0, 1)


def block(root, z, bx, by, n, want):
    s = 2 * E / 2 ** z; x0, y1 = -E + bx * s, E - by * s; size = 256 * n; box = (x0, y1 - s * n, x0 + s * n, y1)
    (w0, n0), (e0, s0) = lonlat(z, bx, by), lonlat(z, bx + n, by + n)
    items = search([w0, s0, e0, n0], (n0 + s0) / 2); out = np.zeros((3, size, size), np.float32); done = np.zeros((size, size), bool)
    def rd(i):
        try: return read(i, box, size, size)
        except Exception as e: print('landsat:', i.get('id'), str(e)[:140], file=sys.stderr); return None
    for k in range(0, len(items), 4):
        if done.mean() > .9995: break
        with ThreadPoolExecutor(4) as ex:
            for r in ex.map(rd, items[k:k + 4]):
                if r is None: continue
                new = r[1] & ~done; out[:, new] = tone(r[0])[:, new]; done |= r[1]
    im = Image.fromarray(np.moveaxis(np.concatenate([out * 255 + .5, done[None] * 255.]).clip(0, 255).astype(np.uint8), 0, 2))
    for x, y in want:
        c = (x - bx) * 256, (y - by) * 256
        if not done[c[1]:c[1] + 256, c[0]:c[0] + 256].any(): continue
        f = os.path.join(root, 'landsat', str(z), str(x), f'{y}.webp'); os.makedirs(os.path.dirname(f), exist_ok=True); im.crop((*c, c[0] + 256, c[1] + 256)).save(f, quality=90, exact=True)


if __name__ == '__main__':
    root, groups = sys.argv[1], {}
    for z, x, y in (tuple(map(int, k.split('/'))) for k in sys.argv[2:]): groups.setdefault((z, x // 4 * 4, y // 4 * 4), []).append((x, y))
    for (z, bx, by), want in groups.items():
        try: block(root, z, bx, by, 4, want)
        except Exception as e: print('landsat:', str(e)[:200], file=sys.stderr)
