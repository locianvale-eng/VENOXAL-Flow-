# E1: look metrics per frame. python3 look_metrics.py <frames_dir> [<reference_dir>] -> JSON on stdout
#   sharpness  = variance of the Laplacian of the grey image (resized to 540 px wide, so resolution does not matter)
#   colourful  = Hasler & Suesstrunk colourfulness (sqrt(std_rg^2+std_yb^2) + 0.3*sqrt(mean_rg^2+mean_yb^2))
#   flat       = fraction of 16x16 blocks whose grey std is < 2.5 (empty / smeared patches)
# reference_dir: stills (png/jpg/webp) or videos (mp4/mov/webm: sampled at 1 fps by the caller) of the look to match.
import sys, os, json
import numpy as np
from PIL import Image
def metrics(p):
    im = Image.open(p).convert('RGB'); w, h = im.size; s = 540 / w; im = im.resize((540, max(8, int(h * s))), Image.BILINEAR)
    a = np.asarray(im, dtype=np.float32); g = a.mean(-1)
    lap = -4 * g[1:-1, 1:-1] + g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:]
    rg = a[..., 0] - a[..., 1]; yb = 0.5 * (a[..., 0] + a[..., 1]) - a[..., 2]
    col = float(np.sqrt(rg.std() ** 2 + yb.std() ** 2) + 0.3 * np.sqrt(rg.mean() ** 2 + yb.mean() ** 2))
    H, W = (g.shape[0] // 16) * 16, (g.shape[1] // 16) * 16; b = g[:H, :W].reshape(H // 16, 16, W // 16, 16).std((1, 3))
    return {'sharpness': float(lap.var()), 'colourful': col, 'flat': float((b < 2.5).mean())}
def listdir(d): return sorted(os.path.join(d, f) for f in os.listdir(d) if f.lower().endswith(('.png', '.jpg', '.jpeg', '.webp')))
frames = listdir(sys.argv[1]); out = {'frames': [dict(file=os.path.basename(f), **metrics(f)) for f in frames]}
if len(sys.argv) > 2 and os.path.isdir(sys.argv[2]):
    ref = [metrics(f) for f in listdir(sys.argv[2])]
    if ref:
        out['reference'] = {k: {'p25': float(np.percentile([r[k] for r in ref], 25)), 'p50': float(np.percentile([r[k] for r in ref], 50)), 'p75': float(np.percentile([r[k] for r in ref], 75))} for k in ('sharpness', 'colourful', 'flat')}
        out['reference']['n'] = len(ref)
print(json.dumps(out))
