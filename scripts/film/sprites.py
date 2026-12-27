"""Turns a 3D model into flat pictures with a see-through ground (run once, by pack.py; the pictures are kept as a small pack).
python sprites.py vehicle model.glb out_prefix --length 8 --count 24 --res 512 [--sand]   seen from above, all the way round, with its shadow
python sprites.py person  model.glb out_prefix --act idle --count 5                        dark figure from the front, 1.8 m tall, rim light"""
import argparse, math, os, random, sys
import bpy, mathutils
from mathutils import noise
V = mathutils.Vector
ap = argparse.ArgumentParser(); ap.add_argument('kind', choices=['vehicle', 'person']); ap.add_argument('glb'); ap.add_argument('out')
for n, t, d in (('length', float, 8), ('count', int, 24), ('res', int, 512), ('yaw', float, 0), ('act', str, 'idle'), ('seed', int, 0), ('samples', int, 16), ('fps', float, 4)): ap.add_argument('--' + n, type=t, default=d)
ap.add_argument('--sand', action='store_true'); a = ap.parse_args(sys.argv[1:])

bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a.glb)
S = bpy.context.scene; objs = list(S.objects); M = [o for o in objs if o.type == 'MESH']
def empty(name, parent=None):
    o = bpy.data.objects.new(name, None); S.collection.objects.link(o); o.parent = parent; return o
def lamp(kind, energy, color, loc=(0, 0, 0), size=1.0, rot=None):
    d = bpy.data.lights.new('l', kind); d.energy = energy; d.color = color
    if kind == 'AREA': d.size = size
    else: d.angle = 0.02
    o = bpy.data.objects.new('l', d); S.collection.objects.link(o); o.location = loc
    o.rotation_euler = rot or (V((0, 0, 1.1)) - o.location).to_track_quat('-Z', 'Y').to_euler()
def world(color, strength):
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; b = w.node_tree.nodes['Background'].inputs; b[0].default_value = (*color, 1); b[1].default_value = strength
def bounds(points): return [min(p[i] for p in points) for i in range(3)], [max(p[i] for p in points) for i in range(3)]
def corners():
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); out = []
    for o in M:
        if o.hide_render: continue
        e = o.evaluated_get(dg); me = e.to_mesh(); out += [o.matrix_world @ v.co for v in list(me.vertices)[::7]]; e.to_mesh_clear()
    return out
piv = empty('piv'); root = empty('root', piv)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co
r = S.render; r.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = a.samples; S.cycles.use_denoising = True; r.film_transparent = True; r.image_settings.color_mode = 'RGBA'; S.view_settings.view_transform = 'Standard'

if a.kind == 'vehicle':
    for o in objs:
        if o.parent is None: o.parent = root
    lo, hi = bounds(corners()); s = a.length / max(hi[0] - lo[0], hi[1] - lo[1]); root.scale = (s,) * 3; root.location = (-(lo[0] + hi[0]) / 2 * s, -(lo[1] + hi[1]) / 2 * s, -lo[2] * s)
    if a.sand:   # a heap in the open bed
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=60, y_subdivisions=110, size=2); q = bpy.context.object
        for v in q.data.vertices:
            x, y = v.co.x, v.co.y; e = min(1 - abs(x), (1 - abs(y)) * 2); h = 1 - math.exp(-max(0, e) * 2.6); v.co.z = h * (.62 + .2 * math.sin(y * 5.2 + .6)) + .1 * noise.fractal(V((x * 1.5, y * 3.2, 3)), .9, 2, 6) * h
        q.scale = (1, 2.15, 1); q.location = (0, 1, 1.78); q.parent = piv
        for p in q.data.polygons: p.use_smooth = True
        m = bpy.data.materials.new('sand'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.80, .68, .47, 1); b.inputs['Roughness'].default_value = 1
        nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 9; nz.inputs['Detail'].default_value = 8; u = nt.nodes.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .6; nt.links.new(nz.outputs[0], u.inputs['Height']); nt.links.new(u.outputs[0], b.inputs['Normal']); q.data.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=200); bpy.context.object.is_shadow_catcher = True
    lamp('SUN', 4.2, (1, .95, .86), rot=(math.radians(38), math.radians(-28), 0)); world((.6, .75, 1), .75)
    cam.ortho_scale = a.length * 1.55; co.location = (0, 0, 60); r.resolution_x = r.resolution_y = a.res
    def step(i): piv.rotation_euler = (0, 0, math.radians(a.yaw + i * 360 / a.count))
else:
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../blender')); import poses
    found = poses.find
    def find(names):   # these rigs call the thigh Upper_Leg and the shin Lower_Leg
        m = found(names)
        for side in 'LR':
            for part, word in (('leg', 'Upper_Leg_'), ('shin', 'Lower_Leg_')):
                x = [n for n in names if n.startswith(word + side)]
                if x: m[part + side] = x[0]
        return m
    poses.find = find
    m = bpy.data.materials.new('k'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.02, .022, .028, 1); b.inputs['Roughness'].default_value = .55
    for o in M: o.hide_render = o.name.startswith('Icosphere'); o.data.materials.clear(); o.data.materials.append(m)
    inner = empty('inner', root); inner.rotation_euler = (0, 0, math.pi)
    for o in objs:
        if o.parent is None: o.parent = inner
    bpy.context.view_layer.update(); who = poses.Person(root, objs); who.ok = True
    lo, hi = bounds(corners()); s = 1.8 / (hi[2] - lo[2]); root.scale = (s,) * 3; root.location = (-(lo[0] + hi[0]) / 2 * s, -(lo[1] + hi[1]) / 2 * s, -lo[2] * s); piv.rotation_euler = (0, 0, math.radians(a.yaw + 180))
    lamp('AREA', 170, (.55, .75, 1), (-1.8, 2.2, 2.6), .8); lamp('AREA', 120, (1, .75, .5), (2, 2, 2.4), .8); world((0, 0, 0), 0)
    cam.sensor_fit = 'VERTICAL'; cam.ortho_scale = 2.2; co.location = (0, -10, 1); co.rotation_euler = (math.pi / 2, 0, 0); r.resolution_x = round(a.res * 520 / 880); r.resolution_y = a.res; S.cycles.max_bounces = 2
    def step(i):
        who.set(poses.pose(a.act, i / a.fps + .8, 8, a.seed), i + 1); S.frame_set(i + 1); bpy.context.view_layer.update()
        if i: return
        lo, hi = bounds(corners()); h = hi[2] - lo[2]
        if a.act != 'sit' and abs(h - 1.8) > .25: root.scale = (root.scale.x * 1.8 / h,) * 3; root.location = (0, 0, 0)
        lo, hi = bounds(corners()); piv.location.z -= lo[2]; piv.location.x -= (lo[0] + hi[0]) / 2
for i in range(a.count):
    f = f'{a.out}_{i:02d}.png'
    if os.path.exists(f): continue
    step(i); r.filepath = f; bpy.ops.render.render(write_still=True)
