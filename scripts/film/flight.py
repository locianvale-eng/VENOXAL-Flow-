"""film.flight: a satellite flight with real heights, moving sea, clouds and pins, drawn by flight.c (about ten times quicker than the maps of the browser without a GPU).
Pictures: Sentinel-2 cloudless 2016 by EOX (CC BY 4.0), heights: Terrarium tiles. The tiles stay in a cache and can be saved as a small pack."""
import hashlib, math, os, shutil, subprocess, tempfile, time
from concurrent.futures import ThreadPoolExecutor
import cv2, numpy as np
from common import *

R0 = 156543.03392804097; TILES = os.path.join(PACKS, 'tiles'); WORK = os.path.join(PACKS, 'ground')
SRC = {'eox': ('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', 'jpg'), 'ter': ('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', 'png')}
def m0(lon, lat): return (lon + 180) / 360 * 256, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 256   # pixels of zoom 0
def coarse(a, z):
    """heights in steps nobody sees (sea 32 m, land 2 m, far away 8 m): tiles a fifth of the size"""
    h = a[..., 2].astype(np.int32) * 256 + a[..., 1] - 32768; s = np.where(h < -8, 32, 2 if z >= 9 else 8); h = np.where((h > 0) & (h < 4), h, np.round(h / s).astype(np.int32) * s) + 32768; return np.stack([np.zeros_like(h), h & 255, h >> 8], -1).astype(np.uint8)
def tidy(folder, keep, most=1.5e9):
    """big drawn patches: those of this flight stay, others only while there is room (they are quickly made again from the tiles)"""
    now = time.time(); L = []
    for e in os.scandir(folder):
        if e.is_file(): st = e.stat(); L.append((st.st_mtime, st.st_size, e.path, e.name.rsplit('.', 1)[0]))
    room = most - sum(q[1] for q in L if q[3] in keep)
    for m, size, f, n in sorted(L, reverse=True):
        if n in keep: os.utime(f); continue
        room -= size
        if room < 0 and now - m > 1800: os.remove(f)
def tiles(kind, z, want):
    """{(x, y): picture or None}. All missing tiles come with one curl; heights are kept in whole metres (a third of the size)"""
    url, ext = SRC[kind]; name = lambda x, y: os.path.join(TILES, f'{kind}_{z}_{x % 2 ** z}_{y}.{ext}'); want = [q for q in want if 0 <= q[1] < 2 ** z]
    for turn in range(5):
        gone = [q for q in want if not os.path.exists(name(*q))]
        if not gone: break
        tmp = tempfile.mkdtemp(dir=TILES); cfg = f'{tmp}/list'; open(cfg, 'w').write(''.join(f'url = "{url.format(z=z, x=x % 2 ** z, y=y)}"\noutput = "{tmp}/{i}"\n' for i, (x, y) in enumerate(gone)))
        subprocess.run(['curl', '-sf', '-Z', '--parallel-max', '10', '--retry', '3', '--retry-all-errors', '-m', '180', '-K', cfg], stderr=subprocess.DEVNULL)
        for i, q in enumerate(gone):
            f = f'{tmp}/{i}'; b = open(f, 'rb').read() if os.path.exists(f) else b''
            if ext == 'jpg' and b[:4] == b'\x89PNG' and len(b) < 500: cv2.imwrite(f + '.jpg', np.full((256, 256, 3), (68, 38, 20), np.uint8)); os.replace(f + '.jpg', name(*q)); continue   # open sea: the server has no picture there
            if not (b.endswith(b'\xff\xd9') if ext == 'jpg' else b.endswith(b'IEND\xaeB`\x82')): continue   # cut off on the way
            if ext == 'png': a = coarse(cv2.imread(f), z); cv2.imwrite(f + '.png', a, [cv2.IMWRITE_PNG_COMPRESSION, 9]); f += '.png'
            os.replace(f, name(*q))
        shutil.rmtree(tmp)
    return {q: cv2.imread(name(*q)) if os.path.exists(name(*q)) else None for q in want}
def mosaic(kind, z, x0, y0, x1, y1, need=None):
    """tiles as one picture; those nobody will see (not in `need`) are made from the next coarser ones instead of being fetched"""
    J = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]; ask = [j for j in J if need is None or j in need]; up = sorted({(x // 2, y // 2) for x, y in J if need is not None and (x, y) not in need})
    got = tiles(kind, z, ask); par = tiles(kind, z - 1, up) if up else {}
    bad = sum(v is None for v in got.values())
    if bad > len(ask) * .2: fail(f'{bad} of {len(ask)} map pictures could not be fetched ({SRC[kind][0].split("/")[2]}). Try again, or use map.flight for this scene')
    out = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256, 3), np.uint8)
    for x, y in J:
        i = got.get((x, y))
        if i is None and (x // 2, y // 2) in par and par[x // 2, y // 2] is not None: q = par[x // 2, y // 2][(y % 2) * 128:(y % 2) * 128 + 128, (x % 2) * 128:(x % 2) * 128 + 128]; i = cv2.resize(q, (256, 256), interpolation=cv2.INTER_NEAREST if kind == 'ter' else cv2.INTER_LINEAR)
        if i is not None: out[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = i
    return out
def heights(z, x0, y0, x1, y1, at=None):
    """metres; read from the level `at` (the heights are coarser than the pictures anyway, and their tiles are large)"""
    f = 2 ** (z - (at or z)); b = (x0 // f, y0 // f, x1 // f, y1 // f)
    if f > 1: b = (b[0] - 1, max(0, b[1] - 1), b[2] + 1, b[3] + 1)
    a = mosaic('ter', at or z, *b).astype(f32); h = a[..., 2] * 256 + a[..., 1] + a[..., 0] / 256 - 32768; h[h < -11000] = 0
    if f == 1: return h
    X = (np.arange((x1 - x0 + 1) * 256, dtype=f32) + .5) / f + (x0 / f - b[0]) * 256 - .5; Y = (np.arange((y1 - y0 + 1) * 256, dtype=f32) + .5) / f + (y0 / f - b[1]) * 256 - .5; return cv2.remap(h, *np.meshgrid(X.astype(f32), Y.astype(f32)), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

def ground(z, box, need, out):
    """one patch of the pyramid: graded colours, water, heights, distance to the shore"""
    x0, y0, x1, y1 = box; name = f'{z}_{x0}_{y0}_{x1}_{y1}_{hashlib.sha1(str(sorted(need)).encode()).hexdigest()[:6]}'
    if os.path.exists(f'{out}/{name}.d'): return name, x0 * 256, y0 * 256, (x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256
    im = mosaic('eox', z, *box, need).astype(f32)[..., ::-1]; h = heights(z, *box, max(3, min(z - 1, 11))); lat = math.degrees(math.atan(math.sinh(math.pi * (1 - (y0 + y1 + 1) / 2 ** z)))); mpp = R0 * math.cos(math.radians(lat)) / 2 ** z; hb = h
    if z >= 11: h = cv2.GaussianBlur(h, (0, 0), 1.2)
    if z > 10:   # deep water is known only roughly: from the coarser heights
        hb = cv2.GaussianBlur(heights(z, *box, 9), (0, 0), 1.5 * 2 ** (z - 10))
    q = cv2.GaussianBlur(im, (0, 0), .8); wat = ss(.72, .90, q[..., 2] / (q[..., 1] + 1)) * ss(.88, .66, q[..., 0] / (q[..., 1] + 1)) * (h < 25); wat = np.maximum(wat, (h < -25).astype(f32))
    if z >= 11: wat = wat * (cv2.GaussianBlur(h, (0, 0), 1) < 3.2)
    land = (wat < .5).astype(np.uint8); k3 = np.ones((3, 3), np.uint8)
    if z <= 9: land = cv2.morphologyEx(land, cv2.MORPH_OPEN, k3)
    n, lab, st, _ = cv2.connectedComponentsWithStats(land, 8); top = np.zeros(n, f32); np.maximum.at(top, lab.ravel()[::3], h.ravel()[::3]); small = (st[:, 4] < (1.2e6 if z >= 11 else 4e7 if z <= 6 else 1e7) / mpp ** 2) & (top < 4); small[0] = False; land[small[lab]] = 0; wat = np.where(land == 0, 1, wat).astype(f32)   # specks of cloud or foam at sea are not land
    W0 = 1 - land
    if z >= 10: W0 = cv2.morphologyEx(W0, cv2.MORPH_OPEN, k3)
    n, lab, _, _ = cv2.connectedComponentsWithStats(W0, 4); deep = np.zeros(n, bool); deep[np.unique(lab[(hb < -20) & (W0 > 0)])] = True; deep[0] = False; sea = deep[lab]; wat = wat * cv2.dilate(sea.astype(np.uint8), k3); land = 1 - sea.astype(np.uint8); d = cv2.distanceTransform(1 - land, cv2.DIST_L2, 5) * mpp
    k = np.exp(np.minimum(cv2.GaussianBlur(hb, (0, 0), 2), 0) / 1100)[..., None]; blue = f32([5, 30, 66]) * (1 - k) + f32([10, 66, 112]) * k   # the sea: from its depth, plus reefs and sand of the picture
    ex = np.maximum(0, im - f32([20, 38, 68])); ex = np.where((im[..., 0] > im[..., 2] * .85)[..., None] & (d > 300)[..., None], 0, ex)
    if z <= 9: ex = ex * ss(22, 60, cv2.GaussianBlur(ex, (0, 0), 1).max(2))[..., None]
    blue = blue + ex * f32([1.05, 1.55, 1.45]) * (ss(9000, 1500, d) if z > 7 else ss(90000, 30000, d) * .7)[..., None]
    L = np.clip(im / 255, 0, 1); L = 1.12 * L ** .62 * f32([.98, 1.03, .86]) - .10; g = L.mean(2, keepdims=True); L = np.clip(g + (L - g) * 1.55, 0, 1); hp = np.maximum(h, 0); gx, gy = cv2.Sobel(hp, cv2.CV_32F, 1, 0) / 8 / mpp, cv2.Sobel(hp, cv2.CV_32F, 0, 1) / 8 / mpp
    e = float(np.interp(z, [5, 8, 11, 14], [14, 8, 3, 1.5])); nn = np.sqrt((gx * e) ** 2 + (gy * e) ** 2 + 1); S = np.array([-.62, -.42, .66]); S /= np.linalg.norm(S); sh = np.clip((-gx * e * S[0] - gy * e * S[1] + S[2]) / nn, 0, 1) / S[2]; L = np.clip(L * (np.interp(z, [9, 12], [.30, .52]) + np.interp(z, [9, 12], [.72, .50]) * sh)[..., None], 0, 1) * 255   # lit from the north-west
    w = cv2.GaussianBlur(wat, (0, 0), .7)[..., None]; np.dstack([np.clip(L * (1 - w) + blue * w, 0, 255), np.clip(w * 255, 0, 255)]).astype(np.uint8).tofile(f'{out}/{name}.rgba'); hp.astype(f32).tofile(f'{out}/{name}.h')
    np.clip(128 + (d - cv2.distanceTransform(land, cv2.DIST_L2, 5) * mpp) / mpp * 8, 0, 255).astype(np.uint8).tofile(f'{out}/{name}.d'); return name, x0 * 256, y0 * 256, im.shape[1], im.shape[0]

class Flight:
    def __init__(s, o, W, H, dur, threads=1, still=False):
        s.o, s.W, s.H, s.dur, s.k, s.still = o, W, H, dur, min(W, H) / 1080, still; s.K = o['keys']; s.foc = H / 2 / math.tan(math.radians(22 if H > W else 15)); s.px, s.py = W / 2, H * (.417 if H > W else .5); s.threads = threads; s.p = None; s.dir = s.prepare()
    def view(s, t):
        """x, y (zoom 0 pixels), metres on the width of the screen, pitch, heading"""
        k = s.K; a = dict(k[0]); X, Y = m0(*a['at']); w, p, h = a['width'], a['pitch'], a['heading']
        for b in k[1:]:
            u = (t - b['from']) / max(.05, b['t'] - b['from'])
            if u <= 0: break
            e = kick(u); w1 = b['width']; X1, Y1 = m0(*b['at']); big = abs(math.log2(w / w1)); f = e if big < .3 else min(1, max(0, (w * (w1 / w) ** e - w) / (w1 - w))); w, X, Y = w * (w1 / w) ** e, X + (X1 - X) * f, Y + (Y1 - Y) * f; p += (b['pitch'] - p) * e; h += ((b['heading'] - h + 180) % 360 - 180) * e
        return X, Y, w * math.exp(-.012 * t), p, h + .8 * t   # never quite still
    def line(s, t):
        X, Y, w, p, h = s.view(t); lat = math.degrees(math.atan(math.sinh(math.pi * (1 - Y / 128)))); d = w / s.W * s.foc; ex = float(np.interp(math.log(w), [math.log(v) for v in (7e3, 6e4, 3e5, 1.5e6)], [1.3, 2, 5, 9])); ex = 1 + (ex - 1) * min(1, 2300 / max(1, s.top)); cl = float(ss(70000, 260000, w)) * .9 * (0 if s.o.get('clouds') is False else 1)
        fl = s.o.get('flag'); q = float(ss(fl['t'], fl['t'] + .3, t) * (1 - ss(fl['until'], fl['until'] + .4, t))) if fl else 0
        return f'{X:.12f} {Y:.12f} {lat:.6f} {d:.3f} {p:.4f} {h:.4f} {t:.4f} {q:.3f} {ex:.3f} {cl:.3f} {s.foc:.3f} {s.px} {s.py}\n', (X, Y, d, p, h, w, lat)
    def base(s, p, h): a, b = math.radians(p), math.radians(h); return np.array([math.sin(a) * math.sin(b), math.sin(a) * math.cos(b), -math.cos(a)]), np.array([math.cos(b), -math.sin(b), 0]), np.array([math.cos(a) * math.sin(b), math.cos(a) * math.cos(b), math.sin(a)])
    def unproj(s, c, sx, sy):   # zoom 0 pixels of the sea level under a point of the screen
        X, Y, d, p, h, w, la = c; f, r, u = s.base(p, h); v = f + (sx - s.px) / s.foc * r - (sy - s.py) / s.foc * u; k = d * -f[2] / max(.05, -v[2]); g = v * k - f * d; m = R0 * math.cos(math.radians(la)); return X + g[0] / m, Y - g[1] / m
    def proj(s, c, lon, lat, z0=False):
        X, Y, d, p, h, w, la = c; x, y = (lon, lat) if z0 else m0(lon, lat); m = R0 * math.cos(math.radians(la)); f, r, u = s.base(p, h); v = np.array([(x - X) * m, (Y - y) * m, 0]) + f * d; z = v @ f; return s.px + s.foc * (v @ r) / z, s.py - s.foc * (v @ u) / z, z / d
    def prepare(s):
        for f in (TILES, WORK): os.makedirs(f, exist_ok=True)
        need = {}; s.top = 2300
        for i in range(int(s.dur * 8) + 1):
            c = s.line(i / 8)[1]; lv = math.log2(R0 * math.cos(math.radians(c[6])) * s.W / c[5]) + .1
            for z in range(3, 15):
                if z > lv + 1: break
                if z >= lv - 3.6 or z == 14: x0, y0, x1, y1 = s.foot(z, c, 1.5 if z > lv - .6 else 2.6 if z > lv - 1.6 else 3.2); need.setdefault(z, []).append({(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)})
        P = []
        for z, L in sorted(need.items()):   # neighbours in time become one patch as long as it stays small
            groups = []
            for q in L:
                for g in reversed(groups):
                    u = g | q
                    if (max(x for x, _ in u) - min(x for x, _ in u) + 1) * (max(y for _, y in u) - min(y for _, y in u) + 1) <= 260: g |= q; break
                else: groups.append(set(q))
            P += [(z, (min(x for x, _ in g), min(y for _, y in g), max(x for x, _ in g), max(y for _, y in g)), g) for g in groups]
        with ThreadPoolExecutor(2) as ex: meta = list(ex.map(lambda q: (q[0], ground(*q, WORK)), P))
        s.top = max(1, max(float(np.memmap(f'{WORK}/{m[0]}.h', f32, 'r')[::7].max()) for _, m in meta)); fl = s.o.get('flag'); key = hashlib.sha1(json.dumps([meta, fl and fl['file']]).encode()).hexdigest()[:12]; d = os.path.join(WORK, 'set-' + key); os.makedirs(d, exist_ok=True)
        tidy(WORK, {m[0] for _, m in meta})
        for _, m in meta:
            for e in ('rgba', 'h', 'd'):
                if not os.path.exists(f'{d}/{m[0]}.{e}'): os.symlink(f'../{m[0]}.{e}', f'{d}/{m[0]}.{e}')
        extra = f'{s.top:.0f}\n'
        if fl: a = cv2.imread(fl['file'], cv2.IMREAD_UNCHANGED); cv2.cvtColor(a, cv2.COLOR_BGRA2RGBA).tofile(f'{d}/flag.rgba'); extra += f'{a.shape[1]} {a.shape[0]} ' + ' '.join(map(str, fl['box'])) + '\n'
        for n, t in (('extra.txt', extra), ('meta.txt', '\n'.join(f'{m[0]} {z} ' + ' '.join(map(str, m[1:])) for z, m in meta) + '\n')): open(f'{d}/{n}', 'w').write(t)
        return d
    def foot(s, z, c, far):   # the tiles under the screen, at most `far` screen widths away
        X, Y, d, p, h, w, la = c; f, r, u = s.base(p, h); m = R0 * math.cos(math.radians(la)); xs, ys = [], []
        for sx in (0, .5, 1):
            for sy in (0, .25, .5, 1):
                v = f + (sx * s.W - s.px) / s.foc * r - (sy * s.H - s.py) / s.foc * u; g = f * d * -1; k = g[2] / -v[2] if v[2] < -.02 else 1e9; q = (g + v * k)[:2]; L = math.hypot(*q); q = q * min(1, far * w * max(1, s.H / s.W) / 1.78 / max(L, 1)); xs.append(X + q[0] / m); ys.append(Y - q[1] / m)
        n = 2 ** z / 256; return tuple(int(v) for v in (min(xs) * n, max(0, min(ys) * n), max(xs) * n, min(2 ** z - 1, max(ys) * n)))
    def draw(s, line):
        if not s.p: s.p = subprocess.Popen([engine(), str(s.W), str(s.H), s.dir, str(s.threads)], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        s.p.stdin.write(line.encode()); s.p.stdin.flush(); b = s.p.stdout.read(s.W * s.H * 3)
        if len(b) < s.W * s.H * 3: fail('the flight program stopped (memory full? close other programs and try again)')
        return np.frombuffer(b, np.uint8).reshape(s.H, s.W, 3)
    def frame(s, t):
        l, c = s.line(t); d = s.line(min(s.dur, t + 1 / 60))[1]; lon = c[0] / 256 * 360 - 180; q = s.proj(d, lon, c[6]); v = abs(math.log(d[5] / c[5])) * 900 * s.k + math.hypot(q[0] - s.px, q[1] - s.py); n = 1 if v < 8 or s.still else int(min(9, 3 + v / 14)); o = s.draw(l)[..., ::-1]
        if n == 1: o = o.copy()
        else:   # the shutter is open for half a frame: the drawn picture moved along the way of the camera
            A = [s.unproj(c, x, y) for x, y in ((0, s.H * .35), (s.W, s.H * .35), (s.W, s.H), (0, s.H))]; at = lambda c: np.array([s.proj(c, *a, z0=True)[:2] for a in A], np.float32); p0 = at(c); o = np.ascontiguousarray(o); q = o.astype(np.uint16)
            for i in range(1, n): q += cv2.warpPerspective(o, cv2.getPerspectiveTransform(p0, at(s.line(min(s.dur, t + i / n / 60))[1])), (s.W, s.H), borderMode=cv2.BORDER_REPLICATE)
            o = (q // n).astype(np.uint8)
        for x in s.o.get('pins') or []: s.pin(o, c, x, t)
        return words(o, s.o.get('texts'), t)
    def pin(s, im, c, p, t):
        q = t - p['t']; k = s.k
        if q <= 0 or t > p.get('until', 1e9): return
        x, y, z = s.proj(c, *p['at']); a = min(1, q / .06) * (1 - ramp(t - p.get('until', 1e9) + .2, .2)); W, H = s.W, s.H
        if not (-150 < x < W + 150 and -100 < y < H + 200): return
        m = min(1.1, max(.6, 1 / max(z, .1))) * k * (1 + .45 * math.exp(-q * 11) * math.cos(q * 22)); col = rgb(p.get('color'), (255, 210, 31))[::-1]; dark = (30, 24, 20)
        for i in range(2): u = (q * .9 + i * .5) % 1; o = im.copy(); cv2.ellipse(o, (int(x), int(y)), (int(110 * u * m) + 4, int(55 * u * m) + 2), 0, 0, 360, col, max(2, int(5 * k)), cv2.LINE_AA); cv2.addWeighted(o, (1 - u) * a, im, 1 - (1 - u) * a, 0, im)
        y1 = y - 125 * m; o = im.copy(); A, B = (int(x), int(y)), (int(x), int(y1)); cv2.line(o, A, B, dark, int(15 * m), cv2.LINE_AA); cv2.line(o, A, B, (255, 255, 255), max(3, int(7 * m)), cv2.LINE_AA); cv2.circle(o, B, int(46 * m), dark, -1, cv2.LINE_AA); cv2.circle(o, B, int(40 * m), col, -1, cv2.LINE_AA)
        if not p.get('mark'): cv2.circle(o, B, int(15 * m), dark, -1, cv2.LINE_AA)
        cv2.addWeighted(o, a, im, 1 - a, 0, im)
        if p.get('mark'): text(im, str(p['mark'])[:3], x, y1, 58 * m, (255, 255, 255), a)
        if p.get('label'): L = str(p['label']).upper(); z = fit(L, 62 * k, W); w = ImageFont.truetype(FONT, int(z)).getlength(L) / 2 + 30 * k; text(im, L, min(max(x, w), W - w), y1 - 100 * m, z, a=a)
    def close(s):
        if s.p: s.p.stdin.close(); s.p.wait()

_ENG_LOCK = None
def engine():
    global _ENG_LOCK
    import threading
    if _ENG_LOCK is None: _ENG_LOCK = threading.Lock()
    src = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'flight.c'); f = os.path.expanduser('~/.venoxal/bin/flight-' + hashlib.sha1(open(src, 'rb').read()).hexdigest()[:10])
    if not os.path.exists(f):
        with _ENG_LOCK:
            if not os.path.exists(f):
                cc = shutil.which('gcc') or shutil.which('clang') or shutil.which('cc')
                if not cc: fail('film.flight needs a C compiler (gcc or clang). Install one, or use map.flight for this scene')
                os.makedirs(os.path.dirname(f), exist_ok=True)
                tmp = f'{f}.tmp.{os.getpid()}.{threading.get_ident()}'
                r = subprocess.run([cc, '-O3', '-march=native', '-ffast-math', '-o', tmp, src, '-lm', '-lpthread'], capture_output=True, text=True)
                if r.returncode:
                    try: os.remove(tmp)
                    except OSError: pass
                    fail('the flight program could not be built: ' + r.stderr.strip()[-300:])
                try:
                    os.replace(tmp, f)
                except OSError:
                    try: os.remove(tmp)
                    except OSError: pass
                    if not os.path.exists(f): raise
    return f
