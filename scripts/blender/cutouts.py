"""Ready people: every move of a person from 16 sides and two camera heights, see-through, with a soft shadow on the ground.
  python3 scripts/blender/cutouts.py person.glb outdir [--moves walk,run] [--cams 10,50] [--samples 6] [--frames 0,5]
One picture holds all 16 sides beside each other (copies of one body under a flat camera look exactly like 16 single pictures, and take a third of the
time). The shadow is worked out from the body, not rendered: a shadow catcher took nine tenths of the time and left noise that does not pack well.
Writes outdir/<move>-<camera>/f0000.png, s0000.npy (shadows, a quarter of the size) and plan.json; scripts/dev/pack-cutouts.py puts them together.
Finished pictures are kept: start it again after a stop."""
import argparse, json, math, os, sys, time
import bpy, numpy as np
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import poses

FPS, SIDES, ROWS, PX, TALL = 30, 16, 4, 700, 1.75      # PX = pixels of a standing person, seen level
VOICE = [.08, [abs(math.sin(i * .68)) * (.7 + .3 * math.sin(i * .25)) for i in range(120)]]
# second the move starts at, its way in (played once), its loop, metres per second, how long the end of the loop goes over into its beginning
MOVES = {'walk': (0, 0, 1 / .95, 1.4, 0), 'run': (0, 0, 1 / 1.45, 3.9, 0), 'idle': (0, 0, 3.9, 0, .6), 'talk': (0, 0, 4, 0, .4), 'point': (.15, .45, 2, 0, .4), 'wave': (.15, .45, 2 * 2 * math.pi / 7.5, 0, .3), 'shocked': (.1, .3, 2, 0, .3), 'fall': (0, 0, 2.2, 0, .5)}
SUN, GROUND, DIV = (40, 54), (3.6, 3.0), 4      # where the light comes from (left of the camera, height); metres of the shadow picture: width, depth; its pixels are this much coarser


def sun():
    z, e = (math.radians(x) for x in SUN); return Vector((-math.sin(z) * math.cos(e), -math.cos(z) * math.cos(e), math.sin(e)))


class Shade:
    """soft shadows of a body on flat ground, from points spread evenly over its skin: sharp at the feet, softer the higher the part that throws it"""
    def __init__(self, body, n=60000):
        dg = bpy.context.evaluated_depsgraph_get(); self.body = body; self.pick = []; area = []
        for o in body:
            me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); t = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', t); t = t.reshape(-1, 3); v = self.points(o, me); area.append(np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1)); self.pick.append(t)
        rnd = np.random.default_rng(1); full = sum(a.sum() for a in area)
        for k, (t, a) in enumerate(zip(self.pick, area)):
            m = max(1, int(n * a.sum() / full)); q = rnd.choice(len(t), m, p=a / a.sum()); u, v = rnd.random((2, m)); f = u + v > 1; u[f], v[f] = 1 - u[f], 1 - v[f]; self.pick[k] = (t[q], np.stack([1 - u - v, u, v], 1)[..., None])

    @staticmethod
    def points(o, me): v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); M = np.array(o.matrix_world); return v.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]

    def skin(self):
        dg = bpy.context.evaluated_depsgraph_get(); out = []
        for o, (t, w) in zip(self.body, self.pick): e = o.evaluated_get(dg); out.append((self.points(e, e.to_mesh())[t] * w).sum(1)); e.to_mesh_clear()
        return np.concatenate(out) - (0, 500, 0)

    def draw(self, cam, ppm, strong=.52):
        """-> (sides, h, w) darkness 0..1, and where the middle of the feet is on it"""
        P = self.skin(); L = sun(); s = ppm / DIV; se = math.sin(math.radians(cam)); w, over, h = round(GROUND[0] * s / 2) * 2, round(1.9 * se * s), round(GROUND[1] * se * s / 2) * 2 + 16; out = []; z = np.maximum(P[:, 2], 0); fx, fy = (np.fft.fftfreq(n) for n in (w * 2, h * 2)); blur = lambda m, g: np.fft.irfft2(np.fft.rfft2(m, (h * 2, w * 2)) * np.exp(-2 * (math.pi * g) ** 2 * ((fy[:, None] * se) ** 2 + fx[None, :w + 1] ** 2)), (h * 2, w * 2))[:h, :w]
        per = len(P) / (1.9 * s * s)      # points on one pixel of skin
        for i in range(SIDES):
            a = math.pi + i * 2 * math.pi / SIDES; c, d = math.cos(a), math.sin(a); X, Y = c * P[:, 0] - d * P[:, 1], d * P[:, 0] + c * P[:, 1]; dark = np.zeros((h, w))
            for lo, hi, soft, k, slant in ((0, .12, .018, .55, 0), (0, .42, .022, strong, 1), (.30, .92, .05, strong, 1), (.68, 1.42, .08, strong, 1), (1.12, 3, .11, strong, 1)):
                q = (z >= lo) & (z < hi); x = X[q] - slant * L.x / L.z * z[q]; y = Y[q] - slant * L.y / L.z * z[q]; n, *_ = np.histogram2d(over - y * s * se, x * s + w / 2, (h, w), ((0, h), (0, w))); dark = np.maximum(dark, np.clip(blur(1 - np.exp(-1.6 * n * se / per), soft * s), 0, 1) * k)
            out.append(dark)
        return (np.stack(out) * 255 + .5).astype(np.uint8), (w / 2, over)


def plan(move, rate):
    """-> pictures of the way in, pictures of the loop, pictures a second"""
    _, way, loop, _, _ = MOVES[move]; n = max(8, round(loop / rate * FPS)); return round(way * FPS), n, n / (loop / rate)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('glb'); ap.add_argument('out'); ap.add_argument('--moves', default=','.join(MOVES)); ap.add_argument('--cams', default='10,50'); ap.add_argument('--samples', type=int, default=6); ap.add_argument('--frames', default=''); ap.add_argument('--threads', type=int, default=0); a = ap.parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.fps = FPS; bpy.ops.import_scene.gltf(filepath=a.glb); objs = list(bpy.data.objects); arm = next(o for o in objs if o.type == 'ARMATURE')
    root = bpy.data.objects.new('root', None); turn = bpy.data.objects.new('turn', None); [sc.collection.objects.link(o) for o in (root, turn)]; turn.parent = root; turn.rotation_euler = (0, 0, math.pi)
    for o in objs:
        if o.parent is None and not o.name.startswith('Icosphere'): o.parent = turn
    for o in objs:
        if o.name.startswith('Icosphere'): o.hide_render = True
    bpy.context.view_layer.update(); body = [o for o in objs if o.type == 'MESH' and not o.hide_render]; tall = max((o.matrix_world @ Vector(c)).z for o in body for c in o.bound_box)
    who = poses.Person(root, objs); assert who.rich, 'no body with fingers'
    # the 16 copies: one collection, put 16 times beside each other, each turned a bit further. Side 0 looks at the camera, side 4 to the right, 8 away, 12 to the left
    body_c = bpy.data.collections.new('body'); sc.collection.children.link(body_c)
    for o in [root, turn, *objs]:
        for c in list(o.users_collection): c.objects.unlink(o)
        body_c.objects.link(o)
    lc = bpy.context.view_layer.layer_collection.children['body']; lc.exclude = False; root.location = (0, 500, 0)      # the real one stands far outside the picture
    body_c.instance_offset = (0, 500, 0); copies = []
    for i in range(SIDES): e = bpy.data.objects.new(f'side{i}', None); e.instance_type = 'COLLECTION'; e.instance_collection = body_c; e.rotation_euler = (0, 0, math.pi + i * 2 * math.pi / SIDES); sc.collection.objects.link(e); copies.append(e)
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.2; l.angle = math.radians(9); l.color = (1, .96, .9); o = bpy.data.objects.new('sun', l); o.rotation_euler = sun().to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(o)
    w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.72, .82, 1, 1); bg.inputs[1].default_value = .95
    r = sc.render; r.engine = 'CYCLES'; cy = sc.cycles; cy.device = 'CPU'; cy.samples = a.samples; cy.use_adaptive_sampling = False; cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.denoising_quality = 'BALANCED'; cy.denoising_prefilter = 'FAST'; cy.max_bounces = 2; cy.diffuse_bounces = 1; cy.glossy_bounces = 1; cy.transparent_max_bounces = 4; cy.caustics_reflective = cy.caustics_refractive = False; cy.seed = 7
    if a.threads: r.threads_mode = 'FIXED'; r.threads = a.threads
    r.use_persistent_data = True; r.film_transparent = True; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'; r.image_settings.compression = 15; sc.view_settings.view_transform = 'Khronos PBR Neutral'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.clip_end = 400; only = [int(x) for x in a.frames.split(',')] if a.frames else None; shade = None
    T0 = time.time(); say = lambda *m: print(f'[{time.time() - T0:.1f}s]', *m, flush=True)
    for move in a.moves.split(','):
        start, way, loop, v, over = MOVES[move]; rate = who.rate(move, v); pre, n, fps = plan(move, rate); fade = round(over * fps); s0 = round(start * fps); total = pre + n
        who.arm.animation_data_clear(); [o.data.shape_keys.animation_data_clear() for o in body if o.data.shape_keys]
        end = s0 + total + fade + 2; who.play_rich([(0, move)], fps, end, 99, v=v, seed=0, speech=VOICE if move == 'talk' else None)
        if move == 'talk': poses.mouth(who, VOICE, fps, end)
        keys = [k for o in body if o.data.shape_keys for k in o.data.shape_keys.key_blocks[1:]]; got = {}
        for f in range(s0 + 1, end): sc.frame_set(f); got[f - s0 - 1] = ({b.name: (b.rotation_quaternion.copy(), b.location.copy()) for b in arm.pose.bones}, [k.value for k in keys])
        who.arm.animation_data_clear(); [o.data.shape_keys.animation_data_clear() for o in body if o.data.shape_keys]
        def put(i):
            """picture i: the way in, then the loop, whose beginning comes out of its end"""
            B, K = got[i]; j = i - pre
            if 0 <= j < fade: B2, K2 = got[i + n]; e = poses._e(j / fade); B = {k: (B2[k][0].slerp(B[k][0], e), B2[k][1].lerp(B[k][1], e)) for k in B}; K = [x + (y - x) * e for x, y in zip(K2, K)]
            for b in arm.pose.bones: b.rotation_quaternion, b.location = B[b.name]
            for k, x in zip(keys, K): k.value = x
        shade = shade or Shade(body); cloud = []
        for i in range(total): put(i); bpy.context.view_layer.update(); cloud.append(shade.skin()[::3])
        say(move, 'moves ready')
        for cm in (int(x) for x in a.cams.split(',')):
            e = math.radians(cm); out = os.path.join(a.out, f'{move}-{cm}'); os.makedirs(out, exist_ok=True); ppm = PX / TALL; lo, hi = np.full(2, 9.0), np.full(2, -9.0)
            for P in cloud:      # the smallest picture that holds every side at every moment
                for i in range(SIDES): z = math.pi + i * 2 * math.pi / SIDES; c, d = math.cos(z), math.sin(z); x = c * P[:, 0] - d * P[:, 1]; y = (d * P[:, 0] + c * P[:, 1]) * math.sin(e) + P[:, 2] * math.cos(e); lo = np.minimum(lo, (x.min(), y.min())); hi = np.maximum(hi, (x.max(), y.max()))
            half = max(-lo[0], hi[0]) + .02; W, H = math.ceil(half * ppm) * 2, math.ceil((hi[1] - lo[1] + .04) * ppm / 2) * 2; r.resolution_x, r.resolution_y = W * SIDES // ROWS, H * ROWS; cam.data.ortho_scale = max(r.resolution_x, r.resolution_y) / ppm
            up = (hi[1] + lo[1]) / 2; ahead = Vector((0, math.cos(e), -math.sin(e))); above = Vector((0, math.sin(e), math.cos(e))); cam.location = above * up - ahead * 100; cam.rotation_euler = ahead.to_track_quat('-Z', 'Y').to_euler(); per = SIDES // ROWS
            for i, c in enumerate(copies): c.location = Vector(((i % per - (per - 1) / 2) * W / ppm, 0, 0)) + above * (((ROWS - 1) / 2 - i // per) * H / ppm)
            json.dump({'move': move, 'cam': cm, 'pre': pre, 'loop': n, 'fps': fps, 'cell': [W, H], 'foot': [W / 2, H / 2 + up * ppm], 'shadowFoot': shade.draw(cm, ppm)[1], 'ppm': ppm, 'tall': tall, 'metresPerLoop': v * n / fps, 'sides': SIDES, 'rows': ROWS, 'shadow': DIV}, open(os.path.join(out, 'plan.json'), 'w'))
            for i in only or range(total):
                f = os.path.join(out, f'f{i:04d}.png')
                if os.path.exists(f): continue
                t = time.time(); put(i); bpy.context.view_layer.update()
                if move != 'fall': np.save(os.path.join(out, f's{i:04d}.npy'), shade.draw(cm, ppm)[0])
                t1 = time.time(); r.filepath = f[:-4] + '.part.png'; bpy.ops.render.render(write_still=True); os.replace(r.filepath, f); print(f'FRAME {move}-{cm} {i + 1}/{total} {t1 - t:.1f} + {time.time() - t1:.1f}s', flush=True)


main()
