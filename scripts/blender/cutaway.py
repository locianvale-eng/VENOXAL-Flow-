"""Cut-away models ("kind": "cut"): the ground or the sea sliced open, so the inside can be seen. Built from numbers, no files needed.
The cut stands in the plane y = 0 and faces the camera (south); x runs left to right, z up, 0 = ground or sea level.
About 60 units fit across a tall picture. Real sizes are only ever written by the words in "marks" and "parts"."""
import math
import bpy, numpy as np
from mathutils import Vector

ROCKS = ['#6d4f34', '#94704a', '#b08a5c', '#8a6a4c', '#a7835f', '#75604d', '#5b4d45', '#4a413d']
KINDS = ('mountain', 'lake', 'trench', 'volcano', 'iceberg', 'tunnel', 'layers', 'dam', 'fence', 'island')


def _lat(ix, iy, seed): n = np.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453; return n - np.floor(n)
def noise(x, y, seed=1):
    x, y = np.asarray(x, float), np.asarray(y, float); ix, iy = np.floor(x), np.floor(y); u, v = x - ix, y - iy; u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    return (_lat(ix, iy, seed) * (1 - u) + _lat(ix + 1, iy, seed) * u) * (1 - v) + (_lat(ix, iy + 1, seed) * (1 - u) + _lat(ix + 1, iy + 1, seed) * u) * v
def fbm(x, y, seed=1, n=5): return sum(noise(np.asarray(x) * 2 ** i, np.asarray(y) * 2 ** i, seed + i) / 2 ** i for i in range(n)) / (2 - 2 ** (1 - n)) - 0.5
def ridge(x, y, seed=1, n=5): return sum((1 - np.abs(noise(np.asarray(x) * 2 ** i, np.asarray(y) * 2 ** i, seed + i) * 2 - 1)) / 2 ** i for i in range(n)) / (2 - 2 ** (1 - n))
def step(a, b, x): t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


class Cut:
    def __init__(self, o, R):
        self.o, self.R, self.seed = o, R, int(o.get('seed', 3)); self.marks = []
        self.col = lambda h: np.array(R['lin'](h)[:3])

    # ------------------------------------------------------------ materials and meshes
    def material(self, name, rough=0.85, bump=0.0, scale=1.0, emit=0.0, alpha=False, spec=0.25):
        m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; at = t.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Col'
        b.inputs['Roughness'].default_value = rough; t.links.new(at.outputs['Color'], b.inputs['Base Color'])
        try: b.inputs['Specular IOR Level'].default_value = spec
        except Exception: pass
        if emit: t.links.new(at.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = emit
        if alpha: t.links.new(at.outputs['Alpha'], b.inputs['Alpha'])
        if bump:
            tc, nz, bp = t.nodes.new('ShaderNodeTexCoord'), t.nodes.new('ShaderNodeTexNoise'), t.nodes.new('ShaderNodeBump'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 6
            bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.6; t.links.new(tc.outputs['Object'], nz.inputs['Vector']); t.links.new(nz.outputs['Fac'], bp.inputs['Height']); t.links.new(bp.outputs['Normal'], b.inputs['Normal'])
        return m

    def mesh(self, name, V, F, C, m, smooth=True):
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in np.asarray(V).reshape(-1, 3).tolist()], [], [tuple(f) for f in np.asarray(F).tolist()] if isinstance(F, np.ndarray) else F); C = np.asarray(C, float).reshape(-1, np.asarray(C).shape[-1])
        if C.shape[1] == 3: C = np.concatenate([C, np.ones((len(C), 1))], 1)
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', C.astype(np.float32).ravel()); me.materials.append(m)
        if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

    @staticmethod
    def quads(ny, nx, keep=None):
        i = np.arange(ny * nx).reshape(ny, nx); f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); return f if keep is None else f[keep.reshape(-1)]

    # ------------------------------------------------------------ the ground: top, cut face, holes in it
    def ground(self, h, top, floor=-90, width=190, depth=420, strata=None, holes=(), face=None):
        """h(x, y) height, top(x, y, z, slope) colour of the land, strata = colours from the top down, holes = closed outlines [[x, z], ...] cut out of the face"""
        nx, ny = 460, 170; x = np.linspace(-1, 1, nx); x = np.sign(x) * np.abs(x) ** 1.35 * width / 2; y = np.linspace(0, 1, ny) ** 2.6 * depth; X, Y = np.meshgrid(x, y); Z = h(X, Y)
        gx, gy = np.gradient(Z, axis=1) / np.gradient(X, axis=1), np.gradient(Z, axis=0) / np.gradient(Y, axis=0); C = top(X, Y, Z, np.hypot(gx, gy)) * (0.86 + 0.28 * (fbm(X * .9, Y * .9, 40) + .5))[..., None]
        self.mesh('land', np.stack([X, Y, Z], -1), self.quads(ny, nx), C, self.material('land', bump=0.5, scale=1.4))
        nz = 260; k = np.linspace(0, 1, nz)[:, None] ** 1.25; zt = Z[0][None]; FZ = zt - k * (zt - floor); FX = np.repeat(x[None], nz, 0); d = zt - FZ
        cols = np.array([self.col(c) for c in (strata or ROCKS)]); th = self.o.get('layerHeight', 9.0); warp = d + 5 * fbm(FX * .05, FZ * .09, 7) + 1.2 * fbm(FX * .3, FZ * .4, 9); q = np.clip((warp - 1.4) / th + 1, 0, len(cols) - 1.001) if strata is None else np.clip(warp / th, 0, len(cols) - 1.001)
        i = q.astype(int); fr = step(.86, 1, q - i)[..., None]; c = cols[i] * (1 - fr) + cols[np.minimum(i + 1, len(cols) - 1)] * fr
        c = c * (0.8 + 0.4 * (fbm(FX * .5, FZ * 2.2, 21) + .5))[..., None]; stone = step(.17, .22, fbm(FX * 1.1, FZ * 1.5, 33, 2))[..., None] * step(2, 5, d)[..., None]; c = c * (1 - stone) + c * 1.45 * stone
        c = c * (1 - .72 * step(0, 1, (d - 6) / 70))[..., None] if self.o.get('darker', True) else c
        if face: c = face(FX, FZ, d, c)
        keep = np.ones((nz - 1, nx - 1), bool); cx, cz = (FX[:-1, :-1] + FX[1:, 1:]) / 2, (FZ[:-1, :-1] + FZ[1:, 1:]) / 2
        for hole in holes: keep &= ~inside(cx, cz, np.array(hole['shape'], float))
        self.mesh('face', np.stack([FX, np.zeros_like(FX), FZ], -1), self.quads(nz, nx, keep), c, self.material('face', bump=0.35, scale=0.9))
        self.tube(np.stack([x, np.full(nx, -.05), Z[0]], -1), .22, top(X[:1], Y[:1], Z[:1], np.zeros((1, nx)))[0].mean(0) * 1.25)
        for hole in holes: self.hollow(**hole)
        return x, Z

    def hollow(self, shape, deep=14, wall='#7a7f86', back=None, rim='#d9dee4', emit=0.0, rimsize=.35):
        """the walls behind a hole in the cut face"""
        s = np.array(shape, float); n = len(s); ys = np.linspace(0, deep, 9); V = np.stack([np.stack([s[:, 0], np.full(n, y), s[:, 1]], -1) for y in ys]); C = np.repeat(self.col(wall)[None], len(ys) * n, 0) * np.repeat(np.linspace(1, .35 if not emit else 1, len(ys)), n)[:, None]
        F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(ys) - 1) for i in range(n)]; self.mesh('hollow', V, F, C, self.material('hollow', bump=.3, scale=.8, emit=emit))
        self.mesh('back', np.stack([s[:, 0], np.full(n, deep), s[:, 1]], -1), [tuple(range(n))], np.repeat(self.col(back or wall)[None] * (1 if emit else .4), n, 0), self.material('back', emit=emit), smooth=False)
        if rim: self.tube(np.stack([s[:, 0], np.full(n, -.1), s[:, 1]], -1), rimsize, self.col(rim), closed=True, emit=.15 + emit)

    def tube(self, pts, r, colour, closed=False, emit=0.0, sides=6):
        P = np.asarray(pts, float); n = len(P); T = np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0); T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-9)
        A = np.cross(T, [0, 1, 0]); bad = np.linalg.norm(A, axis=1) < .1; A[bad] = [1, 0, 0]; A /= np.linalg.norm(A, axis=1, keepdims=True); B = np.cross(T, A); w = np.arange(sides) / sides * 2 * math.pi
        V = P[:, None] + r * (A[:, None] * np.cos(w)[None, :, None] + B[:, None] * np.sin(w)[None, :, None]); m = n if closed else n - 1
        F = [(i * sides + j, i * sides + (j + 1) % sides, ((i + 1) % n) * sides + (j + 1) % sides, ((i + 1) % n) * sides + j) for i in range(m) for j in range(sides)]
        return self.mesh('tube', V, F, np.repeat(np.asarray(colour)[None], n * sides, 0), self.material('tube', .5, emit=emit))

    def box(self, x0, x1, y0, y1, z0, z1, colour, emit=0.0, rough=.7):
        V = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]; F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        return self.mesh('box', V, F, np.repeat(self.col(colour)[None], 8, 0), self.material('box', rough, emit=emit), smooth=False)

    # ------------------------------------------------------------ water: top, see-through cut face
    def sea(self, level=0.0, floor=-90, x0=-110, x1=110, depth=260, bed=None, back=True, near=-.25, clear=.42):
        """bed(x) = height of the ground at the cut: the face ends there"""
        nx, nz = 420, 140; x = np.linspace(x0, x1, nx); wave = .28 * np.sin(x * .5) + .16 * np.sin(x * 1.13 + 2); top = level + wave; low = np.full(nx, floor) if bed is None else np.minimum(bed(x), top - .02)
        k = np.linspace(0, 1, nz)[:, None]; Z = top[None] - k * (top - low)[None]; X = np.repeat(x[None], nz, 0); d = np.maximum(0, level - Z); s = 1 - np.exp(-d / 26)
        a, b, c = self.col('#4fc3d9'), self.col('#0f6c9c'), self.col('#052a50'); C = a * (1 - s[..., None]) + b * s[..., None]; g = step(.45, 1, s)[..., None]; C = C * (1 - g) + c * g
        rays = np.clip(noise((X + d * .35) * .22, X * 0, 5) * noise((X + d * .35) * .7, X * 0, 6) * 2.6 - .45, 0, 1) * np.exp(-d / 30) * step(0, 4, d); C = C + rays[..., None] * .28
        self.mesh('seaface', np.stack([X, np.full_like(X, near), Z], -1), self.quads(nz, nx), np.concatenate([C, (clear * .5 + clear * .75 * s + rays * .12)[..., None]], -1), self.material('seaface', .3, emit=.55, alpha=True, spec=0))
        self.tube(np.stack([x, np.full(nx, near - .05), top], -1), .16, self.col('#dff6ff'), emit=.8)
        ny = 130; y = np.linspace(0, 1, ny) ** 2 * depth + near; TX, TY = np.meshgrid(x, y); TZ = level + (wave[None] + .3 * np.sin(TX * .33 + TY * .6) + .7 * fbm(TX * .35, TY * .5, 11)) * np.exp(-TY / 90); TZ[0] = top; f = step(10, 170, TY)[..., None]
        C = self.col('#1b7fa3') * (1 - f) + self.col('#8fb9cf') * f; keep = None
        if bed is not None and self.land_h is not None: hz = self.land_h(TX, TY); shallow = np.exp(-np.maximum(0, TZ - hz) / 3.5)[..., None]; C = C * (1 - .75 * shallow) + self.col('#59d0c4') * .75 * shallow
        self.mesh('seatop', np.stack([TX, TY, TZ], -1), self.quads(ny, nx, keep), C, self.material('seatop', .12, bump=.25, scale=1.1, spec=.5, emit=.12))
        if back:   # deep water behind everything
            k = np.linspace(0, 1, 40)[:, None]; Z = np.repeat(level - .6 - k * (level - .6 - floor), 12, 1); X = np.repeat(np.linspace(x0 * 1.6, x1 * 1.6, 12)[None], 40, 0); s = step(0, 60, level - Z)[..., None]; self.mesh('deep', np.stack([X, np.full_like(X, 70.), Z], -1), self.quads(40, 12), self.col('#2a93b8') * (1 - s) + self.col('#04203f') * s, self.material('deep', 1, emit=.9, spec=0))
    land_h = None

    # ------------------------------------------------------------ words
    def text(self, s, x, z, size=3.6, align='LEFT', y=-1.2, colour='#ffffff', t=0.0):
        s = str(s); w = s.split(' ')
        if len(s) > 12 and len(w) > 1 and align != 'CENTER': k = min(range(1, len(w)), key=lambda i: abs(len(' '.join(w[:i])) - len(' '.join(w[i:])))); s = ' '.join(w[:k]) + '\n' + ' '.join(w[k:])
        size = min(size, max(1.6, (30 - (0 if align == 'CENTER' else x if align == 'LEFT' else -x)) * (2 if align == 'CENTER' else 1) / (.6 * max(len(q) for q in s.split('\n')))))   # never past the edge of the picture
        for dy, c, grow in ((.12, '#04101a', .05), (0, colour, 0)):
            cu = bpy.data.curves.new('words', 'FONT'); cu.body = str(s); cu.size = size; cu.align_x = align; cu.align_y = 'CENTER'; cu.offset = grow * size if grow else 0
            if self.R.get('font'): cu.font = self.R['font']
            m = bpy.data.materials.new('words'); m.use_nodes = True; n = m.node_tree; e = n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = self.R['lin'](c); e.inputs[1].default_value = 1.25 if c == colour else 1; n.links.new(e.outputs[0], n.nodes['Material Output'].inputs[0]); cu.materials.append(m)
            ob = bpy.data.objects.new('words', cu); ob.location = (x, y + dy, z); ob.rotation_euler = (math.pi / 2, 0, 0); ob.visible_shadow = False; bpy.context.scene.collection.objects.link(ob); self.pop(ob, t)

    def pop(self, ob, t):
        if t <= 0: return
        f = max(1, int(t * self.R['fps']) + 1); ob.scale = (.001,) * 3; ob.keyframe_insert('scale', frame=f); ob.scale = (1.12,) * 3; ob.keyframe_insert('scale', frame=f + 7); ob.scale = (1, 1, 1); ob.keyframe_insert('scale', frame=f + 11)
        if self.until and self.until * self.R['fps'] > f + 14: g = int(self.until * self.R['fps']) + 1; ob.keyframe_insert('scale', frame=g); ob.scale = (.001,) * 3; ob.keyframe_insert('scale', frame=g + 7)
    until = None   # a word whose part is gone goes too

    def ruler(self, marks, full, z0, z1, x=-24.5):
        """depth or height marks: [{"value": 4000, "label": "4,000 m"}], full = value at z1 (z0 = 0)"""
        for i, m in enumerate(marks):
            z = z0 + (z1 - z0) * float(m['value']) / full; t = float(m.get('t', .5 + i * .35)); self.pop(self.box(x, x + 5, -1.1, -.9, z - .12, z + .12, '#ffffff', emit=1), t); self.text(m.get('label', m['value']), x + 6, z, m.get('size', self.o.get('textSize', 3.4) * .94), t=t)

    def parts(self, spots, gone=None):
        """words for parts of the model: "parts": {"magma": "Magma chamber"}; spots = {name: (x, z of the part, x, z of the words)}"""
        given = self.o.get('parts') or {}; self.R.get('holds', {}).update({k: (v[0], -1.0, v[1]) for k, v in spots.items()})
        for i, (k, s) in enumerate(given.items()):
            if k not in spots: raise SystemExit(f'cut "{self.o["model"]}" has no part "{k}". It has: {", ".join(spots)}')
            px, pz, tx, tz = spots[k]; t = .5 + i * .45 if not isinstance(s, dict) else float(s.get('t', .5)); self.until = float(s['until']) if isinstance(s, dict) and s.get('until') else (gone or {}).get(k); s = s if not isinstance(s, dict) else s['label']; left = tx < px
            if (px, pz) != (tx, tz): self.pop(self.tube([(px, -1, pz), (tx + (.6 if left else -.6), -1, tz)], .13, self.col('#ffffff'), emit=1), t); self.pop(self.ball(px, -1, pz, .5, '#ffffff', emit=1), t)
            self.text(s, tx, tz, self.o.get('textSize', 3.6), 'CENTER' if tx == px else 'RIGHT' if left else 'LEFT', t=t)
        self.until = None

    def ball(self, x, y, z, r, colour, emit=0.0, sub=3, alpha=None):
        bpy.ops.mesh.primitive_ico_sphere_add(radius=1, subdivisions=sub); ob = bpy.context.active_object; me = ob.data; V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); F = [tuple(p.vertices) for p in me.polygons]; bpy.data.objects.remove(ob)
        c = np.concatenate([self.col(colour), [1 if alpha is None else alpha]]); return self.mesh('ball', V.reshape(-1, 3) * r + [x, y, z], F, np.repeat(c[None], len(V) // 3, 0), self.material('ball', emit=emit, alpha=alpha is not None))

    # ------------------------------------------------------------ colours of land
    def land(self, green='#5f8a3c', rock='#7d6f60', snow=None, sand=None, dry=False):
        G, K, S, W = self.col('#b99a62' if dry else green), self.col(rock), self.col('#dcc48f'), self.col('#f3f7fb')
        def top(X, Y, Z, sl):
            n = fbm(X * .12, Y * .12, 50); c = G * (1 + n[..., None] * .7); k = step(.55, 1.15, sl + n * .5)[..., None]; c = c * (1 - k) + K * k
            if snow is not None: k = (step(snow - 3, snow + 5, Z + n * 14) * (1 - .75 * step(1.5, 2.6, sl)))[..., None]; c = c * (1 - k) + W * k
            if sand is not None: k = (1 - step(sand - .3, sand + 1.6, Z + n * 1.5))[..., None]; c = c * (1 - k) + S * k
            return c
        return top

    # ============================================================ the models
    def mountain(self):
        o = self.o; H = 46; peak = lambda x, y: np.hypot(x + 2, y - 9)
        def h(x, y): r = peak(x, y); e = np.exp(-(r / 19) ** 1.35); return H * e * (.78 + .5 * (ridge(x * .055, y * .055, 3) - .45)) + 22 * np.exp(-(((x - 42) / 26) ** 2 + ((y - 38) / 24) ** 2)) * ridge(x * .06, y * .06, 9) + 17 * np.exp(-(((x + 46) / 24) ** 2 + ((y - 30) / 22) ** 2)) * ridge(x * .07, y * .07, 5) + 2 * fbm(x * .1, y * .1, 4)
        what = o.get('inside', 'cave'); w = np.linspace(0, 2 * math.pi, 60, endpoint=False)
        if what == 'cave': holes = [dict(shape=np.stack([-1 + (13 + 3.4 * np.sin(w * 3 + 1) + 1.6 * np.sin(w * 7)) * np.cos(w), 7 + (6.4 + 1.3 * np.sin(w * 4)) * np.sin(w)], -1), wall='#8d7358', back='#4b3a2c', rim='#e9d3ac')]; spot = (0, 7, 14, -10)
        elif what == 'bunker': room = lambda x0, x1, z0, z1: np.array([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], float); holes = [dict(shape=dense(room(*q)), wall='#9aa4ad', back='#59636d', rim='#e8edf2', deep=9) for q in ((-12, -1, 9, 15), (1, 12, 9, 15), (-12, 12, 0, 6.5), (-1.4, 1.4, -14, -1.6))]; spot = (6, 12, 13, 25)
        elif what == 'tunnel': holes = [dict(shape=np.array([(5.2 * math.cos(a), 4.5 + 5.2 * math.sin(a)) for a in np.linspace(-.35, math.pi + .35, 40)]), wall='#9fa6ad', back='#22272c', rim='#f0f3f6', deep=30)]; spot = (0, 5, 13, -8)
        else: raise SystemExit('cut "mountain": inside is one of cave, bunker, tunnel')
        self.ground(h, self.land(snow=o.get('snow', 26)), holes=holes)
        for hole in holes: s = np.array(hole['shape']); self.lamp(s[:, 0].mean(), 3.5, s[:, 1].mean() + 1, 260)
        self.parts({'inside': spot, 'peak': (-1, float(h(np.array(-1.), np.array(0.))) - .5, 13, 41), 'rock': (-17, -4, -19, -22)}); return 46

    def lamp(self, x, y, z, power, colour='#ffd9a0'):
        l = bpy.data.lights.new('lamp', 'POINT'); l.energy = power * 9; l.color = self.R['lin'](colour)[:3]; l.shadow_soft_size = 1.5; ob = bpy.data.objects.new('lamp', l); ob.location = (x, y, z); bpy.context.scene.collection.objects.link(ob)

    def lake(self):
        deep = 30; rim = 9 if self.o.get('crater') else 1.5; R0 = 21
        def h(x, y): r = np.hypot(x, y * .85) + 2.6 * fbm(x * .08, y * .08, 2); b = -deep * (1 - np.clip(r / R0, 0, 1) ** 2.4) ; return np.where(r < R0, b, 0) + rim * np.exp(-((r - R0 - 3.5) / 4.5) ** 2) * step(R0 - 4, R0 + 2, r) + (8 * ridge(x * .04, y * .04, 8) * step(R0 + 6, 70, r)) + .8 * fbm(x * .2, y * .2, 5)
        self.land_h = h; self.ground(h, self.land(sand=.2, dry=bool(self.o.get('crater')))); lv = -.6; self.sea(lv, -60, -R0 - .5, R0 + .5, 27, bed=lambda x: h(x, np.zeros_like(x)), back=False)
        self.ruler(self.o.get('marks') or [], self.o.get('deepest') or max([m['value'] for m in self.o.get('marks') or []] or [1]), lv, -deep, x=-3)
        self.parts({'water': (3, -9, 24, 16), 'bottom': (0, -deep, 13, -deep - 11), 'shore': (R0 + 3, rim, 13, rim + 13)}); return 26

    def trench(self):
        lv, low = 0, -88
        def h(x, y): r = np.abs(x - 3 - 3 * np.sin(y * .05)); return -30 - 58 * np.exp(-(r / 9.5) ** 1.25) + 5 * fbm(x * .07, y * .07, 6) + 2.5 * ridge(x * .1, y * .1, 3) + 7 * step(20, 55, x)
        self.ground(h, lambda X, Y, Z, sl: (self.col('#7b7a68') * (1 + fbm(X * .2, Y * .2, 9)[..., None] * .8)) * (1 - .6 * step(-30, -85, Z)[..., None]), floor=-125, strata=['#5e5b52', '#4c4a45', '#3d3c3a', '#302f30', '#262528'])
        self.land_h = None; self.sea(lv, low, bed=lambda x: h(x, np.zeros_like(x)), clear=.34)
        self.ruler(self.o.get('marks') or [], self.o.get('deepest') or max([m['value'] for m in self.o.get('marks') or []] or [1]), lv, float(h(np.array(3.), np.array(0.))))
        self.parts({'bottom': (3, -86, 12, -99), 'seabed': (21, -27, 12, -17), 'surface': (0, 0, 9, 9)}); return 0

    def volcano(self):
        def h(x, y): r = np.hypot(x, y - 1.5); c = 40 * np.exp(-np.maximum(0, r - 4) / 15.5) * (1 + .16 * (ridge(x * .1, y * .1, 4) - .5)); return np.where(r < 4.4, np.minimum(c, 33 + r * 1.1), c) + 5 * ridge(x * .04, y * .04, 9) * step(30, 70, r)
        w = np.linspace(0, 2 * math.pi, 50, endpoint=False); ch = np.stack([(14 + 1.4 * np.sin(3 * w)) * np.cos(w), -26 + (9 + 1.1 * np.sin(5 * w)) * np.sin(w)], -1); zs = np.linspace(-16.5, 34.4, 40); wob = lambda z: 1.1 * np.sin(z * .21); wide = lambda z: 1.25 + 1.6 * step(25, 35, z) + 1.6 * (1 - step(-17, -10, z))
        pipe = np.concatenate([np.stack([wob(zs) + wide(zs), zs], -1), np.stack([wob(zs[::-1]) - wide(zs[::-1]), zs[::-1]], -1)]); hot = dict(deep=2.4, wall='#ff7a1a', back='#ff4a08', rim='#ffc04a', emit=5.0, rimsize=.3)
        def glow(X, Z, d, c): k = (np.exp(-np.maximum(0, np.hypot(X / 1.5, Z + 26) - 9.5) / 3.2) + np.exp(-np.maximum(0, np.abs(X - wob(Z)) - 1.6) / 1.5) * ((Z > -18) & (Z < 34)))[..., None]; return c * (1 - .3 * np.minimum(1, k)) + self.col('#ff4a10') * np.minimum(1, k) * .6
        base = self.land(rock='#5a4b45', green='#6f7a45'); dark = self.col('#3a302d')
        def top(X, Y, Z, sl): k = step(10, 26, Z)[..., None]; a = np.arctan2(X, Y - 1.5); s = (step(.8, .93, ridge(a * 1.7, Z * .015, 14, 2)) * step(9, 18, Z))[..., None]; c = base(X, Y, Z, sl * .5) * (1 - k) + dark * k; return c * (1 - s) + self.col('#ff5a14') * 1.8 * s
        self.ground(h, top, holes=[dict(shape=ch, **hot), dict(shape=pipe, **hot)], face=glow); self.lamp(0, -4, 36, 420, '#ff8a3a')
        if self.o.get('smoke', True):
            rng = np.random.default_rng(self.seed)
            for i in range(26): u = i / 26; r = 2.2 + 8 * u; self.puff(rng.normal(0, 1 + 5 * u) + 12 * u * u, 3 + rng.normal(0, 2), 37 + 40 * u, r, ['#6b625e', '#7d7470', '#575050'][i % 3], i, u)
        self.parts({'magma': (0, -26, 0, -26), 'vent': (0, 6, -13, -9), 'crater': (2, 34.5, 13, 41), 'lava': (9, 20, 14, 26)}); return 40

    def puff(self, x, y, z, r, colour, i, u):
        ob = self.ball(0, 0, 0, r, colour, sub=4); me = ob.data; V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3); V *= (1 + .5 * ridge(V[:, 0] / r * 1.3 + i, V[:, 1] / r * 1.3 + V[:, 2] / r * 1.7, i))[:, None] * .8; me.vertices.foreach_set('co', V.ravel())
        end = int(self.R['seconds'] * self.R['fps']) + 1; ob.location = (x - 1.5 * u, y, z - 3 - 3 * u); ob.scale = (.88,) * 3; ob.keyframe_insert('location', frame=1); ob.keyframe_insert('scale', frame=1); ob.location = (x + 3 * u, y, z + 3 + 5 * u); ob.scale = (1.12,) * 3; ob.keyframe_insert('location', frame=end); ob.keyframe_insert('scale', frame=end)

    def iceberg(self):
        self.rng = np.random.default_rng(self.seed + 4)
        if self.o.get('cover') == 'dirt' or self.o.get('size') or self.o.get('depth'): return self.dirtberg()
        rng = np.random.default_rng(self.seed + 4); bpy.ops.mesh.primitive_ico_sphere_add(radius=1, subdivisions=7); ob = bpy.context.active_object; me = ob.data; V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3).astype(float); F = [tuple(p.vertices) for p in me.polygons]; bpy.data.objects.remove(ob)
        def chip(P, n, lo, hi):   # flat broken sides, like real ice
            for _ in range(n): d = rng.normal(size=3); d /= np.linalg.norm(d); q = P @ d - rng.uniform(lo, hi); P = P - np.where(q > 0, q * .93, 0)[:, None] * d
            return P
        U = chip(V, 34, .5, .86); up = np.clip(V[:, 2], 0, 1); z = np.where(U[:, 2] > 0, U[:, 2] * 19 * (1 + .7 * (ridge(V[:, 0] * 1.5 + 3, V[:, 1] * 1.5, 8, 3) - .4)), U[:, 2] * 62)
        taper = np.where(V[:, 2] > 0, 1 - .3 * up, 1 + .55 * np.sin(np.clip(-V[:, 2] * 1.5, 0, 1) * math.pi * .8) - .15 * step(.55, 1, -V[:, 2])); P = np.stack([U[:, 0] * 21 * taper, U[:, 1] * 17 * taper, z], -1); N = V
        g = (.9 * fbm(P[:, 0] * .22 + P[:, 2] * .1, P[:, 1] * .22 + P[:, 2] * .2, 5) + .35 * fbm(P[:, 0] * .8, P[:, 2] * .8 + P[:, 1] * .8, 6)) * 2.2; P = P + N * g[:, None]; d = np.maximum(0, -P[:, 2]); s = step(0, 48, d)[:, None]; w = step(.4, -1.2, P[:, 2])[:, None]
        cr = step(.78, .93, ridge(P[:, 0] * .09 + P[:, 2] * .05, P[:, 2] * .07 + P[:, 1] * .06, 17, 3))[:, None]; dry = self.col('#f4f9fd') * (1 - .55 * cr) + self.col('#86cfe8') * .55 * cr; wet = (self.col('#a8eaf2') * (1 - s) + self.col('#2f86b4') * s) * (1 - .3 * cr); C = dry * (1 - w) + wet * w; line = np.exp(-((P[:, 2] - .1) / .7) ** 2)[:, None]; C = C * (1 - .6 * line) + self.col('#5fd3e6') * .6 * line
        P[:, 1] += 30; self.mesh('ice', P, F, C, self.material('ice', .42, bump=.45, scale=.55, emit=.05, spec=.5)); self.sea(0, -150, clear=.3)
        self.ruler(self.o.get('marks') or [], self.o.get('deepest') or max([m['value'] for m in self.o.get('marks') or []] or [1]), 0, -60)
        self.parts({'above': (0, 12, 0, 27), 'below': (0, -24, 0, -24), 'waterline': (20, 0, 11, 9)}); return 0

    # ------------------------------------------------------------ an iceberg under dirt and stones, sliced: real sizes in metres
    def alpha_noise(self, m, frames, scale=.35):
        """things vanish in ragged patches: frames = [(frame, 0 solid .. 1 gone)]"""
        t = m.node_tree; N, L = t.nodes.new, t.links.new; tc = N('ShaderNodeNewGeometry'); nz = N('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 7; nz.inputs['Roughness'].default_value = .7; L(tc.outputs['Position'], nz.inputs['Vector'])
        r = N('ShaderNodeMapRange'); L(nz.outputs[0], r.inputs[0]); r.inputs[3].default_value = 0; r.inputs[4].default_value = 1; b = t.nodes['Principled BSDF']; L(r.outputs[0], b.inputs['Alpha'])
        for f, k in frames:
            c = .16 + .68 * k
            for q, v in ((1, c - .02), (2, c + .02)): r.inputs[q].default_value = v; r.inputs[q].keyframe_insert('default_value', frame=f)
        return m

    def bergshape(self):
        """the body in units: s = units per metre, half sizes, depth, height above the sea, top(x, y) of the solid"""
        o = self.o; size = [float(q) for q in (o.get('size') or [60, 30])]; a, b = max(size), min(size); deep = float(o.get('depth', 26)); high = float(o.get('height', max(2.0, deep * .13))); s = min(33 / a, 46 / deep); W, L, D, H = a / 2 * s, b / 2 * s, deep * s, max(1.6, high * s)
        def r(x, y): w = np.arctan2(y / L, x / W); return (np.abs(x / W) ** 2.5 + np.abs(y / L) ** 2.5) ** .4 * (1 + .09 * np.sin(w * 3 + self.seed) + .06 * np.sin(w * 5 + 2) + .10 * fbm(x * .22 + 9, y * .22, self.seed + 2))
        def top(x, y): q = r(x, y); return H * (.62 + .9 * (fbm(x * .11, y * .11, self.seed + 7) + .45) + .22 * ridge(x * .28, y * .28, 5)) * (1 - step(.72, .95, q)) - D * 1.02 * step(.9, 1.1, q) ** 1.15 - .25 * step(.7, .9, q)
        return s, W, L, D, H, r, top

    def dirtberg(self):
        s, W, L, D, H, r, top = self.bergshape(); o = self.o; stuck = o.get('grounded', True) is not False; end = int(self.R['seconds'] * self.R['fps']) + 1; bed0 = -D * (1.0 if stuck else 1.45) - (0 if stuck else 2); thick = max(.9, float(o.get('dirt', 1.5)) * s)
        floor = lambda x, y: bed0 + 1.6 * fbm(x * .07, y * .07, 6) + .5 * fbm(x * .4, y * .4, 8) + (.8 * np.exp(-((np.abs(x) - W * 1.12) / 3.0) ** 2) * (y < L * 1.3) if stuck else 0)
        mud = self.col('#6f6654'); rock = self.col('#4b4a4d')
        def seabed(X, Y, Z, sl): return mud * (1 + .8 * fbm(X * .3, Y * .3, 9)[..., None])
        def layers(X, Z, d, c):   # mud on top, then solid rock with joints
            m = step(4.2, 5.0, d + 1.1 * fbm(X * .12, X * 0, 5))[..., None]; q = .75 + .5 * fbm(X * .35, Z * .35, 21)[..., None]; j = step(.86, .95, ridge(X * .10 + Z * .05, Z * .16, 13, 3))[..., None]; pebble = step(.2, .26, fbm(X * 1.6, Z * 1.9, 33, 2))[..., None]
            return (mud * .82 * (1 + .5 * pebble) * q) * (1 - m) + rock * q * (1 - .45 * j) * m
        self.ground(floor, seabed, floor=bed0 - 90, face=layers)
        for q in range(26 if stuck else 10): x = self.rng.uniform(-60, 60); self.ball(x, abs(self.rng.normal(2, 3)) + .8, float(floor(np.array(x), np.array(1.))) + .1, self.rng.uniform(.25, .9), '#5b564c', sub=2)
        nx, ny = 330, 170; x = np.linspace(-1.12 * W, 1.12 * W, nx); y = np.linspace(0, 1.12 * L, ny); X, Y = np.meshgrid(x, y); T = np.maximum(top(X, Y), -D); lowest = lambda X: -D - .6 if stuck else -D * (1 - .32 * np.abs(X / W) ** 2.2) + .9 * fbm(X * .2, X * 0, 3)
        ice = self.col('#dff2fa'); blue = self.col('#5fb7dc'); deepblue = self.col('#1f6fa3'); dirt = [self.col(h) for h in ('#6a4f36', '#8a6d4c', '#4c3a2b')]
        def icecolour(X, Z): d = step(2, -D * .95, Z)[..., None]; cr = step(.80, .94, ridge(X * .11 + Z * .05, Z * .10, 17, 3))[..., None]; band = .5 + .5 * np.sin(Z * 1.1 + 3 * fbm(X * .06, Z * .1, 4))[..., None]; c = ice * (1 - .75 * d) + blue * .75 * d; c = c * (1 - .12 * band) ; return c * (1 - .5 * cr) + deepblue * .5 * cr
        def earth(X, Y): n = fbm(X * .35, Y * .35, 50)[..., None]; c = dirt[0] * (1 + n) + (dirt[1] - dirt[0]) * step(.05, .2, n); k = step(.16, .22, fbm(X * 1.7, Y * 1.7, 51, 2))[..., None]; return c * (1 - k) + self.col('#a39a8c') * k * .9 + dirt[2] * 0
        soft = lambda q: q - thick * step(.99, .8, r(X, Y))   # the ice lies under the dirt
        keep = (r((X[:-1, :-1] + X[1:, 1:]) / 2, (Y[:-1, :-1] + Y[1:, 1:]) / 2) < 1.12); under = soft(T) + .12 * fbm(X * .6, Y * .6, 12)
        self.mesh('ice', np.stack([X, Y, under], -1), self.quads(ny, nx, keep), icecolour(X + Y * .6, under), self.material('ice', .32, bump=.4, scale=.7, emit=.07, spec=.5))
        # the cut face: ice from the bottom up to the dirt
        nz = 200; k = np.linspace(0, 1, nz)[:, None]; hi = under[0][None]; lo = np.minimum(lowest(x)[None] if callable(lowest) and not stuck else np.full((1, nx), -D - .6), hi - .01); FZ = hi - k * (hi - lo); FX = np.repeat(x[None], nz, 0); rim = r(x, 0 * x); on = np.repeat((rim[1:] < 1.10)[None], nz - 1, 0)
        self.mesh('iceface', np.stack([FX, np.full_like(FX, -.32), FZ], -1), self.quads(nz, nx, on), icecolour(FX, FZ), self.material('iceface', .3, bump=.3, scale=.6, emit=.16, spec=.45))
        gone = o.get('reveal') if o.get('cover') == 'dirt' else 0; a_, b_ = (int(float(gone) * self.R['fps']) + 1, int((float(gone) + float(o.get('revealTime', 1.2))) * self.R['fps']) + 1) if gone not in (None, False) else (0, 0); fr = [(1, 0), (a_, 0), (b_, 1.35)] if b_ else None
        mt = self.material('dirt', .97, bump=.9, scale=2.4, spec=.05); mf = self.material('dirtface', .97, bump=.6, scale=2.0, spec=.05)
        if fr: self.alpha_noise(mt, fr); self.alpha_noise(mf, fr)
        self.mesh('dirt', np.stack([X, Y, T + .10 * fbm(X * 1.9, Y * 1.9, 60, 3)], -1), self.quads(ny, nx, keep & (r((X[:-1, :-1] + X[1:, 1:]) / 2, (Y[:-1, :-1] + Y[1:, 1:]) / 2) < .985)), earth(X, Y), mt)
        n2 = 24; k = np.linspace(0, 1, n2)[:, None]; DZ = T[0][None] + .05 - k * (T[0] - under[0] + .1)[None]; DX = np.repeat(x[None], n2, 0); self.mesh('dirtface', np.stack([DX, np.full_like(DX, -.36), DZ], -1), self.quads(n2, nx, np.repeat((rim[1:] < .985)[None], n2 - 1, 0)), earth(DX, DZ * 1.4) * .85, mf)
        S = []   # stones lie on it and go with the dirt
        for q in range(150):
            sx, sy = self.rng.uniform(-.8, .8) * W, self.rng.uniform(.02, .8) * L
            if r(np.array(sx), np.array(sy)) > .8: continue
            z = float(top(np.array(sx), np.array(sy))); g = self.rng.uniform(.09, .34) * (1.7 if q % 17 == 0 else 1); ob = self.ball(sx, sy, z + g * .3, g, ['#9b9184', '#7c7063', '#5b4e42'][q % 3], sub=1)
            if fr: f = int(a_ + (b_ - a_) * self.rng.uniform(.1, .8)); ob.scale = (1, 1, 1); ob.keyframe_insert('scale', frame=f); ob.scale = (.001,) * 3; ob.keyframe_insert('scale', frame=f + 4); ob.hide_render = False; ob.keyframe_insert('hide_render', frame=f + 3); ob.hide_render = True; ob.keyframe_insert('hide_render', frame=f + 4)
        # water: the cut face of the sea ends at the ice
        solid = lambda q: np.where(r(q, 0 * q) < 1.06, np.maximum(top(q, 0 * q), floor(q, 0 * q)), floor(q, 0 * q)); self.land_h = None
        self.sea(0, bed0 - 1, bed=(solid if stuck else (lambda q: floor(q, 0 * q))), clear=.36, near=-.25)
        # depth ruler that counts up
        c0, c1 = [float(q) for q in (o.get('count') or [self.R['seconds'] * .32, self.R['seconds'] * .62])]; x0 = -W - 2.2; full = float(o.get('depth', 26))
        if o.get('ruler', True) is not False: self.counter(x0, 0, -D, full, c0, c1, o.get('unit', 'm'))
        self.ruler(o.get('marks') or [], o.get('deepest') or full, 0, -D, x=x0 - 1)
        self.parts({'dirt': (W * .35, float(top(np.array(W * .35), np.array(0.))) - thick * .5, 1, H + 12), 'ice': (3, -D * .45, 3, -D * .45), 'seabed': (W * .75, bed0 - 1.5, 3, bed0 - 10), 'bedrock': (0, bed0 - 19, 0, bed0 - 19), 'water': (W + 3.4, -D * .3, W + 3.4, -D * .3), 'above': (0, H, 0, H + 8), 'below': (0, -D * .45, 0, -D * .45), 'waterline': (W + 2, 0, W * .6, 7)}, {'dirt': float(gone) + float(o.get('revealTime', 1.2)) * .6} if b_ else None); return 0

    def counter(self, x, z0, z1, full, t0, t1, unit='m', y=-1.3):
        """a ruler from z0 to z1; a line runs along it and the number counts up to `full`"""
        fps = self.R['fps']; f0, f1 = int(t0 * fps) + 1, max(int(t0 * fps) + 2, int(t1 * fps) + 1); n = int(max(6, min(40, round(full)))); nice = next(q for q in (1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000) if full / q <= 8)
        bar = self.box(-.11, .11, y, y + .1, -1, 0, '#ffd23f', emit=1.4); bar.location = (x, 0, z0); L = abs(z1 - z0); sg = 1 if z1 < z0 else -1
        for f, k in ((1, .0001), (f0, .0001), (f1, 1)): bar.scale = (1, 1, L * k * sg); bar.keyframe_insert('scale', frame=f)
        v = 0
        while v <= full + 1e-6: z = z0 + (z1 - z0) * v / full; self.pop(self.box(x - .9, x + .9, y - .02, y + .08, z - .07, z + .07, '#ffffff', emit=1.2), t0 + (t1 - t0) * v / full + .01); v += nice
        ease = lambda u: u
        for i in range(n + 1):   # one word for each step: only one is seen at a time
            u = i / n; val = full * u; a = f0 + round((f1 - f0) * u); b = f0 + round((f1 - f0) * (i + 1) / n); s = f'{val:,.0f} {unit}' if full >= 6 else f'{val:.1f} {unit}'; before = set(bpy.data.objects); self.text(s, x + 1.6, z0 + (z1 - z0) * u, 3.4, 'LEFT', y=y - .3, colour='#ffd23f')
            for ob in set(bpy.data.objects) - before:
                for f, h in ((1, True), (max(2, a), False)) + (((b, True),) if i < n else ()): ob.hide_render = h; ob.keyframe_insert('hide_render', frame=f)

    def tunnel(self):
        line = lambda x: -31 - 7 * np.cos(np.clip(x / 62, -1, 1) * math.pi) * .5; sea = lambda x: 12 * step(34, 60, np.abs(x + 4)) * 2
        def h(x, y): return -19 + sea(x) + 2.5 * fbm(x * .07, y * .07, 6) + 5 * ridge(x * .03, y * .04, 3) * step(30, 70, np.abs(x))
        X = np.linspace(-84, 84, 120); r = 3.3; shape = np.concatenate([np.stack([X, line(X) + r], -1), np.stack([X[::-1], line(X[::-1]) - r], -1)]); self.ground(h, self.land(sand=1.2, green='#5f8a3c'), holes=[dict(shape=shape, deep=7, wall='#aab3bb', back='#6c757e', rim='#eef2f5', rimsize=.45)], floor=-110)
        for x in np.arange(-60, 61, 6): self.box(x - .8, x + .8, 6.6, 6.9, line(x) + 1.7, line(x) + 2.1, '#fff1c9', emit=7)
        for x in np.arange(-30, 31, 15): self.lamp(x, 2.5, float(line(x)) + 2, 45)
        self.box(-84, 84, 1.2, 5.8, -40, -39.9, '#444'); end = int(self.R['seconds'] * self.R['fps']) + 1
        train = bpy.data.objects.new('train', None); bpy.context.scene.collection.objects.link(train)
        for i in range(6):
            for ob in (self.box(-i * 7.4 - 3.5, -i * 7.4 + 3.5, 1.6, 4.4, -2, 1.1, self.o.get('color', '#e8edf2')), self.box(-i * 7.4 - 3.1, -i * 7.4 + 3.1, 1.5, 1.62, -.2, .7, '#ffe9a8', emit=1.6), self.box(-i * 7.4 - 3.5, -i * 7.4 + 3.5, 1.52, 1.6, -1.2, -.8, '#d8343a')): ob.parent = train
        for f in range(1, end + 1, 4): x = -30 + 74 * (f / end); train.location = (x, 0, float(line(x - 18)) - .6); train.keyframe_insert('location', frame=f)
        self.land_h = h; self.sea(0, -60, bed=lambda x: h(x, np.zeros_like(x)), clear=.4); self.ruler(self.o.get('marks') or [], self.o.get('deepest') or max([m['value'] for m in self.o.get('marks') or []] or [1]), 0, -37.5)
        self.parts({'tunnel': (0, -35, 0, -48), 'sea': (4, -8, 4, -8), 'seabed': (16, -19, 12, -25)}); return 0

    def layers(self):
        R = 27; shells = [('crust', 1.0, '#8a6a48'), ('mantle', .955, '#c8441c'), ('lower', .76, '#e8691d'), ('outer', .55, '#ffa62b'), ('inner', .26, '#fff0b8')]; a0, a1 = -math.pi / 2 - .82, -math.pi / 2 + .82   # the open quarter looks at the camera
        n, m = 200, 110; ph = np.linspace(a1, a0 + 2 * math.pi, n); th = np.linspace(0, math.pi, m); T, A = np.meshgrid(th, ph, indexing='ij'); X, Y, Z = np.sin(T) * np.cos(A), np.sin(T) * np.sin(A), np.cos(T)
        g = fbm(X * 1.6 + 5, Y * 1.6 + Z * 2.1, 8) + .5 * fbm(X * 5, Y * 5 + Z * 5, 9); k = step(.0, .05, g)[..., None]; ice = step(.86, .92, np.abs(Z) + g * .1)[..., None]; C = self.col('#0f4f86') * (1 - k) + (self.col('#5e8a45') * (1 + g[..., None])) * k; C = C * (1 - ice) + self.col('#f2f7fb') * ice
        photo = self.R.get('earth')
        if photo is not None: ih, iw = photo.shape[:2]; lo = (A - (a0 + math.pi) + math.radians(self.o.get('turn', 20))) % (2 * math.pi) / (2 * math.pi); C = photo[np.clip((T / math.pi * ih).astype(int), 0, ih - 1), ((lo + .5) % 1 * iw).astype(int) % iw]
        self.mesh('globe', np.stack([X, Y, Z], -1) * R, self.quads(m, n), C, self.material('globe', .7, bump=.15, scale=.7))
        for a in (a0, a1):   # the two cut sides
            nr = 200; r = np.linspace(0, 1, nr); RR, TT = np.meshgrid(r, th); c = np.zeros((m, nr, 3))
            for name, q, colour in shells: c[RR + .006 * fbm(TT * 9, RR * 3, 4) <= q] = self.col(colour)
            c = c * (.8 + .4 * (fbm(RR * 16, TT * 9, 6) + .5))[..., None]; V = np.stack([RR * np.sin(TT) * math.cos(a), RR * np.sin(TT) * math.sin(a), RR * np.cos(TT)], -1) * R; self.mesh('slice', V, self.quads(m, nr), c, self.material('slice', .8, bump=.3, scale=.7, emit=.55))
        core = self.ball(0, 0, 0, R * .26, '#ffe9a0', emit=3, sub=5); core.data.polygons.foreach_set('use_smooth', [True] * len(core.data.polygons)); self.lamp(0, -R * .5, 0, 260, '#ffb060'); y = -R - 1
        at = lambda q: (q * R * .62, q * R * .15); spots = {}
        for i, (name, q, c) in enumerate(shells): f = (q + (shells[i + 1][1] if i < 4 else 0)) / 2; spots[name] = (f * R * math.cos(a1) , f * R * .0 + (i - 2) * -1.0, 13, 40 - i * 5.5)
        given = self.o.get('parts') or {}
        for i, (k_, s) in enumerate(given.items()):   # the words stand in a list with a colour each: lines would cross the ball
            if k_ not in spots: raise SystemExit(f'cut "layers" has no part "{k_}". It has: {", ".join(spots)}')
            t = float(s.get('t', .5)) if isinstance(s, dict) else .5 + i * .45; z = -R - 5 - i * 5.2; colour = next(c for n_, _, c in shells if n_ == k_); self.pop(self.ball(-19, y, z, 1.5, colour, emit=.8), t); self.text(s if not isinstance(s, dict) else s['label'], -15.5, z, 3.1, y=y, t=t)
        return 0

    def dam(self):
        up, down = 24, 3; H = 28
        def h(x, y): wallv = 40 * step(16, 46, y) * (.75 + .5 * ridge(x * .04, y * .05, 4)); return 2 * (1 - step(-4, 12, x)) + wallv + 1.5 * fbm(x * .1, y * .1, 5)
        self.ground(h, self.land(rock='#8a7a68')); prof = [(-5, H), (-1, H), (0, H - 5), (13, 0), (13, -7), (-5, -7)]; n = len(prof); ys = [-.2, 34]; V = [(x, y, z) for y in ys for x, z in prof]; F = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
        self.mesh('dam', V, F, np.repeat(self.col('#c9ccca')[None], 2 * n, 0), self.material('dam', .85, bump=.25, scale=.6), smooth=False); self.box(-5, -1, -.3, 34, H, H + 1, '#e6e8e8')
        for y in np.arange(2, 33, 5): self.box(-3.2, -2.8, y - .2, y + .2, H + 1, H + 4, '#777'); self.box(-3.6, -2.4, y - .4, y + .4, H + 4, H + 4.6, '#fff1c9', emit=2)
        pipe = [(-5.4, 8), (0, 6), (10, 1.2), (14, .8)]; self.tube([(x, -.5, z) for x, z in pipe], 1.3, self.col('#2f8fc4'), emit=.5, sides=14)
        self.land_h = h; bed = lambda x: h(x, np.zeros_like(x)); self.sea(up, -10, -85, -5, 40, bed=bed, back=False); self.sea(down, -10, 13, 85, 40, bed=bed, back=False)
        self.parts({'wall': (3, 15, 13, 25), 'lake': (-16, 14, -16, 14), 'river': (20, 1.5, 19, 9), 'pipe': (2, 5, 10, -14)}); return 10

    def fence(self):
        L, Rr = self.col(self.o.get('left', '#7f9a55')), self.col(self.o.get('right', '#c2a26a')); h = lambda x, y: 1.6 * fbm(x * .06, y * .06, 5) + 6 * ridge(x * .03, y * .03, 8) * step(35, 110, y); deep = float(self.o.get('depth', 9))
        def top(X, Y, Z, sl): k = step(-1.5, 1.5, X + 1.5 * fbm(X * .3, Y * .3, 4))[..., None]; n = fbm(X * .4, Y * .4, 9)[..., None]; return (L * (1 - k) + Rr * k) * (1 + n * .7)
        self.ground(h, top); post = self.o.get('color', '#8c4a35'); z = lambda y: float(h(np.array(0.), np.array(float(y)))); self.box(-.9, .9, -.4, .6, -deep, z(0), '#b9bcbd')
        for y in np.arange(0, 100, .8): g = z(y); self.box(-.16, .16, y - .17, y + .17, g - .5, g + 13, post)
        P = np.array([(0, y, z(y)) for y in np.arange(0, 100, 2.)]); self.box(-.3, .3, -.2, .2, 0, 14, post); self.tube(P + [0, 0, 13], .35, self.col(post)); self.tube(P + [0, 0, 5], .22, self.col(post)); self.tube(P + [2.5, 0, .3], .5, self.col('#d8c7a0'))
        self.parts({'fence': (0, 9, -7, 24), 'foundation': (0, -deep + 1, 6, -deep - 9), 'left': (-15, 5, -15, 5), 'right': (15, 5, 15, 5)}); return 4

    def island(self):
        def h(x, y): r = np.hypot(x, (y - 5) * .8); return -58 + 66 * np.exp(-(r / 20) ** 1.9) * (1 + .1 * fbm(x * .15, y * .15, 3)) + 5 * fbm(x * .05, y * .05, 6) + 3 * ridge(x * .08, y * .08, 2) * step(8, 30, r)
        land = self.land(green='#4f8a3a', sand=2.0)
        def top(X, Y, Z, sl): u = step(-1, -14, Z)[..., None]; return land(X, Y, Z, sl * .5) * (1 - u) + self.col('#6b6a5c') * (1 + fbm(X * .3, Y * .3, 9)[..., None] * .8) * u
        self.land_h = h; self.ground(h, top, floor=-120, strata=['#6e6656', '#5c5449', '#4c463f', '#3d3936', '#302e2e']); self.sea(0, -80, bed=lambda x: h(x, np.zeros_like(x)), clear=.34); rng = np.random.default_rng(self.seed)
        for i in range(26):
            x, y = rng.normal(0, 4), abs(rng.normal(4, 3)) + .6; z = float(h(np.array(x), np.array(y)))
            if z > 1.6: self.palm(x, y, z - .2, rng.uniform(2.2, 3.6), rng)
        self.ruler(self.o.get('marks') or [], self.o.get('deepest') or max([m['value'] for m in self.o.get('marks') or []] or [1]), 0, -57); self.parts({'island': (0, 6, 0, 20), 'seabed': (24, -55, 12, -66), 'mountain': (0, -30, 0, -30)}); return 0

    def palm(self, x, y, z, s, rng):
        lean = rng.uniform(-.25, .25); P = [(x + lean * s * t * t, y, z + s * t) for t in np.linspace(0, 1, 6)]; self.tube(P, .09 * s / 2.5, self.col('#8a6a48')); tx, ty, tz = P[-1]; V, F = [], []
        for k in range(9):
            a = k / 9 * 2 * math.pi + rng.uniform(-.2, .2); b = len(V); d = np.array([math.cos(a), math.sin(a)]); q = np.array([-d[1], d[0]])
            for i, u in enumerate(np.linspace(0, 1, 5)): r, w, dz = u * s * .55, .13 * s * math.sin(math.pi * (.12 + .88 * u)) , s * (.2 * u - .5 * u * u); V += [(tx + d[0] * r + q[0] * w, ty + d[1] * r + q[1] * w, tz + dz - .05 * s), (tx + d[0] * r, ty + d[1] * r, tz + dz), (tx + d[0] * r - q[0] * w, ty + d[1] * r - q[1] * w, tz + dz - .05 * s)]
            for i in range(4): j = b + i * 3; F += [(j, j + 1, j + 4, j + 3), (j + 1, j + 2, j + 5, j + 4)]
        self.mesh('palm', V, F, np.repeat(self.col('#3f7d33')[None] * rng.uniform(.8, 1.3), len(V), 0), self.material('palm', .7))


def dense(p, n=12): return np.concatenate([np.linspace(p[i], p[(i + 1) % len(p)], n, endpoint=False) for i in range(len(p))])
def inside(x, z, p):
    c = np.zeros(x.shape, bool); j = len(p) - 1
    for i in range(len(p)):
        (xi, zi), (xj, zj) = p[i], p[j]; hit = (zi > z) != (zj > z); c ^= hit & (x < (xj - xi) * (z - zi) / ((zj - zi) or 1e-9) + xi); j = i
    return c


def build(o, R):
    kind = o.get('model')
    if kind not in KINDS: raise SystemExit(f'cut: model is one of {", ".join(KINDS)}')
    return getattr(Cut(o, R), kind)()
