"""Web-map tiles from NAIP aerial photos of the United States (U.S. Department of Agriculture, public domain), 0.3 to 0.6 m per
dot. Found and read through Microsoft's Planetary Computer (free, no key). The colours follow the Sentinel-2 tiles of the same
place, so the camera can go from one into the other.
usage: naip_tiles.py <tiles dir> z/x/y [z/x/y ...]      -> <tiles dir>/naip/z/x/y.webp (zoom 14 to 18; s2 tiles of zoom 13 beside them)
VENOXAL_NAIP_ITEMS=<file.json> reads a saved search answer instead (tests)."""
import json, math, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image, ImageFilter
from s2_tiles import E, get, lonlat

PC = 'https://planetarycomputer.microsoft.com/api'
_token = None


def signed(href):
    global _token
    if not href.startswith('http'): return href
    if _token is None: _token = json.loads(get(f'{PC}/sas/v1/token/naip'))['token']
    return f'/vsicurl/{href}?{_token}'


def search(box):
    """photos of the box, the newest year first"""
    f = os.environ.get('VENOXAL_NAIP_ITEMS')
    got = json.load(open(f))['features'] if f else json.loads(get(f'{PC}/stac/v1/search', {'collections': ['naip'], 'bbox': box, 'limit': 100, 'sortby': [{'field': 'datetime', 'direction': 'desc'}]}, timeout=40))['features']
    return sorted(got, key=lambda i: (-int(i['properties'].get('naip:year') or i['properties']['datetime'][:4]), i['id']))


def read(item, b, size):
    ground = (b[2] - b[0]) / size / math.cosh((b[1] + b[3]) / 2 / 6378137.0); gsd = float(item['properties'].get('gsd') or .6); lv = max(0, min(5, int(math.log2(max(1, ground / gsd * 1.05)))))
    with rasterio.open(signed(item['assets']['image']['href'])) as s: have = len(s.overviews(1))
    lv = min(lv, have)
    with rasterio.open(signed(item['assets']['image']['href']), **({'overview_level': lv - 1} if lv else {})) as src:
        with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(*b, size, size), width=size, height=size, resampling=Resampling.cubic, src_nodata=0, nodata=0) as v: return v.read((1, 2, 3))


N, PAD = 32, 16   # dots of the colour match over one block, and beside it: neighbouring blocks then agree at their border


def reference(root, z, bx, by, n):
    """the same ground in the Sentinel-2 tiles of zoom 13, small and a little larger than the block; where there is none: 0"""
    k = 2 ** (z - 13); g = n * PAD / N; x0, y0, side = (bx - g) / k, (by - g) / k, (n + 2 * g) / k; X, Y = math.floor(x0), math.floor(y0); m = max(math.ceil(x0 + side) - X, math.ceil(y0 + side) - Y); im = Image.new('RGBA', (256 * m, 256 * m))
    for i in range(m):
        for j in range(m):
            f = os.path.join(root, 's2', '13', str(X + i), f'{Y + j}.webp')
            if os.path.exists(f): im.paste(Image.open(f).convert('RGB').convert('RGBA'), (i * 256, j * 256))
    size = N + 2 * PAD; return np.asarray(im.resize((size, size), Image.BILINEAR, box=((x0 - X) * 256, (y0 - Y) * 256, (x0 - X + side) * 256, (y0 - Y + side) * 256)), np.float32) / 255


def soft(a, r=5): return np.stack([np.asarray(Image.fromarray((c * 255).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255 for c in np.moveaxis(a, 2, 0)], 2)


def fill(items, b, size):
    """photos of the box laid over each other, the newest on top"""
    out = np.zeros((3, size, size), np.uint8); hole = np.ones((size, size), bool); years = set()
    for k in range(0, len(items), 6):
        if hole.mean() < .0005: break
        with ThreadPoolExecutor(6) as ex:
            for it, a in zip(items[k:k + 6], ex.map(lambda i: tried(i, b, size), items[k:k + 6])):
                if a is None: continue
                m = hole & a.any(0)
                if m.any(): out[:, m] = a[:, m]; hole &= ~m; years.add(it['properties']['datetime'][:4])
    return out, hole, years


def block(root, z, bx, by, n, want):
    s = 2 * E / 2 ** z; x0, y1 = -E + bx * s, E - by * s; size = 256 * n; g = n * PAD / N; b = (x0, y1 - s * n, x0 + s * n, y1); wide = (b[0] - g * s, b[1] - g * s, b[2] + g * s, b[3] + g * s); (w, nn), (e, ss) = lonlat(z, bx - g, by - g), lonlat(z, bx + n + g, by + n + g)
    items = search([w, ss, e, nn]); out, hole, years = fill(items, b, size)
    if hole.all(): print(f'naip: no photo at {z}/{bx}/{by}', file=sys.stderr); return
    p = np.moveaxis(out, 0, 2).astype(np.float32) / 255; ref = reference(root, z, bx, by, n)
    if ref[..., 3].any():   # broad light and colour from Sentinel-2, every detail from the photo
        small, gone, _ = fill(items, wide, 4 * (N + 2 * PAD)); q = lambda a: np.asarray(Image.fromarray(a).resize((N + 2 * PAD,) * 2, Image.BOX), np.float32) / 255; k = ref[..., 3:] * (1 - q((gone * 255).astype(np.uint8)))[..., None]; k = (k > .9).astype(np.float32)
        far, near, sure = soft(ref[..., :3] * k), soft(q(np.moveaxis(small, 0, 2)) * k), soft(k); gain = np.where(sure > .05, np.clip((far + .04 * sure) / np.maximum(near + .04 * sure, 1e-3), .5, 2.2), 1); l = gain.mean(2, keepdims=True); gain = l * (gain / l) ** .7
        at = (PAD, PAD, PAD + N, PAD + N); gain = np.stack([np.asarray(Image.fromarray(c.astype(np.float32)).resize((size, size), Image.BICUBIC, box=at)) for c in np.moveaxis(gain, 2, 0)], 2); p = p * (1 + (gain - 1) * .85)
    p = np.where(p > .75, .75 + .25 * np.tanh((p - .75) / .25), p); im = Image.fromarray(np.dstack([(p * 255 + .5).clip(0, 255), np.where(hole, 0, 255)]).astype(np.uint8))
    d = os.path.join(root, 'naip', 'years'); os.makedirs(d, exist_ok=True); open(os.path.join(d, f'{z}-{bx}-{by}.txt'), 'w').write(' '.join(sorted(years)))
    for x, y in want:
        c = ((x - bx) * 256, (y - by) * 256)
        if hole[c[1]:c[1] + 256, c[0]:c[0] + 256].all(): continue
        f = os.path.join(root, 'naip', str(z), str(x), f'{y}.webp'); os.makedirs(os.path.dirname(f), exist_ok=True); im.crop((*c, c[0] + 256, c[1] + 256)).save(f + '.part', 'WEBP', quality=88, exact=True); os.replace(f + '.part', f)


def tried(i, b, size):
    try: return read(i, b, size)
    except Exception as e: print('naip:', i.get('id'), str(e).split('?')[0][:140], file=sys.stderr); return None


if __name__ == '__main__':
    root, groups = sys.argv[1], {}
    for z, x, y in (tuple(map(int, k.split('/'))) for k in sys.argv[2:]): groups.setdefault((z, x // 4 * 4, y // 4 * 4), []).append((x, y))
    def one(g):
        try: block(root, *g[0], 4, g[1])
        except Exception as e: print('naip:', str(e).split('?')[0][:200], file=sys.stderr)
    with ThreadPoolExecutor(3) as ex: list(ex.map(one, groups.items()))
