"""Light forests: a tree that is never near the camera becomes a flat picture of the same tree, which turns to the camera. The pictures are taken
when the scene starts, in its own light (sun, sky), from the side the camera sees it; near trees stay as they are. The shadow comes from a
light version of the tree that only the sun sees. Used when the scene says "trees": "flat" (render3d.py)."""
import math, os, tempfile, time
import bpy, numpy as np
from mathutils import Vector

FAR, WIDE, PX, TURNS, BINS, FEW = 45.0, 60.0, 320, 2, 8, 50      # metres from which a tree is flat; most degrees the view of it may turn; height of a picture; turned copies of each tree; view directions; fewer trees than this are not worth the pictures


def core(m):
    """the shader of the plant itself, in front of fog, haze and fading -> (the links that lead away from it, its socket)"""
    s = next(n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0]
    while True:
        k = s.links[0]; n = k.from_node
        if n.type != 'MIX_SHADER' or not all(i.is_linked for i in n.inputs[1:3]): return k
        a, b = (i.links[0].from_node.type for i in n.inputs[1:3])
        if b == 'EMISSION' or b == 'BSDF_TRANSPARENT': s = n.inputs[1]
        elif a == 'BSDF_TRANSPARENT' or a == 'EMISSION': s = n.inputs[2]
        else: return k


def bare(m, done={}):
    """the same material without fog and haze, in its middle colour"""
    if m.name not in done: c = m.copy(); k = core(c).from_socket; c.node_tree.links.new(k, next(n for n in c.node_tree.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0]); v = c.node_tree.nodes.new('ShaderNodeValue'); v.outputs[0].default_value = .5; [c.node_tree.links.new(v.outputs[0], l.to_socket) for n in c.node_tree.nodes if n.type == 'OBJECT_INFO' for l in list(n.outputs['Random'].links)]; done[m.name] = c
    return done[m.name]


def thin(me, keep=8):
    """what throws the shadow: the wood, and one leaf of eight, as large as the eight"""
    n = len(me.vertices); v = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3); V, F, k = [], [], 0; leaves = [p for p in me.polygons if p.material_index == 1]; step = keep if len(leaves) > 4000 else 1
    for p in [p for p in me.polygons if p.material_index == 0] + leaves[::step]:
        q = v[list(p.vertices)]; c = q.mean(0); V.append(c + (q - c) * (math.sqrt(step) * .9 if p.material_index else 1)); F.append(tuple(range(k, k + len(q)))); k += len(q)
    out = bpy.data.meshes.new('shade'); out.from_pydata(np.concatenate(V).tolist(), [], F); return out


def clean(path):
    """takes the lost (black) points out of a picture and loads it"""
    im = bpy.data.images.load(path); w, h = im.size; p = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(p); p = np.nan_to_num(p).reshape(h, w, 4); near = np.stack([np.roll(p, (y, x), (0, 1)) for y in (-1, 0, 1) for x in (-1, 0, 1) if x or y]); mid = np.median(near[..., :3] / np.maximum(near[..., 3:], 1e-3), 0); own = p[..., :3].sum(-1) / np.maximum(p[..., 3], 1e-3)
    bad = (p[..., 3] > .05) & (own < .3 * mid.sum(-1)); p[bad, :3] = mid[bad] * p[bad, 3:]; im.pixels.foreach_set(p.ravel()); im.update(); im.pack(); return im


def flatten(sc, protos, cams, lists=(), ground=(.10, .14, .05), far=FAR, log=print):
    """protos = {mesh name: plant}, cams = (camera matrix, angle) of every picture, lists = [(socket, ...)] that the render loop changes: the copies are added to them"""
    todo, unseen = {}, []; cams = cams[::max(1, len(cams) // 24)]; C = np.array([c[0].translation[:] for c in cams]); M = np.array([np.array(c[0].inverted()) for c in cams]); wide = np.array([math.tan(c[1] / 2) for c in cams])
    for o in [o for o in sc.objects if o.type == 'MESH' and o.data.name in protos and not o.hide_render]:
        d = np.array(o.location) - C; n = np.linalg.norm(d, axis=1)
        if n.min() < far: continue
        q = (M[:, :3, :3] @ (np.array(o.location) + (0, 0, 5)) + M[:, :3, 3]); see = (q[:, 2] < 0) & (np.abs(q[:, :2]).max(1) < -q[:, 2] * wide * max(1, sc.render.resolution_x / sc.render.resolution_y) * 1.15 + 25)
        if not see.any(): unseen.append(o); continue
        d, n = d[see], n[see]; az = np.unwrap(np.arctan2(d[:, 0], d[:, 1])); el = np.degrees(np.arcsin(np.clip(-d[:, 2] / n, -1, 1)))
        if math.degrees(az.max() - az.min()) > WIDE or el.max() > 50: continue
        b = int(round(az.mean() / (2 * math.pi / BINS))) % BINS; todo.setdefault(b, []).append((o, float(np.clip(np.median(el), 0, 45))))
    if sum(map(len, todo.values())) < FEW: todo = {}
    if not todo and not unseen: return 0
    names = sorted({o.data.name for o in [*unseen, *(o for l in todo.values() for o, _ in l)]}); pts = {}
    for n in names: v = np.empty(len(bpy.data.meshes[n].vertices) * 3, np.float32); bpy.data.meshes[n].vertices.foreach_get('co', v); pts[n] = v.reshape(-1, 3)
    shade = {n: thin(bpy.data.meshes[n]) for n in names}; dark = bpy.data.materials.new('shade'); [m.materials.append(dark) for m in shade.values()]
    def hide(o): o.data = shade[o.data.name]; o.visible_camera = o.visible_diffuse = o.visible_glossy = o.visible_transmission = False
    for o in unseen: hide(o)      # behind the camera all the time: only the shadow counts
    if not todo: return 0
    bake = bpy.data.scenes.new('trees'); r, cy = bake.render, bake.cycles; r.engine = 'CYCLES'; cy.device = 'CPU'; cy.samples = 12; cy.use_denoising = False; cy.max_bounces = 3; cy.diffuse_bounces = 1; cy.transmission_bounces = 1; cy.seed = 3; r.film_transparent = True; r.threads_mode, r.threads = sc.render.threads_mode, sc.render.threads
    bake.world = sc.world; [bake.collection.objects.link(o) for o in sc.objects if o.type == 'LIGHT']; bake.view_settings.view_transform = sc.view_settings.view_transform
    s = r.image_settings; s.file_format = 'OPEN_EXR'; s.color_mode = 'RGBA'; s.color_depth = '16'; cam = bpy.data.objects.new('treecam', bpy.data.cameras.new('treecam')); bake.collection.objects.link(cam); bake.camera = cam; cam.data.type = 'ORTHO'; cam.data.clip_end = 1e5
    gm = bpy.data.materials.new('treeground'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*ground, 1); gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1
    gd = bpy.data.meshes.new('treeground'); gd.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)]); gd.materials.append(gm); copies, made = {}, []
    for n in names: me = bpy.data.meshes[n].copy(); [me.materials.__setitem__(i, bare(m)) for i, m in enumerate(me.materials)]; copies[n] = me
    top = max(p[:, 2].max() for p in pts.values()); count = 0; turn = lambda o: int(o.rotation_euler.z * 1e3) % TURNS; cells = sorted({(o.data.name, turn(o)) for l in todo.values() for o, _ in l}); tmp = tempfile.mkdtemp(); r.use_persistent_data = True; stand = []
    for n, k in cells:
        stand.append([bpy.data.objects.new('bake', me) for me in (copies[n], gd)]); [bake.collection.objects.link(o) for o in stand[-1]]; stand[-1][1].visible_camera = False
    for b, l in sorted(todo.items()):
        e = math.radians(float(np.median([q for _, q in l]))); a = b * 2 * math.pi / BINS; ahead = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), -math.sin(e))); right = Vector((math.cos(a), -math.sin(a), 0)); up = right.cross(ahead); box = {}; x0 = 0.0
        for i, (n, k) in enumerate(cells):
            w = k * 2.4 + .3; c, d = math.cos(w), math.sin(w); P = pts[n]; X = (c * P[:, 0] - d * P[:, 1]) * right.x + (d * P[:, 0] + c * P[:, 1]) * right.y; Y = (c * P[:, 0] - d * P[:, 1]) * up.x + (d * P[:, 0] + c * P[:, 1]) * up.y + P[:, 2] * up.z
            box[n, k] = (x0, X.min() - .1, X.max() + .1, Y.min() - .1, Y.max() + .1); foot = x0 - X.min() + .1; at = right * foot + ahead * (300.0 * i); x0 += X.max() - X.min() + .2
            stand[i][0].location = stand[i][1].location = at; stand[i][0].rotation_euler = (0, 0, w)
        lo, hi = min(q[3] for q in box.values()), max(q[4] for q in box.values()); ppm = PX / top; W, H = math.ceil(x0 * ppm), math.ceil((hi - lo) * ppm); r.resolution_x, r.resolution_y = W, H; cam.data.ortho_scale = max(W, H) / ppm; mid = right * (W / ppm / 2) + up * (lo + H / ppm / 2); cam.location = mid - ahead * 500; cam.rotation_euler = ahead.to_track_quat('-Z', 'Y').to_euler()
        t0 = time.time(); r.filepath = os.path.join(tmp, f'{b}.exr'); bpy.ops.render.render(write_still=True, scene=bake.name); log(f'flat trees: side {b}, {W}x{H}, {time.time() - t0:.1f}s'); im = clean(r.filepath); mats, card = {}, {}
        for n, k in cells:      # the card stands upright: seen from above it has to be higher than it looks
            f, xa, xb, ya, yb = box[n, k]; me = bpy.data.meshes.new('flat'); z = lambda y: y / math.cos(e); me.from_pydata([(xa, 0, z(ya)), (xb, 0, z(ya)), (xb, 0, z(yb)), (xa, 0, z(yb))], [], [(0, 1, 2, 3)]); uv = me.uv_layers.new(name='uv'); u0, u1, v0, v1 = f * ppm / W, (f + xb - xa) * ppm / W, (ya - lo) * ppm / H, (yb - lo) * ppm / H
            for q, c in zip(uv.data, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))): q.uv = c
            src = bpy.data.meshes[n].materials[1]
            if src.name not in mats: mats[src.name] = picture(src, im, lists)
            me.materials.append(mats[src.name]); card[n, k] = me
        for o, _ in l:
            n = o.data.name; c = bpy.data.objects.new('flat', card[n, turn(o)]); c.location = o.location; c.scale = o.scale; sc.collection.objects.link(c); t = c.constraints.new('LOCKED_TRACK'); t.target = sc.camera; t.track_axis = 'TRACK_NEGATIVE_Y'; t.lock_axis = 'LOCK_Z'
            c.visible_shadow = c.visible_diffuse = c.visible_transmission = False; hide(o); count += 1
    for o in [o for o in bake.objects if o.type != 'LIGHT']: bpy.data.objects.remove(o)
    bpy.data.scenes.remove(bake); sc.cycles.transparent_max_bounces = max(32, sc.cycles.transparent_max_bounces); return count


def picture(src, im, lists):
    """a copy of the plant's material that shows its picture; fog, haze and fading behind it stay"""
    m = src.copy(); t = m.node_tree; N, L = t.nodes.new, t.links.new; k = core(m); to = k.to_socket; x = N('ShaderNodeTexImage'); x.image = im; x.extension = 'CLIP'; u = N('ShaderNodeUVMap'); u.uv_map = 'uv'; L(u.outputs[0], x.inputs[0])
    o, r, e, tr, mx = N('ShaderNodeObjectInfo'), N('ShaderNodeMapRange'), N('ShaderNodeEmission'), N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'); r.inputs[3].default_value, r.inputs[4].default_value = .8, 1.2; L(o.outputs['Random'], r.inputs[0]); L(x.outputs[0], e.inputs[0]); L(r.outputs[0], e.inputs[1]); L(x.outputs[1], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(e.outputs[0], mx.inputs[2])
    # fog lies only on the tree, not on the clear part around it
    cut, clear = N('ShaderNodeMixShader'), N('ShaderNodeBsdfTransparent'); out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0]; last = out.links[0].from_socket
    if to == out: L(mx.outputs[0], out)
    else: L(e.outputs[0], to); L(x.outputs[1], cut.inputs[0]); L(clear.outputs[0], cut.inputs[1]); L(last, cut.inputs[2]); L(cut.outputs[0], out)
    for l in lists:
        for q in list(l):
            if any(getattr(s, 'id_data', None) == src.node_tree for s in q): l.append(tuple(t.nodes[s.node.name].inputs[[i.identifier for i in s.node.inputs].index(s.identifier)] if isinstance(s, bpy.types.NodeSocket) else t.nodes[s.name] if isinstance(s, bpy.types.Node) else s for s in q))
    return m
