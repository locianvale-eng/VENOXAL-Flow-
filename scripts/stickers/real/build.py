#!/usr/bin/env python3
"""Rebuilds the realistic stickers: ~/.venoxal/bpyenv/bin/python scripts/stickers/real/build.py [name ...]  (needs bpy and pillow; all names: about 10 minutes on 4 cores)
list.json says for each sticker where its 3D model comes from (ph = Poly Haven, ob = Objaverse, both CC0 only; own = models.py) and how it stands.
Writes public/stickers/real/<name>.webp and src/engine/scenes/realStickers.json. Animals are cut out of free photos by photos.mjs."""
import json, os, subprocess, sys
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..', '..'); work = os.environ.get('STICKER_WORK', '/tmp/sticker-models'); out = os.path.join(root, 'public/stickers/real'); L = json.load(open(os.path.join(here, 'list.json'))); P = json.load(open(os.path.join(here, 'photos.json'))); names = sys.argv[1:] or list(L); env = {k: v for k, v in os.environ.items() if k != 'PYTHONPATH'}
os.makedirs(out, exist_ok=True); os.makedirs(work, exist_ok=True); want = [f'{n}={L[n]["from"]}' for n in names if 'from' in L[n]]
if want: subprocess.run([sys.executable, '-I', os.path.join(here, 'fetch.py'), work, *want], check=True)
jobs = []
for n in names:
    x = {k: v for k, v in L[n].items() if k not in ('from', 'right')}; d = os.path.join(work, n); model = os.path.join(here, 'models.py') if 'own' in x else next(p for p in (f'{d}/model.glb', f'{d}/model.gltf') if os.path.exists(p)); jobs.append({'turn': 24, 'up': 22, 'size': 560, 'samples': 40, 'threads': 1, **x, 'name': n, 'model': model, 'out': f'{work}/{n}.png'})
ps = []
for k in range(4): f = f'{work}/jobs{k}.json'; json.dump(jobs[k::4], open(f, 'w')); ps.append(subprocess.Popen([sys.executable, os.path.join(here, 'shot.py'), f], stdin=subprocess.DEVNULL, stdout=open(f'{work}/log{k}.txt', 'w'), stderr=subprocess.STDOUT))
for p in ps: p.wait()
bad = [l for k in range(4) for l in open(f'{work}/log{k}.txt') if l.startswith('FAILED')]; print(''.join(bad) or 'all rendered')
for n in names:
    p = f'{work}/{n}.png'
    if not os.path.exists(p): continue
    im = Image.open(p).convert('RGBA'); im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()); im.thumbnail((480, 480), Image.LANCZOS); im.save(f'{out}/{n}.webp', quality=84, method=6)
have = sorted(f[:-5] for f in os.listdir(out) if f.endswith('.webp')); json.dump({'right': sorted(n for D in (L, P) for n in D if D[n].get('right')), 'names': have}, open(os.path.join(root, 'src/engine/scenes/realStickers.json'), 'w'), separators=(',', ':')); print(len(have), 'pictures,', sum(os.path.getsize(f'{out}/{n}.webp') for n in have) // 1024, 'KB')
