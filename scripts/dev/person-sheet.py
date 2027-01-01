"""One picture that shows a person from all sides, the face, the hands and four moments of every movement.
  python3 scripts/dev/person-sheet.py person.glb out.jpg [--old other.glb]      (needs: pip install bpy pillow numpy)
The old person stands beside the new one in the first row."""
import math, os, sys, tempfile
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../blender')); import poses

FPS, TMP = 24, tempfile.mkdtemp()
SPEED = {'walk': 1.4, 'run': 3.9}
MOVES = {'walk': (.55, 1.05), 'run': (.55, .69), 'jump': (.30, 1.25), 'fall': (.5, 1.0), 'talk': (1.45, 2.6)}      # first second, length of the four moments


def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.fps = FPS; sc.render.engine = 'CYCLES'; sc.cycles.samples = 20; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4; sc.render.use_persistent_data = True; sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.60, .74, .90, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .75
    l = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); l.data.energy = 2.6; l.data.angle = .12; l.rotation_euler = (-.75, .35, 0); sc.collection.objects.link(l); bpy.ops.mesh.primitive_plane_add(size=60); g = bpy.context.object; m = bpy.data.materials.new('ground'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.36, .43, .48, 1); m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1; g.data.materials.append(m)
    c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(c); sc.camera = c; return sc


def person(file, x=0.0, tall=1.8, turn=0.0):
    had = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=file); new = [o for o in bpy.data.objects if o not in had]; col = bpy.context.scene.collection
    for o in [o for o in new if o.name.startswith('Icosphere')]: new.remove(o); bpy.data.objects.remove(o)
    root, body = (bpy.data.objects.new(n, None) for n in ('root', 'body')); [col.objects.link(o) for o in (root, body)]; body.parent = root; body.rotation_euler = (0, 0, math.pi)
    for o in new:
        if o.parent is None: o.parent = body
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); z = [(o.evaluated_get(dg).matrix_world @ Vector(q)).z for o in new if o.type == 'MESH' for q in o.bound_box]; k = tall / (max(z) - min(z)); body.scale = (k,) * 3; body.location.z = -min(z) * k; root.location = (x, 0, 0); root.rotation_euler = (0, 0, turn); bpy.context.view_layer.update(); return poses.Person(root, new)


def voice(dur): return [.08, [abs(math.sin(i * .68)) * (.7 + .3 * math.sin(i * .25)) for i in range(int(dur / .08) + 3)]]      # stands in for a real voice


def play(p, name, dur):
    n = int(dur * FPS) + 2; speech = voice(dur) if name == 'talk' else None
    if speech: poses.mouth(p, speech, FPS, n)
    if p.rich: p.play_rich([(0, name)], FPS, n, dur, v=SPEED.get(name, 0), speech=speech, seed=2 if name == 'talk' else 0)
    else: p.play(name, FPS, n, dur, every=1, speech=speech)


def shot(size, look, way, dist, lens, frame=1):
    sc = bpy.context.scene; c = sc.camera; c.data.lens = lens; d = Vector(way).normalized() * dist; c.location = Vector(look) + d; c.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.frame_set(frame); sc.render.resolution_x, sc.render.resolution_y = size; f = os.path.join(TMP, 'p.png'); sc.render.filepath = f; bpy.ops.render.render(write_still=True); return Image.open(f).convert('RGB')


def main(file, out, old=None):
    W = 1600; font = lambda s: ImageFont.load_default(s); rows = []
    top = []
    for name, turn in (('front', 0), ('side', -math.pi / 2), ('back', math.pi)):
        scene(); p = person(file, .52 if old else 0, turn=turn); play(p, 'idle', .6)
        if old: q = person(old, -.52, turn=turn); play(q, 'idle', .6)
        top.append((f'{name}: {"new, old" if old else ""}', shot((400, 480), (0, 0, .93), (0, 1, .07), 5.4, 75, 8)))
    scene(); p = person(file); play(p, 'idle', .6); H = p.arm.matrix_world @ p.arm.pose.bones[p.map['head']].head if p.arm else Vector((0, 0, 1.6)); top.append(('face', shot((400, 480), (0, 0, H.z + .075), (.28, 1, .02), 1.0, 85, 8))); rows.append(top)
    row = []      # hands: a fist-loose hand at the side, an open one, a pointing one
    for name, t, label in (('idle', .4, 'hand, resting'), ('wave', 1.1, 'hand, open'), ('point', 1.1, 'hand, pointing'), ('run', .6, 'hand, running')):
        scene(); p = person(file); play(p, name, t + .1); f = int(t * FPS); bpy.context.scene.frame_set(f); hand = next((b for b in p.arm.pose.bones[p.map['foreR']].children if 'hand' in b.name.lower()), p.arm.pose.bones[p.map['foreR']]); at = p.arm.matrix_world @ hand.tail; row.append((label, shot((400, 300), at, (1, .55, .25) if name != 'wave' else (.35, 1, .05), 1.05, 85, f)))
    rows.append(row)
    for name, (a, span) in MOVES.items():
        scene(); p = person(file); play(p, name, a + span + .1); face = name == 'talk'; row = []
        if face:      # three open mouths, far apart, and a closed one
            loud = sorted(range(int(a / .08), int((a + span) / .08)), key=lambda i: -voice(a + span)[1][i]); picks = loud[:1]
            for i in loud:
                if len(picks) < 3 and all(abs(i - k) > 5 for k in picks): picks.append(i)
            picks = sorted(picks + [loud[-1]])
        for i in range(4):
            f = 1 + round((picks[i] * .08 if face else a + span * i / (4 if name in SPEED else 3.2)) * FPS); row.append((f'{name} {i + 1}', shot((400, 400), (0, 0, 1.50 if face else 1.02 if name != 'jump' else 1.15), (.45, 1, .05) if face else (1, .45, .08) if name != 'fall' else (.6, 1, .1), 1.9 if face else 5.6 if name != 'jump' else 6.3, 75, f)))
        rows.append(row)
    sheet = Image.new('RGB', (W, sum(r[0][1].height for r in rows)), 'white'); d = ImageDraw.Draw(sheet); y = 0
    for r in rows:
        for i, (label, im) in enumerate(r): sheet.paste(im, (400 * i, y)); d.text((400 * i + 12, y + 10), label, fill='white', font=font(22), stroke_width=3, stroke_fill=(20, 30, 40))
        y += r[0][1].height
    sheet.save(out, quality=90); print('made', out, sheet.size)


if __name__ == '__main__':
    a = sys.argv[1:]; o = a[a.index('--old') + 1] if '--old' in a else None; main(a[0], a[1], o)
