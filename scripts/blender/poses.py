"""Movements for every person, whatever skeleton the file has: idle, walk, run, march, talk, point, wave, shocked, sit, salute.
A movement says in which direction each limb points, in the person's own space (x = out to the side, y = forward, z = up). The bones of the
file are found by name (Mixamo, Quaternius, Unreal, Rigify, 3ds Max, or the plain parts of the built-in people) and turned to point there,
so one movement fits all of them. No animation files are needed."""
import math, re
import bpy
from mathutils import Matrix, Quaternion, Vector

NAMES = ('idle', 'walk', 'run', 'march', 'talk', 'point', 'wave', 'shocked', 'sit', 'salute')
S, C = math.sin, math.cos
def _e(u): u = min(1, max(0, u)); return u * u * (3 - 2 * u)
def _mix(a, b, k): return tuple(x + (y - x) * k for x, y in zip(a, b))


def pose(name, t, dur=5.0, seed=0, speech=None, speed=1.0):
    """-> {'armL','armR','foreL','foreR','legL','legR','shinL','shinR': direction, 'head': (yaw, pitch) degrees, 'lean': degrees forward, 'drop': share of the upper leg}"""
    ph = seed * 1.7; br = S(t * 1.6 + ph)
    p = {'armL': (.16, .02 + .015 * br, -1), 'armR': (.16, .02 + .015 * br, -1), 'foreL': (.05, .24, -1), 'foreR': (.05, .24, -1), 'legL': (.09, .02, -1), 'legR': (.09, .02, -1), 'shinL': (.03, -.05, -1), 'shinR': (.03, -.05, -1),
         'head': (4 * S(t * .7 + ph), 2 * S(t * .9 + ph)), 'lean': .6 * br, 'drop': 0.0}
    if name in ('walk', 'run', 'march'):
        run, march = name == 'run', name == 'march'; w = t * speed * (2 * math.pi) * (1.45 if run else .92 if march else .95) + ph * (0 if march else 1); A = .95 if run else .5
        for side, q in (('L', w), ('R', w + math.pi)):
            a = A * S(q); bend = (.25 if run else .1) + (1.5 if run else .85) * max(0, C(q)) ** 1.5; p['leg' + side] = (.05, S(a), -C(a)); p['shin' + side] = (.02, S(a - bend), -C(a - bend))
            b = -A * (1.0 if march else .85) * S(q); fold = 1.55 if run else .15 if march else .42; p['arm' + side] = (.14, S(b), -C(b)); p['fore' + side] = (.02, S(b + fold), -C(b + fold))
        p['head'] = (0, 0); p['lean'] = 11 if run else 2; p['drop'] = (.12 if run else .035) * abs(S(w)); return p
    k = _e((t - .15) / .4)      # the movement starts after a moment of standing
    if name == 'talk':
        lv = level(speech, t) if speech is not None else .45 + .55 * max(0, S(t * 2.1 + ph)) * (.6 + .4 * S(t * 5.3 + ph)); g = _e(lv * 1.6)
        p['armR'] = _mix(p['armR'], (.3, .3 + .12 * S(t * 2.3 + ph), -1), g); p['foreR'] = _mix(p['foreR'], (.25 * S(t * 1.9 + ph) - .1, 1, .35 + .45 * S(t * 3.1 + ph)), g)
        h = g * _e(S(t * .9 + ph + 1) * 1.5); p['armL'] = _mix(p['armL'], (.28, .25, -1), h); p['foreL'] = _mix(p['foreL'], (.1 - .3 * S(t * 2.2), 1, .1 + .4 * S(t * 2.7 + 1)), h)
        p['head'] = (6 * S(t * 1.1 + ph) * (.4 + g), 3 + 6 * g * S(t * 4.2 + ph)); p['lean'] = 2 * g
    elif name == 'point':
        p['armR'] = _mix(p['armR'], (.35, 1, .1 + .02 * S(t * 3)), k); p['foreR'] = _mix(p['foreR'], (.3, 1, .12 + .02 * S(t * 3)), k); p['head'] = (-14 * k, -2 * k); p['lean'] = 3 * k
    elif name == 'wave':
        p['armR'] = _mix(p['armR'], (1, .15, .35), k); p['foreR'] = _mix(p['foreR'], (.15 + .55 * S(t * 7.5), .1, 1), k); p['head'] = (-6 * k, -3 * k)
    elif name == 'shocked':
        k = _e((t - .1) / .22); sh = .03 * S(t * 31) * k
        for s in 'LR': p['arm' + s] = _mix(p['arm' + s], (.75, .55 + sh, -.75), k); p['fore' + s] = _mix(p['fore' + s], (-.42, .3, 1), k)
        p['head'] = (0, -9 * k); p['lean'] = -8 * k; p['drop'] = .05 * k
    elif name == 'sit':
        for s in 'LR': p['leg' + s] = (.16, 1, -.03); p['shin' + s] = (.02, -.03, -1); p['arm' + s] = (.15, .32, -1); p['fore' + s] = (-.05, 1, -.22)
        p['drop'] = 1.0
    elif name == 'salute':
        p['armR'] = _mix(p['armR'], (1, .3, -.02), k); p['foreR'] = _mix(p['foreR'], (-.86, .3, .62), k); p['armL'] = _mix(p['armL'], (.08, 0, -1), k); p['foreL'] = _mix(p['foreL'], (.02, .04, -1), k); p['head'] = (0, -3 * k); p['lean'] = -1.5 * k
    return p


def level(speech, t):
    """loudness of the voice at a time, 0..1. speech = [step in seconds, [levels]]"""
    st, v = speech; i = t / st; j = int(i)
    if not v or j < 0 or j >= len(v) - 1: return 0.0
    return v[j] + (v[j + 1] - v[j]) * (i - j)


PART = [('fore', r'fore_?arm|lower_?arm|arm_?lower|elbow'), ('arm', r'upper_?arm|arm_?upper|(?<!fore)(?<!lower)arm$|(?<!fore)(?<!lower)arm(?=[ ._-]|$)'), ('shin', r'lower_?leg|calf|shin|knee|leg_?lower|(?<!up)(?<!upper)leg(?=[ ._-]|$)'),
        ('leg', r'upper_?leg|up_?leg|thigh|leg_?upper'), ('foot', r'foot|ankle'), ('head', r'head(?!.*(end|top|nub))'), ('spine', r'spine|torso|abdomen|chest'), ('hips', r'hips?$|pelvis')]
def find(names):
    """{'armL': bone name, ...} from the names of a skeleton"""
    out = {}
    for n in names:
        m = re.sub(r'\.\d+$', '', n); m = re.sub(r'^(mixamorig\d*:?|bip\w*?[ _]|def-|armature_)', '', m, flags=re.I)
        s = 'L' if re.search(r'left|(^|[ ._-])l($|[ ._-])', m, re.I) else 'R' if re.search(r'right|(^|[ ._-])r($|[ ._-])', m, re.I) else ''
        b = re.sub(r'left|right|(^|[ ._-])[lr]($|[ ._-])', ' ', m, flags=re.I).strip(' ._-').lower()
        if re.search(r'pole|\bik|target|twist|roll|finger|thumb|toe', b): continue
        for part, rx in PART:
            if re.search(rx, b):
                if part in ('head', 'spine', 'hips'): out.setdefault(part, n)
                elif s: out.setdefault(part + s, n)
                break
    return out


class Person:
    """one figure whose limbs can be turned: `root` stands on the ground and looks along its own +Y"""
    def __init__(self, root, objs):
        self.root = root; self.arm = next((o for o in objs if o.type == 'ARMATURE'), None); self.objs = objs; self.mouth = None
        self.map = find([b.name for b in self.arm.data.bones] if self.arm else [o.name for o in objs]); self.byname = {o.name: o for o in objs}
        need = ('armL', 'armR', 'legL', 'legR'); self.ok = all(k in self.map for k in need)
        bpy.context.view_layer.update()
        if self.arm:
            self.arm.animation_data_clear(); self.arm.data.pose_position = 'POSE'
            for b in self.arm.pose.bones: b.rotation_mode = 'QUATERNION'; b.matrix_basis.identity()
            self.rest = {b.name: b.matrix_local.copy() for b in self.arm.data.bones}; self.order = [b.name for b in self.arm.data.bones]   # parents come first
            self.par = {b.name: b.parent.name if b.parent else None for b in self.arm.data.bones}; self.first = {}
            for s in 'LR':   # some files keep the feet outside the leg (they were pulled there by a helper): tie them to it
                f, l = self.map.get('foot' + s), self.map.get('shin' + s); q = f
                while q and q != l: q = self.par[q]
                if f and l and not q: self.first[f] = l
            self.axis = {}      # where each limb runs to, in its own space: files do not agree on which way a bone points
            for s in 'LR':
                for a, b in (('arm', 'fore'), ('leg', 'shin'), ('shin', 'foot'), ('fore', None)):
                    n, c = self.map.get(a + s), self.map.get((b or '') + s); kids = [x.name for x in self.arm.data.bones[n].children] if n else []
                    if not n: continue
                    if not c: c = next((x for x in kids if re.search('hand|wrist|fist|palm', x, re.I)), kids[0] if kids else None)
                    v = self.rest[n].inverted() @ self.rest[c].translation if c else Vector((0, 1, 0)); self.axis[n] = v.normalized() if v.length > 1e-6 else Vector((0, 1, 0))
            for f, l in self.first.items(): self.order.remove(f); self.order.insert(self.order.index(l) + 1, f)
        else:
            for o in objs: o.animation_data_clear(); o.rotation_mode = 'QUATERNION'
            self.rest = {o.name: (o.location.copy(), o.rotation_quaternion.copy()) for o in objs}
        l = self.map.get('legL'); m = self.map.get('shinL'); self.thigh = ((self.arm.matrix_world.to_3x3() @ (self.rest[m].translation - self.rest[l].translation)).length if self.arm else (self.byname[m].matrix_world.translation - self.byname[l].matrix_world.translation).length) if l and m else .4

    def dirs(self, p):
        """directions in world space for the person's own way of looking"""
        q = self.root.matrix_world.to_quaternion(); out = {}
        for k, v in p.items():
            if k in ('head', 'lean', 'drop'): continue
            side = -1 if k.endswith('L') else 1; out[k] = (q @ Vector((side * v[0], v[1], v[2]))).normalized()      # looking along +Y the left hand is at -X
        return out, q @ Vector((1, 0, 0)), q @ Vector((0, 0, 1))

    def set(self, p, frame):
        d, side, up = self.dirs(p); lean = Quaternion(side, -math.radians(p['lean'])); head = Quaternion(up, math.radians(p['head'][0])) @ Quaternion(side, -math.radians(p['head'][1]))
        inv = {n: k for k, n in self.map.items()}
        if self.arm:
            W = self.arm.matrix_world.to_quaternion(); Wi = W.inverted(); P = {}; scale = self.arm.matrix_world.to_scale().x or 1
            for n in self.order:
                pn = self.first.get(n) or self.par[n]; base = P[pn] @ (self.rest[pn].inverted() @ self.rest[n]) if pn else self.rest[n].copy(); k = inv.get(n); M = base.copy(); rot = None
                if k in d: cur = W @ (base.to_3x3() @ self.axis[n]); rot = cur.rotation_difference(d[k])
                elif k == 'head': rot = head
                elif k == 'spine': rot = lean
                if rot is not None: a = Wi @ rot @ W; M = Matrix.LocRotScale(base.translation, a @ base.to_quaternion(), base.to_scale())
                if k == 'hips' and p['drop']: M.translation += Wi @ (up * (-p['drop'] * self.thigh / scale))
                P[n] = M; b = self.arm.pose.bones[n]; real = P[self.par[n]] @ (self.rest[self.par[n]].inverted() @ self.rest[n]) if self.par[n] else self.rest[n]
                if k or n in self.first:
                    B = real.inverted() @ M; b.rotation_quaternion = B.to_quaternion(); b.location = B.translation
                    b.keyframe_insert('rotation_quaternion', frame=frame)
                    if n in self.first or k == 'hips': b.keyframe_insert('location', frame=frame)
            if p['drop'] and 'hips' not in self.map: self.down(p, frame)
        else:
            for k, n in sorted(self.map.items(), key=lambda x: x[0][:2] in ('fo', 'sh')):   # upper parts first
                o = self.byname[n]; bpy.context.view_layer.update(); parent = o.parent.matrix_world.to_quaternion() if o.parent else Quaternion()
                if k in d: o.rotation_quaternion = parent.inverted() @ (parent @ self.rest[n][1] @ Vector((0, 0, -1))).rotation_difference(d[k]) @ parent @ self.rest[n][1]
                elif k == 'head': o.rotation_quaternion = parent.inverted() @ head @ parent @ self.rest[n][1]
                else: continue
                o.keyframe_insert('rotation_quaternion', frame=frame)
            self.down(p, frame)

    def down(self, p, frame):
        o = self.root.children[0]; o.location.z = -p['drop'] * self.thigh; o.keyframe_insert('location', index=2, frame=frame)

    def play(self, name, fps, frames, dur, every=2, **kw):
        for f in list(range(1, frames + 1, every)) + [frames]: self.set(pose(name, (f - 1) / fps, dur, **kw), f)


def mouth(person, speech, fps, frames):
    """opens and shuts the mouth with the loudness of the voice: a jaw bone, a mouth shape of the file, the mouth of the built-in people, else a small dark shape on the face"""
    arm = person.arm; jaw = next((b for b in arm.pose.bones if re.search('jaw|chin', b.name, re.I)), None) if arm else None; every = range(1, frames + 1, 2)
    keys = [(o, k) for o in person.objs if o.type == 'MESH' and o.data.shape_keys for k in o.data.shape_keys.key_blocks if re.search(r'jaw_?open|mouth_?open|viseme_aa|^aa?$', k.name, re.I)]
    if keys:
        for _, k in keys:
            for f in every: k.value = min(1, level(speech, (f - 1) / fps) * 1.1); k.keyframe_insert('value', frame=f)
        return 'shape'
    if jaw:
        jaw.rotation_mode = 'XYZ'
        for f in every: jaw.rotation_euler = (math.radians(17) * level(speech, (f - 1) / fps), 0, 0); jaw.keyframe_insert('rotation_euler', frame=f)
        return 'jaw'
    own = next((o for o in person.objs if o.name.startswith('Mouth')), None)
    if own:
        s0 = own.scale.copy()
        for f in every: own.scale = (s0.x, s0.y * (1 - .1 * level(speech, (f - 1) / fps)), s0.z * (1 + 3.4 * level(speech, (f - 1) / fps))); own.keyframe_insert('scale', frame=f)
        return 'own'
    return draw_mouth(person, speech, fps, every)


def draw_mouth(person, speech, fps, every):
    """a face without a mouth gets one: found on the front of the head by a ray from in front"""
    from mathutils.bvhtree import BVHTree
    arm, bone = person.arm, person.map.get('head')
    if not arm or not bone: return None
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); q = person.root.matrix_world.to_quaternion(); fwd, side, up = q @ Vector((0, 1, 0)), q @ Vector((1, 0, 0)), q @ Vector((0, 0, 1)); pts, trees = [], []
    for o in person.objs:
        if o.type != 'MESH' or o.hide_render: continue
        g = o.vertex_groups.get(bone); ev = o.evaluated_get(dg); mw = ev.matrix_world
        if g and len(ev.data.vertices) == len(o.data.vertices): pts += [mw @ ev.data.vertices[v.index].co for v in o.data.vertices if any(x.group == g.index and x.weight > .5 for x in v.groups)]
        trees.append((BVHTree.FromPolygons([mw @ v.co for v in ev.data.vertices], [tuple(p.vertices) for p in ev.data.polygons]), o))
    if len(pts) < 8: return None
    base = arm.matrix_world @ person.rest[bone].translation; hs = [(p - base).dot(up) for p in pts]; lo, hi = min(hs), max(hs); h = hi - lo; mid = sum(((p - base).dot(side) for p in pts)) / len(pts); hit = None
    at = base + up * (lo + h * .2) + side * mid + fwd * h * 4
    for t, _ in trees:
        r = t.ray_cast(at, -fwd, h * 8)
        if r[0] is not None and (hit is None or r[3] < hit[3]): hit = r
    if hit is None: return None
    me = bpy.data.meshes.new('mouth'); import bmesh; bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=10, radius=1); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('mouth', me); bpy.context.scene.collection.objects.link(o)
    m = bpy.data.materials.new('mouth'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.12, .012, .012, 1); b.inputs['Roughness'].default_value = .5; me.materials.append(m)
    hold = bpy.data.objects.new('mouth_at', None); bpy.context.scene.collection.objects.link(hold); hold.parent = arm; hold.parent_type = 'BONE'; hold.parent_bone = bone; bpy.context.view_layer.update(); hold.matrix_world = Matrix.LocRotScale(hit[0], q, Vector((1, 1, 1))); o.parent = hold; w = h * .085
    for f in every: v = level(speech, (f - 1) / fps); o.scale = (w * (1 - .22 * v), w * .22, w * (.13 + .75 * v)); o.keyframe_insert('scale', frame=f)
    return 'drawn'
