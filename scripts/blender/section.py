# D1: vertical cut-away through sea + seabed (GeoGlobeTales-style "what is under the island") for render3d.py.
# Local metres: x east, y north (the cut face is the y = -lengthM/2 plane, seen by a camera at y < 0), z up, sea level z = 0.
# Objects (spec.objects[]):
#   {"kind":"section","widthM":160,"lengthM":50,"depthM":26,"water":{"top":"#1d6f8a","bottom":"#06243a","density":0.012},
#    "murk":{"from":0.08,"to":0.012,"t0":0,"t1":2.5},"caustics":true,"rays":5,"particles":400,"seabed":{"color":"#5d5246","rocks":60},
#    "ice":{"thicknessM":2.2,"coverage":0.7,"seed":2},"ruler":{"x":-70,"stepM":5,"label":"m","color":"#ffffff"}}
#   {"kind":"iceberg","at":[0,0],"widthM":60,"lengthM":40,"draftM":26,"freeboardM":2.6,"debrisCap":1.2,"seed":3}
#   {"kind":"lidar","from":[x,y,z]|"<glb name>","toX":[-30,30],"z":0,"t":1,"dur":3,"color":"#47f0ff"}   beam fan
#   {"kind":"drill","at":[x,y]}  ice-drill rig on the surface (tripod, mast, drill string into the ice)
#   {"kind":"gravimeter","at":[x,y]}   instrument case + tripod
#   {"kind":"sounding","at":[x,y],"depthM":26,"t":2,"dur":2}   weighted line lowered to the seabed (animated)
import math, random
import bpy, bmesh
from mathutils import Vector, noise

H = {}   # helpers injected by render3d: mat, lin, log, fps, nframes, sc

def _mat(name, base, rough=0.6, emit=None, emit_k=0.0, alpha=None, sss=0.0, ior=None, transmission=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = H['lin'](base) if isinstance(base, str) else base; b.inputs['Roughness'].default_value = rough
    if sss: b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = (0.9, 1.4, 2.4); b.inputs['Subsurface Scale'].default_value = 0.6
    if transmission: b.inputs['Transmission Weight'].default_value = transmission
    if ior: b.inputs['IOR'].default_value = ior
    if emit: b.inputs['Emission Color'].default_value = H['lin'](emit); b.inputs['Emission Strength'].default_value = emit_k
    if alpha is not None: b.inputs['Alpha'].default_value = alpha; m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else None
    return m

def _link(ob): H['sc'].collection.objects.link(ob); return ob
def _mesh_obj(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me); _link(ob)
    if m: ob.data.materials.append(m)
    return ob
def _key(sock, frame, value): sock.default_value = value; sock.keyframe_insert('default_value', frame=frame)

# ---------------------------------------------------------------- the water box, back wall, seabed, rays, particles, ice, ruler
def build_section(o):
    W, L, D = o.get('widthM', 160.0), o.get('lengthM', 50.0), o.get('depthM', 26.0); fps, nf = H['fps'], H['nframes']
    wcfg = o.get('water', {}); rs = random.Random(o.get('seed', 5))
    # back wall: a vertical depth gradient (light at the surface -> deep navy), the "colour of depth" behind everything
    bw = _mat('sec_back', '#000000', 1.0); t = bw.node_tree; b = t.nodes['Principled BSDF']
    tc = t.nodes.new('ShaderNodeTexCoord'); sp = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Object'], sp.inputs[0])
    mr = t.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -D; mr.inputs[2].default_value = 0.0; t.links.new(sp.outputs['Z'], mr.inputs[0])
    ramp = t.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = H['lin'](wcfg.get('bottom', '#041c2e')); ramp.color_ramp.elements[1].color = H['lin'](wcfg.get('top', '#1f7f97'))
    t.links.new(mr.outputs[0], ramp.inputs[0]); t.links.new(ramp.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1.0; b.inputs['Base Color'].default_value = (0, 0, 0, 1)
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    for v in bm.verts: v.co = Vector((v.co.x * W * 1.6, L / 2 + 0.5, (v.co.y + 0.5) * (D + 4) - D - 4))
    _mesh_obj('sec_back', bm, bw)
    # water volume (absorption + some scatter) with the murk reveal keyed over time
    vm = bpy.data.materials.new('sec_water'); vm.use_nodes = True; vt = vm.node_tree; vt.nodes.clear()
    out = vt.nodes.new('ShaderNodeOutputMaterial'); pv = vt.nodes.new('ShaderNodeVolumePrincipled'); vt.links.new(pv.outputs[0], out.inputs['Volume'])
    pv.inputs['Color'].default_value = H['lin'](wcfg.get('scatter', '#3aa6c2')); pv.inputs['Absorption Color'].default_value = H['lin'](wcfg.get('absorb', '#0b5a74')); pv.inputs['Anisotropy'].default_value = 0.55
    mk = o.get('murk', {}); dens = pv.inputs['Density']
    _key(dens, 1, mk.get('from', wcfg.get('density', 0.012) * 6)); _key(dens, max(2, int(mk.get('t1', 2.5) * fps)), mk.get('to', wcfg.get('density', 0.012)))
    if mk.get('t0'): _key(dens, max(1, int(mk['t0'] * fps)), mk.get('from', 0.07))
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * W, v.co.y * L, (v.co.z + 0.5) * D - D))
    wob = _mesh_obj('sec_volume', bm, vm); wob.display_type = 'WIRE'
    # the cut face: a very faint glass so the slice reads as a solid block of water
    gm = _mat('sec_glass', '#bfefff', 0.05, alpha=0.06); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    for v in bm.verts: v.co = Vector((v.co.x * W, -L / 2 - 0.02, (v.co.y + 0.5) * D - D))
    _mesh_obj('sec_face', bm, gm)
    # seabed: displaced sediment with ripples + rocks, caustics web animated on it
    sb = o.get('seabed', {}); sm = _mat('sec_seabed', sb.get('color', '#5b5145'), 0.95); st = sm.node_tree; sbd = st.nodes['Principled BSDF']
    tc2 = st.nodes.new('ShaderNodeTexCoord'); nz = st.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.35; nz.inputs['Detail'].default_value = 8; st.links.new(tc2.outputs['Object'], nz.inputs['Vector'])
    cr = st.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].color = H['lin']('#3e362e'); cr.color_ramp.elements[1].color = H['lin'](sb.get('color', '#7a6c5c')); st.links.new(nz.outputs['Fac'], cr.inputs[0]); st.links.new(cr.outputs[0], sbd.inputs['Base Color'])
    if o.get('caustics', True):
        vor = st.nodes.new('ShaderNodeTexVoronoi'); vor.voronoi_dimensions = '4D'; vor.feature = 'DISTANCE_TO_EDGE'; vor.inputs['Scale'].default_value = 0.45; st.links.new(tc2.outputs['Object'], vor.inputs['Vector'])
        _key(vor.inputs['W'], 1, 0.0); _key(vor.inputs['W'], nf, nf / fps * 0.35)
        ce = st.nodes.new('ShaderNodeMapRange'); ce.inputs[1].default_value = 0.0; ce.inputs[2].default_value = 0.035; ce.inputs[3].default_value = 0.35; ce.inputs[4].default_value = 0.0; st.links.new(vor.outputs['Distance'], ce.inputs[0])
        st.links.new(ce.outputs[0], sbd.inputs['Emission Strength']); sbd.inputs['Emission Color'].default_value = H['lin']('#7fd8ee')
        for fc in (bpy.data.materials['sec_seabed'].node_tree.animation_data.action.fcurves if hasattr(bpy.data.materials['sec_seabed'].node_tree.animation_data.action, 'fcurves') else []):
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=160, y_segments=50, size=0.5)
    for v in bm.verts:
        x, y = v.co.x * W, v.co.y * L
        v.co = Vector((x, y, -D + 0.9 * noise.noise(Vector((x / 22, y / 22, 1.3))) + 0.25 * math.sin(x / 2.3 + 0.6 * noise.noise(Vector((x / 9, y / 9, 4.0))))))
    _mesh_obj('sec_seabed', bm, sm)
    # the cut through the ground below the seabed: layered sediment / bedrock block (so nothing is empty below the water)
    gd = o.get('groundM', 60.0); gm2 = _mat('sec_ground', '#4f4436', 0.95); gt2 = gm2.node_tree; gb2 = gt2.nodes['Principled BSDF']
    tcg = gt2.nodes.new('ShaderNodeTexCoord'); wvg = gt2.nodes.new('ShaderNodeTexWave'); wvg.wave_type = 'BANDS'; wvg.bands_direction = 'Z'; wvg.inputs['Scale'].default_value = 0.07; wvg.inputs['Distortion'].default_value = 9; wvg.inputs['Detail'].default_value = 8
    gt2.links.new(tcg.outputs['Object'], wvg.inputs['Vector']); gr2 = gt2.nodes.new('ShaderNodeValToRGB'); gr2.color_ramp.elements[0].color = H['lin']('#4a3f33'); gr2.color_ramp.elements[1].color = H['lin'](sb.get('layer', '#6e5f4d'))
    gt2.links.new(wvg.outputs['Fac'], gr2.inputs[0]); gt2.links.new(gr2.outputs[0], gb2.inputs['Base Color'])
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * W, v.co.y * L, -D - 0.4 + (v.co.z - 0.5) * gd))
    _mesh_obj('sec_ground', bm, gm2)
    # the water surface sheet (thin, glossy, slightly transparent): the waterline reads clearly on the cut face
    sm2 = _mat('sec_surface', wcfg.get('top', '#2a8fb0'), 0.08, alpha=0.55, ior=1.33); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=60, y_segments=20, size=0.5)
    for v in bm.verts: v.co = Vector((v.co.x * W, v.co.y * L, 0.12 * noise.noise(Vector((v.co.x * 9, v.co.y * 9, 2.0)))))
    _mesh_obj('sec_surface', bm, sm2)
    rm = _mat('sec_rock', '#4a4640', 0.85)
    for k in range(sb.get('rocks', 60)):
        r_ = 0.25 + rs.random() ** 2.5 * 1.6; bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r_)
        for v in bm.verts: v.co *= 0.8 + 0.4 * (noise.noise(v.co * 1.7 + Vector((k, 0, 0))) + 0.5); v.co.z *= 0.6
        ob = _mesh_obj(f'sec_rock{k}', bm, rm); ob.location = (rs.uniform(-W / 2, W / 2), rs.uniform(-L / 2, L / 2), -D + r_ * 0.15)
    # god rays: thin emissive slanted sheets fading with depth, drifting slowly
    for k in range(int(o.get('rays', 5))):
        rmat = _mat(f'sec_ray{k}', '#000000', 1.0); rt = rmat.node_tree; rb = rt.nodes['Principled BSDF']; rb.inputs['Emission Color'].default_value = H['lin']('#cdf6ff')
        tc3 = rt.nodes.new('ShaderNodeTexCoord'); sp3 = rt.nodes.new('ShaderNodeSeparateXYZ'); rt.links.new(tc3.outputs['Generated'], sp3.inputs[0])
        mr3 = rt.nodes.new('ShaderNodeMapRange'); mr3.inputs[3].default_value = 0.0; mr3.inputs[4].default_value = 0.35; rt.links.new(sp3.outputs['Z'], mr3.inputs[0]); rt.links.new(mr3.outputs[0], rb.inputs['Emission Strength'])
        tr = rt.nodes.new('ShaderNodeBsdfTransparent'); add = rt.nodes.new('ShaderNodeAddShader'); em = rt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = H['lin']('#cdf6ff')
        rt.links.new(mr3.outputs[0], em.inputs['Strength']); rt.links.new(tr.outputs[0], add.inputs[0]); rt.links.new(em.outputs[0], add.inputs[1]); rt.links.new(add.outputs[0], rt.nodes['Material Output'].inputs['Surface'])
        bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5); w_ = rs.uniform(2.5, 7)
        for v in bm.verts: v.co = Vector((v.co.x * w_ + (v.co.y + 0.5) * D * 0.35, -L / 2 + rs.uniform(4, L * 0.8), (v.co.y + 0.5) * D - D))
        ob = _mesh_obj(f'sec_ray{k}', bm, rmat); x0 = rs.uniform(-W / 2, W / 2); ob.location = (x0, 0, 0); ob.keyframe_insert('location', frame=1); ob.location = (x0 + rs.uniform(-4, 4), 0, 0); ob.keyframe_insert('location', frame=nf)
        ob.visible_shadow = False
    # drifting particles (marine snow): one mesh of tiny specks, the whole cloud drifts + sinks a little
    npart = int(o.get('particles', 400))
    if npart:
        pm = _mat('sec_snow', '#e8fbff', 0.5, emit='#e8fbff', emit_k=0.6); bm = bmesh.new()
        for k in range(npart):
            c = Vector((rs.uniform(-W / 2, W / 2), rs.uniform(-L / 2, L / 2), rs.uniform(-D, -0.5))); r_ = rs.uniform(0.03, 0.09)
            g = bmesh.ops.create_icosphere(bm, subdivisions=0, radius=r_); bmesh.ops.translate(bm, vec=c, verts=g['verts'])
        ob = _mesh_obj('sec_snow', bm, pm); ob.visible_shadow = False
        ob.location = (0, 0, 0); ob.keyframe_insert('location', frame=1); ob.location = (nf / fps * 0.25, 0, -nf / fps * 0.12); ob.keyframe_insert('location', frame=nf)
    # sea-ice slabs at the surface with real thickness (white, subsurface), gaps of open water between them
    ic = o.get('ice')
    if ic:
        im = _mat('sec_seaice', '#eef6fb', 0.45, sss=0.35); th = ic.get('thicknessM', 2.0); x = -W / 2; ri = random.Random(ic.get('seed', 2)); k = 0
        hole = ic.get('gap')   # [x0, x1] kept free (e.g. where the iceberg is)
        while x < W / 2:
            w_ = ri.uniform(6, 26)
            if ri.random() < ic.get('coverage', 0.7) and not (hole and x + w_ > hole[0] and x < hole[1]):
                bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
                for v in bm.verts: v.co = Vector((x + (v.co.x + 0.5) * w_, v.co.y * L * 1.02, (v.co.z + 0.5) * th - th * 0.88))
                bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=3, use_grid_fill=True)
                for v in bm.verts: v.co += Vector((0, 0, 1)) * 0.18 * noise.noise(v.co * 0.4 + Vector((k * 3.1, 0, 0)))
                _mesh_obj(f'sec_floe{k}', bm, im); k += 1
            x += w_ + ri.uniform(0.6, 4)
    # depth ruler with ticks + labels on the cut face
    ru = o.get('ruler')
    if ru:
        col = ru.get('color', '#ffffff'); em = _mat('sec_ruler', col, 0.5, emit=col, emit_k=2.0); x0 = ru.get('x', -W / 2 + 8); y0 = -L / 2 - 0.3; step = ru.get('stepM', 5)
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts: v.co = Vector((x0 + v.co.x * 0.12, y0 + v.co.y * 0.05, (v.co.z + 0.5) * D - D))
        _mesh_obj('sec_ruler', bm, em)
        depths = [float(d) for d in range(0, int(D) + 1, int(step))]
        if abs(depths[-1] - D) > 1e-6: depths.append(float(D))
        for dz in depths:
            major = abs(dz % (step * 2)) < 1e-6 or abs(dz - D) < 1e-6
            bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); tl = 1.6 if major else 0.9
            for v in bm.verts: v.co = Vector((x0 + (v.co.x + 0.5) * tl, y0 + v.co.y * 0.05, -dz + v.co.z * 0.1))
            _mesh_obj(f'sec_tick{int(dz)}', bm, em)
            if major:
                cu = bpy.data.curves.new(f'sec_lab{int(dz)}', 'FONT'); cu.body = f'{dz:g} {ru.get("label", "m")}'; cu.size = ru.get('textM', 1.6); cu.align_y = 'CENTER'
                tob = bpy.data.objects.new(f'sec_lab{int(dz)}', cu); _link(tob); tob.data.materials.append(em); tob.location = (x0 + 2.0, y0 - 0.05, -dz); tob.rotation_euler = (math.pi / 2, 0, 0)
    if o.get('cut'): H['cut'] = dict(o['cut'] if isinstance(o['cut'], dict) else {}, W=W, L=L, D=D)
    H['log'](f'section: {W:g} x {L:g} m, {D:g} m deep, {"ice " if ic else ""}{npart} particles')

# ---------------------------------------------------------------- tabular iceberg with strata, translucent ice and a debris cap
def build_iceberg(o):
    cx, cy = o.get('at', [0, 0])[:2]; Wd, Ld = o.get('widthM', 60.0), o.get('lengthM', 40.0); dr, fb = o.get('draftM', 26.0), o.get('freeboardM', 2.6); seed = o.get('seed', 3)
    N, NZ = 64, 22; bm = bmesh.new(); rings = []
    for j in range(NZ + 1):
        z = -dr + (dr + fb) * j / NZ; u = j / NZ
        taper = 0.92 + 0.08 * math.sin(u * math.pi) - 0.05 * (1 - u) ** 3   # slight bulge, narrower at the keel
        ring = []
        for i in range(N):
            a = 2 * math.pi * i / N; rr = 1 + 0.16 * noise.noise(Vector((math.cos(a) * 1.7, math.sin(a) * 1.7, seed))) + 0.05 * noise.noise(Vector((math.cos(a) * 6, math.sin(a) * 6, z / 3 + seed)))
            ring.append(bm.verts.new((cx + math.cos(a) * Wd / 2 * rr * taper, cy + math.sin(a) * Ld / 2 * rr * taper, z)))
        rings.append(ring)
    for j in range(NZ):
        for i in range(N): bm.faces.new((rings[j][i], rings[j][(i + 1) % N], rings[j + 1][(i + 1) % N], rings[j + 1][i]))
    bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    top = [v.co.copy() for v in rings[-1]]   # copy now: the subdivision below invalidates the ring references
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 0.01], cuts=1)
    for v in bm.verts:   # chunky, irregular sides
        if -dr + 0.3 < v.co.z < fb - 0.2:
            n = Vector((v.co.x - cx, v.co.y - cy, 0)).normalized(); v.co += n * 0.9 * noise.noise(v.co * 0.18 + Vector((seed, 0, 0)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    m = _mat('iceberg', '#dcefff', 0.32, sss=0.6, transmission=0.05, ior=1.31); t = m.node_tree; b = t.nodes['Principled BSDF']
    tc = t.nodes.new('ShaderNodeTexCoord'); wv = t.nodes.new('ShaderNodeTexWave'); wv.wave_type = 'BANDS'; wv.bands_direction = 'Z'; wv.inputs['Scale'].default_value = 0.09; wv.inputs['Distortion'].default_value = 3.0; wv.inputs['Detail'].default_value = 4
    t.links.new(tc.outputs['Object'], wv.inputs['Vector'])
    sr = t.nodes.new('ShaderNodeValToRGB'); sr.color_ramp.elements[0].color = H['lin']('#e4f3ff'); sr.color_ramp.elements[1].color = H['lin']('#9db7c6')
    e2 = sr.color_ramp.elements.new(0.82); e2.color = H['lin']('#cfe6f5'); sr.color_ramp.elements[0].position = 0.0; sr.color_ramp.elements[1].position = 1.0
    t.links.new(wv.outputs['Fac'], sr.inputs[0])   # dirty strata (layers of sediment frozen in)
    spz = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Object'], spz.inputs[0])
    dz = t.nodes.new('ShaderNodeMapRange'); dz.inputs[1].default_value = 0.0; dz.inputs[2].default_value = -dr; dz.inputs[3].default_value = 0.0; dz.inputs[4].default_value = 1.0; t.links.new(spz.outputs['Z'], dz.inputs[0])
    deep = t.nodes.new('ShaderNodeMix'); deep.data_type = 'RGBA'; t.links.new(dz.outputs[0], deep.inputs['Factor']); t.links.new(sr.outputs[0], deep.inputs['A']); deep.inputs['B'].default_value = H['lin']('#2f6f92')
    t.links.new(deep.outputs['Result'], b.inputs['Base Color'])   # under water the ice turns blue with depth (water absorbs red)
    ob = _mesh_obj(o.get('name', 'iceberg'), bm, m)
    for p in ob.data.polygons: p.use_smooth = True
    cap = o.get('debrisCap', 0)
    if cap:   # gravel / mud cap on the flat top (it is what made the "island" visible from space)
        g = _mat('debris_cap', '#5e554b', 0.95); gt = g.node_tree; gb = gt.nodes['Principled BSDF']; tc4 = gt.nodes.new('ShaderNodeTexCoord'); nz = gt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 1.2; nz.inputs['Detail'].default_value = 10
        gt.links.new(tc4.outputs['Object'], nz.inputs['Vector']); cr = gt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].color = H['lin']('#3b342d'); cr.color_ramp.elements[1].color = H['lin']('#8c7f70'); gt.links.new(nz.outputs['Fac'], cr.inputs[0]); gt.links.new(cr.outputs[0], gb.inputs['Base Color'])
        bm2 = bmesh.new(); ring2 = []
        for i, p in enumerate(top): ring2.append(bm2.verts.new((cx + (p.x - cx) * 0.86, cy + (p.y - cy) * 0.86, fb + cap * (0.6 + 0.5 * (noise.noise(p * 0.2) + 0.5)))))
        edge2 = [bm2.verts.new((cx + (p.x - cx) * 0.97, cy + (p.y - cy) * 0.97, fb + 0.05)) for p in top]
        for i in range(N): bm2.faces.new((edge2[i], edge2[(i + 1) % N], ring2[(i + 1) % N], ring2[i]))
        bm2.faces.new(ring2); bmesh.ops.subdivide_edges(bm2, edges=bm2.edges[:], cuts=3, use_grid_fill=True)
        for v in bm2.verts: v.co.z += 0.25 * noise.noise(v.co * 0.5)
        cob = _mesh_obj('debris_cap', bm2, g)
        rk = _mat('cap_rock', '#57514a', 0.9); rs = random.Random(seed)
        for k in range(70):
            a = rs.uniform(0, 2 * math.pi); rr = math.sqrt(rs.random()) * 0.8; p = top[int(a / (2 * math.pi) * N) % N]
            x = cx + (p.x - cx) * rr; y = cy + (p.y - cy) * rr; r_ = 0.15 + rs.random() ** 3 * 0.9
            bm3 = bmesh.new(); bmesh.ops.create_icosphere(bm3, subdivisions=1, radius=r_)
            for v in bm3.verts: v.co.z *= 0.6
            rob = _mesh_obj(f'cap_rock{k}', bm3, rk); rob.location = (x, y, fb + cap * 0.9 + r_ * 0.2)
    H['log'](f'iceberg: {Wd:g} x {Ld:g} m, draft {dr:g} m, freeboard {fb:g} m, debris cap {cap:g} m')
    return ob

# ---------------------------------------------------------------- instruments
def build_lidar(o):
    fps = H['fps']; c = o.get('color', '#47f0ff'); m = bpy.data.materials.new('lidar'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial'); em = t.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = H['lin'](c); tr = t.nodes.new('ShaderNodeBsdfTransparent'); mx = t.nodes.new('ShaderNodeMixShader')
    mx.inputs[0].default_value = 0.35; t.links.new(tr.outputs[0], mx.inputs[1]); t.links.new(em.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs['Surface'])
    _key(em.inputs['Strength'], 1, 0.0); t0 = int(o.get('t', 1) * fps); _key(em.inputs['Strength'], max(1, t0), 0.0); _key(em.inputs['Strength'], t0 + int(0.4 * fps), 6.0)
    if o.get('dur'): _key(em.inputs['Strength'], t0 + int(o['dur'] * fps), 6.0); _key(em.inputs['Strength'], t0 + int((o['dur'] + 0.4) * fps), 0.0)
    src = o.get('from', [0, 0, 60]); src = Vector(src) if isinstance(src, (list, tuple)) else Vector((0, 0, 60))
    x0, x1 = o.get('toX', [-30, 30]); z = o.get('z', 0.0); n = int(o.get('beams', 9)); bm = bmesh.new()
    for i in range(n):   # thin triangles from the sensor to the ground, plus the fan sheet
        x = x0 + (x1 - x0) * i / max(1, n - 1); a = bm.verts.new(src); b = bm.verts.new((src.x + x - 0.12, src.y, z)); cc = bm.verts.new((src.x + x + 0.12, src.y, z)); bm.faces.new((a, b, cc))
    a = bm.verts.new(src); b = bm.verts.new((src.x + x0, src.y, z)); cc = bm.verts.new((src.x + x1, src.y, z)); bm.faces.new((a, b, cc))
    ob = _mesh_obj('lidar', bm, m); ob.visible_shadow = False; return ob

def build_drill(o):
    x, y = o.get('at', [0, 0])[:2]; z0 = o.get('z', 2.6); mtl = _mat('drill_steel', '#c9c4b8', 0.35); red = _mat('drill_red', '#b3261e', 0.4)
    def cyl(name, p0, p1, r, mm):
        d = Vector(p1) - Vector(p0); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=r, radius2=r, depth=d.length)
        ob = _mesh_obj(name, bm, mm); ob.location = (Vector(p0) + Vector(p1)) / 2; ob.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); return ob
    for k in range(3):
        a = k * 2 * math.pi / 3; cyl(f'drill_leg{k}', (x + math.cos(a) * 1.6, y + math.sin(a) * 1.6, z0), (x, y, z0 + 4.2), 0.06, mtl)
    cyl('drill_mast', (x, y, z0), (x, y, z0 + 4.6), 0.09, red); cyl('drill_string', (x, y, z0 - o.get('depthM', 2.0)), (x, y, z0 + 1.2), 0.05, mtl)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((x + 1.0 + v.co.x * 0.9, y + v.co.y * 0.6, z0 + 0.3 + v.co.z * 0.6))
    _mesh_obj('drill_engine', bm, red)

def build_gravimeter(o):
    x, y = o.get('at', [0, 0])[:2]; z0 = o.get('z', 2.6); case = _mat('grav_case', '#e3a21a', 0.45); blk = _mat('grav_black', '#1b1b1d', 0.6)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((x + v.co.x * 0.55, y + v.co.y * 0.45, z0 + 0.65 + v.co.z * 0.5))
    _mesh_obj('gravimeter', bm, case)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.12, radius2=0.12, depth=0.25)
    ob = _mesh_obj('grav_dial', bm, blk); ob.location = (x, y, z0 + 1.0)
    for k in range(3):
        a = k * 2 * math.pi / 3; bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.03, radius2=0.03, depth=0.6)
        ob = _mesh_obj(f'grav_leg{k}', bm, blk); ob.location = (x + math.cos(a) * 0.35, y + math.sin(a) * 0.35, z0 + 0.15)

def build_sounding(o):
    fps = H['fps']; x, y = o.get('at', [0, 0])[:2]; D = o.get('depthM', 26.0); z0 = o.get('z', 0.3); line = _mat('sound_line', '#f2e94e', 0.4, emit='#f2e94e', emit_k=1.2); wt = _mat('sound_weight', '#2a2a2e', 0.3)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.05, radius2=0.05, depth=1.0)
    for v in bm.verts: v.co.z -= 0.5
    ln = _mesh_obj('sound_line', bm, line); ln.location = (x, y, z0)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.35, radius2=0.12, depth=0.8); w = _mesh_obj('sound_weight', bm, wt)
    t0, t1 = int(o.get('t', 1) * fps), int((o.get('t', 1) + o.get('dur', 2)) * fps)
    for f, d in ((1, 0.2), (max(1, t0), 0.2), (t1, D - 0.4 + z0)):
        ln.scale = (1, 1, d); ln.keyframe_insert('scale', frame=f); w.location = (x, y, z0 - d); w.keyframe_insert('location', frame=f)

KINDS = {'section': build_section, 'iceberg': build_iceberg, 'lidar': build_lidar, 'drill': build_drill, 'gravimeter': build_gravimeter, 'sounding': build_sounding}

# ---------------------------------------------------------------- D2: the cut. Everything that is NOT part of the section (place drape, water, surround,
# trees...) becomes transparent in front of the slice plane (y < y0) across the section width, fading in over [t, t+dur]: the camera can
# start top-down on the same view as the 2D map, dive to the waterline and the world in front of the cut falls away -> no hard cut.
CUT_WORLD = {'place', 'surround', 'water', 'waterfront', 'trees', 'ground'}
SECTION_PREFIXES = ('sec_', 'iceberg', 'debris_cap', 'cap_rock', 'lidar', 'drill_', 'grav', 'sound_')
def apply_cut(cut, center=(0.0, 0.0)):
    fps = H['fps']; W, L, D = cut['W'], cut['L'], cut['D']; t0 = int(cut.get('t', 2.0) * fps) + 1; t1 = t0 + max(1, int(cut.get('dur', 1.0) * fps))
    done = 0
    for m in bpy.data.materials:
        if not m.use_nodes or m.name.startswith(SECTION_PREFIXES) or m.name in ('lidar',): continue
        users = [o for o in bpy.data.objects if o.type == 'MESH' and any(s.material == m for s in o.material_slots)]
        # only the world around the section (place drape, surround, sea, trees, waterfront, OSM): never props / helicopters / characters
        if not users or not all(o.name.split('.')[0] in CUT_WORLD or o.name.startswith(('tree', 'osm_', 'buildings', 'waterfront', 'bld')) for o in users): continue
        t = m.node_tree; out = next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None) or next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if out is None or not out.inputs['Surface'].links: continue
        src = out.inputs['Surface'].links[0].from_socket
        geo = t.nodes.new('ShaderNodeNewGeometry'); sp = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(geo.outputs['Position'], sp.inputs[0])
        def mm(op, a, b=None):
            n = t.nodes.new('ShaderNodeMath'); n.operation = op
            (t.links.new(a, n.inputs[0]) if not isinstance(a, (int, float)) else n.inputs[0].__setattr__('default_value', a))
            if b is not None: (t.links.new(b, n.inputs[1]) if not isinstance(b, (int, float)) else n.inputs[1].__setattr__('default_value', b))
            return n.outputs[0]
        inY = mm('LESS_THAN', sp.outputs['Y'], center[1] + L / 2 + 0.5)   # in front of the slice AND over the box (else the box is in shadow)
        inX = mm('LESS_THAN', mm('ABSOLUTE', mm('SUBTRACT', sp.outputs['X'], center[0])), W / 2)
        inZ = mm('GREATER_THAN', sp.outputs['Z'], -D - 80)
        k = t.nodes.new('ShaderNodeValue'); k.outputs[0].default_value = 0.0; k.outputs[0].keyframe_insert('default_value', frame=max(1, t0))
        k.outputs[0].default_value = 1.0; k.outputs[0].keyframe_insert('default_value', frame=t1)
        fac = mm('MULTIPLY', mm('MULTIPLY', mm('MULTIPLY', inY, inX), inZ), k.outputs[0])
        tr = t.nodes.new('ShaderNodeBsdfTransparent'); mx = t.nodes.new('ShaderNodeMixShader'); t.links.new(fac, mx.inputs[0]); t.links.new(src, mx.inputs[1]); t.links.new(tr.outputs[0], mx.inputs[2])
        t.links.new(mx.outputs[0], out.inputs['Surface']); done += 1
    # the lower-res surround ring (1.5 m under the place) keeps the box in shadow: switch it off when the cut opens (camera is at the waterline then)
    sr = bpy.data.objects.get('surround')
    if sr is not None:
        sr.hide_render = False; sr.keyframe_insert('hide_render', frame=max(1, t0)); sr.hide_render = True; sr.keyframe_insert('hide_render', frame=t0 + 1)
    # the section's own surface pieces (ice slabs, water sheet, cut-face glass) appear only with the cut, else they poke through the map view
    for nm in ('sec_seaice', 'sec_surface', 'sec_glass'):
        m = bpy.data.materials.get(nm)
        if not m: continue
        t = m.node_tree; out = next((n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'), None)
        if out is None or not out.inputs['Surface'].links: continue
        src = out.inputs['Surface'].links[0].from_socket; k = t.nodes.new('ShaderNodeValue'); k.outputs[0].default_value = 1.0; k.outputs[0].keyframe_insert('default_value', frame=max(1, t0))
        k.outputs[0].default_value = 0.0; k.outputs[0].keyframe_insert('default_value', frame=t1)
        tr = t.nodes.new('ShaderNodeBsdfTransparent'); mx = t.nodes.new('ShaderNodeMixShader'); t.links.new(k.outputs[0], mx.inputs[0]); t.links.new(src, mx.inputs[1]); t.links.new(tr.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs['Surface'])
    import os as _os
    if _os.environ.get('VENOXAL_DEBUG_CUT'):
        for o_ in bpy.data.objects:
            if o_.type == 'MESH' and not o_.name.startswith(SECTION_PREFIXES): H['log']('cut-debug', o_.name, [s_.material.name for s_ in o_.material_slots if s_.material], [round(v, 1) for v in o_.dimensions], [round(v, 1) for v in o_.location])
    H['log'](f'cut: {done} materials fade out in front of the slice between {t0 / fps:.1f}s and {t1 / fps:.1f}s')
