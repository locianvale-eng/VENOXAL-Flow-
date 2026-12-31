// Headless Real-City OSM helper: city presets, bbox math, Overpass/OpenFreeMap GeoJSON fetch, and Blender/OSM2World GLB baking.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fetchOSM } from './osm.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const CITY_PRESETS = {
  'los-angeles': { label: 'Los Angeles Downtown', lon: -118.2518, lat: 34.0489, radiusM: 650 },
  'mumbai': { label: 'Mumbai Nariman Point', lon: 72.8235, lat: 18.9255, radiusM: 650 },
  'new-york': { label: 'New York Midtown', lon: -73.9855, lat: 40.7580, radiusM: 600 },
  'tokyo': { label: 'Tokyo Shinjuku', lon: 139.6917, lat: 35.6895, radiusM: 600 },
  'london': { label: 'London City Core', lon: -0.0886, lat: 51.5145, radiusM: 600 },
  'paris': { label: 'Paris Eiffel District', lon: 2.2945, lat: 48.8584, radiusM: 650 },
  'dubai': { label: 'Dubai Downtown', lon: 55.2744, lat: 25.1972, radiusM: 650 },
  'delhi': { label: 'New Delhi Connaught Place', lon: 77.2197, lat: 28.6328, radiusM: 650 },
  'san-francisco': { label: 'San Francisco Financial', lon: -122.3999, lat: 37.7914, radiusM: 600 },
  'singapore': { label: 'Singapore Marina Bay', lon: 103.8545, lat: 1.2834, radiusM: 650 },
};

export function bboxFromCenter(lon, lat, radiusM = 600) {
  const dLat = radiusM / 110574;
  const dLon = radiusM / (111320 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
  return [
    +(lon - dLon).toFixed(6),
    +(lat - dLat).toFixed(6),
    +(lon + dLon).toFixed(6),
    +(lat + dLat).toFixed(6),
  ];
}

export function fetchCityGeoJSON({ name, bbox, lat, lon, radiusM = 600, layers = ['coast', 'water', 'buildings', 'roads', 'parks'], outDir = path.join(root, 'library/osm') }) {
  const key = name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
  const preset = CITY_PRESETS[key];
  const box = bbox ?? (lat !== undefined && lon !== undefined ? bboxFromCenter(Number(lat), Number(lon), Number(radiusM)) : preset ? bboxFromCenter(preset.lon, preset.lat, preset.radiusM) : null);
  if (!box) throw new Error(`Unknown city "${name}". Presets: ${Object.keys(CITY_PRESETS).join(', ')} — or pass --lat/--lon or --bbox W,S,E,N`);
  fs.mkdirSync(outDir, { recursive: true });
  const gj = fetchOSM(box, layers);
  const out = path.join(outDir, `${key}.geojson`);
  fs.writeFileSync(out, JSON.stringify(gj));
  return { name: key, bbox: box, file: out, features: gj.features.length, attribution: gj.attribution };
}

/** Deterministic offline sample city block for tests and fallback previews */
export function buildSampleCityGeoJSON(lon = -118.2518, lat = 34.0489) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110574;
  const ll = (x, y) => [+(lon + x / kx).toFixed(6), +(lat + y / ky).toFixed(6)];
  const features = [];
  // Grid avenues
  for (const offset of [-180, -60, 60, 180]) {
    features.push({ type: 'Feature', properties: { kind: 'road', highway: 'primary' }, geometry: { type: 'LineString', coordinates: [ll(-260, offset), ll(260, offset)] } });
    features.push({ type: 'Feature', properties: { kind: 'road', highway: 'secondary' }, geometry: { type: 'LineString', coordinates: [ll(offset, -260), ll(offset, 260)] } });
  }
  // City blocks with varied skyline heights
  const blocks = [[-120, -120], [0, -120], [120, -120], [-120, 0], [0, 0], [120, 0], [-120, 120], [0, 120], [120, 120]];
  blocks.forEach(([bx, by], idx) => {
    const sub = [[-22, -22, 18, 18], [4, -22, 22, 14], [-22, 4, 16, 22], [6, 6, 20, 20]];
    sub.forEach(([x0, y0, w, d], k) => {
      const dist = Math.hypot(bx, by);
      const h = Math.round((dist < 40 ? 95 : dist < 140 ? 48 : 22) + ((idx * 13 + k * 7) % 28));
      const p0 = ll(bx + x0, by + y0), p1 = ll(bx + x0 + w, by + y0), p2 = ll(bx + x0 + w, by + y0 + d), p3 = ll(bx + x0, by + y0 + d);
      features.push({ type: 'Feature', properties: { kind: 'building', height: h, levels: Math.round(h / 3.4) }, geometry: { type: 'Polygon', coordinates: [[p0, p1, p2, p3, p0]] } });
    });
  });
  return { type: 'FeatureCollection', features, attribution: '© OpenStreetMap contributors (ODbL) — sample fixture' };
}

/** Bake GeoJSON city into a standalone .glb using Blender city.py (or OSM2World CLI if .osm + OSM2WORLD_JAR provided) */
export function bakeCityGlb(inputPath, outGlbPath, { cityOpts = {}, blenderBin = 'blender' } = {}) {
  fs.mkdirSync(path.dirname(outGlbPath), { recursive: true });
  if (inputPath.endsWith('.osm') && process.env.OSM2WORLD_JAR && fs.existsSync(process.env.OSM2WORLD_JAR)) {
    execFileSync('java', ['-Xmx2G', '-jar', process.env.OSM2WORLD_JAR, '-i', inputPath, '-o', outGlbPath], { stdio: 'inherit' });
    return outGlbPath;
  }
  const pyScript = `
import bpy, json, math, os, sys
import numpy as np
gj_path, out_glb, opts_json = sys.argv[sys.argv.index('--') + 1 : sys.argv.index('--') + 4]
opts = json.loads(opts_json)
gj = json.load(open(gj_path))
bpy.ops.wm.read_factory_settings(use_empty=True)
R_EARTH = 6378137.0
def merc(lon, lat):
    lat = max(-85.05, min(85.05, lat)); return math.radians(lon) * R_EARTH, math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R_EARTH
xs, ys = [], []
for ft in gj.get('features', []):
    g = ft.get('geometry') or {}; cs = g.get('coordinates') or []
    pts = cs[0] if g.get('type') == 'Polygon' and cs else (cs if g.get('type') == 'LineString' else [])
    for p in pts[:4]:
        if isinstance(p, (list, tuple)) and len(p) >= 2: xs.append(p[0]); ys.append(p[1])
origin = (sum(xs)/len(xs), sum(ys)/len(ys)) if xs else (0.0, 0.0)
MX0, MY0 = merc(*origin); K0 = math.cos(math.radians(origin[1]))
ll2xy = lambda lon, lat: ((merc(lon, lat)[0] - MX0) * K0, (merc(lon, lat)[1] - MY0) * K0)
def hex2rgba(h, al=1.0):
    h = (h or '#888888').lstrip('#'); return tuple(int(h[i:i+2], 16)/255 for i in (0,2,4)) + (al,)
lin = lambda h: tuple((x/12.92 if x <= 0.04045 else ((x+0.055)/1.055)**2.4) for x in hex2rgba(h)[:3]) + (1.0,)
def inside(px, py, ring):
    px, py = np.asarray(px, np.float64), np.asarray(py, np.float64)
    inside_ = np.zeros(px.shape, dtype=bool); n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]; x2, y2 = ring[(i+1)%n]
        dy = (y2 - y1) if abs(y2 - y1) > 1e-9 else 1e-9
        cond = ((y1 > py) != (y2 > py)) & (px < (x2 - x1) * (py - y1) / dy + x1)
        inside_ ^= cond
    return inside_
sys.path.insert(0, os.path.join(${JSON.stringify(root)}, 'scripts/blender'))
import city
def mat(c, rough=0.6, metal=0.0):
    m = bpy.data.materials.new('m'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = lin(c); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; return m
def linked(src, name, loc, rotz=0.0, sc=1.0):
    o_ = bpy.data.objects.new(name, src.data); bpy.context.scene.collection.objects.link(o_); o_.location = loc; o_.rotation_euler = (0, 0, rotz); o_.scale = (sc, sc, sc) if isinstance(sc, (int, float)) else sc; return o_
def proto(name, build):
    before = set(bpy.data.objects); build(); parts = [x for x in bpy.data.objects if x not in before]
    bpy.ops.object.select_all(action='DESELECT')
    for p_ in parts: p_.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = name; ob.hide_render = True; ob.hide_viewport = True; return ob
def cyl(r, h, z, col, rough=0.6, metal=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(0, 0, z), vertices=12); bpy.context.active_object.data.materials.append(mat(col, rough, metal))
def box(sx, sy, sz, x, y, z, col, rough=0.7):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z)); ob = bpy.context.active_object; ob.scale = (sx, sy, sz); bpy.ops.object.transform_apply(scale=True); ob.data.materials.append(mat(col, rough))
def proto_tree():
    return proto('p_tree', lambda: (cyl(0.25, 2.4, 1.2, '#6b4a2b', 0.85), bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=2.1, location=(0, 0, 4.0)), bpy.context.active_object.data.materials.append(mat('#316b35', 0.85))))
city_opts = {'city': {'trees': opts.get('trees', False), 'cars': opts.get('cars', False), 'lamps': opts.get('lamps', False), 'lit': opts.get('lit', 0.2)}, 'center': [origin[0], origin[1]]}
city.build(city_opts, gj, {'lin': lin, 'haze': lambda m, s: s, 'll2xy': ll2xy, 'ground': lambda x, y, d=0: 0.0, 'inside': inside, 'put': linked, 'proto': proto, 'box': box, 'cyl': cyl, 'trees': lambda: [proto_tree()], 'log': print})
bpy.ops.export_scene.gltf(filepath=out_glb, export_format='GLB')
`;
  const tmpPy = `${outGlbPath}.bake.py`;
  fs.writeFileSync(tmpPy, pyScript);
  try {
    execFileSync(blenderBin, ['-b', '--python-exit-code', '1', '--python', tmpPy, '--', inputPath, outGlbPath, JSON.stringify({ trees: false, cars: false, lamps: false, ...cityOpts })], { stdio: 'inherit' });
  } finally {
    fs.rmSync(tmpPy, { force: true });
  }
  return outGlbPath;
}
