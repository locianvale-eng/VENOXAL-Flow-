"""shot.city: the real buildings of a place (OpenStreetMap) with heights, windows that light up in the evening, streets with lines and pavements,
trees, street lamps and parked cars, on the satellite ground. Everything is made from the map data and a fixed seed."""
import bpy, json, math, time
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

ROAD_W = {'motorway': 15, 'trunk': 13, 'primary': 12, 'secondary': 10, 'tertiary': 9, 'residential': 7, 'unclassified': 7, 'living_street': 5.5, 'service': 4, 'pedestrian': 7}
WALLS = ['#b9a88f', '#a9978a', '#c9bfae', '#8d7b6c', '#9c9a95', '#d3cab9', '#7f5f4e', '#a5744f', '#b8b4ac', '#6f7479']
INDIA = ['#e3cfa4', '#d9a05f', '#e0b7a8', '#a9c4c9', '#b9cfae', '#c9744f', '#efe4cb', '#b5583f', '#d8c06a', '#cdbfb0']      # lime wash and paint: cream, ochre, pink, pale blue and green, brick
ROOFS = ['#5c5a57', '#6d6963', '#4a4b4e', '#7b746a', '#84807a', '#57504a']

def _h(*a):
    s = math.sin(sum(v * k for v, k in zip(a, (12.9898, 78.233, 37.719)))) * 43758.5453; return s - math.floor(s)

def _nodes(m):
    m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links
    def new(kind, **kw):
        n = N.new(kind)
        for k, v in kw.items(): setattr(n, k, v)
        return n
    def mth(op, *xs):
        n = N.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate(xs):
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[0]
    def mix(f, a, b):
        n = N.new('ShaderNodeMix'); n.data_type = 'RGBA'
        for i, v in ((0, f), (6, a), (7, b)):
            if isinstance(v, (int, float, tuple)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[2]
    return t, N, L, new, mth, mix

def fill(env, m, shader, col):
    """light that comes back from the houses across the street: few light bounces are counted, the shaded side would be black"""
    N, L = m.node_tree.nodes, m.node_tree.links; e = N.new('ShaderNodeEmission'); a = N.new('ShaderNodeAddShader'); e.inputs[1].default_value = env['fill']
    if isinstance(col, (tuple, list)): e.inputs[0].default_value = tuple(col)
    else: L.new(col, e.inputs[0])
    L.new(shader, a.inputs[0]); L.new(e.outputs[0], a.inputs[1]); return a.outputs[0]

def facade(env, lit, india=False):
    """walls: uv in metres (along the wall, up from the ground); colour attribute "b": wall colour, alpha = number of the building 0 to 1; attribute "s": 1 = glass tower, -1 = nobody at home"""
    lin = env['lin']; m = bpy.data.materials.new('city wall'); t, N, L, new, mth, mix = _nodes(m); b = N['Principled BSDF']
    uv = new('ShaderNodeUVMap', uv_map='m'); sp = new('ShaderNodeSeparateXYZ'); L.new(uv.outputs[0], sp.inputs[0]); u, v = sp.outputs[0], sp.outputs[1]
    ca = new('ShaderNodeVertexColor', layer_name='b'); idn = ca.outputs['Alpha']; ga = new('ShaderNodeAttribute', attribute_name='s'); glass = mth('MAXIMUM', ga.outputs['Fac'], 0.0)
    # width of a window axis differs from house to house
    wide = mth('ADD', 2.5, mth('MULTIPLY', mth('FRACT', mth('MULTIPLY', idn, 17.0)), 1.4)); cu = mth('DIVIDE', u, wide); cv = mth('DIVIDE', mth('SUBTRACT', v, 4.2), 3.3)
    shop = mth('LESS_THAN', v, 4.2); fu, fv = mth('FRACT', cu), mth('FRACT', cv)
    mu = mth('SUBTRACT', 0.27, mth('MULTIPLY', glass, 0.22)); mv = mth('SUBTRACT', 0.22, mth('MULTIPLY', glass, 0.15))
    ins = lambda f, a: mth('MULTIPLY', mth('GREATER_THAN', f, a), mth('LESS_THAN', f, mth('SUBTRACT', 1.0, a)))
    win = mth('MULTIPLY', ins(fu, mu), ins(fv, mv)); sfu = mth('FRACT', mth('DIVIDE', u, 4.6)); sw = mth('MULTIPLY', ins(sfu, 0.09), mth('MULTIPLY', mth('GREATER_THAN', v, 0.7), mth('LESS_THAN', v, 3.3)))
    # far away single windows are smaller than a dot of the picture: an even mix, no shimmering
    cam = new('ShaderNodeCameraData'); mr = new('ShaderNodeMapRange'); mr.inputs[1].default_value = 900; mr.inputs[2].default_value = 2600; L.new(cam.outputs['View Distance'], mr.inputs[0])
    w0 = mth('ADD', mth('MULTIPLY', win, mth('SUBTRACT', 1.0, shop)), mth('MULTIPLY', sw, shop)); w = mth('ADD', mth('MULTIPLY', w0, mth('SUBTRACT', 1.0, mr.outputs[0])), mth('MULTIPLY', mr.outputs[0], 0.28))
    cid = new('ShaderNodeCombineXYZ'); L.new(mth('FLOOR', mth('ADD', cu, mth('MULTIPLY', shop, 0.0))), cid.inputs[0]); L.new(mth('FLOOR', cv), cid.inputs[1]); L.new(mth('MULTIPLY', idn, 977.0), cid.inputs[2])
    wn = new('ShaderNodeTexWhiteNoise', noise_dimensions='3D'); L.new(cid.outputs[0], wn.inputs['Vector']); r1 = wn.outputs['Value']; sc = new('ShaderNodeSeparateColor'); L.new(wn.outputs['Color'], sc.inputs[0])
    # wall: colour of the house, a little dirt, darker lines between the floors
    tc = new('ShaderNodeTexCoord'); ns = new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value = 0.12; ns.inputs['Detail'].default_value = 5; L.new(tc.outputs['Object'], ns.inputs['Vector'])
    dirt = mth('ADD', 0.8, mth('MULTIPLY', ns.outputs['Fac'], 0.4)); band = mth('MULTIPLY', mth('LESS_THAN', fv, 0.07), 0.22); hv = new('ShaderNodeHueSaturation'); L.new(ca.outputs['Color'], hv.inputs['Color']); L.new(mth('SUBTRACT', dirt, band), hv.inputs['Value'])
    pane = mix(sc.outputs[1], lin('#141c23'), lin('#3a4a57')); col = mix(w, hv.outputs[0], pane); L.new(col, b.inputs['Base Color'])
    L.new(mth('SUBTRACT', 0.88, mth('MULTIPLY', w, 0.72)), b.inputs['Roughness'])
    if india:   # a painted board over every shop, rain marks under the windows
        sg = new('ShaderNodeTexWhiteNoise', noise_dimensions='2D'); sv = new('ShaderNodeCombineXYZ'); L.new(mth('FLOOR', mth('DIVIDE', u, 4.6)), sv.inputs[0]); L.new(mth('MULTIPLY', idn, 977.0), sv.inputs[1]); L.new(sv.outputs[0], sg.inputs['Vector'])
        hue = new('ShaderNodeCombineColor', mode='HSV'); L.new(sg.outputs['Value'], hue.inputs[0]); hue.inputs[1].default_value = 0.72; hue.inputs[2].default_value = 0.55
        board = mth('MULTIPLY', mth('MULTIPLY', mth('GREATER_THAN', v, 3.35), mth('LESS_THAN', v, 4.35)), ins(sfu, 0.05)); letters = mth('MULTIPLY', mth('MULTIPLY', mth('GREATER_THAN', v, 3.62), mth('LESS_THAN', v, 4.08)), mth('MULTIPLY', ins(sfu, 0.2), mth('GREATER_THAN', mth('FRACT', mth('MULTIPLY', u, 2.3)), 0.35)))
        col = mix(mth('MULTIPLY', board, mth('SUBTRACT', 1.0, mr.outputs[0])), col, mix(letters, hue.outputs[0], lin('#f4ecd6'))); L.new(col, b.inputs['Base Color'])
    # light in the windows: some of them, shops more often; warm, now and then cold
    on = mth('MULTIPLY', mth('LESS_THAN', r1, mth('ADD', 0.12 + lit * 0.2, mth('MULTIPLY', shop, lit * 0.45))), mth('GREATER_THAN', ga.outputs['Fac'], -0.5)); glow = mix(mth('GREATER_THAN', sc.outputs[2], 0.8), lin('#ffb45e'), lin('#dfe9ff'))
    near = mth('MULTIPLY', mth('MULTIPLY', w0, on), mth('SUBTRACT', 1.0, mr.outputs[0])); far = mth('MULTIPLY', mth('MULTIPLY', mr.outputs[0], 0.1 * lit), mth('GREATER_THAN', ga.outputs['Fac'], -0.5))
    if lit: L.new(glow, b.inputs['Emission Color']); L.new(mth('MULTIPLY', mth('ADD', near, far), mth('MULTIPLY', mth('ADD', 0.5, sc.outputs[0]), 1.0 + 0.5 * lit)), b.inputs['Emission Strength'])
    L.new(env['haze'](m, fill(env, m, b.outputs[0], col)), N['Material Output'].inputs[0]); return m

def plain(env, name, c, rough=0.9, attr=None, glow=0.0, noise=0.0, scale=0.3):
    m = bpy.data.materials.new(name); t, N, L, new, mth, mix = _nodes(m); b = N['Principled BSDF']; b.inputs['Roughness'].default_value = rough; src = None
    if attr: src = new('ShaderNodeVertexColor', layer_name=attr).outputs['Color']
    if noise:
        tc = new('ShaderNodeTexCoord'); ns = new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value = scale; ns.inputs['Detail'].default_value = 6; L.new(tc.outputs['Object'], ns.inputs['Vector'])
        hv = new('ShaderNodeHueSaturation'); hv.inputs['Color'].default_value = env['lin'](c)
        if src: L.new(src, hv.inputs['Color'])
        L.new(mth('ADD', 1 - noise / 2, mth('MULTIPLY', ns.outputs['Fac'], noise)), hv.inputs['Value']); src = hv.outputs[0]
    if src: L.new(src, b.inputs['Base Color'])
    else: b.inputs['Base Color'].default_value = env['lin'](c)
    if glow: b.inputs['Emission Color'].default_value = env['lin'](c); b.inputs['Emission Strength'].default_value = glow
    L.new(env['haze'](m, fill(env, m, b.outputs[0], src or env['lin'](c))), N['Material Output'].inputs[0]); return m

def mesh(name, vs, fs, mats, idx=None):
    me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs)
    for m in mats: me.materials.append(m)
    if idx is not None: me.polygons.foreach_set('material_index', np.array(idx, np.int32))
    me.update(); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

def _clean(ring, ll):
    p = [ll(*q[:2]) for q in ring]; p = p[:-1] if len(p) > 1 and math.dist(p[0], p[-1]) < 0.01 else p; out = []
    for q in p:
        if not out or math.dist(q, out[-1]) > 0.15: out.append(q)
    return out
def _area(p): return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2

def houses(env, feats, lit, far, india=False, marks=(), flat=False, photo=None):
    tint = lambda c, p, k: (*[a + (b - a) * k for a, b in zip(c[:3], p)], c[3])
    flat_ = flat; lin, gz, ll = env['lin'], env['ground'], env['ll2xy']; V, F, UV, COL, G, MI = [], [], [], [], [], []; boxes = []; tanks = []; count = tall = 0
    def face(ids, uvs, c, g, mi): F.append(ids); UV.extend(uvs); COL.extend([c] * len(ids)); G.extend([g] * len(ids)); MI.append(mi)
    for n, ft in enumerate(feats):
        pr = ft['properties']; rings = [_clean(r, ll) for r in ft['geometry']['coordinates']]; rings = [r for r in rings if len(r) >= 3]
        if not rings: continue
        A = _area(rings[0]); cx, cy = (sum(p[i] for p in rings[0]) / len(rings[0]) for i in (0, 1)); d = math.hypot(cx - env['c'][0], cy - env['c'][1])
        if d > far or abs(A) < 8: continue
        if any(math.hypot(cx - m[0], cy - m[1]) < m[2] or any(math.hypot(x - m[0], y - m[1]) < m[2] * 0.8 for x, y in rings[0]) for m in marks): continue   # a landmark stands here
        if photo and d > far - 600 and _h(cx, cy, 5) < (d - far + 600) / 600: continue   # the model ends in single houses, not in a line
        rings = [r if (_area(r) > 0) == (i == 0) else r[::-1] for i, r in enumerate(rings)]; A = abs(A); hgt = max(2.5, float(pr.get('height') or 9)); low = float(pr.get('minHeight') or 0)
        zs = [gz(*p) for p in (rings[0] if d < 700 else rings[0][:1])]; base = min(zs); top = base + hgt + (max(zs) - base) * 0.5; r = _h(cx, cy); r2 = _h(cy, cx, 3); count += 1; tall += hgt > 60
        g = 1.0 if hgt > 70 or (hgt > 35 and r2 > 0.45) else 0.0; wc = lin(pr['color']) if str(pr.get('color', '')).startswith('#') and len(pr['color']) == 7 else lin('#39444d' if g and r < .5 else '#59666e' if g else (INDIA if india else WALLS)[int(r * len(INDIA if india else WALLS))]); gm = sum(wc[:3]) / 3; c = (*[gm + (v - gm) * (0.8 if india else 0.55) for v in wc[:3]], r)   # colours in the map data are often shouted
        if _h(cy, cx, 9) < max(0.12, (d / far - 0.6) * 2.4): g = -1.0   # at the edge of the model fewer and fewer lights: no hard rim
        rc = (*lin(ROOFS[int(r2 * len(ROOFS))])[:3], r); z0 = base + low if low else base - 2; seen = np.minimum(photo(*ft['geometry']['coordinates'][0][0][:2]), 0.5) if photo else None
        if photo: rc = tint(rc, seen, 0.8); c = tint(c, seen, 0.3) if g < 1 else c   # as on the satellite picture
        rampart = any(math.hypot(cx - m[0], cy - m[1]) < m[2] + 90 for m in marks) or bool(marks) and sum(math.dist(rings[0][i], rings[0][i - 1]) for i in range(len(rings[0]))) ** 2 > 140 * A and min(math.hypot(cx - m[0], cy - m[1]) for m in marks) < 900
        if rampart: c = rc = (*lin('#a5553f' if r < .6 else '#b98a68')[:3], r); g = -1.0      # what stands right beside a landmark belongs to it, and a strip some metres thin and hundreds long is the wall of the fort: stone, no windows
        for ring in rings:
            u = 0.0; k = len(V); m = len(ring); V.extend((x, y, z0) for x, y in ring); V.extend((x, y, top) for x, y in ring)
            for i in range(m):
                j = (i + 1) % m; w = math.dist(ring[i], ring[j]); face((k + i, k + j, k + m + j, k + m + i), ((0, 4.5),) * 4, c, g, 0) if rampart else face((k + i, k + j, k + m + j, k + m + i), ((u, z0 - base), (u + w, z0 - base), (u + w, top - base), (u, top - base)), c, g, 0); u += w
        flat = [p for ring in rings for p in ring]; k = len(V); small = len(rings) == 1 and len(rings[0]) == 4 and A < 420 and hgt < 16 and not india and not flat_
        if small:   # a hipped roof
            q = rings[0]; e = [math.dist(q[i], q[(i + 1) % 4]) for i in range(4)]; q = q if e[0] >= e[1] else q[1:] + q[:1]; sh = min(e[0], e[1]); up = sh * 0.32
            a_, b_ = [((q[i][0] + q[j][0]) / 2, (q[i][1] + q[j][1]) / 2) for i, j in ((3, 0), (1, 2))]; L_ = max(0.1, math.dist(a_, b_)); f_ = min(0.45, sh * 0.5 / L_); a2, b2 = [(p[0] + (o_[0] - p[0]) * f_, p[1] + (o_[1] - p[1]) * f_) for p, o_ in ((a_, b_), (b_, a_))]
            V.extend((x, y, top) for x, y in q); V.extend([(*a2, top + up), (*b2, top + up)]); red = (*lin('#7d4a37' if r2 > 0.4 else '#54504c')[:3], r); red = tint(red, seen, 0.5) if photo else red
            for ids in ((0, 1, 5, 4), (1, 2, 5), (2, 3, 4, 5), (3, 0, 4)): face(tuple(k + i for i in ids), [(0, 0)] * len(ids), red, 0.0, 1)
        else:
            V.extend((x, y, top - (0.7 if A > 200 else 0)) for x, y in flat)
            for tri in tessellate_polygon([[Vector((x, y, 0)) for x, y in ring] for ring in rings]):
                p = [flat[i] for i in tri]; tri = tri if _area(p) > 0 else tri[::-1]; face(tuple(k + i for i in tri), [(0, 0)] * 3, rc, 0.0, 1)
            if A > 260 and d < 1200 and not rampart:   # lift houses and air conditioning
                for i in range(min(5, 1 + int(A / 500))):
                    a, t = _h(n, i, 1), _h(n, i, 2); p = rings[0][int(a * len(rings[0]))]; s = 2 + 3.5 * _h(n, i, 3); x, y = cx + (p[0] - cx) * 0.55 * t, cy + (p[1] - cy) * 0.55 * t; boxes.append((x, y, top - 0.7, s, s * (0.6 + 0.6 * a), 1.4 + 2.6 * _h(n, i, 4) * (1 if A > 600 else 0.5)))
            if india and d < 900 and not rampart:   # water tanks on the flat roofs, a stair house
                for i in range(1 + int(r * 2.9)):
                    p = rings[0][int(_h(n, i, 7) * len(rings[0]))]; f_ = 0.35 + 0.4 * _h(n, i, 8); tanks.append((cx + (p[0] - cx) * f_, cy + (p[1] - cy) * f_, top - (0.7 if A > 200 else 0), 0.75 + 0.35 * _h(n, i, 9), _h(n, i, 10) > 0.4))
    for x, y, z, R_, black in tanks:
        k = len(V); q = [(math.cos(a * math.pi / 4), math.sin(a * math.pi / 4)) for a in range(8)]; V.extend((x + a * R_, y + b * R_, z + h) for h in (0.5, 2.3) for a, b in q); V.append((x, y, z + 2.65)); tc_ = (0.02, 0.02, 0.022, 0.5) if black else (0.55, 0.56, 0.55, 0.5)
        for i in range(8): j = (i + 1) % 8; face((k + i, k + j, k + 8 + j, k + 8 + i), [(0, 0)] * 4, tc_, 0.0, 1); face((k + 8 + i, k + 8 + j, k + 16), [(0, 0)] * 3, tc_, 0.0, 1)
    for x, y, z, sx, sy, h in boxes:
        k = len(V); V.extend((x + dx * sx / 2, y + dy * sy / 2, z + dz * h) for dz in (0, 1) for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1)))
        for ids in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)): face(tuple(k + i for i in ids), [(0, 0)] * 4, (0.22, 0.22, 0.22, 0.5), 0.0, 1)
    ob = mesh('buildings', V, F, [facade(env, lit, india), plain(env, 'city roof', '#666666', 0.92, 'b', noise=0.5)], MI); me = ob.data
    me.uv_layers.new(name='m').data.foreach_set('uv', np.array(UV, np.float32).ravel()); me.color_attributes.new('b', 'FLOAT_COLOR', 'CORNER').data.foreach_set('color', np.array(COL, np.float32).ravel()); me.attributes.new('s', 'FLOAT', 'CORNER').data.foreach_set('value', np.array(G, np.float32))
    return count, tall

def ribbon(pts, w, gz, lift, step=9.0, off=0.0):
    """a strip along a line, on the ground"""
    p = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.dist(a, b) / step)); p.extend((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1))
    V = []
    for i, q in enumerate(p):
        a, b = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]; l = math.dist(a, b) or 1; nx, ny = -(b[1] - a[1]) / l, (b[0] - a[0]) / l
        z = gz(*q) + lift; V.extend(((q[0] + nx * (off + s * w / 2), q[1] + ny * (off + s * w / 2), max(z, gz(q[0] + nx * (off + s * w / 2), q[1] + ny * (off + s * w / 2)) + lift)) for s in (1, -1)))
    return V, [(2 * i + 1, 2 * i + 3, 2 * i + 2, 2 * i) for i in range(len(p) - 1)], p

def landmarks(env, items):
    """real models at their true place, size and direction -> (x, y, half width) of each"""
    out = []
    for l in items:
        x, y = env['ll2xy'](*l['at']); ob, size = env['model'](l['model'])
        if ob is None: raise SystemExit(f"shot.city: the model of the landmark {l.get('name') or l['model']} is not in the library")
        k = float(l['high']) / float(size[2]); half = max(float(size[0]), float(size[1])) * k / 2; z = min(env['ground'](x + a * half * .7, y + b * half * .7) for a in (-1, 0, 1) for b in (-1, 0, 1))
        dress(env, ob); env['put'](ob, 'landmark', (x, y, z), math.radians(180 - float(l.get('face', 180))), k); out.append((x, y, half)); env['log'](f"city: {l.get('name') or l['model']} {float(size[0]) * k:.0f} x {float(size[1]) * k:.0f} m, {float(l['high']):.0f} m high")
    return out

def dress(env, ob):
    """a model gets the same light from the street and the same haze as the houses"""
    for m in {s.material for s in ob.material_slots if s.material}:
        if not m.use_nodes: continue
        N, L = m.node_tree.nodes, m.node_tree.links; end = next((n for n in N if n.type == 'OUTPUT_MATERIAL'), None); b = next((n for n in N if n.type == 'BSDF_PRINCIPLED'), None)
        if not end or not b or not end.inputs[0].links: continue
        src = b.inputs['Base Color']; L.new(env['haze'](m, fill(env, m, end.inputs[0].links[0].from_socket, src.links[0].from_socket if src.links else tuple(src.default_value))), end.inputs[0])

def build(o, gj, env):
    bpy.context.scene.cycles.transparent_max_bounces = 48   # along a street many pools of light lie behind each other
    t0 = time.time(); c = o['city'] if isinstance(o['city'], dict) else {}; lit = float(c.get('lit', 0.0)); env['fill'] = float(c.get('fill', 0.3)); far = float(c.get('sizeM', 3000)) / 2; ll, gz, lin = env['ll2xy'], env['ground'], env['lin']; rnd = np.random.default_rng(int(c.get('seed', 7))); cx, cy = env['c'] = ll(*(c.get('middle') or o['center']))
    fs = gj.get('features', []); kind = lambda f: (f.get('properties') or {}).get('kind'); india = (c.get('street') or {}).get('look') == 'india'; marks = landmarks(env, c.get('landmarks') or [])
    n, tall = houses(env, [f for f in fs if kind(f) == 'building' and f['geometry']['type'] == 'Polygon'], lit, far, india, marks, c.get('roofs') == 'flat', env.get('photo') if c.get('full') else None)
    env['log'](f'city: {n} buildings, {tall} higher than 60 m ({time.time() - t0:.1f}s)')
    # where houses stand (2 m grid): no tree or car inside a house
    R = min(far, 700.0); G = 2.0; N = int(2 * R / G); full = np.zeros((N, N), bool); X, Y = np.meshgrid((np.arange(N) + 0.5) * G - R + cx, (np.arange(N) + 0.5) * G - R + cy)
    def stamp(ring, mark, val=True):
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]; i0, i1, j0, j1 = [int(max(0, min(N, v))) for v in ((min(xs) - cx + R) / G - 1, (max(xs) - cx + R) / G + 2, (min(ys) - cy + R) / G - 1, (max(ys) - cy + R) / G + 2)]
        if i1 > i0 and j1 > j0: s = (slice(j0, j1), slice(i0, i1)); mark[s] = np.where(env['inside'](X[s], Y[s], ring), val, mark[s])
    for f in fs:
        if kind(f) == 'building' and f['geometry']['type'] == 'Polygon': stamp(_clean(f['geometry']['coordinates'][0], ll) or [(0, 0)], full)
    for x, y, h in marks: full |= (X - x) ** 2 + (Y - y) ** 2 < (h * 1.05) ** 2
    green = np.zeros((N, N), bool); street = np.zeros((N, N), bool); wet = np.zeros((N, N), bool)
    for f in fs:
        if f['geometry']['type'] == 'Polygon' and kind(f) in ('park', 'water') and len(f['geometry']['coordinates'][0]) > 3:
            for i, r in enumerate(f['geometry']['coordinates']): stamp(_clean(r, ll) or [(0, 0)], green if kind(f) == 'park' else wet, i == 0)
    at = lambda m, x, y: (0 <= (i := int((x - cx + R) / G)) < N) and (0 <= (j := int((y - cy + R) / G)) < N) and bool(m[j, i])
    # streets: pavement, asphalt, white lines
    lay = {k: ([], []) for k in ('walk', 'road', 'line', 'pool')}; lines = []
    def put(k, V, F): vs, fs_ = lay[k]; b = len(vs); vs.extend(V); fs_.extend(tuple(b + i for i in q) for q in F)
    for f in fs:
        hw = (f.get('properties') or {}).get('highway')
        if kind(f) != 'road' or hw not in ROAD_W or (f['properties'].get('brunnel') == 'bridge' and hw == 'motorway'): continue
        pts = _clean(f['geometry']['coordinates'] + [], ll); pts = [p for p in pts if math.hypot(p[0] - cx, p[1] - cy) < far]
        if len(pts) < 2: continue
        w = ROAD_W[hw]; close = min(math.hypot(p[0] - cx, p[1] - cy) for p in pts) < R
        if hw == 'pedestrian': put('walk', *ribbon(pts, w, gz, 0.22)[:2]); continue
        V, F, p = ribbon(pts, w, gz, 0.3); put('road', V, F)
        if hw not in ('motorway', 'trunk', 'service'): put('walk', *ribbon(pts, w + 5.6, gz, 0.2)[:2])
        for q in p[::1]:
            j, i = int((q[1] - cy + R) / G), int((q[0] - cx + R) / G); k = max(1, int(w / 2 / G)); street[max(0, j - k):max(0, j + k + 1), max(0, i - k):max(0, i + k + 1)] = True
        if close and hw != 'service':
            lines.append((p, w, hw)); acc = 0.0
            for a, b in zip(p, p[1:]):   # dashes 3 m long every 9 m
                l = math.dist(a, b); ux, uy = ((b[0] - a[0]) / l, (b[1] - a[1]) / l) if l else (1, 0); s = (-acc) % 9.0
                while s < l:
                    e = min(l, s + 3); A, B = (a[0] + ux * s, a[1] + uy * s), (a[0] + ux * e, a[1] + uy * e); z0, z1 = [v[2] * (1 - q / max(l, 1e-6)) for v, q in ((( 0, 0, gz(*A)), 0), ((0, 0, gz(*B)), 0))]
                    put('line', [(A[0] - uy * 0.09, A[1] + ux * 0.09, z0 + 0.36), (B[0] - uy * 0.09, B[1] + ux * 0.09, z1 + 0.36), (B[0] + uy * 0.09, B[1] - ux * 0.09, z1 + 0.36), (A[0] + uy * 0.09, A[1] - ux * 0.09, z0 + 0.36)], [(3, 2, 1, 0)]); s += 9
                acc += l
    if c.get('full'):   # railways: gravel, two rails; side by side they make a station yard
        bed, rails = ([], []), ([], [])
        for f in fs:
            if kind(f) != 'rail' or f['geometry']['type'] != 'LineString': continue
            pts = [p for p in _clean(f['geometry']['coordinates'] + [], ll) if math.hypot(p[0] - cx, p[1] - cy) < far]
            if len(pts) < 2: continue
            for (V, F, _p), (vs, fs_) in [(ribbon(pts, 4.6, gz, 0.16), bed)] + [(ribbon(pts, 0.22, gz, 0.34, off=s * 0.78), rails) for s in (1, -1)]: b = len(vs); vs.extend(V); fs_.extend(tuple(b + i for i in q) for q in F)
        if bed[1]: mesh('city gravel', *bed, [plain(env, 'gravel', '#77695c', 0.95, noise=0.5, scale=0.8)]); mesh('city rails', *rails, [plain(env, 'rails', '#3b3633', 0.45)])
    mats = {'walk': plain(env, 'pavement', '#8b8780', 0.9, noise=0.35, scale=1.2), 'road': plain(env, 'asphalt', '#3a3c3f', 0.82, noise=0.4, scale=0.6), 'line': plain(env, 'road line', '#d8d8d2', 0.7)}
    for k, m in mats.items():
        if lay[k][1]: mesh(f'city {k}', lay[k][0], lay[k][1], [m])
    # trees: in the parks and along the streets; lamps and parked cars near the middle
    sites, lamps, cars = [], [], []; js, is_ = np.nonzero(green & ~full & ~street & ~wet); order = rnd.permutation(len(js)); taken = set()
    for q in order[:9000]:
        x, y = X[js[q], is_[q]] + rnd.uniform(-1, 1), Y[js[q], is_[q]] + rnd.uniform(-1, 1); k = (int(x // 8), int(y // 8))
        if k in taken: continue
        taken.add(k); sites.append((x, y, rnd.uniform(0.8, 1.35)))
        if len(sites) >= int(c.get('trees', 900)): break
    if c.get('full') and env.get('photo'):   # further out: trees wherever the satellite picture is green and nothing else stands
        S = 11.0; Q = min(far, 3400.0); M_ = int(2 * Q / S); busy = np.zeros((M_, M_), bool); ix = lambda v, o_: np.clip(((np.asarray(v) - o_ + Q) / S).astype(int), 0, M_ - 1)
        for vs in [lay['road'][0]] + [[ll(*q[:2]) for f in fs if kind(f) == 'building' and f['geometry']['type'] == 'Polygon' for q in f['geometry']['coordinates'][0]]]:
            if vs: a_ = np.array([v[:2] for v in vs], float); busy[ix(a_[:, 1], cy), ix(a_[:, 0], cx)] = True
        gx, gy = np.meshgrid((np.arange(M_) + .5) * S - Q + cx, (np.arange(M_) + .5) * S - Q + cy)
        for f in fs:
            if kind(f) == 'water' and f['geometry']['type'] == 'Polygon':
                r_ = _clean(f['geometry']['coordinates'][0], ll)
                if len(r_) > 2: busy |= env['inside'](gx, gy, r_)
        lo0, la0 = (c.get('middle') or o['center'])[:2]; ex, ey = ll(lo0 + 0.001, la0)[0] - cx, ll(lo0, la0 + 0.001)[1] - cy; jj, ii = np.nonzero(~busy & (np.hypot(gx - cx, gy - cy) > R * 0.9)); order = rnd.permutation(len(jj)); woods = []; bush = []
        for q in order:
            x, y = gx[jj[q], ii[q]], gy[jj[q], ii[q]]
            if rnd.random() < (max(abs(x - cx), abs(y - cy)) - Q + 1100) / 1100: continue   # the wood gets thin, it has no straight edge
            pr_, pg, pb = env['photo'](lo0 + (x - cx) / ex * 0.001, la0 + (y - cy) / ey * 0.001)
            if pg > pr_ * 1.12 and pg > pb * 1.25 and pg < 0.16: woods.append((x + rnd.uniform(-4, 4), y + rnd.uniform(-4, 4), rnd.uniform(3.6, 6.4), pr_, pg, pb))
            elif rnd.random() < 0.5: bush.append((x + rnd.uniform(-5, 5), y + rnd.uniform(-5, 5), rnd.uniform(1.6, 3.8), pr_ * 0.5, pg * 0.58, pb * 0.45))   # bare hills: bushes, so that a slope close by is not a soft picture
            if len(woods) >= 24000: break
        woods += bush[:16000]
        if woods:   # so far away a tree is some dots: a round crown without see-through leaves, all in one piece
            t5 = (1 + 5 ** 0.5) / 2; ico = np.array([(-1, t5, 0), (1, t5, 0), (-1, -t5, 0), (1, -t5, 0), (0, -1, t5), (0, 1, t5), (0, -1, -t5), (0, 1, -t5), (t5, 0, -1), (t5, 0, 1), (-t5, 0, -1), (-t5, 0, 1)]) / 1.902
            tri = np.array([(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)])
            w_ = np.array(woods); nw = len(w_); zz = np.array([gz(x, y) for x, y in w_[:, :2]]); bump = rnd.uniform(0.75, 1.2, (nw, 12, 1))
            vv = ico[None] * bump * w_[:, 2, None, None] * (1, 1, 0.9); vv[..., 0] += w_[:, 0, None]; vv[..., 1] += w_[:, 1, None]; vv[..., 2] += (zz + w_[:, 2] * 0.8)[:, None]
            ob = mesh('woods', vv.reshape(-1, 3).tolist(), (tri[None] + np.arange(nw)[:, None, None] * 12).reshape(-1, 3).tolist(), [plain(env, 'crowns', '#3c5a2c', 0.9, 'b', noise=0.5, scale=0.5)])
            cc = np.ones((nw, 4), np.float32); cc[:, :3] = (w_[:, 3:6] * 0.55 + np.array(lin('#4d6b35')[:3]) * 0.45) * rnd.uniform(0.75, 1.25, (nw, 1)); ob.data.color_attributes.new('b', 'FLOAT_COLOR', 'CORNER').data.foreach_set('color', np.repeat(cc, 60, 0).ravel())
            for p_ in ob.data.polygons: p_.use_smooth = True
        env['log'](f'city: {len(woods)} trees where the picture is green')
    for p, w, hw in lines:
        run = 0.0
        for a, b in zip(p, p[1:]):
            l = math.dist(a, b)
            if l < 0.5: continue
            ux, uy = (b[0] - a[0]) / l, (b[1] - a[1]) / l
            for s in np.arange(0, l, 1.0):
                run += 1.0; step = int(run); x0, y0 = a[0] + ux * s, a[1] + uy * s; d = math.hypot(x0 - cx, y0 - cy)
                for side in (1, -1):
                    spot = lambda off: (x0 - uy * side * off, y0 + ux * side * off); free = lambda q: not at(full, *q) and not at(wet, *q)
                    if step % 14 == (0 if side > 0 else 7) and d < 600:
                        q = spot(w / 2 + 1.7)
                        if free(q) and free(spot(w / 2 + 3.4)) and not at(street, *spot(w / 2 + 2.6)) and _h(*q) > 0.25: sites.append((*q, 0.55 + 0.3 * _h(q[1], q[0])))
                    if step % 28 == (3 if side > 0 else 17) and d < 450:
                        q = spot(w / 2 + 0.7)
                        if free(q): lamps.append((*q, math.atan2(uy, ux) + (-math.pi / 2 if side > 0 else math.pi / 2)))
                    if step % 7 == 2 and d < 380 and w >= 7:
                        q = spot(w / 2 - 1.1)
                        if free(q) and _h(q[0], q[1], 5) > 0.45: cars.append((*q, math.atan2(uy, ux)))
    protos = env['trees']()
    if india: protos = [p for p in protos if not any(w in p.name for w in ('pine', 'spruce', 'fir', 'cypress', 'conifer'))] or protos
    for i, (x, y, s) in enumerate(sites): env['put'](protos[i % len(protos)], 'tree', (x, y, gz(x, y)), float(rnd.uniform(0, 6.28)), s)
    box, cyl, proto = env['box'], env['cyl'], env['proto']; warm = '#ffd9a0'
    lamp = proto('p_clamp', lambda: (cyl(0.07, 6.4, 3.2, '#2b2e33', 0.4, 0.8), box(1.2, 0.12, 0.1, 0.55, 0, 6.35, '#2b2e33', 0.4), box(0.5, 0.2, 0.07, 1.0, 0, 6.27, '#fff0d0', 0.2)))
    if lit:   # the lamp shines, and a soft pool of light lies under it (a picture of light: hundreds of real lamps would take minutes a frame)
        lamp.data.materials[-1] = plain(env, 'lamp light', warm, 0.5, glow=9 * lit)
        m = bpy.data.materials.new('light pool'); t, N_, L, new, mth, mix = _nodes(m); u = new('ShaderNodeUVMap', uv_map='UVMap'); sub = new('ShaderNodeVectorMath', operation='DISTANCE'); L.new(u.outputs[0], sub.inputs[0]); sub.inputs[1].default_value = (0.5, 0.5, 0)
        f = mth('POWER', mth('MAXIMUM', mth('SUBTRACT', 1.0, mth('MULTIPLY', sub.outputs['Value'], 2.0)), 0.0), 2.0); em = new('ShaderNodeEmission'); em.inputs[0].default_value = lin('#ffb765'); L.new(mth('MULTIPLY', f, 0.55 * lit), em.inputs[1]); tr = new('ShaderNodeBsdfTransparent'); ad = new('ShaderNodeAddShader'); L.new(em.outputs[0], ad.inputs[0]); L.new(tr.outputs[0], ad.inputs[1]); L.new(ad.outputs[0], N_['Material Output'].inputs[0])
        def disc(): bpy.ops.mesh.primitive_plane_add(size=17); bpy.context.active_object.data.materials.append(m)
        pool = proto('p_pool', disc)
    for x, y, r in lamps:
        z = gz(x, y); env['put'](lamp, 'lamp', (x, y, z + 0.2), r)
        if lit: env['put'](pool, 'pool', (x + math.cos(r) * 2.5, y + math.sin(r) * 2.5, z + 0.5), r).visible_shadow = False
    cps = []
    for i, col in enumerate(('#c9ccd0', '#23262b', '#7d1f1f', '#2b4467', '#8a8d90', '#e8e6e0')):
        cps.append(proto(f'p_car{i}', lambda: (profile(env, [(-2.15, 0.35), (2.15, 0.35), (2.2, 0.72), (1.95, 0.86), (1.05, 0.95), (-1.7, 0.98), (-2.12, 0.9), (-2.2, 0.6)], 1.8, 1.74, col), profile(env, [(1.05, 0.94), (0.35, 1.4), (-1.1, 1.42), (-1.75, 0.96)], 1.66, 1.3, '#11161a'), profile(env, [(0.38, 1.39), (0.25, 1.46), (-1.0, 1.48), (-1.15, 1.41)], 1.34, 1.24, col), box(0.05, 1.4, 0.12, 2.17, 0, 0.7, '#f4f1e4', 0.2), box(0.05, 1.5, 0.12, -2.18, 0, 0.78, '#a01818', 0.3), *[cyl2(cyl, x, y) for x in (-1.35, 1.35) for y in (-0.86, 0.86)])))
    auto, size = env['model'](c['street']['model']) if india and c['street'].get('model') else (None, None)
    if india and c['street'].get('model') and not auto: raise SystemExit(f"shot.city: the model {c['street']['model']} is not in the library. Load it: npm run get -- \"auto rickshaw\"")
    if auto: dress(env, auto); wide = 2.65 / float(max(size[0], size[1]))      # an auto-rickshaw is 2.6 m long; every second car is one
    for i, (x, y, r) in enumerate(cars):
        if auto and _h(y, x, 3) < 0.55: env['put'](auto, 'car', (x, y, gz(x, y) + 0.3), r + math.pi / 2 + (math.pi if i % 2 else 0), wide)
        else: env['put'](cps[int(_h(x, y) * len(cps))], 'car', (x, y, gz(x, y) + 0.3), r + (math.pi if i % 2 else 0))
    env['log'](f'city: {len(lines)} streets, {len(sites)} trees, {len(lamps)} lamps, {len(cars)} cars ({time.time() - t0:.1f}s)')

def profile(env, prof, w0, w1, col):
    """the outline of a car from the side, pulled to its width (narrower at the top)"""
    lo, hi = min(p[1] for p in prof), max(p[1] for p in prof); n = len(prof); V = [(x, s * (w0 + (w1 - w0) * (z - lo) / (hi - lo)) / 2, z) for s in (-1, 1) for x, z in prof]
    m = bpy.data.materials.new('car'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = env['lin'](col); b.inputs['Roughness'].default_value = 0.25; b.inputs['Emission Color'].default_value = env['lin'](col); b.inputs['Emission Strength'].default_value = env['fill'] * 0.6
    return mesh('car', V, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, n + i, n + (i + 1) % n, (i + 1) % n) for i in range(n)], [m])

def cyl2(cyl, x, y):
    cyl(0.33, 0.22, 0, '#111214', 0.8); ob = bpy.context.active_object; ob.rotation_euler = (math.pi / 2, 0, 0); ob.location = (x, y, 0.33); return ob
