"""film.building: hotels by the sea from a drone (real clip, held still); on the word of the action "vanish" the beach in front of them is gone"""
import math
import cv2, numpy as np
from common import *

class Building:
    def __init__(s, o, W, H, dur):
        s.o, s.W, s.H, s.dur = o, W, H, dur; rng = np.random.default_rng(11); c = cv2.VideoCapture(pack('building', 'clip.mp4')); s.F = []
        while len(s.F) < int(dur * 30) + 2:
            ok, f = c.read()
            if not ok: break
            s.F.append(f)
        ref = cv2.resize(cv2.imread(pack('building', 'still.jpg')), (1800, 2160), interpolation=cv2.INTER_CUBIC); s.h, s.w = h, w = ref.shape[:2]; hs = cv2.cvtColor(ref, cv2.COLOR_BGR2HSV); X = np.mgrid[0:h, 0:w][1]; m = ((ref.min(2) > 105) & (hs[..., 1] < 95)).astype(np.uint8); m[(X < 640) | (X > 1180)] = 0
        m = cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8)), cv2.MORPH_CLOSE, np.ones((31, 31), np.uint8)); _, lab, st, _ = cv2.connectedComponentsWithStats(m); m = (lab == 1 + np.argmax(st[1:, 4])).astype(np.uint8)
        r = np.array([np.max(np.nonzero(m[y])[0]) if m[y].any() else 0 for y in range(h)], float); p = np.pad(r, 260, mode='edge'); r = np.array([np.percentile(p[y:y + 521], 18) for y in range(0, h, 4)]); r = cv2.GaussianBlur(np.interp(np.arange(h), np.arange(0, h, 4), r)[:, None], (1, 361), 60)[:, 0] - 14; m[X > r[:, None]] = 0   # the straight edge towards the houses
        d = cv2.distanceTransform(m, cv2.DIST_L2, 5); N, N2, ST = (tile_noise(rng, 2048, a, b) for a, b in ((256, 7), (32, 4), (16, 2))); fitn = lambda q: np.tile(q, (h // 2048 + 1, w // 2048 + 1))[:h, :w]; N, N2, ST = fitn(N), fitn(N2), fitn(ST)
        s.N = N; s.D0 = (ss(4, 30, d + 7 * N) * ss(0, 9, d) * np.clip(.8 + .14 * N + .08 * N2, .4, 1.1) * (1 + .05 * np.clip(ST, -1.5, 1.5))).astype(f32); g = grain((h, w), .8)
        s.rock = (f32([92, 122, 146]) * (1 + .1 * N + .08 * N2 + .55 * (g - 1) + .1 * np.clip(ST - .9, 0, 2) - .09 * np.clip(-ST - 1, 0, 2))[..., None]).astype(f32); s.Y = (np.mgrid[0:h, 0:w][0] / h).astype(f32); s.act = next((a for a in o.get('actions') or [] if a['do'] == 'vanish'), None)
    def frame(s, t):
        n = len(s.F); i = int(t * 30) % (2 * n - 2); f = cv2.resize(s.F[i if i < n else 2 * n - 2 - i], (s.w, s.h), interpolation=cv2.INTER_CUBIC).astype(f32); h, w, W, H = s.h, s.w, s.W, s.H; tv = s.act['t'] if s.act else 1e9; L = (s.act or {}).get('dur', .65)
        if t > tv - .01:
            D = (s.D0 * ss(0, .10, -.15 + 1.45 * float(ss(0, L, t - tv)) - s.Y - .03 * s.N)).astype(f32); B = cv2.GaussianBlur(D, (0, 0), 2.5); g = cv2.Sobel(B, cv2.CV_32F, 1, 0, ksize=5, scale=1 / 64) + cv2.Sobel(B, cv2.CV_32F, 0, 1, ksize=5, scale=1 / 64); a = ss(.05, .35, D)[..., None]; wet = ss(.86, .98, B)[..., None]
            T = s.rock * (1.15 - .45 * D[..., None]); T = T * (1 - .7 * wet) + f32([120, 118, 66]) * .7 * wet; sh = np.zeros_like(B)
            for q in (8, 18, 32): sh = np.maximum(sh, B - cv2.warpAffine(B, f32([[1, 0, q], [0, 1, q * .5]]), (w, h), borderMode=cv2.BORDER_REPLICATE) - q * .013)
            f = f * (1 - a) + T * a; f *= np.clip(1 - 7 * g, .4, 1.5)[..., None] * (1 - .55 * ss(0, .2, sh))[..., None]
        u = float(ss(0, max(3, s.dur), t)); push = 90 * float(ss(-.05, .5, t - tv)); vw = (1190 if H > W else 1700) - 170 * u - push; vw = min(vw, h * .97 * W / H); cx, cy = (865 if H > W else 900) - 10 * u, h / 2 + 20 * u * (H <= W); r = math.radians((-3 + 5 * u) * (1 if H > W else .4)); z = vw / W; c, d = math.cos(r) * z, math.sin(r) * z
        A = f32([[c, -d, cx - (W / 2 * c - H / 2 * d)], [d, c, cy - (W / 2 * d + H / 2 * c)]]); o = cv2.warpAffine(np.clip(f, 0, 255), A, (W, H), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REFLECT)
        return words(np.clip(o * 1.06, 0, 255), s.o.get('texts'), t)
