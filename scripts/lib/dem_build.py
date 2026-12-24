# B1: better DEM tiles, written in the SAME Terrarium PNG encoding as AWS terrarium (h = R*256 + G + B/256 - 32768), so every
# consumer (Blender "place", the offline "dem" map, island builder) can use them by name:
#   cop30      Copernicus GLO-30 DSM (public COGs on AWS open data, 1x1 degree files; sea = no file = 0 m)
#   arcticdem  ArcticDEM v4.1 mosaic 32 m (PGC, public COGs, EPSG:3413 100 km tiles; > 60 N)
#   demauto    terrarium where it is good; where a terrarium tile is junk (constant / flat non-zero, e.g. z12/1699/162 is ~27 m
#              everywhere near 83.7 N) -> arcticdem north of 60 N, else cop30
# usage: python dem_build.py <tilesDir> <source/z/x/y> ...      (rasterio python: ~/.venoxal/geoenv)
import sys, os, math, json
import numpy as np
from PIL import Image
import rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.warp import transform as wtransform
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR'); os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '3')
TD = sys.argv[1]
ORIG = math.pi * 6378137.0
def log(*a): print('[dem]', *a, file=sys.stderr, flush=True)

def merc_bounds(z, x, y):
    s = 2 * ORIG / 2 ** z; return (-ORIG + x * s, ORIG - (y + 1) * s, -ORIG + (x + 1) * s, ORIG - y * s)
def tile_ll(z, x, y):
    n = 2 ** z; lon0, lon1 = x / n * 360 - 180, (x + 1) / n * 360 - 180
    lat = lambda yy: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * yy / n))))
    return lon0, lat(y + 1), lon1, lat(y)
def encode(h):
    v = np.clip(h + 32768.0, 0, 65535.99); r = np.floor(v / 256); g = np.floor(v - r * 256); b = np.floor((v - r * 256 - g) * 256)
    return np.stack([r, g, b], -1).astype(np.uint8)
def decode(p):
    a = np.asarray(Image.open(p).convert('RGB'), dtype=np.float32); return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
_missing = set()
def warp(hrefs, z, x, y, nodata):
    """max over sources of the warped heights (sources do not overlap), nan where none has data"""
    out = np.full((256, 256), np.nan, np.float32); tr = from_bounds(*merc_bounds(z, x, y), 256, 256)
    for h in hrefs:
        if h in _missing: continue
        try:
            with rasterio.open(h) as src:
                with WarpedVRT(src, crs='EPSG:3857', transform=tr, width=256, height=256, resampling=Resampling.bilinear, src_nodata=nodata if nodata is not None else src.nodata, nodata=-32767) as v:
                    a = v.read(1).astype(np.float32)
            a[a <= -32000] = np.nan
            out = np.where(np.isnan(out), a, out)
        except Exception as e:
            _missing.add(h)   # sea (no file) or not reachable
    return out

GEOID = 'https://cdn.proj.org/us_nga_egm08_25.tif'   # PROJ data CDN, EGM2008 2.5' (public)
def cop_hrefs(z, x, y):
    w, s, e, n = tile_ll(z, x, y); out = []
    for la in range(int(math.floor(s)), int(math.floor(n)) + 1):
        for lo in range(int(math.floor(w)), int(math.floor(e)) + 1):
            ns = f'N{la:02d}' if la >= 0 else f'S{-la:02d}'; ew = f'E{lo:03d}' if lo >= 0 else f'W{-lo:03d}'
            nm = f'Copernicus_DSM_COG_10_{ns}_00_{ew}_00_DEM'; out.append(f'https://copernicus-dem-30m.s3.amazonaws.com/{nm}/{nm}.tif')
    return out
def adem_hrefs(z, x, y, res='32m'):
    w, s, e, n = tile_ll(z, x, y); lons = [w, e, w, e, (w + e) / 2]; lats = [s, s, n, n, (s + n) / 2]
    xs, ys = wtransform('EPSG:4326', 'EPSG:3413', lons, lats); names = set()
    for X, Y in zip(xs, ys): names.add(f'{int(math.floor((Y + 4e6) / 1e5)) + 1:02d}_{int(math.floor((X + 4e6) / 1e5)) + 1:02d}')
    return [f'https://pgc-opendata-dems.s3.us-west-2.amazonaws.com/arcticdem/mosaics/v4.1/{res}/{t}/{t}_{res}_v4.1_dem.tif' for t in sorted(names)]

def junk(h):
    """a terrarium tile that cannot be real terrain: (almost) constant and not sea level, or a few repeated values only"""
    if h is None: return True
    sd = float(np.nanstd(h)); mu = float(np.nanmean(h))
    if sd < 0.5 and abs(mu) > 1.0: return True
    if len(np.unique(np.round(h[::8, ::8]))) <= 2 and abs(mu) > 1.0: return True
    return False

made = 0; stats = {}
for key in sys.argv[2:]:
    src, z, x, y = key.split('/'); z, x, y = int(z), int(x), int(y)
    out = os.path.join(TD, src, str(z), str(x), f'{y}.png')
    if os.path.exists(out): continue
    lat_c = (tile_ll(z, x, y)[1] + tile_ll(z, x, y)[3]) / 2
    h = None; used = src
    if src == 'demauto':
        tp = os.path.join(TD, 'terrarium', str(z), str(x), f'{y}.png')
        th = decode(tp) if os.path.exists(tp) else None
        if not junk(th): h = th; used = 'terrarium'
        else: src_alt = 'arcticdem' if lat_c > 60 else 'cop30'; used = src_alt
    if h is None:
        which = used if src == 'demauto' else src
        h = warp(adem_hrefs(z, x, y) if which == 'arcticdem' else cop_hrefs(z, x, y), z, x, y, -9999 if which == 'arcticdem' else None)
        if which == 'arcticdem' and np.isnan(h).all(): h = warp(cop_hrefs(z, x, y), z, x, y, None); used = 'cop30'
        elif which == 'arcticdem':   # ArcticDEM is height above the WGS84 ellipsoid: subtract the EGM2008 geoid -> height above sea level
            n = warp([GEOID], z, x, y, None)
            if np.isnan(n).all(): log('WARNING geoid grid not reachable (cdn.proj.org): ArcticDEM heights stay ellipsoidal (~+27 m at 83 N)')
            else: h = h - np.nan_to_num(n, nan=float(np.nanmean(n)))
            h = np.where(np.abs(h) < 1.5, np.minimum(h, 0.0) * 0 + np.where(h > 0.6, h, 0.0), h)   # +-1.5 m around sea level: sea / sea ice = 0
        h = np.nan_to_num(h, nan=0.0)   # no data = sea level
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(encode(h), 'RGB').save(out)
    stats[used] = stats.get(used, 0) + 1; made += 1
log(f'built {made} DEM tile(s): ' + ', '.join(f'{k} {v}' for k, v in stats.items()))
