"""One picture with several people (rows) in all test poses (columns): walk, run, jump, fall, climb, arms up, shocked and the shocked face.
  python3 scripts/dev/people-sheet.py out.jpg person-a.glb person-b.glb ... [--size 300] [--back]      (needs: pip install bpy pillow numpy)
Look for stretched clothes, torn sleeves and broken fingers. --back = seen from behind. Names come from the file names."""
import importlib.util, math, os, sys
import bpy
from mathutils import Vector
from PIL import Image, ImageDraw, ImageFont
here = os.path.dirname(os.path.abspath(__file__)); _s = importlib.util.spec_from_file_location('person_sheet', os.path.join(here, 'person-sheet.py')); one = importlib.util.module_from_spec(_s); _s.loader.exec_module(one); poses = one.poses

# name: (movement, second, seen from, distance, height looked at)
POSES = {'standing': ('idle', .4, (.25, 1, .05), 4.5, .95), 'walk': ('walk', .80, (1, .55, .06), 4.6, .95), 'run': ('run', .74, (1, .5, .06), 4.6, .95), 'jump': ('jump', .92, (.8, 1, .05), 4.8, 1.24), 'fall': ('fall', .95, (.5, 1, .10), 4.8, 1.0), 'climb': ('climb', .55, (.8, -1, .12), 4.8, 1.12), 'arms up': ('up', .5, (.15, 1, .03), 5.3, 1.12), 'shocked': ('shocked', .8, (.35, 1, .04), 4.5, .95), 'shocked face': ('shocked', .8, (.22, 1, .02), 1.25, None)}
TALL = {'man': 1.82, 'youngindianman': 1.76, 'youngindianwoman': 1.64, 'youngman': 1.78, 'youngwoman': 1.68, 'businessman': 1.80, 'tourist': 1.80, 'police': 1.84, 'fisherman': 1.78}
LABEL = {'youngindianman': 'young indian man', 'youngindianwoman': 'young indian woman', 'youngman': 'young man', 'youngwoman': 'young woman', 'police': 'police officer', 'tourist': 'tourist with backpack'}


def row(file, size, back):
    name = os.path.basename(file).replace('person-', '').replace('.glb', ''); out = []
    for label, (move, t, way, dist, high) in POSES.items():
        one.scene(); bpy.context.scene.cycles.samples = 16; p = one.person(file, tall=TALL.get(name, 1.75)); f = int(t * one.FPS) + 1; k = TALL.get(name, 1.75) / 1.8; way = (way[0], -way[1], way[2]) if back else way
        if move == 'up':      # both arms straight up, hands open
            s = poses.alive('wave', t, poses.pose('idle', t))
            for q in 'LR': s['arm' + q] = (.24, .06, 1); s['fore' + q] = (.10, .05, 1); s['hand' + q] = poses.OPEN
            one.play(p, 'idle', t + .3); p.arm.animation_data_clear(); p.twist, p.last, p.most = {}, {}, 999; p.set_rich(s, f)
        else: one.play(p, move, t + .3)
        bpy.context.scene.frame_set(f)
        if high is None: H = p.arm.matrix_world @ p.arm.pose.bones[p.map['head']].head; look = (H.x, H.y, H.z + .07)
        elif move in ('climb',): h = p.arm.matrix_world @ p.arm.pose.bones[p.map['hips']].head; look = (0, h.y, h.z + .22)
        else: look = (0, 0, high * k)
        out.append((label, one.shot((size, int(size * 1.25)), look, way, dist * (k if high else 1), 75 if high else 85, f)))
    return LABEL.get(name, name), out


if __name__ == '__main__':
    a = sys.argv[1:]; size = int(a.pop(a.index('--size') + 1)) if '--size' in a else 300; back = '--back' in a; a = [q for q in a if not q.startswith('--')]; rows = [row(f, size, back) for f in a[1:]]; h = int(size * 1.25); sheet = Image.new('RGB', (size * len(POSES), h * len(rows)), 'white'); d = ImageDraw.Draw(sheet); font = ImageFont.load_default(max(12, size // 14))
    for j, (name, ims) in enumerate(rows):
        for i, (label, im) in enumerate(ims): sheet.paste(im, (i * size, j * h)); d.text((i * size + 8, j * h + 6), f'{name}: {label}' if i == 0 else label, fill='white', font=font, stroke_width=2, stroke_fill=(20, 30, 40))
    sheet.save(a[0], quality=92); print('made', a[0], sheet.size)
