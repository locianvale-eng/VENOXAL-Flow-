"""public/maps/heights.webp: mountains of the world for the tilted ready-made maps. Web-Mercator, value = sqrt(metres / 8900) * 255, sea = 0.
usage: make-heights.py <tiles dir with terrarium/4/x/y.png> out.webp   (get the tiles with scripts/lib/tiles.mjs ensureTiles)"""
import sys, numpy as np
from PIL import Image
N = 16; out = np.zeros((N * 256, N * 256), np.float32)
for x in range(N):
    for y in range(N):
        a = np.asarray(Image.open(f'{sys.argv[1]}/terrarium/4/{x}/{y}.png').convert('RGB'), np.float32)
        out[y * 256:y * 256 + 256, x * 256:x * 256 + 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
v = np.sqrt(np.clip(out, 0, 8900) / 8900) * 255
Image.fromarray(v.astype(np.uint8)).resize((3072, 3072), Image.LANCZOS).save(sys.argv[2], quality=82, method=5)
