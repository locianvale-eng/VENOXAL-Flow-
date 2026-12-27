#!/usr/bin/env python3
"""One light for all realistic stickers: ~/.venoxal/bpyenv/bin/python shot.py jobs.json
jobs: [{model, out, turn (degrees), up (camera height in degrees), tilt: [x, y, z] of the model, size, samples}]. Sun from the upper left, as on the maps."""
import bpy, json, math, sys, os
from mathutils import Vector, Matrix
def run(j):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    if j['model'].endswith('.py'): exec(compile(open(j['model']).read(), j['model'], 'exec'), {'bpy': bpy, 'math': math, 'Vector': Vector, 'Matrix': Matrix, 'NAME': j.get('own', j['name'])})
    else: bpy.ops.import_scene.gltf(filepath=j['model'])
    ob = [o for o in sc.objects if o.type == 'MESH' and not o.hide_render]
    for k in j.get('drop', []):
        for o in list(ob):
            if k in o.name: ob.remove(o); bpy.data.objects.remove(o)
    if j.get('only'): 
        for o in list(ob):
            if not any(k in o.name for k in j['only']): ob.remove(o); bpy.data.objects.remove(o)
    top = bpy.data.objects.new('top', None); sc.collection.objects.link(top); bpy.context.view_layer.update()
    for o in sc.objects:
        if o.parent is None and o is not top: o.parent = top
    t = j.get('tilt', [0, 0, 0]); top.rotation_mode = 'XYZ'
    top.matrix_world = Matrix.Rotation(math.radians(j.get('turn', 0)), 4, 'Z') @ Matrix.Rotation(math.radians(t[2]), 4, 'Z') @ Matrix.Rotation(math.radians(t[1]), 4, 'Y') @ Matrix.Rotation(math.radians(t[0]), 4, 'X'); bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); pts = []
    for o in ob:
        e = o.evaluated_get(dg); m = e.to_mesh(); s = max(1, len(m.vertices) // 4000); pts += [e.matrix_world @ v.co for v in list(m.vertices)[::s]]; e.to_mesh_clear()
    lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)]); mid = (lo + hi) / 2; R = (hi - lo).length / 2
    up = math.radians(j.get('up', 24)); view = Vector((0, -math.cos(up), math.sin(up))); cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.lens = 85; cam.location = mid + view * R * 6; cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.clip_start = R / 100; cam.data.clip_end = R * 50; bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted(); q = [inv @ p for p in pts]; xs = [p.x / -p.z for p in q]; ys = [p.y / -p.z for p in q]; w, h = max(xs) - min(xs), max(ys) - min(ys); f = max(w, h) * 1.06
    cam.data.sensor_fit = 'HORIZONTAL'; cam.data.sensor_width = 36; cam.data.lens = 36 / f; cam.data.shift_x = (max(xs) + min(xs)) / 2 / f; cam.data.shift_y = (max(ys) + min(ys)) / 2 / f
    def light(d, e, c, a):
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = e; l.data.color = c; l.data.angle = math.radians(a); l.rotation_euler = (-Vector(d)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(l)
    light((-0.75, -0.62, 1.0), j.get('sun', 4.2), (1.0, 0.94, 0.84), 4); light((0.9, 0.5, 0.45), 1.7, (0.75, 0.86, 1.0), 12)
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; nt = wd.node_tree; bg = nt.nodes['Background']; g = nt.nodes.new('ShaderNodeTexGradient'); tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, math.radians(90), 0); rp = nt.nodes.new('ShaderNodeValToRGB'); rp.color_ramp.elements[0].color = (0.16, 0.14, 0.12, 1); rp.color_ramp.elements[1].color = (0.75, 0.86, 1.0, 1)
    nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], g.inputs['Vector']); nt.links.new(g.outputs['Color'], rp.inputs['Fac']); nt.links.new(rp.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = j.get('sky', 0.75)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = j.get('samples', 48); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5; sc.render.film_transparent = True; hot = j.get('view') == 'hot'; sc.view_settings.view_transform = 'Standard' if hot else 'AgX'; sc.view_settings.look = 'Medium Contrast' if hot else 'AgX - Very High Contrast'; sc.view_settings.exposure = j.get('exposure', -0.75 if hot else 0.1)
    S = j.get('size', 560); sc.render.resolution_x = sc.render.resolution_y = S; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.filepath = j['out']; sc.render.threads_mode = 'FIXED'; sc.render.threads = j.get('threads', 4); bpy.ops.render.render(write_still=True)
for j in json.load(open(sys.argv[1])):
    try: run(j); print('DONE', j['name'], flush=True)
    except Exception as e: print('FAILED', j['name'], repr(e)[:300], flush=True)
