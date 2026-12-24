# Procedural utility helicopter (original, CC0) for map scenes: named nodes "rotor" (main) and "tailrotor" spin via models[].spin.
#   python (with bpy) scripts/dev/make-heli-glb.py [out.glb]   -> library/media/models/helicopter.glb   (~12 m long, nose = +Y)
import bpy, bmesh, sys, os, math
out = sys.argv[-1] if sys.argv[-1].endswith('.glb') else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/media/models/helicopter.glb')
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name, rgb, rough=0.5, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; return m
red, white, dark, glass, metal = mat('paint', (0.62, 0.05, 0.04), 0.35), mat('white', (0.85, 0.85, 0.82), 0.4), mat('dark', (0.05, 0.05, 0.06), 0.6), mat('glass', (0.08, 0.12, 0.16), 0.05, 0.2), mat('metal', (0.5, 0.5, 0.52), 0.3, 0.8)
def obj(name, mesh_fn, m, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    mesh_fn(); o = bpy.context.active_object; o.name = name; o.location = loc; o.rotation_euler = rot; o.scale = scale
    o.data.materials.append(m)
    if parent: o.parent = parent
    bpy.ops.object.shade_smooth(); return o
root = bpy.data.objects.new('helicopter', None); bpy.context.scene.collection.objects.link(root)
body = obj('body', lambda: bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16), red, root, (0, 0.6, 1.5), scale=(1.15, 2.4, 1.15))
cab = obj('canopy', lambda: bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16), glass, root, (0, 2.0, 1.7), scale=(1.0, 1.15, 0.95))
stripe = obj('stripe', lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=32), white, root, (0, 0.3, 1.45), (math.pi / 2, 0, 0), (1.17, 1.17, 0.35))
boom = obj('tailboom', lambda: bpy.ops.mesh.primitive_cone_add(vertices=24, radius1=0.42, radius2=0.16, depth=5.2), red, root, (0, -3.6, 1.85), (math.pi / 2, 0, 0))
fin = obj('fin', lambda: bpy.ops.mesh.primitive_cube_add(), red, root, (0, -6.0, 2.5), (0.35, 0, 0), (0.06, 0.45, 0.85))
stab = obj('stabiliser', lambda: bpy.ops.mesh.primitive_cube_add(), white, root, (0, -5.6, 1.9), scale=(0.9, 0.22, 0.04))
for sx in (-1, 1):
    obj(f'skid{sx}', lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.07, depth=4.2), metal, root, (sx * 0.95, 0.6, 0.12), (math.pi / 2, 0, 0))
    for yy in (-0.3, 1.5): obj(f'strut{sx}{yy}', lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.05, depth=0.9), metal, root, (sx * 0.75, yy, 0.55), (0, sx * 0.45, 0))
mast = obj('mast', lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.12, depth=0.7), dark, root, (0, 0.5, 2.85))
rotor = bpy.data.objects.new('rotor', None); bpy.context.scene.collection.objects.link(rotor); rotor.parent = root; rotor.location = (0, 0.5, 3.2)
hub = obj('rotor_hub', lambda: bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.22, depth=0.18), dark, rotor)
for k in range(4):
    a = k * math.pi / 2; b = obj(f'blade{k}', lambda: bpy.ops.mesh.primitive_cube_add(), dark, rotor, (math.cos(a) * 3.1, math.sin(a) * 3.1, 0), (0, 0, a), (3.0, 0.16, 0.025))
tail = bpy.data.objects.new('tailrotor', None); bpy.context.scene.collection.objects.link(tail); tail.parent = root; tail.location = (0.22, -6.1, 2.4)
for k in range(2):
    a = k * math.pi / 2; obj(f'tblade{k}', lambda: bpy.ops.mesh.primitive_cube_add(), dark, tail, (0, 0, 0), (0, a, 0), (0.03, 0.08, 0.6))
# glTF export: +Y up; the map layer treats the model's +Z as forward -> rotate so the nose (+Y in Blender) maps to glTF +Z
root.rotation_euler = (0, 0, math.pi)   # nose (+Y here) -> glTF +Z (the map layer's forward)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True)
print('wrote', out)
