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
from PIL import Image, ImageFilter
from s2_tiles import E, get, lonlat

PC = 'https://planetarycomputer.microsoft.com/api'
_token = None


def token():
    global _token
    if _token is None: _token = json.loads(get(f'{PC}/sas/v1/token/landsat-c2-l2'))['token']
    return _token


def signed(href): return f'/vsicurl/{href}?{token()}' if href.startswith('http') else href


def search(box, lat):
    """pictures taken with a high sun first (low sun makes the surface values useless), then the ones with few clouds"""
    f = os.environ.get('VENOXAL_LANDSAT_ITEMS')
    if f: got = json.load(open(f))['features']
    else:
        got, y = [], datetime.date.today().year; q = {'collections': ['landsat-c2-l2'], 'bbox': box, 'limit': 250, 'datetime': f'2013-04-01T00:00:00Z/{y}-12-31T23:59:59Z',
             'query': {'platform': {'in': ['landsat-8', 'landsat-9']}, 'eo:cloud_cover': {'lt': 60}}, 'sortby': [{'field': 'eo:cloud_cover', 'direction': 'asc'}]}
        for _ in range(4):
            r = json.loads(get(f'{PC}/stac/v1/search', q, timeout=40)); got += r['features']; more = next((l for l in r.get('links', []) if l.get('rel') == 'next' and l.get('body')), None)
            if not more: break
            q = more['body']
    out = [i for i in got if all(b in i['assets'] for b in ('red', 'green', 'blue'))]; sun = lambda i: i['properties'].get('view:sun_elevation', 40)
    best = max([sun(i) for i in out], default=0); high = [i for i in out if sun(i) > best - 8]; rest = [i for i in out if sun(i) <= best - 8 and sun(i) > 17]
    return sorted(high, key=lambda i: i['properties'].get('eo:cloud_cover', 100))[:18] + sorted(rest, key=lambda i: -sun(i))[:10]


def read(item, bounds, w, h):
    """-> reflectance numbers, where there is a picture, where it is free of cloud"""
    rows, bands = [], ['red', 'green', 'blue'] + (['qa_pixel'] if 'qa_pixel' in item['assets'] else [])
    for b in bands:
        with rasterio.open(signed(item['assets'][b]['href'])) as src:
            with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(*bounds, w, h), width=w, height=h, resampling=Resampling.nearest if b == 'qa_pixel' else Resampling.bilinear, src_nodata=1 if b == 'qa_pixel' else 0, nodata=1 if b == 'qa_pixel' else 0) as v: rows.append(v.read(1))
    a = np.stack(rows[:3]); seen = shrink((a > 0).all(0), 3)   # the outermost dots are fringed with colour
    return a, seen, seen & shrink((rows[3].astype(int) & 0b1110) == 0, 5) if len(rows) > 3 else seen


def shrink(m, k): return np.asarray(Image.fromarray(m.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(k))) > 0


def fits(new, old, both):
    """brightness of a further picture matched to what is already there"""
    if both.sum() < 400: return new
    g = np.array([(np.median(o[both]) + .02) / (np.median(n[both]) + .02) for n, o in zip(new, old)], np.float32); all_ = float(np.clip(g.mean(), .4, 2.5))
    g = all_ * np.clip(g / g.mean(), .92, 1.08)   # brightness may move a lot, colour only a little: a small overlap must not tint a whole patch
    c = np.clip(new * g[:, None, None], 0, 1); grey = c.mean(0); k = 1 - .85 * np.clip((grey - .35) / .3, 0, 1); return np.clip(grey + (c - grey) * k, 0, 1)   # snow and cloud are white


def tone(a):
    """reflectance -> picture: rock and sea a little lighter, ice below white so its cracks and slopes stay visible"""
    r = a.astype(np.float32) * 2.75e-5 - 0.2; ok = (a > 0).all(0)
    if ok.any(): r -= np.array([min(0.0, float(np.percentile(c[ok], 2)) - .015) for c in r], np.float32)[:, None, None]   # low sun: dark ground comes out below zero, lift it back
    r = np.clip(r, 0, 1.3); lum = np.maximum(r.mean(0), 1e-3)
    t = np.where(lum < .25, (lum / .25) ** .62 * .42, .42 + .5 * np.tanh((lum - .25) / .58)); c = r * (t / lum); grey = c.mean(0); return np.clip(grey + (c - grey) * .72, 0, 1)


def lay(out, done, c, m):
    """fill what is still empty, with a soft seam"""
    new = m & ~done
    if not new.any(): return
    if done.any():
        k = np.asarray(Image.fromarray((done * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(7)), np.float32) / 255; seam = m & done & (k < .98); w = np.clip((k[seam] - .5) * 2, 0, 1); out[:, seam] = out[:, seam] * w + c[:, seam] * (1 - w)
    out[:, new] = c[:, new]; done |= new


def block(root, z, bx, by, n, want):
    s = 2 * E / 2 ** z; x0, y1 = -E + bx * s, E - by * s; size = 256 * n; box = (x0, y1 - s * n, x0 + s * n, y1)
    (w0, n0), (e0, s0) = lonlat(z, bx, by), lonlat(z, bx + n, by + n)
    items = search([w0, s0, e0, n0], (n0 + s0) / 2); out = np.zeros((3, size, size), np.float32); done = np.zeros((size, size), bool)
    def rd(i):
        try: return read(i, box, size, size)
        except Exception as e: print('landsat:', i.get('id'), str(e)[:140], file=sys.stderr); return None
    cloudy = []
    for k in range(0, len(items), 4):
        if done.mean() > .9995: break
        with ThreadPoolExecutor(4) as ex:
            for r in ex.map(rd, items[k:k + 4]):
                if r is None or not r[1].any(): continue
                c = fits(tone(r[0]), out, done & r[2]); lay(out, done, c, r[2]); cloudy = (cloudy + [(c, r[1])])[:4]
    for c, m in cloudy:   # nothing clear there in any year: better a cloud than a hole
        if done.mean() < .9995: lay(out, done, fits(c, out, done & m), m)
    full = np.mean([done[(y - by) * 256:(y - by + 1) * 256, (x - bx) * 256:(x - bx + 1) * 256].mean() for x, y in want])
    if full < .97: print(f'landsat: only {full * 100:.0f}% of {len(want)} tile(s) at zoom {z} have a picture ({len(items)} pictures found); the rest shows the wide map', file=sys.stderr)
    im = Image.fromarray(np.moveaxis(np.concatenate([out * 255 + .5, done[None] * 255.]).clip(0, 255).astype(np.uint8), 0, 2))
    for x, y in want:
        c = (x - bx) * 256, (y - by) * 256
        if not done[c[1]:c[1] + 256, c[0]:c[0] + 256].any(): continue
        f = os.path.join(root, 'landsat', str(z), str(x), f'{y}.webp'); os.makedirs(os.path.dirname(f), exist_ok=True); im.crop((*c, c[0] + 256, c[1] + 256)).save(f + '.part', 'WEBP', quality=90, exact=True); os.replace(f + '.part', f)


if __name__ == '__main__':
    root, groups = sys.argv[1], {}
    for z, x, y in (tuple(map(int, k.split('/'))) for k in sys.argv[2:]): groups.setdefault((z, x // 4 * 4, y // 4 * 4), []).append((x, y))
    for (z, bx, by), want in groups.items():
        try: block(root, z, bx, by, 4, want)
        except Exception as e: print('landsat:', str(e)[:200], file=sys.stderr)
