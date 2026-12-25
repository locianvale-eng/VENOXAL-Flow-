"""Web-map tiles from Landsat 8/9 Collection 2 Level-2 (30 m per pixel, public domain, USGS/NASA), for the far north and south where
Sentinel-2 has no pictures. Found and read through Microsoft's Planetary Computer (free, no key).
usage: landsat_tiles.py <tiles dir> z/x/y [z/x/y ...]      -> <tiles dir>/landsat/z/x/y.webp
VENOXAL_LANDSAT_ITEMS=<file.json> reads a saved search answer instead (tests)."""
import datetime, json, math, os, sys
try: import fcntl
except ImportError: fcntl = None   # Windows
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image, ImageDraw, ImageFilter
from s2_tiles import E, get, lonlat

PC = 'https://planetarycomputer.microsoft.com/api'
_token = None


def token():
    global _token
    if _token is None: _token = json.loads(get(f'{PC}/sas/v1/token/landsat-c2-l2'))['token']
    return _token


def signed(href): return f'/vsicurl/{href}?{token()}' if href.startswith('http') else href


def season(i, lat):
    """days away from high summer: near the poles pictures of one season fit together (sea ice here, open water there does not)"""
    d = (i['properties'].get('datetime') or '')[:10]
    if abs(lat) < 66 or not d: return 0
    n = datetime.date.fromisoformat(d).timetuple().tm_yday; k = abs(n - (196 if lat > 0 else 14)) % 365; return min(k, 365 - k)


def search(box, cover):
    """pictures of the box, best first: one that shows all of it, few clouds, a high sun (a low sun makes the values useless)"""
    f = os.environ.get('VENOXAL_LANDSAT_ITEMS')
    if f: got = json.load(open(f))['features']
    else:
        # asked piece by piece: the clearest pictures of a large region all lie in one corner of it
        y, k = datetime.date.today().year, 4; at = lambda i, j: [box[0] + (box[2] - box[0]) * i / k, box[1] + (box[3] - box[1]) * j / k, box[0] + (box[2] - box[0]) * (i + 1) / k, box[1] + (box[3] - box[1]) * (j + 1) / k]
        def ask(b):
            q = {'collections': ['landsat-c2-l2'], 'bbox': b, 'limit': 40, 'datetime': f'2013-04-01T00:00:00Z/{y}-12-31T23:59:59Z',
                 'query': {'platform': {'in': ['landsat-8', 'landsat-9']}, 'eo:cloud_cover': {'lt': 40}, 'view:sun_elevation': {'gt': 17}}, 'sortby': [{'field': 'eo:cloud_cover', 'direction': 'asc'}]}
            try: return json.loads(get(f'{PC}/stac/v1/search', q, timeout=40))['features']
            except Exception as e: print('landsat: search', str(e)[:140], file=sys.stderr); return []
        with ThreadPoolExecutor(8) as ex: got = list({i['id']: i for part in ex.map(ask, [at(i, j) for i in range(k) for j in range(k)]) for i in part}.values())
    out = [i for i in got if all(k in i['assets'] for k in ('red', 'green', 'blue'))]; sun = lambda i: i['properties'].get('view:sun_elevation', 40); best = max([sun(i) for i in out], default=0)
    out = [i for i in out if sun(i) > min(17, best - 1)]; shown = {id(i): cover(i) for i in out}
    # always the picture that shows most of what is still missing; the next round (after everything is shown) fills the holes that clouds leave
    lat = (box[1] + box[3]) / 2; bad = lambda i: i['properties'].get('eo:cloud_cover', 100) + season(i, lat) * .6 + max(0, best - 5 - sun(i)) * 3; pick, left = [], np.ones_like(next(iter(shown.values()))) if shown else None
    while out and len(pick) < 40:
        i = max(out, key=lambda i: float((shown[id(i)] & left).mean()) * 100 - bad(i) * .3)
        if (shown[id(i)] & left).mean() < .004:
            if left.all(): break
            left = np.ones_like(left); continue
        pick.append(i); out.remove(i); left = left & ~shown[id(i)]
    return pick


def footprint(item, bounds, n=48):
    """which part of the bounds (web map metres) a picture shows, n x n"""
    g = item.get('geometry')
    if not g: return np.ones((n, n), bool)
    im = Image.new('1', (n, n))
    for ring in (g['coordinates'][:1] if g['type'] == 'Polygon' else [p[0] for p in g['coordinates']]):
        mid = (bounds[0] + bounds[2]) / 2; pts = []
        for lo, la in ring:
            x = lo / 180 * E; x += round((mid - x) / (2 * E)) * 2 * E; y = math.log(math.tan(math.pi / 4 + math.radians(max(-85, min(85, la))) / 2)) * 6378137.0
            pts.append(((x - bounds[0]) / (bounds[2] - bounds[0]) * n, (bounds[3] - y) / (bounds[3] - bounds[1]) * n))
        ImageDraw.Draw(im).polygon(pts, fill=1)
    return np.asarray(im)


CELL, MARGIN, N = 5, .3, 416   # regions of zoom 5; each is read a little larger than it is, so that neighbours overlap and melt together


def cell_bounds(cx, cy, m=0.0):
    s = 2 * E / 2 ** CELL; return -E + (cx - m) * s, E - (cy + 1 + m) * s, -E + (cx + 1 + m) * s, E - (cy - m) * s


def cell(root, cx, cy):
    """the pictures used for one region, always in the same order, and a small soft picture of it: every tile takes its colours from there"""
    d = os.path.join(root, 'landsat', 'scenes'); f = os.path.join(d, f'{CELL}-{cx}-{cy}'); os.makedirs(d, exist_ok=True)
    if os.path.exists(f + '.npz') and os.path.exists(f + '.json'):
        try: z = np.load(f + '.npz'); return json.load(open(f + '.json')), z['a'], z['w']
        except Exception: pass   # cut off by a stopped run
    with open(f + '.lock', 'w') as lock:   # two readers run side by side: the second one waits for the first
        if fcntl: fcntl.flock(lock, fcntl.LOCK_EX)
        if os.path.exists(f + '.npz') and os.path.exists(f + '.json'): z = np.load(f + '.npz'); return json.load(open(f + '.json')), z['a'], z['w']
        b = cell_bounds(cx, cy, MARGIN); (w0, n0), (e0, s0) = lonlat(CELL, cx - MARGIN, max(0, cy - MARGIN)), lonlat(CELL, cx + 1 + MARGIN, cy + 1 + MARGIN)
        items = search([max(-180, w0), max(-85, s0), min(180, e0), min(85, n0)], lambda i: footprint(i, b))
        out = np.zeros((3, N, N), np.float32); w = np.zeros((N, N), np.float32); used = []
        for k in range(0, len(items), 8):
            if (w > 0).mean() > .995: break
            with ThreadPoolExecutor(8) as ex:
                for it, r in zip(items[k:k + 8], ex.map(lambda i: tried(i, b, N, N), items[k:k + 8])):
                    if r is None or not r[2].any(): continue
                    c, m = fits(tone(r[0]), out, (w > .3) & r[2]), r[2]; new = float((m & (w <= 0)).mean())
                    if new < .002: continue
                    e = edge(m, 20) * (1 - np.clip(w, 0, 1)); t = w + e; out = np.where(t > 0, (out * w + c * e) / np.maximum(t, 1e-6), out); w = np.minimum(1, t); used.append(it)
        rest = [i for i in items if i not in used]; w = (w > 0).astype(np.float32); out = blur(out, w, 5)
        keep = [{'id': i.get('id'), 'assets': {k: {'href': v['href']} for k, v in i['assets'].items() if k in ('red', 'green', 'blue', 'qa_pixel')}, 'geometry': i.get('geometry'), 'rank': (0 if i in used else 40) + i['properties'].get('eo:cloud_cover', 100) + season(i, (s0 + n0) / 2)} for i in used + rest[:12]]
        if not os.environ.get('VENOXAL_LANDSAT_ITEMS') or keep:
            json.dump(keep, open(f + '.json.part', 'w')); os.replace(f + '.json.part', f + '.json'); np.savez(f + '.part.npz', a=out.astype(np.float16), w=w.astype(np.float16)); os.replace(f + '.part.npz', f + '.npz')
        return keep, out, w


def blur(a, w, r):
    """soft copy of a picture (bands, h, w); places without picture do not count"""
    def g(m):
        for _ in range(2):
            for _ in range(2):
                n = m.shape[0]; c = np.vstack([np.zeros((1, m.shape[1])), np.cumsum(m, 0, dtype=np.float64)]); i = np.arange(n); m = ((c[np.minimum(n, i + r + 1)] - c[np.maximum(0, i - r)]) / (2 * r + 1)).T
        return m.astype(np.float32)
    k = g(w); return np.stack([np.where(k > 1e-3, g(b * w) / np.maximum(k, 1e-3), b) for b in a])


def edge(m, px):
    """0 at the edge of what a picture shows, 1 from about `px` dots on"""
    d = np.asarray(Image.fromarray((np.pad(m, 16, mode='edge') * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(px / 2)), np.float32)[16:-16, 16:-16] / 255
    return np.clip((d - .5) * 2, 0, 1) * m + 1e-3 * m


def wanted(root, bounds, size, cells):
    """colours the tiles of `bounds` should have, melted together from the regions around"""
    out = np.zeros((3, size, size), np.float32); sum_ = np.zeros((size, size), np.float32); s = 2 * E / 2 ** CELL
    X = bounds[0] + (np.arange(size) + .5) / size * (bounds[2] - bounds[0]); Y = bounds[3] - (np.arange(size) + .5) / size * (bounds[3] - bounds[1])
    for (cx, cy), (_, a, w) in cells.items():
        b = cell_bounds(cx, cy, MARGIN); u, v = (X - b[0]) / (b[2] - b[0]) * N - .5, (b[3] - Y) / (b[3] - b[1]) * N - .5
        tent = lambda q: np.clip(np.minimum(q, N - 1 - q) / (N * 2 * MARGIN / (1 + 2 * MARGIN)), 0, 1); k = tent(v)[:, None] * tent(u)[None]
        if not k.any(): continue
        i, j = np.clip(u, 0, N - 1.001), np.clip(v, 0, N - 1.001); i0, j0 = i.astype(int), j.astype(int); fu, fv = (i - i0)[None, :], (j - j0)[:, None]
        at = lambda m: (m[j0][:, i0] * (1 - fu) + m[j0][:, i0 + 1] * fu) * (1 - fv) + (m[j0 + 1][:, i0] * (1 - fu) + m[j0 + 1][:, i0 + 1] * fu) * fv
        k = k * np.clip(at(np.asarray(w, np.float32)), 0, 1); a = np.asarray(a, np.float32); out += np.stack([at(b_) for b_ in a]) * k; sum_ += k
    return out / np.maximum(sum_, 1e-6), sum_ > 1e-4


def tried(i, box, w, h):
    try: return read(i, box, w, h)
    except Exception as e: print('landsat:', i.get('id'), str(e)[:140], file=sys.stderr); return None


def read(item, bounds, w, h):
    """-> reflectance numbers, where there is a picture, where it is free of cloud"""
    ground = (bounds[2] - bounds[0]) / w / math.cosh((bounds[1] + bounds[3]) / 2 / 6378137.0); lv = min(5, int(math.log2(max(1, ground / 30 * 1.1)))) if str(item['assets']['red']['href']).startswith('http') else 0   # small copies inside the file: 60 m, 120 m ...
    bands = ['red', 'green', 'blue'] + (['qa_pixel'] if 'qa_pixel' in item['assets'] else [])
    def band(b):
        near = b == 'qa_pixel'
        with rasterio.open(signed(item['assets'][b]['href']), **({'overview_level': lv - 1} if lv > 0 else {})) as src:
            with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(*bounds, w, h), width=w, height=h, resampling=Resampling.nearest if near else Resampling.bilinear, src_nodata=1 if near else 0, nodata=1 if near else 0) as v: return v.read(1)
    with ThreadPoolExecutor(4) as ex: rows = list(ex.map(band, bands))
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
    r = np.clip(r, 0, 1.3); m = r.mean(0); ice = ok & (m > .45)
    if ice.mean() > .03:   # snow and ice are white: the haze of a low sun colours them blue or pink
        g = np.array([np.median(c[ice]) for c in r], np.float32); g = g.mean() / np.maximum(g, .05) * np.array([.985, 1, 1.02]); r = r * np.clip(g, .6, 1.7)[:, None, None].astype(np.float32)
    lum = np.maximum(r.mean(0), 1e-3)
    t = np.where(lum < .25, (lum / .25) ** .62 * .42, .42 + .5 * np.tanh((lum - .25) / .58)); c = r * (t / lum); grey = c.mean(0); return np.clip(grey + (c - grey) * (.3 + .42 * np.clip((lum - .04) / .14, 0, 1)), 0, 1)   # shadows are only lit by the blue sky: less colour there


def plug(out, wt):
    """small holes inside a picture get the colours around them: the blue of the wide map would shine through as a dark crack"""
    hole = wt <= 0
    if not hole.any() or hole.all(): return out, wt
    w = (~hole).astype(np.float32); near = np.asarray(Image.fromarray((w * 255).astype(np.uint8)).resize((max(1, w.shape[1] // 32), max(1, w.shape[0] // 32)), Image.BOX).resize(w.shape[::-1], Image.BILINEAR)) / 255.
    small = hole & (near > .4); rim = ~shrink(~small, 5); far = blur(out, w * ~rim, 16); fill = blur(out, w * ~rim, 5); k = blur(np.stack([w * ~rim]), np.ones_like(w), 5)[0]; k = np.clip(k * 8, 0, 1)   # the rim is dark: it goes too
    fill = np.where(np.isfinite(fill), fill, 0) * k + far * (1 - k); out = out.copy(); wt = wt.copy(); out[:, rim] = fill[:, rim]; wt[small] = .02
    return out, wt


def block(root, z, bx, by, n, want):
    s = 2 * E / 2 ** z; x0, y1 = -E + bx * s, E - by * s; pad = 64; size = 256 * n + 2 * pad; q = s * pad / 256; box = (x0 - q, y1 - s * n - q, x0 + s * n + q, y1 + q); cs = 2 * E / 2 ** CELL   # read a little more than needed: neighbouring blocks then agree at their border
    lim = lambda v: max(0, min(2 ** CELL - 1, v)); m = MARGIN; cells = {}
    for cx in range(math.floor((box[0] + E) / cs - m), math.floor((box[2] + E) / cs + m - 1e-9) + 1):
        for cy in range(lim(math.floor((E - box[3]) / cs - m)), lim(math.floor((E - box[1]) / cs + m - 1e-9)) + 1): cells[(cx % 2 ** CELL, cy)] = cell(root, cx % 2 ** CELL, cy)
    home = (int(((box[0] + box[2]) / 2 + E) / cs) % 2 ** CELL, lim(int((E - (box[1] + box[3]) / 2) / cs))); items, seen = [], set()
    for k in sorted(cells, key=lambda k: k != home):
        for i in cells[k][0]:
            if i['id'] not in seen and footprint(i, box, 16).any(): seen.add(i['id']); items.append(i)
    items.sort(key=lambda i: (i.get('rank', 0), str(i['id'])))   # the same order everywhere: at the border of two blocks both show the same picture
    ref, known = wanted(root, box, size, cells); out = np.zeros((3, size, size), np.float32); wt = np.zeros((size, size), np.float32); rest = np.zeros_like(out); spare = np.zeros((size, size), bool); soft = max(8, size // 24)
    def match(c, m):
        """light and colour over a wide area come from the region, all detail from the picture: pictures of different days meet without a line"""
        w = (m & known).astype(np.float32)
        if w.sum() < 50: return c
        few = lambda a: a.reshape(*a.shape[:-2], size // 4, 4, size // 4, 4).mean((-3, -1)); k = few(w); small = few(c * w) / np.maximum(k, 1e-6); near = few(ref * w) / np.maximum(k, 1e-6)
        g = np.clip((blur(near, k, soft // 4) + .03) / (blur(small, k, soft // 4) + .03), .35, 2.8)
        return np.clip(c * np.stack([np.asarray(Image.fromarray(b.astype(np.float32)).resize((size, size), Image.BILINEAR)) for b in g]), 0, 1)
    def add(c, m):
        nonlocal out, wt
        e = edge(m, 28) * (1 - wt); t = wt + e; out = np.where(t > 0, (out * wt + c * e) / np.maximum(t, 1e-6), out); wt = np.minimum(1, np.where(m & (t > 0), np.maximum(t, .02), t))
    for k in range(0, len(items), 3):
        if (wt > .5).mean() > .985: break
        few = np.asarray(Image.fromarray(((wt < .5) * 255).astype(np.uint8)).resize((48, 48), Image.BOX)) > 2
        with ThreadPoolExecutor(3) as ex:
            for r in ex.map(lambda i: tried(i, box, size, size), [i for i in items[k:k + 3] if (footprint(i, box) & few).any()]):
                if r is None or not r[1].any(): continue
                c = tone(r[0]); add(match(c, r[2]), r[2]); late = r[1] & ~spare; rest[:, late] = match(c, r[1])[:, late] if late.any() else 0; spare |= r[1]
    if ((wt < .5) & spare).any(): add(rest, spare)   # nothing clear there in any year (a dark crack in the ice counts as shadow): better a thin cloud than a hole
    out, wt = plug(out, wt)
    done = wt > 0; full = np.mean([done[pad:-pad, pad:-pad][(y - by) * 256:(y - by + 1) * 256, (x - bx) * 256:(x - bx + 1) * 256].mean() for x, y in want])
    if full < .97: print(f'landsat: only {full * 100:.0f}% of {len(want)} tile(s) at zoom {z} have a picture ({len(items)} pictures found); the rest shows the wide map', file=sys.stderr)
    out, done = out[:, pad:-pad, pad:-pad], done[pad:-pad, pad:-pad]; im = Image.fromarray(np.moveaxis(np.concatenate([out * 255 + .5, done[None] * 255.]).clip(0, 255).astype(np.uint8), 0, 2))
    for x, y in want:
        c = (x - bx) * 256, (y - by) * 256
        if not done[c[1]:c[1] + 256, c[0]:c[0] + 256].any(): continue
        f = os.path.join(root, 'landsat', str(z), str(x), f'{y}.webp'); os.makedirs(os.path.dirname(f), exist_ok=True); im.crop((*c, c[0] + 256, c[1] + 256)).save(f + '.part', 'WEBP', quality=90, exact=True); os.replace(f + '.part', f)


if __name__ == '__main__':
    root, groups = sys.argv[1], {}
    for z, x, y in (tuple(map(int, k.split('/'))) for k in sys.argv[2:]): groups.setdefault((z, x // 4 * 4, y // 4 * 4), []).append((x, y))
    def one(g):
        (z, bx, by), want = g
        try: block(root, z, bx, by, 4, want)
        except Exception as e: print('landsat:', str(e)[:200], file=sys.stderr)
    with ThreadPoolExecutor(3) as ex: list(ex.map(one, groups.items()))
