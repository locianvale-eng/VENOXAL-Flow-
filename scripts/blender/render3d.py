"""Blender (bpy) renderer for Venoxal Flow.

Same spec shape as the in-app 3D scene (src/engine/scene3dRenderer.ts) plus real places, map hand-off and walking characters:
  origin [lon,lat], sky [top,bottom] | hdri (file or library id), sun {azimuth, elevation}, haze {start, end, color, strength}
  camera [{t, ease, map{center,zoom,pitch,bearing} | orbit{target,radius,azimuth,elevation} | pos+look, fov}]
  objects [{kind: place|terrain|water|ground|tree|house|walker|glb|box|sphere|cylinder|cone|torus, ...}]
Units are metres. Blender frame: X east, Y north, Z up. Old metre positions [x, y_up, z_south] map to (x, -z, y).
Geo positions are [lon, lat] (anything with `at`, or path points close to the origin) and use Web Mercator scaled by
cos(origin lat), i.e. exactly the 2D satellite map's pixels.

Usage: python render3d.py spec.json outdir --fps 30 --seconds 6 --res 540x960 [--samples 8] [--engine cycles|eevee]
       [--alpha] [--frames a-b] [--resume] [--threads N] [--tiles library/tiles] [--cache library/media/blender/place]
Writes outdir/f0001.png ... and prints one timing line per frame. Deterministic (fixed seeds). Needs `pip install bpy`.
"""
import sys, json, math, os, argparse, time, hashlib, zlib
import bpy, mathutils
import mathutils.noise
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument('spec'); ap.add_argument('out')
ap.add_argument('--fps', type=float, default=30); ap.add_argument('--seconds', type=float, default=0)
ap.add_argument('--res', default='540x960'); ap.add_argument('--samples', type=int, default=8)
ap.add_argument('--engine', default='cycles'); ap.add_argument('--alpha', action='store_true')
ap.add_argument('--frames', default='')          # "a-b" render only this frame range (1-based)
ap.add_argument('--resume', action='store_true')  # skip frames whose PNG already exists
ap.add_argument('--threads', type=int, default=0)
ap.add_argument('--tiles', default=''); ap.add_argument('--cache', default='')
ap.add_argument('--library', default='')
a = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])
spec = json.load(open(a.spec)); W, H = [int(x) for x in a.res.split('x')]
os.makedirs(a.out, exist_ok=True)
T0 = time.time()
def log(*m): print('[render3d]', *m, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.fps = int(round(a.fps))    # BEFORE any glTF import: imported actions are converted to this frame rate
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = W, H, 100
sc.render.film_transparent = a.alpha
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA' if a.alpha else 'RGB'
nframes = max(2, int(round((a.seconds or spec.get('duration', 6)) * a.fps)))

# ------------------------------------------------------------------ B6: render speed settings
eng = a.engine.lower()
if eng.startswith('eevee'):
    sc.render.engine = 'BLENDER_EEVEE'
    try:
        sc.eevee.taa_render_samples = max(8, a.samples); sc.eevee.use_shadows = True; sc.eevee.use_raytracing = False
    except Exception: pass
else:
    sc.render.engine = 'CYCLES'; cy = sc.cycles
    cy.device = 'CPU'; cy.samples = a.samples; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.04; cy.adaptive_min_samples = 0
    cy.use_denoising = True
    try: cy.denoiser = 'OPENIMAGEDENOISE'
    except Exception: pass
    try: cy.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    except Exception: pass
    cy.seed = 7; cy.use_animated_seed = False
    cy.max_bounces = 3; cy.diffuse_bounces = 1; cy.glossy_bounces = 1; cy.transmission_bounces = 1; cy.transparent_max_bounces = 3; cy.volume_bounces = 0
    cy.caustics_reflective = False; cy.caustics_refractive = False; cy.blur_glossy = 1.0
    cy.texture_limit_render = '4096'
    sc.render.use_persistent_data = True
    sc.render.use_simplify = True; sc.render.simplify_subdivision_render = 1
try: sc.render.threads_mode = 'FIXED' if a.threads else 'AUTO'; sc.render.threads = a.threads or 1
except Exception: pass
VIEW = spec.get('view', 'Khronos PBR Neutral' if any(o.get('kind') == 'place' for o in spec.get('objects', [])) else 'AgX')   # PBR Neutral keeps satellite colours (= the 2D map) and still rolls off bright sky + sun glints
try: sc.view_settings.view_transform = VIEW; sc.view_settings.look = spec.get('look', 'None') if VIEW == 'AgX' else 'None'
except Exception: pass
sc.view_settings.exposure = spec.get('exposure', 0.0)

# ------------------------------------------------------------------ helpers
def hex2rgba(h, al=1.0):
    if isinstance(h, (list, tuple)): return tuple(h[:3]) + (al,)
    h = (h or '#888888').lstrip('#'); h = ''.join(c * 2 for c in h) if len(h) == 3 else h
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)) + (al,)
def srgb2lin(c): return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c[:3]) + (c[3],)
def lin(h): return srgb2lin(hex2rgba(h))
def mat(color, rough=0.7, metal=0.0, name='m'):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(color); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m
def smooth(u): u = min(1.0, max(0.0, u)); return u * u * (3 - 2 * u)

R_EARTH = 6378137.0; CIRC = 2 * math.pi * R_EARTH
def merc(lon, lat):
    lat = max(-85.05, min(85.05, lat)); return math.radians(lon) * R_EARTH, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R_EARTH

# geo frame: origin = first place centre, else spec.origin
places = [o for o in spec.get('objects', []) if o.get('kind') == 'place']
if places:
    bb = places[0]['bbox']; ORIGIN = ((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2)
else:
    ORIGIN = tuple(spec.get('origin') or (0.0, 0.0))
MX0, MY0 = merc(*ORIGIN); K0 = math.cos(math.radians(ORIGIN[1]))
def ll2xy(lon, lat): mx, my = merc(lon, lat); return ((mx - MX0) * K0, (my - MY0) * K0)
def xy2ll(x, y):
    mx, my = x / K0 + MX0, y / K0 + MY0
    return math.degrees(mx / R_EARTH), math.degrees(2 * math.atan(math.exp(my / R_EARTH)) - math.pi / 2)
GEO_FRAME = bool(places) or bool(spec.get('origin'))
def is_ll(p):
    # [lon, lat] only when the scene has a geo frame (a place or spec.origin) and the point is within 2 deg of it;
    # otherwise lists are metres ([x, y_up, z_south] or [x, z_south])
    return GEO_FRAME and isinstance(p, (list, tuple)) and len(p) >= 2 and abs(p[0] - ORIGIN[0]) < 2 and abs(p[1] - ORIGIN[1]) < 2
def P(v): return Vector((v[0], -v[2], v[1]))      # old metre convention [x, y_up, z_south]
def to_xy(p):
    """[lon,lat] | {at:[lon,lat]} | [x, z_south] metres -> (x, y) Blender metres"""
    if isinstance(p, dict): p = p.get('at') or p.get('pos')
    if is_ll(p): return ll2xy(p[0], p[1])
    if len(p) >= 3: return (p[0], -p[2])
    return (p[0], -p[1])

# ------------------------------------------------------------------ tiles (Terrarium heights, satellite drape) without PIL
TILES = a.tiles or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/tiles')
def tile_rgba(path):
    im = bpy.data.images.load(path, check_existing=False); im.colorspace_settings.name = 'Non-Color'
    w, h = im.size; px = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(px)
    bpy.data.images.remove(im)
    return np.flipud(px.reshape(h, w, 4))          # row 0 = top (north)
def tile_range(bbox, z):
    n = 2 ** z
    def txy(lon, lat):
        mx, my = merc(lon, lat); return ((mx / CIRC) + 0.5) * n, (0.5 - my / CIRC) * n
    x0, y0 = txy(bbox[0], bbox[3]); x1, y1 = txy(bbox[2], bbox[1])
    return int(math.floor(x0)), int(math.floor(y0)), int(math.floor(x1)), int(math.floor(y1))
def mosaic(source, bbox, z, ext):
    tx0, ty0, tx1, ty1 = tile_range(bbox, z)
    out = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256, 4), np.float32); miss = 0
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            f = os.path.join(TILES, source, str(z), str(tx), f'{ty}.{ext}')
            if not os.path.exists(f):   # derived tiles (chains, upsampled mosaics) are .jpg, mosaics are .png: accept either
                alt_ = os.path.join(TILES, source, str(z), str(tx), f'{ty}.{"png" if ext == "jpg" else "jpg"}')
                if os.path.exists(alt_): f = alt_
            if not os.path.exists(f) and source not in ('terrarium', 'demauto', 'cop30', 'arcticdem'):       # drape: nearest coarser tile, up-scaled (like the 2D map)
                done = False
                for dz in (1, 2, 3, 4):
                    pf = os.path.join(TILES, source, str(z - dz), str(tx >> dz), f'{ty >> dz}.{ext}')
                    if not os.path.exists(pf): pf = pf[:-len(ext)] + ('png' if ext == 'jpg' else 'jpg')
                    if os.path.exists(pf):
                        sz_ = 256 >> dz; px0 = (tx - ((tx >> dz) << dz)) * sz_; py0 = (ty - ((ty >> dz) << dz)) * sz_
                        sub = tile_rgba(pf)[py0:py0 + sz_, px0:px0 + sz_]; out[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = np.repeat(np.repeat(sub, 1 << dz, 0), 1 << dz, 1); done = True; break
                if done: continue
            if not os.path.exists(f):
                miss += 1
                if source in ('terrarium', 'demauto', 'cop30', 'arcticdem'): out[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = (128 / 255, 0, 0, 1)   # Terrarium encoding of 0 m: missing = sea level, not a -32 km pit
                continue
            out[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = tile_rgba(f)
    if miss: log(f'WARNING {miss} {source} tiles missing at z{z}' + (' (filled with sea level)' if source in ('terrarium', 'demauto', 'cop30', 'arcticdem') else ''))
    return out, tx0, ty0
def merc_to_px(mx, my, z, tx0, ty0):
    n = 256 * 2 ** z; return ((mx / CIRC) + 0.5) * n - 0.5 - tx0 * 256, (0.5 - my / CIRC) * n - 0.5 - ty0 * 256
def bilinear(img, gx, gy):
    h, w = img.shape[:2]; gx = np.clip(gx, 0, w - 1.001); gy = np.clip(gy, 0, h - 1.001)
    x0 = gx.astype(np.int64); y0 = gy.astype(np.int64); fx = gx - x0; fy = gy - y0
    if img.ndim == 3: fx = fx[..., None]; fy = fy[..., None]
    return (img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy) + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy
def box_blur(a2, r):
    if r < 1: return a2
    k = 2 * r + 1; p = np.pad(a2, r, mode='edge'); c = p.cumsum(0).cumsum(1); c = np.pad(c, ((1, 0), (1, 0)))
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)

def open_sea(water, ds=6, min_frac=0.012, speck_frac=0.0025):
    """A1: water connected to the OPEN SEA (touches the frame / bbox edge, or a body >= min_frac of the area) + distance to the coast.
    Same rules as openSeaMask() in tileRenderer.ts (2D map). water: float/bool HxW. -> (open 0..1 HxW, coast distance in pixels HxW)"""
    H, W = water.shape; h, w = max(2, H // ds), max(2, W // ds); n = h * w
    g = (box_blur(water.astype(np.float32), ds // 2)[ds // 2:h * ds:ds, ds // 2:w * ds:ds][:h, :w] > 0.5)
    def comps(target):
        lab = np.zeros((h, w), np.int32); out = []; cur = 0
        for sy in range(h):
            for sx in range(w):
                if g[sy, sx] != target or lab[sy, sx]: continue
                cur += 1; st = [(sy, sx)]; lab[sy, sx] = cur; mem = []; edge = False
                while st:
                    y, x = st.pop(); mem.append((y, x))
                    if y == 0 or x == 0 or y == h - 1 or x == w - 1: edge = True
                    for ny, nx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                        if 0 <= ny < h and 0 <= nx < w and g[ny, nx] == target and not lab[ny, nx]: lab[ny, nx] = cur; st.append((ny, nx))
                out.append((mem, edge))
        return out
    for mem, edge in comps(False):                       # tiny land specks that do not touch the edge are not coast
        if not edge and len(mem) < max(6, speck_frac * n):
            for y, x in mem: g[y, x] = True
    op = np.zeros((h, w), np.float32)
    for mem, edge in comps(True):
        if edge or len(mem) >= min_frac * n:
            for y, x in mem: op[y, x] = 1
    # chamfer distance to land inside the open sea (grid cells)
    INF = 1e6; d = np.where(g, INF, 0.0).astype(np.float32)
    for y in range(h):
        for x in range(w):
            v = d[y, x]
            if v == 0: continue
            if x > 0: v = min(v, d[y, x - 1] + 1)
            if y > 0:
                v = min(v, d[y - 1, x] + 1)
                if x > 0: v = min(v, d[y - 1, x - 1] + 1.4142)
                if x < w - 1: v = min(v, d[y - 1, x + 1] + 1.4142)
            d[y, x] = v
    for y in range(h - 1, -1, -1):
        for x in range(w - 1, -1, -1):
            v = d[y, x]
            if v == 0: continue
            if x < w - 1: v = min(v, d[y, x + 1] + 1)
            if y < h - 1:
                v = min(v, d[y + 1, x] + 1)
                if x < w - 1: v = min(v, d[y + 1, x + 1] + 1.4142)
                if x > 0: v = min(v, d[y + 1, x - 1] + 1.4142)
            d[y, x] = v
    d = np.minimum(d, 1e3)
    for _ in range(3): d = box_blur(d, 1)
    up = lambda a: bilinear(a, (np.arange(W) + 0.5) / ds - 0.5 + np.zeros((H, 1)), (np.arange(H)[:, None] + 0.5) / ds - 0.5 + np.zeros((1, W)))
    return np.clip(up(box_blur(op, 1)), 0, 1).astype(np.float32), (up(d) * ds).astype(np.float32)
def water_weight(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]; l = 0.299 * r + 0.587 * g + 0.114 * b
    ss = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
    w = ss(-0.02, 0.05, b - np.maximum(r, g * 0.92)) * (1 - ss(0.26, 0.45, l)) * ss(-0.10, -0.01, b - np.maximum(r, g))
    dark = (1 - ss(0.07, 0.16, l)) * ss(-0.03, 0.0, b - np.maximum(r, g))      # very dark deep sea (same as tileRenderer.ts)
    return np.maximum(w, dark)
def np_image(name, arr, colorspace='sRGB', save=None):
    h, w = arr.shape[:2]; rgba = arr if arr.shape[2] == 4 else np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2)
    im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False); im.colorspace_settings.name = colorspace
    im.pixels.foreach_set(np.ascontiguousarray(np.flipud(rgba)).ravel().astype(np.float32))
    if save: im.filepath_raw = save; im.file_format = 'PNG'; im.save()
    im.pack() if not save else None
    return im

# ------------------------------------------------------------------ world: HDRI or physical sky + sun
sun_spec = spec.get('sun') or {}
SUN_AZ, SUN_EL = math.radians(sun_spec.get('azimuth', 135)), math.radians(sun_spec.get('elevation', 42))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
bg = nt.nodes.new('ShaderNodeBackground'); wout = nt.nodes.new('ShaderNodeOutputWorld'); nt.links.new(bg.outputs[0], wout.inputs[0])
hdri = spec.get('hdri')
def lib_file(item_id):
    idx = os.path.join(a.library or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library'), 'index.json')
    try:
        for it in json.load(open(idx))['items']:
            if it['id'] == item_id: return os.path.join(os.path.dirname(idx), it['file'])
    except Exception: pass
    return None
hdri_file = (hdri if isinstance(hdri, str) and os.path.exists(hdri) else lib_file(hdri) if isinstance(hdri, str) else (hdri or {}).get('file')) if hdri else None
if hdri_file and os.path.exists(hdri_file):
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); env = nt.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(hdri_file); nt.links.new(tc.outputs['Generated'], mp.inputs[0]); nt.links.new(mp.outputs[0], env.inputs[0])
    mp.inputs['Rotation'].default_value[2] = math.radians((hdri if isinstance(hdri, dict) else {}).get('rotation', 0))
    nt.links.new(env.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = (hdri if isinstance(hdri, dict) else {}).get('strength', 1.0)
    log('world: HDRI', os.path.basename(hdri_file))
elif spec.get('skyModel', 'physical') == 'physical' and not spec.get('sky'):
    sky = nt.nodes.new('ShaderNodeTexSky')
    for t_ in ('MULTIPLE_SCATTERING', 'NISHITA', 'HOSEK_WILKIE'):
        try: sky.sky_type = t_; break
        except Exception: pass
    try:
        sky.sun_elevation = SUN_EL; sky.sun_rotation = math.pi / 2 - SUN_AZ + math.pi; sky.sun_disc = False
        sky.altitude = 200; sky.air_density = 1.0; sky.dust_density = spec.get('dust', 1.0)
    except Exception: pass
    nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = spec.get('skyStrength', 0.35)
else:
    skyc = spec.get('sky') or ['#5d9bd6', '#e6f1fa']
    tc, sep, ramp = nt.nodes.new('ShaderNodeTexCoord'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], ramp.inputs[0])
    ramp.color_ramp.elements[0].color = lin(skyc[1]); ramp.color_ramp.elements[1].color = lin(skyc[0]); ramp.color_ramp.elements[0].position = 0.45; ramp.color_ramp.elements[1].position = 0.75
    nt.links.new(ramp.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 1.1
ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = sun_spec.get('energy', 3.6); ld.angle = math.radians(sun_spec.get('softness', 2.0))
ld.color = srgb2lin(hex2rgba(sun_spec.get('color', '#fff4e6')))[:3]
try: ld.specular_factor = sun_spec.get('glint', 0.35)   # softer sun glint on water
except Exception: pass
lo = bpy.data.objects.new('sun', ld); sc.collection.objects.link(lo)
# azimuth: compass degrees the sun shines FROM (0 = north, 90 = east)
sdir = Vector((math.sin(SUN_AZ) * math.cos(SUN_EL), math.cos(SUN_AZ) * math.cos(SUN_EL), math.sin(SUN_EL)))
lo.rotation_euler = (-sdir).to_track_quat('-Z', 'Y').to_euler()

# distance haze for the big surfaces (terrain + water): mix toward the haze colour by camera distance
# Like the 2D map: haze starts just past the look point and grows toward the horizon; it is OFF below 15 deg pitch and full at 45+.
# Distances are relative to the camera->look distance, updated every frame (HAZE_NODES), so a high top-down shot stays clear.
HZ = spec.get('haze', {}) if spec.get('haze') is not False else None
HAZE_NODES = []
# (socket, value at pitch 0, value at pitch >= 30): top-down frames look exactly like the flat 2D map, tilted ones get 3D light
PITCH_MIX = []
def add_haze(m, out_socket):
    if HZ is None: return out_socket
    t = m.node_tree; cam = t.nodes.new('ShaderNodeCameraData'); mr = t.nodes.new('ShaderNodeMapRange')
    mr.inputs[1].default_value = 1e9; mr.inputs[2].default_value = 2e9
    mr.inputs[3].default_value = 0; mr.inputs[4].default_value = 0.0; HAZE_NODES.append(mr)
    t.links.new(cam.outputs['View Distance'], mr.inputs[0])
    em = t.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = lin(HZ.get('color', '#b9cde0')); em.inputs[1].default_value = HZ.get('brightness', 1.0)
    mx = t.nodes.new('ShaderNodeMixShader'); t.links.new(mr.outputs[0], mx.inputs[0]); t.links.new(out_socket, mx.inputs[1]); t.links.new(em.outputs[0], mx.inputs[2])
    return mx.outputs[0]

def _n(t, kind, **kw):
    nd = t.nodes.new(kind)
    for k, v in kw.items():
        if k == 'op': nd.operation = v
        elif k == 'dt': nd.data_type = v
        elif k == 'bt': nd.blend_type = v
        else: nd.inputs[k].default_value = v
    return nd
def _mm(t, op, a, b=None, clamp=False):
    n = t.nodes.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
    for i, x in enumerate((a, b)):
        if x is None: continue
        if isinstance(x, (int, float)): n.inputs[i].default_value = x
        else: t.links.new(x, n.inputs[i])
    return n.outputs[0]

# ------------------------------------------------------------------ B1: real place terrain
GROUND = []            # objects the characters/props snap to
WATER_LEVEL = spec.get('waterLevel', 0.0)
place_info = None
INFOS = {}
CACHE = a.cache or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/media/blender/place')
def build_place(o, name='place', lower=0.0, segs=None):
    global place_info
    bbox, zd, zs, src = o['bbox'], o['demZoom'], o['drapeZoom'], o.get('drapeSource', 'eox')
    key = hashlib.sha1(json.dumps([bbox, zd, zs, src, o.get('landMin', 0.4), 'v5', o.get('bathymetry', False), bool(o.get('seaIce'))] + ([o['demSource']] if o.get('demSource', 'terrarium') != 'terrarium' else [])).encode()).hexdigest()[:12]
    cdir = os.path.join(CACHE, key); os.makedirs(cdir, exist_ok=True)
    # heights (Terrarium) -> metres
    dem, dtx, dty = mosaic(o.get('demSource', 'terrarium'), bbox, zd, 'png'); b8 = np.round(dem[..., :3] * 255)
    hgt = b8[..., 0] * 256 + b8[..., 1] + b8[..., 2] / 256 - 32768
    hgt = np.where(hgt < -11000, 0.0, hgt)       # Terrarium nodata (-32768) = sea level
    if o.get('seaIce'): hgt = np.maximum(hgt, 0.05)   # D2: ice-covered sea: the satellite ice IS the surface (only dark open leads stay water)
    # drape (same Web Mercator pixels as the 2D map)
    ext = 'jpg'
    drape_f = os.path.join(cdir, 'drape.png'); wmap_f = os.path.join(cdir, 'water.png')
    dr, stx, sty = mosaic(src, bbox, zs, ext)
    rgb = dr[..., :3]
    # crop the drape to the bbox (keeps the texture small)
    mxw, myn = merc(bbox[0], bbox[3]); mxe, mys = merc(bbox[2], bbox[1])
    cx0, cy0 = merc_to_px(mxw, myn, zs, stx, sty); cx1, cy1 = merc_to_px(mxe, mys, zs, stx, sty)
    cx0, cy0 = max(0, int(cx0) - 1), max(0, int(cy0) - 1); cx1, cy1 = min(rgb.shape[1] - 1, int(cx1) + 2), min(rgb.shape[0] - 1, int(cy1) + 2)
    rgb = rgb[cy0:cy1 + 1, cx0:cx1 + 1]; Dh, Dw = rgb.shape[:2]
    # satellite water mask (same colour test as the 2D map), smoothed -> decides sea vs land at the coast
    ww = water_weight(rgb); big = box_blur(ww, max(2, Dw // 60)); wmask = np.clip((box_blur(ww, 1) - 0.35) / 0.4, 0, 1) * np.clip((big - 0.12) / 0.38, 0, 1)
    if src == 'dem':  # offline test drape is made FROM the heights: use them directly
        pass
    # per drape pixel height (for depth / foam): sample the DEM at the drape pixel centres
    jj, ii = np.meshgrid(np.arange(Dw), np.arange(Dh))
    gx_m = ((jj + cx0 + 0.5 + stx * 256) / (256 * 2 ** zs) - 0.5) * CIRC; gy_m = (0.5 - (ii + cy0 + 0.5 + sty * 256) / (256 * 2 ** zs)) * CIRC
    hx, hy = merc_to_px(gx_m, gy_m, zd, dtx, dty); hd = bilinear(hgt.astype(np.float32), hx, hy)
    water = np.maximum(wmask, (hd < -2).astype(np.float32) * (1 - np.clip(box_blur(1 - ww, 2) * 3, 0, 1)))  # deep DEM sea where the picture is ambiguous
    if src == 'dem': water = (hd <= 0.5).astype(np.float32)
    if o.get('seaIce'): water = wmask.astype(np.float32)
    water = box_blur(water.astype(np.float32), 1)
    # A1: only water connected to the open sea is sea; ponds / marsh / parking lots stay as the satellite photo shows them
    openm, coast_d = open_sea(water > 0.5)
    water = (water * np.clip((openm - 0.35) / 0.6, 0, 1)).astype(np.float32)
    # 'depth' for the water colour = the 2D map's sea grade (tileRenderer.ts): mid -> deep by distance from land, a soft low-saturation
    # shallow band (40 ref px) along the coast. Window sizes are in screen px of the hand-off zoom (seaZoom, default 14 = 1080 px wide).
    sz = 2.0 ** (zs - o.get('seaZoom', 14))
    sst = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
    wf_near = box_blur(water, max(1, int(2 ** 5.5 * sz / 2))); wf_far = box_blur(water, max(2, int(2 ** 7.5 * sz / 2)))
    shore = np.clip((1 - sst(0, 1, wf_near)) * 2 - 0.15, 0, 1)
    depth = 0.8 - 0.45 * sst(0, 0.35, shore)
    depth = depth + (0.8 - depth) * 0.35 * (1 - sst(0, 0.25, 1 - sst(0, 1, wf_far)))
    band = 1 - sst(4, 40, coast_d / sz)                        # coast distance in ref (screen) px
    depth = np.clip(depth * (1 - 0.3 * band), 0, 1)
    if o.get('bathymetry'): depth = np.maximum(depth, np.clip(-hd, 0, 60) / 60.0)
    land_blur = box_blur(1 - water, max(1, Dw // 300)); foam = np.clip((land_blur - 0.02) / 0.25, 0, 1) * water
    # ground classes from the drape colour: vegetation (green excess), built / paved (low saturation, bright enough), the rest = bare / rock
    mx_, mn_ = rgb.max(-1), rgb.min(-1); sat_ = (mx_ - mn_) / np.maximum(mx_, 1e-3); exg = 2 * rgb[..., 1] - rgb[..., 0] - rgb[..., 2]
    veg = np.clip((exg - 0.015) / 0.09, 0, 1) * (1 - water); urb = np.clip(1 - sat_ / 0.16, 0, 1) * np.clip((mx_ - 0.22) / 0.2, 0, 1) * (1 - veg) * (1 - water)
    veg = box_blur(veg.astype(np.float32), 1); urb = box_blur(urb.astype(np.float32), 1)
    cls_f = os.path.join(cdir, 'class.png')
    if not os.path.exists(cls_f): np_image('classmap', np.stack([veg, urb, np.clip(1 - veg - urb, 0, 1) * (1 - water)], -1).astype(np.float32), 'Non-Color', cls_f)
    cls_im = bpy.data.images.load(cls_f); cls_im.colorspace_settings.name = 'Non-Color'
    if not os.path.exists(drape_f): np_image('drape', rgb, 'sRGB', drape_f)
    if not os.path.exists(wmap_f): np_image('watermap', np.stack([water, depth, foam], -1).astype(np.float32), 'Non-Color', wmap_f)
    drape_im = bpy.data.images.load(drape_f); wmap_im = bpy.data.images.load(wmap_f); wmap_im.colorspace_settings.name = 'Non-Color'
    # grid mesh over the bbox
    x0, y0 = ll2xy(bbox[0], bbox[1]); x1, y1 = ll2xy(bbox[2], bbox[3])
    nx = segs or o.get('segments', 360); ny = max(8, int(round(nx * (y1 - y0) / (x1 - x0))))
    xs = np.linspace(x0, x1, nx + 1); ys = np.linspace(y0, y1, ny + 1); X, Y = np.meshgrid(xs, ys)
    MX = X / K0 + MX0; MY = Y / K0 + MY0
    hx, hy = merc_to_px(MX, MY, zd, dtx, dty); Z = bilinear(hgt.astype(np.float32), hx, hy)
    ux, uy = merc_to_px(MX, MY, zs, stx, sty); U = (ux - cx0 + 0.5) / Dw; V = 1 - (uy - cy0 + 0.5) / Dh
    wv = bilinear(water, ux - cx0, uy - cy0)
    # sea level clips to water: picture-water stays below the water plane, picture-land above it
    land_min = o.get('landMin', 0.4)
    Z = np.where(wv > 0.5, np.minimum(Z, WATER_LEVEL - 0.6 - 4 * (wv - 0.5)), np.maximum(Z, WATER_LEVEL + land_min * (1 - wv)))
    Z = Z * o.get('exaggerate', 1.0) - lower
    verts = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
    idx = np.arange((nx + 1) * (ny + 1)).reshape(ny + 1, nx + 1)
    q = np.stack([idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()], 1)
    me = bpy.data.meshes.new(name); me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    me.loops.add(len(q) * 4); me.polygons.add(len(q))
    me.loops.foreach_set('vertex_index', q.astype(np.int32).ravel())
    me.polygons.foreach_set('loop_start', (np.arange(len(q)) * 4).astype(np.int32)); me.polygons.foreach_set('loop_total', np.full(len(q), 4, np.int32))
    me.update(calc_edges=True); me.validate()
    me.polygons.foreach_set('use_smooth', np.ones(len(q), bool))
    uvl = me.uv_layers.new(name='uv'); uvv = np.stack([U.ravel(), V.ravel()], 1)[q.ravel()]
    uvl.data.foreach_set('uv', uvv.astype(np.float32).ravel())
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    # material: satellite drape (+ a little emission so the colours stay close to the 2D map) + micro bump
    m = bpy.data.materials.new(name + '_m'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
    tex = t.nodes.new('ShaderNodeTexImage'); tex.image = drape_im; tex.interpolation = o.get('interp', 'Linear'); tex.extension = 'EXTEND'
    hsv = t.nodes.new('ShaderNodeHueSaturation'); hsv.inputs['Saturation'].default_value = o.get('sat', 1.1); hsv.inputs['Value'].default_value = o.get('value', 1.0)
    t.links.new(tex.outputs[0], hsv.inputs['Color'])
    # close-range detail: metre-scale colour variation so the low-res drape is not a flat colour when the camera is on the
    # ground (it averages out from above, so the top-down hand-off frame is unchanged)
    col_out = hsv.outputs[0]; dk = o.get('detail', 0.35)
    if dk > 0:
        oc = t.nodes.new('ShaderNodeTexCoord')
        n1 = t.nodes.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 0.45; n1.inputs['Detail'].default_value = 6; n1.inputs['Roughness'].default_value = 0.6
        n2 = t.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 0.035; n2.inputs['Detail'].default_value = 3
        t.links.new(oc.outputs['Object'], n1.inputs['Vector']); t.links.new(oc.outputs['Object'], n2.inputs['Vector'])
        mxn = t.nodes.new('ShaderNodeMath'); mxn.operation = 'MULTIPLY_ADD'; mxn.inputs[1].default_value = 0.6
        t.links.new(n1.outputs['Fac'], mxn.inputs[0]); t.links.new(n2.outputs['Fac'], mxn.inputs[2])   # n1*0.6 + n2
        rmp = t.nodes.new('ShaderNodeMapRange'); rmp.inputs[1].default_value = 0.45; rmp.inputs[2].default_value = 1.15
        rmp.inputs[3].default_value = 1 - dk; rmp.inputs[4].default_value = 1 + dk * 0.6
        t.links.new(mxn.outputs[0], rmp.inputs[0])
        mul = t.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1.0
        t.links.new(hsv.outputs[0], mul.inputs[6]); t.links.new(rmp.outputs[0], mul.inputs[7]); col_out = mul.outputs[2]
    # ---- close-range ground: classes (vegetation / paved / bare) from the satellite colour get their own metre- and centimetre-scale
    # pattern (grass blades + clumps, asphalt speckle, soil grain), faded out with camera distance so top-down shots keep the map look
    gk = o.get('groundDetail', 1.0)
    oc2 = t.nodes.new('ShaderNodeTexCoord'); cam_z = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(oc2.outputs['Camera'], cam_z.inputs[0])
    near = _mm(t, 'SUBTRACT', 1.0, _mm(t, 'DIVIDE', _mm(t, 'ABSOLUTE', cam_z.outputs['Z']), o.get('groundDetailDistance', 450.0)), clamp=True)
    pmp = t.nodes.new('ShaderNodeMapping'); pmp.vector_type = 'POINT'
    pmp.inputs['Location'].default_value = (-x0 / (x1 - x0), -y0 / (y1 - y0), 0); pmp.inputs['Scale'].default_value = (1 / (x1 - x0), 1 / (y1 - y0), 1)
    t.links.new(oc2.outputs['Object'], pmp.inputs[0])
    clt = t.nodes.new('ShaderNodeTexImage'); clt.image = cls_im; clt.extension = 'EXTEND'; clt.interpolation = 'Linear'; t.links.new(pmp.outputs[0], clt.inputs[0])
    csep = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(clt.outputs['Color'], csep.inputs[0])
    fineN = t.nodes.new('ShaderNodeTexNoise'); fineN.inputs['Scale'].default_value = 70.0; fineN.inputs['Detail'].default_value = 10; fineN.inputs['Roughness'].default_value = 0.68; t.links.new(oc2.outputs['Object'], fineN.inputs['Vector'])
    clumpN = t.nodes.new('ShaderNodeTexVoronoi'); clumpN.inputs['Scale'].default_value = 9.0; t.links.new(oc2.outputs['Object'], clumpN.inputs['Vector'])
    patchN = t.nodes.new('ShaderNodeTexNoise'); patchN.inputs['Scale'].default_value = 3.2; patchN.inputs['Detail'].default_value = 5; t.links.new(oc2.outputs['Object'], patchN.inputs['Vector'])
    def rng(src, a0, a1, b0, b1):
        r_ = t.nodes.new('ShaderNodeMapRange'); r_.inputs[1].default_value = a0; r_.inputs[2].default_value = a1; r_.inputs[3].default_value = b0; r_.inputs[4].default_value = b1; r_.clamp = True; t.links.new(src, r_.inputs[0]); return r_.outputs[0]
    grass_m = _mm(t, 'MULTIPLY', _mm(t, 'MULTIPLY', rng(fineN.outputs['Fac'], 0.32, 0.72, 0.62, 1.32), rng(patchN.outputs['Fac'], 0.3, 0.7, 0.8, 1.2)), rng(clumpN.outputs['Distance'], 0.0, 0.6, 0.78, 1.12))
    urban_m = rng(fineN.outputs['Fac'], 0.3, 0.7, 0.82, 1.12)
    bare_m = _mm(t, 'MULTIPLY', rng(fineN.outputs['Fac'], 0.3, 0.7, 0.7, 1.25), rng(patchN.outputs['Fac'], 0.3, 0.7, 0.85, 1.15))
    mulv = _mm(t, 'ADD', _mm(t, 'ADD', _mm(t, 'MULTIPLY', grass_m, csep.outputs['Red']), _mm(t, 'MULTIPLY', urban_m, csep.outputs['Green'])), _mm(t, 'MULTIPLY', bare_m, csep.outputs['Blue']))
    mulv = _mm(t, 'ADD', 1.0, _mm(t, 'MULTIPLY', _mm(t, 'SUBTRACT', mulv, 1.0), _mm(t, 'MULTIPLY', near, gk)))
    # grass tint: pull vegetation colour toward a fresher green close up
    gmix = t.nodes.new('ShaderNodeMix'); gmix.data_type = 'RGBA'; gmix.blend_type = 'MIX'
    t.links.new(_mm(t, 'MULTIPLY', _mm(t, 'MULTIPLY', _mm(t, 'MULTIPLY', csep.outputs['Red'], 1.6, clamp=True), near), 0.85 * gk, clamp=True), gmix.inputs['Factor']); t.links.new(col_out, gmix.inputs['A']); gmix.inputs['B'].default_value = lin(o.get('grassColor', '#6a8c2f'))
    cmul = t.nodes.new('ShaderNodeMix'); cmul.data_type = 'RGBA'; cmul.blend_type = 'MULTIPLY'; cmul.inputs['Factor'].default_value = 1.0
    t.links.new(gmix.outputs['Result'], cmul.inputs['A']); cmul.inputs['B'].default_value = (1, 1, 1, 1)
    vmul = t.nodes.new('ShaderNodeCombineColor'); [t.links.new(mulv, vmul.inputs[i_]) for i_ in range(3)]; t.links.new(vmul.outputs[0], cmul.inputs['B'])
    col_out = cmul.outputs['Result']
    t.links.new(col_out, b.inputs['Base Color'])
    rgh_ = _mm(t, 'SUBTRACT', 0.97, _mm(t, 'MULTIPLY', csep.outputs['Green'], 0.28)); t.links.new(rgh_, b.inputs['Roughness'])
    nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = o.get('bumpScale', 900.0); nz.inputs['Detail'].default_value = 2
    bump = t.nodes.new('ShaderNodeBump'); bump.inputs['Distance'].default_value = 0.5
    t.links.new(_mm(t, 'MULTIPLY', _mm(t, 'MULTIPLY', near, o.get('bump', 0.25) + 0.55 * gk), 1.0), bump.inputs['Strength'])
    blades = _mm(t, 'ADD', nz.outputs['Fac'], _mm(t, 'MULTIPLY', fineN.outputs['Fac'], _mm(t, 'ADD', _mm(t, 'MULTIPLY', csep.outputs['Red'], 2.2), 0.6)))
    t.links.new(blades, bump.inputs['Height']); t.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    em = t.nodes.new('ShaderNodeEmission'); t.links.new(col_out, em.inputs[0]); em.inputs[1].default_value = 1.0
    mix = t.nodes.new('ShaderNodeMixShader'); mix.inputs[0].default_value = o.get('drapeEmission', 0.5)
    PITCH_MIX.append((mix.inputs[0], o.get('handoffEmission', 1.0), o.get('drapeEmission', 0.5)))
    t.links.new(b.outputs[0], mix.inputs[1]); t.links.new(em.outputs[0], mix.inputs[2])
    t.links.new(add_haze(m, mix.outputs[0]), t.nodes['Material Output'].inputs[0])
    ob.data.materials.append(m)
    GROUND.append(ob)
    info = {'bbox': bbox, 'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1, 'wmap': wmap_im, 'obj': ob, 'cls': np.stack([veg, urb], -1),
            'hd': hd.astype(np.float32), 'water': water, 'map': (zs, stx, sty, cx0, cy0, Dw, Dh)}
    INFOS[name] = info
    if place_info is None: place_info = info
    log(f'place {name}: {nx}x{ny} grid, drape {Dw}x{Dh} ({src} z{zs}), dem z{zd}, heights {Z.min():.0f}..{Z.max():.0f} m')
    return ob

OCEAN = None
def build_water(o):
    """B3+ water: 4-scale directional wave normals (swell, waves, chop, ripples; fade with distance so far water stays calm and
    alias-free), real depth colour (same 3-colour ramp as the 2D map for the hand-off), Fresnel sky reflection + sun glitter from
    the Principled BSDF, white caps on steep crests, animated lapping foam along the shore, subsurface-looking shallows,
    optional Ocean-modifier displacement patch (`ocean`) for real 3D waves and wake-like foam."""
    global OCEAN
    size = o.get('size', 60000)
    bpy.ops.mesh.primitive_plane_add(size=size); ob = bpy.context.active_object; ob.name = 'water'
    ob.location = (0, 0, WATER_LEVEL)
    m = bpy.data.materials.new('water'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = o.get('roughness', 0.045); b.inputs['IOR'].default_value = 1.333
    try: b.inputs['Specular IOR Level'].default_value = o.get('specular', 0.5)
    except Exception: pass
    deep, mid, shallow = lin(o.get('deep', '#06213f')), lin(o.get('mid', '#125175')), lin(o.get('shallow', '#2b7f88'))
    ramp = t.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = shallow; ramp.color_ramp.elements[1].color = deep
    ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[1].position = 0.8
    e_ = ramp.color_ramp.elements.new(0.35); e_.color = mid
    tc = t.nodes.new('ShaderNodeTexCoord')
    wind = math.radians(o.get('windDir', 35)); ca, sa = math.cos(wind), math.sin(wind)
    sw = o.get('waveScale', 1.0)          # global wavelength multiplier
    # ---- height field = sum of 4 noise octaves, each in its own rotated + domain-warped frame, drifting with time (W)
    layers = []
    for i, (scale, amp, rot, drift) in enumerate([(0.0065 / sw, 1.00, 0.0, 0.10), (0.028 / sw, 0.55, 0.6, 0.17), (0.16 / sw, 0.28, -0.5, 0.31), (0.85 / sw, 0.10, 1.1, 0.55)]):
        mp = t.nodes.new('ShaderNodeMapping'); mp.vector_type = 'POINT'
        mp.inputs['Rotation'].default_value = (0, 0, wind + rot); mp.inputs['Scale'].default_value = (1.0, 2.3 if i < 3 else 1.4, 1.0)   # elongated along the wind
        t.links.new(tc.outputs['Object'], mp.inputs[0])
        nz = t.nodes.new('ShaderNodeTexNoise'); nz.noise_dimensions = '4D'; nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 2.0 if i > 1 else 1.0
        nz.inputs['Roughness'].default_value = 0.5; nz.inputs['Distortion'].default_value = 0.35 if i < 2 else 0.15
        t.links.new(mp.outputs[0], nz.inputs['Vector']); nz.name = f'wavesL{i}'; layers.append((nz, drift, amp))
    hsum = None
    for nz, drift, amp in layers:
        term = _mm(t, 'MULTIPLY', nz.outputs['Fac'], amp)
        hsum = term if hsum is None else _mm(t, 'ADD', hsum, term)
    # distance fade for the small octaves (Camera coords: z = view depth)
    camd = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Camera'], camd.inputs[0])
    fade = _mm(t, 'SUBTRACT', 1.0, _mm(t, 'DIVIDE', _mm(t, 'ABSOLUTE', camd.outputs['Z']), o.get('calmDistance', 900.0)), clamp=True)
    bump = t.nodes.new('ShaderNodeBump'); bump.inputs['Distance'].default_value = o.get('waveHeight', 0.9)
    bump.inputs['Strength'].default_value = 1.0
    t.links.new(hsum, bump.inputs['Height'])
    # strength follows the sea state (`waves` 0..1) and the distance fade
    st = _mm(t, 'MULTIPLY', fade, o.get('waves', 0.55)); t.links.new(st, bump.inputs['Strength'])
    t.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    alpha_sock = None; col_sock = ramp.outputs[0]; foam_sock = None
    shore_foam = None
    if place_info:
        pi = place_info; mp = t.nodes.new('ShaderNodeMapping'); mp.vector_type = 'POINT'
        mp.inputs['Location'].default_value = (-pi['x0'] / (pi['x1'] - pi['x0']), -pi['y0'] / (pi['y1'] - pi['y0']), 0)
        mp.inputs['Scale'].default_value = (1 / (pi['x1'] - pi['x0']), 1 / (pi['y1'] - pi['y0']), 1)
        t.links.new(tc.outputs['Object'], mp.inputs[0])
        wt = t.nodes.new('ShaderNodeTexImage'); wt.image = pi['wmap']; wt.extension = 'CLIP'; wt.interpolation = 'Linear'; t.links.new(mp.outputs[0], wt.inputs[0])
        sep = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(wt.outputs['Color'], sep.inputs[0])
        inv = _mm(t, 'SUBTRACT', 1.0, wt.outputs['Alpha'])
        depth = _mm(t, 'ADD', sep.outputs['Green'], inv)
        t.links.new(depth, ramp.inputs[0])
        # lapping shore foam: the `foam` channel is a soft band along the coast; thresholded with moving noise -> broken, retreating lace
        fn = t.nodes.new('ShaderNodeTexNoise'); fn.noise_dimensions = '4D'; fn.inputs['Scale'].default_value = 0.55; fn.inputs['Detail'].default_value = 4; fn.name = 'foamN'
        t.links.new(tc.outputs['Object'], fn.inputs['Vector'])
        lace = _mm(t, 'SUBTRACT', _mm(t, 'SUBTRACT', sep.outputs['Blue'], o.get('foamBand', 0.45)), _mm(t, 'MULTIPLY', fn.outputs['Fac'], 0.4))
        shore_foam = _mm(t, 'MULTIPLY', _mm(t, 'MULTIPLY', lace, 5.0, clamp=True), o.get('foam', 0.55), clamp=True)
        am = _mm(t, 'ADD', sep.outputs['Red'], inv, clamp=True)
        # far / top-down: keep the satellite picture showing through (opacity ~0.9, matches the 2D map); close to the water the
        # surface turns solid wherever the picture says "sea", so the shallow seabed colour never washes the waves out
        soft = _mm(t, 'MULTIPLY', am, o.get('opacity', 0.9))
        hard = _mm(t, 'MULTIPLY', _mm(t, 'SUBTRACT', sep.outputs['Red'], 0.04), 10.0, clamp=True)
        hard = _mm(t, 'MAXIMUM', hard, inv)
        nearK = _mm(t, 'SUBTRACT', 1.0, _mm(t, 'DIVIDE', _mm(t, 'ABSOLUTE', camd.outputs['Z']), o.get('solidDistance', 1500.0)), clamp=True)
        alpha_sock = _mm(t, 'ADD', soft, _mm(t, 'MULTIPLY', _mm(t, 'SUBTRACT', hard, soft), nearK))
    # ---- white caps: steep crests of the biggest swell + chop
    capn = t.nodes.new('ShaderNodeTexNoise'); capn.noise_dimensions = '4D'; capn.inputs['Scale'].default_value = 1.1 / sw; capn.inputs['Detail'].default_value = 6; capn.name = 'capN'
    t.links.new(tc.outputs['Object'], capn.inputs['Vector'])
    crest = _mm(t, 'ADD', _mm(t, 'MULTIPLY', layers[0][0].outputs['Fac'], 0.6), _mm(t, 'MULTIPLY', layers[2][0].outputs['Fac'], 0.4))
    caps = _mm(t, 'MULTIPLY', _mm(t, 'MULTIPLY', _mm(t, 'SUBTRACT', crest, o.get('capThreshold', 0.6)), 8.0, clamp=True), _mm(t, 'MULTIPLY', _mm(t, 'SUBTRACT', capn.outputs['Fac'], 0.5), 7.0, clamp=True), clamp=True)
    caps = _mm(t, 'MULTIPLY', caps, o.get('whitecaps', 0.4) * 2.0, clamp=True)
    foam_f = caps if shore_foam is None else _mm(t, 'MAXIMUM', caps, shore_foam)
    # ocean patch foam attribute (if any) is added later via OCEAN
    cm = t.nodes.new('ShaderNodeMix'); cm.data_type = 'RGBA'; t.links.new(foam_f, cm.inputs['Factor']); t.links.new(ramp.outputs[0], cm.inputs['A']); cm.inputs['B'].default_value = (0.82, 0.88, 0.9, 1)
    col_sock = cm.outputs['Result']
    # ---- shallows glow a little (light scattered up from a bright seabed), deep water stays dark and reflective
    t.links.new(col_sock, b.inputs['Base Color'])
    rgh = _mm(t, 'ADD', o.get('roughness', 0.045), _mm(t, 'MULTIPLY', foam_f, 0.85), clamp=True); t.links.new(rgh, b.inputs['Roughness'])
    wem = t.nodes.new('ShaderNodeEmission'); t.links.new(col_sock, wem.inputs[0])
    wmx = t.nodes.new('ShaderNodeMixShader'); t.links.new(b.outputs[0], wmx.inputs[1]); t.links.new(wem.outputs[0], wmx.inputs[2])
    PITCH_MIX.append((wmx.inputs[0], o.get('handoffEmission', 1.0), o.get('emission', 0.3)))
    out_sock = wmx.outputs[0]
    if alpha_sock is not None:
        tr = t.nodes.new('ShaderNodeBsdfTransparent'); mx = t.nodes.new('ShaderNodeMixShader')
        t.links.new(alpha_sock, mx.inputs[0]); t.links.new(tr.outputs[0], mx.inputs[1]); t.links.new(wmx.outputs[0], mx.inputs[2]); out_sock = mx.outputs[0]
    t.links.new(add_haze(m, out_sock), t.nodes['Material Output'].inputs[0])
    try: m.surface_render_method = 'BLENDED'
    except Exception: pass
    ob.data.materials.append(m)
    # ---- real 3D waves: Ocean-modifier patch (opaque, same material) around `ocean.center`; flat plane + shader waves elsewhere
    oc = o.get('ocean')
    if oc:
        oc = {} if oc is True else oc
        sz = float(oc.get('tileM', 100.0)); rep = int(oc.get('repeat', 5))
        bpy.ops.mesh.primitive_plane_add(size=1); pt = bpy.context.active_object; pt.name = 'ocean'
        md = pt.modifiers.new('Ocean', 'OCEAN')
        md.geometry_mode = 'GENERATE'; md.repeat_x = rep; md.repeat_y = rep; md.spatial_size = int(sz); md.resolution = int(oc.get('resolution', 9))
        md.wave_scale = float(oc.get('height', 0.5)); md.choppiness = float(oc.get('chop', 1.2)); md.wind_velocity = float(oc.get('wind', 9.0))
        md.wave_direction = wind; md.use_foam = True; md.foam_coverage = float(oc.get('foam', 0.1)); md.random_seed = int(oc.get('seed', 3)); md.use_normals = True
        md.damping = 0.5; md.size = 1.0
        pt.data.materials.append(m)
        cx, cy = oc.get('center', (0, 0)) if isinstance(oc.get('center'), (list, tuple)) else (0, 0)
        pt.location = (cx, cy, WATER_LEVEL); OCEAN = (pt, md, sz * rep)
        # the patch sits ON TOP of the flat plane only where it is: lower the plane a hair so there is no z-fight
        ob.location.z = WATER_LEVEL - 0.02
    return ob, layers

# ------------------------------------------------------------------ procedural terrain (old "terrain" kind)
def noise2(x, y, seed): return mathutils.noise.noise(Vector((x, y, seed * 1.37)))
def terrain_h(o, x, z):
    amp, size, seed = o.get('amp', 300), o.get('size', 3000), o.get('seed', 1); s = 1.0 / (size * 0.35)
    h = 0.62 * noise2(x * s, z * s, seed) + 0.28 * noise2(x * s * 2.3, z * s * 2.3, seed + 5) + 0.10 * noise2(x * s * 5.1, z * s * 5.1, seed + 9)
    r = math.hypot(x, z) / (size * 0.5); fall = max(0.0, 1.0 - r ** 2.2)
    return (h * 0.5 + 0.5) * amp * fall - amp * 0.08
def build_terrain(o):
    n = int(o.get('segments', 128)); size = o.get('size', 3000); verts, faces = [], []
    for i in range(n + 1):
        for j in range(n + 1):
            x = (i / n - 0.5) * size; z = (j / n - 0.5) * size; verts.append((x, -z, terrain_h(o, x, z)))
    for i in range(n):
        for j in range(n): v = i * (n + 1) + j; faces.append((v, v + 1, v + n + 2, v + n + 1))
    me = bpy.data.meshes.new('terrain'); me.from_pydata(verts, [], faces); me.update(); ob = bpy.data.objects.new('terrain', me); sc.collection.objects.link(ob)
    for p in me.polygons: p.use_smooth = True
    # B3: rock / grass / sand blend by height + slope, noise-broken, with bump
    m = bpy.data.materials.new('terrain'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = 0.95
    geo = t.nodes.new('ShaderNodeNewGeometry'); sep = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(geo.outputs['Position'], sep.inputs[0])
    nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 0.02; nz.inputs['Detail'].default_value = 8; t.links.new(geo.outputs['Position'], nz.inputs['Vector'])
    hm = t.nodes.new('ShaderNodeMath'); hm.operation = 'MULTIPLY_ADD'; t.links.new(nz.outputs['Fac'], hm.inputs[0]); hm.inputs[1].default_value = o.get('amp', 300) * 0.15; t.links.new(sep.outputs['Z'], hm.inputs[2])
    mp = t.nodes.new('ShaderNodeMapRange'); mp.inputs[1].default_value = 0; mp.inputs[2].default_value = o.get('amp', 300) * 0.9; t.links.new(hm.outputs[0], mp.inputs[0])
    ramp = t.nodes.new('ShaderNodeValToRGB'); el_ = ramp.color_ramp.elements
    el_[0].position = 0.0; el_[0].color = lin('#cdbb86'); el_[1].position = 0.9; el_[1].color = lin('#8d877c')
    e2 = el_.new(0.08); e2.color = lin('#5f8a3e'); e3 = el_.new(0.45); e3.color = lin('#3d6630'); e4 = el_.new(0.7); e4.color = lin('#6f6a5e')
    t.links.new(mp.outputs[0], ramp.inputs[0])
    # steep slopes -> rock
    slope = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(geo.outputs['Normal'], slope.inputs[0])
    sr = t.nodes.new('ShaderNodeMapRange'); sr.inputs[1].default_value = 0.92; sr.inputs[2].default_value = 0.75; t.links.new(slope.outputs['Z'], sr.inputs[0])
    cm = t.nodes.new('ShaderNodeMix'); cm.data_type = 'RGBA'; t.links.new(sr.outputs[0], cm.inputs['Factor']); t.links.new(ramp.outputs[0], cm.inputs['A']); cm.inputs['B'].default_value = lin('#77716a')
    t.links.new(cm.outputs['Result'], b.inputs['Base Color'])
    bn = t.nodes.new('ShaderNodeTexNoise'); bn.inputs['Scale'].default_value = 0.4; bn.inputs['Detail'].default_value = 10; t.links.new(geo.outputs['Position'], bn.inputs['Vector'])
    bump = t.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35; t.links.new(bn.outputs['Fac'], bump.inputs['Height']); t.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    t.links.new(add_haze(m, b.outputs[0]), t.nodes['Material Output'].inputs[0])
    ob.data.materials.append(m); GROUND.append(ob); return ob

# ------------------------------------------------------------------ OSM buildings (optional, library/osm/<file>.geojson)
def build_trees(o, place_obj, info):
    """vegetation scatter: low-poly trees (trunk + 2-3 foliage blobs, per-tree colour/size) on drape pixels classified as vegetation,
    on gentle slopes, inside a radius around `trees.center` (default: the first moving object / the place centre)."""
    tr = o.get('trees', True)
    if tr is False: return
    tr = {} if tr is True else tr
    cls = info.get('cls');
    if cls is None: return
    rad = float(tr.get('radius', 260.0)); n = int(tr.get('count', 900)); rng = np.random.RandomState(int(tr.get('seed', 5)))
    cx, cy = tr.get('centerXY') or (0.0, 0.0)
    x0, y0, x1, y1 = info['x0'], info['y0'], info['x1'], info['y1']
    verts, faces, cols = [], [], []
    def add_mesh(vs, fs, col):
        k = len(verts); verts.extend(vs); faces.extend([tuple(k + i for i in f) for f in fs]); cols.extend([col] * len(vs))
    def blob(c, r, sq, col, seg=7, rings=5):
        vs = []
        for j in range(rings + 1):
            th = math.pi * j / rings
            for i in range(seg if 0 < j < rings else 1):
                ph = 2 * math.pi * i / seg + (j % 2) * 0.4; jit = 1 + rng.uniform(-0.12, 0.12)
                vs.append((c[0] + r * math.sin(th) * math.cos(ph) * jit, c[1] + r * math.sin(th) * math.sin(ph) * jit, c[2] + r * math.cos(th) * sq))
        fs = []
        # pole + ring topology
        top = 0; idx = 1; ring_ix = []
        for j in range(1, rings): ring_ix.append(list(range(idx, idx + seg))); idx += seg
        bot = idx
        for i in range(seg): fs.append((top, ring_ix[0][i], ring_ix[0][(i + 1) % seg]))
        for j in range(len(ring_ix) - 1):
            for i in range(seg): fs.append((ring_ix[j][i], ring_ix[j + 1][i], ring_ix[j + 1][(i + 1) % seg], ring_ix[j][(i + 1) % seg]))
        for i in range(seg): fs.append((ring_ix[-1][i], bot, ring_ix[-1][(i + 1) % seg]))
        add_mesh(vs, fs, col)
    placed = 0; tries = 0; H_, W_ = cls.shape[:2]
    while placed < n and tries < n * 12:
        tries += 1
        a_ = rng.uniform(0, 2 * math.pi); r_ = rad * math.sqrt(rng.uniform()); x = cx + r_ * math.cos(a_); y = cy + r_ * math.sin(a_)
        if not (x0 < x < x1 and y0 < y < y1): continue
        u = (x - x0) / (x1 - x0); v = 1 - (y - y0) / (y1 - y0); px_ = min(W_ - 1, max(0, int(u * W_))); py_ = min(H_ - 1, max(0, int(v * H_)))
        if cls[py_, px_, 0] < 0.55 or rng.uniform() > cls[py_, px_, 0]: continue
        z = ground_z(x, y, None)
        if z is None or z < WATER_LEVEL + 0.8: continue
        if abs(ground_z(x + 2, y, z) - z) + abs(ground_z(x, y + 2, z) - z) > 2.4: continue          # too steep
        h = rng.uniform(5.5, 13.0) * float(tr.get('size', 1.0)); kind = rng.uniform()
        tcol = (0.2 + rng.uniform(-0.04, 0.04), 0.11, 0.06, 1)
        add_mesh([(x + dx * 0.22 * h / 8, y + dy * 0.22 * h / 8, z + zz) for (dx, dy, zz) in [(1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0), (1, 0, h * 0.45), (0, 1, h * 0.45), (-1, 0, h * 0.45), (0, -1, h * 0.45)]],
                 [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], tcol)
        g = np.array([0.045 + rng.uniform(-0.015, 0.03), 0.125 + rng.uniform(-0.03, 0.04), 0.03 + rng.uniform(0, 0.02), 1.0])
        if kind < 0.45:   # conifer: stacked squashed blobs
            for i_, (fz, fr) in enumerate([(0.38, 0.30), (0.58, 0.23), (0.78, 0.15)]): blob((x, y, z + h * fz), h * fr, 1.25, tuple(g * (0.85 + 0.1 * i_)), 7, 4)
        else:             # broadleaf: one fat canopy + two lobes
            blob((x, y, z + h * 0.68), h * 0.34, 0.85, tuple(g * 1.12), 8, 5)
            for sgn in (1, -1): blob((x + sgn * h * 0.16, y + rng.uniform(-0.1, 0.1) * h, z + h * 0.58), h * 0.2, 0.9, tuple(g * 0.95), 6, 4)
        placed += 1
    if not faces: log('trees: no vegetation found in radius'); return
    me = bpy.data.meshes.new('trees'); me.from_pydata(verts, [], faces); me.update()
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.array(cols, np.float32).ravel())
    for p_ in me.polygons: p_.use_smooth = False
    ob = bpy.data.objects.new('trees', me); sc.collection.objects.link(ob)
    m = bpy.data.materials.new('trees'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
    at = t.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'Col'; at.attribute_type = 'GEOMETRY'
    nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 3.5; nz.inputs['Detail'].default_value = 6; tcn = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tcn.outputs['Object'], nz.inputs['Vector'])
    mu = t.nodes.new('ShaderNodeMix'); mu.data_type = 'RGBA'; mu.blend_type = 'MULTIPLY'; mu.inputs['Factor'].default_value = 0.6; t.links.new(at.outputs['Color'], mu.inputs['A']); t.links.new(nz.outputs['Color'], mu.inputs['B'])
    t.links.new(mu.outputs['Result'], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.85
    bm_ = t.nodes.new('ShaderNodeBump'); bm_.inputs['Strength'].default_value = 0.8; bm_.inputs['Distance'].default_value = 0.2
    n2 = t.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 14; n2.inputs['Detail'].default_value = 4; t.links.new(tcn.outputs['Object'], n2.inputs['Vector']); t.links.new(n2.outputs['Fac'], bm_.inputs['Height']); t.links.new(bm_.outputs['Normal'], b.inputs['Normal'])
    t.links.new(add_haze(m, b.outputs[0]), t.nodes['Material Output'].inputs[0])
    ob.data.materials.append(m); log(f'trees: {placed} placed within {rad:.0f} m')

ROAD_W = {'motorway': 12, 'trunk': 11, 'primary': 10, 'secondary': 8.5, 'tertiary': 7, 'unclassified': 6, 'residential': 6, 'living_street': 5, 'service': 4, 'pedestrian': 5, 'footway': 2.2, 'path': 1.8, 'cycleway': 2.4, 'steps': 2.0, 'track': 3.0}
def _ribbon(pts, w, lift):
    """flat strip of width w along a polyline, draped on the ground"""
    vs, fs = [], []
    for i, (x, y) in enumerate(pts):
        x0, y0 = pts[max(0, i - 1)]; x1, y1 = pts[min(len(pts) - 1, i + 1)]; dx, dy = x1 - x0, y1 - y0; L = math.hypot(dx, dy) or 1.0; nx, ny = -dy / L * w / 2, dx / L * w / 2
        for sx, sy in ((x + nx, y + ny), (x - nx, y - ny)): vs.append((sx, sy, ground_z(sx, sy) + lift))
    for i in range(len(pts) - 1): k = i * 2; fs.append((k, k + 1, k + 3, k + 2))
    return vs, fs
def _densify(pts, step=6.0):
    out = [pts[0]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
        for k in range(1, n + 1): out.append((x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n))
    return out
def build_osm(o, place):
    """OSM -> street-level ground: buildings (extruded from height/levels, facade windows + roofs), roads as raised asphalt / paving strips by highway class,
    parks / landuse as lawn polygons. kinds: building|road|park|water; road props: hw (highway class)."""
    f = o.get('osm'); f = f if isinstance(f, str) else (f or {}).get('file')
    if not f: return
    path = f if os.path.exists(f) else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/osm', f'{f}.geojson')
    if not os.path.exists(path): log('osm file missing:', path); return
    gj = json.load(open(path)); groups = [([], []) for _ in range(6)]; roads = ([], []); paths = ([], []); parks = ([], []); nb = 0
    for ft in gj.get('features', []):
        pr = ft.get('properties', {}); g = ft.get('geometry') or {}; kind = pr.get('kind'); gt = g.get('type')
        if gt == 'Polygon' and (kind == 'building' or pr.get('building')):
            ring = g['coordinates'][0][:-1]
            if len(ring) < 3: continue
            pts = [ll2xy(*p) for p in ring]; base = min(ground_z(x, y) for x, y in pts)
            hgt_ = float(pr.get('height') or 0) or float(pr.get('levels') or pr.get('building:levels') or 3) * 3.2
            verts, faces = groups[zlib.crc32(str(pr.get('id', nb)).encode()) % 6]; k = len(verts); n = len(pts); nb += 1
            verts += [(x, y, base - 1) for x, y in pts] + [(x, y, base + hgt_) for x, y in pts]
            for i in range(n): j = (i + 1) % n; faces.append((k + i, k + j, k + n + j, k + n + i))
            faces.append(tuple(k + n + i for i in range(n)))
        elif gt in ('LineString', 'MultiLineString') and kind == 'road':
            hw = pr.get('hw') or pr.get('highway') or 'residential'; w = float(pr.get('width') or ROAD_W.get(hw, 6.0)); tgt = paths if hw in ('footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track') else roads
            for line in ([g['coordinates']] if gt == 'LineString' else g['coordinates']):
                if len(line) < 2: continue
                vs, fs = _ribbon(_densify([ll2xy(*p) for p in line]), w, 0.07 if tgt is roads else 0.09); k = len(tgt[0]); tgt[0].extend(vs); tgt[1].extend([tuple(k + i for i in f_) for f_ in fs])
        elif gt == 'Polygon' and kind == 'park':
            ring = g['coordinates'][0][:-1]
            if len(ring) < 3: continue
            pts = _densify([ll2xy(*p) for p in ring + [ring[0]]], 8.0)[:-1]; k = len(parks[0]); parks[0].extend([(x, y, ground_z(x, y) + 0.05) for x, y in pts]); parks[1].append(tuple(k + i for i in range(len(pts))))
    def mk(name, vs, fs, material):
        if not fs: return None
        me = bpy.data.meshes.new(name); me.from_pydata(vs, [], fs); me.update(); ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); ob.data.materials.append(material)
        for p_ in me.polygons: p_.use_smooth = False
        return ob
    fm = facade_material()
    for gi, (vs, fs) in enumerate(groups): mk(f'buildings{gi}', vs, fs, fm)
    if nb: OSM_BUILDINGS[0] = True
    asphalt = mat('#3a3b3e', 0.9, 0, 'osm_asphalt'); pave = mat('#9a948a', 0.85, 0, 'osm_paving'); grass = mat(o.get('parkColor', '#5f7d3a'), 0.95, 0, 'osm_grass')
    for nm, d, m_ in (('osm_roads', roads, asphalt), ('osm_paths', paths, pave), ('osm_parks', parks, grass)):
        ob = mk(nm, d[0], d[1], m_)
        if ob is not None: GROUND.append(ob)
    if GROUND: _bvh.clear()
    log(f'osm: {nb} buildings, {len(roads[1])} road segs, {len(paths[1])} path segs, {len(parks[1])} parks')

# ------------------------------------------------------------------ ground height (raycast down on the terrain meshes)
_bvh = []
def ground_bvh():
    global _bvh
    if not _bvh:
        dg = bpy.context.evaluated_depsgraph_get()
        for ob in GROUND: _bvh.append((ob, BVHTree.FromObject(ob, dg)))
    return _bvh
def ground_z(x, y, default=None):
    best = None
    for ob, bvh in ground_bvh():
        mw = ob.matrix_world; inv = mw.inverted()
        o_ = inv @ Vector((x, y, 20000)); d_ = (inv.to_3x3() @ Vector((0, 0, -1))).normalized()
        hit = bvh.ray_cast(o_, d_)
        if hit[0] is not None:
            z = (mw @ hit[0]).z; best = z if best is None else max(best, z)
    if best is None: return WATER_LEVEL if default is None else default
    return best

# ------------------------------------------------------------------ GLB import + characters (B4) + props (B5)
def import_glb(f):
    before = set(bpy.data.objects); acts_before = set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=f)
    new = [x for x in bpy.data.objects if x not in before]; acts = [x for x in bpy.data.actions if x not in acts_before]
    return new, acts
def world_bbox(objs):
    dg = bpy.context.evaluated_depsgraph_get(); lo_ = Vector((1e9,) * 3); hi_ = Vector((-1e9,) * 3)
    for ob in objs:
        if ob.type != 'MESH' or ob.hide_render: continue
        oe = ob.evaluated_get(dg); me = oe.to_mesh()
        if not me: continue
        mw = oe.matrix_world
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        if len(co) > 4000: co = co[:: max(1, len(co) // 4000)]
        M = np.array(mw); co = co @ M[:3, :3].T + M[:3, 3]
        lo_ = Vector(np.minimum(np.array(lo_), co.min(0))); hi_ = Vector(np.maximum(np.array(hi_), co.max(0)))
        oe.to_mesh_clear()
    return lo_, hi_
def best_slot(act):
    if not hasattr(act, 'slots') or not len(act.slots): return None
    best, nb = act.slots[0], -1
    try:
        for s in act.slots:
            n = 0
            for ly in act.layers:
                for st in ly.strips:
                    cb = st.channelbag(s)
                    if cb: n += len(cb.fcurves)
            if n > nb: best, nb = s, n
    except Exception: pass
    return best
def find_action(name, acts, borrow=None, single=False):
    if borrow:
        f = borrow.get('file'); new, bacts = import_glb(f)
        act = next((x for x in bacts if x.name == borrow.get('action', name) or x.name.split('|')[-1] == borrow.get('action', name)), bacts[0] if bacts else None)
        if act: act.use_fake_user = True
        for ob in new: bpy.data.objects.remove(ob, do_unlink=True)
        return act
    if not name: return None
    pool = acts + [x for x in bpy.data.actions if x not in acts]
    for x in pool:
        if x.name == name or x.name.split('|')[-1] == name or x.name.lower() == name.lower() or x.name.split('|')[-1].lower() == name.lower(): return x
    sub = [x for x in pool if name.lower() in x.name.lower()]          # A5: substring ("walk" in "Armature|Walking_01")
    if sub: log(f'glb: action "{name}" -> "{sub[0].name}" (substring match)'); return sub[0]
    if single and len(acts) == 1:                                       # A5: Mixamo exports a single action called "mixamo.com"
        log(f'glb: action "{name}" not found; the GLB has exactly one action, using "{acts[0].name}"'); return acts[0]
    return None
def make_root(objs, name):
    root = bpy.data.objects.new(name, None); sc.collection.objects.link(root)
    for x in objs:
        if x.parent is None: x.parent = root
    return root

def mesh_min_z(arm, dg):
    root_ = arm.parent or arm; zs_ = []
    for ob_ in root_.children_recursive:
        if ob_.type != 'MESH' or ob_.hide_render: continue
        ev = ob_.evaluated_get(dg); me_ = ev.to_mesh(); mw_ = ev.matrix_world
        co = np.empty(len(me_.vertices) * 3, dtype=np.float32); me_.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        if len(co): zs_.append(float((co @ np.array(mw_.to_3x3()).T + np.array(mw_.translation))[:, 2].min()))
        ev.to_mesh_clear()
    return min(zs_) if zs_ else 0.0
def sample_cycle(arm, strip, frames, with_mesh=False):
    """evaluate the armature at action frames -> foot/hip positions in ARMATURE-PARENT (root) space"""
    feet = [b.name for b in arm.pose.bones if any(k in b.name.lower() for k in ('foot', 'ankle')) and 'toe' not in b.name.lower()]
    hips = next((b.name for b in arm.pose.bones if 'hips' in b.name.lower() or 'pelvis' in b.name.lower()), arm.pose.bones[0].name)
    L = next((f for f in feet if 'left' in f.lower() or f.lower().endswith('_l') or '.l' in f.lower()), feet[0] if feet else None)
    Rb = next((f for f in feet if 'right' in f.lower() or f.lower().endswith('_r') or '.r' in f.lower()), feet[-1] if feet else None)
    out = []
    # play the action directly (NLA muted) and step the scene clock: setting strip_time without a keyframe does not evaluate
    ad = arm.animation_data; muted = [(tr, tr.mute) for tr in ad.nla_tracks]
    for tr, _ in muted: tr.mute = True
    ad.action = strip.action if strip is not None else None
    sl = best_slot(strip.action) if strip is not None else None
    if sl is not None:
        try: ad.action_slot = sl
        except Exception: pass
    for af in frames:
        sc.frame_set(int(math.floor(af)), subframe=af - math.floor(af)); dg = bpy.context.evaluated_depsgraph_get(); ae = arm.evaluated_get(dg)
        M = ae.matrix_world
        g = lambda n: (M @ ae.pose.bones[n].head) if n else None
        out.append((af, g(L), g(Rb), g(hips), mesh_min_z(arm, dg) if with_mesh else None))
    ad.action = None
    for tr, m in muted: tr.mute = m
    sc.frame_set(1)
    return out

CHARS = []      # dynamic characters
FOLLOW = {}     # name -> {frame: ground point under the character}, for camera targets {"follow": name}
MOVERS = []     # props on paths / floating
def build_glb(o):
    f = o.get('file') or o.get('url')
    if not f and o.get('library'): f = lib_file(o['library'])
    if not f or not os.path.exists(f): log('glb missing:', f); return None
    new, acts = import_glb(f)
    root = make_root(new, o.get('name', os.path.basename(f)))
    arm = next((x for x in new if x.type == 'ARMATURE'), None)
    # stop the importer's own animation (it plays the first action otherwise)
    for x in new:
        if x.animation_data:
            x.animation_data.action = None
            for tr in list(x.animation_data.nla_tracks): x.animation_data.nla_tracks.remove(tr)
    bpy.context.view_layer.update()
    if arm is not None:   # stray meshes in a rigged GLB (not skinned, not under the armature, e.g. Soldier.glb's Icosphere) would break size + ground contact
        for x in new:
            if x.type == 'MESH' and not any(m.type == 'ARMATURE' for m in x.modifiers) and x.parent in (None, root):
                x.hide_render = True; x.hide_viewport = True; log(f'glb: hiding stray mesh {x.name}')
    anim = o.get('anim'); is_char = arm is not None and (anim or o.get('path') and o.get('walk', True) is not False)
    lo_, hi_ = world_bbox(new)
    size = hi_ - lo_
    if is_char:
        s = o.get('heightM', 1.75) / max(1e-4, size.z)
    elif o.get('sizeM'):
        s = o['sizeM'] / max(1e-4, max(size.x, size.y, size.z))
    else:
        s = o.get('scale', 1.0)
    root.scale = (s,) * 3
    info = {'o': o, 'root': root, 'scale': s, 'zmin': lo_.z * s, 'center': ((lo_ + hi_) / 2) * s, 'len': max(size.x, size.y) * s}
    if is_char:
        walk = find_action(anim if isinstance(anim, str) else (anim or {}).get('action', 'Walk'), acts, anim if isinstance(anim, dict) and anim.get('file') else None, single=True) or find_action('Walk', acts, single=True)
        idle = find_action(o.get('idle', 'Idle'), acts) if o.get('idle') is not False else None
        if walk is None:
            raise SystemExit(f'glb {o.get("file") or o.get("library")}: animation "{anim if isinstance(anim, str) else (anim or {}).get("action", "Walk")}" not found. Available actions: {[x.name for x in acts + [z for z in bpy.data.actions if z not in acts]] or "none"}  (use "anim":"<name>", a substring, or {{"file":"other.glb","action":"..."}})')
        ad = arm.animation_data or arm.animation_data_create(); ad.action = None
        def strip_for(act, nm):
            tr = ad.nla_tracks.new(); tr.name = nm; st = tr.strips.new(nm, 1, act)
            sl = best_slot(act)
            if sl is not None:
                try: st.action_slot = sl
                except Exception: pass
            st.frame_end = nframes + 10; st.use_animated_time = True; st.use_animated_influence = True; st.blend_type = 'REPLACE'
            return st
        sw = strip_for(walk, 'walk'); si = strip_for(idle, 'idle') if idle else None
        if si: si.influence = 0.0
        sw.influence = 1.0
        a0, a1 = walk.frame_range; cyc = max(1.0, a1 - a0)
        smp = sample_cycle(arm, sw, list(np.linspace(a0, a1, int(cyc * 2) + 1)))
        rest_lo = lo_.z
        # forward axis + natural speed from the planted foot (in-place clip) or the hips travel (root motion)
        hips = np.array([[p[3].x, p[3].y] for p in smp]); travel = hips[-1] - hips[0]
        feet_z = np.array([[p[1].z if p[1] else 0, p[2].z if p[2] else 0] for p in smp])
        lowf = feet_z.argmin(1); fx = np.array([[(p[1] if i == 0 else p[2]).x, (p[1] if i == 0 else p[2]).y] for p, i in zip(smp, lowf)])
        dfa = np.diff(fx, axis=0); dt_af = np.diff([p[0] for p in smp])
        same = lowf[1:] == lowf[:-1]; contact = same & (np.minimum(feet_z[1:].min(1), feet_z[:-1].min(1)) < feet_z.min() + 0.04)
        v_foot = (dfa[contact] / dt_af[contact][:, None]) if contact.any() else np.zeros((1, 2))
        root_motion = np.linalg.norm(travel) > 0.25
        if root_motion:
            fwd = travel / np.linalg.norm(travel); spd_af = np.linalg.norm(travel) / cyc
        else:
            vm = -np.median(v_foot, 0); fwd = vm / max(1e-9, np.linalg.norm(vm)); spd_af = float(np.median(np.abs(v_foot @ fwd)))
        if o.get('strideM'): spd_af = o['strideM'] / cyc      # metres per walk cycle
        ankle_min = feet_z.min()
        foot_low = min(p[4] for p in sample_cycle(arm, sw, list(np.linspace(a0, a1, 9)), with_mesh=True))
        # sole: rest-pose ankle height above the mesh bottom
        rest_ankle = min(p.z for p in (smp[0][1], smp[0][2]) if p) if smp[0][1] else rest_lo
        sole = 0.0
        try:   # rest pose (no action): ankle height above the mesh bottom = sole thickness
            r_ = sample_cycle(arm, None, [1.0])[0]
            rest_ankle = min(p.z for p in (r_[1], r_[2]) if p is not None)
            sole = rest_ankle - rest_lo
        except Exception as e: log('sole estimate failed:', e)
        info.update({'arm': arm, 'walk': sw, 'idle': si, 'cyc': cyc, 'a0': a0, 'idle_rng': idle.frame_range if idle else None,
                     'fwd_angle': math.atan2(fwd[1], fwd[0]), 'spd': spd_af * a.fps,   # metres per second at rate 1 (1 action frame per output frame); samples are world metres
                     'foot_offset': foot_low, 'root_motion': root_motion, 'hips': [(p[0], p[3]) for p in smp]})
        log(f"character {os.path.basename(f)}: height {o.get('heightM', 1.75)} m, natural walk {info['spd']:.2f} m/s, cycle {cyc:.1f} f, "
            f"{'root motion' if root_motion else 'in place'}, actions {[x.name for x in acts]}")
        CHARS.append(info)
    else:
        if o.get('path') or o.get('onWater') or o.get('bob'): MOVERS.append(info)
        x, y = to_xy(o.get('at') or o.get('pos') or [0, 0, 0])
        hd = math.radians(o.get('heading', 0))
        root.rotation_euler = (0, 0, -hd + fwd_offset(o))
        z = WATER_LEVEL if o.get('onWater') else (ground_z(x, y) if o.get('snap', True) else (o.get('pos', [0, 0, 0])[1] if len(o.get('pos', [])) > 2 else 0))
        log(f"glb prop {o.get('name')}: size {info['len']:.1f} m, scale {s:.3f}, at ({x:.0f},{y:.0f}) z {z:.1f}")
        root.location = (x - 0, y - 0, z - info['zmin'] + o.get('lift', 0.0) - (o.get('draftM', info['len'] * 0.04) if o.get('onWater') else 0))
        if o.get('onWater') and o.get('wake', True): info['wake'] = add_wake(root, info)
    return root

def fwd_offset(o):
    """rotation (rad) so the model's forward axis points north at heading 0. glTF models face +Z = Blender -Y by default."""
    return {'+Y': 0.0, '-Y': math.pi, '+X': math.pi / 2, '-X': -math.pi / 2}.get(o.get('forward', '-Y'), math.pi)

def add_wake(root, info):
    L = info['len']; bpy.ops.mesh.primitive_plane_add(size=1); wk = bpy.context.active_object; wk.name = 'wake'
    wk.scale = (L * 0.45, L * 3.2, 1); wk.location = (0, 0, 0)
    m = bpy.data.materials.new('wake'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial'); tc = t.nodes.new('ShaderNodeTexCoord'); sep = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Generated'], sep.inputs[0])
    # V along the wake: 1 at the stern -> 0 far behind; U across: soft V-shaped edges
    nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 6; t.links.new(tc.outputs['Generated'], nz.inputs['Vector'])
    ux = t.nodes.new('ShaderNodeMath'); ux.operation = 'SUBTRACT'; ux.inputs[1].default_value = 0.5; t.links.new(sep.outputs['X'], ux.inputs[0])
    ua = t.nodes.new('ShaderNodeMath'); ua.operation = 'ABSOLUTE'; t.links.new(ux.outputs[0], ua.inputs[0])
    edge = t.nodes.new('ShaderNodeMapRange'); edge.inputs[1].default_value = 0.5; edge.inputs[2].default_value = 0.1; t.links.new(ua.outputs[0], edge.inputs[0])
    m1 = t.nodes.new('ShaderNodeMath'); m1.operation = 'MULTIPLY'; t.links.new(edge.outputs[0], m1.inputs[0]); t.links.new(sep.outputs['Y'], m1.inputs[1])
    m2 = t.nodes.new('ShaderNodeMath'); m2.operation = 'MULTIPLY'; t.links.new(m1.outputs[0], m2.inputs[0]); t.links.new(nz.outputs['Fac'], m2.inputs[1])
    m3 = t.nodes.new('ShaderNodeMath'); m3.operation = 'MULTIPLY'; m3.inputs[1].default_value = 1.4; m3.use_clamp = True; t.links.new(m2.outputs[0], m3.inputs[0])
    tr = t.nodes.new('ShaderNodeBsdfTransparent'); df = t.nodes.new('ShaderNodeBsdfDiffuse'); df.inputs[0].default_value = (0.9, 0.95, 0.95, 1)
    mx = t.nodes.new('ShaderNodeMixShader'); t.links.new(m3.outputs[0], mx.inputs[0]); t.links.new(tr.outputs[0], mx.inputs[1]); t.links.new(df.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], out.inputs[0])
    try: m.surface_render_method = 'BLENDED'
    except Exception: pass
    wk.data.materials.append(m)
    wk.hide_render = True
    return wk

# ------------------------------------------------------------------ old simple kinds
def add_simple(o):
    k = o.get('kind', 'box'); pos = o.get('pos', [0, 0, 0]); sc_ = o.get('scale', 1); col = o.get('color')
    if 'at' in o and is_ll(o['at']):
        x, y = ll2xy(*o['at']); pos = [x, 0, -y]
    if k == 'ground':
        bpy.ops.mesh.primitive_plane_add(size=o.get('size', 30000)); ob = bpy.context.active_object
        ob.data.materials.append(mat(o.get('color', '#6a8f4a'), 0.9, 0, k)); ob.location = P(pos); GROUND.append(ob); return ob
    if k == 'tree':
        bpy.ops.mesh.primitive_cylinder_add(radius=0.07, depth=0.5, location=(0, 0, 0.25)); t1 = bpy.context.active_object; t1.data.materials.append(mat('#6b4a2b'))
        parts = [t1]
        for i, (r_, z_) in enumerate(((0.42, 0.75), (0.34, 1.05), (0.24, 1.32))):
            bpy.ops.mesh.primitive_ico_sphere_add(radius=r_, subdivisions=2, location=(0.03 * i, -0.02 * i, z_)); t2 = bpy.context.active_object
            t2.scale = (1, 1, 0.85); t2.data.materials.append(mat(col or ['#2f6b2f', '#3a7d36', '#468a3c'][i], 0.85)); parts.append(t2)
        root = bpy.data.objects.new('tree', None); sc.collection.objects.link(root)
        for t_ in parts: t_.parent = root
        root.scale = (sc_,) * 3; root.location = P(pos); return root
    if k == 'house':
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.35)); w_ = bpy.context.active_object; w_.scale = (1.0, 0.7, 0.7); w_.data.materials.append(mat('#e8dcc4'))
        bpy.ops.mesh.primitive_cone_add(radius1=0.8, depth=0.5, vertices=4, location=(0, 0, 0.95)); r_ = bpy.context.active_object; r_.rotation_euler = (0, 0, math.radians(45)); r_.scale = (1, 0.7, 1); r_.data.materials.append(mat(col or '#b5483a'))
        root = bpy.data.objects.new('house', None); sc.collection.objects.link(root); w_.parent = r_.parent = root; root.scale = (sc_,) * 3; root.location = P(pos); return root
    if k == 'walker':
        bpy.ops.mesh.primitive_cylinder_add(radius=0.22, depth=1.2, location=(0, 0, 0.7)); b_ = bpy.context.active_object; b_.data.materials.append(mat(col or '#e8554e'))
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.2, location=(0, 0, 1.55)); h_ = bpy.context.active_object; h_.data.materials.append(mat('#f1c9a5'))
        root = bpy.data.objects.new('walker', None); sc.collection.objects.link(root); b_.parent = h_.parent = root; root.scale = (sc_,) * 3; root.location = P(pos); return root
    prim = {'box': lambda: bpy.ops.mesh.primitive_cube_add(size=1), 'sphere': lambda: bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5), 'cylinder': lambda: bpy.ops.mesh.primitive_cylinder_add(radius=0.5, depth=1),
            'cone': lambda: bpy.ops.mesh.primitive_cone_add(radius1=0.5, depth=1), 'torus': lambda: bpy.ops.mesh.primitive_torus_add(major_radius=0.4, minor_radius=0.12)}.get(k)
    if not prim: log('unknown kind', k); return None
    prim(); ob = bpy.context.active_object; ob.data.materials.append(mat(col or '#cccccc', o.get('rough', 0.5), o.get('metal', 0))); ob.scale = (sc_,) * 3; ob.location = P(pos); return ob


# ------------------------------------------------------------------ A3: street-level waterfront (procedural, works without OSM)
def _chamfer(blocked, cell=1.0):
    """distance (m) from every free cell to the nearest blocked cell; blocked = bool array"""
    h, w = blocked.shape; INF = 1e6; d = np.where(blocked, 0.0, INF).astype(np.float32)
    for y in range(h):
        row = d[y]; up = d[y - 1] if y else None
        for x in range(w):
            v = row[x]
            if v == 0: continue
            if x: v = min(v, row[x - 1] + 1)
            if up is not None:
                v = min(v, up[x] + 1)
                if x: v = min(v, up[x - 1] + 1.4142)
                if x < w - 1: v = min(v, up[x + 1] + 1.4142)
            row[x] = v
    for y in range(h - 1, -1, -1):
        row = d[y]; dn = d[y + 1] if y < h - 1 else None
        for x in range(w - 1, -1, -1):
            v = row[x]
            if v == 0: continue
            if x < w - 1: v = min(v, row[x + 1] + 1)
            if dn is not None:
                v = min(v, dn[x] + 1)
                if x < w - 1: v = min(v, dn[x + 1] + 1.4142)
                if x: v = min(v, dn[x - 1] + 1.4142)
            row[x] = v
    return np.minimum(d, 1e4) * cell
def _vnoise(h, w, scale, seed):
    """cheap smooth value noise 0..1"""
    r = np.random.RandomState(seed); gh, gw = max(2, int(h / scale) + 2), max(2, int(w / scale) + 2); g = r.rand(gh, gw).astype(np.float32)
    ys_, xs_ = np.meshgrid(np.arange(h) / scale, np.arange(w) / scale, indexing='ij'); return bilinear(g, xs_, ys_)
def _dist_to_polyline(X, Y, pts):
    d = np.full(X.shape, 1e9, np.float32)
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        vx, vy = bx - ax, by - ay; L2 = max(1e-6, vx * vx + vy * vy); t = np.clip(((X - ax) * vx + (Y - ay) * vy) / L2, 0, 1)
        d = np.minimum(d, np.hypot(X - (ax + t * vx), Y - (ay + t * vy)))
    return d

FACADES = None
def facade_material():
    """one shared building material: wall colour per object (Object Info random), window grid from object-space coordinates, glass, roof by normal"""
    global FACADES
    if FACADES: return FACADES
    m = bpy.data.materials.new('facade'); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial'); oi = t.nodes.new('ShaderNodeObjectInfo'); tc = t.nodes.new('ShaderNodeTexCoord'); geo = t.nodes.new('ShaderNodeNewGeometry')
    sep = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Object'], sep.inputs[0])
    u = _mm(t, 'ADD', sep.outputs['X'], sep.outputs['Y']); v = sep.outputs['Z']
    fu = _mm(t, 'FRACT', _mm(t, 'DIVIDE', u, 2.7)); fv = _mm(t, 'FRACT', _mm(t, 'DIVIDE', v, 3.1))
    inw = lambda f, a, b_: _mm(t, 'MULTIPLY', _mm(t, 'GREATER_THAN', f, a), _mm(t, 'LESS_THAN', f, b_))
    win = _mm(t, 'MULTIPLY', inw(fu, 0.27, 0.73), inw(fv, 0.32, 0.78)); win = _mm(t, 'MULTIPLY', win, _mm(t, 'GREATER_THAN', v, 0.2))
    nz = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(geo.outputs['Normal'], nz.inputs[0])
    wall_side = _mm(t, 'LESS_THAN', _mm(t, 'ABSOLUTE', nz.outputs['Z']), 0.5)
    win = _mm(t, 'MULTIPLY', win, wall_side)
    pal = t.nodes.new('ShaderNodeValToRGB'); pal.color_ramp.interpolation = 'CONSTANT'
    cols = ['#cfc7b8', '#b9a48c', '#a9b2b8', '#9c5f4c', '#d8d3c6', '#8d9098']
    pal.color_ramp.elements[0].color = lin(cols[0]); pal.color_ramp.elements[0].position = 0.0
    for i_, c_ in enumerate(cols[1:], 1):
        e_ = pal.color_ramp.elements.new(i_ / len(cols)); e_.color = lin(c_)
    t.links.new(oi.outputs['Random'], pal.inputs[0])
    wallb = t.nodes.new('ShaderNodeBsdfPrincipled'); wallb.inputs['Roughness'].default_value = 0.85; t.links.new(pal.outputs[0], wallb.inputs['Base Color'])
    roof = t.nodes.new('ShaderNodeBsdfPrincipled'); roof.inputs['Base Color'].default_value = lin('#5d5b57'); roof.inputs['Roughness'].default_value = 0.95
    glass = t.nodes.new('ShaderNodeBsdfPrincipled'); glass.inputs['Base Color'].default_value = lin('#34495a'); glass.inputs['Roughness'].default_value = 0.05
    try: glass.inputs['Specular IOR Level'].default_value = 0.9
    except Exception: pass
    m1 = t.nodes.new('ShaderNodeMixShader'); t.links.new(win, m1.inputs[0]); t.links.new(wallb.outputs[0], m1.inputs[1]); t.links.new(glass.outputs[0], m1.inputs[2])
    m2 = t.nodes.new('ShaderNodeMixShader'); t.links.new(_mm(t, 'GREATER_THAN', nz.outputs['Z'], 0.7), m2.inputs[0]); t.links.new(m1.outputs[0], m2.inputs[1]); t.links.new(roof.outputs[0], m2.inputs[2])
    t.links.new(add_haze(m, m2.outputs[0]), out.inputs[0])
    FACADES = m; return m

def _shared_mesh(name, parts):
    """parts: list of (kind, dims, loc, matIndex) -> one mesh via bmesh; kinds: box (sx,sy,sz), cyl (r,h)"""
    import bmesh
    bm = bmesh.new()
    for kind, dims, loc, mi in parts:
        if kind == 'box':
            vs = bmesh.ops.create_cube(bm, size=1.0)['verts']
            for v_ in vs: v_.co.x *= dims[0]; v_.co.y *= dims[1]; v_.co.z *= dims[2]
        else:
            vs = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=dims[0], radius2=dims[0], depth=dims[1])['verts']
        for v_ in vs: v_.co += Vector(loc)
        for f_ in {f for v_ in vs for f in v_.link_faces}: f_.material_index = mi
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); return me
def build_waterfront(o, info, center_xy, path_xy):
    """Close-range ground that does not depend on OSM: raised concrete quay + paved promenade along the shore (distance field from the
    satellite/DEM water mask, ~1 m accuracy), a footpath along the character path, bollards / lamps / benches, and low-rise buildings on
    built-up pixels. Everything is a thin overlay on the terrain (ray-cast heights) so it follows the real relief."""
    wf = o.get('waterfront', True)
    if wf is False or info is None or 'hd' not in info: return
    wf = {} if wf is True else wf
    S = float(wf.get('sizeM', 300.0)); NT = int(wf.get('texRes', 1536)); cx, cy = center_xy; rs = np.random.RandomState(int(wf.get('seed', 11)))
    zs_, stx, sty, pcx0, pcy0, Dw, Dh = info['map']
    def sample(arr, X, Y):
        px_, py_ = merc_to_px(X / K0 + MX0, Y / K0 + MY0, zs_, stx, sty); return bilinear(arr, px_ - pcx0, py_ - pcy0)
    # --- distance fields on a 1 m grid
    NG = int(S); gx = np.linspace(cx - S / 2, cx + S / 2, NG); gy = np.linspace(cy + S / 2, cy - S / 2, NG); GX, GY = np.meshgrid(gx, gy)
    wsm = sample(box_blur(info['water'].astype(np.float32), 1), GX, GY)
    for _ in range(2): wsm = box_blur(wsm, 6)            # the drape mask is stair-stepped at ~13 m/px: smooth the coast contour (+-12 m)
    wet = wsm > 0.5
    has_water = bool(wet.any())
    cell = S / (NG - 1)
    sd_land = _chamfer(wet, cell) if has_water else np.full((NG, NG), 999.0, np.float32)      # land cell -> metres to water
    for _ in range(2): sd_land = box_blur(sd_land, 2)
    sd_land = np.where(wet, 0.0, sd_land)
    dpath = _dist_to_polyline(GX, GY, path_xy) if len(path_xy) > 1 else np.full((NG, NG), 999.0, np.float32)
    # --- overlay mask texture (RGBA = quay, promenade, footpath, alpha = any)
    xt = np.linspace(cx - S / 2, cx + S / 2, NT); yt = np.linspace(cy + S / 2, cy - S / 2, NT); TX, TY = np.meshgrid(xt, yt)
    up = lambda a: bilinear(a, (TX - (cx - S / 2)) / cell, ((cy + S / 2) - TY) / cell)
    sdt = up(sd_land); dpt = up(dpath); wett = up(wet.astype(np.float32))
    nz_ = _vnoise(NT, NT, NT / 40.0, 3) * 2 - 1; sdt = sdt + nz_ * 0.35
    qw, pw, fw = float(wf.get('quayWidthM', 4.0)), float(wf.get('promenadeM', 7.0)), float(wf.get('pathWidthM', 2.6))
    sst_ = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
    rw = float(wf.get('roadWidthM', 7.0)); r0 = qw + pw * 1.25 + 1.0
    land_ok = sst_(0.0, 0.25, sdt) if has_water else np.zeros_like(sdt)
    quay = land_ok * (1 - sst_(qw - 0.15, qw + 0.15, sdt))
    along = _vnoise(NT, NT, NT / 18.0, 9)                         # patchy promenade width so it does not look ruled
    prom = sst_(qw - 0.1, qw + 0.2, sdt) * (1 - sst_(r0 - 0.4, r0 - 0.1, sdt)) * (1 if has_water else 0)
    fpath = 1 - sst_(fw / 2 - 0.25, fw / 2 + 0.25, dpt + _vnoise(NT, NT, NT / 60.0, 4) * 0.25) if len(path_xy) > 1 else np.zeros_like(sdt)
    fpath = fpath * (1 - wett)
    # waterfront street behind the promenade (asphalt, centre line, pavement on the building side)
    road = (sst_(r0 - 0.3, r0 + 0.3, sdt) * (1 - sst_(r0 + rw - 0.3, r0 + rw + 0.3, sdt))) * (1 if (has_water and wf.get('road', True) is not False) else 0)
    line = road * (1 - sst_(0.08, 0.22, np.abs(sdt - (r0 + rw / 2)))) * (np.mod((TX + TY) * 0.32, 1.0) < 0.55)
    side = sst_(r0 + rw - 0.2, r0 + rw + 0.2, sdt) * (1 - sst_(r0 + rw + 2.6 - 0.2, r0 + rw + 2.6 + 0.2, sdt)) * (1 if road.any() else 0)
    road = road * (1 - fpath); line = line * (1 - fpath); side = side * (1 - fpath)
    lw_ = float(wf.get('groundWidthM', 22.0)); en_ = _vnoise(NT, NT, NT / 25.0, 6) * 2 - 1
    lawn = (sst_(r0 + rw + 2.2, r0 + rw + 3.0, sdt) * (1 - sst_(r0 + rw + 2.6 + lw_ * 0.6, r0 + rw + 2.6 + lw_, sdt + en_ * 4.0))) * (1 if has_water else 0)
    lawn = np.maximum(lawn, fpath * 0.0) * (1 - fpath)
    alpha = np.clip(np.maximum.reduce([quay, prom, fpath, road, side, lawn * 0.97]), 0, 1)
    mask = np.stack([quay, prom, fpath, road], -1).astype(np.float32)
    mask2 = np.stack([line, side, lawn, alpha], -1).astype(np.float32)
    mf = os.path.join(CACHE, f'wf_{hashlib.sha1(json.dumps(['v3', S, NT, cx, cy, qw, pw, fw, path_xy, wf.get('roadWidthM', 7.0), wf.get('road', True)]).encode()).hexdigest()[:10]}.png')
    mf2 = mf.replace('.png', '_b.png')
    if not os.path.exists(mf): np_image('wfmask', mask, 'Non-Color', mf)
    if not os.path.exists(mf2): np_image('wfmask2', mask2, 'Non-Color', mf2)
    mim = bpy.data.images.load(mf); mim.colorspace_settings.name = 'Non-Color'; mim.alpha_mode = 'CHANNEL_PACKED'
    mim2 = bpy.data.images.load(mf2); mim2.colorspace_settings.name = 'Non-Color'; mim2.alpha_mode = 'CHANNEL_PACKED'
    # --- overlay mesh: 2 m grid following the terrain
    M = int(S / 1.0) + 1; ox = np.linspace(cx - S / 2, cx + S / 2, M); oy = np.linspace(cy - S / 2, cy + S / 2, M); OX, OY = np.meshgrid(ox, oy)
    QH = float(wf.get('quayHeightM', 0.9))
    verts, faces, uvs = [], [], []
    # signed distance to the (smoothed) shore: + on land, - in the water; the quay slab is raised over [-1.2 m, qw+0.5 m] so no water shows through
    sd_in = _chamfer(~wet, cell) if has_water else np.zeros((NG, NG), np.float32)
    for _ in range(2): sd_in = box_blur(sd_in, 2)
    sgn = np.where(wet, -sd_in, sd_land).astype(np.float32)
    sg = bilinear(sgn, (OX - (cx - S / 2)) / cell, ((cy + S / 2) - OY) / cell)
    rq = (sst_(-1.2, 0.2, sg) * (1 - sst_(r0 + rw + 4.0, r0 + rw + 12.0, sg))) if has_water else np.zeros_like(sg)
    rb = sst_(-1.2, 0.2, sg) * (1 - sst_(r0 + rw + 2.6 + lw_ + 2.0, r0 + rw + 2.6 + lw_ + 10.0, sg)) if has_water else np.zeros_like(sg)
    zz = np.zeros((M, M), np.float32)
    for j in range(M):
        for i in range(M):
            g = ground_z(float(OX[j, i]), float(OY[j, i])); r_ = float(rq[j, i]); zz[j, i] = g + 0.045 + (max(g, 0.3) - g) * float(rb[j, i]) + (max(g, QH) - max(g, 0.3)) * r_
    for j in range(M):
        for i in range(M): verts.append((float(OX[j, i]), float(OY[j, i]), float(zz[j, i])))
    for j in range(M - 1):
        for i in range(M - 1): a_ = j * M + i; faces.append((a_, a_ + 1, a_ + M + 1, a_ + M))
    me = bpy.data.meshes.new('waterfront'); me.from_pydata(verts, [], faces); me.update()
    uv = me.uv_layers.new(name='UV'); 
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index; uv.data[li].uv = ((verts[vi][0] - (cx - S / 2)) / S, (verts[vi][1] - (cy - S / 2)) / S)
    for p_ in me.polygons: p_.use_smooth = True
    ob = bpy.data.objects.new('waterfront', me); sc.collection.objects.link(ob); GROUND.append(ob); _bvh.clear()
    # --- material
    m = bpy.data.materials.new('waterfront'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
    tc = t.nodes.new('ShaderNodeTexCoord'); mt = t.nodes.new('ShaderNodeTexImage'); mt.image = mim; mt.extension = 'CLIP'; mt.interpolation = 'Linear'; t.links.new(tc.outputs['UV'], mt.inputs[0])
    sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(mt.outputs['Color'], sp.inputs[0])
    mt2 = t.nodes.new('ShaderNodeTexImage'); mt2.image = mim2; mt2.extension = 'CLIP'; mt2.interpolation = 'Linear'; t.links.new(tc.outputs['UV'], mt2.inputs[0])
    sp2 = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(mt2.outputs['Color'], sp2.inputs[0])
    def brick(scale_w, scale_h, c1, c2, mortar, msize=0.02):
        bk = t.nodes.new('ShaderNodeTexBrick'); bk.inputs['Color1'].default_value = lin(c1); bk.inputs['Color2'].default_value = lin(c2); bk.inputs['Mortar'].default_value = lin(mortar)
        bk.inputs['Scale'].default_value = 1.0; bk.inputs['Mortar Size'].default_value = msize; bk.inputs['Mortar Smooth'].default_value = 0.1; bk.inputs['Bias'].default_value = 0.0
        bk.inputs['Brick Width'].default_value = scale_w; bk.inputs['Row Height'].default_value = scale_h; bk.offset = 0.5; bk.offset_frequency = 2
        t.links.new(tc.outputs['Object'], bk.inputs['Vector']); return bk
    slab = brick(2.4, 1.2, '#a8a69f', '#9a9890', '#5f5e59', 0.012)
    pave = brick(0.5, 0.25, '#8e7b69', '#a08a76', '#6c645c', 0.02)
    gnoise = t.nodes.new('ShaderNodeTexNoise'); gnoise.inputs['Scale'].default_value = 6.0; gnoise.inputs['Detail'].default_value = 8; t.links.new(tc.outputs['Object'], gnoise.inputs['Vector'])
    fnoise = t.nodes.new('ShaderNodeTexNoise'); fnoise.inputs['Scale'].default_value = 60.0; fnoise.inputs['Detail'].default_value = 6; t.links.new(tc.outputs['Object'], fnoise.inputs['Vector'])
    stain = _mm(t, 'ADD', 0.75, _mm(t, 'MULTIPLY', gnoise.outputs['Fac'], 0.5))                        # concrete staining
    def mixc(f, a_, b_):
        mx_ = t.nodes.new('ShaderNodeMix'); mx_.data_type = 'RGBA'; t.links.new(f, mx_.inputs['Factor']); t.links.new(a_, mx_.inputs['A']); t.links.new(b_, mx_.inputs['B']); return mx_.outputs['Result']
    def tintc(col, f):
        mx_ = t.nodes.new('ShaderNodeMix'); mx_.data_type = 'RGBA'; mx_.blend_type = 'MULTIPLY'; mx_.inputs['Factor'].default_value = 1.0; t.links.new(col, mx_.inputs['A'])
        cb = t.nodes.new('ShaderNodeCombineColor'); [t.links.new(f, cb.inputs[i_]) for i_ in range(3)]; t.links.new(cb.outputs[0], mx_.inputs['B']); return mx_.outputs['Result']
    c_quay = tintc(slab.outputs['Color'], stain)
    c_prom = tintc(pave.outputs['Color'], _mm(t, 'ADD', 0.8, _mm(t, 'MULTIPLY', fnoise.outputs['Fac'], 0.35)))
    gr = t.nodes.new('ShaderNodeValToRGB'); gr.color_ramp.elements[0].color = lin('#5f5a50'); gr.color_ramp.elements[1].color = lin('#9a9283'); t.links.new(fnoise.outputs['Fac'], gr.inputs[0])
    col = mixc(sp.outputs['Green'], c_quay, c_prom)
    col = mixc(sp.outputs['Blue'], col, gr.outputs[0])
    asph = t.nodes.new('ShaderNodeValToRGB'); asph.color_ramp.elements[0].color = lin('#2d2e31'); asph.color_ramp.elements[1].color = lin('#4a4a4d'); t.links.new(fnoise.outputs['Fac'], asph.inputs[0])
    col = mixc(mt.outputs['Alpha'], col, asph.outputs[0])                                    # road (alpha of image 1 = road mask)
    lc = t.nodes.new('ShaderNodeRGB'); lc.outputs[0].default_value = lin('#d8d6cc'); col = mixc(_mm(t, 'MULTIPLY', sp2.outputs['Red'], 0.9), col, lc.outputs[0])     # centre line
    col = mixc(sp2.outputs['Green'], col, c_prom)                                                                                      # pavement on the building side
    gn2 = t.nodes.new('ShaderNodeTexNoise'); gn2.inputs['Scale'].default_value = 0.45; gn2.inputs['Detail'].default_value = 3; t.links.new(tc.outputs['Object'], gn2.inputs['Vector'])
    gr2 = t.nodes.new('ShaderNodeValToRGB'); gr2.color_ramp.elements[0].color = lin('#4d6a2f'); gr2.color_ramp.elements[1].color = lin('#8a8b4c')
    e2_ = gr2.color_ramp.elements.new(0.55); e2_.color = lin('#6d8a3d'); t.links.new(gn2.outputs['Fac'], gr2.inputs[0])
    grass = tintc(gr2.outputs[0], _mm(t, 'ADD', 0.78, _mm(t, 'MULTIPLY', fnoise.outputs['Fac'], 0.5)))
    col = mixc(sp2.outputs['Blue'], col, grass)                                                                                         # lawn / verge
    # kerb / wet edge: the quay is darker and glossier within 0.7 m of the water
    t.links.new(col, b.inputs['Base Color'])
    wet_edge = _mm(t, 'MULTIPLY', sp.outputs['Red'], _mm(t, 'SUBTRACT', 1.0, _mm(t, 'MULTIPLY', sp.outputs['Red'], 1.0)))
    t.links.new(_mm(t, 'SUBTRACT', 0.86, _mm(t, 'MULTIPLY', wet_edge, 1.4)), b.inputs['Roughness'])
    height = _mm(t, 'ADD', _mm(t, 'MULTIPLY', slab.outputs['Fac'], 0.5), _mm(t, 'MULTIPLY', pave.outputs['Fac'], 0.35)); height = _mm(t, 'ADD', height, _mm(t, 'MULTIPLY', fnoise.outputs['Fac'], 0.25))
    bp = t.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = 0.04; bp.inputs['Strength'].default_value = 0.9; t.links.new(height, bp.inputs['Height']); t.links.new(bp.outputs['Normal'], b.inputs['Normal'])
    tr_ = t.nodes.new('ShaderNodeBsdfTransparent'); mx2 = t.nodes.new('ShaderNodeMixShader'); t.links.new(mt2.outputs['Alpha'], mx2.inputs[0]); t.links.new(tr_.outputs[0], mx2.inputs[1]); t.links.new(b.outputs[0], mx2.inputs[2])
    t.links.new(add_haze(m, mx2.outputs[0]), t.nodes['Material Output'].inputs[0]); ob.data.materials.append(m)
    if has_water and os.environ.get('VENOXAL_DEBUG_SHORE'):
        tgt = qw + pw * 0.5; ys_i, xs_i = np.where(np.abs(sd_land - tgt) < 0.6); sel = np.argsort(gx[xs_i])[::max(1, len(xs_i) // 14)]
        log('shore promenade pts (lon,lat): ' + ' '.join('[%.5f,%.5f]' % xy2ll(float(gx[xs_i[k]]), float(gy[ys_i[k]])) for k in sel))
    log(f'waterfront: overlay {S:.0f} m, water in window: {has_water}, quay px {(quay > 0.5).mean() * 100:.1f}%, promenade {(prom > 0.5).mean() * 100:.1f}%, path {(fpath > 0.5).mean() * 100:.1f}%')
    # --- props along the shore: bollards on the kerb, lamp posts + benches on the promenade
    if has_water and wf.get('props', True) is not False:
        gyy, gxx = np.gradient(sd_land, cell)       # d sd / d row (south), d sd / d x (east)
        def cand(lo, hi, step):
            ys_i, xs_i = np.where((sd_land > lo) & (sd_land < hi) & (dpath > 2.0)); out = []
            idx = rs.permutation(len(ys_i)); pts_ = []
            for k_ in idx:
                x_, y_ = gx[xs_i[k_]], gy[ys_i[k_]]
                if all(math.hypot(x_ - q_[0], y_ - q_[1]) >= step for q_ in pts_): pts_.append((x_, y_, gxx[ys_i[k_], xs_i[k_]], -gyy[ys_i[k_], xs_i[k_]]))
                if len(pts_) > 60: break
            return pts_
        gm = mat('#2c2f33', 0.5, 0.6, 'metal'); wm = mat('#7d5a3a', 0.8, 0, 'wood'); cm_ = mat('#e8e2d0', 0.5, 0, 'lamphead'); bm_ = mat('#d9b310', 0.5, 0.2, 'bollard')
        lamp_me = _shared_mesh('lamp', [('cyl', (0.07, 4.6), (0, 0, 2.3), 0), ('box', (0.9, 0.12, 0.1), (0.4, 0, 4.55), 0), ('box', (0.35, 0.2, 0.1), (0.8, 0, 4.48), 1)])
        bench_me = _shared_mesh('bench', [('box', (1.7, 0.45, 0.06), (0, 0, 0.45), 0), ('box', (1.7, 0.06, 0.45), (0, -0.2, 0.7), 0), ('box', (0.08, 0.4, 0.45), (-0.75, 0, 0.22), 1), ('box', (0.08, 0.4, 0.45), (0.75, 0, 0.22), 1)])
        boll_me = _shared_mesh('bollard', [('cyl', (0.14, 0.75), (0, 0, 0.375), 0)])
        for me_, ms_ in ((lamp_me, [gm, cm_]), (bench_me, [wm, gm]), (boll_me, [bm_])): [me_.materials.append(x_) for x_ in ms_]
        counts = {'lamp': 0, 'bench': 0, 'bollard': 0}
        def put(me_, nm, x_, y_, rot, z_off=0.0):
            ob_ = bpy.data.objects.new(nm, me_); ob_.location = (x_, y_, max(ground_z(x_, y_), QH) + z_off); ob_.rotation_euler = (0, 0, rot); sc.collection.objects.link(ob_); counts[nm] += 1
        for x_, y_, gx_, gy_ in cand(0.7, 1.2, 6.5)[:18]: put(boll_me, 'bollard', x_, y_, 0.0)
        for x_, y_, gx_, gy_ in cand(qw + 1.2, qw + 2.4, 18.0)[:10]: put(lamp_me, 'lamp', x_, y_, math.atan2(-gy_, -gx_) )
        for x_, y_, gx_, gy_ in cand(qw + 0.6, qw + 1.6, 30.0)[:6]: put(bench_me, 'bench', x_, y_, math.atan2(gy_, gx_) + math.pi / 2)
        log('waterfront props:', counts)
    # --- buildings behind the promenade on built-up pixels (only if no OSM building layer was loaded)
    if wf.get('buildings', True) is not False and not OSM_BUILDINGS[0]:
        urb_i = info['cls'][..., 1]; nb = int(wf.get('buildingCount', 22)); placed = []; tries = 0
        far = float(wf.get('buildingMinDistM', 40.0)); sdmin = (r0 + rw + 2.6 + 4.0) if has_water else 20.0
        sdsm = box_blur(box_blur(sd_land, 8), 8); gyb, gxb = np.gradient(sdsm, cell)
        bmat = facade_material()
        while len(placed) < nb and tries < 4000:
            tries += 1
            x_ = cx + (rs.rand() - 0.5) * S * 0.95; y_ = cy + (rs.rand() - 0.5) * S * 0.95
            ii = int(np.clip((x_ - (cx - S / 2)) / cell, 0, NG - 1)); jj = int(np.clip(((cy + S / 2) - y_) / cell, 0, NG - 1))
            if sd_land[jj, ii] < sdmin or sd_land[jj, ii] > sdmin + 75 or dpath[jj, ii] < far or sample(urb_i, x_, y_) < 0.12 and rs.rand() < 0.85: continue
            wdt, dpt_, hgt_ = rs.uniform(11, 24), rs.uniform(9, 17), rs.choice([7, 10, 13, 17, 22, 28], p=[.2, .24, .24, .16, .1, .06]) * rs.uniform(0.9, 1.12)
            rot = (math.atan2(gyb[jj, ii], gxb[jj, ii]) if has_water else rs.uniform(0, math.pi)) + math.pi / 2 + (rs.rand() - 0.5) * 0.08
            if any(math.hypot(x_ - px_, y_ - py_) < (wdt + pw_) * 0.75 for px_, py_, pw_ in placed): continue
            z0 = min(ground_z(x_ + dx * wdt / 2, y_ + dy * dpt_ / 2) for dx in (-1, 1) for dy in (-1, 1))
            hz = ground_z(x_, y_); base = min(z0, hz) - 2.0
            hh = hgt_ + (hz - base)
            me_b = bpy.data.meshes.new('bld'); import bmesh
            bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
            for v_ in bm.verts: v_.co.x *= wdt; v_.co.y *= dpt_; v_.co.z = (v_.co.z + 0.5) * hh
            bm.to_mesh(me_b); bm.free(); me_b.materials.append(bmat)
            ob_b = bpy.data.objects.new('bld', me_b); ob_b.location = (x_, y_, base); ob_b.rotation_euler = (0, 0, rot); sc.collection.objects.link(ob_b)
            placed.append((x_, y_, max(wdt, dpt_)))
        log(f'waterfront: {len(placed)} procedural buildings')

OSM_BUILDINGS = [False]
# ------------------------------------------------------------------ build the scene (grounds first, then things that snap to them)
objs = spec.get('objects', [])
for o in objs:
    if o.get('kind') == 'place':
        build_place(o)
        if o.get('surround', True):   # lower-res ring 3x the size so tilted views don't end at the bbox edge
            bb = o['bbox']; cw, ch = bb[2] - bb[0], bb[3] - bb[1]
            o2 = dict(o, bbox=[bb[0] - cw, bb[1] - ch, bb[2] + cw, bb[3] + ch], demZoom=max(6, o['demZoom'] - 2), drapeZoom=max(6, o['drapeZoom'] - 2))
            if o.get('surroundSpec'): o2.update(o['surroundSpec'])      # A2: node sized it from the camera frustum and downloaded its tiles
            elif o.get('surroundZooms'): o2['demZoom'], o2['drapeZoom'] = o['surroundZooms']
            try: GROUND.remove(build_place(o2, 'surround', lower=1.5, segs=160)); GROUND.append(bpy.data.objects['surround'])
            except Exception as e: log('surround skipped:', e)
        build_osm(o, o)
        _fo = next((q for q in objs if q.get('kind') == 'glb' and (q.get('path') or q.get('at'))), None)
        if o.get('trees', True) is not False and (o.get('trees') or _fo):
            _tr = dict(o['trees']) if isinstance(o.get('trees'), dict) else {}
            if 'centerXY' not in _tr and _fo is not None: _tr['centerXY'] = to_xy((_fo.get('path') or [_fo.get('at')])[0])
            try: build_trees(dict(o, trees=_tr), None, INFOS.get('place'))
            except Exception as e: log('trees skipped:', e)
        if _fo is not None and o.get('waterfront', True) is not False:
            _pp = [q for q in (_fo.get('path') or [_fo.get('at')]) if not (isinstance(q, dict) and 'anim' in q)]
            _pxy = [to_xy(q) for q in _pp]
            _wc = (o.get('waterfront') or {}).get('centerXY') if isinstance(o.get('waterfront'), dict) else None
            _wc = _wc or (sum(q[0] for q in _pxy) / len(_pxy), sum(q[1] for q in _pxy) / len(_pxy))
            try: build_waterfront(o, INFOS.get('place'), _wc, _pxy)
            except Exception as e: import traceback; log('waterfront skipped:', e, traceback.format_exc()[-600:])
    elif o.get('kind') == 'terrain': build_terrain(o)
water_noise = None
wobj = [o for o in objs if o.get('kind') == 'water'] or ([{'kind': 'water'}] if places and spec.get('water', True) is not False else [])
o_water = wobj[0] if wobj else {}
for o in wobj: _, water_noise = build_water(o)
legacy_terrain = next((o for o in objs if o.get('kind') == 'terrain'), None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import section as SECTION
SECTION.H.update(mat=mat, lin=lin, log=log, fps=a.fps, nframes=nframes, sc=sc)
built = []
for o in objs:
    k = o.get('kind')
    if k in ('place', 'terrain', 'water'): continue
    if k in SECTION.KINDS:   # D1: cut-away section, iceberg, instruments (scripts/blender/section.py)
        ob = SECTION.KINDS[k](o)
        if ob is not None and o.get('name'): FOLLOW.setdefault(o['name'], {})
        continue
    ob = build_glb(o) if k == 'glb' else add_simple(o)
    if ob is None: continue
    built.append((o, ob))
    if k != 'glb' and o.get('snap'):
        if legacy_terrain and not places:
            p_ = o.get('pos', [0, 0, 0]); ob.location.z = terrain_h(legacy_terrain, p_[0], p_[2] if len(p_) > 2 else 0)
        else: ob.location.z = ground_z(ob.location.x, ob.location.y)
    t0_, gr_ = o.get('t', 0), o.get('grow', 0)
    if gr_ and t0_ is not None:
        base = ob.scale.copy(); ob.scale = base * 0.001; ob.keyframe_insert('scale', frame=max(1, int(t0_ * a.fps)))
        ob.scale = base; ob.keyframe_insert('scale', frame=int((t0_ + gr_) * a.fps) + 1)
    if k == 'walker' and o.get('path'):   # legacy capsule walker
        pts = [to_xy(p) for p in o['path']]; spd = o.get('speed', 40); acc = 0; seg = [0]
        for i in range(1, len(pts)): acc += math.dist(pts[i], pts[i - 1]); seg.append(acc)
        for f in range(1, nframes + 1, 2):
            d = min(max(0.0, (f / a.fps - o.get('t', 0))) * spd, acc)
            i = max(1, next((k2 for k2 in range(1, len(seg)) if seg[k2] >= d), len(seg) - 1)); u = (d - seg[i - 1]) / max(1e-6, seg[i] - seg[i - 1])
            x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * u; y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * u
            z = terrain_h(legacy_terrain, x, -y) if legacy_terrain and not places else ground_z(x, y)
            ob.location = (x, y, z); ob.rotation_euler = (0, 0, math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]) - math.pi / 2)
            ob.keyframe_insert('location', frame=f); ob.keyframe_insert('rotation_euler', frame=f)

if SECTION.H.get('cut'): SECTION.apply_cut(SECTION.H['cut'])   # D2: the world in front of the slice fades out (after every object exists)
# ------------------------------------------------------------------ motion along paths (characters + props), keyframed per frame
def path_plan(o, speed):
    """-> list of (t, x, y, moving) samples per output frame, following points and stop events {anim, dur} / {t, anim}"""
    pts, events = [], []
    for it in o.get('path', []):
        if isinstance(it, dict) and ('anim' in it or 'wait' in it) and not ('at' in it):
            events.append((len(pts), it))
        else: pts.append(to_xy(it))
    if not pts: pts = [to_xy(o.get('at') or o.get('pos') or [0, 0, 0])]
    t = o.get('t', 0.0); legs = []          # (t_start, t_end, p0, p1) or stop (t_start, t_end, p, p)
    cur = pts[0]; ei = 0
    def add_stops(i):
        nonlocal t, ei
        while ei < len(events) and events[ei][0] == i:
            ev = events[ei][1]; ei += 1
            if 'dur' in ev or 'wait' in ev: d = ev.get('dur', ev.get('wait')); legs.append((t, t + d, cur, cur, ev.get('anim', 'Idle'))); t += d
            elif 't' in ev and ev['t'] > t: legs.append((t, ev['t'], cur, cur, ev.get('anim', 'Idle'))); t = ev['t']
    add_stops(1)
    for i in range(1, len(pts)):
        d = math.dist(pts[i - 1], pts[i]); dur = d / max(1e-6, speed)
        legs.append((t, t + dur, pts[i - 1], pts[i], None)); t += dur; cur = pts[i]; add_stops(i + 1)
    return legs, pts
def pos_at(legs, pts, t, t0):
    if t < t0 or not legs: return pts[0][0], pts[0][1], False, None
    for (a0, a1, p0, p1, anim) in legs:
        if t <= a1:
            u = 0 if a1 <= a0 else (t - a0) / (a1 - a0); return p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u, anim is None and p0 != p1, anim
    return pts[-1][0], pts[-1][1], False, None

for ch in CHARS:
    o = ch['o']; root = ch['root']; speed = o.get('speed', ch['spd']); rate = speed / max(1e-6, ch['spd'])
    legs, pts = path_plan(o, speed); t0 = o.get('t', 0.0)
    turn_max = math.radians(o.get('turnRate', 200)) / a.fps
    head = None; act_t = ch['a0']; idle_t = ch['idle_rng'][0] if ch['idle_rng'] else 0; w_walk = 0.0 if t0 > 0 else 1.0
    prev = None; xs_log = []
    for f in range(1, nframes + 1):
        t = (f - 1) / a.fps
        x, y, moving, anim = pos_at(legs, pts, t, t0)
        # heading from the path tangent a little ahead (smooth), limited turn rate
        x2, y2, _, _ = pos_at(legs, pts, t + 0.25, t0)
        want = math.atan2(y2 - y, x2 - x) if math.hypot(x2 - x, y2 - y) > 1e-3 else (head if head is not None else 0.0)
        if head is None: head = want
        dh = (want - head + math.pi) % (2 * math.pi) - math.pi; head += max(-turn_max, min(turn_max, dh))
        # walk/idle blend (0.25 s) and clip time: walking advances the walk clip by `rate` action frames per frame
        target = 1.0 if moving else 0.0; w_walk += max(-1 / (0.25 * a.fps), min(1 / (0.25 * a.fps), target - w_walk))
        if moving or w_walk > 0: act_t += rate * w_walk + (0.0 if moving else 0.35 * w_walk)
        idle_t += 1.0
        sw, si = ch['walk'], ch['idle']
        cyc = ch['cyc']; sw.strip_time = ch['a0'] + (act_t - ch['a0']) % cyc; sw.keyframe_insert('strip_time', frame=f)
        if si:
            ir = ch['idle_rng']; si.strip_time = ir[0] + (idle_t % max(1, ir[1] - ir[0])); si.keyframe_insert('strip_time', frame=f)
            si.influence = 1.0 - w_walk; si.keyframe_insert('influence', frame=f); sw.influence = 1.0; sw.keyframe_insert('influence', frame=f)
        else:
            sw.influence = 1.0; sw.keyframe_insert('influence', frame=f)
        # root motion clips: cancel the hips travel so the PATH drives the position
        off = Vector((0, 0, 0))
        if ch['root_motion']:
            hp = ch['hips']; at_ = sw.strip_time; k = min(range(len(hp)), key=lambda i: abs(hp[i][0] - at_)); d_ = hp[k][1] - hp[0][1]
            off = Vector((-d_.x, -d_.y, 0))
        rot = head - ch['fwd_angle']
        root.rotation_euler = (0, 0, rot)
        off.rotate(mathutils.Euler((0, 0, rot)))
        gz = ground_z(x, y)
        root.location = (x + off.x, y + off.y, gz - ch['foot_offset'] + o.get('lift', 0.0))
        root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_euler', frame=f)
        FOLLOW.setdefault(o.get('name', 'char'), {})[f] = Vector((x, y, gz))
        if f in (1, nframes) or f % 30 == 0: xs_log.append(f'f{f}:({x:.1f},{y:.1f},{gz:.1f})')
    for st in (ch['walk'], ch['idle']):
        if st and st.fcurves:
            for fc in st.fcurves:
                for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    log('character path', ' '.join(xs_log))
    if os.environ.get('VENOXAL_DEBUG_CHAR'):
        for fdbg in (int(x) for x in os.environ['VENOXAL_DEBUG_CHAR'].split(',')):
            sc.frame_set(fdbg); dg = bpy.context.evaluated_depsgraph_get(); zs_ = []
            for ob_ in root.children_recursive:
                if ob_.type != 'MESH': continue
                ev = ob_.evaluated_get(dg); me_ = ev.to_mesh(); mw_ = ev.matrix_world
                zs_ += [(mw_ @ v.co).z for v in me_.vertices]; ev.to_mesh_clear()
            arm_ = ch['arm'].evaluated_get(dg); fb_ = [b for b in arm_.pose.bones if 'foot' in b.name.lower() and 'toe' not in b.name.lower()][:2]
            fp_ = ' '.join(f'{b.name[-8:]}=({(arm_.matrix_world @ b.head).x:.3f},{(arm_.matrix_world @ b.head).z:.3f})' for b in fb_)
            log(f'debug f{fdbg}: {fp_} root z {root.location.z:.3f}, ground {ground_z(root.location.x, root.location.y):.3f}, mesh min z {min(zs_):.3f}, terrain_h {terrain_h(legacy_terrain, root.location.x, -root.location.y) if legacy_terrain else -1:.3f}, ground objs {[g.name for g in GROUND]}, max z {max(zs_):.3f}, foot_offset {ch["foot_offset"]:.3f}, scale {ch["scale"]:.3f}')
        sc.frame_set(1)

for mv in MOVERS:
    o = mv['o']; root = mv['root']; speed = o.get('speed', 6.0)
    legs, pts = path_plan(o, speed) if o.get('path') else ([], [to_xy(o.get('at') or o.get('pos') or [0, 0, 0])])
    t0 = o.get('t', 0.0); head = None; bob = o.get('bob', 0.35 if o.get('onWater') else 0); roll = math.radians(o.get('roll', 2.5 if o.get('onWater') else 0))
    per = o.get('bobPeriod', 3.2); wake = mv.get('wake')
    for f in range(1, nframes + 1):
        t = (f - 1) / a.fps
        x, y, moving, _ = pos_at(legs, pts, t, t0) if legs else (pts[0][0], pts[0][1], False, None)
        if legs:
            x2, y2, _, _ = pos_at(legs, pts, t + 0.5, t0)
            if math.hypot(x2 - x, y2 - y) > 1e-3:
                want = math.atan2(y2 - y, x2 - x); head = want if head is None else head + max(-0.05, min(0.05, (want - head + math.pi) % (2 * math.pi) - math.pi))
        yaw = (head - math.pi / 2 if head is not None else -math.radians(o.get('heading', 0))) + fwd_offset(o)
        z = (WATER_LEVEL - o.get('draftM', mv['len'] * 0.04)) if o.get('onWater') else ground_z(x, y)
        if o.get('onWater') and f % 30 == 1 and ground_z(x, y, WATER_LEVEL) > WATER_LEVEL + 0.5: log(f'WARN boat on land at f{f} ({x:.0f},{y:.0f}): ground {ground_z(x, y):.1f} m')
        z += bob * math.sin(2 * math.pi * t / per) - mv['zmin']
        FOLLOW.setdefault(o.get('name', 'prop'), {})[f] = Vector((x, y, WATER_LEVEL if o.get('onWater') else ground_z(x, y)))
        root.location = (x, y, z); root.rotation_euler = (roll * math.sin(2 * math.pi * t / (per * 1.3)), 0.5 * roll * math.sin(2 * math.pi * t / per + 1), yaw)
        root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_euler', frame=f)
        if wake is not None:
            wake.hide_render = not moving; wake.keyframe_insert('hide_render', frame=f)
            back = Vector((0, -mv['len'] * 1.9, 0)); back.rotate(mathutils.Euler((0, 0, head - math.pi / 2 if head is not None else 0)))
            wake.location = (x + back.x, y + back.y, WATER_LEVEL + 0.05); wake.rotation_euler = (0, 0, (head - math.pi / 2) if head is not None else 0)
            wake.keyframe_insert('location', frame=f); wake.keyframe_insert('rotation_euler', frame=f)

for mv in MOVERS: log(f"mover {mv['o'].get('name')}: f60 at {FOLLOW.get(mv['o'].get('name','prop'),{}).get(60)}, zmin {mv['zmin']:.2f}, meshes {[x.name for x in mv['root'].children_recursive if x.type=='MESH']}")
# ------------------------------------------------------------------ camera: map hand-off (B2), orbit, pos+look
cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
cam_d.lens_unit = 'FOV'; cam_d.sensor_fit = 'VERTICAL'; cam_d.clip_start = 0.5; cam_d.clip_end = 200000
MAP_H = spec.get('mapH', 1920 if H > W else 1080)
def ease(e, u):
    u = min(1, max(0, u))
    if e == 'linear': return u
    if e == 'out': return 1 - (1 - u) ** 3
    if e == 'in': return u ** 3
    return u * u * (3 - 2 * u)
def key_pose(k, f=None):
    """-> (pos, look, vfov_deg, right) in Blender metres. An orbit target {"follow": name, "offset": [x, y, up]} tracks a character."""
    o_ = k.get('orbit') or {}
    tg_ = o_.get('target')
    if isinstance(tg_, dict) and tg_.get('follow') is not None and f is not None:
        tr_ = FOLLOW.get(tg_['follow']) or (next(iter(FOLLOW.values())) if FOLLOW else None)
        if tr_:
            T = tr_.get(f, tr_[min(tr_, key=lambda q: abs(q - f))]) + Vector(tuple(tg_.get('offset', [0, 0, 1.0])))
            az_, el_ = math.radians(o_['azimuth']), math.radians(o_['elevation']); r = o_['radius']
            pos = T + Vector((r * math.cos(el_) * math.sin(az_), -r * math.cos(el_) * math.cos(az_), r * math.sin(el_)))
            fwd = (T - pos).normalized(); right = fwd.cross(Vector((0, 0, 1))).normalized()
            return pos, T, k.get('fov', 40), right
    if 'map' in k:
        m = k['map']; c = m.get('center') or ORIGIN; zoom = m['zoom']; pitch = math.radians(m.get('pitch', 0)); br = math.radians(m.get('bearing', 0))
        cx, cy = ll2xy(*c); unit = CIRC / (256 * 2 ** zoom) * K0      # local metres per map pixel
        f_px = MAP_H / 2 * 3.0                                          # tan(36.87/2) = 1/3
        right = Vector((math.cos(br), -math.sin(br), 0)); down = Vector((-math.sin(br), -math.cos(br), 0))   # screen axes on the ground
        gz = m.get('groundZ', 0.0)
        pos = Vector((cx, cy, gz)) + down * (f_px * math.sin(pitch) * unit) + Vector((0, 0, f_px * math.cos(pitch) * unit))
        return pos, Vector((cx, cy, gz)), 36.87, right
    if 'orbit' in k:
        o = k['orbit']; az_, el_ = math.radians(o['azimuth']), math.radians(o['elevation']); r = o['radius']; tg = o.get('target', [0, 0, 0])
        if is_ll(tg) or (isinstance(tg, dict)):
            tx, ty = to_xy(tg); tz = (tg.get('alt', 0) if isinstance(tg, dict) else (tg[2] if len(tg) > 2 else 0)) + (ground_z(tx, ty) if (o.get('snap', True)) else 0)
            T = Vector((tx, ty, tz))
            pos = T + Vector((r * math.cos(el_) * math.sin(az_), -r * math.cos(el_) * math.cos(az_), r * math.sin(el_)))
        else:
            pos_old = [tg[0] + r * math.cos(el_) * math.sin(az_), tg[1] + r * math.sin(el_), tg[2] + r * math.cos(el_) * math.cos(az_)]
            T = P(tg); pos = P(pos_old)
            if o.get('snap', True) and GROUND:   # target height is above the ground under it (like lon/lat targets)
                gz_ = ground_z(T.x, T.y, 0.0); T.z += gz_; pos.z += gz_
        fwd = (T - pos).normalized(); right = fwd.cross(Vector((0, 0, 1))).normalized()
        return pos, T, k.get('fov', 40), right
    pos = k.get('pos', [0, 300, 800]); look = k.get('look', [0, 0, 0])
    Pp = Vector((*to_xy(pos), pos[2] if len(pos) > 2 else 300)) if is_ll(pos) else P(pos)
    Lk = Vector((*to_xy(look), look[2] if len(look) > 2 else 0)) if is_ll(look) else P(look)
    fwd = (Lk - Pp).normalized(); right = fwd.cross(Vector((0, 0, 1))); right = right.normalized() if right.length > 1e-6 else Vector((1, 0, 0))
    return Pp, Lk, k.get('fov', 40), right
_cam = spec.get('camera'); _cam = _cam.get('keys') if isinstance(_cam, dict) else _cam
keys = sorted(_cam or [{'t': 0, 'orbit': {'target': [0, 0, 0], 'radius': 800, 'azimuth': 30, 'elevation': 30}}], key=lambda k: k['t'])
FOLLOW_KEYS = [isinstance((k.get('orbit') or {}).get('target'), dict) and 'follow' in k['orbit']['target'] for k in keys]
poses = [None if fk else key_pose(k) for k, fk in zip(keys, FOLLOW_KEYS)]
CAM_STATE = {}
for f in range(1, nframes + 1):
    t = (f - 1) / a.fps
    i = max([n for n, k in enumerate(keys) if k['t'] <= t] or [0]); j = min(i + 1, len(keys) - 1)
    u = 0 if i == j else ease(keys[j].get('ease'), (t - keys[i]['t']) / max(1e-6, keys[j]['t'] - keys[i]['t']))
    (p0, l0, f0, r0), (p1, l1, f1, r1) = [key_pose(keys[q], f) if FOLLOW_KEYS[q] else poses[q] for q in (i, j)]
    # interpolate the LOOK point and the camera offset in log-distance (zooms feel like the 2D map's scale-space glide)
    look = l0.lerp(l1, u); o0, o1 = p0 - l0, p1 - l1
    d0, d1 = o0.length, o1.length; dirv = o0.normalized().slerp(o1.normalized(), u) if d0 > 1e-6 and d1 > 1e-6 and o0.normalized().dot(o1.normalized()) > -0.99 else o0.normalized().lerp(o1.normalized(), u).normalized()
    dist = math.exp(math.log(max(d0, 1e-3)) * (1 - u) + math.log(max(d1, 1e-3)) * u)
    pos = look + dirv * dist
    right = r0.lerp(r1, u)
    zc = (pos - look).normalized()            # camera +Z points back toward the viewer
    xr = (right - zc * right.dot(zc)); xr = xr.normalized() if xr.length > 1e-6 else Vector((1, 0, 0))
    yu = zc.cross(xr)
    cam.matrix_world = Matrix((xr, yu, zc)).transposed().to_4x4() @ Matrix.Identity(4)
    cam.location = pos
    cam_d.angle = math.radians(f0 + (f1 - f0) * u)
    cam.keyframe_insert('location', frame=f); cam.keyframe_insert('rotation_euler', frame=f); cam_d.keyframe_insert('lens', frame=f)
    CAM_STATE[f] = (dist, math.degrees(math.acos(max(-1.0, min(1.0, zc.z)))))
for fc in (cam.animation_data.action.fcurves if hasattr(cam.animation_data.action, 'fcurves') else []):
    for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'

# ------------------------------------------------------------------ render loop: per-frame timing, resumable ranges
sc.frame_start, sc.frame_end = 1, nframes
fa, fb = 1, nframes
FLIST = None
if a.frames and ',' in a.frames:      # explicit list, e.g. a 12-frame check sheet: "30,80,130"
    FLIST = [min(nframes, max(1, int(x))) for x in a.frames.split(',') if x.strip()]; fa, fb = min(FLIST), max(FLIST)
elif a.frames:
    fa, fb = [int(x) for x in (a.frames.split('-') + [a.frames])[:2]]; fb = min(fb, nframes)
log(f'scene built in {time.time() - T0:.1f}s; rendering frames {fa}-{fb} of {nframes} at {W}x{H}, {sc.render.engine} {a.samples} spp')
times = []
for f in (FLIST or range(fa, fb + 1)):
    fn = os.path.join(a.out, f'f{f:04d}.png')
    if a.resume and os.path.exists(fn) and os.path.getsize(fn) > 1000: continue
    t1 = time.time(); sc.frame_set(f)
    if water_noise is not None:
        for nz_, drift_, amp_ in water_noise: nz_.inputs['W'].default_value = (f - 1) / a.fps * drift_ * o_water.get('speed', 1.0)
        for nm_ in ('foamN', 'capN'):
            for ob_ in bpy.data.materials['water'].node_tree.nodes:
                if ob_.name == nm_: ob_.inputs['W'].default_value = (f - 1) / a.fps * 0.4
    if OCEAN is not None: OCEAN[1].time = (f - 1) / a.fps * o_water.get('speed', 1.0)
    if PITCH_MIX and f in CAM_STATE and not os.environ.get('VENOXAL_NO_DYN'):
        kp = smooth(CAM_STATE[f][1] / 30.0)
        kn = 0.35 + 0.65 * smooth(min(1.0, max(0.0, (CAM_STATE[f][0] - 40) / 400)))   # close to the ground: real shading wins
        for sock, v0, v1 in PITCH_MIX: sock.default_value = (v0 + (v1 - v0) * kp) * kn
    if HAZE_NODES and f in CAM_STATE:
        d_, pd_ = CAM_STATE[f]; k_ = min(1.0, max(0.0, (pd_ - 15) / 30)) if HZ.get('byPitch', True) else 1.0
        for mr in HAZE_NODES:
            mr.inputs[1].default_value = max(d_ * HZ.get('startK', 1.1), HZ.get('start', 1500)); mr.inputs[2].default_value = max(d_ * HZ.get('endK', 5.0), HZ.get('end', 14000))
            mr.inputs[4].default_value = HZ.get('strength', 0.55) * k_
    sc.render.filepath = fn; bpy.ops.render.render(write_still=True)
    dt = time.time() - t1; times.append(dt)
    print(f'FRAME {f}/{nframes} {dt:.2f}s', flush=True)
if times: log(f'rendered {len(times)} frames, mean {sum(times) / len(times):.2f} s/frame, max {max(times):.2f} s')
print('BLENDER_DONE', nframes)
