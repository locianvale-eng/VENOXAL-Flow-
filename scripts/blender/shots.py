"""Ready 3D shots ("kind": "shot"): a vehicle, animal or person in a landscape that is made here from numbers. Metres, z up, everybody travels
towards +Y. The camera follows R['follow'][name] (render3d.py). Models come in through "cast": [{"file", "front", "up", "lengthM"}]."""
import math, os
import bpy, numpy as np
from mathutils import Matrix, Vector
import cutaway, poses, tunnel
from cutaway import fbm, ridge, step

KINDS = ('plane', 'helicopter', 'ship', 'train', 'trucks', 'submarine', 'caravan', 'soldiers', 'walk', 'hole', 'fall', 'talk', 'person', 'explosion', 'storm', 'scan', 'size', 'build', 'earth', 'plate', 'wall')
GROUND = {'grass': ('#4f7a35', '#86984a', '#8a7a55', '#6c7a55'), 'desert': ('#d9a966', '#e9c587', '#b98247', '#a8703c'), 'snow': ('#eef3f7', '#dbe5ee', '#7b7f86', '#ffffff'), 'steppe': ('#a79a5c', '#c2b173', '#8b7650', '#77683f'), 'ice': ('#7ea3b2', '#a9c3cd', '#c9d8df', '#cfe0e8'), 'city': ('#77797c', '#8b8d8f', '#6f7174', '#8a8c8e')}
V3 = {'+x': (1, 0, 0), '-x': (-1, 0, 0), '+y': (0, 0, 1), '-y': (0, 0, -1), '+z': (0, -1, 0), '-z': (0, 1, 0)}      # glTF axes as Blender sees them


class Shot(cutaway.Cut):
    def __init__(self, o, R):
        super().__init__(o, R); [R.setdefault(k, {}) for k in ('holds', 'turns', 'tips')]; self.fps, self.n = R['fps'], R['frames']; self.dur = self.n / self.fps; self.rnd = np.random.default_rng(self.seed + 5); self.far = o.get('fog', 1.0)
        self.kind = o.get('ground', 'grass'); self.air = tuple(self.col(o.get('air', '#b9cde0'))); self.cast = o.get('cast') or []; self.wheels = {}

    # ------------------------------------------------------------ air
    def fog(self, m, dist=2600.0, most=.93, start=0.0):
        """things fade into the colour of the air with distance"""
        t = m.node_tree; out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); src = out.inputs[0].links[0].from_socket; N = t.nodes.new
        cam = N('ShaderNodeCameraData'); a = N('ShaderNodeMath'); a.operation = 'SUBTRACT'; a.inputs[1].default_value = start; t.links.new(cam.outputs['View Distance'], a.inputs[0]); mx0 = N('ShaderNodeMath'); mx0.operation = 'MAXIMUM'; mx0.inputs[1].default_value = 0; t.links.new(a.outputs[0], mx0.inputs[0])
        d = N('ShaderNodeMath'); d.operation = 'MULTIPLY'; d.inputs[1].default_value = -self.far / dist; t.links.new(mx0.outputs[0], d.inputs[0]); e = N('ShaderNodeMath'); e.operation = 'EXPONENT'; t.links.new(d.outputs[0], e.inputs[0])
        k = N('ShaderNodeMath'); k.operation = 'MULTIPLY_ADD'; k.inputs[1].default_value = -most; k.inputs[2].default_value = most; t.links.new(e.outputs[0], k.inputs[0]); em = N('ShaderNodeEmission'); em.inputs[0].default_value = (*self.air, 1)
        mx = N('ShaderNodeMixShader'); t.links.new(k.outputs[0], mx.inputs[0]); t.links.new(src, mx.inputs[1]); t.links.new(em.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs[0]); return m

    def soft(self, m, a=.12, b=.62, most=1.0):
        """see-through towards the outline: smoke and clouds without a hard edge"""
        t = m.node_tree; N, L = t.nodes.new, t.links.new; g = N('ShaderNodeNewGeometry'); d = N('ShaderNodeVectorMath'); d.operation = 'DOT_PRODUCT'; L(g.outputs['Normal'], d.inputs[0]); L(g.outputs['Incoming'], d.inputs[1]); ab = N('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; L(d.outputs['Value'], ab.inputs[0])
        r = N('ShaderNodeMapRange'); r.interpolation_type = 'SMOOTHSTEP'; L(ab.outputs[0], r.inputs[0]); r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[4].default_value = a, b, most; out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); src = out.inputs[0].links[0].from_socket
        tr, mx = N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'); L(r.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(src, mx.inputs[2]); L(mx.outputs[0], out.inputs[0]); bpy.context.scene.cycles.transparent_max_bounces = 14; return m

    def grain(self, m, scales=((.35, .3), (2.4, .3), (14, .28))):
        """fine patches in the colour of the ground, so that it is not one flat paint close up"""
        t = m.node_tree; b = t.nodes['Principled BSDF']; N, L = t.nodes.new, t.links.new; col = b.inputs['Base Color'].links[0].from_socket; g = N('ShaderNodeNewGeometry'); f = None
        for s, k in scales:
            z = N('ShaderNodeTexNoise'); z.inputs['Scale'].default_value = s; z.inputs['Detail'].default_value = 5; z.inputs['Roughness'].default_value = .65; L(g.outputs['Position'], z.inputs['Vector']); q = N('ShaderNodeMath'); q.operation = 'MULTIPLY_ADD'; L(z.outputs[0], q.inputs[0]); q.inputs[1].default_value = 4 * k; q.inputs[2].default_value = 1 - 2 * k
            if f: p = N('ShaderNodeMath'); p.operation = 'MULTIPLY'; L(f, p.inputs[0]); L(q.outputs[0], p.inputs[1]); f = p.outputs[0]
            else: f = q.outputs[0]
        v = N('ShaderNodeVectorMath'); v.operation = 'SCALE'; L(col, v.inputs[0]); L(f, v.inputs['Scale']); L(v.outputs[0], b.inputs['Base Color']); return m

    def icy(self, m):
        """frozen ground: smooth and shining where the ice lies bare, dull where snow was blown over it, pale cracks inside"""
        t = m.node_tree; b = t.nodes['Principled BSDF']; N, L = t.nodes.new, t.links.new; col = b.inputs['Base Color'].links[0].from_socket; g = N('ShaderNodeNewGeometry'); wob = N('ShaderNodeTexNoise'); wob.inputs['Scale'].default_value = .5; wob.inputs['Detail'].default_value = 4; L(g.outputs['Position'], wob.inputs['Vector'])
        add = N('ShaderNodeVectorMath'); add.operation = 'MULTIPLY_ADD'; L(wob.outputs['Color'], add.inputs[0]); add.inputs[1].default_value = (1.6, 1.6, 0); L(g.outputs['Position'], add.inputs[2])
        def rng(v, a, c, lo=0.0, hi=1.0): q = N('ShaderNodeMapRange'); q.interpolation_type = 'SMOOTHSTEP'; L(v, q.inputs[0]); q.inputs[1].default_value, q.inputs[2].default_value, q.inputs[3].default_value, q.inputs[4].default_value = a, c, lo, hi; return q.outputs[0]
        def mix(k, a, c):
            q = N('ShaderNodeMix'); q.data_type = 'RGBA'; L(k, q.inputs['Factor'])
            for s, v in (('A', a), ('B', c)):
                i = next(x for x in q.inputs if x.name == s and x.type == 'RGBA')
                if isinstance(v, tuple): i.default_value = v
                else: L(v, i)
            return next(x for x in q.outputs if x.type == 'RGBA')
        for scale, wide, k in ((.16, .005, .7), (.6, .007, .35)):
            vo = N('ShaderNodeTexVoronoi'); vo.feature = 'DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value = scale; L(add.outputs[0], vo.inputs['Vector']); col = mix(rng(vo.outputs['Distance'], wide, 0, 0, k), col, (.8, .88, .92, 1))
        dust = N('ShaderNodeTexNoise'); dust.inputs['Scale'].default_value = .22; dust.inputs['Detail'].default_value = 7; dust.inputs['Roughness'].default_value = .62; L(g.outputs['Position'], dust.inputs['Vector']); k = rng(dust.outputs[0], .44, .58)
        L(mix(k, col, (.84, .87, .9, 1)), b.inputs['Base Color']); r = N('ShaderNodeMapRange'); L(k, r.inputs[0]); r.inputs[3].default_value, r.inputs[4].default_value = .16, .85; L(r.outputs[0], b.inputs['Roughness']); b.inputs['Specular IOR Level'].default_value = .5; return m

    # ------------------------------------------------------------ land
    def grid(self, size, mid=0.0, n=380, power=2.4):
        """square net of points, close together in the middle"""
        u = np.linspace(-1, 1, n); s = np.sign(u) * (0.12 * np.abs(u) + 0.88 * np.abs(u) ** power) * size; X, Y = np.meshgrid(s, s); return X, Y + mid

    def land(self, size=6000, mid=0.0, road=6.0, hills=1.0, rough=.02, extra=None, colour=None):
        """ground with a flat strip of half width `road` along x = 0"""
        X, Y = self.grid(size, mid); kind = self.kind; c = [self.col(x) for x in GROUND.get(kind, GROUND['grass'])]; r = np.abs(X); flat = step(road, road * 5 + 40, r); big = 1400.0
        if kind == 'desert': Z = 26 * hills * ridge(X / 330, Y / 520, self.seed, 3) ** 2 * step(road * 1.5, 260, r) + 2.2 * np.maximum(0, fbm(X / 60, Y / 80, 5, 3)) * flat + 210 * hills * np.maximum(0, ridge(X / 1900, Y / 1900, 8, 5) - .62) * step(900, 2600, r)
        elif kind == 'ice':      # a plain with low waves of snow, blocks pushed up by the pressure, white mountains far away
            Z = 9 * hills * (fbm(X / 260, Y / 260, self.seed, 4) + .1) * step(road * 2, 300, r) + 5 * np.maximum(0, ridge(X / 46, Y / 70, self.seed + 9, 3) - .66) * step(road + 4, road + 40, r) * 3 + 520 * hills * np.maximum(0, ridge(X / big, Y / big, self.seed + 3, 6) - .55) * step(700, 2600, r)
        else: Z = 60 * hills * (fbm(X / 420, Y / 420, self.seed, 4) + .22) * step(road * 2, 420, r) + 620 * hills * np.maximum(0, ridge(X / big, Y / big, self.seed + 3, 6) - .55) * step(500, 2400, r)
        Z = np.maximum(Z, -2) * 1.0 + rough * 6 * fbm(X / 5, Y / 5, 3, 3) * step(road, road + 4, r)
        if extra is not None: Z = extra(X, Y, Z)
        gx, gy = np.gradient(Z, axis=1) / np.maximum(np.gradient(X, axis=1), 1e-6), np.gradient(Z, axis=0) / np.maximum(np.gradient(Y, axis=0), 1e-6); sl = np.hypot(gx, gy); k = lambda a: a[..., None]
        field = k(step(-.08, .1, fbm(X / 90, Y / 90, 12, 4))); C = c[0] * (1 - field) + c[1] * field; C = C * k(.8 + .45 * (fbm(X / 14, Y / 14, 31, 4) + .5))
        rock = k(step(.55, 1.0, sl) if kind != 'desert' else 0 * sl); C = C * (1 - rock) + c[2] * k(.7 + .6 * (fbm(X / 30, Y / 12, 9) + .5)) * rock
        if kind == 'grass': cap = k(step(190, 300, Z + 60 * fbm(X / 200, Y / 200, 4))); C = C * (1 - cap) + self.col('#eef2f6') * cap
        if colour is not None: C = colour(X, Y, Z, C)
        m = self.material('ground', rough=.95, bump=.35 if kind != 'ice' else .06, scale=.35 if kind != 'desert' else .8, spec=.08); ob = self.mesh('ground', np.stack([X, Y, Z], -1), self.quads(*X.shape), C, self.fog(self.icy(m) if kind == 'ice' else self.grain(m))); self.G = (X[0], Y[:, 0], Z); return ob

    def z(self, x, y):
        xs, ys, Z = self.G; i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2); j = np.clip(np.searchsorted(ys, y) - 1, 0, len(ys) - 2); u = np.clip((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1); v = np.clip((y - ys[j]) / (ys[j + 1] - ys[j]), 0, 1)
        return (Z[j, i] * (1 - u) + Z[j, i + 1] * u) * (1 - v) + (Z[j + 1, i] * (1 - u) + Z[j + 1, i + 1] * u) * v

    def trees(self, n, kinds, near, far, y0, y1, size=1.0, ok=None):
        """trees beside the way, denser in groups"""
        if self.kind == 'ice': return      # nothing grows there
        P = [self.R['tree'](f's_{k}{i}', k, 11 + i, None, False) for i, k in enumerate(kinds)]; c = 0
        for p in P:
            for m in p.data.materials:
                if m and not m.get('fogged'): self.fog(m); m['fogged'] = 1
        for _ in range(n * 12):
            if c >= n: break
            x = near + (far - near) * self.rnd.uniform(0, 1) ** 1.6; x *= self.rnd.choice([-1, 1]); y = self.rnd.uniform(y0, y1)
            if fbm(x / 70, y / 70, 17, 3) < .02 or (ok and not ok(x, y)): continue
            self.R['put'](P[c % len(P)], 'tree', (x, y, float(self.z(x, y)) - .15), float(self.rnd.uniform(0, 6.28)), float(self.rnd.uniform(.75, 1.3)) * size); c += 1

    def litter(self, near, far, y0, y1, n=700, tufts=True):
        """small things beside the way: tufts of grass, stones, low bushes"""
        if self.kind == 'ice': n //= 5
        dry = self.kind in ('desert', 'snow', 'ice'); m = self.fog(self.material('stone', rough=.95)); S = [self.ball('stone', m, q, .7) for q in range(3)]; c = self.col(GROUND[self.kind][2]) * .9
        for s in S: s.data.attributes['Col'].data.foreach_set('color', np.tile(np.append(c, 1).astype(np.float32), len(s.data.vertices)))
        P = [] if dry or not tufts else [self.R['tree'](f'g{q}', 'grass', 51 + q, None, False) for q in range(3)]
        for p in P:
            for k in p.data.materials:
                if k and not k.get('fogged'): self.fog(k); k['fogged'] = 1
        T = []
        for i in range(n):
            x = (near + (far - near) * self.rnd.uniform(0, 1) ** 1.8) * self.rnd.choice([-1, 1]); y = self.rnd.uniform(y0, y1); z = float(self.z(x, y)); a = float(self.rnd.uniform(0, 6.28))
            if P and i % 6: T.append((i % 3, x, y, z - .02, a, float(self.rnd.uniform(.7, 1.5))))
            else: self.R['put'](S[i % 3], 'pebble', (x, y, z), a, float(self.rnd.uniform(.04, .22) * (1.6 if i % 11 == 0 else 1)))
        if T:      # all tufts are one mesh: as hundreds of objects that lie over each other they took most of the time of a picture
            co, own, tone = [], np.random.default_rng(3).uniform(0, 1, len(T)), []
            for k, p in enumerate(P):
                v = np.empty(len(p.data.vertices) * 3); p.data.vertices.foreach_get('co', v); v = v.reshape(-1, 3); t = [(q[1:], w) for q, w in zip(T, own) if q[0] == k]; x, y, z, a, s = (np.array(q)[:, None] for q in zip(*(q for q, _ in t))); c, d = np.cos(a), np.sin(a)
                co.append(np.stack([x + s * (c * v[:, 0] - d * v[:, 1]), y + s * (d * v[:, 0] + c * v[:, 1]), z + s * v[:, 2]], -1).reshape(-1, 3)); tone.append(np.repeat([w for _, w in t], len(v)))
            co = np.concatenate(co).astype(np.float32); N = len(co); me = bpy.data.meshes.new('tufts'); me.vertices.add(N); me.vertices.foreach_set('co', co.ravel()); me.loops.add(N); me.loops.foreach_set('vertex_index', np.arange(N, dtype=np.int32)); me.polygons.add(N // 3); me.polygons.foreach_set('loop_start', np.arange(0, N, 3, dtype=np.int32)); me.update(calc_edges=True)
            me.attributes.new('tuft', 'FLOAT', 'POINT').data.foreach_set('value', np.concatenate(tone).astype(np.float32)); q = P[0].data.materials[1].copy(); me.materials.append(q); g = next(e for e in q.node_tree.nodes if e.type == 'OBJECT_INFO'); at = q.node_tree.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'tuft'      # every tuft keeps its own shade
            for e in list(g.outputs['Random'].links): q.node_tree.links.new(at.outputs['Fac'], e.to_socket)
            bpy.context.scene.collection.objects.link(bpy.data.objects.new('tufts', me))

    def strip(self, name, half, y0, y1, colour, z=.03, rough=.9, x=0.0):
        """a flat band along the way: road, track bed, path"""
        ys = np.arange(y0, y1, 4.0); xs = np.linspace(-half, half, 9); X, Y = np.meshgrid(xs, ys); C = self.col(colour) * (.82 + .36 * (fbm(X * 1.3, Y / 3, 3) + .5))[..., None]
        return self.mesh(name, np.stack([X + x, Y, np.full_like(X, z)], -1), self.quads(*X.shape), C, self.fog(self.grain(self.material(name, rough=rough, bump=.2, scale=3), ((.5, .12), (6, .14), (40, .16)))))

    def blocks(self, name, boxes, colour, rough=.8, emit=0.0):
        """many boxes as one object: (x, y, z, sx, sy, sz) with z = underside"""
        V, F, C = [], [], []; col = self.col(colour)
        for i, (x, y, z, sx, sy, sz) in enumerate(boxes):
            b = len(V); V += [(x + a * sx / 2, y + c * sy / 2, z + d * sz) for a in (-1, 1) for c in (-1, 1) for d in (0, 1)]; F += [tuple(b + j for j in f) for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]; C += [col * (.85 + .3 * ((i * 37) % 10) / 10)] * 8
        return self.mesh(name, V, F, np.array(C), self.fog(self.material(name, rough=rough, emit=emit)), smooth=False)

    # ------------------------------------------------------------ sea
    def sea(self, size=7000, mid=0.0, wave=1.0, length=60.0, colours=('#0b3a5c', '#1f7a94', '#d7ecef'), wake=None, wakelen=1.0, foam=1.0, shore=None):
        """moving waves; wake = the object that leaves a trail, wakelen = its length; shore(x, y) = share of shallow water 0..1"""
        X, Y = self.grid(size, mid, 430, 2.7); C = np.zeros((*X.shape, 3)); C[..., 0] = shore(X, Y) if shore else 0
        m = bpy.data.materials.new('sea'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes.new, t.links.new; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .16; b.inputs['IOR'].default_value = 1.33
        try: b.inputs['Specular IOR Level'].default_value = .32
        except Exception: pass
        def ma(op, a, c=None, d=None, clamp=False):
            q = N('ShaderNodeMath'); q.operation = op; q.use_clamp = clamp
            for i, v in enumerate((a, c, d)):
                if v is None: continue
                if isinstance(v, (int, float)): q.inputs[i].default_value = v
                else: L(v, q.inputs[i])
            return q.outputs[0]
        def rng(v, a, c): q = N('ShaderNodeMapRange'); q.interpolation_type = 'SMOOTHSTEP'; L(v, q.inputs[0]); q.inputs[1].default_value = a; q.inputs[2].default_value = c; return q.outputs[0]
        def mix(k, a, c):
            q = N('ShaderNodeMix'); q.data_type = 'RGBA'; L(k, q.inputs['Factor'])
            for s, v in (('A', a), ('B', c)):
                sock = next(i for i in q.inputs if i.name == s and i.type == 'RGBA')
                if isinstance(v, tuple): sock.default_value = v
                else: L(v, sock)
            return next(o for o in q.outputs if o.type == 'RGBA')
        c4 = lambda h: (*self.col(h), 1.0); geo = N('ShaderNodeNewGeometry'); sp = N('ShaderNodeSeparateXYZ'); L(geo.outputs['Position'], sp.inputs[0]); at = N('ShaderNodeVertexColor'); at.layer_name = 'Col'; sh = N('ShaderNodeSeparateColor'); L(at.outputs['Color'], sh.inputs[0])
        nz = N('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 7 / length; nz.inputs['Detail'].default_value = 5; L(geo.outputs['Position'], nz.inputs['Vector']); fine = N('ShaderNodeTexNoise'); fine.noise_dimensions = '4D'; fine.inputs['Scale'].default_value = 40 / length; fine.inputs['Detail'].default_value = 4; L(geo.outputs['Position'], fine.inputs['Vector'])
        W = fine.inputs['W']; W.default_value = 0; W.keyframe_insert('default_value', frame=1); W.default_value = self.dur * .8; W.keyframe_insert('default_value', frame=self.n); linear(t)
        bump = N('ShaderNodeBump'); bump.inputs['Strength'].default_value = .45; bump.inputs['Distance'].default_value = length / 90; L(fine.outputs[0], bump.inputs['Height']); L(bump.outputs[0], b.inputs['Normal'])
        crest = rng(sp.outputs['Z'], -.35 * wave, .95 * wave); c = mix(crest, c4(colours[0]), c4(colours[1])); c = mix(sh.outputs['Red'], c, c4('#4fd0c4'))
        white = ma('MULTIPLY', rng(sp.outputs['Z'], .62 * wave, 1.35 * wave), rng(nz.outputs[0], .5, .68)); white = ma('MULTIPLY', white, foam)
        surf = ma('MULTIPLY', rng(sh.outputs['Red'], .82, .97), rng(nz.outputs[0], .38, .56)); white = ma('MAXIMUM', white, surf)
        if wake is not None:
            tc = N('ShaderNodeTexCoord'); tc.object = wake; s2 = N('ShaderNodeSeparateXYZ'); L(tc.outputs['Object'], s2.inputs[0]); K = wakelen; back = ma('MULTIPLY', s2.outputs['Y'], -1 / K); ax = ma('ABSOLUTE', ma('MULTIPLY', s2.outputs['X'], 1 / K))
            wide = ma('MULTIPLY_ADD', ma('ADD', back, .45), .2, .02); arm = ma('SUBTRACT', 1.0, rng(ma('ABSOLUTE', ma('SUBTRACT', ax, wide)), .0, .085)); on = ma('MULTIPLY', rng(back, -.47, -.4), ma('SUBTRACT', 1.0, rng(back, -.1, 2.6)))
            mid_ = ma('MULTIPLY', ma('SUBTRACT', 1.0, rng(ax, .05, .13)), ma('MULTIPLY', rng(back, .4, .56), ma('SUBTRACT', 1.0, rng(back, .5, 3.4)))); w = ma('MULTIPLY', ma('MAXIMUM', ma('MULTIPLY', arm, on), ma('MULTIPLY', mid_, 1.25)), rng(fine.outputs[0], .36, .66)); white = ma('MAXIMUM', white, w)
        c = mix(white, c, c4(colours[2])); L(c, b.inputs['Base Color']); r = ma('MULTIPLY_ADD', white, .6, .16); L(r, b.inputs['Roughness'])
        ob = self.mesh('sea', np.stack([X, Y, np.zeros_like(X)], -1), self.quads(*X.shape), C, self.fog(m, 3000, .97)); o = ob.modifiers.new('waves', 'OCEAN'); o.geometry_mode = 'DISPLACE'; o.resolution = 13; o.spatial_size = max(8, int(length * 3)); o.size = 1; o.wave_scale = wave; o.wave_scale_min = .02; o.choppiness = 1.1; o.wind_velocity = 4 + 1.6 * math.sqrt(length); o.wave_alignment = .35; o.random_seed = self.seed; o.damping = .35
        o.time = 1; o.keyframe_insert('time', frame=1); o.time = 1 + self.dur * (1.3 if wave < 3 else 1.7); o.keyframe_insert('time', frame=self.n); linear(ob); return ob

    # ------------------------------------------------------------ actors
    def actor(self, name, c, size, i=0, phase=0.0, rate=1.0):
        """a model on its own handle: looks along +Y, stands on z = 0, `size` metres long (people: tall)"""
        before = set(bpy.data.objects); acts0 = set(bpy.data.actions); bpy.ops.import_scene.gltf(filepath=c['file']); new = [x for x in bpy.data.objects if x not in before]; acts = [x for x in bpy.data.actions if x not in acts0]
        for x in new:
            if x.animation_data:
                for tr in list(x.animation_data.nla_tracks): x.animation_data.nla_tracks.remove(tr)
        f, u = Vector(V3[c.get('front', '+z')]), Vector(V3[c.get('up', '+y')]); s = f.cross(u); turn = Matrix((s, f, u)).to_4x4()      # their front -> +Y, their up -> +Z
        root = bpy.data.objects.new(name, None); body = bpy.data.objects.new(name + '_body', None)
        for x in (root, body): bpy.context.scene.collection.objects.link(x)
        body.parent = root; hold = bpy.data.objects.new(name + '_turn', None); bpy.context.scene.collection.objects.link(hold); hold.parent = body; hold.matrix_local = turn
        for x in new:
            if x.parent is None: x.parent = hold
        arm = next((x for x in new if x.type == 'ARMATURE'), None)
        if arm:
            if arm.animation_data: arm.animation_data.action = None
            for b in arm.pose.bones: b.matrix_basis.identity()
            for x in new:
                if x.type == 'MESH' and not any(q.type == 'ARMATURE' for q in x.modifiers) and x.parent in (None, hold): x.hide_render = True
        bpy.context.view_layer.update(); lo, hi = self.R['bbox'](new); d = hi - lo; k = size / max(1e-6, d.z if c.get('tall') else max(d)); body.scale = (k,) * 3; body.location = (-(lo.x + hi.x) / 2 * k, -(lo.y + hi.y) / 2 * k, -lo.z * k - c.get('ground', 0) * d.z * k)
        for m in {s_.material for x in new if x.type == 'MESH' for s_ in x.material_slots if s_.material}:
            try: self.fog(m)
            except Exception: pass
        if c.get('tint'):      # another shirt for the second built-in person
            for m in {s_.material for x in new if x.type == 'MESH' for s_ in x.material_slots if s_.material}:
                b = m.node_tree.nodes.get('Principled BSDF'); q = b.inputs['Base Color'] if b else None
                if q and not q.is_linked and q.default_value[0] > .4 and q.default_value[0] > 4 * max(q.default_value[1:3]): q.default_value = (*self.col(c['tint']), 1)
        if c.get('tall'): self.skin(new, i)
        head = next((x for x in new if x.name.startswith('Head')), None)
        if c.get('hair') and head:
            hm = self.material('hair', rough=.7); h = self.ball('hair', hm, 0, .08); h.data.attributes['Col'].data.foreach_set('color', np.tile(np.append(self.col('#4a2a17'), 1).astype(np.float32), len(h.data.vertices))); lo2, hi2 = self.R['bbox']([x for x in head.children_recursive if x.type == 'MESH'] or [head]); w = hi2 - lo2
            h.matrix_world = Matrix.LocRotScale(Vector(((lo2.x + hi2.x) / 2, (lo2.y + hi2.y) / 2, lo2.z + w.z * .34)) - (root.matrix_world.to_3x3() @ Vector((0, 1, 0))) * w.z * .3, None, Vector((w.z * .4, w.z * .3, w.z * .62))); bpy.context.view_layer.update(); mw = h.matrix_world.copy(); h.parent = head; h.matrix_world = mw
        root['height'] = d.z * k; root['k'] = k; root['box'] = [d.x * k, d.y * k, d.z * k]; self.loop(root, new, acts, phase, rate); root.rotation_mode = 'XYZ'; return root, new, acts

    def skin(self, new, i):
        """some packs come with coal-grey faces and hands (the skin colour was lost in the file): give them a real one"""
        from collections import Counter
        seen = {'head': Counter(), 'hand': Counter()}; img = None
        for x in new:
            if x.type != 'MESH' or not x.vertex_groups or not x.data.uv_layers: continue
            im = next((n.image for s in x.material_slots if s.material and s.material.node_tree for n in s.material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and max(n.image.size) <= 64), None)
            if not im: continue
            img = im; W, H = im.size; px = np.array(im.pixels[:]).reshape(H, W, 4); gn = {g.index: g.name.lower() for g in x.vertex_groups}; uv = x.data.uv_layers[0].data
            for l in x.data.loops:
                g = max(x.data.vertices[l.vertex_index].groups, key=lambda q: q.weight, default=None); n = gn.get(g.group, '') if g else ''; k = 'head' if 'head' in n else 'hand' if any(w in n for w in ('fist', 'hand', 'palm', 'lowerarm', 'forearm')) else None
                if k: u = uv[l.index].uv; seen[k][tuple(np.round(px[int(u.y % 1 * H) % H, int(u.x % 1 * W) % W, :3] * 16).astype(int))] += 1
        if img is None or not seen['hand'] or not seen['head']: return
        dark = [c for c, n in seen['hand'].most_common(3) if seen['head'][c] and max(c) <= 3 and max(c) - min(c) <= 1]
        if not dark: return
        tone = [(.86, .62, .47), (.62, .40, .27), (.78, .54, .38), (.45, .28, .19)][i % 4]; q = np.round(px[..., :3] * 16).astype(int)
        for c in dark: px[np.all(q == np.array(c), -1), :3] = tone
        total = sum(seen['head'].values())      # white eyes and brows on a coal-grey face: turned round as well
        for c, n in seen['head'].items():
            if min(c) >= 10 and n < total * .14: px[np.all(q == np.array(c), -1), :3] = (.06, .035, .025)
        img.pixels = px.ravel().tolist(); img.update()

    def loop(self, root, objs, acts, phase, rate):
        """the file's own movement of loose parts (rotors, wheels, legs) again and again"""
        for x in objs:
            ad = x.animation_data
            if not ad or not ad.action or x.type == 'ARMATURE': continue
            if x.name.startswith('wheel ') and 'radius' in x:      # cut out by npm run get: rolls as far as the car drives, stands when it stands
                ad.action = None; x.rotation_mode = 'QUATERNION'; self.wheels.setdefault(root.name, []).append(x); continue
            act, slot = ad.action, getattr(ad, 'action_slot', None); ad.action = None; tr = ad.nla_tracks.new(); st = tr.strips.new(act.name, 1, act)
            if slot is not None:
                try: st.action_slot = slot
                except Exception: pass
            L = max(.05, act.frame_range[1] - act.frame_range[0]) * self.fps / bpy.context.scene.render.fps; st.scale = 1 / rate; st.repeat = (self.n + 90) / L * rate + 2; st.frame_start = 1 - 40 - phase * L

    def move(self, root, at, name=None, every=1):
        """at(t) -> (x, y, z, heading, pitch, roll) in metres and radians"""
        keep = self.R['follow'].setdefault(name, {}) if name else None; turns = self.R['turns'].setdefault(name, {}) if name else None
        if name and root.get('box'): w, l, tall = root['box']; self.R['holds'][name] = {'center': (0, 0, tall / 2), 'top': (0, 0, tall), 'left': (-w / 2, 0, tall * .4), 'right': (w / 2, 0, tall * .4), 'front': (0, l / 2, tall * .4), 'back': (0, -l / 2, tall * .4), 'bottom': (0, 0, 0)}      # words can hold on to these
        wheels, far, last = self.wheels.get(root.name, []), 0.0, None
        for f in range(1, self.n + 1, every):
            x, y, z, h, p, r = at((f - 1) / self.fps); root.location = (x, y, z); root.rotation_euler = (p, r, h); root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_euler', frame=f)
            if keep is not None: keep[f] = Vector((x, y, z)); turns[f] = h
            if wheels:
                far += (last[1] - y) * -math.cos(h) + (last[0] - x) * math.sin(h) if last else 0; last = (x, y)
                for w in wheels: a = far / (w['radius'] * root['k']) / 2; w.rotation_quaternion = (math.cos(a), math.sin(a), 0, 0); w.keyframe_insert('rotation_quaternion', frame=f)
        linear(root); [linear(w) for w in wheels]

    def person(self, name, c, x, y, heading, action, phase=0.0, size=1.75, speech=None, speed=0.0, i=0):
        root, new, acts = self.actor(name, dict(c, tall=True), size, i); root.location = (x, y, 0); root.rotation_euler = (0, 0, heading); bpy.context.view_layer.update(); p = poses.Person(root, new); root['legs'] = p.thigh / .4
        if speech is not None: poses.mouth(p, speech, self.fps, self.n)
        if p.ok and p.rich: p.play_rich(action if isinstance(action, list) else [(0, action)], self.fps, self.n, self.dur, v=speed, seed=phase, speech=speech, ground=(lambda at, t: float(self.z(at.x, at.y + speed * t) - self.z(x, y + speed * t))) if getattr(self, 'G', None) is not None else None)
        elif p.ok: p.play(action, self.fps, self.n, self.dur, every=2 if action in ('walk', 'run', 'march') or isinstance(action, list) else 3, seed=phase, speech=speech)
        else: self.R['log'](f'{c.get("file")}: no arms and legs found, stands still')
        if speed: self.move(root, lambda t: (x, y + speed * t, float(self.z(x, y + speed * t)), heading, 0, 0), name)
        else: self.R['follow'][name] = {1: Vector((x, y, 0))}
        return root

    def size(self, usual, i=0): return float(self.c(i).get('lengthM') or usual)
    def c(self, i=0): return self.cast[i % len(self.cast)]
    def pace(self): return math.sqrt(min(1, self.size(1.75) / 1.75)) if 'person-' in os.path.basename(self.c().get('file') or '') else 1      # children are slower
    def way(self, speed, extra=600): return speed * self.dur / 2, -extra, speed * self.dur + extra

    # ------------------------------------------------------------ the shots
    def plane(self):
        over = self.o.get('over', 'clouds'); v = 95.0; mid = v * self.dur / 2
        if over == 'land': self.land(30000, mid, road=1, hills=1.5); bpy.data.objects['ground'].location.z = -2600; self.farther('ground', 14000)
        else: self.sea(30000, mid, wave=2, length=300, colours=('#0b3f66', '#2a7fa4', '#dcecf2')); bpy.data.objects['sea'].location.z = -2600; self.farther('sea', 14000)
        root, *_ = self.actor('hero', self.c(), self.size(60)); self.move(root, lambda t: (24 * math.sin(t * .55), v * t, 5 * math.sin(t * .8), -.13 * math.cos(t * .55), .035 * math.cos(t * .8), .19 * math.sin(t * .55 + .3)), 'hero')
        P = self.puffs()
        for q in range(46 if over == 'clouds' else 20):
            side = self.rnd.choice([-1, 1]); X = side * (170 + 2600 * self.rnd.uniform(0, 1) ** 1.7); Y = self.rnd.uniform(-900, v * self.dur + 4600); Z = -260 - 260 * self.rnd.uniform(0, 1) - .05 * abs(X); s = 90 + 150 * self.rnd.uniform(0, 1)
            for j in range(5): self.R['put'](P[(q + j) % 4], 'cloud', (X + self.rnd.normal() * s * .95, Y + self.rnd.normal() * s * .95, Z + self.rnd.uniform(-.1, .16) * s), float(self.rnd.uniform(0, 6.28)), s * float(self.rnd.uniform(.5, 1.05)))

    def puffs(self):
        """four clouds to copy"""
        m = self.material('cloud', rough=1, spec=0); b = m.node_tree.nodes['Principled BSDF']; b.inputs['Emission Color'].default_value = (.75, .85, 1, 1); b.inputs['Emission Strength'].default_value = .22; self.fog(m, 5200); self.soft(m, .1, .7); P = []
        for q in range(4):
            u = np.linspace(0, math.pi, 28); w = np.linspace(0, 2 * math.pi, 44); U, W = np.meshgrid(u, w); x, y, z = np.sin(U) * np.cos(W), np.sin(U) * np.sin(W), np.cos(U); r = 1 + .55 * fbm(x * 2.2 + q * 9 + 20, y * 2.2 + z * 1.9 + 20, 6 + q, 5) + .28 * np.abs(fbm(x * 5 + 30, y * 5 + z * 4 + 30, 9 + q, 4)); ob = self.mesh('puff', np.stack([x * r, y * r, np.maximum(z * r, -.32) * .62], -1), self.quads(*U.shape), np.ones((U.size, 3)) * .93, m); ob.location.z = -99999; P.append(ob)
        return P

    def farther(self, name, dist):
        for s in bpy.data.objects[name].material_slots:
            for n in s.material.node_tree.nodes:
                if n.type == 'MATH' and n.operation == 'MULTIPLY' and n.inputs[1].default_value < 0 and not n.inputs[1].is_linked and abs(n.inputs[1].default_value) < .01 and n.inputs[0].is_linked and n.outputs[0].links and n.outputs[0].links[0].to_node.type == 'MATH' and n.outputs[0].links[0].to_node.operation == 'EXPONENT': n.inputs[1].default_value = -self.far / dist

    def isle(self, cx, cy, R, high, kinds=('palm', 'broad', 'palm'), trees=380, colours=('#ecd9a6', '#4c7f38', '#2f5e2c', '#7c7364')):
        """a small island with a beach and woods; gives back the shallow-water function for the sea"""
        n = 300; a = np.linspace(-1.5, 1.5, n) * R; X, Y = np.meshgrid(a, a); d = np.hypot(X * .85, Y) / R + .34 * fbm(X / R * 1.7 + 5, Y / R * 1.7 + 5, self.seed + 2, 4); Z = np.where(d < 1, high * np.maximum(0, 1 - d) ** 1.35 * (.55 + 1.15 * ridge(X / R * 2.1 + 3, Y / R * 2.1, self.seed, 5)) + 2.2 * step(1.0, .93, d), -9 * (d - 1) * 3)
        gx, gy = np.gradient(Z, a, axis=1), np.gradient(Z, a, axis=0); sl = np.hypot(gx, gy); k = lambda q: q[..., None]; sand, green, dark, rock = (self.col(h) for h in colours); g = k(step(-.12, .14, fbm(X / 26, Y / 26, 8, 4))); C = green * (1 - g) + dark * g; r = k(step(.75, 1.25, sl)); C = C * (1 - r) + rock * r; b = k(step(4.2, 2.6, Z)); C = C * (1 - b) + sand * b; C = C * k(.82 + .36 * (fbm(X / 9, Y / 9, 4) + .5))
        ob = self.mesh('isle', np.stack([X + cx, Y + cy, Z], -1), self.quads(n, n), C, self.fog(self.material('isle', rough=.95, bump=.5, scale=.5, spec=.05))); self.G = (a + cx, a + cy, Z)
        ps = [self.R['tree'](f'i_{q}{i}', q, 21 + i, None, False) for i, q in enumerate(kinds)]; c = 0
        for _ in range(trees * 14):
            if c >= trees: break
            x, y = self.rnd.uniform(-1.2, 1.2, 2) * R; z = float(self.z(x + cx, y + cy)); i = min(n - 1, int((x / R + 1.5) / 3 * n)); j = min(n - 1, int((y / R + 1.5) / 3 * n))
            if z < 3 or sl[j, i] > .9: continue
            self.R['put'](ps[c % len(ps)], 'tree', (x + cx, y + cy, z - .2), float(self.rnd.uniform(0, 6.28)), float(self.rnd.uniform(.8, 1.4))); c += 1
        def shore(x, y):
            u, v = np.clip((x - cx) / R, -1.5, 1.5), np.clip((y - cy) / R, -1.5, 1.5); q = np.hypot(u * .85, v) + .34 * fbm(u * 1.7 + 5, v * 1.7 + 5, self.seed + 2, 4); return step(1.42, 1.0, q)
        return shore

    def helicopter(self):
        """over a green island, polar ice, dunes, the open sea, a city or mountains ("place")"""
        v = 17.0; mid = v * self.dur / 2; where = self.o.get('place', 'island'); high = 48.0
        if where == 'arctic':
            shore = self.isle(26, v * self.dur + 105, 105, 74, ('conifer',), 0, ('#dfe9f0', '#f6fafc', '#e3edf4', '#5d626b')); self.sea(6000, v * self.dur * .7, wave=.35, length=30, colours=('#0b2f45', '#1d5a72', '#dfeaf0'), shore=lambda x, y: shore(x, y) * .55, foam=.3); self.floes(v * self.dur)
        elif where == 'sea': self.sea(7000, mid, wave=2.2, length=70, colours=('#0b3a5c', '#1f7a94', '#e2eff2')); high = 30.0
        elif where == 'desert': self.kind = 'desert'; self.land(7000, mid, road=1, hills=1.3)
        elif where == 'mountain':
            self.kind = 'grass'; peaks = lambda X, Y, Z: Z * .35 + 520 * ridge(X / 760, Y / 760, self.seed + 3, 6) ** 1.7 * step(55, 520, np.abs(X + 30 * np.sin(Y / 160))); self.land(7000, mid, road=14, hills=1, extra=peaks); self.trees(420, ['conifer', 'conifer', 'broad'], 16, 230, -160, v * self.dur + 620, 1.1); high = 62.0
        elif where == 'city': self.city(v)
        else: shore = self.isle(26, v * self.dur + 105, 105, 62); self.sea(6000, v * self.dur * .7, wave=.7, length=36, colours=('#0d5876', '#2a9bb0', '#eaf6f4'), shore=shore)
        root, *_ = self.actor('hero', self.c(), self.size(14)); self.move(root, lambda t: (3 * math.sin(t * .7), v * t, high + 1.6 * math.sin(t * .9), .05 * math.sin(t * .6), -.13, .06 * math.sin(t * .7)), 'hero')

    def build(self):
        import build; build.Build(self.o, self.R).run()

    def wall(self):
        import wall; wall.build(self)

    def floes(self, way, ok=None):
        """drifting ice: flat broken plates, large and small"""
        V, F, C = [], [], []; white, side = self.col('#f2f7fa'), self.col('#8fc6dc')
        for q in range(620):
            R = float(2.2 + 26 * self.rnd.uniform(0, 1) ** 4); x, y = self.rnd.normal(0, 170), self.rnd.uniform(-260, way + 700); n = int(self.rnd.integers(6, 11))
            if ok and not ok(x, y, R): continue
            a = (np.arange(n) + self.rnd.uniform(-.28, .28, n)) / n * 6.283; p = [(x + R * math.cos(w) * self.rnd.uniform(.85, 1.1), y + R * math.sin(w) * self.rnd.uniform(.85, 1.1)) for w in a]; b = len(V); h = .5 + R * .03
            V += [(*u, h) for u in p] + [(*u, -.8) for u in p]; C += [white * self.rnd.uniform(.9, 1.0)] * n + [side] * n; F += [tuple(range(b, b + n))] + [(b + i, b + n + i, b + n + (i + 1) % n, b + (i + 1) % n) for i in range(n)]
        self.mesh('floes', V, F, np.array(C), self.fog(self.material('floes', rough=.7, bump=.4, scale=.6)), smooth=False)

    def city(self, v):
        """blocks of houses along an avenue"""
        self.kind = 'city'; mid, y0, y1 = self.way(v, 900); self.land(6000, mid, road=2000, hills=0); self.strip('road', 9, y0, y1, '#3f4246', .05); self.blocks('lines', [(0, y, .07, .25, 4, .012) for y in np.arange(-260, v * self.dur + 800, 11.0)], '#e9e9e2'); sets = {}
        for ix in range(-13, 14):
            for iy in range(int((v * self.dur + 1000) // 46) + 5):
                x, y = ix * 46 + (23 if ix >= 0 else -23) * 1.0, iy * 46 - 180
                if ix == 0 and iy % 9 == 8: continue
                near = abs(x) < 60; h = float(self.rnd.uniform(9, 26) if near else self.rnd.uniform(10, 40) + 95 * max(0, self.rnd.uniform(-1.4, 1)) ** 2); w, d = self.rnd.uniform(22, 32), self.rnd.uniform(22, 32); c = int(self.rnd.integers(0, 5)); sets.setdefault(c, []).append((x, y, 0, w, d, h)); sets.setdefault(9, []).append((x + w * .15, y + d * .1, h, w * .3, d * .3, 3))
        for c, b in sets.items():
            ob = self.blocks(f'houses{c}', b, {0: '#b9b2a6', 1: '#9aa3ab', 2: '#c9bfae', 3: '#8e8279', 4: '#a9b4bd', 9: '#70767c'}[c])
            if c != 9: self.windows(ob.data.materials[0])
        self.trees(260, ['broad', 'broad'], 11, 17, -200, v * self.dur + 640, .7)

    def windows(self, m):
        """rows of dark windows on every wall"""
        t = m.node_tree; N, L = t.nodes.new, t.links.new; b = t.nodes['Principled BSDF']; col = b.inputs['Base Color'].links[0].from_socket; g = N('ShaderNodeNewGeometry'); p, n = N('ShaderNodeSeparateXYZ'), N('ShaderNodeSeparateXYZ'); L(g.outputs['Position'], p.inputs[0]); L(g.outputs['Normal'], n.inputs[0])
        def ma(op, a, c=0.0):
            q = N('ShaderNodeMath'); q.operation = op
            for i, v in enumerate((a, c)): (setattr(q.inputs[i], 'default_value', v) if isinstance(v, (int, float)) else L(v, q.inputs[i]))
            return q.outputs[0]
        up = ma('GREATER_THAN', ma('FRACT', ma('DIVIDE', p.outputs[2], 3.3)), .42); side = ma('GREATER_THAN', ma('FRACT', ma('DIVIDE', ma('ADD', p.outputs[0], p.outputs[1]), 2.7)), .38); k = ma('MULTIPLY', ma('MULTIPLY', up, side), ma('LESS_THAN', ma('ABSOLUTE', n.outputs[2]), .5))
        x = N('ShaderNodeMix'); x.data_type = 'RGBA'; L(k, x.inputs['Factor']); a, c = [i for i in x.inputs if i.type == 'RGBA']; L(col, a); c.default_value = (.035, .06, .09, 1); L(next(o for o in x.outputs if o.type == 'RGBA'), b.inputs['Base Color'])

    # ------------------------------------------------------------ a laser runs over a thing and leaves a hologram
    def scan(self):
        """a model (or "model": "iceberg", "island") in a dark room; a sheet of laser light climbs and turns it into a glowing net, then sweeps on"""
        c = self.col(self.o.get('color', '#38e1ff')); what = self.o.get('what'); size = float(self.o.get('size') or 60) if what else self.size(60); old = set(bpy.data.materials)
        if what: self.lump(0, 0, size * .5, size * .36, size * (.27 if what == 'iceberg' else .14), what)
        else:
            root, new, _ = self.actor('body', dict(self.c()), size); bpy.context.view_layer.update()
        obs = [x for x in bpy.data.objects if x.type == 'MESH' and not x.hide_render and any(s_.material and s_.material not in old for s_ in x.material_slots)]; lo, hi = self.R['bbox'](obs); H = max(.1, hi.z - lo.z); wide = max(hi.x - lo.x, hi.y - lo.y); self.R['follow']['hero'] = {1: Vector((0, 0, lo.z + H * .42))}
        val = bpy.data.objects.new('laser', None); bpy.context.scene.collection.objects.link(val); up = lo.z - H * .06; top = lo.z + H * 1.06; F = lambda k: 1 + int(k * (self.n - 1)); n = max(1, int(self.o.get('sweeps', 2)))
        keys = [(0, up), (.10, up)] + [(.10 + .85 * (i + 1) / n, top if i % 2 == 0 else up) for i in range(n)]      # the light itself
        for k, z in keys: val.location.z = z; val.keyframe_insert('location', frame=F(k))
        first = [(0, up), (.10, up), (.10 + .85 / n, top + H)]; g = max(H, wide * .5) / 16
        def holo(m):
            t = m.node_tree; N, L = t.nodes.new, t.links.new; out = next(q for q in t.nodes if q.type == 'OUTPUT_MATERIAL'); src = out.inputs[0].links[0].from_socket; geo = N('ShaderNodeNewGeometry'); p, nn = N('ShaderNodeSeparateXYZ'), N('ShaderNodeSeparateXYZ'); L(geo.outputs['Position'], p.inputs[0]); L(geo.outputs['Normal'], nn.inputs[0])
            def ma(op, a, b=0.0, clamp=False):
                q = N('ShaderNodeMath'); q.operation = op; q.use_clamp = clamp
                for i, v in enumerate((a, b)): (setattr(q.inputs[i], 'default_value', float(v)) if isinstance(v, (int, float)) else L(v, q.inputs[i]))
                return q.outputs[0]
            def level(K): q = N('ShaderNodeValue'); [(setattr(q.outputs[0], 'default_value', z), q.outputs[0].keyframe_insert('default_value', frame=F(k))) for k, z in K]; return q.outputs[0]
            line = None
            for i in range(3):
                d = ma('ABSOLUTE', ma('SUBTRACT', ma('FRACT', ma('DIVIDE', p.outputs[i], g)), .5)); l = ma('MULTIPLY', ma('GREATER_THAN', d, .5 - .055), ma('LESS_THAN', ma('ABSOLUTE', nn.outputs[i]), .93)); line = l if line is None else ma('MAXIMUM', line, l)
            band = ma('POWER', 2.718, ma('MULTIPLY', ma('ABSOLUTE', ma('SUBTRACT', p.outputs[2], level(keys))), -1 / (H * .022))); on = ma('LESS_THAN', p.outputs[2], level(first)); fr = N('ShaderNodeLayerWeight'); fr.inputs[0].default_value = .35
            glow = ma('ADD', ma('MULTIPLY', line, 1.5), ma('MULTIPLY', fr.outputs['Facing'], .55)); em = N('ShaderNodeEmission'); em.inputs[0].default_value = (*c, 1); L(ma('ADD', glow, .05), em.inputs[1]); tr = N('ShaderNodeBsdfTransparent'); a = N('ShaderNodeMixShader'); L(ma('ADD', ma('MULTIPLY', line, .6), .38, True), a.inputs[0]); L(tr.outputs[0], a.inputs[1]); L(em.outputs[0], a.inputs[2])
            x = N('ShaderNodeMixShader'); L(on, x.inputs[0]); L(src, x.inputs[1]); L(a.outputs[0], x.inputs[2]); hot = N('ShaderNodeEmission'); hot.inputs[0].default_value = (*(c * .5 + .5), 1); L(ma('MULTIPLY', band, 5), hot.inputs[1]); ad = N('ShaderNodeAddShader'); L(x.outputs[0], ad.inputs[0]); L(hot.outputs[0], ad.inputs[1]); L(ad.outputs[0], out.inputs[0]); linear(t)
        for m in {s_.material for x in obs for s_ in x.material_slots if s_.material and s_.material not in old}: holo(m)
        bpy.context.scene.cycles.transparent_max_bounces = 12
        m = bpy.data.materials.new('sheet'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes.new, t.links.new; e, tr, mx = N('ShaderNodeEmission'), N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'); e.inputs[0].default_value = (*c, 1); e.inputs[1].default_value = 1.1; mx.inputs[0].default_value = .13; L(tr.outputs[0], mx.inputs[1]); L(e.outputs[0], mx.inputs[2]); L(mx.outputs[0], t.nodes['Material Output'].inputs[0]); W = wide * .72
        sheet = self.mesh('sheet', [(-W, -W, 0), (W, -W, 0), (W, W, 0), (-W, W, 0)], [(0, 1, 2, 3)], np.ones((4, 3)), m, smooth=False); sheet.parent = val; sheet.visible_shadow = False; edge = self.tube([(-W, -W, 0), (W, -W, 0), (W, W, 0), (-W, W, 0)], wide * .0022, c, closed=True, emit=4); edge.parent = val; linear(val)
        z0 = lo.z - H * .10; q = wide * 4; k = np.arange(-24, 25) * (q / 24); dim = c * .30; [self.tube([(-q, y, z0), (q, y, z0)], wide * .0013, dim, emit=.9, sides=4) for y in k]; [self.tube([(x, -q, z0), (x, q, z0)], wide * .0013, dim, emit=.9, sides=4) for x in k]; self.mesh('floor', [(-q * 3, -q * 3, z0 - .02 * H), (q * 3, -q * 3, z0 - .02 * H), (q * 3, q * 3, z0 - .02 * H), (-q * 3, q * 3, z0 - .02 * H)], [(0, 1, 2, 3)], np.repeat(self.col('#071019')[None], 4, 0), self.material('floor', rough=.35), smooth=False)

    def lump(self, cx, cy, A, B, high, what='island'):
        """a small island of dirt, or a berg, from its real half sizes in metres; stands in the sea at z = 0"""
        nx, ny = 260, 260; u = np.linspace(-1.35, 1.35, nx); X, Y = np.meshgrid(u, u); w = np.arctan2(Y, X); r = (np.abs(X) ** 2.4 + np.abs(Y) ** 2.4) ** (1 / 2.4) * (1 + .08 * np.sin(w * 3 + self.seed) + .06 * np.sin(w * 5 + 2) + .16 * fbm(X * 3 + 9, Y * 3, self.seed + 2)) / .97; berg = what == 'iceberg'
        Z = high * (.55 + .9 * (fbm(X * 2.2 + 3, Y * 2.2, self.seed + 7) + .4) + (.7 * ridge(X * 1.6, Y * 1.6, 5) if berg else .15 * ridge(X * 4, Y * 4, 5))) * (1 - step(.55 if not berg else .74, 1.0, r)) - high * (.5 if not berg else 1.1) * step(.96, 1.3, r) + (high * .05 * fbm(X * 14, Y * 14, 9))
        if berg: C = self.col('#dff0f8') * (1 - .35 * step(.80, .94, ridge(X * 2.4, Y * 2.4 + Z / high * .6, 17, 3))[..., None] * np.array([1, .5, .2])) * (.9 + .2 * fbm(X * 6, Y * 6, 4)[..., None])
        else:
            n = fbm(X * 5, Y * 5, 50)[..., None]; C = self.col('#6a4f36') * (1 + n) + (self.col('#94784f') - self.col('#6a4f36')) * step(.03, .2, n); st = step(.16, .22, fbm(X * 26, Y * 26, 51, 2))[..., None]; C = C * (1 - st) + self.col('#a89f92') * st * .9; e = step(.10, .02, Z / high)[..., None]; C = C * (1 - .45 * e)
        return self.mesh('lump', np.stack([X * A + cx, Y * B + cy, Z], -1), self.quads(ny, nx, (r[:-1, :-1] < 1.32)), C, self.fog(self.material('lump', rough=.95 if not berg else .4, bump=.6, scale=30 / max(A, B), spec=.1)))

    # ------------------------------------------------------------ real sizes from straight above
    def flat(self, s, x, y, z, size, t=0.0, align='CENTER', colour='#ffffff', turn=0.0, until=None):
        """words that lie on the ground and are read from above"""
        out = []
        for dz, col, grow in ((0, '#04101a', .055), (size * .03, colour, 0)):
            cu = bpy.data.curves.new('words', 'FONT'); cu.body = str(s); cu.size = size; cu.align_x = align; cu.align_y = 'CENTER'; cu.offset = grow * size
            if self.R.get('font'): cu.font = self.R['font']
            m = bpy.data.materials.new('words'); m.use_nodes = True; n = m.node_tree; e = n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = self.R['lin'](col); e.inputs[1].default_value = 1.2; n.links.new(e.outputs[0], n.nodes['Material Output'].inputs[0]); cu.materials.append(m)
            ob = bpy.data.objects.new('words', cu); ob.location = (x, y, z + dz); ob.rotation_euler = (0, 0, turn); ob.visible_shadow = False; bpy.context.scene.collection.objects.link(ob); out.append(ob)
            f0 = max(2, int(t * self.fps) + 1); f1 = None if until is None else max(f0 + 1, int(until * self.fps) + 1)
            if t > 0 or f1:
                for f, h in ((1, t > 0), (f0, False)) + (((f1, True),) if f1 else ()): ob.hide_render = h; ob.keyframe_insert('hide_render', frame=f)
        return out

    def measure(self, a, b, full, t0, t1, thick, z, size, side, colour='#ffd23f', turn=0.0, unit='m'):
        """a ruler on the ground from a to b that grows while its number counts up"""
        a, b = np.array(a, float), np.array(b, float); d = b - a; L = float(np.hypot(*d)); h = math.atan2(d[1], d[0]); hold = bpy.data.objects.new('ruler', None); bpy.context.scene.collection.objects.link(hold); hold.location = (*a, z); hold.rotation_euler = (0, 0, h); bar = self.box(0, 1, -thick / 2, thick / 2, 0, thick * .3, colour, emit=1.3); bar.parent = hold
        for f, k in ((1, .0001), (max(2, int(t0 * self.fps) + 1), .0001), (max(3, int(t1 * self.fps) + 1), 1)): bar.scale = (L * k, 1, 1); bar.keyframe_insert('scale', frame=f); bar.hide_render = k < .01 and f == 1; bar.keyframe_insert('hide_render', frame=f)
        linear(bar)
        for q in range(11):
            x = L * q / 10; e = self.box(x - thick * .28, x + thick * .28, -thick * (2.2 if q % 5 == 0 else 1.3), thick * (2.2 if q % 5 == 0 else 1.3), 0, thick * .35, '#ffffff', emit=1.2); e.parent = hold; f = max(2, int((t0 + (t1 - t0) * q / 10) * self.fps) + 1)
            for g, hide in ((1, True), (f, False)): e.hide_render = hide; e.keyframe_insert('hide_render', frame=g)
        m = (a + b) / 2 + np.array(side, float); n = int(max(5, min(30, round(full)))); 
        for i in range(n + 1): ta, tb = t0 + (t1 - t0) * i / n, (t0 + (t1 - t0) * (i + 1) / n if i < n else None); self.flat(f'{full * i / n:,.0f} {unit}' if full >= 8 else f'{full * i / n:.1f} {unit}', m[0], m[1], z, size, max(.04, ta), turn=turn, until=tb)

    def size_(self):
        """from straight above: width and length of a place with rulers; then away to a second place, with the metres between them"""
        w, l = [float(q) for q in (self.o.get('area') or [30, 60])]; w, l = min(w, l), max(w, l); high = max(1.5, w * .07); what = self.o.get('what', 'island'); ground = self.o.get('ground', 'sea'); to = self.o.get('to') or None; dist = float(to['distance']) if to else 0; far = max(dist * 3, l * 40, 900)
        if ground == 'sea': self.sea(far, dist / 2, wave=min(.35, w * .008), length=max(14, w * .5), colours=('#0c4766', '#1f7d99', '#d9ecf2'), foam=.25)
        else: self.kind = ground; self.land(far, dist / 2, road=max(w, l) * 1.4 + dist, hills=.6)
        self.lump(0, 0, w / 2, l / 2, high, what); self.R['follow']['hero'] = {1: Vector((0, 0, 0))}; z = high * 1.9 + .5; th = max(w, l) * .011; u = w * .25; T = self.dur * (.42 if to else .62)
        self.measure((-w / 2, -l * .57), (w / 2, -l * .57), w, .25, .25 + T * .4, th, z, u, (0, -u * .95)); self.measure((-w * .64, -l / 2), (-w * .64, l / 2), l, .25 + T * .3, .25 + T * .8, th, z, u, (-u * .8, 0), turn=math.pi / 2)
        if self.o.get('title'): self.flat(self.o['title'], 0, l * .66, z, min(u, w * 1.8 / max(4, len(self.o['title'])) * 1.5), .1)
        if to:
            k = float(to.get('size') or l) / l; self.lump(0, dist, w / 2 * k, l / 2 * k, high * k, to.get('what', what)); t0 = self.dur * .56; b = dist * .085; g = dist * .075
            self.measure((0, l * .62), (0, dist - l * k * .62), dist, t0, self.dur * .86, dist * .007, z, b, (g * 2.0, 0), turn=0)
            if to.get('name'): self.flat(to['name'], 0, dist + l * k * .5 + b * .9, z, min(b, dist * .5 / max(5, len(to['name'])) * 1.6), t0)

    def ship(self, wave=2.6, sway=1.0, v=15.0):
        size = self.size(180); root, *_ = self.actor('hero', self.c(), size); mark = bpy.data.objects.new('wake', None); bpy.context.scene.collection.objects.link(mark)
        self.move(root, lambda t: (0, v * t, .5 * sway * math.sin(t * 1.0), 0, .010 * sway * math.sin(t * .8), .013 * sway * math.sin(t * .6 + 1)), 'hero'); self.move(mark, lambda t: (0, v * t, 0, 0, 0, 0))
        storm = sway > 2; self.sea(8000, v * self.dur / 2, wave=wave, length=95 if not storm else 190, wake=mark, wakelen=size, colours=('#0a3554', '#1c6f8d', '#e2eff2') if not storm else ('#10242e', '#2f5561', '#c4d3d6'), foam=.8 if not storm else 1.6); return root

    def train(self):
        v = 26.0; mid, y0, y1 = self.way(v, 700); self.land(6000, mid, road=7); bed = [(-3.6, .02), (-2.5, .55), (2.5, .55), (3.6, .02)]; ys = np.arange(y0, y1, 3.0)
        V = [(x, y, z) for y in ys for x, z in bed]; C = np.repeat(self.col('#8a8178')[None], len(V), 0) * (.7 + .6 * self.rnd.uniform(0, 1, (len(V), 1))); self.mesh('bed', V, self.quads(len(ys), 4), C, self.fog(self.material('bed', bump=.9, scale=4)))
        self.blocks('sleepers', [(0, y, .55, 2.6, .28, .12) for y in np.arange(max(y0, -160), min(y1, v * self.dur + 320), .75)], '#5a4a3c'); self.blocks('rails', [(x, mid, .67, .08, y1 - y0, .16) for x in (-.75, .75)], '#9aa1a8', rough=.3)
        ps = np.arange(-300, v * self.dur + 600, 42.0); self.blocks('poles', [(4.4, y, 0, .22, .22, 7.4) for y in ps] + [(2.4, y, 6.6, 4.2, .12, .12) for y in ps], '#6d747b'); self.blocks('wire', [(0, mid, 6.3, .035, y1 - y0, .035), (0, mid, 7.1, .035, y1 - y0, .035)], '#30343a')
        root, *_ = self.actor('hero', self.c(), self.size(75)); self.move(root, lambda t: (0, v * t, .84, 0, 0, 0), 'hero'); self.trees(230, ['conifer', 'broad', 'conifer'] if self.kind != 'desert' else ['bush', 'palm'], 14, 420, -260, v * self.dur + 640); self.litter(5, 60, -60, v * self.dur + 120, 900)

    def trail(self, colour, y1, half=.07, z=.035):
        """a glowing line on the ground that ends at y1: a bright core in a soft shine"""
        y0, c = y1 - 400, self.col(colour); ys = np.arange(y0, y1 + .01, 4.0); w = half * 7; xs = np.linspace(-w, w, 57); ys = np.concatenate([ys[ys < y1 - 4], np.linspace(y1 - 4, y1 - w, 4), np.linspace(y1 - w, y1 + w, 57)[1:]]); X, Y = np.meshgrid(xs, ys); m = bpy.data.materials.new('trail'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N, L = t.nodes.new, t.links.new
        a = N('ShaderNodeVertexColor'); a.layer_name = 'Col'; s = N('ShaderNodeSeparateColor'); L(a.outputs['Color'], s.inputs[0]); em = N('ShaderNodeEmission'); em.inputs[0].default_value = (*c, 1); em.inputs[1].default_value = 1.7; tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); L(s.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(em.outputs[0], mx.inputs[2]); out = N('ShaderNodeOutputMaterial'); L(mx.outputs[0], out.inputs[0])
        d = np.hypot(X, np.maximum(0, Y - y1)); k = np.maximum(1 - step(half * .8, half * 1.25, d), .55 * np.maximum(0, 1 - d / w) ** 1.8); ob = self.mesh('trail', np.stack([X, Y, np.full_like(X, z)], -1), self.quads(*X.shape), np.repeat(k[..., None], 3, -1), m); ob.visible_shadow = False; return ob

    def road(self, v, ahead=500):
        if self.o.get('road') is False: self.land(6000, v * self.dur / 2, road=2.2); return
        mid, y0, y1 = self.way(v, 900); self.land(6000, mid, road=8); dirt = self.kind in ('desert', 'steppe'); self.strip('road', 4.2, y0, y1, '#b08a58' if dirt else '#dfeaf1' if self.kind == 'ice' else '#4a4d51', .05); self.strip('verge', 6.4, y0, y1, '#a67d4c' if self.kind == 'desert' else '#c8dce8' if self.kind == 'ice' else '#8f8462', .025)
        if not dirt and self.kind != 'ice': self.blocks('lines', [(0, y, .06, .16, 3.0, .012) for y in np.arange(-150, v * self.dur + ahead, 9.0)] + [(x, mid, .06, .14, y1 - y0, .012) for x in (-3.8, 3.8)], '#e9e9e2')

    def trucks(self):
        v = 15.0; n = int(np.clip(self.o.get('count', 4), 1, 8)); self.road(v)
        for i in range(n): root, *_ = self.actor('hero' if not i else f'truck{i}', self.c(i), self.size(14, i), i, i * .3, 1.4); self.move(root, lambda t, i=i: (0, v * t - i * 27, .06, 0, .004 * math.sin(t * 9 + i), 0), 'hero' if not i else None)
        self.trees(200, ['bush', 'palm', 'bush'] if self.kind == 'desert' else ['broad', 'conifer', 'broad'], 13, 380, -260, v * self.dur + 560, .8); self.litter(7, 45, -110, v * self.dur + 60, 800)

    def caravan(self):
        v = 1.5; n = int(np.clip(self.o.get('count', 6), 1, 9)); self.kind = self.o.get('ground', 'desert'); self.land(5000, 0, road=5, hills=1.25)
        for i in range(n):
            root, *_ = self.actor('hero' if not i else f'camel{i}', self.c(), self.size(3.1), i, i * .37, .8); x = .5 * math.sin(i * 1.9); self.move(root, lambda t, i=i, x=x: (x, v * t - i * 5.2, float(self.z(x, v * t - i * 5.2)), .05 * math.sin(i), 0, 0), 'hero' if not i else None)
        self.litter(1.2, 40, -40, 40, 260)
        if len(self.cast) > 1: self.person('leader', self.c(1), .2, 4.4, 0, 'walk', speed=v)

    def soldiers(self):
        v = 1.45; n = int(np.clip(self.o.get('count', 9), 1, 16)); cols = 1 if n < 3 else 2 if n < 7 else 3; self.road(v)
        for i in range(n): self.person('hero' if not i else f'soldier{i}', self.c(i), (i % cols - (cols - 1) / 2) * 1.35, -(i // cols) * 1.9, 0, 'march', phase=0, speed=v, i=i)
        self.trees(150, ['conifer', 'broad'] if self.kind != 'desert' else ['bush'], 14, 300, -80, 260); self.litter(6.6, 30, -25, 40, 700)

    def walk(self):
        if self.o.get('action') in ('swim', 'dive', 'climb'): return getattr(self, self.o['action'])()
        run = self.o.get('action') == 'run'; v = (3.9 if run else 1.4) * self.pace(); free = self.o.get('road') is False; self.road(v); self.person('hero', self.c(), 0, 0, 0, 'run' if run else 'walk', speed=v)
        if self.o.get('trail'): line = self.trail(self.o['trail'], 0, z=.035 if free else .075); self.move(line, lambda t: (0, v * t, 0, 0, 0, 0))
        self.trees(150, {'desert': ['bush', 'palm'], 'snow': ['conifer']}.get(self.kind, ['broad', 'conifer', 'bush']), 9, 260, -60, 240)
        self.litter(1.5 if free else 6.6, 26, -12, 45, 700)

    def swim(self):
        """front crawl over the open water"""
        v = 1.15; h = self.size(1.75); deep = .35 * h / 1.75; tip = math.radians(-76); mark = bpy.data.objects.new('wake', None); bpy.context.scene.collection.objects.link(mark); root = self.person('hero', self.c(), 0, 0, 0, 'swim', size=h)
        self.move(root, lambda t: (0, v * t - h * .5, -deep + .02 * math.sin(t * 2.1), 0, tip, 0), 'hero'); self.move(mark, lambda t: (0, v * t + .1, 0, 0, 0, 0)); self.R['follow']['hero'] = {f: p + Vector((0, h * .5, deep)) for f, p in self.R['follow']['hero'].items()}
        self.sea(1400, v * self.dur / 2, wave=.10, length=7, wake=mark, wakelen=h * .7, colours=('#0b4a68', '#2b8ea6', '#eaf5f7'), foam=.25)

    def dive(self):
        """swims under water, above sand and rocks, in rays of light"""
        v = .9; h = self.size(1.75); self.air = tuple(self.col('#0f6a86')); self.kind = 'steppe'; mid = v * self.dur / 2; sand = self.col('#b9b48c')
        self.land(260, mid, road=.1, hills=.0, rough=.004, extra=lambda X, Y, Z: -1.75 + .35 * fbm(X / 5, Y / 5, self.seed, 4) + 5 * np.maximum(0, ridge(X / 13, Y / 13, self.seed + 2, 5) - .5) * step(1.2, 9, np.abs(X)), colour=lambda X, Y, Z, C: sand * (.7 + .5 * (fbm(X / 1.3, Y / 1.3, 4) + .5))[..., None] * (1 - .55 * step(-1.1, .2, Z))[..., None]); self.farther('ground', 17)
        root = self.person('hero', self.c(), 0, 0, 0, 'dive', size=h); self.move(root, lambda t: (0, v * t - h * .5, .07 * math.sin(t * 1.3), .05 * math.sin(t * .6), math.radians(-84) + .03 * math.sin(t * 1.3 + 1), .06 * math.sin(t * .9)), 'hero'); self.R['follow']['hero'] = {f: p + Vector((0, h * .5, 0)) for f, p in self.R['follow']['hero'].items()}
        for x in root.children_recursive:
            for s in x.material_slots if x.type == 'MESH' else ():
                if s.material: self.refog(s.material, 26)
        self.rays(mid, .075, 2.2, 26); b = self.material('bubble', rough=.1, emit=.5); B = self.ball('bubble', b, 0, .1)
        for i in range(int(self.dur * 9)):      # breath, in puffs
            o = bpy.data.objects.new('b', B.data); bpy.context.scene.collection.objects.link(o); t1 = math.floor(self.rnd.uniform(-1, self.dur) / 1.9) * 1.9 + self.rnd.uniform(0, .55); s = self.rnd.uniform(.006, .026); o.scale = (s,) * 3; x, z = self.rnd.normal() * .05, .1
            for u in (0, 2.5): o.location = (x * (1 + u * 3), v * t1 + h * .46, z + u * 1.1); o.hide_render = u > 0; o.keyframe_insert('location', frame=1 + (t1 + u) * self.fps); o.keyframe_insert('hide_render', frame=1 + (t1 + u) * self.fps)
            o.hide_render = True; o.keyframe_insert('hide_render', frame=(t1 - .05) * self.fps); linear(o)

    def climb(self):
        """up a long ladder on a wall of rock"""
        h_, T, far = poses.CLIMB; h = self.size(1.75); self.land(4000, 0, road=7, hills=.9); root = self.person('hero', self.c(), 0, 0, 0, 'climb', size=h); k = float(root['legs']); v = 2 * h_ * k / T; z0 = 6.0; far *= k; top = z0 + v * self.dur + 26
        x = np.linspace(-1, 1, 190); x = np.sign(x) * np.abs(x) ** 1.5 * 34; z = np.concatenate([np.linspace(-1, 30, 200), np.linspace(30.3, top, 60)]); X, Z = np.meshgrid(x, z); near = step(.25, 1.6, np.abs(X)); Y = far + .32 - near * 1.1 * (ridge(X / 5, Z / 7, self.seed, 5) - .25) - near * .5 * fbm(X / 1.3, Z / .9, 7, 4) + .10 * fbm(X * 1.5, Z * 1.5, 9, 3) - 9 * step(9, 30, np.abs(X)) * (ridge(X / 14, Z / 20, 4, 4) - .2); Y = np.where(np.abs(X) < .6, np.maximum(Y, far + .14), Y)
        C = self.col('#8d7a64') * (.62 + .75 * (fbm(X / 3, Z / .7 + .3 * fbm(X / 4, Z / 4, 3), 5, 4) + .5))[..., None]; C = C * (1 - .35 * step(.1, .3, fbm(X / 2.2, Z / 5, 23, 4)))[..., None]; self.mesh('cliff', np.stack([X, Y, Z], -1), self.quads(*X.shape), np.clip(C, 0, 1), self.fog(self.grain(self.material('cliff', rough=.95, bump=.7, scale=3, spec=.1), ((1.2, .2), (7, .25), (30, .2)))))
        wood = self.col('#a9743f'); first = z0 + .064 * k; self.tube([(-.25 * k, far, 0), (-.25 * k, far, top - 2)], .026, wood, sides=8); self.tube([(.25 * k, far, 0), (.25 * k, far, top - 2)], .026, wood, sides=8); [self.tube([(-.25 * k, far, first + i * h_ * k), (.25 * k, far, first + i * h_ * k)], .016, wood * 1.15, sides=8) for i in range(-int(z0 / h_ / k), int((top - 2 - z0) / h_ / k))]
        self.move(root, lambda t: (0, 0, z0 + v * t, 0, 0, 0), 'hero'); self.trees(90, ['conifer', 'broad'] if self.kind != 'desert' else ['bush'], 14, 200, -200, -12)

    def fall(self):
        """into a hole, down from the sky, or through a long tunnel into the earth; up = on its way out again, daylight = near the mouth, edge = the hand comes to the rim"""
        where = self.o.get('place', 'hole'); h = self.size(1.75); c = h * .53
        if where == 'hole': return self.hole()
        if where == 'edge': return tunnel.edge(self)
        if where in ('up', 'daylight'): return tunnel.rise(self, where == 'daylight')
        v = {'sky': 38.0, 'tunnel': 11.0}[where]; tip = {'sky': -1.18, 'tunnel': 1.12}[where]; deep = v * self.dur + 90
        if where == 'tunnel': self.air = tuple(self.col('#8a3312'))      # the glow far below
        root = self.person('hero', self.c(), 0, 0, 0, 'fall', size=h)
        def at(t): p = tip + .10 * math.sin(t * 1.9); a = .35 * math.sin(t * .8); y, z = c * math.sin(p), -c * math.cos(p); return (-y * math.sin(a), y * math.cos(a), -v * t + z, a, p, .10 * math.sin(t * 2.6))      # turns about the hips
        self.move(root, at, 'hero'); self.R['follow']['hero'] = {f: Vector((0, 0, -v * (f - 1) / self.fps)) for f in range(1, self.n + 1)}
        if where == 'sky':
            self.land(30000, 0, road=1, hills=1.5); bpy.data.objects['ground'].location.z = -2600; self.farther('ground', 14000); P = self.puffs()
            for q in range(70):      # he passes them on his way down
                a = self.rnd.uniform(0, 6.28); r = 26 + 420 * self.rnd.uniform(0, 1) ** 1.6; z = self.rnd.uniform(-v * self.dur - 420, 60); s = (7 + 16 * self.rnd.uniform(0, 1)) * (1 + r / 130)
                for j in range(4): self.R['put'](P[(q + j) % 4], 'cloud', (r * math.cos(a) + self.rnd.normal() * s * .9, r * math.sin(a) + self.rnd.normal() * s * .9, z + self.rnd.uniform(-.1, .2) * s), float(self.rnd.uniform(0, 6.28)), s * float(self.rnd.uniform(.5, 1.05)))
            return
        R = 2.9; n, m = 84, int(min(1500, (deep + 40) / .16)); a = np.linspace(0, 2 * math.pi, n); z = np.linspace(40, -deep, m); A, Z = np.meshgrid(a, z); ca, sa = np.cos(A), np.sin(A); rr = R * (1 + .07 * fbm(ca * 2 + 9, sa * 2 + Z * .5 + 9, self.seed + 4, 4) + .04 * fbm(ca * 6 + 3, sa * 6 + Z * 1.6, 8, 3)); u = np.clip(-Z / (v * self.dur + 12), 0, 1)[..., None]
        seams = step(.62, .74, ridge(ca * 1.7 + 4, sa * 1.7 + Z * .33, 6, 4))[..., None]; soil, rock, hot = self.col('#7a5636'), self.col('#6b6763'), self.col('#5a2f22'); C = soil * (1 - step(.15, .4, u)) + rock * step(.15, .4, u); C = C * (1 - step(.55, .9, u)) + hot * step(.55, .9, u); C = C * (1 + .8 * fbm(ca * 5, sa * 5 + Z * 1.4, 12, 4)[..., None]); C = C * (1 - .5 * seams)
        self.mesh('shaft', np.stack([rr * ca, rr * sa, Z], -1), self.quads(m, n), np.clip(C, 0, 1), self.fog(self.material('shaft', rough=.9, bump=.8, scale=2), 60)); ring = [(math.cos(q) * R * .965, math.sin(q) * R * .965) for q in np.linspace(0, 2 * math.pi, 49)[:-1]]
        self.mesh('core', [(4 * math.cos(q), 4 * math.sin(q), -deep + 1) for q in np.linspace(0, 2 * math.pi, 25)[:-1]], [tuple(range(24))], np.tile(self.col('#ffb45a'), (24, 1)), self.material('core', emit=4.0), smooth=False)
        for i in range(-3, int(deep / 7)): k = min(1, max(0, i * 7 / (v * self.dur))); col = self.col('#ffe2b0') * (1 - k) + self.col('#ff6a24') * k; self.tube([(x, y, -i * 7.0 - 2) for x, y in ring], .05, col, closed=True, emit=5.0, sides=6)      # rings of light
        for q, (x, y, z_, e) in enumerate(((1.2, -1.2, 2.2, 260), (-1.0, 1.3, -2.6, 150))): L = bpy.data.lights.new('lamp', 'POINT'); L.energy = e; L.color = ((1, .93, .82), (1, .62, .35))[q]; L.shadow_soft_size = .5; o = bpy.data.objects.new('lamp', L); bpy.context.scene.collection.objects.link(o); self.move(o, lambda t, x=x, y=y, z_=z_: (x, y, z_ - v * t, 0, 0, 0))

    def earth(self):
        """the cut Earth with a straight tunnel between two cities (tunnel.py)"""
        self.ball_ = super().ball; self.linear = linear; tunnel.earth(self)

    def hole(self):
        """runs, leaps into a round hole in the ground and falls"""
        v = 3.9; go = float(self.o.get('at', self.dur * .36)); R = 1.7; T = .52; y1 = v * go; cy = y1 + v * T + .55; self.kind = self.o.get('ground', 'grass'); self.land(4000, cy, road=9, hills=.9); g = bpy.data.objects['ground']; import bmesh
        bm = bmesh.new(); bm.from_mesh(g.data)
        for _ in range(7): bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .16 and ((e.verts[0].co + e.verts[1].co) / 2 - Vector((0, cy, 0))).length < R * 1.3 + e.calc_length() * .8], cuts=1, use_grid_fill=True)
        bmesh.ops.delete(bm, geom=[q for q in bm.verts if math.hypot(q.co.x, q.co.y - cy) < R + .12], context='VERTS'); bm.to_mesh(g.data); bm.free()
        n, m = 96, 90; a = np.linspace(0, 2 * math.pi, n); z = -np.concatenate([[.05, 0, 0, .06], np.linspace(.2, 60, m - 4) ** 1.0]); A, Z = np.meshgrid(a, z); ca, sa = np.cos(A), np.sin(A); rr = R * (1 + .13 * fbm(ca * 2 + 9, sa * 2 + Z * .8 + 9, self.seed + 4, 4) + .05 * fbm(ca * 7 + 3, sa * 7 + Z * 2.5, 8, 3)); rim = .20 * fbm(ca[0] * 4 + 5, sa[0] * 4 + 5, 21, 3); rr[0] = R + .50 + rim; rr[1] = R + .32 + rim * .6; rr[2] = R + .16; rr[3] = rr[4]; Z[1] += .09; Z[2] += .07; Z[3] += .0
        C = self.col('#7a5636') * (1 + .9 * fbm(ca * 5, sa * 5 + Z * 1.7, 12, 4)[..., None]); self.box(-3, 3, cy - 3, cy + 3, -61, -59.5, '#120b06'); self.mesh('shaft', np.stack([rr * ca, rr * sa + cy, Z], -1), self.quads(m, n), np.clip(C, 0, 1), self.material('shaft', rough=.95, bump=.8, scale=2))
        def at(t):
            u = t - go
            if u <= 0: return (0, v * t, 0, 0, 0, 0)
            y = y1 + v * u if u < T else y1 + v * T + .55 * (1 - math.exp(-(u - T) * v / .55)); z = 2.6 * u - 4.9 * u * u; fast = 7.5; tv = (2.6 + fast) / 9.8
            if u > tv: z = 2.6 * tv - 4.9 * tv * tv - fast * (u - tv)
            e = min(1, max(0, (u - T + .1) / .8)); e = e * e * (3 - 2 * e); p = 1.12 * e; return (0, y + .95 * math.sin(p), z + .95 * (1 - math.cos(p)), .25 * e * math.sin(u * 2.2), p, .07 * math.sin(u * 5) * e)      # tips over onto his back, turning about the hips
        root = self.person('hero', self.c(), 0, 0, 0, [(0, 'run'), (go - .05, 'leap'), (go + T - .1, 'fall')], speed=v); root.animation_data_clear(); self.move(root, at, 'hero')
        for f, v_ in self.R['follow']['hero'].items(): p = at((f - 1) / self.fps)[4]; v_.y -= .95 * math.sin(p); v_.z -= .95 * (1 - math.cos(p))      # the camera looks at the hips, not at the feet
        lamp = bpy.data.objects.new('lamp', bpy.data.lights.new('lamp', 'POINT')); bpy.context.scene.collection.objects.link(lamp); lamp.data.shadow_soft_size = .6; lamp.data.color = (1, .93, .82)      # daylight that falls into the shaft with him
        for f in range(1, self.n + 1, 2): u = (f - 1) / self.fps - go - T; q = at((f - 1) / self.fps); lamp.location = (.5, q[1] - .3, min(q[2] + 4.2, 1.0) if u > 0 else 1.0); lamp.data.energy = 700 * min(1, max(0, (u - .15) / .7)); lamp.keyframe_insert('location', frame=f); lamp.data.keyframe_insert('energy', frame=f)
        self.trees(120, ['broad', 'conifer', 'bush'], 11, 240, -60, 200)

    def talk(self):
        """two people face to face; speech = {"a": levels, "b": levels} from the voice, else they take turns"""
        self.land(5000, 0, road=5, hills=.8); two = len(self.cast) > 1; sp = self.o.get('speech') or {}; act = self.o.get('plans') or self.o.get('actions') or ['talk', 'talk']; act = [[tuple(q) for q in a] if isinstance(a, list) else a for a in act]; turn = self.dur / 2
        def say(who):
            if sp: return [sp['step'], sp.get(who, [0, 0])]
            st = .08; ts = np.arange(0, self.dur + st, st); on = [(int(t // max(1.5, turn / 1.0)) % 2 == 0) == (who == 'a') for t in ts]; return [st, [float(o * abs(math.sin(t * 8.5)) * (.55 + .45 * math.sin(t * 3.1))) for t, o in zip(ts, on)]]
        self.person('hero', self.c(0), -.62, 0, -math.pi / 2, act[0], speech=say('a')); self.person('other', self.c(1), .62, 0, math.pi / 2, act[-1], phase=2, speech=say('b'), i=1); self.R['follow']['hero'] = {1: Vector((0, 0, 0))}
        self.trees(130, {'desert': ['bush', 'palm'], 'snow': ['conifer']}.get(self.kind, ['broad', 'conifer', 'broad']), 12, 240, -30, 240); self.litter(.4, 14, -3, 26, 900)

    def person_(self):
        self.land(5000, 0, road=5, hills=.8); act = [tuple(q) for q in self.o['plan']] if self.o.get('plan') else self.o.get('action', 'talk'); sp = self.o.get('speech'); st = .08; ts = np.arange(0, self.dur + st, st)
        speech = ([sp['step'], sp['a']] if sp else [st, [float(abs(math.sin(t * 8.5)) * (.55 + .45 * math.sin(t * 3.1))) for t in ts]]) if act == 'talk' or isinstance(act, list) and any(q[1] == 'talk' for q in act) else None; self.person('hero', self.c(0), 0, 0, 0, act, speech=speech)
        if act == 'sit': self.blocks('seat', [(0, -.08, 0, .55, .42, .43)], '#7a5a3c')
        self.trees(130, {'desert': ['bush', 'palm'], 'snow': ['conifer']}.get(self.kind, ['broad', 'conifer', 'broad']), 12, 240, -240, 30); self.litter(.7, 14, -26, 3, 900)

    def plate(self):
        """empty ground that ready people walk on (scripts/dev/make-grounds.mjs): flat where they walk, nothing big near the camera"""
        self.land(5000, 0, road=16, hills=.8); self.R['follow']['hero'] = {1: Vector((0, 0, 0))}
        self.trees(170, {'desert': ['bush', 'palm'], 'snow': ['conifer']}.get(self.kind, ['broad', 'conifer', 'broad']), 1, 260, 26, 300); self.litter(.2, 34, 13, 44, {'grass': 1100, 'steppe': 420}.get(self.kind, 260)); self.litter(.4, 12, 9.5, 14, 14, tufts=False)

    def ball(self, name, m, q=0, rough=.5):
        u = np.linspace(0, math.pi, 20); w = np.linspace(0, 2 * math.pi, 30); U, W = np.meshgrid(u, w); x, y, z = np.sin(U) * np.cos(W), np.sin(U) * np.sin(W), np.cos(U); r = 1 + rough * fbm(x * 2 + q * 7 + 20, y * 2 + z * 1.7 + 20, 3 + q, 4); ob = self.mesh(name, np.stack([x * r, y * r, z * r], -1), self.quads(*U.shape), np.ones((U.size, 3)), m); ob.location.z = -99999; return ob

    def explosion(self):
        """a flash, a ball of fire that turns into smoke, a ring of dust, pieces that fly"""
        t0 = float(self.o.get('at', min(1.0, self.dur * .2))); self.land(5000, 0, road=40, hills=1.2); self.R['follow']['hero'] = {1: Vector((0, 0, 0))}
        hut = self.blocks('hut', [(-5, 0, 0, 9, 7, 5), (4.5, 2, 0, 7, 6, 3.6), (-5, 0, 5, 9.8, 7.8, .5), (4.5, 2, 3.6, 7.6, 6.6, .4)], '#a99b86'); self.blocks('wall', [(x, -13, 0, 5.6, .5, 1.6) for x in range(-24, 28, 6)], '#8d8374'); f0 = max(2, int(t0 * self.fps))
        for f, hide in ((1, False), (f0 + 2, True)): hut.hide_render = hide; hut.keyframe_insert('hide_render', frame=f)
        m = bpy.data.materials.new('fire'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = 1; oi = t.nodes.new('ShaderNodeObjectInfo'); t.links.new(oi.outputs['Color'], b.inputs['Base Color']); nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.4; nz.inputs['Detail'].default_value = 6; tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        r = t.nodes.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; e[0].position, e[0].color = .36, (.25, .012, 0, 1); e[1].position, e[1].color = .66, (1, .5, .06, 1); q = e.new(.5); q.color = (1, .13, .004, 1); t.links.new(nz.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], b.inputs['Emission Color']); mu = t.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = 5; t.links.new(oi.outputs['Alpha'], mu.inputs[0]); t.links.new(mu.outputs[0], b.inputs['Emission Strength'])
        bm = t.nodes.new('ShaderNodeBump'); bm.inputs['Strength'].default_value = .5; t.links.new(nz.outputs[0], bm.inputs['Height']); t.links.new(bm.outputs[0], b.inputs['Normal']); self.soft(m, .12, .95); m2 = self.material('dust', rough=1, spec=0); t2 = m2.node_tree; oi2 = t2.nodes.new('ShaderNodeObjectInfo'); t2.links.new(oi2.outputs['Color'], t2.nodes['Principled BSDF'].inputs['Base Color']); self.soft(m2, .05, .95, .42); D = [self.ball('dust', m2, q, .3) for q in range(3)]; dust = self.col(GROUND[self.kind][0]) * .75 + .16; P = [self.ball('puff', m, q, .85) for q in range(4)]
        def puff(i, start, life, a, z, r0, r1, heat, dark, rise):
            o = bpy.data.objects.new('fire', (P[i % 4] if dark else D[i % 3]).data); bpy.context.scene.collection.objects.link(o); o.rotation_euler = tuple(self.rnd.uniform(0, 6.28, 3)); w = self.rnd.uniform(0, 6.28)
            for k in range(13):
                u = k / 12; tt = start + u * life; g = 1 - (1 - u) ** 3; f = 1 + tt * self.fps; o.location = (math.cos(w) * a * g, math.sin(w) * a * g, max(z * g + rise * u * life, 0)); s = (r0 + (r1 - r0) * g); o.scale = (s, s, s * (1 if dark else .55))
                h = heat * max(0, 1 - u * 1.5) ** 1.6; c = .05 + .12 * u; o.color = (c, c * .95, c * .9, h) if dark else (*dust, 0)
                for path in ('location', 'scale', 'color'): o.keyframe_insert(path, frame=f)
            o.scale = (0.001,) * 3; o.keyframe_insert('scale', frame=max(1, 1 + start * self.fps - 1)); linear(o)
        rest = max(1.5, self.dur - t0 + 1)
        for i in range(34): puff(i, t0 + .012 * i * self.rnd.uniform(0, 1), rest, self.rnd.uniform(1, 11), self.rnd.uniform(2, 13), .8, self.rnd.uniform(3.6, 7), self.rnd.uniform(.6, 1.1), True, self.rnd.uniform(1.5, 4))
        for i in range(26): puff(i, t0 + .25 + .09 * i, max(1.2, rest - .09 * i), self.rnd.uniform(0, 4), 9 + i * .5, 1.5, 5 + i * .16, .35 if i < 9 else 0, True, 5.5)
        for i in range(70): puff(i, t0 + .04 + .004 * i, rest, self.rnd.uniform(9, 36), self.rnd.uniform(.4, 2), .5, self.rnd.uniform(2.6, 5.2), 0, False, .3)
        L = bpy.data.lights.new('blast', 'POINT'); L.color = (1, .55, .2); L.shadow_soft_size = 4; lo = bpy.data.objects.new('blast', L); lo.location = (0, 0, 9); bpy.context.scene.collection.objects.link(lo)
        for f, e_ in ((1, 0), (f0, 0), (f0 + 2, 900000), (f0 + 9, 260000), (f0 + self.fps * 1.6, 0)): L.energy = e_; L.keyframe_insert('energy', frame=f)
        bits = [self.blocks('bit', [(0, 0, 0, *self.rnd.uniform(.25, 1.1, 3))], '#7d7264') for _ in range(42)]
        for o in bits:
            w = self.rnd.uniform(0, 6.28); vh, vz = self.rnd.uniform(5, 19), self.rnd.uniform(9, 24); spin = self.rnd.uniform(-7, 7, 3); o.scale = (.001,) * 3; o.keyframe_insert('scale', frame=f0); o.scale = (1,) * 3; o.keyframe_insert('scale', frame=f0 + 1)
            for f in range(f0, self.n + 1, 2): u = (f - f0) / self.fps; end = 2 * vz / 9.8; u2 = min(u, end); o.location = (math.cos(w) * vh * u2, math.sin(w) * vh * u2, max(.1, 2 + vz * u2 - 4.9 * u2 * u2)); o.rotation_euler = tuple(spin * u2); o.keyframe_insert('location', frame=f); o.keyframe_insert('rotation_euler', frame=f)
        self.trees(90, ['bush', 'broad'] if self.kind != 'desert' else ['bush', 'palm'], 45, 300, -60, 320)

    def submarine(self):
        """under water: light from above, rocks below"""
        self.air = tuple(self.col('#0b5570')); v = 11.0; self.kind = 'steppe'; mid = v * self.dur / 2; sand = self.col('#7f9a86')
        self.land(1500, mid, road=1, hills=.0, extra=lambda X, Y, Z: -52 + 9 * fbm(X / 60, Y / 60, self.seed, 5) + 62 * np.maximum(0, ridge(X / 210, Y / 210, self.seed + 2, 5) - .5) * step(30, 190, np.abs(X)), colour=lambda X, Y, Z, C: sand * (.6 + .8 * (fbm(X / 11, Y / 11, 4) + .5))[..., None]); self.farther('ground', 210)
        root, new, _ = self.actor('hero', self.c(), self.size(110)); self.move(root, lambda t: (0, v * t, 1.4 * math.sin(t * .5), 0, .012 * math.sin(t * .6), 0), 'hero')
        for x in new:
            if x.type == 'MESH':
                for s in x.material_slots:
                    if s.material: self.refog(s.material, 420)
        self.rays(mid)
        for q, (px, py, pz) in enumerate(((90, 0, 60), (-90, 60, 50), (0, 160, -30))):   # soft light of the water on the hull
            L = bpy.data.lights.new('fill', 'POINT'); L.energy = 900000; L.color = (.45, .85, 1); L.shadow_soft_size = 30; lo = bpy.data.objects.new('fill', L); bpy.context.scene.collection.objects.link(lo); self.move(lo, lambda t, p=(px, py, pz): (p[0], p[1] + v * t, p[2], 0, 0, 0), every=6)
        b = self.material('bubble', rough=.1, emit=.3); B = self.ball('bubble', b, 0, .1)
        for i in range(70):
            o = bpy.data.objects.new('b', B.data); bpy.context.scene.collection.objects.link(o); t1 = self.rnd.uniform(-1.5, self.dur); s = self.rnd.uniform(.12, .5); o.scale = (s,) * 3; x, z = self.rnd.normal() * 2.4, self.rnd.normal() * 2
            for u in (0, 3): o.location = (x * (1 + u * .5), v * t1 - 56, z + u * 6); o.keyframe_insert('location', frame=1 + (t1 + u) * self.fps)
            linear(o)

    def rays(self, mid, k=1.0, bright=1.0, count=22):
        """light that falls through the water; k = size"""
        m = bpy.data.materials.new('ray'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); o_ = t.nodes.new('ShaderNodeOutputMaterial'); e = t.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (.45, .9, 1, 1); g_ = t.nodes.new('ShaderNodeNewGeometry'); dt = t.nodes.new('ShaderNodeVectorMath'); dt.operation = 'DOT_PRODUCT'; t.links.new(g_.outputs['Normal'], dt.inputs[0]); t.links.new(g_.outputs['Incoming'], dt.inputs[1]); pw = t.nodes.new('ShaderNodeMath'); pw.operation = 'MULTIPLY'; t.links.new(dt.outputs['Value'], pw.inputs[0]); t.links.new(dt.outputs['Value'], pw.inputs[1]); mm = t.nodes.new('ShaderNodeVectorMath'); mm.operation = 'SCALE'; tr = t.nodes.new('ShaderNodeBsdfTransparent'); ad = t.nodes.new('ShaderNodeAddShader'); at = t.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Col'; t.links.new(at.outputs[0], mm.inputs[0]); t.links.new(pw.outputs[0], mm.inputs['Scale']); t.links.new(mm.outputs[0], e.inputs[1]); t.links.new(e.outputs[0], ad.inputs[0]); t.links.new(tr.outputs[0], ad.inputs[1]); t.links.new(ad.outputs[0], o_.inputs[0])
        bpy.context.scene.cycles.transparent_max_bounces = 12
        for i in range(count):
            x, y, w = self.rnd.uniform(-120, 120), self.rnd.uniform(-60, 260) + mid / k * .5, self.rnd.uniform(5, 13); u = np.linspace(-1, 1, 9); h = np.linspace(0, 1, 12); U, H = np.meshgrid(u, h); g = (1 - U ** 2) ** 2 * (H ** 1.6) * .085 * bright; ob = self.mesh('ray', k * np.stack([x + (U * w * (1.5 - .8 * H) if i % 2 else 0 * U) + (1 - H) * 26, y + (0 * U if i % 2 else U * w * (1.5 - .8 * H)), -50 + 130 * H], -1), self.quads(*U.shape), np.repeat(g[..., None], 3, -1), m); ob.visible_shadow = False; ob.visible_diffuse = False; ob.visible_glossy = False

    def refog(self, m, dist):
        for n in m.node_tree.nodes:
            if n.type == 'MATH' and n.operation == 'EXPONENT':
                k = n.inputs[0].links[0].from_node; k.inputs[1].default_value = -self.far / dist
            if n.type == 'EMISSION' and not n.inputs[0].is_linked: n.inputs[0].default_value = (*self.air, 1)

    def storm(self):
        """rain, wind and lightning over a ship at sea, or over palms on the shore"""
        self.air = tuple(self.col('#6f7f88')); land = self.o.get('over') == 'land'
        if land:
            self.kind = self.o.get('ground', 'grass'); self.land(5000, 0, road=16, hills=.7); self.R['follow']['hero'] = {1: Vector((0, 0, 0))}; ps = [self.R['tree'](f'w{q}', 'palm', 31 + q, None, False) for q in range(3)]
            for i in range(26):
                x, y = self.rnd.uniform(-26, 26), self.rnd.uniform(-8, 90); o = self.R['put'](ps[i % 3], 'palm', (x, y, float(self.z(x, y)) - .1), 0, float(self.rnd.uniform(.9, 1.4))); a = self.rnd.uniform(0, 6)
                for f in range(1, self.n + 1, 3): t = f / self.fps; o.rotation_euler = (.05 * math.sin(t * 3 + a), .25 + .09 * math.sin(t * 5.1 + a) + .05 * math.sin(t * 11 + a), 0); o.keyframe_insert('rotation_euler', frame=f)
            self.sea(5000, 600, wave=3.4, length=90, colours=('#1c3640', '#3f6670', '#c9d6d8'), foam=1.5).location = (0, 700, -1.5)
        else: self.ship(wave=30, sway=6.5, v=9.0)
        m = bpy.data.materials.new('rain'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.7, .78, .82, 1); b.inputs['Emission Color'].default_value = (.7, .8, .86, 1); b.inputs['Emission Strength'].default_value = .3; b.inputs['Alpha'].default_value = .42
        s = 1.0 if land else 7.0; R = 26 * s; n = 1500; x, y, z = self.rnd.uniform(-R, R, n), self.rnd.uniform(-R * 1.6, R, n), self.rnd.uniform(0, R * 1.5, n); w = .02 * s; h = 1.15 * s; V = np.stack([np.stack([x - w, y, z], -1), np.stack([x + w, y, z], -1), np.stack([x + w - h * .22, y, z + h], -1), np.stack([x - w - h * .22, y, z + h], -1)], 1).reshape(-1, 3); H = R * 1.5
        for q in range(2):
            ob = self.mesh('rain', V, np.arange(n * 4).reshape(-1, 4), np.ones((n * 4, 3)), m, smooth=False); ob.visible_shadow = False; ob.visible_diffuse = False; ob.visible_glossy = False; fall = .55
            for f in range(1, self.n + 1): u = ((f - 1) / self.fps / fall + q * .5) % 1; hero = self.R['follow']['hero']; p = hero.get(f) or hero[1]; ob.location = (p.x - (1 - u) * -H * .22, p.y - R * .2, H * (.5 - u) - 2 * s + H * .0); ob.keyframe_insert('location', frame=f)
        sun = bpy.data.objects.get('sun')
        if sun:
            e0 = sun.data.energy; sun.data.keyframe_insert('energy', frame=1)
            for a in [.24, .3, .72]:
                f = max(3, int(self.n * a)); 
                for df, k in ((-1, 1), (0, 9), (2, 3), (3, 8), (6, 1)): sun.data.energy = e0 * k; sun.data.keyframe_insert('energy', frame=f + df)


def linear(x):
    """keys joined by straight lines"""
    ad = getattr(x, 'animation_data', None); act = ad.action if ad else None
    if not act: return
    cs = list(act.fcurves) if hasattr(act, 'fcurves') else [c for l in act.layers for s in l.strips for b in s.channelbags for c in b.fcurves]
    for c in cs:
        for k in c.keyframe_points: k.interpolation = 'LINEAR'


def build(o, R):
    kind = o.get('model')
    if kind not in KINDS: raise SystemExit(f'shot: model is one of {", ".join(KINDS)}')
    s = Shot(o, R); return s.person_() if kind == 'person' else s.size_() if kind == 'size' else getattr(s, kind)()
