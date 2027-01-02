"""The land of the world as a picture, from public/maps/world-hd.json."""
import json
import numpy as np

def land_mask(file, W, H):
    """1 = land, 0 = sea, the first row is the south (as Blender keeps its pictures). A point inside one country is crossed an odd number of times"""
    d = json.load(open(file)); sc, tr = np.array(d['transform']['scale']), np.array(d['transform']['translate']); arcs = [np.cumsum(np.array(q, float), 0) * sc + tr for q in d['arcs']]; flip = np.zeros((H, W + 1), np.int32)
    def ring(r):
        p = np.concatenate([arcs[i] if i >= 0 else arcs[~i][::-1] for i in r]); x, y = (p[:, 0] + 180) / 360 * W, (p[:, 1] + 90) / 180 * H - .5; a, b = y[:-1], y[1:]; lo, hi = np.ceil(np.minimum(a, b)).astype(int), np.ceil(np.maximum(a, b)).astype(int); n = np.maximum(0, hi - lo); e = np.repeat(np.arange(len(n)), n)
        if not len(e): return
        row = lo[e] + np.arange(len(e)) - np.repeat(np.cumsum(n) - n, n); u = (row - a[e]) / (b[e] - a[e]); col = np.ceil(x[:-1][e] + u * (x[1:][e] - x[:-1][e]) - .5).astype(int); ok = (row >= 0) & (row < H); np.add.at(flip, (row[ok], np.clip(col[ok], 0, W)), 1)
    for g in d['objects']['countries']['geometries']:
        for poly in ([g['arcs']] if g.get('type') == 'Polygon' else g['arcs'] if g.get('type') == 'MultiPolygon' else []): [ring(r) for r in poly]
    m = (np.cumsum(flip, 1)[:, :W] % 2).astype(np.float32); return (m + np.roll(m, 1, 0) + np.roll(m, -1, 0) + np.roll(m, 1, 1) + np.roll(m, -1, 1)) / 5      # a soft coast
