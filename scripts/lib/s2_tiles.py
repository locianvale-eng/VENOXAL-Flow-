"""Web-map tiles from Sentinel-2 L2A pictures (10 m per pixel, free also in monetised videos).
usage: s2_tiles.py <tiles dir> z/x/y [z/x/y ...]      -> <tiles dir>/s2/z/x/y.webp, scenes used in <tiles dir>/s2/scenes/<square>.json
For every 100 km square the least cloudy pictures are chosen: STAC search first; where that host is not reachable the public
bucket is listed instead. Only the needed parts of the pictures are read. On coasts and islands the pictures are chosen by how clear the LAND is
(a cloudy sea does not matter, a cloud over a small island does), clouds are taken from the next picture, and open water is painted as even sea (coast.py)."""
import datetime, io, json, math, os, sys, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image
import coast

STAC = 'https://earth-search.aws.element84.com/v1/search'
BUCKET = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com'
E = 20037508.342789244
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR'); os.environ.setdefault('GDAL_HTTP_MULTIPLEX', 'YES')
os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '3'); os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif')
if os.environ.get('SSL_CERT_FILE'): os.environ.setdefault('CURL_CA_BUNDLE', os.environ['SSL_CERT_FILE'])


def get(url, data=None, timeout=25):
    req = urllib.request.Request(url, data=data and json.dumps(data).encode(), headers={'Content-Type': 'application/json'} if data else {})
    return again(lambda: urllib.request.urlopen(req, timeout=timeout).read())


def again(f, tries=3):
    """a broken connection is not an answer: ask up to three times"""
    for i in range(tries):
        try: return f()
        except Exception as e:
            if i == tries - 1 or isinstance(e, urllib.error.HTTPError) and e.code < 500 and e.code != 429: raise
            time.sleep(.6 * 3 ** i)


def lonlat(z, x, y):
    n = 2 ** z
    return x / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))


def utm(lon, lat):
    """zone, band, easting, northing (WGS84)"""
    lon = (lon + 180) % 360 - 180
    zone = int((lon + 180) // 6) + 1
    if 56 <= lat < 64 and 3 <= lon < 12: zone = 32
    if 72 <= lat < 84 and 0 <= lon < 42: zone = 31 if lon < 9 else 33 if lon < 21 else 35 if lon < 33 else 37
    band = 'CDEFGHJKLMNPQRSTUVWX'[min(19, max(0, int((lat + 80) // 8)))]
    a, f = 6378137.0, 1 / 298.257223563; e2 = f * (2 - f); ep = e2 / (1 - e2); k0 = 0.9996
    p, l = math.radians(lat), math.radians(lon - (zone * 6 - 183))
    N = a / math.sqrt(1 - e2 * math.sin(p) ** 2); T = math.tan(p) ** 2; C = ep * math.cos(p) ** 2; A = l * math.cos(p)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * math.sin(2 * p)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * math.sin(4 * p) - 35 * e2 ** 3 / 3072 * math.sin(6 * p))
    x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep) * A ** 5 / 120) + 500000
    y = k0 * (M + N * math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24)) + (0 if lat >= 0 else 1e7)
    return zone, band, x, y


def square(lon, lat):
    """Sentinel-2 square (MGRS 100 km): e.g. 43RGM"""
    zone, band, x, y = utm(lon, lat)
    col = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(zone - 1) % 3][min(7, max(0, int(x // 1e5) - 1))]
    row = 'ABCDEFGHJKLMNPQRSTUV'[(int(y // 1e5) + (0 if zone % 2 else 5)) % 20]
    return f'{zone}{band}{col}{row}'


def info(item):
    p = item['properties']
    href = item['assets']['visual']['href'].replace('s3://sentinel-cogs', BUCKET)
    if not href.startswith(BUCKET): raise ValueError('not in the public bucket')   # some entries point to the paid original
    return {'id': item['id'], 'date': p['datetime'][:10], 'cloud': p.get('eo:cloud_cover', 100), 'empty': p.get('s2:nodata_pixel_percentage', 0), 'snow': p.get('s2:snow_ice_percentage', 0) or 0, 'url': href, 'seen': footprint(item)}


def footprint(item, n=24):
    """which parts of its square a picture shows: n x n dots, from the outline in its description (None when that is missing)"""
    try:
        from rasterio.warp import transform
        from rasterio.features import rasterize
        v = item['assets']['visual']; t = v.get('proj:transform') or item['properties']['proj:transform']; epsg = item['properties'].get('proj:epsg') or int(str(item['properties']['proj:code']).split(':')[1])
        g = item['geometry']; polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]; size = 109800 / n
        shapes = []
        for poly in polys: x, y = transform('EPSG:4326', f'EPSG:{epsg}', [q[0] for q in poly[0]], [q[1] for q in poly[0]]); shapes.append({'type': 'Polygon', 'coordinates': [list(zip(x, y))]})
        return rasterize(shapes, out_shape=(n, n), transform=(size, 0, t[2], 0, -size, t[5])).astype(bool)
    except Exception: return None


def no_gap(best, found, more=None):
    """all pictures of one orbit miss the same side of a square: put the ones that show that side right behind the first picture.
    Without outlines nothing changes. more() is asked for cloudier pictures when the clear ones leave a gap."""
    if not best or best[0].get('seen') is None: return best
    cover = np.any([i['seen'] for i in best if i.get('seen') is not None], axis=0); add = []
    for pool in (lambda: found, more or (lambda: [])):
        if cover.mean() > .995: break
        p = pool()
        for _ in range(3):
            gain = [(~cover & i['seen']).mean() * 100 - i['cloud'] * .1 if i.get('seen') is not None and (~cover & i['seen']).any() else -99 for i in p]
            if not gain or max(gain) <= -99: break
            i = p[int(np.argmax(gain))]; cover = cover | i['seen']; add.append(i)
            if cover.mean() > .995: break
    return best[:1] + add + best[1:]


def by_stac(sq, years, cloud=15, n_=40):
    def ask(more, n):
        out = get(STAC, {'collections': ['sentinel-2-l2a'], 'limit': n, 'query': {'grid:code': {'eq': 'MGRS-' + sq}, 'eo:cloud_cover': {'lt': cloud}, **more},
                         'datetime': f'{years[-1]}-01-01T00:00:00Z/{years[0]}-12-31T23:59:59Z', 'sortby': [{'field': 'properties.eo:cloud_cover', 'direction': 'asc'}]}, timeout=12)
        return [info(f) for f in json.loads(out)['features'] if 'sentinel-s2-l2a/' not in f['assets']['visual']['href']]
    # where two orbits meet, one of them sees only a corner of the square: ask for the full pictures by name, or the clearest 40 can all miss the same side
    # no full picture at all: then the ones of the other orbit, which show a smaller part, have to fill the side the clearest ones miss
    full = ask({'s2:nodata_pixel_percentage': {'lt': 5}}, n_) or ask({'s2:nodata_pixel_percentage': {'gt': 40}}, n_); ids = {i['id'] for i in full}
    return full + [i for i in ask({}, n_) if i['id'] not in ids]


def by_bucket(sq, years, lat):
    import re
    zone, band, rest = re.match(r'(\d+)(.)(..)', sq).groups()
    # sunny half of the year first: summer away from the tropics, dry season near them
    months = [4, 5, 6, 7, 8, 9] if lat > 35 else [10, 11, 12, 1, 2, 3] if lat < -23 else [1, 2, 3, 11, 12, 4] if lat > 0 else [6, 7, 8, 9, 5, 10]
    if lat > 35: months = [6, 7, 8, 5, 9, 4]
    found = []; have = re.findall(r'<Prefix>[^<]*/(\d{4})/</Prefix>', get(f'{BUCKET}/?list-type=2&delimiter=/&prefix=sentinel-s2-l2a-cogs/{zone}/{band}/{rest}/').decode())
    years = [y for y in years if str(y) in have]   # open sea has no pictures at all: one question is enough
    def month(ym):
        y, m = ym
        xml = get(f'{BUCKET}/?list-type=2&delimiter=/&prefix=sentinel-s2-l2a-cogs/{zone}/{band}/{rest}/{y}/{m}/').decode()   # fails: do not store half a list
        ids = [p.rstrip('/').split('/')[-1] for p in re.findall(r'<CommonPrefixes><Prefix>([^<]+)<', xml)]
        def one(i):
            try: return info(json.loads(get(f'{BUCKET}/sentinel-s2-l2a-cogs/{zone}/{band}/{rest}/{y}/{m}/{i}/{i}.json')))
            except Exception: return None
        with ThreadPoolExecutor(8) as ex: return [x for x in ex.map(one, ids) if x]
    for two in (months[:2], months[2:4], months[4:]):   # the best season first, over three years, so neighbours look alike
        for y in years:
            with ThreadPoolExecutor(3) as ex: found += [i for l in ex.map(month, [(y, m) for m in two]) for i in l]
            if any(i['cloud'] < 4 and i['empty'] < 5 and i['snow'] < 12 for i in found): return found
    return found


def classes(sc, n):
    """what every dot of the picture shows (0 nothing, 3 shadow, 6 water, 8 to 10 cloud ...), n x n over the whole square"""
    with rasterio.open('/vsicurl/' + sc['url'].replace('TCI.tif', 'SCL.tif')) as src: return src.read(1, out_shape=(n, n))


CLOUD = (1, 3, 8, 9, 10)
_land = {}


def land(sc, n=549):
    """land of the square of this picture (n x n) and its share of the square; None when it cannot be known"""
    sq = sc['id'].split('_')[1]
    if sq not in _land:
        def ask():
            with rasterio.open('/vsicurl/' + sc['url']) as src: return coast.land_of(src, n)
        _land[sq] = again(ask)
    return _land[sq]


def clearest(found, ground, off, most=8):
    """pictures that together show the land without clouds: the clearest first, then the ones that show what is still hidden"""
    all_ = max(1, ground.sum()); seen = {}; any_ = {}; best = []; left = ground.copy()
    def look(i):
        try: c = again(lambda: classes(i, ground.shape[0]), 2)
        except Exception: return i['id'], None
        bad = np.isin(c, CLOUD); any_[i['id']] = c > 0; return i['id'], ground & (c > 0) & ~(coast.grow(bad, 1) if bad.any() else bad)
    order = sorted(found, key=lambda i: i['cloud'] + i['empty'] * .2 + max(0, off(i) - 1) * 1.5)
    # half of the first look for pictures that fill the other side: where two orbits meet they are almost empty and never lead the list
    order = [i for p in zip(order, sorted(found, key=lambda i: -i['empty'] + i['cloud'])) for i in p]; order = list({i['id']: i for i in order}.values())
    few = 24 if ground.mean() < .2 else 12   # a coast with much land: the first ones do
    for a in range(0, min(len(order), few * 4), few):
        with ThreadPoolExecutor(12) as ex: seen.update({k: v for k, v in ex.map(look, order[a:a + few]) if v is not None})
        if seen and np.any(list(seen.values()), axis=0).sum() / all_ > .985 and max(v.sum() for v in seen.values()) / all_ > (.9 if a else .97): break
    pool = [i for i in order if i['id'] in seen]
    while pool and len(best) < most:
        gain = [(seen[i['id']] & left).sum() / all_ * 100 - max(0, off(i) - 1) * (1.2 if not best else .1) for i in pool]; k = int(np.argmax(gain))
        if best and (seen[pool[k]['id']] & left).sum() < max(2, all_ * .002): break
        i = pool.pop(k); left &= ~seen[i['id']]; best.append({**i, 'clear': round(float(seen[i['id']].sum() / all_), 4)})
    if best:   # an island of ice is one white spot in the ready picture: its light comes from the measured bands instead
        c = classes(best[0], ground.shape[0])
        c = c[ground & (c > 0) & (c != 6)]; c = c if c.size else np.zeros(1)
        if np.isin(c, (8, 9, 11)).mean() > .7 and (c == 11).mean() > .3: best = [{**i, 'ice': 1} for i in best]
    bare = ground.copy()   # land that none of them shows at all: rather a cloudy picture than a gap
    for i in best: bare &= ~any_[i['id']]
    while pool and bare.any() and len(best) < most + 3:
        i = max(pool, key=lambda i: ((any_[i['id']] & bare).sum(), -i['cloud'])); pool.remove(i)
        if not (any_[i['id']] & bare).any(): break
        bare &= ~any_[i['id']]; best.append({**i, 'clear': round(float(seen[i['id']].sum() / all_), 4)})
    return best


_stac = os.environ.get('VENOXAL_STAC') != '0'
_lost = set()   # squares whose list of pictures could not be read


BANDS = 'CDEFGHJKLMNPQRSTUVWX'


def scenes(root, sq, lat):
    """pictures of a square. Every 8 degrees the letter of the band changes, but a square that lies across the edge is only filed under one of the two letters"""
    best = scenes_of(root, sq, lat); edge = round(lat / 8) * 8
    if best or abs(lat - edge) > 1 or not -80 < edge < 80: return best
    k = BANDS.find(sq[-3]) + (-1 if lat >= edge else 1)
    return scenes_of(root, sq[:-3] + BANDS[k] + sq[-2:], lat) if 0 <= k < len(BANDS) else best


def scenes_of(root, sq, lat):
    f = os.path.join(root, 's2', 'scenes', sq + '.json')
    if os.path.exists(f):
        try:
            have = [i for i in json.load(open(f)) if i['url'].startswith(BUCKET)]
            if not have or have[0].get('v') == 5 or have[0].get('v') == 4 and (have[0].get('coast') or min(i['empty'] for i in have) < 2): return have
            if have[0].get('v') != 4 and land(have[0]).mean() > .85 and (len(have) < 6 or have[0].get('v') == 3 or min(i['empty'] for i in have) < 5): return have   # else: chosen by an older version, which did not look at the land
        except Exception: pass   # cut off by a stopped run: ask again
    this = datetime.date.today().year; years = [this - 1, this - 2, this - 3]
    global _stac
    try: found = by_stac(sq, years) if _stac else by_bucket(sq, years, lat)
    except Exception:
        _stac = False
        try: found = by_bucket(sq, years, lat)
        except Exception as e: _lost.add(sq); print('s2:', sq, str(e)[:120], file=sys.stderr); return []
    # one clear full picture first, then others to fill what it does not cover
    best_month = 7 if lat > 23 else 1 if lat < -23 else 2 if lat > 0 else 7
    off = lambda i: min((int(i['date'][5:7]) - best_month) % 12, (best_month - int(i['date'][5:7])) % 12)
    found.sort(key=lambda i: i['cloud'] + i['empty'] * 0.35 + i['snow'] * 0.7 + max(0, off(i) - 1) * 2.5)
    # half-empty pictures of one orbit all miss the same side: two full ones always belong to the six
    lead = found[:1] + [i for i in found[1:] if i['empty'] < 5][:2]
    os.makedirs(os.path.dirname(f), exist_ok=True); ids = {i['id'] for i in lead}; best = (lead + [i for i in found if i['id'] not in ids])[:6]
    cloudier = []
    def more_():
        if not cloudier and _stac: cloudier.extend(by_stac(sq, years, 70, 100))
        return cloudier
    try: best = no_gap(best, found, more_)
    except Exception as e: print('s2:', sq, 'gap', str(e)[:120], file=sys.stderr)
    best = [{**i, 'v': 5} for i in best]
    ground = None
    if found or _stac:
        try:
            if not found: found = by_stac(sq, years, 80, 100)   # always cloudy: any picture that shows the island
            ground = land(found[0]) if found else None
        except Exception as e: print('coast:', sq, str(e)[:120], file=sys.stderr)
    if ground is not None and ground.mean() < .85:   # a coast or an island
        if not ground.any(): best = []   # nothing but water: the ready-made map shows it better
        else:
            if _stac:
                try: more = by_stac(sq, years, 75, 100); ids = {i['id'] for i in found}; found += [i for i in more if i['id'] not in ids]
                except Exception: pass
            best = [{**i, 'v': 5, 'coast': 1} for i in clearest(found, ground, off)] or best
    elif ground is not None and best and best[0]['cloud'] > 4:   # rain forest: no clear picture at all, so every cloud is taken from the next one, as on a coast
        try: best = [{**i, 'v': 5, 'coast': 1} for i in clearest(found, ground, off)] or best
        except Exception as e: print('clouds:', sq, str(e)[:120], file=sys.stderr)
    part = f'{f}.{os.getpid()}'   # two readers run side by side: the other one must never see half a file
    best = [{k: v for k, v in i.items() if k != 'seen'} for i in best]
    with open(part, 'w') as o: json.dump(best, o, indent=1)
    os.replace(part, f)   # also 'nothing here', so it is not asked again
    return best


def cloudy(sc, bounds, w, h):
    """0 where the picture is clear, 1 under clouds and their shadows, soft edges"""
    ground = (bounds[2] - bounds[0]) / w / math.cosh((bounds[1] + bounds[3]) / 2 / 6378137.0); lv = min(4, int(math.log2(max(1, ground / 20 * 1.15))))
    with rasterio.open('/vsicurl/' + sc['url'].replace('TCI.tif', 'SCL.tif'), **({'overview_level': lv - 1} if lv else {})) as src:
        with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(*bounds, w, h), width=w, height=h, resampling=Resampling.nearest, src_nodata=0, nodata=0) as v: c = v.read(1)
    m = np.isin(c, CLOUD); r = max(1, min(24, round(90 / ground)))
    if not m.any(): return np.zeros((h, w), np.float32)
    m = coast.grow(coast.grow(m, -1), 1 + r) if ground < 60 else coast.grow(m, 1)   # single dots are roofs and surf, not clouds
    return coast.soft(m, max(1, r * .7))


def warp(url, bounds, w, h, ice=False):
    """the picture on the web map, and how far inside the picture each pixel is (0 at its edge, 1 from 9 km on)"""
    from rasterio.warp import transform
    ground = (bounds[2] - bounds[0]) / w / math.cosh((bounds[1] + bounds[3]) / 2 / 6378137.0)   # metres per pixel wanted
    lv = min(4, int(math.log2(max(1, ground / 10 * 1.15))))   # the picture carries 20, 40, 80 and 160 m copies: read the one that fits
    parts = []
    for u in [url.replace('TCI.tif', f'B0{b}.tif') for b in (4, 3, 2)] if ice else [url]:
        with rasterio.open('/vsicurl/' + u, **({'overview_level': lv - 1} if lv else {})) as src:
            with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(*bounds, w, h), width=w, height=h, resampling=Resampling.cubic, src_nodata=0, nodata=0) as v: parts.append(v.read((1,)) if ice else v.read((1, 2, 3)))
            crs, b = src.crs, src.bounds
    a = np.concatenate(parts)
    if ice: a = np.where(a > 0, np.clip(a.astype(np.float32) / 10500, .004, 1) ** .9 * 255, 0).astype(np.uint8)
    X, Y = np.meshgrid(np.linspace(bounds[0], bounds[2], 33), np.linspace(bounds[3], bounds[1], 33)); x, y = (np.array(q).reshape(33, 33) for q in transform('EPSG:3857', crs, X.ravel(), Y.ravel()))
    d = np.clip(np.minimum(np.minimum(x - b.left, b.right - x), np.minimum(y - b.bottom, b.top - y)) / 9000, -5, 5).astype(np.float32)
    d = np.clip(np.asarray(Image.fromarray(d).resize((w, h), Image.BILINEAR)), .001, 1)
    full = a.any(0)
    if not full.all() and full.any(): full = coast.grow(full, -2)   # the last dots at the edge of an orbit are dark: the next picture shows them
    return a, d * d * (3 - 2 * d) * full


REF = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps/satellite.webp')
G = 24  # grid of the colour match over one picture
_ref = None


def reference(b):
    """the ready-made satellite map (as the app shows it: sat 1.12, bright 1.42) over lon/lat box b, G x G"""
    global _ref
    if _ref is None: _ref = Image.open(REF).convert('RGB')
    W, H = _ref.size; box = ((b[0] + 180) / 360 * W, (90 - b[3]) / 180 * H, (b[2] + 180) / 360 * W, (90 - b[1]) / 180 * H)
    a = np.asarray(_ref.resize((G, G), Image.BILINEAR, box=(max(0, box[0]), max(0, box[1]), min(W, box[2]), min(H, box[3]))), np.float32) / 255
    l = (a @ [.299, .587, .114])[..., None]; c = np.maximum(0, (l + (a - l) * 1.12) * 1.42)
    t = np.maximum(c.max(-1, keepdims=True), 1e-3); return c * np.where(t > .5, .5 + .28 * np.tanh((t - .5) / .28), t) / t   # deserts and snow stay below white


def smooth(a, w, n=5):
    """blur that leaves out cells without weight"""
    for _ in range(n):
        p, q = np.pad(a * w, ((1, 1), (1, 1), (0, 0)), 'edge'), np.pad(w, ((1, 1), (1, 1), (0, 0)), 'edge')
        s = lambda m: sum(m[1 + i:1 + i + G, 1 + j:1 + j + G] for i in (-1, 0, 1) for j in (-1, 0, 1))
        k = s(q); a = np.where(k > 0, s(p) / np.maximum(k, 1e-6), a); w = np.minimum(1, k)
    return a


def colour(root, sc):
    """gain field that gives one picture the colours of the ready-made map: neighbours then match too"""
    shore = land(sc) if sc.get('coast') else None; f = os.path.join(root, 's2', 'scenes', sc['id'] + ('.coast.npz' if sc.get('coast') else '.npz'))
    if os.path.exists(f): d = np.load(f); return d['g'], d['b']
    from rasterio.warp import transform
    with rasterio.open('/vsicurl/' + sc['url']) as src:
        n = (4 if shore is None else 16) * G; p = np.moveaxis(src.read((1, 2, 3), out_shape=(3, n, n)), 0, 2).astype(np.float32) / 255   # small built-in overview
        X, Y = np.meshgrid(src.bounds.left + (np.arange(n) + .5) / n * (src.bounds.right - src.bounds.left), src.bounds.top - (np.arange(n) + .5) / n * (src.bounds.top - src.bounds.bottom))
        lo, la = (np.array(q) for q in transform(src.crs, 'EPSG:4326', X.ravel(), Y.ravel()))
    if lo.max() - lo.min() > 180: lo = np.where(lo < 0, lo + 360, lo)   # picture across the date line
    b = (lo.min(), la.min(), lo.max(), la.max()); p = p.reshape(-1, 3); ok = p.max(1) > 0
    if shore is not None:   # only the clear land tells how bright the picture has to be
        fit = lambda m: np.asarray(Image.fromarray(m.astype(np.uint8) * 255).resize((n, n), Image.BOX)) > 200
        c0 = classes(sc, n); ok &= (fit(shore) & ~np.isin(c0, CLOUD + (0, 6))).ravel()
    i = np.minimum(G - 1, ((lo - b[0]) / (b[2] - b[0]) * G).astype(int)); j = np.minimum(G - 1, ((b[3] - la) / (b[3] - b[1]) * G).astype(int))
    a = np.zeros((G, G, 3), np.float32); c = np.zeros((G, G, 1), np.float32); np.add.at(a, (j[ok], i[ok]), p[ok]); np.add.at(c, (j[ok], i[ok]), 1); a /= np.maximum(c, 1); r = reference(b)
    full = np.minimum(1, c / (n / G) ** 2 * 2)
    ground = ((a.max(2) > 0) & (r[..., 2] < r[..., 0] * 1.25 + .02) & (a[..., 2] < a[..., 0] * 1.35 + .02)).astype(np.float32)[..., None] * (1 if shore is None else full)
    g = np.clip(smooth(r, ground) / np.maximum(smooth(a, ground), .02), .55, 2.6) if ground.sum() > 6 else np.full((G, G, 3), 1.25, np.float32)
    if shore is not None: k = min(1, float(ground.sum()) / 14); m = ok if ok.any() else (p.max(1) > 0) & (np.asarray(Image.fromarray(shore.astype(np.uint8) * 255).resize((n, n), Image.BOX)) > 60).ravel(); most = np.percentile(p[m].max(1), 85) if m.any() else .4; g = min(1.45, max(.75, .8 / max(most, .05))) * (1 - k) + g * k   # a small island: the ready-made map is too coarse there to say anything about colours
    # brightness follows the map; the hue only a little, so grey towns stay grey
    l = (g @ np.array([.299, .587, .114], np.float32))[..., None]; g = l ** .8 * (g / l) ** .18
    os.makedirs(os.path.dirname(f), exist_ok=True); np.savez(f, g=g, b=np.array(b)); return g, np.array(b)


def tint(a, field, lon, lat):
    g, b = field; lon = np.where(lon < b[0] - 180, lon + 360, lon)
    x = np.clip((lon - b[0]) / (b[2] - b[0]) * G - .5, 0, G - 1.001); y = np.clip((b[3] - lat) / (b[3] - b[1]) * G - .5, 0, G - 1.001)
    i, j = x.astype(int), y.astype(int); u, v = (x - i)[None, :, None], (y - j)[:, None, None]
    k = (g[j][:, i] * (1 - u) + g[j][:, i + 1] * u) * (1 - v) + (g[j + 1][:, i] * (1 - u) + g[j + 1][:, i + 1] * u) * v
    c = np.moveaxis(a, 0, 2) / 255. * k; c = np.where(c > .7, .7 + .3 * np.tanh((c - .7) / .3), c)  # roofs and snow keep their detail
    return np.moveaxis((np.clip(c, 0, 1) * 255 + .5).astype(np.uint8), 2, 0)


def needed(root, first, hole, lon, lat):
    """is anything still empty inside this square?"""
    try: b = colour(root, first)[1]
    except Exception: return True   # the first picture cannot be read: take the next one
    x = np.where(lon < b[0] - 180, lon + 360, lon)
    i, j = np.flatnonzero((x > b[0]) & (x < b[2])), np.flatnonzero((lat > b[1]) & (lat < b[3]))
    return len(i) > 0 and len(j) > 0 and hole[j[0]:j[-1] + 1, i[0]:i[-1] + 1].mean() > .0003


def block(root, z, bx, by, n, want):
    """n x n tiles at once: far fewer requests"""
    s = 2 * E / 2 ** z; x0, y1 = -E + bx * s, E - by * s; size = 256 * n
    out = np.zeros((3, size, size), np.float32); wt = np.zeros((size, size), np.float32); sqs = {}
    q = max(8, min(40, round(s * n * math.cos(math.radians(lonlat(z, 0, by + n / 2)[1])) / 22000)))   # every 22 km: at the edge of a zone the squares are narrow
    for i in range(q + 1):   # also squares that only reach in with their 10 km overlap: there neighbours are blended
        for j in range(q + 1):
            lon, lat = lonlat(z, bx + n * i / q, by + n * j / q)
            for dx, dy in ((0, 0), (.05, 0), (-.05, 0), (0, .04), (0, -.04)):
                la = lat + dy; lo = lon + dx / max(.1, math.cos(math.radians(la)))
                if -80 < la < 84: sqs.setdefault(square(lo, la), la)
    lon = np.array([lonlat(z, bx + (i + .5) / 256, 0)[0] for i in range(size)]); lat_ = np.array([lonlat(z, 0, by + (j + .5) / 256)[1] for j in range(size)])
    box = (x0, y1 - s * n, x0 + s * n, y1)
    lost = []
    def rd(j):
        try:
            a, w = again(lambda: warp(j['url'], box, size, size, bool(j.get('ice')))); return (np.maximum(1, tint(a, colour(root, j), lon, lat_) if not j.get('ice') else a).astype(np.uint8), w, 1 - again(lambda: cloudy(j, box, size, size)) if j.get('coast') else None) if w.any() else None
        except Exception as e: lost.append(j['id']); print('s2:', j['id'], str(e)[:120], file=sys.stderr); return None
    with ThreadPoolExecutor(12) as ex: list(ex.map(lambda q: scenes(root, *q), sqs.items()))
    miss = np.ones((size, size), np.float32); cov = np.zeros((size, size), np.float32); kept = []   # how much of every dot is still open: under a cloud the next picture comes through
    shore = coast.sea(box, size, size) if any(i.get('coast') for sq, la in sqs.items() for i in scenes(root, sq, la)[:1]) else None; reefs = abs(lonlat(z, 0, by + n / 2)[1]) < 36
    for rank in range(11):
        if shore and shore[1] is not None and rank == (2 if reefs else 1): miss[shore[0] & ~coast.grow(shore[1], 4)] = 0   # a cloud over open water needs no second picture
        hole = miss > .02
        if hole.mean() < .0001: break
        jobs = list({sc[rank]['id']: sc[rank] for sq, lat in sorted(sqs.items()) for sc in [scenes(root, sq, lat)] if rank < len(sc) and (rank == 0 or needed(root, sc[0], hole, lon, lat_))}.values())
        with ThreadPoolExecutor(4) as ex:
            sw = np.zeros((size, size), np.float32); sc_ = sw.copy()
            for r in ex.map(rd, jobs):
                if r is None: continue
                clear = 1 if r[2] is None else r[2]; w = r[1] * miss * hole * clear; out += r[0] * w; wt += w; sw += r[1]; sc_ += r[1] * clear; cov += r[1]
                if r[2] is not None and (clear < .98).any(): kept.append((r[0], (r[1] * 255).astype(np.uint8)))
        miss *= 1 - np.where(sw > 0, sc_ / np.maximum(sw, 1e-6), 0)
    for r in kept:   # never clear in any picture: better a cloud than a hole
        hole = miss > .02
        if not hole.any(): break
        w = r[1] / 255. * miss * hole; out += r[0] * w; wt += w; miss = np.where(r[1] > 0, 0, miss).astype(np.float32)
    out = out / np.maximum(wt, 1e-6); seen = wt > 0
    # no picture here (a strip along the date line, far seas): see-through with a soft edge, the ready-made map goes on below
    a = np.clip(cov / .25, 0, 1); a = a * a * (3 - 2 * a); out = np.where(seen, out, np.array([13, 41, 69], np.float32)[:, None, None])
    if shore:
        # a cloudy rain forest coast: haze over the open sea looks like shallows and ends at the edge of the picture, so no shallows are kept there
        hazy = any(sc and sc[0].get('coast') and sc[0]['cloud'] > 4 and land(sc[0]).mean() > .15 for sq, la in sqs.items() for sc in [scenes(root, sq, la)])
        out, water = coast.paint(out, box, shore, not hazy)
        if water is not None: seen |= water; a = np.maximum(a, coast.soft(water, .7))   # sea without a picture is sea all the same
    out = np.concatenate([out + .5, a[None] * 255]).clip(0, 255).astype(np.uint8)
    im = Image.fromarray(np.moveaxis(out, 0, 2))
    for x, y in want:
        t = out[:, (y - by) * 256:(y - by + 1) * 256, (x - bx) * 256:(x - bx + 1) * 256]
        got = seen[(y - by) * 256:(y - by + 1) * 256, (x - bx) * 256:(x - bx + 1) * 256]
        if not got.any(): continue
        # a hole left by a broken connection is not open sea: do not store the tile, the next run asks again
        if (lost or _lost & sqs.keys()) and got.mean() < .9995: print(f's2: {z}/{x}/{y} not complete, not stored', file=sys.stderr); continue
        f = os.path.join(root, 's2', str(z), str(x), f'{y}.webp'); os.makedirs(os.path.dirname(f), exist_ok=True)
        im.crop(((x - bx) * 256, (y - by) * 256, (x - bx + 1) * 256, (y - by + 1) * 256)).save(f + '.part', 'WEBP', quality=90, exact=True); os.replace(f + '.part', f)


if __name__ == '__main__':
    root, keys = sys.argv[1], [tuple(map(int, k.split('/'))) for k in sys.argv[2:]]; groups = {}
    for z, x, y in keys: n = 4; groups.setdefault((z, x // n * n, y // n * n, n), []).append((x, y))
    # choose the pictures first (shared by many blocks), then read
    for (z, bx, by, n), want in groups.items(): block(root, z, bx, by, n, want)
