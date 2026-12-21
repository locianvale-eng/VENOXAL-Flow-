"""Builds a detailed, rigged human character with bpy (original, CC0): examples/assets/character.glb
  - smooth skinned body (Skin modifier + subdivision, automatic weights), face (eyes, brows, nose, mouth, ears), hair, hands with
    thumb, jacket with collar / zip / pockets / cuffs, belt, trousers with cuffs, boots with soles, backpack
  - Mixamo bone names (mixamorig:*) so scripts/blender/render3d.py (and any Mixamo animation) drives it
  - actions "Walk" (in place, 1.0 s, 1.2 m/s, planted feet via analytic leg IK, heel strike -> flat -> toe-off, pelvis yaw/roll,
    weight shift, counter-rotating shoulders, elbow-bent arm swing, head stays level) and "Idle" (breathing, weight shift, look around)
Run: BLENDER_PYTHON=... $BLENDER_PYTHON scripts/dev/make-character-glb.py [out.glb]
"""
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Matrix
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else (sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith('.glb') else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../examples/assets/character.glb'))
FPS = 30; T = 1.0; NF = int(T * FPS); V = 1.2; DUTY = 0.6; LIFT = 0.11
ANK = 0.085; THIGH = 0.46; SHIN = 0.46; HIP_Z = ANK + THIGH + SHIN; HIPX = 0.095; FOOT_L = 0.27
UP = HIP_Z - 0.80          # upper-body z values below are written for a 0.80 m hip and shifted by UP
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene

def mat(name, col, rough=0.7, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = col; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; return m
M = {k: mat(k, c, r, mt) for k, (c, r, mt) in {
    'skin': ((0.56, 0.35, 0.26, 1), 0.6, 0), 'jacket': ((0.10, 0.27, 0.30, 1), 0.75, 0), 'trousers': ((0.16, 0.17, 0.21, 1), 0.85, 0),
    'boot': ((0.22, 0.14, 0.09, 1), 0.6, 0), 'sole': ((0.05, 0.05, 0.05, 1), 0.9, 0), 'hair': ((0.07, 0.045, 0.03, 1), 0.5, 0),
    'white': ((0.92, 0.92, 0.9, 1), 0.3, 0), 'iris': ((0.18, 0.1, 0.05, 1), 0.2, 0), 'pack': ((0.75, 0.38, 0.12, 1), 0.8, 0),
    'strap': ((0.08, 0.08, 0.08, 1), 0.9, 0), 'metal': ((0.7, 0.7, 0.72, 1), 0.3, 1), 'lip': ((0.55, 0.28, 0.25, 1), 0.5, 0),
    'shirt': ((0.85, 0.85, 0.82, 1), 0.8, 0)}.items()}

# ------------------------------------------------------------------ armature (Mixamo names, facing -Y)
arm = bpy.data.armatures.new('Armature'); ao = bpy.data.objects.new('Armature', arm); scn.collection.objects.link(ao)
bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT'); E = arm.edit_bones
def bone(name, head, tail, parent=None):
    b = E.new('mixamorig:' + name); b.head = head; b.tail = tail
    if parent: b.parent = E['mixamorig:' + parent]
bone('Hips', (0, 0, HIP_Z), (0, 0, HIP_Z + 0.10))
bone('Spine', (0, 0, HIP_Z + 0.10), (0, 0, 1.05 + UP), 'Hips'); bone('Spine1', (0, 0, 1.05 + UP), (0, 0, 1.2 + UP), 'Spine'); bone('Spine2', (0, 0, 1.2 + UP), (0, 0, 1.36 + UP), 'Spine1')
bone('Neck', (0, 0, 1.36 + UP), (0, 0, 1.5 + UP), 'Spine2'); bone('Head', (0, 0, 1.5 + UP), (0, 0, 1.78 + UP), 'Neck')
for side, sx in (('Left', 1), ('Right', -1)):
    x = sx * HIPX
    bone(side + 'UpLeg', (x, 0, HIP_Z), (x, 0, HIP_Z - THIGH), 'Hips'); bone(side + 'Leg', (x, 0, HIP_Z - THIGH), (x, 0, ANK), side + 'UpLeg')
    bone(side + 'Foot', (x, 0, ANK), (x, -FOOT_L * 0.55, 0.04), side + 'Leg'); bone(side + 'ToeBase', (x, -FOOT_L * 0.55, 0.04), (x, -FOOT_L, 0.03), side + 'Foot')
    sh = (sx * 0.2, 0, 1.33 + UP); bone(side + 'Shoulder', (sx * 0.05, 0, 1.36 + UP), sh, 'Spine2'); bone(side + 'Arm', sh, (sx * 0.2, 0, 1.06 + UP), side + 'Shoulder')
    bone(side + 'ForeArm', (sx * 0.2, 0, 1.06 + UP), (sx * 0.2, 0, 0.82 + UP), side + 'Arm'); bone(side + 'Hand', (sx * 0.2, 0, 0.82 + UP), (sx * 0.2, 0, 0.7 + UP), side + 'ForeArm')
bpy.ops.object.mode_set(mode='OBJECT')

# ------------------------------------------------------------------ meshes
def finish(o, name, mats, smooth=True):
    o.name = name
    for m in mats: o.data.materials.append(m)
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
def rigid(o, bonename):
    vg = o.vertex_groups.new(name='mixamorig:' + bonename); vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE'); o.parent = ao
    md = o.modifiers.new('Armature', 'ARMATURE'); md.object = ao; return o
def sphere(loc, r, name, mats, bonename, scale=(1, 1, 1), seg=20, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=loc, segments=seg, ring_count=rings); o = bpy.context.active_object; o.scale = (r * scale[0], r * scale[1], r * scale[2])
    bpy.ops.object.transform_apply(scale=True); return rigid(finish(o, name, mats), bonename)
def box(loc, size, name, mats, bonename, bevel=0.0, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.active_object; o.scale = size
    if rot: o.rotation_euler = rot
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    if bevel:
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect='EDGES'); bm.to_mesh(o.data); bm.free()
    return rigid(finish(o, name, mats), bonename)
def cyl(a, b, r, name, mats, bonename, seg=16, r2=None):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r if r2 is None else r2, depth=d.length, location=(a + b) / 2, vertices=seg); o = bpy.context.active_object
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); bpy.ops.object.transform_apply(rotation=True)
    return rigid(finish(o, name, mats), bonename)

parts = []
# ---- body: Skin-modifier skeleton -> smooth organic torso, limbs, neck
bm = bmesh.new(); vid = {}
def vtx(k, p, r): v = bm.verts.new(p); vid[k] = (v, r); return v
hz = HIP_Z
vtx('pelvis', (0, 0, hz + 0.02), (0.165, 0.105)); vtx('waist', (0, 0, hz + 0.20), (0.15, 0.10)); vtx('chest', (0, 0, 1.22 + UP), (0.185, 0.115)); vtx('neck', (0, 0, 1.45 + UP), (0.052, 0.055))
vtx('headb', (0, 0, 1.56 + UP), (0.05, 0.05))
for side, sx in (('L', 1), ('R', -1)):
    vtx(side + 'hip', (sx * HIPX, 0, hz - 0.02), (0.088, 0.095)); vtx(side + 'knee', (sx * HIPX, -0.01, hz - THIGH), (0.068, 0.07)); vtx(side + 'ank', (sx * HIPX, 0, ANK + 0.01), (0.048, 0.05))
    vtx(side + 'sh', (sx * 0.195, 0, 1.31 + UP), (0.062, 0.065)); vtx(side + 'el', (sx * 0.205, 0, 1.06 + UP), (0.048, 0.048)); vtx(side + 'wr', (sx * 0.205, 0, 0.83 + UP), (0.036, 0.034))
edges = [('pelvis', 'waist'), ('waist', 'chest'), ('chest', 'neck'), ('neck', 'headb')]
for s in 'LR': edges += [('pelvis', s + 'hip'), (s + 'hip', s + 'knee'), (s + 'knee', s + 'ank'), ('chest', s + 'sh'), (s + 'sh', s + 'el'), (s + 'el', s + 'wr')]
for a, b in edges: bm.edges.new((vid[a][0], vid[b][0]))
me = bpy.data.meshes.new('Body'); bm.to_mesh(me); bm.free(); body = bpy.data.objects.new('Body', me); scn.collection.objects.link(body)
bpy.context.view_layer.objects.active = body; body.select_set(True); bpy.ops.mesh.customdata_skin_add()
keys = list(vid.keys())
for i, k in enumerate(keys):
    sv = me.skin_vertices[0].data[i]; sv.radius = vid[k][1]; sv.use_root = (k == 'pelvis')
md = body.modifiers.new('Skin', 'SKIN'); md.use_smooth_shade = True; md.branch_smoothing = 0.8
sd = body.modifiers.new('Subsurf', 'SUBSURF'); sd.levels = 2; sd.render_levels = 2
bpy.ops.object.modifier_apply(modifier='Skin'); bpy.ops.object.modifier_apply(modifier='Subsurf')
for p in body.data.polygons: p.use_smooth = True
# materials by region (distance to the nearest bone segment decides jacket / trousers / skin)
for m in (M['jacket'], M['trousers'], M['skin']): body.data.materials.append(m)
segs = {'trousers': [((0, 0, hz + 0.02), (0, 0, hz + 0.12))], 'jacket': [((0, 0, hz + 0.12), (0, 0, 1.4 + UP))], 'skin': [((0, 0, 1.42 + UP), (0, 0, 1.62 + UP))]}
for s, sx in (('L', 1), ('R', -1)):
    segs['trousers'] += [((sx * HIPX, 0, hz - 0.02), (sx * HIPX, 0, ANK))]
    segs['jacket'] += [((sx * 0.195, 0, 1.31 + UP), (sx * 0.205, 0, 1.06 + UP)), ((sx * 0.205, 0, 1.06 + UP), (sx * 0.205, 0, 0.86 + UP))]
    segs['skin'] += [((sx * 0.205, 0, 0.80 + UP), (sx * 0.205, 0, 0.74 + UP))]
def dseg(p, a, b):
    a, b = Vector(a), Vector(b); ab = b - a; t = max(0, min(1, (p - a).dot(ab) / max(1e-9, ab.dot(ab)))); return (p - (a + ab * t)).length
for poly in body.data.polygons:
    c = Vector(poly.center); best = min(((dseg(c, a, b), mi) for mi, k in enumerate(('jacket', 'trousers', 'skin')) for a, b in segs[k]), key=lambda x: x[0]); poly.material_index = best[1]
# pelvis/hip region below the jacket hem is trousers
for poly in body.data.polygons:
    if poly.center.z < hz + 0.17 and poly.center.z > 0.05 and abs(poly.center.x) < 0.3 and poly.material_index == 0: poly.material_index = 1
parts_body = body
# ---- head with face
sphere((0, 0.005, 1.63 + UP), 0.098, 'Head', [M['skin']], 'Head', scale=(0.88, 1.0, 1.18), seg=32, rings=20)
jaw = sphere((0, -0.022, 1.575 + UP), 0.078, 'Jaw', [M['skin']], 'Head', scale=(1.0, 0.95, 0.85), seg=24, rings=14)
FY = -0.098     # face plane (y)
for sx in (1, -1):
    sphere((sx * 0.037, FY + 0.012, 1.655 + UP), 0.0165, 'EyeWhite', [M['white']], 'Head', scale=(1.1, 0.7, 0.8), seg=14, rings=8)
    sphere((sx * 0.037, FY + 0.003, 1.655 + UP), 0.0085, 'Iris', [M['iris']], 'Head', scale=(1, 0.5, 1), seg=10, rings=6)
    box((sx * 0.039, FY + 0.003, 1.682 + UP), (0.044, 0.012, 0.009), 'Brow', [M['hair']], 'Head', rot=(0, math.radians(-sx * 8), 0))
    sphere((sx * 0.099, 0.012, 1.635 + UP), 0.022, 'Ear', [M['skin']], 'Head', scale=(0.35, 0.8, 1.2), seg=12, rings=8)
sphere((0, FY - 0.004, 1.62 + UP), 0.019, 'Nose', [M['skin']], 'Head', scale=(0.75, 1.3, 1.5), seg=12, rings=8)
box((0, FY + 0.002, 1.572 + UP), (0.05, 0.012, 0.007), 'Mouth', [M['lip']], 'Head', bevel=0.002)
# hair: displaced cap + fringe + back
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(0, 0.012, 1.655 + UP), segments=32, ring_count=18); hair = bpy.context.active_object
hair.scale = (0.106, 0.112, 0.115); bpy.ops.object.transform_apply(scale=True)
hb = bmesh.new(); hb.from_mesh(hair.data)
for v in list(hb.verts):
    if v.co.z < 1.655 + UP - 0.01 and not (v.co.y > 0.04 and v.co.z > 1.575 + UP): hb.verts.remove(v) if False else None
bmesh.ops.delete(hb, geom=[v for v in hb.verts if (v.co.z < 1.655 + UP - 0.012 and v.co.y < 0.035) or (v.co.z < 1.60 + UP) or (v.co.y < -0.03 and v.co.z < 1.70 + UP)], context='VERTS')
for v in hb.verts: v.co += Vector((random.uniform(-0.004, 0.004), random.uniform(-0.004, 0.004), random.uniform(-0.003, 0.005)))
hb.to_mesh(hair.data); hb.free(); rigid(finish(hair, 'Hair', [M['hair']]), 'Head')
sd2 = hair.modifiers.new('Solid', 'SOLIDIFY'); sd2.thickness = 0.008
# ---- hands: palm + fingers block + thumb
for side, sx in (('Left', 1), ('Right', -1)):
    box((sx * 0.205, -0.004, 0.755 + UP), (0.045, 0.085, 0.092), side + 'Palm', [M['skin']], side + 'Hand', bevel=0.012)
    box((sx * 0.205, -0.012, 0.69 + UP), (0.04, 0.07, 0.07), side + 'Fingers', [M['skin']], side + 'Hand', bevel=0.012, rot=(math.radians(22), 0, 0))
    sphere((sx * 0.178, -0.035, 0.775 + UP), 0.018, side + 'Thumb', [M['skin']], side + 'Hand', scale=(0.7, 1.5, 0.8), seg=10, rings=6)
    # cuff (jacket sleeve end)
    cyl((sx * 0.205, 0, 0.865 + UP), (sx * 0.205, 0, 0.80 + UP), 0.048, side + 'Cuff', [M['jacket']], side + 'ForeArm', r2=0.044)
    # boots: upper (ankle), shoe body, sole
    x = sx * HIPX
    cyl((x, 0, ANK + 0.16), (x, 0, ANK - 0.03), 0.066, side + 'BootShaft', [M['boot']], side + 'Leg', r2=0.07)
    box((x, -0.075, 0.062), (0.105, 0.27, 0.085), side + 'BootFoot', [M['boot']], side + 'Foot', bevel=0.025)
    box((x, -0.08, 0.018), (0.112, 0.28, 0.036), side + 'Sole', [M['sole']], side + 'Foot', bevel=0.012)
    box((x, -0.012, 0.012), (0.1, 0.09, 0.028), side + 'Heel', [M['sole']], side + 'Foot', bevel=0.006)
    # trouser cuff over the boot
    cyl((x, 0, ANK + 0.22), (x, 0, ANK + 0.08), 0.075, side + 'TrouserHem', [M['trousers']], side + 'Leg', r2=0.082)
# ---- jacket details: collar, zip, pockets, hem, belt, shirt neck
cyl((0, 0, 1.40 + UP), (0, 0, 1.47 + UP), 0.075, 'Collar', [M['jacket']], 'Neck', r2=0.065)
cyl((0, 0, 1.455 + UP), (0, 0, 1.50 + UP), 0.056, 'ShirtNeck', [M['shirt']], 'Neck')
box((0, -0.118, 1.18 + UP), (0.012, 0.008, 0.42), 'Zip', [M['metal']], 'Spine1')
for sx in (1, -1):
    box((sx * 0.095, -0.107, 1.0 + UP), (0.12, 0.022, 0.012), 'PocketFlap', [M['jacket']], 'Spine', bevel=0.004)
    box((sx * 0.105, -0.11, 0.92 + UP), (0.115, 0.016, 0.115), 'Pocket', [M['jacket']], 'Spine', bevel=0.006)
cyl((0, 0, hz + 0.16), (0, 0, hz + 0.20), 0.195, 'Belt', [M['strap']], 'Hips', seg=24)
box((0, -0.178, hz + 0.18), (0.04, 0.008, 0.03), 'Buckle', [M['metal']], 'Hips')
# ---- backpack
box((0, 0.17, 1.12 + UP), (0.30, 0.16, 0.38), 'Pack', [M['pack']], 'Spine2', bevel=0.03)
box((0, 0.23, 1.08 + UP), (0.2, 0.05, 0.2), 'PackPocket', [M['pack']], 'Spine2', bevel=0.02)
for sx in (1, -1):
    box((sx * 0.085, 0.0, 1.30 + UP), (0.045, 0.27, 0.016), 'StrapTop', [M['strap']], 'Spine2', rot=(math.radians(-6), 0, 0))
    box((sx * 0.082, -0.118, 1.2 + UP), (0.045, 0.014, 0.30), 'StrapFront', [M['strap']], 'Spine2', bevel=0.004)
    box((sx * 0.082, -0.125, 1.1 + UP), (0.03, 0.018, 0.03), 'StrapBuckle', [M['metal']], 'Spine2')
box((0, -0.126, 1.12 + UP), (0.2, 0.012, 0.025), 'ChestStrap', [M['strap']], 'Spine2', bevel=0.003)

# ---- automatic weights for the organic body only (everything else is rigid-weighted above)
for o in bpy.context.selected_objects: o.select_set(False)
body.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
body.name = 'Body'

# ------------------------------------------------------------------ animation
def two_bone(hip, target, l1, l2):
    """analytic 2-bone IK in the sagittal (y,z) plane; the knee bends toward -Y (forward)."""
    d = Vector(target) - Vector(hip); L = max(1e-4, min(d.length, l1 + l2 - 1e-4)); a = (l1 * l1 - l2 * l2 + L * L) / (2 * L); h = math.sqrt(max(0.0, l1 * l1 - a * a))
    u = d.normalized(); n = Vector((u.y, -u.x)); k = Vector(hip) + u * a + n * h
    k2 = Vector(hip) + u * a - n * h
    return k if k.x < k2.x else k2
def set_matrix(pb, head, direction, xaxis=Vector((1, 0, 0))):
    y = Vector(direction).normalized(); x = (xaxis - y * xaxis.dot(y)).normalized(); z = x.cross(y)
    pb.matrix = Matrix(((x.x, y.x, z.x, head.x), (x.y, y.y, z.y, head.y), (x.z, y.z, z.z, head.z), (0, 0, 0, 1)))
bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='POSE'); P = ao.pose.bones
for pb in P: pb.rotation_mode = 'QUATERNION'
def pose(n, head, d, x=Vector((1, 0, 0))): set_matrix(P['mixamorig:' + n], Vector(head), d, x); bpy.context.view_layer.update()
def yawx(a): return Vector((math.cos(a), math.sin(a), 0))
def key(f):
    for pb in P:
        pb.keyframe_insert('rotation_quaternion', frame=f)
        if pb.name.endswith('Hips'): pb.keyframe_insert('location', frame=f)
def foot_pose(side, sx, yf, zf, pitch, hipz, sway, yaw):
    """leg IK to the ankle target (yf, zf) with the foot pitched by `pitch` (rad, + = toes up)"""
    x = sx * HIPX + sway; hip = (0, hipz); kn = two_bone(hip, (yf, zf), THIGH, SHIN)
    pose(side + 'UpLeg', (x, 0, hipz), Vector((0, kn.x, kn.y - hipz)), yawx(yaw))
    pose(side + 'Leg', (x, kn.x, kn.y), Vector((0, yf - kn.x, zf - kn.y)), yawx(yaw))
    fd = Vector((0, -math.cos(pitch) * FOOT_L * 0.55, -math.sin(pitch) * FOOT_L * 0.55 - 0.045 * math.cos(pitch)))
    pose(side + 'Foot', (x, yf, zf), fd, yawx(yaw))
    pose(side + 'ToeBase', (x, yf + fd.y, zf + fd.z), Vector((0, -math.cos(pitch * 0.6) * FOOT_L * 0.45, -math.sin(pitch * 0.6) * FOOT_L * 0.45)), yawx(yaw))
def smooth(u): u = max(0.0, min(1.0, u)); return u * u * (3 - 2 * u)
act_w = bpy.data.actions.new('Walk'); act_w.use_fake_user = True; ao.animation_data_create(); ao.animation_data.action = act_w; scn.render.fps = FPS
D = V * DUTY * T            # stride length covered while one foot is on the ground
for f in range(0, NF + 1):
    ph = (f % NF) / NF; tw = 2 * math.pi * ph
    hipz = HIP_Z - 0.055 - 0.012 * (1 - math.cos(2 * tw)) / 2                # lowest at double support, highest at mid-stance
    sway = 0.018 * math.sin(tw)                                               # weight shifts over the stance leg
    pyaw = math.radians(5.0) * math.sin(tw)                                   # pelvis rotates with the swinging leg
    head_x = sway
    pose('Hips', (sway, 0.006 * math.sin(2 * tw), hipz), Vector((0, 0, 1)), yawx(pyaw))
    # spine counter-rotates, leaning slightly forward and sideways; neck/head cancel it so the gaze stays level
    for k, w in (('Spine', 0.35), ('Spine1', 0.7), ('Spine2', 1.0), ('Neck', 0.4), ('Head', 0.0)):
        b0 = ao.data.bones['mixamorig:' + k]; h = Vector(b0.head_local) + Vector((sway * (1 - 0.3 * w), 0.004 * math.sin(2 * tw), hipz - HIP_Z))
        lean = Vector((math.sin(tw) * 0.012 * w, {'Neck': -0.035, 'Head': -0.075}.get(k, -0.012 * w), 1.0))
        pose(k, h, lean, yawx(-math.radians(7.0) * w * math.sin(tw) * (1 if k != 'Head' else 0.2) + (pyaw if k == 'Head' else 0) * 0.0))
    for side, sx, off in (('Left', 1, 0.0), ('Right', -1, 0.5)):
        q = (ph + off) % 1.0
        if q < DUTY:                       # stance: the planted foot slides back (+Y) at body speed; heel strike -> flat -> heel lifts
            u = q / DUTY; yf = -D / 2 + D * u
            pitch = math.radians(14) * (1 - smooth(u / 0.22)) - math.radians(34) * smooth((u - 0.78) / 0.22)
            zf = ANK + 0.012 * (1 - smooth(u / 0.22)) + 0.07 * smooth((u - 0.78) / 0.22)
        else:                              # swing: foot lifts, passes the stance leg and lands ahead
            u = (q - DUTY) / (1 - DUTY); s = 0.5 - 0.5 * math.cos(math.pi * u); yf = D / 2 - D * s
            zf = ANK + 0.07 * (1 - smooth(u / 0.3)) + LIFT * math.sin(math.pi * u) ** 1.2 * (1 - 0.4 * u)
            pitch = -math.radians(34) * (1 - smooth(u / 0.35)) + math.radians(14) * smooth((u - 0.7) / 0.3)
        foot_pose(side, sx, yf, zf, pitch, hipz, sway, pyaw)
        # arms swing opposite to the legs; elbow bends more when the arm swings forward, shoulders counter-rotate with the spine
        sw = math.sin(2 * math.pi * (ph + off)); sh0 = Vector((sx * 0.2 + sway, 0, 1.33 + UP + hipz - HIP_Z))
        pose(side + 'Shoulder', (sx * 0.05 + sway, 0, 1.36 + UP + hipz - HIP_Z), Vector((sx * 0.15, 0, -0.03)), yawx(-math.radians(7.0) * math.sin(tw)))
        fwd = -sw                                                                  # arm forward when the same-side leg is back
        el = sh0 + Vector((sx * 0.012, -0.14 * fwd - 0.01, -0.255)); pose(side + 'Arm', sh0, el - sh0)
        flex = 0.07 + 0.10 * max(0.0, -sw) + 0.03
        wr = el + Vector((0, -0.10 - 0.16 * max(0.0, -sw) * 1.0 + 0.04 * max(0.0, sw), -0.215)); pose(side + 'ForeArm', el, wr - el)
        pose(side + 'Hand', wr, Vector((0, -0.02 - 0.03 * max(0.0, -sw), -0.11)))
    key(f + 1)
# Idle: breathing, slow weight shift, small head look-around, arms hanging
act_i = bpy.data.actions.new('Idle'); act_i.use_fake_user = True; ao.animation_data.action = act_i
NI = 3 * FPS
for f in range(0, NI + 1):
    ph = (f % NI) / NI; tw = 2 * math.pi * ph; hipz = HIP_Z - 0.01 + 0.004 * math.sin(2 * tw); sway = 0.012 * math.sin(tw)
    pose('Hips', (sway, 0, hipz), Vector((0, 0, 1)), yawx(math.radians(1.5) * math.sin(tw)))
    for k, w in (('Spine', 0.35), ('Spine1', 0.7), ('Spine2', 1.0), ('Neck', 0.5), ('Head', 0.8)):
        b0 = ao.data.bones['mixamorig:' + k]; h = Vector(b0.head_local) + Vector((sway * 0.8, 0, hipz - HIP_Z + 0.004 * math.sin(2 * tw) * w))
        pose(k, h, Vector((0.004 * math.sin(tw) * w, -0.01 - 0.01 * math.sin(2 * tw) * w, 1)), yawx(math.radians(10) * math.sin(tw * 0.5 + 1) * (w if k in ('Neck', 'Head') else 0.0)))
    for side, sx in (('Left', 1), ('Right', -1)):
        foot_pose(side, sx, 0.0, ANK, 0.0, hipz, sway * 0.4, 0.0)
        sh0 = Vector((sx * 0.2 + sway, 0, 1.33 + UP + hipz - HIP_Z)); pose(side + 'Shoulder', (sx * 0.05 + sway, 0, 1.36 + UP + hipz - HIP_Z), Vector((sx * 0.15, 0, -0.03)))
        el = sh0 + Vector((sx * 0.015, 0.01 + 0.008 * math.sin(2 * tw), -0.27)); pose(side + 'Arm', sh0, el - sh0); wr = el + Vector((0, -0.045, -0.235)); pose(side + 'ForeArm', el, wr - el); pose(side + 'Hand', wr, Vector((0, -0.01, -0.12)))
    key(f + 1)
bpy.ops.object.mode_set(mode='OBJECT')
act_w.frame_range = (1, NF + 1); act_i.frame_range = (1, NI + 1); ao.animation_data.action = act_w
scn.frame_start, scn.frame_end = 1, NF + 1
bpy.ops.object.select_all(action='SELECT')
kw = dict(filepath=out, export_format='GLB', export_animations=True, export_apply=False, export_skins=True)
for extra in ({'export_animation_mode': 'ACTIONS'}, {'export_nla_strips': False}, {}):
    try: bpy.ops.export_scene.gltf(**kw, **extra); break
    except TypeError: continue
print('wrote', out, os.path.getsize(out), 'bytes')
