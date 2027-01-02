"""Packs the pictures of scripts/blender/cutouts.py for the 3D library: one small moving picture (AVIF, see-through) for every move, camera and side.
  python3 scripts/dev/pack-cutouts.py rendered-folder library-folder/assets/people/man [--jobs 4] [--crf 38]      (needs: pip install numpy pillow, ffmpeg)
In every file the person is at the top and the shadow below it, a quarter of the size, so that the app can draw it softer, darker or not at all.
people.json says where the feet are, how long the way in and the loop are, and how far one loop walks."""
import argparse, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None


def spill(px, n=3):
    """the colour of the edge goes on a few pixels into the empty part: the codec keeps colours at half size and would make dark edges"""
    c = px[..., :3].astype(np.float32); a = px[..., 3] > 8; c *= a[..., None]
    for _ in range(n):
        w = np.zeros(a.shape, np.float32); s = np.zeros_like(c)
        for d, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)): w += np.roll(a, d, ax); s += np.roll(c * a[..., None], d, ax)
        new = ~a & (w > 0); c[new] = s[new] / w[new][:, None]; a = a | new
    out = px.copy(); out[..., :3] = c; e = np.pad(px[..., 3].astype(np.float32), 1); e = (e[:-2] + 2 * e[1:-1] + e[2:]) / 4; e = (e[:, :-2] + 2 * e[:, 1:-1] + e[:, 2:]) / 4; out[..., 3] = e + .5; return out      # a few rays a pixel leave a rough outline


def pack(src, out, crf, speed):
    p = json.load(open(os.path.join(src, 'plan.json'))); W, H = p['cell']; n = p['pre'] + p['loop']; per = p['sides'] // p['rows']; s0 = os.path.join(src, 's0000.npy'); sh = np.load(s0).shape[1:] if os.path.exists(s0) else (0, 0); fw, fh = max(W, sh[1]) + max(W, sh[1]) % 2, H + sh[0] + (H + sh[0]) % 2; name = os.path.basename(src)
    jobs = [subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{fw}x{fh}', '-r', '30', '-i', '-', '-filter_complex', '[0:v]split[a][b];[a]format=yuv420p[c];[b]alphaextract,format=gray[d]', '-map', '[c]', '-map', '[d]', '-c:v', 'libaom-av1', '-crf:v:0', str(crf), '-crf:v:1', str(crf + 6), '-b:v', '0', '-cpu-used', str(speed), '-g', '999', '-color_range', 'pc', '-colorspace', 'bt709', '-threads', '1', '-f', 'avif', os.path.join(out, f'{name}-{i:02d}.avif')], stdin=subprocess.PIPE) for i in range(p['sides'])]
    for f in range(n):
        im = np.array(Image.open(os.path.join(src, f'f{f:04d}.png'))); S = np.load(os.path.join(src, f's{f:04d}.npy')) if sh[0] else None
        for i, j in enumerate(jobs):
            px = np.zeros((fh, fw, 4), np.uint8); y, x = i // per * H, i % per * W; px[:H, :W] = spill(im[y:y + H, x:x + W])
            if S is not None: px[H:H + sh[0], :sh[1], 3] = S[i]
            j.stdin.write(px.tobytes())
    for j in jobs: j.stdin.close()
    if any(j.wait() for j in jobs): raise SystemExit(f'{name}: ffmpeg failed')
    r = lambda v: [round(x, 1) for x in v]; size = sum(os.path.getsize(os.path.join(out, f'{name}-{i:02d}.avif')) for i in range(p['sides'])); print(f'{name}: {n} pictures, {p["sides"]} sides, {size / 1e6:.2f} MB', flush=True)
    return name, {'pre': p['pre'], 'loop': p['loop'], 'fps': round(p['fps'], 3), 'w': W, 'h': H, 'foot': r(p['foot']), **({'shadow': [sh[1], sh[0]], 'shadowFoot': r(p['shadowFoot'])} if sh[0] else {}), **({'metres': round(p['metresPerLoop'], 3)} if p['metresPerLoop'] else {})}


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('out'); ap.add_argument('--jobs', type=int, default=2); ap.add_argument('--crf', type=int, default=38); ap.add_argument('--speed', type=int, default=5); ap.add_argument('--only', default=''); a = ap.parse_args(); os.makedirs(a.out, exist_ok=True); dirs = [os.path.join(a.src, d) for d in sorted(os.listdir(a.src)) if os.path.exists(os.path.join(a.src, d, 'plan.json')) and (not a.only or d in a.only.split(','))]
    first = json.load(open(os.path.join(dirs[0], 'plan.json'))); f = os.path.join(a.out, 'people.json'); sheet = {'ppm': first['ppm'], 'tall': round(first['tall'], 3), 'sides': first['sides'], 'cams': [10, 50], 'shadowScale': first['shadow'], 'clips': json.load(open(f))['clips'] if os.path.exists(f) else {}}
    todo = [d for d in dirs if a.only or os.path.basename(d) not in sheet['clips']]      # finished moves are kept: start it again after a stop
    with ThreadPoolExecutor(a.jobs) as ex:
        for name, c in ex.map(lambda d: pack(d, a.out, a.crf, a.speed), todo): sheet['clips'][name] = c; json.dump(sheet, open(f, 'w'), separators=(',', ':'))
    print(f'total {sum(os.path.getsize(os.path.join(a.out, x)) for x in os.listdir(a.out)) / 1e6:.1f} MB')
