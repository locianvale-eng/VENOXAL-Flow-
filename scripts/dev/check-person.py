"""Checks people by program: size, pictures, skeleton, feet in the ground, sliding feet, torn skin, jerks.
  python3 scripts/dev/check-person.py person-a.glb person-b.glb ...      (needs: pip install bpy numpy). Exit code 1 when something is wrong."""
import math, os, sys
import bpy, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../blender')); import poses

FPS = 30; MOVES = (('walk', 1.4), ('run', 3.9), ('march', 1.45), ('idle', 0), ('talk', 0), ('wave', 0), ('point', 0), ('jump', 0), ('land', 0), ('shocked', 0), ('look', 0), ('scared', 0), ('happy', 0), ('climb', 0), ('fall', 0))
DEEP, SLIDE, JERK, TORN = .026, 1.0, 75, 320      # metres in the ground, mm a picture, degrees a picture (arms and fins are quick in a jump), edges of the skin pulled apart
# Sleeves and clothes of the Mint figures are one piece, so some edges stretch under a raised arm. Climbing (arms straight up, seen from behind) is shown, not judged.
TALL = {'man': 1.82, 'astronaut': 1.95, 'worker': 1.84, 'pilot': 1.84, 'diver': 1.84, 'soldier': 1.84, 'scientist': 1.8, 'oldman': 1.68, 'oldwoman': 1.52, 'woman': 1.7, 'boy': 1.42, 'girl': 1.26,
        'youngindianman': 1.76, 'youngindianwoman': 1.64, 'youngman': 1.78, 'youngwoman': 1.68, 'businessman': 1.80, 'tourist': 1.80, 'police': 1.84, 'fisherman': 1.78}


def load(file):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.fps = FPS; bpy.ops.import_scene.gltf(filepath=file); objs = [o for o in bpy.data.objects if not o.name.startswith('Icosphere')]
    root, turn = (bpy.data.objects.new(n, None) for n in ('root', 'turn')); [sc.collection.objects.link(o) for o in (root, turn)]; turn.parent = root; turn.rotation_euler = (0, 0, math.pi)
    for o in objs:
        if o.parent is None: o.parent = turn
    bpy.context.view_layer.update(); return root, objs


def points(ms):
    dg = bpy.context.evaluated_depsgraph_get(); out = []
    for o in ms: e = o.evaluated_get(dg); a = np.empty(len(e.data.vertices) * 3); e.data.vertices.foreach_get('co', a); m = np.array(e.matrix_world); out.append(a.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
    return np.concatenate(out)


def check(file):
    bad, name = [], os.path.basename(file).replace('person-', '').replace('.glb', ''); root, objs = load(file); ms = [o for o in objs if o.type == 'MESH']; arm = next((o for o in objs if o.type == 'ARMATURE'), None)
    if not arm: return ['no skeleton'], ''
    for m in {s.material for o in ms for s in o.material_slots}:
        im = [n.image for n in m.node_tree.nodes if n.type == 'TEX_IMAGE'] if m else None
        if m is None: bad.append('a part without a material')
        elif any(i is None or not i.size[0] for i in im): bad.append(f'{m.name}: picture missing')
    w = np.array([sum(g.weight for g in v.groups) for o in ms for v in o.data.vertices]); loose = int((w < .9).sum()); bad += [f'{loose} points hang on no bone'] if loose > len(w) * .01 else []
    if arm.animation_data: arm.animation_data.action = None; [arm.animation_data.nla_tracks.remove(t) for t in list(arm.animation_data.nla_tracks)]
    for b in arm.pose.bones: b.matrix_basis.identity()
    bpy.context.view_layer.update(); rest = points(ms); tall = float(np.ptp(rest[:, 2])); want = TALL.get(name)
    if want and abs(tall - want) > .06: bad.append(f'{tall:.2f} m tall, should be {want}')
    ed, base = [], 0
    for o in ms: e = np.empty(len(o.data.edges) * 2, int); o.data.edges.foreach_get('vertices', e); ed.append(e.reshape(-1, 2) + base); base += len(o.data.vertices)
    ed = np.concatenate(ed); long0 = np.linalg.norm(rest[ed[:, 0]] - rest[ed[:, 1]], axis=1); worst = dict(deep=(0, ''), slide=(0, ''), jerk=(0, ''), torn=(0, ''), climb=(0, '')); up = lambda k, v, at: worst.__setitem__(k, max(worst[k], (float(v), at)))
    for move, v in MOVES:
        root, objs = load(file); ms = [o for o in objs if o.type == 'MESH']; p = poses.Person(root, objs); arm = p.arm; n = 66
        if not p.rich: return bad + ['no fingers, feet or hips found'], ''
        v *= math.sqrt(min(1, p.thigh / .4)); p.play_rich([(0, move)], FPS, n, n / FPS, v=v); rate = p.rate(move, v); was, turned = {}, {}
        for f in range(1, n + 1):
            bpy.context.scene.frame_set(f); root.location.y = v * (f - 1) / FPS; bpy.context.view_layer.update(); at = f'{move} {f}'; u = (f - 1) / FPS; state = poses.alive(move, u, poses.pose(move, u, speed=rate), v=v, rate=rate)
            for s in 'LR' if move != 'climb' else '':
                t = arm.matrix_world @ arm.pose.bones[p.toe[s]].matrix.translation; h = state['foot' + s]; firm = h[0] > .999 and h[4] < .5
                if firm and was.get(s): up('slide', (t.xy - was[s].xy).length * 1000, at)
                was[s] = t.copy() if firm else None
            for b in arm.pose.bones:
                q = b.matrix.to_quaternion()
                if b.name in turned: a = q.rotation_difference(turned[b.name]).angle; up('jerk', math.degrees(min(a, 2 * math.pi - a)), f'{at} {b.name}')
                turned[b.name] = q
            if f % 3 == 1:
                P = points(ms); long1 = np.linalg.norm(P[ed[:, 0]] - P[ed[:, 1]], axis=1); up('climb' if move == 'climb' else 'torn', int(((long1 > .07) & (long1 > 4 * long0)).sum()), at)
                if move not in ('climb', 'fall'): up('deep', -P[:, 2].min(), at)
    for k, most, text in (('deep', DEEP, 'shoe {:.3f} m in the ground'), ('slide', SLIDE, 'a standing foot slides {:.1f} mm a picture'), ('jerk', JERK, 'a bone turns {:.0f} degrees in one picture'), ('torn', TORN, 'the skin is pulled apart in {:.0f} places')):
        if worst[k][0] > most: bad.append(text.format(worst[k][0]) + f' ({worst[k][1]})')
    return bad, f'{tall:.2f} m, ground {-worst["deep"][0] * 100:.1f} cm, slide {worst["slide"][0]:.2f} mm, turn {worst["jerk"][0]:.0f} deg ({worst["jerk"][1]}), torn {worst["torn"][0]:.0f} ({worst["torn"][1]}), climbing {worst["climb"][0]:.0f}'


if __name__ == '__main__':
    wrong = 0
    for f in sys.argv[1:]: bad, text = check(f); wrong += bool(bad); print('CHECK', os.path.basename(f), 'FAULT: ' + '; '.join(bad) if bad else 'good', '|', text, flush=True)
    sys.exit(bool(wrong))
