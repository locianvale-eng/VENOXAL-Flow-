"""Fewer triangles for a GLB that is too heavy.  usage: slim_glb.py in.glb out.glb 0.4   (share of the triangles that stay)"""
import sys, os, bpy
src, dst, share = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), float(sys.argv[3])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
for o in [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.polygons) > 300 and not o.data.shape_keys]:
    m = o.modifiers.new('slim', 'DECIMATE'); m.ratio = max(share, 300 / len(o.data.polygons)); m.use_collapse_triangulate = True
    o.modifiers.move(len(o.modifiers) - 1, 0)   # before the skeleton bends it
    with bpy.context.temp_override(object=o, active_object=o): bpy.ops.object.modifier_apply(modifier='slim')
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=True, export_yup=True, export_image_format='AUTO')
print('OK', sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'), 'faces')
