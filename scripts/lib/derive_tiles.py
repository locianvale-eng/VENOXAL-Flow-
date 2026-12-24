# Derived XYZ tiles (deterministic, offline once the member tiles are cached):
#   * "up"    : a source above its native/fetch zoom (e.g. NASA GIBS MODIS z>9): the ancestor tile is de-blocked
#               (light blur removes the 8x8 JPEG blocks and the 250 m pixel stair-steps) and resized with bicubic.
#   * "chain" : basemap {"chain":[...]}: members are blended per pixel with feathered coverage masks
#               (maxLat/minLat band, bbox/mosaic bounds, no-data / flat tiles), lower members are colour-matched to the
#               member above them with a mean/std transfer in CIE Lab measured on their overlap (NOT a percentile LUT:
#               a LUT posterises), so there is no visible seam at any zoom.
# usage:  python3 derive_tiles.py plan  job.json   -> prints the member tile keys that must exist (node downloads them)
#         python3 derive_tiles.py build job.json   -> writes <tilesDir>/<key>.jpg for every requested key
# job.json: {"tilesDir":..., "sources":{key:{ext,fetchMaxZoom,maxLat?,minLat?,bbox?,nodataBlack?}}, "chains":{key:{members:[{key,maxLat?,minLat?,bbox?,feather?}],harmonise}}, "keys":[...]}
import sys, os, json, math
import numpy as np
from PIL import Image, ImageFilter

mode, jf = sys.argv[1], sys.argv[2]
J = json.load(open(jf))
TD, SRC, CH = J['tilesDir'], J['sources'], J.get('chains', {})
KEYS = J['keys']

def tile_lat(z, y):  # latitude of the top edge of row y
    n = 2 ** z; return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
def tile_lon(z, x): return x / 2 ** z * 360 - 180
def path_of(src, z, x, y): return os.path.join(TD, src, str(z), str(x), f'{y}.{SRC.get(src, {}).get("ext", "jpg")}')
def split(k): s, z, x, y = k.split('/'); return s, int(z), int(x), int(y)

def fetch_limit(src): return SRC.get(src, {}).get('fetchMaxZoom', 99)
def need_member(src, z, x, y, out):
    """tile keys needed to produce member src at z/x/y"""
    fz = fetch_limit(src)
    if z <= fz: out.add(f'{src}/{z}/{x}/{y}'); [out.add(f'{src}/{z-d}/{x >> d}/{y >> d}') for d in (1, 2) if z - d >= 0]   # ancestors as a fallback
    else: d = z - fz; out.add(f'{src}/{fz}/{x >> d}/{y >> d}')

# ---------------------------------------------------------------- loading a member tile at any zoom (+ validity mask)
_cache = {}
def load(src, z, x, y):
    k = (src, z, x, y)
    if k in _cache: return _cache[k]
    p = path_of(src, z, x, y); r = None
    if os.path.exists(p):
        try:
            im = Image.open(p); im.load()
            a = np.asarray(im.convert('RGBA'), dtype=np.float32) / 255.0
            rgb, al = a[..., :3], a[..., 3]
            m = al.copy()
            if SRC.get(src, {}).get('nodataBlack', True): m *= (rgb.max(-1) > 0.016)        # black no-data (GIBS swath gaps, mosaic edges)
            if rgb.reshape(-1, 3).std(0).max() < 0.004: m[:] = 0                            # flat filler tile (white/navy "no data" squares)
            elif SRC.get(src, {}).get('flatFillLat') is not None and tile_lat(z, y) > SRC[src]['flatFillLat']:
                fl = SRC[src]['flatFillLat']                                                   # EOX >~81N: flat navy sea + flat white land polygons
                m *= 1 - flat_fill(rgb) * smooth(fl - 0.3, fl, lat_rows(z, y))[:, None]
            nr = SRC.get(src, {}).get('nativeRes')
            if nr:   # A3 de-blocking: the tile is a magnified low-res product (GIBS MODIS 250 m at 83N is ~7 tile px per pixel)
                lat_c = (tile_lat(z, y) + tile_lat(z, y + 1)) / 2; mag = nr / (156543.03 * math.cos(math.radians(lat_c)) / 2 ** z)
                if mag > 1.5: rgb = resample(rgb, mag)
            r = (rgb, m)
            r = (rgb, m)
        except Exception: r = None
    _cache[k] = r
    return r

def flat_fill(rgb, r=4, thr=0.0016):
    """1 where the picture is a perfectly flat fill (synthetic no-data colour), 0 on real imagery (which always has some texture)"""
    g = rgb.mean(-1); im = Image.fromarray((g * 255).astype(np.uint8))
    mn = np.asarray(im.filter(ImageFilter.MinFilter(2 * r + 1)), np.float32); mx = np.asarray(im.filter(ImageFilter.MaxFilter(2 * r + 1)), np.float32)
    flat = (mx - mn) <= thr * 255 + 0.5
    # grow a little so the anti-aliased rim of a fill polygon is dropped too
    return np.asarray(Image.fromarray((flat * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)), np.float32) / 255.0

def resample(rgb, mag):
    """downscale to the native sampling (box average) and back up with bicubic: no stair-steps, no JPEG blocks"""
    s = max(2, int(round(256 / mag)))
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8)).resize((s, s), Image.BOX)
    return np.asarray(im.resize((256, 256), Image.BICUBIC), dtype=np.float32) / 255.0

def deblock(rgb, n):
    """rgb: ancestor crop magnified n x. Remove JPEG blocks/stair steps, then bicubic."""
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    if n >= 2: im = im.filter(ImageFilter.GaussianBlur(0.6 if n < 8 else 0.9))
    return np.asarray(im.resize((256, 256), Image.BICUBIC), dtype=np.float32) / 255.0

def member_tile(src, z, x, y):
    """(rgb 256x256x3, mask 256x256) of a source at z/x/y; above the fetch zoom (or when missing) from an ancestor, de-blocked"""
    fz = fetch_limit(src)
    if z <= fz:
        t = load(src, z, x, y)
        if t is not None: return t
        start = 1
    else: start = z - fz
    for d in range(start, start + 4):
        if z - d < 0: break
        t = load(src, z - d, x >> d, y >> d)
        if t is None: continue
        n = 2 ** d; s = 256 // n; ox, oy = (x - ((x >> d) << d)) * s, (y - ((y >> d) << d)) * s
        if s < 1: break
        rgb = deblock(t[0][oy:oy + s, ox:ox + s], n)
        m = np.asarray(Image.fromarray((t[1][oy:oy + s, ox:ox + s] * 255).astype(np.uint8)).resize((256, 256), Image.BILINEAR), dtype=np.float32) / 255.0
        return rgb, m
    return None

# ---------------------------------------------------------------- colour: sRGB <-> Lab (D65)
def srgb_to_lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def lin_to_srgb(c): return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - 0.055)
M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]); Mi = np.linalg.inv(M); WP = np.array([0.95047, 1.0, 1.08883])
def f_(t): return np.where(t > (6 / 29) ** 3, np.cbrt(t), t / (3 * (6 / 29) ** 2) + 4 / 29)
def fi_(t): return np.where(t > 6 / 29, t ** 3, 3 * (6 / 29) ** 2 * (t - 4 / 29))
def to_lab(rgb):
    xyz = srgb_to_lin(rgb) @ M.T / WP; fx, fy, fz = f_(xyz[..., 0]), f_(xyz[..., 1]), f_(xyz[..., 2])
    return np.stack([116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)], -1)
def from_lab(lab):
    fy = (lab[..., 0] + 16) / 116; fx = fy + lab[..., 1] / 500; fz = fy - lab[..., 2] / 200
    xyz = np.stack([fi_(fx), fi_(fy), fi_(fz)], -1) * WP
    return np.clip(lin_to_srgb(xyz @ Mi.T), 0, 1)

# ---------------------------------------------------------------- chain geometry
def smooth(e0, e1, v): t = np.clip((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)
def lat_rows(z, y):
    n = 2 ** z; yy = y + (np.arange(256) + 0.5) / 256
    return np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * yy / n))))
def lon_cols(z, x): return (x + (np.arange(256) + 0.5) / 256) / 2 ** z * 360 - 180
def geo_weight(mem, z, x, y):
    """feathered 256x256 weight from the member's latitude band and bbox"""
    la = lat_rows(z, y)[:, None]; lo = lon_cols(z, x)[None, :]
    lat_c = float(la.mean()); px_deg = 360 / (256 * 2 ** z) * math.cos(math.radians(lat_c))   # degrees of latitude per tile px
    f = max(mem.get('feather', 0.6), 48 * px_deg)   # wide enough in degrees AND in pixels, so datasets that disagree (open water vs ice) fade instead of cut
    w = np.ones((256, 256), np.float32)
    info = SRC.get(mem['key'], {})
    mx = mem.get('maxLat', info.get('maxLat')); mn = mem.get('minLat', info.get('minLat'))
    if mx is not None: w = w * (1 - smooth(mx - f, mx, la))
    if mn is not None: w = w * smooth(mn, mn + f, la)
    bb = mem.get('bbox', info.get('bounds'))
    if bb:
        lon_px = 360 / (256 * 2 ** z)   # a mosaic edge fades over >= 40 px and >= 6 % of its size: never a visible rectangle
        fx = max((bb[2] - bb[0]) * 0.06, 40 * lon_px); fy = max((bb[3] - bb[1]) * 0.06, 40 * lon_px * math.cos(math.radians(lat_c)))
        w = w * smooth(bb[0], bb[0] + fx, lo) * (1 - smooth(bb[2] - fx, bb[2], lo)) * smooth(bb[1], bb[1] + fy, la) * (1 - smooth(bb[3] - fy, bb[3], la))
    return w
def soft_mask(m):
    """feather coverage/no-data edges a few px so a mosaic edge is never a hard line"""
    im = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(4))
    return np.asarray(im, dtype=np.float32) / 255.0

# ---------------------------------------------------------------- harmonisation stats (cached per chain + request region)
def region_of_keys(keys):
    lons, lats = [], []
    zmax = max(split(k)[1] for k in keys)
    for k in keys:
        if split(k)[1] < zmax - 3: continue   # the close-up area decides the colour match, not the whole-world overview tiles
        _, z, x, y = split(k); lons += [tile_lon(z, x), tile_lon(z, x + 1)]; lats += [tile_lat(z, y), tile_lat(z, y + 1)]
    lo0, lo1 = math.floor(min(lons) / 10) * 10, math.ceil(max(lons) / 10) * 10
    return [lo0, max(-85, min(lats) - 1), lo1, min(85, max(lats) + 1)]
def pair_box(chain, i, j, region):
    """lon/lat box where member i and member j can both have data (their bands / bounds intersected with the request region)"""
    box = list(region)
    for m in (chain['members'][i], chain['members'][j]):
        info = SRC.get(m['key'], {}); bb = m.get('bbox', info.get('bounds'))
        mx = m.get('maxLat', info.get('maxLat')); mn = m.get('minLat', info.get('minLat'))
        if bb: box = [max(box[0], bb[0]), max(box[1], bb[1]), min(box[2], bb[2]), min(box[3], bb[3])]
        if mx is not None: box[3] = min(box[3], mx)
        if mn is not None: box[1] = max(box[1], mn)
    if mx_band(chain, i, j) and box[3] - box[1] > 1.5: box[1] = box[3] - 1.5     # a latitude seam: sample the band next to it
    return box
def mx_band(chain, i, j): return any(m.get('maxLat', SRC.get(m['key'], {}).get('maxLat')) is not None for m in (chain['members'][i], chain['members'][j]))
def stats_tiles(chain, ckey, region):
    """[(i, j, z, tiles)] for every member i and every member j above it"""
    out = []
    for i in range(1, len(chain['members'])):
        for j in range(i):
            box = pair_box(chain, i, j, region)
            if box[0] >= box[2] or box[1] >= box[3]: continue
            zmax = min(fetch_limit(chain['members'][i]['key']), fetch_limit(chain['members'][j]['key']), 12)
            z = int(max(2, min(zmax, math.floor(math.log2(360 / max(1e-6, box[2] - box[0]))) + 2)))
            n = 2 ** z; x0, x1 = int((box[0] + 180) / 360 * n), int((box[2] + 180) / 360 * n)
            ty = lambda lat: int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
            tl = [(x, y) for x in range(x0, x1 + 1) for y in range(ty(box[3]), ty(box[1]) + 1)][:48]
            out.append((i, j, z, tl))
    return out

def harmonise_stats(chain, ckey, region):
    """per member i: the member j above it with the largest real overlap (both valid, both inside their bands), Lab mean/std of each"""
    sf = os.path.join(TD, ckey, 'stats.json'); st = json.load(open(sf)) if os.path.exists(sf) else {}
    rk = 'v2:' + ','.join(f'{v:g}' for v in region)
    if rk in st: return st[rk]
    res = {}
    for i, j, z, tl in stats_tiles(chain, ckey, region):
        A, B = [], []
        mi, mj = chain['members'][i], chain['members'][j]
        for (x, y) in tl:
            ta = member_tile(mi['key'], z, x, y); tb = member_tile(mj['key'], z, x, y)
            if ta is None or tb is None: continue
            ok = (ta[1] > 0.9) & (tb[1] > 0.9) & (geo_weight(mi, z, x, y) > 0.9) & (geo_weight(mj, z, x, y) > 0.9)
            if ok.sum() < 200: continue
            A.append(to_lab(ta[0][ok])); B.append(to_lab(tb[0][ok]))
        if not A: continue
        A, B = np.concatenate(A), np.concatenate(B)
        # prefer the member right above (the user's order) when it overlaps well; otherwise the biggest overlap
        if str(i) in res and (res[str(i)]['ref'] == i - 1 and res[str(i)]['n'] >= 2000 or (j != i - 1 or len(A) < 2000) and res[str(i)]['n'] >= len(A)): continue
        res[str(i)] = {'ref': j, 'meanA': A.mean(0).tolist(), 'stdA': A.std(0).tolist(), 'meanB': B.mean(0).tolist(), 'stdB': B.std(0).tolist(), 'n': int(len(A)), 'z': z}
    st[rk] = res; os.makedirs(os.path.dirname(sf), exist_ok=True); json.dump(st, open(sf, 'w'), indent=1)
    return res

def transfer(rgb, s, k=1.0):
    """member colours -> colours of the member above (Lab mean/std; std ratio clamped so a noisy overlap cannot explode contrast)"""
    lab = to_lab(rgb); mA, sA, mB, sB = (np.array(s[q]) for q in ('meanA', 'stdA', 'meanB', 'stdB'))
    r = np.clip(sB / np.maximum(sA, 1e-3), 0.6, 1.6)
    out = (lab - mA) * r + mB
    return from_lab(lab + (out - lab) * k)

# ---------------------------------------------------------------- main
if mode == 'plan':
    need = set()
    for k in KEYS:
        s, z, x, y = split(k)
        if s in CH:
            for m in CH[s]['members']: need_member(m['key'], z, x, y, need)
        else: need_member(s, z, x, y, need)
    for ck, chain in CH.items():
        ks = [k for k in KEYS if k.startswith(ck + '/')]
        if not ks or chain.get('harmonise', 1) <= 0: continue
        for i, j, z, tl in stats_tiles(chain, ck, region_of_keys(ks)):
            for (x, y) in tl:
                need_member(chain['members'][i]['key'], z, x, y, need); need_member(chain['members'][j]['key'], z, x, y, need)
    print('\n'.join(sorted(need)))
    sys.exit(0)

stats = {}
for ck, chain in CH.items():
    ks = [k for k in KEYS if k.startswith(ck + '/')]
    if ks and chain.get('harmonise', 1) > 0:
        raw = harmonise_stats(chain, ck, region_of_keys(ks))
        # compose: member i is matched to i-1, which itself was matched to i-2 ... -> apply transfers bottom-up
        stats[ck] = raw
made = 0
for k in KEYS:
    s, z, x, y = split(k)
    out = os.path.join(TD, s, str(z), str(x), f'{y}.jpg')
    if os.path.exists(out): continue
    if s in CH:
        chain = CH[s]; ms = chain['members']; hk = chain.get('harmonise', 1)
        layers = []
        for i, m in enumerate(ms):
            t = member_tile(m['key'], z, x, y)
            if t is None: layers.append(None); continue
            rgb, msk = t
            if hk > 0:   # transfer i -> its reference -> that one's reference ... so every member ends up in the top member's colours
                j = i; seen = set()
                while str(j) in stats.get(s, {}) and j not in seen:
                    seen.add(j); sj = stats[s][str(j)]; rgb = transfer(rgb, sj, hk); j = sj['ref']
            w = soft_mask(msk) * geo_weight(m, z, x, y)
            layers.append((rgb, w))
        acc = None
        for L in reversed(layers):
            if L is None: continue
            rgb, w = L
            if acc is None: acc = rgb * np.maximum(w, 1e-3)[..., None] / np.maximum(w, 1e-3)[..., None]; accw = w; continue
            acc = acc * (1 - w[..., None]) + rgb * w[..., None]; accw = np.maximum(accw, w)
        if acc is None: continue
        res = acc
    else:
        t = member_tile(s, z, x, y)
        if t is None: continue
        res = t[0]
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, quality=92)
    made += 1
print(f'derived {made} tile(s)', file=sys.stderr)
