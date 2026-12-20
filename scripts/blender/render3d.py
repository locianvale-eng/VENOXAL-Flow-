"""Blender (bpy) renderer for Venoxal Flow. Same spec shape as the in-app 3D scene (src/engine/scene3dRenderer.ts):
  origin, sky [top,bottom], (fog is ignored), sun {azimuth,elevation}, camera [{t,pos,look,fov,ease,orbit{target,radius,azimuth,elevation}}],
  objects [{kind: terrain|water|tree|house|walker|box|sphere|cylinder|cone|glb|ground, pos,[x,y,z] scale color amp seed size segments t grow path speed file|library}]
Usage: python render3d.py spec.json outdir --fps 30 --seconds 6 --res 540x960 [--samples 24] [--engine CYCLES|EEVEE] [--alpha]
Writes outdir/f0001.png ... Deterministic (fixed seeds). Needs `pip install bpy`.
"""
import sys, json, math, os, argparse, random
import bpy, mathutils

ap = argparse.ArgumentParser()
ap.add_argument('spec'); ap.add_argument('out')
ap.add_argument('--fps', type=float, default=30); ap.add_argument('--seconds', type=float, default=0)
ap.add_argument('--res', default='540x960'); ap.add_argument('--samples', type=int, default=24)
ap.add_argument('--engine', default='CYCLES'); ap.add_argument('--alpha', action='store_true')
ap.add_argument('--frames', default='')   # "a-b" render only this frame range (1-based) for quick checks
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
spec = json.load(open(a.spec)); W, H = [int(x) for x in a.res.split('x')]
os.makedirs(a.out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.fps = int(a.fps); sc.render.film_transparent = a.alpha
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA' if a.alpha else 'RGB'
if a.engine.upper() == 'CYCLES':
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = a.samples; sc.cycles.use_denoising = True
    sc.cycles.seed = 7; sc.cycles.use_animated_seed = False
else:
    sc.render.engine = 'BLENDER_EEVEE_NEXT' if hasattr(bpy.types, 'EEVEE_NEXT') or True else 'BLENDER_EEVEE'
try: sc.view_settings.view_transform = 'AgX'
except Exception: pass

def hex2rgba(h, al=1.0):
    h = (h or '#888888').lstrip('#'); h = ''.join(c * 2 for c in h) if len(h) == 3 else h
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)) + (al,)
def srgb2lin(c): return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c[:3]) + (c[3],)
def mat(color, rough=0.7, metal=0.0, name='m'):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = srgb2lin(hex2rgba(color)); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m

# ---- sky + sun
sky = spec.get('sky') or ['#5d9bd6', '#e6f1fa']
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
tc, gr, ramp, bg, out = (nt.nodes.new(t) for t in ('ShaderNodeTexCoord', 'ShaderNodeSeparateXYZ', 'ShaderNodeValToRGB', 'ShaderNodeBackground', 'ShaderNodeOutputWorld'))
nt.links.new(tc.outputs['Generated'], gr.inputs[0]); nt.links.new(gr.outputs['Z'], ramp.inputs[0])
ramp.color_ramp.elements[0].color = srgb2lin(hex2rgba(sky[1])); ramp.color_ramp.elements[1].color = srgb2lin(hex2rgba(sky[0])); ramp.color_ramp.elements[0].position = 0.45; ramp.color_ramp.elements[1].position = 0.75
nt.links.new(ramp.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 1.1; nt.links.new(bg.outputs[0], out.inputs[0])
sun = spec.get('sun') or {}; az, el = math.radians(sun.get('azimuth', 135)), math.radians(sun.get('elevation', 42))
ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = 3.2; ld.angle = math.radians(1.2)
lo = bpy.data.objects.new('sun', ld); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(90) - el, 0, math.radians(180) - az)
# fog: ignored here (a world volume rendered black in bpy 5); the sky gradient's pale horizon gives the haze look

# ---- geometry helpers (units = metres; blender Z is up, spec y is up -> (x, -z, y))
def P(v): return mathutils.Vector((v[0], -v[2], v[1]))
def noise2(x, y, seed):
    return mathutils.noise.noise(mathutils.Vector((x, y, seed * 1.37)))
import mathutils.noise
def terrain_h(o, x, z):
    amp, size, seed = o.get('amp', 300), o.get('size', 3000), o.get('seed', 1); s = 1.0 / (size * 0.35)
    h = 0.62 * noise2(x * s, z * s, seed) + 0.28 * noise2(x * s * 2.3, z * s * 2.3, seed + 5) + 0.10 * noise2(x * s * 5.1, z * s * 5.1, seed + 9)
    r = math.hypot(x, z) / (size * 0.5); fall = max(0.0, 1.0 - r ** 2.2)   # island falloff
    return (h * 0.5 + 0.5) * amp * fall - amp * 0.08
def add_obj(o):
    k = o.get('kind', 'box'); pos = o.get('pos', [0, 0, 0]); sc_ = o.get('scale', 1); col = o.get('color')
    if k == 'terrain':
        n = int(o.get('segments', 128)); size = o.get('size', 3000); verts, faces = [], []
        for i in range(n + 1):
            for j in range(n + 1):
                x = (i / n - 0.5) * size; z = (j / n - 0.5) * size; verts.append((x, -z, terrain_h(o, x, z)))
        for i in range(n):
            for j in range(n): v = i * (n + 1) + j; faces.append((v, v + 1, v + n + 2, v + n + 1))
        me = bpy.data.meshes.new('terrain'); me.from_pydata(verts, [], faces); me.update(); ob = bpy.data.objects.new('terrain', me); sc.collection.objects.link(ob)
        for p in me.polygons: p.use_smooth = True
        g = mat(o.get('color', '#4f7f3a'), 0.95, 0, 'terrain'); ob.data.materials.append(g)
        # height-based colour: sand -> grass -> rock
        nt2 = g.node_tree; b = nt2.nodes['Principled BSDF']; geo = nt2.nodes.new('ShaderNodeNewGeometry'); sep = nt2.nodes.new('ShaderNodeSeparateXYZ'); ramp2 = nt2.nodes.new('ShaderNodeValToRGB')
        nt2.links.new(geo.outputs['Position'], sep.inputs[0]); mp = nt2.nodes.new('ShaderNodeMapRange'); mp.inputs[1].default_value = 0; mp.inputs[2].default_value = o.get('amp', 300) * 0.9
        nt2.links.new(sep.outputs['Z'], mp.inputs[0]); nt2.links.new(mp.outputs[0], ramp2.inputs[0])
        el_ = ramp2.color_ramp.elements; el_[0].position = 0.0; el_[0].color = srgb2lin(hex2rgba('#d9c98f')); el_[1].position = 0.85; el_[1].color = srgb2lin(hex2rgba('#8a8478'))
        e2 = el_.new(0.18); e2.color = srgb2lin(hex2rgba('#4c7a38')); e3 = el_.new(0.5); e3.color = srgb2lin(hex2rgba('#3d6630'))
        nt2.links.new(ramp2.outputs['Color'], b.inputs['Base Color']); return ob
    if k in ('water', 'ground'):
        bpy.ops.mesh.primitive_plane_add(size=o.get('size', 30000)); ob = bpy.context.active_object
        ob.data.materials.append(mat(o.get('color', '#1c6e8c' if k == 'water' else '#6a8f4a'), 0.05 if k == 'water' else 0.9, 0, k)); ob.location = P(pos); return ob
    if k == 'tree':
        bpy.ops.mesh.primitive_cylinder_add(radius=0.07, depth=0.5, location=(0, 0, 0.25)); t1 = bpy.context.active_object; t1.data.materials.append(mat('#6b4a2b'))
        bpy.ops.mesh.primitive_cone_add(radius1=0.38, depth=0.9, location=(0, 0, 0.85)); t2 = bpy.context.active_object; t2.data.materials.append(mat(col or '#2f6b2f'))
        bpy.ops.mesh.primitive_cone_add(radius1=0.3, depth=0.7, location=(0, 0, 1.25)); t3 = bpy.context.active_object; t3.data.materials.append(mat(col or '#3a7d36'))
        for t_ in (t1, t2, t3): t_.parent = None
        bpy.ops.object.empty_add(location=(0, 0, 0)); root = bpy.context.active_object
        for t_ in (t1, t2, t3): t_.parent = root
        root.scale = (sc_,) * 3; root.location = P(pos); return root
    if k == 'house':
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.35)); w_ = bpy.context.active_object; w_.scale = (1.0, 0.7, 0.7); w_.data.materials.append(mat('#e8dcc4'))
        bpy.ops.mesh.primitive_cone_add(radius1=0.8, depth=0.5, vertices=4, location=(0, 0, 0.95)); r_ = bpy.context.active_object; r_.rotation_euler = (0, 0, math.radians(45)); r_.scale = (1, 0.7, 1); r_.data.materials.append(mat(col or '#b5483a'))
        bpy.ops.object.empty_add(location=(0, 0, 0)); root = bpy.context.active_object; w_.parent = r_.parent = root; root.scale = (sc_,) * 3; root.location = P(pos); return root
    if k == 'walker':
        bpy.ops.mesh.primitive_cylinder_add(radius=0.22, depth=1.2, location=(0, 0, 0.7))
        b_ = bpy.context.active_object; b_.data.materials.append(mat(col or '#e8554e'))
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.2, location=(0, 0, 1.55)); h_ = bpy.context.active_object; h_.data.materials.append(mat('#f1c9a5'))
        bpy.ops.object.empty_add(location=(0, 0, 0)); root = bpy.context.active_object; b_.parent = h_.parent = root; root.scale = (sc_,) * 3; root.location = P(pos); return root
    if k == 'glb':
        f = o.get('file') or o.get('url')
        if f and os.path.exists(f):
            bpy.ops.import_scene.gltf(filepath=f); roots = [x for x in bpy.context.selected_objects if x.parent is None]
            bpy.ops.object.empty_add(location=(0, 0, 0)); root = bpy.context.active_object
            for r in roots: r.parent = root
            root.scale = (sc_,) * 3; root.location = P(pos); return root
        return None
    prim = {'box': lambda: bpy.ops.mesh.primitive_cube_add(size=1), 'sphere': lambda: bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5), 'cylinder': lambda: bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1),
            'cone': lambda: bpy.ops.mesh.primitive_cone_add(radius1=0.5, depth=1), 'torus': lambda: bpy.ops.mesh.primitive_torus_add(major_radius=0.4, minor_radius=0.12)}[k]
    prim(); ob = bpy.context.active_object; ob.data.materials.append(mat(col or '#cccccc', o.get('rough', 0.5), o.get('metal', 0))); ob.scale = (sc_,) * 3; ob.location = P(pos); return ob

terrains = [o for o in spec.get('objects', []) if o.get('kind') == 'terrain']
nframes = max(2, int(round((a.seconds or spec.get('duration', 6)) * a.fps)))
for o in spec.get('objects', []):
    ob = add_obj(o)
    if ob is None: continue
    if o.get('snap') and terrains:
        t0 = terrains[0]; ob.location.z = terrain_h(t0, o['pos'][0], o['pos'][2]) if len(o.get('pos', [])) > 2 else terrain_h(t0, o['pos'][0], 0)
    t0_ = o.get('t', 0); gr_ = o.get('grow', 0)
    if gr_ and t0_ is not None:   # pop-in scale animation
        base = ob.scale.copy(); ob.scale = base * 0.001; ob.keyframe_insert('scale', frame=max(1, int(t0_ * a.fps)))
        ob.scale = base; ob.keyframe_insert('scale', frame=int((t0_ + gr_) * a.fps) + 1)
    if o.get('kind') == 'walker' and o.get('path'):
        pts = o['path']; spd = o.get('speed', 40); acc = 0; seg = [0]
        for i in range(1, len(pts)): acc += math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.append(acc)
        t_start = o.get('t', 0)
        for f in range(1, nframes + 1, 2):
            d = max(0.0, (f / a.fps - t_start)) * spd; d = min(d, acc)
            i = max(1, next((k for k in range(1, len(seg)) if seg[k] >= d), len(seg) - 1)); u = (d - seg[i - 1]) / max(1e-6, seg[i] - seg[i - 1])
            x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u; z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u
            ob.location = (x, -z, (terrain_h(terrains[0], x, z) if terrains else 0)); ob.rotation_euler = (0, 0, math.atan2(-(pts[i][1] - pts[i - 1][1]), pts[i][0] - pts[i - 1][0]) - math.pi / 2)
            ob.keyframe_insert('location', frame=f); ob.keyframe_insert('rotation_euler', frame=f)

# ---- camera
cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.lens_unit = 'FOV'; cam_d.sensor_fit = 'VERTICAL'; cam_d.clip_end = 60000
keys = sorted(spec.get('camera') or [{'t': 0, 'orbit': {'target': [0, 0, 0], 'radius': 800, 'azimuth': 30, 'elevation': 30}}], key=lambda k: k['t'])
def ease(e, u):
    u = min(1, max(0, u)); return u if e == 'linear' else (u * u * (3 - 2 * u) if e in (None, 'inOut') else 1 - (1 - u) ** 3)
def cam_at(k):
    if 'orbit' in k:
        o = k['orbit']; az_, el_ = math.radians(o['azimuth']), math.radians(o['elevation']); r = o['radius']; tg = o.get('target', [0, 0, 0])
        return [tg[0] + r * math.cos(el_) * math.sin(az_), tg[1] + r * math.sin(el_), tg[2] + r * math.cos(el_) * math.cos(az_)], tg, k.get('fov', 40)
    return k.get('pos', [0, 300, 800]), k.get('look', [0, 0, 0]), k.get('fov', 40)
for f in range(1, nframes + 1):
    t = (f - 1) / a.fps
    i = max([n for n, k in enumerate(keys) if k['t'] <= t] or [0]); j = min(i + 1, len(keys) - 1)
    k0, k1 = keys[i], keys[j]; u = 0 if i == j else ease(k1.get('ease'), (t - k0['t']) / max(1e-6, k1['t'] - k0['t']))
    p0, l0, f0 = cam_at(k0); p1, l1, f1 = cam_at(k1)
    pos = [p0[n] + (p1[n] - p0[n]) * u for n in range(3)]; look = [l0[n] + (l1[n] - l0[n]) * u for n in range(3)]
    cam.location = P(pos); d = P(look) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    cam_d.angle = math.radians(f0 + (f1 - f0) * u); cam.keyframe_insert('location', frame=f); cam.keyframe_insert('rotation_euler', frame=f); cam_d.keyframe_insert('lens', frame=f)
sc.frame_start, sc.frame_end = 1, nframes
if a.frames:
    fa, fb = [int(x) for x in a.frames.split('-')]; sc.frame_start, sc.frame_end = fa, min(fb, nframes)
sc.render.filepath = os.path.join(a.out, 'f')
sc.render.use_file_extension = True
bpy.ops.render.render(animation=True)
print('BLENDER_DONE', nframes)
