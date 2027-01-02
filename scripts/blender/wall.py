"""shot.wall: a person in front of a real mountain. The heights are real (AWS Terrain Tiles, about 30 m, finer where there is better data), the colours are
Sentinel-2 pictures. The place to stand is looked for in the heights: flat ground from which the mountain rises highest and its top can be seen.
Prepared by scripts/lib/wall.mjs: o['near'] and o['far'] = {bbox, demZoom, drapeZoom}, o['peak'] = [lon, lat]. y = towards the top, metres."""
import math
import bpy, numpy as np
from mathutils import Vector
from cutaway import fbm, ridge, step


def spline(img, gx, gy):
    """smooth between the points of a height picture (no flat facets close by)"""
    h, w = img.shape; gx, gy = np.clip(gx, 1, w - 3.001), np.clip(gy, 1, h - 3.001); ix, iy = np.floor(gx).astype(int), np.floor(gy).astype(int); u, v = gx - ix, gy - iy
    k = lambda t: ((1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6); a, b = k(u), k(v)
    return sum(b[j] * sum(a[i] * img[iy + j - 1, ix + i - 1] for i in range(4)) for j in range(4))


class Ground:
    """real heights and colours around a mountain: east and north in metres from its top"""
    def __init__(self, o, R):
        self.R = R; self.levels = []; lon, lat = o['peak']; self.mx, self.my = R['merc'](lon, lat); self.k = 1 / math.cos(math.radians(lat))
        for part in ('near', 'far'):
            p = o[part]; d, tx, ty = R['mosaic']('terrarium', p['bbox'], p['demZoom'], 'png'); H = (np.round(d[..., 0] * 255) * 256 + np.round(d[..., 1] * 255) + np.round(d[..., 2] * 255) / 256 - 32768).astype(np.float64); c, cx, cy = R['mosaic'](p.get('drape', 's2'), p['bbox'], p['drapeZoom'], 'jpg')
            self.levels.append({'H': H, 'dem': (p['demZoom'], tx, ty), 'C': c[..., :3], 'pic': (p['drapeZoom'], cx, cy), 'half': p['half']})

    def px(self, e, n, where): return self.R['to_px'](self.mx + e * self.k, self.my + n * self.k, *where)
    def share(self, e, n): h = self.levels[0]['half']; return 1 - step(h * .86, h * .97, np.maximum(np.abs(e), np.abs(n)))
    def z(self, e, n):
        e, n = np.asarray(e, float), np.asarray(n, float); a, b = self.levels; k = self.share(e, n); near = spline(a['H'], *self.px(e, n, a['dem']))
        return near if np.all(k >= 1) else near * k + spline(b['H'], *self.px(e, n, b['dem'])) * (1 - k)
    def colour(self, e, n, level):
        l = self.levels[level]; gx, gy = self.px(e, n, l['pic']); return np.stack([self.R['bilinear'](l['C'][..., i], gx, gy) for i in range(3)], -1)


def calm(c):
    """snow in the pictures is nearly pure white: with the sun on it again there would be no shape left in it"""
    return np.clip(c * (1 - .26 * step(.35, .95, c.mean(-1, keepdims=True))), 0, 1)


def stand(G, side=None):
    """(e, n, top e, top n, angle): where the mountain looks highest. Flat enough to stand on, free view of the top"""
    s = np.arange(-1200, 1201, 30.0); E, N = np.meshgrid(s, s); Z = G.z(E, N); i = np.unravel_index(np.argmax(np.where(np.hypot(E, N) < 1200, Z, -1e9)), Z.shape); pe, pn = float(E[i]), float(N[i]); top = float(Z[i]); best = None; r = np.arange(60.0, 11000, 60.0)
    for az in range(0, 360, 4):
        if side is not None and abs((az - side + 180) % 360 - 180) > 40: continue
        a = math.radians(az); e, n = pe + r * math.sin(a), pn + r * math.cos(a); z = G.z(e, n); q = 45.0; sl = np.hypot(G.z(e + q, n) - G.z(e - q, n), G.z(e, n + q) - G.z(e, n - q)) / (2 * q)
        for j in range(12, len(r)):
            if sl[j] > .3: continue
            eye = z[j] + 1.7; up = (top - eye) / r[j]; high = top - eye
            if high < 150 or up > 1.35: continue
            rise = (z[:j] - eye) / (r[j] - r[:j] + 1e-6)
            if np.max(rise) > up * 1.06 + .01: continue
            close = max(0.0, float(np.max(rise[r[:j] > r[j] * .68]))) if j > 20 else 0.0      # a hill right in front would hide the wall
            score = (math.degrees(math.atan(up)) - 1.3 * math.degrees(math.atan(close))) * math.sqrt(high) * (1 - .8 * sl[j]) * (.45 + .55 * float(step(700, 3000, r[j])))      # from too near the shape of the mountain is lost
            if best is None or score > best[0]: best = (score, float(e[j]), float(n[j]), math.degrees(math.atan(up)), high, float(r[j]), az)
    if best is None: raise SystemExit('shot.wall: no flat place with a free view of the top was found. Take another "side" (north, east, south, west) or another mountain.')
    return best[1], best[2], pe, pn, top, best[3:]


def build(s):
    o, R = s.o, s.R; G = Ground(o, R); ve, vn, pe, pn, top, (angle, high, dist, az) = stand(G, o.get('side')); fe, fn = (pe - ve) / dist, (pn - vn) / dist; z0 = float(G.z(ve, vn)); R['log'](f'wall: stands {dist / 1000:.1f} km from the top ({az} degrees side), it rises {high:.0f} m, {angle:.0f} degrees high; top {top:.0f} m in the heights')
    en = lambda x, y: (ve + x * fn + y * fe, vn - x * fe + y * fn); gx, gy = [(float(G.z(ve + 60 * a, vn + 60 * b)) - float(G.z(ve - 60 * a, vn - 60 * b))) / 120 for a, b in ((fn, -fe), (fe, fn))]
    def height(x, y):
        x, y = np.asarray(x, float), np.asarray(y, float); r = np.hypot(x, y); return (G.z(*en(x, y)) - z0) * step(4, 90, r) + .5 * fbm(x / 9, y / 9, 3, 3) * step(2.5, 20, r)      # flat under the feet
    # a fan of points around the camera: fine where the picture looks, rings closer together on the mountain
    back = 18.0; rs = [3.0]
    while rs[-1] < 62000: r = rs[-1]; rs.append(r + min(max(.25, r * .018), 15.0 if r < dist + 900 else r * .03))
    rs = np.array(rs); mid = np.radians(np.arange(-27, 27.01, .07)); side = np.radians(np.arange(27.4, 104, .45)); th = np.concatenate([-side[::-1], mid, side]); T, Q = np.meshgrid(th, rs); X, Y = Q * np.sin(T), Q * np.cos(T) - back; Z = height(X, Y); E, N = en(X, Y)
    dr, dt = np.gradient(Z, axis=0) / np.gradient(Q, axis=0), np.gradient(Z, axis=1) / np.maximum(Q * np.gradient(T, axis=1), 1e-6); sl = np.hypot(dr, dt); rough = step(.45, 1.2, sl) * step(300, 1200, Q)
    Z = Z + rough * (26 * (ridge(X / 170 + Z / 300, Z / 130, 7, 4) - .55) + 7 * fbm(X / 38, Z / 30, 9, 3))      # ribs and ledges smaller than the 30 m of the heights
    near = G.colour(ve + (fe * 120), vn + (fn * 120), 0).reshape(3); spots = np.array([G.colour(ve + a, vn + b, 0).reshape(3) for a in (-90, 0, 90) for b in (-90, 0, 90)]).mean(0); lum = float(spots.mean())
    s.kind = o.get('ground') or ('snow' if lum > .62 else 'grass' if spots[1] > spots[0] * 1.02 and spots[1] > spots[2] * 1.1 else 'steppe'); R['log'](f'wall: ground {s.kind}'); import shots
    lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4); g = [s.col(h) for h in shots.GROUND[s.kind]]; f = step(-.08, .1, fbm(X / 9, Y / 9, 12, 4))[..., None]; tint = lin(spots); tint = tint * np.clip(float((g[0] + g[1]).mean() / 2) / max(.02, float(tint.mean())), .5, 2.2); here = (g[0] * (1 - f) + g[1] * f) * .45 + tint * (1.12 - .24 * f) * .55; C = lin(calm(G.colour(E, N, 1))); pic = G.share(E, N)
    own = 1 - step(25, 380, np.hypot(X, Y)); C = C * (1 - own[..., None]) + here * own[..., None]; A = pic * (1 - own)
    m = s.material('wall', rough=.92, bump=.3, scale=.35, spec=.08); t = m.node_tree; n_, L = t.nodes.new, t.links.new; b = t.nodes['Principled BSDF']; at = next(q for q in t.nodes if q.type == 'VERTEX_COLOR'); im = n_('ShaderNodeTexImage'); im.image = R['image']('wall', calm(G.levels[0]['C'])); im.extension = 'EXTEND'; uv = n_('ShaderNodeUVMap'); uv.uv_map = 'pic'; L(uv.outputs[0], im.inputs[0])
    mx = n_('ShaderNodeMix'); mx.data_type = 'RGBA'; L(at.outputs['Alpha'], mx.inputs['Factor']); ins = [q for q in mx.inputs if q.type == 'RGBA']; L(at.outputs['Color'], ins[0]); L(im.outputs['Color'], ins[1]); L(next(q for q in mx.outputs if q.type == 'RGBA'), b.inputs['Base Color'])
    # cracks and ledges of the rock, finer than heights and pictures: only on steep ground and not near the camera
    N_ = lambda kind, op=None, **v: (lambda q: ([setattr(q, 'operation', op)] if op else None, [setattr(q.inputs[int(k[1:])], 'default_value', x) for k, x in v.items()], q)[2])(n_(kind))
    geo = n_('ShaderNodeNewGeometry'); xyz = n_('ShaderNodeSeparateXYZ'); L(geo.outputs['Normal'], xyz.inputs[0]); st = n_('ShaderNodeMapRange'); L(xyz.outputs['Z'], st.inputs[0]); st.inputs[1].default_value, st.inputs[2].default_value, st.inputs[3].default_value, st.inputs[4].default_value = .9, .6, 0, 1; am = N_('ShaderNodeMath', 'MULTIPLY'); L(st.outputs[0], am.inputs[0]); L(at.outputs['Alpha'], am.inputs[1])
    sc_ = N_('ShaderNodeVectorMath', 'MULTIPLY', _1=(1, 1, .45)); L(geo.outputs['Position'], sc_.inputs[0]); nz = n_('ShaderNodeTexNoise'); nz.noise_type = 'RIDGED_MULTIFRACTAL' if 'RIDGED_MULTIFRACTAL' in nz.bl_rna.properties['noise_type'].enum_items else 'FBM'; nz.inputs['Scale'].default_value = .018; nz.inputs['Detail'].default_value = 7; L(sc_.outputs[0], nz.inputs['Vector'])
    bp = n_('ShaderNodeBump'); bp.inputs['Distance'].default_value = 22; L(nz.outputs[0], bp.inputs['Height']); L(am.outputs[0], bp.inputs['Strength']); old = b.inputs['Normal'].links[0].from_node; L(bp.outputs['Normal'], old.inputs['Normal']); dk = N_('ShaderNodeMapRange'); L(nz.outputs[0], dk.inputs[0]); dk.inputs[1].default_value, dk.inputs[2].default_value, dk.inputs[3].default_value, dk.inputs[4].default_value = .1, .9, .62, 1.2
    mk = n_('ShaderNodeMix'); L(am.outputs[0], mk.inputs[0]); mk.inputs[2].default_value = 1; L(dk.outputs[0], mk.inputs[3]); vs = N_('ShaderNodeVectorMath', 'SCALE'); L(b.inputs['Base Color'].links[0].from_socket, vs.inputs[0]); L(mk.outputs[0], vs.inputs['Scale']); L(vs.outputs[0], b.inputs['Base Color'])
    ob = s.mesh('ground', np.stack([X, Y, Z], -1), s.quads(*X.shape), np.concatenate([C, A[..., None]], -1), s.fog(s.grain(m, ((.012, .22), (.35, .2), (6, .2))), 30000, .85)); lay = ob.data.uv_layers.new(name='pic'); gx_, gy_ = G.px(E, N, G.levels[0]['pic']); h, w = G.levels[0]['C'].shape[:2]; UV = np.stack([(gx_ + .5) / w, 1 - (gy_ + .5) / h], -1).reshape(-1, 2)
    idx = np.empty(len(ob.data.loops), np.int32); ob.data.loops.foreach_get('vertex_index', idx); lay.data.foreach_set('uv', UV[idx].astype(np.float32).ravel())
    s.z = lambda x, y: height(x, y); s.G = None; act = [tuple(q) for q in o['plan']] if o.get('plan') else o.get('action', 'look'); talks = act == 'talk' or isinstance(act, list) and any(q[1] == 'talk' for q in act); face = o.get('face') or ('camera' if talks or act in ('wave', 'point', 'salute') or isinstance(act, list) else 'wall'); sp = o.get('speech'); ts = np.arange(0, s.dur + .08, .08)
    speech = ([sp['step'], sp['a']] if sp else [.08, [float(abs(math.sin(q * 8.5)) * (.55 + .45 * math.sin(q * 3.1))) for q in ts]]) if talks else None; s.person('hero', s.c(0), 0, 0, 0 if face == 'wall' else math.pi, act, speech=speech)
    s.litter(.8, 26, -10, 60, {'grass': 1300, 'snow': 120}.get(s.kind, 420))
    R['follow']['hero'] = {1: Vector((0, 0, 0))}; tip = Vector((0, dist, top - z0)); R['follow']['peak'] = {1: tip}
    # the camera: from close behind the person back and down, until feet and top are both in the picture
    size = s.size(1.75) / 1.75; up = math.degrees(math.atan2(top - z0, dist)); d, h_ = 6.2 * size, 1.15 * size; low = math.degrees(math.atan2(h_, d)); F = 40.0
    while F < 88:
        k = math.tan(math.radians(F / 2)); p = up - math.degrees(math.atan(.66 * k))
        if p + low <= math.degrees(math.atan(.7 * k)): break
        F += .5
    sd = -1 if int(o.get('seed', 3)) % 2 == 0 else 1
    def key(t, x, d, h_, p, F, ease='inOut'): q = math.radians(p); return {'t': t, 'ease': ease, 'pos': [x, h_, d], 'look': [x, h_ + 8 * math.sin(q), d - 8 * math.cos(q)], 'fov': F}
    if not o.get('ownCamera'): R['spec']['camera'] = [key(0, .35 * sd * size, 2.5 * size, 1.62 * size, max(0, p * .15), min(F, 52)), key(s.dur * .72, .75 * sd * size, d, h_, p, F), key(s.dur, .85 * sd * size, d * 1.05, h_, p, F + .6, 'linear')]
