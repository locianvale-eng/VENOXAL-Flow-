"""Shared by the film scenes: curves, noise, words on the picture, small packs, writing the video."""
import json, math, os, sys
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont
cv2.setNumThreads(1)   # the frames are shared out to processes instead (film.py)
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
PACKS = os.environ.get('VENOXAL_FILM', os.path.join(ROOT, 'library/media/film'))
FONT = os.path.join(ROOT, 'node_modules/@fontsource/montserrat/files/montserrat-latin-800-normal.woff')
f32 = np.float32

def fail(text): print('ERROR ' + text, flush=True); sys.exit(3)
def pack(*names):
    f = os.path.join(PACKS, *names)
    if not os.path.exists(f): fail(f'the pack "film-{names[0]}" is not here yet. Fetch film-{names[0]}.zip from the Drive library (node scripts/packs.mjs need story.json names it), then: node scripts/packs.mjs import <folder>')
    return f
def ss(a, b, x): z = np.clip((x - a) / (b - a), 0, 1); return z * z * (3 - 2 * z)
def ramp(x, l=.18): return float(np.clip(x / l, 0, 1))
def pop(x): z = min(1, max(0, x)) - 1; return 1 + 2.7 * z ** 3 + 1.7 * z ** 2
_K = [0.0]
for _i in range(400): _u = (_i + .5) / 400; _K.append(_K[-1] + _u ** 1.15 * (1 - _u) ** 2.1)
_K = [v / _K[-1] for v in _K]
def kick(u): x = max(0, min(1, u)) * 400; i = min(399, int(x)); return _K[i] + (_K[i + 1] - _K[i]) * (x - i)   # fast start, long soft landing

def noise(rng, h, w, s, o=4):
    out = np.zeros((h, w), f32); a = 1
    for _ in range(o):
        n = rng.random((h // s + 4, w // s + 4)).astype(f32); out += a * (cv2.resize(n, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)[s:s + h, s:s + w] - .5); a *= .55; s = max(1, s // 2)
        if s == 1: break
    return out
def tile_noise(rng, n, s, o):   # without a seam, mean 0, spread 1
    out = np.zeros((n, n), f32); a = 1
    while o > 0 and s > 1:
        q = np.pad(rng.random((n // s, n // s)).astype(f32), 2, mode='wrap'); out += a * (cv2.resize(q, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)[2 * s:2 * s + n, 2 * s:2 * s + n] - .5); a *= .55; s //= 2; o -= 1
    return out / out.std()
def grain(size, scale):   # light and dark of real sand, mirrored so that it has no seam
    g = cv2.imread(pack('beach', 'dirt.jpg'), 0).astype(f32); g = cv2.resize(g, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA); g = g / cv2.GaussianBlur(g, (0, 0), 60)
    r = np.vstack([np.hstack([g, g[:, ::-1]]), np.hstack([g[::-1], g[::-1, ::-1]])]); return np.tile(r, (size[0] // r.shape[0] + 1, size[1] // r.shape[1] + 1))[:size[0], :size[1]]

_T = {}
def text(o, txt, x, y, size, col=(255, 255, 255), a=1., sc=1., rot=0.):
    """words with a dark rim; x, y = middle. col is red, green, blue"""
    if a <= .01 or not txt: return o
    k = (txt, int(size))
    if k not in _T:
        f = ImageFont.truetype(FONT, int(size)); st = max(3, int(size * .08)); b = f.getbbox(txt, stroke_width=st); p = int(size * .3); w, h = b[2] - b[0] + 2 * p, b[3] - b[1] + 2 * p; m, e = Image.new('L', (w, h)), Image.new('L', (w, h)); at = (p - b[0], p - b[1])
        ImageDraw.Draw(m).text(at, txt, font=f, fill=255); ImageDraw.Draw(e).text(at, txt, font=f, fill=255, stroke_width=st); e = np.asarray(e).astype(f32); e = np.maximum(e * .92, cv2.GaussianBlur(e, (0, 0), size * .08) * .55); _T[k] = np.dstack([np.asarray(m).astype(f32), e]) / 255
    q = _T[k]; h, w = q.shape[:2]; H, W = o.shape[:2]; M = cv2.getRotationMatrix2D((w / 2, h / 2), rot, sc); r = math.hypot(w, h) / 2 * sc + 2; hw, hh = (r, r) if rot else (w * sc / 2 + 2, h * sc / 2 + 2)
    x0, y0, x1, y1 = max(0, int(x - hw)), max(0, int(y - hh)), min(W, int(x + hw) + 1), min(H, int(y + hh) + 1)
    if x1 <= x0 or y1 <= y0: return o
    M[0, 2] += x - w / 2 - x0; M[1, 2] += y - h / 2 - y0; q = cv2.warpAffine(q, M, (x1 - x0, y1 - y0), flags=cv2.INTER_LINEAR) * a; R = o[y0:y1, x0:x1].astype(f32); R *= 1 - q[..., 1:]; R += (np.array(col[::-1], f32) - R) * q[..., :1]; o[y0:y1, x0:x1] = R
    return o
def fit(txt, size, W):
    w = ImageFont.truetype(FONT, 100).getlength(txt) / 100; return min(size, W * .88 / max(w, .1))
def rgb(c, d=(255, 255, 255)):
    names = {'white': (255, 255, 255), 'yellow': (255, 214, 10), 'red': (250, 75, 75), 'orange': (255, 205, 70)}
    if not c: return d
    return names[c] if c in names else tuple(int(c.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4))
def words(o, texts, t):
    """the "texts" of a scene: {t, text, until, y (percent), size, color}; they pop in on their spoken word"""
    H, W = o.shape[:2]; k = min(W, H) / 1080
    for x in texts or []:
        a = ramp(t - x['t'], .08) * (1 - ramp(t - x['until'] + .08, .08))
        if a > 0: size = fit(x['text'], x.get('size', 104) * k, W); o = text(o, x['text'], W / 2, H * x.get('y', 18) / 100, size, rgb(x.get('color')), a, pop((t - x['t']) / .28))
    return o
def sprites(name):
    """a strip of pictures (webp) -> list of BGRA float pictures"""
    f = pack(*name.split('/')) if name.endswith('.webp') else pack(*(name + '.webp').split('/')); a = cv2.imread(f, cv2.IMREAD_UNCHANGED); n = json.load(open(pack(name.split('/')[0], 'info.json')))['frames'][os.path.basename(name).replace('.webp', '')]; w = a.shape[1] // n
    return [a[:, i * w:(i + 1) * w].astype(f32) for i in range(n)]
