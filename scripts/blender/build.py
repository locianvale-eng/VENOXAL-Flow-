"""shot.build: one scene made of several things and actions. src/engine/scenes/build.ts has worked out who stands where and who moves when;
here it is built and moved. Metres, x = right, y = away from the camera, z = up, 0 = sea or ground. Every thing can be cut open, scanned, drilled."""
import math
import bpy, numpy as np
from mathutils import Vector
import poses, shots
from cutaway import fbm, ridge, step

COVER = {'dirt': ('#6a4f36', '#94784f', '#a89f92'), 'grass': ('#4c7f38', '#2f5e2c', '#8a8368'), 'forest': ('#3f7030', '#2a5428', '#6f6a52'), 'snow': ('#eef4f8', '#d3e2ec', '#ffffff'), 'sand': ('#e3c68f', '#c9a468', '#f0dcae'), 'rock': ('#6b6a6c', '#4c4b50', '#8d8b88'), 'ice': ('#dff0f8', '#8fcbe4', '#ffffff')}
WATER = {'arctic': ('#0b2f45', '#1d5a72', '#dfeaf0'), 'sea': ('#0c4766', '#1f7d99', '#d9ecf2')}


class Build(shots.Shot):
    def frame(self, t): return max(1, int(round(t * self.fps)) + 1)
    def flatz(self, *_): return 0.0

    # ------------------------------------------------------------ the whole scene
    def run(self):
        p = self.o['build']; self.place = p['place']; self.things = p['things']; self.cut = p.get('cut'); self.wet = self.place in WATER; self.clips = []; self.isles = {}; self.roots = {}
        reach = max([60] + [math.hypot(*q['at']) + max(q['size'][:2]) for q in self.things]); self.far *= min(1, 420 / reach)      # far places are not lost in the haze
        for q in self.things:
            if q['what'] in ('island', 'iceberg'): self.isle_(q)
        self.around(reach)
        for q in self.things:
            if q['what'] not in ('island', 'iceberg'): self.thing(q)
        if self.cut: self.open()
        for q in self.things:
            for s in q['scans']: self.scanner(q, s)

    def around(self, reach):
        """sea with ice floes, or land that is flat where the things stand"""
        def inside(x, y, more=1.0):
            k = np.zeros_like(np.asarray(x, float))
            for q in self.things:
                if q['what'] in ('island', 'iceberg'): k = np.maximum(k, step(1.25 * more, 1.0 * more, np.hypot((x - q['at'][0]) / q['size'][0] * 2, (y - q['at'][1]) / q['size'][1] * 2)))
            return k
        if self.wet:
            cold = self.place == 'arctic'; ob = self.sea(max(6000, reach * 6), 0, wave=.3 if cold else .5, length=30, colours=WATER[self.place], shore=lambda x, y: inside(x, y, 1.12) * (.35 if cold else .8), foam=.3); self.clips.append(ob)
            if cold: self.floes(reach + 200, lambda x, y, R: all(math.hypot((x - q['at'][0]) / (q['size'][0] / 2 + R + 2), (y - q['at'][1]) / (q['size'][1] / 2 + R + 2)) > 1 for q in self.things if q['what'] != 'model')); self.clips.append(bpy.data.objects['floes'])
        else: self.kind = self.place; ob = self.land(max(6000, reach * 6), 0, road=reach * .8, hills=.7); self.clips.append(ob)

    def surface(self, name, x, y):
        q = self.isles.get(name)
        if not q: return 0.0 if self.wet else float(self.z(x, y))
        a, b, Z = q['grid']; i = np.clip(np.searchsorted(a, x - q['at'][0]) - 1, 0, len(a) - 2); j = np.clip(np.searchsorted(b, y - q['at'][1]) - 1, 0, len(b) - 2); return float(Z[j:j + 2, i:i + 2].max())

    # ------------------------------------------------------------ islands and icebergs in their real size
    def isle_(self, q):
        """the size is the size at the water line: the outline is measured and pulled to it"""
        w, l, high = q['size']; berg = q['what'] == 'iceberg'; sd = self.seed + int(abs(q['at'][0]) + abs(q['at'][1])) % 50; n = 300; u = np.linspace(-1.5, 1.5, n); X, Y = np.meshgrid(u, u); a = np.arctan2(Y, X)
        r = (np.abs(X) ** 2.4 + np.abs(Y) ** 2.4) ** (1 / 2.4) * (1 + .07 * np.sin(a * 3 + sd) + .05 * np.sin(a * 5 + 2) + .13 * fbm(X * 3 + 9, Y * 3, sd + 2))
        rise = (.62 + .7 * (fbm(X * 2.2 + 3, Y * 2.2, sd + 7) + .4) + (.7 * ridge(X * 1.6, Y * 1.6, 5) if berg else .12 * ridge(X * 4, Y * 4, 5))); Z = high * rise * (1 - step(.55 if berg else .72, 1.0, r)) - high * (1.0 if berg else .6) * step(.97, 1.35, r) + high * .04 * fbm(X * 14, Y * 14, 9)
        Z = Z * (high / Z.max()) if Z.max() > 0 else Z; on = Z > 0; ys, xs = np.where(on); sx, sy = (w / (u[xs.max()] - u[xs.min()]), l / (u[ys.max()] - u[ys.min()])); mx, my = (u[xs.max()] + u[xs.min()]) / 2, (u[ys.max()] + u[ys.min()]) / 2; ax, ay = (u - mx) * sx, (u - my) * sy; PX, PY = np.meshgrid(ax, ay)
        for fx, fy, R in q['flat']:      # level ground where something lands or stands
            d = np.hypot(PX + q['at'][0] - fx, PY + q['at'][1] - fy); near = Z[d < R]; k = step(R * 1.5, R * .95, d) * (Z > 0); Z = Z * (1 - k) + k * (float(np.median(near)) if near.size else high * .6)
        thick = q.get('layer') or 1.0; hold = bpy.data.objects.new(q['name'] + '_hold', None); bpy.context.scene.collection.objects.link(hold); hold.location = (*q['at'], 0); keep = r[:-1, :-1] < 1.34; self.isles[q['name']] = dict(q, grid=(ax, ay, Z)); self.roots[q['name']] = hold
        def skin(name, cover, dz, fade=None):
            c0, c1, c2 = (self.col(h) for h in COVER[cover]); m = fbm(PX / 7 + 9, PY / 7, 50)[..., None]; C = c0 * (1 + .8 * m) + (c1 - c0) * step(.02, .2, m); st = step(.17, .23, fbm(PX / 1.6, PY / 1.6, 51, 2))[..., None]; C = C * (1 - .85 * st) + c2 * .85 * st
            if cover == 'ice': cr = step(.80, .94, ridge(PX / 14, PY / 14, 17, 3))[..., None]; C = self.col('#dff0f8') * (1 - .5 * cr) + self.col('#6fbfe0') * .5 * cr
            shore = step(.5, .05, Z)[..., None]; C = C * (1 - .4 * shore) if cover != 'ice' else C * (1 - .5 * shore) + self.col('#63cfe2') * .5 * shore
            m = self.material(name, rough=.4 if cover == 'ice' else .95, bump=.6, scale=30 / max(w, l) if cover == 'ice' else 1.6, spec=.3 if cover == 'ice' else .06)
            if fade: self.alpha_noise(m, fade, .35)
            ob = self.mesh(name, np.stack([PX, PY, Z - dz * (Z > -.2) * step(1.0, .9, r)], -1), self.quads(n, n, keep), C, self.fog(m)); ob.parent = hold; self.clips.append(ob); return ob
        fade = None
        if q.get('dissolve'): a_, b_ = (self.frame(t) for t in q['dissolve']); fade = [(1, 0), (a_, 0), (max(a_ + 2, b_), 1.35)]
        skin('cover', q['cover'], 0, fade)
        if fade or q['cover'] != 'ice': skin('body', 'ice' if q['inside'] == 'ice' else 'rock' if q['inside'] == 'rock' else 'dirt', min(thick, high * .45) * .6)
        if q['cover'] == 'forest':
            P = [self.R['tree'](f'b_{i}', 'conifer' if self.place in ('arctic', 'snow') else k, 31 + i, None, False) for i, k in enumerate(('broad', 'conifer', 'broad'))]; c = 0
            for _ in range(4000):
                if c >= min(260, int(w * l / 22)): break
                x, y = self.rnd.uniform(-.5, .5) * w, self.rnd.uniform(-.5, .5) * l; z = self.surface(q['name'], x + q['at'][0], y + q['at'][1])
                if z < high * .25 or any(math.hypot(x + q['at'][0] - f[0], y + q['at'][1] - f[1]) < f[2] * 1.3 for f in q['flat']) or (self.cut and self.cut['who'] == q['name'] and y < 1.5): continue
                self.R['put'](P[c % 3], 'tree', (x + q['at'][0], y + q['at'][1], z - .1), float(self.rnd.uniform(0, 6.28)), float(self.rnd.uniform(.5, .9))); c += 1
        self.shown(hold, q, sink=high * 1.6 + 1); mid = float(Z[np.argmin(np.abs(ay)), np.argmin(np.abs(ax))]); top = np.unravel_index(np.argmax(Z), Z.shape)
        self.R['follow'][q['name']] = {1: Vector((*q['at'], 0))}; self.R['holds'][q['name']] = {'center': (0, 0, mid), 'top': (float(ax[top[1]]), float(ay[top[0]]), float(Z.max())), 'left': (-w / 2, 0, 0), 'right': (w / 2, 0, 0), 'front': (0, -l / 2, 0), 'back': (0, l / 2, 0), 'waterline': (0, 0, 0), 'surface': (0, 0, mid), 'bottom': (0, 0, -q['depth']), 'inside': (0, 0, -q['depth'] * .5)}

    def shown(self, ob, q, sink=None):
        """appears and disappears: things grow, islands rise"""
        for t, on in q['show']:
            f = self.frame(t); g = int(self.fps * (.9 if sink else .35))
            if sink:
                z = ob.location.z
                for fr, v in (((1, -sink),) if t < 0 else ((max(1, f - 1), -sink if on else 0), (f + g, 0 if on else -sink))): ob.location.z = v; ob.keyframe_insert('location', frame=fr)
                ob.location.z = z
            else:
                for fr, v in (((1, .001),) if t < 0 else (((f, .001), (f + int(g * .7), 1.12), (f + g, 1)) if on else ((f, 1), (f + g, .001)))): ob.scale = (v,) * 3; ob.keyframe_insert('scale', frame=fr)

    # ------------------------------------------------------------ everything else
    def thing(self, q):
        what = q['what']; name = q['name']; w, l, h = q['size']
        if what == 'model': root, new, _ = self.actor(name, self.cast[q['cast']], float(self.cast[q['cast']]['lengthM']))
        if what == 'model' and q.get('plan'):      # a person walks with planted feet, and moves on the words
            p = poses.Person(root, new); plan = sorted((tuple(x) for x in q['plan']), key=lambda x: x[0])
            if p.ok: (p.play_rich if p.rich else p.play)(plan, self.fps, self.n, self.dur, seed=len(self.roots) * 1.0)
        if what != 'model': root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(root); [setattr(x, 'parent', root) for x in getattr(self, 'make_' + what)(q)]
        self.roots[name] = root; path = q['path']; ground = lambda n, x, y: self.surface(n, x, y); fly = q['flies']; turn0 = math.radians(q.get('heading') or 0)
        def ends(s, k): x, y, z = s[k]; return x, y, z + ground(s.get('on' if k == 'from' else 'toOn'), x, y)
        head = lambda s: math.atan2(-(s['to'][0] - s['from'][0]), s['to'][1] - s['from'][1]); start = (q['at'][0], q['at'][1], (q.get('z') or 0) + ground(q.get('on'), *q['at']))
        def at(t):
            pos, h0, pitch, roll = start, head(path[0]) if path and fly else turn0, 0.0, 0.0
            for s in path:
                a, b = ends(s, 'from'), ends(s, 'to'); u = (t - s['t0']) / (s['t1'] - s['t0'])
                if u <= 0: break
                e = min(1, u); hd = head(s) if math.hypot(b[0] - a[0], b[1] - a[1]) > .5 else h0; d = (hd - h0 + math.pi) % (2 * math.pi) - math.pi; h0 = h0 + d * float(step(0, .35, e)) if s is not path[0] or not fly else hd
                if s['do'] == 'land': g = 1 - (1 - min(1, e / .84)) ** 2.3; v = float(step(.18, 1, e)); pitch = -.12 * (1 - step(.3, .6, e)) + .10 * step(.4, .66, e) * (1 - step(.8, 1, e)); pos = (a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, a[2] + (b[2] - a[2]) * v)
                elif s['do'] == 'takeoff': g = max(0, (e - .22) / .78) ** 1.9; v = float(step(0, .8, e)); pitch = -.16 * step(.2, .5, e); pos = (a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, a[2] + (b[2] - a[2]) * v)
                else:
                    g = e if q.get('plan') else float(step(0, 1, e)); pitch = -.12 * math.sin(math.pi * g) if fly else 0; x, y = a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g; z = a[2] + (b[2] - a[2]) * g
                    if not fly and not self.wet and not s.get('on') and not s.get('toOn'): z = ground(None, x, y)
                    pos = (x, y, z)
                pitch = float(pitch)
            high = pos[2] - ground(None, pos[0], pos[1]) > 8 and fly; bob = .35 * math.sin(t * 1.7) if high else 0
            if not fly and self.wet and pos[2] < .5 and what == 'model': bob, roll = .12 * math.sin(t * 1.3), .012 * math.sin(t * .9)
            return pos[0], pos[1], pos[2] + bob, h0, pitch, roll + (.03 * math.sin(t * 1.1) if high else 0)
        moving = bool(path) or fly or what == 'model' and self.wet
        if moving: self.move(root, at, name)
        else: x, y, z, hd, *_ = at(0); root.location = (x, y, z); root.rotation_euler = (0, 0, hd); self.R['follow'][name] = {1: Vector((x, y, z))}; self.R['turns'][name] = {1: hd}
        self.shown(root, q); H = float(root.get('height') or h); self.R['holds'][name] = {**(self.R['holds'].get(name) or {}), **self.box_(w, l, H)}
        if what == 'drill': self.R['holds'][name]['tip'] = (0, 0, 0)
        for d in q['drills']: self.bore(q, root, d)

    @staticmethod
    def box_(w, l, h): return {'center': (0, 0, h / 2), 'top': (0, 0, h), 'left': (-w / 2, 0, h * .4), 'right': (w / 2, 0, h * .4), 'front': (0, l / 2, h * .4), 'back': (0, -l / 2, h * .4), 'bottom': (0, 0, 0)}

    def make_drill(self, q):
        """a small drilling tower"""
        w, _, h = q['size']; b = w * .42; r = h * .012; steel, red = self.col('#c9d0d6'), self.col('#d8432f'); out = [self.tube([(sx * b, sy * b, .1), (sx * b * .16, sy * b * .16, h)], r, red, sides=6) for sx in (-1, 1) for sy in (-1, 1)]
        for i in range(1, 6): k = i / 6; c = b * (1 - .84 * k); out.append(self.tube([(-c, -c, h * k), (c, -c, h * k), (c, c, h * k), (-c, c, h * k)], r * .7, steel, closed=True))
        out += [self.box(-b * 1.25, b * 1.25, -b * 1.25, b * 1.25, 0, h * .03, '#5c646b'), self.box(-b * .2, b * .2, -b * .2, b * .2, h * .97, h * 1.03, '#f2c230'), self.box(b * 1.3, b * 2.1, -b * .5, b * .5, 0, h * .16, '#e0a528')]; return out

    def make_house(self, q):
        w, l, h = q['size']; W = h * .58; V = [(-w / 2 * 1.08, -l / 2 * 1.08, W), (w / 2 * 1.08, -l / 2 * 1.08, W), (w / 2 * 1.08, l / 2 * 1.08, W), (-w / 2 * 1.08, l / 2 * 1.08, W), (-w / 2 * 1.08, 0, h), (w / 2 * 1.08, 0, h)]
        out = [self.box(-w / 2, w / 2, -l / 2, l / 2, 0, W, '#c9503c'), self.mesh('roof', V, [(0, 1, 5, 4), (3, 4, 5, 2), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)], np.repeat(self.col('#3f444b')[None], 6, 0), self.material('roof', .8), smooth=False)]
        return out + [self.box(x - w * .07, x + w * .07, -l / 2 - .04, -l / 2 + .05, W * .4, W * .75, '#dfe9f2', emit=.3) for x in (-w * .3, w * .3)] + [self.box(-w * .08, w * .08, -l / 2 - .04, -l / 2 + .05, 0, W * .72, '#f1ede4')]

    def make_flag(self, q):
        w, _, h = q['size']; X, Z = np.meshgrid(np.linspace(0, w, 24), np.linspace(h * .72, h, 10)); m = self.mesh('cloth', np.stack([X, .12 * w * np.sin(X / w * 7) * X / w, Z], -1), self.quads(10, 24), np.repeat(self.col('#e23b2e')[None], 240, 0), self.material('cloth', .9)); return [self.tube([(0, 0, 0), (0, 0, h * 1.02)], h * .012, self.col('#e8ecef')), m]

    def bore(self, q, root, d):
        """the drill pipe goes down to the depth; its tip can be followed"""
        r = max(.12, q['size'][2] * .02); pipe = self.tube([(0, -.42, 0), (0, -.42, -1)], r, self.col('#eef2f5'), emit=.25, sides=8); tip = self.tube([(0, -.42, 0), (0, -.42, -r * 5)], r * 2.1, self.col('#f2b01e'), emit=.5, sides=8); f0, f1 = self.frame(d['t0']), self.frame(d['t1']); deep = d['depth'] + float(root.location.z)
        for x in (pipe, tip): x.parent = root
        track = self.R['follow'].setdefault(q['name'] + ' tip', {})
        for f in range(1, self.n + 1):
            k = min(1, max(0, (f - f0) / max(1, f1 - f0))) ; k = k * .94 + .06 * k * k; z = max(.02, deep * k); track[f] = root.location + Vector((0, -.42, -z))
            if f in (1, f0) or f0 <= f <= f1 and (f - f0) % 2 == 0 or f == f1: pipe.scale = (1, 1, z); pipe.keyframe_insert('scale', frame=f); tip.location = (0, 0, -z); tip.keyframe_insert('location', frame=f); tip.rotation_euler = (0, 0, f * .9); tip.keyframe_insert('rotation_euler', frame=f)
        self.R['tips'][q['name']] = q['name'] + ' tip'; shots.linear(pipe); shots.linear(tip)

    # ------------------------------------------------------------ cut open
    def open(self):
        """everything in front of the middle of the thing is taken away; behind the cut: its inside, the water and the ground below"""
        c = self.cut; q = self.isles[c['who']]; cx, cy = q['at']; w, l, high = q['size']; D = q['depth']; ax, ay, Z = q['grid']; j = int(np.argmin(np.abs(ay))); top = Z[j]; on = np.where(top > 0)[0]; x0, x1 = ax[on[0]], ax[on[-1]]; hw = (x1 - x0) / 2; xm = (x0 + x1) / 2; berg = q['inside'] == 'ice'; nx, nz = 260, 180
        u = np.linspace(-1, 1, nx); v = np.linspace(0, 1, nz)[:, None]; tz = np.interp(xm + u * hw, ax, top); tz[0] = tz[-1] = 0; thick = min(q.get('layer') or 1, D * .4); floor = -D - .02 * D
        low = floor * (1 - (.30 * np.abs(u) ** 2.4 if berg else 0)) + D * .02 * fbm(u * 5, u * 0, 3); FZ = tz[None] * (1 - v) + low[None] * v; dn = np.clip(-FZ / D, 0, 1); wide = hw * ((1 + .20 * np.sin(np.minimum(1, dn * 1.35) * math.pi) - .10 * dn) if berg else (1 + 1.1 * dn ** .85)); FX = xm + u[None] * wide * (1 + .03 * fbm(dn * 5, u[None] * 0 + (u[None] > 0) * 9, 6)); d = tz[None] - FZ
        if berg: s = step(1, -D * .95, FZ)[..., None]; cr = step(.80, .94, ridge(FX * .11 + FZ * .05, FZ * .10, 17, 3))[..., None]; band = .5 + .5 * np.sin(FZ * 1.1 + 3 * fbm(FX * .06, FZ * .1, 4))[..., None]; C = (self.col('#dff2fa') * (1 - .75 * s) + self.col('#5fb7dc') * .75 * s) * (1 - .12 * band); C = C * (1 - .5 * cr) + self.col('#1f6fa3') * .5 * cr
        else:
            cols = np.array([self.col(h) for h in (('#8a6a4c', '#a7835f', '#75604d', '#94704a', '#5b4d45') if q['inside'] == 'earth' else ('#7c746b', '#5f5a57', '#8a8177', '#4e4a4b', '#6d655f'))]); k = np.clip((d + D * .08 * fbm(FX * .08, FZ * .12, 7)) / (D * .22), 0, 3.99); i = k.astype(int); fr = step(.86, 1, k - i)[..., None]; C = cols[i] * (1 - fr) + cols[np.minimum(i + 1, 4)] * fr; C = C * (.8 + .4 * (fbm(FX * .5, FZ * 2.2, 21) + .5))[..., None]
        hold = self.roots[c['who']]; y = 0.0
        def face(name, X, Y, ZZ, col, emit, rough=.6, fade=None):
            m = self.material(name, rough, bump=.25, scale=.7, emit=emit, spec=.2)
            if fade: self.alpha_noise(m, fade, .35)
            ob = self.mesh(name, np.stack([X, np.full_like(X, Y), ZZ], -1), self.quads(*X.shape), col, m); ob.parent = hold; return ob
        face('inside', FX, y, FZ, C, .30)
        if q['cover'] != 'ice':
            vb = np.linspace(0, 1, 12)[:, None]; tb = thick * np.minimum(1, (1 - np.abs(u) ** 6) + .25); BZ = tz[None] - vb * tb[None]; BX = np.repeat((xm + u * hw)[None], 12, 0); a, b, e = (self.col(h) for h in COVER['dirt' if q['cover'] in ('grass', 'forest') else q['cover']]); n = fbm(BX * .8, BZ * .8, 50)[..., None]; st = step(.15, .2, fbm(BX * 1.7, BZ * 1.9, 33, 2))[..., None]; bc = (a * (1 + n) + (b - a) * step(.05, .2, n)) * (1 - st) + e * st
            face('coverface', BX, y - .05, BZ, bc, .22, .95, [(1, 0), (self.frame(q['dissolve'][0]), 0), (self.frame(q['dissolve'][1]) + 2, 1.35)] if q.get('dissolve') else None)
        far = max(400, w * 14); xs = np.linspace(-1, 1, 240); xs = np.sign(xs) * (.12 * np.abs(xs) + .88 * np.abs(xs) ** 2.2) * far; Dsea = D * (1.0 if self.wet else 0) + .01
        if self.wet:
            bed = -D + .5 * fbm(xs * .07, xs * 0, 6) * 2; k = np.linspace(0, 1, 120)[:, None]; WZ = -.05 + k * (bed[None] + .05); WX = np.repeat(xs[None], 120, 0); dd = -WZ / D; s = (1 - np.exp(-dd * 2.2))[..., None]; wc = self.col('#3fa9c4') * (1 - s) + self.col('#0a3f66') * s; rays = np.clip(fbm((WX + dd * 9) * .16, WX * 0, 5) * 1.4, 0, 1) * np.exp(-dd * 2.4); face('water', WX, .12, WZ, wc + rays[..., None] * .35, .5, .3); line = self.tube(np.stack([xs, np.full(240, -.02), np.full(240, .0)], -1), max(.05, w * .003), self.col('#dff6ff'), emit=.8); line.parent = hold; self.edge = line
        else: bed = np.array([self.surface(None, cx + x, cy) for x in xs])
        G = np.linspace(0, 1, 120)[:, None] ** 1.5; GZ = bed[None] - G * D * 12; GX = np.repeat(xs[None], 120, 0); gd = bed[None] - GZ; mud, rock = self.col('#86755c'), self.col('#6b655f'); kk = step(D * .10, D * .16, gd + D * .05 * fbm(GX * .1, GX * 0, 5))[..., None]; jn = step(.86, .95, ridge(GX * .08, GZ * .13, 13, 3))[..., None]; gc = mud * (.8 + fbm(GX * .8, GZ * 1.2, 33)[..., None]) * (1 - kk) + rock * (.75 + .5 * fbm(GX * .3, GZ * .3, 21)[..., None]) * (1 - .4 * jn) * kk; face('groundface', GX, .10, GZ, gc, .34, .95)
        # the sheet that takes the front away
        val = bpy.data.objects.new('cutplane', None); bpy.context.scene.collection.objects.link(val); off, near = -99999.0, cy - max(w, l) * 5; f0, f1 = self.frame(c['t0']), self.frame(c['t1']); K = [(1, off), (max(2, f0 - 1), off), (max(3, f0), near)] + [(max(4, round(f0 + (f1 - f0) * i / 12)), near + (cy - near) * float(1 - (1 - i / 12) ** 2.4)) for i in range(1, 13)]
        if c.get('close'): g0 = self.frame(c['close']); K += [(g0, cy), (g0 + int(self.fps * .3), near), (g0 + int(self.fps * .3) + 1, off)]
        done = set()
        for ob in self.clips:
            for s in ob.material_slots:
                if s.material and s.material.name not in done: done.add(s.material.name); self.clip(s.material, K)
        for nm in ('water', 'groundface', 'inside', 'coverface'):      # they are there from the first moment of the cut on: before that nobody can see them, and nothing shines through
            ob = bpy.data.objects.get(nm)
            for x in ([ob] if ob else []) + ([self.edge] if nm == 'water' and self.wet else []):
                last = self.frame(c['close']) + int(self.fps * .3) + 1 if c.get('close') else None
                for f, h in ((1, f0 > 2), (max(2, f0), False)) + (((last, True),) if last else ()): x.hide_render = h; x.keyframe_insert('hide_render', frame=f)

    def clip(self, m, K):
        t = m.node_tree; N, L = t.nodes.new, t.links.new; out = next(q for q in t.nodes if q.type == 'OUTPUT_MATERIAL'); src = out.inputs[0].links[0].from_socket; g = N('ShaderNodeNewGeometry'); p = N('ShaderNodeSeparateXYZ'); L(g.outputs['Position'], p.inputs[0]); v = N('ShaderNodeValue')
        for f, y in K: v.outputs[0].default_value = y; v.outputs[0].keyframe_insert('default_value', frame=f)
        c = N('ShaderNodeMath'); c.operation = 'GREATER_THAN'; L(p.outputs[1], c.inputs[0]); L(v.outputs[0], c.inputs[1]); tr, mx = N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'); L(c.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(src, mx.inputs[2]); L(mx.outputs[0], out.inputs[0]); shots.linear(t); bpy.context.scene.cycles.transparent_max_bounces = 14

    # ------------------------------------------------------------ a sheet of light runs over it
    def scanner(self, q, s):
        """from left to right; behind the sheet a glowing net stays for a moment"""
        root = self.roots[q['name']]; bpy.context.view_layer.update(); obs = [x for x in root.children_recursive if x.type == 'MESH' and not x.hide_render]; c = self.col(s['color']); w, l, h = q['size']; f = self.R['follow'][q['name']]; at = f.get(self.frame(s['t0'])) or f[min(f)]; W = max(w, l) * .62 if q['what'] == 'model' else w * .56; Lh = max(w, l) * .62 if q['what'] == 'model' else l * .56; H = h * 1.5 + 1
        f0, f1 = self.frame(s['t0']), self.frame(s['t1']); X0, X1 = at.x - W, at.x + W; g = max(w, l) / 26; end = f1 + int(self.fps * .8)
        for m in {k.material for x in obs for k in x.material_slots if k.material}:
            t = m.node_tree; N, L = t.nodes.new, t.links.new; out = next(z for z in t.nodes if z.type == 'OUTPUT_MATERIAL'); src = out.inputs[0].links[0].from_socket; geo = N('ShaderNodeNewGeometry'); p = N('ShaderNodeSeparateXYZ'); L(geo.outputs['Position'], p.inputs[0]); v = N('ShaderNodeValue'); a = N('ShaderNodeValue')
            for fr, y in ((max(1, f0 - 1), X0 - W), (f0, X0), (f1, X1), (end, X1 + W)): v.outputs[0].default_value = y; v.outputs[0].keyframe_insert('default_value', frame=fr)
            for fr, y in ((1, 0), (max(2, f0), 1), (f1, 1), (end, 0)): a.outputs[0].default_value = y; a.outputs[0].keyframe_insert('default_value', frame=fr)
            def ma(op, x, y=0.0):
                k = N('ShaderNodeMath'); k.operation = op
                for i, z in enumerate((x, y)): (setattr(k.inputs[i], 'default_value', float(z)) if isinstance(z, (int, float)) else L(z, k.inputs[i]))
                return k.outputs[0]
            back = ma('SUBTRACT', v.outputs[0], p.outputs[0]); band = ma('POWER', 2.718, ma('MULTIPLY', ma('ABSOLUTE', back), -1 / (W * .03))); line = None
            for i in (0, 1): e = ma('GREATER_THAN', ma('ABSOLUTE', ma('SUBTRACT', ma('FRACT', ma('DIVIDE', p.outputs[i], g)), .5)), .455); line = e if line is None else ma('MAXIMUM', line, e)
            net = ma('MULTIPLY', ma('MULTIPLY', line, ma('GREATER_THAN', back, 0)), ma('POWER', 2.718, ma('MULTIPLY', back, -.9 / W))); em = N('ShaderNodeEmission'); em.inputs[0].default_value = (*c, 1); L(ma('MULTIPLY', a.outputs[0], ma('ADD', ma('MULTIPLY', band, 4), ma('MULTIPLY', net, 1.6))), em.inputs[1]); ad = N('ShaderNodeAddShader'); L(src, ad.inputs[0]); L(em.outputs[0], ad.inputs[1]); L(ad.outputs[0], out.inputs[0]); shots.linear(t)
        m = bpy.data.materials.new('sheet'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes.new, t.links.new; e, tr, mx = N('ShaderNodeEmission'), N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'); e.inputs[0].default_value = (*c, 1); e.inputs[1].default_value = 1.2; mx.inputs[0].default_value = .16; L(tr.outputs[0], mx.inputs[1]); L(e.outputs[0], mx.inputs[2]); L(mx.outputs[0], t.nodes['Material Output'].inputs[0])
        V = [(0, -Lh, -.2), (0, Lh, -.2), (0, Lh, H), (0, -Lh, H)]; sheet = self.mesh('sheet', V, [(0, 1, 2, 3)], np.ones((4, 3)), m, smooth=False); rim = self.tube(V, max(w, l) * .004, c, closed=True, emit=4); rim.parent = sheet; sheet.visible_shadow = rim.visible_shadow = False
        for fr, x in ((f0, X0), (f1, X1)): sheet.location = (x, at.y, at.z); sheet.keyframe_insert('location', frame=fr)
        for x in (sheet, rim):
            for fr, hid in ((1, f0 > 1), (max(2, f0), False), (f1 + 1, True)): x.hide_render = hid; x.keyframe_insert('hide_render', frame=fr)
        shots.linear(sheet)
