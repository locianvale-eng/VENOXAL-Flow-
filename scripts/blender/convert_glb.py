"""FBX / OBJ / STL / PLY -> GLB with Blender (bpy).  usage: convert_glb.py in.fbx out.glb   (textures next to the file are packed in)"""
import sys, os, bpy
src, dst = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
bpy.ops.wm.read_factory_settings(use_empty=True)
ext = os.path.splitext(src)[1].lower()
if ext == '.fbx':
    try: bpy.ops.import_scene.fbx(filepath=src, use_image_search=True)
    except Exception: bpy.ops.wm.fbx_import(filepath=src)  # newer importer: reads some files the old one refuses
elif ext == '.obj': bpy.ops.wm.obj_import(filepath=src)
elif ext == '.stl': bpy.ops.wm.stl_import(filepath=src)
elif ext == '.ply': bpy.ops.wm.ply_import(filepath=src)
else: sys.exit(f'cannot convert {ext}')
if not any(o.type == 'MESH' for o in bpy.data.objects): sys.exit('no 3D shape found in the file')
try: bpy.ops.file.find_missing_files(directory=os.path.dirname(src))
except Exception: pass
bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=True, export_yup=True)
print('OK', len([o for o in bpy.data.objects if o.type == 'MESH']), 'meshes', len(bpy.data.actions), 'animations')
