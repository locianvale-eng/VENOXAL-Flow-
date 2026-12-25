"""Takes the background away from a photo or a video.  python cutout.py in outdir '{"what": "auto|thing|person|green", "models": dir, ...}'

Writes outdir/f_00001.png (photo) or f_%05d.webp (video), cut to the thing, and outdir/info.json
{"n", "fps", "w", "h", "how", "flicker"}. Models (downloaded by cutout.mjs, never part of the repository):
  thing   BiRefNet-lite (MIT): photos and anything in a video; every KEY-th frame of a video, carried between by optical flow
          with "light": true U2-Net (Apache-2.0) instead: about 0.7 GB of memory, BiRefNet-lite needs 7.5 GB
  person  Robust Video Matting: people in videos, with a memory from frame to frame
  green   no model: the colour of the screen is measured, also when it is lit unevenly
"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np

KEY = 5


def die(text):
    print('ERROR ' + text, file=sys.stderr)
    sys.exit(3)


def session(path):
    import onnxruntime as ort
    o = ort.SessionOptions()
    o.log_severity_level = 3
    return ort.InferenceSession(path, o, providers=['CPUExecutionProvider'])


def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def guided(img, a, r, eps=2e-4):
    """alpha edges follow the edges of the picture (hair) at full size"""
    g = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
    box = lambda x: cv2.boxFilter(x, -1, (2 * r + 1, 2 * r + 1))
    mg, ma = box(g), box(a)
    k = (box(g * a) - mg * ma) / (box(g * g) - mg * mg + eps)
    return np.clip(box(k) * g + box(ma - k * mg), 0, 1)


def pure(img, a):
    """the colour of the thing itself where it mixes with the old background (no rim of the old background)"""
    f = img.astype(np.float32) / 255
    al = a[..., None]
    h, w = a.shape
    out = f
    for r in (max(h, w) // 12, 9):
        k = (2 * r + 1, 2 * r + 1)
        box = lambda x: cv2.boxFilter(x, -1, k)
        fg = box(out * al) / (box(a)[..., None] + 1e-4)
        bg = box(f * (1 - al)) / (box(1 - a)[..., None] + 1e-4)
        out = np.clip(fg + al * (f - al * fg - (1 - al) * bg), 0, 1)
    solid = smoothstep(a, 0.9, 0.995)[..., None]
    return f * solid + out * (1 - solid)


class Thing:
    def __init__(self, models, light=False):
        self.light, self.n = light, 320 if light else 1024
        self.s = session(os.path.join(models, 'u2net.onnx' if light else 'birefnet_lite.onnx'))
        self.how = 'U2-Net (light)' if light else 'BiRefNet'

    def __call__(self, img):
        h, w = img.shape[:2]
        n = self.n
        x = cv2.resize(img, (n, n), interpolation=cv2.INTER_AREA if max(h, w) > n else cv2.INTER_CUBIC).astype(np.float32) / 255
        x = ((x - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])).transpose(2, 0, 1)[None]
        y = self.s.run(None, {self.s.get_inputs()[0].name: x})[0].squeeze()
        y = y if self.light else 1 / (1 + np.exp(-y))   # U2-Net gives 0..1 already
        a = np.clip(cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC if max(h, w) > n else cv2.INTER_AREA), 0, 1)
        if max(h, w) > n * 1.07:   # finer than the model sees: hair from the picture itself, only at the edge
            r = max(2, max(h, w) // (n // 2))
            band = cv2.dilate(((a > 0.02) & (a < 0.98)).astype(np.uint8), np.ones((3, 3), np.uint8), iterations=r)
            band = cv2.GaussianBlur(band.astype(np.float32), (0, 0), r)
            a = a * (1 - band) + guided(img, a, r * 2) * band
        return np.clip((a - 0.02) / 0.96, 0, 1)


class Person:
    def __init__(self, models):
        self.s = session(os.path.join(models, 'rvm.onnx'))
        self.r = [np.zeros((1, 1, 1, 1), np.float32)] * 4

    def __call__(self, img):
        k = np.float32([min(1.0, 512 / max(img.shape[:2]))])
        x = img.astype(np.float32).transpose(2, 0, 1)[None] / 255
        f, a, *self.r = self.s.run(None, dict(src=x, r1i=self.r[0], r2i=self.r[1], r3i=self.r[2], r4i=self.r[3], downsample_ratio=k))
        return f[0].transpose(1, 2, 0), np.clip((a[0, 0] - 0.03) / 0.94, 0, 1)


def screen_colour(img):
    """the colour of a green or blue screen at the edge of the picture, or None"""
    h, w = img.shape[:2]
    b = max(3, min(h, w) // 40)
    e = np.concatenate([img[:b].reshape(-1, 3), img[:h // 2, :b].reshape(-1, 3), img[:h // 2, -b:].reshape(-1, 3)]).astype(np.float32)
    for c in (1, 2):
        o = [i for i in range(3) if i != c]
        on = (e[:, c] > 60) & (e[:, c] > e[:, o].max(1) * 1.3)
        if on.mean() > 0.6:
            return c, np.median(e[on], 0)
    return None


def green(img, key):
    """alpha and clean colour by the colour of the screen; the screen may be darker in the corners"""
    c, col = key
    o = [i for i in range(3) if i != c]
    f = img.astype(np.float32)
    over = f[..., c] - f[..., o].max(-1)
    full = max(20.0, col[c] - col[o].max())
    sure = (over > 0.55 * full).astype(np.float32)
    k = (0, 0)
    small = cv2.resize(np.dstack([over * sure, sure]), None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    soft = cv2.GaussianBlur(small, k, max(img.shape[:2]) / 40)
    here = cv2.resize(soft[..., 0] / np.maximum(soft[..., 1], 1e-3), (img.shape[1], img.shape[0]))
    have = cv2.resize(soft[..., 1], (img.shape[1], img.shape[0]))
    lit = np.where(have > 0.02, here, full)
    a = 1 - np.clip((over / np.maximum(lit, 15) - 0.04) / 0.82, 0, 1)
    a = cv2.GaussianBlur(a.astype(np.float32), (0, 0), 0.9)   # videos keep colour at half size: without this the edge has steps
    a = np.where(a > 0.97, 1, np.where(a < 0.03, 0, a)).astype(np.float32)
    f[..., c] = np.minimum(f[..., c], f[..., o].max(-1) * 0.35 + f[..., o].mean(-1) * 0.65 + 2)   # no light of the screen on hair and skin
    out = pure(np.clip(f, 0, 255).astype(np.uint8), a)
    out[..., c] = np.minimum(out[..., c], out[..., o].max(-1))
    return out, a


def read_video(file, o):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate:stream_side_data=rotation:format=duration', '-of', 'json', file], capture_output=True, text=True)
    if r.returncode:
        die(f'the video {file} cannot be read')
    d = json.loads(r.stdout)
    s = d['streams'][0]
    w, h = s['width'], s['height']
    if any(abs(int(float(x.get('rotation', 0)))) % 180 == 90 for x in s.get('side_data_list', [])):
        w, h = h, w
    n, m = (float(v) for v in s['avg_frame_rate'].split('/'))
    fps = min(30.0, n / m if m else 30)
    k = min(1.0, 1280 / max(w, h))
    w, h = int(round(w * k / 2)) * 2, int(round(h * k / 2)) * 2
    left = float(d.get('format', {}).get('duration', 1e9)) - o.get('from', 0)
    if left <= 0.05:
        die(f'the video {file} ends before second {o.get("from", 0)}')
    q = subprocess.Popen(['ffmpeg', '-v', 'error', '-ss', str(o.get('from', 0)), '-i', file, '-map', '0:v:0', *(['-t', str(o['seconds'])] if o.get('seconds') else []), '-vf', f'fps={fps},scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    out = []
    while True:
        b = q.stdout.read(w * h * 3)
        if len(b) < w * h * 3:
            break
        out.append(np.frombuffer(b, np.uint8).reshape(h, w, 3))
        if len(out) > 1800:
            die('a cut-out of more than 60 s does not fit into the memory; give "seconds" or cut the video')
    q.wait()
    return out, fps


def carried(pics, model):
    """BiRefNet on every KEY-th frame; between them both neighbours are moved along with the picture"""
    n = len(pics)
    keys = sorted(set(list(range(0, n, KEY)) + [n - 1]))
    known = {}
    for j, i in enumerate(keys):
        known[i] = model(pics[i])
        print(f'cut-out: {j + 1} of {len(keys)} key frames', file=sys.stderr, flush=True)
    grey = [cv2.cvtColor(p, cv2.COLOR_RGB2GRAY) for p in pics]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    h, w = grey[0].shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    def move(a, i, j):   # alpha of frame i as it lies in frame j
        f = dis.calc(grey[j], grey[i], None)
        return cv2.remap(a, xx + f[..., 0], yy + f[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    # a part that only one key frame takes for the thing (or misses) is a mistake: the nearest key frames vote
    if len(keys) > 2:
        voted = {}
        for j, i in enumerate(keys):
            near = sorted((k for k in keys if k != i), key=lambda k: abs(k - i))[:4]
            m = np.median([known[i]] + [move(known[k], k, i) for k in near], 0)
            off = cv2.GaussianBlur(cv2.dilate(smoothstep(np.abs(known[i] - m), 0.3, 0.6).astype(np.float32), np.ones((13, 13), np.uint8)), (0, 0), 3)
            voted[i] = (known[i] * (1 - off) + m * off).astype(np.float32)
        known = voted
    out = [None] * n
    for a, b in zip(keys, keys[1:] or keys):
        for i in range(a, b + 1):
            u = 0 if a == b else (i - a) / (b - a)
            out[i] = known[i] if i in known else move(known[a], a, i) * (1 - u) + move(known[b], b, i) * u
    # one step of calm: the frame before and after, moved along, take a share where they agree
    calm = []
    for i in range(n):
        s, k = out[i] * 2, 2.0
        for j in (i - 1, i + 1):
            if 0 <= j < n:
                m = move(out[j], j, i)
                near = 1 - smoothstep(np.abs(m - out[i]), 0.25, 0.6)
                s, k = s + m * near, k + near
        calm.append(np.clip(s / k, 0, 1).astype(np.float32))
    return calm


def main():
    file, out, o = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    os.makedirs(out, exist_ok=True)
    what, models, light = o.get('what', 'auto'), o.get('models', ''), bool(o.get('light'))
    if o['photo']:
        raw = cv2.imread(file, cv2.IMREAD_UNCHANGED)
        if raw is None:
            die(f'the picture {file} cannot be read')
        if raw.ndim == 3 and raw.shape[2] == 4 and raw[..., 3].min() < 250 and what == 'auto':   # has no background any more
            img, a = cv2.cvtColor(raw[..., :3], cv2.COLOR_BGR2RGB), raw[..., 3].astype(np.float32) / 255
            res, how = [(img.astype(np.float32) / 255, a)], 'was already cut out'
        else:
            img = cv2.cvtColor(cv2.imread(file, cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
            k = min(1.0, 2600 / max(img.shape[:2]))
            img = cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img
            key = screen_colour(img) if what in ('auto', 'green') else None
            if what == 'green' and not key:
                die('there is no green or blue screen at the edge of this picture; leave out "what": "green"')
            if key:
                res, how = [green(img, key)], 'green screen' if key[0] == 1 else 'blue screen'
            else:
                m = Thing(models, light)
                a = m(img)
                res, how = [(pure(img, a), a)], m.how
        fps = 0
    else:
        pics, fps = read_video(file, o)
        if not pics:
            die(f'no pictures in {file}')
        key = screen_colour(pics[len(pics) // 2]) if what in ('auto', 'green') else None
        if what == 'green' and not key:
            die('there is no green or blue screen at the edge of this video; leave out "what": "green"')
        if what == 'auto' and not key:   # a person? then the model with a memory; it must see the same thing as the general one
            mid = pics[len(pics) // 2]
            t, p = Thing(models, light)(mid) > 0.5, Person(models)
            for _ in range(4):
                q = p(mid)[1]
            q = q > 0.5
            what = 'person' if t.any() and (t & q).sum() / max(1, (t | q).sum()) > 0.85 else 'thing'
        if key:
            res, how = [green(p, key) for p in pics], 'green screen' if key[0] == 1 else 'blue screen'
        elif what == 'person':
            m = Person(models)
            for p in pics[:12][::-1]:   # the memory is warm before the first frame
                m(p)
            res, how = [m(p) for p in pics], 'Robust Video Matting'
        else:
            m = Thing(models, light)
            res, how = [(pure(p, a), a) for p, a in zip(pics, carried(pics, m))], m.how + ', carried by optical flow'
    top = np.max([cv2.resize(a, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA) for _, a in res], 0)
    ys, xs = np.nonzero(top > 0.08)
    share = float(np.mean([a.mean() for _, a in res]))
    if len(ys) < 12 or share < 0.002:
        die('nothing stands out from the background here, so there is nothing to cut out')
    h, w = res[0][1].shape
    x0, x1, y0, y1 = max(0, xs.min() * 4 - 8), min(w, xs.max() * 4 + 12), max(0, ys.min() * 4 - 8), min(h, ys.max() * 4 + 12)
    # flicker: how much the size of the thing jumps from frame to frame beyond its own steady change
    area = np.array([a.sum() for _, a in res])
    flick = float(np.abs(area[2:] - 2 * area[1:-1] + area[:-2]).mean() / area.mean()) if len(area) > 2 else 0.0
    for i, (f, a) in enumerate(res):
        rgba = np.dstack([np.clip(f, 0, 1)[..., ::-1], a])[y0:y1, x0:x1]
        name = os.path.join(out, f'f_{i + 1:05d}.' + ('png' if o['photo'] else 'webp'))
        cv2.imwrite(name, (rgba * 255 + 0.5).astype(np.uint8), [] if o['photo'] else [cv2.IMWRITE_WEBP_QUALITY, 92])
    json.dump({'n': len(res), 'fps': round(fps, 4), 'w': int(x1 - x0), 'h': int(y1 - y0), 'cut': [bool(x0 == 0), bool(x1 == w), bool(y1 == h)], 'how': how, 'flicker': round(flick, 5)}, open(os.path.join(out, 'info.json'), 'w'))


main()
