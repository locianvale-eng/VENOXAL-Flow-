# Builds a small original fishing-boat GLB (cc0, self-made) for tests and demos: hull, cabin, mast.
#   python3 scripts/dev/make-boat-glb.py [out.glb]     (default <repo>/library/media/models/boat.glb, from any folder)
# Runs itself with the bpy python (~/.venoxal/bpyenv or $BLENDER_PYTHON) when plain python3 has no bpy.
# Forward is -Y (Blender), length ~12 m before scaling; use "sizeM" in the spec to resize.
import sys, os, subprocess
REPO = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
out = os.path.abspath(sys.argv[-1]) if sys.argv[-1].endswith('.glb') else os.path.join(REPO, 'library/media/models/boat.glb')
try:
    import bpy, bmesh
except ImportError:
    py = os.environ.get('BLENDER_PYTHON') or os.path.expanduser('~/.venoxal/bpyenv/' + ('Scripts/python.exe' if os.name == 'nt' else 'bin/python'))
    if not os.path.exists(py): sys.exit('bpy not found: python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy (or set BLENDER_PYTHON)')
    sys.exit(subprocess.call([py, os.path.abspath(__file__), out]))
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name, rgb, rough=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; return m
# hull: lofted cross-sections, pointed bow at -Y
bm = bmesh.new(); secs = []
for i, (y, w, d) in enumerate([(-6.0, 0.05, 1.2), (-4.5, 1.3, 1.5), (-2, 2.0, 1.6), (1, 2.1, 1.5), (4, 1.9, 1.3), (6.0, 1.7, 1.1)]):
    ring = [bm.verts.new(v) for v in ((-w, y, d), (-w * 0.8, y, 0.2), (0, y, -0.25 if i else 0.3), (w * 0.8, y, 0.2), (w, y, d))]
    secs.append(ring)
for a_, b_ in zip(secs, secs[1:]):
    for k in range(4): bm.faces.new((a_[k], a_[k + 1], b_[k + 1], b_[k]))
bm.faces.new(list(reversed(secs[-1])))
for a_, b_ in zip(secs, secs[1:]): bm.faces.new((a_[0], b_[0], b_[4], a_[4]))   # deck
me = bpy.data.meshes.new('hull'); bm.to_mesh(me); hull = bpy.data.objects.new('hull', me); bpy.context.collection.objects.link(hull)
for p in me.polygons: p.use_smooth = False
hull.data.materials.append(mat('hull', (0.55, 0.06, 0.05), 0.45))
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 1.8, 2.3)); cab = bpy.context.active_object; cab.scale = (2.4, 2.6, 1.6)
cab.data.materials.append(mat('cabin', (0.9, 0.9, 0.86), 0.6))
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 1.8, 3.25)); roof = bpy.context.active_object; roof.scale = (2.7, 2.9, 0.2)
roof.data.materials.append(mat('roof', (0.15, 0.25, 0.4), 0.5))
bpy.ops.mesh.primitive_cylinder_add(radius=0.08, depth=5, location=(0, -1.5, 3.6)); mast = bpy.context.active_object
mast.data.materials.append(mat('mast', (0.8, 0.8, 0.8), 0.3))
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB')
print('wrote', out)
