#!/usr/bin/env python3
"""Fetches CC0 models for the realistic stickers: python3 -I fetch.py OUT_DIR name=ph:asset_id name=ob:objaverse_uid ...
ph = Poly Haven (all CC0), ob = Objaverse (refused unless its own record says CC0). One new folder per model."""
import json, os, sys, urllib.request, gzip
from concurrent.futures import ThreadPoolExecutor
UA = {'User-Agent': 'generic-client'}
def get(u, tries=3):
    for i in range(tries):
        try: return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=90).read()
        except Exception:
            if i == tries - 1: raise
def save(p, b):
    os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(b)
def inside(root, rel):
    p = os.path.realpath(os.path.join(root, rel))
    if not p.startswith(os.path.realpath(root) + os.sep): raise SystemExit(f'path outside the folder: {rel}')
    return p
def ph(d, i):
    f = json.loads(get(f'https://api.polyhaven.com/files/{i}'))['gltf']; r = '1k' if '1k' in f else sorted(f)[0]; g = f[r]['gltf']
    save(inside(d, 'model.gltf'), get(g['url']))
    for rel, x in g.get('include', {}).items(): save(inside(d, rel), get(x['url']))
def ob(d, uid):
    base = 'https://huggingface.co/datasets/allenai/objaverse/resolve/main/'; global PATHS
    if not PATHS: PATHS.update(json.loads(gzip.decompress(get(base + 'object-paths.json.gz'))))
    p = PATHS[uid]; m = json.loads(gzip.decompress(get(base + 'metadata/' + p.split('/')[1] + '.json.gz')))[uid]
    if m['license'] != 'cc0': raise SystemExit(f'{uid} is {m["license"]}, not CC0')
    save(inside(d, 'model.glb'), get(base + p)); save(inside(d, 'source.json'), json.dumps({'name': m['name'], 'by': m['user']['username'], 'url': m['viewerUrl'], 'licence': 'CC0'}).encode())
PATHS = {}
def one(a):
    n, s = a.split('=', 1); k, i = s.split(':', 1); d = os.path.join(OUT, n)
    if os.path.exists(os.path.join(d, 'done')): return
    try: {'ph': ph, 'ob': ob}[k](d, i); save(os.path.join(d, 'done'), s.encode()); print('ok', n)
    except (Exception, SystemExit) as e: print('FAILED', n, e)
OUT = sys.argv[1]
if any('=ob:' in a for a in sys.argv[2:]): PATHS.update(json.loads(gzip.decompress(get('https://huggingface.co/datasets/allenai/objaverse/resolve/main/object-paths.json.gz'))))
with ThreadPoolExecutor(6) as ex: list(ex.map(one, sys.argv[2:]))
