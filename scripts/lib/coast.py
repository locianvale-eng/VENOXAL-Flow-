"""Where the sea is, for the Sentinel-2 reader: open water of a satellite picture shows sun glint, clouds and picture edges, so it is painted as even sea.
Land with 10 m per dot: ESA WorldCover 2021 (CC BY 4.0). The sea itself starts from the outlines of the ready-made map, so lakes and rivers stay as they are."""
import json, math, os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from PIL import Image, ImageDraw, ImageFilter

COVER = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif'
MAP = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps/world-hd.json')
E, R = 20037508.342789244, 6378137.0
SEA = (13, 41, 69)
_rings = None


def rings():
    """outlines of all countries: (box, points in web-map metres), islands of every size"""
    global _rings
    if _rings is None:
        t = json.load(open(MAP)); s, o = t['transform']['scale'], t['transform']['translate']; arcs = []
        for a in t['arcs']: q = np.cumsum(np.array(a, float), 0) * s + o; arcs.append(q)
        _rings = []
        for g in t['objects']['countries']['geometries']:
            for poly in g.get('arcs', []) if g['type'] == 'MultiPolygon' else [g['arcs']] if g['type'] == 'Polygon' else []:
                p = np.concatenate([arcs[i] if i >= 0 else arcs[~i][::-1] for i in poly[0]])
                x = p[:, 0] / 180 * E; y = np.log(np.tan(np.pi / 4 + np.radians(np.clip(p[:, 1], -85, 85)) / 2)) * R; _rings.append(((x.min(), y.min(), x.max(), y.max()), np.stack([x, y], 1)))
    return _rings


def outline(box, w, h, wide=0):
    """land of the ready-made map, `wide` metres larger on all sides"""
    im = Image.new('L', (w, h)); d = ImageDraw.Draw(im); k = (box[2] - box[0]) / w; m = wide * 1.5 / math.cos(lat_of((box[1] + box[3]) / 2))
    for dx in (0, -2 * E, 2 * E):
        for b, p in rings():
            if b[2] + dx < box[0] - m or b[0] + dx > box[2] + m or b[3] < box[1] - m or b[1] > box[3] + m: continue
            q = [((x + dx - box[0]) / k, (box[3] - y) / k) for x, y in p]
            if len(q) < 3: continue
            d.polygon(q, fill=255, outline=255)
            if wide: d.line(q + q[:1], fill=255, width=max(1, round(2 * wide / math.cos(lat_of((box[1] + box[3]) / 2)) / k)), joint='curve')
    return np.asarray(im) > 0


def lat_of(y): return math.atan(math.sinh(y / R))


def cover(box, w, h):
    """True where WorldCover sees land; None where it has no data at all (Antarctica, a few far islands)"""
    lo0, lo1 = box[0] / E * 180, box[2] / E * 180; la0, la1 = math.degrees(lat_of(box[1])), math.degrees(lat_of(box[3])); out = np.zeros((h, w), bool); known = [False]
    names = {(a, ((o + 180) % 360) - 180) for a in range(math.floor(la0 / 3) * 3, math.floor(la1 / 3) * 3 + 1, 3) for o in range(math.floor(lo0 / 3) * 3, math.floor(lo1 / 3) * 3 + 1, 3)}
    def one(n):
        a, o = n; url = COVER.format(f"{'N' if a >= 0 else 'S'}{abs(a):02d}{'E' if o >= 0 else 'W'}{abs(o):03d}")
        for i in range(3):
            try:
                res = (box[2] - box[0]) / w * math.cos(lat_of((box[1] + box[3]) / 2)); lv = min(5, int(math.log2(max(1, res / 10 * 1.2))))
                with rasterio.open('/vsicurl/' + url, **({'overview_level': lv - 1} if lv else {})) as src:
                    mid = o + 1.5; dx = 2 * E if mid < lo0 - 180 else -2 * E if mid > lo1 + 180 else 0
                    with WarpedVRT(src, crs='EPSG:3857', transform=from_bounds(box[0] - dx, box[1], box[2] - dx, box[3], w, h), width=w, height=h, resampling=Resampling.nearest, src_nodata=0, nodata=0) as v: return v.read(1)
            except Exception as e:
                if any(k in str(e) for k in ('404', 'does not exist', 'not recognized')): return None
                if i == 2: raise
    with ThreadPoolExecutor(4) as ex:
        for c in ex.map(one, sorted(names)):
            if c is not None: known[0] = True; out |= (c != 80) & (c != 0)
    return out if known[0] else None


def grow(m, n):
    """a mask n dots larger (or smaller with n < 0)"""
    im = Image.fromarray((m if n > 0 else ~m).astype(np.uint8) * 255); n0 = abs(n)
    while n0 > 0: s = min(n0, 4); im = im.filter(ImageFilter.MaxFilter(2 * s + 1)); n0 -= s
    a = np.asarray(im) > 0; return a if n > 0 else ~a


def soft(m, r):
    """a mask with a soft edge r dots wide"""
    return np.asarray(Image.fromarray(m.astype(np.uint8) * 255).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


def sea(box, w, h):
    """(sea, land) for a piece of the web map, or None when no sea is near. The sea is followed from the open water into bays, about 12 km deep."""
    cosl = math.cos(lat_of((box[1] + box[3]) / 2)); side = box[2] - box[0]; more = 15000 / cosl; big = (box[0] - more, box[1] - more, box[2] + more, box[3] + more)
    n = min(640, max(192, round((side + 2 * more) * cosl / 150))); k = (big[2] - big[0]) * cosl / n; far = ~outline(big, n, n, 2500)   # surely open water
    if not far.any(): return None
    try: land = cover(big, n, n)
    except Exception as e: print('coast:', str(e)[:120], file=sys.stderr); land = None
    fine = None if land is None else cover(box, w, h)
    if fine is None: return cv(far, big, box, w, h), None   # no data: only what is far from the known outlines
    water = ~land; flood = far & water
    for _ in range(max(2, min(100, round(12000 / k)))):
        nxt = grow(flood, 1) & water
        if (nxt == flood).all(): break
        flood = nxt
    return cv(grow(flood, 2), big, box, w, h) & ~fine, fine


def cv(m, big, box, w, h):
    """the part `box` of a mask over `big`, in w x h dots"""
    n = m.shape[0]; s = n / (big[2] - big[0]); c = ((box[0] - big[0]) * s, (big[3] - box[3]) * s, (box[2] - big[0]) * s, (big[3] - box[1]) * s)
    return np.asarray(Image.fromarray(m.astype(np.uint8) * 255).resize((w, h), Image.BILINEAR, box=c)) > 127


def paint(out, box, m=None, reefs=True):
    """the sea of a finished piece (3 x h x w, 0..255): water beside the coast and light shallows stay, the rest becomes even sea"""
    h, w = out.shape[1:]; m = m or sea(box, w, h)
    if m is None or not m[0].any(): return out, None
    water, land = m
    if land is None: q = out / 255.; lum = np.tensordot(np.array([.299, .587, .114]), q, 1); look = (np.maximum(q[1], q[2]) - q[0] > .03) & (lum < .5) | (lum < .12); water = water | grow(grow(look, -2), 2)   # no land map here (Bouvet): what looks like water beside the outline is water
    px = (box[2] - box[0]) / w * math.cos(lat_of((box[1] + box[3]) / 2)); r = max(1.5, 90 / px)
    near = np.zeros((h, w), np.float32) if land is None else np.clip(soft(grow(land, max(1, min(40, round(r)))), min(40, r)) * 1.6 - .3, 0, 1)
    c = out / 255.; lum = np.tensordot(np.array([.299, .587, .114], np.float32), c, 1); hue = np.maximum(c[1], c[2]) - c[0]; calm = np.clip((hue - .02) / .05, 0, 1) * np.clip((.42 - lum) / .1, 0, 1)   # water beside the coast, no glint, no surf cloud
    reef = np.clip((hue - .16) / .08, 0, 1) * np.clip((lum - .16) / .08, 0, 1) * np.clip((c[1] - c[0] - .12) / .06, 0, 1) * (abs(math.degrees(lat_of((box[1] + box[3]) / 2))) < 38)   # turquoise, not the blue of thin clouds
    if not reefs: reef = reef * 0
    reef = np.asarray(Image.fromarray((reef * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(2)), np.float32) / 255
    keep = np.maximum(near * calm, reef) if land is not None else reef; edge = soft(water, .7); a = edge * (1 - keep)
    return out * (1 - a) + np.array(SEA, np.float32)[:, None, None] * a, water


def land_of(src, n=300):
    """land of one Sentinel-2 square in its own grid, n x n"""
    from rasterio.warp import transform, transform_bounds, reproject
    b = transform_bounds(src.crs, 'EPSG:3857', *src.bounds)
    if b[0] > b[2]: b = (b[0], b[1], b[2] + 2 * E, b[3])
    m = cover(b, 512, 512); land = outline(b, 512, 512) if m is None else m; dst = np.zeros((n, n), np.uint8)
    reproject(land.astype(np.uint8), dst, src_transform=from_bounds(*b, 512, 512), src_crs='EPSG:3857', dst_transform=from_bounds(*src.bounds, n, n), dst_crs=src.crs, resampling=Resampling.max)
    return dst > 0
