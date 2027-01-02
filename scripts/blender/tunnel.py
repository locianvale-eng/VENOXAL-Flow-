"""The cut Earth: a globe that opens on the plane through two cities, its layers, the straight tunnel between them and a person who falls through it.
Depth, speed and time are real (gravity.py). Also here: the way up a tunnel towards daylight, and the edge of the hole."""
import math, os
import bpy, numpy as np
from mathutils import Matrix, Vector
from cutaway import fbm, ridge, step
from gravity import Fall, unit
from landmask import land_mask

def _math(t):
    def ma(op, a, b=0.0, clamp=False):
        q = t.nodes.new('ShaderNodeMath'); q.operation = op; q.use_clamp = clamp
        for i, v in enumerate((a, b)): (setattr(q.inputs[i], 'default_value', float(v)) if isinstance(v, (int, float)) else t.links.new(v, q.inputs[i]))
        return q.outputs[0]
    return ma


def _surface(s, axes, sweep=None, fine=False):
    """satellite picture on the ball; sweep = [(frame, x)]: everything right of x is gone, with a glowing edge"""
    im = bpy.data.images.get('earth_sharp')
    if not im:
        W, H = 4096, 2048; maps = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps')
        def read(name): i = bpy.data.images.load(os.path.join(maps, name)); i.scale(W, H); q = np.empty(W * H * 4, np.float32); i.pixels.foreach_get(q); bpy.data.images.remove(i); return q.reshape(H, W, 4)[..., :3]
        k = land_mask(os.path.join(maps, 'world-hd.json'), W, H)[..., None]; sea = np.clip(read('ocean.webp') * 1.5 + np.array([.02, .085, .17], np.float32), 0, 1); px = np.ones((H, W, 4), np.float32)      # in the land picture the colours run out over the sea, in the sea picture over the land
        px[..., :3] = np.clip(read('satellite-fine.webp' if fine else 'satellite.webp') * 1.35, 0, 1) * k + sea * (1 - k); im = bpy.data.images.new('earth_sharp', W, H); im.pixels.foreach_set(px.ravel()); im.update(); im.pack()
    m = bpy.data.materials.new('earth'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes.new, t.links.new; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = .62; ma = _math(t); g = N('ShaderNodeNewGeometry'); co = []
    for a, k in zip(axes, (1, -1, 1)): d = N('ShaderNodeVectorMath'); d.operation = 'DOT_PRODUCT'; d.inputs[1].default_value = tuple(float(q) * k for q in a); L(g.outputs['Position'], d.inputs[0]); co.append(d.outputs['Value'])
    v = N('ShaderNodeCombineXYZ'); [L(q, v.inputs[i]) for i, q in enumerate(co)]; e = N('ShaderNodeTexEnvironment'); e.image = im; L(v.outputs[0], e.inputs['Vector']); L(e.outputs[0], b.inputs['Base Color']); out = t.nodes['Material Output']
    rim = N('ShaderNodeLayerWeight'); rim.inputs[0].default_value = .22; air = N('ShaderNodeEmission'); air.inputs[0].default_value = (.20, .52, 1, 1); L(ma('MULTIPLY', ma('POWER', rim.outputs['Facing'], 2.0), 1.15) if fine else ma('MULTIPLY', rim.outputs['Facing'], 1.0), air.inputs[1]); ad = N('ShaderNodeAddShader'); L(b.outputs[0], ad.inputs[0]); L(air.outputs[0], ad.inputs[1]); last = ad.outputs[0]
    if sweep:
        x = N('ShaderNodeSeparateXYZ'); L(g.outputs['Position'], x.inputs[0]); nz = N('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = .35; L(g.outputs['Position'], nz.inputs['Vector']); k = N('ShaderNodeValue'); far = ma('SUBTRACT', ma('ADD', x.outputs[0], ma('MULTIPLY', nz.outputs[0], 4)), k.outputs[0])
        for f, q in sweep: k.outputs[0].default_value = q; k.outputs[0].keyframe_insert('default_value', frame=f)
        hot = N('ShaderNodeEmission'); hot.inputs[0].default_value = (1, .42, .08, 1); hot.inputs[1].default_value = 7; a = N('ShaderNodeMixShader'); L(ma('GREATER_THAN', far, -1.1), a.inputs[0]); L(last, a.inputs[1]); L(hot.outputs[0], a.inputs[2]); tr = N('ShaderNodeBsdfTransparent'); c = N('ShaderNodeMixShader'); L(ma('GREATER_THAN', far, 0), c.inputs[0]); L(a.outputs[0], c.inputs[1]); L(tr.outputs[0], c.inputs[2]); last = c.outputs[0]
    L(last, out.inputs[0]); return m


def _old_stars(s):
    rnd = np.random.default_rng(4); V, Fc = [], []
    for i in range(420): p = np.array([rnd.uniform(-210, 210), 190 + rnd.uniform(0, 60), rnd.uniform(-250, 250)]); q = rnd.uniform(.10, .34) * (2.0 if i % 23 == 0 else 1); b = len(V); V += [p + np.array(d) * q for d in ((-1, 0, 0), (0, 0, 1), (1, 0, 0), (0, 0, -1))]; Fc.append((b, b + 1, b + 2, b + 3))
    s.mesh('stars', np.array(V), Fc, np.ones((len(V), 3)), s.material('stars', emit=2.2), smooth=False)


def _space(W=8192, H=4096):
    """"earth": "fine": the real Milky Way and about 60,000 round stars all around, seen by the camera only, so the light stays as it is"""
    rnd = np.random.default_rng(4); im = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps/milkyway.webp')); w, h = im.size; way = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(way); bpy.data.images.remove(im); way = way.reshape(h, w, 4)[..., :3] ** 2.1
    def band(lon, lat):      # longitude and latitude in the galaxy; the band lies aslant behind the Earth
        x, y, z = np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat); c, q = math.cos(.62), math.sin(.62); x, z = x * c + z * q, z * c - x * q; c, q = math.cos(.25), math.sin(.25); y, z = y * c + z * q, z * c - y * q
        return ((.5 - np.arctan2(y, x) / (2 * np.pi)) * w).astype(int) % w, np.clip((.5 + np.arcsin(np.clip(z, -1, 1)) / np.pi) * h, 0, h - 1).astype(int)
    lon, lat = np.meshgrid((np.arange(W // 4) + .5) / (W // 4) * 2 * np.pi - np.pi, (np.arange(H // 4) + .5) / (H // 4) * np.pi - np.pi / 2); i, j = band(lon, lat); sky = np.ones((H, W, 4), np.float32); sky[..., :3] = np.repeat(np.repeat(way[j, i], 4, 0), 4, 1) * .42 + np.array([.0008, .0016, .0042], np.float32)
    n = 130000; lat = np.arcsin(rnd.uniform(-1, 1, n)); lon = rnd.uniform(-np.pi, np.pi, n); i, j = band(lon, lat); ok = rnd.random(n) < .36 + 1.6 * way[j, i].mean(-1); lon, lat = lon[ok], lat[ok]; n = len(lon)
    e = rnd.random(n); light = .12 + .9 * e ** 6 + 1.6 * (e > .996); size = .52 + .18 * e + .45 * (e > .996); warm = rnd.random(n)[:, None]; col = np.where(warm < .5, np.array([.68, .80, 1]) * (1 - warm * 2) + warm * 2, (2 - warm * 2) + np.array([1, .82, .62]) * (warm * 2 - 1)); x, y = (lon + np.pi) / (2 * np.pi) * W - .5, (lat + np.pi / 2) / np.pi * H - .5; wide = 1 / np.maximum(.25, np.cos(lat)); x0, y0 = np.round(x).astype(int), np.round(y).astype(int)
    for dy in range(-4, 5):
        for dx in range(-7, 8):
            a = light * np.exp(-.5 * (((x0 + dx - x) / wide) ** 2 + (y0 + dy - y) ** 2) / size ** 2); k = a > .004; np.add.at(sky, (np.clip(y0[k] + dy, 0, H - 1), (x0[k] + dx) % W), np.concatenate([(a[:, None] * col)[k], np.zeros((k.sum(), 1))], 1))
    out = bpy.data.images.new('space', W, H); np.clip(sky, 0, 1, out=sky); sky[..., :3] = np.where(sky[..., :3] <= .0031308, sky[..., :3] * 12.92, 1.055 * sky[..., :3] ** (1 / 2.4) - .055); out.pixels.foreach_set(sky.ravel()); out.update(); out.pack()
    t = bpy.context.scene.world.node_tree; end = next(q for q in t.nodes if q.type == 'OUTPUT_WORLD'); was = end.inputs[0].links[0].from_socket; N, L = t.nodes.new, t.links.new; e = N('ShaderNodeTexEnvironment'); e.image = out; b = N('ShaderNodeBackground'); L(e.outputs[0], b.inputs[0]); m = N('ShaderNodeMixShader'); L(N('ShaderNodeLightPath').outputs[0], m.inputs[0]); L(was, m.inputs[1]); L(b.outputs[0], m.inputs[2]); L(m.outputs[0], end.inputs[0])


def _half(s, front, R, m):
    w = np.linspace(0, 2 * math.pi, 361); a = np.linspace(0, math.pi / 2, 120); W, A = np.meshgrid(w, a); y = np.cos(A) * (-1 if front else 1); V = np.stack([np.sin(A) * np.cos(W), y, np.sin(A) * np.sin(W)], -1) * R; ob = s.mesh('earth', V, s.quads(*W.shape), np.ones((*W.shape, 3)), m); ob.visible_shadow = not front; return ob


def earth(s):
    """o: a, b = [lon, lat], names = [a, b], closed (starts as a whole globe), run = [first minute, last minute], gravity, close, layers"""
    o, R, fps, dur = s.o, 27.0, s.fps, s.dur; A, B = np.array(unit(o['a'])), np.array(unit(o['b'])); half = math.acos(max(-1, min(1, float(A @ B)))) / 2; F = lambda t: max(1, int(round(t * fps)) + 1)
    up = A + B; up /= np.linalg.norm(up); side = 1.0; right = A - B; right /= np.linalg.norm(right); front = np.cross(right, up); north = np.array([0, 0, 1.0])      # the plane of the cut: both cities and the middle of the Earth
    if (np.cross(north, up + front * .7) @ right) < 0: right, front, side = -right, -front, -1.0      # seen from outside with north up, east is on the right
    frame = np.stack([right, -front, up]); axes = frame.T; fall = Fall(half); X, Z = R * math.sin(half), R * math.cos(half); opens = bool(o.get('closed')); fine = bool(o.get('fine')); t0, t1 = (.06 * dur, .30 * dur) if opens else (0, 0)
    _half(s, False, R, _surface(s, axes, fine=fine))
    if opens: fr = _half(s, True, R, _surface(s, axes, [(1, R + 6), (F(t0), R + 6), (F(t1), -R - 3)], fine)); fr.hide_render = False; fr.keyframe_insert('hide_render', frame=1); fr.hide_render = True; fr.keyframe_insert('hide_render', frame=F(t1) + 2); bpy.context.scene.cycles.transparent_max_bounces = 12
    # the cut face: crust (thicker than it is, or nobody would see it), upper and lower mantle, outer and inner core
    r = np.linspace(0, 1, 420); w = np.linspace(0, 2 * math.pi, 721); W, Q = np.meshgrid(w, r); stops = [(0, '#fff6cf'), (.18, '#ffe48a'), (.20, '#ffb83a'), (.53, '#ff8a1e'), (.56, '#d9481c'), (.88, '#a92c18'), (.905, '#7d2216'), (.975, '#5c2117'), (.982, '#3a2a22'), (1, '#57402f')]; C = np.stack([np.interp(Q + .004 * fbm(W * 14 / math.pi, Q * 4, 4), [q for q, _ in stops], [s.col(c)[i] for _, c in stops]) for i in range(3)], -1)
    PX, PZ = Q * np.cos(W) * R, Q * np.sin(W) * R; C = C * (.78 + .44 * (fbm(PX * .22 + 9, PZ * .22 + 9, 6) + .5))[..., None]; s.mesh('slice', np.stack([PX, np.zeros_like(PX), PZ], -1), s.quads(*W.shape), np.clip(C, 0, 1), s.material('slice', .85, bump=.25, scale=.7, emit=.62)); line = s.tube([(math.cos(q) * R, -.05, math.sin(q) * R) for q in np.linspace(0, 2 * math.pi, 361)[:-1]], .16, s.col('#9fd8ff'), closed=True, emit=1.1)
    if opens: [(setattr(line, 'hide_render', h), line.keyframe_insert('hide_render', frame=f)) for f, h in ((1, True), (F(t1), False))]
    if fine: _space()
    else: _old_stars(s)
    # the tunnel grows out of the first city
    hold = bpy.data.objects.new('tunnel', None); bpy.context.scene.collection.objects.link(hold); hold.location = (X * side, 0, Z); wide = 2.3; d = -side; L2 = 2 * X
    for ob in (s.box(0, d, -.5, -.3, -wide, wide, '#0f2f45', rough=1, emit=.55), s.box(0, d, -.75, -.55, wide - .18, wide + .18, '#8ff0ff', emit=3.2), s.box(0, d, -.75, -.55, -wide - .18, -wide + .18, '#8ff0ff', emit=3.2)): ob.parent = hold
    grow = [(t1 + .02 * dur, .002), (min(.72 * dur, t1 + 2.6), 1)] if opens else [(0, 1)]
    if opens: hold.hide_render = False
    for t, k in ([(0, .00001)] if opens else []) + grow: hold.scale = (L2 * k, 1, 1); hold.keyframe_insert('scale', frame=F(t))
    for x, name, t in ((X * side, o['names'][0], t1 if opens else 0), (-X * side, o['names'][1], grow[-1][0] if opens else 0)):
        k = x / X; s.pop(s.ball_(x * 1.01, -.9, Z * 1.01, 1.05, '#ffd23f', emit=1.6), t); s.text(name.upper(), x + k * 1.5 if len(name) < 7 else x - k * (len(name) - 7) * .9, Z + 6.2, 3.3, 'CENTER', y=-2.2, t=t)
    close = bool(o.get('close')); board = bpy.data.objects.new('board', None); bpy.context.scene.collection.objects.link(board)
    if o.get('layers'): [s.text(n, 0, z, 2.7, 'CENTER', y=-1.2, t=.70 * dur) for n, z in (('CORE', -1.2), ('MANTLE', -20.3))]
    if not o.get('run'): s.R['follow']['hero'] = {1: Vector((0, 0, 0))}; return
    # the person: as real as elsewhere, only a giant, or nobody would see them
    lamps = []; size = float(o.get('figure', 9.0)); root = s.person('hero', s.c(), 0, 0, 0, 'fall', size=size); m0, m1 = [float(q) for q in o['run']]; clock = lambda u: m0 + (m1 - m0) * (u * u if m0 == 0 else u); keep = s.R['follow']['hero'] = {}; [setattr(q, 'visible_shadow', False) for q in root.children_recursive];
    for dx, dz, e in ((4, 5, 9000), (-5, -3, 5000)):      # own light, the sun stands beside the globe
        l = bpy.data.lights.new('lamp', 'POINT'); l.energy = e; l.shadow_soft_size = 2; lo = bpy.data.objects.new('lamp', l); bpy.context.scene.collection.objects.link(lo); lo['dx'], lo['dz'] = dx, dz; lamps.append(lo)
    old = None; arrow = None
    if o.get('gravity'):
        arrow = bpy.data.objects.new('pull', None); bpy.context.scene.collection.objects.link(arrow); z0, z1 = -4.2, -11.5; parts = [s.box(-.42, .42, -3.2, -2.8, z1 + 2, z0, '#ffe14a', emit=1.6), s.mesh('tip', [(-1.5, -3.2, z1 + 2.1), (1.5, -3.2, z1 + 2.1), (0, -3.2, z1)], [(0, 1, 2)], np.repeat(s.col('#ffe14a')[None], 3, 0), s.material('tip', emit=1.6), smooth=False)]
        for p in parts: p.parent = arrow; p.visible_shadow = False
    for f in range(1, s.n + 1):
        t = (f - 1) / max(1, s.n - 1); x, v, deep, way = fall.at(clock(t)); go = -side * way; old = go if old is None else old + (go - old) * min(1, 9 / fps); th = math.acos(max(-1, min(1, old))); q = X * side * -x * 1.0
        zax = Vector((math.cos(th), 0, math.sin(th))).normalized(); yax = Vector((0, -1, -.35)); yax = (yax - zax * yax.dot(zax)).normalized(); xax = yax.cross(zax); M = Matrix((xax, yax, zax)).transposed(); p = Vector((q, -3.0, Z)) - zax * size * .5
        root.location = p; root.rotation_euler = M.to_euler('XYZ') if f == 1 else M.to_euler('XYZ', root.rotation_euler); root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_euler', frame=f); keep[f] = Vector((q, 0, Z))
        if arrow: arrow.location = (q, 0, Z); arrow.rotation_euler = (0, math.atan2(q, Z), 0); arrow.keyframe_insert('location', frame=f); arrow.keyframe_insert('rotation_euler', frame=f)
        for lo in lamps: lo.location = (q + lo['dx'], -13, Z + lo['dz']); lo.keyframe_insert('location', frame=f)
        board.location = (q if close else 0, 0, 0); board.keyframe_insert('location', frame=f)
    for ob in (root, board, arrow, *lamps):
        if ob: s.linear(ob)
    if o.get('numbers') is False: return
    n = int(max(4, min(44, dur * 5))); rows = ((35.5, 4.8, '#ffffff'), (30.4, 2.7, '#ffe14a')) if close else ((39.0, 7.0, '#ffffff'), (31.8, 3.7, '#ffe14a'))      # above the globe: the captions lie below
    shown = []
    for i in range(n + 1):
        minute = clock(i / n); _, v, deep, _ = fall.at(minute); shown.append((dur * i / n, [f'{v:.1f} km/s', f'{round(minute)} min   {round(deep, -1 if deep >= 100 else 0):,.0f} km deep'] if m1 - m0 < 60 else [f'{v:.1f} km/s', f'{minute / 60:.1f} hours' if minute >= 60 else f'{round(minute)} min']))
    for j, (z, big, colour) in enumerate(rows):
        i = 0
        while i <= n:
            e = i + 1
            while e <= n and shown[e][1][j] == shown[i][1][j]: e += 1
            old_ = set(bpy.data.objects); s.text(shown[i][1][j].replace(' ', '\u00a0'), 0, z, big, 'CENTER', y=-4.0, colour=colour); a, b = F(shown[i][0]), F(shown[e][0]) if e <= n else None
            for ob in set(bpy.data.objects) - old_:
                ob.parent = board
                for f, hide in ((1, a > 1), (a, False)) + (((b, True),) if b else ()): ob.hide_render = hide; ob.keyframe_insert('hide_render', frame=f)
            i = e


def rise(s, daylight):
    """up through the tunnel: the lamps pass slower and slower. daylight = the mouth is near"""
    h = s.size(1.75); v0, v1 = (9.0, .8) if daylight else (30.0, 3.0); T = s.dur; way = lambda t: v0 * t - (v0 - v1) * t * t / (2 * T); end = way(T); top = end + (9.5 if daylight else 160); low = -75.0; root = s.person('hero', s.c(), 0, 0, 0, 'fall', size=h); s.air = tuple(s.col('#dcefff' if daylight else '#2a1410'))
    def at(t): p = .22 * math.sin(t * 1.7) - .12; a = .5 * math.sin(t * .7); return (0, 0, way(t) * 1.0, a, p, .10 * math.sin(t * 2.3))
    s.move(root, at, 'hero'); s.R['follow']['hero'] = {f: Vector((0, 0, way((f - 1) / s.fps))) for f in range(1, s.n + 1)}; R = 2.9; n, m = 84, int(min(1500, (top - low) / .16)); a = np.linspace(0, 2 * math.pi, n); z = np.linspace(top, low, m); A, Z = np.meshgrid(a, z); ca, sa = np.cos(A), np.sin(A)
    rr = R * (1 + .07 * fbm(ca * 2 + 9, sa * 2 + Z * .5 + 9, s.seed + 4, 4) + .04 * fbm(ca * 6 + 3, sa * 6 + Z * 1.6, 8, 3)); seams = step(.62, .74, ridge(ca * 1.7 + 4, sa * 1.7 + Z * .33, 6, 4))[..., None]; u = step(-40, 30, Z - (end - 50 if daylight else end + 400))[..., None]; C = s.col('#5a2f22') * (1 - u) + s.col('#7d6a55') * u; C = C * (1 + .8 * fbm(ca * 5, sa * 5 + Z * 1.4, 12, 4)[..., None]) * (1 - .5 * seams)
    s.mesh('shaft', np.stack([rr * ca, rr * sa, Z], -1), s.quads(m, n), np.clip(C, 0, 1), s.fog(s.material('shaft', rough=.9, bump=.8, scale=2), 60 if not daylight else 900)); ring = [(math.cos(q) * R * .965, math.sin(q) * R * .965) for q in np.linspace(0, 2 * math.pi, 49)[:-1]]
    for zz in np.arange(low, top - (5 if daylight else 0), 7.0): s.tube([(x, y, zz) for x, y in ring], .05, s.col('#ffd9a0' if daylight else '#ff8a3c'), closed=True, emit=3.0 if daylight else 5.0, sides=6)
    disc = lambda name, z_, r, c, e: s.mesh(name, [(r * math.cos(q), r * math.sin(q), z_) for q in np.linspace(0, 2 * math.pi, 49)[:-1]], [tuple(range(48))], np.tile(s.col(c), (48, 1)), s.material(name, emit=e), smooth=False)
    disc('deep', low + 1, 4, '#ff7a2a', 3.0)
    if daylight:
        disc('sky', top + 2.0, 9, '#9fd2ff', 1.9); q = np.linspace(0, 2 * math.pi, 181); k = np.linspace(0, 1, 7); Q, K = np.meshgrid(q, k); r_ = R * 1.02 + K * 1.6; rim = .35 * fbm(np.cos(Q) * 3 + 5, np.sin(Q) * 3 + 5, 3); s.mesh('turf', np.stack([r_ * np.cos(Q), r_ * np.sin(Q), top + .15 + rim - K * .1], -1), s.quads(7, 181), np.tile(s.col('#5d8a3a'), (7 * 181, 1)).reshape(7, 181, 3), s.material('turf', emit=.25))
        rnd = s.rnd      # blades of grass hang over the mouth
        V, Fc = [], []
        for _ in range(520): w = rnd.uniform(0, 6.28); r0 = R * rnd.uniform(.97, 1.05); l = rnd.uniform(.25, .8); b = len(V); c_, s_ = math.cos(w), math.sin(w); V += [(r0 * c_ - .03 * s_, r0 * s_ + .03 * c_, top), (r0 * c_ + .03 * s_, r0 * s_ - .03 * c_, top), ((r0 - l) * c_, (r0 - l) * s_, top - l * rnd.uniform(.1, .7))]; Fc.append((b, b + 1, b + 2))
        s.mesh('grass', np.array(V), Fc, np.repeat(s.col('#6ea544')[None], len(V), 0) * np.repeat(rnd.uniform(.6, 1.2, (len(Fc), 1)), 3, 0), s.material('grass', emit=.2), smooth=False)
        l = bpy.data.lights.new('day', 'AREA'); l.energy = 2600; l.size = 5; l.color = (.86, .94, 1); ob = bpy.data.objects.new('day', l); ob.location = (0, 0, top + 1.5); bpy.context.scene.collection.objects.link(ob)
    for x, y, z_, e, c in ((1.2, -1.4, 1.9, 330, (1, .93, .82)), (-1.2, 1.2, -1.8, 420 if daylight else 260, (1, .62, .38))):
        l = bpy.data.lights.new('lamp', 'POINT'); l.energy = e; l.color = c; l.shadow_soft_size = .5; ob = bpy.data.objects.new('lamp', l); bpy.context.scene.collection.objects.link(ob); s.move(ob, lambda t, x=x, y=y, z_=z_: (x, y, way(t) + z_, 0, 0, 0))


def edge(s):
    """comes up out of the hole, slower and slower, and stops with the fingers at the rim. plan = [[second, metres below the edge] or [second, 'reach']]"""
    h = s.size(1.75); R = 1.7; s.land(4000, 0, road=9, hills=.9); g = bpy.data.objects['ground']; import bmesh; bm = bmesh.new(); bm.from_mesh(g.data)
    for _ in range(7): bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .16 and ((e.verts[0].co + e.verts[1].co) / 2).xy.length < R * 1.3 + e.calc_length() * .8], cuts=1, use_grid_fill=True)
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if math.hypot(q.co.x, q.co.y) < R + .12], context='VERTS'); bm.to_mesh(g.data); bm.free()
    n, m = 96, 90; a = np.linspace(0, 2 * math.pi, n); z = -np.concatenate([[.05, 0, 0, .06], np.linspace(.2, 60, m - 4)]); A, Z = np.meshgrid(a, z); ca, sa = np.cos(A), np.sin(A); rr = R * (1 + .07 * fbm(ca * 2 + 9, sa * 2 + Z * .8 + 9, s.seed + 4, 4) + .05 * fbm(ca * 7 + 3, sa * 7 + Z * 2.5, 8, 3)); out = np.array([.6, .28, .08, 0])[:, None]; rr[:4] = rr[4] + out
    C = s.col('#7a5636') * (1 + .9 * fbm(ca * 5, sa * 5 + Z * 1.7, 12, 4)[..., None]); s.mesh('shaft', np.stack([rr * ca, rr * sa, Z + .12 * np.exp(-(Z / .1) ** 2)], -1), s.quads(m, n), np.clip(C, 0, 1), s.material('shaft', rough=.95, bump=.8, scale=2)); s.box(-3, 3, -3, 3, -61, -59.5, '#120b06')
    plan = s.o.get('plan') or [[0, 6], [s.dur * .55, 1], [s.dur * .6, 'reach'], [s.dur * .8, 0]]; reach = next((float(t) for t, k in plan if k == 'reach'), s.dur * .6); P = sorted((float(t), float(k)) for t, k in plan if k != 'reach'); P = ([(0.0, P[0][1] + 1.5)] if P[0][0] > .05 else []) + P; tt, mm = np.array([p[0] for p in P]), np.array([p[1] for p in P])
    if len(tt) > 1: dd = np.diff(mm) / np.maximum(np.diff(tt), 1e-3); sl = np.concatenate([[dd[0]], [0 if a_ * b_ <= 0 else 2 * a_ * b_ / (a_ + b_) for a_, b_ in zip(dd[:-1], dd[1:])], [0]])      # one smooth way through all marks, at rest at the last one
    def below(t):
        if len(tt) < 2 or t >= tt[-1]: return mm[-1]
        i = max(0, int(np.searchsorted(tt, t, 'right')) - 1); H = tt[i + 1] - tt[i]; u = (t - tt[i]) / H; return (2 * u ** 3 - 3 * u * u + 1) * mm[i] + (u ** 3 - 2 * u * u + u) * H * sl[i] + (3 * u * u - 2 * u ** 3) * mm[i + 1] + (u ** 3 - u * u) * H * sl[i + 1]
    y0 = R * .56; tall = h * 1.10      # with the arm up the finger tips are about that far above the feet
    far = lambda t: step(8.5, 2.5, below(t)); at = lambda t: (.0, -.75 + (y0 + .75) * float(far(t)), -tall - below(t) * .8 + .015 * math.sin(t * 2), 0, -.06 + .05 * math.sin(t * 1.3), .03 * math.sin(t * 1.9)); root = s.person('hero', s.c(), 0, y0, 0, [(0, 'fall'), (max(.05, reach - .1), 'reach')], size=h); s.move(root, at, 'hero'); s.R['follow']['hero'] = {1: Vector((0, 0, 0))}
    l = bpy.data.lights.new('lamp', 'POINT'); l.shadow_soft_size = .6; l.color = (1, .95, .86); l.energy = 260; ob = bpy.data.objects.new('lamp', l); bpy.context.scene.collection.objects.link(ob); s.move(ob, lambda t: (.3, .9, min(at(t)[2] + 3.4, .9), 0, 0, 0)); s.trees(120, ['broad', 'conifer', 'bush'], 11, 240, -200, 60)
