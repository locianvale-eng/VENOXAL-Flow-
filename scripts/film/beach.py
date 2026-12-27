"""A real beach from above (stabilised clip, the sea keeps moving) whose sand can go and come back.
film.beach  actions on spoken words: vanish (the sand is ripped away), plan (a building is drawn on it), waves (every wave brings some sand back), return (one big wave brings it all back)
film.dig    diggers and trucks take the sand away, by day or at night with their lamps
film.count  a field full of trucks, the number counts up while the camera goes back"""
import math
import cv2, numpy as np
from common import *

PW, PH = 2560, 1440; PPM = 23.   # the picture of the beach in pixels, and pixels per metre
SIZE = {'loaded': 8 * 1.55, 'empty': 8 * 1.55, 'digger': 10 * 1.55}   # metres of a sprite picture

class Beach:
    def __init__(s, o, W, H, dur):
        s.o, s.W, s.H, s.dur, s.k = o, W, H, dur, min(W, H) / 1080; rng = np.random.default_rng(11); s.half = (H // 2, W // 2); s.GY, s.GX = np.mgrid[0:H // 2, 0:W // 2].astype(f32)
        s.land = cv2.imread(pack('beach', 'land.jpg')).astype(f32); c = cv2.VideoCapture(pack('beach', 'sea.mp4')); s.sea = []
        while True:
            ok, f = c.read()
            if not ok: break
            s.sea.append(f)
        y = np.mgrid[0:740, 0:2000]; s.FE = np.minimum(ss(0, 70, y[0]), ss(0, 120, np.minimum(y[1], 1999 - y[1])))[..., None].astype(f32); far = s.land[700:, 280:2280][::9, ::9].reshape(-1, 3).mean(0)
        s.gain = f32([far / np.maximum(1, x[::9, ::9].reshape(-1, 3).mean(0)) for x in s.sea])
        # where there is sand, how deep it can go
        u8 = s.land.astype(np.uint8); hsv = cv2.cvtColor(u8, cv2.COLOR_BGR2HSV); m = ((u8.min(2) > 165) & (hsv[..., 1] < 60)).astype(np.uint8); m[820:] = 0; m[:300] = 0; m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((41, 41), np.uint8)); _, lab, st, _ = cv2.connectedComponentsWithStats(m)
        m = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8); m[:, :60] = 0; m[:, 2500:] = 0; hw, hh = PW // 2, PH // 2; d = cv2.resize(cv2.distanceTransform(cv2.copyMakeBorder(m, 1, 1, 1, 1, cv2.BORDER_CONSTANT), cv2.DIST_L2, 5)[1:-1, 1:-1], (hw, hh))
        yy, xx = np.mgrid[0:hh, 0:hw].astype(f32) * 2 + 1; ed = d + noise(rng, hh, hw, 40, 5) * 46; N1, N2 = noise(rng, hh, hw, 90, 6), noise(rng, hh, hw, 12, 3); N1 /= N1.std(); N2 /= N2.std()
        zone = ss(2, 14, d) * ss(26, 60, ed) * ss(478, 512, yy + cv2.resize(noise(rng, 8, 2048, 70, 5)[3:4], (hw, 1)) * 62)
        s.DM = (np.clip(.55 * np.round((.82 + .17 * N1) * 7) / 7 + .45 * (.8 + .17 * N1) + .045 * N2, .38, 1.12) * zone).astype(f32)
        s.sweep = np.clip((xx - 560) / 900 + .05 * N1, -.2, 2).astype(f32); s.fill = (np.clip((yy - 430) / 370, 0, 1) + .05 * N1).astype(f32)   # fill: 1 at the sea
        s.digs = np.min([np.hypot((xx - a) * .62, yy - b) / 290 + i * .05 for i, (a, b) in enumerate(((880, 600), (1170, 640), (1010, 690), (740, 690), (1330, 570)))], 0).astype(f32) + .05 * N1.astype(f32)
        NF, ST = noise(rng, PH, PW, 64, 6), noise(rng, PH, PW, 10, 2); NF /= NF.std(); ST /= ST.std(); g = np.clip((grain((PH, PW), .52) - 1) * .62 + 1, .45, 1.6)
        r = 1 + .45 * (cv2.GaussianBlur(g, (0, 0), 1.2) - 1) + .09 * NF + .16 * np.clip(ST - 1.1, 0, 2) - .12 * np.clip(-ST - 1.3, 0, 2); mix = ss(-1.2, 1.4, cv2.resize(N1, (PW, PH)))[..., None]
        s.dirt = (r[..., None] * (f32([96, 132, 160]) * mix + f32([84, 108, 124]) * (1 - mix))).clip(0, 255).astype(np.uint8)
        s.rid = tile_noise(rng, 1024, 64, 5); wx, wy = tile_noise(rng, 1024, 128, 3) * 18, tile_noise(rng, 1024, 128, 3) * 18; y2, x2 = np.mgrid[0:1024, 0:1024].astype(f32); s.rid = cv2.remap(s.rid, (x2 + wx) % 1024, (y2 + wy) % 1024, cv2.INTER_LINEAR); s.lace = np.exp(-(np.abs(s.rid) / .16) ** 1.3).astype(f32)
        e = noise(rng, 8, 4096, 160, 5)[3]; s.edge = np.tile((e / e.std())[None], (4, 1)).astype(f32); s.soft = tile_noise(rng, 1024, 128, 6) / 1.2; s.PY, s.PX = np.mgrid[0:PH, 0:PW].astype(f32)
        s.umb = np.ones((PH, PW, 3), f32); U = [s.ratio(f'umb{i}.jpg') for i in range(3)]
        for k, x, y, z in ((0, 900, 560, .95), (1, 1210, 640, .95), (2, 720, 650, 1.), (0, 1420, 600, .9), (2, 1080, 480, .9), (1, 560, 560, .85), (2, 1290, 520, .85), (0, 1700, 620, .9), (1, 1560, 480, .85), (2, 980, 700, .8)):
            u = cv2.resize(U[k], None, fx=z * .75, fy=z * .75, interpolation=cv2.INTER_AREA); h, w = u.shape[:2]; y0, x0 = y - h // 2, x - w // 2; s.umb[y0:y0 + h, x0:x0 + w] *= u
        s.xsweep = (cv2.resize(xx, (PW, PH)) - 560) / 900; s.SP = {}; s.plan(o)
    def ratio(s, f):   # a parasol with its people and shadow, as "how much darker or lighter than the sand around it"
        c = cv2.imread(pack('beach', f)).astype(f32); b = np.median(np.concatenate([c[:16].reshape(-1, 3), c[-16:].reshape(-1, 3), c[:, :16].reshape(-1, 3)]), 0); q = np.clip(c / b, 0, 1.25); g = q.mean(2, keepdims=True); dark = ss(.95, .6, q[..., 1:].max(2))[..., None]; q = q * (1 - dark) + (.3 + .7 * g) * f32([1.06, 1, .96]) * dark; h, w = q.shape[:2]; Y, X = np.mgrid[0:h, 0:w]
        q = 1 + (q - 1) * ss(2, 44, np.minimum(np.minimum(X, w - 1 - X), np.minimum(Y, h - 1 - Y)))[..., None]; dev = np.abs(q - 1).max(2); return (1 + (q - 1) * ss(.14, .3, cv2.GaussianBlur(dev, (0, 0), 3))[..., None]).astype(f32)
    # ---------------------------------------------------------------- the story of the sand
    def plan(s, o):
        use, dur = o['film'], s.dur; s.acts = sorted(o.get('actions') or [], key=lambda a: a['t']); s.gone = o.get('start', 'full') == 'gone'; s.night = float(o.get('night', 0)); s.people = o.get('people', True) is not False
        first = s.acts[0]['t'] if s.acts else dur * .5; big = next((a['t'] for a in s.acts if a['do'] in ('vanish', 'return')), None); cam = o.get('camera') or ('out' if s.gone or use == 'dig' else 'in'); w = 1.0 if s.H > s.W else 2.6
        if use == 'dig': K = [(0, 1010, 640, 560, 6, .10), (dur * .45, 985, 662, 650, 1, .06), (dur, 1000, 695, 775, -3, 0)]
        elif cam == 'still': K = [(0, 1000, 700, 720, 0, .04), (dur, 1000, 700, 712, 0, .04)]
        elif cam == 'out': K = [(0, 1055, 655, 480, 7, .14), (dur * .5 if big is None else min(dur, big + .6), 1010, 690, 640, 1, .07), (dur, 995, 712, 735, -2, .02)]
        else: t = big if big is not None else first; K = [(0, 985, 722, 770, 0, 0), (max(.05, t), 990, 712, 735, 0, .02), (min(dur, t + 1.25), 1015, 688, 640, 3, .1), (max(dur, t + 1.3), 1042, 678, 560, 5, .13)]
        s.keys = [(t, x, y, a * w, r if w == 1 else r * .3, tl if w == 1 else tl * .5) for t, x, y, a, r, tl in K]
        if s.keys[0][3] > 1700: s.keys = [(t, 1280, y, min(a, 1900), r, tl) for t, x, y, a, r, tl in s.keys]
    def cam(s, t):
        K = s.keys; i = max(0, sum(t >= x[0] for x in K) - 1); a, b = K[i], K[min(i + 1, len(K) - 1)]; u = 0 if a is b else (t - a[0]) / max(1e-6, b[0] - a[0]); u = u * u * (3 - 2 * u); cx, cy, w, rot, tl = [a[j] + (b[j] - a[j]) * u for j in range(1, 6)]
        cx += 3 * math.sin(t * 1.1); cy += 2.5 * math.sin(t * .9 + 1); r = math.radians(rot); h = w * s.H / s.W; src = []
        for X, Y in ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)): q = 1 - tl * Y; x, y = X * w * q, Y * h; src.append((cx + x * math.cos(r) - y * math.sin(r), cy + x * math.sin(r) + y * math.cos(r)))
        return cv2.getPerspectiveTransform(f32(src), f32([(0, 0), (s.W, 0), (s.W, s.H), (0, s.H)]))
    def pj(s, M, x, y): p = M @ np.array([x, y, 1.]); return p[0] / p[2], p[1] / p[2]
    def jac(s, M, x, y): a = np.array(s.pj(M, x, y)); return a, np.array(s.pj(M, x + 10, y)) / 10 - a / 10, np.array(s.pj(M, x, y + 10)) / 10 - a / 10
    def warp(s, a, M, fl=cv2.INTER_LINEAR, z=1.): return cv2.warpPerspective(a, (M @ np.array([[z, 0, (z - 1) / 2], [0, z, (z - 1) / 2], [0, 0, 1]])).astype(f32), (s.W, s.H), flags=fl, borderMode=cv2.BORDER_REFLECT)
    def wrap(s, a, x, y): return cv2.remap(a, (x % 1024).astype(f32), (y % 1024).astype(f32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
    def ground(s, t):
        N = len(s.sea); k = (t * 30 + 40) % N; i = int(k); x = s.sea[i].astype(f32) * s.gain[i]
        if i > N - 20: j = i - (N - 20); a = j / 20; x = x * (1 - a) + s.sea[j].astype(f32) * s.gain[j] * a
        P = s.land.copy(); P[700:, 280:2280] = P[700:, 280:2280] * (1 - s.FE) + x * s.FE; return P
    def sprite(s, o, M, kind, x, y, th, sc=1.):
        if kind not in s.SP: s.SP[kind] = [q[::-1] for q in sprites('vehicles/' + kind)]
        S = s.SP[kind]; n = len(S); psi = (th + 90) % 360; i = int(round(psi / (360 / n))) % n; im = S[i]; res = math.radians((psi - i * 360 / n + 180) % 360 - 180); q = SIZE[kind] * PPM * sc / im.shape[0]
        a, jx, jy = s.jac(M, x, y); A = np.c_[jx, jy] @ (np.array([[math.cos(res), -math.sin(res)], [math.sin(res), math.cos(res)]]) * q); c = im.shape[0] / 2; off = a - A @ np.array([c, c]); e = np.abs(A @ np.array([[c, c, -c, -c], [c, -c, c, -c]])).max(1)
        x0, y0 = max(0, int(a[0] - e[0])), max(0, int(a[1] - e[1])); x1, y1 = min(s.W, int(a[0] + e[0]) + 1), min(s.H, int(a[1] + e[1]) + 1)
        if x1 <= x0 or y1 <= y0: return
        w = cv2.warpAffine(im, f32([[A[0, 0], A[0, 1], off[0] - x0], [A[1, 0], A[1, 1], off[1] - y0]]), (x1 - x0, y1 - y0), flags=cv2.INTER_AREA if np.hypot(*A[0]) < .8 else cv2.INTER_LINEAR); al = w[..., 3:] / 255; o[y0:y1, x0:x1] = o[y0:y1, x0:x1] * (1 - al) + w[..., :3] * al
    def lamps(s, L, M, x, y, th, power, R, sp):
        a, jx, jy = s.jac(M, x, y); k = np.hypot(*jx); t = math.radians(th); f = jx * math.cos(t) + jy * math.sin(t); f /= np.hypot(*f); n = np.array([-f[1], f[0]]); p = a + f * k * 88; X, Y = s.GX - p[0] / 2, s.GY - p[1] / 2; u, v = (X * f[0] + Y * f[1]) * 2 / k, (X * n[0] + Y * n[1]) * 2 / k
        for q in (-24, 24): L += power * np.exp(-((v - q) / (sp * np.maximum(u, 0) + 13)) ** 2) * np.exp(-np.maximum(u, 0) / R) / (1 + np.exp(np.clip(-u / 5, -40, 40)))
    def render(s, t, D, umb=None, night=0., cars=(), wave=None, dust=()):
        M = s.cam(t); P = s.ground(t); W, H = s.W, s.H
        if umb is not None: P *= 1 + (s.umb - 1) * umb
        o = s.warp(np.clip(P, 0, 255).astype(np.uint8), M, cv2.INTER_CUBIC).astype(f32) * f32([.93, .955, .985]); k = np.hypot(*s.jac(M, 1000, 650)[1])   # k = screen pixels per beach pixel
        if D is not None and D.max() > .01:
            D = s.warp(D.astype(f32), M, cv2.INTER_CUBIC, 2.); B = cv2.GaussianBlur(D, (0, 0), 1.5 * k); g = (cv2.Sobel(B, cv2.CV_32F, 1, 0, ksize=5, scale=1 / 64) + cv2.Sobel(B, cv2.CV_32F, 0, 1, ksize=5, scale=1 / 64)) * k; sh = np.zeros_like(B)
            for q in (6, 14, 26, 42): sh = np.maximum(sh, B - cv2.warpAffine(B, f32([[1, 0, q * k], [0, 1, q * .62 * k]]), (W, H), borderMode=cv2.BORDER_REPLICATE) - q * .0125)
            sh = cv2.GaussianBlur(ss(0, .16, sh).astype(f32), (0, 0), 1.6 * k); T = s.warp(s.dirt, M).astype(f32); a = ss(.05, .3, D)[..., None]; wet = ss(.965, .995, B)[..., None]; wn = cv2.resize(s.wrap(s.soft, s.GX * 2, s.GY * 2 + t * 14), (W, H))[..., None]
            T *= 1.3 - .45 * D[..., None]; T = T * (1 - .86 * wet) + (f32([142, 146, 92]) * (.86 + .07 * wn) + np.clip(wn - 1.1, 0, 1) * 60) * .86 * wet
            lam = np.clip(1 - 11 * g, .3, 1.6)[..., None] * (1 - wet) + wet; o = o * (1 - a) + T * a; o *= 1 + (lam - 1) * ss(0, .12, D)[..., None]; o *= 1 - .58 * sh[..., None]; o *= 1 - .1 * cv2.GaussianBlur((ss(.02, .12, D) * (1 - ss(.12, .4, D))).astype(f32), (0, 0), k)[..., None]
        if wave is not None:   # wave = beach y of the front edge of the water
            Y, X = s.warp(s.PY, M), s.warp(s.PX, M); e = wave + cv2.remap(s.edge, (X * 1.1 + t * 16) % 4000, np.ones_like(X), cv2.INTER_LINEAR) * 21; dd = Y - e; inw = ss(-2, 5, dd) * ss(840, 770, Y); l1, l2, m3 = s.wrap(s.lace, X * 2.1 + t * 9, Y * 2.1 - t * 30), s.wrap(s.lace, X * 4.3, Y * 4.3 - t * 60), s.wrap(s.rid, X * .8, Y * .8 - t * 20)
            al = (inw * (.34 + .3 * ss(0, 190, dd)))[..., None]; o = o * (1 - al) + (o * .42 + f32([206, 206, 128]) * .6) * al; crest = np.exp(-((dd - 6) / 6.5) ** 2) * (.75 + .25 * l2) + np.exp(-np.maximum(dd - 6, 0) / 26) * (dd > 2) * np.clip(.55 + .5 * l2 + .25 * m3, 0, 1) * .8
            foam = (np.clip(crest + np.maximum(l1 * .75, l2 * .5) * np.exp(-np.maximum(dd, 0) / 130) * np.clip(.75 + .45 * m3, 0, 1.2), 0, 1) * inw * ss(-2, 2, dd) * .95)[..., None]; o = o * (1 - foam) + f32([253, 252, 249]) * foam; o *= 1 - (ss(-60, -5, dd) * (1 - ss(-2, 4, dd)) * .16)[..., None]
        for c in cars: s.sprite(o, M, *c)
        for x, y, r, al in dust:
            if al > .01: a, jx, _ = s.jac(M, x, y); q = r * np.hypot(*jx) / 2; m = np.exp(-((s.GX - a[0] / 2) ** 2 + (s.GY - a[1] / 2) ** 2) / (q * q) * 1.6) * np.clip(.55 + .55 * s.wrap(s.soft, s.GX * .9 + t * 60, s.GY * .9 - t * 25), 0, 1) * al; m = cv2.resize(m.astype(f32), (W, H))[..., None]; o = o * (1 - m) + f32([196, 222, 238]) * m
        if night > 0:
            L = np.zeros(s.half, f32)
            for c in cars: s.lamps(L, M, *c[1:4], *((1.25, 250, .3) if c[0] != 'digger' else (.9, 170, .55)))
            L = cv2.resize(np.minimum(L, 1.7), (W, H))[..., None]; o = o * (1 - night) + (o * f32([.34, .215, .15]) + o * L * f32([.494, .76, .931]) + L * f32([10, 17, 22])) * night
        return o, M
    def frame(s, t):
        o = {'beach': s.f_beach, 'dig': s.f_dig}[s.o['film']](t); return words(np.clip(o, 0, 255), s.o.get('texts'), t)
    def f_beach(s, t):
        D = s.DM * (1.0 if s.gone else 0.0); u = 0. if s.gone or not s.people else 1.; wave = None; dust = []; shade = 0; draw = None
        for a in s.acts:
            x = t - a['t']; L = a.get('dur')
            if a['do'] == 'plan': draw = a; continue
            if x < 0: continue
            if a['do'] == 'vanish':
                L = L or 1.2; p = -.2 + 1.75 * float(ss(0, L, x)); D = s.DM * ss(0, .14, p - s.sweep); u = ss(0, .06, s.xsweep - p + .02)[..., None] if x < L * 1.1 and s.people else 0.; f = 560 + 900 * p; al = ramp(x, .1) * (1 - ramp(x - L * .9, .3)); dust = [(f, 540, 170, .85 * al), (f - 50, 685, 190, .8 * al)]
            elif a['do'] == 'return':   # the light of years goes over it, then one wave
                L = L or 1.0; f = float(ss(L * .55, L * 1.25, x)); D = D * (1 - ss(0, .25, f * 1.35 - (1 - s.fill))); wave = 840 - 470 * math.sin(math.pi * x / (L * 1.35)) if 0 < x < L * 1.35 else None; u = ramp(x - L * 1.3, .25) if s.people else 0.
            elif a['do'] == 'waves':
                n = int(a.get('count', 3)); L = (L or min(.98 * n, max(.7 * n, s.dur - a['t'] - .4))) / n; w = min(1, max(0, x / L - min(n - 1, int(x / L)))); i = min(n - 1, int(x / L)); on = x < n * L; f = (i + float(ss(.35, .8, w))) / n if on else 1.; D = D * (1 - ss(0, .3, f * 1.45 - (1 - s.fill))); up = math.sin(math.pi * w) ** .8 if on else 0; u = ramp(x - n * L, .25) if s.people else 0.
                wave = 835 - (835 - (610 - 210 * i / max(1, n - 1))) * up if up > .02 else None
        back = next((a for a in s.acts if a['do'] == 'return'), None)
        if back: q = t - back['t'] + .75; shade = ramp(q, .25) * (1 - ramp(q - 1.05, .4))
        o, M = s.render(t, D, u if np.ndim(u) or u > 0 else None, s.night, (), wave, dust)
        if shade > 0: c = s.wrap(s.soft, s.GX * .55 + t * 60 + 900 * float(ss(0, .75, q)), s.GY * .55); o *= 1 - .34 * cv2.resize(ss(.1, 1.1, c).astype(f32), (s.W, s.H))[..., None] * shade
        if draw: o = s.draw(o, M, t - draw['t'], next((a['t'] for a in s.acts if a['do'] == 'vanish' and a['t'] > draw['t']), 99) - draw['t'], draw)
        return o
    def draw(s, o, M, x, end, a):
        k = 1 - ramp(x - end - .08, .25)
        if x < 0 or k <= 0: return o
        ly = np.zeros((s.H, s.W, 3), np.uint8); p = ramp(x, a.get('dur', .95))
        for i, q in enumerate(PLAN):
            n = max(2, int(len(q) * min(1, max(0, p * 1.5 - i * .07)))); cv2.polylines(ly, [np.int32([[int(v * 16) for v in s.pj(M, *u)] for u in q[:n]])], False, (255, 240, 190), max(2, int(4 * s.k)), cv2.LINE_AA, 4)
        g = cv2.GaussianBlur(ly, (0, 0), 9 * s.k).astype(f32) * 1.3 + ly; al = np.clip(g.max(2, keepdims=True) / 255, 0, 1) * k * .9; o = o * (1 - al) + np.clip(g, 0, 255) * al
        if a.get('text'): X, Y = s.pj(M, 1005, 205); z = fit(a['text'], 70 * s.k, s.W); o = text(o, a['text'], s.W / 2, max(s.H * .16, Y - 205 * s.k), z, (255, 255, 255), ramp(x - .2) * k, pop((x - .2) / .35))
        return o
    def f_dig(s, t):
        u = s.o; t0 = float(u.get('from', .1)); t1 = float(u.get('until', s.dur)); D = s.DM * ss(0, .12, .02 + 1.25 * float(ss(t0, t1, t)) - s.digs); cars = []; dust = []; n = int(u.get('diggers', 2)); per = float(u.get('trucks', 7)); gap = 335 * 7 / per
        for i, (x, y, b) in enumerate(((815, 560, 70), (1195, 585, 95), (1010, 640, 85))[:n]): th = b + 58 * math.sin(t * 3.1 + i * 2.1); cars.append(('digger', x, y, th)); dust.append((x + 95 * math.cos(math.radians(th)), y + 95 * math.sin(math.radians(th)), 60, .38))
        way = gap * math.ceil(1500 / gap)
        for i in range(int(way / gap)):   # an endless row: full trucks leave to the right, empty ones come in from the left
            x = 330 + (i * gap + t * 300 + 700) % way
            if x < 1740: cars.append(('loaded' if x > 860 else 'empty', x, 447 + 5 * math.sin(x * .012), 1.5 * math.cos(x * .012))); dust.append((x - 120, 455, 50, .28))
        dawn = s.night
        if s.night and t > s.dur * .5 and u.get('days', True): dawn *= 1 - .62 * (.5 - .5 * math.cos(2 * math.pi * float(np.clip((t - s.dur * .5) / (s.dur * .245), 0, 2))))
        return s.render(t, D, None, dawn, cars, None, dust)[0]

def _rect(x0, y0, x1, y1, n=40): c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]; return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for a, b in zip(c, c[1:]) for i in range(n + 1)]
def _ring(x, y, a, b): return [(x + a * math.cos(i / 40 * math.pi), y + b * math.sin(i / 40 * math.pi)) for i in range(81)]
PLAN = [_rect(720, 150, 1290, 255), _rect(720, 255, 800, 395), _rect(1210, 255, 1290, 395), *(_rect(x, 175, x + 40, 235) for x in (860, 960, 1060, 1160)), _ring(1005, 335, 120, 42), _ring(1005, 335, 62, 20), *(_ring(740 + i * 88, 500, 20, 20) for i in range(7)), *(_rect(728 + i * 88, 535, 752 + i * 88, 580, 10) for i in range(7))]

class Count:
    """as many trucks as the number says (more than 500: the same field), the camera goes back while it counts"""
    def __init__(s, o, W, H, dur):
        s.o, s.W, s.H, s.dur, s.k = o, W, H, dur, min(W, H) / 1080; rng = np.random.default_rng(5); n = min(500, max(1, int(o['value']))); wide = W / H; cw, ch = 96, 216; s.cols = max(1, round(math.sqrt(n * wide * ch / cw))); s.rows = math.ceil(n / s.cols); gw, gh = s.cols * cw + 400, s.rows * ch + 400
        if gh * wide > gw: gw = int(gh * wide)
        else: gh = int(gw / wide)
        g = np.tile(tile_noise(rng, 2048, 256, 8), (gh // 2048 + 1, gw // 2048 + 1))[:gh, :gw]; f = cv2.GaussianBlur(rng.normal(0, 1, (gh, gw)).astype(f32), (0, 0), .8); P = f32([150, 176, 196]) * (1 + .045 * g + .035 * f / f.std())[..., None]
        im = cv2.imread(o['image'], cv2.IMREAD_UNCHANGED).astype(f32) if o.get('image') else sprites('vehicles/loaded')[0][::-1]
        if im.shape[2] < 4: fail(f'film.count: the picture {os.path.basename(o["image"])} needs a see-through background (png or webp)')
        z = 317 / im.shape[0] if not o.get('image') else 200 / max(im.shape[0], im.shape[1] * 2.1); im = cv2.resize(im, None, fx=z, fy=z, interpolation=cv2.INTER_AREA); h, w = im.shape[:2]; x0, y0 = (gw - s.cols * cw) / 2, (gh - s.rows * ch) / 2
        for i in range(n):
            r, c = divmod(i, s.cols); x, y = int(x0 + c * cw + cw / 2 + rng.uniform(-3, 3)) - w // 2, int(y0 + r * ch + ch / 2 + rng.uniform(-6, 6)) - h // 2; R = P[max(0, y):y + h, max(0, x):x + w]; q = im[max(0, -y):, max(0, -x):][:R.shape[0], :R.shape[1]]; a = q[..., 3:] / 255; R[:] = R * (1 - a) + q[..., :3] * rng.uniform(.88, 1.08) * a
        s.pyr = [np.clip(P, 0, 255).astype(np.uint8)]; s.g = (gw, gh, int(y0 + (s.rows // 2) * ch + ch / 2), int(x0 + (s.cols // 2) * cw + cw / 2))
        for _ in range(3): s.pyr.append(cv2.pyrDown(s.pyr[-1]))
        s.Y = np.mgrid[0:H, 0:W][0]
    def frame(s, t):
        o, W, H = s.o, s.W, s.H; t0 = float(o.get('t', .12)); L = min(1.35, max(.6, s.dur - t0 - .5)); u = 1 - (1 - float(np.clip((t + .05) / (L + t0), 0, 1))) ** 2.6; gw, gh, my, mx = s.g; w0, w1 = 250 * max(1, W / H), gw - 60; wv = w0 * (w1 / w0) ** u * (1 - .03 * max(0, t - t0 - L)); cx, cy = mx * (1 - u) + gw / 2 * u, my * (1 - u) + gh / 2 * u
        r = math.radians(-14 * (1 - u)); z = wv / W; lv = int(np.clip(math.floor(math.log2(max(z, 1))), 0, 3)); k = 2 ** lv; c, d = math.cos(r) * z, math.sin(r) * z; A = f32([[c / k, -d / k, (cx - (W / 2 * c - H / 2 * d)) / k], [d / k, c / k, (cy - (W / 2 * d + H / 2 * c)) / k]])
        p = cv2.warpAffine(s.pyr[lv], A, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT).astype(f32); y = H * float(o.get('y', 19)) / 100; a = ramp(t - t0 + .02); p *= (1 - .42 * np.exp(-((s.Y - y - 20 * s.k) / (190 * s.k)) ** 2) * a)[..., None].astype(f32); v = int(o['value'])
        n = int(round(1 + (v - 1) * float(ss(0, 1, np.clip((t - t0) / (L * .92), 0, 1))))); s_ = f'{n:,}'; p = text(p, s_, W / 2, y, fit(f'{v:,}', 230 * s.k, W), (255, 214, 10), a, 1 + .06 * math.sin(min(1, max(0, (t - t0 - L) / .25)) * math.pi))
        if o.get('prefix'): p = text(p, str(o['prefix']), W / 2, y - 155 * s.k, 64 * s.k, a=a)
        if o.get('unit'): p = text(p, str(o['unit']), W / 2, y + 150 * s.k, fit(str(o['unit']), 74 * s.k, W), a=ramp(t - t0 - .6), sc=pop((t - t0 - .6) / .3))
        return words(np.clip(p, 0, 255), o.get('texts'), t)
