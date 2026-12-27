"""film.lineup: dark figures under spots at a height wall, and a dim witness room beside it. Actions on spoken words:
witness (the camera goes over), phone (it rings), shadow (a large shadow grows behind the witness), back, fall (the letters of "text" tip over and fall), leave (the figures vanish one by one)"""
import math
import cv2, numpy as np
from common import *

H0, FL, PXM = 1920, 1235, 345   # height of the set, its floor line, pixels per metre
class Lineup:
    def __init__(s, o, W, H, dur):
        s.o, s.W, s.H, s.dur = o, W, H, dur; s.n = n = int(o.get('people', 5)); s.wide = W > H; rng = np.random.default_rng(4); s.gap = 208; s.lw = max(1290, 48 + n * s.gap + 202); s.WW = WW = s.lw + 1310; s.mid = 24 + (n * s.gap + 16) / 2 if n > 4 else s.lw / 2 - 100; s.room = s.lw + 610
        def nz(h, w, octs):
            q = np.zeros((h, w), f32)
            for c, a in octs: q += a * cv2.resize(rng.standard_normal((max(2, h // c), max(2, w // c))).astype(f32), (w, h), interpolation=cv2.INTER_CUBIC)
            return q
        wall = np.full((H0, WW, 3), (150, 160, 165), f32); wall *= (1 + .07 * nz(H0, WW, [(300, .5), (90, .35), (24, .2), (6, .12), (2, .1)]))[..., None]; st = cv2.GaussianBlur(cv2.resize(np.maximum(0, rng.standard_normal((1, WW // 14)).astype(f32)), (WW, H0)), (0, 0), 7); wall *= (1 - .07 * st * ss(1500, 0, np.arange(H0, dtype=f32))[:, None])[..., None]
        im = Image.fromarray(np.clip(wall, 0, 255).astype(np.uint8)); d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, 34)
        for cm in range(120, 221, 10):
            y = FL + 26 - int(cm / 100 * PXM); big = cm % 20 == 0; d.line([(0, y), (s.lw, y)], fill=(78, 84, 90) if big else (112, 120, 126), width=5 if big else 2)
            if big:
                for x in (18, s.lw - 120): d.text((x, y - 44), f'{cm}', font=f, fill=(70, 76, 84))
        wall = np.asarray(im).astype(f32); wall *= (1 + .03 * nz(H0, WW, [(2, 1), (5, .6)]))[..., None]; fh = H0 - FL; fl = np.full((fh, WW, 3), (92, 98, 102), f32) * (1 + .1 * cv2.resize(nz(fh // 2, WW // 4, [(40, .6), (8, .5), (2, .3)]), (WW, fh)))[..., None]
        wall[FL:] = fl * (.8 - .35 * np.linspace(0, 1, fh, dtype=f32)[:, None])[..., None]; wall[FL - 26:FL] *= .45; wall[FL - 28:FL - 26] *= 1.25; wall[:, s.lw:s.lw + 40] *= .35; wall[:, s.lw + 40:] *= f32([.80, .72, .66]); s.wall = wall
        s.xs = [s.mid + (i - (n - 1) / 2) * s.gap for i in range(n)]
        def man(name, z): a = [cv2.resize(q, None, fx=z, fy=z, interpolation=cv2.INTER_AREA if z < 1 else cv2.INTER_CUBIC) for q in sprites('people/' + name)]; return a
        z = PXM * 2.2 / sprites('people/m1')[0].shape[0]; s.men = [man(f'm{i % 5 + 1}', z * (1, 1.03, .98, 1.05, .99)[i % 5]) for i in range(n)]; s.sit = man('sit', z * 1.17)
        s.Y, s.X = np.mgrid[0:H0 // 4, 0:WW // 4].astype(f32) * 4; s.cones = [s.cone(x, 330, 60, 150, FL + 40) for x in s.xs]; s.lamp = s.cone(s.room, 345, 50, 450, FL + 90)
        A = {a['do']: a for a in o.get('actions') or []}; far = 1e6; g = lambda k: float(A[k]['t']) if k in A else far; s.t = {k: g(k) for k in ('witness', 'phone', 'shadow', 'back', 'fall', 'leave')}; s.word = str(A.get('fall', {}).get('text', 'CASE'))
        if s.t['witness'] < far and s.t['back'] == far: s.t['back'] = next((x for x in sorted((s.t['fall'], s.t['leave'])) if x > s.t['witness'] and x < far), far) - .45 if min(s.t['fall'], s.t['leave']) < far else far
    def cone(s, cx, top, w0, w1, by): k = np.clip((s.Y - top) / (by - top), 0, 1.6); return cv2.GaussianBlur((np.exp(-((s.X - cx) / (w0 + (w1 - w0) * k)) ** 4) * ss(top - 60, top + 160, s.Y) * ss(by + 330, by - 60, s.Y)).astype(f32), (0, 0), 5)
    def swing(s, L, t): n = len(L); x = t * 8 % (2 * n - 2) if n > 1 else 0; x = x if x <= n - 1 else 2 * n - 2 - x; i = int(x); return L[i] if i >= n - 1 else cv2.addWeighted(L[i], 1 - x + i, L[i + 1], x - i, 0)   # there and back, no jump
    def put(s, img, a, cx, foot, al=1., gain=1.6, flip=False):
        a = a[::-1] if flip else a; h, w = a.shape[:2]; b = round(h * (1 - .1 / 2.2)); x = round(cx - w / 2); y = round(foot - (h - b if flip else b)); x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, img.shape[1]), min(y + h, img.shape[0])
        if x1 > x0 and y1 > y0: c = a[y0 - y:y1 - y, x0 - x:x1 - x]; m = c[..., 3:] / 255 * al; R = img[y0:y1, x0:x1]; R *= 1 - m; R += c[..., :3] * gain * m
    def loom(s, k):
        z = (1.5 + .55 * k) / 4; b = cv2.resize(s.men[min(3, s.n - 1)][0][..., 3], None, fx=z, fy=z, interpolation=cv2.INTER_AREA) / 255; o = np.zeros_like(s.lamp); h, w = b.shape; x, by = int((s.room + 260 - 60 * k) / 4) - w // 2, (FL + 150) // 4; y0 = max(0, by - h); x1 = min(o.shape[1], x + w); o[y0:by, x:x1] = b[y0 - by + h:, :x1 - x]; return cv2.GaussianBlur(o, (0, 0), 5 - 2 * k)
    def frame(s, t):
        T, W, H = s.t, s.W, s.H; go = lambda q: float(ss(T['witness'] - .45, T['witness'], q)); bk = lambda q: float(ss(T['back'], T['back'] + .36, q)); p = go(t) * (1 - bk(t)); fallen = min(T['fall'], T['leave']); view = (1920 if not s.wide else 1180) ; base = H / view * (1 if s.wide else min(1, 1080 / (s.n * s.gap + 40)) if s.n > 5 else 1)
        z = 1 + .05 * float(ss(0, 1.6, t)) + (.12 + .1 * float(ss(T['witness'], T['witness'] + 1.6, t))) * p + .01 * min(t, 8) + .04 * float(ss(fallen, fallen + 3, t)) * (1 - p); z *= base; camx = s.mid + (s.room - s.mid) * p
        L = np.full_like(s.lamp, .1); lv = [float(ss(.02 + .12 * i, .07 + .12 * i, t)) for i in range(s.n)]
        for c, l in zip(s.cones, lv): L += c * l * .95
        L += .16 * max(lv) + .1 * float(ss(T['leave'], T['leave'] + .9, t)); on = float(ss(T['witness'] - .4, T['witness'] - .25, t) * (1 - ss(T['back'] - .07, T['back'] + .06, t))); th = float(ss(T['shadow'], T['shadow'] + .4, t)); room = s.lamp * on * 1.15 * (1 - .35 * th)
        L += room * (1 - .85 * s.loom(th) * th) if th > 0 else room; x0 = int(np.clip(camx - W / 2 / z - 30, 0, s.WW - 8)) // 4 * 4; x1 = int(np.clip(camx + W / 2 / z + 30, 0, s.WW)) // 4 * 4; img = s.wall[:, x0:x1] * cv2.resize(L[:, x0 // 4:x1 // 4], (x1 - x0, H0), interpolation=cv2.INTER_LINEAR)[..., None] * f32([.93, 1, 1.07])
        if th * p > 0: img[..., :2] *= 1 - .35 * th * p
        if p < .999:
            for i, x in enumerate(s.xs):
                a = 1 - float(ss(T['leave'] + .17 * i, T['leave'] + .17 * i + .3, t))
                if a > 0: q = s.swing(s.men[i], t + i * .7); s.put(img[FL:FL + 220], q, x - x0, 36, .42 * a, .5, True); s.put(img, q, x - x0, FL + 34, a, .35 + 1.9 * lv[i])
        if p > .001: s.witness(img, s.room - x0, t, on, th)
        ay = .427 if not s.wide else .46; by = 820 if not s.wide else 860; o = cv2.warpAffine(img, f32([[z, 0, W / 2 - (camx - x0) * z], [0, z, H * ay - by * z]]), (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE); v = abs(go(t + 1 / 60) - go(t - 1 / 60)) + abs(bk(t + 1 / 60) - bk(t - 1 / 60)); b = int(v * (s.room - s.mid) * z * .55)
        if b > 3: o = cv2.blur(o, (b, 1))
        if t > T['fall'] - .2: s.fall(o, t - T['fall'])
        o *= (1 - .28 * ((np.arange(W) - W / 2) / W * 2) ** 2)[None, :, None].astype(f32); return words(np.clip(o, 0, 255), s.o.get('texts'), t)
    def witness(s, img, x, t, on, th):
        x = int(x); cv2.line(img, (x, 0), (x, 322), (10, 11, 12), 6, cv2.LINE_AA); cv2.fillConvexPoly(img, np.array([[x - 34, 322], [x + 34, 322], [x + 104, 392], [x - 104, 392]]), (26, 30, 34), cv2.LINE_AA); cv2.ellipse(img, (x, 392), (98, 15), 0, 0, 360, tuple(v * max(on, .08) for v in (150., 225., 255.)), -1, cv2.LINE_AA)
        k = 16 + 14 * on; c = (k * .6, k * .7, k * .8); cv2.rectangle(img, (x - 150, FL - 190), (x - 128, FL + 140), c, -1); cv2.rectangle(img, (x - 150, FL - 360), (x - 132, FL - 180), c, -1); s.put(img, s.swing(s.sit, t), x - 20, FL + 130, 1, .55 + 1.9 * on * (1 - .5 * th))
        ty = FL - 60; c = f32((38, 58, 84)) * (.25 + .9 * on)
        for (a, b), (d, e), m in (((x + 140, ty), (x + 410, ty + 24), 1), ((x + 158, ty + 24), (x + 176, FL + 190), .6), ((x + 372, ty + 24), (x + 390, FL + 190), .6)): cv2.rectangle(img, (a, b), (d, e), tuple(map(float, c * m)), -1)
        q = t - s.t['phone']; ring = float(ss(0, .05, q)) * on; sh = 4 * math.sin(t * 95) * float(ss(0, .05, q)) * (1 if q % .62 < .46 else 0) * on; px = x + 272 + sh; cv2.fillConvexPoly(img, np.array([[px - 62, ty], [px + 62, ty], [px + 46, ty - 46], [px - 46, ty - 46]]).astype(np.int32), (18, 18, 24 + 60 * ring), cv2.LINE_AA); cv2.ellipse(img, (int(px), ty - 60 - int(3 * abs(sh))), (74, 16), 0, 180, 360, (14, 14, 20 + 50 * ring), 14, cv2.LINE_AA)
        if ring > 0:
            for i in range(3):
                u = (t * 3 + i / 3) % 1
                if u < .85: cv2.ellipse(img, (int(px), ty - 70), (int(70 + 90 * u), int(60 + 80 * u)), 0, 205, 335, (40 + 30 * (1 - u), 50 + 50 * (1 - u), 110 + 130 * (1 - u)), 5, cv2.LINE_AA)
    def fall(s, o, t):   # the letters tip over, fall and bounce once
        W, H = s.W, s.H; k = H / 1920 if not s.wide else H / 1300; n = len(s.word); al = float(ss(-.18, -.1, t) * (1 - ss(1.25, 1.5, t))); step = min(180 * k, W * .84 / n); y0, rest, g = H * .18, H * .66, 1900 * k
        for i, ch in enumerate(s.word):
            u = max(0, t - i * .05); r = (-28, 17, -12, 24, -19, 13)[i % 6]; y = y0 + .5 * g * u * u; ang = r * 3.1 * min(1, u / .9)
            if y > rest: w = u - (2 * (rest - y0) / g) ** .5; y = rest - max(0, 190 * k * w - 450 * k * w * w) if w < .42 else rest; ang = r * 3.1
            text(o, ch, W / 2 + (i - (n - 1) / 2) * step + (-30, -8, 14, 34)[i % 4] * k * min(1, u), y, step * 1.05, (240, 240, 235), al, 1, ang)
