"""Own models for things that no free scan shows. shot.py runs this with NAME set; every function builds one thing out of simple parts,
with worn metal, stone, wood, cloth or paper made by noise. No files are read."""
from mathutils import noise
import random, bmesh
R = random.Random(NAME); sc = bpy.context.scene; pi = math.pi
def mat(col, rough=0.6, metal=0.0, col2=None, scale=6.0, bump=0.25, detail=8.0, stretch=(1, 1, 1), emit=0.0):
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Roughness'].default_value = 0.65
    r = nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = 0.32; r.color_ramp.elements[1].position = 0.7; r.color_ramp.elements[0].color = (*(col2 or [c * 0.55 for c in col]), 1); r.color_ramp.elements[1].color = (*col, 1)
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], n.inputs['Vector']); nt.links.new(n.outputs['Fac'], r.inputs['Fac']); nt.links.new(r.outputs['Color'], b.inputs['Base Color'])
    if bump: u = nt.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = bump; u.inputs['Distance'].default_value = 0.05; nt.links.new(n.outputs['Fac'], u.inputs['Height']); nt.links.new(u.outputs['Normal'], b.inputs['Normal'])
    if emit: nt.links.new(r.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = emit; nt.links.remove(b.inputs['Base Color'].links[0]); b.inputs['Base Color'].default_value = (0.02, 0.005, 0, 1); b.inputs['Specular IOR Level'].default_value = 0
    return m
def done(o, m=None, bev=0.0, smooth=False, seg=3):
    if m: o.data.materials.clear(); o.data.materials.append(m)
    if bev: b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = seg; b.limit_method = 'ANGLE'
    if smooth or bev:
        for p in o.data.polygons: p.use_smooth = True
        if not smooth or bev:
            w = o.modifiers.new('w', 'WEIGHTED_NORMAL'); w.keep_sharp = True
    return o
def box(x, y, z, w, d, h, m, bev=0.02, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=rot); o = bpy.context.object; o.scale = (w, d, h); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return done(o, m, bev)
def cyl(x, y, z, r, h, m, axis='z', bev=0.0, v=48, r2=None):
    rot = {'z': (0, 0, 0), 'x': (0, pi / 2, 0), 'y': (pi / 2, 0, 0)}[axis]; bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r, radius2=r if r2 is None else r2, depth=h, location=(x, y, z), rotation=rot); o = bpy.context.object; done(o, m, bev)
    for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    return o
def ball(x, y, z, r, m, s=(1, 1, 1), rough=0.0, freq=1.5, sub=5):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=1, location=(x, y, z)); o = bpy.context.object
    for v in o.data.vertices:
        k = 1 + rough * noise.fractal(v.co * freq + Vector((x * 7, y * 3, z)), 1.0, 2.0, 5) if rough else 1; v.co = Vector((v.co.x * r * s[0] * k, v.co.y * r * s[1] * k, v.co.z * r * s[2] * k))
    return done(o, m, smooth=True)
def lathe(pts, m, n=64, wrinkle=0.0, k=9):
    vs, fs = [], []
    for r, z in pts:
        for i in range(n): a = i / n * 2 * pi; q = r * (1 + wrinkle * (math.sin(a * k + math.sin(z * 3) * 1.3) * 0.6 + 0.8 * noise.noise(Vector((math.cos(a) * 2, math.sin(a) * 2, z * 1.7))))); vs.append((q * math.cos(a), q * math.sin(a), z))
    for j in range(len(pts) - 1):
        for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    fs += [tuple(reversed(range(n))), tuple(range((len(pts) - 1) * n, len(pts) * n))]; me = bpy.data.meshes.new('l'); me.from_pydata(vs, [], fs); o = bpy.data.objects.new('l', me); sc.collection.objects.link(o); return done(o, m, smooth=True)
def text(s, x, y, z, size, m, rot=(0, 0, 0), deep=0.01, font=None):
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.size = size; c.extrude = deep; c.align_x = 'CENTER'; c.align_y = 'CENTER'; o = bpy.data.objects.new('t', c); o.location = (x, y, z); o.rotation_euler = rot; sc.collection.objects.link(o); bpy.context.view_layer.update(); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.convert(target='MESH'); o = bpy.context.object; return done(o, m)
def tube(pts, r, m, closed=False):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 6; s = c.splines.new('NURBS'); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    s.use_cyclic_u = closed; s.use_endpoint_u = not closed; s.order_u = 4; o = bpy.data.objects.new('c', c); sc.collection.objects.link(o); bpy.context.view_layer.update(); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.convert(target='MESH'); return done(bpy.context.object, m, smooth=True)
GOLD = lambda: mat((1.0, 0.68, 0.2), 0.27, 1.0, (0.78, 0.45, 0.09), 9, 0.12); IRON = lambda c=(0.2, 0.2, 0.21): mat(c, 0.42, 0.9, (0.09, 0.075, 0.06), 9, 0.3); STONE = lambda c=(0.55, 0.49, 0.4): mat(c, 0.92, 0, (0.28, 0.24, 0.19), 5, 0.55); WOOD = lambda c=(0.34, 0.19, 0.09): mat(c, 0.65, 0, (0.13, 0.065, 0.03), 5, 0.35, stretch=(1, 8, 8)); PAPER = lambda c=(0.86, 0.75, 0.53): mat(c, 0.85, 0, (0.62, 0.47, 0.27), 2.2, 0.1)
def coin_at(x, y, z, m, rot=(0, 0, 0)):
    cyl(0, 0, 0, 0.5, 0.09, m, bev=0.018); o = bpy.context.object; bpy.ops.mesh.primitive_torus_add(major_radius=0.43, minor_radius=0.022, major_segments=48, minor_segments=8, location=(0, 0, 0.045)); t = done(bpy.context.object, m, smooth=True); s = ball(0, 0, 0.045, 0.2, m, (1, 1, 0.18), sub=3); t.parent = o; s.parent = o; o.location = (x, y, z); o.rotation_euler = rot; return o
def moneybag():
    c = mat((0.55, 0.38, 0.2), 0.95, 0, (0.3, 0.19, 0.09), 26, 0.35, stretch=(1, 1, 1)); lathe([(0.0, 0), (0.55, 0.0), (0.86, 0.1), (1.05, 0.42), (1.08, 0.8), (0.95, 1.2), (0.68, 1.55), (0.4, 1.78), (0.29, 1.88), (0.3, 1.96), (0.44, 2.1), (0.62, 2.28), (0.6, 2.3), (0.4, 2.16), (0.2, 2.05)], c, 96, 0.075, 7)
    rope = mat((0.72, 0.52, 0.28), 0.9, 0, (0.35, 0.22, 0.1), 40, 0.5)
    for i in range(3): bpy.ops.mesh.primitive_torus_add(major_radius=0.32, minor_radius=0.05, location=(0, 0, 1.84 + i * 0.075), rotation=(0.08 * (i - 1), 0.05, 0)); done(bpy.context.object, rope, smooth=True)
    tube([(0.1, -0.33, 1.9), (0.25, -0.62, 1.8), (0.28, -0.85, 1.45), (0.2, -1.0, 1.2)], 0.04, rope); text('$', -0.02, -1.04, 0.8, 0.9, mat((0.05, 0.035, 0.02), 0.9), (pi / 2 - 0.02, 0, 0), 0.13); g = GOLD(); S = random.Random(4)
    for i in range(15): a = -pi * 0.9 + S.random() * pi * 0.8; r = 1.18 + S.random() * 0.62; coin_at(math.cos(a) * r, math.sin(a) * r, 0.06 + S.random() * 0.12, g, (S.uniform(-0.3, 0.3), S.uniform(-0.3, 0.3), S.random()))
def coins():
    g = GOLD(); S = random.Random(3)
    for x, y, n in [(-0.62, 0.2, 9), (0.5, 0.35, 14), (0.05, -0.72, 5)]:
        for i in range(n): coin_at(x + S.uniform(-0.035, 0.035), y + S.uniform(-0.035, 0.035), 0.05 + i * 0.1, g, (0, 0, S.random() * 3))
    coin_at(1.05, -0.62, 0.42, g, (1.25, 0.1, 0.4)); coin_at(-0.95, -0.72, 0.06, g)
def gold():
    g = mat((1.0, 0.66, 0.17), 0.22, 1.0, (0.86, 0.5, 0.1), 4, 0.1)
    def bar(x, y, z, r=0):
        me = bpy.data.meshes.new('b'); a, b, c, d, h = 1.0, 0.42, 0.86, 0.3, 0.36; vs = [(-a, -b, 0), (a, -b, 0), (a, b, 0), (-a, b, 0), (-c, -d, h), (c, -d, h), (c, d, h), (-c, d, h)]; me.from_pydata(vs, [], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]); o = bpy.data.objects.new('b', me); sc.collection.objects.link(o); done(o, g, 0.045, seg=4); o.location = (x, y, z); o.rotation_euler = (0, 0, r); t = text('999.9', 0, 0, h, 0.26, g, (0, 0, 0), 0.012); t.parent = o
    for i in range(3): bar(0, (i - 1) * 0.92, 0)
    for i in range(2): bar(0, (i - 0.5) * 0.92, 0.37)
    bar(0, 0, 0.74, 0.12)
def cash():
    e = mat((0.62, 0.7, 0.55), 0.85, 0, (0.4, 0.5, 0.36), 60, 0.4, stretch=(0.3, 0.3, 30)); f = mat((0.42, 0.55, 0.38), 0.8, 0, (0.2, 0.34, 0.2), 14, 0.05); w = mat((0.85, 0.78, 0.62), 0.8); d = mat((0.08, 0.2, 0.11), 0.8)
    for k, (x, y, z, r) in enumerate([(0, 0, 0, 0.05), (0.04, 0.03, 0.34, -0.06), (-0.03, 0, 0.68, 0.09)]):
        o = box(0, 0, 0, 2.2, 0.95, 0.32, e, 0.012); t = box(0, 0, 0.32, 2.2, 0.95, 0.006, f, 0); s = box(0, 0, -0.004, 0.42, 0.965, 0.345, w, 0.01); q = [t, s]
        for a, b, c, h in [(0, 0.43, 2.06, 0.025), (0, -0.43, 2.06, 0.025), (1.02, 0, 0.025, 0.86), (-1.02, 0, 0.025, 0.86)]: q.append(box(a, b, 0.326, c, h, 0.004, d, 0))
        for a in (-0.72, 0.72): q.append(text('100', a, 0, 0.33, 0.3, d, (0, 0, 0), 0.002))
        q.append(text('$', 0, 0, 0.343, 0.42, d, (0, 0, 0), 0.002))
        for i in q: i.parent = o; i.location = i.location - Vector((0, 0, 0.16)); 
        o.location = (x, y, z + 0.16); o.rotation_euler = (0, 0, r)
def chains():
    m = mat((0.36, 0.33, 0.3), 0.45, 0.95, (0.2, 0.09, 0.04), 7, 0.5); n = 15
    for i in range(n):
        t = i / (n - 1); x = (t - 0.5) * 6.2; z = 1.5 * (2 * t - 1) ** 2 + 0.25 * math.sin(t * 9); dz = 6 * (2 * t - 1) / 6.2 + 0.25 * 9 / 6.2 * math.cos(t * 9); a = math.atan(dz); P = [((0.36 if k < 8 else -0.36) * 0 + math.cos(k / 16 * 2 * pi) * 0.2 + (0.17 if math.cos(k / 16 * 2 * pi) > 0 else -0.17), math.sin(k / 16 * 2 * pi) * 0.2, 0) for k in range(16)]; o = tube(P, 0.075, m, True); o.rotation_mode = 'XYZ'; o.matrix_world = Matrix.Translation((x, 0, z)) @ Matrix.Rotation(-a, 4, 'Y') @ Matrix.Rotation(pi / 2 * (i % 2) + pi / 4, 4, 'X')
def wall(gate=False, n=9):
    S = random.Random(5); M = [STONE((0.6, 0.53, 0.42)), STONE((0.5, 0.44, 0.35)), STONE((0.66, 0.6, 0.5))]; dark = STONE((0.2, 0.17, 0.14)); box(0, 0, 0, 5, 0.7, 2.2, dark, 0)
    def course(x0, x1, y, z, h, d=0.2):
        x = x0
        while x < x1 - 0.05: w = min(x1 - x, S.uniform(0.35, 0.62)); w = x1 - x if x1 - x - w < 0.2 else w; box(x + w / 2, y + S.uniform(-0.02, 0.02), z, w - 0.03, d, h - 0.03, S.choice(M), 0.035); x += w
    for r in range(8): course(-2.52, 2.52, -0.36, r * 0.275, 0.275)
    box(0, -0.02, 2.2, 5.1, 1.0, 0.12, M[2], 0.03)
    for i in range(7): x = -2.2 + i * 0.735; box(x, -0.36, 2.32, 0.44, 0.24, 0.5, S.choice(M), 0.05)
    for x in (-2.7, 2.7):
        cyl(x, 0, 1.55, 0.74, 3.1, dark)
        for r in range(11):
            for k in range(14): a = (k + 0.5 * (r % 2)) / 14 * 2 * pi; box(x + math.cos(a) * 0.74, math.sin(a) * 0.74, r * 0.282, 0.31, 0.2, 0.255, S.choice(M), 0.035, (0, 0, a + pi / 2))
        cyl(x, 0, 3.16, 0.94, 0.14, M[2], bev=0.03)
        for k in range(8): a = k / 8 * 2 * pi; box(x + math.cos(a) * 0.8, math.sin(a) * 0.8, 3.23, 0.36, 0.2, 0.42, S.choice(M), 0.04, (0, 0, a + pi / 2))
def fortress():
    wall(); g = mat((0.03, 0.022, 0.016), 0.9); w = WOOD((0.3, 0.17, 0.08)); i = IRON(); S = STONE((0.68, 0.61, 0.5)); box(0, -0.5, 0, 1.0, 0.12, 1.25, g, 0); cyl(0, -0.5, 1.25, 0.5, 0.12, g, 'y')
    for k in range(5): box(-0.4 + k * 0.2, -0.57, 0, 0.18, 0.06, 1.25 + 0.42 * math.cos((k - 2) / 2 * 1.2), w, 0.01)
    for z in (0.35, 1.0): box(0, -0.61, z, 0.96, 0.03, 0.08, i, 0.01)
    for k in range(9): a = k / 8 * pi; box(math.cos(a) * 0.6, -0.52, 1.25 + math.sin(a) * 0.6 - 0.12, 0.24, 0.24, 0.24, S, 0.03, (0, -a, 0))
    for r in range(5):
        for q in (-0.61, 0.61): box(q, -0.52, r * 0.25, 0.22, 0.24, 0.23, S, 0.03)
    # the great tower behind, with a flag
    M = [STONE((0.6, 0.53, 0.42)), STONE((0.5, 0.44, 0.35))]; Q = random.Random(2); box(0, 1.6, 0, 1.9, 1.9, 4.4, STONE((0.2, 0.17, 0.14)), 0)
    for r in range(16):
        for k in range(5):
            box(-0.77 + k * 0.385 + 0.0, 0.62, r * 0.275, 0.36, 0.14, 0.25, Q.choice(M), 0.03); box(0.98, 0.83 + k * 0.385, r * 0.275, 0.14, 0.36, 0.25, Q.choice(M), 0.03); box(-0.98, 0.83 + k * 0.385, r * 0.275, 0.14, 0.36, 0.25, Q.choice(M), 0.03)
    box(0, 1.6, 4.4, 2.3, 2.3, 0.14, M[0], 0.03)
    for k in range(4):
        for a, b in ((-0.96 + k * 0.64, 0.56), (-0.96 + k * 0.64, 2.64), (-1.04, 0.64 + k * 0.64), (1.04, 0.64 + k * 0.64)): box(a, b, 4.54, 0.34, 0.34 if b in (0.56, 2.64) else 0.34, 0.42, Q.choice(M), 0.04)
    for z in (2.9, 3.6): box(0, 0.53, z, 0.2, 0.06, 0.45, g, 0)
    cyl(0, 1.6, 5.5, 0.04, 2.0, w); me = bpy.data.meshes.new('f'); n = 24; vs = [(i / n * 1.3, 0.1 * math.sin(i / n * 7), 6.45 - j * 0.75 - 0.05 * math.sin(i / n * 5)) for i in range(n + 1) for j in (0, 1)]; me.from_pydata(vs, [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)]); o = bpy.data.objects.new('f', me); o.location = (0, 1.6, 0); sc.collection.objects.link(o); done(o, mat((0.6, 0.05, 0.04), 0.8), smooth=True)
def treaty():
    p = PAPER(); me = bpy.data.meshes.new('p'); n = 40; W, H = 1.5, 2.1; vs = []
    for j in range(n + 1):
        for i in range(n + 1): x = (i / n - 0.5) * W; y = (j / n - 0.5) * H; e = max(0, abs(j / n - 0.5) - 0.42); z = 0.02 * math.sin(x * 4) + 9 * e * e * 8; vs.append((x + 0.012 * noise.noise(Vector((0, y * 9, 1))) * (i in (0, n)) * 4, y, z))
    me.from_pydata(vs, [], [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]); o = bpy.data.objects.new('p', me); sc.collection.objects.link(o); done(o, p, smooth=True); sm = o.modifiers.new('s', 'SOLIDIFY'); sm.thickness = 0.02
    ink = mat((0.07, 0.04, 0.02), 0.9); S = random.Random(8)
    for r in range(11):
        x = -0.58
        while x < 0.5 - (0.5 if r == 10 else 0): w = S.uniform(0.07, 0.2); box(x + w / 2, 0.52 - r * 0.105, 0.03 + 0.02 * math.sin(x * 4), w, 0.022, 0.004, ink, 0); x += w + 0.045
    text('Treaty', 0, 0.7, 0.045, 0.24, ink, (0, 0, 0), 0.003); wax = mat((0.55, 0.02, 0.02), 0.32, 0, (0.4, 0.01, 0.01), 5, 0.2); ball(0.4, -0.78, 0.05, 0.2, wax, (1, 1, 0.28), 0.25, 2.2); bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.016, location=(0.4, -0.78, 0.11)); done(bpy.context.object, wax, smooth=True); rib = mat((0.5, 0.03, 0.03), 0.6); box(0.33, -1.06, 0.03, 0.09, 0.42, 0.01, rib, 0, (0, 0, -0.15)); box(0.47, -1.06, 0.03, 0.09, 0.42, 0.01, rib, 0, (0, 0, 0.15))
    # a quill lies across it
    f = mat((0.93, 0.9, 0.84), 0.7, 0, (0.6, 0.55, 0.48), 30, 0.3, stretch=(1, 12, 1)); me = bpy.data.meshes.new('q'); n = 60; vs = []; fs = []
    for i in range(n + 1): t = i / n; w = 0.15 * math.sin(pi * min(1, t * 1.02)) ** 0.6 * (0.9 + 0.12 * R.random()); c = 0.25 * t * t; vs += [(c - w, t * 1.5, 0.05 + 0.02 * t), (c, t * 1.5, 0.09), (c + w * 0.8, t * 1.5, 0.05 + 0.02 * t)]
    for i in range(n): a = i * 3; fs += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
    me.from_pydata(vs, [], fs); o = bpy.data.objects.new('q', me); sc.collection.objects.link(o); done(o, f, smooth=True); o.location = (0.35, -0.25, 0.14); o.rotation_euler = (0.18, 0, -0.75); t = tube([(0, -0.55, -0.05), (0, 0, 0.08), (0.07, 0.8, 0.09), (0.24, 1.45, 0.09)], 0.014, mat((0.8, 0.7, 0.5), 0.5)); t.parent = o
def passport():
    c = mat((0.1, 0.015, 0.03), 0.55, 0, (0.07, 0.008, 0.02), 40, 0.35); g = mat((1, 0.72, 0.3), 0.35, 1.0); p = PAPER((0.9, 0.87, 0.78))
    def one(x, y, z, r):
        o = box(0, 0, 0, 1.25, 1.75, 0.14, c, 0.035); a = box(0.02, 0, 0.02, 1.245, 1.7, 0.1, p, 0); q = [a, text('PASSPORT', 0, 0.58, 0.142, 0.19, g, (0, 0, 0), 0.004)]
        bpy.ops.mesh.primitive_torus_add(major_radius=0.32, minor_radius=0.012, location=(0, -0.08, 0.145)); q.append(done(bpy.context.object, g, smooth=True))
        for k in (0.33, 0.66, 1): bpy.ops.mesh.primitive_torus_add(major_radius=0.32, minor_radius=0.008, location=(0, -0.08, 0.145)); t = done(bpy.context.object, g, smooth=True); t.scale = (k * 0.98 if k < 1 else 0.03, 1, 1); q.append(t)
        for v in (-0.17, 0, 0.17): q.append(box(0, -0.08 + v, 0.141, 2 * math.sqrt(0.32 ** 2 - v * v), 0.012, 0.006, g, 0))
        q.append(box(0, -0.66, 0.141, 0.2, 0.12, 0.006, g, 0.01))
        for i in q: i.parent = o; i.location = i.location - Vector((0, 0, 0.07))
        o.location = (x, y, z + 0.07); o.rotation_euler = (0, 0, r)
    one(0.28, 0.12, 0, -0.32); one(0, 0, 0.15, 0.08)
def border():
    red = mat((0.62, 0.03, 0.025), 0.45, 0, (0.45, 0.02, 0.02), 6, 0.1); wh = mat((0.86, 0.85, 0.8), 0.5, 0, (0.66, 0.64, 0.58), 6, 0.1); gr = mat((0.32, 0.34, 0.33), 0.6, 0.3); con = STONE((0.55, 0.54, 0.5)); gl = mat((0.05, 0.08, 0.1), 0.1, 0.3); roof = mat((0.12, 0.17, 0.2), 0.6, 0.4)
    box(-1.75, 0.3, 0, 1.9, 1.7, 0.12, con, 0.03); box(-1.75, 0.3, 0.12, 1.4, 1.2, 0.85, wh, 0.02); box(-1.75, 0.3, 0.97, 1.36, 1.16, 0.62, gl, 0.01); box(-1.75, 0.3, 1.59, 1.7, 1.5, 0.16, roof, 0.04)
    for x in (-2.44, -1.06, -1.75):
        for y in (-0.3, 0.9): box(x, y, 0.97, 0.08, 0.08, 0.62, wh, 0.01)
    box(-1.75, -0.46, 1.4, 1.1, 0.04, 0.26, wh, 0.02); text('BORDER', -1.75, -0.49, 1.53, 0.2, red, (pi / 2, 0, 0), 0.006); box(-0.55, -0.3, 0, 0.3, 0.34, 0.95, gr, 0.04)
    a = 0.16; L = 3.4; n = 9
    for i in range(n): d = (i + 0.5) / n * L; o = box(0, 0, 0, L / n, 0.1, 0.17, red if i % 2 == 0 else wh, 0.012); o.location = (-0.55 + d * math.cos(a), -0.3, 0.85 + d * math.sin(a)); o.rotation_euler = (0, -a, 0)
    cyl(1.2, -0.3 - 0.07, 0.85 + 1.75 * math.sin(a) + 0.02, 0.36, 0.05, red, 'y'); cyl(1.2, -0.3 - 0.1, 0.85 + 1.75 * math.sin(a) + 0.02, 0.27, 0.05, wh, 'y'); o = box(1.2, -0.44, 0.85 + 1.75 * math.sin(a) - 0.03, 0.42, 0.02, 0.1, red, 0); box(2.75, -0.3, 0, 0.12, 0.12, 0.98, gr, 0.02)
def bomb():
    m = mat((0.045, 0.045, 0.05), 0.35, 0.8, (0.02, 0.02, 0.022), 7, 0.25); ball(0, 0, 1, 1, m, rough=0.012, freq=6); cyl(0.42, 0, 1.92, 0.24, 0.32, m, bev=0.04).rotation_euler = (0, 0.43, 0); tube([(0.47, 0, 2.0), (0.56, 0, 2.3), (0.8, 0, 2.5), (1.05, 0, 2.42), (1.2, 0, 2.6)], 0.04, mat((0.6, 0.48, 0.3), 0.9, 0, (0.3, 0.2, 0.1), 50, 0.6)); ball(1.22, 0, 2.64, 0.12, mat((1, 0.6, 0.15), 1, emit=9), rough=0.3, freq=4); S = random.Random(1)
    for i in range(16): d = Vector((S.gauss(0, 1), S.gauss(0, 1), S.gauss(0.2, 1))).normalized(); q = Vector((1.22, 0, 2.64)); tube([q + d * 0.1, q + d * 0.2, q + d * S.uniform(0.28, 0.5)], 0.012, mat((1, 0.72, 0.25), 1, emit=14))
def swords():
    st = mat((0.82, 0.83, 0.85), 0.5, 0.75, (0.6, 0.61, 0.63), 5, 0.06, stretch=(8, 8, 0.4)); g = mat((0.75, 0.5, 0.2), 0.35, 1.0); l = mat((0.2, 0.07, 0.03), 0.8, 0, None, 40, 0.5)
    for s in (-1, 1):
        me = bpy.data.meshes.new('b'); vs = []; fs = []
        for z, w in ((0, 0.13), (2.3, 0.1), (2.62, 0.005)): vs += [(-w, 0, z), (0, -0.03 if w > 0.01 else 0, z), (w, 0, z), (0, 0.03 if w > 0.01 else 0, z)]
        for k in (0, 4):
            for i in range(4): fs.append((k + i, k + (i + 1) % 4, k + 4 + (i + 1) % 4, k + 4 + i))
        me.from_pydata(vs, [], fs); o = bpy.data.objects.new('b', me); sc.collection.objects.link(o); done(o, st); q = [box(0, 0, -0.07, 0.86, 0.1, 0.1, g, 0.03), cyl(0, 0, -0.34, 0.055, 0.52, l), ball(0, 0, -0.67, 0.12, g, (1, 0.7, 1), sub=4), ball(-0.43, 0, -0.02, 0.075, g, sub=3), ball(0.43, 0, -0.02, 0.075, g, sub=3)]
        for i in q: i.parent = o
        o.location = (-s * 0.85, s * 0.05, 0.2); o.rotation_euler = (0, s * 0.62, 0)
def oilpump():
    gr = mat((0.13, 0.24, 0.2), 0.5, 0.4, (0.16, 0.1, 0.06), 5, 0.2); y = mat((0.75, 0.42, 0.04), 0.5, 0.3, (0.4, 0.18, 0.04), 5, 0.2); i = IRON((0.3, 0.29, 0.28)); con = STONE((0.55, 0.53, 0.48)); box(0.1, 0, 0, 4.4, 1.1, 0.16, con, 0.03)
    for s in (-1, 1): tube([(-0.55, s * 0.4, 0.15), (-0.28, s * 0.25, 1.1), (0, s * 0.1, 2.2)], 0.06, gr); tube([(0.6, s * 0.4, 0.15), (0.3, s * 0.25, 1.1), (0, s * 0.1, 2.2)], 0.06, gr)
    box(0, 0, 1.0, 0.75, 0.6, 0.07, gr, 0.01); a = 0.16
    def on(o, x, z): o.location = (x * math.cos(a) - z * math.sin(a), 0, 2.28 + x * math.sin(a) + z * math.cos(a)); o.rotation_euler = (o.rotation_euler[0], -a, 0); return o
    on(box(0, 0, 0, 3.5, 0.2, 0.3, y, 0.02), 0, 0); H = lathe([(0, 0), (0.75, 0), (0.75, 0.24), (0, 0.24)], y, 48); H.matrix_world = Matrix.Translation((-1.72 * math.cos(a) + 0.32, 0.12, 2.28 - 1.72 * math.sin(a) - 0.1)) @ Matrix.Rotation(pi / 2, 4, 'X'); H.scale = (0.55, 1, 1)
    tube([(-1.82, 0, 2.0), (-1.82, 0, 1.2), (-1.82, 0, 0.7)], 0.025, i); cyl(-1.82, 0, 0.45, 0.13, 0.7, i, bev=0.02); cyl(-1.82, 0, 0.75, 0.2, 0.1, y); box(1.55, 0, 0.16, 0.9, 0.7, 0.7, gr, 0.04); cyl(1.45, -0.42, 0.95, 0.5, 0.16, y, 'y', 0.02); box(1.2, -0.44, 0.55, 0.75, 0.2, 0.42, i, 0.05); tube([(1.62, -0.45, 1.1), (1.66, -0.3, 1.8), (1.7, -0.1, 2.5)], 0.045, gr); tube([(1.62, 0.45, 1.1), (1.66, 0.3, 1.8), (1.7, 0.1, 2.5)], 0.045, gr)
def city():
    S = random.Random(12); gl = [mat((0.1, 0.2, 0.3), 0.12, 0.75, (0.05, 0.12, 0.2), 2, 0), mat((0.16, 0.26, 0.32), 0.15, 0.7, (0.08, 0.16, 0.22), 2, 0), mat((0.3, 0.27, 0.22), 0.3, 0.4, (0.2, 0.17, 0.13), 2, 0)]; fr = [mat((0.6, 0.62, 0.63), 0.5), mat((0.68, 0.6, 0.5), 0.7), mat((0.42, 0.3, 0.22), 0.8)]; con = STONE((0.4, 0.4, 0.39)); box(0, 0, -0.12, 4.6, 3.6, 0.12, con, 0.03)
    for x, y, w, d, h in [(-1.6, 0.9, 0.8, 0.8, 2.6), (-0.6, 1.1, 0.8, 0.7, 4.3), (0.45, 1.0, 0.9, 0.8, 3.4), (1.55, 1.0, 0.8, 0.8, 2.3), (-1.65, -0.2, 0.75, 0.7, 1.6), (-0.65, 0.0, 0.7, 0.7, 2.7), (0.4, -0.1, 0.75, 0.75, 1.9), (1.5, -0.1, 0.8, 0.7, 3.0), (-1.55, -1.15, 0.8, 0.6, 0.9), (-0.5, -1.1, 0.8, 0.6, 1.3), (0.55, -1.15, 0.7, 0.6, 0.8), (1.55, -1.15, 0.8, 0.6, 1.2)]:
        g, f = S.choice(gl), S.choice(fr); box(x, y, 0, w, d, h, g, 0.0); fl = int(h / 0.15)
        for i in range(fl + 1): box(x, y, i * h / fl - 0.012, w + 0.03, d + 0.03, 0.035, f, 0)
        for k in range(6):
            for q in (-1, 1): box(x - w / 2 + k * w / 5, y + q * d / 2, 0, 0.03, 0.03, h, f, 0); box(x + q * w / 2, y - d / 2 + k * d / 5, 0, 0.03, 0.03, h, f, 0)
        box(x, y, h, w * 0.5, d * 0.4, 0.14, f, 0.01)
        if h > 4: box(x, y, h, w * 0.6, d * 0.6, 0.5, g, 0); cyl(x, y, h + 0.95, 0.02, 1.0, f)
def factory():
    b = mat((0.42, 0.17, 0.1), 0.9, 0, (0.24, 0.09, 0.055), 9, 0.5); r = mat((0.2, 0.22, 0.24), 0.5, 0.5); g = mat((0.4, 0.52, 0.55), 0.2, 0.2); con = STONE((0.5, 0.49, 0.45)); box(0, 0, -0.1, 4.2, 2.6, 0.1, con, 0.02); box(-0.3, 0, 0, 3.0, 1.9, 1.15, b, 0.01)
    for i in range(4):
        x = -1.8 + i * 0.75; me = bpy.data.meshes.new('r'); me.from_pydata([(x, -0.97, 1.15), (x + 0.75, -0.97, 1.15), (x, -0.97, 1.7), (x, 0.97, 1.15), (x + 0.75, 0.97, 1.15), (x, 0.97, 1.7)], [], [(0, 1, 2), (3, 5, 4), (1, 4, 5, 2), (0, 2, 5, 3), (0, 3, 4, 1)]); o = bpy.data.objects.new('r', me); sc.collection.objects.link(o); done(o, b); o = box(0, 0, 0, 0.95, 1.98, 0.05, r, 0.01); o.location = (x + 0.375, 0, 1.45); o.rotation_euler = (0, math.atan2(0.55, 0.75), 0)
    for i in range(6): box(-1.55 + i * 0.5, -0.96, 0.4, 0.32, 0.05, 0.5, g, 0); box(-1.55 + i * 0.5, -0.98, 0.64, 0.32, 0.04, 0.03, con, 0); box(-1.55 + i * 0.5, -0.98, 0.4, 0.03, 0.04, 0.5, con, 0)
    for x, h in ((1.5, 3.3), (1.95, 2.8)): cyl(x, 0.3, h / 2, 0.19, h, b, r2=0.13); cyl(x, 0.3, h, 0.15, 0.12, con); cyl(x, 0.3, h - 0.4, 0.155, 0.2, mat((0.8, 0.78, 0.72), 0.8))
    sm = mat((0.55, 0.55, 0.56), 1.0, 0, (0.3, 0.3, 0.31), 3, 0.2)
    for x, h in ((1.5, 3.3), (1.95, 2.8)):
        for i in range(6): ball(x + 0.1 + i * i * 0.045, 0.3, h + 0.2 + i * 0.24, 0.13 + i * 0.055, sm, rough=0.35, freq=1.6, sub=4)
    box(1.75, -0.6, 0, 0.8, 0.7, 0.7, b, 0.01); cyl(1.75, -0.6, 0.95, 0.3, 0.5, r, bev=0.02)
def land(peak):
    n = 220; W = 4.0; me = bpy.data.meshes.new('g'); vs = []; cols = []
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = (i / n - 0.5) * W, (j / n - 0.5) * W; e = math.hypot(x, y) / (W / 2); q = Vector((x, y, 0)); rid = 0; amp = 0.55; f = 1.1
            for o in range(7): v = 1 - abs(noise.noise(q * f + Vector((peak * 5.3 + o * 9, 2.7, 0)))); rid += amp * v * v; amp *= 0.5; f *= 2.05
            if peak == 0: g = lambda a, b, w, t: t * max(0, 1 - math.hypot(x - a, y - b) / w); h = max(g(0.1, 0.25, 1.5, 2.0), g(-0.95, 0.0, 1.0, 1.25), g(1.0, -0.15, 0.95, 1.15), g(0.2, -0.75, 1.0, 0.75)) * (0.62 + 0.55 * rid) + 0.16 * max(0, 1 - e) - 0.02
            else: c = max(0, 1 - e); h = 2.1 * c ** 1.7 * (0.86 + 0.22 * rid); h = min(h, 1.62 - 0.55 * max(0, 0.3 - e) / 0.3 + 0.12 * rid) if e < 0.34 else h
            k = max(0.0, min(1.0, (1.0 - e + 0.06 * noise.noise(q * 5)) * 9)); vs.append((x, y, h * k - (1 - k) * 0.25)); cols.append((h, e))
    fs = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n) if max(cols[j * (n + 1) + i][1], cols[(j + 1) * (n + 1) + i + 1][1]) < 0.985]; me.from_pydata(vs, [], fs); o = bpy.data.objects.new('g', me); sc.collection.objects.link(o)
    m = bpy.data.materials.new('g'); m.use_nodes = True; nt = m.node_tree; B = nt.nodes['Principled BSDF']; B.inputs['Roughness'].default_value = 0.95; a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'c'; nt.links.new(a.outputs['Color'], B.inputs['Base Color']); ns = nt.nodes.new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value = 22; ns.inputs['Detail'].default_value = 10; bu = nt.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = 0.5; bu.inputs['Distance'].default_value = 0.04; nt.links.new(ns.outputs['Fac'], bu.inputs['Height']); nt.links.new(bu.outputs['Normal'], B.inputs['Normal']); me.update(); at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT')
    for i, v in enumerate(me.vertices):
        nz = v.normal.z; h = v.co.z; w = noise.noise(v.co * 4) * 0.18; mix = lambda p, q, k: [p[t] + (q[t] - p[t]) * max(0, min(1, k)) for t in range(3)]
        rock = mix((0.2, 0.17, 0.145), (0.34, 0.3, 0.26), 0.5 + noise.noise(v.co * 9)); green = mix((0.06, 0.1, 0.025), (0.14, 0.15, 0.05), 0.5 + noise.noise(v.co * 6))
        if peak == 0: c = mix(rock, green, (0.55 + w - h) * 5 * (nz - 0.2)); c = mix(c, (0.93, 0.95, 1.0), (h - 1.05 + w * 1.6) * 5 * max(0, nz * 1.7 - 0.45))
        else: c = mix((0.085, 0.065, 0.055), (0.17, 0.12, 0.09), 0.5 + noise.noise(v.co * 7)); c = mix(c, green, (0.4 + w - h) * 5)
        at.data[i].color = (*c, 1)
    done(o, m, smooth=True); return o
def mountain(): land(0)
def volcano():
    o = land(1); lava = mat((1.0, 0.1, 0.005), 1, 0, (0.5, 0.03, 0.0), 6, 0.3, emit=1.5); dg = o.data
    def h(x, y): n = 220; i = round((x / 4 + 0.5) * n); j = round((y / 4 + 0.5) * n); return dg.vertices[j * (n + 1) + i].co.z
    cyl(0, 0, 1.34, 0.42, 0.04, lava)
    for a0, L in ((-1.9, 1.25), (-1.2, 0.95), (-2.5, 0.85)):
        P = [];
        for k in range(22): t = k / 21; r = 0.36 + t * L; a = a0 + 0.16 * math.sin(t * 9 + a0); x, y = r * math.cos(a), r * math.sin(a); P.append((x, y, h(x, y) + 0.012))
        tube(P, 0.05, lava)
    S = random.Random(6)
    for i in range(60): t = S.random(); r = 0.25 + t * 0.75; a = S.random() * 2 * pi; q = S.random() ** 0.5; g = 0.09 + 0.17 * t; ball(math.cos(a) * r * q + 0.45 * t * t, math.sin(a) * r * q, 1.6 + t * 1.75, 0.2 + 0.23 * t, SM[int(min(2, t * 3 + S.random() * 0.6))], rough=0.5, freq=1.5, sub=4)
def bridge():
    r = mat((0.5, 0.09, 0.04), 0.5, 0.3, (0.36, 0.06, 0.03), 5, 0.1); a = mat((0.1, 0.1, 0.105), 0.9); con = STONE((0.55, 0.53, 0.49)); L = 7.0; box(0, 0, 1.0, L, 0.9, 0.05, a, 0); X = 1.75
    for y in (-0.47, 0.47):
        box(0, y, 0.86, L, 0.05, 0.2, r, 0.005)
        for i in range(47): x = -L / 2 + (i + 0.5) * L / 47; box(x, y, 0.87, 0.025, 0.06, 0.18, r, 0)
        def cable(x): d = abs(x); return 1.12 + 2.05 * ((d / X) ** 2 if d < X else max(0, (L / 2 - d) / (L / 2 - X)) ** 1.25)
        tube([(-L / 2 + i * L / 70, y, cable(-L / 2 + i * L / 70)) for i in range(71)], 0.035, r)
        for i in range(1, 46): x = -L / 2 + i * L / 46; box(x, y, 1.02, 0.013, 0.013, max(0.01, cable(x) - 1.02), r, 0)
        for x in (-X, X): box(x, y, 0.2, 0.2, 0.14, 3.1, r, 0.015)
    for x in (-X, X):
        box(x, 0, -0.1, 0.55, 1.4, 0.4, con, 0.04)
        for z in (0.5, 1.62, 2.2, 2.75, 3.15): box(x, 0, z, 0.15, 0.95, 0.15, r, 0.01)
    for x in (-L / 2, L / 2): box(x, 0, -0.1, 0.5, 1.3, 1.1, con, 0.04)
def house():
    w = mat((0.72, 0.62, 0.47), 0.9, 0, (0.55, 0.45, 0.32), 5, 0.3); rf = mat((0.42, 0.14, 0.07), 0.85, 0, (0.25, 0.08, 0.04), 12, 0.4); wd = WOOD((0.25, 0.13, 0.06)); g = mat((0.08, 0.12, 0.15), 0.1, 0.2); con = STONE()
    box(0, 0, 0, 2.2, 1.6, 0.14, con, 0.03); box(0, 0, 0.14, 2.0, 1.4, 1.15, w, 0.01); me = bpy.data.meshes.new('g'); me.from_pydata([(-1, -0.7, 1.29), (-1, 0.7, 1.29), (-1, 0, 2.15), (1, -0.7, 1.29), (1, 0.7, 1.29), (1, 0, 2.15)], [], [(0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2)]); o = bpy.data.objects.new('g', me); sc.collection.objects.link(o); done(o, w); S = random.Random(2); an = math.atan2(0.86, 0.7)
    for s in (-1, 1):
        for r in range(9):
            for k in range(14): o = box(0, 0, 0, 0.165, 0.15, 0.035, rf, 0.01); d = 0.08 + r * 0.128; o.location = (-1.1 + k * 0.17 + 0.0, s * (0.86 - d * math.cos(an)), 1.12 + d * math.sin(an) + 0.05 + S.uniform(-0.004, 0.006)); o.rotation_euler = (s * (an - 0.08), 0, 0)
    box(0, 0, 2.16, 2.36, 0.14, 0.09, rf, 0.03); box(0.55, 0.3, 1.6, 0.28, 0.28, 0.85, con, 0.02); box(-0.55, -0.71, 0.14, 0.42, 0.05, 0.85, wd, 0.01)
    for x in (0.1, 0.65): box(x, -0.7, 0.5, 0.36, 0.05, 0.45, wd, 0.01); box(x, -0.72, 0.53, 0.28, 0.05, 0.39, g, 0); box(x, -0.745, 0.71, 0.28, 0.03, 0.025, wd, 0); box(x, -0.745, 0.53, 0.025, 0.03, 0.39, wd, 0)
    box(1.0, 0, 0.5, 0.05, 0.36, 0.45, wd, 0.01); box(1.02, 0, 0.53, 0.05, 0.28, 0.39, g, 0)
def letterseal():
    p = PAPER((0.9, 0.82, 0.64)); box(0, 0, 0, 2.0, 1.35, 0.05, p, 0.015); me = bpy.data.meshes.new('f'); me.from_pydata([(-0.99, 0.665, 0.056), (0.99, 0.665, 0.056), (0, -0.16, 0.085)], [], [(0, 2, 1)]); o = bpy.data.objects.new('f', me); sc.collection.objects.link(o); done(o, PAPER((0.95, 0.88, 0.72))); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = 0.015; wax = mat((0.55, 0.02, 0.02), 0.3, 0, (0.4, 0.01, 0.01), 5, 0.2); ball(0, -0.12, 0.09, 0.22, wax, (1, 1, 0.3), 0.22, 2.4); bpy.ops.mesh.primitive_torus_add(major_radius=0.13, minor_radius=0.018, location=(0, -0.12, 0.15)); done(bpy.context.object, wax, smooth=True); text('R', 0, -0.12, 0.15, 0.19, wax, (0, 0, 0), 0.012)
SM = [mat((0.16, 0.13, 0.12), 1, 0, (0.07, 0.055, 0.05), 4, 0.4), mat((0.26, 0.24, 0.23), 1, 0, (0.13, 0.12, 0.11), 4, 0.4), mat((0.4, 0.38, 0.37), 1, 0, (0.22, 0.2, 0.2), 4, 0.4)]
def explosion():
    S = random.Random(9); hot = mat((1.0, 0.5, 0.08), 1, 0, (0.9, 0.08, 0.005), 2.2, 0.3, emit=1.0); core = mat((1.0, 0.85, 0.45), 1, 0, (1.0, 0.4, 0.05), 2, 0, emit=1.8)
    ball(0, 0, 0.7, 0.75, core, rough=0.3)
    for i in range(44): d = Vector((S.gauss(0, 1), S.gauss(0, 1), S.gauss(0.45, 0.9))).normalized(); r = S.uniform(0.55, 1.0); q = d * r; q.z = max(0.05, q.z * 0.95 + 0.7); ball(q.x, q.y, q.z, S.uniform(0.3, 0.5), hot if r < 0.86 else SM[S.randrange(3)], rough=0.55, freq=1.5, sub=4)
    for i in range(34): d = Vector((S.gauss(0, 1), S.gauss(0, 1), abs(S.gauss(0.5, 0.7)))).normalized(); r = S.uniform(1.6, 2.2); box(d.x * r, d.y * r, 0.5 + d.z * r, 0.07, 0.07, 0.07, SM[0], 0.01, (S.random() * 3, S.random() * 3, 0))
def turned(o, axis='x'):
    o.rotation_euler = {'x': (0, pi / 2, 0), 'y': (pi / 2, 0, 0)}[axis]; return o
def hull(sections, m, cap=True, n=28, p=2.0):
    """a body along x: (x, half width, half height, middle height); p = 2 round, 4 boxy"""
    vs, fs = [], []
    for x, w, h, z in sections:
        for i in range(n): a = i / n * 2 * pi; c, q = math.cos(a), math.sin(a); vs.append((x, w * math.copysign(abs(c) ** (2 / p), c), z + h * math.copysign(abs(q) ** (2 / p), q)))
    for j in range(len(sections) - 1):
        for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    fs += [tuple(reversed(range(n))), tuple(range((len(sections) - 1) * n, len(sections) * n))]; me = bpy.data.meshes.new('h'); me.from_pydata(vs, [], fs); o = bpy.data.objects.new('h', me); sc.collection.objects.link(o); done(o, m, smooth=True); return o
def slab(P, t, m, bev=0.01):
    """a flat plate (wing, fin) from four or more corners"""
    P = [Vector(p) for p in P]; nr = (P[1] - P[0]).cross(P[2] - P[0]).normalized() * t / 2; n = len(P); me = bpy.data.meshes.new('s'); me.from_pydata([p + nr for p in P] + [p - nr for p in P], [], [tuple(range(n)), tuple(reversed(range(n, 2 * n)))] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]); o = bpy.data.objects.new('s', me); sc.collection.objects.link(o); return done(o, m, bev)
def wheel(x, y, z, r, w, hub=None):
    cyl(x, y, z, r, w, mat((0.035, 0.035, 0.037), 0.9), 'y', 0.02); cyl(x, y, z, r * 0.55, w + 0.02, hub or mat((0.5, 0.5, 0.5), 0.4, 0.8), 'y', 0.01); cyl(x, y, z, r * 0.16, w + 0.05, hub or mat((0.4, 0.4, 0.4), 0.4, 0.8), 'y')
def tank():
    g = mat((0.22, 0.23, 0.12), 0.75, 0.2, (0.13, 0.12, 0.065), 4, 0.25); d = mat((0.13, 0.13, 0.07), 0.8, 0.2, (0.08, 0.065, 0.04), 5, 0.3); t = mat((0.1, 0.095, 0.085), 0.65, 0.6, (0.13, 0.08, 0.04), 8, 0.4); L = 1.75
    me = bpy.data.meshes.new('h'); pr = [(-1.75, 0.95), (-1.8, 0.62), (-1.45, 0.36), (1.5, 0.36), (1.95, 0.68), (1.25, 1.0)]; me.from_pydata([(x, s * 0.62, z) for s in (-1, 1) for x, z in pr], [], [tuple(range(6)), tuple(reversed(range(6, 12)))] + [((i + 1) % 6, i, i + 6, (i + 1) % 6 + 6) for i in range(6)]); o = bpy.data.objects.new('h', me); sc.collection.objects.link(o); done(o, g, 0.02)
    for s in (-1, 1):
        box(-0.12, s * 0.8, 0.9, 3.5, 0.52, 0.07, g, 0.02); y = s * 0.84
        P = []
        for i in range(74):
            a = i / 74 * (2 * 2.9 + 2 * pi * 0.3 + 0.25); q = 2.9
            if a < q: x, z, r = -q / 2 + a, 0.05, 0
            elif a < q + 1.07: w = (a - q) / 1.07 * pi * 0.96; x, z, r = q / 2 + 0.32 * math.sin(w), 0.4 - 0.35 * math.cos(w), -w
            elif a < 2 * q + 1.07: k = a - q - 1.07; x, z, r = q / 2 - k, 0.75, pi
            else: w = (a - 2 * q - 1.07) / 1.07 * pi; x, z, r = -q / 2 - 0.32 * math.sin(w), 0.4 + 0.35 * math.cos(w), pi - w
            box(x, y, z - 0.035, 0.095, 0.42, 0.07, t, 0.012, (0, r, 0))
        for i in range(6): x = -1.15 + i * 0.46; cyl(x, y + s * 0.02, 0.3, 0.215, 0.42, d, 'y', 0.02); cyl(x, y + s * 0.03, 0.3, 0.09, 0.45, g, 'y', 0.02)
        for x in (-1.45, 1.45): cyl(x, y + s * 0.02, 0.42, 0.24, 0.42, d, 'y', 0.02); cyl(x, y + s * 0.03, 0.42, 0.1, 0.45, g, 'y', 0.02)
        box(-0.5, s * 0.86, 0.97, 0.9, 0.3, 0.16, d, 0.03); box(0.75, s * 0.86, 0.97, 0.55, 0.3, 0.13, d, 0.03)
    hull([(-1.15, 0.55, 0.05, 1.2), (-1.05, 0.68, 0.2, 1.2), (-0.2, 0.74, 0.25, 1.22), (0.45, 0.6, 0.23, 1.2), (0.78, 0.34, 0.15, 1.19), (0.82, 0.24, 0.1, 1.19)], g, p=3.2); cyl(0, 0, 1.0, 0.68, 0.1, d); cyl(1.75, 0, 1.22, 0.065, 2.1, g, 'x', 0.005); cyl(1.35, 0, 1.22, 0.095, 0.4, g, 'x', 0.02); cyl(2.75, 0, 1.22, 0.1, 0.26, d, 'x', 0.015); cyl(2.885, 0, 1.22, 0.05, 0.01, mat((0, 0, 0), 1), 'x')
    cyl(-0.3, -0.25, 1.49, 0.2, 0.1, d, bev=0.02); cyl(-0.35, 0.25, 1.49, 0.24, 0.16, g, bev=0.02); cyl(-0.1, 0.25, 1.68, 0.028, 0.75, t, 'x'); box(-0.42, 0.25, 1.56, 0.25, 0.08, 0.13, t, 0.01); cyl(-0.95, -0.4, 1.95, 0.009, 1.2, t); box(-1.15, 0, 1.1, 0.3, 1.0, 0.24, d, 0.04)
    for y in (-0.42, 0.42): cyl(1.62, y, 0.93, 0.08, 0.06, mat((0.9, 0.85, 0.7), 0.2), 'x')
    text('★', 0.05, -0.73, 1.22, 0.3, mat((0.8, 0.78, 0.7), 0.8), (pi / 2 - 0.1, 0, 0), 0.02) if False else None
def train():
    r = mat((0.55, 0.045, 0.03), 0.35, 0.1, (0.42, 0.03, 0.022), 3, 0.05); w = mat((0.85, 0.8, 0.68), 0.4, 0, (0.72, 0.66, 0.53), 3, 0.05); k = mat((0.05, 0.05, 0.055), 0.6, 0.5, (0.09, 0.06, 0.04), 7, 0.2); g = mat((0.03, 0.05, 0.065), 0.08, 0.4); s = mat((0.6, 0.6, 0.6), 0.35, 0.9); gr = mat((0.3, 0.31, 0.32), 0.6, 0.4)
    def body(x0, x1, nose, m1, m2):
        q = lambda lo, hi, hw, m, off=0: hull(([(x0 + off, hw, (hi - lo) / 2, (hi + lo) / 2), (x1 - (0.55 if nose else 0), hw, (hi - lo) / 2, (hi + lo) / 2)] + ([(x1 - 0.2, hw * 0.95, (hi - lo) / 2 * 0.98, (hi + lo) / 2 - 0.01), (x1 + 0.05, hw * 0.78, (hi - lo) / 2 * 0.86, (hi + lo) / 2 - 0.04)] if nose else [])), m, p=7)
        q(0.45, 1.75, 0.6, m1); q(0.82, 0.98, 0.615, m2); q(0.42, 0.5, 0.62, k)
        box((x0 + x1) / 2 - 0.1, 0, 1.72, x1 - x0 - 0.7, 0.85, 0.1, gr, 0.04)
    body(-1.25, 2.0, True, r, w); S = [(2.03, 0.22), (2.03, -0.22)]
    for y in (-0.26, 0.26): o = box(0, 0, 0, 0.04, 0.42, 0.4, g, 0.03); o.location = (1.93, y, 1.42); o.rotation_euler = (0, -0.22, y * 0.55)
    for y in (-0.3, 0.3): cyl(2.02, y, 0.72, 0.075, 0.1, s, 'x', 0.01); cyl(2.07, y, 0.72, 0.055, 0.03, mat((1, 0.95, 0.75), 0.2, emit=2.5), 'x')
    cyl(1.93, 0, 1.68, 0.06, 0.1, mat((1, 0.95, 0.75), 0.2, emit=2.5), 'x'); box(2.05, 0, 0.32, 0.12, 1.05, 0.14, k, 0.02); box(2.1, 0, 0.1, 0.1, 0.95, 0.24, gr, 0.03)
    for y in (-0.35, 0.35): cyl(2.17, y, 0.42, 0.085, 0.14, k, 'x', 0.01)
    for sd in (-1, 1):
        box(1.35, sd * 0.6, 1.2, 0.32, 0.03, 0.34, g, 0.02); box(0.98, sd * 0.605, 0.55, 0.26, 0.03, 1.05, w, 0.02)
        for i in range(4): box(-0.95 + i * 0.44, sd * 0.605, 1.12, 0.34, 0.03, 0.36, gr, 0.01); [box(-0.95 + i * 0.44, sd * 0.62, 1.15 + j * 0.055, 0.3, 0.03, 0.02, k, 0) for j in range(6)]
    for i in range(3): cyl(-0.8 + i * 0.65, 0, 1.84, 0.2, 0.08, k, bev=0.02)
    body(-4.45, -1.42, False, r, w); box(-1.33, 0, 0.55, 0.2, 0.7, 1.0, k, 0.02)
    for sd in (-1, 1):
        for i in range(6): box(-4.15 + i * 0.48, sd * 0.605, 1.08, 0.34, 0.03, 0.42, g, 0.03)
    for x in (-3.95, -3.45, -2.25, -1.8, -0.75, -0.25, 0.9, 1.4):
        for y in (-0.42, 0.42): cyl(x, y, 0.23, 0.2, 0.1, k, 'y', 0.015); cyl(x, y * 1.12, 0.23, 0.13, 0.05, s, 'y', 0.01)
    for x in (-3.7, -2.02, -0.5, 1.15): box(x, 0, 0.2, 0.95, 1.02, 0.12, k, 0.02)
    bed = STONE((0.4, 0.37, 0.33)); wood = WOOD((0.3, 0.2, 0.12)); box(-1.2, 0, -0.2, 7.2, 1.7, 0.1, bed, 0.03)
    for i in range(20): box(-4.6 + i * 0.36, 0, -0.1, 0.16, 1.45, 0.07, wood, 0.01)
    for y in (-0.42, 0.42): box(-1.2, y, -0.03, 7.2, 0.07, 0.07, s, 0.01)
def locomotive():
    k = mat((0.045, 0.047, 0.05), 0.35, 0.7, (0.02, 0.02, 0.022), 5, 0.12); r = mat((0.5, 0.04, 0.025), 0.45, 0.1, (0.36, 0.03, 0.02), 5, 0.1); b = mat((0.9, 0.6, 0.22), 0.28, 1.0); s = mat((0.6, 0.6, 0.6), 0.35, 0.9); g = mat((0.04, 0.05, 0.06), 0.1, 0.3); smo = mat((0.62, 0.62, 0.63), 1, 0, (0.36, 0.36, 0.37), 3, 0.2)
    cyl(0.55, 0, 1.1, 0.48, 2.5, k, 'x', 0.02); cyl(1.85, 0, 1.1, 0.5, 0.22, k, 'x', 0.05); cyl(1.98, 0, 1.1, 0.38, 0.06, k, 'x', 0.03); cyl(2.02, 0, 1.1, 0.06, 0.06, b, 'x', 0.01)
    for x in (-0.5, 0.1, 0.7, 1.3): cyl(x, 0, 1.1, 0.49, 0.045, b, 'x')
    lathe([(0.15, 1.5), (0.14, 1.95), (0.2, 2.1), (0.27, 2.2), (0.27, 2.26), (0.18, 2.24)], k).location = (1.6, 0, 0); lathe([(0.2, 1.5), (0.2, 1.68), (0.12, 1.8), (0.01, 1.82)], b).location = (0.75, 0, 0); lathe([(0.16, 1.5), (0.16, 1.66), (0.09, 1.76), (0.01, 1.78)], b).location = (0.0, 0, 0); cyl(1.9, 0, 1.72, 0.13, 0.22, k, 'x', 0.02); cyl(2.02, 0, 1.72, 0.1, 0.03, mat((1, 0.93, 0.7), 0.2, emit=2.5), 'x')
    box(-1.15, 0, 0.62, 0.95, 1.2, 1.05, r, 0.02)
    for y in (-0.56, 0.56):
        for x in (-1.58, -0.72): box(x, y, 1.67, 0.09, 0.08, 0.5, r, 0.01)
    box(-1.18, 0, 2.17, 1.25, 1.4, 0.08, k, 0.03); box(-1.15, 0, 1.67, 0.7, 1.0, 0.48, g, 0); box(0.35, 0, 0.52, 3.5, 1.1, 0.1, r, 0.02); box(2.12, 0, 0.42, 0.12, 1.25, 0.22, r, 0.02)
    slab([(2.18, -0.55, 0.42), (2.18, 0.55, 0.42), (2.55, 0.12, 0.05), (2.55, -0.12, 0.05)], 0.05, r)
    for i in range(9): y = -0.52 + i * 0.13; tube([(2.2, y, 0.44), (2.35, y * 0.7, 0.24), (2.58, y * 0.25, 0.04)], 0.018, k)
    for sd in (-1, 1):
        y = sd * 0.6
        for x in (-1.15, -0.35, 0.45):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.35, minor_radius=0.05, location=(x, y, 0.38), rotation=(pi / 2, 0, 0)); done(bpy.context.object, k, smooth=True); cyl(x, y, 0.38, 0.09, 0.14, r, 'y', 0.02)
            for q in range(10): a = q / 10 * 2 * pi; o = box(0, 0, 0, 0.035, 0.05, 0.3, r, 0); o.location = (x + math.sin(a) * 0.18, y, 0.38 + math.cos(a) * 0.18); o.rotation_euler = (0, a, 0)
        for x in (1.25, 1.75): cyl(x, y * 0.85, 0.24, 0.22, 0.1, r, 'y', 0.02); cyl(x, y * 0.87, 0.24, 0.13, 0.12, k, 'y', 0.02)
        box(-0.35, sd * 0.69, 0.27, 1.75, 0.035, 0.075, s, 0.01); box(0.65, sd * 0.72, 0.36, 1.2, 0.03, 0.05, s, 0.01); cyl(1.4, sd * 0.68, 0.52, 0.17, 0.55, k, 'x', 0.02); cyl(1.68, sd * 0.68, 0.52, 0.175, 0.03, b, 'x')
    for i in range(9): ball(1.55 - i * i * 0.05, 0, 2.45 + i * 0.17 - i * i * 0.004, 0.17 + i * 0.05, smo, rough=0.38, freq=1.6, sub=4)
    for y in (-0.6, 0.6): box(0.4, y, -0.07, 4.6, 0.07, 0.07, s, 0.01)
    for i in range(13): box(-1.75 + i * 0.36, 0, -0.14, 0.16, 1.6, 0.07, WOOD((0.3, 0.2, 0.12)), 0.01)
def plane():
    w = mat((0.88, 0.89, 0.9), 0.28, 0.05, (0.8, 0.81, 0.83), 2, 0.02); b = mat((0.03, 0.1, 0.34), 0.3, 0.05, (0.02, 0.08, 0.28), 2, 0.02); s = mat((0.62, 0.63, 0.65), 0.35, 0.7); g = mat((0.03, 0.04, 0.05), 0.1, 0.3)
    hull([(-3.25, 0.03, 0.04, 0.28), (-2.6, 0.17, 0.18, 0.17), (-1.7, 0.33, 0.34, 0.04), (-1.0, 0.37, 0.38, 0), (1.8, 0.37, 0.38, 0), (2.4, 0.33, 0.35, -0.02), (2.75, 0.23, 0.26, -0.05), (2.95, 0.1, 0.12, -0.08), (3.0, 0.02, 0.03, -0.09)], w); 
    for sd in (-1, 1):
        slab([(0.9, sd * 0.25, -0.18), (-0.45, sd * 0.25, -0.18), (-1.5, sd * 3.1, 0.12), (-1.15, sd * 3.1, 0.12)], 0.06, w, 0.02); slab([(-1.15, sd * 3.08, 0.12), (-1.5, sd * 3.08, 0.12), (-1.72, sd * 3.2, 0.52), (-1.5, sd * 3.2, 0.52)], 0.035, b); slab([(-2.4, sd * 0.1, 0.24), (-2.95, sd * 0.1, 0.24), (-3.4, sd * 1.15, 0.32), (-3.12, sd * 1.15, 0.32)], 0.04, w)
        for k, (x, y) in enumerate(((0.45, 1.0), (-0.2, 1.95))): h = hull([(x - 0.75, 0.07, 0.07, -0.42), (x - 0.45, 0.15, 0.15, -0.4), (x + 0.1, 0.2, 0.2, -0.4), (x + 0.22, 0.19, 0.19, -0.4)], s if False else b); h.location.y = sd * y; cyl(x + 0.215, sd * y, -0.4, 0.165, 0.03, g, 'x'); ball(x + 0.23, sd * y, -0.4, 0.05, s, sub=3); slab([(x + 0.05, sd * y, -0.24), (x - 0.4, sd * y, -0.24), (x - 0.65, sd * y, -0.06), (x - 0.2, sd * y, -0.06)], 0.04, w)
        for i in range(30): ball(1.95 - i * 0.125, sd * 0.368, 0.1, 0.03, g, (0.75, 0.3, 1), sub=2)
        slab([(2.52, sd * 0.255, 0.05), (2.72, sd * 0.17, 0.03), (2.66, sd * 0.14, 0.14), (2.5, sd * 0.2, 0.18)], 0.03, g, 0.005)
    slab([(-2.1, 0, 0.3), (-3.0, 0, 0.3), (-3.55, 0, 1.45), (-3.15, 0, 1.45)], 0.07, b, 0.02); slab([(2.74, -0.1, 0.1), (2.74, 0.1, 0.1), (2.6, 0.12, 0.2), (2.6, -0.12, 0.2)], 0.03, g, 0.005)
def ship():
    S = random.Random(4); h = mat((0.42, 0.035, 0.025), 0.5, 0.2, (0.26, 0.03, 0.02), 4, 0.15); bl = mat((0.03, 0.07, 0.14), 0.45, 0.2, (0.02, 0.05, 0.1), 4, 0.1); w = mat((0.85, 0.85, 0.82), 0.5, 0, (0.7, 0.69, 0.64), 5, 0.08); d = mat((0.25, 0.13, 0.09), 0.8); g = mat((0.03, 0.05, 0.065), 0.1, 0.4); C = [mat(c, 0.55, 0.2, [q * 0.72 for q in c], 6, 0.12) for c in ((0.5, 0.05, 0.03), (0.04, 0.16, 0.36), (0.7, 0.34, 0.04), (0.06, 0.28, 0.15), (0.62, 0.6, 0.56), (0.3, 0.1, 0.06), (0.05, 0.3, 0.36))]
    def shell(z0, z1, m):
        P = [(-3.4, 0.5), (-3.3, 0.6), (-1, 0.66), (1.8, 0.66), (2.7, 0.5), (3.25, 0.24), (3.62, 0.015)]; n = len(P); f = lambda x, y, z: (x + (0.32 * (z / 0.9) if x > 2 else 0), y * (0.86 + 0.14 * min(1, z / 0.4)), z); vs = [f(x, y, z) for z in (z0, z1) for x, y in P + [(x, -y) for x, y in reversed(P)]]; q = 2 * n; me = bpy.data.meshes.new('s'); me.from_pydata(vs, [], [tuple(range(q)), tuple(reversed(range(q, 2 * q)))] + [(i, i + q, (i + 1) % q + q, (i + 1) % q) for i in range(q)]); o = bpy.data.objects.new('s', me); sc.collection.objects.link(o); done(o, m, 0.012); bpy.context.view_layer.objects.active = o
    shell(0, 0.24, h); shell(0.24, 0.85, bl); shell(0.85, 0.87, d); shell(0.3, 0.33, w) if False else None
    for i in range(11):
        x = -2.05 + i * 0.44
        for j in range(5):
            y = -0.5 + j * 0.25
            if x > 2.1 and abs(y) > 0.3: continue
            for k in range(S.choice((3, 4, 4, 5)) - (2 if x > 1.9 else 0)): box(x, y, 0.88 + k * 0.2, 0.41, 0.235, 0.192, S.choice(C), 0.006)
    box(-2.75, 0, 0.87, 0.62, 1.1, 1.35, w, 0.02); box(-2.72, 0, 2.05, 0.5, 1.4, 0.24, w, 0.02); box(-2.46, 0, 2.12, 0.03, 1.36, 0.12, g, 0)
    for k in range(4):
        for i in range(7): box(-2.435, -0.42 + i * 0.14, 1.08 + k * 0.24, 0.02, 0.075, 0.09, g, 0)
        for i in range(3): box(-2.92 + i * 0.18, -0.555, 1.08 + k * 0.24, 0.08, 0.02, 0.09, g, 0)
    box(-3.15, 0, 0.87, 0.28, 0.5, 1.35, bl, 0.03); cyl(-2.75, 0, 2.6, 0.02, 0.65, w); box(-2.75, 0, 2.7, 0.03, 0.4, 0.03, w, 0); cyl(3.3, 0, 1.2, 0.02, 0.7, w)
def submarine():
    k = mat((0.075, 0.085, 0.095), 0.45, 0.35, (0.04, 0.045, 0.05), 3, 0.12); r = mat((0.3, 0.05, 0.035), 0.6, 0.2); b = mat((0.7, 0.5, 0.22), 0.35, 1.0)
    hull([(-3.3, 0.02, 0.02, 0), (-2.8, 0.17, 0.17, 0), (-1.9, 0.4, 0.4, 0), (-1.0, 0.5, 0.5, 0), (1.9, 0.5, 0.5, 0), (2.6, 0.43, 0.43, 0), (3.0, 0.28, 0.28, 0), (3.18, 0.1, 0.1, 0), (3.2, 0.01, 0.01, 0)], k); o = hull([(0.35, 0.03, 0.42, 0.75), (0.5, 0.11, 0.42, 0.75), (1.0, 0.16, 0.42, 0.75), (1.4, 0.11, 0.42, 0.75), (1.5, 0.03, 0.42, 0.75)], k, p=5); box(0.2, 0, 0.44, 3.6, 0.36, 0.07, k, 0.03)
    for s in (-1, 1): slab([(1.15, s * 0.1, 0.82), (0.8, s * 0.1, 0.82), (0.78, s * 0.62, 0.82), (0.98, s * 0.62, 0.82)], 0.045, k); slab([(-2.35, s * 0.2, 0), (-2.85, s * 0.1, 0), (-2.95, s * 0.72, 0), (-2.7, s * 0.72, 0)], 0.05, k)
    slab([(-2.35, 0, 0.2), (-2.85, 0, 0.1), (-2.95, 0, 0.85), (-2.65, 0, 0.85)], 0.05, k); slab([(-2.35, 0, -0.2), (-2.85, 0, -0.1), (-2.95, 0, -0.62), (-2.65, 0, -0.62)], 0.05, k); cyl(0.95, 0, 1.5, 0.028, 0.75, k); box(0.99, 0, 1.82, 0.1, 0.06, 0.06, k, 0.01); cyl(0.75, 0, 1.35, 0.02, 0.5, k); cyl(1.15, 0, 1.3, 0.035, 0.3, k)
    for i in range(7): a = i / 7 * 2 * pi; slab([(-3.18, math.cos(a) * 0.05, math.sin(a) * 0.05), (-3.28, math.cos(a + 0.5) * 0.08, math.sin(a + 0.5) * 0.08), (-3.32, math.cos(a + 0.55) * 0.36, math.sin(a + 0.55) * 0.36), (-3.2, math.cos(a + 0.1) * 0.36, math.sin(a + 0.1) * 0.36)], 0.015, b, 0.003)
    for i in range(12): cyl(-1.35 + i * 0.13 - (0.0 if i < 12 else 0), 0, 0.515, 0.045, 0.02, r)
def helicopter():
    g = mat((0.17, 0.2, 0.11), 0.6, 0.15, (0.11, 0.12, 0.065), 4, 0.12); k = mat((0.045, 0.045, 0.05), 0.5, 0.4); w = mat((0.04, 0.06, 0.075), 0.08, 0.4)
    hull([(-1.5, 0.16, 0.18, 0.35), (-1.0, 0.4, 0.42, 0.12), (-0.4, 0.52, 0.55, 0), (0.8, 0.52, 0.55, 0), (1.35, 0.44, 0.45, -0.08), (1.75, 0.26, 0.27, -0.2), (1.9, 0.06, 0.08, -0.25)], g, p=3); hull([(-3.4, 0.07, 0.09, 0.55), (-1.3, 0.2, 0.24, 0.32)], g); slab([(-3.05, 0, 0.55), (-3.4, 0, 0.55), (-3.85, 0, 1.4), (-3.55, 0, 1.4)], 0.08, g, 0.02); slab([(-3.0, -0.8, 0.55), (-3.3, -0.8, 0.55), (-3.3, 0.8, 0.55), (-3.0, 0.8, 0.55)], 0.05, g)
    hull([(-0.95, 0.12, 0.08, 0.68), (-0.6, 0.3, 0.2, 0.66), (0.4, 0.3, 0.2, 0.66), (0.75, 0.14, 0.1, 0.62)], g, p=3); cyl(-0.05, 0, 0.98, 0.06, 0.36, k); cyl(-0.05, 0, 1.12, 0.16, 0.1, k, bev=0.02)
    for i in range(4): a = 0.45 + i * pi / 2; o = box(0, 0, 0, 3.0, 0.16, 0.022, k, 0.005); o.location = (-0.05 + math.cos(a) * 1.58, math.sin(a) * 1.58, 1.13); o.rotation_euler = (0.06, -0.02, a)
    for i in range(4): a = 0.3 + i * pi / 2; o = box(0, 0, 0, 0.55, 0.012, 0.07, k, 0.003); o.location = (-3.68 + math.cos(a) * 0.28, -0.1, 1.32 + math.sin(a) * 0.28); o.rotation_euler = (0, -a, 0)
    for s in (-1, 1): slab([(1.3, s * 0.448, 0.02), (1.62, s * 0.33, -0.08), (1.3, s * 0.36, 0.3), (1.05, s * 0.46, 0.38)], 0.03, w, 0.005); box(0.75, s * 0.525, 0.05, 0.36, 0.02, 0.34, w, 0.02); box(0.1, s * 0.53, 0.05, 0.36, 0.02, 0.34, w, 0.02); box(-0.4, s * 0.53, 0.05, 0.36, 0.02, 0.34, w, 0.02); wheel(0.85, s * 0.62, -0.72, 0.17, 0.12); tube([(0.8, s * 0.4, -0.4), (0.84, s * 0.55, -0.6), (0.85, s * 0.58, -0.72)], 0.04, k)
    slab([(1.45, -0.3, 0.26), (1.45, 0.3, 0.26), (1.72, 0.2, -0.0), (1.72, -0.2, -0.0)], 0.04, w, 0.005); wheel(-2.9, 0, 0.12, 0.12, 0.08); tube([(-2.9, 0, 0.5), (-2.9, 0, 0.3), (-2.9, 0, 0.12)], 0.03, k)
def rocket():
    w = mat((0.88, 0.88, 0.87), 0.4, 0.05, (0.76, 0.76, 0.74), 3, 0.04); k = mat((0.04, 0.04, 0.045), 0.5, 0.2); r = mat((0.55, 0.04, 0.03), 0.4, 0.1); s = mat((0.4, 0.36, 0.33), 0.35, 0.95); f = mat((1, 0.3, 0.02), 1, 0, (1, 0.16, 0.01), 2, 0, emit=1.8); c = mat((1, 0.9, 0.55), 1, 0, (1, 0.7, 0.25), 2, 0, emit=4)
    lathe([(0.4, 0.4), (0.42, 0.45), (0.42, 3.9), (0.36, 4.1), (0.36, 5.1), (0.44, 5.3), (0.44, 5.9), (0.36, 6.35), (0.2, 6.75), (0.02, 6.95)], w); cyl(0, 0, 4.0, 0.405, 0.2, k, r2=0.375); cyl(0, 0, 0.75, 0.425, 0.35, k); cyl(0, 0, 3.5, 0.425, 0.12, r); cyl(0, 0, 1.6, 0.425, 0.12, r)
    for a in (pi * 0.0, pi):
        x, y = math.cos(a) * 0.64, math.sin(a) * 0.64; o = lathe([(0.2, 0.3), (0.21, 0.35), (0.21, 2.9), (0.12, 3.3), (0.01, 3.5)], w); o.location = (x, y, 0); cyl(x, y, 2.7, 0.215, 0.1, r); lathe([(0.1, 0.32), (0.18, 0.05), (0.16, 0.05)], s).location = (x, y, 0); lathe([(0.13, 0.06), (0.16, -0.3), (0.1, -0.8), (0.01, -1.3)], f).location = (x, y, 0)
    lathe([(0.15, 0.45), (0.3, 0.05), (0.28, 0.05)], s); lathe([(0.24, 0.06), (0.3, -0.4), (0.2, -1.1), (0.01, -1.9)], f); lathe([(0.12, 0.06), (0.15, -0.4), (0.09, -0.9), (0.01, -1.3)], c)
    for i in range(4): a = i / 4 * 2 * pi + pi / 4; q = Vector((math.cos(a), math.sin(a), 0)); slab([q * 0.4 + Vector((0, 0, 1.25)), q * 0.4 + Vector((0, 0, 0.45)), q * 0.8 + Vector((0, 0, 0.25)), q * 0.8 + Vector((0, 0, 0.6))], 0.04, r)
def satellite():
    au = mat((1.0, 0.62, 0.2), 0.3, 1.0, (0.7, 0.36, 0.08), 14, 0.9); p = mat((0.02, 0.05, 0.16), 0.2, 0.55, (0.012, 0.03, 0.1), 3, 0); s = mat((0.7, 0.71, 0.72), 0.35, 0.8); w = mat((0.85, 0.85, 0.83), 0.5); box(0, 0, -0.55, 0.85, 0.85, 1.1, au, 0.03); box(0, 0, 0.55, 0.9, 0.9, 0.05, s, 0.01); box(0, 0, -0.6, 0.9, 0.9, 0.05, s, 0.01)
    for sd in (-1, 1):
        cyl(sd * 0.65, 0, 0, 0.03, 0.5, s, 'x')
        for i in range(3):
            x = sd * (1.3 + i * 0.9); o = box(x, 0, -0.55, 0.85, 0.03, 1.1, p, 0.005)
            for k in range(6): box(x - 0.425 + k * 0.17, -0.018, -0.55, 0.012, 0.012, 1.1, s, 0)
            for k in range(8): box(x, -0.018, -0.55 + k * 1.1 / 7, 0.85, 0.012, 0.01, s, 0)
    D = lathe([(0.02, 0.0), (0.2, 0.03), (0.42, 0.14), (0.58, 0.3), (0.6, 0.31), (0.42, 0.11), (0.02, -0.03)], w); D.location = (0, -0.45, 0.35); D.rotation_euler = (1.0, 0, 0.0); tube([(0, -0.45, 0.35), (0, -0.62, 0.5), (0, -0.85, 0.62)], 0.02, s); ball(0, -0.88, 0.64, 0.06, s, sub=3); cyl(0.25, 0, 0.9, 0.015, 0.7, s); cyl(-0.2, -0.45, -0.25, 0.14, 0.2, s, 'y', 0.02); cyl(-0.2, -0.56, -0.25, 0.11, 0.02, mat((0.01, 0.01, 0.015), 0.05), 'y')
def truck():
    b = mat((0.03, 0.13, 0.34), 0.32, 0.15, (0.02, 0.1, 0.27), 3, 0.04); w = mat((0.84, 0.84, 0.82), 0.5, 0.05, (0.7, 0.69, 0.66), 3, 0.06); k = mat((0.05, 0.05, 0.055), 0.6, 0.4); g = mat((0.03, 0.05, 0.065), 0.08, 0.4); s = mat((0.65, 0.65, 0.66), 0.3, 0.9); y = mat((1, 0.7, 0.3), 0.3, emit=1.5)
    box(-1.35, 0, 0.62, 4.0, 1.05, 1.5, w, 0.02); box(-1.35, 0, 0.55, 4.0, 1.07, 0.08, s, 0.01); box(-0.4, 0, 0.36, 5.6, 0.5, 0.16, k, 0.01)
    for x in range(14): box(-3.2 + x * 0.285, -0.528, 0.66, 0.02, 0.012, 1.42, s, 0); 
    hull([(1.0, 0.52, 0.72, 1.15), (1.75, 0.52, 0.72, 1.15), (2.1, 0.5, 0.52, 0.95), (2.2, 0.49, 0.48, 0.9)], b, p=9); slab([(1.79, -0.44, 1.75), (1.79, 0.44, 1.75), (2.1, 0.43, 1.33), (2.1, -0.43, 1.33)], 0.04, g, 0.01); hull([(0.95, 0.46, 0.18, 1.98), (1.35, 0.44, 0.15, 1.96), (1.68, 0.36, 0.04, 1.87)], b, p=6)
    for sd in (-1, 1): box(1.62, sd * 0.525, 1.2, 0.42, 0.02, 0.42, g, 0.03); box(1.62, sd * 0.53, 0.5, 0.5, 0.012, 0.62, b, 0.01); box(1.95, sd * 0.66, 1.15, 0.08, 0.14, 0.32, k, 0.02); cyl(0.85, sd * 0.45, 1.35, 0.045, 1.6, s); box(2.21, sd * 0.36, 0.62, 0.03, 0.2, 0.12, y, 0.01)
    box(2.2, 0, 0.78, 0.05, 0.6, 0.42, k, 0.02); [box(2.23, 0, 0.8 + i * 0.075, 0.02, 0.56, 0.025, s, 0) for i in range(5)]; box(2.22, 0, 0.33, 0.12, 1.04, 0.2, s, 0.03)
    for x in (-3.0, -2.45, -1.9, 0.35, 0.85, 1.75):
        for y0 in (-0.44, 0.44): wheel(x, y0, 0.27, 0.27, 0.2, s)
def loft(S, m, n=40, p=2.0):
    """a standing body: (height, half width, half depth, middle x, middle y)"""
    vs, fs = [], []
    for z, w, d, x, y in S:
        for i in range(n): a = i / n * 2 * pi; c, q = math.cos(a), math.sin(a); vs.append((x + w * math.copysign(abs(c) ** (2 / p), c), y + d * math.copysign(abs(q) ** (2 / p), q), z))
    for j in range(len(S) - 1):
        for i in range(n): fs.append((j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i))
    fs += [tuple(reversed(range(n))), tuple(range((len(S) - 1) * n, len(S) * n))]; me = bpy.data.meshes.new('f'); me.from_pydata(vs, [], fs); o = bpy.data.objects.new('f', me); sc.collection.objects.link(o); done(o, m, smooth=True); u = o.modifiers.new('u', 'SUBSURF'); u.levels = u.render_levels = 1; return o
def limb(P, m, r):
    """arm or leg through points, thick at the start, thinner at the end"""
    o = tube(P, r, m); [ball(*q, r * 1.02, m, sub=3) for q in (P[0], P[-1])]; return o
def head(z, skin, y=-0.0):
    ball(0, y, z, 0.165, skin, (0.86, 0.98, 1.16), sub=5); ball(0, y - 0.165, z - 0.02, 0.032, skin, (0.8, 1.1, 1.5), sub=3); dark = mat((0.03, 0.02, 0.015), 0.4)
    for s in (-1, 1): ball(s * 0.058, y - 0.142, z + 0.028, 0.017, dark, (1.3, 0.7, 0.8), sub=3); ball(s * 0.142, y, z, 0.035, skin, (0.5, 0.8, 1.3), sub=3); box(s * 0.058, y - 0.15, z + 0.055, 0.06, 0.02, 0.012, dark, 0.004)
    box(0, y - 0.15, z - 0.088, 0.07, 0.02, 0.01, mat((0.3, 0.1, 0.08), 0.6), 0.004)
def base(r=0.62): cyl(0, 0, 0.03, r, 0.06, mat((0.16, 0.15, 0.09), 0.95, 0, (0.09, 0.08, 0.05), 9, 0.8), bev=0.02)
def soldier():
    c = mat((0.2, 0.215, 0.115), 0.9, 0, (0.13, 0.135, 0.07), 9, 0.3); d = mat((0.12, 0.115, 0.065), 0.85, 0, (0.07, 0.065, 0.035), 9, 0.3); k = mat((0.035, 0.03, 0.026), 0.55, 0, (0.02, 0.018, 0.015), 8, 0.2); sk = mat((0.56, 0.36, 0.25), 0.6, 0, (0.47, 0.29, 0.2), 4, 0.04); w = WOOD((0.3, 0.15, 0.06)); i = IRON((0.12, 0.12, 0.13)); base()
    for s in (-1, 1):
        loft([(0.06, 0.1, 0.17, s * 0.17, -0.05), (0.13, 0.1, 0.17, s * 0.17, -0.05), (0.2, 0.085, 0.1, s * 0.165, 0.02), (0.46, 0.1, 0.105, s * 0.155, 0.02), (0.5, 0.1, 0.105, s * 0.155, 0.02)], k); loft([(0.47, 0.118, 0.12, s * 0.155, 0.02), (0.7, 0.115, 0.12, s * 0.145, 0.0), (0.95, 0.14, 0.15, s * 0.125, 0.0), (1.08, 0.15, 0.16, s * 0.1, 0.0)], c)
    loft([(0.92, 0.27, 0.19, 0, 0), (1.05, 0.255, 0.18, 0, 0), (1.2, 0.235, 0.165, 0, 0), (1.42, 0.275, 0.185, 0, 0), (1.58, 0.27, 0.165, 0, 0), (1.67, 0.17, 0.125, 0, 0), (1.71, 0.09, 0.09, 0, 0)], c, p=2.5); cyl(0, 0, 1.74, 0.075, 0.14, sk); bpy.ops.mesh.primitive_torus_add(major_radius=0.1, minor_radius=0.035, location=(0, 0, 1.7)); done(bpy.context.object, c, smooth=True)
    loft([(1.09, 0.25, 0.18, 0, 0), (1.15, 0.246, 0.178, 0, 0)], k, p=2.5)
    for x in (-0.17, -0.07, 0.07, 0.17): box(x, -0.19, 1.05, 0.08, 0.06, 0.13, d, 0.012)
    for s in (-1, 1): tube([(s * 0.16, -0.15, 1.16), (s * 0.17, -0.2, 1.4), (s * 0.17, -0.14, 1.6), (s * 0.16, 0.05, 1.66)], 0.018, k)
    box(0, 0.24, 1.15, 0.36, 0.17, 0.4, d, 0.05)
    limb([(-0.29, 0, 1.58), (-0.4, 0.0, 1.42), (-0.4, -0.06, 1.24), (-0.3, -0.2, 1.17), (-0.14, -0.31, 1.2)], c, 0.078); limb([(0.29, 0, 1.58), (0.41, 0.0, 1.42), (0.41, -0.1, 1.3), (0.33, -0.24, 1.33), (0.22, -0.33, 1.42)], c, 0.078); ball(-0.09, -0.33, 1.21, 0.066, sk, sub=3); ball(0.19, -0.35, 1.45, 0.066, sk, sub=3)
    a = 0.72; D = Vector((math.cos(a), 0, math.sin(a))); O = Vector((0.05, -0.36, 1.33))
    def along(o, t, up=0): o.location = O + D * t + Vector((-math.sin(a), 0, math.cos(a))) * up; o.rotation_euler = (0, -a, 0)
    along(box(0, 0, 0, 0.36, 0.045, 0.12, w, 0.02), -0.42, -0.03); along(box(0, 0, 0, 0.62, 0.05, 0.075, w, 0.015), 0.05); e = cyl(0, 0, 0, 0.017, 0.75, i); e.location = O + D * 0.6 + Vector((0, 0, 0.012)); e.rotation_euler = (0, pi / 2 - a, 0); along(box(0, 0, 0, 0.06, 0.04, 0.15, i, 0.01), -0.02, -0.1)
    head(1.9, sk); h = loft([(1.93, 0.232, 0.262, 0, 0.012), (1.955, 0.222, 0.25, 0, 0.012), (1.99, 0.196, 0.216, 0, 0.01), (2.06, 0.185, 0.203, 0, 0.01), (2.13, 0.145, 0.16, 0, 0.01), (2.17, 0.07, 0.08, 0, 0.01)], c); tube([(-0.17, -0.02, 1.95), (-0.12, -0.1, 1.77), (0, -0.13, 1.735), (0.12, -0.1, 1.77), (0.17, -0.02, 1.95)], 0.01, k)
def king():
    r = mat((0.36, 0.02, 0.035), 0.75, 0, (0.24, 0.012, 0.022), 6, 0.25); f = mat((0.86, 0.83, 0.76), 0.95, 0, (0.66, 0.62, 0.55), 26, 0.7); g = GOLD(); sk = mat((0.6, 0.39, 0.28), 0.6, 0, (0.5, 0.31, 0.22), 4, 0.04); hair = mat((0.2, 0.1, 0.05), 0.9, 0, (0.1, 0.05, 0.022), 30, 0.7); tu = mat((0.09, 0.08, 0.24), 0.75, 0, (0.055, 0.05, 0.16), 6, 0.25); gem = mat((0.02, 0.18, 0.5), 0.1); red = mat((0.5, 0.01, 0.02), 0.12); dark = mat((0.05, 0.045, 0.04), 0.9); base(0.7)
    loft([(0.06, 0.4, 0.32, 0, 0), (0.12, 0.39, 0.31, 0, 0), (0.6, 0.3, 0.24, 0, 0), (1.08, 0.23, 0.17, 0, 0), (1.42, 0.26, 0.18, 0, 0), (1.6, 0.25, 0.16, 0, 0), (1.7, 0.1, 0.1, 0, 0)], tu, p=2.3); loft([(0.06, 0.408, 0.33, 0, 0), (0.2, 0.392, 0.314, 0, 0)], g, p=2.3); loft([(1.05, 0.243, 0.186, 0, 0), (1.13, 0.243, 0.186, 0, 0)], g, p=2.3)
    # the cloak is open in front
    n = 60; vs = []; S = [(0.06, 0.66, 0.6), (0.3, 0.6, 0.52), (0.8, 0.49, 0.4), (1.25, 0.42, 0.31), (1.52, 0.37, 0.25), (1.66, 0.24, 0.19)]
    for z, w, d in S:
        for i in range(n + 1): a = -pi / 2 + 0.55 + i / n * (2 * pi - 1.1); q = 1 + 0.045 * math.sin(i * 0.95) * (1.7 - z); vs.append((w * q * math.cos(a), d * q * math.sin(a) + 0.03, z))
    me = bpy.data.meshes.new('c'); me.from_pydata(vs, [], [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(len(S) - 1) for i in range(n)]); o = bpy.data.objects.new('c', me); sc.collection.objects.link(o); done(o, r, smooth=True); m = o.modifiers.new('s', 'SOLIDIFY'); m.thickness = 0.03; u = o.modifiers.new('u', 'SUBSURF'); u.levels = u.render_levels = 2
    for i in (0, n): tube([Vector(vs[j * (n + 1) + i]) + Vector((0, -0.02, 0)) for j in range(len(S))], 0.062, f)
    tube([Vector(vs[i]) + Vector((0, 0, 0.05)) for i in range(0, n + 1, 3)], 0.066, f); loft([(1.48, 0.38, 0.27, 0, 0.0), (1.55, 0.375, 0.265, 0, 0.0), (1.66, 0.25, 0.2, 0, 0.0), (1.71, 0.13, 0.13, 0, 0.0)], f)
    Q = random.Random(4)
    for i in range(26): a = Q.random() * 2 * pi; z = 1.5 + Q.random() * 0.13; w = 0.385 - (z - 1.5) * 0.75; ball(w * math.cos(a), w * 0.72 * math.sin(a), z, 0.017, dark, (0.8, 0.8, 1.8), sub=2)
    tube([(0.3 * math.cos(a), -0.02 + 0.27 * math.sin(a), 1.56 - 0.14 * max(0, -math.sin(a))) for a in [pi + i / 12 * pi for i in range(13)]], 0.02, g); ball(0, -0.31, 1.4, 0.055, g, (1, 0.5, 1), sub=3); ball(0, -0.335, 1.4, 0.034, red, (1, 0.6, 1), sub=3)
    limb([(-0.31, -0.02, 1.5), (-0.45, -0.1, 1.32), (-0.47, -0.24, 1.2), (-0.44, -0.36, 1.24)], tu, 0.075); limb([(0.31, -0.02, 1.5), (0.44, -0.1, 1.3), (0.42, -0.24, 1.16), (0.34, -0.36, 1.18)], tu, 0.075)
    for s in (-1, 1): ball(-0.44 if s < 0 else 0.32, -0.4, 1.26 if s < 0 else 1.2, 0.065, sk, sub=3); bpy.ops.mesh.primitive_torus_add(major_radius=0.075, minor_radius=0.025, location=(-0.44 if s < 0 else 0.34, -0.34, 1.24 if s < 0 else 1.18), rotation=(pi / 2, 0, 0)); done(bpy.context.object, g, smooth=True)
    cyl(-0.47, -0.42, 1.25, 0.022, 1.5, g); ball(-0.47, -0.42, 2.05, 0.065, g, sub=4); ball(-0.47, -0.42, 2.15, 0.035, red, sub=3); ball(-0.47, -0.42, 1.9, 0.035, g, sub=3); ball(0.3, -0.45, 1.33, 0.105, g, sub=4); cyl(0.3, -0.45, 1.33, 0.108, 0.025, g); box(0.3, -0.45, 1.43, 0.02, 0.02, 0.11, g, 0.004); box(0.3, -0.45, 1.475, 0.075, 0.02, 0.02, g, 0.004)
    head(1.9, sk); ball(0, -0.07, 1.775, 0.125, hair, (0.95, 0.95, 1.05), rough=0.2, freq=4); ball(0, -0.145, 1.845, 0.045, hair, (1.6, 0.6, 0.5), rough=0.2, freq=5); ball(0, 0.05, 1.88, 0.185, hair, (1.0, 0.85, 1.12), rough=0.14, freq=4)
    for s in (-1, 1): ball(s * 0.15, 0.02, 1.8, 0.075, hair, (0.7, 0.9, 1.6), rough=0.2, freq=4)
    cyl(0, 0.01, 2.075, 0.185, 0.09, g, bev=0.012); cyl(0, 0.01, 2.13, 0.165, 0.1, red)
    for i in range(8):
        a = i / 8 * 2 * pi + pi / 8; x, y = 0.185 * math.cos(a), 0.01 + 0.185 * math.sin(a); cyl(x, y, 2.17, 0.036, 0.13, g, r2=0.006, v=12); ball(x, y, 2.245, 0.024, g, sub=3); b = i / 8 * 2 * pi; ball(0.186 * math.cos(b), 0.01 + 0.186 * math.sin(b), 2.075, 0.022, gem if i % 2 else red, sub=3)
def wave():
    acc = bmesh.new()
    def ball(x, y, z, r, m, k, sub=1): bmesh.ops.create_icosphere(acc, subdivisions=sub, radius=1, matrix=Matrix.Translation((x, y, z)) @ Matrix.Diagonal((r * k[0], r * k[1], r * k[2], 1)))
    sea = mat((0.012, 0.13, 0.19), 0.12, 0, (0.006, 0.055, 0.1), 2.5, 0.25); foam = mat((0.9, 0.94, 0.96), 0.7, 0, (0.7, 0.82, 0.88), 6, 0.3); n = 90; m = 70; W = 3.0; vs = []; tops = []
    P = [(-2.0, 0.42), (-1.5, 0.5), (-1.0, 0.72), (-0.55, 1.1), (-0.15, 1.55), (0.25, 1.86), (0.7, 1.93), (1.05, 1.78), (1.22, 1.52), (1.2, 1.3), (1.05, 1.42), (0.75, 1.5), (0.45, 1.36), (0.28, 1.05), (0.3, 0.74), (0.5, 0.52), (0.9, 0.4), (1.4, 0.38), (2.0, 0.42)]
    def at(t):
        q = t * (len(P) - 1); i = min(len(P) - 2, int(q)); f = q - i; a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]; return [0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3) for k in (0, 1)]
    for j in range(m + 1):
        y = (j / m - 0.5) * W; k = 0.8 + 0.2 * math.cos(y * 1.3) + 0.08 * noise.noise(Vector((0, y * 1.5, 3)))
        for i in range(n + 1): x, z = at(i / n); z = 0.42 + (z - 0.42) * k; w = 0.05 * noise.fractal(Vector((x * 1.6, y * 1.6, z)), 1.0, 2.0, 4); vs.append((x + w + 0.12 * math.sin(y * 1.7), y, z + w)); 
        tops.append(j)
    e = len(vs); vs += [(x, y, 0) for x, y, z in vs]; f = lambda j, i: j * (n + 1) + i; fs = [(f(j, i), f(j, i + 1), f(j + 1, i + 1), f(j + 1, i)) for j in range(m) for i in range(n)]; cut = [i for i in range(n + 1)]
    me = bpy.data.meshes.new('w'); me.from_pydata(vs[:e], [], fs); o = bpy.data.objects.new('w', me); sc.collection.objects.link(o); done(o, sea, smooth=True); s = o.modifiers.new('s', 'SOLIDIFY'); s.thickness = 0.1; s.offset = -1; S = random.Random(3)
    lower = [i for i in range(n + 1) if at(i / n)[0] <= 0.3 and i < n * 0.4] + [i for i in range(n + 1) if i > n * 0.72]
    for y0, sg in ((0, 1), (m, -1)): Q = [vs[f(y0, i)] for i in lower]; me = bpy.data.meshes.new('q'); me.from_pydata(Q + [(x, y, 0) for x, y, z in Q], [], [(i, i + 1, i + 1 + len(Q), i + len(Q)) for i in range(len(Q) - 1)]); o = bpy.data.objects.new('q', me); sc.collection.objects.link(o); done(o, sea)
    for i0 in (0, n): Q = [vs[f(j, i0)] for j in range(m + 1)]; me = bpy.data.meshes.new('q'); me.from_pydata(Q + [(x, y, 0) for x, y, z in Q], [], [(i, i + 1, i + 1 + len(Q), i + len(Q)) for i in range(m)]); o = bpy.data.objects.new('q', me); sc.collection.objects.link(o); done(o, sea)
    for i in range(2600):
        j = S.randrange(m + 1); i0 = int(n * S.gauss(0.45, 0.045)); x, y, z = vs[f(j, max(0, min(n, i0)))]; ball(x + S.uniform(-0.05, 0.08), y + S.uniform(-0.04, 0.04), z + S.uniform(-0.01, 0.04), S.uniform(0.012, 0.045) * (1.3 if abs(i0 / n - 0.45) < 0.03 else 0.8), foam, (1.3, 1.3, 0.7), sub=1)
    for i in range(1300): j = S.randrange(m + 1); x, y, z = vs[f(j, int(n * min(0.99, S.uniform(0.8, 0.96) + 0.04 * math.sin(j * 0.3))))]; ball(x + S.uniform(-0.05, 0.05), y + S.uniform(-0.05, 0.05), z, S.uniform(0.006, 0.026), foam, (1.6, 1.6, 0.4), sub=1)
    me = bpy.data.meshes.new('foam'); acc.to_mesh(me); o = bpy.data.objects.new('foam', me); sc.collection.objects.link(o); done(o, foam, smooth=True)
globals()[NAME]()
