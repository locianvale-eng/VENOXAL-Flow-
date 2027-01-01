"""Own shapes for scenes, made with the sdf and build123d repositories.  usage: shapes.py <boulder|caisson|deep_pier> out.(stl|glb) [seed]

boulder    sdf        a worn rock for the sea floor; every seed is another one
caisson    sdf        round hollow foundation of a bridge pier, standing on a wide foot
deep_pier  build123d  very tall bridge pier: two legs with cross beams on a stepped foot, 1 unit wide and 30 high
"""
import math
import random
import sys


def boulder(out, seed):
    import numpy as np
    import sdf
    r = random.Random(seed)
    f = sdf.ellipsoid((1.0, r.uniform(0.7, 0.95), r.uniform(0.55, 0.8)))
    for _ in range(9):   # flat breaks, then rounded edges
        a, z = r.uniform(0, 2 * math.pi), r.uniform(-0.5, 1.0)
        n = np.array((math.cos(a), math.sin(a), z))
        n = n / np.linalg.norm(n)
        f = f & sdf.plane(-n, n * r.uniform(0.52, 0.74)).k(0.08)
    waves = [(np.array([r.uniform(-1, 1) for _ in range(3)]) * 3 * 1.9 ** o, r.uniform(0, 6.3), 0.045 / 1.8 ** o) for o in range(4) for _ in range(3)]

    def rough(p, base=f):
        return base(p) + sum(h * np.sin(p @ k + ph) for k, ph, h in waves).reshape(-1, 1)
    sdf.sdf3(lambda: rough)().save(out, samples=2 ** 17, bounds=((-1.2, -1.2, -1.2), (1.2, 1.2, 1.2)), verbose=False)


def caisson(out, seed):
    import sdf
    f = sdf.rounded_cylinder(1.0, 0.06, 2.4) - sdf.capped_cylinder((0, 0, 0.2), (0, 0, 3), 0.72)
    f = f | sdf.rounded_cylinder(1.5, 0.08, 0.5).translate((0, 0, -1.2)).k(0.25)
    f.save(out, samples=2 ** 17, verbose=False)


def deep_pier(out, seed):
    import build123d as b
    h = 30.0
    parts = [b.Pos(0, 0, 0.3) * b.Cylinder(1.9, 0.6), b.Pos(0, 0, 0.85) * b.Cylinder(1.35, 0.5)]
    for s in (-1, 1):
        parts.append(b.Pos(0, s * 0.62, h / 2 + 1) * b.Box(0.5, 0.34, h))
    for i in range(1, 8):
        parts.append(b.Pos(0, 0, 1 + i * h / 7.5) * b.Box(0.4, 1.2, 0.34))
    parts.append(b.Pos(0, 0, h + 1.15) * b.Box(0.9, 1.9, 0.3))
    solid = parts[0]
    for p in parts[1:]:
        solid = solid + p
    if out.lower().endswith('.glb'):
        b.export_gltf(solid.scale(1000), out, binary=True)
    else:
        b.export_stl(solid, out)


if __name__ == '__main__':
    shapes = {'boulder': boulder, 'caisson': caisson, 'deep_pier': deep_pier}
    if len(sys.argv) < 3 or sys.argv[1] not in shapes:
        sys.exit(__doc__)
    shapes[sys.argv[1]](sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1)
