# TEST-only tile source "eoxsim": copies library/tiles/dem and paints bluish-grey roofs/parking and inland ponds on land (the things that
# used to get a fake turquoise sea tint on real EOX imagery). Usage: python3 scripts/dev/make-eoxsim.py library/tiles/dem library/tiles/eoxsim
import os, sys, random, shutil
from PIL import Image, ImageDraw
src, dst = sys.argv[1], sys.argv[2]
for root, _, files in os.walk(src):
    for f in files:
        p = os.path.join(root, f); rel = os.path.relpath(p, src); z = int(rel.split(os.sep)[0])
        q = os.path.join(dst, rel); os.makedirs(os.path.dirname(q), exist_ok=True)
        im = Image.open(p).convert('RGB')
        if z >= 11:
            x, y = int(rel.split(os.sep)[1]), int(os.path.splitext(rel.split(os.sep)[2])[0])
            rnd = random.Random(z * 1000003 + x * 7919 + y); d = ImageDraw.Draw(im); px = im.load()
            s = 2 ** (z - 11)  # features scale with zoom (same ground size)
            for _ in range(int(140 * s * s / max(1, s))):
                cx, cy = rnd.randrange(256), rnd.randrange(256); r, g, b = px[cx, cy]
                if b > r and b > g: continue      # only on land
                w = rnd.randint(1, 5) * s / 2 + 1; h = rnd.randint(1, 5) * s / 2 + 1
                col = rnd.choice([(70, 76, 88), (58, 64, 76), (82, 88, 98)])
                d.rectangle([cx, cy, cx + w, cy + h], fill=col)
            for _ in range(int(3 * s)):
                cx, cy = rnd.randrange(256), rnd.randrange(256); r, g, b = px[cx, cy]
                if b > r and b > g: continue
                rr = rnd.randint(3, 8) * s / 2 + 2; d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(30, 58, 100))
        im.save(q, quality=90)
