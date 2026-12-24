# C2: one preview image per GLB (Cycles 6 spp, studio light, auto-framed), then node tiles them.  python thumbs.py <job.json>
import bpy, sys, json, math, os
from mathutils import Vector
J = json.load(open(sys.argv[-1]))
for it in J['items']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 6; sc.cycles.use_denoising = True
    sc.render.resolution_x = sc.render.resolution_y = J['size']; sc.render.film_transparent = False
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.82, 0.85, 0.9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    try: bpy.ops.import_scene.gltf(filepath=it['file'])
    except Exception as e: print('THUMB_FAIL', it['id'], e); continue
    obs = [o for o in sc.objects if o.type == 'MESH']
    if not obs: print('THUMB_FAIL', it['id'], 'no mesh'); continue
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in obs:
        for c in o.bound_box: p = o.matrix_world @ Vector(c); lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
    ctr = (lo + hi) / 2; r = max((hi - lo).length / 2, 1e-3)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 50
    d = r / math.tan(cam.data.angle / 2) * 1.15; v = Vector((0.75, -1.0, 0.55)).normalized()
    cam.data.clip_start = d / 1000; cam.data.clip_end = d * 20
    cam.location = ctr + v * d; cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.5; sun.rotation_euler = (0.8, 0.2, 0.9); sc.collection.objects.link(sun)
    sc.render.filepath = it['out']; bpy.ops.render.render(write_still=True); print('THUMB_OK', it['id'])
