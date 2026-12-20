# python3 scripts/dev/make-ne-tiles.py [maxZ=5]  -> library/tiles/ne/{z}/{x}/{y}.jpg  (Web-Mercator tiles from the Natural Earth raster; test source)
import sys, os, math, numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
maxz = int(sys.argv[1]) if len(sys.argv) > 1 else 5
src = np.asarray(Image.open('library/media/basemap-ne1-12k.jpg').convert('RGB'), dtype=np.float32)
H, W, _ = src.shape
for z in range(0, maxz + 1):
    n = 2 ** z; S = 256 * n
    ys = (np.arange(S) + 0.5) / S
    lat = np.degrees(2 * np.arctan(np.exp(math.pi * (1 - 2 * ys))) - math.pi / 2)
    sy = np.clip((90 - lat) / 180 * H - 0.5, 0, H - 1.001)
    sx = np.clip(((np.arange(S) + 0.5) / S) * W - 0.5, 0, W - 1.001)
    y0 = sy.astype(int); fy = (sy - y0)[:, None, None]; x0 = sx.astype(int); fx = (sx - x0)[None, :, None]
    img = np.empty((S, S, 3), np.float32)
    for r0 in range(0, S, 512):  # chunk rows
        r1 = min(S, r0 + 512); yy = y0[r0:r1]
        a = src[yy][:, x0]; b = src[yy][:, x0 + 1]; c = src[yy + 1][:, x0]; d = src[yy + 1][:, x0 + 1]
        f = fy[r0:r1]
        img[r0:r1] = (a * (1 - fx) + b * fx) * (1 - f) + (c * (1 - fx) + d * fx) * f
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    for x in range(n):
        for y in range(n):
            d = f'library/tiles/ne/{z}/{x}'; os.makedirs(d, exist_ok=True)
            im.crop((x * 256, y * 256, x * 256 + 256, y * 256 + 256)).save(f'{d}/{y}.jpg', quality=88)
    print('z', z, 'done')
