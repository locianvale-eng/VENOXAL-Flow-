"""One picture that proves which people can move: every person with both arms up, running and falling.
  python3 scripts/dev/people-test.py out.jpg person-a.glb person-b.glb ...      (needs: pip install bpy pillow numpy)
The numbers (skeleton, torn skin, sliding feet) come from check-person.py; here one looks."""
import importlib.util, math, os, sys
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '../blender')); import poses
spec = importlib.util.spec_from_file_location('sheet', os.path.join(HERE, 'person-sheet.py')); sheet = importlib.util.module_from_spec(spec); spec.loader.exec_module(sheet)

ONE = poses.pose
def both(name, t, *a, **k):      # "reach" stretches one arm up; the test wants both
    p = ONE(name, t, *a, **k)
    if name == 'reach': e = poses._e((t - .05) / .4); [p.__setitem__(j + s, poses._mix(p[j + s], v, e)) for s in 'LR' for j, v in (('arm', (.22, .06, 1)), ('fore', (.05, .08, 1)))]; p['lean'] = 0; p['head'] = (0, -6)
    return p
poses.pose = both
MOVES = (('arms up', 'reach', .9, (1.2, .05)), ('running', 'run', .62, (1.15, .05)), ('falling', 'fall', .8, (1.05, .05)))      # name, move, second, height looked at


def main(out, files):
    S = 300; cols = 6; rows = -(-len(files) // cols); im = Image.new('RGB', (S * cols, rows * (S * 3 + 34)), '#14181d'); d = ImageDraw.Draw(im); big, small = ImageFont.load_default(22), ImageFont.load_default(16)
    for i, f in enumerate(files):
        x, y = i % cols * S, i // cols * (S * 3 + 34); name = os.path.basename(f).replace('person-', '').replace('.glb', ''); d.text((x + 10, y + 5), f'{name}: can move', fill='#ffd166', font=big)
        for k, (label, move, t, (h, _)) in enumerate(MOVES):
            sc = sheet.scene(); sc.cycles.samples = 12; p = sheet.person(f); assert p.ok and p.arm, f'{name} has no skeleton that fits'; sheet.play(p, move, t + .1)
            pic = sheet.shot((S, S), (0, 0, h), (.55, 1, .08), 5.6, 75, 1 + round(t * sheet.FPS)); im.paste(pic, (x, y + 34 + k * S)); d.text((x + 10, y + 38 + k * S), label, fill='white', font=small, stroke_width=2, stroke_fill='#14181d')
        print('drawn', name, flush=True); im.save(out, quality=88)


if __name__ == '__main__': main(sys.argv[1], sys.argv[2:])
