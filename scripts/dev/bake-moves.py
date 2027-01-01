"""Writes the moves of scripts/blender/poses.py into a person's GLB as animation clips, so that maps (three.js) can play them too.
  python3 scripts/dev/bake-moves.py person.glb [out.glb]      (needs: pip install bpy numpy)
Only animation is added (or replaced): mesh, pictures, skeleton and face stay byte for byte as they were."""
import json, math, os, struct, sys, tempfile
import bpy, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../blender')); import poses
from mathutils import Quaternion, Vector

FPS = 30; P = 2 * math.pi
# name: (first second, length, metres per second, how long the end goes over into the beginning; 0 = the move repeats by itself)
CLIPS = {'walk': (0, 1 / .95, 1.4, 0), 'run': (0, 1 / 1.45, 3.9, 0), 'march': (0, 1 / .92, 1.45, 0), 'idle': (0, 5, 0, .6), 'talk': (0, 5, 0, .5), 'wave': (1, 4 * P / 7.5, 0, .3), 'point': (1, 3, 0, .5), 'salute': (1, 3, 0, .5), 'shocked': (1, 2, 0, .3), 'sit': (0, 4, 0, .6),
         'jump': (0, 1.9, 0, .1), 'look': (0, 4.8, 0, .2), 'scared': (1, 3, 0, .4), 'happy': (1, 4 / 1.7, 0, .2), 'fall': (0, 3, 0, .5)}


def read(f):
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); m = struct.unpack('<I', b[20 + n:24 + n])[0]; return j, b[28 + n:28 + n + m]


def write(f, j, data):
    t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); data += b'\0' * (-len(data) % 4); open(f, 'wb').write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(t) + len(data), len(t), 0x4E4F534A) + t + struct.pack('<II', len(data), 0x004E4942) + data)


def strip(j, data):
    """without its animation (always the last thing in the file when this program put it there)"""
    if not j.get('animations'): return j, data
    a = {s[k] for c in j['animations'] for s in c['samplers'] for k in ('input', 'output')}; v = {j['accessors'][i]['bufferView'] for i in a}
    if min(a) + len(a) != len(j['accessors']) or min(v) + len(v) != len(j['bufferViews']): raise SystemExit('this file has an animation of its own: not touched')
    data = data[:min(j['bufferViews'][i].get('byteOffset', 0) for i in v)]; j['accessors'] = j['accessors'][:min(a)]; j['bufferViews'] = j['bufferViews'][:min(v)]; del j['animations']; return j, data


def bake(src, out):
    j, data = strip(*read(src)); tmp = tempfile.mkdtemp(); bare = os.path.join(tmp, 'bare.glb'); j['buffers'][0]['byteLength'] = len(data); write(bare, j, data)
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.fps = FPS; bpy.ops.import_scene.gltf(filepath=bare); objs = list(bpy.data.objects); arm = next(o for o in objs if o.type == 'ARMATURE')
    root = bpy.data.objects.new('root', None); turn = bpy.data.objects.new('turn', None); [sc.collection.objects.link(o) for o in (root, turn)]; turn.parent = root; turn.rotation_euler = (0, 0, math.pi)
    for o in objs:
        if o.parent is None and not o.name.startswith('Icosphere'): o.parent = turn
    bpy.context.view_layer.update(); who = poses.Person(root, objs); assert who.rich, 'no body with fingers'; acts = []
    for name, (start, length, v, over) in CLIPS.items():
        v *= math.sqrt(min(1, who.thigh / .4)); rate = who.rate(name, v); length /= rate; n = max(8, round(length * FPS)); k = round(over * FPS); fps = n / length; s0 = round(start * fps)      # short legs take quicker steps: a shorter loop
        who.arm.animation_data_clear(); who.play_rich([(0, name)], fps, s0 + n + k + 1, 99, v=v, seed=0, speech=poses_voice(start + length + over + 1) if name == 'talk' else None)
        got = {}
        for f in range(s0 + 1, s0 + n + k + 2): sc.frame_set(f); got[f - s0 - 1] = {b.name: (b.rotation_quaternion.copy(), b.location.copy()) for b in arm.pose.bones}
        arm.animation_data_clear(); arm.animation_data_create(); act = bpy.data.actions.new(name); arm.animation_data.action = act
        for f in range(n + 1):
            for b in arm.pose.bones:
                q, l = got[f % n if not k else f][b.name]
                if f < k: e = poses._e(f / k); q0, l0 = got[n + f][b.name]; q = q0.slerp(q, e); l = l0.lerp(l, e)      # the beginning comes out of the end
                b.rotation_quaternion = q; b.keyframe_insert('rotation_quaternion', frame=f + 1)
                if b.name == who.map['hips']: b.location = l; b.keyframe_insert('location', frame=f + 1)
        acts.append((name, act))
    arm.animation_data_clear(); arm.animation_data_create()
    for name, act in acts: t = arm.animation_data.nla_tracks.new(); t.name = name; t.strips.new(name, 1, act)
    root.location = turn.location = (0, 0, 0)
    for o in objs:
        if o.parent == turn: o.parent = None
    for o in (root, turn): bpy.data.objects.remove(o)
    full = os.path.join(tmp, 'full.glb'); bpy.ops.export_scene.gltf(filepath=full, export_format='GLB', export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_optimize_animation_size=True, export_morph=True, export_morph_animation=False, export_yup=True)
    g, blob = read(full); at = {n.get('name'): i for i, n in enumerate(j['nodes'])}; size = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}; worst = 0
    for n in g['nodes']:      # both files must mean the same by "no movement"
        if n.get('name') in at and n['name'] in arm.data.bones:
            o = j['nodes'][at[n['name']]]; q, r = np.array(n.get('rotation', [0, 0, 0, 1])), np.array(o.get('rotation', [0, 0, 0, 1])); worst = max(worst, 1 - abs(q @ r), np.abs(np.array(n.get('translation', [0, 0, 0])) - o.get('translation', [0, 0, 0])).max())
    print('rest pose differs by', round(float(worst), 6)); assert worst < 2e-3
    data = bytearray(data + b'\0' * (-len(data) % 4)); new, done = [], {}
    def take(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; w = size[a['type']]; off = v.get('byteOffset', 0) + a.get('byteOffset', 0); x = np.frombuffer(blob, '<f4', a['count'] * w, off).reshape(-1, w)
        short = w == 4; raw = (np.round(np.clip(x, -1, 1) * 32767).astype('<i2') if short else x).tobytes()
        if (key := (a['type'], raw)) in done: return done[key]
        j['bufferViews'].append({'buffer': 0, 'byteOffset': len(data), 'byteLength': len(raw)}); data.extend(raw + b'\0' * (-len(raw) % 4)); q = {'bufferView': len(j['bufferViews']) - 1, 'componentType': 5122 if short else 5126, 'count': a['count'], 'type': a['type'], **({'normalized': True} if short else {})}
        if w == 1: q['min'], q['max'] = [float(x.min())], [float(x.max())]
        j['accessors'].append(q); done[key] = len(j['accessors']) - 1; return done[key]
    for a in sorted(g['animations'], key=lambda a: list(CLIPS).index(a['name'])):
        ch, sa = [], []
        for c in a['channels']:
            name = g['nodes'][c['target']['node']].get('name'); path = c['target']['path']; s = a['samplers'][c['sampler']]
            if name not in at or path == 'scale' or path == 'translation' and name != who.map['hips']: continue
            sa.append({'input': take(s['input']), 'output': take(s['output']), 'interpolation': s.get('interpolation', 'LINEAR')}); ch.append({'sampler': len(sa) - 1, 'target': {'node': at[name], 'path': path}})
        new.append({'name': a['name'], 'channels': ch, 'samplers': sa})
    j['animations'] = new; j['buffers'][0]['byteLength'] = len(data) + (-len(data) % 4); write(out, j, bytes(data)); print('made', out, os.path.getsize(out) // 1024, 'KB (before', os.path.getsize(src) // 1024, 'KB)', len(new), 'clips')


def poses_voice(dur): return [.08, [abs(math.sin(i * .68)) * (.7 + .3 * math.sin(i * .25)) for i in range(int(dur / .08) + 3)]]


if __name__ == '__main__': bake(sys.argv[1], sys.argv[-1])
