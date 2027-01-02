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
import sys, json, math, os, argparse, time, hashlib, shutil, subprocess, tempfile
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
ap.add_argument('--track-only', action='store_true')   # only write where the named things are (track.json), no pictures
ap.add_argument('--resume', action='store_true')  # skip frames whose PNG already exists
ap.add_argument('--threads', type=int, default=0)
ap.add_argument('--tiles', default=''); ap.add_argument('--cache', default='')
ap.add_argument('--library', default='')
ap.add_argument('--fast-between', type=float, default=0)   # with a --frames list: also render the frames between where the picture moves more than this many pixels per frame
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
    for k_, v_ in (('denoising_input_passes', 'RGB_ALBEDO_NORMAL'), ('denoising_prefilter', 'FAST'), ('denoising_quality', spec.get('denoise', 'FAST'))):
        try: setattr(cy, k_, v_)
        except Exception: pass
    cy.seed = 7; cy.use_animated_seed = False
    cy.max_bounces = 3; cy.diffuse_bounces = 1; cy.glossy_bounces = 1; cy.transmission_bounces = 1; cy.transparent_max_bounces = 3; cy.volume_bounces = 0
    cy.caustics_reflective = False; cy.caustics_refractive = False; cy.blur_glossy = 1.0
    cy.texture_limit_render = '4096'
    for k_, v_ in (('use_light_tree', False), ('use_auto_tile', False), ('debug_use_spatial_splits', True)):   # measured: about a third faster with trees and grass
        try: setattr(cy, k_, v_)
        except Exception: pass
    sc.render.use_persistent_data = True
    sc.render.use_simplify = True; sc.render.simplify_subdivision_render = 1
try: sc.render.threads_mode = 'FIXED' if a.threads else 'AUTO'; sc.render.threads = a.threads or 1
except Exception: pass
VIEW = spec.get('view', 'Khronos PBR Neutral' if any(o.get('kind') == 'place' for o in spec.get('objects', [])) else 'AgX')   # PBR Neutral keeps satellite colours (= the 2D map) and still rolls off bright sky + sun glints
try: sc.view_settings.view_transform = VIEW; sc.view_settings.look = spec.get('look', 'None') if VIEW == 'AgX' else 'None'
except Exception: pass
sc.view_settings.exposure = spec.get('exposure', 0.0)
# (compositor setup moved below world creation so Mist/Defocus/Glare share one VenoxalComp tree)

OIDN_BIN = shutil.which('oidnDenoise') or os.path.expanduser('~/.local/bin/oidnDenoise')
USE_OIDN = bool(OIDN_BIN and os.path.exists(OIDN_BIN) and spec.get('denoise', True) is not False and not a.alpha and sc.render.engine == 'CYCLES')
def oidn_denoise_png(fn):
    if not USE_OIDN: return
    im = None
    try:
        im = bpy.data.images.load(fn, check_existing=False)
        w_, h_ = im.size
        px = np.array(im.pixels[:], dtype=np.float32).reshape(h_, w_, 4)[:, :, :3]
        with tempfile.TemporaryDirectory(prefix='oidn_') as td:
            pin, pout = os.path.join(td, 'in.pfm'), os.path.join(td, 'out.pfm')
            with open(pin, 'wb') as f_:
                f_.write(f'PF\n{w_} {h_}\n-1.0\n'.encode())
                f_.write(np.ascontiguousarray(px, dtype='<f4').tobytes())
            cmd = [OIDN_BIN, '--ldr', pin, '--srgb', '-q', 'balanced', '-o', pout]
            if a.threads: cmd += ['--threads', str(a.threads)]
            subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
            with open(pout, 'rb') as f_:
                f_.readline(); dims = f_.readline().decode().split(); f_.readline()
                den = np.clip(np.frombuffer(f_.read(), dtype='<f4').reshape(int(dims[1]), int(dims[0]), 3), 0.0, 1.0)
        rgba = np.ones((h_, w_, 4), dtype=np.float32); rgba[:, :, :3] = den
        im.pixels.foreach_set(rgba.ravel()); im.save()
    except Exception as e:
        log('oidn skip:', e)
    finally:
        if im is not None:
            try: bpy.data.images.remove(im)
            except Exception: pass

DOTS = any(isinstance(o.get('city'), dict) and o['city'].get('full') for o in spec.get('objects', []))
def clean_dots(fn):
    """over ground of many kilometres single rays slip between two triangles: lone dark or coloured dots on an even surface take the colour around them"""
    if not DOTS: return
    im = bpy.data.images.load(fn, check_existing=False); w_, h_ = im.size; px = np.empty(w_ * h_ * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(h_, w_, 4); c_ = px[1:-1, 1:-1, :3]
    near_ = np.stack([px[1 + i:h_ - 1 + i, 1 + j:w_ - 1 + j, :3] for i in (-1, 0, 1) for j in (-1, 0, 1) if i or j]); lo_, hi_ = near_.min(0), near_.max(0); even = (hi_ - lo_).max(-1) < 0.14
    dot = even & (np.maximum(lo_ - c_, c_ - hi_).max(-1) > 0.04)
    if dot.any(): c_[dot] = near_[:, dot].mean(0); im.pixels.foreach_set(px.ravel()); im.save()
    bpy.data.images.remove(im)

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
_BASE = None
def base_mosaic(bbox, z):
    """the ready-made satellite world map (public/maps, equirectangular) cut into the same Web Mercator pixels as a tile mosaic"""
    global _BASE
    if _BASE is None: _BASE = tile_rgba(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps/satellite.webp'))
    tx0, ty0, tx1, ty1 = tile_range(bbox, z); w_, h_ = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256; n = 256 * 2 ** z
    lon = ((np.arange(w_) + 0.5 + tx0 * 256) / n) * 360 - 180; lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (np.arange(h_) + 0.5 + ty0 * 256) / n))))
    BH, BW = _BASE.shape[:2]; gx, gy = np.meshgrid((lon + 180) / 360 * BW - 0.5, (90 - lat) / 180 * BH - 0.5)
    out = np.ones((h_, w_, 4), np.float32)
    for i in range(3): out[..., i] = bilinear(_BASE[..., i], gx, gy)
    return out, tx0, ty0
def mosaic(source, bbox, z, ext):
    if source == 'base': return base_mosaic(bbox, z)
    if source == 's2': ext = 'webp'
    tx0, ty0, tx1, ty1 = tile_range(bbox, z)
    out = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256, 4), np.float32); miss = 0
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            f = os.path.join(TILES, source, str(z), str(tx), f'{ty}.{ext}')
            sl = (slice((ty - ty0) * 256, (ty - ty0 + 1) * 256), slice((tx - tx0) * 256, (tx - tx0 + 1) * 256))
            if os.path.exists(f): out[sl] = tile_rgba(f); continue
            miss += 1
            # missing tile: up-sample the nearest cached ancestor (z-1..z-5), like the 2D map
            for d in range(1, 6):
                n = 2 ** d; af = os.path.join(TILES, source, str(z - d), str(tx // n), f'{ty // n}.{ext}')
                if os.path.exists(af):
                    a = tile_rgba(af); s_ = 256 // n; ox, oy = (tx % n) * s_, (ty % n) * s_
                    sub = a[oy:oy + max(1, s_), ox:ox + max(1, s_)]
                    out[sl] = np.repeat(np.repeat(sub, 256 // sub.shape[0], 0), 256 // sub.shape[1], 1)[:256, :256]; break
            else:
                if source == 'terrarium': out[sl] = (128 / 255, 0, 0, 1)   # encodes 0 m: no data = sea level, never a -32 km pit
    if miss: log(f'WARNING {miss} {source} tiles missing at z{z} (filled from coarser tiles / sea level)')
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
def water_weight(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]; l = 0.299 * r + 0.587 * g + 0.114 * b
    ss = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
    return ss(-0.02, 0.05, b - np.maximum(r, g * 0.92)) * (1 - ss(0.26, 0.45, l)) * ss(-0.10, -0.01, b - np.maximum(r, g))
def sea_mask(water, edge_min=0.003, big=0.03, grid=600):
    """open-sea rule shared with the 2D map (src/engine/seaMask.ts): 4-connected water regions (water >= 0.5) that touch
    the border with >= edge_min of the area, or cover >= big of it, are sea; ponds / bluish roofs stay land.
    Runs on a grid of <= `grid` px per side, returns a 0/1 float mask at the input size."""
    from collections import deque
    H0, W0 = water.shape; f = max(1, int(math.ceil(max(H0, W0) / grid)))
    h, w = H0 // f, W0 // f
    g = water[:h * f, :w * f].reshape(h, f, w, f).mean((1, 3)) >= 0.5
    lab = np.zeros((h, w), np.int32); out = np.zeros((h, w), bool); n = h * w; cur = 0
    gl = g.tolist(); ll = lab.tolist()
    for y0 in range(h):
        for x0 in range(w):
            if not gl[y0][x0] or ll[y0][x0]: continue
            cur += 1; q = deque([(y0, x0)]); ll[y0][x0] = cur; mem = []; edge = False
            while q:
                y, x = q.popleft(); mem.append((y, x))
                if x == 0 or y == 0 or x == w - 1 or y == h - 1: edge = True
                for yy, xx in ((y, x - 1), (y, x + 1), (y - 1, x), (y + 1, x)):
                    if 0 <= yy < h and 0 <= xx < w and gl[yy][xx] and not ll[yy][xx]: ll[yy][xx] = cur; q.append((yy, xx))
            if (edge and len(mem) >= edge_min * n) or len(mem) >= big * n:
                for y, x in mem: out[y, x] = True
    up = np.repeat(np.repeat(out, f, 0), f, 1).astype(np.float32)
    full = np.zeros((H0, W0), np.float32); full[:up.shape[0], :up.shape[1]] = up
    if up.shape[0] < H0: full[up.shape[0]:, :up.shape[1]] = up[-1:, :]
    if up.shape[1] < W0: full[:, up.shape[1]:] = full[:, up.shape[1] - 1:up.shape[1]]
    return full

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
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.cycles.sampling_method = 'NONE'; nt = w.node_tree; nt.nodes.clear()
bg = nt.nodes.new('ShaderNodeBackground'); wout = nt.nodes.new('ShaderNodeOutputWorld'); nt.links.new(bg.outputs[0], wout.inputs[0])
hdri = spec.get('hdri')
REPO = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..'))
def lib_file(item_id):
    idx = os.path.join(a.library or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library'), 'index.json')
    try:
        for it in json.load(open(idx))['items']:
            if it['id'] == item_id: return os.path.join(os.path.dirname(idx), it['file'])
    except Exception: pass
    return None
PLACE_SKY = any(o.get('kind') in ('place', 'shot', 'terrain') for o in spec.get('objects', [])) and spec.get('sky') is None and spec.get('skyModel') is None and not hdri
SKY_EXR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/hdri/sky.exr')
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
    if PLACE_SKY and spec.get('clouds', 0.45) and not sc.render.film_transparent:
        # seen sky: the physical sky (its horizon matches the sun) with clouds on a flat layer above; light: a cloudy-sky HDRI turned to the same sun
        N_, L_ = nt.nodes, nt.links; tc_ = N_.new('ShaderNodeTexCoord'); sp_ = N_.new('ShaderNodeSeparateXYZ'); L_.new(tc_.outputs['Generated'], sp_.inputs[0])
        def mth(op_, a_, b_=None, c_=None):
            n_ = N_.new('ShaderNodeMath'); n_.operation = op_
            for i_, v_ in enumerate((a_, b_, c_)):
                if v_ is None: continue
                if isinstance(v_, (int, float)): n_.inputs[i_].default_value = v_
                else: L_.new(v_, n_.inputs[i_])
            return n_.outputs[0]
        zz = mth('MAXIMUM', sp_.outputs['Z'], 0.0); dv = mth('ADD', zz, 0.09); cb = N_.new('ShaderNodeCombineXYZ'); L_.new(mth('DIVIDE', sp_.outputs['X'], dv), cb.inputs[0]); L_.new(mth('DIVIDE', sp_.outputs['Y'], dv), cb.inputs[1])
        cb.inputs[2].default_value = float(spec.get('cloudSeed', 3)) * 7.3
        nz_ = N_.new('ShaderNodeTexNoise'); nz_.inputs['Scale'].default_value = 0.85; nz_.inputs['Detail'].default_value = 7; nz_.inputs['Roughness'].default_value = 0.56; nz_.inputs['Distortion'].default_value = 0.25; L_.new(cb.outputs[0], nz_.inputs['Vector'])
        amount = float(spec.get('clouds', 0.45)); mr_ = N_.new('ShaderNodeMapRange'); mr_.interpolation_type = 'SMOOTHSTEP'; mr_.inputs[1].default_value = 0.62 - 0.3 * amount; mr_.inputs[2].default_value = 0.76 - 0.3 * amount; L_.new(nz_.outputs['Fac'], mr_.inputs[0])
        cov = mth('MULTIPLY', mr_.outputs[0], mth('MULTIPLY', mth('MINIMUM', mth('MULTIPLY', zz, 9.0), 1.0), 0.88))
        shade = N_.new('ShaderNodeMapRange'); shade.inputs[1].default_value = 0.55; shade.inputs[2].default_value = 0.85; shade.inputs[3].default_value = 1.0; shade.inputs[4].default_value = 0.72; L_.new(nz_.outputs['Fac'], shade.inputs[0])
        # low sky fades into the haze colour of the land, so ground and sky meet without a line
        hz_ = N_.new('ShaderNodeMapRange'); hz_.interpolation_type = 'SMOOTHSTEP'; hz_.inputs[1].default_value = -0.005; hz_.inputs[2].default_value = 0.16; hz_.inputs[3].default_value = 1.0; hz_.inputs[4].default_value = 0.0; L_.new(sp_.outputs['Z'], hz_.inputs[0])
        def mixs(k_, a_, b_): m_ = N_.new('ShaderNodeMixShader'); L_.new(k_, m_.inputs[0]); L_.new(a_, m_.inputs[1]); L_.new(b_, m_.inputs[2]); return m_.outputs[0]
        bg.inputs[1].default_value = spec.get('skyStrength', 0.35) * 0.5; ce = N_.new('ShaderNodeBackground'); ce.inputs[0].default_value = (1, 1, 1, 1); L_.new(shade.outputs[0], ce.inputs[1]); he = N_.new('ShaderNodeBackground'); he.inputs[0].default_value = lin((spec.get('haze') or {}).get('color', '#b9cde0'))
        seen = mixs(cov, mixs(hz_.outputs[0], bg.outputs[0], he.outputs[0]), ce.outputs[0]); light = bg.outputs[0]
        if os.path.exists(SKY_EXR):
            env = N_.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(SKY_EXR); mp_ = N_.new('ShaderNodeMapping'); L_.new(tc_.outputs['Generated'], mp_.inputs[0]); L_.new(mp_.outputs[0], env.inputs[0])
            u_ = 0.594   # where the sun is in the picture, 0 = left edge
            mp_.inputs['Rotation'].default_value[2] = -(math.pi / 2 - SUN_AZ) + (math.pi - 2 * math.pi * u_)
            cl = N_.new('ShaderNodeMix'); cl.data_type = 'RGBA'; cl.blend_type = 'DARKEN'; cl.inputs['Factor'].default_value = 1.0; L_.new(env.outputs[0], cl.inputs[6]); cl.inputs[7].default_value = (3, 3, 3, 1)   # the lamp is the sun; no second hard sun
            hb = N_.new('ShaderNodeBackground'); L_.new(cl.outputs[2], hb.inputs[0]); hb.inputs[1].default_value = spec.get('skyLight', 1.7); light = hb.outputs[0]
        lp = N_.new('ShaderNodeLightPath'); out_ = next(n for n in N_ if n.type == 'OUTPUT_WORLD'); L_.new(mixs(lp.outputs['Is Camera Ray'], light, seen), out_.inputs[0])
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

_has_glow_routes = any(o.get('kind') in ('route3d', 'border3d') and float(o.get('glow', 2.0)) > 0 for o in spec.get('objects', []))
_mist_cfg = spec.get('mist')
_defocus_cfg = spec.get('defocus')
_bloom_on = bool(spec.get('bloom') or _has_glow_routes)
if (_bloom_on or _mist_cfg or _defocus_cfg) and not a.alpha:
    try:
        nt_c = bpy.data.node_groups.new('VenoxalComp', 'CompositorNodeTree')
        sc.compositing_node_group = nt_c
        nt_c.interface.new_socket(name='Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        rl_c = nt_c.nodes.new('CompositorNodeRLayers'); out_c = nt_c.nodes.new('NodeGroupOutput')
        cur_c = rl_c.outputs['Image']
        if _mist_cfg:
            mc_ = _mist_cfg if isinstance(_mist_cfg, dict) else {}
            sc.view_layers[0].use_pass_mist = True
            ms_ = sc.world.mist_settings
            ms_.use_mist = True
            ms_.start = float(mc_.get('start', 150.0))
            ms_.depth = float(mc_.get('depth', 2400.0))
            ms_.falloff = str(mc_.get('falloff', 'QUADRATIC')).upper()
            str_ = max(0.0, min(1.0, float(mc_.get('strength', 0.32))))
            if str_ != 1.0:
                mf_ = nt_c.nodes.new('ShaderNodeMath'); mf_.operation = 'MULTIPLY'
                mf_.inputs[1].default_value = str_
                nt_c.links.new(rl_c.outputs['Mist'], mf_.inputs[0])
                mist_fac = mf_.outputs[0]
            else:
                mist_fac = rl_c.outputs['Mist']
            mx_c = nt_c.nodes.new('ShaderNodeMix'); mx_c.data_type = 'RGBA'
            mx_c.inputs[7].default_value = lin(mc_.get('color', '#c6dced'))
            nt_c.links.new(mist_fac, mx_c.inputs[0])
            nt_c.links.new(cur_c, mx_c.inputs[6])
            cur_c = mx_c.outputs[2]
        if _defocus_cfg:
            dc_ = _defocus_cfg if isinstance(_defocus_cfg, dict) else {}
            sc.view_layers[0].use_pass_z = True
            df_c = nt_c.nodes.new('CompositorNodeDefocus')
            df_c.use_zbuffer = True; df_c.scene = sc
            try: df_c.f_stop = float(dc_.get('fstop', 2.8))
            except Exception: pass
            try: df_c.blur_max = float(dc_.get('maxBlur', 10.0))
            except Exception: pass
            try: df_c.z_scale = float(dc_.get('zscale', 1.0))
            except Exception: pass
            nt_c.links.new(cur_c, df_c.inputs['Image'])
            nt_c.links.new(rl_c.outputs['Depth'], df_c.inputs['Z'])
            cur_c = df_c.outputs['Image']
        if _bloom_on:
            gl_c = nt_c.nodes.new('CompositorNodeGlare')
            try: gl_c.inputs['Type'].default_value = 'Fog Glow'
            except Exception: pass
            for k_, v_ in (('Threshold', float(spec.get('bloomThreshold', 1.05))), ('Strength', float(spec.get('bloomStrength', 0.22))), ('Size', 0.65)):
                try: gl_c.inputs[k_].default_value = v_
                except Exception: pass
            nt_c.links.new(cur_c, gl_c.inputs['Image'])
            cur_c = gl_c.outputs['Image']
        nt_c.links.new(cur_c, out_c.inputs['Image'])
    except Exception as e:
        log('compositor skip:', e)

# distance haze for the big surfaces (terrain + water): mix toward the haze colour by camera distance
# Like the 2D map: haze starts just past the look point and grows toward the horizon; it is OFF below 15 deg pitch and full at 45+.
# Distances are relative to the camera->look distance, updated every frame (HAZE_NODES), so a high top-down shot stays clear.
HZ = spec.get('haze', {}) if spec.get('haze') is not False else None
HAZE_NODES = []
# (socket, value at pitch 0, value at pitch >= 30): top-down frames look exactly like the flat 2D map, tilted ones get 3D light
PITCH_MIX = []; PITCH_ONLY = []
def add_haze(m, out_socket):
    if HZ is None: return out_socket
    t = m.node_tree; cam = t.nodes.new('ShaderNodeCameraData'); mr = t.nodes.new('ShaderNodeMapRange')
    mr.inputs[1].default_value = 1e9; mr.inputs[2].default_value = 2e9
    mr.inputs[3].default_value = 0; mr.inputs[4].default_value = 1.0   # then 1 - exp(-3.4 x): like real air, most of it in the first kilometres
    ex = t.nodes.new('ShaderNodeMath'); ex.operation = 'POWER'; ex.inputs[0].default_value = math.exp(-3.4); t.links.new(mr.outputs[0], ex.inputs[1])
    amt = t.nodes.new('ShaderNodeMath'); amt.operation = 'MULTIPLY_ADD'; amt.inputs[1].default_value = -0.0; amt.inputs[2].default_value = 0.0; t.links.new(ex.outputs[0], amt.inputs[0]); HAZE_NODES.append((mr, amt))
    t.links.new(cam.outputs['View Distance'], mr.inputs[0])
    em = t.nodes.new('ShaderNodeEmission'); em.inputs[0].default_value = lin(HZ.get('color', '#b9cde0')); em.inputs[1].default_value = HZ.get('brightness', 1.0)
    mx = t.nodes.new('ShaderNodeMixShader'); t.links.new(amt.outputs[0], mx.inputs[0]); t.links.new(out_socket, mx.inputs[1]); t.links.new(em.outputs[0], mx.inputs[2])
    return mx.outputs[0]

# ------------------------------------------------------------------ B1: real place terrain
GROUND = []            # objects the characters/props snap to
WATER_LEVEL = spec.get('waterLevel', 0.0)
place_info = None; surround_info = None; horizon_info = None
CACHE = a.cache or os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/media/blender/place')
def _osm_water(o, bbox):
    """water areas of the map data (when the place has any) as functions of the Web Mercator position 0..1"""
    path = _osm_file(o); out = []
    if not path: return out
    for ft in json.load(open(path)).get('features', []):
        g = ft.get('geometry') or {}
        if (ft.get('properties') or {}).get('kind') != 'water' or g.get('type') != 'Polygon' or len(g['coordinates'][0]) < 4: continue
        rings = [[(merc(*p[:2])[0] / CIRC + 0.5, 0.5 - merc(*p[:2])[1] / CIRC) for p in r] for r in g['coordinates']]
        def f_(gx, gy, rings=rings):
            u0, u1 = min(p[0] for p in rings[0]), max(p[0] for p in rings[0]); v0, v1 = min(p[1] for p in rings[0]), max(p[1] for p in rings[0]); m_ = np.zeros(gx.shape, np.float32)
            c_ = np.nonzero((gx[0] >= u0) & (gx[0] <= u1))[0]; r_ = np.nonzero((gy[:, 0] >= v0) & (gy[:, 0] <= v1))[0]
            if len(c_) and len(r_):
                sl = (slice(r_[0], r_[-1] + 1), slice(c_[0], c_[-1] + 1)); a_ = _in_poly(gx[sl], gy[sl], rings[0])
                for h_ in rings[1:]: a_ &= ~_in_poly(gx[sl], gy[sl], h_)
                m_[sl] = a_
            return m_
        out.append(f_)
    return out
def build_place(o, name='place', lower=0.0, segs=None):
    global place_info, surround_info, horizon_info
    bbox, zd, zs, src = o['bbox'], o['demZoom'], o['drapeZoom'], o.get('drapeSource', 'eox')
    key = hashlib.sha1(json.dumps([bbox, zd, zs, src, o.get('landMin', 0.4), 'v5', o.get('bathymetry', False)]).encode()).hexdigest()[:12]
    cdir = os.path.join(CACHE, key); os.makedirs(cdir, exist_ok=True)
    # heights (Terrarium) -> metres
    dem, dtx, dty = mosaic('terrarium', bbox, zd, 'png'); b8 = np.round(dem[..., :3] * 255)
    hgt = b8[..., 0] * 256 + b8[..., 1] + b8[..., 2] / 256 - 32768
    hgt = np.where(hgt < -11000, 0.0, hgt)   # Terrarium nodata (-32768) / empty tiles = sea level
    # drape (same Web Mercator pixels as the 2D map)
    ext = 'jpg'
    drape_f = os.path.join(cdir, 'drape.png'); wmap_f = os.path.join(cdir, 'water.png')
    dr, stx, sty = mosaic(src, bbox, zs, ext)
    if src == 's2' and dr[..., 3].min() < 0.5:   # gaps in the pictures: take the colour of the land around them
        ok = (dr[..., 3] > 0.5).astype(np.float32); w_ = ok.copy(); c_ = dr[..., :3] * ok[..., None]; acc = np.zeros_like(c_); done = np.zeros(ok.shape, np.float32)
        for r_ in (4, 24, 120):
            bw = box_blur(ok, r_); bc = np.stack([box_blur(c_[..., i], r_) for i in range(3)], -1); use = (done < 0.5) & (bw > 0.01)
            acc[use] = (bc / np.maximum(bw, 1e-3)[..., None])[use]; done[use] = 1
        acc[done < 0.5] = (0.05, 0.13, 0.2); dr = dr.copy(); dr[..., :3] = np.where(ok[..., None] > 0.5, dr[..., :3], acc)
    rgb = dr[..., :3]
    if src == 'base':   # wide map colours -> the tone of the pictures next to it
        near_ = (surround_info or place_info or {}).get('mean'); sb_ = (surround_info or place_info)['bbox']; q0 = merc_to_px(*merc(sb_[0], sb_[3]), zs, stx, sty); q1 = merc_to_px(*merc(sb_[2], sb_[1]), zs, stx, sty)
        cut = rgb[max(0, int(q0[1])):int(q1[1]) + 1, max(0, int(q0[0])):int(q1[0]) + 1].reshape(-1, 3)
        if near_ is not None and len(cut): rgb = np.clip(rgb * np.clip(near_ / np.maximum(cut.mean(0), 0.02), 0.45, 2.2), 0, 1)
    # crop the drape to the bbox (keeps the texture small)
    mxw, myn = merc(bbox[0], bbox[3]); mxe, mys = merc(bbox[2], bbox[1])
    cx0, cy0 = merc_to_px(mxw, myn, zs, stx, sty); cx1, cy1 = merc_to_px(mxe, mys, zs, stx, sty)
    cx0, cy0 = max(0, int(cx0) - 1), max(0, int(cy0) - 1); cx1, cy1 = min(rgb.shape[1] - 1, int(cx1) + 2), min(rgb.shape[0] - 1, int(cy1) + 2)
    rgb = rgb[cy0:cy1 + 1, cx0:cx1 + 1]; Dh, Dw = rgb.shape[:2]
    if name == 'place':   # colour of the picture at a point (linear light, as the ground shows it): a house in 3D has the colour of the real one
        soft_ = np.stack([box_blur(rgb[..., i], 1) for i in range(3)], -1); g_ = soft_.mean(-1, keepdims=True); tone_ = np.clip(g_ + (soft_ - g_) * o.get('sat', 0.8), 0, 1) ** 2.2 * o.get('value', 1.0); cx_, cy_ = cx0, cy0
        PHOTO['at'] = lambda lon, lat: tone_[int(np.clip(merc_to_px(*merc(lon, lat), zs, stx, sty)[1] - cy_, 0, Dh - 1)), int(np.clip(merc_to_px(*merc(lon, lat), zs, stx, sty)[0] - cx_, 0, Dw - 1))]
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
    if src == 'base': water = ((hd <= 0.5) & (rgb[..., 2] > rgb[..., 0] + 0.02)).astype(np.float32)
    # only water connected to the open sea gets the sea grade (same rule as the 2D map); inland ponds keep the photo
    if src not in ('dem', 'base'):   # never grade grey/dark urban pixels as sea: the pixel itself must be clearly blue (same guard as the 2D map)
        water = water * np.clip((rgb[..., 2] - rgb[..., 0] - 0.05) / 0.05, 0, 1)
    water = water * sea_mask(water, o.get('sea', {}).get('edgeMinFrac', 0.003), o.get('sea', {}).get('bigFrac', 0.03))
    water = box_blur(water.astype(np.float32), 1)
    # rivers and lakes at their own height: dark, not green, and really flat in the heights
    inland = np.zeros(water.shape, np.float32); mouth = None
    if src not in ('dem', 'base'):
        r2 = max(2, int(round(45 / (CIRC / (256 * 2 ** zs) * math.cos(math.radians((bbox[1] + bbox[3]) / 2)))))); h_ = hd.astype(np.float64); h_ -= h_.mean(); sd = np.sqrt(np.maximum(0, box_blur(h_ * h_, r2) - box_blur(h_, r2) ** 2)); lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
        raw = ((lum < 0.24) & (rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2]) < 0.03) & (sd < 1.2) & (water < 0.3)).astype(np.float32)
        core = box_blur(raw, max(2, r2)) > 0.72; raw = ((lum < 0.26) & (rgb[..., 1] - np.maximum(rgb[..., 0], rgb[..., 2]) < 0.035) & (sd < 6) & (water < 0.3)).astype(np.float32); inland = box_blur(np.minimum(raw, (box_blur(core.astype(np.float32), max(2, r2 * 2)) > 0.02)).astype(np.float32), 1)
        for f_ in _osm_water(o, bbox): inland = np.maximum(inland, f_((jj + cx0 + 0.5 + stx * 256) / (256 * 2 ** zs), (ii + cy0 + 0.5 + sty * 256) / (256 * 2 ** zs)))
        if isinstance(o.get('city'), dict) and o['city'].get('full') and water.max() > 0.5 and inland.max() > 0.5:   # a river that runs into the sea beside the town is one water with it: no straight line across its mouth
            riv_ = inland > 0.5; own_ = riv_ & (rgb[..., 2] - rgb[..., 0] < 0.08)   # a part may already have the painted colour of the sea: the river's own colour counts too
            near_t = lambda m_: ((np.abs(rgb - np.median(rgb[m_], 0)).max(-1) < 0.07) & (sd < 1.5) & (hd < 6)).astype(np.float32); like = near_t(riv_); inland = np.maximum(inland, (box_blur(like, 3) > 0.7) * like)   # the map data ends before the picture does
            if own_.any(): like = near_t(own_); inland = np.maximum(inland, (box_blur((box_blur(like, 12) > 0.93).astype(np.float32), 13) > 0.01) * (box_blur(like, 2) > 0.5))   # only wide and even: a lawn on an island is no river
            one = np.maximum(water, (inland > 0.5) * (hd < 6)).astype(np.float32); sea_ = one * sea_mask(one, 0.003, 0.03) * (inland > 0.5); soft_ = box_blur(sea_.astype(np.float32), 1)
            if (water > 0.8).any(): rgb = rgb * (1 - soft_[..., None]) + np.median(rgb[water > 0.8], 0) * soft_[..., None]; mouth = soft_; inland = inland * (1 - soft_); drape_f = os.path.join(cdir, 'drape-sea5.png'); wmap_f = os.path.join(cdir, 'water-sea5.png')   # only the colour: the heights stay, and with them the bridges
        if inland.max() > 0.5: log(f'{name}: rivers and lakes on {(inland > .5).mean() * 100:.1f}% of the picture')
    # 'depth' for the water colour: real DEM depth OR distance from shore (like the 2D map's sea grade, which has no bathymetry)
    # same recipe as the 2D sea grade (tileRenderer.ts): water fraction in a ~45 px / ~180 px screen window at the hand-off
    # zoom (seaZoom, default 14 = 1080 px wide) -> shore -> deep/mid/shallow, expressed as a ramp position (0 shallow .35 mid .8 deep)
    sz = 2.0 ** (zs - o.get('seaZoom', 14))
    sst = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
    wet_ = water if mouth is None else np.maximum(water, mouth); wf_near = box_blur(wet_, max(1, int(o.get('seaBand', 24) * sz / 2))); wf_far = box_blur(wet_, max(2, int(2 ** 7.5 * sz / 2)))
    shore = np.clip((1 - sst(0, 1, wf_near)) * 2 - 0.15, 0, 1)
    depth = 0.8 - 0.45 * sst(0, 0.35, shore) - 0.35 * sst(0.4, 1, shore)
    depth = depth + (0.8 - depth) * 0.35 * (1 - sst(0, 0.25, 1 - sst(0, 1, wf_far)))
    depth = np.clip(depth, 0, 1)
    if o.get('bathymetry'): depth = np.maximum(depth, np.clip(-hd, 0, 60) / 60.0)
    land_blur = box_blur(1 - wet_, max(1, Dw // 300)); foam = np.clip((land_blur - 0.02) / 0.25, 0, 1) * wet_
    if not os.path.exists(drape_f): np_image('drape', rgb, 'sRGB', drape_f)
    if not os.path.exists(wmap_f): np_image('watermap', np.stack([wet_, depth, foam], -1).astype(np.float32), 'Non-Color', wmap_f)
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
    if name == 'place' and NEAR is not None and 'grid' not in NEAR:   # A3: cut the near patch out along grid lines (patch fills it)
        dxc, dyc = xs[1] - xs[0], ys[1] - ys[0]
        i0 = max(1, int(math.floor((NEAR['x0'] - x0) / dxc))); i1 = min(nx - 1, int(math.ceil((NEAR['x1'] - x0) / dxc)))
        j0 = max(1, int(math.floor((NEAR['y0'] - y0) / dyc))); j1 = min(ny - 1, int(math.ceil((NEAR['y1'] - y0) / dyc)))
        if i1 > i0 and j1 > j0:
            ci = np.tile(np.arange(nx), ny); cj = np.repeat(np.arange(ny), nx)
            q = q[~((ci >= i0) & (ci < i1) & (cj >= j0) & (cj < j1))]
            NEAR['grid'] = {'xs': xs, 'ys': ys, 'Z': Z.copy(), 'i0': i0, 'i1': i1, 'j0': j0, 'j1': j1}
            NEAR['ctx'] = {'hgt': hgt, 'dtx': dtx, 'dty': dty, 'zd': zd, 'zs': zs, 'stx': stx, 'sty': sty, 'cx0': cx0, 'cy0': cy0, 'Dw': Dw, 'Dh': Dh,
                           'rgb': rgb.astype(np.float32), 'inland': inland, 'water': water, 'exag': o.get('exaggerate', 1.0), 'lower': lower, 'drape_im': drape_im}
    if name == 'horizon':   # hole where the closer ground is; the outer edge runs on far beyond the haze, so there is never an open rim
        sp = surround_info or place_info
        ci = np.tile(np.arange(nx), ny); cj = np.repeat(np.arange(ny), nx); mx_, my_ = 0.02 * (sp['x1'] - sp['x0']), 0.02 * (sp['y1'] - sp['y0'])
        q = q[~((xs[ci] > sp['x0'] + mx_) & (xs[ci + 1] < sp['x1'] - mx_) & (ys[cj] > sp['y0'] + my_) & (ys[cj + 1] < sp['y1'] - my_))]
        gi_ = np.arange(len(verts)); r_, c_ = gi_ // (nx + 1), gi_ % (nx + 1); rim = (r_ == 0) | (r_ == ny) | (c_ == 0) | (c_ == nx); verts[rim, :2] *= 6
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
    hsv = t.nodes.new('ShaderNodeHueSaturation'); hsv.inputs['Saturation'].default_value = o.get('sat', 0.8); hsv.inputs['Value'].default_value = o.get('value', 1.45 if src == 's2' else 1.06)   # calibrated so the top-down frame matches the 2D map's colours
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
        fac_ = mxn.outputs[0]
        if isinstance(o.get('city'), dict) and o['city'].get('full'):   # seen from a few hundred metres 10 m pictures are soft: earth, stones and grass of 1 to 20 m
            n3 = t.nodes.new('ShaderNodeTexNoise'); n3.inputs['Scale'].default_value = 0.055; n3.inputs['Detail'].default_value = 9; n3.inputs['Roughness'].default_value = 0.78; t.links.new(oc.outputs['Object'], n3.inputs['Vector'])
            far_ = t.nodes.new('ShaderNodeMath'); far_.operation = 'MULTIPLY_ADD'; far_.inputs[1].default_value = 3.8; far_.inputs[2].default_value = -1.9; t.links.new(n3.outputs['Fac'], far_.inputs[0])
            sum_ = t.nodes.new('ShaderNodeMath'); sum_.operation = 'ADD'; t.links.new(fac_, sum_.inputs[0]); t.links.new(far_.outputs[0], sum_.inputs[1]); fac_ = sum_.outputs[0]
        rmp = t.nodes.new('ShaderNodeMapRange'); rmp.inputs[1].default_value = 0.45; rmp.inputs[2].default_value = 1.15
        rmp.inputs[3].default_value = 1 - dk; rmp.inputs[4].default_value = 1 + dk * 0.6
        t.links.new(fac_, rmp.inputs[0])
        mul = t.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1.0
        t.links.new(hsv.outputs[0], mul.inputs[6]); t.links.new(rmp.outputs[0], mul.inputs[7]); col_out = mul.outputs[2]
    rough_out = None
    if inland.max() > 0.5:   # rivers and lakes shine and take a water colour; under a zoom from the map they keep the colour the map had
        it = t.nodes.new('ShaderNodeTexImage'); it.image = np_image(name + '_inland', np.repeat(inland[..., None], 3, 2), 'Non-Color'); it.extension = 'EXTEND'
        wm_ = t.nodes.new('ShaderNodeMix'); wm_.data_type = 'RGBA'; km = t.nodes.new('ShaderNodeMath'); km.operation = 'MULTIPLY'; km.inputs[1].default_value = 0.15 if isinstance(o.get('city'), dict) and o['city'].get('full') else 0.7; t.links.new(it.outputs[0], km.inputs[0])
        t.links.new(km.outputs[0], wm_.inputs['Factor']); t.links.new(col_out, wm_.inputs[6]); wm_.inputs[7].default_value = lin('#23465a'); col_out = wm_.outputs[2]
        rr_ = t.nodes.new('ShaderNodeMapRange'); rr_.inputs[3].default_value = 0.92; rr_.inputs[4].default_value = 0.14; t.links.new(it.outputs[0], rr_.inputs[0]); t.links.new(rr_.outputs[0], b.inputs['Roughness']); rough_out = rr_.outputs[0]
    t.links.new(col_out, b.inputs['Base Color'])
    if rough_out is None: b.inputs['Roughness'].default_value = 0.92
    nz = t.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = o.get('bumpScale', 900.0); nz.inputs['Detail'].default_value = 2
    bump = t.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = o.get('bump', 0.25); bump.inputs['Distance'].default_value = 0.5
    t.links.new(nz.outputs['Fac'], bump.inputs['Height']); t.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    em = t.nodes.new('ShaderNodeEmission'); t.links.new(col_out, em.inputs[0]); em.inputs[1].default_value = 1.0
    mix = t.nodes.new('ShaderNodeMixShader'); mix.inputs[0].default_value = o.get('drapeEmission', 0.5)
    PITCH_MIX.append((mix.inputs[0], o.get('handoffEmission', 1.0), o.get('drapeEmission', 0.5)))
    t.links.new(b.outputs[0], mix.inputs[1]); t.links.new(em.outputs[0], mix.inputs[2])
    t.links.new(add_haze(m, mix.outputs[0]), t.nodes['Material Output'].inputs[0])
    ob.data.materials.append(m)
    GROUND.append(ob)
    lnd = water < 0.5; info = {'mean': rgb[lnd].mean(0) if lnd.any() else None, 'bbox': bbox, 'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1, 'wmap': wmap_im, 'obj': ob}
    if place_info is None: place_info = info
    elif name == 'surround': surround_info = info
    elif name == 'horizon': horizon_info = info
    log(f'place {name}: {nx}x{ny} grid, drape {Dw}x{Dh} ({src} z{zs}), dem z{zd}, heights {Z.min():.0f}..{Z.max():.0f} m')
    return ob

OCEAN_HEIGHT_AT = None
def build_water(o):
    """B3 water: deep/shallow tint from the real depth, foam near shore, 3D ocean swells + crest whitecaps, reflections;
    transparent over the satellite drape where the picture already shows the sea (keeps the map look)"""
    global OCEAN_HEIGHT_AT
    size = o.get('size', 60000)
    wave_amt = float(o.get('waves', 0.35 if not place_info else 0.25))
    storm = bool(o.get('storm'))
    wave_h = float(o.get('waveHeight', 1.8 if storm else (0.95 if (not place_info and wave_amt >= 0.45) else float(o.get('swell', 0.0)))))
    if wave_h > 0.01:
        # Graded grid: 160x160 quads across inner +-1200m with seamless long rim_fade so no wave edge is visible
        n_g = 160
        inner = min(size * 0.42, 1200.0)
        half = size * 0.5
        u = np.linspace(-1.0, 1.0, n_g + 1)
        tail = np.maximum(0.0, (np.abs(u) - 0.84) / 0.16)
        coords = np.where(np.abs(u) <= 0.84, (u / 0.84) * inner, np.sign(u) * (inner + (tail ** 2.4) * (half - inner)))
        X, Y = np.meshgrid(coords, coords)
        sw = float(o.get('swellWidth', 78.0 if storm else 92.0))
        sp_w = float(o.get('swellSpeed', 1.0 if storm else 0.7))
        rim_fade = np.clip(1.0 - np.maximum(0.0, (np.hypot(X, Y) - inner * 0.52) / max(1.0, inner * 0.48)), 0.0, 1.0)
        k1, k2, k3, k4 = 2.0 * math.pi / sw, 2.0 * math.pi / (sw * 0.63), 2.0 * math.pi / (sw * 0.37), 2.0 * math.pi / (sw * 0.22)
        def _wave_z(px, py, t_sec, fade):
            p1 = (px * 0.91 + py * 0.41) * k1 - t_sec * 1.9 * sp_w
            p2 = (px * -0.52 + py * 0.85) * k2 - t_sec * 2.4 * sp_w
            p3 = (px * 0.24 - py * 0.97) * k3 - t_sec * 3.1 * sp_w
            p4 = (px * -0.83 - py * 0.56) * k4 - t_sec * 3.8 * sp_w
            return (((0.5 + 0.5 * np.sin(p1)) ** 1.38 - 0.44) * wave_h * 1.05
                    + ((0.5 + 0.5 * np.sin(p2)) ** 1.32 - 0.44) * wave_h * 0.52
                    + ((0.5 + 0.5 * np.sin(p3)) ** 1.25 - 0.44) * wave_h * 0.28
                    + ((0.5 + 0.5 * np.sin(p4)) ** 1.20 - 0.44) * wave_h * 0.14) * fade
        def _eval_ocean(t_sec):
            z = _wave_z(X, Y, t_sec, rim_fade)
            return np.stack([X.ravel(), Y.ravel(), z.ravel()], 1).astype(np.float32)
        def _height_scalar(px, py, t_sec):
            rf = max(0.0, min(1.0, 1.0 - max(0.0, (math.hypot(px, py) - inner * 0.52) / max(1.0, inner * 0.48))))
            p1 = (px * 0.91 + py * 0.41) * k1 - t_sec * 1.9 * sp_w
            p2 = (px * -0.52 + py * 0.85) * k2 - t_sec * 2.4 * sp_w
            p3 = (px * 0.24 - py * 0.97) * k3 - t_sec * 3.1 * sp_w
            p4 = (px * -0.83 - py * 0.56) * k4 - t_sec * 3.8 * sp_w
            return (((0.5 + 0.5 * math.sin(p1)) ** 1.38 - 0.44) * wave_h * 1.05
                    + ((0.5 + 0.5 * math.sin(p2)) ** 1.32 - 0.44) * wave_h * 0.52
                    + ((0.5 + 0.5 * math.sin(p3)) ** 1.25 - 0.44) * wave_h * 0.28
                    + ((0.5 + 0.5 * math.sin(p4)) ** 1.20 - 0.44) * wave_h * 0.14) * rf
        OCEAN_HEIGHT_AT = _height_scalar
        verts = _eval_ocean(0.0)
        idx = np.arange((n_g + 1) * (n_g + 1)).reshape(n_g + 1, n_g + 1)
        q = np.stack([idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()], 1)
        me = bpy.data.meshes.new('water')
        me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.ravel())
        me.loops.add(len(q) * 4); me.polygons.add(len(q))
        me.loops.foreach_set('vertex_index', q.astype(np.int32).ravel())
        me.polygons.foreach_set('loop_start', (np.arange(len(q)) * 4).astype(np.int32))
        me.polygons.foreach_set('loop_total', np.full(len(q), 4, np.int32))
        me.update(calc_edges=True); me.validate()
        me.polygons.foreach_set('use_smooth', np.ones(len(q), bool))
        ob = bpy.data.objects.new('water', me); sc.collection.objects.link(ob)
        def _ocean_frame(scene, depsgraph=None):
            t_s = (scene.frame_current - 1) / max(1, scene.render.fps)
            ob.data.vertices.foreach_set('co', _eval_ocean(t_s).ravel())
            ob.data.update()
        bpy.app.handlers.frame_change_pre.append(_ocean_frame)
    else:
        bpy.ops.mesh.primitive_plane_add(size=size); ob = bpy.context.active_object; ob.name = 'water'
    ob.location = (0, 0, WATER_LEVEL)
    m = bpy.data.materials.new('water'); m.use_nodes = True; t = m.node_tree; b = t.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = o.get('roughness', 0.08); b.inputs['IOR'].default_value = 1.333
    try: b.inputs['Specular IOR Level'].default_value = o.get('specular', 0.42 if storm else 0.25)
    except Exception: pass
    # same three sea colours as the 2D tile map (tileRenderer.ts), so the top-down hand-off frame matches
    deep, mid, shallow = lin(o.get('deep', '#081f38')), lin(o.get('mid', '#0f364f')), lin(o.get('shallow', '#1f4f59'))
    ramp = t.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].color = shallow; ramp.color_ramp.elements[1].color = deep
    ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[1].position = 0.8
    e_ = ramp.color_ramp.elements.new(0.35); e_.color = mid
    noise = t.nodes.new('ShaderNodeTexNoise'); noise.noise_dimensions = '4D'; noise.inputs['Scale'].default_value = o.get('waveScale', 0.08 if storm else (0.045 if not place_info else 0.02))
    noise.inputs['Detail'].default_value = 7; noise.inputs['Roughness'].default_value = 0.62; noise.name = 'waves'
    tc = t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs['Object'], noise.inputs['Vector'])
    bump = t.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = wave_amt; bump.inputs['Distance'].default_value = 0.55 if storm else 0.45
    t.links.new(noise.outputs['Fac'], bump.inputs['Height']); t.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    alpha_sock = None; col_sock = ramp.outputs[0]
    w_src = place_info or TERRAIN_WMAP
    if w_src:
        def wsample(pi):
            """water map of one place -> (water, depth, foam, inside) sockets; outside the place = open deep water"""
            mp = t.nodes.new('ShaderNodeMapping'); mp.vector_type = 'POINT'
            mp.inputs['Location'].default_value = (-pi['x0'] / (pi['x1'] - pi['x0']), -pi['y0'] / (pi['y1'] - pi['y0']), 0)
            mp.inputs['Scale'].default_value = (1 / (pi['x1'] - pi['x0']), 1 / (pi['y1'] - pi['y0']), 1)
            t.links.new(tc.outputs['Object'], mp.inputs[0])
            wt = t.nodes.new('ShaderNodeTexImage'); wt.image = pi['wmap']; wt.extension = 'CLIP'; wt.interpolation = 'Linear'; t.links.new(mp.outputs[0], wt.inputs[0])
            sp = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(wt.outputs['Color'], sp.inputs[0])
            iv = t.nodes.new('ShaderNodeMath'); iv.operation = 'SUBTRACT'; iv.inputs[0].default_value = 1.0; t.links.new(wt.outputs['Alpha'], iv.inputs[1])
            def plus_out(sock):
                m_ = t.nodes.new('ShaderNodeMath'); m_.operation = 'ADD'; m_.use_clamp = True; t.links.new(sock, m_.inputs[0]); t.links.new(iv.outputs[0], m_.inputs[1]); return m_.outputs[0]
            return plus_out(sp.outputs['Red']), plus_out(sp.outputs['Green']), sp.outputs['Blue'], wt.outputs['Alpha']
        chain = [i_ for i_ in (place_info, surround_info, horizon_info) if i_] if place_info else [TERRAIN_WMAP]
        cR, cG, cB, ain = wsample(chain[0])
        def lerp(k_, a_out, b_in):
            m_ = t.nodes.new('ShaderNodeMix'); m_.data_type = 'FLOAT'; t.links.new(k_, m_.inputs['Factor']); t.links.new(a_out, m_.inputs['A']); t.links.new(b_in, m_.inputs['B']); return m_.outputs['Result']
        if len(chain) > 1:   # outside the inner place: the water map of the next ring (same sea grade), out to the horizon
            R_, G_, B_, _k = wsample(chain[-1])
            for i_ in reversed(chain[1:-1]):
                r2, g2, b2, k2 = wsample(i_); R_, G_, B_ = lerp(k2, R_, r2), lerp(k2, G_, g2), lerp(k2, B_, b2)
            cR, cG, cB = lerp(ain, R_, cR), lerp(ain, G_, cG), lerp(ain, B_, cB)
        t.links.new(cG, ramp.inputs[0])
        # foam: near shore, broken up by high-detail animated noise
        fn = t.nodes.new('ShaderNodeTexNoise'); fn.inputs['Scale'].default_value = o.get('foamScale', 0.14 if not place_info else 0.35); fn.inputs['Detail'].default_value = 6; t.links.new(tc.outputs['Object'], fn.inputs['Vector'])
        fm = t.nodes.new('ShaderNodeMath'); fm.operation = 'MULTIPLY'; t.links.new(cB, fm.inputs[0]); t.links.new(fn.outputs['Fac'], fm.inputs[1])
        fp = t.nodes.new('ShaderNodeMath'); fp.operation = 'MULTIPLY'; foam_amt = o.get('foam', 0.9 if not place_info else 0.5); fp.inputs[1].default_value = foam_amt
        if place_info: PITCH_ONLY.append((fp.inputs[1], 0.0, foam_amt))   # no foam rim in the top-down hand-off frame
        t.links.new(fm.outputs[0], fp.inputs[0]); fp.use_clamp = True
        cm = t.nodes.new('ShaderNodeMix'); cm.data_type = 'RGBA'; t.links.new(fp.outputs[0], cm.inputs['Factor']); t.links.new(ramp.outputs[0], cm.inputs['A']); cm.inputs['B'].default_value = (0.88, 0.93, 0.95, 1)
        col_sock = cm.outputs['Result']
        if place_info:
            # opacity: water mask (inside) or 1 (outside), times the global opacity
            am = t.nodes.new('ShaderNodeMath'); am.operation = 'ADD'; t.links.new(cR, am.inputs[0]); am.inputs[1].default_value = 0.0; am.use_clamp = True
            op = t.nodes.new('ShaderNodeMath'); op.operation = 'MULTIPLY'; op.inputs[1].default_value = o.get('opacity', 0.88); t.links.new(am.outputs[0], op.inputs[0])
            alpha_sock = op.outputs[0]
    crest_foam = float(o.get('crestFoam', 0.72 if storm else (0.28 if wave_h > 0.01 else 0.0)))
    if wave_h > 0.01 and crest_foam > 0.0:
        # Crisp lacy seafoam on highest wave crests + emerald translucency boost
        geom = t.nodes.new('ShaderNodeNewGeometry')
        sepg = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(geom.outputs['Position'], sepg.inputs[0])
        wr = t.nodes.new('ShaderNodeMapRange')
        wr.inputs[1].default_value = WATER_LEVEL + wave_h * 0.42
        wr.inputs[2].default_value = WATER_LEVEL + wave_h * 1.05
        wr.inputs[3].default_value = 0.0; wr.inputs[4].default_value = crest_foam
        t.links.new(sepg.outputs['Z'], wr.inputs[0])
        cn = t.nodes.new('ShaderNodeTexNoise'); cn.inputs['Scale'].default_value = 0.48; cn.inputs['Detail'].default_value = 9; cn.inputs['Roughness'].default_value = 0.72
        t.links.new(tc.outputs['Object'], cn.inputs['Vector'])
        c_ramp = t.nodes.new('ShaderNodeMapRange'); c_ramp.inputs[1].default_value = 0.50; c_ramp.inputs[2].default_value = 0.68; c_ramp.inputs[3].default_value = 0.0; c_ramp.inputs[4].default_value = 1.0
        t.links.new(cn.outputs['Fac'], c_ramp.inputs[0])
        c_mul = t.nodes.new('ShaderNodeMath'); c_mul.operation = 'MULTIPLY'; c_mul.use_clamp = True
        t.links.new(wr.outputs[0], c_mul.inputs[0]); t.links.new(c_ramp.outputs[0], c_mul.inputs[1])
        cm_crest = t.nodes.new('ShaderNodeMix'); cm_crest.data_type = 'RGBA'
        t.links.new(c_mul.outputs[0], cm_crest.inputs['Factor']); t.links.new(col_sock, cm_crest.inputs['A']); cm_crest.inputs['B'].default_value = (0.94, 0.98, 1.0, 1)
        col_sock = cm_crest.outputs['Result']
    t.links.new(col_sock, b.inputs['Base Color'])
    wem = t.nodes.new('ShaderNodeEmission'); t.links.new(col_sock, wem.inputs[0])
    wmx = t.nodes.new('ShaderNodeMixShader'); t.links.new(b.outputs[0], wmx.inputs[1]); t.links.new(wem.outputs[0], wmx.inputs[2])
    PITCH_MIX.append((wmx.inputs[0], o.get('handoffEmission', 1.0), o.get('emission', 0.4)))
    out_sock = wmx.outputs[0]
    if alpha_sock is not None:
        tr = t.nodes.new('ShaderNodeBsdfTransparent'); mx = t.nodes.new('ShaderNodeMixShader')
        t.links.new(alpha_sock, mx.inputs[0]); t.links.new(tr.outputs[0], mx.inputs[1]); t.links.new(wmx.outputs[0], mx.inputs[2]); out_sock = mx.outputs[0]
    t.links.new(add_haze(m, out_sock), t.nodes['Material Output'].inputs[0])
    try: m.surface_render_method = 'BLENDED'
    except Exception: pass
    ob.data.materials.append(m)
    return ob, noise

# ------------------------------------------------------------------ procedural terrain & realistic volcanic/rocky islands
TERRAIN_WMAP = None
def noise2(x, y, seed): return mathutils.noise.noise(Vector((x, y, seed * 1.37)))
def ridge2(x, y, seed): return 1.0 - abs(noise2(x, y, seed))
def terrain_h(o, x, z):
    amp, size, seed = o.get('amp', 300), o.get('size', 3000), o.get('seed', 1)
    volc = bool(o.get('volcano') or o.get('style') == 'volcano')
    s = 1.0 / (size * (0.28 if volc else 0.35))
    if volc:
        # asymmetrical craggy coastline + ridged radial volcanic slopes + central crater bowl
        ang = math.atan2(z, x)
        coast_warp = 1.0 + 0.18 * noise2(math.cos(ang) * 1.6, math.sin(ang) * 1.6, seed + 3) + 0.09 * noise2(x * s * 1.4, z * s * 1.4, seed + 11)
        r = math.hypot(x, z) / (size * 0.42 * coast_warp)
        cr = float(o.get('craterRadius', 0.22))
        cone = max(0.0, 1.0 - r ** 1.45)
        r_gullies = (0.55 * ridge2(x * s * 1.8, z * s * 1.8, seed) + 0.30 * ridge2(x * s * 4.2, z * s * 4.2, seed + 7) + 0.15 * ridge2(x * s * 9.5, z * s * 9.5, seed + 17)) ** 1.35
        h_body = cone * (0.52 + 0.55 * r_gullies)
        # jagged crater rim peak at r ~= cr, sunken bowl for r < cr
        rim_bump = 0.22 * math.exp(-((r - cr) / max(0.05, cr * 0.45)) ** 2) * (0.7 + 0.4 * ridge2(math.cos(ang) * 2.5, math.sin(ang) * 2.5, seed + 23))
        bowl = float(o.get('craterDepth', 0.42)) * max(0.0, 1.0 - (r / max(0.05, cr)) ** 2) if r < cr else 0.0
        # offshore basalt sea stacks
        stacks = 0.14 * max(0.0, noise2(x * s * 3.1, z * s * 3.1, seed + 31) - 0.58) / 0.42 * max(0.0, 1.0 - abs(r - 1.08) * 3.5)
        return (h_body + rim_bump - bowl + stacks) * amp - amp * 0.12
    h = 0.56 * noise2(x * s, z * s, seed) + 0.27 * noise2(x * s * 2.3, z * s * 2.3, seed + 5) + 0.12 * ridge2(x * s * 5.2, z * s * 5.2, seed + 9) + 0.05 * ridge2(x * s * 11.0, z * s * 11.0, seed + 15)
    r = math.hypot(x, z) / (size * 0.5); fall = max(0.0, 1.0 - r ** 2.0)
    return (h * 0.5 + 0.5) * amp * fall - amp * 0.08

def _build_smoke_plumes(o, crater_z, size, amp):
    # Real Cycles single-scattering Principled Volume plume inside a wide straight cylinder domain (zero wall clipping)
    rise = max(amp * 1.45, size * 0.36)
    rad_base = max(18.0, float(o.get('craterRadius', 0.22)) * size * 0.22)
    dom_r = rad_base * 3.8
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=dom_r, depth=rise, location=(0, 0, crater_z + rise * 0.42))
    ob = bpy.context.active_object; ob.name = 'volcano_smoke_vol'
    for p in ob.data.polygons: p.use_smooth = True
    # Add volumetric noise shader on Material Output Volume socket
    m = bpy.data.materials.new('volcano_smoke_vol'); m.use_nodes = True
    t = m.node_tree; N = t.nodes; L = t.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial')
    pv = N.new('ShaderNodeVolumePrincipled')
    pv.inputs['Color'].default_value = lin(o.get('smokeColor', '#7b7470'))
    pv.inputs['Anisotropy'].default_value = 0.35
    # warm ember scattering near crater bottom
    pv.inputs['Emission Color'].default_value = lin('#ff5214')
    tc = N.new('ShaderNodeTexCoord')
    sep = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Generated'], sep.inputs[0])
    # radial fade from center (Generated x,y in 0..1 -> dist from 0.5)
    dx = N.new('ShaderNodeMath'); dx.operation = 'SUBTRACT'; L.new(sep.outputs['X'], dx.inputs[0]); dx.inputs[1].default_value = 0.5
    dy = N.new('ShaderNodeMath'); dy.operation = 'SUBTRACT'; L.new(sep.outputs['Y'], dy.inputs[0]); dy.inputs[1].default_value = 0.5
    rx = N.new('ShaderNodeMath'); rx.operation = 'MULTIPLY'; L.new(dx.outputs[0], rx.inputs[0]); L.new(dx.outputs[0], rx.inputs[1])
    ry = N.new('ShaderNodeMath'); ry.operation = 'MULTIPLY'; L.new(dy.outputs[0], ry.inputs[0]); L.new(dy.outputs[0], ry.inputs[1])
    r2 = N.new('ShaderNodeMath'); r2.operation = 'ADD'; L.new(rx.outputs[0], r2.inputs[0]); L.new(ry.outputs[0], r2.inputs[1])
    rf = N.new('ShaderNodeMapRange'); rf.inputs[1].default_value = 0.002; rf.inputs[2].default_value = 0.07; rf.inputs[3].default_value = 1.0; rf.inputs[4].default_value = 0.0
    L.new(r2.outputs[0], rf.inputs[0])
    # top & bottom fade (Generated Z in 0..1)
    zf = N.new('ShaderNodeMapRange'); zf.inputs[1].default_value = 0.25; zf.inputs[2].default_value = 0.96; zf.inputs[3].default_value = 1.0; zf.inputs[4].default_value = 0.0
    L.new(sep.outputs['Z'], zf.inputs[0])
    zb = N.new('ShaderNodeMapRange'); zb.inputs[1].default_value = 0.0; zb.inputs[2].default_value = 0.14; zb.inputs[3].default_value = 0.0; zb.inputs[4].default_value = 1.0
    L.new(sep.outputs['Z'], zb.inputs[0])
    # animated 3D billowy noise rising upward
    mp_v = N.new('ShaderNodeMapping'); L.new(tc.outputs['Object'], mp_v.inputs[0])
    mp_v.inputs['Location'].default_value = (0.0, 0.0, 0.0)
    mp_v.inputs['Location'].keyframe_insert('default_value', frame=1)
    mp_v.inputs['Location'].default_value = (-size * 0.06, 0.0, -rise * 0.28)
    mp_v.inputs['Location'].keyframe_insert('default_value', frame=nframes)
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 16.0 / size; nz.inputs['Detail'].default_value = 7; nz.inputs['Roughness'].default_value = 0.68
    L.new(mp_v.outputs[0], nz.inputs['Vector'])
    nm = N.new('ShaderNodeMapRange'); nm.inputs[1].default_value = 0.45; nm.inputs[2].default_value = 0.74; nm.inputs[3].default_value = 0.0; nm.inputs[4].default_value = 1.0
    L.new(nz.outputs['Fac'], nm.inputs[0])
    d1 = N.new('ShaderNodeMath'); d1.operation = 'MULTIPLY'; L.new(rf.outputs[0], d1.inputs[0]); L.new(zf.outputs[0], d1.inputs[1])
    d1b = N.new('ShaderNodeMath'); d1b.operation = 'MULTIPLY'; L.new(d1.outputs[0], d1b.inputs[0]); L.new(zb.outputs[0], d1b.inputs[1])
    d_mask = N.new('ShaderNodeMath'); d_mask.operation = 'MULTIPLY'; L.new(d1b.outputs[0], d_mask.inputs[0]); L.new(nm.outputs[0], d_mask.inputs[1])
    d2 = N.new('ShaderNodeMath'); d2.operation = 'MULTIPLY'; L.new(d_mask.outputs[0], d2.inputs[0]); d2.inputs[1].default_value = float(o.get('smokeDensity', 0.065))
    L.new(d2.outputs[0], pv.inputs['Density'])
    # subtle warm ember scattering strictly inside dense crater-mouth smoke
    em_z = N.new('ShaderNodeMapRange'); em_z.inputs[1].default_value = 0.04; em_z.inputs[2].default_value = 0.16; em_z.inputs[3].default_value = 0.14; em_z.inputs[4].default_value = 0.0
    L.new(sep.outputs['Z'], em_z.inputs[0])
    em_m = N.new('ShaderNodeMath'); em_m.operation = 'MULTIPLY'; L.new(em_z.outputs[0], em_m.inputs[0]); L.new(d_mask.outputs[0], em_m.inputs[1])
    L.new(em_m.outputs[0], pv.inputs['Emission Strength'])
    L.new(pv.outputs['Volume'], out.inputs['Volume'])
    ob.data.materials.append(m)

def build_terrain(o):
    global TERRAIN_WMAP
    volc = bool(o.get('volcano') or o.get('style') == 'volcano')
    n = int(o.get('segments', 220 if volc else 160)); size = o.get('size', 3000); amp = o.get('amp', 300)
    verts, faces = [], []; Zg = np.zeros((n + 1, n + 1), np.float32)
    for i in range(n + 1):
        for j in range(n + 1):
            x = (i / n - 0.5) * size; z = (j / n - 0.5) * size
            h_ = terrain_h(o, x, z); Zg[j, i] = h_; verts.append((x, -z, h_))
    for i in range(n):
        for j in range(n): v = i * (n + 1) + j; faces.append((v, v + 1, v + n + 2, v + n + 1))
    me = bpy.data.meshes.new('terrain'); me.from_pydata(verts, [], faces); me.update(); ob = bpy.data.objects.new('terrain', me); sc.collection.objects.link(ob)
    for p in me.polygons: p.use_smooth = True
    if place_info is None:
        wmask = (Zg < WATER_LEVEL).astype(np.float32)
        if wmask.min() < 0.5 < wmask.max():
            land = 1.0 - wmask
            near_b = box_blur(land, max(2, n // 35))
            far_b = box_blur(land, max(4, n // 10))
            depth_t = np.clip(1.0 - (0.65 * near_b + 0.35 * far_b) * 1.45, 0.0, 1.0)
            foam_band = box_blur(land, max(2, n // 42))
            foam_t = np.clip((foam_band - 0.03) / 0.36, 0.0, 1.0) * wmask
            wrgba = np.stack([wmask, depth_t, foam_t, np.ones_like(wmask)], -1).astype(np.float32)
            TERRAIN_WMAP = {'x0': -size * 0.5, 'x1': size * 0.5, 'y0': -size * 0.5, 'y1': size * 0.5, 'wmap': np_image('terrain_wmap', wrgba[::-1], 'Non-Color')}
    # Photorealistic geological PBR shader: wet basalt shore, stratified volcanic rock/ash cliffs, macro crags + fine grit
    m = bpy.data.materials.new('terrain'); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links
    b = N['Principled BSDF']; b.inputs['Roughness'].default_value = 0.90
    geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sep.inputs[0])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 24.0 / size; nz.inputs['Detail'].default_value = 10; nz.inputs['Roughness'].default_value = 0.65; L.new(geo.outputs['Position'], nz.inputs['Vector'])
    hm = N.new('ShaderNodeMath'); hm.operation = 'MULTIPLY_ADD'; L.new(nz.outputs['Fac'], hm.inputs[0]); hm.inputs[1].default_value = amp * 0.14; L.new(sep.outputs['Z'], hm.inputs[2])
    mp = N.new('ShaderNodeMapRange'); mp.inputs[1].default_value = -amp * 0.04; mp.inputs[2].default_value = amp * 0.85; L.new(hm.outputs[0], mp.inputs[0])
    ramp = N.new('ShaderNodeValToRGB'); el_ = ramp.color_ramp.elements
    if volc:
        el_[0].position = 0.0; el_[0].color = lin('#151518')   # wet black basalt shore
        el_[1].position = 0.95; el_[1].color = lin('#473f3a')  # dark ash summit
        e2 = el_.new(0.08); e2.color = lin('#38302b')          # dark volcanic sand / tuff
        e3 = el_.new(0.32); e3.color = lin('#4f433b')          # weathered scoria slope
        e4 = el_.new(0.65); e4.color = lin('#2e2826')          # upper dark basalt cone
        if float(o.get('lush', 0.18)) > 0.05:
            e3.color = lin('#455132')                           # subtle sheltered olive scrub
    else:
        el_[0].position = 0.0; el_[0].color = lin('#c7b585')
        el_[1].position = 0.92; el_[1].color = lin('#7a756c')
        e2 = el_.new(0.07); e2.color = lin('#5a753b'); e3 = el_.new(0.45); e3.color = lin('#39562a'); e4 = el_.new(0.72); e4.color = lin('#5e5a51')
    L.new(mp.outputs[0], ramp.inputs[0])
    slope = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], slope.inputs[0])
    sr = N.new('ShaderNodeMapRange'); sr.inputs[1].default_value = 0.92; sr.inputs[2].default_value = 0.65; L.new(slope.outputs['Z'], sr.inputs[0])
    sm_mp = N.new('ShaderNodeMapping'); sm_mp.inputs['Scale'].default_value = (1.0, 1.0, 3.6); L.new(geo.outputs['Position'], sm_mp.inputs[0])
    st_nz = N.new('ShaderNodeTexNoise'); st_nz.inputs['Scale'].default_value = 48.0 / size; st_nz.inputs['Detail'].default_value = 12; st_nz.inputs['Roughness'].default_value = 0.74; L.new(sm_mp.outputs[0], st_nz.inputs['Vector'])
    st_r = N.new('ShaderNodeMapRange'); st_r.inputs[1].default_value = 0.28; st_r.inputs[2].default_value = 0.70; st_r.inputs[3].default_value = 0.35; st_r.inputs[4].default_value = 1.25; L.new(st_nz.outputs['Fac'], st_r.inputs[0])
    cliff_c = N.new('ShaderNodeMix'); cliff_c.data_type = 'RGBA'; cliff_c.blend_type = 'MULTIPLY'; cliff_c.inputs['Factor'].default_value = 1.0; cliff_c.inputs[6].default_value = lin('#443c38' if volc else '#6b655e'); L.new(st_r.outputs[0], cliff_c.inputs[7])
    cm = N.new('ShaderNodeMix'); cm.data_type = 'RGBA'; L.new(sr.outputs[0], cm.inputs['Factor']); L.new(ramp.outputs[0], cm.inputs['A']); L.new(cliff_c.outputs[2], cm.inputs[7])
    wet_m = N.new('ShaderNodeMapRange'); wet_m.inputs[1].default_value = 0.0; wet_m.inputs[2].default_value = max(2.2, amp * 0.05); wet_m.inputs[3].default_value = 0.20; wet_m.inputs[4].default_value = 0.92; L.new(sep.outputs['Z'], wet_m.inputs[0])
    L.new(wet_m.outputs[0], b.inputs['Roughness'])
    L.new(cm.outputs[2], b.inputs['Base Color'])
    # strong medium-scale crags (survive OIDN!) + fine grit micro-bump
    bn = N.new('ShaderNodeTexNoise'); bn.inputs['Scale'].default_value = 120.0 / size; bn.inputs['Detail'].default_value = 14; bn.inputs['Roughness'].default_value = 0.78; L.new(geo.outputs['Position'], bn.inputs['Vector'])
    bmix = N.new('ShaderNodeMath'); bmix.operation = 'MULTIPLY_ADD'; bmix.inputs[1].default_value = 0.55; L.new(bn.outputs['Fac'], bmix.inputs[0]); L.new(st_nz.outputs['Fac'], bmix.inputs[2])
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = float(o.get('bump', 1.0 if volc else 0.65)); bump.inputs['Distance'].default_value = max(2.5, size / 180.0)
    L.new(bmix.outputs[0], bump.inputs['Height']); L.new(bump.outputs['Normal'], b.inputs['Normal'])
    # volcanic caldera magma glow + crater lighting + animated smoke
    if volc:
        lava_e = float(o.get('lava', 2.4))
        if lava_e > 0:
            cr = float(o.get('craterRadius', 0.22)) * size * 0.42
            xy_l = N.new('ShaderNodeVectorMath'); xy_l.operation = 'LENGTH'; cb_xy = N.new('ShaderNodeCombineXYZ'); L.new(sep.outputs['X'], cb_xy.inputs[0]); L.new(sep.outputs['Y'], cb_xy.inputs[1]); L.new(cb_xy.outputs[0], xy_l.inputs[0])
            c_mask = N.new('ShaderNodeMapRange'); c_mask.inputs[1].default_value = cr * 0.35; c_mask.inputs[2].default_value = cr * 0.92; c_mask.inputs[3].default_value = 1.0; c_mask.inputs[4].default_value = 0.0; L.new(xy_l.outputs['Value'], c_mask.inputs[0])
            ln = N.new('ShaderNodeTexNoise'); ln.inputs['Scale'].default_value = 75.0 / size; ln.inputs['Detail'].default_value = 6; L.new(geo.outputs['Position'], ln.inputs['Vector'])
            lm = N.new('ShaderNodeMapRange'); lm.inputs[1].default_value = 0.42; lm.inputs[2].default_value = 0.68; lm.inputs[3].default_value = 0.0; lm.inputs[4].default_value = lava_e; L.new(ln.outputs['Fac'], lm.inputs[0])
            em_s = N.new('ShaderNodeMath'); em_s.operation = 'MULTIPLY'; L.new(c_mask.outputs[0], em_s.inputs[0]); L.new(lm.outputs[0], em_s.inputs[1])
            b.inputs['Emission Color'].default_value = lin('#ff4508'); L.new(em_s.outputs[0], b.inputs['Emission Strength'])
            lp_d = bpy.data.lights.new('crater_glow', 'POINT'); lp_d.energy = max(5000.0, size * amp * 0.45); lp_d.color = srgb2lin(hex2rgba('#ff5a14'))[:3]; lp_d.shadow_soft_size = cr * 0.4
            lp_o = bpy.data.objects.new('crater_glow', lp_d); lp_o.location = (0, 0, float(Zg.max()) * 0.75); sc.collection.objects.link(lp_o)
        if o.get('smoke', True):
            _build_smoke_plumes(o, float(Zg.max()) * 0.85, size, amp)
    L.new(add_haze(m, b.outputs[0]), N['Material Output'].inputs[0])
    ob.data.materials.append(m); GROUND.append(ob)
    if o.get('cutaway') or o.get('kind') == 'terrain_cutaway':
        _build_terrain_cutaway_slab(o, n, size, Zg, amp)
    return ob

def _build_terrain_cutaway_slab(o, n, size, Zg, amp):
    """Extrude terrain perimeter down to floor_z into a matte geological cross-section slab."""
    floor_z = float(o.get('floor', -max(40.0, amp * 0.45)))
    rows = int(o.get('strataSteps', 12))
    half = size * 0.5
    top_ring = []
    # Trace outer perimeter counter-clockwise: south edge (left->right), east edge, north edge, west edge
    for i in range(n): top_ring.append(((i / n - 0.5) * size, -half, float(Zg[n, i])))
    for j in range(n, 0, -1): top_ring.append((half, -(j / n - 0.5) * size, float(Zg[j, n])))
    for i in range(n, 0, -1): top_ring.append(((i / n - 0.5) * size, half, float(Zg[0, i])))
    for j in range(n): top_ring.append((-half, -(j / n - 0.5) * size, float(Zg[j, 0])))
    m_pts = len(top_ring)
    verts, faces = [], []
    for r in range(rows + 1):
        u = (r / rows) ** 1.15
        for x, y, zt in top_ring:
            verts.append((x, y, zt + (floor_z - zt) * u))
    for r in range(rows):
        b0, b1 = r * m_pts, (r + 1) * m_pts
        for k in range(m_pts):
            k2 = (k + 1) % m_pts
            faces.append((b0 + k, b0 + k2, b1 + k2, b1 + k))
    # Bottom cap
    bot_off = rows * m_pts
    faces.append(tuple(bot_off + k for k in range(m_pts - 1, -1, -1)))
    me_s = bpy.data.meshes.new('terrain_slab'); me_s.from_pydata(verts, [], faces); me_s.update()
    ob_s = bpy.data.objects.new('terrain_slab', me_s); sc.collection.objects.link(ob_s)
    ms = bpy.data.materials.new('terrain_slab_mat'); ms.use_nodes = True; t = ms.node_tree; N = t.nodes; L = t.links
    bs = N['Principled BSDF']; bs.inputs['Roughness'].default_value = 0.92
    try: bs.inputs['Specular IOR Level'].default_value = 0.12
    except Exception: pass
    geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sep.inputs[0])
    nz = N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 18.0 / size; nz.inputs['Detail'].default_value = 8; L.new(geo.outputs['Position'], nz.inputs['Vector'])
    zw = N.new('ShaderNodeMath'); zw.operation = 'MULTIPLY_ADD'; zw.inputs[1].default_value = max(6.0, amp * 0.14); L.new(nz.outputs['Fac'], zw.inputs[0]); L.new(sep.outputs['Z'], zw.inputs[2])
    mr = N.new('ShaderNodeMapRange'); mr.inputs[1].default_value = floor_z; mr.inputs[2].default_value = max(10.0, float(Zg.max()) * 0.75); L.new(zw.outputs[0], mr.inputs[0])
    rmp = N.new('ShaderNodeValToRGB'); els = rmp.color_ramp.elements
    els[0].position = 0.0; els[0].color = lin('#121014')
    els[1].position = 0.96; els[1].color = lin('#5a4636')
    for pos_, hex_ in ((0.22, '#221c1e'), (0.45, '#3b2d26'), (0.68, '#4e3c31'), (0.84, '#6d5743')):
        e_ = els.new(pos_); e_.color = lin(hex_)
    L.new(mr.outputs[0], rmp.inputs[0])
    L.new(rmp.outputs[0], bs.inputs['Base Color'])
    bp_n = N.new('ShaderNodeTexNoise'); bp_n.inputs['Scale'].default_value = 60.0 / size; bp_n.inputs['Detail'].default_value = 10; L.new(geo.outputs['Position'], bp_n.inputs['Vector'])
    bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.45; bp.inputs['Distance'].default_value = max(1.0, size / 350.0)
    L.new(bp_n.outputs[0], bp.inputs['Height']); L.new(bp.outputs['Normal'], bs.inputs['Normal'])
    L.new(add_haze(ms, bs.outputs[0]), N['Material Output'].inputs[0])
    ob_s.data.materials.append(ms)
    return ob_s

def _sample_polyline_3d(pts_xy, segs, arc_h, snap, lift, legacy_tr):
    if len(pts_xy) < 2: return []
    acc = [0.0]
    for i in range(1, len(pts_xy)): acc.append(acc[-1] + math.hypot(pts_xy[i][0] - pts_xy[i - 1][0], pts_xy[i][1] - pts_xy[i - 1][1]))
    tot = max(1e-6, acc[-1])
    out = []
    for k in range(max(2, segs) + 1):
        u = k / max(2, segs); d = u * tot
        idx = max(1, next((i for i in range(1, len(acc)) if acc[i] >= d), len(acc) - 1))
        lu = (d - acc[idx - 1]) / max(1e-6, acc[idx] - acc[idx - 1])
        x = pts_xy[idx - 1][0] + (pts_xy[idx][0] - pts_xy[idx - 1][0]) * lu
        y = pts_xy[idx - 1][1] + (pts_xy[idx][1] - pts_xy[idx - 1][1]) * lu
        z0 = (terrain_h(legacy_tr, x, -y) if (legacy_tr and not places) else ground_z(x, y)) if snap else 0.0
        out.append((x, y, z0 + lift + arc_h * 4.0 * u * (1.0 - u)))
    return out

def build_route3d(o, legacy_tr=None):
    """Animated 3D glowing route arc or ground-hugging border via Geometry Nodes Trim Curve."""
    is_border = o.get('kind') == 'border3d'
    col_hex = o.get('color', '#ff5733' if not is_border else '#ffd60a')
    glow = float(o.get('glow', 4.5))
    width = float(o.get('width', 2.4 if is_border else 3.2))
    lift = float(o.get('lift', 3.0 if is_border else 2.5))
    snap = o.get('snap', True)
    dashed = bool(o.get('dashed', not is_border))
    dash_count = float(o.get('dashes', 22.0))
    t0 = float(o.get('t', 0.0))
    dur = float(o.get('dur', 0.0))

    raw_paths = []
    if o.get('file'):
        fp = o['file'] if os.path.exists(o['file']) else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/osm', f"{o['file']}.geojson")
        if os.path.exists(fp):
            gj = json.load(open(fp))
            want = o.get('layer', 'border')
            for ft in gj.get('features', []):
                pr = ft.get('properties', {}) or {}; g = ft.get('geometry') or {}
                if want and pr.get('kind') not in (want, want.rstrip('s')): continue
                if g.get('type') == 'LineString': raw_paths.append([ll2xy(*p[:2]) for p in g['coordinates']])
                elif g.get('type') == 'MultiLineString':
                    for ln in g['coordinates']: raw_paths.append([ll2xy(*p[:2]) for p in ln])
                elif g.get('type') == 'Polygon': raw_paths.append([ll2xy(*p[:2]) for p in g['coordinates'][0]])
            raw_paths = raw_paths[:int(o.get('limit', 12))]
    elif o.get('from') and o.get('to'):
        raw_paths = [[to_xy(o['from']), to_xy(o['to'])]]
    elif o.get('points'):
        raw_paths = [[to_xy(p) for p in o['points']]]
    if not raw_paths: return None

    mat_r = bpy.data.materials.new('route3d_mat'); mat_r.use_nodes = True; mt = mat_r.node_tree; N = mt.nodes; L = mt.links
    N.clear(); mout = N.new('ShaderNodeOutputMaterial')
    em = N.new('ShaderNodeEmission'); em.inputs['Color'].default_value = lin(col_hex); em.inputs['Strength'].default_value = max(0.2, glow)
    if dashed:
        att = N.new('ShaderNodeAttribute'); att.attribute_name = 'route_u'
        mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = dash_count; L.new(att.outputs['Fac'], mul.inputs[0])
        frc = N.new('ShaderNodeMath'); frc.operation = 'FRACT'; L.new(mul.outputs[0], frc.inputs[0])
        lt = N.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; lt.inputs[1].default_value = float(o.get('duty', 0.58)); L.new(frc.outputs[0], lt.inputs[0])
        tr = N.new('ShaderNodeBsdfTransparent')
        mx = N.new('ShaderNodeMixShader'); L.new(lt.outputs[0], mx.inputs[0]); L.new(tr.outputs[0], mx.inputs[1]); L.new(em.outputs[0], mx.inputs[2])
        L.new(mx.outputs[0], mout.inputs[0])
        try: mat_r.surface_render_method = 'DITHERED'
        except Exception: pass
    else:
        L.new(em.outputs[0], mout.inputs[0])

    roots = []
    for idx_r, pts_xy in enumerate(raw_paths):
        span = math.hypot(pts_xy[-1][0] - pts_xy[0][0], pts_xy[-1][1] - pts_xy[0][1]) if len(pts_xy) >= 2 else 100.0
        arc_h = 0.0 if is_border else float(o.get('arcHeight', span * 0.18))
        pts3 = _sample_polyline_3d(pts_xy, int(o.get('segments', 56 if not is_border else max(len(pts_xy), 32))), arc_h, snap, lift, legacy_tr)
        if len(pts3) < 2: continue
        cd = bpy.data.curves.new(f'route3d_{idx_r}', 'CURVE'); cd.dimensions = '3D'
        sp = cd.splines.new('POLY'); sp.points.add(len(pts3) - 1)
        for i, p3 in enumerate(pts3): sp.points[i].co = (p3[0], p3[1], p3[2], 1.0)
        ob_r = bpy.data.objects.new(o.get('name', f'route3d_{idx_r}'), cd); sc.collection.objects.link(ob_r)
        md = ob_r.modifiers.new('VenoxalTrimRoute', 'NODES')
        gt = bpy.data.node_groups.new(f'TrimRouteGN_{idx_r}', 'GeometryNodeTree')
        gt.interface.new_socket(name='Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')
        gt.interface.new_socket(name='Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
        md.node_group = gt
        gi = gt.nodes.new('NodeGroupInput'); go = gt.nodes.new('NodeGroupOutput')
        spp = gt.nodes.new('GeometryNodeSplineParameter')
        sna = gt.nodes.new('GeometryNodeStoreNamedAttribute'); sna.domain = 'POINT'; sna.data_type = 'FLOAT'; sna.inputs[2].default_value = 'route_u'
        trm = gt.nodes.new('GeometryNodeTrimCurve')
        cir = gt.nodes.new('GeometryNodeCurvePrimitiveCircle'); cir.inputs['Resolution'].default_value = 8; cir.inputs['Radius'].default_value = width
        c2m = gt.nodes.new('GeometryNodeCurveToMesh'); c2m.inputs['Fill Caps'].default_value = True
        sma = gt.nodes.new('GeometryNodeSetMaterial'); sma.inputs['Material'].default_value = mat_r
        gt.links.new(gi.outputs[0], sna.inputs[0]); gt.links.new(spp.outputs['Factor'], sna.inputs[3])
        gt.links.new(sna.outputs[0], trm.inputs[0])
        gt.links.new(trm.outputs[0], c2m.inputs[0]); gt.links.new(cir.outputs['Curve'], c2m.inputs[1])
        gt.links.new(c2m.outputs[0], sma.inputs[0]); gt.links.new(sma.outputs[0], go.inputs[0])
        if dur > 0:
            f0 = max(1, int(round(t0 * a.fps)) + 1); f1 = max(f0 + 1, int(round((t0 + dur) * a.fps)) + 1)
            trm.inputs[3].default_value = 0.0; trm.inputs[3].keyframe_insert('default_value', frame=f0)
            trm.inputs[3].default_value = 1.0; trm.inputs[3].keyframe_insert('default_value', frame=f1)
        else:
            trm.inputs[3].default_value = float(o.get('end', 1.0))
        roots.append(ob_r)
    return roots[0] if roots else None


# ------------------------------------------------------------------ OSM buildings (optional, library/osm/<file>.geojson)
def _facade_material(base_hex):
    m = bpy.data.materials.new('facade'); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; b = N['Principled BSDF']
    tc = N.new('ShaderNodeTexCoord'); g = N.new('ShaderNodeNewGeometry')
    # windows: a brick texture in (u along the wall, z) with wide "mortar" = wall, bricks = glass
    sx = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], sx.inputs[0])
    u = N.new('ShaderNodeMath'); u.operation = 'ADD'; L.new(sx.outputs['X'], u.inputs[0]); L.new(sx.outputs['Y'], u.inputs[1])
    cv = N.new('ShaderNodeCombineXYZ'); L.new(u.outputs[0], cv.inputs['X']); L.new(sx.outputs['Z'], cv.inputs['Y'])
    br = N.new('ShaderNodeTexBrick'); L.new(cv.outputs[0], br.inputs['Vector']); br.offset = 0.0
    br.inputs['Scale'].default_value = 0.3; br.inputs['Mortar Size'].default_value = 0.22; br.inputs['Brick Width'].default_value = 1.0; br.inputs['Row Height'].default_value = 1.0
    br.inputs['Color1'].default_value = lin('#1d2a33'); br.inputs['Color2'].default_value = lin('#2c3b45'); br.inputs['Mortar'].default_value = lin(base_hex)
    nz = N.new('ShaderNodeSeparateXYZ'); L.new(g.outputs['Normal'], nz.inputs[0])
    roofk = N.new('ShaderNodeMapRange'); roofk.inputs[1].default_value = 0.6; roofk.inputs[2].default_value = 0.8; L.new(nz.outputs['Z'], roofk.inputs[0])
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; L.new(roofk.outputs[0], mx.inputs['Factor']); L.new(br.outputs['Color'], mx.inputs[6]); mx.inputs[7].default_value = lin('#55534f')
    L.new(mx.outputs[2], b.inputs['Base Color'])
    rg = N.new('ShaderNodeMapRange'); rg.inputs[3].default_value = 0.12; rg.inputs[4].default_value = 0.85; L.new(br.outputs['Fac'], rg.inputs[0]); L.new(rg.outputs[0], b.inputs['Roughness'])
    L.new(add_haze(m, b.outputs[0]), N['Material Output'].inputs[0])
    return m

def build_osm(o, place):
    path = _osm_file(o)
    if not path:
        if o.get('osm'): log('osm file missing:', o.get('osm'))
        return
    gj = json.load(open(path)); verts, faces = [], []
    for ft in gj.get('features', []):
        pr = ft.get('properties', {}) or {}; g = ft.get('geometry') or {}
        if g.get('type') != 'Polygon' or not (pr.get('kind') == 'building' or pr.get('building')): continue
        ring = g['coordinates'][0][:-1]
        if len(ring) < 3: continue
        pts = [ll2xy(*p[:2]) for p in ring]; base = min(ground_z(x, y) for x, y in pts)
        hgt_ = float(pr.get('height') or 0) or float(pr.get('levels') or pr.get('building:levels') or 3) * 3.2
        k = len(verts); n = len(pts)
        low = float(pr.get('minHeight') or 0); verts += [(x, y, base + low if low else base - 1) for x, y in pts] + [(x, y, base + hgt_) for x, y in pts]
        for i in range(n): j = (i + 1) % n; faces.append((k + i, k + j, k + n + j, k + n + i))
        faces.append(tuple(k + n + i for i in range(n)))
    if not faces: return
    me = bpy.data.meshes.new('buildings'); me.from_pydata(verts, [], faces); me.update(); ob = bpy.data.objects.new('buildings', me); sc.collection.objects.link(ob)
    ob.data.materials.append(_facade_material(o.get('buildingColor', '#a89a86'))); log(f'osm: {len(faces)} building faces')

# ------------------------------------------------------------------ A3: street-level "near" ground around the action
# A fine 1 m patch (cut into the place mesh on its grid lines, so it is watertight) with a quay edge where land meets the
# sea, procedural PBR ground classes picked from the drape colour (grass / paving / dirt / sand), a promenade along the
# water, a footpath under every walker path, and props (lamps, benches, bollards, trees, bushes). It fades in below
# ~150 m camera height, so from above the place still looks exactly like the satellite map.
NEAR = None; NEAR_FADE = []; PHOTO = {}
def near_spec():
    if not places: return None
    pl = places[0]; nr = pl.get('near', {})
    if nr is False: return None
    nr = nr if isinstance(nr, dict) else {}
    pts = []
    if nr.get('center'): pts.append(to_xy(nr['center']))
    else:
        for o in spec.get('objects', []):
            if o.get('kind') in ('place', 'terrain', 'water'): continue
            for p in (o.get('path') or []):
                if isinstance(p, (list, tuple)) and len(p) >= 2: pts.append(to_xy(p))
            if o.get('at') and o.get('kind') == 'glb' and not o.get('onWater'): pts.append(to_xy(o['at']))
    if not pts: return None
    xs_ = [p[0] for p in pts]; ys_ = [p[1] for p in pts]
    size = max(nr.get('sizeM', 320), max(xs_) - min(xs_) + 160, max(ys_) - min(ys_) + 160)
    cx, cy = (max(xs_) + min(xs_)) / 2, (max(ys_) + min(ys_)) / 2
    return {'x0': cx - size / 2, 'x1': cx + size / 2, 'y0': cy - size / 2, 'y1': cy + size / 2, 'step': nr.get('stepM', 0.75), 'cfg': nr}

def _dist_grid(mask, step):
    """BFS distance (metres, 8-neighbour approx) from every cell to the nearest True cell"""
    from collections import deque
    h, w = mask.shape; d = np.full((h, w), 1e9, np.float32); q = deque()
    ys_, xs_ = np.nonzero(mask)
    for y, x in zip(ys_.tolist(), xs_.tolist()): d[y, x] = 0; q.append((y, x))
    dl = d.tolist()
    nb = ((0, 1, 1), (0, -1, 1), (1, 0, 1), (-1, 0, 1), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414))
    while q:
        y, x = q.popleft(); v = dl[y][x]
        for dy, dx, c in nb:
            yy, xx = y + dy, x + dx
            if 0 <= yy < h and 0 <= xx < w and dl[yy][xx] > v + c: dl[yy][xx] = v + c; q.append((yy, xx))
    return np.array(dl, np.float32) * step

ROAD_W = {'motorway': 14, 'trunk': 12, 'primary': 10, 'secondary': 9, 'tertiary': 8, 'residential': 6.5, 'unclassified': 6, 'service': 4.5,
          'living_street': 5, 'pedestrian': 6, 'footway': 2.5, 'path': 2, 'cycleway': 2.5, 'steps': 2.5, 'track': 3}
FOOT = {'footway', 'path', 'pedestrian', 'cycleway', 'steps', 'track'}

def _osm_file(o):
    f = o.get('osm'); f = f if isinstance(f, str) else (f or {}).get('file')
    if not f: return None
    path = f if os.path.exists(f) else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../library/osm', f'{f}.geojson')
    return path if os.path.exists(path) else None

def _osm_near(o):
    # roads/footpaths (LineString, `highway`), parks/grass (Polygon, leisure=park|garden, landuse=grass|recreation_ground)
    path = _osm_file(o); roads, parks = [], []
    if not path: return roads, parks
    for ft in json.load(open(path)).get('features', []):
        pr = ft.get('properties', {}) or {}; g = ft.get('geometry') or {}; hw = pr.get('highway') or (pr.get('kind') if pr.get('kind') in ROAD_W else None)
        if g.get('type') in ('LineString', 'MultiLineString') and hw:
            lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
            w = float(pr.get('width') or ROAD_W.get(hw, 5))
            for ln in lines: roads.append(([ll2xy(*p[:2]) for p in ln], w, hw in FOOT))
        elif g.get('type') == 'Polygon' and (pr.get('leisure') in ('park', 'garden') or pr.get('landuse') in ('grass', 'recreation_ground', 'village_green') or pr.get('kind') == 'park'):
            parks.append([ll2xy(*p[:2]) for p in g['coordinates'][0]])
    return roads, parks

def _in_poly(X, Y, poly):
    ins = np.zeros(X.shape, bool); n = len(poly)
    for i in range(n):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
        if y1 == y2: continue
        c_ = ((y1 > Y) != (y2 > Y)) & (X < (x2 - x1) * (Y - y1) / (y2 - y1) + x1); ins ^= c_
    return ins

def _seg_dist(X, Y, pts):
    d = np.full(X.shape, 1e9, np.float32)
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        vx, vy = bx - ax, by - ay; L2 = max(vx * vx + vy * vy, 1e-9)
        t_ = np.clip(((X - ax) * vx + (Y - ay) * vy) / L2, 0, 1)
        d = np.minimum(d, np.hypot(X - (ax + t_ * vx), Y - (ay + t_ * vy)))
    return d

def _near_material(drape_im):
    m = bpy.data.materials.new('near_ground'); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; b = N['Principled BSDF']
    ca = N.new('ShaderNodeVertexColor'); ca.layer_name = 'cls'                       # R grass, G paving, B dirt, A sand
    sp = N.new('ShaderNodeSeparateColor'); L.new(ca.outputs['Color'], sp.inputs[0])
    tc = N.new('ShaderNodeTexCoord')
    def noise(scale, detail=4, rough=0.55):
        n_ = N.new('ShaderNodeTexNoise'); n_.inputs['Scale'].default_value = scale; n_.inputs['Detail'].default_value = detail; n_.inputs['Roughness'].default_value = rough
        L.new(tc.outputs['Object'], n_.inputs['Vector']); return n_.outputs['Fac']
    def ramp2(fac, c0, c1):
        r_ = N.new('ShaderNodeValToRGB'); r_.color_ramp.elements[0].color = lin(c0); r_.color_ramp.elements[1].color = lin(c1)
        r_.color_ramp.elements[0].position = 0.3; r_.color_ramp.elements[1].position = 0.7; L.new(fac, r_.inputs[0]); return r_.outputs[0]
    def mixc(f, a_, b_):
        x_ = N.new('ShaderNodeMix'); x_.data_type = 'RGBA'
        if isinstance(f, float): x_.inputs['Factor'].default_value = f
        else: L.new(f, x_.inputs['Factor'])
        L.new(a_, x_.inputs[6]); L.new(b_, x_.inputs[7]); return x_.outputs[2]
    grass = mixc(noise(0.08, 2), ramp2(noise(0.9, 6), '#344d1d', '#5a7632'), ramp2(noise(2.5, 3), '#4a6327', '#6f7f3c'))
    wn = N.new('ShaderNodeMapRange'); wn.inputs[1].default_value = 0.58; wn.inputs[2].default_value = 0.72; wn.inputs[4].default_value = 0.6; L.new(noise(0.05, 4), wn.inputs[0])
    grass = mixc(wn.outputs[0], grass, ramp2(noise(1.8, 5), '#5f6535', '#7d7a45'))   # worn / dry patches
    br = N.new('ShaderNodeTexBrick'); br.inputs['Color1'].default_value = lin('#8f8b84'); br.inputs['Color2'].default_value = lin('#7b776f')
    br.inputs['Mortar'].default_value = lin('#5b5852'); br.inputs['Scale'].default_value = 1.6; br.inputs['Mortar Size'].default_value = 0.012
    L.new(tc.outputs['Object'], br.inputs['Vector'])
    pave = mixc(noise(0.15, 3), br.outputs['Color'], ramp2(noise(0.6, 4), '#6f6b64', '#8a857c'))
    dirt = ramp2(noise(1.2, 6), '#5a4a35', '#7a6648'); sand = ramp2(noise(1.5, 5), '#a8916c', '#c4b089')
    wall = ramp2(noise(1.0, 6), '#5d5b56', '#7a7770')
    # weights (normalised by their sum in the mesh data already)
    pg = N.new('ShaderNodeMath'); pg.operation = 'ADD'; L.new(sp.outputs['Green'], pg.inputs[0])
    pn = N.new('ShaderNodeMath'); pn.operation = 'MULTIPLY_ADD'; L.new(noise(3.0, 4), pn.inputs[0]); pn.inputs[1].default_value = 0.4; pn.inputs[2].default_value = -0.2
    L.new(pn.outputs[0], pg.inputs[1])
    pe = N.new('ShaderNodeMapRange'); pe.inputs[1].default_value = 0.38; pe.inputs[2].default_value = 0.62; L.new(pg.outputs[0], pe.inputs[0])
    col = mixc(pe.outputs[0], grass, pave); col = mixc(sp.outputs['Blue'], col, dirt); col = mixc(ca.outputs['Alpha'], col, sand)
    ca2 = N.new('ShaderNodeVertexColor'); ca2.layer_name = 'cls2'; sp2 = N.new('ShaderNodeSeparateColor'); L.new(ca2.outputs['Color'], sp2.inputs[0])
    asph = mixc(noise(0.3, 3), ramp2(noise(8.0, 6), '#2f3133', '#3c3e40'), ramp2(noise(1.5, 4), '#35373a', '#46484a'))
    col = mixc(sp2.outputs['Red'], col, asph)
    geo = N.new('ShaderNodeNewGeometry'); nz_ = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Normal'], nz_.inputs[0])
    steep = N.new('ShaderNodeMapRange'); steep.inputs[1].default_value = 0.8; steep.inputs[2].default_value = 0.55; L.new(nz_.outputs['Z'], steep.inputs[0])
    col = mixc(steep.outputs[0], col, wall)
    # far: the satellite drape (same colour calibration as the place) ; near: PBR ground
    tex = N.new('ShaderNodeTexImage'); tex.image = drape_im; tex.extension = 'EXTEND'; uvm = N.new('ShaderNodeUVMap'); uvm.uv_map = 'uv'; L.new(uvm.outputs[0], tex.inputs[0])
    hsv = N.new('ShaderNodeHueSaturation'); hsv.inputs['Saturation'].default_value = 0.8; hsv.inputs['Value'].default_value = 1.45 if places[0].get('drapeSource') == 's2' else 1.06; L.new(tex.outputs[0], hsv.inputs['Color'])
    fade = N.new('ShaderNodeValue'); fade.outputs[0].default_value = 1.0; NEAR_FADE.append(fade.outputs[0])
    fin = mixc(fade.outputs[0], hsv.outputs[0], col)
    L.new(fin, b.inputs['Base Color'])
    rgh = N.new('ShaderNodeMapRange'); rgh.inputs[3].default_value = 0.95; rgh.inputs[4].default_value = 0.78; L.new(sp.outputs['Green'], rgh.inputs[0]); L.new(rgh.outputs[0], b.inputs['Roughness'])
    bump = N.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.35; bump.inputs['Distance'].default_value = 0.05
    bh = N.new('ShaderNodeMath'); bh.operation = 'ADD'; L.new(noise(6.0, 8), bh.inputs[0]); L.new(br.outputs['Fac'], bh.inputs[1]); L.new(bh.outputs[0], bump.inputs['Height'])
    L.new(bump.outputs['Normal'], b.inputs['Normal'])
    em = N.new('ShaderNodeEmission'); L.new(fin, em.inputs[0]); mx = N.new('ShaderNodeMixShader'); mx.inputs[0].default_value = 0.5
    PITCH_MIX.append((mx.inputs[0], 1.0, 0.5))
    L.new(b.outputs[0], mx.inputs[1]); L.new(em.outputs[0], mx.inputs[2])
    L.new(add_haze(m, mx.outputs[0]), N['Material Output'].inputs[0])
    return m

def _linked(src, name, loc, rotz=0.0, scale=1.0):
    o_ = bpy.data.objects.new(name, src.data); sc.collection.objects.link(o_); o_.location = loc; o_.rotation_euler = (0, 0, rotz); o_.scale = (scale,) * 3; return o_
def _proto(name, build):
    """build one mesh object (joined), hidden from render, used as linked-duplicate data"""
    before = set(bpy.data.objects); build(); parts = [x for x in bpy.data.objects if x not in before]
    bpy.ops.object.select_all(action='DESELECT')
    for p_ in parts: p_.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.hide_render = True; ob.hide_viewport = True; return ob
def _model(name):
    """a model file or library id as one hidden mesh: middle on the origin, feet on the ground, its front (+z of the file) to the south -> (object, size)"""
    f = name if os.path.exists(str(name)) else lib_file(name)
    if not f or not os.path.exists(f): log(f'model missing: {name}'); return None, None
    new, _a = import_glb(f); parts = [x for x in new if x.type == 'MESH']; bpy.context.view_layer.update()
    for x in parts: M = x.matrix_world.copy(); x.parent = None; x.data = x.data.copy(); x.data.transform(M); x.matrix_world.identity()
    for x in new:
        if x.type != 'MESH': bpy.data.objects.remove(x)
    bpy.ops.object.select_all(action='DESELECT')
    for x in parts: x.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; c = np.empty(len(ob.data.vertices) * 3, np.float32); ob.data.vertices.foreach_get('co', c); c = c.reshape(-1, 3); lo_, hi_ = c.min(0), c.max(0)
    c -= np.array([(lo_[0] + hi_[0]) / 2, (lo_[1] + hi_[1]) / 2, lo_[2]], np.float32); ob.data.vertices.foreach_set('co', c.ravel()); ob.data.update(); ob.hide_render = True; ob.hide_viewport = True; return ob, hi_ - lo_
def _cyl(r, h, z, col, rough=0.6, metal=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(0, 0, z), vertices=12); bpy.context.active_object.data.materials.append(mat(col, rough, metal))
def _box(sx, sy, sz, x, y, z, col, rough=0.7):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); ob = bpy.context.active_object; ob.scale = (sx, sy, sz); bpy.ops.object.transform_apply(scale=True); ob.data.materials.append(mat(col, rough))

# ------------------------------------------------------------------ B12: trees, bushes and grass (made here, so they are free to use; every plant is an instance)
_VEG = {}
def _leaf_mat(name, c0, c1, faded=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; b = N['Principled BSDF']
    g = N.new('ShaderNodeNewGeometry'); oi = N.new('ShaderNodeObjectInfo'); mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = lin(c0); mx.inputs[7].default_value = lin(c1); L.new(g.outputs['Random Per Island'], mx.inputs['Factor'])
    hs = N.new('ShaderNodeHueSaturation'); mr = N.new('ShaderNodeMapRange'); mr.inputs[3].default_value = 0.475; mr.inputs[4].default_value = 0.515; L.new(oi.outputs['Random'], mr.inputs[0]); L.new(mr.outputs[0], hs.inputs['Hue'])
    mv = N.new('ShaderNodeMapRange'); mv.inputs[3].default_value = 0.8; mv.inputs[4].default_value = 1.2; L.new(oi.outputs['Random'], mv.inputs[0]); L.new(mv.outputs[0], hs.inputs['Value']); L.new(mx.outputs[2], hs.inputs['Color'])
    L.new(hs.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = 0.62
    tr = N.new('ShaderNodeBsdfTranslucent'); L.new(hs.outputs[0], tr.inputs[0]); ms = N.new('ShaderNodeMixShader'); ms.inputs[0].default_value = 0.35; L.new(b.outputs[0], ms.inputs[1]); L.new(tr.outputs[0], ms.inputs[2])
    out = add_haze(m, ms.outputs[0])
    if faded:   # the wide woods are not there in a straight-down view: that one has to look like the satellite map
        tp = N.new('ShaderNodeBsdfTransparent'); mf = N.new('ShaderNodeMixShader'); PITCH_ONLY.append((mf.inputs[0], 0.0, 1.0)); L.new(tp.outputs[0], mf.inputs[1]); L.new(out, mf.inputs[2]); out = mf.outputs[0]
    L.new(out, N['Material Output'].inputs[0]); return m
def _tube(P0, P1, r0, r1, n=6):
    d = P1 - P0; d = d / max(1e-6, np.linalg.norm(d)); u = np.cross(d, [0, 0, 1.0]) if abs(d[2]) < 0.95 else np.cross(d, [1.0, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u)
    an = np.arange(n) * 2 * np.pi / n; ring = np.cos(an)[:, None] * u + np.sin(an)[:, None] * v
    return np.concatenate([P0 + ring * r0, P1 + ring * r1]), [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
def foliage_proto(name, kind, seed, cfg=None, far=False):
    """one plant mesh: kind broad | conifer | palm | bush | grass; far = fewer, larger leaves for the distance"""
    key = (kind, seed, far)
    if key in _VEG: return _VEG[key]
    r = np.random.default_rng(seed); V, F, M = [], [], []; nv = 0
    def tube(a_, b_, r0, r1, n=6):
        nonlocal nv
        v_, f_ = _tube(np.array(a_, float), np.array(b_, float), r0, r1, n); V.append(v_); F.extend([tuple(i + nv for i in q_) for q_ in f_]); M.extend([0] * len(f_)); nv += len(v_)
    def leaves(C, size, up=0.35):
        """small bent leaf cards around the points C"""
        nonlocal nv
        n = len(C); d = r.normal(size=(n, 3)); d[:, 2] = np.abs(d[:, 2]) * up; d /= np.linalg.norm(d, axis=1, keepdims=True); s = r.normal(size=(n, 3)); s -= (s * d).sum(1, keepdims=True) * d; s /= np.linalg.norm(s, axis=1, keepdims=True)
        L_ = size * r.uniform(0.7, 1.3, (n, 1)); a_, b_, c_, e_ = C, C + d * L_ * 0.5 + s * L_ * 0.32, C + d * L_, C + d * L_ * 0.5 - s * L_ * 0.32
        V.append(np.stack([a_, b_, c_, e_], 1).reshape(-1, 3)); F.extend([(nv + 4 * i, nv + 4 * i + 1, nv + 4 * i + 2, nv + 4 * i + 3) for i in range(n)]); M.extend([1] * n); nv += 4 * n
    if kind == 'broad':
        H = r.uniform(7.5, 10.5); tips = []
        def grow(p, d, l, rad, lev):
            q_ = p; parts = 2 if lev else 3
            for k in range(parts):
                d2 = d + r.normal(0, 0.10, 3); d2 /= np.linalg.norm(d2); e = q_ + d2 * l / parts; r1 = rad * (1 - 0.35 * (k + 1) / parts); tube(q_, e, rad * (1 - 0.35 * k / parts), r1, 7 if lev == 0 else 4); q_ = e; d = d2
                if lev and lev >= 2: tips.append((q_, l))
            if lev >= (2 if far else 3): tips.append((q_, l)); return
            for k in range(int(r.integers(3, 5)) + (lev == 0) * 2):
                az = r.uniform(0, 6.283); el = r.uniform(0.35, 0.95); u_ = np.array([math.cos(az) * math.sin(el), math.sin(az) * math.sin(el), math.cos(el)]); d3 = 0.45 * d + u_; d3 /= np.linalg.norm(d3); grow(q_, d3, l * r.uniform(0.62, 0.8), rad * 0.52, lev + 1)
        grow(np.zeros(3), np.array([0, 0, 1.0]), H * 0.3, 0.02 * H, 0)
        T_ = np.array([t_[0] for t_ in tips]); want = 2200 if far else 15000; C = T_[r.integers(0, len(T_), want)] + r.normal(0, 0.42 if not far else 0.6, (want, 3)); leaves(C, 0.62 if far else 0.3)
    elif kind == 'conifer':
        H = r.uniform(9, 14); tube((0, 0, 0), (0, 0, H), 0.018 * H, 0.03, 7); C = []
        for k in range(int(H * (2.2 if far else 3.6))):
            z = H * (0.12 + 0.86 * (k / (H * (2.2 if far else 3.6)))); R = (H - z) * 0.26 + 0.15; m_ = 7
            for i in range(m_):
                az = r.uniform(0, 6.283); e = np.array([math.cos(az) * R, math.sin(az) * R, z - 0.28 * R]); s0 = np.array([0, 0, z]); (None if far else tube(s0, e, 0.025, 0.008, 3)); n_ = 7 if far else 26; u_ = r.uniform(0.15, 1, (n_, 1)); C.append(s0 + (e - s0) * u_ + r.normal(0, 0.09 + 0.04 * R, (n_, 3)))
        leaves(np.concatenate(C), 0.5 if far else 0.26, up=0.2)
    elif kind == 'palm':
        H = r.uniform(7, 11); p = np.zeros(3); lean = r.normal(0, 0.05, 2)
        for k in range(8): e = p + np.array([lean[0] * (1 + k * 0.4), lean[1] * (1 + k * 0.4), 1]) * H / 8; tube(p, e, 0.17 - 0.006 * k, 0.165 - 0.006 * k, 7); p = e
        for k in range(18):   # fronds: a bent rib with narrow leaflets on both sides
            az = k * 2.4 + r.uniform(-0.2, 0.2); up_ = r.uniform(0.1, 0.9); L_ = r.uniform(2.2, 3.2); pts = [p + np.array([math.cos(az) * L_ * u_, math.sin(az) * L_ * u_, L_ * (up_ * u_ - 1.05 * u_ * u_)]) for u_ in np.linspace(0, 1, 9)]; side = np.array([-math.sin(az), math.cos(az), 0])
            for i in range(1, 9):
                for sg in (-1, 1):
                    for f_ in ((0.5,) if far else (0.2, 0.7)):
                        q_ = pts[i - 1] + (pts[i] - pts[i - 1]) * f_; w_ = 0.75 * math.sin(math.pi * (0.12 + 0.85 * i / 9)); tip = q_ + side * sg * w_ + np.array([0, 0, -0.35 * w_]) + (pts[i] - pts[i - 1]) * 0.9; h_ = (pts[i] - pts[i - 1]) * (0.5 if far else 0.2); V.append(np.array([q_, q_ + h_, tip])); F.append((nv, nv + 1, nv + 2)); M.append(1); nv += 3
    elif kind == 'bush':
        C = r.normal(size=(1500, 3)); C /= np.linalg.norm(C, axis=1, keepdims=True); C *= r.uniform(0.35, 1, (1500, 1)) ** 0.5 * np.array([0.8, 0.8, 0.55]); C[:, 2] = np.abs(C[:, 2]) + 0.03; leaves(C, 0.13, up=0.8)
    else:   # grass: nine tufts on about three by three metres
        n = 150 * 9; B = np.concatenate([r.normal(0, 0.26, (n, 2)) + np.repeat(r.uniform(-1.5, 1.5, (9, 2)), 150, 0), np.zeros((n, 1))], 1); h_ = r.uniform(0.07, 0.24, n); az = r.uniform(0, 6.283, n); ln = r.uniform(0.02, 0.13, n); w_ = 0.006; s_ = np.stack([-np.sin(az), np.cos(az), 0 * az], 1) * w_; tip = B + np.stack([np.cos(az) * ln, np.sin(az) * ln, h_], 1)
        V.append(np.stack([B - s_, B + s_, tip], 1).reshape(-1, 3)); F.extend([(3 * i, 3 * i + 1, 3 * i + 2) for i in range(n)]); M.extend([1] * n)
    me = bpy.data.meshes.new(name); me.from_pydata(np.concatenate(V).tolist(), [], F); me.polygons.foreach_set('material_index', np.array(M, np.int32)); me.update()
    col = {'broad': ('#4a7029', '#83a045'), 'conifer': ('#2c5230', '#4d7540'), 'palm': ('#3c5a26', '#6b8238'), 'bush': ('#4a6f2b', '#83a04a'), 'grass': ('#4a6527', '#84994a')}[kind]
    k2 = ('mat', kind, far)
    if k2 not in _VEG: _VEG[k2] = _leaf_mat('leaf_' + kind + ('_far' if far else ''), *col, faded=far)
    if ('bark', far) not in _VEG: _VEG[('bark', far)] = _leaf_mat('bark_far', '#4a3b2c', '#5a4938', faded=True) if far else mat('#54432f', 0.95)
    me.materials.append(_VEG[('bark', far)]); me.materials.append(_VEG[k2]); ob = bpy.data.objects.new(name, me); _VEG[key] = ob; return ob
def plant_kinds(cfg):
    k = cfg.get('treeKind')
    if k: return k if isinstance(k, list) else [k]
    lat = abs(xy2ll(0, 0)[1]); return ['conifer', 'conifer', 'broad'] if lat > 57 else ['broad', 'palm', 'broad'] if lat < 24 else ['broad', 'broad', 'broad', 'conifer']
def tree_protos(cfg, far=False): return [foliage_proto(f'p_{k}{i}' + ('_far' if far else ''), k, 11 + i, cfg, far) for i, k in enumerate(plant_kinds(cfg))]
def build_woods():
    """trees where the satellite picture shows woods and parks, around the action"""
    c, cfg = NEAR['ctx'], NEAR['cfg']; most = int(cfg.get('woods', 3500))
    if not most or cfg.get('props', True) is False: return
    rnd = np.random.default_rng(cfg.get('seed', 7) + 1); R = float(cfg.get('woodsM', 1500)); cx, cy = (NEAR['x0'] + NEAR['x1']) / 2, (NEAR['y0'] + NEAR['y1']) / 2; g = NEAR['grid']
    n = most * 7; rr = R * np.sqrt(rnd.uniform(0, 1, n)); an = rnd.uniform(0, 6.283, n); x, y = cx + rr * np.cos(an), cy + rr * np.sin(an)
    ok = ~((x > NEAR['x0']) & (x < NEAR['x1']) & (y > NEAR['y0']) & (y < NEAR['y1'])) & (x > g['xs'][0]) & (x < g['xs'][-1]) & (y > g['ys'][0]) & (y < g['ys'][-1]); x, y = x[ok], y[ok]
    ux, uy = merc_to_px(x / K0 + MX0, y / K0 + MY0, c['zs'], c['stx'], c['sty']); px = bilinear(c['rgb'], ux - c['cx0'], uy - c['cy0']); wv = bilinear(c['water'], ux - c['cx0'], uy - c['cy0'])
    l_ = px @ np.array([0.299, 0.587, 0.114], np.float32); iw = bilinear(c['inland'], ux - c['cx0'], uy - c['cy0']); green = (px[:, 1] - np.maximum(px[:, 0], px[:, 2]) > 0.04) & (l_ < 0.36) & (wv < 0.2) & (iw < 0.2); keep = np.nonzero(green)[0][:most]
    if not len(keep): return
    protos = tree_protos(cfg, far=True); zs_ = bilinear(g['Z'].astype(np.float32), (x[keep] - g['xs'][0]) / (g['xs'][1] - g['xs'][0]), (y[keep] - g['ys'][0]) / (g['ys'][1] - g['ys'][0]))
    for i, (x_, y_, z_) in enumerate(zip(x[keep], y[keep], zs_)): _linked(protos[i % len(protos)], 'wood', (float(x_), float(y_), float(z_) - 0.2), float(rnd.uniform(0, 6.28)), float(rnd.uniform(0.7, 1.3)))
    log(f'woods: {len(keep)} trees where the picture is green')

def build_near():
    N_ = NEAR; g = N_['grid']; c = N_['ctx']; cfg = N_['cfg']
    xs, ys, Zc = g['xs'], g['ys'], g['Z']; i0, i1, j0, j1 = g['i0'], g['i1'], g['j0'], g['j1']
    dxc = xs[1] - xs[0]; m = max(2, int(round(dxc / N_['step']))); nxp, nyp = (i1 - i0) * m, (j1 - j0) * m
    px_ = np.linspace(xs[i0], xs[i1], nxp + 1); py_ = np.linspace(ys[j0], ys[j1], nyp + 1); X, Y = np.meshgrid(px_, py_)
    step = (xs[i1] - xs[i0]) / nxp
    # coarse surface of the place mesh (bilinear on its grid = exact on the patch border -> watertight)
    gi = (X - xs[0]) / dxc; gj = (Y - ys[0]) / (ys[1] - ys[0]); Zco = bilinear(Zc.astype(np.float32), gi, gj)
    MX = X / K0 + MX0; MY = Y / K0 + MY0
    hx, hy = merc_to_px(MX, MY, c['zd'], c['dtx'], c['dty']); Zf = bilinear(c['hgt'].astype(np.float32), hx, hy) * c['exag'] - c['lower']
    ux, uy = merc_to_px(MX, MY, c['zs'], c['stx'], c['sty']); fx, fy = ux - c['cx0'], uy - c['cy0']
    wv = bilinear(c['water'], fx, fy); rgb = bilinear(c['rgb'], fx, fy)
    water = wv > 0.5
    Zf = box_blur(Zf.astype(np.float32), 2)
    quay = cfg.get('quayM', 1.6)
    Zf = np.where(water, WATER_LEVEL - 2.5, np.maximum(Zf, WATER_LEVEL + quay))
    dwat = _dist_grid(water, step) if water.any() else np.full(X.shape, 1e9, np.float32)
    bd = np.minimum.reduce([X - xs[i0], xs[i1] - X, Y - ys[j0], ys[j1] - Y])
    feather = np.clip(bd / cfg.get('featherM', 30.0), 0, 1); feather = feather * feather * (3 - 2 * feather)
    Z = Zco + (Zf - Zco) * feather + 0.02 * feather
    # ground classes from the drape colour (blurred), then promenade + footpaths on top
    r_, g_, b_ = rgb[..., 0], rgb[..., 1], rgb[..., 2]; l_ = 0.299 * r_ + 0.587 * g_ + 0.114 * b_
    mxc, mnc = np.maximum(np.maximum(r_, g_), b_), np.minimum(np.minimum(r_, g_), b_); sat = (mxc - mnc) / np.maximum(mxc, 1e-3)
    wg = np.clip((g_ - np.maximum(r_, b_)) * 12, 0, 1) * np.clip((sat - 0.08) * 8, 0, 1)
    wp = np.clip((0.16 - sat) * 10, 0, 1) * np.clip((l_ - 0.18) * 8, 0, 1)
    wd = np.clip((r_ - g_) * 10, 0, 1) * (1 - wg)
    ws = np.clip((l_ - 0.5) * 6, 0, 1) * np.clip((r_ - b_) * 8, 0, 1) * np.clip(1 - dwat / 25, 0, 1)
    W4 = np.stack([wg + 0.05, wp, wd, ws], -1).astype(np.float32)
    for k_ in range(4): W4[..., k_] = box_blur(W4[..., k_], 3)
    prom = cfg.get('promenadeM', 7.0)
    pv = np.clip((prom - dwat) / 1.5, 0, 1) * (~water)
    paths = []
    for o in spec.get('objects', []):
        if o.get('path') and not o.get('onWater') and o.get('kind') == 'glb':
            pp = [to_xy(p) for p in o['path'] if isinstance(p, (list, tuple))]
            if len(pp) >= 2: paths.append(pp)
    pw = cfg.get('pathM', 2.6) / 2
    for pp in paths: pv = np.maximum(pv, np.clip((pw - _seg_dist(X, Y, pp)) / 0.6, 0, 1))
    # OSM (optional): parks -> grass, footways -> raised paving strips, roads -> asphalt
    roads, parks = _osm_near(places[0]); asph = np.zeros(X.shape, np.float32); kerb = np.zeros(X.shape, np.float32)
    for pk in parks: W4[..., 0] += 2.0 * _in_poly(X, Y, pk)
    for pts_, w_, foot in roads:
        if len(pts_) < 2: continue
        k_ = np.clip((w_ / 2 - _seg_dist(X, Y, pts_)) / 0.3, 0, 1) * (~water)
        if foot: pv = np.maximum(pv, k_); kerb = np.maximum(kerb, k_)
        else: asph = np.maximum(asph, k_)
    if roads or parks: log(f'near osm: {len(roads)} road/path lines, {len(parks)} parks')
    pv = pv * (1 - asph)
    Z = Z + 0.12 * kerb * feather
    W4 = W4 * (1 - pv[..., None]); W4[..., 1] += pv
    W4 = W4 / np.maximum(W4.sum(-1, keepdims=True), 1e-4)
    # mesh
    verts = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
    idx = np.arange((nxp + 1) * (nyp + 1)).reshape(nyp + 1, nxp + 1)
    q = np.stack([idx[:-1, :-1].ravel(), idx[:-1, 1:].ravel(), idx[1:, 1:].ravel(), idx[1:, :-1].ravel()], 1)
    me = bpy.data.meshes.new('near'); me.vertices.add(len(verts)); me.vertices.foreach_set('co', verts.astype(np.float32).ravel())
    me.loops.add(len(q) * 4); me.polygons.add(len(q))
    me.loops.foreach_set('vertex_index', q.astype(np.int32).ravel())
    me.polygons.foreach_set('loop_start', (np.arange(len(q)) * 4).astype(np.int32)); me.polygons.foreach_set('loop_total', np.full(len(q), 4, np.int32))
    me.update(calc_edges=True); me.validate(); me.polygons.foreach_set('use_smooth', np.ones(len(q), bool))
    U = (ux - c['cx0'] + 0.5) / c['Dw']; V = 1 - (uy - c['cy0'] + 0.5) / c['Dh']
    uvl = me.uv_layers.new(name='uv'); uvl.data.foreach_set('uv', np.stack([U.ravel(), V.ravel()], 1)[q.ravel()].astype(np.float32).ravel())
    ca = me.color_attributes.new('cls', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', W4.reshape(-1, 4).ravel())
    c2 = np.zeros(X.shape + (4,), np.float32); c2[..., 0] = asph; c2[..., 3] = 1
    ca2 = me.color_attributes.new('cls2', 'FLOAT_COLOR', 'POINT'); ca2.data.foreach_set('color', c2.reshape(-1, 4).ravel())
    ob = bpy.data.objects.new('near', me); sc.collection.objects.link(ob); ob.data.materials.append(_near_material(c['drape_im']))
    GROUND.append(ob)
    N_['X'], N_['Y'], N_['Z'], N_['step'] = X, Y, Z, step
    log(f'near ground: {nxp}x{nyp} cells ({step:.2f} m) over {xs[i1] - xs[i0]:.0f}x{ys[j1] - ys[j0]:.0f} m, water {water.mean() * 100:.0f}%, {len(paths)} footpath(s)')
    if cfg.get('props', True) is False: return
    rnd = np.random.default_rng(cfg.get('seed', 7))
    zat = lambda x, y: float(bilinear(Z.astype(np.float32), np.array((x - px_[0]) / step), np.array((y - py_[0]) / step)))
    gy_, gx_ = np.gradient(dwat)
    def pick(mask, spacing, maxn, avoid=()):
        cand = np.argwhere(mask); rnd.shuffle(cand); out = []
        for (yy, xx) in cand[:20000]:
            x_, y_ = X[yy, xx], Y[yy, xx]
            if any((x_ - a) ** 2 + (y_ - b2) ** 2 < spacing ** 2 for a, b2, *_ in out): continue
            if any((x_ - a) ** 2 + (y_ - b2) ** 2 < 4.0 ** 2 for a, b2, *_ in avoid): continue
            out.append((x_, y_, math.atan2(-gy_[yy, xx], -gx_[yy, xx])))
            if len(out) >= maxn: break
        return out
    inner = feather > 0.99
    onpath = np.zeros(X.shape, bool)
    for pp in paths: onpath |= _seg_dist(X, Y, pp) < pw + 1.0
    lamp_p = _proto('p_lamp', lambda: (_cyl(0.07, 4.2, 2.1, '#2e3136', 0.4, 0.8), _box(0.5, 0.16, 0.12, 0.22, 0, 4.15, '#2e3136', 0.4), _box(0.34, 0.14, 0.04, 0.3, 0, 4.07, '#f2ead2', 0.2)))
    bench_p = _proto('p_bench', lambda: (_box(1.7, 0.42, 0.06, 0, 0, 0.46, '#7a5536', 0.8), _box(1.7, 0.06, 0.38, 0, 0.2, 0.72, '#7a5536', 0.8),
                                           _box(0.06, 0.4, 0.44, -0.75, 0, 0.22, '#2e3136', 0.4), _box(0.06, 0.4, 0.44, 0.75, 0, 0.22, '#2e3136', 0.4)))
    boll_p = _proto('p_bollard', lambda: _cyl(0.13, 0.6, 0.3, '#2b2b2e', 0.5, 0.6))
    trees_p = tree_protos(cfg); bush_p = foliage_proto('p_bush', 'bush', 5, cfg)
    land = ~water
    lamps = pick(land & inner & (dwat > 3.0) & (dwat < 4.2) & ~onpath, cfg.get('lampSpacingM', 18), 40)
    benches = pick(land & inner & (dwat > 2.4) & (dwat < 3.2) & ~onpath, cfg.get('benchSpacingM', 28), 20, lamps)
    bolls = pick(land & inner & (dwat > 0.5) & (dwat < 0.9), cfg.get('bollardSpacingM', 7), 120)
    grassy = W4[..., 0] > 0.55
    trees = pick(land & inner & grassy & (dwat > 14) & ~onpath, cfg.get('treeSpacingM', 10), cfg.get('trees', 70), lamps + benches)
    bushes = pick(land & inner & grassy & (dwat > 8) & ~onpath, 4.5, cfg.get('bushes', 220), trees)
    for x_, y_, a_ in lamps: _linked(lamp_p, 'lamp', (x_, y_, zat(x_, y_)), a_ + math.pi)
    for x_, y_, a_ in benches: _linked(bench_p, 'bench', (x_, y_, zat(x_, y_)), a_ + math.pi / 2)
    for x_, y_, a_ in bolls: _linked(boll_p, 'bollard', (x_, y_, zat(x_, y_)))
    for i_, (x_, y_, a_) in enumerate(trees): _linked(trees_p[i_ % len(trees_p)], 'tree', (x_, y_, zat(x_, y_) - 0.1), float(rnd.uniform(0, 6.28)), float(rnd.uniform(0.75, 1.25)))
    for x_, y_, a_ in bushes: _linked(bush_p, 'bush', (x_, y_, zat(x_, y_) - 0.05), float(rnd.uniform(0, 6.28)), float(rnd.uniform(0.6, 1.4)))
    # grass blades around the middle of the action (further away the ground colour is enough)
    gn = int(cfg.get('grass', 1500)); cx_, cy_ = (NEAR['x0'] + NEAR['x1']) / 2, (NEAR['y0'] + NEAR['y1']) / 2; gm = np.argwhere(grassy & land & ~onpath & ((X - cx_) ** 2 + (Y - cy_) ** 2 < cfg.get('grassM', 55.0) ** 2))
    if gn and len(gm):
        gp = [foliage_proto(f'p_grass{i_}', 'grass', 40 + i_, cfg) for i_ in range(3)]
        w_ = 1 / (4 + np.hypot(X[gm[:, 0], gm[:, 1]] - cx_, Y[gm[:, 0], gm[:, 1]] - cy_)); w_ /= w_.sum()
        for i_, (yy, xx) in enumerate(gm[rnd.choice(len(gm), min(gn, 4 * len(gm)), p=w_)]):
            x_, y_ = X[yy, xx] + rnd.uniform(-.4, .4), Y[yy, xx] + rnd.uniform(-.4, .4); _linked(gp[i_ % 3], 'grass', (x_, y_, zat(x_, y_) - 0.01), float(rnd.uniform(0, 6.28)), float(rnd.uniform(0.7, 1.4)))
    log(f'near props: {len(lamps)} lamps, {len(benches)} benches, {len(bolls)} bollards, {len(trees)} trees, {len(bushes)} bushes')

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
def _act_bones(act):
    # bone names an action animates (legacy fcurves or Blender 4.4+/5 layered channelbags)
    paths = []
    try: paths = [fc.data_path for fc in act.fcurves]
    except Exception: pass
    if not paths:
        try:
            for ly in act.layers:
                for st in ly.strips:
                    for cb in st.channelbags: paths += [fc.data_path for fc in cb.fcurves]
        except Exception: pass
    return {p_.split('"')[1] for p_ in paths if p_.startswith('pose.bones["')}

def match_action(name, acts, required=True, what='animation', single_ok=True):
    """A5: exact -> case-insensitive -> substring ("walk" in "Walking") -> the only action (e.g. Mixamo's "mixamo.com"); else error listing names."""
    acts = [x for x in acts if x is not None]
    short = lambda x: x.name.split('|')[-1]
    if name:
        n = name.lower()
        for test, how in ((lambda x: x.name == name or short(x) == name, 'exact'), (lambda x: x.name.lower() == n or short(x).lower() == n, 'case-insensitive'),
                          (lambda x: n in x.name.lower(), 'substring')):
            hit = [x for x in acts if test(x)]
            if hit:
                if how != 'exact': log(f'{what}: "{name}" matched action "{hit[0].name}" ({how})')
                return hit[0]
    if single_ok and len(acts) == 1:
        log(f'{what}: "{name}" not found; using the only action "{acts[0].name}"'); return acts[0]
    if required:
        raise SystemExit(f'[render3d] {what}: no action matches "{name}". Available actions: {[x.name for x in acts] or "none"}. '
                         'Set "anim" to one of these, or {"file":"other.glb","action":"..."}.')
    return None

def find_action(name, acts, borrow=None, arm=None, required=True, what='animation', single_ok=True):
    if borrow:
        f = borrow.get('file')
        if f and not os.path.isabs(f) and not os.path.exists(f) and os.path.exists(os.path.join(REPO, f)): f = os.path.join(REPO, f)
        if not f or not os.path.exists(f): raise SystemExit(f'[render3d] {what}: animation file missing: {f}')
        new, bacts = import_glb(f)
        act = match_action(borrow.get('action', name), bacts, True, f'{what} ({os.path.basename(f)})')
        act.use_fake_user = True
        for ob in new: bpy.data.objects.remove(ob, do_unlink=True)
        if arm is not None:   # retarget only works when the bone names match
            ab, have = _act_bones(act), {b.name for b in arm.data.bones}
            hit = len(ab & have) / max(1, len(ab))
            if ab and hit < 0.6:
                raise SystemExit(f'[render3d] {what}: "{act.name}" from {os.path.basename(f)} animates bones {sorted(ab)[:6]}... but the character has '
                                 f'{sorted(have)[:6]}... ({hit:.0%} match). Export both from the same rig (e.g. Mixamo, same skeleton).')
            log(f'{what}: borrowed "{act.name}" from {os.path.basename(f)} ({hit:.0%} of its bones found)')
        return act
    if not name: return None
    return match_action(name, acts, required, what, single_ok)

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
HOLDS, TURNS, TIPS = {}, {}, {}   # places of the named things that words and rulers can hold on to (track.json)
FOLLOW = {}     # name -> {frame: ground point under the character}, for camera targets {"follow": name}
MOVERS = []     # props on paths / floating
def build_glb(o):
    f = o.get('file') or o.get('url')
    if not f and o.get('library'): f = lib_file(o['library'])
    if f and not os.path.isabs(f) and not os.path.exists(f):   # repo-relative paths work from any cwd
        f2 = os.path.join(REPO, f)
        if os.path.exists(f2): f = f2
    if not f or not os.path.exists(f):
        hint = ' (run: python3 scripts/dev/make-boat-glb.py)' if f and 'boat' in os.path.basename(str(f)) else ''
        log(f'glb missing: {f}{hint}' + (f' (library id {o["library"]!r} not in library/index.json)' if o.get('library') and not f else '')); return None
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
        nm_ = o.get('name', 'glb')
        walk = find_action(anim if isinstance(anim, str) else (anim or {}).get('action', 'Walk'), acts, anim if isinstance(anim, dict) and anim.get('file') else None, arm, True, f'{nm_} walk')
        idle = None
        if o.get('idle') is not False:
            ib = o.get('idle') if isinstance(o.get('idle'), dict) else None
            idle = find_action(o.get('idle') if isinstance(o.get('idle'), str) else 'Idle', [x for x in acts if x is not walk], ib, arm, bool(o.get('idle')), f'{nm_} idle', False) if (ib or len(acts) > 1) else None
        if walk is None: log('glb: no walk action found, actions =', [x.name for x in acts]); return root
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
CUTOUTS = []
def cutout_shade(o, ob):
    """satellite ground lights itself for a good half, so a sun shadow on it stays pale: a dark copy of the picture on the ground, where the sun throws it"""
    h_ = float(o['h']); w_ = h_ * o['w'] / o['hpx']; ln = min(2.2 * h_, h_ / max(0.05, math.tan(SUN_EL))); n = 60; vs, fs, uvs = [], [], []
    dx, dy = -math.sin(SUN_AZ), -math.cos(SUN_AZ); rx, ry = math.cos(ob.rotation_euler.z), math.sin(ob.rotation_euler.z); s0, s1 = (1, 0) if o.get('flip') else (0, 1); x0, y0 = ob.location.x, ob.location.y
    for i in range(n + 1):
        for s_, u_ in ((c / 12 - 0.5, s0 + (s1 - s0) * c / 12) for c in range(13)):
            x, y = x0 + dx * ln * i / n + rx * w_ * s_, y0 + dy * ln * i / n + ry * w_ * s_
            vs.append((x, y, ground_z(x, y, ob.location.z) + max(0.05, h_ * 0.02))); uvs.append((u_, i / n))
    fs = [(13 * i + c, 13 * i + c + 1, 13 * i + c + 14, 13 * i + c + 13) for i in range(n) for c in range(12)]
    me = bpy.data.meshes.new('shade'); me.from_pydata(vs, [], fs); uv = me.uv_layers.new()
    for lp in me.loops: uv.data[lp.index].uv = uvs[lp.vertex_index]
    m_ = ob.data.materials[0].copy(); m_.name = 'shade'; t_ = m_.node_tree; b_ = t_.nodes['Principled BSDF']; im_ = next(n_ for n_ in t_.nodes if n_.type == 'TEX_IMAGE')
    for k_ in ('Base Color', 'Emission Color'):
        for l_ in list(b_.inputs[k_].links): t_.links.remove(l_)
    b_.inputs['Base Color'].default_value = (0.004, 0.005, 0.008, 1); b_.inputs['Emission Strength'].default_value = 0; b_.inputs['Specular IOR Level'].default_value = 0
    mu = t_.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = o.get('shadow', 0.55) if o.get('shadow') is not True else 0.55
    t_.links.new(im_.outputs['Alpha'], mu.inputs[0]); t_.links.new(mu.outputs[0], b_.inputs['Alpha']); me.materials.append(m_)
    sh = bpy.data.objects.new('shade', me); sc.collection.objects.link(sh); sh.visible_shadow = False
def add_simple(o):
    k = o.get('kind', 'box'); pos = o.get('pos', [0, 0, 0]); sc_ = o.get('scale', 1); col = o.get('color')
    if 'at' in o and is_ll(o['at']):
        x, y = ll2xy(*o['at']); pos = [x, 0, -y]
    if k == 'ground':
        bpy.ops.mesh.primitive_plane_add(size=o.get('size', 30000)); ob = bpy.context.active_object
        ob.data.materials.append(mat(o.get('color', '#6a8f4a'), 0.9, 0, k)); ob.location = P(pos); GROUND.append(ob); return ob
    if k == 'cutout':   # a photo or video without its background: a card that turns to the camera, lit by the scene, with a real shadow
        h_ = float(o['h']); w_ = h_ * o['w'] / o['hpx']
        me = bpy.data.meshes.new('cutout'); me.from_pydata([(-w_ / 2, 0, 0), (w_ / 2, 0, 0), (w_ / 2, 0, h_), (-w_ / 2, 0, h_)], [], [(0, 1, 2, 3)])
        uv = me.uv_layers.new(); s0, s1 = (1, 0) if o.get('flip') else (0, 1)
        for i_, c_ in enumerate(((s0, 0), (s1, 0), (s1, 1), (s0, 1))): uv.data[i_].uv = c_
        m_ = bpy.data.materials.new('cutout'); m_.use_nodes = True; t_ = m_.node_tree; b_ = t_.nodes['Principled BSDF']; im_ = t_.nodes.new('ShaderNodeTexImage'); im_.extension = 'CLIP'
        im_.image = bpy.data.images.load(o['files'][0])
        if len(o['files']) > 1:
            im_.image.source = 'SEQUENCE'; iu = im_.image_user; iu.use_auto_refresh = True; iu.frame_duration = len(o['files']); iu.frame_start = 1
            for f_ in range(1, nframes + 1):   # its own frame rate, from the start again at the end
                iu.frame_offset = int((f_ - 1) / a.fps * o['fps'] + 0.4) % len(o['files']) - (f_ - 1); iu.keyframe_insert('frame_offset', frame=f_)
        b_.inputs['Roughness'].default_value = 0.9; b_.inputs['Specular IOR Level'].default_value = 0.1
        t_.links.new(im_.outputs['Color'], b_.inputs['Base Color']); t_.links.new(im_.outputs['Alpha'], b_.inputs['Alpha'])
        # half of its own light, so that a face in the shade of the sun can still be seen
        t_.links.new(im_.outputs['Color'], b_.inputs['Emission Color']); b_.inputs['Emission Strength'].default_value = o.get('light', 0.35)
        me.materials.append(m_); ob = bpy.data.objects.new('cutout', me); sc.collection.objects.link(ob); ob.location = P(pos); CUTOUTS.append((o, ob))
        if o.get('alive'):   # leans a little from side to side around its feet (a shape key: it does not disturb the turning towards the camera)
            k_ = 0.03 * h_ * (o['alive'].get('sway', 1) if isinstance(o['alive'], dict) else 1); ob.shape_key_add(name='rest'); sw_ = ob.shape_key_add(name='sway'); sw_.slider_min = -1
            for i_ in (2, 3): sw_.data[i_].co.x += k_
            for f_ in range(1, nframes + 1, 3): tt_ = f_ / a.fps; sw_.value = 0.65 * math.sin(tt_ * 1.25 + h_) + 0.35 * math.sin(tt_ * 2.07 + w_ * 3); sw_.keyframe_insert('value', frame=f_)
        # a flat card gives a thin shadow when the sun comes from the side: a second one, seen by the sun only, faces it
        sh_ = bpy.data.objects.new('cutout shadow', me); sc.collection.objects.link(sh_); sh_.visible_camera = False; sh_.visible_glossy = False; sh_.visible_diffuse = False; ob.visible_shadow = False; ob['caster'] = sh_.name
        sh_.rotation_euler = (0, 0, math.pi - SUN_AZ); fo_ = sh_.constraints.new('COPY_LOCATION'); fo_.target = ob; return ob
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

# ------------------------------------------------------------------ build the scene (grounds first, then things that snap to them)
def words_font():
    try: return bpy.data.fonts.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../node_modules/@fontsource/montserrat/files/montserrat-latin-800-normal.woff'))
    except Exception as e: log('font:', e); return None
objs = spec.get('objects', [])
for o in objs:   # C5: sliced-open models
    if o.get('kind') != 'cut': continue
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import cutaway
    R_ = {'lin': lin, 'fps': a.fps, 'seconds': a.seconds or 5}
    R_['font'] = words_font(); R_['holds'] = HOLDS
    if o.get('model') == 'layers':
        im_ = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/maps/satellite.webp')); im_.scale(2048, 1024); px_ = np.empty(2048 * 1024 * 4, np.float32); im_.pixels.foreach_get(px_); px_ = px_.reshape(1024, 2048, 4)[::-1, :, :3]
        R_['earth'] = np.where(px_ <= 0.04045, px_ / 12.92, ((px_ + 0.055) / 1.055) ** 2.4) * 2.6; R_['earth'][px_.max(-1) < .02] = lin('#0f3f6e')[:3]
    cutaway.build(o, R_)
for o in objs:   # C4: ready shots
    if o.get('kind') != 'shot': continue
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import shots
    FOLLOW = globals().setdefault('FOLLOW', {}); shots.build(o, {'lin': lin, 'fps': a.fps, 'frames': nframes, 'log': log, 'bbox': world_bbox, 'tree': foliage_proto, 'put': _linked, 'follow': FOLLOW, 'holds': HOLDS, 'spec': spec, 'merc': merc, 'mosaic': mosaic, 'to_px': merc_to_px, 'bilinear': bilinear, 'image': np_image, 'turns': TURNS, 'tips': TIPS, 'font': words_font() if o.get('model') in ('size', 'earth') else None})
for o in objs:
    if o.get('kind') == 'place':
        if NEAR is None and o is places[0]: NEAR = near_spec()
        build_place(o)
        if NEAR is not None and 'grid' in NEAR and 'X' not in NEAR: build_near(); build_woods()
        if o.get('surround', True):   # lower-res ring 3x the size so tilted views don't end at the bbox edge
            # bbox + zooms come from place.mjs (3x the place AND every map camera key's view, tiles downloaded)
            bb = o['bbox']; cw, ch = bb[2] - bb[0], bb[3] - bb[1]
            ss_ = o.get('surroundSpec') or {'bbox': [bb[0] - cw, bb[1] - ch, bb[2] + cw, bb[3] + ch], 'demZoom': max(6, o['demZoom'] - 2), 'drapeZoom': max(6, o['drapeZoom'] - 2)}
            o2 = dict(o, **ss_)
            try: GROUND.remove(build_place(o2, 'surround', lower=1.5, segs=160)); GROUND.append(bpy.data.objects['surround'])
            except Exception as e: log('surround skipped:', e)
            if o.get('horizonSpec') and o is places[0]:
                try: GROUND.remove(build_place(dict(o, **o['horizonSpec'], drapeSource='base', detail=0, bathymetry=False), 'horizon', lower=6.0, segs=220))
                except Exception as e: log('horizon skipped:', e)
        if o.get('city') and _osm_file(o):
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import city
            city.build(o, json.load(open(_osm_file(o))), {'photo': PHOTO.get('at'), 'lin': lin, 'haze': add_haze, 'll2xy': ll2xy, 'ground': ground_z, 'inside': _in_poly, 'put': _linked, 'proto': _proto, 'box': _box, 'cyl': _cyl, 'model': _model, 'trees': lambda: tree_protos({}), 'log': log})
        else: build_osm(o, o)
    elif o.get('kind') in ('terrain', 'terrain_cutaway'): build_terrain(o)
water_noise = None
wobj = [o for o in objs if o.get('kind') == 'water'] or ([{'kind': 'water'}] if places and spec.get('water', True) is not False else [])
for o in wobj: _, water_noise = build_water(o)
legacy_terrain = next((o for o in objs if o.get('kind') in ('terrain', 'terrain_cutaway')), None)
built = []
for o in objs:
    k = o.get('kind')
    if k in ('place', 'terrain', 'terrain_cutaway', 'water', 'cut', 'shot'): continue
    if k in ('route3d', 'border3d'):
        ob = build_route3d(o, legacy_terrain)
        if ob is not None: built.append((o, ob))
        continue
    if k == 'osm_city':
        fp_ = _osm_file({'osm': o.get('osm') or o.get('file')})
        if fp_:
            gj_ = json.load(open(fp_))
            if not GEO_FRAME:
                xs_, ys_ = [], []
                for ft_ in gj_.get('features', []):
                    g_ = ft_.get('geometry') or {}
                    cs_ = g_.get('coordinates') or []
                    if g_.get('type') == 'Polygon' and cs_: pts_ = cs_[0]
                    elif g_.get('type') == 'LineString': pts_ = cs_
                    else: pts_ = []
                    for q_ in pts_[:4]:
                        if isinstance(q_, (list, tuple)) and len(q_) >= 2: xs_.append(q_[0]); ys_.append(q_[1])
                if xs_:
                    ORIGIN = (sum(xs_) / len(xs_), sum(ys_) / len(ys_))
                    MX0, MY0 = merc(*ORIGIN); K0 = math.cos(math.radians(ORIGIN[1]))
            sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import city
            co_ = dict(o, city=o.get('city', True), center=o.get('center', list(ORIGIN)))
            city.build(co_, gj_, {'lin': lin, 'haze': add_haze, 'll2xy': ll2xy, 'ground': ground_z, 'inside': _in_poly, 'put': _linked, 'proto': _proto, 'box': _box, 'cyl': _cyl, 'model': _model, 'trees': lambda: tree_protos({}), 'log': log})
        else: log('osm_city file missing:', o.get('osm') or o.get('file'))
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
        wh = OCEAN_HEIGHT_AT(x, y, t) if (o.get('onWater') and OCEAN_HEIGHT_AT is not None) else 0.0
        z = (WATER_LEVEL + wh - o.get('draftM', mv['len'] * 0.04)) if o.get('onWater') else ground_z(x, y)
        if o.get('onWater') and f % 30 == 1 and ground_z(x, y, WATER_LEVEL) > WATER_LEVEL + 0.5: log(f'WARN boat on land at f{f} ({x:.0f},{y:.0f}): ground {ground_z(x, y):.1f} m')
        z += bob * math.sin(2 * math.pi * t / per) - mv['zmin']
        wpitch, wroll = 0.0, 0.0
        if o.get('onWater') and OCEAN_HEIGHT_AT is not None:
            d_s = max(6.0, mv['len'] * 0.35)
            wpitch = math.atan2(OCEAN_HEIGHT_AT(x, y + d_s, t) - OCEAN_HEIGHT_AT(x, y - d_s, t), 2.0 * d_s) * 0.75
            wroll = math.atan2(OCEAN_HEIGHT_AT(x - d_s, y, t) - OCEAN_HEIGHT_AT(x + d_s, y, t), 2.0 * d_s) * 0.75
        FOLLOW.setdefault(o.get('name', 'prop'), {})[f] = Vector((x, y, WATER_LEVEL + wh if o.get('onWater') else ground_z(x, y)))
        root.location = (x, y, z); root.rotation_euler = (wpitch + roll * math.sin(2 * math.pi * t / (per * 1.3)), wroll + 0.5 * roll * math.sin(2 * math.pi * t / per + 1), yaw)
        root.keyframe_insert('location', frame=f); root.keyframe_insert('rotation_euler', frame=f)
        if wake is not None:
            wake.hide_render = not moving; wake.keyframe_insert('hide_render', frame=f)
            back = Vector((0, -mv['len'] * 1.9, 0)); back.rotate(mathutils.Euler((0, 0, head - math.pi / 2 if head is not None else 0)))
            wake.location = (x + back.x, y + back.y, WATER_LEVEL + wh + 0.05); wake.rotation_euler = (0, 0, (head - math.pi / 2) if head is not None else 0)
            wake.keyframe_insert('location', frame=f); wake.keyframe_insert('rotation_euler', frame=f)

# ------------------------------------------------------------------ camera: map hand-off (B2), orbit, pos+look
cam_d = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_d); sc.collection.objects.link(cam); sc.camera = cam
for _o, ob_ in [] if places else CUTOUTS:
    c_ = ob_.constraints.new('LOCKED_TRACK'); c_.target = cam; c_.track_axis = 'TRACK_NEGATIVE_Y'; c_.lock_axis = 'LOCK_Z'
cam_d.lens_unit = 'FOV'; cam_d.sensor_fit = 'VERTICAL'; cam_d.clip_start = 0.5; cam_d.clip_end = 200000
MAP_H = spec.get('mapH', 1920 if H > W else 1080)
def ease(e, u):
    u = min(1, max(0, u))
    if e == 'linear': return u
    if isinstance(e, (list, tuple)): return e[0] * (u - 2 * u * u + u ** 3) + 3 * u * u - 2 * u ** 3 + e[1] * (u ** 3 - u * u)   # [speed at the start, speed at the end], 1 = even speed: goes on from a camera that moves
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
        gz = m.get('groundZ', 0.0); gz = ground_z(cx, cy) if gz == 'auto' else gz   # auto: the map picture lies on the ground of the place, not at sea level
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
# a camera can follow anything that has a position: objects that never move get one fixed point
for o_s in spec.get('objects', []) or []:
    p_s = o_s.get('at') or o_s.get('pos')
    n_s = o_s.get('name') or 'prop'
    if n_s in FOLLOW or not isinstance(p_s, (list, tuple)) or len(p_s) < 2: continue
    xs, ys = to_xy(p_s); zs = WATER_LEVEL if o_s.get('onWater') else ground_z(xs, ys)
    if len(p_s) > 2 and not is_ll(p_s) and not o_s.get('snap', True): zs = p_s[1]
    FOLLOW[n_s] = {1: Vector((xs, ys, zs + (o_s.get('lift') or 0.0)))}
for k_s in keys:
    tg_s = (k_s.get('orbit') or {}).get('target')
    if isinstance(tg_s, dict) and tg_s.get('follow') is not None and tg_s['follow'] not in FOLLOW and not FOLLOW:
        sys.exit(f"camera follows \"{tg_s['follow']}\", but no object with that name has a position")
FOLLOW_KEYS = [isinstance((k.get('orbit') or {}).get('target'), dict) and 'follow' in k['orbit']['target'] for k in keys]
poses = [None if fk else key_pose(k) for k, fk in zip(keys, FOLLOW_KEYS)]
CAM_STATE = {}; CAM_M = {}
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
    if spec.get('clear'): pos.z = max(pos.z, ground_z(pos.x, pos.y) + spec['clear'])   # never into a hill
    right = r0.lerp(r1, u)
    zc = (pos - look).normalized()            # camera +Z points back toward the viewer
    xr = (right - zc * right.dot(zc)); xr = xr.normalized() if xr.length > 1e-6 else Vector((1, 0, 0))
    yu = zc.cross(xr)
    cam.matrix_world = Matrix((xr, yu, zc)).transposed().to_4x4() @ Matrix.Identity(4)
    cam.location = pos
    cam_d.angle = math.radians(f0 + (f1 - f0) * u)
    if _defocus_cfg:
        cam_d.dof.use_dof = True
        dc_ = _defocus_cfg if isinstance(_defocus_cfg, dict) else {}
        cam_d.dof.focus_distance = float(dc_.get('focusDistance')) if dc_.get('focusDistance') not in (None, 'auto') else max(1.0, (look - pos).length)
        cam_d.dof.keyframe_insert('focus_distance', frame=f)
    cam.keyframe_insert('location', frame=f); cam.keyframe_insert('rotation_euler', frame=f); cam_d.keyframe_insert('lens', frame=f)
    m_ = Matrix((xr, yu, zc)).transposed().to_4x4(); m_.translation = pos; CAM_M[f] = (m_, cam_d.angle, look.copy())   # matrix_world itself is only brought up to date with the next picture
    CAM_STATE[f] = (dist, math.degrees(math.acos(max(-1.0, min(1.0, zc.z)))), pos.x, pos.y, pos.z)
for fc in (cam.animation_data.action.fcurves if hasattr(cam.animation_data.action, 'fcurves') else []):
    for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'

if places and CUTOUTS:   # over real ground they face the camera of the last part of the shot, so that their shadow stays at their feet
    sc.frame_set(max(1, int(nframes * 0.8))); c_ = cam.matrix_world.translation.copy(); sc.frame_set(1)
    for o_, ob_ in CUTOUTS:
        ob_.rotation_euler = (0, 0, math.atan2(c_.x - ob_.location.x, -(c_.y - ob_.location.y))); bpy.data.objects[ob_['caster']].hide_render = True; cutout_shade(o_, ob_)

# ------------------------------------------------------------------ where the named things are in every picture: words, arrows and rulers hold on to them (scripts/lib/pins3d.mjs)
def write_track():
    r_ = lambda v, n=3: [round(float(x), n) for x in v]
    names = {}
    for n_, fr in FOLLOW.items():
        if not fr: continue
        moves = len(fr) > 1; at_ = lambda f: fr.get(f, fr[min(fr, key=lambda q: abs(q - f))]); tn = TURNS.get(n_) or {}
        names[n_] = {'at': [r_(at_(f)) for f in range(1, nframes + 1)] if moves else [r_(at_(1))], 'turn': [round(tn.get(f, 0.0), 4) for f in range(1, nframes + 1)] if len(tn) > 1 else [round(next(iter(tn.values()), 0.0), 4)], 'holds': {k: r_(v) for k, v in (HOLDS.get(n_) or {'center': (0, 0, 0)}).items()}, **({'tip': TIPS[n_]} if n_ in TIPS else {})}
    for n_, v in HOLDS.items():
        if n_ not in names and isinstance(v, (tuple, list)): names[n_] = {'at': [r_(v)], 'turn': [0], 'holds': {'center': [0, 0, 0]}}
    json.dump({'fps': a.fps, 'frames': nframes, 'aspect': W / H, 'metres': not any(o.get('kind') == 'cut' for o in objs), 'names': names,
        # camera of every picture: where it is, its axes (right, up, back), half the picture height at distance 1
        'cam': [r_(CAM_M[f][0].translation) + r_([CAM_M[f][0][i][j] for j in range(3) for i in range(3)], 5) + [round(math.tan(CAM_M[f][1] / 2), 5)] for f in range(1, nframes + 1)]}, open(os.path.join(a.out, 'track.json'), 'w'))
write_track()
if a.track_only: print('BLENDER_DONE 0'); sys.exit(0)

if spec.get('trees') == 'flat' and sc.render.engine == 'CYCLES':   # light forests: far trees as flat pictures of themselves
    import flattrees
    t_ = time.time(); n_ = flattrees.flatten(sc, {o_.data.name: o_ for k_, o_ in _VEG.items() if isinstance(o_, bpy.types.Object) and k_[0] != 'grass'}, [CAM_M[f][:2] for f in sorted(CAM_M)], (PITCH_ONLY, PITCH_MIX, HAZE_NODES), log=log); log(f'{n_} far trees are flat pictures ({time.time() - t_:.1f}s)')

# ------------------------------------------------------------------ render loop: per-frame timing, resumable ranges
sc.frame_start, sc.frame_end = 1, nframes
fa, fb = 1, nframes
FLIST = None
if a.frames and ',' in a.frames:      # explicit list, e.g. a 12-frame check sheet: "30,80,130"
    FLIST = [min(nframes, max(1, int(x))) for x in a.frames.split(',') if x.strip()]; fa, fb = min(FLIST), max(FLIST)
elif a.frames:
    fa, fb = [int(x) for x in (a.frames.split('-') + [a.frames])[:2]]; fb = min(fb, nframes)
log(f'scene built in {time.time() - T0:.1f}s; rendering frames {fa}-{fb} of {nframes} at {W}x{H}, {sc.render.engine} {a.samples} spp')
# B13: half the frames are made from the movement of the picture. That smears when the camera is fast, so those are rendered after all.
def shift_px(f, g):
    """largest movement in the picture between two frames, in pixels, of the ground the camera looks at"""
    (m0, a0, l0), (m1, a1, l1) = CAM_M[f], CAM_M[g]; inv = m1.inverted(); o = m0.translation; worst = 0.0
    k0, k1 = math.tan(a0 / 2) / max(W, H), math.tan(a1 / 2) / max(W, H)
    for nx, ny in ((0, 0), (-.7, -.7), (.7, -.7), (-.7, .2), (.7, .2), (0, -.8)):
        d = m0.to_3x3() @ Vector((nx * W * k0, ny * H * k0, -1.0))
        s_ = (l0.z - o.z) / d.z if abs(d.z) > 1e-6 else -1
        if s_ <= 0 or s_ * d.length > (l0 - o).length * 6: s_ = (l0 - o).length / d.length   # looks past the ground
        q = inv @ (o + d * s_)
        if q.z > -1e-3: return 1e9
        worst = max(worst, math.hypot(q.x / -q.z / k1 - nx * W, q.y / -q.z / k1 - ny * H) / 2)
    return worst
EXTRA = set()
if FLIST and a.fast_between > 0:
    fl = sorted(set(FLIST)); EXTRA = {g for f0_, f1_ in zip(fl, fl[1:]) for g in range(f0_ + 1, f1_) if shift_px(f0_, f1_) / (f1_ - f0_) > a.fast_between}
    FLIST = sorted(set(fl) | EXTRA); log(f'{len(EXTRA)} of the frames between are rendered too: the camera is fast there')
ALL = list(FLIST or range(fa, fb + 1)); TODO = [f for f in ALL if not (a.resume and os.path.exists(os.path.join(a.out, f'f{f:04d}.png')) and os.path.getsize(os.path.join(a.out, f'f{f:04d}.png')) > 1000)]
print(f'TOTAL {len(TODO)} {len(ALL)}', flush=True)   # read by blenderwatch.mjs: how far, how long
times = []
for f in (FLIST or range(fa, fb + 1)):
    fn = os.path.join(a.out, f'f{f:04d}.png')
    if a.resume and os.path.exists(fn) and os.path.getsize(fn) > 1000: continue
    t1 = time.time(); sc.frame_set(f)
    if water_noise is not None: water_noise.inputs['W'].default_value = (f - 1) / a.fps * 0.25
    if PITCH_MIX and f in CAM_STATE and not os.environ.get('VENOXAL_NO_DYN'):
        kp = smooth(CAM_STATE[f][1] / 30.0)
        kn = 0.35 + 0.65 * smooth(min(1.0, max(0.0, (CAM_STATE[f][0] - 40) / 400)))   # close to the ground: real shading wins
        for sock, v0, v1 in PITCH_MIX: sock.default_value = (v0 + (v1 - v0) * kp) * kn
        for sock, v0, v1 in PITCH_ONLY: sock.default_value = v0 + (v1 - v0) * kp
    if NEAR_FADE and f in CAM_STATE:   # A3: street-level ground fades in below ~150 m camera height
        hc = CAM_STATE[f][4] - ground_z(CAM_STATE[f][2], CAM_STATE[f][3], 0.0)
        for s_ in NEAR_FADE: s_.default_value = 1.0 - smooth((hc - 150.0) / 150.0)
    if HAZE_NODES and f in CAM_STATE:
        d_, pd_ = CAM_STATE[f][:2]; k_ = min(1.0, max(0.0, (pd_ - 15) / 30)) if HZ.get('byPitch', True) else 1.0
        for mr, amt in HAZE_NODES:
            mr.inputs[1].default_value = max(d_ * HZ.get('startK', 1.1), HZ.get('start', 1500)); mr.inputs[2].default_value = max(d_ * HZ.get('endK', 5.0), HZ.get('end', 26000))
            st_ = HZ.get('strength', 0.95) * k_; amt.inputs[1].default_value = -st_; amt.inputs[2].default_value = st_
    sc.render.filepath = fn[:-4] + '.part.png'; bpy.ops.render.render(write_still=True)   # a picture has its name only when it is finished: a stopped render goes on without half pictures
    oidn_denoise_png(sc.render.filepath); clean_dots(sc.render.filepath); os.replace(sc.render.filepath, fn)
    dt = time.time() - t1; times.append(dt)
    print(f'FRAME {f}/{nframes} {dt:.2f}s', flush=True)
if times: log(f'rendered {len(times)} frames, mean {sum(times) / len(times):.2f} s/frame, max {max(times):.2f} s')
print('BLENDER_DONE', nframes)
