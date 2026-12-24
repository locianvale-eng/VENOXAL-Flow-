# A1: sharp satellite mosaic for any place/latitude from public STAC catalogues -> Web Mercator XYZ tiles.
#   python imagery_build.py <job.json>     (called by scripts/imagery.mjs; needs rasterio: ~/.venoxal/geoenv)
# job: {name, bbox:[w,s,e,n], dates:"2016-06-01/2021-08-31", zmin, zmax, source:"auto|sentinel2|landsat", maxCloud, maxScenes, outDir}
# Steps: STAC search (Microsoft Planetary Computer, signed with its free anonymous SAS token; Element84 earth-search as 2nd source)
#        -> per scene: read R,G,B + cloud/shadow mask (Sentinel SCL / Landsat QA_PIXEL) warped onto the Web Mercator tile grid of
#           the native zoom -> best-pixel mosaic (clearest scene first, deterministic) -> true-colour stretch with a gentle filmic
#           tone curve -> PNG tiles (alpha = valid) at zmin..native zoom + source.json (zooms above native are de-blocked upsamples).
import sys, os, json, math, time, urllib.request, urllib.error
import numpy as np
from PIL import Image

J = json.load(open(sys.argv[1]))
NAME, BBOX, OUT = J['name'], J['bbox'], J['outDir']
PC = 'https://planetarycomputer.microsoft.com/api/stac/v1'
ES = 'https://earth-search.aws.element84.com/v1'
R_M = 6378137.0; ORIG = math.pi * R_M
def log(*a): print('[imagery]', *a, file=sys.stderr, flush=True)

def http_json(url, body=None, tries=3):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None, headers={'Content-Type': 'application/json', 'User-Agent': 'venoxal-flow'})
            with urllib.request.urlopen(req, timeout=90) as r: return json.load(r)
        except Exception as e:
            if k == tries - 1: raise
            time.sleep(2 + 3 * k)

# ---------------------------------------------------------------- search
def search(cat, coll):
    body = {'collections': [coll], 'bbox': BBOX, 'datetime': J['dates'].replace('/', 'T00:00:00Z/') + 'T23:59:59Z', 'limit': 100,
            'query': {'eo:cloud_cover': {'lt': J.get('maxCloud', 15)}}}
    try: d = http_json(cat + '/search', body)
    except Exception as e: log(f'{cat} {coll}: search failed ({e})'); return []
    return d.get('features', [])

_tok = {}
def sign(href, coll):
    if 'blob.core.windows.net' not in href: return href
    if coll not in _tok: _tok[coll] = http_json(f'https://planetarycomputer.microsoft.com/api/sas/v1/token/{coll}')['token']   # anonymous, never printed
    return href + ('&' if '?' in href else '?') + _tok[coll]

def scene_list():
    src = J.get('source', 'auto'); out = []
    want = ['sentinel2', 'landsat'] if src == 'auto' else [src]
    for w in want:
        coll = 'sentinel-2-l2a' if w == 'sentinel2' else 'landsat-c2-l2'
        feats = search(PC, coll); cat = 'pc'
        if not feats and w == 'sentinel2': feats = search(ES, 'sentinel-2-l2a'); cat = 'es'
        log(f'{w}: {len(feats)} scene(s) via {"Planetary Computer" if cat == "pc" else "earth-search"}')
        fs_ = [(w, cat, coll, f) for f in feats]
        fs_.sort(key=lambda s: (round(s[3]['properties'].get('eo:cloud_cover', 100), 1), -(s[3]['properties'].get('view:sun_elevation') or 0), s[3]['id']))   # clearest first
        out.append((w, fs_[: J.get('maxScenes', 12)]))
    return out   # [(kind, scenes)] in preference order: Sentinel-2 (10 m) first, Landsat (30 m) as the fallback

# ---------------------------------------------------------------- tile grid (Web Mercator)
def lonlat_to_tile(lon, lat, z):
    n = 2 ** z; x = (lon + 180) / 360 * n; y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y
def grid(z):
    x0, y0 = lonlat_to_tile(BBOX[0], BBOX[3], z); x1, y1 = lonlat_to_tile(BBOX[2], BBOX[1], z)
    tx0, ty0, tx1, ty1 = int(math.floor(x0)), int(math.floor(y0)), int(math.floor(x1)), int(math.floor(y1))
    res = 2 * ORIG / (256 * 2 ** z)
    left = -ORIG + tx0 * 256 * res; top = ORIG - ty0 * 256 * res
    W, H = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
    return tx0, ty0, tx1, ty1, left, top, res, W, H

# ---------------------------------------------------------------- reading one scene onto the grid
import rasterio
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_origin
os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR'); os.environ.setdefault('GDAL_HTTP_MAX_RETRY', '4'); os.environ.setdefault('GDAL_HTTP_RETRY_DELAY', '2')
os.environ.setdefault('CPL_VSIL_CURL_ALLOWED_EXTENSIONS', '.tif,.TIF,.tiff')

def read_band(href, tr, W, H, resampling):
    with rasterio.open(href) as src:
        with WarpedVRT(src, crs='EPSG:3857', transform=tr, width=W, height=H, resampling=resampling, src_nodata=0, nodata=0) as vrt:   # src_nodata: else GDAL turns real 0s into 1s
            return vrt.read(1)

def scene_arrays(sc, tr, W, H):
    kind, cat, coll, f = sc; A = f['assets']; P = f['properties']
    if kind == 'sentinel2':
        names = ('B04', 'B03', 'B02') if 'B04' in A else ('red', 'green', 'blue')
        rgb = np.stack([read_band(sign(A[n]['href'], coll), tr, W, H, Resampling.bilinear).astype(np.float32) for n in names], -1)
        base = float(P.get('s2:processing_baseline', '0') or 0)
        off = 1000.0 if base >= 4.0 else 0.0
        valid = rgb.max(-1) > 0
        refl = (rgb - off) / 10000.0
        scl_n = 'SCL' if 'SCL' in A else 'scl'
        scl = read_band(sign(A[scl_n]['href'], coll), tr, W, H, Resampling.nearest)
        bad = np.isin(scl, [0, 1, 3, 8, 9, 10])
    else:
        rgb = np.stack([read_band(sign(A[n]['href'], coll), tr, W, H, Resampling.bilinear).astype(np.float32) for n in ('red', 'green', 'blue')], -1)
        valid = rgb.max(-1) > 0
        refl = rgb * 0.0000275 - 0.2
        qa = read_band(sign(A['qa_pixel']['href'], coll), tr, W, H, Resampling.nearest).astype(np.uint32)
        bad = ((qa & 1) | ((qa >> 1) & 1) | ((qa >> 2) & 1) | ((qa >> 3) & 1) | ((qa >> 4) & 1)).astype(bool)
    ok = valid & ~bad
    return np.clip(refl, 0, 1.6), ok

# ---------------------------------------------------------------- tone
def tone(refl, ok):
    """linear reflectance -> display sRGB: exposure from the 99.5th percentile of clear pixels (snow/ice stay detailed),
    gentle filmic shoulder, sRGB gamma, slight saturation lift"""
    lum = refl[ok].mean(-1) if ok.any() else refl.mean(-1).ravel()
    p = float(np.percentile(lum, 99.5)) if lum.size else 1.0
    expo = 0.92 / max(0.05, p)
    x = refl * expo
    if J.get('wb', 'auto') != 'none' and ok.any():   # white balance on the brightest clear pixels (snow/ice/salt are neutral): removes the polar cyan/green cast
        lum_all = refl.mean(-1); thr = np.percentile(lum_all[ok], 97)
        bright = ok & (lum_all >= thr)
        if bright.mean() > 0.01 or J.get('wb') == 'ice':
            m = refl[bright].mean(0); gain = m.mean() / np.maximum(m, 1e-4); gain = np.clip(gain, 0.8, 1.25) * np.array([1.0, 1.0, 1.02])
            x = x * gain
    x = x / (1 + 0.18 * x)                                  # soft shoulder
    x = x / (1 / (1 + 0.18))                                 # 1.0 stays 1.0
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0, None) ** (1 / 2.4) - 0.055)
    g = s.mean(-1, keepdims=True); s = g + (s - g) * J.get('saturation', 1.05)
    return np.clip(s, 0, 1)

# ---------------------------------------------------------------- main
groups = [g for g in scene_list() if g[1]]
if not groups: log('no scene found (try a wider --dates range or --max-cloud)'); sys.exit(3)
latc = (BBOX[1] + BBOX[3]) / 2
best = None
for kind, scenes in groups:   # Sentinel-2 first; a catalogue entry can list the area while the swath has no pixels there (S2 > ~83.4 N)
    native = 10.0 if kind == 'sentinel2' else 30.0
    zb = int(min(J['zmax'], max(J['zmin'], math.ceil(math.log2(2 * ORIG * math.cos(math.radians(latc)) / (256 * native))))))
    tx0, ty0, tx1, ty1, left, top, res, W, H = grid(zb)
    if W * H > 9000 * 9000: log(f'area too big for native zoom {zb} ({W}x{H} px): use a smaller --bbox'); sys.exit(4)
    tr = from_origin(left, top, res, res)
    log(f'{kind}: native zoom {zb} ({native:g} m), grid {W}x{H} px, {len(scenes)} scene(s)')
    mos = np.zeros((H, W, 3), np.float32); have = np.zeros((H, W), bool); used = []
    for sc in scenes:
        if have.all(): break
        try: refl, ok = scene_arrays(sc, tr, W, H)
        except Exception as e: log(f'  skip {sc[3]["id"]}: {type(e).__name__}: {str(e)[:300]}'); continue
        take = ok & ~have
        if take.sum() < 50: log(f'  - {sc[3]["id"]}: no clear pixels in the area'); continue
        mos[take] = refl[take]; have |= take
        used.append({'id': sc[3]['id'], 'date': sc[3]['properties'].get('datetime', '')[:10], 'cloud': sc[3]['properties'].get('eo:cloud_cover'), 'kind': sc[0], 'catalog': sc[1], 'pixels': int(take.sum())})
        log(f'  + {sc[3]["id"]}  ({100 * have.mean():.1f}% filled)')
    if used and (best is None or have.mean() > best[5].mean() + 0.2): best = (kind, native, zb, (tx0, ty0, tx1, ty1, left, top, res, W, H), mos, have, used)
    if best and best[5].mean() > 0.95: break
if best is None: log('no scene has clear pixels in the area'); sys.exit(5)
kind, native, zb, (tx0, ty0, tx1, ty1, left, top, res, W, H), mos, have, used = best
# small holes (both dates masked, e.g. open leads flagged as shadow): fill from the neighbours (normalised box diffusion)
holes = ~have
if holes.any():
    def boxb(a, r=2):   # separable box blur (float), edges clamped
        k = 2 * r + 1; p = np.pad(a, [(r, r), (r, r)] + [(0, 0)] * (a.ndim - 2), mode='edge')
        cs = np.cumsum(np.concatenate([np.zeros_like(p[:1]), p], 0), 0); v = (cs[k:] - cs[:-k]) / k
        cs = np.cumsum(np.concatenate([np.zeros_like(v[:, :1]), v], 1), 1); return (cs[:, k:] - cs[:, :-k]) / k
    c, w = mos * have[..., None], have.astype(np.float32)
    for it in range(24):
        if not (holes & (w <= 0)).any(): break
        cb = boxb(c); wb = boxb(w)
        new = (w <= 0) & (wb > 0.05); c[new] = cb[new] / wb[new][:, None] * 1.0; w = np.where(new, 1.0, w); c[new] = c[new]
    filled = (w > 0) & holes
    mos = np.where(filled[..., None], c, mos); have = have | filled
    log(f'filled {int(filled.sum())} hole pixels from neighbours')
img = tone(mos, have)
rgba = np.concatenate([img, have[..., None].astype(np.float32)], -1)
key = 'img_' + NAME; root = os.path.join(OUT, key)
def save_level(z, arr, x0, y0):
    n = 0
    for j in range(arr.shape[0] // 256):
        for i in range(arr.shape[1] // 256):
            t = arr[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256]
            if t[..., 3].max() < 0.01: continue
            p = os.path.join(root, str(z), str(x0 + i)); os.makedirs(p, exist_ok=True)
            Image.fromarray((np.clip(t, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(p, f'{y0 + j}.png')); n += 1
    return n
cnt = save_level(zb, rgba, tx0, ty0)
arr, x0, y0 = rgba, tx0, ty0
for z in range(zb - 1, J['zmin'] - 1, -1):   # pyramid: alpha-weighted 2x2 averages, aligned to the parent tile grid
    px0, py0 = x0 // 2, y0 // 2; ox, oy = (x0 - px0 * 2) * 256, (y0 - py0 * 2) * 256
    Hn, Wn = arr.shape[0] + oy, arr.shape[1] + ox; Hn += Hn % 512 and 512 - Hn % 512; Wn += Wn % 512 and 512 - Wn % 512
    big = np.zeros((Hn, Wn, 4), np.float32); big[oy:oy + arr.shape[0], ox:ox + arr.shape[1]] = arr
    a = big[..., 3:4]; c = big[..., :3] * a
    c2 = c.reshape(Hn // 2, 2, Wn // 2, 2, 3).sum((1, 3)); a2 = a.reshape(Hn // 2, 2, Wn // 2, 2, 1).sum((1, 3))
    arr = np.concatenate([c2 / np.maximum(a2, 1e-6), a2 / 4], -1); x0, y0 = px0, py0
    cnt += save_level(z, arr, x0, y0)
years = sorted({u['date'][:4] for u in used})
kinds = {u['kind'] for u in used}
credit = []
if 'sentinel2' in kinds: credit.append(f'Contains modified Copernicus Sentinel data {", ".join(years)}')
if 'landsat' in kinds: credit.append('Landsat imagery courtesy of the U.S. Geological Survey')
meta = {'name': NAME, 'key': key, 'bounds': BBOX, 'nativeRes': native, 'fetchMaxZoom': zb, 'maxZoom': max(zb, J['zmax']), 'minZoom': J['zmin'], 'ext': 'png',
        'license': 'Copernicus Sentinel data terms (free, attribution)' if 'sentinel2' in kinds else 'public domain (USGS)', 'credit': '; '.join(credit),
        'scenes': used, 'filled': round(float(have.mean()), 4), 'built': J.get('builtDate', '')}
json.dump(meta, open(os.path.join(root, 'source.json'), 'w'), indent=1)
log(f'wrote {cnt} tiles z{J["zmin"]}-{zb} into library/tiles/{key} (native {native:g} m; z{zb + 1}-{meta["maxZoom"]} are de-blocked upsamples)')
print(json.dumps({k: meta[k] for k in ('key', 'nativeRes', 'fetchMaxZoom', 'maxZoom', 'filled', 'credit')}))
