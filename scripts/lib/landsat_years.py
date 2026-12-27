"""The same place in other years: web-map tiles from Landsat 4 to 9 (Collection 2 Level-2, 30 m per dot, public domain, USGS/NASA).
Every dot is the middle value of the clear pictures of the year and the years before and after, so clouds fall out; the colours are
matched to the Sentinel-2 map of today by the ground that did not change. Read through Microsoft's Planetary Computer (free, no key).
A view is read in small pieces, so one year stays well under 1.5 GB whatever its size; a very large one is read one zoom step coarser.
usage: landsat_years.py <tiles dir> <year>/z/x/y [...]      -> <tiles dir>/landsat<year>/z/x/y.webp (s2 tiles of the same z/x/y beside them)
VENOXAL_LANDSAT_ITEMS=<file.json> reads a saved search answer instead (tests)."""
import datetime, json, math, os, sys
if os.environ.get('MALLOC_ARENA_MAX') is None and __name__ == '__main__' and sys.platform == 'linux':   # freed memory goes back at once instead of staying with every thread
    os.environ['MALLOC_ARENA_MAX'] = '2'; os.execv(sys.executable, [sys.executable, *sys.argv])
os.environ.setdefault('GDAL_CACHEMAX', '96')   # MB; the default is a share of the whole memory
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from s2_tiles import E, get, lonlat
from landsat_tiles import PC, edge, footprint, read

DARK, WATER = .12, (.03, .1, .13)   # deep clear water in Landsat (root of the reflectance) and on our map
PIECE, LARGE = 896, 28e6   # dots of one piece, and dots of a view from which the next coarser zoom is read
DEEP, MOST = 5, 26   # clear pictures wanted over every dot, and at most this many files (more for a wide view)


def search(box, year, clouds=45, sun=22):
    f = os.environ.get('VENOXAL_LANDSAT_ITEMS')
    if f: return [i for i in json.load(open(f))['features'] if abs(int(i['properties']['datetime'][:4]) - year) <= 1]
    sats = ['landsat-8', 'landsat-9'] if year >= 2014 else ['landsat-4', 'landsat-5', 'landsat-7', 'landsat-8']; k = max(3, min(7, round((box[3] - box[1]) / 1.6)))
    at = lambda i, j: [box[0] + (box[2] - box[0]) * i / k, box[1] + (box[3] - box[1]) * j / k, box[0] + (box[2] - box[0]) * (i + 1) / k, box[1] + (box[3] - box[1]) * (j + 1) / k]
    def ask(q):
        b, y = q
        try: return json.loads(get(f'{PC}/stac/v1/search', {'collections': ['landsat-c2-l2'], 'bbox': b, 'limit': 40, 'datetime': f'{y}-01-01T00:00:00Z/{y}-12-31T23:59:59Z', 'query': {'platform': {'in': sats}, 'eo:cloud_cover': {'lt': clouds}, 'view:sun_elevation': {'gt': sun}}, 'sortby': [{'field': 'eo:cloud_cover', 'direction': 'asc'}]}, timeout=40))['features']
        except Exception as e: print('landsat: search:', str(e)[:140], file=sys.stderr); return []
    with ThreadPoolExecutor(16) as ex: got = {i['id']: i for part in ex.map(ask, [(at(i, j), y) for y in (year, year - 1, year + 1) for i in range(k) for j in range(k)]) for i in part}
    return [i for i in got.values() if all(b in i['assets'] for b in ('red', 'green', 'blue', 'qa_pixel'))]


def rank(i, year, lat):
    """fewer clouds, the year itself, high summer outside the tropics (one season in all years, or snow and dry grass would look like change)"""
    d = datetime.date.fromisoformat(i['properties']['datetime'][:10]); n = abs(d.timetuple().tm_yday - (205 if lat > 0 else 22)) % 365; far = min(n, 365 - n) * min(1, max(0, abs(lat) - 18) / 15)
    slc = 25 if i['properties'].get('platform') == 'landsat-7' and d >= datetime.date(2003, 6, 1) else 0   # Landsat 7 has gaps in every picture since then
    return i['properties'].get('eo:cloud_cover', 100) + abs(d.year - year) * 8 + far * .5 + slc


def choose(items, box, year, lat):
    """first one picture for every place, then more over each, so that clouds fall out of the middle value"""
    most = int(max(MOST, min(110, 3.4 * (box[2] - box[0]) * (box[3] - box[1]) * math.cos(math.radians(lat)) ** 2 / 1.75e5 ** 2))); left = sorted(items, key=lambda i: (rank(i, year, lat), i['id'])); foot = {i['id']: footprint(i, box, 32) for i in left}; have = np.zeros((32, 32), int); out = []
    for deep in (1, 2, 3, DEEP):
        for i in left:
            if len(out) >= most or (have >= deep).all(): break
            m = foot[i['id']]
            if i not in out and (m & (have < deep)).mean() > .012: out.append(i); have += m
    return out


def tried(i, box, w, h):
    try: return read(i, box, w, h)
    except Exception as e: print('landsat:', i.get('id'), str(e).split('?')[0][:140], file=sys.stderr); return None


def middle(items, box, w, h):
    """`middle_of` piece by piece: only the pictures of one piece are in memory at a time"""
    if w <= PIECE and h <= PIECE: return middle_of(items, box, w, h)
    out = np.zeros((3, h, w), np.float32); seen = np.zeros((h, w), bool); k = (box[2] - box[0]) / w
    for y in range(0, h, PIECE):
        for x in range(0, w, PIECE):
            x1, y1 = min(w, x + PIECE), min(h, y + PIECE); b = (box[0] + x * k, box[3] - y1 * k, box[0] + x1 * k, box[3] - y * k); part = [i for i in items if footprint(i, b, 24).any()]
            p, ok = middle_of(part, b, x1 - x, y1 - y) if part else (None, None)
            if p is not None: out[:, y:y1, x:x1] = p; seen[y:y1, x:x1] = ok
            del p, ok
    return (out, seen) if seen.any() else (None, None)


def middle_of(items, box, w, h):
    """the middle value of the clear pictures, dot by dot, in strips; where nothing is clear: the middle of all"""
    with ThreadPoolExecutor(8) as ex: got = [r for r in ex.map(lambda i: tried(i, box, w, h), items) if r is not None and r[1].any()]
    if not got: return None, None
    out = np.zeros((3, h, w), np.float32); seen = np.zeros((h, w), bool)
    for y in range(0, h, 128):
        s = np.s_[y:y + 128]; ok = np.stack([r[2][s] for r in got]); any_ = np.stack([r[1][s] for r in got]); ok = np.where(ok.any(0), ok, any_); n = ok.sum(0); seen[s] = n > 0
        for b in range(3):
            a = np.stack([r[0][b][s] for r in got]).astype(np.float32); a[~ok] = 1e9; a.sort(0); k = np.maximum(n - 1, 0); at = lambda j: np.take_along_axis(a, j[None], 0)[0]; out[b][s] = np.where(n > 0, (at(k // 2) + at((k + 1) // 2)) / 2, 0)
    return out * 2.75e-5 - .2, seen


def matched(p, ok, ref, sure):
    """light and colour like the map of today, measured only on ground that stayed as it was"""
    k = 4; few = lambda a: a[..., ::k, ::k]; use = few(ok & sure); C, R = np.clip(few(p), 0, 1) ** .5, few(ref)
    if use.sum() < 200: return np.clip(np.clip(p, 0, 1) ** .5 * 1.35, 0, 1)
    keep = use.copy()   # a straight line for each colour: from deep water, the same in all years, through the ground of today
    for _ in range(5):
        fit = [float(np.clip((np.median(r[keep]) - k0) / max(np.median(a[keep]) - DARK, .02), .6, 3)) for a, r, k0 in zip(C, R, WATER)]
        d = sum(np.abs((a - DARK) * g + k0 - r) for a, r, g, k0 in zip(C, R, fit, WATER)); keep = use & (d <= np.percentile(d[use], 55))
    # bright salt and snow stay white
    for y in range(0, p.shape[1], 256):   # in strips, in place
        out = np.stack([(np.clip(a, 0, 1) ** .5 - DARK) * g + k0 for a, g, k0 in zip(p[:, y:y + 256], fit, WATER)]); m = out.mean(0); out = m + (out - m) * (1 - .85 * np.clip((m - .58) / .22, 0, 1)); p[:, y:y + 256] = np.where(out > .85, .85 + .15 * np.tanh((out - .85) / .15), np.maximum(out, 0))
    return p


def today(root, z, x0, y0, nx, ny):
    if z <= 8:   # seen from far: the ready-made satellite map of the app lies around it, so its colours count
        f = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps/satellite.webp'); im = Image.open(f).convert('RGB'); W, H = im.size; a = np.asarray(im); k = 2 ** z * 256
        lon = (((np.arange(256 * nx) + .5) / k + x0 / 2 ** z) % 1 * W).astype(int) % W; lat = np.arctan(np.sinh(np.pi * (1 - 2 * ((np.arange(256 * ny) + .5) / k + y0 / 2 ** z)))); row = np.clip((.5 - lat / np.pi) * H, 0, H - 1).astype(int)
        return np.moveaxis(a[row][:, lon], 2, 0).astype(np.float32) / 255, np.ones((256 * ny, 256 * nx), bool)
    im = Image.new('RGBA', (256 * nx, 256 * ny))
    for i in range(nx):
        for j in range(ny):
            f = os.path.join(root, 's2', str(z), str((x0 + i) % 2 ** z), f'{y0 + j}.webp')
            if os.path.exists(f): im.paste(Image.open(f).convert('RGBA'), (i * 256, j * 256))
    a = np.asarray(im); return np.moveaxis(a[..., :3], 2, 0).astype(np.float32) / 255, a[..., 3] > 200


def coarser(root, y, z, want):
    """the tiles of zoom z, cut out of zoom z - 1 (a quarter of the memory and of the time)"""
    up = sorted({(x // 2, t // 2) for x, t in want}); name = lambda z, x, t: os.path.join(root, f'landsat{y}', str(z), str(x % 2 ** z), f'{t}.webp')
    todo = [q for q in up if not os.path.exists(name(z - 1, *q))]
    if todo: year(root, y, z - 1, todo)
    for x, t in want:
        if not os.path.exists(name(z - 1, x // 2, t // 2)): continue
        a = Image.open(name(z - 1, x // 2, t // 2)).convert('RGBA'); f = name(z, x, t); c = (x % 2) * 128, (t % 2) * 128; im = a.resize((256, 256), Image.BICUBIC, box=(*c, c[0] + 128, c[1] + 128))
        if np.asarray(im)[..., 3].mean() < 5: continue
        os.makedirs(os.path.dirname(f), exist_ok=True); im.save(f + '.part', 'WEBP', quality=88, exact=True); os.replace(f + '.part', f)


def year(root, y, z, want):
    x0, x1 = min(t[0] for t in want), max(t[0] for t in want); y0, y1 = min(t[1] for t in want), max(t[1] for t in want); nx, ny = x1 - x0 + 1, y1 - y0 + 1
    if nx * ny * 65536 > LARGE and z > 5: return coarser(root, y, z, want)
    s = 2 * E / 2 ** z; box = (-E + x0 * s, E - (y1 + 1) * s, -E + (x1 + 1) * s, E - y0 * s); (w, n), (e, so) = lonlat(z, x0, y0), lonlat(z, x1 + 1, y1 + 1); lat = (n + so) / 2
    items = choose(search([w, so, e, n], y), box, y, lat); p, ok = middle(items, box, 256 * nx, 256 * ny) if items else (None, None)
    if p is not None:   # places that no chosen picture shows: ask for exactly these, clouds or not
        need = np.zeros_like(ok)
        for tx, ty in want: need[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256] = True
        for _ in range(2):
            hole = need & ~ok
            if hole.mean() < .0015: break
            r, c = np.where(hole); part = np.s_[r.min():r.max() + 1, c.min():c.max() + 1]; k = s / 256; b = (box[0] + c.min() * k, box[3] - (r.max() + 1) * k, box[0] + (c.max() + 1) * k, box[3] - r.min() * k); g = lambda X, Y: (X / E * 180, math.degrees(math.atan(math.sinh(Y / 6378137.0)))); (bw, bs), (be, bn) = g(b[0], b[1]), g(b[2], b[3])
            seen = {i['id'] for i in items}; left = [i for i in search([bw, bs, be, bn], y, 85, 12) if i['id'] not in seen]; small = np.asarray(Image.fromarray((hole[part] * 255).astype(np.uint8)).resize((32, 32), Image.BOX)) > 60; more = []; got = np.zeros((32, 32), int)
            for i in sorted(left, key=lambda i: rank(i, y, lat)):
                m = footprint(i, b, 32) & small & (got < 3)
                if m.any() and len(more) < 24: more.append(i); got += footprint(i, b, 32)
            if not more: break
            q, qk = middle(more, b, c.max() + 1 - c.min(), r.max() + 1 - r.min()); items = items + more
            if q is None: break
            put = hole[part] & qk; p[(slice(None), *part)][:, put] = q[:, put]; ok[part] |= put
    if p is None: print(f'landsat: no picture of {y} here', file=sys.stderr); return
    out = matched(p, ok, *today(root, z, x0, y0, nx, ny)); alpha = np.minimum(ok, edge(np.pad(ok, 40, mode='edge'), 48)[40:-40, 40:-40]); done = np.empty((*ok.shape, 4), np.uint8)
    for b in range(3): done[..., b] = (out[b] * 255 + .5).clip(0, 255)
    done[..., 3] = alpha * 255; del out, p, alpha; im = Image.fromarray(done)
    d = os.path.join(root, f'landsat{y}', 'scenes'); os.makedirs(d, exist_ok=True); json.dump([{'id': i['id'], 'date': i['properties']['datetime'][:10]} for i in items], open(os.path.join(d, f'{z}-{x0}-{y0}-{nx}x{ny}.json'), 'w'))
    for tx, ty in want:
        c = (tx - x0) * 256, (ty - y0) * 256
        if ok[c[1]:c[1] + 256, c[0]:c[0] + 256].mean() < .02: continue
        f = os.path.join(root, f'landsat{y}', str(z), str(tx % 2 ** z), f'{ty}.webp'); os.makedirs(os.path.dirname(f), exist_ok=True); im.crop((*c, c[0] + 256, c[1] + 256)).save(f + '.part', 'WEBP', quality=88, exact=True); os.replace(f + '.part', f)


if __name__ == '__main__':
    root, groups = sys.argv[1], {}
    for a in sys.argv[2:]: y, z, x, t = map(int, a.split('/')); groups.setdefault((y, z), []).append((x, t))
    for (y, z), want in groups.items():
        try:
            try: year(root, y, z, want)
            except MemoryError:
                print(f'landsat: not enough memory for {y}, reading it coarser', file=sys.stderr); coarser(root, y, z, want)
        except MemoryError: print(f'landsat: memory: not enough for {y}', file=sys.stderr)
        except Exception as e: print('landsat:', y, str(e).split('?')[0][:200], file=sys.stderr)
