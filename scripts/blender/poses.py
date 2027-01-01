"""Movements for every person, whatever skeleton the file has: idle, walk, run, march, talk, point, wave, shocked, sit, salute, jump, fall.
A movement says in which direction each limb points, in the person's own space (x = out to the side, y = forward, z = up). The bones of the
file are found by name (Mixamo, Quaternius, Unreal, Rigify, 3ds Max, or the plain parts of the built-in people) and turned to point there,
so one movement fits all of them. No animation files are needed.
A body with fingers (`rich`) gets more: feet that stay where they stand, toes, fingers, breathing, blinking; older bodies move exactly as before."""
import math, re
import bpy
from mathutils import Matrix, Quaternion, Vector

NAMES = ('idle', 'walk', 'run', 'march', 'talk', 'point', 'wave', 'shocked', 'sit', 'salute', 'jump', 'leap', 'fall')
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
    elif name == 'jump': return jump(p, t)
    elif name == 'fall':      # nothing under the feet: arms row in circles, legs kick, the back bends
        a = t * 8.5 + ph; b = t * 6.2 + ph
        for s, q in (('L', 0.0), ('R', 2.3)):
            p['arm' + s] = (1, .45 + .5 * C(a + q), .35 + .5 * S(a + q)); p['fore' + s] = (.55 + .25 * S(a + q), .75 + .35 * C(a + q - .7), .7)
            g = b + q * 1.37; p['leg' + s] = (.2, .42 + .5 * S(g), -1); p['shin' + s] = (.06, -.45 + .5 * S(g - .9), -1)
        p['head'] = (7 * S(t * 3.1), -14); p['lean'] = 4 + 5 * S(t * 4.1)
    elif name == 'leap':      # over something while running: one knee in front, the other leg behind, arms up
        for s, a, b, c in (('L', .95, -.15, 1.9), ('R', -.75, -1.25, 1.2)): p['leg' + s] = (.1, S(a), -C(a)); p['shin' + s] = (.04, S(b), -C(b)); p['arm' + s] = (.55, S(c), -C(c)); p['fore' + s] = (.3, S(c + .6), -C(c + .6))
        p['head'] = (0, -4); p['lean'] = 10
    elif name == 'salute':
        p['armR'] = _mix(p['armR'], (1, .3, -.02), k); p['foreR'] = _mix(p['foreR'], (-.86, .3, .62), k); p['armL'] = _mix(p['armL'], (.08, 0, -1), k); p['foreL'] = _mix(p['foreL'], (.02, .04, -1), k); p['head'] = (0, -3 * k); p['lean'] = -1.5 * k
    return p


JUMP = (.10, .34, .15, .62, .16, .42)      # seconds: wait, bend, push, in the air, bend again, stand up
def jump(p, t, up=.42):
    """one jump on the spot: bend, push off, fly, land soft in the knees. Negative 'drop' = above the ground (up = metres / upper leg of .4 m)"""
    edge = [sum(JUMP[:i]) for i in range(7)]; low = .62; i = next((i for i in range(6) if t < edge[i + 1]), 6); u = (t - edge[i]) / JUMP[i] if i < 6 else 1
    down, back, high, air = 0.0, 0.0, 0.0, 0.0      # knees bent, arms behind, arms up, share of the flight
    if i == 1: down = _e(u); back = _e(u)
    elif i == 2: down = 1 - u * u; back = 1 - _e(u * 1.3); high = _e(u)
    elif i == 3: air = u; high = 1 - .75 * _e(u); down = .0
    elif i == 4: down = S(u * math.pi / 2); high = .25 * (1 - _e(u))
    elif i == 5: down = 1 - _e(u)
    for s in 'LR':
        th = -.85 * back + 2.35 * high; w = min(1, back + high); p['arm' + s] = _mix(p['arm' + s], (.3, S(th), -C(th)), w); th += .3 + .35 * high; p['fore' + s] = _mix(p['fore' + s], (.15, S(th), -C(th)), w)
        k = S(air * math.pi) ** .7 if 0 < air < 1 else 0; w = .25 if s == 'L' else 0; p['leg' + s] = _mix(_mix(p['leg' + s], (.12, .75, -1), down), (.1, .62 - w, -1), k); p['shin' + s] = _mix(_mix(p['shin' + s], (.03, -.62, -1), down), (.03, -.75 - w, -1), k)
    p['drop'] = low * down - up / .4 * 4 * air * (1 - air); p['lean'] = 38 * down + 4 * S(air * math.pi); p['head'] = (0, 8 * down - 6 * high); p['air'] = 1.0 if i == 3 else 0.0
    return p


OPEN, LOOSE, FIST = (4, 6, 8, 10, 12), (-16, 14, 20, 26, 30), (30, 62, 68, 70, 72)      # how far thumb, index, middle, ring and little finger bend at each joint, degrees
def alive(name, t, p, seed=0, v=0.0, rate=1.0):
    """what only a body with fingers can show. Adds to a pose: 'handL/R' (five bends), 'hips' (turn, tilt) and 'chest' (turn, breath) in degrees,
    'footL/R' = (hold 0..1, metres ahead, metres up, heel up in degrees, toes up in degrees): hold 1 = the foot is fixed to the ground"""
    ph = seed * 1.7; br = S(t * 1.7 + ph); p = dict(p); p['hips'] = (0, 0); p['chest'] = (0, 1.1 * br); hand = {'run': (24, 46, 52, 56, 58), 'march': FIST, 'wave': OPEN, 'salute': (6, 2, 2, 2, 2), 'shocked': (8, 12, 14, 12, 10), 'fall': (6, 14, 16, 16, 12), 'talk': (10, 14, 20, 26, 30), 'jump': (16, 34, 38, 42, 44)}.get(name, LOOSE)
    p['floor'] = 1.0; p['handL'] = p['handR'] = tuple(h + 2.0 * S(t * 1.3 + i * .6 + ph) for i, h in enumerate(hand))
    if name == 'point': p['handL'] = LOOSE; p['handR'] = (34, 1, 64, 68, 70)
    if name in ('wave', 'salute'): p['handL'] = LOOSE
    if name in ('walk', 'run', 'march'):
        run = name == 'run'; w = t * rate * (2 * math.pi) * (1.45 if run else .92 if name == 'march' else .95) + ph * (0 if name == 'march' else 1); om = rate * (2 * math.pi) * (1.45 if run else .92 if name == 'march' else .95); half = .86 if run else 1.66      # half = how long a foot stands, in radians of the step
        for s, q0 in (('L', w), ('R', w + math.pi)):
            q = (q0 - math.pi + math.pi) % (2 * math.pi) - math.pi; a = abs(q); u = q / half      # 0 = the foot is right under the body, -1 = touches down, 1 = leaves
            hold = 1.0 if a <= half else 1 - _e((a - half) / (.75 if run else .6)); swing = (a - half) / (math.pi - half); fade = 1 - _e(swing); last = _e((u - (.1 if run else .25)) / .9) * fade; first = _e((-u - .55) / .5) * fade
            p['foot' + s] = (hold, -v * q / om - (.02 if run else .045), 0.0, (40 if run else 46) * last, (6 if run else 17) * first)
        m = C(w); p['drop'] = (.26 * m * m - .10 * (1 - m * m)) if run else .085 * S(w) ** 2 + .035; p['hips'] = ((9 if run else 5) * S(w), (3 if run else 2.2) * C(w)); p['chest'] = ((-15 if run else -8) * S(w), br)
    elif name == 'sit': p['footL'] = p['footR'] = (0, 0, 0, 0, 0)
    elif name in ('fall', 'leap'): p['floor'] = 0.0; p['footL'] = p['footR'] = (0, 0, 0, 24, 0); p['chest'] = (9 * S(t * 4.3) * (name == 'fall'), 0)
    elif name == 'jump':
        off = p.pop('air', 0); push = JUMP[0] + JUMP[1]; k = _e((t - push) / JUMP[2]) * (1 - off); k = k if t < push + JUMP[2] else 0
        p['footL'] = p['footR'] = (1 - off, 0, 0, 38 * k if not off else 26, 0)
    else: p['footL'] = p['footR'] = (1, 0, 0, 0, 0); p['hips'] = (0, .7 * S(t * .5 + ph))
    p.pop('air', None); return p


def blend(a, b, k):
    """between two movements"""
    if k <= 0: return a
    if k >= 1: return b
    return {n: _mix(a[n], b[n], k) if isinstance(a[n], tuple) else a[n] + (b[n] - a[n]) * k for n in a if n in b}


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
        if self.arm: self.hands()
        l = self.map.get('legL'); m = self.map.get('shinL'); self.thigh = ((self.arm.matrix_world.to_3x3() @ (self.rest[m].translation - self.rest[l].translation)).length if self.arm else (self.byname[m].matrix_world.translation - self.byname[l].matrix_world.translation).length) if l and m else .4

    rich = False
    def hands(self):
        """fingers, toes, neck and the whole back, where the file has them"""
        names = [b.name for b in self.arm.data.bones]; self.curl = {}; self.extra = {}
        def side(n): return 'L' if re.search(r'left|[._ -]l$|[._ -]l[._ -]', n, re.I) else 'R' if re.search(r'right|[._ -]r$|[._ -]r[._ -]', n, re.I) else ''
        for n in names:
            m = re.search(r'(thumb|index|middle|ring|pinky|little)', n, re.I)
            if not m or not side(n) or re.search(r'leaf|end|tip|metacarp|palm', n, re.I): continue
            i = ('thumb', 'index', 'middle', 'ring', 'pinky').index({'little': 'pinky'}.get(m[1].lower(), m[1].lower())); kids = self.arm.data.bones[n].children; par = self.arm.data.bones[n].parent
            d = (kids[0].head_local - self.arm.data.bones[n].head_local) if kids else (self.arm.data.bones[n].head_local - par.head_local)
            if d.length < 1e-6: continue
            f = self.arm.data.bones.get(self.map.get('fore' + side(n), '')); h = next((b for b in (f.children if f else []) if re.search('hand|wrist', b.name, re.I)), None)
            if not h: continue
            out = (h.head_local - f.head_local).normalized(); W = self.arm.matrix_world.to_3x3().inverted(); fwd = W @ (self.root.matrix_world.to_3x3() @ Vector((0, 1, 0))); fwd = (fwd - out * fwd.dot(out)).normalized()      # the thumb side of the hand
            palm = out.cross(fwd) * (1 if side(n) == 'R' else -1); palm = -palm if palm.dot(W @ Vector((0, 0, 1))) > 0 else palm; d.normalize(); to = palm if i else (-fwd * .8 + palm * .6); ax = d.cross(to)
            if ax.length > 1e-4: self.curl[n] = (side(n), i, (self.rest[n].to_3x3().inverted() @ ax.normalized()).normalized())
        self.back = [n for n in names if re.search(r'spine|chest', n, re.I)]; self.neck = next((n for n in names if re.search('neck', n, re.I)), None); self.toe = {s: next((n for n in names if re.search(r'toe|ball', n, re.I) and side(n) == s and not re.search('leaf|end', n, re.I)), None) for s in 'LR'}
        self.rich = len(self.curl) >= 20 and all(self.map.get(k) for k in ('hips', 'footL', 'footR', 'shinL', 'shinR'))

    def soles(self):
        """the points under the shoes, in the space of the bone that carries them"""
        out = {'L': [], 'R': []}; at = {b: s for s in 'LR' for b in (self.map['foot' + s], self.toe[s]) if b}; A = self.arm.matrix_world; self.base = 9.0; O = self.root.matrix_world.translation; up = self.root.matrix_world.to_quaternion() @ Vector((0, 0, 1)); side = self.root.matrix_world.to_quaternion() @ Vector((0, 1, 0))
        for o in self.objs:
            if o.type != 'MESH' or o.hide_render: continue
            g = {x.index: x.name for x in o.vertex_groups if x.name in at}; M = A.inverted() @ o.matrix_world
            for v in o.data.vertices if g else ():
                b = max(((x.weight, g[x.group]) for x in v.groups if x.group in g), default=(0, ''))
                if b[0] > .5: out[at[b[1]]].append((A @ (M @ v.co) - O, b[1], M @ v.co))
        for s, pts in out.items():
            if not pts: continue
            low = min(q[0].dot(up) for q in pts); self.base = min(self.base, low); pts = [q for q in pts if q[0].dot(up) < low + .03 * self.thigh / .4]; cell = {}
            for q in pts: cell.setdefault(round(q[0].dot(side) / (.02 * self.thigh / .4)), []).append(q)
            out[s] = [(q[1], self.rest[q[1]].inverted() @ q[2]) for c in cell.values() for q in [min(c, key=lambda q: q[0].dot(up))]]
        self.sole = out

    def set_rich(self, p, frame, ground=None):
        """the pose, then once or twice more with the feet lifted where a shoe went into the ground"""
        lift = {'L': 0.0, 'R': 0.0}; P = self.shape(p, frame, ground, lift, False)
        if p.get('floor', 1) > .5:
            up = self.root.matrix_world.to_quaternion() @ Vector((0, 0, 1)); O = self.root.matrix_world.translation; A = self.arm.matrix_world
            for _ in range(3):
                deep = {}
                for s in 'LR':
                    pts = [A @ (P[b] @ v) for b, v in self.sole[s]]; deep[s] = max([(self.base + (ground(q) if ground else 0)) - (q - O).dot(up) for q in pts] or [0])
                if max(deep.values()) < .0008: break
                for s in 'LR': lift[s] += max(0, deep[s])
                P = self.shape(p, frame, ground, lift, False)
        self.shape(p, frame, ground, lift, True)

    def shape(self, p, frame, ground, lift, keep):
        """like set(), for a body with fingers: the legs are bent so that a standing foot stays on its spot"""
        d, side, up = self.dirs(p); arm = self.arm; q = self.root.matrix_world.to_quaternion(); fwd = q @ Vector((0, 1, 0)); W = arm.matrix_world.to_quaternion(); Wi = W.inverted(); sc = arm.matrix_world.to_scale().x or 1; size = self.thigh / .4; inv = {n: k for k, n in self.map.items()}; toes = {n: s for s, n in self.toe.items() if n}; P = {}; nb = max(1, len(self.back))
        R = lambda ax, deg: Quaternion(ax, math.radians(deg)); O = self.root.matrix_world.translation; A = arm.matrix_world; flat = {}
        for n in self.order:
            pn = self.first.get(n) or self.par[n]; base = P[pn] @ (self.rest[pn].inverted() @ self.rest[n]) if pn else self.rest[n].copy(); k = inv.get(n); rot = None; at = base.translation.copy(); bq = base.to_quaternion()
            if k == 'hips': rot = R(up, p['hips'][0]) @ R(fwd, p['hips'][1]); at += Wi @ (up * (-p['drop'] * self.thigh / sc))
            elif n in self.back: rot = R(up, (p['chest'][0] - p['hips'][0]) / nb) @ R(fwd, -p['hips'][1] / nb) @ R(side, -p['lean'] / nb + (p['chest'][1] if n == self.back[-1] else 0))
            elif n == self.neck or k == 'head':
                h = .5 if self.neck else 1; rot = R(up, p['head'][0] * h - (p['chest'][0] * h)) @ R(side, -p['head'][1] * h + p['lean'] * h * .7)
            elif k in ('legL', 'legR'):
                s = k[-1]; hold, ahead, high, heel, toe = p['foot' + s]; sh, ft = self.map['shin' + s], self.map['foot' + s]; a = (self.rest[sh].translation - self.rest[n].translation).length * sc; b = (self.rest[ft].translation - self.rest[sh].translation).length * sc; hip = A @ at; knee = hip + d['leg' + s] * a; free = knee + d['shin' + s] * b
                stand = A @ self.rest[ft].translation; spot = stand + fwd * (ahead * 1.0) + up * high; tip = (A @ self.rest[self.toe[s]].translation - stand) if self.toe[s] else fwd * .15 * size
                if heel: spot += tip - (R(side, -heel) @ tip)      # rolls over the ball of the foot
                if toe: back = -fwd * .045 * size - up * (stand - O).dot(up); spot += back - (R(side, toe) @ back)      # lands on the heel
                if ground: spot += up * ground(spot)
                goal = free.lerp(spot, hold)
                if hold < 1 and p.get('floor', 1) > .5:      # a foot in the air keeps off the ground, its heel and its toes too
                    sh_ = d['shin' + s]; own = math.degrees(math.atan2(sh_.dot(fwd), -sh_.dot(up))); tilt = math.radians((own - heel) * (1 - hold) + (toe - heel) * hold); h = (stand - O).dot(up); bot = min(x * math.sin(tilt) - h * math.cos(tilt) for x in (-.06 * size, tip.dot(fwd), tip.dot(fwd) + .03 * size)); here = (ground(goal) if ground else 0) + .008 * size * (1 - hold); goal += up * max(0, here - bot - (goal - O).dot(up))
                goal += up * lift[s]; v = goal - hip; L = min(v.length, (a + b) * .9985); v.normalize(); ca = max(-1, min(1, (a * a + L * L - b * b) / (2 * a * L))); pole = d['leg' + s] * .25 + fwd + side * ((-1 if s == 'L' else 1) * .10); pole = (pole - v * pole.dot(v)).normalized(); kn = hip + v * (a * ca) + pole * (a * math.sqrt(1 - ca * ca)); end = hip + v * L
                d['leg' + s] = (kn - hip).normalized(); d['shin' + s] = (end - kn).normalized(); flat[s] = (hold, heel, toe)
            if k in d: rot = (W @ (bq @ self.axis[n])).rotation_difference(d[k])
            if k in ('armL', 'armR'):      # the upper arm turns so that the elbow bends like a hinge
                u, f = d[k], d['fore' + k[-1]]; n0 = u.cross(f); w = _e((n0.length - .08) / .35)
                if w > 0:
                    out = W @ (self.rest[n].to_quaternion() @ self.axis[n]); h = rot @ (W @ bq) @ (self.rest[n].to_quaternion().inverted() @ (Wi @ out.cross(fwd).normalized())); h = (h - u * h.dot(u)).normalized(); n0.normalize(); tw = math.atan2(h.cross(n0).dot(u), h.dot(n0)); rot = Quaternion(u, max(-1.35, min(1.35, tw)) * w) @ rot
            M = Matrix.LocRotScale(at, Wi @ rot @ W @ bq, base.to_scale()) if rot is not None else base
            if k in ('footL', 'footR'):
                hold, heel, toe = flat[k[-1]]; still = Wi @ R(side, toe - heel) @ W @ self.rest[n].to_quaternion(); free = Wi @ R(side, -heel * (1 - hold)) @ W @ bq; M = Matrix.LocRotScale(at, free.slerp(still, hold), base.to_scale())
            elif n in toes: M = Matrix.LocRotScale(at, Wi @ R(side, flat[toes[n]][1] * (.5 + .5 * flat[toes[n]][0])) @ W @ bq, base.to_scale())
            elif n in self.curl: s, i, ax = self.curl[n]; M = base @ Matrix.Rotation(math.radians(p['hand' + s][i] * (.55 if i == 0 else 1)), 4, ax)
            P[n] = M
            if keep and (k or n in toes or n in self.curl or n in self.back or n == self.neck):
                b = arm.pose.bones[n]; real = P[self.par[n]] @ (self.rest[self.par[n]].inverted() @ self.rest[n]) if self.par[n] else self.rest[n]; B = real.inverted() @ M; x = B.to_quaternion(); old = self.last.get(n); x = -x if old and old.dot(x) < 0 else x; self.last[n] = x; b.rotation_quaternion = x; b.keyframe_insert('rotation_quaternion', frame=frame)
                if k == 'hips' or n in self.first: b.location = B.translation; b.keyframe_insert('location', frame=frame)
        return P

    def need(self, p):
        """how far the hips must come down (share of the upper leg) so that the standing feet can be reached"""
        A = self.arm.matrix_world; q = self.root.matrix_world.to_quaternion(); fwd, side, up = q @ Vector((0, 1, 0)), q @ Vector((1, 0, 0)), q @ Vector((0, 0, 1)); most = 0.0
        for s in 'LR':
            hold, ahead, high, heel, toe = p['foot' + s]
            if hold <= 0: continue
            hip, knee, foot = (A @ self.rest[self.map[k + s]].translation for k in ('leg', 'shin', 'foot')); tip = (A @ self.rest[self.toe[s]].translation - foot) if self.toe[s] else fwd * .15; R = lambda deg: Quaternion(side, math.radians(deg)); back = -fwd * .045 * self.thigh / .4 - up * (foot - self.root.matrix_world.translation).dot(up)
            spot = foot + fwd * ahead + up * high + tip - R(-heel) @ tip + back - R(toe) @ back; v = spot - hip; z = v.dot(up); L = ((knee - hip).length + (foot - knee).length) * .996; flat = (v - up * z).length; most = max(most, hold * ((-z) - math.sqrt(max(0, L * L - flat * flat))) / self.thigh - p['drop'])
        return most

    def play_rich(self, plan, fps, frames, dur, v=0.0, seed=0, speech=None, ground=None):
        """plan = [(second, movement), ...]; each goes over into the next in 0.2 seconds"""
        face(self, plan, fps, frames, seed); self.soles(); self.last = {}; rate = .4 / self.thigh if v else 1      # short legs take quicker steps
        def one(i, t):
            at, name = plan[i]; u = t - at if name in ('jump', 'point', 'wave', 'shocked', 'salute') else t; return alive(name, u, pose(name, max(0, u), dur, seed=seed, speech=speech, speed=rate), seed=seed, v=v, rate=rate)
        ps, low = [], []
        for f in range(1, frames + 1):
            t = (f - 1) / fps; i = max(j for j, (at, _) in enumerate(plan) if at <= t or j == 0); p = one(i, t)
            if i and t - plan[i][0] < .2: p = blend(one(i - 1, t), p, _e((t - plan[i][0]) / .2))
            ps.append(p); low.append(max(0, self.need(p)))
        g = max(1, round(fps * .05)); wide = [max(low[max(0, i - g):i + g + 1]) for i in range(frames)]      # softly: the hips never jerk
        for i, p in enumerate(ps):
            near = wide[max(0, i - g):i + g + 1]; p = dict(p); p['drop'] += sum(near) / len(near); self.set_rich(p, i + 1, (lambda spot, t=i / fps: ground(spot, t)) if ground else None)

    def dirs(self, p):
        """directions in world space for the person's own way of looking"""
        q = self.root.matrix_world.to_quaternion(); out = {}
        for k, v in p.items():
            if k in ('head', 'lean', 'drop', 'air', 'hips', 'chest', 'floor') or k[:4] in ('hand', 'foot'): continue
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
            for f in every: k.value = min(1, level(speech, (f - 1) / fps) * (.62 if person.rich else 1.1)); k.keyframe_insert('value', frame=f)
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


def face(person, plan, fps, frames, seed=0):
    """blinks every two to five seconds; brows and mouth show fear or surprise"""
    import random
    keys = {k.name: k for o in person.objs if o.type == 'MESH' and o.data.shape_keys for k in o.data.shape_keys.key_blocks}; rnd = random.Random(seed * 977 + 5); t = rnd.uniform(.5, 1.6)
    def key(k, at, v): k.value = v; k.keyframe_insert('value', frame=max(1, at * fps + 1))
    if 'blink' in keys:
        key(keys['blink'], 0, 0)
        while t < frames / fps:
            for at, v in ((t, 0), (t + .06, 1), (t + .09, 1), (t + .19, 0)): key(keys['blink'], at, v)
            t += .32 if rnd.random() < .15 else rnd.uniform(2, 4.6)
    wide = {'fall': (1, .8), 'leap': (1, .35), 'shocked': (1, .45), 'jump': (.5, .12)}
    for i, (at, name) in enumerate(plan):
        up, open_ = wide.get(name, (0, 0)); talk = any(n == 'talk' for _, n in plan)
        for k, v in (('browUp', up), ('mouthOpen', open_)):
            if k in keys and not (k == 'mouthOpen' and talk):
                if i == 0: key(keys[k], 0, 0 if len(plan) == 1 else v)
                else: key(keys[k], at, wide.get(plan[i - 1][1], (0, 0))[k == 'mouthOpen'])
                key(keys[k], at + .22, v)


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
