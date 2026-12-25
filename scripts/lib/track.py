"""Follows points and flat surfaces through a video.  python track.py video.mp4 orders.json out.json

orders.json: [{"at": [x, y] | "surface": [[x, y] x 4], "size": share, "pick": s, "from": s, "to": s, "name": text}]
             x, y = share of the video picture (0..1), as it is at second `pick`; from..to = where the result is needed
out.json:    {"ts": [...], "end": s, "width": w, "height": h, "tracks": [{"first": frame, "m": [[9 numbers]...], "quality": q}]}
             m = matrix from the picture at `pick` to this frame, in shares of the picture width (y also in widths)

Every frame is held against the picture at `pick` itself, not only against the frame before, so that the error does not grow.
A short hiding (up to 0.35 s) is bridged when the same thing comes back in the right place; anything longer is an error with its time.
"""
import json
import subprocess
import sys

import cv2
import numpy as np

GAP = 0.35
LK = dict(winSize=(21, 21), maxLevel=4, criteria=(3, 40, 0.005), minEigThreshold=1e-4)


def die(text):
    print('ERROR ' + text, file=sys.stderr)
    sys.exit(3)


def probe(file):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,duration_time:stream=width,height:stream_side_data=rotation', '-of', 'json', file], capture_output=True, text=True)
    if r.returncode:
        die(f'the video {file} cannot be read')
    d = json.loads(r.stdout)
    s = d['streams'][0]
    w, h = s['width'], s['height']
    if any(abs(int(float(x.get('rotation', 0)))) % 180 == 90 for x in s.get('side_data_list', [])):
        w, h = h, w
    p = sorted((float(x['pts_time']), float(x.get('duration_time', 0) or 0)) for x in d['packets'] if 'pts_time' in x)
    ts = [a - p[0][0] for a, _ in p]
    step = ts[-1] / (len(ts) - 1) if len(ts) > 1 else 1 / 30
    return w, h, ts, max(p[-1][0] - p[0][0] + p[-1][1], ts[-1] + step * 0.5)


def frames(file, a, b, w, h):
    """grey pictures a..b (frame numbers, both included)"""
    p = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', file, '-map', '0:v:0', '-vf', f"select='between(n,{a},{b})',scale={w}:{h}:flags=area,format=gray", '-fps_mode', 'passthrough', '-frames:v', str(b - a + 1), '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
    out = []
    while len(out) <= b - a:
        d = p.stdout.read(w * h)
        if len(d) < w * h:
            break
        out.append(np.frombuffer(d, np.uint8).reshape(h, w))
    p.stdout.close()
    p.wait()
    return out


def warp(img, m, size):
    return cv2.warpPerspective(img, m, size, flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


def ncc(a, b, mask):
    a, b = a[mask].astype(np.float32), b[mask].astype(np.float32)
    if a.size < 50:
        return 0.0
    a, b = a - a.mean(), b - b.mean()
    return float((a * b).sum() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-6))


def flow(a, b, pts, guess=None):
    """points that go from a to b and back to where they were"""
    if len(pts) == 0:
        return pts, np.zeros(0, bool)
    g = None if guess is None else guess.astype(np.float32).copy()
    q, s, _ = cv2.calcOpticalFlowPyrLK(a, b, pts, g, flags=0 if g is None else cv2.OPTFLOW_USE_INITIAL_FLOW, **LK)
    r, s2, _ = cv2.calcOpticalFlowPyrLK(b, a, q, pts.copy(), flags=cv2.OPTFLOW_USE_INITIAL_FLOW, **LK)
    return q, (s.ravel() == 1) & (s2.ravel() == 1) & (np.linalg.norm((r - pts).reshape(-1, 2), axis=1) < 0.8)


class Tracker:
    """one thing, held against its picture in the reference frame"""

    def __init__(self, ref, region, flat):
        self.flat = flat
        self.look(ref, region)

    def look(self, img, region):
        """takes the reference picture from img; region = corners there"""
        h, w = img.shape
        lo, hi = np.floor(region.min(0)) - 12, np.ceil(region.max(0)) + 12
        x0, y0 = int(max(0, lo[0])), int(max(0, lo[1]))
        x1, y1 = int(min(w, hi[0])), int(min(h, hi[1]))
        self.o, self.region = np.array([x0, y0], np.float32), region
        self.ref = img[y0:y1, x0:x1].copy()
        self.mask = np.zeros_like(self.ref)
        if self.ref.size:
            cv2.fillConvexPoly(self.mask, np.int32(np.round(region - self.o)), 255)
        n = None if not self.ref.size else cv2.goodFeaturesToTrack(self.ref, 260, 0.006, 5, mask=self.mask, blockSize=5)
        self.pts = np.zeros((0, 1, 2), np.float32) if n is None else n.astype(np.float32)
        t = np.eye(3)
        t[:2, 2] = self.o
        self.t = t

    def fit(self, a, b):
        """possible movements of the points, the simple one first: [(matrix, how many points agree)]"""
        out = []
        if len(a) < (6 if self.flat else 4):
            return out
        a, b = a.reshape(-1, 2), b.reshape(-1, 2)
        for how in ([cv2.estimateAffine2D] if len(a) >= 12 else [cv2.estimateAffinePartial2D]):
            m, i = how(a, b, method=cv2.RANSAC, ransacReprojThreshold=2.0, maxIters=3000, confidence=0.995, refineIters=20)
            if m is not None:
                out.append((np.vstack([m, [0, 0, 1]]), int(i.sum())))
        if len(a) >= (10 if self.flat else 24):
            m, i = cv2.findHomography(a, b, cv2.USAC_MAGSAC, 1.5)
            if m is not None:
                out.append((m / m[2, 2], int(i.sum())))
        return out

    def like(self, img, m):
        """how alike the thing is (0..1) when it lies at m; parts outside the picture do not count"""
        size, (h, w) = (self.ref.shape[1], self.ref.shape[0]), img.shape
        mask = self.mask > 0
        yy, xx = np.nonzero(mask)
        p = cv2.perspectiveTransform(np.float32(np.stack([xx, yy], 1)).reshape(-1, 1, 2), m @ self.t).reshape(-1, 2)
        keep = (p[:, 0] >= 0) & (p[:, 1] >= 0) & (p[:, 0] < w) & (p[:, 1] < h)
        if not keep.all():
            mask = np.zeros_like(mask)
            mask[yy[keep], xx[keep]] = True
        return ncc(self.ref, warp(img, m @ self.t, size), mask)

    def settle(self, img, m, rounds=2):
        """m (reference -> img) made exact against the reference picture: (matrix, agreeing points, how alike)"""
        size, back, n, best = (self.ref.shape[1], self.ref.shape[0]), np.linalg.inv(self.t), 0, 0.0
        for _ in range(rounds):
            q, ok = flow(self.ref, warp(img, m @ self.t, size), self.pts)
            ways = [(self.like(img, m @ self.t @ d @ back), k, m @ self.t @ d @ back) for d, k in self.fit(self.pts[ok], q[ok])]
            if not ways:
                return None, 0, 0
            best, n, m = max(ways, key=lambda x: x[0])
        # last step: all dots of the surface, not only its corners
        try:
            _, d = cv2.findTransformECC(self.ref, warp(img, m @ self.t, size), np.eye(3, dtype=np.float32), cv2.MOTION_HOMOGRAPHY, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 12, 1e-5), self.mask, 5)
            fine = m @ self.t @ d.astype(np.float64) @ back
            now = self.like(img, fine)
            if now > best:
                best, m = now, fine
        except cv2.error:
            pass
        return m / m[2, 2], n, best

    def size(self, m):
        a = cv2.perspectiveTransform(np.float32(self.region).reshape(-1, 1, 2), m).reshape(-1, 2)
        return np.sqrt(abs(cv2.contourArea(a)) / max(1.0, abs(cv2.contourArea(np.float32(self.region)))))


def follow(pics, start, stop, region, flat, fps):
    """matrices for pics[start..stop] (also backwards); None from where it is lost"""
    tr = Tracker(pics[start], region, flat)
    if len(tr.pts) < 8:
        return None, 1.0, 'plain'
    step = 1 if stop >= start else -1
    out, bad, worst, prev, base = {start: np.eye(3)}, [], 1.0, np.eye(3), np.eye(3)
    speed = np.eye(3)
    h, w = pics[0].shape
    for i in range(start + step, stop + step, step):
        img, last = pics[i], pics[i - step]
        tries = []
        if not bad:
            p = cv2.perspectiveTransform(tr.pts + tr.o, prev)
            q, ok = flow(last, img, p)
            tries += [d @ prev for d, _ in tr.fit(p[ok], q[ok])] or [prev]
        go = np.linalg.matrix_power(speed, len(bad) + 1)
        tries.append(go @ prev)
        best = (None, 0, 0)
        for m in tries:
            got = tr.settle(img, m)
            if got[0] is not None and got[2] > best[2]:
                best = got
            if best[2] > 0.9:
                break
        m, n, like = best
        good = m is not None and n >= max(6, 0.12 * len(tr.pts)) and like > (0.62 if bad else 0.45)
        if good:
            if bad:   # the short hiding is over: the way between is a straight line
                k = len(bad)
                for j, f in enumerate(bad):
                    u = (j + 1) / (k + 1)
                    out[f] = (prev * (1 - u) + m * u) @ base
                bad = []
            speed = m @ np.linalg.inv(prev)
            prev = m
            out[i] = m @ base
            worst = min(worst, like)
            s = tr.size(m)
            here = cv2.perspectiveTransform(np.float32(tr.region).reshape(-1, 1, 2), m).reshape(-1, 2)
            seen, part = cv2.intersectConvexConvex(here, np.float32([[3, 3], [w - 4, 3], [w - 4, h - 4], [3, h - 4]]))
            if like > 0.6 and part is not None and seen > 0.4 * abs(cv2.contourArea(here)) and (like < 0.8 or n < 0.6 * len(tr.pts) or s > 1.6 or s < 0.6):   # looks different by now: take a new reference from here
                here = part.reshape(-1, 2)
                n0 = len(tr.pts)
                new = Tracker(img, here, flat)
                if len(new.pts) >= max(8, min(40, 0.4 * n0)):
                    tr, base, prev = new, m @ base, np.eye(3)
        else:
            bad.append(i)
            if len(bad) > GAP * fps:
                return out, worst, ('lost', bad[0])
    if bad:
        return out, worst, ('lost', bad[0])
    return out, worst, None


def main():
    file, orders, target = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
    W, H, ts, end = probe(file)
    k = min(1.0, 1280 / max(W, H))
    w, h = int(round(W * k / 2)) * 2, int(round(H * k / 2)) * 2
    fps = (len(ts) - 1) / ts[-1] if len(ts) > 1 else 30
    at = lambda t: int(np.clip(np.searchsorted(ts, t + 1e-4, side='right') - 1, 0, len(ts) - 1))
    out = []
    for o in orders:
        name = o.get('name', 'the thing')
        if o['pick'] > end + 0.01:
            die(f'"{name}": "pick" is second {o["pick"]:.2f} of the video, which is only {end:.2f} s long')
        if o['to'] > end + 0.1:
            die(f'"{name}": the video ends at {end:.2f} s, but the scene needs {o["to"]:.2f} s. Make the scene shorter, or give "dur"')
        c = at(o['pick'])
        a, b = min(at(o['from']), c), max(min(len(ts) - 1, at(o['to']) + 1), c)
        pics = frames(file, a, b, w, h)
        b = a + len(pics) - 1
        flat = 'surface' in o
        hold = np.float32(o['surface'] if flat else [o['at']]) * [w, h]
        if flat:
            region = np.float32(hold)
        else:
            r = max(14.0, o.get('size', 0.06) * w)
            region = np.float32([[-r, -r], [r, -r], [r, r], [-r, r]]) + hold[0]
        region = np.clip(region, 0, [w - 1, h - 1]).astype(np.float32)
        res, quality = {}, 1.0
        for stop in ([b - a, 0] if c > a else [b - a]):
            got, q, why = follow(pics, c - a, stop, region, flat, fps)
            if why == 'plain':
                die(f'"{name}": there is nothing to hold on to at this place (too smooth or too blurred). Pick a spot with corners or a pattern, or a larger "size"')
            if why:
                f = why[1] + a
                p = cv2.perspectiveTransform(np.float32(hold).reshape(-1, 1, 2), got[why[1] + (-1 if stop else 1)]).reshape(-1, 2).mean(0)
                edge = p[0] < 0.04 * w or p[1] < 0.04 * h or p[0] > 0.96 * w or p[1] > 0.96 * h
                i = why[1]
                x, y = (cv2.resize(v, (64, 36), interpolation=cv2.INTER_AREA).astype(np.int16) for v in (pics[i], pics[i + (-1 if stop else 1)]))
                reason = 'the video cuts to another shot there' if np.abs(x - y).mean() > 22 else 'it leaves the picture' if edge else 'it is hidden, blurred or changes too much'
                die(f'"{name}": lost at {ts[f]:.2f} s of the video ({reason}). End it before that with "dur", or write "lost": "hide" to let it fade out there. | {ts[f]:.3f}')
            res.update(got)
            quality = min(quality, q)
        s = np.diag([w, w, 1.0])
        m = [np.linalg.inv(s) @ res[i] @ s for i in range(0, b - a + 1)]
        out.append({'first': a, 'm': [[round(float(v), 7) for v in (x / x[2, 2]).ravel()] for x in m], 'quality': round(quality, 3)})
    json.dump({'ts': [round(t, 5) for t in ts], 'end': round(end, 5), 'width': W, 'height': H, 'tracks': out}, open(target, 'w'))


main()
